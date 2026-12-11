// Usage: node scripts/shoot-oceanstar-pets.mjs http://127.0.0.1:4180/seer/ OUTPUT_DIR
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url, output] = process.argv.slice(2);
assert.ok(url && output, 'Provide the production build URL and an output directory.');
const target = new URL(url);
target.searchParams.set('quality', 'high');
const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
const browser = await chromium.launch({ headless: true, args }).catch((error) => {
  if (!String(error).includes("Executable doesn't exist")) throw error;
  return chromium.launch({ headless: true, channel: 'chrome', args });
});

try {
  mkdirSync(output, { recursive: true });
  for (const [kind, viewport] of [
    ['follow', { width: 390, height: 844 }],
    ['close', { width: 1280, height: 720 }],
  ]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
    });
    await page.addInitScript(() => {
      const schedule = window.requestAnimationFrame.bind(window);
      let ready = false;
      window.addEventListener('ocean-star:ready', () => { ready = true; }, { once: true });
      window.requestAnimationFrame = (fn) => schedule((now) => { if (!ready) fn(now); });
    });
    await page.goto(target.href, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000, polling: 50 });
    await page.waitForFunction(() => {
      const { _areaTexture, _searchTexture } = window.__seer.post.smaaPass;
      return _areaTexture.version > 0 && _searchTexture.version > 0;
    }, undefined, { polling: 50 });

    const { png, ...capture } = await page.evaluate((mode) => {
      const { oceanStar, camera, cam, post, robotView, walker } = window.__seer;
      const idle = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
      oceanStar.resetToSpawn(cam);
      const startZ = walker.z;
      const startPetZ = oceanStar.pets.follow.position.z;
      if (mode === 'follow') {
        cam.yaw = -0.12;
        cam.pitch = 0.115;
        cam.zoom = 1.16;
        const forward = { ...idle, moveX: Math.sin(cam.yaw) * 0.57, moveY: Math.cos(cam.yaw) * 0.57 };
        for (let frame = 1; frame <= 22; frame++) oceanStar.update(frame / 60, 1 / 60, camera, forward, cam);
      } else {
        oceanStar.setCamera([0.1, 1.10, 7.30], [0.33, 0.56, 4.47], 40, true, 'core');
        oceanStar.update(1.25, 0, camera, idle, cam);
        robotView.group.visible = false;
      }
      oceanStar.renderWaterReflection();
      post.render();

      const gl = post.renderer.getContext();
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const png = post.renderer.domElement.toDataURL('image/png').split(',')[1];
      const backdrop = new Uint8Array(pixels.length);
      const nameplates = oceanStar.pets.nameplates;
      try {
        oceanStar.pets.nameplates = undefined;
        post.render();
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, backdrop);
      } finally {
        oceanStar.pets.nameplates = nameplates;
      }
      const { names, mesh } = nameplates;
      const active = mesh.geometry.getAttribute('petOcclusion');
      const transform = camera.matrixWorld.clone();
      const corner = camera.position.clone();
      const readable = [];
      for (let i = 0; i < names.length; i++) {
        if (!active.getW(i)) continue;
        mesh.getMatrixAt(i, transform);
        const lo = corner.set(-0.5, -0.5, 0).applyMatrix4(transform).project(camera).clone();
        const hi = corner.set(0.5, 0.5, 0).applyMatrix4(transform).project(camera);
        const sampleX = (fraction) => (lo.x + fraction * (hi.x - lo.x) + 1) * width / 2;
        const sampleY = (fraction) => (lo.y + fraction * (hi.y - lo.y) + 1) * height / 2;
        let ink = 0;
        for (let y = Math.ceil(sampleY(0.12)); y < sampleY(0.88); y++) {
          for (let x = Math.ceil(sampleX(0.08)); x < sampleX(0.92); x++) {
            const j = (y * width + x) * 4;
            const delta = 0.2126 * (pixels[j] - backdrop[j]) + 0.7152 * (pixels[j + 1] - backdrop[j + 1])
              + 0.0722 * (pixels[j + 2] - backdrop[j + 2]);
            if (Math.abs(delta) > 26) ink++;
          }
        }
        if (ink > 18) readable.push(names[i]);
      }
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        size: [width, height], readable,
        heroTravel: startZ - walker.z,
        petTravel: startPetZ - oceanStar.pets.follow.position.z,
        gpu: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
        png,
      };
    }, kind);
    assert.deepEqual(errors, []);
    assert.deepEqual(capture.size, [viewport.width, viewport.height]);
    assert.ok(capture.readable.includes('炎火猴'), JSON.stringify(capture));
    assert.ok(capture.readable.filter((name) => name === '贝尔').length >= (kind === 'follow' ? 3 : 1), JSON.stringify(capture));
    if (kind === 'follow') assert.ok(capture.heroTravel > 0.3 && capture.petTravel > 0.3, JSON.stringify(capture));
    const file = `a53-pets-${kind}-${capture.size.join('x')}.png`;
    writeFileSync(join(output, file), Buffer.from(png, 'base64'));
    console.log(file, capture);
    await page.close();
  }
} finally {
  await browser.close();
}
