import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const buildTime = Date.now().toString();
  const autoVersion = `1.0.${buildTime.slice(-6)}`;

  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'auto-version-manifest',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify({ version: autoVersion, buildTime }, null, 2),
          });
        },
      },
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        manifest: false,
        injectManifest: {
          maximumFileSizeToCacheInBytes: 500000,
          globPatterns: [
            'favicon.ico',
            'pwa-*.png',
            'maskable-icon-512x512.png',
            'apple-touch-icon.png',
            'manifest.json',
          ],
          globIgnores: ['**/index.html', '**/group1-shard*', '**/model.min-*'],
        },
      }),
    ],
    define: {
      'import.meta.env.VITE_BUILD_TIME': JSON.stringify(buildTime),
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(autoVersion),
    },
    build: {
      target: ['es2020', 'chrome87', 'safari14'],
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/three/') || id.includes('\\node_modules\\three\\')) {
              return 'vendor-three';
            }
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
