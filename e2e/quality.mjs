import assert from 'node:assert/strict';
import path from 'node:path';

function nextFpsUpdates(fps, count) {
  return fps.evaluate((el, count) => new Promise((resolve) => {
    const times = [];
    const stop = () => {
      observer.disconnect();
      clearTimeout(timeout);
      resolve(times);
    };
    const observer = new MutationObserver(() => {
      times.push(performance.now());
      if (times.length === count) stop();
    });
    const timeout = setTimeout(stop, count * 3000);
    observer.observe(el, { childList: true, subtree: true });
  }), count);
}

async function sampleSwitch(page, tier) {
  return page.evaluate((tier) => new Promise((resolve) => {
    const { camera, oceanStar, post, walker } = window.__seer;
    const location = () => [walker.x, walker.y, walker.z, walker.heading, ...camera.matrixWorld.elements];
    const before = { frame: window.__frames, reflection: oceanStar.waterReflectionFrames, location: location() };
    const visibleFishPasses = oceanStar.visibleFishPasses;
    let fish = 0;
    oceanStar.visibleFishPasses = function (...args) {
      fish++;
      return visibleFishPasses.apply(this, args);
    };
    document.querySelector(`[data-quality="${tier}"]`).click();
    requestAnimationFrame(() => {
      oceanStar.visibleFishPasses = visibleFishPasses;
      const canvas = document.getElementById('game');
      const probe = document.createElement('canvas');
      probe.width = 48;
      probe.height = 96;
      const ctx = probe.getContext('2d');
      ctx.drawImage(canvas, 0, 0, probe.width, probe.height);
      const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
      let invalid = 0;
      for (let i = 0; i < data.length; i += 4) {
        const max = Math.max(data[i], data[i + 1], data[i + 2]);
        const min = Math.min(data[i], data[i + 1], data[i + 2]);
        if (max < 10 || min > 244 || data[i + 3] !== 255) invalid++;
      }
      const { underwater, shadows, terrain } = oceanStar.verifyRuntime();
      const stream = oceanStar.getStreamingStatus();
      const badSlots = oceanStar.streaming.slots.filter(({ mesh, material, textures }) => {
        const properties = post.renderer.properties;
        const uniforms = properties.get(mesh.material).uniforms ?? properties.get(material).uniforms ?? {};
        const bound = new Set([...Object.values(mesh.material), ...Object.values(uniforms).map(({ value }) => value)]);
        return !mesh.geometry?.attributes.position?.count || textures.some((tex) => !bound.has(tex));
      });
      const { activeFade } = stream;
      resolve({
        before, location: location(), fish, frame: window.__frames, dpr: post.renderer.getPixelRatio(),
        quality: post.getStatus(), reflected: underwater.waterReflection, shadows,
        shadowTarget: oceanStar.sunLight.shadow.map?.width,
        farShadowSize: oceanStar.getShadowStatus().far.size,
        performance: post.getPerformanceStatus(),
        motes: underwater.moteCount, rays: underwater.godRayCount,
        radii: stream.config.radii.map(({ request }) => request),
        terrainReady: terrain.cc0TexturesLoaded,
        badSlots: badSlots.map(({ info }) => info.id),
        fadeMatches: !activeFade || JSON.stringify(activeFade.outgoing.maps) === JSON.stringify(activeFade.incoming.maps),
        invalidFraction: invalid / (probe.width * probe.height),
        buffer: [canvas.width, canvas.height],
        glError: post.renderer.getContext().getError(),
      });
    });
  }), tier);
}

export async function lockQualityCamera(page) {
  // Move away from spawn so a tier change that resets the player will fail the assertion.
  await page.evaluate(() => {
    const { cam, oceanStar, walker } = window.__seer;
    oceanStar.teleportTo(walker.x + 0.8, walker.z - 0.65, walker.heading, cam);
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => {
    const { camera, oceanStar } = window.__seer;
    const pos = camera.position.clone();
    const look = camera.getWorldDirection(pos.clone()).multiplyScalar(20).add(pos);
    oceanStar.setCamera(pos.toArray(), look.toArray(), camera.fov, true, 'core');
    requestAnimationFrame(resolve);
  })));
}

