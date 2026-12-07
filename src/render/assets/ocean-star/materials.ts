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
  uWaterSurfaceY: { value: number };
  uDepthAtten: { value: number };
  uQualityLevel: { value: number };
  uSnellCenterXZ: { value: THREE.Vector2 };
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
 * Produces clear top-down 3D volume contrast (REF5/REF6):
 *   - deep underside shadow band (~0.24..0.30)
 *   - clean vertical side midtone band (~0.56..0.68)
 *   - bright top-down sunlit highlight band (~0.96..1.00)
 */
function createGenshinToonGradient(): THREE.DataTexture {
  const w = 32;
  const data = new Uint8Array(w * 4);
  for (let i = 0; i < w; i++) {
    const t = i / (w - 1);
    let v: number;
    if (t < 0.25) {
      // Deep shadow / underside band (dark cool underwater indigo-teal)
      v = 0.30 + (t / 0.25) * 0.06;
    } else if (t < 0.36) {
      // Crisp cel transition 1 (shadow -> side midtone)
      const k = (t - 0.25) / 0.11;
      v = 0.36 + k * k * (3 - 2 * k) * 0.32;
    } else if (t < 0.68) {
      // Luminous side midtone lit band
      v = 0.68 + ((t - 0.36) / 0.32) * 0.12;
    } else if (t < 0.78) {
      // Crisp cel transition 2 (midtone -> top sunlit highlight)
      const k = (t - 0.68) / 0.1;
      v = 0.80 + k * k * (3 - 2 * k) * 0.18;
    } else {
      // Top-down sun-penetrated highlight band
      v = 0.98 + ((t - 0.78) / 0.22) * 0.02;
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
  topBoost?: number;
  underDarken?: number;
  depthAttenScale?: number;
  depthCyanShift?: number;
  isSeabed?: boolean;
}

export interface GlbUnderwaterLightingOptions {
  topRimStrength?: number;
  topBoost?: number;
  underDarken?: number;
  depthAttenScale?: number;
  depthCyanShift?: number;
  warmPreserve?: number;
}

/**
 * Wraps an already-configured GLB MeshToonMaterial's onBeforeCompile hook (without editing glb-loader.ts)
 * to inject cohesive top-down underwater lighting:
 *  - Bright top-face illumination & crisp top-edge rim highlight on rocks & corals
 *  - Distinct midtone side faces and darkened cool-indigo undersides (Top > Side > Bottom)
 *  - Physical Beer-Lambert depth attenuation (deeper = darker & more cyan-teal, upper crests brighter)
 *  - Coordinated Snell-window overhead light pool modulation
 */
export function enhanceGlbUnderwaterLighting(
  mat: THREE.MeshToonMaterial,
  shared: GenshinSharedUniforms,
  opts: GlbUnderwaterLightingOptions = {},
): THREE.MeshToonMaterial {
  if (mat.userData.__uwLightEnhanced) return mat;
  mat.userData.__uwLightEnhanced = true;

  const topRimStrength = opts.topRimStrength ?? 0.34;
  const topBoost = opts.topBoost ?? 0.24;
  const underDarken = opts.underDarken ?? 0.56;
  const depthAttenScale = opts.depthAttenScale ?? 1.0;
  const depthCyanShift = opts.depthCyanShift ?? 0.32;
  const warmPreserve = opts.warmPreserve ?? 0.0;

  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : 'os-glb'}-uwlight-v2`;

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile(shader, renderer);
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    shader.uniforms.uDepthAtten = shared.uDepthAtten;
    shader.uniforms.uQualityLevel = shared.uQualityLevel;
    shader.uniforms.uSnellCenterXZ = shared.uSnellCenterXZ;
    shader.uniforms.uUwTopRim = { value: topRimStrength };
    shader.uniforms.uUwTopBoost = { value: topBoost };
    shader.uniforms.uUwUnderDarken = { value: underDarken };
    shader.uniforms.uUwDepthScale = { value: depthAttenScale };
    shader.uniforms.uUwDepthCyan = { value: depthCyanShift };
    shader.uniforms.uUwWarmPreserve = { value: warmPreserve };

    const decls = `
      uniform float uWaterSurfaceY;
      uniform float uDepthAtten;
      uniform float uQualityLevel;
      uniform vec2 uSnellCenterXZ;
      uniform float uUwTopRim;
      uniform float uUwTopBoost;
      uniform float uUwUnderDarken;
      uniform float uUwDepthScale;
      uniform float uUwDepthCyan;
      uniform float uUwWarmPreserve;
    `;

    const injectBlock = `
      {
        vec3 uwN = normalize(vOsWorldNormal);
        vec3 uwV = normalize(cameraPosition - vOsWorldPos);
        float uwNdv = clamp(dot(uwN, uwV), 0.0, 1.0);
        float uwTopMask = smoothstep(0.24, 0.84, uwN.y);
        float uwUnderMask = smoothstep(0.08, -0.52, uwN.y);
        float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);

        // Coordinated Snell-window overhead light pool projection onto reef surfaces
        vec3 uwSun = normalize(uSunDirWorld);
        vec2 uwSurfHit = vOsWorldPos.xz + uwSun.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(uwSun.y, 0.30));
        float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
        float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.95);
        float uwWaveMod = uQualityLevel > 0.5
          ? (0.88 + 0.12 * sin(uwSurfHit.x * 0.55 + uTime * 0.65) * cos(uwSurfHit.y * 0.48 - uTime * 0.52))
          : 0.94;

        // Top-down directional dominance: bright lit tops + crisp overhead rim edge, dark cool undersides
        float uwShallowBoost = mix(1.0, 1.32, 1.0 - uwDepth);
        vec3 uwTopTint = mix(vec3(0.50, 0.92, 1.0), vec3(1.0, 0.93, 0.74), uUwWarmPreserve);
        gl_FragColor.rgb *= 1.0 + uwTopMask * uUwTopBoost * uwShallowBoost * (0.80 + 0.32 * uwShaftPool);
        float uwTopEdge = smoothstep(0.28, 0.86, 1.0 - uwNdv) * smoothstep(0.14, 0.76, uwN.y);
        gl_FragColor.rgb += uwTopTint * uwTopEdge * uUwTopRim * uwShallowBoost * uwWaveMod;

        // Darken undersides into deep ocean indigo so Top > Side > Bottom reads unmistakably
        vec3 uwUnderFactor = mix(vec3(1.0), vec3(0.36, 0.48, 0.68), uwUnderMask * uUwUnderDarken);
        gl_FragColor.rgb *= uwUnderFactor;

        // Beer-Lambert water-depth attenuation: upper/mid reef remains luminous; bottom turbidity attenuates seabed floor
        float uwDepthCurve = pow(uwDepth, 4.0);
        float uwPeakBoost = mix(1.60, 1.42, uUwWarmPreserve);
        float uwVertAtten = mix(uwPeakBoost, 0.60, uwDepthCurve);
        float uwEffAtten = mix(1.0, uwVertAtten, clamp(uDepthAtten * uUwDepthScale, 0.0, 1.25));
        // Gentle local bright lift where overhead light shafts hit upward-facing crests
        uwEffAtten *= (1.0 + uwTopMask * uwShaftPool * 0.16 * uwWaveMod);
        gl_FragColor.rgb *= uwEffAtten;

        // Mid-to-upper water cyan ambient scattering in shadowed rock faces (preserves warm coral saturation!)
        float midWaterGlow = smoothstep(0.95, 0.60, uwDepth) * (1.0 - uwUnderMask * 0.85) * (1.0 - uUwWarmPreserve * 0.58) * 0.17;
        gl_FragColor.rgb += vec3(0.10, 0.42, 0.82) * midWaterGlow;

        // Depth-dependent cyan-teal absorption (red absorbs faster with depth; preserved on warm landmarks)
        float uwCyanAmt = pow(uwDepth, 1.35) * uUwDepthCyan * (1.0 - uUwWarmPreserve * 0.68) * uDepthAtten;
        vec3 uwDeepCol = gl_FragColor.rgb * vec3(0.76, 0.95, 1.08) + vec3(0.0, 0.022, 0.058) * uwDepth;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uwDeepCol, clamp(uwCyanAmt, 0.0, 0.42));
      }
    `;

    shader.fragmentShader = decls + '\n' + shader.fragmentShader;
    const fogAnchor = 'float camDist = length(cameraPosition - vOsWorldPos);';
    if (shader.fragmentShader.includes(fogAnchor)) {
      shader.fragmentShader = shader.fragmentShader.replace(fogAnchor, `${injectBlock}\n${fogAnchor}`);
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `${injectBlock}\n#include <dithering_fragment>`,
      );
    }
  };
  return mat;
}

