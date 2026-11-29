import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { existsSync, readFileSync } from 'fs';
import { defineConfig, type Plugin } from 'vite';

// The app shows its version (from package.json) in the top-right menu
const appVersion: string = JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')).version;

/**
 * The face detector's WASM (auto-reframe) ships with the app so it works offline: served at /mediapipe/
 * from node_modules in dev, written into dist/mediapipe/ by the build. Only the SIMD build is shipped
 * (every current Chromium and Electron has WASM SIMD).
 */
const MEDIAPIPE_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
const mediapipeDir = path.resolve(import.meta.dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
function mediapipeWasm(): Plugin {
  return {
    name: 'mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use('/mediapipe', (req, res, next) => {
        const name = (req.url || '').split('?')[0].replace(/^\//, '');
        if (!MEDIAPIPE_FILES.includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(path.join(mediapipeDir, name)));
      });
    },
    generateBundle() {
      for (const name of MEDIAPIPE_FILES) {
        const file = path.join(mediapipeDir, name);
        if (!existsSync(file)) this.error(`Missing ${file}: run npm ci`);
        this.emitFile({ type: 'asset', fileName: `mediapipe/${name}`, source: readFileSync(file) });
      }
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [
      react(),
      tailwindcss(),
      mediapipeWasm(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      // The app writes job files (captions, transcripts, SRT) into data/ and uploads/ while you edit;
      // watching them made Vite reload the whole page on every caption drag.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : { ignored: ['**/data/**', '**/uploads/**', '**/dist/**', '**/dist-server/**', '**/dist-desktop/**'] },
    },
  };
});
