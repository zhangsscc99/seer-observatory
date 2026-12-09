import * as THREE from 'three';

export interface FadeMaterials {
  outgoing: THREE.MeshToonMaterial;
  incoming: THREE.MeshToonMaterial;
  outgoingDepth: THREE.MeshDepthMaterial;
  incomingDepth: THREE.MeshDepthMaterial;
  stableDepth: THREE.MeshDepthMaterial;
  progress: THREE.IUniform<number>;
}

export function createStreamFadeMaterials(source: THREE.MeshToonMaterial, terrain: boolean): FadeMaterials {
  const progress = { value: 0 };

  const originalKey = source.customProgramCacheKey();
  const originalCompile = source.onBeforeCompile.bind(source);
  const mask = <T extends THREE.Material>(material: T, side: -1 | 0 | 1, depth = false): T => {
    material.customProgramCacheKey = () =>
      `${depth ? 'depth' : originalKey}|ocean-stream-${terrain ? 'terrain' : 'solid'}`;
    material.onBeforeCompile = (shader, renderer) => {
      if (!depth) originalCompile(shader, renderer);
      shader.uniforms.uOceanStreamProgress = progress;
      shader.uniforms.uOceanStreamSide = { value: side };
      shader.vertexShader = `varying vec3 vOceanStreamWorld;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vOceanStreamWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = `uniform float uOceanStreamProgress;
        uniform float uOceanStreamSide;
        varying vec3 vOceanStreamWorld;
        ${shader.fragmentShader}`.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
         if (uOceanStreamSide != 0.0) {
           vec3 streamCell = floor(${terrain ? 'vec3(vOceanStreamWorld.x, 0.0, vOceanStreamWorld.z)' : 'vOceanStreamWorld'} * 32.0);
           vec3 streamHash = fract(streamCell * 0.1031);
           streamHash += dot(streamHash, streamHash.yzx + 33.33);
           float streamSample = fract((streamHash.x + streamHash.y) * streamHash.z);
           if (uOceanStreamSide > 0.0 ? streamSample >= uOceanStreamProgress : streamSample < uOceanStreamProgress) discard;
         }`,
      );
    };
    return material;
  };

  const copy = (side: -1 | 1) => {
    // The ground shader keeps live texture uniforms in userData. Keep those by reference.
    const settings = Object.create(source) as THREE.MeshToonMaterial;
    settings.userData = {};
    const copy = new THREE.MeshToonMaterial().copy(settings);
    copy.userData = source.userData;
    return mask(copy, side);
  };

  // Stable and fading meshes share the same compiled GPU program.
  mask(source, 0);
  return {
    outgoing: copy(-1),
    incoming: copy(1),
    outgoingDepth: mask(new THREE.MeshDepthMaterial(), -1, true),
    incomingDepth: mask(new THREE.MeshDepthMaterial(), 1, true),
    stableDepth: mask(new THREE.MeshDepthMaterial(), 0, true),
    progress,
  };
}
