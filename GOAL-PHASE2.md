# GOAL（第二阶段）— 海洋星场景接入 20 件真资产 + 按参考图定格

> 本阶段在 `ocean-star` 分支上进行，第一阶段的程序化骨架（`src/game/ocean-star.ts` + `src/render/ocean-star.ts` + 测试）
> 是底稿：**保留它的布局/碰撞/可走性数据与门禁，把视觉资产换成真 glb**，并让它长得像 REF1。

## 1. 唯一参考标准（用户原话裁定，不许另立风格）

`docs/OCEAN-STAR-REFERENCE.md` 是唯一标准，4 张图权重固定：

| 序 | 文件 | 权重 | 管什么 |
| --- | --- | --- | --- |
| REF1 | `docs/reference/oceanstar/REF1-coast-highest-weight.jpg` | **50%，最高，冲突以它为准** | 地形版式、8 个地标、配色、光照 |
| REF2 | `REF2-underwater-panorama.jpg` | 25% | 大场景纵深、远景层次、沙路 |
| REF3 | `REF3-underwater-path.jpg` | 15% | 地面材质/焦散、沙路两侧过渡带 |
| REF4 | `REF4-underwater-arch.jpg` | 10% | 拱门与符文发光、前景小件 |

REF1 必须一眼认出的 8 个锚点（各恰好 1 实例，name 与测试断言一致）：
`pitted-cliff`、`emblem-slab`、`orange-coral`、`sandstone-terrace`、`cave-opening`、`blob-coral`、`starfish`、`ridge-backdrop`。

## 2. 资产（已由 Tripo 从用户资产表切图生成，19+1 件，共 44 MB 原件）

目录 `assets-src/models/oceanstar/`（原件，不随构建进 dist）：

```
arch-large  arch-small  blob-green  cave-crystal  cave-glow  coral-blue  coral-orange
coral-pink  coral-purple  crystal  gate-ruin  mushroom-pink  plateau-a  plateau-round
rock-pitted-a  rock-pitted-b  seaweed-green  starfish  stone-emblem  stairs(可能稍后到位)
```

每件带 `*-preview.png`（Tripo 渲染图，可作对照）。语义映射（自己看图核对，允许微调）：

| glb | 用途 | 对应锚点 |
| --- | --- | --- |
| `rock-pitted-a` | 左侧气孔青蓝岩壁主体 | `pitted-cliff` |
| `stone-emblem` | 带青色叶纹白色立石 | `emblem-slab` |
| `coral-orange` | 中央橙褐分枝珊瑚 | `orange-coral` |
| `plateau-a` / `plateau-round` | 右侧层叠台地 / 圆形平台 | `sandstone-terrace` |
| `cave-crystal` / `cave-glow` | 洞窟 | `cave-opening` |
| `blob-green` | 绿斑团块珊瑚 | `blob-coral` |
| `starfish` | 沙路海星 | `starfish` |
| `arch-large` / `arch-small` / `gate-ruin` | 拱门地标（REF2/REF4） | 远景/中景 |
| `coral-pink` / `coral-purple` / `coral-blue` / `seaweed-green` | 成片点缀 | 可多实例 |
| `crystal` | 洞口发光晶簇 | 点缀 |
| `mushroom-pink` | 前景蘑菇 | 点缀 |
| `rock-pitted-b` | 第二型礁岩 | 点缀 |
| `stairs` | 石阶（若到位） | 连接高差 |

## 3. 硬要求

1. **体积**：原件 44 MB 不能原样进 `public/`。用 `@gltf-transform/cli` 做 draco/meshopt + 纹理压缩，
   `public/models/oceanstar/` 里所有 glb 合计 **≤ 14 MB**，单个 ≤ 1.6 MB；场景首屏只加载必需件，其余按需。
   把压缩前后的字节数写进 `docs/OCEAN-STAR.md` 与汇报。
2. **实例化**：重复摆件（珊瑚/海草/蘑菇/星形）用 glb 单次加载 + `InstancedMesh` 或 clone 共享材质，
   严禁每个摆件各加载一份。
3. **加载失败必须有程序化回退**（不允许整屏报错），并断言回退路径可用。
4. **材质随参考图校正**：Tripo 出来的颜色偏粉偏白；按 REF1 的高饱和色板调（青蓝岩体、粉紫珊瑚、暖黄沙地、橙褐地标），
   用材质 tint/顶点色实现，不改 glb 原件。
5. **移动端**：竖屏可玩、按钮 ≥48px、DPR ≤2、无滚动条；首屏 ≤3s（本地构建测加载时间即可）。
6. **可玩**：出生点落地、三区互通、台级 ≤0.45m、主通道净宽 ≥2.0m、无 `y<-0.30` 掉落点、无空气墙收边。
7. **三角面预算**：场景总计 ≤ 700k（真资产比程序化重，允许放宽），draw calls ≤ 320。

## 4. 门禁（必须真跑，贴真实输出）

`npx tsc --noEmit` → `bash scripts/build-tests.sh`（若改测试）→ `node --test src/game/` → `npm run build` →
`node e2e/smoke.mjs` → `node scripts/measure-look.mjs`（横屏 + 竖屏）。
新增/更新断言：8 锚点唯一实例、glb 加载成功数 = 20（含 stairs 到位时）、压缩后总体积 ≤14MB、draw calls/tris 上限。

## 5. 交付

- `docs/OCEAN-STAR.md`：锚点表（name/坐标/尺寸/来源 glb）、资产清单与压缩数据、可走性数据、与 REF1 的逐项对应。
- `docs/PLANETS.md` 增 `ocean-star` 行。
- 自己截图（横屏 1280×720、竖屏 390×844）存 `docs/reference/oceanstar/shots/`，并**自己看图逐条**对照 REF1 的 8 个锚点给结论
  （在/不在、位置偏差、比 REF1 差在哪）。
- 在该分支 commit（`feat(ocean-star): integrate Tripo hero assets ...`），不 merge、不 push。
