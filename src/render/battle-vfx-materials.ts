import * as THREE from 'three';

const NOISE = /* glsl */ `
  float battleHash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
    p *= 19.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float battleNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(battleHash(i), battleHash(i + vec3(1, 0, 0)), f.x),
          mix(battleHash(i + vec3(0, 1, 0)), battleHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(battleHash(i + vec3(0, 0, 1)), battleHash(i + vec3(1, 0, 1)), f.x),
          mix(battleHash(i + vec3(0, 1, 1)), battleHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;

const FRAME = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vViewPos;

  float rim(float exponent) {
    vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
    float facing = abs(dot(n, normalize(vViewPos)));
    return pow(1.0 - clamp(facing, 0.0, 1.0), exponent);
  }
`;

export function makeParticleMaterial(kind: 'flame' | 'smoke' | 'spark'): THREE.ShaderMaterial {
  const flame = kind === 'flame';
  const spark = kind === 'spark';
  return new THREE.ShaderMaterial({
    name: `battle-${kind}`,
    transparent: true,
    depthWrite: false,
    blending: spark ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */ `
      attribute vec3 particleState;
      varying vec3 vLocal;
      varying vec3 vViewPos;
      varying vec3 vState;
      void main() {
        vec3 p = position;
        vLocal = position;
        vState = particleState;
        ${flame ? /* glsl */ `
          float height = 0.5 * (p.y + 1.0);
          float curl = 14.0 * vState.x - height * 6.4 + vState.z;
          p.xz *= mix(1.15, 0.45, height) * (0.86 + 0.14 * sin(curl));
          p.x += (0.52 * sin(curl) + 0.25 * cos(3.0 * height + vState.z)) * height * height;
          p.z += 0.44 * cos(curl * 0.83) * height * height;
          p.y = height;
          vLocal.y = height;
        ` : ''}
        vec4 view = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vViewPos = view.xyz;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      ${FRAME}
      ${spark ? '' : NOISE}
      varying vec3 vState;
      void main() {
        float age = vState.x;
        float life = vState.y;
        ${spark ? /* glsl */ `
          float core = 1.0 - smoothstep(0.0, 1.0, abs(vLocal.y));
          vec3 metal = mix(vec3(2.8, 0.23, 0.009), vec3(7.0, 3.35, 0.54), core * life);
          gl_FragColor = vec4(metal, life * (0.35 + 0.65 * core));
        ` : flame ? /* glsl */ `
          float h = vLocal.y;
          vec3 flow = vLocal * vec3(3.2, 4.6, 3.2) + vec3(vState.z, -age * 8.5, 0);
          float n = battleNoise(flow);
          float grain = battleNoise(flow * 2.15 + vec3(n * 1.25, -age * 2.0, n));
          float sheet = n * 0.70 + grain * 0.30 - h * 0.32;
          float edge = rim(1.65);
          float holes = smoothstep(0.09, 0.32, sheet - (1.0 - life) * 0.29);
          float core = smoothstep(0.25, 0.67, sheet + pow(1.0 - h, 3.0) * 0.23);
          vec3 red = vec3(0.94, 0.023, 0.003);
          vec3 orange = vec3(2.05, 0.22, 0.009);
          vec3 gold = vec3(2.95, 1.24, 0.14);
          vec3 color = mix(red, orange, core) + core * core * core * gold;
          color = mix(color, vec3(1.8, 0.18, 0.013), edge * 0.53);
          float alpha = holes * life * (0.42 + core * 0.38) * smoothstep(0.01, 0.13, h);
          gl_FragColor = vec4(color, alpha);
        ` : /* glsl */ `
          vec3 flow = vLocal * 3.4 + vec3(vState.z, -age * 3.4, 0.0);
          float n = battleNoise(flow) * 0.72 + battleNoise(flow * 1.93) * 0.28;
          float body = smoothstep(0.25, 0.8, n) * (1.0 - rim(0.65));
          vec3 color = mix(vec3(0.065, 0.048, 0.052), vec3(0.22, 0.15, 0.12), n);
          gl_FragColor = vec4(color, body * life * 0.60);
        `}
      }
    `,
  });
}

