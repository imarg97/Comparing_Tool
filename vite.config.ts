import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const now = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
const buildStamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

export default defineConfig({
  plugins: [react()],
  define: {
    __MDIFF_BUILD_STAMP__: JSON.stringify(buildStamp),
  },
  base: './',
  root: '.',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src/renderer'),
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
