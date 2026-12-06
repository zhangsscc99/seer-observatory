// Compresses all Tripo source GLBs from assets-src/models/oceanstar/ into
// public/models/oceanstar/ using @gltf-transform/cli (Draco geometry + 1024px WebP textures,
// lossless topology via --simplify false) and enforces size budgets (<= 14 MB total, <= 1.6 MB each).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'assets-src/models/oceanstar');
const OUT_DIR = path.join(ROOT, 'public/models/oceanstar');
const MAX_TOTAL_BYTES = 14 * 1024 * 1024;
const MAX_SINGLE_BYTES = Math.floor(1.6 * 1024 * 1024);

if (!existsSync(SRC_DIR)) {
  console.error(`Source directory missing: ${SRC_DIR}`);
  process.exit(1);
}
mkdirSync(OUT_DIR, { recursive: true });

const files = readdirSync(SRC_DIR)
  .filter((f) => f.endsWith('.glb'))
  .sort();

const rows = [];
let totalSrc = 0;
let totalOut = 0;

for (const file of files) {
  const srcPath = path.join(SRC_DIR, file);
  const outPath = path.join(OUT_DIR, file);
  const srcBytes = statSync(srcPath).size;
  execFileSync(
    'npx',
    [
      '-y',
      '@gltf-transform/cli',
      'optimize',
      srcPath,
      outPath,
      '--simplify',
      'false',
      '--compress',
      'draco',
      '--texture-compress',
      'webp',
      '--texture-size',
      '1024',
      '--no-palette',
    ],
    { stdio: 'pipe' },
  );
  const outBytes = statSync(outPath).size;
  totalSrc += srcBytes;
  totalOut += outBytes;
  const ratio = ((1 - outBytes / srcBytes) * 100).toFixed(1);
  rows.push({ file, srcBytes, outBytes, ratio });
  console.log(
    `${file.padEnd(20)} ${(srcBytes / 1024).toFixed(1).padStart(8)} KB -> ${(outBytes / 1024).toFixed(1).padStart(7)} KB  (-${ratio}%)`,
  );
  if (outBytes > MAX_SINGLE_BYTES) {
    console.error(`FAIL: ${file} (${outBytes} B) exceeds 1.6 MB single-file budget`);
    process.exit(1);
  }
}

console.log('─'.repeat(60));
console.log(
  `TOTAL (${files.length} files): ${(totalSrc / 1024 / 1024).toFixed(2)} MB (${totalSrc} B) -> ${(totalOut / 1024 / 1024).toFixed(2)} MB (${totalOut} B)  (-${((1 - totalOut / totalSrc) * 100).toFixed(1)}%)`,
);

if (totalOut > MAX_TOTAL_BYTES) {
  console.error(`FAIL: total ${totalOut} B exceeds 14 MB budget`);
  process.exit(1);
}

writeFileSync(
  path.join(OUT_DIR, 'manifest.json'),
  JSON.stringify(
    {
      count: files.length,
      totalSrcBytes: totalSrc,
      totalOutBytes: totalOut,
      assets: rows,
    },
    null,
    2,
  ) + '\n',
);
console.log('COMPRESSION OK');
