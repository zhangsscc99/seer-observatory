export const FlameVertex = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform float uRadius;
  uniform float uHeight;
  uniform float uSpread;
  uniform vec3 uTrail;
  varying vec3 vView;
  varying vec3 vNormal;
  varying vec2 vFlame;
  varying float vSeed;

  void main() {
    float height = uv.y;
    float cycle = fract(uTime * mix(1.5, 2.4, aSeed.w) + aSeed.z);
    float flicker = sin(6.283 * cycle);
    float bearing = aSeed.x * 6.283;
    vec2 radial = vec2(cos(bearing), sin(bearing));

    vec3 p = vec3(radial.x, 0.0, radial.y) * uRadius * mix(0.28, 0.96, aSeed.y) * uSpread;
    p += uTrail * (0.13 + aSeed.y * aSeed.y + height * 0.64);
    float reach = mix(0.44, 1.0, aSeed.w);
    p.y += height * uHeight * reach * (1.0 + 0.22 * flicker);
    p.xz += radial * (height * height) * uRadius * (0.20 + 0.24 * flicker);
    p.xz += vec2(sin(height * 6.0 + cycle * 6.283), cos(height * 5.5 - cycle * 6.283))
      * height * uHeight * 0.14;

    float taper = pow(1.005 - height, 0.88) * (0.68 + 0.64 * sin(height * 3.1416));
    float width = min(uRadius * 0.26, uHeight * 0.18);
    width *= taper * mix(0.69, 1.26, aSeed.z) * (0.90 + 0.22 * flicker);
    p.xz += position.xz * width;
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vView = -view.xyz;
    vNormal = normalMatrix * normalize(vec3(position.x, 0.13, position.z));
    vFlame = uv;
    vSeed = aSeed.z;
    gl_Position = projectionMatrix * view;
  }
`;

export const FlameFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vView;
  varying vec3 vNormal;
  varying vec2 vFlame;
  varying float vSeed;

  void main() {
    float h = vFlame.y;
    float facing = max(0.0, dot(normalize(vNormal), normalize(vView)));
    float sweep = vFlame.x * 6.283;
    float t = uTime * 8.6 + vSeed * 37.0;
    float eddies = sin(3.0 * sweep + h * 14.0 - t + sin(h * 9.0 - t * 0.7))
      * cos(sweep * 2.0 - h * 22.0 + t * 1.1);
    float strands = sin(sweep * 7.0 + h * 28.0 - t * 2.0);
    float heat = clamp(0.94 - 0.94 * h - 0.39 * (1.0 - facing) + 0.22 * eddies + 0.08 * strands, 0.0, 1.0);
    vec3 color = mix(vec3(1.10, 0.035, 0.006), vec3(1.90, 0.24, 0.012), smoothstep(0.06, 0.68, heat));
    color = mix(color, vec3(2.95, 1.22, 0.13), smoothstep(0.69, 1.0, heat));
    float tip = 1.0 - smoothstep(0.61 + 0.19 * eddies, 1.0, h);
    float flickerAlpha = mix(0.48, 1.0, smoothstep(-0.64, 0.70, eddies + 0.42 * strands));
    float alpha = uOpacity * tip * flickerAlpha * (0.14 + 0.58 * sqrt(facing)) * smoothstep(0.0, 0.11, h);
    gl_FragColor = vec4(color, alpha);
  }
`;

