// Compresses all Tripo source GLBs from assets-src/models/oceanstar/ (preferring
// assets-src/models/oceanstar-hi/ when present, or applying Vlachos Cubic PN-Triangle
// curved subdivision for the 6 hero hi-poly assets when oceanstar-hi is absent) into
// public/models/oceanstar/ using @gltf-transform/cli (Draco geometry + lossless topology
// via --simplify false, 2048px WebP for the 6 hi-poly assets per A44 quality-first).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'assets-src/models/oceanstar');
const HI_SRC_DIR = path.join(ROOT, 'assets-src/models/oceanstar-hi');
const OUT_DIR = path.join(ROOT, 'public/models/oceanstar');
const MAX_TOTAL_BYTES = 14 * 1024 * 1024;
const MAX_SINGLE_BYTES = Math.floor(1.6 * 1024 * 1024);

export const HI_POLY_ASSETS = new Set([
  'rock-pitted-a.glb',
  'coral-orange.glb',
  'stone-emblem.glb',
  'plateau-a.glb',
  'cave-glow.glb',
  'stairs.glb',
]);

function readGlbTriangleCount(filePath) {
  const buf = readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  let tris = 0;
  for (const m of json.meshes || []) {
    for (const p of m.primitives || []) {
      if (p.indices != null) tris += json.accessors[p.indices].count / 3;
      else if (p.attributes?.POSITION != null) tris += json.accessors[p.attributes.POSITION].count / 3;
    }
  }
  return Math.round(tris);
}

/**
 * Vlachos (2001) Cubic PN-Triangle curved subdivision (1 level = 4x faces) on an uncompressed
 * single-primitive Tripo GLB. Welds normals by spatial position so UV seams never crack,
 * curves edge midpoints along vertex tangent planes to eliminate low-poly faceting (#03),
 * and preserves all materials/images/textures untouched.
 */
