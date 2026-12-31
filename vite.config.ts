import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL('./web', import.meta.url)),
  base: './',
  plugins: [react(), {
    name: 'callpilot-api',
    apply: 'serve',
    transformIndexHtml(html, context) {
      return mode !== 'demo' && context.server ? html.replace('<html ', '<html data-api="true" ') : html
    },
  }],
  // Let esbuild strip Zod's prose about PURE annotations before Rollup parses it.
  esbuild: { include: [/\.(m?ts|[jt]sx)$/, /\/zod\/v4\/core\/(regexes|util)\.js$/], exclude: [] },
  cacheDir: '/tmp/callpilot-vite',
  server: {
    fs: { allow: ['.', '../node_modules', '../shared', '../server'] },
    proxy: mode === 'demo' ? undefined : { '/api': 'http://127.0.0.1:3000' },
  },
  build: { outDir: '../dist/web', emptyOutDir: true }
}))