export async function verifyQualityControls(page, shotsDir) {
  const settings = page.locator('#osQualityBtn');
  const panel = page.locator('#osQualityPanel');
  const fps = page.locator('#osFps');
  const activeTier = () => panel.locator('[aria-pressed="true"]').getAttribute('data-quality');
  const screenshot = async (name) => {
    if (!shotsDir) return;
    if (name === 'low' || name === 'medium' || name === 'high') {
      // Let the FPS label publish a full second with the selected preset.
      assert.equal((await nextFpsUpdates(fps, 2)).length, 2);
    }
    await page.evaluate(() => document.activeElement?.blur());
    await page.screenshot({ path: path.join(shotsDir, `presets-portrait-${name}.png`), scale: 'css', timeout: 60000 });
  };

  assert.equal(await page.evaluate(() => window.__osReadyFirstSnap.tier), 'medium');
  assert.equal(await page.evaluate(() => localStorage.getItem('seer.quality')), null);
  await page.waitForFunction(() => /^\d+ FPS$/.test(document.getElementById('osFps').textContent), undefined, { timeout: 15000 });
  const updates = await nextFpsUpdates(fps, 3);
  assert.equal(updates.length, 3, 'FPS should publish successive samples');
  assert.ok(updates.slice(1).every((t, i) => t - updates[i] >= 800 && t - updates[i] <= 2000), `FPS publish intervals ${updates}`);

  await lockQualityCamera(page);

  await settings.click();
  assert.equal(await activeTier(), 'medium');
  assert.equal(await panel.locator('[data-quality]').count(), 3);
  await screenshot('settings');
  await page.keyboard.press('Escape');
  assert.equal(await panel.isVisible(), false);

  await fps.click();
  assert.match(await fps.textContent(), /^\d+ FPS · \d+\.\d ms$/);
  const bounds = await fps.evaluate((el) => {
    const css = document.documentElement.style;
    css.setProperty('--os-st', '40px');
    css.setProperty('--os-sr', '18px');
    const rect = el.getBoundingClientRect();
    const action = document.getElementById('osQualityBtn').getBoundingClientRect();
    css.removeProperty('--os-st');
    css.removeProperty('--os-sr');
    return { top: rect.top, height: rect.height, right: rect.right, actionTop: action.top, actionLeft: action.left, rightInset: innerWidth - action.right };
  });
  assert.ok(bounds.top === bounds.actionTop && bounds.right < bounds.actionLeft && bounds.rightInset >= 30 && bounds.height >= 48);
  await screenshot('fps');
  await fps.click();
  assert.equal(await fps.isVisible(), false);
  await settings.click();
  await panel.getByRole('button', { name: '显示帧率' }).click();
  assert.match(await fps.textContent(), /^\d+ FPS$/);

  const expected = {
    low: { renderScale: 0.75, dpr: 0.75, ssaoScale: 0, reflection: [0, 0], shadow: [1024, 60, 2],
      dof: 'off', outline: false, aa: 'off', bloom: 0, radii: [30, 60, 120], lod: 0.7, motes: 144, rays: 14 },
    high: { renderScale: 1, dpr: 2, ssaoScale: 1, reflection: [768, 432], shadow: [4096, 230, 4.5],
      dof: 'full', outline: true, aa: 'smaa', bloom: 0.09, radii: [40, 80, 160], lod: 1, motes: 320, rays: 32 },
    medium: { renderScale: 0.9, dpr: 1.35, ssaoScale: 0.5, reflection: [384, 216], shadow: [2048, 128, 3.2],
      dof: 'lite', outline: true, aa: 'fxaa', bloom: 0.07, radii: [36, 72, 144], lod: 0.9, motes: 256, rays: 24 },
  };
  const fish = {};
  for (const [tier, want] of Object.entries(expected)) {
    const frame = await sampleSwitch(page, tier);
    const { quality, reflected, shadows } = frame;
    assert.equal(frame.frame, frame.before.frame + 1, `${tier} should apply on the next rendered frame`);
    assert.deepEqual(frame.location, frame.before.location, `${tier} changed the player or camera position`);
    assert.equal(quality.tier, tier);
    assert.equal(await activeTier(), tier);
    assert.equal(quality.renderScale, want.renderScale);
    assert.equal(frame.dpr, want.dpr);
    assert.deepEqual(frame.buffer, [Math.floor(390 * want.dpr), Math.floor(844 * want.dpr)]);
    assert.equal(quality.ssaoScale, want.ssaoScale);
    assert.equal(quality.ssao, want.ssaoScale > 0);
    assert.deepEqual(quality.ssaoSize, want.ssaoScale ? frame.buffer.map((v) => Math.ceil(v * want.ssaoScale)) : null);
    assert.deepEqual([reflected.rtWidth, reflected.rtHeight], want.reflection);
    assert.equal(reflected.enabled, want.reflection[0] > 0);
    assert.equal(reflected.renderedFrames - frame.before.reflection, Number(reflected.enabled));
    assert.deepEqual([frame.shadowTarget, shadows.shadowCoverageSpanM, shadows.shadowRadius], want.shadow);
    assert.equal(frame.farShadowSize, tier === 'medium' ? 1024 : 0);
    assert.equal(quality.adaptiveScale, 1, `${tier} should enter at its preset's full scale`);
    assert.equal(frame.performance.cas, tier !== 'high');
    assert.equal(quality.aa, want.aa);
    assert.equal(quality.outline, want.outline);
    assert.equal(quality.dofMode, want.dof);
    assert.equal(quality.bloomStrength, want.bloom);
    assert.equal(quality.bloom, want.bloom > 0);
    assert.ok(quality.aces && quality.colorGrade && quality.vignette && quality.volumetricDepthSoft);
    assert.deepEqual(frame.radii, want.radii);
    assert.equal(quality.lodScale, want.lod);
    assert.equal(frame.motes, want.motes);
    assert.equal(frame.rays, want.rays);
    fish[tier] = frame.fish;
    assert.equal(frame.glError, 0, `${tier} emitted a WebGL error`);
    assert.equal(frame.terrainReady, true);
    assert.deepEqual(frame.badSlots, [], `${tier} dropped a streamed material or geometry`);
    assert.equal(frame.fadeMatches, true);
    assert.ok(frame.invalidFraction < 0.03, `${tier} rendered ${(frame.invalidFraction * 100).toFixed(1)}% empty, black or white samples`);
    assert.equal(await page.evaluate(() => localStorage.getItem('seer.quality')), tier);
    if (tier === 'high') {
      const stressed = await page.evaluate(() => {
        const { post } = window.__seer;
        for (let i = 0; i < 360; i++) post.recordFrameTime(32);
        post.setRenderScale(0.75);
        return post.getPerformanceStatus();
      });
      assert.deepEqual(stressed, frame.performance, 'high must keep all full-resolution passes under load');
    }
    await page.keyboard.press('Escape');
    await screenshot(tier);
    await settings.click();
  }
  assert.equal(fish.high, 198, 'high should evaluate every authored fish and fry');
  assert.ok(fish.low > 0 && fish.low < fish.medium && fish.medium < fish.high, JSON.stringify(fish));

  await panel.getByRole('button', { name: '低', exact: true }).click();
  await page.reload({ waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  assert.equal(await page.evaluate(() => window.__osReadyFirstSnap.tier), 'low');
  await settings.click();
  assert.equal(await activeTier(), 'low');
}
