import * as THREE from 'three';
import { DEEP_WATER_LANDMARKS, type DeepWaterRune } from '../../../game/space.ts';
import { DEEP_EMISSION_LAYER, type EmissionOcclusion } from '../../deep-water.ts';
import { INSTANCE_PASS_LAYER } from './instanceVisibility.ts';

function makeEmissionSource(occlusion: EmissionOcclusion, color: THREE.Color, strength: { value: number }) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      tDepth: occlusion.depth, uSize: occlusion.size, uVisibility: occlusion.visibility,
      uCameraNear: occlusion.near, uCameraFar: occlusion.far,
      uColor: { value: color }, uStrength: strength,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 local = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
        #endif
        vec4 world = modelMatrix * local;
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      #include <packing>
      uniform sampler2D tDepth;
      uniform vec2 uSize;
      uniform float uVisibility;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uCameraNear;
      uniform float uCameraFar;
      varying vec3 vWorld;
      void main() {
        float surface = texture2D(tDepth, gl_FragCoord.xy / uSize).r;
        float blockedAt = perspectiveDepthToViewZ(surface, uCameraNear, uCameraFar);
        float emitterAt = perspectiveDepthToViewZ(gl_FragCoord.z, uCameraNear, uCameraFar);
        if (emitterAt + 0.04 < blockedAt) discard;
        float transmittance = exp(-2.995732 * distance(cameraPosition, vWorld) / uVisibility);
        gl_FragColor = vec4(uColor * uStrength * transmittance, 1.0);
      }
    `,
    depthWrite: true,
  });
}

function obeliskInlay(spec: DeepWaterRune, strokeWidth: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const addTriangle = (a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2) =>
    positions.push(a.x, a.y, 0, b.x, b.y, 0, c.x, c.y, 0);
  for (const stroke of spec.strokes) {
    const pairs = stroke.map(([x, y], i) => {
      const point = new THREE.Vector2(x, y);
      const before = stroke[Math.max(0, i - 1)];
      const after = stroke[Math.min(stroke.length - 1, i + 1)];
      const across = new THREE.Vector2(before[1] - after[1], after[0] - before[0]).setLength(strokeWidth / 2);
      return [point.clone().sub(across), point.add(across)] as const;
    });
    for (let i = 1; i < pairs.length; i++) {
      const [a, b] = pairs[i - 1];
      const [c, d] = pairs[i];
      addTriangle(a, c, b);
      addTriangle(b, c, d);
    }
  }
  for (const [y, rx, ry] of [[0.60, 0.30, 0.38], [-0.10, 0.36, 0.42], [-0.93, 0.13, 0.23]]) {
    const top = new THREE.Vector2(0, y + ry);
    const bottom = new THREE.Vector2(0, y - ry);
    addTriangle(new THREE.Vector2(-rx, y), bottom, top);
    addTriangle(top, bottom, new THREE.Vector2(rx, y));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function lightDeepLandmarks(root: THREE.Group, occlusion: EmissionOcclusion) {
  const phases: Array<(time: number) => void> = [];
  for (const spec of DEEP_WATER_LANDMARKS.runes) {
    const host = root.getObjectByName(spec.id);
    if (!(host instanceof THREE.Mesh)) continue;
    const obelisk = spec.plane === 'stone-face';
    const cyan = new THREE.Color(spec.emissionColor ?? 0x42efd8);
    const strength = { value: 1.0 };
    const emission = makeEmissionSource(occlusion, cyan, strength);
    const luminous = new THREE.MeshBasicMaterial({ color: cyan, side: THREE.DoubleSide, fog: false });
    const geometry = obelisk ? obeliskInlay(spec, 0.24) : host.geometry;
    const inlay = new THREE.Mesh(geometry, luminous);
    inlay.name = obelisk ? 'deep-obelisk-emission' : `${spec.id}-emission`;
    inlay.position.z = 0.009;
    // The dark cut stays visible outside the flickering inlay on the slab.
    if (!obelisk) inlay.scale.set(0.95, 0.93, 1);
    host.add(inlay);

    const source = new THREE.Mesh(geometry, emission);
    source.name = `${inlay.name}-bloom-source`;
    source.layers.set(DEEP_EMISSION_LAYER);
    inlay.add(source);

    let bounce: THREE.PointLight | undefined;
    if (obelisk) {
      bounce = new THREE.PointLight(cyan, 6.0, 6.2, 2);
      bounce.name = 'deep-obelisk-local-light';
      bounce.position.copy(host.position);
      bounce.position.y += 0.37;
      bounce.position.z += 1.45;
      root.add(bounce);
    }
    phases.push((time) => {
      const phase = obelisk ? time / 6.4 : time / 8.8 - 0.24;
      const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
      strength.value = obelisk ? 1.60 + 0.63 * pulse : 0.043 + 0.11 * pulse;
      luminous.color.copy(cyan).multiplyScalar(strength.value);
      if (bounce) bounce.intensity = 5.6 + 2.0 * pulse;
    });
  }

  const crystal = DEEP_WATER_LANDMARKS.reefAssets.find(({ asset }) => asset === 'crystal');
  if (crystal) {
    const tint = new THREE.Color(0xffae22);
    const strength = { value: 0.34 };
    const emission = makeEmissionSource(occlusion, tint, strength);
    const emitters: THREE.InstancedMesh[] = [];
    root.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && obj.layers.isEnabled(INSTANCE_PASS_LAYER.main) &&
          (obj.name === crystal.id || obj.name.startsWith(`${crystal.id}-main-lod`))) emitters.push(obj);
    });
    for (const mesh of emitters) {
      const material = mesh.material as THREE.MeshToonMaterial;
      material.emissive.copy(tint);
      material.emissiveIntensity = strength.value;
      const source = new THREE.InstancedMesh(mesh.geometry, emission, mesh.instanceMatrix.count);
      source.name = `${mesh.name}-bloom-source`;
      source.instanceMatrix = mesh.instanceMatrix;
      source.onBeforeRender = () => { source.count = mesh.count; };
      source.frustumCulled = false;
      source.layers.set(DEEP_EMISSION_LAYER);
      mesh.add(source);
    }
    const warmBounce = new THREE.PointLight(0xffbe54, 5.8, 3.4, 2);
    warmBounce.name = 'deep-crystal-local-light';
    warmBounce.position.set(crystal.pos.x, crystal.pos.y + crystal.size.y * 0.56, crystal.pos.z + crystal.size.z * 0.24);
    root.add(warmBounce);
  }
  return (time: number) => { for (const update of phases) update(time); };
}
