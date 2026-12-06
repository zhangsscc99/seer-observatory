// Stylized AAA cel-shaded / painterly procedural materials & canvas textures for Ocean Star.
// Palette & tone-stepped shading calibrated directly against docs/reference/oceanstar/ref4-coast-MAIN.jpg.
import * as THREE from 'three';
import { mulberry32 } from '../../../game/rng.ts';

export interface OceanStarMaterials {
  gradientMap: THREE.DataTexture;
  ground: THREE.MeshToonMaterial;
  pittedCliff: THREE.MeshToonMaterial;
  poreRim: THREE.MeshToonMaterial;
  poreDark: THREE.MeshBasicMaterial;
  emblemStone: THREE.MeshToonMaterial;
  emblemFace: THREE.MeshToonMaterial;
  orangeCoral: THREE.MeshToonMaterial;
  sandstone: THREE.MeshToonMaterial;
  caveRock: THREE.MeshToonMaterial;
  caveInterior: THREE.MeshBasicMaterial;
  pinkCrystal: THREE.MeshStandardMaterial;
  cyanCrystal: THREE.MeshStandardMaterial;
  blobCoral: THREE.MeshToonMaterial;
  starfish: THREE.MeshToonMaterial;
  ridgePurple: THREE.MeshToonMaterial;
  boulderGrey: THREE.MeshToonMaterial;
  boulderBlue: THREE.MeshToonMaterial;
  pinkCoral: THREE.MeshToonMaterial;
  purpleCoral: THREE.MeshToonMaterial;
  orangeTuft: THREE.MeshToonMaterial;
  mushroomCapPink: THREE.MeshToonMaterial;
  mushroomCapLavender: THREE.MeshToonMaterial;
  mushroomStem: THREE.MeshToonMaterial;
  grass: THREE.MeshToonMaterial;
  agave: THREE.MeshToonMaterial;
  sky: THREE.ShaderMaterial;
  timeUniform: { value: number };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toColorTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

/** 4-band crisp-yet-soft cel-shading gradient map for stylized AAA / Roco Kingdom look */
function createToonGradient(): THREE.DataTexture {
  // Bright sunlit highlights, warm midtone, clean shadow floor (never dead black!)
  const tones = new Uint8Array([
    132, 132, 132, 255,
    182, 182, 182, 255,
    228, 228, 228, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(tones, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Adds stylized Fresnel rim light & subtle cool-shadow tint to MeshToonMaterial */
function stylizeToon(
  mat: THREE.MeshToonMaterial,
  opts: { rimColor?: number; rimStrength?: number; sway?: number; timeUniform?: { value: number } } = {},
): THREE.MeshToonMaterial {
  const rimCol = new THREE.Color(opts.rimColor ?? 0xfff3d8);
  const rimStr = opts.rimStrength ?? 0.22;
  const sway = opts.sway ?? 0;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStr };
    if (sway > 0 && opts.timeUniform) {
      shader.uniforms.uTime = opts.timeUniform;
      shader.uniforms.uSway = { value: sway };
      shader.vertexShader =
        `uniform float uTime;\nuniform float uSway;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float hFactor = clamp(position.y * 0.55, 0.0, 1.5);
          float phase = position.x * 0.7 + position.z * 0.9;
          transformed.x += sin(uTime * 1.65 + phase) * uSway * hFactor;
          transformed.z += cos(uTime * 1.35 + phase * 1.2) * uSway * 0.7 * hFactor;`,
        );
    }
    shader.fragmentShader =
      `uniform vec3 uRimColor;\nuniform float uRimStrength;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `vec3 viewDirN = normalize(vViewPosition);
        float ndv = clamp(dot(normalize(vNormal), viewDirN), 0.0, 1.0);
        float rim = smoothstep(0.58, 0.96, 1.0 - ndv) * uRimStrength;
        gl_FragColor.rgb += uRimColor * rim;
        #include <dithering_fragment>`,
      );
  };
  return mat;
}

function createGroundTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = mulberry32(101);
  // Warm golden-ochre coastal sand base
  ctx.fillStyle = '#e7cf8a';
  ctx.fillRect(0, 0, 512, 512);

