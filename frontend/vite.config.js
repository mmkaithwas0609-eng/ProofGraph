import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Port 5173 is fixed because the backend's CORS rule allows exactly this origin.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{js,jsx}'],
    coverage: { include: ['src/**'], reporter: ['text'] },
  },
});
