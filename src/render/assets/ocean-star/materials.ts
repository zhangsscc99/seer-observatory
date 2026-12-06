// Underwater seabed Genshin-style anime cel-shading materials (REF5 / REF6 + §7):
// - Upper water surface dome seen from below (animated wave ripples, Snell's window highlight band, zero sky/clouds/sun)
// - Top-down surface lighting + animated underwater volumetric god rays
// - Wet sand specular + dual-scrolling Voronoi caustics (on wet sand & upward-facing seabed rocks)
// - 3-layer underwater cyan-blue scattering & depth fog attenuation
// - Deep ocean-indigo cel shadow shift, aqua rim light, underwater current sway, contact shadow AO decals
import * as THREE from 'three';
import { mulberry32 } from '../../../game/rng.ts';

export interface GenshinSharedUniforms {
  uTime: { value: number };
  uSunDirWorld: { value: THREE.Vector3 };
  uFogMidColor: { value: THREE.Color };
  uFogFarColor: { value: THREE.Color };
  uFogNearStart: { value: number };
  uFogMidEnd: { value: number };
  uFogFarEnd: { value: number };
  uCausticMap: { value: THREE.Texture };
}

export interface OceanStarMaterials {
  gradientMap: THREE.DataTexture;
  causticMap: THREE.CanvasTexture;
  shared: GenshinSharedUniforms;
  ground: THREE.MeshToonMaterial;
  boulderGrey: THREE.MeshToonMaterial;
  pebble: THREE.MeshToonMaterial;
  grass: THREE.MeshToonMaterial;
  ridgeNear: THREE.MeshToonMaterial;
  ridgeMid: THREE.MeshToonMaterial;
  ridgeFar: THREE.MeshToonMaterial;
  caveApron: THREE.MeshToonMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  godRay: THREE.ShaderMaterial;
  waterSurfaceDome: THREE.ShaderMaterial;
  bubble: THREE.ShaderMaterial;
  fishSilhouette: THREE.MeshBasicMaterial;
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

/**
 * 3-step smooth-crisp Genshin cel-shading 1D gradient ramp (32 texels, LinearFilter).
 * Produces strong 3D volume contrast (REF5/REF6) with clean anime bands and underwater depth.
 */
function createGenshinToonGradient(): THREE.DataTexture {
  const w = 32;
  const data = new Uint8Array(w * 4);
  for (let i = 0; i < w; i++) {
    const t = i / (w - 1);
    let v: number;
    if (t < 0.32) {
      // Deep shadow band (underwater indigo-blue tinted in fragment shader)
      v = 0.48 + (t / 0.32) * 0.06;
    } else if (t < 0.41) {
      // Crisp cel transition 1
      const k = (t - 0.32) / 0.09;
      v = 0.54 + k * k * (3 - 2 * k) * 0.25;
    } else if (t < 0.72) {
      // Midtone lit band
      v = 0.79 + ((t - 0.41) / 0.31) * 0.06;
    } else if (t < 0.81) {
      // Crisp cel transition 2
      const k = (t - 0.72) / 0.09;
      v = 0.85 + k * k * (3 - 2 * k) * 0.15;
    } else {
      // Sun-penetrated highlight band
      v = 1.0;
    }
    const byte = Math.round(Math.max(0, Math.min(1, v)) * 255);
    data[i * 4] = byte;
    data[i * 4 + 1] = byte;
    data[i * 4 + 2] = byte;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Seamless painterly underwater wet seabed sand texture with warm sunlit ripples & micro-pebbles (REF5/REF6). */
function createWetSandTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = mulberry32(204);
  // Luminous soft sunlit sandy-beige (calmed saturation matching REF5/REF6 wet sand)
  ctx.fillStyle = '#dec8a2';
  ctx.fillRect(0, 0, 512, 512);

  // Soft hand-painted warm sand & cool wet trough mottling (tileable)
  for (let i = 0; i < 190; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 18 + rng() * 54;
    const warm = rng() > 0.38;
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        if (x + ox + r < 0 || x + ox - r > 512 || y + oy + r < 0 || y + oy - r > 512) continue;
        const g = ctx.createRadialGradient(x + ox, y + oy, 2, x + ox, y + oy, r);
        g.addColorStop(0, warm ? 'rgba(246, 224, 180, 0.28)' : 'rgba(182, 166, 146, 0.22)');
        g.addColorStop(1, 'rgba(222, 200, 162, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Gentle seabed current sand ripples
  for (let row = 0; row < 18; row++) {
    const baseY = (row / 18) * 512;
    ctx.strokeStyle = row % 2 === 0 ? 'rgba(255, 242, 212, 0.20)' : 'rgba(170, 152, 128, 0.15)';
    ctx.lineWidth = 5 + (row % 3) * 2.2;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const y = baseY + Math.sin((x / 512) * Math.PI * 4 + row * 1.1) * 7;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Micro wet-sand grain & shell flecks
  for (let i = 0; i < 640; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 3 + rng() * 14;
    const h = 1.2 + rng() * 2.6;
    ctx.fillStyle = rng() > 0.45 ? 'rgba(255, 248, 226, 0.22)' : 'rgba(166, 146, 122, 0.16)';
    ctx.fillRect(x, y, w, h);
  }
  return toColorTexture(c, 5, 5);
}

/** Seamless crisp Voronoi underwater caustic light web texture (REF5/REF6). */
function createCausticTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const rng = mulberry32(3091);

  const nPts = 16;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < nPts; i++) {
    pts.push([rng(), rng()]);
  }

  for (let y = 0; y < size; y++) {
    const fy = y / size;
    for (let x = 0; x < size; x++) {
      const fx = x / size;
      let d1 = 9;
      let d2 = 9;
      for (let i = 0; i < nPts; i++) {
        let dx = Math.abs(fx - pts[i][0]);
        let dy = Math.abs(fy - pts[i][1]);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
      // Fine crisp luminous Voronoi caustic filaments (delicate REF5 light web, never chunky tiles)
      const edge = Math.max(0, 1.0 - (d2 - d1) / 0.056);
      const ridge = Math.pow(edge, 3.0);
      const val = Math.min(255, Math.round(ridge * 255));
      const idx = (y * size + x) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial deep underwater ocean-indigo contact AO shadow texture for grounded rocks/corals/mushrooms. */
function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(18, 42, 86, 0.78)');
  g.addColorStop(0.45, 'rgba(22, 50, 98, 0.52)');
  g.addColorStop(0.75, 'rgba(28, 62, 114, 0.18)');
  g.addColorStop(1, 'rgba(28, 62, 114, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface GenshinStylizeOptions {
  rimColor?: number;
  rimStrength?: number;
  coolShadowStrength?: number;
  specStrength?: number;
  painterlyGrain?: number;
  fogScale?: number;
  sway?: number;
  causticMap?: THREE.Texture;
  causticStrength?: number;
  causticTint?: number;
  wetSpec?: number;
}

/**
 * Injects underwater Genshin-style anime cel-shading features into MeshToonMaterial:
 * - Deep underwater cerulean-indigo shadow shift (REF5/REF6 volume)
 * - Soft directional wet specular sheen & luminous aqua Fresnel rim light
 * - Subtle hand-painted brushstroke micro-variation
 * - Animated underwater dual-scrolling Voronoi caustics on sand & upward-facing rock planes
 * - 3-layer underwater cyan-blue scattering & distance fog attenuation
 * - Gentle underwater current sway for seagrass/kelp
 */
export function stylizeGenshinToon(
  mat: THREE.MeshToonMaterial,
  shared: GenshinSharedUniforms,
  opts: GenshinStylizeOptions = {},
): THREE.MeshToonMaterial {
  const rimCol = new THREE.Color(opts.rimColor ?? 0x8ef0ff);
  const rimStr = opts.rimStrength ?? 0.26;
  const coolStr = opts.coolShadowStrength ?? 0.48;
  const specStr = opts.specStrength ?? 0.12;
  const grainStr = opts.painterlyGrain ?? 0.036;
  const fogScale = opts.fogScale ?? 1.0;
  const sway = opts.sway ?? 0;
  const hasCaustics = Boolean(opts.causticMap);
  const causticStr = opts.causticStrength ?? 0;
  const causticTint = new THREE.Color(opts.causticTint ?? 0xa8f4ff);
  const wetSpec = opts.wetSpec ?? 0;

  const uCausticStrength = { value: causticStr };
  const uCausticMap = { value: opts.causticMap ?? null };
  if (hasCaustics) {
    mat.userData.caustics = true;
    mat.userData.uCausticMap = opts.causticMap;
    mat.userData.uCausticStrength = uCausticStrength;
  }

  mat.customProgramCacheKey = () => `os-uw-toon-v5-${hasCaustics ? 'caustic' : 'base'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uFogMidColor = shared.uFogMidColor;
    shader.uniforms.uFogFarColor = shared.uFogFarColor;
    shader.uniforms.uFogNearStart = shared.uFogNearStart;
    shader.uniforms.uFogMidEnd = shared.uFogMidEnd;
    shader.uniforms.uFogFarEnd = shared.uFogFarEnd;
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStr };
    shader.uniforms.uCoolShadowStr = { value: coolStr };
    shader.uniforms.uSpecStrength = { value: specStr };
    shader.uniforms.uGrainStrength = { value: grainStr };
    shader.uniforms.uFogScale = { value: fogScale };
    shader.uniforms.uSway = { value: sway };
    shader.uniforms.uWetSpec = { value: wetSpec };
    if (hasCaustics) {
      shader.uniforms.uCausticMap = uCausticMap;
      shader.uniforms.uCausticStrength = uCausticStrength;
      shader.uniforms.uCausticTint = { value: causticTint };
    }

    shader.vertexShader =
      `uniform float uTime;
       uniform float uSway;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;\n` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (uSway > 0.0001) {
            float hFactor = clamp(position.y * 0.72, 0.0, 1.6);
            float phase = position.x * 0.75 + position.z * 0.95;
            transformed.x += (sin(uTime * 1.15 + phase) + 0.4 * sin(uTime * 0.68 + phase * 1.6)) * uSway * hFactor;
            transformed.z += (cos(uTime * 0.92 + phase * 1.2) + 0.35 * cos(uTime * 0.55 + phase * 0.8)) * uSway * 0.78 * hFactor;
          }`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 osWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            osWp = instanceMatrix * osWp;
          #endif
          osWp = modelMatrix * osWp;
          vOsWorldPos = osWp.xyz;
          vec3 osWn = objectNormal;
          #ifdef USE_INSTANCING
            osWn = mat3(instanceMatrix) * osWn;
          #endif
          vOsWorldNormal = normalize(mat3(modelMatrix) * osWn);`,
        );

    const causticUniformDecl = hasCaustics
      ? `uniform sampler2D uCausticMap;\nuniform float uCausticStrength;\nuniform vec3 uCausticTint;\n`
      : '';

    const causticCode = hasCaustics
      ? `{
          vec2 cUv1 = vOsWorldPos.xz * 0.23 + vec2(uTime * 0.022, uTime * 0.014);
          vec2 cUv2 = vOsWorldPos.xz * 0.31 - vec2(uTime * 0.017, -uTime * 0.018) + vec2(0.37, 0.61);
          float c1 = texture2D(uCausticMap, cUv1).r;
          float c2 = texture2D(uCausticMap, cUv2).r;
          float cWeb = smoothstep(0.18, 0.86, max(c1, c2 * 0.86));
          float upFacing = smoothstep(0.24, 0.78, osN.y);
          float distFade = 1.0 - smoothstep(12.0, 30.0, length(cameraPosition - vOsWorldPos));
          gl_FragColor.rgb += uCausticTint * cWeb * uCausticStrength * upFacing * (0.28 + 0.72 * distFade) * (0.45 + 0.55 * sunLit);
        }`
      : '';

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform vec3 uFogMidColor;
       uniform vec3 uFogFarColor;
       uniform float uFogNearStart;
       uniform float uFogMidEnd;
       uniform float uFogFarEnd;
       uniform vec3 uRimColor;
       uniform float uRimStrength;
       uniform float uCoolShadowStr;
       uniform float uSpecStrength;
       uniform float uGrainStrength;
       uniform float uFogScale;
       uniform float uWetSpec;
       ${causticUniformDecl}
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       float osHash21(vec2 p) {
         p = fract(p * vec2(123.34, 456.21));
         p += dot(p, p + 45.32);
         return fract(p.x * p.y);
       }\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `vec3 osN = normalize(vOsWorldNormal);
         vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
         float osNdl = dot(osN, normalize(uSunDirWorld));
         float sunLit = smoothstep(-0.12, 0.36, osNdl);
         float shadowMask = 1.0 - sunLit;

         // Deep underwater ocean-indigo shadow shift (REF5/REF6 3D depth)
         vec3 coolShadowTint = gl_FragColor.rgb * vec3(0.58, 0.76, 1.12) + vec3(0.012, 0.036, 0.105);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * uCoolShadowStr);

         // Subtle painterly brushstroke grain
         float brush = (osHash21(floor(vOsWorldPos.xz * 7.5 + vOsWorldPos.y * 4.0)) - 0.5) * 2.0;
         gl_FragColor.rgb *= (1.0 + brush * uGrainStrength);

         // Soft stylized underwater wet specular highlight
         vec3 osHalf = normalize(normalize(uSunDirWorld) + osViewDirW);
         float osSpec = smoothstep(0.64, 0.90, pow(max(dot(osN, osHalf), 0.0), 14.0)) * uSpecStrength * sunLit;
         gl_FragColor.rgb += vec3(0.84, 0.97, 1.0) * osSpec;

         // Broad wet-sand glisten reflection from overhead water surface (subtle warm-aqua sheen)
         if (uWetSpec > 0.001) {
           float wetFres = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.0);
           float rippleGlint = 0.75 + 0.25 * sin(vOsWorldPos.x * 0.9 + vOsWorldPos.z * 0.7 + uTime * 1.2);
           gl_FragColor.rgb += vec3(0.95, 0.92, 0.80) * wetFres * uWetSpec * rippleGlint * smoothstep(0.4, 0.9, osN.y);
         }

         // Directional aqua Fresnel rim light (crisp backlit underwater edge)
         float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
         float osRim = smoothstep(0.54, 0.94, 1.0 - osNdv) * (0.38 + 0.62 * sunLit) * uRimStrength;
         gl_FragColor.rgb += uRimColor * osRim;

         ${causticCode}

         // 3-layer underwater cyan-blue scattering & distance attenuation (near clear -> mid cerulean -> far deep blue)
         float camDist = length(cameraPosition - vOsWorldPos);
         float midFog = smoothstep(uFogNearStart, uFogMidEnd, camDist) * 0.24 * uFogScale;
         float farFog = smoothstep(uFogMidEnd * 0.72, uFogFarEnd, camDist) * 0.48 * uFogScale;
         gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogMidColor, clamp(midFog, 0.0, 0.34));
         gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogFarColor, clamp(farFog, 0.0, 0.62));
         #include <dithering_fragment>`,
      );
  };
  return mat;
}

/**
 * Underwater upper water-surface dome viewed from beneath (§7, REF5 & REF6).
 * Strictly NO sky, NO clouds, NO sun disc, NO terrestrial horizon.
 * Renders deep cyan-blue water column fading up into an animated rippling water surface underside
 * with Snell's window highlight band and flowing light-dark transmission ripples.
 */
function createWaterSurfaceDomeShader(timeUniform: { value: number }): THREE.ShaderMaterial {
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

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = p * 2.04 + vec2(1.7, -1.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Vivid saturated underwater turquoise-azure water column (REF5/REF6 high-sat ocean blue, zero milky wash!)
        vec3 abyssCol     = vec3(0.01, 0.16, 0.50);
        vec3 midWaterCol  = vec3(0.01, 0.36, 0.80);
        vec3 upperWater   = vec3(0.01, 0.54, 0.90);
        vec3 surfaceAqua  = vec3(0.04, 0.68, 0.96);

        vec3 col = mix(abyssCol, midWaterCol, smoothstep(0.0, 0.12, h));
        col = mix(col, upperWater, smoothstep(0.09, 0.26, h));
        col = mix(col, surfaceAqua, smoothstep(0.24, 0.62, h));

        // Perspective-projected underside of the rippling ocean surface above the player
        float surfaceMask = smoothstep(0.14, 0.25, h);
        vec2 surfUv = d.xz / max(d.y + 0.03, 0.12);

        // Anisotropic horizontal ocean surface waves seen from below (crisp foreshortened dark/bright bands!)
        vec2 w1Uv = surfUv * vec2(1.4, 3.8) + vec2(uTime * 0.14, -uTime * 0.09);
        vec2 w2Uv = surfUv * vec2(2.8, 6.2) + vec2(-uTime * 0.10, uTime * 0.15);
        float n1 = fbm(w1Uv);
        float n2 = fbm(w2Uv + vec2(n1 * 0.9, -n1 * 0.7));

        float waveCrest = smoothstep(0.40, 0.72, n1 * 0.56 + n2 * 0.44);
        float crispRipple = pow(max(0.0, 1.0 - abs(n2 - 0.50) * 4.4), 2.4);

        // Tight Snell's window water-surface highlight band right at the upper-center-left top edge
        vec3 snellDir = normalize(vec3(-0.20, 0.36, -0.91));
        float snellDot = max(dot(d, snellDir), 0.0);
        float snellCore = pow(snellDot, 26.0) * smoothstep(0.20, 0.32, h);
        float snellHalo = pow(snellDot, 5.0);

        // Deep azure wave troughs contrasting with rich turquoise-cyan backlit wave ripples
        vec3 waveShadow = vec3(0.01, 0.24, 0.68);
        vec3 waveLit    = vec3(0.03, 0.64, 0.94);
        vec3 waveGlint  = vec3(0.26, 0.90, 1.00);

        vec3 surfCol = mix(waveShadow, waveLit, waveCrest);
        surfCol = mix(surfCol, waveGlint, crispRipple * (0.36 + 0.64 * snellHalo));
        col = mix(col, surfCol, surfaceMask * 0.92);

        // Controlled Snell's window highlight (vivid turquoise-cyan, never washes out white!)
        col += vec3(0.02, 0.28, 0.44) * snellHalo * 0.22;
        col += vec3(0.32, 0.76, 0.88) * snellCore * (0.48 + 0.25 * crispRipple);

        // Crisp diagonal underwater sun-ray shimmer baked into the upper water column (REF5/REF6)
        float az = atan(d.x, -d.z);
        float rayTilt = az + h * 0.45;
        float r1 = pow(sin(rayTilt * 16.0 + uTime * 0.2) * 0.5 + 0.5, 2.8);
        float r2 = pow(sin(rayTilt * 27.0 - uTime * 0.14 + 1.1) * 0.5 + 0.5, 2.8);
        float shafts = clamp(r1 * 0.65 + r2 * 0.55, 0.0, 1.0);
        float shaftBand = smoothstep(0.02, 0.14, h) * (1.0 - smoothstep(0.26, 0.44, h));
        float shaftFocus = smoothstep(0.18, 0.82, snellHalo);
        col += vec3(0.12, 0.68, 0.92) * shafts * shaftBand * shaftFocus * 0.38;

        // Preserve rich turquoise saturation through ACES
        col = min(col, vec3(0.56, 0.94, 1.02));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Luminous underwater volumetric god-ray light shafts penetrating down from the water surface (REF5/REF6). */
function createGodRayMaterial(timeUniform: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: timeUniform,
      uColor: { value: new THREE.Color(0x2ce0ff) },
      uOpacity: { value: 0.14 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // Crisp distinct beam shaft profile (never turns into a foggy white sheet)
        float edgeX = sin(vUv.x * 3.14159265);
        edgeX = pow(max(edgeX, 0.0), 2.5);

        // Multi-strand animated sunlight striations inside each volumetric shaft
        float strand1 = 0.52 + 0.48 * sin(vUv.x * 15.7 + uTime * 0.55);
        float strand2 = 0.62 + 0.38 * sin(vUv.x * 27.0 - uTime * 0.38 + 1.2);
        float strands = mix(0.55, 1.15, strand1 * strand2);

        // Strong near upper water surface, dissipating cleanly above midground landmarks
        float fadeY = smoothstep(0.18, 0.58, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float topBoost = mix(0.45, 1.15, vUv.y);
        float alpha = edgeX * fadeY * strands * topBoost * uOpacity;
        vec3 col = mix(uColor, vec3(0.68, 0.96, 1.0), vUv.y * 0.35);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Translucent stylized Fresnel underwater bubble shader (REF5/REF6 rising bubble streams). */
function createBubbleMaterial(timeUniform: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: timeUniform,
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vec3 wn = normal;
        #ifdef USE_INSTANCING
          wn = mat3(instanceMatrix) * wn;
        #endif
        vNormalW = normalize(mat3(modelMatrix) * wn);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        float ndv = clamp(dot(normalize(vNormalW), normalize(vViewDirW)), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.0);
        float spec = pow(max(dot(normalize(vNormalW), normalize(vec3(-0.3, 0.85, 0.4))), 0.0), 10.0);
        vec3 col = mix(vec3(0.45, 0.90, 1.0), vec3(0.95, 1.0, 1.0), rim * 0.65 + spec * 0.85);
        float alpha = clamp(0.16 + rim * 0.68 + spec * 0.55, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

let cached: OceanStarMaterials | null = null;

export function getOceanStarMaterials(): OceanStarMaterials {
  if (cached) return cached;

  const grad = createGenshinToonGradient();
  const timeUniform = { value: 0 };
  const causticMap = createCausticTexture();
  const groundTex = createWetSandTexture();

  const shared: GenshinSharedUniforms = {
    uTime: timeUniform,
    // Top-down underwater light descending from water surface slightly upper-left (REF5/REF6)
    uSunDirWorld: { value: new THREE.Vector3(-5.0, 29.0, 11.0).normalize() },
    uFogMidColor: { value: new THREE.Color(0x1e74d0) },
    uFogFarColor: { value: new THREE.Color(0x164ea8) },
    uFogNearStart: { value: 18.0 },
    uFogMidEnd: { value: 46.0 },
    uFogFarEnd: { value: 92.0 },
    uCausticMap: { value: causticMap },
  };

  cached = {
    gradientMap: grad,
    causticMap,
    shared,
    ground: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        map: groundTex,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0xffeec8,
        rimStrength: 0.04,
        coolShadowStrength: 0.28,
        specStrength: 0.1,
        wetSpec: 0.08,
        painterlyGrain: 0.022,
        fogScale: 0.65,
        causticMap,
        causticStrength: 0.24,
        causticTint: 0xfff2c2,
      },
    ),
    boulderGrey: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x8ea2c4,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x9ceeff,
        rimStrength: 0.24,
        coolShadowStrength: 0.54,
        specStrength: 0.09,
        painterlyGrain: 0.036,
        causticMap,
        causticStrength: 0.1,
        causticTint: 0x92f2ff,
      },
    ),
    pebble: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x7c96c0,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x98eeff,
        rimStrength: 0.16,
        coolShadowStrength: 0.54,
        specStrength: 0.08,
        painterlyGrain: 0.028,
      },
    ),
    grass: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x54b26e,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        rimColor: 0x96f4c8,
        rimStrength: 0.26,
        coolShadowStrength: 0.44,
        specStrength: 0.08,
        painterlyGrain: 0.02,
        sway: 0.09,
      },
    ),
    ridgeNear: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x62c6ff,
        rimStrength: 0.24,
        coolShadowStrength: 0.68,
        specStrength: 0.05,
        painterlyGrain: 0.028,
        fogScale: 0.65,
      },
    ),
    ridgeMid: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x72d4ff,
        rimStrength: 0.22,
        coolShadowStrength: 0.54,
        specStrength: 0.03,
        painterlyGrain: 0.02,
        fogScale: 0.85,
      },
    ),
    ridgeFar: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x82e0ff,
        rimStrength: 0.14,
        coolShadowStrength: 0.4,
        specStrength: 0.0,
        painterlyGrain: 0.0,
        fogScale: 1.0,
      },
    ),
    caveApron: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x8ca8cf,
        gradientMap: grad,
      }),
      shared,
      {
        rimColor: 0xa4f0ff,
        rimStrength: 0.24,
        coolShadowStrength: 0.5,
        specStrength: 0.08,
        painterlyGrain: 0.032,
        causticMap,
        causticStrength: 0.12,
        causticTint: 0x8ef0ff,
      },
    ),
    contactShadow: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    godRay: createGodRayMaterial(timeUniform),
    waterSurfaceDome: createWaterSurfaceDomeShader(timeUniform),
    bubble: createBubbleMaterial(timeUniform),
    fishSilhouette: new THREE.MeshBasicMaterial({
      color: 0x0c3474,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    timeUniform,
  };

  return cached;
}