function subdivideGlbPnTriangles(srcPath, tmpOutPath) {
  const buf = readFileSync(srcPath);
  if (buf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error(`Not a valid GLB: ${srcPath}`);
  }
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeaderOff = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeaderOff);
  const bin = buf.subarray(binHeaderOff + 8, binHeaderOff + 8 + binLen);

  const prim = json.meshes[0].primitives[0];
  const getAccessorSlice = (accIdx) => {
    const acc = json.accessors[accIdx];
    const bv = json.bufferViews[acc.bufferView];
    const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const numComp = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : 4;
    const total = acc.count * numComp;
    if (acc.componentType === 5126) {
      return new Float32Array(bin.buffer, bin.byteOffset + start, total);
    }
    if (acc.componentType === 5125) {
      return new Uint32Array(bin.buffer, bin.byteOffset + start, total);
    }
    if (acc.componentType === 5123) {
      return new Uint16Array(bin.buffer, bin.byteOffset + start, total);
    }
    throw new Error(`Unsupported componentType ${acc.componentType}`);
  };

  const posIn = getAccessorSlice(prim.attributes.POSITION);
  const uvIn = getAccessorSlice(prim.attributes.TEXCOORD_0);
  const idxIn = getAccessorSlice(prim.indices);
  const vCount = posIn.length / 3;
  const triCount = idxIn.length / 3;

  // 1) Compute area-weighted smooth normals welded by spatial position (keeps UV seams watertight!)
  const posKey = (x, y, z) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  const weldAccum = new Map();
  const vKeys = new Array(vCount);
  for (let i = 0; i < vCount; i++) {
    const k = posKey(posIn[i * 3], posIn[i * 3 + 1], posIn[i * 3 + 2]);
    vKeys[i] = k;
    if (!weldAccum.has(k)) weldAccum.set(k, [0, 0, 0]);
  }
  for (let t = 0; t < triCount; t++) {
    const a = idxIn[t * 3];
    const b = idxIn[t * 3 + 1];
    const c = idxIn[t * 3 + 2];
    const ax = posIn[a * 3], ay = posIn[a * 3 + 1], az = posIn[a * 3 + 2];
    const ux = posIn[b * 3] - ax, uy = posIn[b * 3 + 1] - ay, uz = posIn[b * 3 + 2] - az;
    const vx = posIn[c * 3] - ax, vy = posIn[c * 3 + 1] - ay, vz = posIn[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const vi of [a, b, c]) {
      const acc = weldAccum.get(vKeys[vi]);
      acc[0] += nx;
      acc[1] += ny;
      acc[2] += nz;
    }
  }
  const smoothN = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const acc = weldAccum.get(vKeys[i]);
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    smoothN[i * 3] = acc[0] / len;
    smoothN[i * 3 + 1] = acc[1] / len;
    smoothN[i * 3 + 2] = acc[2] / len;
  }

  // 2) Subdivide every triangle into 4 curved PN-triangles
  const outPos = Array.from(posIn);
  const outUv = Array.from(uvIn);
  const edgeCache = new Map();
  const outIdx = new Uint32Array(triCount * 4 * 3);
  const pnStrength = 0.85; // slightly damped cubic Bézier curvature prevents silhouette overshoot

  const getMidpoint = (i0, i1) => {
    const lo = i0 < i1 ? i0 : i1;
    const hi = i0 < i1 ? i1 : i0;
    const key = `${lo}_${hi}`;
    const hit = edgeCache.get(key);
    if (hit !== undefined) return hit;

    const p0x = posIn[i0 * 3], p0y = posIn[i0 * 3 + 1], p0z = posIn[i0 * 3 + 2];
    const p1x = posIn[i1 * 3], p1y = posIn[i1 * 3 + 1], p1z = posIn[i1 * 3 + 2];
    const n0x = smoothN[i0 * 3], n0y = smoothN[i0 * 3 + 1], n0z = smoothN[i0 * 3 + 2];
    const n1x = smoothN[i1 * 3], n1y = smoothN[i1 * 3 + 1], n1z = smoothN[i1 * 3 + 2];

    const dx = p1x - p0x, dy = p1y - p0y, dz = p1z - p0z;
    const w01 = (dx * n0x + dy * n0y + dz * n0z) * pnStrength;
    const w10 = (-dx * n1x - dy * n1y - dz * n1z) * pnStrength;

    // Cubic PN-triangle edge control points b210, b120 evaluated at t=0.5:
    // M = 0.5*(P0 + P1) - 0.125*(w01*N0 + w10*N1)
    const mx = 0.5 * (p0x + p1x) - 0.125 * (w01 * n0x + w10 * n1x);
    const my = 0.5 * (p0y + p1y) - 0.125 * (w01 * n0y + w10 * n1y);
    const mz = 0.5 * (p0z + p1z) - 0.125 * (w01 * n0z + w10 * n1z);

    const u = 0.5 * (uvIn[i0 * 2] + uvIn[i1 * 2]);
    const v = 0.5 * (uvIn[i0 * 2 + 1] + uvIn[i1 * 2 + 1]);

    const newIdx = outPos.length / 3;
    outPos.push(mx, my, mz);
    outUv.push(u, v);
    edgeCache.set(key, newIdx);
    return newIdx;
  };

  let ptr = 0;
  for (let t = 0; t < triCount; t++) {
    const a = idxIn[t * 3];
    const b = idxIn[t * 3 + 1];
    const c = idxIn[t * 3 + 2];
    const ab = getMidpoint(a, b);
    const bc = getMidpoint(b, c);
    const ca = getMidpoint(c, a);
    outIdx[ptr++] = a; outIdx[ptr++] = ab; outIdx[ptr++] = ca;
    outIdx[ptr++] = ab; outIdx[ptr++] = b; outIdx[ptr++] = bc;
    outIdx[ptr++] = ca; outIdx[ptr++] = bc; outIdx[ptr++] = c;
    outIdx[ptr++] = ab; outIdx[ptr++] = bc; outIdx[ptr++] = ca;
  }

  // 3) Recompute smooth area-weighted welded normals on the subdivided high-poly mesh
  const newVCount = outPos.length / 3;
  const outPosF32 = new Float32Array(outPos);
  const outUvF32 = new Float32Array(outUv);
  const newWeld = new Map();
  const newKeys = new Array(newVCount);
  const minP = [Infinity, Infinity, Infinity];
  const maxP = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < newVCount; i++) {
    const x = outPosF32[i * 3], y = outPosF32[i * 3 + 1], z = outPosF32[i * 3 + 2];
    if (x < minP[0]) minP[0] = x; if (x > maxP[0]) maxP[0] = x;
    if (y < minP[1]) minP[1] = y; if (y > maxP[1]) maxP[1] = y;
    if (z < minP[2]) minP[2] = z; if (z > maxP[2]) maxP[2] = z;
    const k = posKey(x, y, z);
    newKeys[i] = k;
    if (!newWeld.has(k)) newWeld.set(k, [0, 0, 0]);
  }
  const newTriCount = outIdx.length / 3;
  for (let t = 0; t < newTriCount; t++) {
    const a = outIdx[t * 3], b = outIdx[t * 3 + 1], c = outIdx[t * 3 + 2];
    const ax = outPosF32[a * 3], ay = outPosF32[a * 3 + 1], az = outPosF32[a * 3 + 2];
    const ux = outPosF32[b * 3] - ax, uy = outPosF32[b * 3 + 1] - ay, uz = outPosF32[b * 3 + 2] - az;
    const vx = outPosF32[c * 3] - ax, vy = outPosF32[c * 3 + 1] - ay, vz = outPosF32[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const vi of [a, b, c]) {
      const acc = newWeld.get(newKeys[vi]);
      acc[0] += nx;
      acc[1] += ny;
      acc[2] += nz;
    }
  }
  const outNorF32 = new Float32Array(newVCount * 3);
  for (let i = 0; i < newVCount; i++) {
    const acc = newWeld.get(newKeys[i]);
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    outNorF32[i * 3] = acc[0] / len;
    outNorF32[i * 3 + 1] = acc[1] / len;
    outNorF32[i * 3 + 2] = acc[2] / len;
  }

  // 4) Rebuild binary buffer preserving all image bufferViews untouched + appending new geometry views
  const chunks = [];
  let byteCursor = 0;
  const appendAligned = (dataBuf) => {
    const pad = (4 - (byteCursor % 4)) % 4;
    if (pad > 0) {
      chunks.push(Buffer.alloc(pad));
      byteCursor += pad;
    }
    const offset = byteCursor;
    chunks.push(dataBuf);
    byteCursor += dataBuf.byteLength;
    return { offset, length: dataBuf.byteLength };
  };

  // Preserve non-geometry bufferViews (images/textures) verbatim
  const usedImgBvs = new Set((json.images || []).map((im) => im.bufferView).filter((v) => v != null));
  const newBufferViews = [];
  const oldToNewBv = new Map();
  for (const bvIdx of usedImgBvs) {
    const bv = json.bufferViews[bvIdx];
    const start = bv.byteOffset || 0;
    const slice = Buffer.from(bin.subarray(start, start + bv.byteLength));
    const { offset, length } = appendAligned(slice);
    oldToNewBv.set(bvIdx, newBufferViews.length);
    newBufferViews.push({ buffer: 0, byteOffset: offset, byteLength: length });
  }
  for (const im of json.images || []) {
    if (im.bufferView != null && oldToNewBv.has(im.bufferView)) {
      im.bufferView = oldToNewBv.get(im.bufferView);
    }
  }

  const posBuf = Buffer.from(outPosF32.buffer, outPosF32.byteOffset, outPosF32.byteLength);
  const norBuf = Buffer.from(outNorF32.buffer, outNorF32.byteOffset, outNorF32.byteLength);
  const uvBuf = Buffer.from(outUvF32.buffer, outUvF32.byteOffset, outUvF32.byteLength);
  const idxBuf = Buffer.from(outIdx.buffer, outIdx.byteOffset, outIdx.byteLength);

  const bvPos = newBufferViews.length;
  const posMeta = appendAligned(posBuf);
  newBufferViews.push({ buffer: 0, byteOffset: posMeta.offset, byteLength: posMeta.length, target: 34962 });

  const bvNor = newBufferViews.length;
  const norMeta = appendAligned(norBuf);
  newBufferViews.push({ buffer: 0, byteOffset: norMeta.offset, byteLength: norMeta.length, target: 34962 });

  const bvUv = newBufferViews.length;
  const uvMeta = appendAligned(uvBuf);
  newBufferViews.push({ buffer: 0, byteOffset: uvMeta.offset, byteLength: uvMeta.length, target: 34962 });

  const bvIdx = newBufferViews.length;
  const idxMeta = appendAligned(idxBuf);
  newBufferViews.push({ buffer: 0, byteOffset: idxMeta.offset, byteLength: idxMeta.length, target: 34963 });

  const padEnd = (4 - (byteCursor % 4)) % 4;
  if (padEnd > 0) {
    chunks.push(Buffer.alloc(padEnd));
    byteCursor += padEnd;
  }
  const fullBin = Buffer.concat(chunks);

  json.bufferViews = newBufferViews;
  json.buffers = [{ byteLength: fullBin.byteLength }];
  json.accessors = [
    { bufferView: bvPos, componentType: 5126, count: newVCount, type: 'VEC3', min: minP, max: maxP },
    { bufferView: bvNor, componentType: 5126, count: newVCount, type: 'VEC3' },
    { bufferView: bvUv, componentType: 5126, count: newVCount, type: 'VEC2' },
    { bufferView: bvIdx, componentType: 5125, count: outIdx.length, type: 'SCALAR' },
  ];
  prim.attributes = { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 };
  prim.indices = 3;

  const jsonRaw = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonChunk = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;

  const totalLen = 12 + 8 + jsonChunk.byteLength + 8 + fullBin.byteLength;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0); // 'glTF'
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(jsonChunk.byteLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // 'JSON'
  jsonChunk.copy(out, 20);
  const binOff = 20 + jsonChunk.byteLength;
  out.writeUInt32LE(fullBin.byteLength, binOff);
  out.writeUInt32LE(0x004e4942, binOff + 4); // 'BIN\0'
  fullBin.copy(out, binOff + 8);
  writeFileSync(tmpOutPath, out);
  return newTriCount;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(SRC_DIR)) {
    console.error(`Source directory missing: ${SRC_DIR}`);
    process.exit(1);
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const onlyHi = process.argv.includes('--hi-only');
  const files = readdirSync(SRC_DIR)
    .filter((f) => f.endsWith('.glb'))
    .sort();

  const tmpDir = path.join(os.tmpdir(), `os-hi-subdiv-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });

  const existingManifest = existsSync(path.join(OUT_DIR, 'manifest.json'))
    ? JSON.parse(readFileSync(path.join(OUT_DIR, 'manifest.json'), 'utf8'))
    : null;
  const existingByFile = new Map((existingManifest?.assets || []).map((a) => [a.file, a]));

  const rows = [];
  let totalSrc = 0;
  let totalOut = 0;

  try {
    for (const file of files) {
      const isHiTarget = HI_POLY_ASSETS.has(file);
      const outPath = path.join(OUT_DIR, file);
      const hiSrcPath = path.join(HI_SRC_DIR, file);
      const baseSrcPath = path.join(SRC_DIR, file);

      if (onlyHi && !isHiTarget && existsSync(outPath)) {
        const prev = existingByFile.get(file);
        const srcBytes = prev?.srcBytes ?? statSync(baseSrcPath).size;
        const outBytes = statSync(outPath).size;
        const triangles = readGlbTriangleCount(outPath);
        totalSrc += srcBytes;
        totalOut += outBytes;
        rows.push({
          file,
          srcBytes,
          outBytes,
          ratio: ((1 - outBytes / srcBytes) * 100).toFixed(1),
          triangles,
          hiRes: false,
          source: 'oceanstar',
        });
        continue;
      }

      let compressInput = baseSrcPath;
      let sourceKind = 'oceanstar';
      if (isHiTarget && existsSync(hiSrcPath)) {
        compressInput = hiSrcPath;
        sourceKind = 'oceanstar-hi';
      } else if (isHiTarget) {
        const subPath = path.join(tmpDir, file);
        subdivideGlbPnTriangles(baseSrcPath, subPath);
        compressInput = subPath;
        sourceKind = 'pn-subdiv-hi';
      }

      const srcBytes = statSync(compressInput).size;
      const texSize = isHiTarget ? '2048' : '1024';
      execFileSync(
        'npx',
        [
          '-y',
          '@gltf-transform/cli',
          'optimize',
          compressInput,
          outPath,
          '--simplify',
          'false',
          '--compress',
          'draco',
          '--texture-compress',
          'webp',
          '--texture-size',
          texSize,
          '--no-palette',
        ],
        { stdio: 'pipe' },
      );

      const outBytes = statSync(outPath).size;
      const triangles = readGlbTriangleCount(outPath);
      totalSrc += srcBytes;
      totalOut += outBytes;
      const ratio = ((1 - outBytes / srcBytes) * 100).toFixed(1);
      rows.push({
        file,
        srcBytes,
        outBytes,
        ratio,
        triangles,
        hiRes: isHiTarget,
        source: sourceKind,
      });
      console.log(
        `${file.padEnd(20)} [${sourceKind.padEnd(12)}] ${String(triangles).padStart(6)} tris  ${(srcBytes / 1024).toFixed(1).padStart(8)} KB -> ${(outBytes / 1024).toFixed(1).padStart(7)} KB  (-${ratio}%)`,
      );
      if (outBytes > MAX_SINGLE_BYTES) {
        console.error(`FAIL: ${file} (${outBytes} B) exceeds 1.6 MB single-file budget`);
        process.exit(1);
      }
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('─'.repeat(78));
  console.log(
    `TOTAL (${files.length} files): ${(totalSrc / 1024 / 1024).toFixed(2)} MB -> ${(totalOut / 1024 / 1024).toFixed(2)} MB`,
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
        hiPolyCount: rows.filter((r) => r.hiRes).length,
        totalSrcBytes: totalSrc,
        totalOutBytes: totalOut,
        assets: rows,
      },
      null,
      2,
    ) + '\n',
  );
  console.log('COMPRESSION OK');
}
