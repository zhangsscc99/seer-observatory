# Third-Party Notices & Asset Licenses

All third-party assets used in **Seer Observatory · Ocean Star (海洋星 · 珊瑚浅滩)** are verified CC0 (Public Domain) or MIT-licensed open-source assets. Original license records for downloaded packs are archived under `assets-src/third-party/`.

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
| `three` (`r187`) & `three/addons` (`GLTFLoader`, `DRACOLoader`, `KTX2Loader`, `EffectComposer`, `UnrealBloomPass`, `SMAAPass`, `OutputPass`, `FXAAShader`, `BufferGeometryUtils`, `MeshoptDecoder`) | Three.js Contributors | https://github.com/mrdoob/three.js | MIT | WebGL2 rendering, post-processing pipeline, Draco/Meshopt/KTX2 loaders |
