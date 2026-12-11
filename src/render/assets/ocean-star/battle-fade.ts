import * as THREE from 'three';

const patchedMaterials = new WeakSet<THREE.Material>();

// Fixed coverage keeps depth, reflections and shadows in step with the fade.
// The sample never changes over time, so a stationary pixel cannot flicker.
function addCoverageFade(material: THREE.Material, opacity?: { value: number }): void {
  const key = material.customProgramCacheKey();
  const compile = material.onBeforeCompile.bind(material);
  material.customProgramCacheKey = () => `${key}|battle-fade-${opacity ? 'mesh' : 'instance'}`;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    if (opacity) {
      shader.uniforms.uBattleOpacity = opacity;
      shader.fragmentShader = `uniform float uBattleOpacity;\n${shader.fragmentShader}`;
    } else {
      shader.vertexShader = `varying float vBattleOpacity;\n${shader.vertexShader}`
        // These batches use Three's per-object instance attribute for opacity.
        // Keep the shared geometry and any vertex colors intact.
        .replace('#include <color_vertex>', THREE.ShaderChunk.color_vertex.replace('instanceColor.rgb', 'vec3(1.0)'))
        .replace('#include <project_vertex>', `#include <project_vertex>
          #ifdef USE_INSTANCING_COLOR
            vBattleOpacity = instanceColor.x;
          #else
            vBattleOpacity = 1.0;
          #endif`);
      shader.fragmentShader = `varying float vBattleOpacity;\n${shader.fragmentShader}`;
    }
    const alpha = opacity ? 'uBattleOpacity' : 'vBattleOpacity';
    shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
      #include <clipping_planes_fragment>
      if (${alpha} < 1.0) {
        float samplePoint = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        if (samplePoint >= ${alpha}) discard;
      }
    `);
  };
}

export function enableBattleInstanceCoverage(material: THREE.Material): void {
  if (patchedMaterials.has(material)) return;
  patchedMaterials.add(material);
  addCoverageFade(material);
}

export function addBattleOpacityAttribute(mesh: THREE.InstancedMesh): THREE.InstancedBufferAttribute {
  const attribute = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3).fill(1), 3);
  mesh.instanceColor = attribute.setUsage(THREE.DynamicDrawUsage);
  return attribute;
}

export function fadeBattleMesh(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>): (value: number) => void {
  const source = mesh.material;
  const sourceDepth = mesh.customDepthMaterial;
  // Preserve the live uniforms and shader hooks of the underwater material.
  const settings = Object.create(source) as THREE.Material;
  settings.userData = {};
  const fading = settings.clone();
  fading.userData = source.userData;
  fading.onBeforeCompile = source.onBeforeCompile.bind(source);
  fading.customProgramCacheKey = source.customProgramCacheKey.bind(source);
  const opacity = { value: 1 };
  addCoverageFade(fading, opacity);
  const depth = mesh.castShadow ? new THREE.MeshDepthMaterial() : undefined;
  if (depth) addCoverageFade(depth, opacity);

  return (value) => {
    opacity.value = value;
    if (value === 1) {
      mesh.material = source;
      mesh.customDepthMaterial = sourceDepth;
      fading.dispose();
      depth?.dispose();
    } else {
      mesh.material = fading;
      mesh.customDepthMaterial = depth;
    }
  };
}