/**
 * Injects underwater Genshin-style anime cel-shading features into MeshToonMaterial:
 * - Deep underwater cerulean-indigo shadow shift & darkened undersides (Top > Side > Bottom)
 * - Soft directional wet specular sheen & luminous top-down aqua Fresnel rim light
 * - Physical Beer-Lambert vertical water-depth attenuation (deeper = darker & more cyan)
 * - Animated underwater dual-scrolling Voronoi caustics coordinated with Snell's window & god rays
 * - 3-layer underwater cyan-blue scattering & distance fog attenuation
 * - Gentle underwater current sway for seagrass/kelp
 */
export function stylizeGenshinToon(
  mat: THREE.MeshToonMaterial,
  shared: GenshinSharedUniforms,
  opts: GenshinStylizeOptions = {},
): THREE.MeshToonMaterial {
  const rimCol = new THREE.Color(opts.rimColor ?? 0x8ef0ff);
  const rimStr = opts.rimStrength ?? 0.28;
  const coolStr = opts.coolShadowStrength ?? 0.52;
  const specStr = opts.specStrength ?? 0.12;
  const grainStr = opts.painterlyGrain ?? 0.032;
  const fogScale = opts.fogScale ?? 1.0;
  const sway = opts.sway ?? 0;
  const hasCaustics = Boolean(opts.causticMap);
  const causticStr = opts.causticStrength ?? 0;
  const causticTint = new THREE.Color(opts.causticTint ?? 0xa8f4ff);
  const wetSpec = opts.wetSpec ?? 0;
  const topBoost = opts.topBoost ?? 0.24;
  const underDarken = opts.underDarken ?? 0.58;
  const depthAttenScale = opts.depthAttenScale ?? 1.0;
  const depthCyanShift = opts.depthCyanShift ?? 0.34;
  const isSeabed = Boolean(opts.isSeabed);

  const uCausticStrength = { value: causticStr };
  const uCausticMap = { value: opts.causticMap ?? null };
  if (hasCaustics) {
    mat.userData.caustics = true;
    mat.userData.uCausticMap = opts.causticMap;
    mat.userData.uCausticStrength = uCausticStrength;
  }

  mat.customProgramCacheKey = () =>
    `os-uw-toon-v6-${hasCaustics ? 'caustic' : 'base'}-${isSeabed ? 'bed' : 'rock'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uFogMidColor = shared.uFogMidColor;
    shader.uniforms.uFogFarColor = shared.uFogFarColor;
    shader.uniforms.uFogNearStart = shared.uFogNearStart;
    shader.uniforms.uFogMidEnd = shared.uFogMidEnd;
    shader.uniforms.uFogFarEnd = shared.uFogFarEnd;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    shader.uniforms.uDepthAtten = shared.uDepthAtten;
    shader.uniforms.uQualityLevel = shared.uQualityLevel;
    shader.uniforms.uSnellCenterXZ = shared.uSnellCenterXZ;
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStr };
    shader.uniforms.uCoolShadowStr = { value: coolStr };
    shader.uniforms.uSpecStrength = { value: specStr };
    shader.uniforms.uGrainStrength = { value: grainStr };
    shader.uniforms.uFogScale = { value: fogScale };
    shader.uniforms.uSway = { value: sway };
    shader.uniforms.uWetSpec = { value: wetSpec };
    shader.uniforms.uTopBoost = { value: topBoost };
    shader.uniforms.uUnderDarken = { value: underDarken };
    shader.uniforms.uDepthAttenScale = { value: depthAttenScale };
    shader.uniforms.uDepthCyanShift = { value: depthCyanShift };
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
          vec2 cProj = vOsWorldPos.xz + uwSunDir.xz * ((uWaterSurfaceY - vOsWorldPos.y) * 0.08);
          vec2 cUv1 = cProj * 0.24 + vec2(uTime * 0.026, uTime * 0.016);
          float c1 = texture2D(uCausticMap, cUv1).r;
          float cWeb;
          if (uQualityLevel >= 0.5) {
            vec2 cUv2 = cProj * 0.33 - vec2(uTime * 0.019, -uTime * 0.021) + vec2(0.37, 0.61);
            float c2 = texture2D(uCausticMap, cUv2).r;
            cWeb = smoothstep(0.12, 0.88, max(c1, c2 * 0.86) + c1 * c2 * 0.25);
          } else {
            cWeb = smoothstep(0.14, 0.88, c1);
          }
          float upFacing = smoothstep(0.22, 0.78, osN.y);
          float distFade = 1.0 - smoothstep(13.0, 32.0, length(cameraPosition - vOsWorldPos));
          // Coordinate flowing caustics with overhead Snell's window & dappled sunbeams
          float snellBoost = 0.26 + 1.24 * uwShaftPool * uwWaveMod;
          gl_FragColor.rgb += uCausticTint * cWeb * uCausticStrength * upFacing * snellBoost * (0.28 + 0.72 * distFade) * (0.38 + 0.62 * sunLit);
        }`
      : '';

    const seabedDapple = isSeabed
      ? `// Non-uniform underwater seabed: dappled sunlit Snell clearing + deeper attenuated foreground & outer margins
         float fgEdgeDark = smoothstep(-1.0, 8.5, vOsWorldPos.z) * 0.16;
         float sideDark = smoothstep(3.4, 11.0, abs(vOsWorldPos.x + 0.4)) * 0.11;
         float poolLift = mix(0.32, 0.46, uwShaftPool * uwWaveMod);
         gl_FragColor.rgb *= clamp(poolLift - fgEdgeDark - sideDark, 0.21, 0.49);
         // Clean warm wet-sand balance matching REF5/REF6 (neutral warm sand without olive shift)
         gl_FragColor.rgb *= vec3(1.06, 0.96, 0.93);`
      : '';

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform vec3 uFogMidColor;
       uniform vec3 uFogFarColor;
       uniform float uFogNearStart;
       uniform float uFogMidEnd;
       uniform float uFogFarEnd;
       uniform float uWaterSurfaceY;
       uniform float uDepthAtten;
       uniform float uQualityLevel;
       uniform vec2 uSnellCenterXZ;
       uniform vec3 uRimColor;
       uniform float uRimStrength;
       uniform float uCoolShadowStr;
       uniform float uSpecStrength;
       uniform float uGrainStrength;
       uniform float uFogScale;
       uniform float uWetSpec;
       uniform float uTopBoost;
       uniform float uUnderDarken;
       uniform float uDepthAttenScale;
       uniform float uDepthCyanShift;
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
         vec3 uwSunDir = normalize(uSunDirWorld);
         float osNdl = dot(osN, uwSunDir);
         float sunLit = smoothstep(-0.12, 0.36, osNdl);
         float shadowMask = 1.0 - sunLit;
         float uwTopMask = smoothstep(0.24, 0.84, osN.y);
         float uwUnderMask = smoothstep(0.08, -0.52, osN.y);
         float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);

         // Coordinated overhead Snell-window & light-shaft pool projection
         vec2 uwSurfHit = vOsWorldPos.xz + uwSunDir.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(uwSunDir.y, 0.30));
         float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
         float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.95);
         float uwWaveMod = uQualityLevel >= 0.5
           ? (0.88 + 0.12 * sin(uwSurfHit.x * 0.55 + uTime * 0.65) * cos(uwSurfHit.y * 0.48 - uTime * 0.52))
           : 0.94;

         // Deep underwater ocean-indigo shadow shift (REF5/REF6 3D depth)
         vec3 coolShadowTint = gl_FragColor.rgb * vec3(0.50, 0.72, 1.12) + vec3(0.008, 0.032, 0.098);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * uCoolShadowStr);

         // Clear top-down directionality: top faces brightest, undersides darkest
         float uwShallowLift = mix(1.0, 1.28, 1.0 - uwDepth);
         gl_FragColor.rgb *= 1.0 + uwTopMask * uTopBoost * uwShallowLift;
         gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.32, 0.44, 0.65), uwUnderMask * uUnderDarken);

         // Subtle painterly brushstroke grain
         float brush = (osHash21(floor(vOsWorldPos.xz * 7.5 + vOsWorldPos.y * 4.0)) - 0.5) * 2.0;
         gl_FragColor.rgb *= (1.0 + brush * uGrainStrength);

         // Soft stylized underwater wet specular highlight
         vec3 osHalf = normalize(uwSunDir + osViewDirW);
         float osSpec = smoothstep(0.64, 0.90, pow(max(dot(osN, osHalf), 0.0), 14.0)) * uSpecStrength * sunLit;
         gl_FragColor.rgb += vec3(0.84, 0.97, 1.0) * osSpec;

         // Broad wet-sand glisten reflection from overhead water surface
         if (uWetSpec > 0.001) {
           float wetFres = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.0);
           float rippleGlint = 0.72 + 0.28 * sin(vOsWorldPos.x * 0.9 + vOsWorldPos.z * 0.7 + uTime * 1.25);
           gl_FragColor.rgb += vec3(0.95, 0.93, 0.82) * wetFres * uWetSpec * rippleGlint * uwShaftPool * smoothstep(0.4, 0.9, osN.y);
         }

         // Top-weighted directional aqua Fresnel rim light (crisp backlit top edge on rocks & corals)
         float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
         float topRimBias = mix(0.32, 1.28, smoothstep(0.05, 0.78, osN.y));
         float osRim = smoothstep(0.44, 0.92, 1.0 - osNdv) * (0.35 + 0.65 * sunLit) * topRimBias * uRimStrength * uwShallowLift;
         gl_FragColor.rgb += uRimColor * osRim;

         // Physical Beer-Lambert vertical water-depth attenuation (shallow/mid crests brighter, deep seabed darker & cooler cyan)
         float uwDepthCurve = pow(uwDepth, 3.8);
         float uwVertAtten = mix(1.58, 0.64, uwDepthCurve);
         gl_FragColor.rgb *= mix(1.0, uwVertAtten, clamp(uDepthAtten * uDepthAttenScale, 0.0, 1.25));
         float uwCyanDepth = pow(uwDepth, 1.25) * uDepthCyanShift * uDepthAtten;
         vec3 uwCyanCol = gl_FragColor.rgb * vec3(0.74, 0.94, 1.08) + vec3(0.0, 0.022, 0.062) * uwDepth;
         gl_FragColor.rgb = mix(gl_FragColor.rgb, uwCyanCol, clamp(uwCyanDepth, 0.0, 0.44));

         ${seabedDapple}
         ${causticCode}

         // 3-layer underwater cyan-blue scattering & distance attenuation (near clear -> mid cerulean -> far deep teal-blue)
         float camDist = length(cameraPosition - vOsWorldPos);
         float midFog = smoothstep(uFogNearStart, uFogMidEnd, camDist) * 0.26 * uFogScale;
         float farFog = smoothstep(uFogMidEnd * 0.70, uFogFarEnd, camDist) * 0.54 * uFogScale;
         // Upper ridges near surface scatter brighter turquoise; deeper fog stays richer blue
         vec3 fogMid = mix(uFogMidColor * 1.18, uFogMidColor, uwDepth);
         vec3 fogFar = mix(uFogFarColor * 1.22, uFogFarColor, uwDepth);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, fogMid, clamp(midFog, 0.0, 0.38));
         gl_FragColor.rgb = mix(gl_FragColor.rgb, fogFar, clamp(farFog, 0.0, 0.66));
         #include <dithering_fragment>`,
      );
  };
  return mat;
}

