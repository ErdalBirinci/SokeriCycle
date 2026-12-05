import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project site is served from /SokeriCycle/.
// The app uses a hash router, so deep links never require server rewrites.
export default defineConfig({
  base: '/SokeriCycle/',
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
