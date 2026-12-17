import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The FHE SDK ships WebAssembly workers; keep them as separate assets and
// let Vite handle the .wasm imports instead of inlining them.
export default defineConfig({
  // Served from the root of its own domain, so the base path stays at root.
  base: '/',
  plugins: [react()],
  worker: { format: 'es' },
  optimizeDeps: {
    exclude: ['@fhevm/sdk'],
  },
});
