import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Separate static build: no app entry, API config or service worker.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist-visual',
    target: 'es2022',
    rollupOptions: { input: resolve(process.cwd(), 'visual-preview.html') },
  },
});
