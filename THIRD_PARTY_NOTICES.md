# Third-Party Notices & Asset Licenses

All third-party assets used in **Seer Observatory · Ocean Star (海洋星 · 珊瑚浅滩)** are verified CC0 (Public Domain), MIT-licensed open-source libraries, or authorized first-party internal adaptations from `web3A` (per `docs/DIRECTIVES.md` **A24**). Original license records for downloaded CC0 packs are archived under `assets-src/third-party/`.

## CC0 1.0 Universal (Public Domain) — Poly Haven

License: [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) ([Poly Haven License](https://polyhaven.com/license))  
Local license archive: `assets-src/third-party/polyhaven/LICENSE-CC0.txt`

| Asset ID | Type | Author(s) | Source URL | License | Usage in Ocean Star |
| --- | --- | --- | --- | --- | --- |
| `coast_sand_01` | PBR Texture Set (Diffuse, OpenGL Normal, ARM) | Rob Tuytel | https://polyhaven.com/a/coast_sand_01 | CC0 1.0 | Heightfield terrain Layer 1: sunlit warm coastal sand albedo, detail normal & roughness (`public/textures/oceanstar/coast_sand_01_*.webp`) |
| `coral_ground_02` | PBR Texture Set (Diffuse, OpenGL Normal, ARM) | Rob Tuytel | https://polyhaven.com/a/coral_ground_02 | CC0 1.0 | Heightfield terrain Layer 2: submerged wet coral seabed sand albedo, detail normal & wet micro-relief (`public/textures/oceanstar/coral_ground_02_*.webp`) |
| `mossy_sandstone` | PBR Texture Set (Diffuse, OpenGL Normal, ARM) | Dimitrios Savva | https://polyhaven.com/a/mossy_sandstone | CC0 1.0 | Heightfield terrain Layer 3: mossy coastal sandstone terrace & rock-border transition albedo & detail normal (`public/textures/oceanstar/mossy_sandstone_*.webp`) |
| `coast_land_rocks_01` | PBR Texture Set (Diffuse, OpenGL Normal, ARM) | Rob Tuytel, Rico Cilliers | https://polyhaven.com/a/coast_land_rocks_01 | CC0 1.0 | Heightfield terrain Layer 4: steep slope & perimeter seabed rock strata albedo & detail normal (`public/textures/oceanstar/coast_land_rocks_01_*.webp`) |
| `lambis_shell` | 3D Model (glTF/GLB, Draco + WebP) | Kuutti Siitonen | https://polyhaven.com/a/lambis_shell | CC0 1.0 | Instanced seabed seashells scattered across wet sand & rock margins (`public/models/cc0/lambis_shell.glb`) |

## MIT Licensed Open-Source Libraries & Shaders

| Component | Author / Project | Source URL | License | Usage |
| --- | --- | --- | --- | --- |
| `three` (`r187`) & `three/addons` (`GLTFLoader`, `DRACOLoader`, `KTX2Loader`, `EffectComposer`, `UnrealBloomPass`, `SMAAPass`, `OutputPass`, `FXAAShader`, `BufferGeometryUtils`, `MeshoptDecoder`, `MeshoptSimplifier`) | Three.js Contributors | https://github.com/mrdoob/three.js | MIT | WebGL2 rendering, post-processing, Draco/Meshopt/KTX2 loading, and geometry simplification |
| `three-mesh-bvh` | Garrett Johnson and contributors | https://github.com/gkjohnson/three-mesh-bvh | MIT | Triangle bounds hierarchy for Ocean Star landmark camera collision |

## First-Party Internal Adaptations — `web3A` (Authorized per Directive A24)

Source: Internal first-party project `/data/app/web3A` (reference copies archived on branch `ocean-star` under `docs/reference/port-source/web3A/`, authorized for direct reuse/adaptation per `docs/DIRECTIVES.md` **A24**).

| Source File (`web3A`) | Target File in Ocean Star | Origin / License | Key Adaptations for Ocean Star Underwater Seabed |
| --- | --- | --- | --- |
| `web3A/fogRig.ts` (`patchNearClearFogChunk`) | `src/render/assets/ocean-star/fogRig.ts` | First-Party Internal (`web3A`, A24) | Adapted global Three.js `ShaderChunk.fog_*` patch + unified custom-shader height-fog uniforms for underwater seabed: near-clear onset (`18.5m`), denser benthic floor mist (`y < 5.8m`), clearer upper water column toward Snell window. |
| `web3A/contactShadow.ts` (`createContactShadows`) | `src/render/assets/ocean-star/contactShadow.ts` & `src/render/robot.ts` | First-Party Internal (`web3A`, A24) | Adapted 2-draw-call dual-batch `InstancedMesh` architecture (`RadialContactShadows` + `LinearContactShadows`) with `polygonOffset (-3, -3)`; upgraded for Ocean Star's curved heightfield via `terrainHeightAt` normal alignment, underwater indigo AO palette, cliff/terrace/cave linear seams, and dynamic dual-layer hero foot shadow. |
| `web3A/distantMountains.ts` (`createMountainBasin`) | `src/render/assets/ocean-star/landmarks.ts` | First-Party Internal (`web3A`, A24) | Adapted outer horizon basin (`createUnderwaterAbyssalBasin`) and progressive atmospheric attenuation into 4 staggered sculpted underwater reef silhouette layers (`ridge-layer-1-near` through `ridge-layer-4-abyss`) with faceted geological rock arches. |
| `web3A/pondWater.ts` (multi-frequency directional wave normals & grazing Fresnel) | `src/render/assets/ocean-star/materials.ts` (`createWaterSurfaceDomeShader`) | First-Party Internal (`web3A`, A24) | Adapted multi-frequency directional wave normal superposition (`evalUnderwaterSurfaceWaves`, 4 wave octaves) for underwater surface-underside rendering with physical Snell's window refraction (IOR 1.333), Total Internal Reflection (TIR), and depth-modulated Beer-Lambert caustics. |
