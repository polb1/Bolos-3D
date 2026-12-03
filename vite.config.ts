import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } } },
  build: {
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: { manualChunks: { three: ['three'], rapier: ['@dimforge/rapier3d-compat'] } },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.mjs'] },
});
