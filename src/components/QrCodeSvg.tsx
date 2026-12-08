import QRCode from 'qrcode'
export function QrCodeSvg({value}:{value:string}) {
  const {size,data}=QRCode.create(value,{errorCorrectionLevel:'M'}).modules
  const pixels=Array.from(data,(bit,index)=>bit?`M${index%size+4} ${Math.floor(index/size)+4}h1v1h-1z`:'').join('')
  return <svg width="148" height="148" viewBox={`0 0 ${size+8} ${size+8}`} shapeRendering="crispEdges" role="img" aria-label="手机访问二维码"><rect width="100%" height="100%" fill="white"/><path d={pixels} fill="black"/></svg>
}
