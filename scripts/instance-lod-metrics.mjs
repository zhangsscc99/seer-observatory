const SHELLS = 'cc0-seashells-instanced';
const ORANGE_CORAL = 'orange-tuft-glb-instanced';
const MOUNTAIN_PEAKS = ['distant-mountain-glb-pitted-peaks', 'distant-mountain-glb-plateau-mesas'];
const VEGETATION = ['grass-tuft-instanced', 'seagrass-band-0-seagrass-band-core'];

export function checkInstanceLods(report) {
  if (!report) return ['missing instance LOD report'];
  const failures = [];
  for (const name of [SHELLS, ORANGE_CORAL, ...MOUNTAIN_PEAKS, ...VEGETATION]) {
    if (!report.batches.some((batch) => batch.name === name && batch.triangles.length === 3)) {
      failures.push(`${name} has no three-level geometry`);
    }
  }
  for (const batch of report.batches) {
    if (!batch.materialReady) failures.push(`${batch.name} has a missing material or texture`);
    if (Object.values(batch.passes).some((pass) => pass.lockedOutsideLod0 > 0)) {
      failures.push(`${batch.name} changed geometry in the near field`);
    }
    if (batch.triangles.length !== 3) continue;
    const [original, middle, distant] = batch.triangles;
    if (middle / original < 0.50 || middle / original > 0.60 || distant / original < 0.25 || distant / original > 0.30) {
      failures.push(`${batch.name} has invalid LOD triangle counts ${batch.triangles.join('/')}`);
    }
    if (batch.geometryErrors[0] !== 0 || batch.geometryErrors[1] <= 0 ||
        !Number.isFinite(batch.geometryErrors[2]) || batch.geometryErrors[2] < batch.geometryErrors[1]) {
      failures.push(`${batch.name} has invalid geometric errors ${batch.geometryErrors.join('/')}`);
    }
    if ([SHELLS, ORANGE_CORAL].includes(batch.name) && !['map', 'normalMap'].every((map) => batch.textures.includes(map))) {
      failures.push(`${batch.name} is missing its base color or normal texture`);
    }
  }
  return failures;
}

export async function measurePassVisibility(page) {
  return page.evaluate(() => {
    const { oceanStar, camera, cam } = window.__seer;
    const time = oceanStar.mats.timeUniform.value;
    const eye = camera.position.toArray();
    const savedCamera = oceanStar.camOverride;
    const idle = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    const result = {
      reflectionOnly: 0,
      shadowOnly: 0,
      sameCountSwaps: 0,
      staleStaticUploads: 0,
      redundantStaticUploads: 0,
      offscreenFish: 0,
      offscreenVents: 0,
      offscreenUploads: 0,
      hysteresis: [],
    };
    try {
      const coral = oceanStar.lodBatches.find(({ mesh }) => mesh.name === 'orange-tuft-glb-instanced');
      const box = coral.bounds[0];
      const nearEye = box.getCenter(camera.position.clone());
      const distantEye = nearEye.clone().addScaledVector(camera.getWorldDirection(nearEye.clone()), -12);
      const errors = coral.lods.map(({ error }) => error * coral.scales[0]);
      const view = {
        intersectsBox: (bounds) => bounds.containsBox(box),
        pixelsPerUnit: () => 0,
      };
      for (const [level, pixels, eye] of [
        [2, 0.30, nearEye], [1, 0.70, distantEye], [1, 0.54, distantEye],
        [2, 0.54, distantEye], [2, 0.70, distantEye], [2, 0.81, distantEye],
        [2, 0.70, distantEye], [2, 0.54, distantEye], [1, 0.81, distantEye],
      ]) {
        view.pixelsPerUnit = () => pixels / errors[level];
        coral.select('main', view, eye, distantEye, 1);
        result.hysteresis.push(coral.audit().passes.main.levels.findIndex(({ members }) => members.includes(0)));
      }

      let previous = oceanStar.getInstanceLodReport();
      for (let step = 0; step <= 24; step++) {
        // The first two frames hold the same camera and cover unchanged static buffers.
        const yaw = Math.max(0, step - 1) * Math.PI / 12;
        const target = [eye[0] + 20 * Math.sin(yaw), eye[1] - 2, eye[2] - 20 * Math.cos(yaw)];
        oceanStar.setCamera(eye, target, camera.fov, false, 'core');
        if (step === 24) oceanStar.applyPreset('water-lookup');
        oceanStar.update(time, 0, camera, idle, cam);
        const current = oceanStar.getInstanceLodReport();
        for (const [i, batch] of current.batches.entries()) {
          const main = new Set(batch.passes.main.levels.flatMap((level) => level.members));
          for (const [pass, state] of Object.entries(batch.passes)) {
            for (const [j, currentLevel] of state.levels.entries()) {
              const { members, matrixVersion } = currentLevel;
              const old = previous.batches[i].passes[pass].levels[j];
              const sameCount = members.length === old.members.length;
              const changed = !sameCount || members.some((member, k) => member !== old.members[k]);
              if (changed && sameCount) result.sameCountSwaps++;
              if (changed && members.length && matrixVersion === old.matrixVersion) result.staleStaticUploads++;
              if (!changed && matrixVersion !== old.matrixVersion) result.redundantStaticUploads++;
              if (pass === 'reflection') result.reflectionOnly += members.filter((id) => !main.has(id)).length;
              if (pass === 'shadow') result.shadowOnly += members.filter((id) => !main.has(id)).length;
            }
          }
        }
        for (const [i, batch] of current.animated.entries()) {
          if (batch.count > 0) continue;
          if (batch.name.includes('fish')) result.offscreenFish++;
          if (batch.name.includes('bubble')) result.offscreenVents++;
          if (batch.matrixVersion !== previous.animated[i].matrixVersion) result.offscreenUploads++;
        }
        previous = current;
      }
    } finally {
      if (savedCamera) {
        oceanStar.setCamera(savedCamera.pos.toArray(), savedCamera.lookAt.toArray(), savedCamera.fov, savedCamera.showHero, savedCamera.biomeOverride);
      } else {
        oceanStar.clearCamera();
      }
    }
    return result;
  });
}

