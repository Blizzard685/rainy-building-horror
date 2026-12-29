import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const HTML_PATH = path.resolve(here, '../雷雨夜老楼.html');

export function gameUrl(seed = 20261225, extra = '') {
  const base = pathToFileURL(HTML_PATH).href;
  return `${base}?test=1&seed=${seed}${extra}`;
}

export const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
export const CHROME_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'];
