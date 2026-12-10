export const natlightPoses = ['spawn', 'surface-60deg', 'sand-close', 'east-cliff', 'hover-8m'];

// This function runs in the browser for both the screenshots and the lighting probes.
export function selectNatlightCamera(pose) {
  const { oceanStar } = window.__seer;
  const { x, y, z } = oceanStar.world.spawn;
  if (pose === 'surface-60deg') {
    const eye = y + 1.6;
    oceanStar.setCamera([x, eye, z], [x - 0.7, eye + Math.sqrt(3) * 6, z - Math.sqrt(36 - 0.49)], 49, false, 'core');
  } else if (pose === 'sand-close') {
    oceanStar.setCamera([x, y + 1.45, z + 0.65], [x, y, z - 0.6], 49, false, 'core');
  } else if (pose === 'hover-8m') {
    oceanStar.setCamera([x + 0.6, y + 8, z + 1.8], [x, y, z - 2.4], 48, false, 'core');
  } else if (pose === 'spawn') {
    oceanStar.clearCamera();
  } else {
    oceanStar.applyPreset(pose === 'east-cliff' ? 'biome-east' : pose);
  }
}

export async function measureNaturalLight(page) {
  const readings = { shafts: [], east: [], caustics: [], surface: [] };
  for (const [name, pose] of Object.entries({
    shafts: 'ref4-hero', east: 'east-cliff', caustics: 'hover-8m', surface: 'surface-60deg',
  })) {
    await page.evaluate(selectNatlightCamera, pose);
    readings[name] = await page.evaluate((name) => {
      const { oceanStar, camera, cam, post } = window.__seer;
      const { renderer } = post;
      const gl = renderer.getContext();
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      const rays = ['volumetric-god-rays', 'east-cliff-volumetric-god-rays'].map((id) => oceanStar.group.getObjectByName(id));
      const groundStrength = oceanStar.mats.ground.userData.uCausticStrength;
      const reflection = oceanStar.mats.shared.uReflectionStrength;
      const shadow = oceanStar.mats.shared.uHasShadowMap;
      const sync = oceanStar.syncVolumetricUniforms;
      const idle = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
      const luma = (rgba, i) => 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      const offset = (x, y) => 4 * ((height - 1 - y) * width + x);
      const mean = (nums) => nums.reduce((a, b) => a + b, 0) / Math.max(1, nums.length);
      const variation = (nums) => {
        const avg = mean(nums);
        return Math.sqrt(mean(nums.map((n) => (n - avg) ** 2))) / Math.max(0.001, avg);
      };
      const quantile = (sorted, fraction) => sorted[Math.floor((sorted.length - 1) * fraction)] ?? 0;
      const round = (n) => Number(n.toFixed(3));
      const sorted = (nums) => nums.sort((a, b) => a - b);

      function frame() {
        post.render();
        const rgba = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        return rgba;
      }

      function withoutRays() {
        const visible = rays.map((ray) => ray.visible);
        try {
          for (const ray of rays) ray.visible = false;
          return frame();
        } finally {
          rays.forEach((ray, i) => { ray.visible = visible[i]; });
        }
      }

      function shaftProfiles(on, off) {
        const profiles = [];
        for (const [top, bottom] of [[0.07, 0.19], [0.19, 0.31]]) {
          const x0 = Math.floor(width * 0.04);
          const x1 = Math.ceil(width * 0.96);
          const y0 = Math.floor(height * top);
          const y1 = Math.ceil(height * bottom);
          const profile = new Float32Array(width);
          for (let x = x0; x < x1; ++x) {
            for (let y = y0; y < y1; y += 2) {
              const i = offset(x, y);
              profile[x] += Math.max(0, luma(on, i) - luma(off, i)) / Math.ceil((y1 - y0) / 2);
            }
          }
          const smoothed = profile.map((value, x) => x >= 2 && x < width - 2
            ? (profile[x - 2] + profile[x - 1] + value + profile[x + 1] + profile[x + 2]) / 5 : value);
          const peak = Math.max(...smoothed);
          const candidates = [];
          for (let x = x0 + 15; x < x1 - 15; ++x) {
            const value = smoothed[x];
            if (value < Math.max(5, peak * 0.20) || value < Math.max(...smoothed.subarray(x - 11, x + 12))) continue;
            let left = x;
            let right = x;
            while (left > x0 && smoothed[left] > value * 0.5) left--;
            while (right < x1 && smoothed[right] > value * 0.5) right++;
            if (right - left >= 6 && left > x0 && right < x1) candidates.push({ left, right, value });
          }
          // Peaks on a shared half-height shoulder count as one shaft.
          const peaks = [];
          for (const candidate of candidates.sort((a, b) => b.value - a.value)) {
            if (peaks.every((p) => candidate.right <= p.left || candidate.left >= p.right)) peaks.push(candidate);
          }
          profiles.push({
            peak: round(peak), count: peaks.length,
            widthVariation: round(variation(peaks.map(({ left, right }) => right - left))),
            strengthVariation: round(variation(peaks.map(({ value }) => value))),
          });
        }
        return profiles;
      }

      function cliffShadow(on, off) {
        let unshadowed;
        try {
          oceanStar.syncVolumetricUniforms = (...args) => {
            sync.apply(oceanStar, args);
            shadow.value = 0;
          };
          unshadowed = frame();
        } finally {
          oceanStar.syncVolumetricUniforms = sync;
        }
        let illuminated = 0;
        let interrupted = 0;
        for (let y = Math.floor(height * 0.23); y < height * 0.79; y += 2) {
          for (let x = Math.floor(width * 0.15); x < width * 0.85; x += 2) {
            const i = offset(x, y);
            const available = luma(unshadowed, i) - luma(off, i);
            if (available < 5) continue;
            illuminated++;
            if (luma(on, i) - luma(off, i) <= available * 0.50) interrupted++;
          }
        }
        return { illuminated, interrupted, fraction: round(interrupted / Math.max(1, illuminated)) };
      }

      function causticPatches(on) {
        let off;
        const strength = groundStrength.value;
        try {
          groundStrength.value = 0;
          off = frame();
        } finally {
          groundStrength.value = strength;
        }
        const patches = [];
        const samples = [];
        const size = Math.floor(height * 0.072);
        for (let y0 = Math.floor(height * 0.14); y0 + size < height * 0.88; y0 += size) {
          for (let x0 = Math.floor(width * 0.22); x0 + size < width * 0.78; x0 += size) {
            const patch = [];
            for (let y = y0; y < y0 + size; y += 2) {
              for (let x = x0; x < x0 + size; x += 2) {
                const i = offset(x, y);
                // Restrict the grid to exposed golden sand, excluding rocks, fish and pink coral.
                if (off[i] < off[i + 1] * 1.12 || off[i + 1] < off[i + 2] * 1.36) continue;
                patch.push(Math.max(0, luma(on, i) - luma(off, i)));
              }
            }
            if (patch.length < size * size / 8) continue;
            patches.push(mean(patch));
            samples.push(...patch);
          }
        }
        return {
          patches: patches.length, variation: round(variation(patches)),
          lowLight: round(samples.filter((n) => n <= 2).length / Math.max(1, samples.length)),
          crest: round(quantile(sorted(samples), 0.96)),
        };
      }

      function surfaceContrast(on) {
        let off;
        const strength = reflection.value;
        try {
          reflection.value = 0;
          off = frame();
        } finally {
          reflection.value = strength;
        }
        const facing = [];
        const specular = [];
        for (let y = Math.floor(height * 0.08); y < height * 0.94; y += 3) {
          for (let x = Math.floor(width * 0.21); x < width * 0.79; x += 3) {
            const i = offset(x, y);
            if (y < height * 0.47) facing.push(luma(on, i));
            if (y > height * 0.72) specular.push(Math.abs(luma(on, i) - luma(off, i)));
          }
        }
        sorted(facing);
        return {
          contrast: round(quantile(facing, 0.90) - quantile(facing, 0.10)),
          bright: round(quantile(facing, 0.90)),
          mirrorDelta: round(quantile(sorted(specular), 0.90)),
        };
      }

      return [1.25, 4.75, 9.5].map((time) => {
        for (let i = 0; i < 4; ++i) oceanStar.update(time, 0, camera, idle, cam);
        oceanStar.renderWaterReflection();
        const on = frame();
        if (name === 'shafts') return shaftProfiles(on, withoutRays());
        if (name === 'east') return cliffShadow(on, withoutRays());
        if (name === 'caustics') return causticPatches(on);
        return surfaceContrast(on);
      });
    }, name);
  }
  return readings;
}
