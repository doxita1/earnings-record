import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import ts from 'typescript'
import { defineConfig, type Plugin } from 'vite'

function offlineAssets(): Plugin {
  return {
    name: 'miku-ledger-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const hash = createHash('sha256')
        const assets = Object.keys(bundle).filter(name => !name.endsWith('.map')).sort()
        for (const name of assets) {
          const file = bundle[name]
          hash.update(name).update(file.type === 'chunk' ? file.code : file.source)
        }
        for (const name of ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']) {
          assets.push(name)
          hash.update(readFileSync(resolve('public', name)))
        }
        const worker = readFileSync(resolve('scripts/offline-worker.ts'), 'utf8')
        const version = hash.update(worker).digest('hex').slice(0, 16)
        const source = worker
          .replace('__BUILD_VERSION__', version)
          .replace('/* __BUILD_ASSETS__ */ []', JSON.stringify(assets))
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
        })
      },
    },
  }
}

export default defineConfig({
  base: './',
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ }] } },
    },
  },
  plugins: [react(), tailwindcss(), offlineAssets()],
})