/**
 * Underwater upper water-surface dome viewed from beneath (§7, REF5 & REF6).
 * Strictly NO sky, NO clouds, NO sun disc, NO terrestrial horizon.
 * Renders deep cyan-blue water column fading up into an animated rippling water surface underside
 * with a radiant Snell's window bright patch and flowing wave glints synchronized with god rays & caustics.
 */
function createWaterSurfaceDomeShader(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: shared.uTime,
      uQualityLevel: shared.uQualityLevel,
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
      uniform float uQualityLevel;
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
      float fbm(vec2 p, int octaves) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          if (i >= octaves) break;
          v += a * vnoise(p);
          p = p * 2.04 + vec2(1.7, -1.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // True linear-space deep-to-shallow ocean turquoise-cerulean column (rich REF5/REF6 contrast for god rays!)
        vec3 abyssCol     = vec3(0.002, 0.048, 0.22);
        vec3 midWaterCol  = vec3(0.002, 0.105, 0.35);
        vec3 upperWater   = vec3(0.004, 0.175, 0.48);
        vec3 surfaceAqua  = vec3(0.008, 0.255, 0.58);

        vec3 col = mix(abyssCol, midWaterCol, smoothstep(0.0, 0.12, h));
        col = mix(col, upperWater, smoothstep(0.10, 0.25, h));
        col = mix(col, surfaceAqua, smoothstep(0.24, 0.60, h));

        // Perspective-projected underside of the rippling ocean surface above the player
        float surfaceMask = smoothstep(0.15, 0.26, h);
        vec2 surfUv = d.xz / max(d.y + 0.03, 0.11);

        float waveCrest;
        float crispRipple;
        if (uQualityLevel < 0.5) {
          // Low-tier mobile fast analytic wave ripples (zero fbm loop)
          float s1 = sin(surfUv.x * 3.8 + uTime * 0.72) * cos(surfUv.y * 7.5 - uTime * 0.55);
          float s2 = sin(surfUv.x * 6.4 - surfUv.y * 11.0 + uTime * 0.95);
          waveCrest = smoothstep(-0.35, 0.55, s1 * 0.6 + s2 * 0.4);
          crispRipple = pow(max(0.0, 1.0 - abs(s2) * 1.4), 2.4);
        } else {
          int oct = uQualityLevel >= 1.5 ? 4 : 2;
          vec2 w1Uv = surfUv * vec2(1.45, 4.0) + vec2(uTime * 0.15, -uTime * 0.10);
          vec2 w2Uv = surfUv * vec2(2.9, 6.6) + vec2(-uTime * 0.11, uTime * 0.16);
          float n1 = fbm(w1Uv, oct);
          float n2 = fbm(w2Uv + vec2(n1 * 0.92, -n1 * 0.72), oct);
          waveCrest = smoothstep(0.40, 0.74, n1 * 0.56 + n2 * 0.44);
          crispRipple = pow(max(0.0, 1.0 - abs(n2 - 0.50) * 4.8), 2.8);
        }

        // Focused radiant Snell's window bright patch at the very top above the 8 volumetric god rays (REF5/REF6)
        vec3 snellDir = normalize(vec3(-0.15, 0.36, -0.92));
        float snellDot = max(dot(d, snellDir), 0.0);
        float snellHalo   = pow(snellDot, 7.0);
        float snellWindow = pow(snellDot, 22.0) * smoothstep(0.23, 0.35, h);
        float snellCore   = pow(snellDot, 48.0) * smoothstep(0.26, 0.38, h);

        // Deep cerulean wave troughs contrasting cleanly with turquoise crests & sparkling Snell glints (linear space!)
        vec3 waveShadow = vec3(0.002, 0.095, 0.34);
        vec3 waveLit    = vec3(0.008, 0.270, 0.60);
        vec3 waveGlint  = vec3(0.220, 0.820, 1.00);

        vec3 surfCol = mix(waveShadow, waveLit, waveCrest);
        surfCol = mix(surfCol, waveGlint, crispRipple * (0.14 + 0.86 * snellHalo));
        col = mix(col, surfCol, surfaceMask * 0.92);

        // Radiant Snell's window (glowing turquoise-white core at very top, rich deep ocean turquoise outside!)
        col += vec3(0.008, 0.14, 0.26) * snellHalo * 0.30;
        col += vec3(0.22, 0.68, 0.92) * snellWindow * (0.55 + 0.45 * waveCrest);
        col += vec3(0.65, 1.05, 1.15) * snellCore * (0.75 + 0.45 * crispRipple);

        col = min(col, vec3(0.92, 1.25, 1.35));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Volumetric underwater god-ray light shaft shader (InstancedMesh tapered cylinders, REF5/REF6).
 * - Smooth volumetric radial Fresnel falloff (zero hard polygon edges from any camera angle)
 * - Gentle ripple-synced lateral sway & internal caustic shimmer strands
 * - Near-bright / far-dim depth attenuation ("近亮远淡") & vertical depth fade
 * - Depth-tested against rocks & corals so foreground landmarks naturally break/occlude shafts
 * - Mobile quality-tier support via uQualityLevel
 */
function createGodRayMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: shared.uTime,
      uQualityLevel: shared.uQualityLevel,
      uColorDeep: { value: new THREE.Color(0x10c2fa) },
      uColorSurface: { value: new THREE.Color(0xb2f8ff) },
      uOpacity: { value: 0.50 },
    },
    vertexShader: `
      uniform float uTime;
      attribute vec4 aShaftParams;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying vec4 vShaftParams;

      void main() {
        vUv = uv;
        vShaftParams = aShaftParams;
        float phase = aShaftParams.x;
        float swayAmp = aShaftParams.z;

        // Gentle ripple-driven shaft sway (water surface refracts the beam top, lagging slightly down the shaft)
        vec3 pos = position;
        float depthFromTop = 1.0 - uv.y;
        float waveA = sin(uTime * 0.68 + phase - depthFromTop * 0.95);
        float waveB = cos(uTime * 1.18 + phase * 1.65 - depthFromTop * 1.4) * 0.35;
        pos.x += (waveA + waveB) * swayAmp * (0.35 + 0.95 * depthFromTop);
        pos.z += cos(uTime * 0.54 + phase * 1.3 - depthFromTop * 0.8) * swayAmp * 0.45 * depthFromTop;

        // Pure radial cylinder normal (y=0 in local space so non-uniform height scale NEVER skews normals upward!)
        vec3 localRadial = normalize(vec3(position.x, 0.0, position.z));
        vec4 wp = vec4(pos, 1.0);
        vec3 wn = localRadial;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * wn);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uQualityLevel;
      uniform vec3 uColorDeep;
      uniform vec3 uColorSurface;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying vec4 vShaftParams;

      void main() {
        float phase = vShaftParams.x;
        float depthWeight = vShaftParams.y;
        float brightness = vShaftParams.w;

        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);

        // Smooth volumetric beam profile: crisp luminous core axis, silky 0 fade at cylinder silhouette edge
        float radial = pow(ndv, 1.9);

        // Animated water-surface ripple shimmer strands running down each shaft
        float shimmer;
        if (uQualityLevel >= 0.5) {
          float s1 = 0.72 + 0.28 * sin(vUv.x * 12.566 + uTime * 0.65 + phase);
          float s2 = 0.76 + 0.24 * sin(vUv.x * 25.132 - uTime * 0.48 + phase * 1.7 + vUv.y * 2.0);
          float pulse = 0.90 + 0.10 * sin(uTime * 1.05 + phase * 2.1);
          shimmer = mix(0.80, 1.14, s1 * s2) * pulse;
        } else {
          shimmer = 0.90 + 0.10 * sin(uTime * 0.9 + phase * 1.8);
        }

        // Bright near the water surface (uv.y -> 1), penetrating visibly into upper-mid water & fading smoothly below
        float topFeather = 1.0 - smoothstep(0.96, 1.0, vUv.y);
        float bottomFade = pow(smoothstep(0.01, 0.68, vUv.y), 0.88);
        float verticalProfile = topFeather * bottomFade * mix(0.42, 1.24, vUv.y);

        // Near-bright / far-dim distance attenuation ("近亮远淡") + near-camera soft guard
        float camDist = length(cameraPosition - vWorldPos);
        float nearGuard = smoothstep(2.0, 6.5, camDist);
        float distAtten = 1.0 - smoothstep(23.0, 40.0, camDist) * 0.62;

        float alpha = radial * verticalProfile * shimmer * depthWeight * brightness * nearGuard * distAtten * uOpacity;
        vec3 col = mix(uColorDeep, uColorSurface, smoothstep(0.16, 0.88, vUv.y));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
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
    // Crisp top-down underwater light descending from Snell's window slightly upper-left (REF5/REF6)
    uSunDirWorld: { value: new THREE.Vector3(-6.0, 30.0, 9.5).normalize() },
    uFogMidColor: { value: new THREE.Color(0x2284de) },
    uFogFarColor: { value: new THREE.Color(0x165ab6) },
    uFogNearStart: { value: 15.0 },
    uFogMidEnd: { value: 42.0 },
    uFogFarEnd: { value: 86.0 },
    uCausticMap: { value: causticMap },
    uWaterSurfaceY: { value: 16.0 },
    uDepthAtten: { value: 1.0 },
    uQualityLevel: { value: 2.0 },
    uSnellCenterXZ: { value: new THREE.Vector2(-1.6, -2.8) },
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
        coolShadowStrength: 0.2,
        specStrength: 0.1,
        wetSpec: 0.09,
        painterlyGrain: 0.022,
        fogScale: 0.65,
        causticMap,
        causticStrength: 0.22,
        causticTint: 0xfff2dc,
        topBoost: 0.02,
        underDarken: 0.3,
        depthAttenScale: 1.24,
        depthCyanShift: 0.0,
        isSeabed: true,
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
        rimColor: 0xa4f4ff,
        rimStrength: 0.38,
        coolShadowStrength: 0.58,
        specStrength: 0.11,
        painterlyGrain: 0.036,
        causticMap,
        causticStrength: 0.16,
        causticTint: 0x9ef4ff,
        topBoost: 0.3,
        underDarken: 0.68,
        depthAttenScale: 1.0,
        depthCyanShift: 0.36,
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
        rimStrength: 0.24,
        coolShadowStrength: 0.58,
        specStrength: 0.08,
        painterlyGrain: 0.028,
        topBoost: 0.22,
        underDarken: 0.62,
        depthAttenScale: 1.0,
        depthCyanShift: 0.36,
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
        rimColor: 0x9ef8d2,
        rimStrength: 0.32,
        coolShadowStrength: 0.48,
        specStrength: 0.08,
        painterlyGrain: 0.02,
        sway: 0.09,
        topBoost: 0.22,
        underDarken: 0.52,
        depthAttenScale: 0.9,
        depthCyanShift: 0.24,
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
        rimColor: 0x72d8ff,
        rimStrength: 0.34,
        coolShadowStrength: 0.62,
        specStrength: 0.06,
        painterlyGrain: 0.028,
        fogScale: 0.72,
        topBoost: 0.34,
        underDarken: 0.56,
        depthAttenScale: 1.15,
        depthCyanShift: 0.34,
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
        rimColor: 0x82e2ff,
        rimStrength: 0.3,
        coolShadowStrength: 0.5,
        specStrength: 0.04,
        painterlyGrain: 0.02,
        fogScale: 0.9,
        topBoost: 0.32,
        underDarken: 0.5,
        depthAttenScale: 1.1,
        depthCyanShift: 0.32,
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
        rimColor: 0x8ee8ff,
        rimStrength: 0.2,
        coolShadowStrength: 0.38,
        specStrength: 0.0,
        painterlyGrain: 0.0,
        fogScale: 1.0,
        topBoost: 0.26,
        underDarken: 0.42,
        depthAttenScale: 1.0,
        depthCyanShift: 0.28,
      },
    ),
    caveApron: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x8ca8cf,
        gradientMap: grad,
      }),
      shared,
      {
        rimColor: 0xb0f4ff,
        rimStrength: 0.36,
        coolShadowStrength: 0.56,
        specStrength: 0.1,
        painterlyGrain: 0.032,
        causticMap,
        causticStrength: 0.18,
        causticTint: 0x9af4ff,
        topBoost: 0.3,
        underDarken: 0.66,
        depthAttenScale: 1.0,
        depthCyanShift: 0.34,
      },
    ),
    contactShadow: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    godRay: createGodRayMaterial(shared),
    waterSurfaceDome: createWaterSurfaceDomeShader(shared),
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
