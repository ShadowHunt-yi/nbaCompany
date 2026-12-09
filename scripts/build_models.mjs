#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'scripts', 'models');
const OUT_DIR = path.join(ROOT, 'public', 'assets', 'models');
const SCULTA_BIN = path.join(ROOT, 'node_modules', '.bin', 'sculta-3d');

const previewDir = process.env.SCULTA_PREVIEW_DIR || '';
fs.mkdirSync(OUT_DIR, { recursive: true });
if (previewDir) fs.mkdirSync(previewDir, { recursive: true });

const files = fs
  .readdirSync(SRC_DIR)
  .filter((f) => f.endsWith('.sculta'))
  .sort();

for (const file of files) {
  const base = file.replace(/\.sculta$/, '');
  const srcPath = path.join(SRC_DIR, file);
  const glbPath = path.join(OUT_DIR, `${base}.glb`);
  const args = ['eval', '--scene', '--strict', '--out', glbPath];
  if (previewDir) {
    args.push('--render', path.join(previewDir, `preview-${base}.png`), '--view', 'quad', '--size', '512');
  }
  args.push(srcPath);
  const out = execFileSync(SCULTA_BIN, args, { encoding: 'utf8' });
  const sizeKb = (fs.statSync(glbPath).size / 1024).toFixed(1);
  console.log(`[sculta] ${base}.glb (${sizeKb} KB) -> ${out.split('\n')[0]}`);
}
