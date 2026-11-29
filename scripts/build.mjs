import { rm } from 'node:fs/promises';
import { build } from 'esbuild';

const outdir = 'public/generated';
await rm(outdir, { recursive: true, force: true });
await build({
  entryPoints: ['src/app.js', 'src/pdf-worker.js'],
  outdir,
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
});
