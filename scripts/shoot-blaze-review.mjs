// node scripts/shoot-blaze-review.mjs URL output-directory [baseline-directory]
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fixture, launch } from './blaze-fixture.mjs';
import { sampleRings } from './fire-rings.mjs';

const [url, out, baseline] = process.argv.slice(2);
const browser = await launch();
mkdirSync(out, { recursive: true });
try {
  const { page, close } = await fixture(browser, url, { width: 720, height: 960 });
  await page.evaluate(() => {
    for (let t = 16; t < 276; t += 16) window.cast(t);
  });
  const frames = [];
  const rings = [];
  for (let i = -9; i <= 84; i++) {
    const age = Math.round(i * 1000 / 60);
    const { shots, ...frame } = await page.evaluate(age => {
      const { camera, battle, post, oceanStar } = window.__seer;
      window.cast(426 + age);
      const image = () => post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1];
      const shots = { player: image() };
      const home = camera.clone(false);
      const center = battle.session.enemyStart;
      const dir = home.position.clone().sub(center).setY(0).normalize();
      const side = dir.clone().set(dir.z, 0, -dir.x);
      const matrix = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements];
      const light = oceanStar.mats.shared.uFireLight.value;
      const shot = (name, angle, radius, y, aim, lens) => {
        camera.position.copy(center).addScaledVector(dir, radius * Math.cos(angle))
          .addScaledVector(side, radius * Math.sin(angle)).y += y;
        const target = center.clone();
        target.y += aim;
        camera.lookAt(target);
        camera.fov = lens;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        post.setFireRefraction(light, (426 + age) / 1000);
        post.render();
        shots[name] = image();
      };
      try {
        shot('front', 0, 11.6, 5, 5, 54);
        shot('side', Math.PI / 4, 11.6, 5, 5, 54);
        if (age >= 150 && age < 1150) shot('profile', Math.PI / 2, 11.6, 5, 5, 54);
        shot('low', -0.48, 4.7, 0.18, 3.1, 82);
        shot('near', -0.35, 2.35, 0.66, 0.69, 44);
      } finally {
        camera.copy(home, false);
        post.setFireRefraction(light, (426 + age) / 1000);
      }
      const fx = battle.effects, rounds = battle.session.rounds;
      return { age, shots, matrix, height: fx.flame.visible ? fx.flame.scale.y * 2 : 0,
        count: fx.particles.count, hp: rounds.hp.beier, ticks: rounds.burnTicks,
        phase: battle.inspectEffects().motion.phase, shake: battle.inspectEffects().motion.shake };
    }, age);
    for (const [key, data] of Object.entries(shots)) {
      writeFileSync(out + '/' + key + '-' + (i + 9) + '.jpg', Buffer.from(data, 'base64'));
    }
    if (i % 12 === 0) console.log(age, frame.height, frame.hp, frame.shake);
    frames.push(frame);
    // A106 ends the high-tier volume at +1076 ms. Only measure live rings.
    if (i >= 9 && i <= 63 && i % 2 === 1) rings.push([age, ...await sampleRings(page)]);
  }
  writeFileSync(out + '/frames.json', JSON.stringify(frames));
  writeFileSync(out + '/rings.json', JSON.stringify(rings));
  await close();
  for (const k of [1, 2]) {
    const turn = rings.slice(1).reduce((sum, row, i) => sum + (row[k] - rings[i][k] + 270) % 180 - 90, 0);
    console.log(k === 1 ? '21%' : '79%', turn, 'degrees');
    assert(turn >= 360);
  }
  if (baseline) {
    const expected = JSON.parse(readFileSync(baseline + '/frames.json', 'utf8'));
    assert.deepEqual(JSON.parse(readFileSync(out + '/frames.json', 'utf8')), expected,
      'Camera, HP, phase, volume height or particle budget changed');
  }
} finally {
  await browser.close();
}
