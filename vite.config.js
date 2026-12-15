import { defineConfig } from 'vite';

export default defineConfig({
  base: '/build/',
  publicDir: false,
  build: {
    outDir: 'public/build',
    rollupOptions: {
      input: 'resources/js/main.js',
      output: {
        entryFileNames: 'game.js',
        assetFileNames: asset => asset.names.some(name => name.endsWith('.wasm'))
          ? 'drive-[hash][extname]' : 'game[extname]',
      },
    },
  },
});
