import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { copyFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function copyDir(src: string, dest: string) {
  if (!existsSync(dest)) mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const s = join(src, entry);
    const d = join(dest, entry);
    if (statSync(s).isDirectory()) copyDir(s, d);
    else copyFileSync(s, d);
  }
}

const copyPublic = () => ({
  name: 'copy-public',
  closeBundle() {
    const pub = resolve(__dirname, 'public');
    const dist = resolve(__dirname, 'dist');
    if (existsSync(pub)) copyDir(pub, dist);
  },
});

/**
 * Chrome extension entries cannot share runtime chunks because each script
 * (content, bridge, background, popup) is loaded in its own context. We
 * build each entry in a separate Vite invocation using lib mode, selected
 * via the ENTRY env var by scripts/build.mjs.
 */
type EntryName = 'content' | 'bridge' | 'background' | 'popup';

const ENTRIES: Record<EntryName, { input: string; format: 'iife' | 'es'; name?: string }> = {
  content: { input: 'src/content/index.ts', format: 'iife', name: 'ShowdownSupportContent' },
  bridge: { input: 'src/bridge/injected.ts', format: 'iife', name: 'ShowdownSupportBridge' },
  background: { input: 'src/background/service-worker.ts', format: 'es' },
  popup: { input: 'src/popup/popup.ts', format: 'iife', name: 'ShowdownSupportPopup' },
};

export default defineConfig(({ mode }) => {
  const entryName = (process.env.ENTRY ?? 'content') as EntryName;
  const entry = ENTRIES[entryName];
  if (!entry) throw new Error(`Unknown ENTRY: ${entryName}`);

  const isFirst = entryName === 'content';

  return {
    plugins: entryName === 'popup' ? [copyPublic()] : [],
    build: {
      emptyOutDir: isFirst,
      target: 'es2022',
      sourcemap: mode !== 'production',
      minify: mode === 'production',
      lib: {
        entry: resolve(__dirname, entry.input),
        name: entry.name ?? entryName,
        formats: [entry.format],
        fileName: () => `${entryName}.js`,
      },
      rollupOptions: {
        output: { inlineDynamicImports: true },
      },
    },
    resolve: {
      alias: { '@': resolve(__dirname, 'src') },
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(mode),
    },
  };
});
