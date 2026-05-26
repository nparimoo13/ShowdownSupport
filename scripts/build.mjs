#!/usr/bin/env node
// Builds all extension entries sequentially. Each entry is a separate Vite
// build because Chrome runs each script in its own context with no shared
// chunks.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

const ENTRIES = ['content', 'bridge', 'background', 'popup'];
const mode = process.argv.includes('--watch') ? 'watch' : 'build';
const isProd = process.argv.includes('--prod');

function run(entry) {
  return new Promise((resolveP, rejectP) => {
    const args = ['vite', mode];
    if (isProd) args.push('--mode', 'production');
    const child = spawn('npx', args, {
      cwd: root,
      stdio: 'inherit',
      shell: true,
      env: { ...process.env, ENTRY: entry },
    });
    child.on('exit', (code) => {
      if (code === 0) resolveP();
      else rejectP(new Error(`Build for ${entry} failed with code ${code}`));
    });
  });
}

for (const entry of ENTRIES) {
  console.log(`\n=== Building ${entry} ===`);
  await run(entry);
}

console.log('\nAll entries built successfully.');
