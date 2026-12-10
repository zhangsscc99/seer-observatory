// Usage: node scripts/shoot-natlight.mjs http://127.0.0.1:3029/seer/ OUTPUT_DIR [--metrics]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { measureNaturalLight, natlightPoses, selectNatlightCamera } from './natlight-metrics.mjs';

const [url, output, option] = process.argv.slice(2);
assert.ok(url && output, 'Provide a production URL and an output directory.');
const target = new URL(url);
target.searchParams.set('scene', 'ocean-star');
target.searchParams.set('quality', 'high');

const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
const browser = await chromium.launch({ headless: true, args }).catch((error) => {
  if (!String(error).includes("Executable doesn't exist")) throw error;
  return chromium.launch({ headless: true, channel: 'chrome', args });
});

const cameras = {};
try {
  mkdirSync(output, { recursive: true });
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 720 }]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true });
    await page.addInitScript(() => {
      const schedule = window.requestAnimationFrame.bind(window);
      let ready = false;
      window.addEventListener('ocean-star:ready', () => { ready = true; }, { once: true });
      window.requestAnimationFrame = (fn) => schedule((now) => { if (!ready) fn(now); });
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
    });
    await page.goto(target.href, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000, polling: 50 });
    await page.waitForFunction(() => {
      const { _areaTexture, _searchTexture } = window.__seer.post.smaaPass;
      return _areaTexture.version > 0 && _searchTexture.version > 0;
    }, undefined, { polling: 50 });

    for (const pose of natlightPoses) {
      await page.evaluate(selectNatlightCamera, pose);
      const { png, ...camera } = await page.evaluate(() => {
        const { oceanStar, camera, cam, post } = window.__seer;
        const idle = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
        for (let i = 0; i < 4; i++) oceanStar.update(1.25, 0, camera, idle, cam);
        oceanStar.renderWaterReflection();
        post.render();
        const gl = post.renderer.getContext();
        const debug = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          gpu: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
          size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
          matrix: [...camera.matrixWorld.elements, camera.fov],
          png: post.renderer.domElement.toDataURL('image/png').split(',')[1],
        };
      });
      assert.deepEqual(camera.size, [viewport.width, viewport.height]);
      if (process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER) {
        assert.match(camera.gpu, /Metal.*Apple/i);
      }
      const name = `${pose}-${camera.size.join('x')}`;
      writeFileSync(join(output, `${name}.png`), Buffer.from(png, 'base64'));
      cameras[name] = camera;
      console.log(`${name}.png  ${camera.gpu}`);
    }
    if (option === '--metrics' && viewport.width === 1280) {
      const metrics = await measureNaturalLight(page);
      writeFileSync(join(output, 'metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  writeFileSync(join(output, 'cameras.json'), `${JSON.stringify(cameras, null, 2)}\n`);
} finally {
  await browser.close();
}
