import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');

mkdirSync(dist, { recursive: true });

const files = [
  'manifest.json',
  'background.js',
  'content.js',
  'geo-spoof.js',
  'popup.html',
  'popup.js',
];

for (const file of files) {
  const source = resolve(root, file);
  if (!existsSync(source)) {
    throw new Error(`Missing extension file: ${file}`);
  }
  copyFileSync(source, resolve(dist, file));
}

cpSync(resolve(root, 'icons'), resolve(dist, 'icons'), { recursive: true });
