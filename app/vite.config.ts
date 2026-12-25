import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  base: './',
  plugins: [vue()],
  // The conversions run in the background and load the YAML library only when it is needed.
  worker: { format: 'es' },
  // The checker and the examples are in the folder next to this one.
  server: { fs: { allow: ['..'] } },
  test: { include: ['tests/domain/**/*.test.ts'] },
});
