import { buildSync } from 'esbuild';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const outJs = path.join(dir, 'bundle.js');

// Cross-platform bundle via esbuild JS API (no hardcoded win32-x64 exe path)
buildSync({
  entryPoints: [path.join(dir, 'src', 'main.js')],
  bundle: true,
  loader: { '.webp': 'dataurl' },
  format: 'iife',
  target: 'es2020',
  outfile: outJs,
  legalComments: 'none',
  logLevel: 'warning'
});

// Escape closing script tags inside inlined JS so single-file HTML never breaks early
const js = fs.readFileSync(outJs, 'utf8').replace(/<\/script/gi, '<\\/script');
const tpl = fs.readFileSync(path.join(dir, 'src', 'template.html'), 'utf8');
if (!tpl.includes('/*__BUNDLE__*/')) throw new Error('Template missing /*__BUNDLE__*/ placeholder');
const css = fs.readFileSync(path.join(dir, 'src', 'noir.css'), 'utf8');
const html = tpl.replace('/*__NOIR__*/', () => css).replace('/*__BUNDLE__*/', () => js);

const outHtml = path.join(dir, '雷雨夜老楼.html');
fs.writeFileSync(outHtml, html);
console.log('Built single-file HTML:', outHtml, '(' + Buffer.byteLength(html, 'utf8') + ' bytes)');
