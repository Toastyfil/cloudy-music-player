import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import electron from 'vite-plugin-electron/simple';
import { fileURLToPath, URL } from 'node:url';

// Previewing the renderer in a plain browser (CLOUDY_NO_ELECTRON=1) skips the
// Electron plugin entirely: there is no binary to launch, and a rebuild of the
// main process would try to launch one anyway.
const rendererOnly = Boolean(process.env.CLOUDY_NO_ELECTRON);

/**
 * Font scale (Settings → Interface) multiplies typography only.
 *
 * Every `font-size` becomes `calc(<size> * var(--font-scale))`, so the hundreds
 * of `text-[13px]` classes follow one variable while layout (paddings, widths,
 * rem spacing) stays exactly where it was. `zoom` on <html> is the separate
 * UI-scale control and keeps working independently.
 *
 * The same rewrite runs in dev and in the build, so what the dev server shows
 * is what ships.
 */
function rewriteFontSizes(css: string) {
  // Tailwind emits `font-size: var(--text-sm)` in dev and literal sizes in the
  // build, so every non-keyword value is wrapped rather than just px/rem/em.
  return css.replace(/font-size:([^;}]+)/g, (match, raw: string) => {
    const value = raw.trim();
    if (!value || value.includes('--font-scale')) return match;
    if (/^(inherit|initial|unset|revert|revert-layer)$/i.test(value)) return match;
    return `font-size:calc(${value} * var(--font-scale,1))`;
  });
}

/** Build: rewrite the emitted stylesheet once, after Tailwind has generated it. */
function fontScaleBuild() {
  return {
    name: 'cloudy-font-scale-build',
    enforce: 'post' as const,
    generateBundle(_options: unknown, bundle: Record<string, { type: string; fileName: string; source?: unknown }>) {
      for (const file of Object.values(bundle)) {
        if (file?.type !== 'asset' || !file.fileName.endsWith('.css') || typeof file.source !== 'string') continue;
        file.source = rewriteFontSizes(file.source);
      }
    },
  };
}

/**
 * Dev: the stylesheet is generated per request rather than bundled, so the
 * rewrite has to happen in the transform pipeline instead. `enforce: 'post'`
 * puts it after the Tailwind plugin, which is where the utilities exist.
 */
function fontScaleDev() {
  return {
    name: 'cloudy-font-scale-dev',
    apply: 'serve' as const,
    enforce: 'post' as const,
    transform(code: string, id: string) {
      const file = id.split('?')[0];
      if (!file.endsWith('.css') || file.includes('/node_modules/')) return null;
      // Depending on where this runs in the pipeline the stylesheet is either
      // CSS text or the JS module Vite wraps it in; `font-size:` only ever
      // appears in the CSS either way, so both shapes are rewritten.
      if (!code.includes('font-size')) return null;
      const next = rewriteFontSizes(code);
      return next === code ? null : { code: next, map: null };
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    fontScaleBuild(),
    fontScaleDev(),
    !rendererOnly &&
      electron({
        main: {
          entry: 'electron/main.ts',
          vite: {
            build: {
              outDir: 'dist-electron',
              rollupOptions: {
                external: ['better-sqlite3', 'discord-rpc', 'electron'],
              },
            },
          },
        },
        preload: {
          input: 'electron/preload.ts',
          vite: {
            build: {
              outDir: 'dist-electron',
              rollupOptions: {
                output: { format: 'cjs', entryFileNames: 'preload.cjs' },
              },
            },
          },
        },
      }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'chrome130',
    sourcemap: false,
  },
  server: {
    port: 5273,
    strictPort: false,
    // Lets a plain-browser preview reach the desktop service: the renderer
    // calls `/api/*` and Vite forwards it to the local catalog server.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3456',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
