import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte()],
  server: {
    // Windowsキャプチャアプリの「キャラクター管理ツールを開く」と同じ接続先にする。
    port: 5183,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
  },
})
