// vite.config.js

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { renameSync } from 'node:fs'
import { resolve } from 'node:path'
import { adminManual } from './docs/manuals/source/vite-manual.mjs'

function renderXTemplate() {
  return {
    name: 'renderx-template',
    apply: 'build',

    writeBundle(output) {
      renameSync(
        resolve(output.dir ?? 'dist', 'index.html'),
        resolve(output.dir ?? 'dist', 'renderx-template.html')
      )

      console.log(
        '[RenderX] HTML template generated'
      )
    }
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    adminManual(),
    renderXTemplate()
  ],

  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  },

  optimizeDeps: {
    include: ['pdfjs-dist'],
  },

  worker: {
    format: 'es',
  },
})
