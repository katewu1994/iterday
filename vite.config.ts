import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  // Checkouts may share node_modules; keep dependency optimization local to each one.
  cacheDir: fileURLToPath(new URL('./.cache/vite', import.meta.url)),
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'firebase-firestore',
              test: /node_modules\/@firebase\/firestore/,
              priority: 30,
            },
            { name: 'firebase-auth', test: /node_modules\/@firebase\/auth/, priority: 25 },
            {
              name: 'mui',
              test: /node_modules\/(@mui|@emotion|@fortawesome)\//,
              priority: 15,
            },
            {
              name: 'react-vendor',
              test: /node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
