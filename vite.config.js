// vite.config.js

import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { renameSync } from 'node:fs'
import { resolve } from 'node:path'
import { adminManual } from './docs/manuals/source/vite-manual.mjs'
import { offlineBookAssets } from './booksenginex/offline-build.mjs'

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

const publicClientKeys = [
  'VITE_API_URL',
  'VITE_BOOKS_ENGINE_ENABLED',
  'VITE_BLOG_API_URL',
  'VITE_CLOUDFLARE_WORKER_URL',
  'VITE_CLOUDINARY_CLOUD_NAME',
  'VITE_D1_API_URL',
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_GOOGLE_CLIENT_ID',
  'VITE_LOGS_SHEET_API_URL',
  'VITE_NOTIFICATION_API_URL',
  'VITE_RAZORPAY_KEY_ID',
  'VITE_SHEET_API_URL',
]

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const define = Object.fromEntries(publicClientKeys.map(key => [
    `import.meta.env.${key}`,
    JSON.stringify(env[key]) ?? 'undefined',
  ]))
  const offlineBooks = env.VITE_BOOKS_ENGINE_ENABLED === 'true'

  return {
    envPrefix: [],
    define,
    plugins: [
      react(),
      tailwindcss(),
      adminManual(),
      renderXTemplate(),
      ...(offlineBooks ? [offlineBookAssets()] : []),
    ],
    ...(offlineBooks ? { build: { rolldownOptions: { input: {
      main: resolve('index.html'), offline: resolve('books/offline/index.html'),
    } } } } : {}),

    server: {
      proxy: {
        // The Vite-only admin upload API is hosted by the Cloudflare frontend
        // Worker. Keep this route independent from the optional local Vercel
        // API server used by the rest of the application.
        '/api/file-admin': {
          target: (env.VITE_ADMIN_API_PROXY_TARGET || 'https://onlibry-web.mdhabibul12212141.workers.dev').replace(/\/+$/, ''),
          changeOrigin: true,
          secure: true,
        },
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
  }
})
