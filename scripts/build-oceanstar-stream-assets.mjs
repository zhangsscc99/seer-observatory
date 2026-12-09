// Bake the streamed cave mesh and its UV-preserving resident counterpart from the shipped GLB.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { Box3, BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const root = new URL('../', import.meta.url);
const models = new URL('public/models/oceanstar/', root);
const textures = new URL('public/textures/oceanstar/', root);
const output = new URL('public/models/oceanstar-stream/', root);
const require = createRequire(import.meta.url);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function readGlb(file) {
  const bytes = readFileSync(file);
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString('utf8', 20, jsonEnd));
  const bin = bytes.subarray(jsonEnd + 8);
  const view = (index) => {
    const { byteOffset = 0, byteLength } = json.bufferViews[index];
    return bin.subarray(byteOffset, byteOffset + byteLength);
  };
  return { bytes, json, view };
}

function writeGlb(file, json, payloads) {
  let offset = 0;
  const bin = payloads.flatMap((payload) => {
    const padding = Buffer.alloc((4 - payload.length % 4) % 4);
    offset += payload.length + padding.length;
    return [payload, padding];
  });
  json.buffers[0].byteLength = offset;
  const string = Buffer.from(JSON.stringify(json));
  const padding = Buffer.alloc((4 - string.length % 4) % 4, 0x20);
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + string.length + padding.length + offset, 8);
  header.writeUInt32LE(string.length + padding.length, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(offset);
  binHeader.write('BIN\0', 4);
  const bytes = Buffer.concat([header, string, padding, binHeader, ...bin]);
  writeFileSync(file, bytes);
  return { bytes: bytes.length, hash: hash(bytes) };
}

const name = 'cave-crystal';
const original = readGlb(new URL(`${name}.glb`, models));
const { asset, scene, scenes, nodes, meshes, accessors } = original.json;
const primitive = meshes[0].primitives[0];
const compression = primitive.extensions.KHR_draco_mesh_compression;
const dracoBytes = original.view(compression.bufferView);
mkdirSync(output, { recursive: true });
const detail = writeGlb(new URL(`${name}-detail.glb`, output), {
  asset, scene, scenes, nodes, accessors, buffers: [{}],
  meshes: [{ primitives: [{ ...primitive, material: undefined, extensions: {
    KHR_draco_mesh_compression: { ...compression, bufferView: 0 },
  } }] }],
  extensionsUsed: ['KHR_draco_mesh_compression'],
  extensionsRequired: ['KHR_draco_mesh_compression'],
  bufferViews: [{ buffer: 0, byteLength: dracoBytes.length }],
}, [dracoBytes]);

const decoderFile = new URL('public/draco/draco_decoder.js', root);
const dracoModule = { exports: {} };
runInNewContext(readFileSync(decoderFile, 'utf8'), {
  module: dracoModule,
  exports: dracoModule.exports,
  require, process, setTimeout, clearTimeout,
  __dirname: fileURLToPath(new URL('.', decoderFile)),
});
const draco = await dracoModule.exports();
const decoder = new draco.Decoder();
const decoded = new draco.Mesh();
const status = decoder.DecodeArrayToMesh(new Int8Array(dracoBytes), dracoBytes.length, decoded);
if (!status.ok()) throw new Error(status.error_msg());
const pointCount = decoded.num_points();
const indices = new Uint32Array(decoded.num_faces() * 3);
const indexPtr = draco._malloc(indices.byteLength);
if (!decoder.GetTrianglesUInt32Array(decoded, indices.byteLength, indexPtr)) throw new Error('Missing draco indices');
indices.set(new Uint32Array(draco.HEAPU8.buffer, indexPtr, indices.length));
draco._free(indexPtr);

function readAttribute(name, size) {
  const attribute = decoder.GetAttributeByUniqueId(decoded, compression.attributes[name]);
  const array = new Float32Array(pointCount * size);
  const ptr = draco._malloc(array.byteLength);
  if (!decoder.GetAttributeDataArrayForAllPoints(decoded, attribute, draco.DT_FLOAT32, array.byteLength, ptr)) {
    throw new Error(`Missing draco attribute ${name}`);
  }
  array.set(new Float32Array(draco.HEAPU8.buffer, ptr, array.length));
  draco._free(ptr);
  return array;
}