export async function measureInstanceTransitions(page) {
  return page.evaluate(() => {
    const { oceanStar, camera, cam, post } = window.__seer;
    const { renderer } = post;
    const gl = renderer.getContext();
    const reflection = oceanStar.waterReflectionRT;
    const mirror = oceanStar.waterReflectionCamera;
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const savedCamera = oceanStar.camOverride;
    const comparisonTime = 1.25;
    const idle = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    const start = camera.position.clone();
    const look = camera.getWorldDirection(camera.position.clone()).multiplyScalar(20).add(start);
    const positions = [
      { name: 'current', pos: start.toArray(), lookAt: look.toArray(), fov: camera.fov },
      ...oceanStar.presets.filter(({ name }) => ['overview', 'water-lookup', 'terrace-cave'].includes(name)),
      { name: 'outer-lagoon', pos: start.clone().addScaledVector(look.clone().sub(start).normalize(), -63).toArray(), lookAt: look.toArray(), fov: 52 },
    ];
    const matrix = camera.matrixWorld.clone();
    const point = camera.position.clone();
    const clamped = (value, extent) => Math.min(extent, Math.max(0, value));
    const srgb = Uint8Array.from({ length: 256 }, (_, index) => {
      const x = index / 255;
      return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
    });
    const sample = () => {
      oceanStar.renderWaterReflection();
      post.render();
      const main = new Uint8Array(width * height * 4);
      const mirrored = new Uint8Array(reflection.width * reflection.height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, main);
      renderer.readRenderTargetPixels(reflection, 0, 0, reflection.width, reflection.height, mirrored);
      return { main, mirrored };
    };

    function projectedRect(mesh, box, index, view, w, h) {
      mesh.getMatrixAt(index, matrix);
      matrix.premultiply(mesh.matrixWorld);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const x of [box.min.x, box.max.x]) {
        for (const y of [box.min.y, box.max.y]) {
          for (const z of [box.min.z, box.max.z]) {
            point.set(x, y, z).applyMatrix4(matrix).project(view);
            minX = Math.min(minX, (point.x + 1) * w / 2);
            maxX = Math.max(maxX, (point.x + 1) * w / 2);
            minY = Math.min(minY, (point.y + 1) * h / 2);
            maxY = Math.max(maxY, (point.y + 1) * h / 2);
          }
        }
      }
      // Include the edge pixels affected by antialiasing and the scene outline pass.
      return [
        clamped(Math.floor(minX) - 2, w), clamped(Math.floor(minY) - 2, h),
        clamped(Math.ceil(maxX) + 2, w), clamped(Math.ceil(maxY) + 2, h),
      ];
    }

    function measure(before, after, rect, w, encode) {
      const hist = new Uint32Array(256);
      const [minX, minY, maxX, maxY] = rect;
      const area = (maxX - minX) * (maxY - minY);
      if (area <= 0) return { p99: 0, changed: 0, over8: 0 };
      for (let y = minY; y < maxY; y++) {
        for (let x = minX; x < maxX; x++) {
          const i = (y * w + x) * 4;
          let delta = 0;
          for (let c = 0; c < 3; c++) {
            const a = before[i + c], b = after[i + c];
            delta = Math.max(delta, encode ? Math.abs(srgb[a] - srgb[b]) : Math.abs(a - b));
          }
          hist[delta]++;
        }
      }
      let p99 = 0;
      let cumulative = hist[0];
      while (cumulative < Math.ceil(area * 0.99)) cumulative += hist[++p99];
      const over8 = hist.subarray(9).reduce((sum, count) => sum + count, 0) / area;
      return { p99, changed: area - hist[0], over8 };
    }

    const samples = [];
    const frames = [];
    let controlChanged = 0;
    let missingMaterials = 0;
    try {
      for (const pose of positions) {
        oceanStar.setCamera(pose.pos, pose.lookAt, pose.fov, false, 'core');
        oceanStar.update(comparisonTime, 0, camera, idle, cam);
        const batches = oceanStar.getInstanceLodReport().batches.filter(({ triangles }) => triangles.length === 3);
        const switches = [];
        for (const { name, passes, materialReady } of batches) {
          if (!materialReady) missingMaterials++;
          const original = oceanStar.group.getObjectByName(name);
          for (const pass of ['main', 'reflection']) {
            for (const level of [1, 2]) {
              if (!passes[pass]?.levels[level].members.length) continue;
              const mesh = oceanStar.group.getObjectByName(`${name}-${pass}-lod${level}`);
              if (mesh.material !== original.material) missingMaterials++;
              switches.push({ name, pass, level, mesh, original: original.geometry, coarse: mesh.geometry });
            }
          }
        }
        let before;
        try {
          // Use the exact same visible members, materials, camera, animation and shadow snapshot.
          for (const item of switches) item.mesh.geometry = item.original;
          before = sample();
        } finally {
          for (const item of switches) item.mesh.geometry = item.coarse;
        }
        const after = sample();
        frames.push({
          view: pose.name,
          main: measure(before.main, after.main, [0, 0, width, height], width, false),
          reflection: measure(before.mirrored, after.mirrored, [0, 0, reflection.width, reflection.height], reflection.width, true),
        });
        if (pose === positions[0]) {
          const same = sample();
          controlChanged = measure(after.main, same.main, [0, 0, width, height], width, false).changed;
        }
        for (const { name, pass, level, mesh, original } of switches) {
          const reflected = pass === 'reflection';
          const view = reflected ? mirror : camera;
          const w = reflected ? reflection.width : width;
          const h = reflected ? reflection.height : height;
          const a = reflected ? before.mirrored : before.main;
          const b = reflected ? after.mirrored : after.main;
          const bounds = [w, h, 0, 0];
          for (let i = 0; i < mesh.count; i++) {
            const rect = projectedRect(mesh, original.boundingBox, i, view, w, h);
            bounds[0] = Math.min(bounds[0], rect[0]);
            bounds[1] = Math.min(bounds[1], rect[1]);
            bounds[2] = Math.max(bounds[2], rect[2]);
            bounds[3] = Math.max(bounds[3], rect[3]);
          }
          samples.push({ view: pose.name, name, pass, level, ...measure(a, b, bounds, w, reflected) });
        }
      }
    } finally {
      if (savedCamera) {
        oceanStar.setCamera(savedCamera.pos.toArray(), savedCamera.lookAt.toArray(), savedCamera.fov, savedCamera.showHero, savedCamera.biomeOverride);
      } else {
        oceanStar.clearCamera();
      }
    }
    return { samples, frames, controlChanged, missingMaterials };
  });
}
