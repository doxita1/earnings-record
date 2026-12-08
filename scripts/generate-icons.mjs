import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

// All geometry is drawn in a 128 × 128 design grid, shared by the SVG and PNGs.
const root = new URL('../', import.meta.url)
const paper = [247, 255, 254]
const mint = [161, 247, 233]
const pink = [250, 113, 164]
const strokes = [
  { points: [[29, 74], [35, 44], [41, 38], [56, 38], [62, 44], [56, 74], [50, 80], [35, 80], [29, 74]], width: 7, color: paper },
  { points: [[73, 47], [87, 38], [79, 80]], width: 7, color: paper },
  { points: [[99, 34], [104, 26]], width: 4, color: pink },
  ...[6, 11, 6, 15, 9, 4, 10, 6, 3].map((height, i) => ({
    points: [[32 + i * 7, 98 - height / 2], [32 + i * 7, 98 + height / 2]],
    width: 2.8, color: mint,
  })),
]
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 128 128">
  <defs><linearGradient id="teal" x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#1BA89E"/><stop offset="1" stop-color="#08676D"/></linearGradient></defs>
  <rect width="128" height="128" rx="28" fill="url(#teal)"/>
  ${strokes.map(s => `<polyline points="${s.points.map(p => p.join(',')).join(' ')}" fill="none" stroke="rgb(${s.color.join(',')})" stroke-width="${s.width}" stroke-linejoin="round" stroke-linecap="round"/>`).join('\n  ')}
</svg>\n`

const segments = strokes.flatMap(({ points, width, color }) =>
  points.slice(1).map(([x2, y2], i) => {
    const [x, y] = points[i]
    const dx = x2 - x
    const dy = y2 - y
    return { x, y, dx, dy, lengthSquared: dx * dx + dy * dy, radiusSquared: width * width / 4, color }
  }))
function sample(x, y) {
  const cornerX = Math.max(28 - x, x - 100, 0)
  const cornerY = Math.max(28 - y, y - 100, 0)
  if (cornerX * cornerX + cornerY * cornerY > 28 * 28) return null
  for (const s of segments) {
    const along = Math.min(1, Math.max(0, ((x - s.x) * s.dx + (y - s.y) * s.dy) / s.lengthSquared))
    const nx = x - s.x - along * s.dx
    const ny = y - s.y - along * s.dy
    if (nx * nx + ny * ny <= s.radiusSquared) return s.color
  }
  const t = (x + y) / 256
  return [27 - 19 * t, 168 - 65 * t, 158 - 49 * t]
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i >>> 0
})
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  let crc = 0xffffffff
  for (const byte of body) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
  const result = Buffer.alloc(12 + data.length)
  result.writeUInt32BE(data.length)
  body.copy(result, 4)
  result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length)
  return result
}
function renderPng(size) {
  const stride = size * 4 + 1
  const pixels = Buffer.alloc(stride * size)
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const sum = [0, 0, 0]
      let count = 0
      for (const u of [0.25, 0.75]) {
        for (const v of [0.25, 0.75]) {
          const rgb = sample((col + u) * 128 / size, (row + v) * 128 / size)
          if (!rgb) continue
          for (let c = 0; c < 3; c++) sum[c] += rgb[c]
          count++
        }
      }
      if (count === 0) continue
      const offset = row * stride + 1 + col * 4
      for (let c = 0; c < 3; c++) pixels[offset + c] = Math.round(sum[c] / count)
      pixels[offset + 3] = Math.round(255 * count / 4)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)),
  ])
}

for (const dir of ['public', 'build']) mkdirSync(new URL(dir, root), { recursive: true })
for(const [density,size] of Object.entries({mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192})){
  const mip=new URL(`android/app/src/main/res/mipmap-${density}/`,root)
  for(const icon of ['ic_launcher','ic_launcher_round','ic_launcher_foreground'])writeFileSync(new URL(icon+'.png',mip),renderPng(icon.endsWith('foreground')?size*2.25:size))
}
writeFileSync(new URL('public/icon.svg', root), svg)
for (const size of [192, 512]) {
  const image = renderPng(size)
  writeFileSync(new URL(`public/icon-${size}.png`, root), image)
  if (size === 512) writeFileSync(new URL('build/icon.png', root), image)
}
console.log('已生成应用图标', fileURLToPath(new URL('build/icon.png', root)))
