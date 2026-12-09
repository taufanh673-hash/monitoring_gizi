import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || '/',
  server: {
    proxy: {
      // Use the API connected to the local PostgreSQL configured in server/.env.
      '/api': 'http://localhost:4000',
    },
  },
});
