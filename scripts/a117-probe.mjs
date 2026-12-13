// node scripts/a117-probe.mjs URL
// Hold frame 99 and change one input at a time. x/y are WebGL bottom-left pixels.
import { launch, fixture } from './blaze-fixture.mjs';

const browser = await launch();
try {
  const { page, close } = await fixture(browser, process.argv[2] + '?quality=high', { dpr: 2 });
  const result = await page.evaluate(() => {
    const { post, battle, camera } = window.__seer;
    for (let frame = 1; frame <= 99; frame++) window.cast(frame * 1000 / 120);
    const { renderer, sceneRT } = post;
    const gl = renderer.getContext(), x = 70, y = 1320;
    const sample = target => {
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      const pixel = target ? new Float32Array(4) : new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, target ? gl.FLOAT : gl.UNSIGNED_BYTE, pixel);
      renderer.setRenderTarget(previous);
      if (gl.getError() || gl.isContextLost()) throw Error('Readback failed');
      return [...pixel];
    };
    const stages = {};
    for (const key of ['sceneSsaoPass', 'godRayPass', 'outlinePass', 'bloomPass', 'colorGradePass', 'smaaPass', 'outputPass']) {
      const pass = post[key], render = pass.render;
      pass.render = function (...args) {
        render.apply(this, args);
        if (key === 'sceneSsaoPass') stages.scene = sample(sceneRT);
        stages[key] = sample(pass.renderToScreen ? null : args[pass.needsSwap ? 1 : 2]);
        this.render = render;
      };
    }
    const draw = () => { post.render(); return sample(null); };
    const original = draw();
    const e = post.sceneSsaoPass.blazeExposure, exposure = e.toArray();
    e.y = 0;
    const noExposure = draw();
    e.y = exposure[1];
    const { flame, group } = battle.effects;
    flame.visible = false;
    const noFlame = draw();
    group.visible = false;
    post.setFirePass();
    const noEffects = draw();
    return { x, y, camera: camera.position.toArray(), exposure, stages, original, noExposure, noFlame, noEffects };
  });
  console.log(JSON.stringify(result, null, 2));
  await close();
} finally { await browser.close(); }
