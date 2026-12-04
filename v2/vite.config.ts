import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static build. BASE is configurable so the app can live under a GitHub Pages subpath
// (for example /BCDadsGolf/v2/) or at a domain root. Routing uses the URL hash, so deep links survive reloads.
export default defineConfig({
  base: process.env.PRESS_BASE ?? './',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: true, target: 'es2022' },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], environment: 'node', testTimeout: 30_000, hookTimeout: 30_000 }, // real-Postgres tests run several databases at once
});