export const EmberVertex = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform float uRadius;
  uniform float uOpacity;
  uniform float uSpread;
  uniform float uBurst;
  varying vec2 vUv;
  varying float vHeat;
  varying float vAlpha;

  void main() {
    float angle = aSeed.x * 6.283;
    vec2 radial = vec2(cos(angle), sin(angle));
    float life = mix(0.41, 0.74, aSeed.w);
    float age = fract(aSeed.z + uTime / life) * life;
    float height = mix(0.60, 1.38, aSeed.y) * age;
    vec3 p = vec3(radial.x, 0.0, radial.y) * (uRadius * aSeed.y * uSpread + age * 0.32);
    p.y = 0.08 + height * (0.6 + uRadius * 0.5);
    vec3 velocity = vec3(radial.x * 0.32, 1.0, radial.y * 0.32);
    float speed = mix(0.9, 1.25, aSeed.w);
    float width = mix(0.006, 0.017, aSeed.w);
    float alpha = sin(3.1416 * age / life) * uOpacity;

    if (uBurst > 0.0) {
      age = max(0.0, uTime - aSeed.z * 0.065);
      life = mix(0.24, 0.60, aSeed.w);
      speed = mix(1.0, 4.4, aSeed.y) * uBurst;
      float elevation = mix(-0.21, 1.0, aSeed.z);
      velocity = vec3(radial.x, elevation, radial.y) * speed;
      p = velocity * (0.08 + age * (1.0 - 0.39 * age));
      p.y -= 2.0 * age * age;
      velocity.y -= 4.0 * age;
      float born = step(aSeed.z * 0.065, uTime);
      alpha = born * (1.0 - smoothstep(0.12 * life, life, age)) * uOpacity;
      width = mix(0.008, 0.021, aSeed.w);
    }

    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vec2 direction = normalize((mat3(modelViewMatrix) * velocity).xy + vec2(0.0001));
    float length = width * (2.0 + speed * (uBurst > 0.0 ? 1.9 : 0.8));
    view.xy += direction * position.y * length + vec2(direction.y, -direction.x) * position.x * width;
    vUv = uv * 2.0 - 1.0;
    vAlpha = alpha;
    vHeat = aSeed.w;
    gl_Position = projectionMatrix * view;
  }
`;

export const EmberFragment = /* glsl */ `
  varying vec2 vUv;
  varying float vHeat;
  varying float vAlpha;

  void main() {
    float head = clamp(vUv.y + 0.30, 0.0, 1.0);
    float width = mix(0.20, 0.95, head);
    float core = 1.0 - smoothstep(0.08, width, abs(vUv.x));
    float silhouette = smoothstep(-1.0, 0.22, vUv.y) * (1.0 - smoothstep(0.42, 1.0, vUv.y));
    vec3 color = mix(vec3(2.15, 0.31, 0.019), vec3(4.6, 2.25, 0.54), head * (0.45 + 0.55 * vHeat));
    gl_FragColor = vec4(color, core * silhouette * vAlpha);
  }
`;

export const ShockVertex = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vShell;

  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vView = -view.xyz;
    vNormal = normalMatrix * normal;
    vShell = position;
    gl_Position = projectionMatrix * view;
  }
`;

export const ShockFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vShell;

  void main() {
    vec3 p = normalize(vShell);
    float fresnel = pow(1.0 - abs(dot(normalize(vView), normalize(vNormal))), 2.8);
    float azimuth = atan(p.z, p.x);
    float ripple = 0.033 * sin(azimuth * 8.0 - uTime * 25.0 + p.y * 8.0);
    float band1 = abs(p.y + p.x * 0.24 + sin(uTime * 12.0) * 0.24 + ripple);
    float band2 = abs(p.z + p.y * 0.39 - cos(uTime * 11.0) * 0.44 - ripple);
    float threads = max(1.0 - smoothstep(0.008, 0.062, band1), 0.78 * (1.0 - smoothstep(0.006, 0.040, band2)));
    float heat = clamp(fresnel + threads * 0.88, 0.0, 1.0);
    vec3 color = mix(vec3(1.64, 0.16, 0.021), vec3(3.25, 1.60, 0.37), heat);
    gl_FragColor = vec4(color, (0.04 + 0.66 * fresnel + 0.49 * threads) * uOpacity);
  }
`;

export const GroundVertex = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const GroundFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSpread;
  varying vec2 vUv;

  void main() {
    float radius = length(vUv);
    float heat = (1.0 - smoothstep(0.04, 0.96, radius)) * (0.83 + 0.17 * sin(uTime * 18.0 - radius * 20.0));
    float wave = 1.0 - smoothstep(0.023, 0.12, abs(radius - uSpread * 0.90));
    wave *= (1.0 - uSpread) * smoothstep(0.025, 0.12, radius);
    gl_FragColor = vec4(1.33, 0.24 + 0.38 * wave, 0.036, uOpacity * (0.25 * heat + 0.72 * wave));
  }
`;
