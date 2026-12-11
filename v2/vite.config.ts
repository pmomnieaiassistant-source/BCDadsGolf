import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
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
/** Which web build this is: the commit it came from and when it was built (shown at the bottom of Home). */
function commitId(): string {
  const v = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (v) return v.slice(0, 7);
  try { return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'local'; }
}

export default defineConfig({
  define: { __PRESS_BUILD__: JSON.stringify({ commit: commitId(), at: new Date().toISOString() }) },
  base: process.env.PRESS_BASE ?? './',
  plugins: [react(), serviceWorker()],
  build: { outDir: 'dist', sourcemap: true, target: 'es2022' },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], environment: 'node', testTimeout: 30_000, hookTimeout: 30_000 }, // real-Postgres tests run several databases at once
});
