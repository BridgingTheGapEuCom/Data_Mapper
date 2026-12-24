import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  base: './',
  plugins: [vue()],
  // The checker and the examples are in the folder next to this one.
  server: { fs: { allow: ['..'] } },
  test: { include: ['tests/domain/**/*.test.ts'] },
});