  // Soft painterly olive-moss & warm sand patches
  for (let i = 0; i < 160; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 18 + rng() * 54;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const warm = rng() > 0.42;
    g.addColorStop(0, warm ? 'rgba(244, 224, 158, 0.28)' : 'rgba(176, 194, 102, 0.22)');
    g.addColorStop(1, 'rgba(231, 207, 138, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle painterly sand ripples & pebble flecks
  for (let i = 0; i < 420; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 3 + rng() * 14;
    const h = 1.5 + rng() * 3.5;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255, 244, 206, 0.25)' : 'rgba(196, 166, 98, 0.22)';
    ctx.fillRect(x, y, w, h);
  }
  // Soft REF3 stylized sunlit caustic web bands (delicate warm-cream & aqua shimmer)
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 250, 214, 0.24)';
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 24; i++) {
    const cx = rng() * 512;
    const cy = rng() * 512;
    const rx = 24 + rng() * 44;
    const ry = 18 + rng() * 32;
    const rot = rng() * Math.PI;
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        ctx.beginPath();
        ctx.ellipse(cx + ox, cy + oy, rx, ry, rot, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
  return toColorTexture(c, 5, 5);
}

function createPittedBlueTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = mulberry32(202);
  // Cerulean-azure vertical gradient matching ref4 left cliff
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#6bb0f2');
  grad.addColorStop(0.45, '#4c8ad8');
  grad.addColorStop(1, '#335ea6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Stylized faceted stone planes & ridge highlights
  for (let i = 0; i < 75; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const rx = 20 + rng() * 68;
    const ry = 14 + rng() * 44;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(130, 196, 255, 0.16)' : 'rgba(34, 62, 128, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Crisp stylized rock crack lines
  ctx.strokeStyle = 'rgba(28, 50, 102, 0.38)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 36; i++) {
    let x = rng() * 512;
    let y = rng() * 512;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rng() - 0.5) * 60;
      y += 15 + rng() * 35;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toColorTexture(c, 2, 2);
}

function createEmblemTextures(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(512, 512);
  const [ec, ectx] = makeCanvas(512, 512);

  // Transparent background so only the carved glowing cyan rune overlays seamlessly on the faceted stone!
  ctx.clearRect(0, 0, 512, 512);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  // Draw the iconic stylized cyan botanical/leaf rune from ref4-coast-MAIN.jpg
  const drawRune = (g: CanvasRenderingContext2D, color: string, width: number, blur: number) => {
    g.save();
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.shadowColor = color;
    g.shadowBlur = blur;

    // Central vertical stem
    g.beginPath();
    g.moveTo(256, 95);
    g.bezierCurveTo(252, 210, 260, 320, 256, 425);
    g.stroke();

    // Top diamond bud
    g.beginPath();
    g.moveTo(256, 84);
    g.quadraticCurveTo(286, 134, 256, 176);
    g.quadraticCurveTo(226, 134, 256, 84);
    g.stroke();

    // Upper sweeping pair of botanical leaves
    for (const dir of [-1, 1]) {
      g.beginPath();
      g.moveTo(256, 220);
      g.bezierCurveTo(256 + dir * 75, 195, 256 + dir * 102, 135, 256 + dir * 74, 128);
      g.bezierCurveTo(256 + dir * 48, 138, 256 + dir * 40, 180, 256, 220);
      g.stroke();

      // Middle curling leaf tendrils
      g.beginPath();
      g.moveTo(256, 278);
      g.bezierCurveTo(256 + dir * 92, 268, 256 + dir * 116, 212, 256 + dir * 84, 206);
      g.bezierCurveTo(256 + dir * 64, 214, 256 + dir * 56, 252, 256, 278);
      g.stroke();

      // Lower graceful flourishes
      g.beginPath();
      g.moveTo(256, 354);
      g.bezierCurveTo(256 + dir * 68, 345, 256 + dir * 82, 304, 256 + dir * 52, 298);
      g.stroke();
    }

    // Small glowing base diamond
    g.beginPath();
    g.moveTo(256, 400);
    g.lineTo(272, 424);
    g.lineTo(256, 446);
    g.lineTo(240, 424);
    g.closePath();
    g.stroke();

    g.restore();
  };

  // Carved shadow groove + bright glowing cyan core
  drawRune(ctx, '#3b7c8a', 20, 8);
  drawRune(ctx, '#6cf7eb', 10, 18);
  drawRune(ctx, '#d8ffff', 4, 6);

  drawRune(ectx, '#44e8dc', 18, 26);
  drawRune(ectx, '#b8fffb', 7, 10);

  return {
    map: toColorTexture(c, 1, 1),
    emissiveMap: toColorTexture(ec, 1, 1),
  };
}

function createOrangeCoralTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = mulberry32(303);
  // Warm burnt-orange to sunlit amber-orange gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#f49038');
  grad.addColorStop(0.5, '#dc6626');
  grad.addColorStop(1, '#b6481c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Iconic creamy-tan / warm yellow-ochre coral spots along the branches (ref4 centerpiece!)
  for (let i = 0; i < 190; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const rx = 5 + rng() * 11;
    const ry = 7 + rng() * 14;
    ctx.fillStyle = rng() > 0.35 ? 'rgba(248, 206, 132, 0.52)' : 'rgba(148, 52, 20, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  return toColorTexture(c, 1, 2);
}

function createSandstoneTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = mulberry32(404);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#f9ebca');
  grad.addColorStop(0.55, '#ebd4a2');
  grad.addColorStop(1, '#d4b780');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Sedimentary horizontal bands + stylized warm ochre shadow crevices
  for (let i = 0; i < 36; i++) {
    const y = rng() * 512;
    const h = 4 + rng() * 16;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255, 248, 224, 0.26)' : 'rgba(182, 146, 88, 0.22)';
    ctx.fillRect(0, y, 512, h);
  }
  return toColorTexture(c, 2, 2);
}

function createBlobCoralTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  // Saturated bright lime-green dome (ref4 lower-right!)
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#84d854');
  grad.addColorStop(0.55, '#64bc42');
  grad.addColorStop(1, '#43902c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Big clean creamy-white polka/oval spots (distinctive ref4 signature!)
  const spots: Array<[number, number, number, number]> = [
    [72, 110, 42, 34],
    [196, 82, 46, 36],
    [332, 108, 44, 34],
    [454, 96, 38, 32],
    [126, 218, 48, 40],
    [264, 198, 52, 42],
    [402, 226, 46, 38],
    [52, 256, 38, 32],
    [174, 336, 46, 36],
    [318, 322, 48, 38],
    [452, 344, 42, 34],
    [88, 420, 40, 32],
    [244, 434, 42, 34],
    [388, 428, 38, 30],
  ];
  for (const [x, y, rx, ry] of spots) {
    // Soft green halo ring
    ctx.fillStyle = 'rgba(64, 138, 42, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y + 4, rx + 5, ry + 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Creamy-white spot
    ctx.fillStyle = '#eef5dc';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return toColorTexture(c, 1, 1);
}

function createSkyShader(timeUniform: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: timeUniform,
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Bright coastal sky blue -> airy azure -> warm creamy-peach horizon (ref4!)
        vec3 horizonCol = vec3(0.97, 0.91, 0.84);
        vec3 midSkyCol  = vec3(0.58, 0.80, 0.98);
        vec3 zenithCol  = vec3(0.35, 0.64, 0.94);

        vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.28, h));
        sky = mix(sky, zenithCol, smoothstep(0.24, 0.85, h));

        // Stylized billowy cumulus clouds near the horizon & mid-sky
        float az = atan(d.x, -d.z);
        vec2 cloudUv = vec2(az * 2.2 + uTime * 0.008, h * 5.2);
        float n1 = fbm(cloudUv * 1.45);
        float n2 = fbm(cloudUv * 2.9 + vec2(4.2, 1.7));
        float cloudBand = smoothstep(0.03, 0.14, h) * (1.0 - smoothstep(0.32, 0.62, h));
        float cMask = smoothstep(0.46, 0.62, n1 * 0.72 + n2 * 0.28) * cloudBand;

        // Warm cream-ivory cloud tops + soft peach-lavender undersides
        vec3 cloudLit = vec3(1.0, 0.96, 0.90);
        vec3 cloudShade = vec3(0.88, 0.78, 0.82);
        vec3 cloudCol = mix(cloudShade, cloudLit, smoothstep(0.10, 0.30, h + (n2 - 0.5) * 0.18));
        sky = mix(sky, cloudCol, cMask * 0.92);

        // Soft warm sun glow behind the upper-left clouds
        vec3 sunDir = normalize(vec3(-0.35, 0.42, -0.84));
        float sunDot = max(dot(d, sunDir), 0.0);
        sky += vec3(1.0, 0.92, 0.78) * pow(sunDot, 10.0) * 0.28;

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}

