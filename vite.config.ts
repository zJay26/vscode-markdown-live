import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: { hmr: process.env.MARKDOWN_LIVE_E2E === '1' ? false : undefined, watch: { ignored: ['**/.local-test/**', '**/artifacts/**', '**/test-results/**'] } },
  build: { outDir: 'dist/webview', emptyOutDir: true, chunkSizeWarningLimit: 2000,
    rollupOptions: { output: { entryFileNames: 'main.js', assetFileNames: asset =>
      asset.names.includes('markdown-live-icon.png') ? 'assets/markdown-live-icon.png' : 'assets/[name]-[hash][extname]' } } },
});
