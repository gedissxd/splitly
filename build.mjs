// Builds the installable web app into dist/.  node build.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const V = Date.now().toString(36);
// SPLITLY_CONFIG=other-config.js OUT_DIR=somewhere node build.mjs  -> a test build that never touches src/config.js
const out = process.env.OUT_DIR || 'dist';
const configOverride = process.env.SPLITLY_CONFIG ? path.resolve(process.env.SPLITLY_CONFIG) : null;
// clear the old build but keep dist/.git (the checkout used to publish the gh-pages branch)
if (fs.existsSync(out)) for (const f of fs.readdirSync(out)) if (f !== '.git') fs.rmSync(`${out}/${f}`, { recursive: true, force: true });
fs.mkdirSync(`${out}/ocr/lang`, { recursive: true });
await build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', splitting: true, outdir: out, minify: true, target: ['safari15', 'chrome100'], entryNames: '[name]', chunkNames: 'chunks/[name]-[hash]',
  plugins: configOverride ? [{ name: 'config', setup(b) { b.onResolve({ filter: /^\.\/config\.js$/ }, () => ({ path: configOverride })); } }] : [] });
const sub = f => fs.readFileSync(f, 'utf8').replaceAll('__V__', V);
fs.writeFileSync(`${out}/index.html`, sub('src/index.html'));
fs.writeFileSync(`${out}/sw.js`, sub('src/sw.js'));
fs.copyFileSync('src/styles.css', `${out}/styles.css`);
fs.cpSync('public', out, { recursive: true });
const nm = 'node_modules';
fs.copyFileSync(`${nm}/tesseract.js/dist/tesseract.min.js`, `${out}/ocr/tesseract.min.js`);
fs.copyFileSync(`${nm}/tesseract.js/dist/worker.min.js`, `${out}/ocr/worker.min.js`);
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js']) fs.copyFileSync(`${nm}/tesseract.js-core/${f}`, `${out}/ocr/${f}`);
fs.copyFileSync(`${nm}/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz`, `${out}/ocr/lang/eng.traineddata.gz`);
fs.copyFileSync(`${nm}/@tesseract.js-data/lit/4.0.0_best_int/lit.traineddata.gz`, `${out}/ocr/lang/lit.traineddata.gz`);
fs.writeFileSync(`${out}/.nojekyll`, '');
console.log('built', V);

// `node build.mjs --publish` also copies the built app to the repo root,
// so GitHub Pages serves it from main / (root) as well as from gh-pages.
if (process.argv.includes('--publish') && out === 'dist') {
  for (const d of ['chunks', 'ocr', 'icons']) fs.rmSync(d, { recursive: true, force: true });
  fs.cpSync(out, '.', { recursive: true, filter: s => !s.includes('/.git') });
  console.log('published to repo root');
}
