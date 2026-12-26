import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const gitHash = (() => {
  try { return execSync('git rev-parse --short HEAD').toString().trim() } catch { return 'dev' }
})()
const gitBranch = (() => {
  try { return execSync('git rev-parse --abbrev-ref HEAD').toString().trim() } catch { return 'unknown' }
})()
const gitSubject = (() => {
  try { return execSync('git log -1 --pretty=%s').toString().trim() } catch { return '' }
})()

// Writes sw.js (scripts/sw.template.js) with the files of this build, so the
// app opens without a connection. The admin panel and the Windows flags font
// are left out: they are kept only once used.
function serviceWorker(): Plugin {
  return {
    name: 'babelcart-sw',
    apply: 'build',
    writeBundle(options, bundle) {
      const dir = options.dir ?? 'dist'
      const files = Object.keys(bundle)
        .filter(f => /\.(js|css|woff2)$/.test(f) && !/AdminPage|TwemojiCountryFlags/.test(f)).sort()
      const entry = Object.values(bundle).find(c => c.type === 'chunk' && c.isEntry)?.fileName
      if (!entry) throw new Error('sw.js: no entry file')
      const template = readFileSync('scripts/sw.template.js', 'utf8')
      const version = createHash('sha1').update(template + files.join() + readFileSync(join(dir, 'index.html'), 'utf8')).digest('hex').slice(0, 12)
      writeFileSync(join(dir, 'sw.js'), template
        .replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files)).replace('__ENTRY__', entry))
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  base: '/ShoppingList/',
  define: {
    __BUILD_HASH__: JSON.stringify(gitHash),
    __BUILD_BRANCH__: JSON.stringify(gitBranch),
    __BUILD_SUBJECT__: JSON.stringify(gitSubject),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  },
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/pocketbase/')) return 'pocketbase'
          if (id.includes('node_modules/react-dom/')) return 'react-dom'
          if (id.includes('node_modules/react/')) return 'react'
          return undefined
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
})
