import assert from 'node:assert/strict';

export async function verifyOceanStarPets(page) {
  const report = await page.evaluate(() => {
    const { oceanStar, camera, cam, post } = window.__seer;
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
    const opacity = mesh.geometry.getAttribute('petOpacity');

    function bodyMatrix(index) {
      const body = index === 0 ? companion : wild;
      body.updateWorldMatrix(true, false);
      matrix.copy(body.matrixWorld);
      if (index > 0) {
        wild.getMatrixAt(index - 1, instance);
        matrix.multiply(instance);
      }
      return body.geometry.boundingBox;
    }

    function sprites() {
      const normal = camera.getWorldDirection(v.clone()).negate();
      const output = [];
      for (let i = 0; i < names.length; i++) {
        if (!occlusion.getW(i)) continue;
        mesh.getMatrixAt(i, matrix);
        const facing = v.set(0, 0, 1).transformDirection(matrix).dot(normal);
        const lo = v.set(-0.5, -0.5, 0).applyMatrix4(matrix).project(camera).clone();
        const hi = v.set(0.5, 0.5, 0).applyMatrix4(matrix).project(camera).clone();
        const levelError = Math.abs(v.set(0.5, -0.5, 0).applyMatrix4(matrix).project(camera).y - lo.y);
        const { min, max } = bodyMatrix(i);
        let top = -Infinity;
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
          top = Math.max(top, v.set(x, y, z).applyMatrix4(matrix).project(camera).y);
        }
        output.push({
          index: i, name: names[i], facing, levelError, alpha: opacity.getX(i), gap: (lo.y - top) * height / 2,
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
    const viewBack = camera.getWorldDirection(v.clone()).negate();
    const atlas = mesh.material.uniforms.uAtlas.value.image;
    const tileHeight = atlas.height / 2;
    const atlasTiles = mesh.geometry.getAttribute('atlasTile');
    const ink = [0, 1].map((index) => {
      const tileWidth = Math.round(atlas.width * atlasTiles.getX(index));
      const rgba = atlas.getContext('2d').getImageData(0, tileHeight * index, tileWidth, tileHeight).data;
      const margins = [[tileWidth >> 1, 7], [7, tileHeight >> 1], [tileWidth - 8, tileHeight >> 1], [tileWidth >> 1, tileHeight - 8]];
      return {
        marginAlpha: margins.map(([x, y]) => rgba[(y * tileWidth + x) * 4 + 3]),
        coverage: rgba.filter((value, i) => i % 4 === 3 && value > 0).length / (tileHeight * tileWidth),
      };
    });
    const domBoxes = new Set();
    const textNodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (textNodes.nextNode()) {
      const { currentNode } = textNodes;
      if (!names.includes(currentNode.textContent.trim()) || currentNode.parentElement.closest('dialog, [role="dialog"]')) continue;
      for (let node = currentNode.parentElement; node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none' ||
          style.boxShadow !== 'none' || parseFloat(style.borderWidth) || parseFloat(style.borderRadius)) {
          domBoxes.add(node);
        }
      }
    }
    const oldColor = renderer.getClearColor(post.scene.background.clone());
    const oldAlpha = renderer.getClearAlpha();
    const srgb = (byte) => {
      const c = byte / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const contrast = [];
    const fade = [];
    const rgba = new Uint8Array(width * height * 4);
    const input = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    const renderText = (background, depth = null, onlyIndex) => {
      renderer.setClearColor(background, 1);
      renderer.clear();
      const draw = renderer.render;
      if (onlyIndex !== undefined) renderer.render = (scene, view) => {
        // Measure glyphs without blending neighbouring labels into the same pixel.
        for (let i = 0; i < names.length; i++) if (i !== onlyIndex) occlusion.setW(i, 0);
        return draw.call(renderer, scene, view);
      };
      try {
        pets.nameplates.render(renderer, camera, depth);
      } finally {
        renderer.render = draw;
      }
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    };
    const readText = (label) => {
      const values = [];
      let peak = 0;
      for (let y = Math.ceil(label.bottom + 0.12 * label.height); y < label.bottom + 0.88 * label.height; y++) {
        for (let x = Math.ceil(label.left + 0.08 * label.width); x < label.left + 0.92 * label.width; x++) {
          const i = (y * width + x) * 4;
          const [r, g, b] = rgba.subarray(i, i + 3);
          values.push(0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b));
          peak = Math.max(peak, Math.min(r, g, b));
        }
      }
      return { values: values.sort((a, b) => a - b), peak };
    };
    const target = v.clone();
    let foreground;
    try {
      for (const { index, name } of tested.filter(Boolean)) {
        const box = bodyMatrix(index);
        target.set(0, box.max.y * 0.54, 0).applyMatrix4(matrix);
        camera.position.copy(target).addScaledVector(viewBack, 3.2);
        camera.lookAt(target);
        let nearText;
        for (const background of [0xf8dfaa, 0x18243b, 0xb7e8ff]) {
          renderText(background, null, index);
          nearText = sprites().find((sprite) => sprite.index === index);
          const { values } = readText(nearText);
          contrast.push({
            name, background,
            ratio: (values[Math.floor(values.length * 0.96)] + 0.05) / (values[Math.floor(values.length * 0.05)] + 0.05),
          });
        }
        renderText(0x000000, null, index);
        const nearPeak = readText(nearText).peak;
        camera.position.copy(target).addScaledVector(viewBack, 13);
        camera.lookAt(target);
        renderText(0x000000, null, index);
        const farText = sprites().find((sprite) => sprite.index === index);
        fade.push({
          name, nearAlpha: nearText.alpha, farAlpha: farText.alpha, nearInk: nearPeak / 255, farInk: readText(farText).peak / 255,
          nearHeight: nearText.height, farHeight: farText.height,
        });
      }

      oceanStar.teleportTo(4.9, 2.7);
      const hero = oceanStar.walker;
      oceanStar.setCamera([hero.x + 0.9, hero.y + 1.17, hero.z + 5.6], [hero.x - 0.1, hero.y + 0.59, hero.z - 0.3], 54, true, 'core');
      oceanStar.update(0, 0, camera, input, cam);
      post.render();
      renderText(0x000000, null, 0);
      const hidden = sprites().find((sprite) => sprite.index === 0);
      const exposedPixels = readText(hidden).values.filter((luma) => luma > 0.3).length;
      renderText(0x000000, post.sceneRT.depthTexture, 0);
      const maskedPixels = readText(hidden).values.filter((luma) => luma > 0.3).length;
      foreground = { exposedPixels, maskedPixels };
    } finally {
      renderer.setClearColor(oldColor, oldAlpha);
      oceanStar.resetToSpawn(cam);
      oceanStar.update(0, 0, camera, input, cam);
    }

    const dt = 1 / 60;
    input.moveY = 0.72;
    const startZ = oceanStar.walker.z;
    let maxTuck = 0;
    for (let i = 0; i < 77; i++) {
      input.run = i >= 38 && i < 54;
      oceanStar.update((i + 1) * dt, dt, camera, input, cam);
      maxTuck = Math.max(maxTuck, ...pets.wild.map(({ motion }) => motion.retreating ? motion.tuck : 0));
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
      names, sprites: near.concat(tilted), tiltCount: tilted.length, maxTuck, walked,
      contrast, ink, fade, domBoxCount: domBoxes.size, foreground,
      added: { calls: withPets.calls - withoutPets.calls, triangles: withPets.triangles - withoutPets.triangles },
    };
  });
  assert.equal(report.count.companion, 1);
  assert.ok(report.count.beier >= 10 && report.wildIsInstanced);
  assert.ok(report.textured, 'both pets must load all PBR maps into the toon shader');
  assert.equal(report.names[0], '炎火猴');
  assert.deepEqual(report.names.slice(1), Array(report.count.beier).fill('贝尔'));
  assert.ok(report.tiltCount > 0 && report.sprites.every(({ facing, levelError, gap }) => facing > 0.99999 && levelError < 1e-6 && gap > 0));
  assert.equal(report.domBoxCount, 0, 'no background container in the world name DOM');
  assert.ok(report.ink.every(({ marginAlpha, coverage }) => marginAlpha.every((alpha) => alpha === 0) &&
    coverage > 0.1 && coverage < 0.62), JSON.stringify(report.ink));
  assert.equal(report.contrast.length, 6);
  assert.ok(report.contrast.every(({ ratio }) => ratio >= 4.5), JSON.stringify(report.contrast));
  assert.ok(report.fade.every(({ nearAlpha, farAlpha, nearInk, farInk, nearHeight, farHeight }) =>
    nearAlpha >= 0.99 && Math.abs(farAlpha - 0.6) < 0.01 && farAlpha <= 0.65 &&
    nearInk > 0.70 && farInk > 0.42 && farInk <= 0.65 && farHeight < nearHeight), JSON.stringify(report.fade));
  assert.ok(report.foreground.exposedPixels > 10 && report.foreground.maskedPixels === 0, JSON.stringify(report.foreground));
  assert.ok(report.walked >= 2, 'player must reach Beier on the spawn route');
  assert.ok(report.maxTuck > 0.5, 'walking into the reef should trigger a Beier retreat');
  assert.ok(report.added.calls > 0 && report.added.calls <= 6 && report.added.triangles > 0 && report.added.triangles <= 40000,
    `A53 render budget ${JSON.stringify(report.added)}`);
  return report;
}

export async function verifyCompanionFollow(page) {
  const report = await page.evaluate(() => {
    const { oceanStar, robotView, camera, cam } = window.__seer;
    const hero = robotView.group.position;
    const pet = oceanStar.pets.group.getObjectByName('yanhuohou');
    const corner = pet.position.clone();
    const { min, max } = pet.geometry.boundingBox;
    const dt = 1 / 60;
    const input = { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    let time = 0;
    const tick = () => {
      time += dt;
      oceanStar.update(time, dt, camera, input, cam);
    };
    const start = (x, z, yaw = 0) => {
      oceanStar.resetToSpawn(cam);
      if (x !== undefined) oceanStar.teleportTo(x, z, Math.PI - yaw, cam);
      cam.yaw = yaw;
      cam.zoom = 1.5;
      Object.assign(input, { moveX: 0, moveY: 0, run: false, ascend: false, descend: false });
      tick();
    };
    const inFrame = () => {
      pet.updateWorldMatrix(true, false);
      camera.updateMatrixWorld();
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        corner.set(x, y, z).applyMatrix4(pet.matrixWorld).project(camera);
        if (Math.abs(corner.x) > 1 || Math.abs(corner.y) > 1 || Math.abs(corner.z) > 1) return false;
      }
      return true;
    };

    start();
    const beforePet = pet.position.clone();
    const beforeHero = hero.clone();
    const distances = [];
    let closest = Infinity;
    let maxStep = 0;
    let playerSpeed = 0;
    let overlapFrames = 0;
    let croppedFrames = 0;
    let airborneFrames = 0;
    for (let frame = 0; frame < 600; frame++) {
      input.moveX = frame >= 151 && frame < 182 ? 0.82 : 0;
      input.moveY = frame < 151 ? 0.78 : frame < 242 ? -0.64 : frame < 308 ? 0.56 : 0;
      input.run = frame >= 90 && frame < 151;
      input.ascend = (frame >= 247 && frame < 273) || (frame >= 352 && frame < 428);
      input.descend = (frame >= 282 && frame < 318) || (frame >= 435 && frame < 525);
      tick();
      distances.push(pet.position.distanceTo(hero));
      const clearance = Math.hypot(pet.position.x - hero.x, pet.position.z - hero.z) - 0.42 - 0.49;
      closest = Math.min(closest, clearance);
      if (clearance < 0.35) overlapFrames++;
      if (!inFrame()) croppedFrames++;
      if (!oceanStar.walker.grounded) airborneFrames++;
      maxStep = Math.max(maxStep, pet.position.distanceTo(beforePet));
      playerSpeed = Math.max(playerSpeed, hero.distanceTo(beforeHero) / dt);
      beforePet.copy(pet.position);
      beforeHero.copy(hero);
    }
    const mean = distances.reduce((sum, distance) => sum + distance, 0) / distances.length;
    const deviation = Math.sqrt(distances.reduce((sum, distance) => sum + (distance - mean) ** 2, 0) / distances.length);
    const testArea = (x, z, yaw, face) => {
      start(x, z, yaw);
      input.moveY = 0.95;
      let cropped = 0;
      const baseY = hero.y;
      for (let frame = 0; frame < 132; frame++) {
        cam.yaw = face();
        tick();
        if (!inFrame()) cropped++;
      }
      return { cropped, rise: hero.y - baseY };
    };
    const steps = oceanStar.world.steps.filter((step) => step.tag === 'terrace-step');
    const entrance = steps[0];
    const target = steps[8];
    const yaw = Math.atan2(entrance.cx - target.cx, entrance.cz - target.cz);
    const stairs = testArea(entrance.cx + Math.sin(yaw) * 1.45, entrance.cz + Math.cos(yaw) * 1.45, yaw,
      () => Math.atan2(hero.x - target.cx, hero.z - target.cz));
    const wall = testArea(3.6, 7.4, -0.55, () => -0.55);
    start();
    cam.zoom = 1;
    tick();
    return {
      frames: distances.length, airborneFrames, deviation, maxStep, playerSpeed, petSpeed: maxStep / dt,
      closest, overlapFrames, croppedFrames, stairs, wall,
    };
  });
  const details = JSON.stringify(report);
  assert.equal(report.frames, 600);
  assert.ok(report.airborneFrames >= 60 && report.stairs.rise >= 0.5, details);
  assert.ok(report.deviation <= 0.25 && report.maxStep <= 0.5, details);
  assert.ok(report.petSpeed <= report.playerSpeed * 1.35 + 1e-8, details);
  assert.equal(report.overlapFrames, 0, details);
  assert.equal(report.croppedFrames + report.stairs.cropped + report.wall.cropped, 0, details);
  return report;
}
