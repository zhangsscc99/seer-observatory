import * as THREE from 'three';
import type { OceanStarWorld } from '../../../game/ocean-star.ts';
import { caveCrystalStreamSource, STREAMED_CAVE_ID, type LoadedGlbAsset, type OceanStarGlbId } from './glb-loader.ts';
import type { StaticInstanceBatch } from './instanceVisibility.ts';
import catalog from './stream-catalog.json';
import {
  geometryBounds,
  materialTextureBindings,
  type OceanStarStreaming,
  type StreamAssetInfo,
  type StreamMaterialDependency,
} from './streaming.ts';

const compiledGeometryBytes = (geometry: THREE.BufferGeometry) => {
  const attributes = Object.values(geometry.attributes);
  return (geometry.index?.array.byteLength ?? 0) + attributes.reduce((bytes, attribute) => bytes +
    (attribute instanceof THREE.InterleavedBufferAttribute ? attribute.data.array : attribute.array).byteLength, 0);
};

export function registerSceneStreaming(
  streaming: OceanStarStreaming,
  root: THREE.Group,
  dome: THREE.Mesh | null,
  world: OceanStarWorld,
  assets: ReadonlyMap<OceanStarGlbId, LoadedGlbAsset>,
  shell: LoadedGlbAsset | null,
  lodBatches: ReadonlyMap<THREE.InstancedMesh, StaticInstanceBatch>,
  occluders: ReadonlySet<THREE.Object3D>,
): void {
  const base = import.meta.env.BASE_URL;
  const sources = new Map<THREE.BufferGeometry, { url: string; bytes: number; hash: string; textures: string[] }>();
  for (const [id, asset] of assets) {
    sources.set(asset.geometry, { ...catalog.glbs[id], url: `${base}models/oceanstar/${id}.glb` });
  }
  if (shell) sources.set(shell.geometry, { ...catalog.shell, url: `${base}models/cc0/lambis_shell.glb` });
  const cave = assets.get(STREAMED_CAVE_ID);
  const source = caveCrystalStreamSource();
  const proxyUrl = `${base}models/oceanstar-stream/${catalog.caveCrystal.coarse.file}`;
  const colliders = world.colliders.map((collision) => collision.kind === 'cylinder'
    ? new THREE.Box3(
      new THREE.Vector3(collision.x - collision.radius, collision.minY, collision.z - collision.radius),
      new THREE.Vector3(collision.x + collision.radius, collision.maxY, collision.z + collision.radius),
    )
    : new THREE.Box3(
      new THREE.Vector3(collision.cx - collision.halfX, collision.minY, collision.cz - collision.halfZ),
      new THREE.Vector3(collision.cx + collision.halfX, collision.maxY, collision.cz + collision.halfZ),
    ));

  const register = (mesh: THREE.Mesh, kind: 'landmark' | 'prop' | 'backdrop') => {
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const local = geometry.boundingBox;
    if (!local || local.isEmpty()) return;

    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const entry = sources.get(geometry);
    const material: StreamMaterialDependency = {
      name: mat.name || `ocean-star:${mat.userData.materialClass ?? (mesh.name || 'scenery')}`,
      textures: entry?.textures ?? materialTextureBindings(mat).map((texture) => texture.name || texture.uuid),
    };
    const asset: StreamAssetInfo = {
      url: entry?.url ?? null,
      bytes: entry?.bytes ?? compiledGeometryBytes(geometry),
      hash: entry?.hash,
      lod: 0,
      resident: true,
      material,
    };
    const batch = mesh instanceof THREE.InstancedMesh ? lodBatches.get(mesh) : undefined;
    const box = new THREE.Box3();
    const matWorld = new THREE.Matrix4();
    const instanceMatrix = new THREE.Matrix4();
    const describe = (id: string, matrix: THREE.Matrix4) => {
      box.copy(local).applyMatrix4(matrix);
      return {
        id,
        kind,
        bounds: geometryBounds(box),
        collision: occluders.has(mesh) || (kind !== 'backdrop' && colliders.some((collider) => collider.intersectsBox(box)))
          ? 'solid' as const : 'none' as const,
        camera: true,
        reflection: batch ? batch.hasPass('reflection') : mesh !== dome,
        shadow: batch ? batch.hasPass('shadow') : mesh.castShadow,
      };
    };
    const id = mesh.name || `${mesh.parent?.name || 'ocean-scenery'}-${mesh.id}`;
    if (mesh instanceof THREE.InstancedMesh) {
      // The pass buffers only contain visible members. Register each resident placement once.
      for (let i = 0; i < (batch?.totalCount ?? mesh.count); i++) {
        if (batch) batch.getSourceMatrixAt(i, instanceMatrix);
        else mesh.getMatrixAt(i, instanceMatrix);
        matWorld.multiplyMatrices(mesh.matrixWorld, instanceMatrix);
        streaming.addResident({ ...describe(`${id}:${i}`, matWorld), levels: [asset] });
      }
    } else if (cave && geometry === cave.geometry && mat === cave.material) {
      const lod = kind === 'landmark' ? 0 : 1;
      const info = describe(id, mesh.matrixWorld);
      streaming.register({ ...info, collision: occluders.has(mesh) ? 'solid' : 'none' }, mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>, {
        url: proxyUrl, bytes: catalog.caveCrystal.coarse.bytes, hash: catalog.caveCrystal.coarse.hash, material,
      }, [{ lod, source }], () => lod);
    } else {
      streaming.addResident({ ...describe(id, mesh.matrixWorld), levels: [asset] });
    }
  };

  if (dome) register(dome, 'backdrop');
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object.userData.instancePassCopy) return;
    let kind: 'landmark' | 'prop' | 'backdrop' = 'prop';
    for (let parent = object.parent; parent && parent !== root; parent = parent.parent) {
      if (parent.name === 'ocean-star-proximity-landmarks' || parent.name === 'deep-water-landmarks') kind = 'landmark';
      if (parent.name.includes('horizon') || parent.name === 'deep-ridge-backdrop') kind = 'backdrop';
    }
    register(object, kind);
  });
}
