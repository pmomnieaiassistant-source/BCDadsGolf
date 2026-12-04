import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { swSource } from './src/pwa/swSource.ts';

/** Writes sw.js with the exact files of this build, versioned by their content, so a new build is noticed. */
function serviceWorker(): Plugin {
  return {
    name: 'press-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => f !== 'sw.js').sort();
      const h = createHash('sha256');
      for (const f of files) { const b = bundle[f]!; h.update(f); h.update(b.type === 'chunk' ? b.code : typeof b.source === 'string' ? b.source : Buffer.from(b.source)); }
      const publicFiles = ['manifest.webmanifest', 'icons/icon-32.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(h.digest('hex').slice(0, 12), [...new Set([...files, ...publicFiles])].filter((f) => f !== 'index.html')) });
    },
  };
}

// Static build. BASE is configurable so the app can live under a GitHub Pages subpath
// (for example /BCDadsGolf/v2/) or at a domain root. Routing uses the URL hash, so deep links survive reloads.
export default defineConfig({
  base: process.env.PRESS_BASE ?? './',
  plugins: [react(), serviceWorker()],
  build: { outDir: 'dist', sourcemap: true, target: 'es2022' },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], environment: 'node', testTimeout: 30_000, hookTimeout: 30_000 }, // real-Postgres tests run several databases at once
});
