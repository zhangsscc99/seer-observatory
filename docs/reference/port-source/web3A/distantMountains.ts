import * as THREE from "three";

export interface MountainBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const HORIZON_GLSL = /* glsl */ `
  uniform sampler2D uMountainPanorama;
  uniform float uMountainPanoramaReady;
  uniform vec2 uMountainOrigin;
  uniform float uMountainRadius;
  uniform float uSceneFogDensity;

  vec3 compositeMountainHorizon(vec3 d, vec3 clouds, vec3 air) {
    if (uMountainPanoramaReady < 0.5 || d.y < -0.23 || d.y > 0.55) return air;

    // Intersect a world-anchored cylinder so translation shifts the distant
    // ridges slightly while the artwork stays behind the entire playable map.
    float horizontal = length(d.xz);
    vec2 direction = d.xz / horizontal;
    vec2 fromCenter = cameraPosition.xz - uMountainOrigin;
    float heading = dot(fromCenter, direction);
    float radiusSquared = uMountainRadius * uMountainRadius;
    float range = -heading + sqrt(max(0.0, radiusSquared - dot(fromCenter, fromCenter) + heading * heading));
    vec2 hit = fromCenter + direction * range;
    float rise = (cameraPosition.y - 4.0 + d.y * range / horizontal) / uMountainRadius;
    // Anchor the foot in the valley mist and give the crest room above the roofs.
    const vec2 slopeRange = vec2(-0.08, 0.31);
    if (rise < slopeRange.x || rise > slopeRange.y) return air;

    float azimuth = atan(hit.x, -hit.y) * 0.1591549431 + 0.5;
    vec2 uv = vec2(azimuth, (rise - slopeRange.x) / (slopeRange.y - slopeRange.x));
    vec2 dx = dFdx(uv);
    vec2 dy = dFdy(uv);
    // Keep the footprint continuous across the meridian before softening the distant ridges.
    dx.x -= floor(dx.x + 0.5);
    dy.x -= floor(dy.x + 0.5);
    vec4 mountain = textureGrad(uMountainPanorama, uv, dx * 3.2, dy * 3.2);
    float storm = smoothstep(0.014, 0.024, uSceneFogDensity);
    float valleyHaze = mix(0.44, 1.0, smoothstep(-0.055, 0.055, rise));
    float cloudCover = mountainVisibility(d, clouds, range / horizontal);
    float clarity = mix(0.78, 0.52, storm) * valleyHaze * mix(0.48, 1.0, cloudCover);
    vec3 pigment = mountain.rgb * (0.70 + 0.30 * uSkyLight);
    return mix(air, pigment, mountain.a * clarity);
  }
`;

export function createMountainHorizon(bounds: MountainBounds, expanded: boolean) {
  const ready = { value: 0 };
  const texture = new THREE.TextureLoader().load(
    new URL("./assets/mountain-matte.webp", import.meta.url).href,
    () => { ready.value = 1; },
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  const uniforms = {
    uMountainPanorama: { value: texture },
    uMountainPanoramaReady: ready,
    uMountainOrigin: { value: new THREE.Vector2() },
    uMountainRadius: { value: 560 },
    uSceneFogDensity: { value: 0.0185 },
  };
  const setBounds = (extent: MountainBounds, wide: boolean): void => {
    uniforms.uMountainOrigin.value.set((extent.minX + extent.maxX) * 0.5, (extent.minZ + extent.maxZ) * 0.5);
    uniforms.uMountainRadius.value = wide ? 1080 : 560;
  };
  setBounds(bounds, expanded);

  return {
    glsl: HORIZON_GLSL,
    uniforms,
    setBounds,
    dispose: () => texture.dispose(),
  };
}

export function createMountainBasin(
  bounds: MountainBounds,
  fogColor: THREE.Color,
  fogDensity: THREE.IUniform<number>,
  expanded = false,
) {
  const segments = 144;
  const halfX = (bounds.maxX - bounds.minX) / 2;
  const halfZ = (bounds.maxZ - bounds.minZ) / 2;
  const centerX = bounds.minX + halfX;
  const centerZ = bounds.minZ + halfZ;
  const positions = [centerX, -1.5, centerZ];
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = i * 2 * Math.PI / segments;
    const x = Math.sin(angle);
    const z = -Math.cos(angle);
    const radius = Math.pow((x / halfX) ** 6 + (z / halfZ) ** 6, -1 / 6) + 45;
    positions.push(centerX + x * radius, -1.5, centerZ + z * radius);
    indices.push(0, 1 + (i + 1) % segments, 1 + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vWorldPoint;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPoint = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPoint;
      uniform vec3 uHorizonColor;
      uniform vec3 uBasinColor;
      uniform float uSceneFogDensity;
      void main() {
        float distanceToFloor = length(vWorldPoint - cameraPosition);
        float depth = uSceneFogDensity * max(0.0, distanceToFloor - 11.5);
        vec3 mist = uHorizonColor;
        ${expanded ? `
          // This distant floor shows through the softened edges of the whitebox terraces.
          mist *= mix(vec3(1.0), vec3(0.56, 0.62, 0.60), smoothstep(60.0, 130.0, distanceToFloor));` : ""}
        gl_FragColor = vec4(mix(mist, uBasinColor, exp(-depth * depth)), 1.0);
        #include <colorspace_fragment>
      }
    `,
    uniforms: {
      uHorizonColor: { value: fogColor },
      uBasinColor: { value: new THREE.Color(0x778183) },
      uSceneFogDensity: fogDensity,
    },
    fog: false,
    toneMapped: false,
  });
  const basin = new THREE.Mesh(geometry, material);
  basin.name = "DistantMountainBasin";
  basin.renderOrder = 80;
  const group = new THREE.Group();
  group.name = "DistantMountains";
  group.add(basin);

  return {
    group,
    dispose(): void {
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
