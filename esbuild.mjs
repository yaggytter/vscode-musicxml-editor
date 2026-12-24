import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const common = { bundle: true, minify: true, sourcemap: true, logLevel: 'warning' };

await rm('dist', { recursive: true, force: true });
await mkdir('dist/webview', { recursive: true });
await Promise.all([
  build({ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'] }),
  build({ ...common, entryPoints: ['src/webview/main.ts', 'src/webview/renderWorker.ts'], outdir: 'dist/webview', platform: 'browser', format: 'iife', target: 'chrome128' }),
  cp('src/webview/preview.css', 'dist/webview/preview.css'),
  // LGPL-3.0: shipped as a separate, unmodified file. See THIRD_PARTY_NOTICES.md.
  cp('node_modules/verovio/dist/verovio-toolkit-wasm.js', 'dist/webview/verovio-toolkit-wasm.js'),
]);