const pos = readAttribute('POSITION', 3);
const normal = readAttribute('NORMAL', 3);
const uv = readAttribute('TEXCOORD_0', 2);
draco.destroy(decoded);
draco.destroy(decoder);

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
const vertexAttributes = new Float32Array(pointCount * 5);
for (let i = 0; i < pointCount; i++) {
  vertexAttributes.set(normal.subarray(i * 3, i * 3 + 3), i * 5);
  vertexAttributes.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
}
const [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(
  indices, pos, 3, vertexAttributes, 5, [0.12, 0.12, 0.12, 0.32, 0.32], null,
  Math.floor(indices.length * 0.45 / 3) * 3, 0.01,
);
const [remap, count] = MeshoptEncoder.reorderMesh(reduced, true, true);
const proxyIndices = Uint16Array.from(reduced);
if (proxyIndices.length >= indices.length) throw new Error('Cave mesh could not be reduced');

const { materials, samplers, images, textures: gltfTextures } = original.json;
const payloads = images.map((image) => original.view(image.bufferView));
const proxyViews = images.map((image, index) => ({
  buffer: 0,
  byteOffset: payloads.slice(0, index).reduce((sum, data) => sum + Math.ceil(data.length / 4) * 4, 0),
  byteLength: payloads[index].length,
}));
let compressedOffset = payloads.reduce((sum, data) => sum + Math.ceil(data.length / 4) * 4, 0);
let rawOffset = 0;
function store(array, count, stride, mode, bits = 0) {
  const bytes = new Uint8Array(array.buffer);
  const compressed = mode === 'TRIANGLES'
    ? MeshoptEncoder.encodeIndexBuffer(bytes, count, stride)
    : MeshoptEncoder.encodeVertexBuffer(MeshoptEncoder.encodeFilterExp(array, count, stride, bits, 'SharedComponent'), count, stride);
  const offset = proxyViews.length;
  proxyViews.push({
    buffer: 1,
    byteOffset: rawOffset,
    byteLength: bytes.length,
    extensions: { EXT_meshopt_compression: {
      buffer: 0, byteOffset: compressedOffset, byteLength: compressed.length, count, byteStride: stride, mode,
      filter: bits ? 'EXPONENTIAL' : undefined,
    } },
  });
  payloads.push(compressed);
  rawOffset += Math.ceil(bytes.length / 4) * 4;
  compressedOffset += Math.ceil(compressed.length / 4) * 4;
  return offset;
}

function packAttribute(array, size) {
  const packed = new Float32Array(count * size);
  for (let i = 0; i < pointCount; i++) {
    const index = remap[i];
    if (index !== 0xffffffff) packed.set(array.subarray(i * size, (i + 1) * size), index * size);
  }
  return packed;
}

const proxyPos = packAttribute(pos, 3);
const positionBounds = new Box3().setFromBufferAttribute(new BufferAttribute(proxyPos, 3));
const proxyAccessors = [
  { bufferView: store(proxyIndices, proxyIndices.length, 2, 'TRIANGLES'), type: 'SCALAR', componentType: 5123, count: proxyIndices.length },
  { bufferView: store(proxyPos, count, 12, 'ATTRIBUTES', 14), type: 'VEC3', componentType: 5126, count,
    min: positionBounds.min.toArray(), max: positionBounds.max.toArray() },
  { bufferView: store(packAttribute(normal, 3), count, 12, 'ATTRIBUTES', 10), type: 'VEC3', componentType: 5126, count },
  { bufferView: store(packAttribute(uv, 2), count, 8, 'ATTRIBUTES', 13), type: 'VEC2', componentType: 5126, count },
];
const proxy = writeGlb(new URL(`${name}-coarse.glb`, output), {
  asset, scene, scenes, nodes, materials, samplers, textures: gltfTextures,
  images: images.map((image, index) => ({ ...image, bufferView: index })),
  buffers: [{}, { byteLength: rawOffset, extensions: { EXT_meshopt_compression: { fallback: true } } }],
  extensionsUsed: ['EXT_texture_webp', 'EXT_meshopt_compression'],
  extensionsRequired: ['EXT_texture_webp', 'EXT_meshopt_compression'],
  meshes: [{ primitives: [{ attributes: { POSITION: 1, NORMAL: 2, TEXCOORD_0: 3 }, indices: 0, material: 0 }] }],
  bufferViews: proxyViews,
  accessors: proxyAccessors,
}, payloads);

function metadata(file) {
  const { bytes, json, view } = readGlb(file);
  const p = json.meshes[0].primitives[0];
  return {
    bytes: bytes.length,
    hash: hash(bytes),
    triangles: json.accessors[p.indices].count / 3,
    textures: json.images?.map((image) => hash(view(image.bufferView))) ?? [],
  };
}
const originalPos = new BufferAttribute(pos, 3);
const node = nodes[0];
originalPos.applyMatrix4(new Matrix4().compose(
  new Vector3(...(node.translation ?? [0, 0, 0])),
  new Quaternion(...node.rotation),
  new Vector3(...node.scale),
));
// Match the cave-crystal catalog calibration. Preserve the full mesh placement when drawing its coarse tier.
originalPos.applyMatrix4(new Matrix4().makeRotationY(-Math.PI / 2));
const normalization = new Box3().setFromBufferAttribute(originalPos);
const manifest = {
  glbs: Object.fromEntries(readdirSync(models).filter((file) => file.endsWith('.glb')).sort()
    .map((file) => [file.slice(0, -4), metadata(new URL(file, models))])),
  shell: metadata(new URL('public/models/cc0/lambis_shell.glb', root)),
  groundTextures: Object.fromEntries(readdirSync(textures).filter((file) => file.endsWith('.webp')).sort().map((file) => {
    const bytes = readFileSync(new URL(file, textures));
    return [file, { bytes: bytes.length, hash: hash(bytes) }];
  })),
  caveCrystal: {
    detail: { file: `${name}-detail.glb`, ...detail, triangles: indices.length / 3 },
    coarse: { file: `${name}-coarse.glb`, ...proxy, triangles: proxyIndices.length / 3, error },
    normalization: [...normalization.min.toArray(), ...normalization.max.toArray()],
  },
};
writeFileSync(new URL('src/render/assets/ocean-star/stream-catalog.json', root), JSON.stringify(manifest, null, 2) + '\n');
console.log(`${name}: ${indices.length / 3} → ${proxyIndices.length / 3} triangles, ${detail.bytes} B detail, ${proxy.bytes} B resident`);
