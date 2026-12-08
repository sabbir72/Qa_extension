import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const ocrAssets = [
    {
      name: 'worker.min.js',
      source: path.resolve(__dirname, 'node_modules/tesseract.js/dist/worker.min.js'),
    },
    {
      name: 'tesseract-core-lstm.wasm.js',
      source: path.resolve(
        __dirname,
        'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js'
      ),
    },
    {
      name: 'tesseract-core-lstm.wasm',
      source: path.resolve(
        __dirname,
        'node_modules/tesseract.js-core/tesseract-core-lstm.wasm'
      ),
    },
  ];

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'serve-ocr-assets',
        configureServer(server) {
          server.middlewares.use('/ocr', (req, res, next) => {
            const requestedName = path.posix.basename(
              new URL(req.url || '/', 'http://localhost').pathname
            );
            const asset = ocrAssets.find(({ name }) => name === requestedName);
            if (!asset) {
              next();
              return;
            }

            res.setHeader(
              'Content-Type',
              requestedName.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'
            );
            fs.createReadStream(asset.source).on('error', next).pipe(res);
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          const ocrDir = path.resolve(distDir, 'ocr');
          fs.mkdirSync(ocrDir, { recursive: true });
          for (const asset of ocrAssets) {
            fs.copyFileSync(asset.source, path.resolve(ocrDir, asset.name));
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
