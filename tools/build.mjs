import { build } from 'esbuild';
const common = { bundle: true, format: 'esm', target: 'chrome120', sourcemap: !process.argv.includes('--min'), logLevel: 'info', minify: process.argv.includes('--min') };
await build({ ...common, entryPoints: ['src/app.js'], outfile: 'public/dist/app.js' });
await build({ ...common, entryPoints: ['src/engine/worker.js'], outfile: 'public/dist/worker.js' });
