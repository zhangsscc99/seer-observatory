// Rebuild runtime pets from the supplied Tripo GLBs (requires Python Pillow).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';

const source = new URL('../assets-src/models/pets/', import.meta.url);
const output = new URL('../public/models/pets/', import.meta.url);
const textureCode = `
import sys
from PIL import Image
from io import BytesIO
image = Image.open(BytesIO(sys.stdin.buffer.read())).convert('RGB')
image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
image.save(sys.stdout.buffer, format='WEBP', lossless=sys.argv[1] == 'data', quality=92, method=6)
`;

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
mkdirSync(output, { recursive: true });

const pets = new Map([['yanhuohou', 10500], ['beier', 2400], ['liyayu', 2300]]);
for (const name of process.argv.length > 2 ? process.argv.slice(2) : pets.keys()) {
  const triangleLimit = pets.get(name);
  if (!triangleLimit) throw new Error(`Unknown pet ${name}`);
  const original = readFileSync(new URL(`${name}.glb`, source));
  const jsonEnd = 20 + original.readUInt32LE(12);
  const gltf = JSON.parse(original.toString('utf8', 20, jsonEnd));
  const primitive = gltf.meshes[0].primitives[0];
  const readView = (index) => {
    const { byteOffset = 0, byteLength } = gltf.bufferViews[index];
    return original.subarray(jsonEnd + 8 + byteOffset, jsonEnd + 8 + byteOffset + byteLength);
  };
  const readAccessor = (index, Type) => {
    const accessor = gltf.accessors[index];
    const view = readView(accessor.bufferView).subarray(accessor.byteOffset ?? 0);
    return new Type(Uint8Array.from(view).buffer);
  };
  const positions = readAccessor(primitive.attributes.POSITION, Float32Array);
  const normals = readAccessor(primitive.attributes.NORMAL, Float32Array);
  const uvs = readAccessor(primitive.attributes.TEXCOORD_0, Float32Array);
  const indices = readAccessor(primitive.indices, Uint32Array);
  const attributes = new Float32Array(positions.length / 3 * 5);
  for (let i = 0; i < positions.length / 3; i++) {
    attributes.set(normals.subarray(i * 3, i * 3 + 3), i * 5);
    attributes.set(uvs.subarray(i * 2, i * 2 + 2), i * 5 + 3);
  }
  const [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(
    indices, positions, 3, attributes, 5, [0.12, 0.12, 0.12, 0.4, 0.4], null,
    triangleLimit * 3, 0.045,
  );
  if (reduced.length / 3 > triangleLimit) throw new Error(`${name}: triangle budget exceeded`);
  const [remap, count] = MeshoptEncoder.reorderMesh(reduced, true, true);

  if (name === 'liyayu') {
    // Tripo's crown-to-tail axis is +Y and its painted belly faces +X.
    // Bake a +Z nose, a ventral origin and a flatter cross-section into the runtime GLB.
    const pose = new Matrix4().makeRotationX(Math.PI / 2)
      .multiply(new Matrix4().makeRotationY(-Math.PI / 2))
      .multiply(new Matrix4().fromArray(gltf.nodes[0].matrix));
    const geometry = new BufferGeometry()
      .setAttribute('position', new BufferAttribute(positions, 3))
      .setAttribute('normal', new BufferAttribute(normals, 3))
      .applyMatrix4(pose);
    geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(new Vector3());
    const length = geometry.boundingBox.max.z - geometry.boundingBox.min.z;
    geometry.translate(-center.x, 0.205 * length, -center.z - 0.015 * length);
    geometry.scale(0.86 / length, 0.59 / length, 1 / length);
    delete gltf.nodes[0].matrix;
  }

  const views = [];
  const payloads = [];
  let offset = 0;
  let decodedOffset = 0;
  function store(data) {
    const view = { buffer: 0, byteOffset: offset, byteLength: data.length };
    const padding = Buffer.alloc((4 - data.length % 4) % 4);
    payloads.push(data, padding);
    offset += data.length + padding.length;
    return view;
  }
  function compress(data, length, stride, mode) {
    const encoded = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(data.buffer), length, stride, mode);
    const view = views.push({
      buffer: 1, byteOffset: decodedOffset, byteLength: data.byteLength,
      extensions: { EXT_meshopt_compression: { ...store(encoded), byteStride: stride, count: length, mode } },
    }) - 1;
    decodedOffset += Math.ceil(data.byteLength / 4) * 4;
    return view;
  }
  function pack(array, size) {
    const packed = new Float32Array(count * size);
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] !== 0xffffffff) packed.set(array.subarray(i * size, (i + 1) * size), remap[i] * size);
    }
    return packed;
  }

  const images = gltf.images.map((image) => ({
    ...image,
    mimeType: 'image/webp',
    bufferView: views.push(store(execFileSync('python3', [
      '-c', textureCode, image.mimeType === 'image/png' || image.name.startsWith('ORM') ? 'data' : 'color',
    ], { input: readView(image.bufferView) }))) - 1,
  }));
  const textures = gltf.textures.map(({ source: image, ...texture }) => ({
    ...texture, extensions: { EXT_texture_webp: { source: image } },
  }));
  const accessors = [...gltf.accessors];
  for (const [attribute, data, size] of [
    ['POSITION', positions, 3], ['NORMAL', normals, 3], ['TEXCOORD_0', uvs, 2],
  ]) {
    const index = primitive.attributes[attribute];
    const packed = pack(data, size);
    accessors[index] = {
      ...accessors[index], count,
      bufferView: compress(packed, count, size * 4, 'ATTRIBUTES'),
    };
    if (name === 'liyayu' && attribute === 'POSITION') {
      const bounds = new BufferGeometry().setAttribute('position', new BufferAttribute(packed, size));
      bounds.computeBoundingBox();
      accessors[index].min = bounds.boundingBox.min.toArray();
      accessors[index].max = bounds.boundingBox.max.toArray();
    }
  }
  accessors[primitive.indices] = {
    componentType: 5123, count: reduced.length, type: 'SCALAR',
    bufferView: compress(Uint16Array.from(reduced), reduced.length, 2, 'TRIANGLES'),
  };

  const extensions = ['EXT_meshopt_compression', 'EXT_texture_webp'];
  const json = Buffer.from(JSON.stringify({
    ...gltf, images, textures, accessors, bufferViews: views,
    extensionsUsed: extensions, extensionsRequired: extensions,
    buffers: [{ byteLength: offset }, { byteLength: decodedOffset, extensions: { EXT_meshopt_compression: { fallback: true } } }],
  }));
  const pad = Buffer.alloc((4 - json.length % 4) % 4, 0x20);
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + pad.length + offset, 8);
  header.writeUInt32LE(json.length + pad.length, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(offset);
  binHeader.write('BIN\0', 4);
  const result = Buffer.concat([header, json, pad, binHeader, ...payloads]);
  writeFileSync(new URL(`${name}.glb`, output), result);
  console.log(`${name}: ${indices.length / 3} → ${reduced.length / 3} triangles (error ${error.toFixed(4)}), ${original.length} → ${result.length} B`);
}
