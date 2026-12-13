// Usage: node scripts/render-glb-views.mjs
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const modelPath = new URL('../assets-src/models/pets/yanhuohou-v2.glb', import.meta.url);
const outputDir = new URL('../docs/reference/oceanstar/shots/yh2/', import.meta.url);
// The face points along local -X with an additional -1.89° yaw from the GLB node.
const frontYaw = -91.89;
const views = [
  { file: '01-front.png', yaw: 0, elevation: 0 },
  { file: '02-side.png', yaw: 90, elevation: 0 },
  { file: '03-back.png', yaw: 180, elevation: 0 },
  { file: '04-three-quarter.png', yaw: 45, elevation: 10 },
];

// Bundled below with the local Three.js and GLTFLoader imports for the browser.
async function renderViews({ views, size, frontYaw }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(size, size, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor(0x262626);
  const gl = renderer.getContext();
  if (!gl.getContextAttributes().antialias) throw new Error('WebGL antialiasing is unavailable');

  const scene = new THREE.Scene();
  const studio = new THREE.Group();
  scene.add(studio, new THREE.AmbientLight(0xffffff, 1.3));
  // Key, fill and rim follow the camera so each view has the same lighting setup.
  for (const [intensity, position] of [
    [3, [-3, 4, 5]],
    [1.65, [4, 0, 3]],
    [2.2, [1, 3, -4]],
  ]) {
    const light = new THREE.DirectionalLight(0xffffff, intensity);
    light.position.fromArray(position);
    studio.add(light, light.target);
  }

  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = size * 2;
  const sheetContext = sheet.getContext('2d');
  const camera = new THREE.OrthographicCamera();
  const loadStart = performance.now();
  const gltf = await new GLTFLoader().loadAsync('/model.glb');
  const model = gltf.scene;
  scene.add(model);

  const bounds = new THREE.Box3().setFromObject(model, true);
  if (bounds.isEmpty()) throw new Error('The GLB has no geometry');
  const dimensions = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const distance = dimensions.length() * 2;
  studio.position.copy(center);
  camera.near = 0;
  camera.far = distance * 2;

  const stats = {
    triangles: 0,
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray(), size: dimensions.toArray() },
    textures: gltf.parser.json.textures?.length ?? 0,
    firstFrameMs: 0,
  };
  const png = (canvas) => canvas.toDataURL('image/png').split(',')[1];
  const shots = [];
  const point = new THREE.Vector3();
  const toCamera = new THREE.Matrix4();

  for (const [index, { file, yaw, elevation }] of views.entries()) {
    const azimuth = THREE.MathUtils.degToRad(frontYaw + yaw);
    const pitch = THREE.MathUtils.degToRad(elevation);
    camera.position.set(
      Math.sin(azimuth) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(azimuth) * Math.cos(pitch),
    ).multiplyScalar(distance).add(center);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    studio.quaternion.copy(camera.quaternion);

    // Fit the projected mesh silhouette, including the tail, at each angle.
    const projected = new THREE.Box3();
    model.traverseVisible((mesh) => {
      if (!mesh.isMesh) return;
      toCamera.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
      const count = mesh.geometry.getAttribute('position').count;
      for (let i = 0; i < count; i++) {
        projected.expandByPoint(mesh.getVertexPosition(i, point).applyMatrix4(toCamera));
      }
    });
    const { x: width, y: height } = projected.getSize(new THREE.Vector3());
    const { x, y } = projected.getCenter(new THREE.Vector3());
    const halfFrame = Math.max(width, height) / (2 * 0.7);
    camera.left = x - halfFrame;
    camera.right = x + halfFrame;
    camera.bottom = y - halfFrame;
    camera.top = y + halfFrame;
    camera.updateProjectionMatrix();

    renderer.render(scene, camera);
    if (index === 0) {
      // Include the GLB request, decode, shader creation and GPU draw in the first frame.
      gl.finish();
      stats.firstFrameMs = Math.round(performance.now() - loadStart);
      stats.triangles = renderer.info.render.triangles;
    }
    sheetContext.drawImage(renderer.domElement, (index % 2) * size, Math.floor(index / 2) * size);
    shots.push([file, png(renderer.domElement)]);
  }

  shots.push(['contact-sheet.png', png(sheet)]);
  renderer.dispose();
  return { shots, stats };
}

const model = await readFile(modelPath);
const { outputFiles: [rendererModule] } = await build({
  stdin: {
    contents: `
      import * as THREE from 'three';
      import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
      export ${renderViews.toString()}
    `,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true,
  format: 'esm',
  write: false,
});

const routes = new Map([
  ['/', ['text/html', '<!doctype html><meta charset="utf-8"><title>GLB views</title>']],
  ['/render.js', ['text/javascript', rendererModule.text]],
  ['/model.glb', ['model/gltf-binary', model]],
]);
const server = createServer((request, response) => {
  const route = routes.get(request.url);
  if (!route) {
    response.writeHead(404).end();
    return;
  }
  const [type, body] = route;
  response.writeHead(200, { 'Content-Type': type }).end(body);
});

const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
const browser = await chromium.launch({ headless: true, args }).catch((error) => {
  if (!String(error).includes("Executable doesn't exist")) throw error;
  return chromium.launch({ headless: true, channel: 'chrome', args });
});

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'commit' });
  const { shots, stats } = await page.evaluate(async (options) => {
    const { renderViews } = await import('/render.js');
    return renderViews(options);
  }, { views, size: 768, frontYaw });

  await mkdir(outputDir, { recursive: true });
  await Promise.all(shots.map(([file, data]) => writeFile(new URL(file, outputDir), Buffer.from(data, 'base64'))));
  console.log(JSON.stringify(stats, null, 2));
  console.log(`Saved ${shots.length} PNGs in ${fileURLToPath(outputDir)}`);
} finally {
  server.close();
  await browser.close();
}
