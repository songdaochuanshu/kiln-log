import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// Include Vite's hashed assets and the static icons in a single offline release.
function offline(): Plugin {
  return {
    name: 'kiln-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const worker = readFileSync('src/sw.js', 'utf8')
      const version = createHash('sha256').update(worker)
      const files = readdirSync('public')
      for (const file of files) version.update(file).update(readFileSync('public/' + file))
      for (const file of Object.values(bundle)) {
        files.push(file.fileName)
        version.update(file.fileName).update(file.type === 'chunk' ? file.code : file.source)
      }
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: worker.replace('__VERSION__', version.digest('hex').slice(0, 16))
          .replace('__FILES__', JSON.stringify(files)),
      })
    },
  }
}

export default defineConfig({ base: './', plugins: [vue(), offline()] })
