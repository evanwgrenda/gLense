import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const distDir = path.join(__dirname, 'dist');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyStaticAssets(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  ensureDir(destDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyStaticAssets(srcPath, destPath);
    } else if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx')) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function build() {
  ensureDir(distDir);

  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(__dirname, 'src/main/index.ts')],
      outfile: path.join(distDir, 'main/index.js'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      external: ['electron'],
      sourcemap: true,
    }),
    esbuild.build({
      entryPoints: [path.join(__dirname, 'src/preload/index.ts')],
      outfile: path.join(distDir, 'preload/index.js'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      external: ['electron'],
      sourcemap: true,
    }),
    esbuild.build({
      entryPoints: [path.join(__dirname, 'src/renderer/hud/index.ts')],
      outfile: path.join(distDir, 'renderer/hud/index.js'),
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'chrome130',
      sourcemap: true,
    }),
    esbuild.build({
      entryPoints: [path.join(__dirname, 'src/renderer/overlay/index.ts')],
      outfile: path.join(distDir, 'renderer/overlay/index.js'),
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'chrome130',
      sourcemap: true,
    }),
  ]);

  copyStaticAssets(
    path.join(__dirname, 'src/renderer/hud'),
    path.join(distDir, 'renderer/hud')
  );
  copyStaticAssets(
    path.join(__dirname, 'src/renderer/overlay'),
    path.join(distDir, 'renderer/overlay')
  );

  const workletSrc = path.join(__dirname, 'src/renderer/live/pcm-worklet.js');
  if (fs.existsSync(workletSrc)) {
    const workletDestDir = path.join(distDir, 'renderer/live');
    ensureDir(workletDestDir);
    fs.copyFileSync(workletSrc, path.join(workletDestDir, 'pcm-worklet.js'));
  }

  // Compile lightweight native macOS CGEvent helper (incremental: skip if up-to-date)
  if (process.platform === 'darwin') {
    const swiftSrc = path.join(__dirname, 'scripts/macos-input.swift');
    const binDir = path.join(distDir, 'bin');
    const binOut = path.join(binDir, 'glense-input');
    if (fs.existsSync(swiftSrc)) {
      ensureDir(binDir);
      const needsCompile =
        !fs.existsSync(binOut) ||
        fs.statSync(swiftSrc).mtimeMs > fs.statSync(binOut).mtimeMs;
      if (needsCompile) {
        execFileSync('swiftc', ['-O', swiftSrc, '-o', binOut], {
          stdio: 'inherit',
        });
      }
    }
  }

  console.log('Built Glense -> dist/');
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
