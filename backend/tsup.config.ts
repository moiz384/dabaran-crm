import { defineConfig } from 'tsup';

/** Production build: one ESM file in dist/, with @dabaran/shared bundled in (it ships as TS source). */
export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  target: 'node22',
  outDir: 'dist',
  clean: true,
  noExternal: ['@dabaran/shared'],
});
