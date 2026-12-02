import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project-site URL:
// https://aarontanofficial.github.io/aarontanofficial-anubis-ai/
export default defineConfig({
  plugins: [react()],
  base: '/aarontanofficial-anubis-ai/',
});
