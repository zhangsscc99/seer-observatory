import * as THREE from 'three';

type Point = [number, number, number];
const { sin, cos, PI } = Math;
const { smoothstep } = THREE.MathUtils;

/** Contiguous indexed rings. A single vertex closes each pole, including the
 * bottom of each sponge cavity. No seam normals or intersecting sphere caps. */
class Colony {
  private xyz: number[] = [];
  private rgb: number[] = [];
  private surface: number[] = [];
  private indices: number[] = [];
  private foot = new THREE.Color(0x95778e);
  private crown = new THREE.Color(0xfff4da);
  private tint = new THREE.Color();

  vertex(p: THREE.Vector3, light = 1, growth = 0, sample = p): number {
    const id = this.xyz.length / 3;
    this.xyz.push(p.x, p.y, p.z);
    this.surface.push(sample.x, sample.y, sample.z);
    const t = smoothstep(p.y, -0.06, 0.68);
    this.tint.lerpColors(this.foot, this.crown, t).multiplyScalar(light);
    this.rgb.push(this.tint.r + growth, this.tint.g + growth * 1.62, this.tint.b + growth * 1.25);
    return id;
  }

  join(a: number[], b: number[]) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (a.length > 1) this.indices.push(a[i], b[i % b.length], a[j]);
      if (b.length > 1) this.indices.push(a[j % a.length], b[i], b[j]);
    }
  }

  // Transport the cross section along a quadratic spine. The last rings
  // either roll over the lip and turn inward or form a blunt growing tip.
  limb(start: Point, bend: Point, end: Point, base: number, tip: number, cup = false) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...start), new THREE.Vector3(...bend), new THREE.Vector3(...end));
    const sides = cup ? 16 : base > 0.09 ? 11 : 9;
    const steps = cup ? 8 : base > 0.08 ? 7 : 4;
    const phase = end[0] * 26 + end[2] * 43;
    const u = new THREE.Vector3(1, 0, 0);
    const v = new THREE.Vector3();
    let last = [this.vertex(curve.v0)];
    function radialWave(a: number, t: number) {
      return 0.056 * sin(3 * a + phase + t * 4) + 0.034 * cos(5 * a - 8 * t);
    }
    const ring = (t: number, offset: number, radius: number, light: number, growth = 0) => {
      const p = curve.getPoint(t);
      const axis = curve.getTangent(t);
      u.addScaledVector(axis, -u.dot(axis)).normalize();
      v.crossVectors(u, axis);
      p.addScaledVector(axis, offset * tip);
      const row = [];
      for (let i = 0; i < sides; i++) {
        const a = i * 2 * PI / sides;
        const pit = Math.pow(Math.max(0, sin(17 * t + phase + i * 4.2)), 9);
        const r = radius * (1 + radialWave(a, t) - 0.095 * pit);
        const q = p.clone().addScaledVector(u, r * cos(a)).addScaledVector(v, r * sin(a));
        if (cup) q.addScaledVector(axis, t * t * tip * 0.09 * cos(3 * a + phase));
        row.push(this.vertex(q, light * (1 - 0.18 * pit), growth));
      }
      this.join(last, row);
      last = row;
    };
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const r = THREE.MathUtils.lerp(base, tip, Math.pow(t, 0.66));
      ring(t, 0, r * (1 + 0.06 * sin(t * 10 + phase)), 1, 0.08 * t ** 4);
    }
    if (cup) {
      ring(1, 0.19, tip * 1.04, 1, 0.18);
      ring(1, 0.30, tip * 0.90, 1, 0.34);
      ring(1, 0.27, tip * 0.68, 0.88, 0.21);
      ring(1, 0.10, tip * 0.57, 0.52);
      ring(1, -0.54, tip * 0.50, 0.23);
      ring(1, -1.22, tip * 0.28, 0.12);
    } else {
      ring(1, 0.50, tip * 0.91, 1.05, 0.18);
      ring(1, 0.81, tip * 0.53, 1.1, 0.28);
    }
    const pole = curve.v2.clone().addScaledVector(curve.getTangent(1), tip * (cup ? -1.34 : 0.91));
    this.join(last, [this.vertex(pole, cup ? 0.09 : 1, cup ? 0 : 0.32)]);
  }

  // A warped periodic field folds into winding valleys across the whole
  // dome, including the poles. Recess the grooves and darken their floors.
  brain() {
    let last = [this.vertex(new THREE.Vector3(0, -0.10, 0), 1, 0, new THREE.Vector3(0, -1, 0))];
    for (let j = 1; j < 29; j++) {
      const lat = (j / 29 - 0.5) * PI;
      const row = [];
      for (let i = 0; i < 52; i++) {
        const a = i * PI / 26;
        const x = cos(a) * cos(lat), y = sin(lat), z = sin(a) * cos(lat);
        const u = 10 * x + 2 * sin(4 * z), v = 9 * y + 1.6 * cos(5 * x), w = 10 * z + 2 * sin(4 * y);
        const fold = sin(u) * cos(v) + sin(v) * cos(w) + sin(w) * cos(u);
        const crest = smoothstep(Math.abs(fold), 0.02, 0.86);
        const r = 0.92 + 0.106 * crest + 0.064 * cos(4 * a + 2 * y) * cos(lat) + 0.024 * sin(u + w);
        const p = new THREE.Vector3(0.41 * x * r, 0.20 + 0.30 * y * r, 0.35 * z * r);
        row.push(this.vertex(p, 0.48 + crest * 0.62, 0.13 * crest, new THREE.Vector3(x, y, z)));
      }
      this.join(last, row);
      last = row;
    }
    this.join(last, [this.vertex(new THREE.Vector3(0, 0.50, 0), 1, 0, new THREE.Vector3(0, 1, 0))]);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3));
    g.setAttribute('coralSurface', new THREE.Float32BufferAttribute(this.surface, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

export function createSmallCoralGeometry(variant: number): THREE.BufferGeometry {
  const c = new Colony();
  switch (variant) {
    case 0: { // Lace fan. Stagger the two wings in depth and bridge the forks.
      c.limb([0, -0.09, 0], [-0.07, 0.24, 0.01], [0.02, 0.69, -0.02], 0.15, 0.055);
      for (const s of [-1, 1]) {
        const y = s === 1 ? 0.04 : 0;
        c.limb([-0.02, 0.10, 0], [0.32 * s, 0.22, 0.12 * s], [0.36 * s, 0.50+y, 0.06 * s], 0.105, 0.051);
        c.limb([0, 0.24, 0], [0.21 * s, 0.35, -0.08 * s], [0.21 * s, 0.63-y, -0.09 * s], 0.086, 0.052);
        c.limb([0.20 * s, 0.26, 0.06 * s], [0.41 * s, 0.27, 0.1 * s], [0.49 * s, 0.40-y, 0.08 * s], 0.070, 0.047);
        c.limb([0.17 * s, 0.45, -0.06 * s], [0.27 * s, 0.44, 0], [0.32 * s, 0.61-y, 0.04 * s], 0.062, 0.046);
        c.limb([0.01 * s, 0.48, -0.01], [0.11 * s, 0.49, -0.04 * s], [0.17 * s, 0.48, -0.06 * s], 0.046, 0.037);
        c.limb([0.30 * s, 0.39, 0.08 * s], [0.4 * s, 0.40, 0.09 * s], [0.44 * s, 0.54-y, 0.12 * s], 0.06, 0.037);
      }
      break;
    }
    case 1: { // Vase sponges with scalloped, rolled rims and deep throats.
      c.limb([0, -0.08, 0], [-0.03, 0.25, 0], [0.02, 0.63, -0.07], 0.16, 0.129, true);
      for (let i = 0; i < 5; i++) {
        const a = i * PI * 0.4 + 0.3;
        const x = cos(a), z = sin(a);
        const h = [0.44, 0.30, 0.53, 0.39, 0.48][i];
        c.limb([0.09 * x, -0.05, 0.09 * z], [0.18 * x, 0.22, 0.16 * z],
          [0.26 * x, h, 0.26 * z], 0.115, 0.062 + h * 0.091, true);
      }
      break;
    }
    case 2:
      c.brain();
      break;
    case 3: { // Staghorn with three radial scaffold branches and smaller tines.
      c.limb([0, -0.08, 0], [0.07, 0.32, -0.07], [-0.05, 0.65, 0], 0.145, 0.065);
      for (let i = 0; i < 3; i++) {
        const a = i * PI * 2 / 3;
        const x = cos(a), z = sin(a), h = 0.47 + i * 0.055;
        c.limb([0.02, 0.10, 0], [0.31 * x, 0.23, 0.30 * z], [0.27 * x, h, 0.27 * z], 0.105, 0.064);
        c.limb([0.20 * x, 0.28, 0.20 * z], [0.31 * x-0.14 * z, 0.32, 0.31 * z+0.14 * x],
          [0.29 * x-0.18 * z, h-0.04, 0.29 * z+0.18 * x], 0.075, 0.05);
        c.limb([0.01, 0.36, -0.03], [0.13 * x+0.10 * z, 0.43, 0.13 * z-0.10 * x],
          [0.13 * x+0.14 * z, h+0.10, 0.13 * z-0.14 * x], 0.071, 0.049);
      }
      break;
    }
    default: throw new RangeError('Unknown small coral variant ' + variant);
  }
  return c.geometry();
}
