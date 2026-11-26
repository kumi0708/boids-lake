import { defineConfig } from 'vitest/config';

// `base: './'` keeps every asset URL relative, so the same build works on
// GitHub Pages (served from /boids-lake/) and from any local static server.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
