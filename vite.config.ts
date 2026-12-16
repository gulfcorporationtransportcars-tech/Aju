import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * `main.tsx` imports the app only after the device database has loaded (stores read their saved state
 * while their module is evaluated). This plugin lets the browser FETCH the app chunk and its imports
 * while the database opens — `modulepreload` downloads and parses without running anything.
 */
function preloadAppChunk(): Plugin {
  return {
    name: 'darwas-preload-app-chunk',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return [];
        const chunks = Object.values(bundle).filter((item) => item.type === 'chunk');
        const app = chunks.find((chunk) => chunk.facadeModuleId?.endsWith('/src/app/App.tsx'));
        if (!app) return [];
        const files = new Set<string>();
        const visit = (fileName: string) => {
          if (files.has(fileName)) return;
          const chunk = chunks.find((candidate) => candidate.fileName === fileName);
          if (chunk?.isEntry) return; // already loading as the page's script
          files.add(fileName);
          chunk?.imports.forEach(visit);
        };
        visit(app.fileName);
        return [...files].map((file) => ({
          tag: 'link',
          attrs: { rel: 'modulepreload', crossorigin: true, href: `/${file}` },
          injectTo: 'head' as const,
        }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadAppChunk()],
  // Lets several dev servers run side by side (each with its own dependency cache).
  cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // DARWAS_NO_HMR=1 (set for the end-to-end server): edits made while tests run never reload a page mid-test;
  // a new navigation still gets the latest code.
  server: { host: true, port: 5173, hmr: process.env.DARWAS_NO_HMR ? false : undefined },
  preview: { host: true, port: 4173 },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
    css: false,
    // The long random-sequence tests (fuzz, adversarial walks) take a few seconds on their own; on a busy
    // machine the 5-second default cuts them off. A real hang still fails, just later.
    testTimeout: 20_000,
  },
});
