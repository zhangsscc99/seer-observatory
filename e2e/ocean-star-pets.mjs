import assert from 'node:assert/strict';

export async function verifyOceanStarPets(page) {
  const report = await page.evaluate(() => {
    const { oceanStar, robotView, camera, cam, post } = window.__seer;
    const { pets } = oceanStar;
    const companion = pets.group.getObjectByName('yanhuohou');
    const wild = pets.group.getObjectByName('beier');
    const { mesh, names } = pets.nameplates;
    const renderer = post.renderer;
    const gl = renderer.getContext();
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const matrix = camera.matrixWorld.clone();
    const instance = matrix.clone();
    const v = camera.position.clone();
    const occlusion = mesh.geometry.getAttribute('petOcclusion');

    function sprites() {
      const normal = camera.getWorldDirection(v.clone()).negate();
      const output = [];
      for (let i = 0; i < names.length; i++) {
        if (!occlusion.getW(i)) continue;
        const body = i === 0 ? companion : wild;
        mesh.getMatrixAt(i, matrix);
        const facing = v.set(0, 0, 1).transformDirection(matrix).dot(normal);
        const lo = v.set(-0.5, -0.5, 0).applyMatrix4(matrix).project(camera).clone();
        const hi = v.set(0.5, 0.5, 0).applyMatrix4(matrix).project(camera).clone();
        matrix.copy(body.matrixWorld);
        if (i > 0) {
          wild.getMatrixAt(i - 1, instance);
          matrix.multiply(instance);
        }
        const { min, max } = body.geometry.boundingBox;
        let top = -Infinity;
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
          top = Math.max(top, v.set(x, y, z).applyMatrix4(matrix).project(camera).y);
        }
        output.push({
          name: names[i], facing, gap: (lo.y - top) * height / 2,
          left: (lo.x + 1) * width / 2, bottom: (lo.y + 1) * height / 2,
          width: (hi.x - lo.x) * width / 2, height: (hi.y - lo.y) * height / 2,
        });
      }
      return output;
    }

    post.render();
    const withPets = window.__seer.info();
    pets.group.visible = false;
    post.render();
    const withoutPets = window.__seer.info();
    pets.group.visible = true;
    post.render();
    const near = sprites();
    const tested = ['炎火猴', '贝尔'].map((name) => near.find((sprite) => sprite.name === name));
    const oldColor = renderer.getClearColor(post.scene.background.clone());
    const oldAlpha = renderer.getClearAlpha();
    const srgb = (byte) => {
      const c = byte / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const contrast = [];
    try {
      for (const background of [0xffffff, 0x000000]) {
        renderer.setClearColor(background, 1);
        renderer.clear();
        pets.nameplates.render(renderer, camera, null);
        const rgba = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        for (const plate of tested.filter(Boolean)) {
          const samples = (left, bottom, right, top) => {
            const result = [];
            for (let y = Math.ceil(plate.bottom + bottom * plate.height); y < plate.bottom + top * plate.height; y++) {
              for (let x = Math.ceil(plate.left + left * plate.width); x < plate.left + right * plate.width; x++) {
                const offset = (y * width + x) * 4;
                result.push(0.2126 * srgb(rgba[offset]) + 0.7152 * srgb(rgba[offset + 1]) + 0.0722 * srgb(rgba[offset + 2]));
              }
            }
            return result.sort((a, b) => a - b);
          };
          const ink = samples(0.20, 0.25, 0.80, 0.73);
          const matte = samples(0.20, 0.76, 0.80, 0.81);
          contrast.push({
            name: plate.name, background,
            ratio: (ink[Math.floor(ink.length * 0.96)] + 0.05) / (matte[Math.floor(matte.length * 0.5)] + 0.05),
            glyphPixels: ink.filter((luma) => luma > 0.52).length,
          });
        }
      }
    } finally {
      renderer.setClearColor(oldColor, oldAlpha);
    }

    const startCamera = camera.position.clone();
    camera.position.addScaledVector(camera.getWorldDirection(v), -4);
    post.render();
    const far = sprites().find((sprite) => sprite.name === '炎火猴');
    camera.position.copy(startCamera);

    const dt = 1 / 60;
    const input = { moveX: 0, moveY: 0.72, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    const startZ = oceanStar.walker.z;
    let min = Infinity;
    let max = 0;
    let maxStep = 0;
    let maxTuck = 0;
    for (let i = 0; i < 77; i++) {
      const prev = { ...pets.follow.position };
      input.run = i >= 38 && i < 54;
      oceanStar.update((i + 1) * dt, dt, camera, input, cam);
      const { x, z } = pets.follow.position;
      const hero = robotView.group.position;
      const gap = Math.hypot(x - hero.x, z - hero.z);
      min = Math.min(min, gap);
      max = Math.max(max, gap);
      maxStep = Math.max(maxStep, Math.hypot(x - prev.x, z - prev.z));
      maxTuck = Math.max(maxTuck, ...pets.beier.map((beier) => beier.retreating ? beier.tuck : 0));
    }
    const walked = startZ - oceanStar.walker.z;
    const look = camera.position.clone().copy(companion.position).add(v.set(0, 0.45, 0));
    camera.position.copy(look).add(v.set(1.7, 2.1, 3.4));
    camera.lookAt(look);
    post.render();
    const tilted = sprites();
    oceanStar.resetToSpawn(cam);
    oceanStar.update(0, 0, camera, { ...input, moveY: 0, run: false }, cam);
    post.render();

    return {
      count: { companion: pets.group.children.filter((child) => child.name === 'yanhuohou').length, beier: wild.count },
      textured: [companion, wild].every(({ material }) => material.isMeshToonMaterial &&
        [material.map, material.normalMap, material.aoMap].every((map) => map?.image?.width > 0 && map.image.height > 0)),
      wildIsInstanced: wild.isInstancedMesh,
      names, sprites: near.concat(tilted), tiltCount: tilted.length, maxTuck,
      contrast, nearHeight: tested[0]?.height, farHeight: far?.height,
      follow: { min, max, maxStep, walked },
      added: { calls: withPets.calls - withoutPets.calls, triangles: withPets.triangles - withoutPets.triangles },
    };
  });
  assert.equal(report.count.companion, 1);
  assert.ok(report.count.beier >= 10 && report.wildIsInstanced);
  assert.ok(report.textured, 'both pets must load all PBR maps into the toon shader');
  assert.equal(report.names[0], '炎火猴');
  assert.deepEqual(report.names.slice(1), Array(report.count.beier).fill('贝尔'));
  assert.ok(report.tiltCount > 0 && report.sprites.every(({ facing, gap }) => facing > 0.99999 && gap > 0));
  assert.ok(report.farHeight < report.nearHeight, 'nameplates must shrink with distance');
  assert.equal(report.contrast.length, 4);
  assert.ok(report.contrast.every(({ ratio, glyphPixels }) => ratio >= 4.5 && glyphPixels > 10), JSON.stringify(report.contrast));
  assert.ok(report.follow.walked >= 2 && report.follow.min >= 0.42 + 0.49 + 0.35 - 1e-6 && report.follow.max <= 2.65,
    `companion follow distance ${JSON.stringify(report.follow)}`);
  assert.ok(report.follow.maxStep <= 12.4 / 60 + 1e-6, 'companion must not teleport while moving');
  assert.ok(report.maxTuck > 0.5, 'walking into the reef should trigger a Beier retreat');
  assert.ok(report.added.calls > 0 && report.added.calls <= 6 && report.added.triangles > 0 && report.added.triangles <= 40000,
    `A53 render budget ${JSON.stringify(report.added)}`);
  return report;
}