let cached: OceanStarMaterials | null = null;

export function getOceanStarMaterials(): OceanStarMaterials {
  if (cached) return cached;

  const grad = createToonGradient();
  const timeUniform = { value: 0 };
  const groundTex = createGroundTexture();
  const pittedTex = createPittedBlueTexture();
  const emblemTex = createEmblemTextures();
  const orangeTex = createOrangeCoralTexture();
  const sandTex = createSandstoneTexture();
  const blobTex = createBlobCoralTexture();

  cached = {
    gradientMap: grad,
    ground: stylizeToon(
      new THREE.MeshToonMaterial({
        map: groundTex,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xfff0c2, rimStrength: 0.08 },
    ),
    pittedCliff: stylizeToon(
      new THREE.MeshToonMaterial({
        map: pittedTex,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0x9cd4ff, rimStrength: 0.28 },
    ),
    poreRim: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0x9f6448,
        gradientMap: grad,
      }),
      { rimColor: 0xf4b68c, rimStrength: 0.24 },
    ),
    poreDark: new THREE.MeshBasicMaterial({ color: 0x261518 }),
    emblemStone: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xb6c0d8,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xdcf4ff, rimStrength: 0.25 },
    ),
    emblemFace: stylizeToon(
      new THREE.MeshToonMaterial({
        map: emblemTex.map,
        emissive: new THREE.Color(0x52f2e8),
        emissiveMap: emblemTex.emissiveMap,
        emissiveIntensity: 1.35,
        transparent: true,
        depthWrite: false,
        gradientMap: grad,
      }),
      { rimColor: 0x8efaf2, rimStrength: 0.22 },
    ),
    orangeCoral: stylizeToon(
      new THREE.MeshToonMaterial({
        map: orangeTex,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xffd088, rimStrength: 0.34, sway: 0.06, timeUniform },
    ),
    sandstone: stylizeToon(
      new THREE.MeshToonMaterial({
        map: sandTex,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xfff6dc, rimStrength: 0.22 },
    ),
    caveRock: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0x98a8c6,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xdceaff, rimStrength: 0.24 },
    ),
    caveInterior: new THREE.MeshBasicMaterial({ color: 0x221a2a }),
    pinkCrystal: new THREE.MeshStandardMaterial({
      color: 0xff86cc,
      emissive: new THREE.Color(0xf052ac),
      emissiveIntensity: 0.95,
      roughness: 0.22,
      metalness: 0.1,
      flatShading: true,
    }),
    cyanCrystal: new THREE.MeshStandardMaterial({
      color: 0x9ef6ff,
      emissive: new THREE.Color(0x4ad8f0),
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
      flatShading: true,
    }),
    blobCoral: stylizeToon(
      new THREE.MeshToonMaterial({
        map: blobTex,
        gradientMap: grad,
      }),
      { rimColor: 0xd8ff9c, rimStrength: 0.28 },
    ),
    starfish: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xf46c2e,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xffd09c, rimStrength: 0.28 },
    ),
    ridgePurple: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xc2beff, rimStrength: 0.3 },
    ),
    boulderGrey: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0x8b95b2,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xcfdaf6, rimStrength: 0.2 },
    ),
    boulderBlue: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0x587ec0,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xa0ccff, rimStrength: 0.22 },
    ),
    pinkCoral: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xf66b96,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xffc8dc, rimStrength: 0.32, sway: 0.05, timeUniform },
    ),
    purpleCoral: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xc26ad8,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xf2c6ff, rimStrength: 0.3, sway: 0.045, timeUniform },
    ),
    orangeTuft: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xeb6e2c,
        gradientMap: grad,
        vertexColors: true,
      }),
      { rimColor: 0xffc88a, rimStrength: 0.28, sway: 0.04, timeUniform },
    ),
    mushroomCapPink: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xf49cc8,
        gradientMap: grad,
      }),
      { rimColor: 0xffe4f2, rimStrength: 0.26 },
    ),
    mushroomCapLavender: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xc874e6,
        gradientMap: grad,
      }),
      { rimColor: 0xf0ccff, rimStrength: 0.26 },
    ),
    mushroomStem: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0xf2e4cc,
        gradientMap: grad,
      }),
      { rimColor: 0xfff8ea, rimStrength: 0.14 },
    ),
    grass: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0x90be42,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      { rimColor: 0xdcf488, rimStrength: 0.22, sway: 0.06, timeUniform },
    ),
    agave: stylizeToon(
      new THREE.MeshToonMaterial({
        color: 0x269492,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      { rimColor: 0x7cf0e4, rimStrength: 0.26, sway: 0.045, timeUniform },
    ),
    sky: createSkyShader(timeUniform),
    timeUniform,
  };

  return cached;
}