export function makeWaveMaterial(ring: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: ring ? 'battle-impact-ring' : 'battle-wave-shell',
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 0 },
      uHeat: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vLocal;
      varying vec3 vViewPos;
      void main() {
        vLocal = position;
        float ripple = sin(position.x * 9.0 + position.z * 5.0 - uTime * 19.0);
        vec4 view = modelViewMatrix * vec4(position + normal * ripple * ${ring ? '0.030' : '0.016'}, 1.0);
        vViewPos = view.xyz;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${FRAME}
      uniform float uTime;
      uniform float uStrength;
      uniform float uHeat;
      void main() {
        float n = battleNoise(vLocal * 6.0 + vec3(0, -uTime * 2.8, uTime * 2.2));
        float fissure = smoothstep(0.11, 0.49, n - (1.0 - uStrength) * 0.28);
        float crest = 0.5 + 0.5 * sin(vLocal.y * 19.0 + vLocal.z * 8.0 + n * 4.0 - uTime * 22.0);
        float edge = rim(${ring ? '1.3' : '3.4'});
        float streak = pow(crest, 9.0) * fissure;
        vec3 orange = mix(vec3(2.1, 0.38, 0.06), vec3(3.1, 0.18, 0.009), uHeat);
        vec3 ivory = mix(vec3(4.2, 2.15, 0.75), vec3(5.2, 1.30, 0.16), uHeat);
        vec3 color = mix(orange, ivory, clamp(edge * 0.65 + streak, 0.0, 1.0));
        float strength = ${ring ? '0.24 + 0.54 * fissure + 0.12 * edge' : '0.044 + 0.67 * edge * (0.68 + 0.32 * fissure) + 0.21 * streak'};
        gl_FragColor = vec4(color, strength * uStrength);
      }
    `,
  });
}

export function makeRibbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'battle-speed-ribbon',
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uHeat: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float freshness;
      varying vec2 vUv;
      varying float vFresh;
      void main() {
        vUv = uv;
        vFresh = freshness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHeat;
      varying vec2 vUv;
      varying float vFresh;
      void main() {
        float wave = sin(vFresh * 18.0 - uTime * 25.0) * 0.08;
        float center = abs(vUv.y - 0.5 - wave);
        float threads = pow(0.5 + 0.5 * sin((vUv.y + wave) * 31.0), 3.0);
        float edge = 1.0 - smoothstep(0.20, 0.49, center);
        float light = (0.72 - center) * (0.35 + 0.65 * threads);
        vec3 cold = vec3(4.4, 1.88, 0.60);
        vec3 warm = vec3(4.0, 0.79, 0.063);
        vec3 core = vec3(6.0, 3.2, 0.73);
        gl_FragColor = vec4(mix(mix(cold, warm, uHeat), core, light), edge * light * vFresh * 1.32);
      }
    `,
  });
}

export function addBattleScorch(material: THREE.MeshToonMaterial): THREE.Vector2 {
  const strengthAndTime = new THREE.Vector2();
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|battle-scorch`;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.uBattleScorch = { value: strengthAndTime };
    shader.fragmentShader = /* glsl */ `
      uniform vec2 uBattleScorch;
      ${NOISE}
    ` + shader.fragmentShader.replace('#include <emissivemap_fragment>', /* glsl */ `
      #include <emissivemap_fragment>
      if (uBattleScorch.x > 0.0) {
        vec3 p = vOsLocalPos * 12.0;
        float crust = battleNoise(p * 0.36);
        float vein = battleNoise(p + crust * 2.7);
        float mask = smoothstep(0.35, 0.73, crust) * uBattleScorch.x;
        float fissures = 1.0 - smoothstep(0.025, 0.11, abs(vein - 0.52));
        float pulse = 0.68 + 0.32 * sin(10.0 * uBattleScorch.y + 19.0 * crust);
        diffuseColor.rgb *= 1.0 - mask * vec3(0.54, 0.77, 0.84);
        totalEmissiveRadiance += vec3(2.25, 0.22, 0.017) * mask * fissures * pulse;
      }
    `);
  };
  return strengthAndTime;
}
