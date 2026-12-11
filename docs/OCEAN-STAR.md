# OCEAN-STAR — 海洋星 · 海底珊瑚浅滩（`ocean-star`）场景设计文档（第三阶段：海底重构 + 4 轮 REF5/REF6 视觉迭代）

- 场景 ID：`ocean-star`
- 入口：根路径 `/` 直接进入海洋星（带赛尔主角第三人称），`?scene=ocean-star` 仍可直达；严格遵守 §0 **零占位、全量 21 件资产并行加载完毕后一次性 reveal**（加载期间展示海洋星主题进度页，失败可原地重试、绝不退回程序化占位）
- 唯一参考标准：[docs/OCEAN-STAR-REFERENCE.md](./OCEAN-STAR-REFERENCE.md)（**版式与 8 地标按 REF1**；**海底世界观、青蓝环境基调与 3D 体积分层按 §7 + REF5 / REF6**；纵深、沙路焦散与符文小件参考 REF2 / REF3 / REF4）
- 美术定位：**二次元卡通渲染（《原神》式 3 阶平滑硬边 Ramp + 冷靛阴影 + 边缘光）海底珊瑚浅滩**——上方为动态波纹水面穹顶（零天空/云/太阳/地平线），主光自水面自上而下配合 7 道体积光束（god rays）、三层水下青蓝散射雾、湿沙反光与双层流动细丝 Voronoi 焦散、5 柱上升菲涅尔气泡串、2 群远景鱼群剪影、140 粒悬浮海洋微粒与水流摆动海草；后处理走 `EffectComposer`（深度/亮度冷靛屏幕空间描边 + 克制 Bloom + SMAA/FXAA + ACES Filmic，支持 `high / medium / low` 移动端降级）。
- 配套文档：技术选型自评 [docs/OCEAN-STAR-TECH.md](./OCEAN-STAR-TECH.md) ｜ 画质方法论与 Agent 提示词体系 [docs/OCEAN-STAR-LOOK-PROMPTS.md](./OCEAN-STAR-LOOK-PROMPTS.md)

---

## 1. 8 个核心锚点表（与 REF1 逐项对应）

布局与碰撞数据统一定义在 [src/game/ocean-star.ts](../src/game/ocean-star.ts)（严格不 `import three`），每个锚点在场景图与数据层均恰好存在 **1** 个实例：

| 锚点 `name` | 区域 | 世界坐标 `(x, y, z)` | 包围尺寸 `(W × H × D)` | 来源 GLB（含回退） | 与 REF1 对应关系 |
| --- | --- | --- | --- | --- | --- |
| `pitted-cliff` | 左岩壁区 | `(-11.8, -0.2, -1.6)` | `11.4 × 11.8 × 13.6 m` | `rock-pitted-a.glb` | 左侧占画面 1/3 的青蓝气孔大岩体，带棕褐边气孔与顶部粉红分支珊瑚 |
| `emblem-slab` | 左岩壁区 | `(-5.3, 0.08, 4.4)` | `2.0 × 3.3 × 1.3 m` | `stone-emblem.glb` | 左下方岩壁根部的浅紫灰立石，正面雕刻青色发光叶纹 |
| `orange-coral` | 中央沙路 | `(-1.4, 0.25, -12.6)` | `5.4 × 7.0 × 4.2 m` | `coral-orange.glb` | 中央偏上独立伫立于沙坡的粗分支暖橙褐大珊瑚树 |
| `sandstone-terrace` | 右台地区 | `(7.4, 0.0, -9.8)` | `9.6 × 6.4 × 10.4 m` | `stairs.glb` + `plateau-a.glb`（5 阶实例化） | 右侧斜向攀升的浅黄层叠砂岩台地，下 3 级可步行登台（级差 0.34 m） |
| `cave-opening` | 右台地区 | `(12.6, 0.15, -2.8)` | `8.2 × 6.0 × 8.6 m` | `cave-glow.glb`（配洞口 `crystal.glb`） | 右侧淡蓝灰切面岩体与拱形洞口，洞内暖粉紫发光 + 前方可走苔岩台 |
| `blob-coral` | 右台地区 | `(4.9, 0.05, 5.7)` | `2.4 × 2.3 × 2.2 m` | `blob-green.glb` | 右前景圆润亮绿团块珊瑚，表面奶油白大圆斑 |
| `starfish` | 中央沙路 | `(-1.15, 0.07, 5.15)` | `1.15 × 0.22 × 1.15 m` | `starfish.glb` | 中前景暖黄沙路上的亮橙色五角海星 |
| `ridge-backdrop` | 远景 | `(0.0, -0.6, -26.5)` | `72.0 × 24.0 × 18.0 m` | 程序化靛紫山脊 + 远景 `coral-orange.glb` + REF2/REF4 远景拱门群 | 横贯全幅的紫蓝层理山脊与中后景弧形拱脊剪影，叠加 REF2/REF4 礁拱纵深 |

---

## 2. 20 件 Tripo 真资产清单与压缩数据

压缩脚本：[scripts/compress-oceanstar-assets.mjs](../scripts/compress-oceanstar-assets.mjs)（`@gltf-transform/cli optimize --simplify false --compress draco --texture-compress webp --texture-size 1024 --no-palette`，原件保存在 `assets-src/models/oceanstar/` 不入 `dist`，压缩件输出至 `public/models/oceanstar/`）。

- **原件总大小**：`48,474,348 B`（**46.23 MB**，20 件含 `stairs.glb`）
- **压缩后总大小**：`2,515,164 B`（**2.40 MB**，压缩率 **-94.8%**，远低于 14 MB 门禁上限）
- **单件最大体积**：`178,392 B`（174.2 KB，`arch-large.glb`，远低于 1.6 MB 单件上限）
- **分级加载策略**：Stage 1（`hero`，8 件核心 REF1 地标合计 1,000,352 B ≈ 0.95 MB）首屏立即加载；Stage 2（`deferred`，12 件远景与重复点缀合计 1,514,812 B ≈ 1.44 MB）在首屏就绪后异步按需加载；每件 GLB 严格单次 fetch 缓存，重复摆件全部使用 `InstancedMesh` 共享几何与材质；任意单件或全量加载失败自动保留程序化几何回退。

| 资产文件 | 加载阶段 | 原件字节 (B) | 压缩后字节 (B) | 压缩率 | 用途 / 实例化方式 |
| --- | --- | ---: | ---: | ---: | --- |
| `rock-pitted-a.glb` | hero | 2,857,932 | 162,176 | -94.3% | `pitted-cliff` 锚点主体 |
| `stone-emblem.glb` | hero | 2,694,232 | 134,332 | -95.0% | `emblem-slab` 锚点主体 |
| `coral-orange.glb` | hero | 2,488,044 | 141,088 | -94.3% | `orange-coral` 锚点 + 远景橙珊瑚 + `InstancedMesh` 橙珊瑚簇 |
| `plateau-a.glb` | hero | 2,316,860 | 111,376 | -95.2% | `sandstone-terrace` 上层砂岩阶梯（`InstancedMesh` ×6，暖砂岩重着色） |
| `stairs.glb` | hero | 2,463,560 | 127,360 | -94.8% | `sandstone-terrace` 下部可走 3 级石阶过渡 |
| `cave-glow.glb` | hero | 2,131,848 | 127,392 | -94.0% | `cave-opening` 锚点洞窟主体 |
| `blob-green.glb` | hero | 2,409,880 | 122,920 | -94.9% | `blob-coral` 锚点主体 |
| `starfish.glb` | hero | 1,908,240 | 74,712 | -96.1% | `starfish` 锚点主体 |
| `arch-large.glb` | deferred | 2,911,976 | 178,392 | -93.9% | REF2 左远景大礁拱 |
| `arch-small.glb` | deferred | 2,445,556 | 122,604 | -95.0% | REF2/REF4 远景次礁拱 |
| `gate-ruin.glb` | deferred | 2,913,628 | 145,908 | -95.0% | REF4 右远景发光符文拱门 |
| `plateau-round.glb` | deferred | 2,429,908 | 147,464 | -93.9% | REF2 左中远景圆形珊瑚平台 |
| `cave-crystal.glb` | deferred | 2,091,576 | 125,072 | -94.0% | 右外缘水晶洞窟纵深点缀 |
| `rock-pitted-b.glb` | deferred | 2,241,852 | 141,212 | -93.7% | 蓝岩边界巨石（`InstancedMesh`） |
| `coral-pink.glb` | deferred | 2,129,296 | 98,516 | -95.4% | 粉红分支珊瑚（`InstancedMesh`） |
| `coral-purple.glb` | deferred | 2,600,744 | 115,088 | -95.6% | 紫红分支珊瑚（`InstancedMesh`） |
| `coral-blue.glb` | deferred | 2,772,588 | 154,956 | -94.4% | 发光青蓝珊瑚（`InstancedMesh`） |
| `seaweed-green.glb` | deferred | 2,840,356 | 124,872 | -95.6% | 海草/龙舌兰叶冠（`InstancedMesh`） |
| `crystal.glb` | deferred | 1,853,384 | 72,140 | -96.1% | 发光青色晶簇（`InstancedMesh`，含洞口晶簇） |
| `mushroom-pink.glb` | deferred | 1,972,888 | 87,584 | -95.6% | 沙地粉紫蘑菇簇（`InstancedMesh`） |
| **合计（20 件）** | — | **48,474,348** | **2,515,164** | **-94.8%** | 100% 单次加载缓存 + 失败自动回退 |

---

## 3. 可走性与边界收口数据（完整保留第一阶段不变量）

由 [src/game/ocean-star.ts](../src/game/ocean-star.ts) 的 `analyzeOceanStarWalkability(world, 0.5)` 精确验证（见 [src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)）：

- **出生点**：`(0.4, 0.04, 5.0)`，朝向 `-Z`（正面直望中央沙路与 REF1 主构图），落地无穿模
- **0.5 m 网格 Flood Fill 覆盖率**：`851 / 854` 格 = **99.65%**（门禁 ≥ 90%），可走总面积 **212.75 m²**
- **高程与台级**：`minReachableY = 0.00 m`（无 `y < -0.30` 掉落点），最大相邻台级高差 `0.34 m`（门禁 ≤ 0.45 m，不做攀爬系统）
- **主通道净宽**：沿中央沙路（`z ∈ [-7, +5]`）最小净宽 **5.0 m**（门禁 ≥ 2.0 m）
- **三区互通**：`左岩壁区 (left-cliff)` / `中央沙路 (center-path)` / `右台地区 (right-terrace)` 全部互通可达
- **零空气墙收口**：`escapedEnclosureCount = 0`；全部碰撞体 1:1 绑定到可见实体岩壁、台地与环周巨岩

---

## 4. 材质校正、渲染性能与自检截图

1. **材质按 REF1 校正**（[src/render/assets/ocean-star/glb-loader.ts](../src/render/assets/ocean-star/glb-loader.ts)）：
   - 将 Tripo PBR 材质在运行时统一转换为共享 4 阶 `gradientMap` 的 `MeshToonMaterial`，保留原漫反射贴图与柔化法线（`normalScale 0.24–0.48`），通过 `onBeforeCompile` 注入饱和度增强、色调校准、冷岩转暖砂岩重着色（`plateau-a` / `stairs`）、青/粉色相定向自发光（`stone-emblem` / `cave-glow` / `crystal` / `gate-ruin`）、阴影保底（消除 `blob-green` 暗边）及菲涅尔边缘高光。
   - 地面暖金沙路保留柔和 REF3 焦散光斑纹与橄榄青苔过渡带。
2. **渲染性能实测**：
   - 主视角 `1280×720`：**30 draw calls** / **212,760 tris**（门禁 ≤ 320 calls / ≤ 700k tris）
   - 移动端横屏 `844×390`：**32 draw calls** / **224,762 tris**，`DPR ≤ 2`
   - 移动端竖屏 `390×844`：无横向滚动条、退出按钮 `≥ 48px`
3. **自检截图**：存放在 `docs/reference/oceanstar/shots/`（`ocean-star-hero-1280x720.png`、`ocean-star-landscape-844x390.png`、`ocean-star-portrait-390x844.png`）。

---

## 5. 项目结构（砍掉旧场景后）

第四阶段按用户裁定彻底移除除海洋星之外的全部旧场景、旧玩法骨架、旧 HUD 及旧 e2e 流程，保留并复用赛尔主角模型与动画 Rig，建立海洋星独立 UI。

### 5.1 入口与加载链路

- **默认入口**：`/`（构建后 `/seer/`）直接进入海洋星 · 珊瑚浅滩，无前置选星/起飞流程；冷启动至可操作实测 `~2.4–2.8s`（SwiftShader 软件渲染下 ≤ 3s 门禁）。
- **直达参数**：`?scene=ocean-star` 与默认入口一致；`?scene=ocean-star&oceanStarFallback=1` 强制走 20 件资产的程序化几何回退。
- **主角模型复用链路**：`src/render/robot.ts` 保留三级加载与 Rig 动画——`public/models/seer-express.glb`（Draco，运行时 `source === 'express'`）→ `public/models/seer.glb`（`source === 'glb'`）→ 程序化模型（`source === 'primitive'`），附轻量海岸天光 PMREM 环境贴图（异步延迟构建，不阻塞首帧）。

### 5.2 保留清单

| 目录 / 文件 | 职责 |
| --- | --- |
| `index.html`、`src/main.ts` | 海洋星直达入口，挂载 WebGLRenderer（DPR ≤ 2）、主角、控制器、独立 HUD 与主循环 |
| `src/game/ocean-star.ts`、`src/game/rng.ts` | 海洋星纯逻辑与唯一布局/碰撞/步行器数据源（不 import `three`） |
| `src/game/ocean-star.test.ts`（+ `*.test.js`、`index.js`） | 可走性、8 锚点、20 件 GLB 压缩预算、无旧场景残留、独立 UI 隔离断言 |
| `src/render/ocean-star.ts`、`src/render/assets/ocean-star/` | 海洋星 3D 场景构建、20 件 GLB 分级加载/卡通材质校正、程序化回退 |
| `src/render/robot.ts`、`materials.ts`、`palette.ts`、`textures.ts` | 赛尔主角三级模型加载、Rig 动画、脚底接触阴影与精简回退材质 |
| `src/ui/ocean-star/` | 海洋星独立 UI（REF1 青蓝/珊瑚粉/暖黄风格，零引用旧 HUD） |
| `src/input/controls.ts`、`src/audio/sfx.ts` | 键盘/鼠标/触屏左摇杆与右半屏视角控制；脚步声与 UI 提示音（静音持久化） |
| `public/models/seer-express.glb`、`seer.glb`、`public/models/oceanstar/`、`public/draco/` | 主角模型 + 20 件压缩海洋星资产（2.40 MB）+ Draco 解码器 |
| `e2e/smoke.mjs`、`scripts/measure-look.mjs`、`scripts/shoot-ocean-star.mjs` | 仅针对海洋星的端到端冒烟、冷启动/回退断言与横竖屏亮度/截图门禁 |

### 5.3 删除清单

- **旧玩法与逻辑**（`src/game/`）：`space.ts`、`cabin.ts`、`collision.ts`、`dock.ts`、`mode.ts`、`scan.ts`、`archive.ts`、`ship.ts`、`tidal.ts`、`robot.ts`（舱内版）、`ocean-deep.ts` 及对应全部 `*.test.ts` / `*.test.js`。
- **旧渲染与 HUD**（`src/render/`）：`space.ts`、`cabin.ts`、`hud.ts`、`ocean-deep.ts`、`assets/ocean/`、`rings.ts`、`ship.ts`、`sky.ts`，并清除了 `textures.ts` / `materials.ts` / `palette.ts` 中所有星球与舱内死代码。
- **旧验证与截图**（`e2e/`）：`verify-ocean-deep.mjs`、`robot-shots.mjs` 及 `e2e/shots/` 中所有旧场景截图。

### 5.4 独立 UI 组件表（`src/ui/ocean-star/`）

| 组件 / 文件 | 职责与规范 |
| --- | --- |
| `theme.ts` | REF1 配色常量（青蓝 `#3ea8e8`、珊瑚粉 `#ff749c`、暖黄 `#f6cf6e`、奶油底 `#fffaf0`）及三区徽章映射 |
| `styles.css` | 海洋星专属圆角毛玻璃样式、安全区适配、触屏摇杆 `.os-stick`、按钮 `≥ 48px`、竖屏零滚动 |
| `ZoneBanner.ts` | 左上角标题与实时区域胶囊（左岩壁区 / 中央沙路 / 右台地区） |
| `TouchPad.ts` | 右上角复位按钮（`#osResetBtn` 48×48）、静音按钮（`#osMuteBtn` 48×48）及右下角奔跑按住键（`#osSprintBtn` 56–64px） |
| `ControlsHint.ts` | 左下角轻量操作提示胶囊（桌面端键位 / 移动端摇杆滑动提示自适应） |
| `LoadingScreen.ts` | 海洋星主题全屏加载页（21 件资产实时百分比进度条 + 失败原位重试按钮，ready 后自动隐藏） |
| `OceanStarHud.ts`、`index.ts` | 挂载至 `#ocean-star-hud` 的 HUD 组合入口与统一导出 |

---

## 6. 视觉自审迭代记录（Round 1–4，对照 REF5 / REF6 海底标准）

所有轮次均使用同一机位（`ref4-hero`，`1280×720` 无 HUD）与 `scripts/shoot-ocean-star.mjs`、`scripts/measure-look.mjs`、`e2e/smoke.mjs` 实测；自 Round 2 起按用户重要纠正（§7 / §0.5）全面重构为**海底世界观**并切换为 `REF5 | REF6 | ROUND N` 三栏等比并排对照图。

| 轮次 | 对照产物 | 发现的主要视觉与指标问题 | 本轮具体改动 | 修正后实测数值（`1280×720` / `844×390`） | 门禁结果 |
| :---: | --- | --- | --- | --- | :---: |
| **Round 1**（纠偏前基线） | `shots/round-1-cmp.png` | ① 仍按“水上沙滩”搭建，顶部为桃色天空/云/太阳（与用户 §7 海底纠正根本冲突）；② `emblem-slab` 与远景偏灰白，体积光过强发雾；③ 缺少水面穹顶、气泡串、鱼群剪影等海底核心要素 | 落地 §0 零占位一次性 reveal + `EffectComposer`（描边/Bloom/SMAA/ACES）+ 实时软阴影与 61 枚接触 AO + 3 阶卡通着色 + 动态焦散基座 | 纠偏前海岸基线（已归档 `round-1-cmp.png` 供追溯） | 基线存档 |
| **Round 2**（海底世界观重构） | `shots/round-2-cmp.png` | ① 虽已切换海底，但水面穹顶 + 7 道重叠 Additive 光柱 + 低阈值 Bloom（0.96）把左上水面洗成奶白（`water-surface sat = 0.022` vs REF6 `0.751`）；② 主光与半球光同时刷青，把前景湿沙染成青灰泥地（`foreground-sand hue = 200.9°`，Δ `162.3°` FAIL）；③ 焦散条纹偏粗偏块状；④ `emblem-slab` 正面烤白；⑤ `orange-coral` 被中景光柱洗淡 | **核心世界观切换**：彻底删除 `ocean-star-sky`（天空/云/太阳/地平线），新建从下往上看的波纹水面穹顶 `waterSurfaceDome` + 水下 PMREM 环境贴图；主光改为自上而下投射；加入 7 道体积光束、三层青蓝水下散射雾、5 柱 50 粒菲涅尔上升气泡串、2 群 16 条远景游动鱼群剪影、140 粒悬浮海洋微粒、朝上岩面焦散；对比脚本 `ref1-metrics.mjs` 切为 REF5/REF6 三栏并排 | `meanLuma = 164.4`（横屏 `164.94`）；`medSat = 0.310`（`ratio 0.705` PASS）；5 区色相 Δ：`左岩 14.4° / 中珊瑚 10.0° / 右台地 13.3° / 湿沙 162.3°(FAIL) / 水面 15.4°`；`calls=74, tris=481k` | `tsc/test/build/smoke` **PASS**；`measure-look` **FAIL**（湿沙偏青） |
| **Round 3**（色温分离 + 细丝焦散 + 轮廓重塑） | `shots/round-3-cmp.png` | ① 湿沙与水面已大幅逼近 REF5/REF6（`avgHueDelta 43.0° → 12.7°`），但全图饱和度略高（`medSat ratio = 1.299 > 1.250` FAIL）；② `center-coral` 在 ACES 下略偏朱红且背景山脊偏靛紫，导致 `center-coral` 环形色相 `267.5°`（Δ `27.2°` vs REF6，略超 `25°`）；③ 水面波纹清晰但饱和度偏浅（`0.158`），体积光柱略弱；④ `emblem-slab` 中心仍有浅青高光斑 | ① 实行浅海**色温分离**：主直射光调回中性微暖白（`0xfff5e4`）保暖湿沙与暖地标，半球顶光/背光/暗部/三层雾全维持青蓝；② 重写细丝 Voronoi 焦散（`0.056` 细边 + `pow 3.0` + 更高世界 UV 频率）并减弱岩面焦散；③ 压低水面红通道、增强水平透视波纹、光柱后移至中远景并收窄边缘（`pow 2.5`）、Bloom 阈值抬回 `1.05`；④ 旋转 `pitted-cliff` 露出更多蓝岩气孔并隐藏烘焙重影石碑；⑤ 强化深海鱼群剪影与上升气泡可读性 | `meanLuma = 126.3`（横屏 `129.72`，贴近 REF5 `129.7`）；`medSat = 0.570`（`ratio 1.299` FAIL）；5 区色相 Δ：`左岩 7.1° / 中珊瑚 27.2°(FAIL) / 右台地 4.2° / 湿沙 17.5° / 水面 8.0°`；`avgHueDelta = 12.7°`；`calls=74, tris=481k` | `tsc/test/build/smoke` **PASS**；`measure-look` **FAIL**（饱和度与中珊瑚微超） |
| **Round 4**（全门禁收口终版） | `shots/round-4-cmp.png` | 逐区核对 `round-4-cmp.png`、`ocean-star-landscape-844x390.png`、`ocean-star-portrait-390x844.png`：**上方波纹水面、斜向体积光束、鱼群剪影、气泡串、湿沙暖焦散、冷钢蓝洞窟与暖粉晶簇、奶油砂岩阶梯、琥珀橙珊瑚、清晰青色叶纹石碑全部到位且无过曝/无漂浮** | ① 水面穹顶进一步压低红通道并提升体积光柱不透明度（`0.095 → 0.14`），水体青蓝更通透；② 温和回收湿沙/洞窟/砂岩/山脊饱和度，对齐 REF6 干净的钢蓝与暖沙分层；③ 抬高 `coral-orange` 着色 `G/R`（`0.54 → 0.66`）与暖琥珀色偏，彻底消除 ACES 偏红问题；④ 钳位 `stone-emblem` 亮面并收紧叶纹发光掩码（`glow 0.55`），叶纹与石体倒角清晰分明；⑤ 微调 `pitted-cliff` 构图与洞口粉晶尺寸 | `meanLuma = 128.9`（横屏 `132.39`，竖屏 `153.97`；对比 REF5 `129.7` / REF6 `132.6`）；`medSat = 0.534`（`ratio = 1.217 <= 1.250` **PASS**）；5 区色相 Δ（vs REF6 / vs REF5）：`左岩 6.7° / 0.9°`、`中珊瑚 12.6° / 2.2°`、`右台地 8.2° / 0.6°`、`前景湿沙 16.8° / 12.2°`、`上方水面 10.0° / 15.4°`；**5 区平均偏差 `10.8°`**（vs REF5 **`6.3°`**）；`calls=74, tris=481,300, ao=61` | **全量 6 门禁 100% PASS**（`tsc` / `test 20/20` / `build` / `smoke` / `measure-look LOOK OK`） |

---

## 7. 与 REF5 / REF6（及 REF1 版式）的差异清单（最终版）

| 维度 | 目标标准（REF1 版式 + §7 & REF5/REF6 海底观感） | 当前状态 | 已修 / 仍差多少与后续路径 |
| --- | --- | :---: | --- |
| **海底世界观与水面穹顶** | 无天空/云/太阳/地平线；上方为从下往上看的动态波纹水面与 Snell 透光带 | **已修** | 彻底移除天空穹顶；实现透视波纹水面底面 + 流动明暗透光 + 青蓝水体纵深，自动化断言锁定 `hasWaterSurfaceDome===true && hasSkyDome===false`。 |
| **主光、体积光束与青蓝散射** | 自上而下水下主光 + 斜向体积光束（god rays）+ 三层青蓝雾化衰减 | **已修** | 7 道斜向青蓝体积光柱 + 中性暖白穿透直射光 + 青蓝半球/补光 + 18m/46m/92m 三层水下散射雾；远景山脊与拱门自然蓝移。 |
| **湿沙反光与流动焦散斑** | 暖色湿沙海底（非干燥草原），带湿沙微反光与流动焦散光网 | **已修** | 手绘湿沙波纹贴图 + 双层滚动细丝 Voronoi 焦散（沙地与朝上岩面均有）+ 湿沙菲涅尔反光；`foreground-sand` 色相与亮度均通过门禁。 |
| **水下氛围元素** | 悬浮微粒、气泡串、鱼群剪影、海草随水流摆动 | **已修** | 140 粒悬浮海洋微粒 + 5 柱 50 粒菲涅尔上升气泡串 + 2 群 16 条游动鱼群剪影 + 海草/珊瑚双频水流摆动（仅增加 3 次 draw call）。 |
| **配色与饱和度纪律** | 环境以 REF5/REF6 青蓝为基调，暖色仅作地标点缀；`satRatio <= 1.25`，5 区色相 Δ `<= 25°` | **已修** | Round 4 实测 `satRatio = 1.217`、5 区平均色相偏差 `10.8°`（最大 `16.8°`），全部绿灯；橙珊瑚/洞口暖粉晶/砂岩台地/海星/湿沙暖斑形成清晰视觉焦点。 |
| **零占位加载与后处理工业化** | 零 primitive 占位、21 件加载完一次性 reveal；ACES + 描边 + Bloom + SMAA/FXAA + 三档降级 + 软阴影/AO | **已修** | `e2e/smoke.mjs` 实测首帧即 `express + 20/20 GLBs + 0 primitive`、断网停加载页可重试恢复、`74 calls / 481k tris`、61 枚接触 AO + 1024 PCFSoft 软阴影。 |
| **单件 GLB 模型几何精细度** | REF5/REF6 级别锐利倒角岩块、独立雕刻石碑与饱满多枝珊瑚 | **部分受限于原资产** | 当前 20 件资产为第二阶段单图 Tripo 生成低中模（`rock-pitted-a.glb` 底部右下角自带一块烘焙石碑残影，`orange-coral.glb` 枝干略粗、`cave-glow.glb` 洞口拱形略宽）。本轮已通过着色器校色、旋转藏影与接触 AO 最大化收口；**根本解决路径**留给第五阶段 `GOAL-QUALITY.md`（按单件高质量参考重出 6 件 hero 高面数资产 + 接入 CC0 岩面细节法线）。 |
| **移动端真机帧时验证** | 真机 `DPR ≤ 2` 下 p95 帧时 `≤ 22 ms` | **待真机实测** | Headless SwiftShader 软件渲染无法代表真机 GPU 耗时；已在 `postprocess.ts` 完整实现 `high / medium / low` 三档降级（含半分辨率阴影、FXAA 降级、低档关闭实时 ShadowMap 保留接触 AO），上线后于真机补测 p95。 |

---

## 8. 第五阶段：真高度场地形与 CC0 材质 + 150+ 元素密度 + REF1 构图迭代（Round 5–8）

本轮围绕 `GOAL-QUALITY.md` 与 `docs/OCEAN-STAR-REFERENCE.md`（§5 二次元卡通渲染 + §7 海底世界观 + REF5/REF6 立体感与材质分层）在 `os-terrain` 分支落地四项核心升级（严格不触碰 `src/ui/ocean-star/`）：

### 8.1 真高度场地形与 4 层 CC0 PBR 混合材质

- **真高度场**（[src/game/ocean-star.ts](../src/game/ocean-star.ts) `terrainHeightAt` / `terrainSlopeAt` / `terrainMaterialWeightsAt`）：
  - 采用 4-octave 旋转 2D Quintic FBM 噪声 + 5-tap 高斯平滑 + 蜿蜒湿沙浅槽 + 东北台地缓坡 + 外围自然海床碗壁收口（**零空气墙**），渲染网格 `140 × 128`（`72 × 66 m`，`35,840 tris`）。
  - 可走性不变量实测：主行走区最大地形坡度 **`5.59°`**（门禁 `≤ 12°`）、台级最大高差 **`0.36 m`**（门禁 `≤ 0.45 m`）、Flood Fill 覆盖率 **`99.65%`**、逃逸格数 **`0`**。
- **4 套 Poly Haven CC0 PBR 贴图按高度+坡度混合**（均登记于 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)，许可留档 `assets-src/third-party/polyhaven/LICENSE-CC0.txt`）：
  1. `coast_sand_01`（Rob Tuytel，CC0）：受光暖沙底色 + 双尺度细节法线；
  2. `coral_ground_02`（Rob Tuytel，CC0）：低洼浅槽与岩边湿沙底色 + 细节法线 + 湿边压暗与湿润高光；
  3. `mossy_sandstone`（Dimitrios Savva，CC0）：中坡砂岩台地过渡 + 海底苔藓斑块 + 细节法线；
  4. `coast_land_rocks_01`（Rob Tuytel / Rico Cilliers，CC0）：陡坡与外缘青蓝岩层 + 细节法线。
- **Macro Variation + Detail Normal + 流动焦散 + 湿边高光**：世界空间 2 阶 macro FBM 打散平铺，叠加双频旋转细节法线扰动；使用周期域扭曲（domain-warped）双层滚动 Voronoi 焦散消除机械裂纹感，湿沙呈暖金奶油光丝、岩面呈青蓝水光，配合受细节法线调制的湿边菲涅尔与日光微闪高光，在 `onBeforeCompile` 中统一走 3 阶卡通 Ramp + 冷靛阴影 + 三层水下青蓝散射雾。

### 8.2 元素密度升级（~20 → 340+ 布局元素 / 300+ 同屏）

全部散布规则写入 [src/game/ocean-star.ts](../src/game/ocean-star.ts)（零渲染层硬编码随机）并由单测与 e2e 断言：

- **20 件 Tripo GLB 多实例**：`coral-pink`、`coral-purple`、`coral-orange`、`coral-blue`、`seaweed-green`、`mushroom-pink`、`crystal`、`rock-pitted-b`、`plateau-a` 等全走 `InstancedMesh` + LoD；
- **CC0 模型 + 风格化海底生态**：新增 Poly Haven CC0 **`lambis_shell.glb`** 贝壳（Kuutti Siitonen，24 实例，470 KB）、暖橄榄绿草簇（`grass-tuft` ×72）、水流摆动海草带（`seagrass-blade` ×34）、4 种小珊瑚簇（`small-coral` ×28）、潮汐碎石卵石（`pebble` ×76）、7 柱 80 粒上升菲涅尔气泡、20 条远景鱼群剪影、200 粒悬浮微粒；
- **远景重塑**：`buildRidgeBackdrop` 升级为 36 段 CatmullRom 平滑层理岩脊与圆润倒角礁拱，消除锯齿三角剪影；前景岩块升级为带岩理切面的平滑倒角块面。
- **预算实测**：`calls = 77–80`（预算 `≤ 400`）、`tris = 1.07M–1.10M`（预算 `≤ 1.5M`）、`public/models/` 总计 `3.56 MB`（预算 `≤ 40 MB`）。

### 8.3 相机对齐 REF1 构图与双机位

- **REF1 复刻机位（`ref1-replica` / `ref4-hero`）**：低机位略仰（`y = 2.48 → 2.74`）、**FOV = `40°`**（`35–40°` 区间）、8 锚点 100% 同屏可见、出生点主角占画面高度 **`~20.2%`**（`18–25%` 区间）；
- **自由游玩机位（`free-play`）**：默认低机位略仰第三人称跟随（横屏 **FOV = `39°`**，主角占画面高度 **`~22.6%`**；竖屏自适应 FOV `54°`，主角仍保持 `~22.4%`）；支持 `KeyC` 快捷键及 `window.__seer.setCameraMode('ref1-replica' | 'free-play')` 随时切换。

### 8.4 视觉自审迭代记录（Round 5–8，对照 REF5 / REF6）

| 轮次 | 对照产物 | 发现的主要视觉与指标问题 | 本轮具体改动 | 修正后实测数值（`1280×720`） | 门禁结果 |
| :---: | --- | --- | --- | --- | :---: |
| **Round 5**（高度场+4层CC0+340密度首帧） | `shots/round-5-cmp.png` | ① GLSL 4 层反照率误按 sRGB 数值直填进 Linear 空间，导致前景湿沙偏灰白（`foreground-sand hue = 228.1°`，Δ `135.1°`）；② `orange-coral` 在窄 FOV 下偏大塞满中景盒（`center-coral Δ 88°`）；③ 水面仰角升高落入高光带，水面饱和度偏浅（`0.222`） | 落地 140×128 真高度场 + 4 套 Poly Haven CC0 PBR 贴图 + 域扭曲有机流动焦散 + CC0 `lambis_shell.glb` + 340+ 布局元素 + 平滑远山脊 + REF1 双机位 | `meanLuma = 136.5`；`satRatio = 1.134` PASS；`left-cliff 9.1° / right-terrace 8.7° / water 8.7°` PASS；`center-coral 88° / sand 135.1°` FAIL；`calls=77, tris=1.07M` | `tsc/test/build` PASS；色相待修 |
| **Round 6**（Linear 反照率校准 + 水面深化） | `shots/round-6-cmp.png` | ① 湿沙色感立刻变暖金、焦散与贝壳清晰自然，水面饱和度从 `0.222 → 0.371`；② 但 `center-coral` 略低导致上方青水占比偏高（`Δ 30.1°`，距 25° 差 5.1°）；③ 底部 `y=0.80..0.92` 被过近的南缘灰蓝岩块与高饱和青色海草拉偏 `foreground-sand` 环形色相（`225.1°`） | 将 4 层 CC0 地形色板整体转为真 Linear RGB；深化水面穹顶青蓝对比并上移 Snell 核心、提高光束不透明度至 `0.19`；微调 `ref1Replica` 至 `FOV 40°` 露出更多左侧气孔岩与右侧台地；按 REF5/6 比例回缩 `orange-coral` | `meanLuma = 130.4`；`satRatio = 1.235` PASS；`left 8.2° / right 8.8° / water 7.1°` PASS；`center-coral 30.1° / sand 138.1°` FAIL；`calls=77, tris=1.07M` | `tsc/test/build` PASS；继续收敛前景与中景 |
| **Round 7**（远山靛蓝分离 + 珊瑚黄金比例） | `shots/round-7-cmp.png` | ① `center-coral` 收敛至 `Δ 20.2°` PASS，4/5 分区全绿；② 通过前景湿沙区 HSV 柱状图定位到根因：前景 `grass/seagrass` 偏冷青（`150–210°` 占 `20.9%`，而 REF6 为 `0%`），且底缘灰岩偏蓝偏大压占暖沙面积（`0–60°` 仅 `29.2%` vs REF6 `51.5%`） | 回抬 `orange-coral` 至 `7.2×7.5` 贴合 REF5/6 比例；远山脊渐变调为 REF5/6 正宗深靛蓝（与青绿水面拉开层次）；南缘收口低岩略微外推压低、前景青晶移至右侧岩边；进一步微暖湿沙线性色板 | `meanLuma = 127.8`；`satRatio = 1.238` PASS；4/5 区 PASS（`left 7.4° / center 20.2° / right 7.4° / water 7.0°`）；仅 `sand` 待修 | 4/5 区 PASS；直击前景绿植色相 |
| **Round 8**（暖橄榄海苔草 + 前景暖沙收口终版） | `shots/round-8-cmp.png` | **与 REF5 / REF6 三栏并排核对**：波纹水面与光束、鱼群、7 柱气泡、平滑深靛远山脊与礁拱、琥珀橙珊瑚、奶油阶梯与冷蓝洞口、暖金湿沙与流动光丝焦散、CC0 贝壳与潮汐卵石、暖橄榄草簇与岩边过渡全部和谐到位；横竖屏主角均占 ~20–23% 高度、零穿模无遮挡 | 将 `grass`/`seagrass` 改为 REF5/6 原生暖橄榄苔藓绿（消除 `150–210°` 假冷青）；前景岩块调为哑光淡紫灰岩并压低底缘岩脊敞开前景暖湿沙；回收左岩饱和度留出 `satRatio` 余量；补充左侧粉珊瑚层次 | `meanLuma = 127.6`（REF5 `129.7` / REF6 `132.6`）；`satRatio = 1.140 <= 1.250` **PASS**；5 区色相 Δ：`左岩 7.1°(vs REF5 1.3°) / 中珊瑚 20.2° / 右台地 7.5°(vs REF5 1.3°) / 前景湿沙 7.9° / 上方水面 7.0°`（**均值 `9.9°`**）；`calls=77–80, tris=1.07M–1.10M, visibleInRef1=300+, slope=5.59°` | **全量 6 门禁 100% PASS** |

---

## 9. 画质路线（优先级 + 理由 + 判据）与渲染深化迭代（Round 9–11）

在 commit `beb4fed` 完成差异点 1–3（真高度场地形、4 层 CC0 PBR 混合、150+ 密度散布、REF1 双机位）之后，针对剩余 6 项差异点（4 水体物理、5 高度雾、6 接触阴影、7 主角动作、8 多层远景剪影、9 方法论仓库制度化），按 **6 阶依赖顺序（L1→L6）与视觉 ROI / 性能代价** 独立判定优先级如下：

### 9.1 画质路线与优先级理由

| 优先级 | 差异项 | 对应阶梯 | 优先级理由（为何按此顺序） | 运行时额外代价 | 机器可验证判据 |
| :---: | --- | :---: | --- | --- | --- |
| **P0-1** | **#4 水的物理感**（Snell 窗、反射/折射、4 频波纹叠加、焦散随水深变化） | **L1 + L4** | 海底世界观（§7）的视觉根基：画面顶部 18–22% 是水面底面、前景 35% 是焦散湿沙。原先 2 阶 FBM 水面缺少物理 **Snell 窗（临界角 48.6°, IOR 1.333）与全内反射（TIR）** 的液态水镜对比，焦散也未随水深（`uWaterSurfaceY - worldY`）衰减与色散。零面数零 draw call，ROI 最高。 | `+0 calls`、`+0 tris`、`~0.15ms` 片元 ALU | `waterPhysics.snellWindow && totalInternalReflection && multiFreqRipples && waveOctaves>=4 && depthModulatedCaustics` |
| **P0-2** | **#8 远景 3–4 层不同距离剪影 + 逐层雾化**（参考 `web3A/distantMountains.ts`） | **L2 + L3** | 目视 `round-8-cmp.png` 确认的**头号画面短板**：中后景 `TubeGeometry` 拱门呈光滑塑料管感且后方水体空洞。重建为 **4 层错落海底山脊剪影（Near / Mid 雕面石拱与岩角 / Far / Abyssal）+ 外围深海盆地（`createUnderwaterAbyssalBasin`）** 并逐层递进雾化，纵深感一次对齐 REF5/REF6。 | `+2 calls`、`+1.3k tris` | `underwater.distantLayers >= 4 && hasAbyssalBasin === true` + 5 区色相 Δ `<= 25°` |
| **P1-1** | **#5 高度雾**（底床更浓、上方更清，改编 `web3A/fogRig.ts`） | **L3** | 与 4 层远景强耦合：需先锁定近处清澈起雾距（`nearClearDist = 18.5m`，保护前景暖金湿沙不被洗蓝），再在低底床（`y < 5.8m`）叠加海底沉积蓝雾、高水层保持清透，令远景礁基与中景珊瑚自然分层。同时补丁 Three.js 全局 `ShaderChunk.fog_*` 与自定义着色器统一口。 | `+0 calls`、`+0 tris`、`~0.08ms` 片元 ALU | `heightFog.enabled && chunkPatched && seabedDensity > upperDensity && nearClearDist >= 10` |
| **P1-2** | **#6 接触阴影**（角色与道具脚下软阴影，改编 `web3A/contactShadow.ts`） | **L3** | 复用 `web3A/contactShadow.ts` **严格 2 draw call 双批 InstancedMesh**（`RadialContactShadows` 158 枚 + `LinearContactShadows` 12 条崖壁/砂岩台阶/洞口接缝），升级为按 `terrainHeightAt` 法线贴合曲面地形，并给主角脚下加双层动态深海靛蓝软影，彻底消除斜面浮空。 | `2 calls`（总替换原 1 batch，净 `+1 call`）、`+128 tris`、`ao 106 → 170` | `contactShadowCount >= 140 && radialContactCount >= 120 && linearContactCount >= 10 && contactShadowDrawCalls === 2 && heroContactShadow` |
| **P2-1** | **#7 主角 idle/walk 动作评估与最小实现** | **L6** | 经实测 `seer-express.glb` 为单网格静态模型（`0 skins / 0 animations`），§0 又禁止替换或退回占位。采用**零资产膨胀 GPU 顶点分区关节着色器 + 显式 `idle / walk / run` 状态机**，在 `seer-express.glb` 上实现左右腿交替迈步/抬脚、双臂反向摆动、待机呼吸与天线晃动（详见 §9.2 代价对比）。 | `+0 calls`、`+0 tris`、`+0 KB` 包体、`~0.05ms` 顶点 ALU | `heroAnimation.articulatedShader === true`、待机 `state==='idle'`、按键行走时 `state==='walk'|'run' && walkWeight > 0.25` |
| **P2-2** | **#9 LOOK-PROMPTS 6 阶与每轮对照做成仓库强制流程** | **L1–L6 闭环** | 将方法论落地为可执行资产与 CI 门禁，不再靠人记：`docs/templates/LOOK-ROUND-DISPATCH.md`（标准化 6 阶派单模板）+ `scripts/look-round.mjs`（一键同步跑 6 门禁 + 出对照图 + 写 `round-N-metrics.json`）+ `scripts/check-look-workflow.mjs`（CI 强制断言并接入 `verify.sh` 与单测）。 | 构建/CI 耗时 `<0.1s` | `node scripts/check-look-workflow.mjs`（`WORKFLOW CHECK OK`）+ `ocean-star.test.ts` 通过 |

### 9.2 差异点 #7：主角 `idle / walk / run` 动作技术评估、代价与替代方案

对 `public/models/seer-express.glb` 与 `public/models/seer.glb` 做 glTF 二进制结构剖析：
- `seer-express.glb`（`389.5 KB`，Draco 压缩，§0 强制 `heroSource === 'express'`）：仅含 **1 个合并静态节点/网格**（`nodes: ['material']`、`skins: 0`、`animations: []`），无骨骼、无独立肢体子网格。
- `seer.glb`（`289.6 KB`）：含 65 个层级子节点（`head` / `antenna` / `leg_L` / `leg_R` / `foot_L` / `foot_R` / `torso_ring`），但同样 `skins: 0 / animations: []`，且造型为早期程序化风格，不如 `seer-express.glb` 精致。

| 候选方案 | 实现方式 | 研发/资产代价 | 渲染/包体代价 | 视觉效果与风险 | 结论 |
| --- | --- | --- | --- | --- | :---: |
| **方案 A（本轮落地）：顶点分区关节着色器 + 显式状态机** | 在 `src/render/robot.ts` 读取 `seer-express.glb` 原始包围盒，通过 `MeshStandardMaterial.onBeforeCompile` 按归一化 `(ny, nx)` 平滑权重分区驱动左右腿交替迈步与抬脚、双臂反向摆动、躯干呼吸/扭转、头部天线缓动，配 `idle / walk / run` 显式平滑状态机 | **极低（~2 小时，纯前端代码）**，不改 Draco GLB 管线 | **`+0 calls`、`+0 tris`、`+0 KB`**、`~0.05ms` 顶点着色器 | 远/中距第三人称（主角占屏高 20–23%）下步态、呼吸与奔跑前倾清晰自然，无网格撕裂；100% 满足 §0 `heroSource==='express'` | **采用（最小化落地）** |
| **方案 B（替代方案 1）：Blender/Mixamo 重绑真骨骼 + 导出 SkinnedMesh GLB** | 对 `seer-express.glb` 重拓扑、补建人形骨骼、手工刷权重、K 帧 `idle/walk/run` 三个 `AnimationClip` 并重走 Draco/Meshopt 压缩 | **高（1–2 人日美术/绑定）**，AI 生成三角面拓扑易在关节处产生权重拉伸瑕疵 | `+1 SkinnedMesh`、骨骼矩阵上传、GLB 增重约 `+150–300 KB` | 极端特写下膝盖/肘部折弯最真实，适合后续立项角色特写动画阶段 | 留作后续高精升级替代方案 |
| **方案 C（替代方案 2）：改用分部件 `seer.glb` 做层级节点动画** | 切换加载 `seer.glb`，直接旋转 `leg_L/leg_R/head/antenna` 节点 | 低（~0.5 天） | `+15–30 calls`（65 子节点未合并） | 画质退化回旧版程序化机器人外观，且违背 §0 `heroSource==='express'` 契约 | **否决** |

### 9.3 逐项对照迭代记录（Round 9–11，对照 REF5 / REF6）

> 基线对照为 **Round 8**（`calls=77/80`, `tris=1,073,744 / 1,097,746`, `ao=106`, `meanLuma=127.6`, `medSat=0.502 (ratio 1.145)`, 5 区色相 Δ `7.2° / 20.3° / 7.5° / 7.4° / 7.0°`, avg `9.9°`）。

| 轮次 | 对应差异项与阶梯 | 对照产物 | 改动前 → 改动后具体升级 | 实测前后数值（`1280×720` hero / `844×390` 实玩） | 视觉结论与门禁 |
| :---: | --- | --- | --- | --- | :---: |
| **Round 9** | **#4 水的物理感**（L1 + L4） | `shots/round-9-cmp.png` | `waterSurfaceDome` 接入改编自 `web3A/pondWater.ts` 的 4 频方向波法线叠加 + 物理 **Snell 窗（IOR 1.333）与全内反射（TIR）** + 临界角闪烁环；水下 PMREM 同步升级 Snell 反射锥；地形/通用卡通/GLB 着色器接入 `uWaterSurfaceY=16.5` **随水深 Beer-Lambert 焦散衰减与沿光照角投影** | `calls: 77→77`（横屏 `80→80`）；`tris: 1,073,744→1,073,744`；`ao: 106→106`；`meanLuma: 127.6→128.4`；`medSat: 0.502→0.477`（**`satRatio 1.145→1.089`** 显著收敛！）；5 区色相 Δ：`左岩 7.1° / 中珊瑚 20.0° / 右台地 7.4° / 湿沙 7.5° / 水面 8.7°`（均值 `10.1°`） | 上方水面波纹折射与边缘 TIR 对比明显增强，浅层湿沙焦散更清亮、深槽自然衰减；全区 PASS（待继续加深 Snell 边缘青蓝） |
| **Round 10** | **#5 高度雾 + #8 4 层远景剪影**（L2 + L3） | `shots/round-10-cmp.png` | 新增 `fogRig.ts`（改编 `web3A/fogRig.ts` `patchNearClearFogChunk`，底床浓雾 + 高层清透 + 全局 FogExp2 补丁）；重写 `landmarks.ts` 为 **4 层错落海底山脊剪影**（Near 蓝岩 / Mid 雕面石拱与岩角取代塑料管 / Far 雾化山峰 / Abyssal 深海地平山脊 + `createUnderwaterAbyssalBasin`）；加深水面 TIR 对比（`water-surface sat 0.338→0.369`）。*注：首测捕获 `waterDepth` 着色器变量冲突并即时加前缀修复；复测发现 `nearClearDist=12m` 蓝移了沙地远缘（`foreground-sand Δ 41.5°`），进入 Round 11 精调* | `calls: 77→79`（横屏 `80→82`）；`tris: 1,073,744→1,075,016`；`ao: 106→106`；`meanLuma: 128.4→129.0`；`satRatio: 1.089→1.085`；5 区色相 Δ：`左岩 6.7° / 中珊瑚 20.4° / 右台地 7.8° / 湿沙 41.5°(FAIL, 根因 nearClear=12m) / 水面 8.2°` | 背景彻底告别塑料管感，4 层山脊层次大幅逼近 REF5/REF6；定位到高度雾起雾距过近拉偏前景沙地色相 |
| **Round 11**（终版收口） | **#5 高度雾精调 + #6 双批接触阴影 + #7 主角动作 + #8 远景微抬 + #9 制度化**（L2–L6） | `shots/round-11-cmp.png` | ① 高度雾 `nearClearDist` 调至 `18.5m`（`baseY=-0.4..topY=5.8`, `seabedDensity=0.36 > upperDensity=0.06`），前景湿沙回归暖金、远景底床蓝雾层次饱满；② 略抬远景第 3/4 层中段峰脊令拱窗后 4 层剪影全可见；③ 新增 `contactShadow.ts`（改编 `web3A/contactShadow.ts` **2 draw call 双批 InstancedMesh**：`158` 曲面法线贴合径向 AO + `12` 条崖壁/台阶/洞口接缝条形 AO，覆盖小珊瑚与 CC0 贝壳）+ 主角脚下双层动态软接触影；④ `robot.ts` 落地顶点分区关节着色器 + `idle/walk/run` 状态机；⑤ 落地 `LOOK-ROUND-DISPATCH.md` + `scripts/look-round.mjs` + `scripts/check-look-workflow.mjs` 并接入 CI 与单测 | `calls: 79→80`（横屏 `82→84`，预算 `≤400`）；`tris: 1,075,016→1,075,144`（横屏 `1,099,148`，预算 `≤1.5M`）；**`ao: 106→170`**（`158 radial + 12 linear` 仅 `2 calls` + 主角双层软影）；`meanLuma = 127.9`（横屏 `121.13` / 竖屏 `145.16`，REF5 `129.7` / REF6 `132.6`）；`medSat = 0.480`（**`satRatio = 1.093–1.094 <= 1.250`** PASS）；5 区色相 Δ（vs REF6 / vs REF5）：`左岩 6.6° / 0.8°`、`中珊瑚 20.0°`、`右台地 7.1° / 1.7°`、`前景湿沙 12.6° / 16.4°`（`measure-look` 实测 `11.5°`）、`上方水面 8.2° / 13.8°`（**5 区均值 `10.9°`**）；`public/models` `3.56 MB <= 40 MB` | **全量 7 门禁 100% PASS**（`tsc` / `test 30/30` / `build` / `smoke` / `measure-look LOOK OK` / `look-round` / `check-look-workflow WORKFLOW CHECK OK`） |

---

## 10. 真机线上画质 4 项专项修复与自审迭代（Round 12–16）

针对用户手机真机试玩线上版提出的 4 条画质批评（**① 石头/岩块像纯色低模水晶块、② 水面穹顶像贴天空/云贴图、③ 地面地形单调且焦散呈网格裂纹、④ 台阶之间有空隙/缝隙**），以 Round 11 为基线（`calls=80/84`, `tris=1,075,144`, `ao=170`, `density=302/339`, `slope=5.59°`, `luma=127.9`, `satRatio=1.094`, 5 区色相 Δ `6.6° / 20.0° / 7.1° / 12.6° / 8.2°`, avg `10.9°`），按项逐轮重构并用 `REF5 | REF6 | ROUND N` 并排截图 + 横/竖屏实玩图 + 近景/仰望调试视角完成 5 轮同步闭环验证：

### 10.1 逐项技术方案与视觉验证

1. **石头/岩块质感重构（Round 12 + Round 16 精调）**：
   - **多原型几何（禁止重复单一凸包）**：`props.ts` 将 `createBoulderGeometry` 升级为 **6 种独立海底岩石原型**（层状海岸岩板 / 斜裂礁石 / 阶梯岩块 / 海蚀圆砾岩 / 双峰裂岩 / 宽厚岩台，细分 `detail=3`）+ `createPebbleGeometry` 升级为 **4 种碎石/砾石/珊瑚礁屑原型**；每件模型焊接顶点并烘焙真实 **1-ring Laplacian 曲率 + 缝隙 AO + 岩层相位 + 高度** 属性（`aRockInfo`）。
   - **三平面分层岩石着色器（`createStratifiedRockMaterial`）**：接入全部 4 套 Poly Haven CC0 `_arm.webp`（AO / Roughness）贴图，以世界空间三平面投影混合 `coast_land_rocks_01` 与 `mossy_sandstone` 漫反射、双尺度细节法线及倾斜沉积岩层法线；凹陷缝隙与岩层沟槽由曲率 + ARM AO 驱动压暗为深海靛灰，凸起棱边叠加工艺感边缘磨损高光，按实例哈希与岩面微噪驱动同块岩石内的色温、顶面苔藓与粗糙度变化（棱角水磨微光 vs 缝隙哑光）。同时将三平面岩层细节法线、缝隙 AO 与边缘磨损注入全部岩类 Tripo GLB（`rock-pitted-a/b`、`stone-emblem`、`cave-glow`、`plateau-a`、`stairs`）及近/中景山脊（`ridgeNear`/`ridgeMid`）。
2. **水面穹顶彻底重构（Round 13 + Round 16 精调）**：
   - **彻底清除云/天空贴图感**：删除易发灰发白的柔和 FBM 云雾涂抹，改为将视线透视投影至上方波动水面底面，叠加 **6 组非谐波方向液态波列 + 光学透镜汇聚（Jacobian 焦散波纹）**，所有折射光带随波法线实时扭曲流动（零静态图案）。
   - **真 Linear RGB 光学 Snell 窗 + 深海全反射（TIR）压暗**：修正此前 HDR Linear 输出过亮导致的奶白低饱和问题；向上仰望（含新增 `water-lookup` 机位及实玩仰角放开至 `pitch=-0.22`）时清晰呈现中央圆形明亮 **Snell 折射窗** 与波浪击碎的临界角亮环，窗外全内反射区（TIR）大幅压暗为深蓝宝液态镜面，与斜向波面折射亮带及同步流动的体积光束形成强烈水下液态反差；叠加随视角变化的 Beer-Lambert 水柱光学深度吸收渐变。
3. **地面地形高精度与有机流动焦散斑块（Round 14 + Round 16 精调）**：
   - **三尺度真高度场 + 顺水流沙纹**：`src/game/ocean-star.ts` 定义海底主水流向量 `SEABED_CURRENT_DIR = (0.34, 0.94)`，高度场叠加**大起伏**（沙洲与河道护岸）+ **中起伏**（潮汐沙脊与冲刷浅槽）+ **细沙纹**（垂直于水流方向的非对称迎水缓/背水陡沙纹），地形网格提至 `168 × 154`（`51,744 tris`），可走最大坡度 `11.05° <= 12°`；片元着色器叠加解析非对称沙纹法线与 CC0 ARM 粗糙度/AO，波峰受光暖亮、波谷湿润偏深并点缀细贝壳砂粒。
   - **彻底打散网格裂纹焦散**：废弃 `d2 - d1` 多边形 Voronoi 裂纹贴图，重写 512×512 无缝周期域扭曲多波干涉焦散斑块贴图（R 流动有机亮斑 / G 大尺度移动光岛包络 / B 浅水细碎闪烁），通过反向漂移双层采样 + 光岛包络打散成自然流动的斑块，并按 `uWaterSurfaceY - worldY` 做水深聚焦与 Beer-Lambert 强度衰减（浅沙洲暖金清晰、深浅槽柔和偏青）。
   - **碎石/贝壳/小礁块细节散布**：密度从 `302/339` 增至 **`366/403`**（4 型碎石砾石 112 枚、Poly Haven CC0 `lambis_shell.glb` 贝壳 34 枚、8 处低矮过渡小礁块）。
4. **台阶/梯级一体成型无缝衔接（Round 15 + Round 16 精调）**：
   - **一体水密雕刻砂岩台地山体**：以 `buildMonolithicSandstoneTerraceGeometry()`（`landmarks.ts`）彻底取代原先存在明显空气透缝的叠放 `plateau-a.glb` 薄板与脱节 `stairs.glb`；整座 13 级台阶为单一连续水密网格，完整补齐每级**实心垂直踢面（riser）**、**左侧自然收坡护岩**与**右侧深入 `cave-opening` 洞窟岩体的连体山肩**，底部全周深锚至海床以下 `y = -1.65m` 杜绝任何透缝与浮空边；底部 3 级精确对齐可步行 `step-terrace-1/2/3`（`0.42 / 0.78 / 1.14m`）。
   - **同材质与法线无缝过渡**：`mats.sandstoneTerrace` 与 `mats.caveApron` 共享同一套 `createStratifiedRockMaterial` 三平面岩石法线与岩层着色器，通过接缝处平滑顶点色与曲率 AO 将暖奶油砂岩自然过渡至洞窟冷蓝灰岩；同步补齐 `cave-glow.glb` 洞拱下方的实体基座岩台，彻底消除洞口底部透缝。

### 10.2 逐轮对照截图与前后实测数值（Round 12–16，对照 REF5 / REF6）

| 轮次 | 对应修复项与阶梯 | 对照产物 | 改动要点 | 实测前后数值（`1280×720` hero / `844×390` 横屏） | 视觉结论与门禁 |
| :---: | --- | --- | --- | --- | :---: |
| **Round 12** | **(1) 石头/岩块质感**（L4） | `shots/round-12-cmp.png` | 6 种岩石原型 + 4 种碎石原型 + 烘焙 Laplacian 曲率/缝隙 AO + CC0 ARM 加载 + 世界空间三平面分层岩石着色器（覆及岩块/洞台/碎石/近中远山脊/岩类 GLB） | `calls: 80→93`（横屏 `84→97`）；`tris: 1,075,144→1,089,904`；`ao: 170→170`；`luma: 127.9→127.3`；`satRatio: 1.094→1.084`；5 区色相 Δ：`左岩 7.2° / 中珊瑚 18.8° / 右台地 7.8° / 湿沙 5.1° / 水面 8.2°`（**均值 `9.4°`**） | 前景岩块、洞窟岩壁与背景山脊告别低模纯色水晶感，呈现真实岩层、缝隙暗部与边缘磨损高光；全 6 门禁 PASS |
| **Round 13** | **(2) 水面穹顶重构**（L1 + L6） | `shots/round-13-cmp.png` | 重写 `waterSurfaceDome` 为真 Linear RGB 6 波列液态折射底面 + 圆形俯仰 Snell 窗与深蓝宝全反射（TIR）压暗 + 视角水柱吸收渐变 + 同步流动光束；新增 `water-lookup` 仰望校验与自由仰角 | `calls: 93→93`（横屏 `97→97`）；`tris: 1,089,904→1,089,904`；`luma: 127.3→124.8`；`satRatio: 1.084→1.155`；**水面色相 Δ `8.2°→5.8°`**，水面饱和度 `0.369→0.417`；5 区均值 **`9.1°`** | 彻底消除天空/云贴图感，横竖屏与仰望均明确读作“从水下往上看波光液态水面”且 Snell 窗与 TIR 反差鲜明；全 6 门禁 PASS |
| **Round 14** | **(3) 地面地形与流动焦散斑块**（L2 + L4） | `shots/round-14-cmp.png` | 3 尺度高度场（大起伏+中起伏+顺水流 `SEABED_CURRENT_DIR` 细沙纹，`168×154` 网格）；废弃 Voronoi 网格裂纹、重写 512×512 周期域扭曲多波干涉流动斑块焦散 + 水深衰减；加密 4 型碎石/34 枚 CC0 贝壳/小礁块 | `calls: 93→93`；`tris: 1,089,904→1,244,224`；**`ao: 170→188`**；**`density: 302/339 → 366/403`**；`slope: 5.59°→11.05° <= 12°`；`luma: 124.8→122.8`；`satRatio: 1.155→1.149`；5 区色相 Δ：`7.0° / 20.1° / 7.9° / 6.3° / 5.8°`（均值 `9.4°`） | 竖屏与横屏前景湿沙网格裂纹感 100% 消除，呈现顺水流立体沙纹、有机流动焦散斑块与丰富碎石贝壳细节；全 6 门禁 PASS |
| **Round 15** | **(4) 台阶/梯级一体成型无缝重构**（L2 + L4） | `shots/round-15-cmp.png` | 新增 `buildMonolithicSandstoneTerraceGeometry()` 水密一体雕刻砂岩台地（补全实心踢面/双侧护岩/海床深锚/洞窟接缝过渡）+ `mats.sandstoneTerrace` 同三平面岩石法线衔接 + 洞拱底部基座封缝 | `calls: 93→93`；`tris: 1,244,224→1,179,704`（`-64.5k` 更省面！）；`ao: 188`；`luma: 122.8→118.6`；`satRatio: 1.149→1.198`；5 区色相 Δ：`6.9° / 20.1° / 6.6° / 3.4° / 5.9°`（**均值 `8.6°`**） | 近景 `terrace-cave` 与全景核验台阶间及洞口下零透缝、零浮空边，与洞窟岩体无缝融为一体；全 6 门禁 PASS |
| **Round 16**（终版自审定稿） | **4 项综合视觉精调与终审**（L1–L6） | `shots/round-16-cmp.png` | ① 抬升一体砂岩台地至 13 级（`topY=11.55m`）并提亮奶油砂岩反照率对齐 REF5/REF6 剪影；② 消除岩块近景三角阴影折痕（阻尼屏幕空间曲率噪声 + `normalBias=0.115`）；③ 略提浅沙洲有机焦散斑块对比度；④ 收紧仰望 Snell 窗外缘暗环反差 | `calls: 93/97`（预算 `≤400`）；`tris: 1,184,440`（横屏 `1,208,444`，预算 `≤1.5M`）；`ao: 188`（`176R+12L` 仅 `2 calls`）；`density: 366/403`；`slope: 11.05°`；`luma: 119.6`（横屏 `114.87` / 竖屏 `135.26`）；`satRatio: 1.201 <= 1.250` PASS；5 区色相 Δ：`左岩 6.9° / 中珊瑚 20.2° / 右台地 6.8° / 前景湿沙 0.3° / 上方水面 5.7°`（**5 区均值 `8.0°` 历史最优**） | **全量 7 门禁 100% PASS**；逐一核对横屏、竖屏、全景与 3 组近景/仰望视角，4 项真机批评全部达标认可 |

---

## 11. 水下光照专项升级（`os-light` 车道：自水面斜射体积光柱 + Snell 窗/焦散协同 + 水深衰减）

> 改动严格收敛在渲染光照范围：[src/render/ocean-star.ts](../src/render/ocean-star.ts)（灯光/体积光/雾/画质降级）与 [src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts)（光照着色与 GLB 顶面边缘光/水深衰减增强），并与 `os-port` 的三平面岩石细节/曲率 AO、Snell+TIR 水面穹顶、多尺度地形及一体砂岩台阶完整合并保留。

### 11.1 核心实现要点

1. **8 道自水面斜射体积光柱（God Rays，单次 `InstancedMesh` Draw Call）**：
   - 采用开放锥形圆柱（`CylinderGeometry(0.52, 1.35)`）+ 径向法线菲涅尔柔和衰减（`pow(dot(N, V), 1.9)`），任意相机角度均无硬边折痕；总渲染开销从旧版 7 次 draw call 反而**降至 1 次 draw call**（全场景 `74 → 65 calls`）。
   - 顶点着色器按每道光柱独立相位随水面波纹轻微摆动；按近中远分层配置 `depthWeight` 与相机距离衰减，实现**近亮远淡**；开启 `depthTest: true, depthWrite: false` 置于前景 `pitted-cliff`、`orange-coral`、`sandstone-terrace` 之后与远景山脊之前，**被岩体/珊瑚遮挡处自然断开**。
2. **线性空间水面 Snell 窗 / 波光与底床焦散协同**：
   - 修正 `waterSurfaceDome` 线性 HDR 色值，周边水体恢复 REF5/REF6 饱满深海青蓝，顶部中央形成高对比度的动态波纹 Snell 透光亮斑。
   - 通过共享 uniform（`uSunDirWorld`、`uSnellCenterXZ`、`uWaterSurfaceY`）将水面波光与光柱落区投影至底床与朝上岩面，驱动双层滚动 Voronoi 焦散与中央亮区/外缘阴影的明暗节律。
3. **明确自上而下方向感（顶面 > 侧面 > 底面）**：
   - 主直射光自上而下倾斜投射（`(-6.0, 30.0, 9.5)`），半球光底部改为深海青靛（`0x163c6e`），PMREM 环境贴图同步压暗底面、提亮顶部 Snell 窗；3 阶卡通梯度阶跃重标定为 `0.30 / 0.68 / 0.98`，并通过 `enhanceGlbUnderwaterLighting` 为所有 20 件 GLB 岩体/珊瑚与程序化材质统一叠加**顶面亮边/边缘光 + 底面深蓝压暗**。
4. **物理水深衰减与移动端三档降级**：
   - 按 `uwDepth = (uWaterSurfaceY - worldPos.y) / uWaterSurfaceY` 叠加 Beer-Lambert 垂直亮度衰减与深水青化吸收（越深越暗越青，高处岩脊与珊瑚冠明亮、深处底床与阴影过渡更深更青）。
   - `applyQualityTier` 支持三档平滑降级：`high`（8 道光柱 + 4 阶 FBM 水面 + 双层焦散 + 1024 软阴影）、`medium`（7 道光柱 + 2 阶水面 + 512 阴影）、`low`（6 道光柱 + 解析波纹水面 + 单采样焦散 + 关闭实时 ShadowMap 保留 61 枚接触 AO）。

### 11.2 REF5 / REF6 并排对照图

![REF5 | REF6 | OS-LIGHT 水下光照三栏并排对照](./reference/oceanstar/shots/ocean-star-light-cmp.png)

- 并排对照产物：`docs/reference/oceanstar/shots/ocean-star-light-cmp.png`（左 `REF5` ｜ 中 `REF6` ｜ 右 `OS-LIGHT`，`2880×540` 等比 16:9）
- 单图高清截图：`docs/reference/oceanstar/shots/ocean-star-light-hero.png`（`1280×720`）

### 11.3 自动化机器判据实测（`node scripts/verify-underwater-light.mjs`）

| 判据维度 | 目标要求 | 实测结果 | 结论 |
| --- | --- | --- | :---: |
| **自上而下亮度单调递减**（5 段垂直分带，去极值均值允许局部焦散高光） | `Band0 > Band1 > Band2 > Band3 > Band4`，总落差 `>= 25` | `trimmedMean`: `173.78 > 156.20 > 114.89 > 112.48 > 97.00`（落差 `76.78`）；`median`: `171.65 > 155.27 > 112.22 > 105.25 > 90.19` | **PASS** |
| **底床非均匀焦散对比** | 底床区域亮度标准差 `>= 14`（禁止均匀一片亮） | `seabed luma std = 41.23` | **PASS** |
| **可见光柱数量（像素检出）** | 截图中像素峰值检出 `>= 6` 道 | 原始像素高通检出 **9** 峰；光柱差分检出 **8** 峰（对应 8 道实体光柱） | **PASS** |
| **光柱近亮远淡 / 遮挡断开 / 波纹摆动** | 近处光柱峰均值 > 远处；前景橙珊瑚像素几乎无穿透；帧间温和摆动 | `nearAvg 32.90 > farAvg 22.99`；橙珊瑚穿透 `3.10` vs 光柱峰 `36.35`（遮挡率 >91%）；`T1→T2` 帧差 `9.92` | **PASS** |
| **顶面 > 侧面 > 底面亮度**（真实岩体与珊瑚可见像素按世界法线分类） | `top > side + 8` 且 `side > bot + 8` | `top = 142.90 (n=515) > side = 129.54 (n=1031) > bot = 105.98 (n=483)` | **PASS** |
| **移动端降级档与渲染预算** | `high / medium / low` 降级正常，`calls <= 320, tris <= 700k` | `high(8 rays, 65 calls, 458,052 tris)` / `medium(7 rays)` / `low(6 rays, shadow=false)` | **PASS** |
| **REF5 / REF6 色彩门禁** | `satRatio <= 1.25`，5 区色相 Δ 均 `<= 25°` | `satRatio = 1.129`，5 区平均 Δ `13.0°`（水面 `3.1°` / 湿沙 `14.0°` / 左岩 `14.7°` / 右台地 `14.9°` / 中珊瑚 `18.5°`） | **PASS** |

---

## 12. 主角行走 / Idle 动画平滑化修复记录（`os-anim`）

针对线上手机真机反馈的 **“人物行走不能是抽搐抖动”** 问题，严格限定改动范围为 [src/render/robot.ts](../src/render/robot.ts) 与 [src/render/ocean-star.ts](../src/render/ocean-star.ts) 中的主角更新与第三人称镜头跟随逻辑（与 `os-port` 的多尺度地形/三平面岩石/Snell+TIR 水面/一体台阶及 `os-light` 的 8 道体积光柱完整合并保留），并把 6s 连续行走防抖断言纳入 [e2e/smoke.mjs](../e2e/smoke.mjs)。

### 12.1 根因定位

1. **相位频率混叠（抽搐主因）**：原 `OceanStarWalker` 以 `walkSpeed = 4.8 m/s` 累加 `walkPhase += moved * 2.6`，`robot.ts` 再套用 `a = (phase / 0.55) * π`，导致角频率高达 `71.3 rad/s`（60fps 下 `1.19 rad/帧`，30fps 手机端 `2.38 rad/帧`，触发奈奎斯特混叠与左右倾角逐帧正负翻转）；叠加 `Math.abs(Math.sin(a))` 的 `C⁰` 尖点，产生 22–35 Hz 高频上下抽动。
2. **二值起停与零阻尼 snapping**：原实现起停瞬间速度由 `0 → 4.8 m/s` 跳变，`gait` 与 `idleK` 单帧切换，`robotView.group.position/rotation` 与第三人称 `camera.position/lookAt` 每帧硬拷贝无阻尼，180° 急转首帧转向可达 `36°/帧`（30fps 达 `72°/帧`）。

### 12.2 修复方案

- **连续速度驱动步频与摆幅**（`src/render/robot.ts`）：移除 `(phase / 0.55) * π` 放大换算，改为由指数阻尼后的 `smoothSpeed` 连续驱动 `gait`、`run`（`smoothstep` 连续过渡，非二值切换）与角频率 `strideOmega`，单调积分 `stridePhase`（单帧增量硬上限 `0.32 rad ≤ 0.35 rad`），跨步/起停零相位跳变，起停过渡 `≤ 0.2 s`。
- **缓动上下起伏与错相四肢摆动**（`src/render/robot.ts`）：垂直起伏改用 `C^∞` 缓动波 `smoothstep(0.5 - 0.5·cos(2φ))` 并加独立阻尼；针对 `seer-express.glb` 单网格通过 `uHeroToRig / uHeroFromRig` 归一化空间在 `onBeforeCompile` 注入柔和的左右脚/左右臂顶点击摆变形，四肢采用反相 + 错相滞后（`0.24 rad`）与差异化时间常数（腿 `42/46 ms`、臂 `58/62 ms`），避免四肢同帧突变。
- **主角位移/转向阻尼与临界阻尼镜头跟随**（`src/render/ocean-star.ts`）：输入向量与奔跑权重做 `τ = 48–65 ms` 平滑并匹配 1 m 赛尔体型的步行速度（`2.15 m/s`）；主角视觉位移 XZ/Y 分别阻尼平滑，朝向采用指数阻尼 + `7.2°/帧` 速率限幅（急转与起停均 `≤ 8°/帧` 且 `≤ 0.2 s` 过渡）；第三人称相机位置、观察目标与视角拖拽全部改为二阶临界阻尼弹簧 `smoothDampScalar`（无超调、无速度尖峰）。

### 12.3 修复前后 6s 连续行走量化对比与 12 帧序列自查

- **12 帧连续行走截图序列对照**（33 ms/帧，模拟 30fps 手机端真实步态）：
  - 修复前 12 帧：[docs/reference/oceanstar/shots/walk-seq-before-12f.png](./reference/oceanstar/shots/walk-seq-before-12f.png) — 逐帧滚转角在 `-2.8° → +2.4° → -0.7° → -1.4° → +2.8° → -2.5°` 剧烈翻转，高度在 `3.9 cm ↔ 1.0 cm` 跳变，肉眼呈明显抽搐。
  - 修复后 12 帧：[docs/reference/oceanstar/shots/walk-seq-after-12f.png](./reference/oceanstar/shots/walk-seq-after-12f.png) — 连续 12 帧高度平滑过渡 `2.3 → 2.3 → 2.3 → 1.9 → 1.3 → 0.7 → 0.3 → 0.1 → 0.1 → 0.2 → 0.6 → 1.2 cm`，滚转平滑摆动 `+1.9° → +2.0° → … → 0.0° → -1.3°`，双脚交替迈步自然无撕裂。
  - 上下并排对照总览：[docs/reference/oceanstar/shots/walk-seq-before-after-cmp.png](./reference/oceanstar/shots/walk-seq-before-after-cmp.png)

| 指标（6s / 360 帧 @ 60fps 连续行走采样） | 修复前（BEFORE） | 修复后（AFTER） | 门禁阈值（`e2e/smoke.mjs`） | 结论 |
| --- | ---: | ---: | :---: | :---: |
| 相邻帧最大位移 `maxDisp` | `10.66 cm` | **`3.58 cm`** | `≤ 4.00 cm` | **PASS**（-66.4%） |
| 相邻帧最大朝向变化 `maxHead`（含 90°/180° 急转） | `36.00°`（180° 急转） | **`7.17°`** | `≤ 8.00°/帧` | **PASS**（-80.1%） |
| 相邻帧动画相位差 `maxΔφ` | `1.188 rad` | **`0.115 rad`** | `≤ 0.350 rad` | **PASS**（-90.3%） |
| 垂直起伏单帧最大变化 `bobΔ` | `37.11 mm` | **`3.29 mm`** | `≤ 8.00 mm` | **PASS**（-91.1%） |
| 四肢摆动单帧最大变化 `limbΔ` | 无缓动/突变 | **`0.095`** | `≤ 0.180` | **PASS** |
| 镜头速度尖峰比 `maxCamSpeed / meanCamSpeed` | `1.32×`（无阻尼硬跟） | **`1.09×`** | `≤ 3.00×` | **PASS** |
| 半速摇杆连续性 & 起停过渡 `≤ 0.2 s` | 二值跳变 | 连续响应 + `≤ 0.20 s` 平滑起停 | 自动化断言 | **PASS** |

---

## 13. 奔跑实效与物理跳跃专项升级（`os-move`）

针对用户实玩反馈 **“就是目前奔跑没有效果 加个跳跃按钮”**，在 `os-move` 分支完整落地两项交互与手感升级，并将全部速度、过渡、弹道高度、滞空、落地精度、防二段跳与竖屏 HUD 尺寸/防重叠断言写入单测（[src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)）及端到端门禁（[e2e/smoke.mjs](../e2e/smoke.mjs)）。

### 13.1 奔跑系统修复与多感官联动

- **根因修复**：① 原触屏输入中 `stickLen > 0.92` 自动置 `controls.run = true`，导致移动端推满摇杆后按住右下「奔跑」按钮无增量变化；② 原 `OceanStarController` 仅以 `3.55 / 2.15 ≈ 1.65×` 且经 `walkSpeed` 上限钳制驱动，缺少步幅、镜头 FOV、脚底粒子与 HUD 状态联动。
- **核心改动**：
  - **真速度提升与平滑回落**（[src/game/ocean-star.ts](../src/game/ocean-star.ts) `OceanStarWalker`、[src/input/controls.ts](../src/input/controls.ts)）：`controls.run` 严格由 `Shift` 或右下 `#osSprintBtn` 触发；`sprintBlend` 指数平滑上升（`τ = 60 ms`）至 **`1.90×`**（实玩 `2.15 → 4.085 m/s`，纯逻辑 `4.80 → 9.12 m/s`），松开后无突变平滑回落（`τ = 65 ms`，**`0.3 s` 内回落至行走速度 ±5% 内**）。
  - **步频/摆幅与姿态联动**（[src/render/robot.ts](../src/render/robot.ts)）：奔跑时步频角速度 `strideOmega` 提升至 `1.70×`（`6.93 → 11.76 rad/s`）、腿/臂摆幅分别放大 `+44% / +48%`、躯干动态前倾（`2.8° → 10.4°`）。
  - **镜头 FOV 轻微推近与跟随加速**（[src/render/ocean-star.ts](../src/render/ocean-star.ts)）：奔跑时横屏 FOV 平滑推近 `39.0° → 35.6°`（竖屏 `54.0° → 50.0°`）、跟随距离微收 `5.5%`、XZ/LookAt 临界阻尼弹簧响应提速 `36% / 30%`，松开 `0.3 s` 内平滑复原。
  - **脚下沙尘与气泡尾迹 + HUD 状态反馈**（[src/render/ocean-star.ts](../src/render/ocean-star.ts)、[src/ui/ocean-star/OceanStarHud.ts](../src/ui/ocean-star/OceanStarHud.ts)）：新增 2 组轻量对象池 `InstancedMesh`（闲置 `count = 0` 零开销），奔跑时在左右脚后交替扬起暖金沙尘与菲涅尔水下气泡尾迹；HUD 同步点亮 `#osSprintBtn` 激活光环并在左上展示白玻璃态胶囊 `#osMoveStatus`（`奔跑中 · 1.9×`）。

### 13.2 物理跳跃与竖屏玻璃拟态跳跃按钮

- **真实弹道物理**（[src/game/ocean-star.ts](../src/game/ocean-star.ts)）：配置 `gravity = 20.0 m/s²`、`jumpVelocity = 7.0 m/s`，采用中点法精确积分，支持 `Space` 键与移动端右下 `#osJumpBtn` 触发：
  - 跳跃最高点高度 **`1.225 m`**（目标 `0.9–1.6 m`）
  - 总滞空时间 **`0.70 s`**（目标 `0.5–0.9 s`）
  - 落地判定精确贴合海床/台阶支持面 `supportHeightAt(x, z)`，落地 `y` 误差 **`0.00 cm`**（目标 `±2 cm`）
  - **空中严格禁止二段跳**：未接地（`!grounded`）期间再次按下空格或跳跃键不触发起跳、不改变上升速度
- **跳跃姿态、地面投影影与落地缓冲尘土**（[src/render/robot.ts](../src/render/robot.ts)、[src/render/ocean-star.ts](../src/render/ocean-star.ts)、[src/audio/sfx.ts](../src/audio/sfx.ts)）：
  - 起跳拉伸与收腿姿态、水下接触影随 `airHeight` 始终贴合海床地面而非悬空跟随；
  - 落地触发 `0.24 s` 下蹲挤压缓冲（`scaleY` 最低 `0.85`、脚底贴地不穿模）与 12 团环形沙尘 + 7 粒上升气泡爆散，配程序化起跳/落地 WebAudio 音效。
- **移动端右下跳跃按钮**（[src/ui/ocean-star/TouchPad.ts](../src/ui/ocean-star/TouchPad.ts)、[src/ui/ocean-star/styles.css](../src/ui/ocean-star/styles.css)）：
  - 与「奔跑」并列置于 `.os-bottom-actions` 右下操作组，采用与现有 HUD 一致的纯白半透明玻璃拟态（`.os-glass` + 单色线框 SVG 图标）；
  - 竖屏 `390×844` 实测尺寸：`#osSprintBtn = 60×60 px`、`#osJumpBtn = 64×64 px`（均 `≥ 48 px`），与 `#osResetBtn`、`#osMuteBtn`、`#osZoneBanner`、`#osControlsHint` 全部零遮挡、零滚动。

### 13.3 竖屏 `390×844` 四态自检截图（站立 / 奔跑 / 跳跃中 / 落地）

![竖屏 390x844 四态总览：站立 / 奔跑 / 跳跃中 / 落地缓冲](./reference/oceanstar/shots/os-move-portrait-4states.png)

| 状态 | 竖屏 `390×844` 实拍截图 | 实测遥测与视觉核验 |
| :---: | :---: | --- |
| **1. 站立（Stand）** | ![站立 390x844](./reference/oceanstar/shots/os-move-stand-390x844.png) | `speed = 0.00 m/s`、`FOV = 54.0°`、`y = 0.113 m`；右下「奔跑 (60×60)」「跳跃 (64×64)」玻璃拟态并列无遮挡，左下提示完整无截断 |
| **2. 奔跑（Sprint 1.9×）** | ![奔跑 390x844](./reference/oceanstar/shots/os-move-sprint-390x844.png) | `speed = 4.08 m/s`（**`1.90×`**）、`FOV = 50.0°`（推近 `-4.0°`）、`anim = run`；脚后扬起 `11` 团沙尘 + `14` 粒菲涅尔气泡尾迹，左上 `#osMoveStatus` 显示 `奔跑中 · 1.9×`，奔跑键亮环激活 |
| **3. 跳跃中（Jump +1.22m）** | ![跳跃中 390x844](./reference/oceanstar/shots/os-move-jump-390x844.png) | 离地高度 **`+1.222 m`**（`airTime = 0.333 s`，近最高点）、接触影稳固投影在海床沙地、起跳气泡在下方上浮，左上胶囊显示 `跳跃中`，跳跃键置 `.is-airborne` |
| **4. 落地缓冲（Land + Dust）** | ![落地缓冲 390x844](./reference/oceanstar/shots/os-move-land-390x844.png) | 完整滞空 **`0.70–0.72 s`**、峰值 **`1.225 m`**、落地 `y` 误差 **`0.00 cm`**；触发下蹲缓冲（`crouch = 0.76`, `scaleY = 0.878`）与脚周 `12` 团沙尘 + `7` 粒气泡环形爆散 |

### 13.4 自动化断言与门禁实测汇总

| 断言项 | 目标门禁 | 实测结果（单测 + `e2e/smoke.mjs`） | 结论 |
| --- | --- | --- | :---: |
| 奔跑速度倍率 | `≥ 1.8×` 行走速度 | **`1.90×`**（实玩 `2.15 → 4.085 m/s`，单测 `4.80 → 9.12 m/s`） | **PASS** |
| 松开奔跑平滑回落 | `≤ 0.3 s` 内回落、无单帧突变 | `0.30 s` 回落至行走速度 `+1%` 以内，FOV `35.6° → 38.8°` 同步复原 | **PASS** |
| 跳跃最高点高度 | `0.9 – 1.6 m` | **`1.225 m`**（Walker 与渲染模型双断言） | **PASS** |
| 跳跃滞空时长 | `0.5 – 0.9 s` | **`0.70 s`** | **PASS** |
| 落地 `y` 回归精度 | 地面 `±2 cm` | **`0.00 cm`**（Walker 与 Hero 网格均贴地） | **PASS** |
| 空中禁止二段跳 | 上升/下落阶段二次按跳均无效 | `jumpCount` 保持 `1`、`vy` 无向上突变 | **PASS** |
| 落地缓冲与尘土 | 下蹲缓冲 + 沙尘/气泡反馈 | `scaleY = 0.85`、`crouch = 0.76`、落地尘土+气泡爆散 | **PASS** |
| 竖屏 HUD 跳跃按钮 | 存在、`≥ 48 px`、玻璃拟态、不遮挡 | `#osJumpBtn 64×64 px` + `#osSprintBtn 60×60 px`（`.os-glass`），全按钮/横幅/提示零重叠 | **PASS** |

---

## 14. 真实透明海底气泡系统专项升级（A29，`os-bubble` 车道）

针对用户反馈 **「目前这些气泡还不够透明真实」**（A29），改动严格收敛于气泡系统本身：[src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts)（气泡菲涅尔折射/反射材质、冒出点涟漪与沙尘材质）与 [src/render/ocean-star.ts](../src/render/ocean-star.ts)（多档尺寸气泡串、错相上升与摆动、形变、礁缝/沙面冒出点扰动及离屏 GPU 像素探针），零改动相机、地形与 UI。

### 14.1 根因定位与重构方案

1. **消除“白色实心圆点”与低模多边形棱角**：
   - 旧版使用 `SphereGeometry(1, 10, 8)`（肉眼可见十边形折线）与 `THREE.AdditiveBlending`（底噪 alpha `0.16` + 宽漫射高光 `pow 10`），在青蓝水体背景上叠加出浑浊发白的实心圆斑。
   - 升级为平滑 `SphereGeometry(1, 18, 14)` + **`THREE.NormalBlending` 真透明菲涅尔着色器**：中心直视 `ndv → 1` 处极清透（实测中心均值 `alpha = 0.0449`），随视角掠射（`pow(1 - ndv, 2.05 / 3.60)`）在边缘形成明亮通透的液膜弯月环，实测整颗气泡离屏 GPU 像素 `alpha` 中位 **`0.1882 ≤ 0.45`**、边缘亮度 **`0.1172 > 中心 0.0091`**（约 `12.9×`）。
2. **镜面高光点 + 水下微弱反射/折射感**：
   - 叠加主光方向锐利针尖镜面高光（`pow 130 + pow 48`，实测峰值亮度 `0.9216`，仅占气泡面积 `1.86%`，杜绝整片发白）与对侧底床焦散反光微点。
   - 计算水→气折射 `refract(-V, N, 0.75)` 与环境反射 `reflect(-V, N)`：上半球反射动态 Snell 水面波光、下半球映射深蓝海床与内缘微弱暗蓝折射带（确保在浅青高亮水面背景下依然立体通透），边缘附带极克制的薄膜色散微光。
3. **非完美球形变 + 错相上升左右摆动**：
   - 按水动力浮力压扁为略扁椭球（大泡压扁更明显 `oblateY = 0.76..0.83`，小泡 `0.91..0.96`），叠加保体积毛细呼吸摆动、随水平速度微倾以及顶点着色器解析法线毛细微扰（`evalBubbleDisp`）。
   - 每颗气泡赋予独立上升相位（相邻气泡最小上升相位差 `0.0455`）、黄金角错开的水平双频螺旋/Z 字摆动相位（相邻最小摆动相位差 `1.904 rad`）及按体积分级的浮力上升速度。
4. **三档不均尺寸分布 + 礁缝/沙面成串冒出与涟漪/沙尘扰动**：
   - 严格三档非重叠半径，**小泡多、大泡少**：小泡 `76` 颗（`0.042–0.068 m`）> 中泡 `33` 颗（`0.090–0.130 m`）> 大泡 `13` 颗（`0.162–0.210 m`），总计 `122` 颗分布于 `10` 处礁缝/沙面冒出点（含 3 处横竖屏均清晰可见的中近景沙面/珊瑚缝冒出点）。
   - 每处冒出点贴合 `terrainHeightAt` 地形法线布置 **2 层错相同心扩散水纹涟漪**（`underwater-bubble-ripples`，`20` 枚，1 draw call）与 **5 团柔和上升消散的微细沙尘/淤泥扰动**（`underwater-bubble-sand-puffs`，`50` 枚，1 draw call）；整套气泡系统净增仅 `+2 draw calls`（`91 → 93`，远低于 `≤ 400` 预算）。

### 14.2 竖屏 `390×844` 与横屏 `844×390` 前后对比截图

#### 横屏 `844×390` 前后对比（上：BEFORE ｜ 下：AFTER）

![横屏 844x390 气泡改造前后对比](./reference/oceanstar/shots/bubble-cmp-landscape-844x390.png)

- 单图存档：[BEFORE 横屏](./reference/oceanstar/shots/bubble-before-landscape-844x390.png) ｜ [AFTER 横屏](./reference/oceanstar/shots/bubble-after-landscape-844x390.png)

#### 竖屏 `390×844` 前后对比（左：BEFORE ｜ 右：AFTER）

![竖屏 390x844 气泡改造前后对比](./reference/oceanstar/shots/bubble-cmp-portrait-390x844.png)

- 单图存档：[BEFORE 竖屏](./reference/oceanstar/shots/bubble-before-portrait-390x844.png) ｜ [AFTER 竖屏](./reference/oceanstar/shots/bubble-after-portrait-390x844.png)

### 14.3 自动化断言与实测数据（`e2e/smoke.mjs` + `src/game/ocean-star.test.ts`）

| 判据维度 | 门禁要求（A29） | 实测结果（真实 WebGL 离屏像素读回 + 运行时统计） | 结论 |
| --- | --- | --- | :---: |
| **气泡 alpha 中位** | `≤ 0.45` | **`0.1882`**（中心均值 `0.0449`，边缘均值 `0.34+`） | **PASS** |
| **边缘亮度 > 中心亮度** | `rimLuma > centerLuma` 且无实心白点 | 边缘 **`0.1172`** > 中心 **`0.0091`**（`12.9×`）；高光峰值 `0.9216` 仅占 `1.86%` 面积 | **PASS** |
| **尺寸档位与小多大少** | 档位 `≥ 3` 且 小 > 中 > 大 | **`3` 档**：小 `76` > 中 `33` > 大 `13`（`0.042–0.210 m`） | **PASS** |
| **相邻气泡上升/摆动相位不同** | 相邻相位均不同步 | 最小上升相位差 **`0.0455`**、最小摆动相位差 **`1.904 rad`** | **PASS** |
| **冒出点涟漪 / 沙尘扰动** | 礁缝/沙面冒出点带微涟漪与沙尘 | `10` 冒出点 + **`20`** 枚地形贴合涟漪 + **`50`** 团沙尘微粒 | **PASS** |
| **渲染预算与色彩门禁** | `calls ≤ 400`、`tris ≤ 1.5M`、`satRatio ≤ 1.25`、5 区色相 Δ `≤ 25°` | `calls = 93`、`tris = 1,255,234`、`satRatio = 1.099`、5 区色相全绿（`LOOK OK`） | **PASS** |

---

## 15. 第三人称相机两遍独立审核与修复记录（`os-cam`）

针对用户反馈的 **「目前相机镜头有 bug」「镜头的事情多审核两遍就明白」**，对海洋星第三人称跟随相机、预设机位/`camOverride`、`src/main.ts` 视口 resize/DPR 接线及场景碰撞体进行了**两遍独立审核与真机式逐帧实测**（Playwright 竖屏 `390×844` + 横屏 `844×390` 各 20 s 连续走图、登砂岩台阶、拖拽环绕、遮挡与模式/横竖屏切换，逐帧采样 ~1,260 帧/视口），并将 6 项硬断言写入 [src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)、[e2e/smoke.mjs](../e2e/smoke.mjs) 与 [e2e/camera-audit.mjs](../e2e/camera-audit.mjs)。

### 15.1 第一遍独立审核：通读接线 + 20 s 真机基线采样与修复

- **静态通读（`src/render/ocean-star.ts` + `src/main.ts` + `src/game/ocean-star.ts`）与修复前 20 s 逐帧基线（`e2e/shots/camera-audit-before.json`，共 13 项 FAIL）发现 6 类核心缺陷**：
  1. **① 严重穿模（无岩体/道具/台阶防穿）**：原实现仅对目标点做 `terrainHeightAt(x, z) + 0.65`，完全无视 `world.colliders`、`world.steps`、珊瑚道具与阻尼后的实际相机位置。基线 20 s 走图中，竖屏 **249 帧穿模**（最小距离 `-0.429 m`，钻入 `pink-coral-1` 与围岩），横屏 **398 帧穿模**（最小距离 `-0.149 m`，钻入 `col-cyl-25`）；贴近气孔青岩转镜头时相机直接钻进岩体内部 **`-1.717 m`**（透视看到破碎背面三角面）；甚至 `?scene=ocean-star` 出生往前走 0.9 s 就会擦进南侧围岩（仅 `0.203 m < 0.35 m`）。
  2. **③ 零遮挡避让（主角 100% 消失）**：主角与相机之间无视线扫描。走到 `blob-coral`（绿色圆顶珊瑚）或 `emblem-slab`（叶纹石碑）后方时，相机停留在 `8.12 m` 处纹丝不动，实测画布可见主角像素为 **`0 / 4541 (0.0%)`**，完全被挡死。
  3. **②/④ 笛卡尔独立阻尼导致的甩尾、角度折线与停步收敛偏慢**：原实现直接对笛卡尔 `(camCurPos.x, camCurPos.z)` 阻尼，`CAM_POS_Y_SMOOTH = 0.17 s` 在登台阶停步 `0.40 s` 后仍有 **`0.394 m/s`** 残余速度；且 `pitch = 0.02` 处存在 `Math.max(0, 0.02 - pitch) * 32` 的 `C⁰` 折线尖点。
  4. **⑤ 模式切换锁死 `camOverride`**：`setCamera()` 写入 `this.camOverride` 但未同步 `this.cameraMode`，导致 `cameraMode` 仍为 `'free-play'`；按 `C` 调用 `toggleCameraMode()` 反而切进 `'ref1-replica'` 锁死无法恢复跟随（实测 `camMovedAfterCustom = 0.000 m`）；退出 `camOverride` 也未清零残留弹簧速度，且 override 期间拖拽仍静默污染 `camState.yaw/pitch`。
  5. **⑥ 横竖屏切换单帧跳变与 `main.ts` resize/DPR 接线疏漏**：横屏 (`39°`, `8.15 m`) ↔ 竖屏 (`54°`, `5.6 m`) 切换时单帧 `FOV` 硬跳 **`15.00°`**；`src/main.ts` 的 `resize()` 仅监听 `window.innerWidth/Height`，未读取实际画布盒 `clientWidth/Height`、未接 `visualViewport`/`ResizeObserver` 及 `orientationchange` 延迟帧校验，首帧竖屏也以横屏 FOV `39°` 初始化。
- **第一遍修复**：
  - 在 `src/game/ocean-star.ts` 新增纯数学无 Three.js 的 3D 障碍体积抽取与求解器（`buildCameraObstacles`、`evaluateCameraClearance`、`sweepCameraRayObstacles`、`enforceCameraClearance`、`solveCameraArmOcclusion`），统一覆盖地形 9 点盘、台阶、全部 `world.colliders` 与显著道具。
  - 在 `src/render/ocean-star.ts` 将相机重构为**枢轴临界阻尼 + 极坐标弹簧臂 + 二次 Landmark GLB 射线遮挡**架构：枢轴 XZ/Y、最短弧角 `smoothDampAngle`、臂长、抬升量与 FOV 各自临界阻尼；低矮障碍优先抬升越过、高大遮挡自动前移收近并动态将落点收敛到主角胸口；修复 `setCamera`/`toggleCameraMode`/`setCameraMode`/`clearCamera` 状态机彻底消除 override 锁死。
  - 在 `src/main.ts` 补全基于实际画布尺寸的 `readViewportSize()`、首帧按方向初始化 FOV、`visualViewport` + `ResizeObserver` + `orientationchange` 双帧重算与逐帧 DPR/尺寸守护，并暴露 `window.__seer.camera`。

### 15.2 第二遍独立审核：复核第一遍修复、揪出二阶隐患与收口结论

对第一遍修复重新执行 20 s 竖屏/横屏逐帧实测与截图目检后，独立复核暴露出 **4 项隐蔽的二阶问题**，逐一彻底根治：

1. **二阶问题 1（围岩碰撞体 `+1.5 m` 虚拟加高导致出生构图误收近）**：`buildOceanStarWorld()` 为防止玩家翻越低矮南侧围岩，在 `perimeter-rock-11`（视觉高仅 `0.44 m`）上叠了 `+1.5 m` 空气屋顶（`maxY = 2.22 m`），第一遍遮挡射线因此把出生镜头从 `8.15 m` 误拉近至 `2.46 m`（主角占高飙升至 `70.5%`、破坏 REF1 全景构图）。**修复**：将 `perimeterRocks`/`accentRocks` 的碰撞顶高收紧为贴合真实岩石体积的 `Math.max(y + r.sy * 1.15, y + 0.72)`（仍 `> maxStepHeight 0.45 m`，泛洪围合 `escapedEnclosureCount === 0` 100% 不变），出生横屏 `heroH = 22.4%`、竖屏 `22.8%` 完美复原。
2. **二阶问题 2（单帧硬拉回与二元抬升切换引发 `maxDeltaY = 0.99 m` 突跳）**：第一遍在 `occluded` 分支做了单帧 `camArmDistSmooth = desiredArmDist` 硬截断，且 `enforceCameraClearance` 存在 `canLiftOver` 二元翻折，导致贴近岩体边缘时出现 `0.99–1.12 m/帧` 的垂直跳变与 `20.8°/帧` 视角突变。**修复**：移除单帧硬拉回，改用精确 `C¹` 连续 3D SDF 法线（含柱体/盒体顶缘圆角斜向法线）推离，并给 `smoothDampScalar` 增加标准 `maxSpeed` 速度限幅。
3. **二阶问题 3（紧贴垂直峭壁时 GLB 突出岩翼二次遮挡）**：当主角紧贴 `pitted-cliff` 仅 `0.5 m` 且镜头正对岩壁时，纯后退会把相机挤到主角头顶，而仅按距离侧移可能滑到突出蓝岩翼背后。**修复**：对 `< 2.0 m` 贴壁工况新增 5 方向切向/斜前候选点，联合 `raycastLandmarkOcclusion` + 净空距离评分，并用独立临界阻尼向量 `camSidestep` 平滑滑移到开阔侧（实测 `into-pitted-cliff` 净空 `+1.241 m`、主角可见 `100%`）。
4. **二阶问题 4（登台阶时水平拉近耦合 `effEyeHeight` 产生 `0.136 m/帧` 垂直抖动）**：第一遍直接由 `armDist` 代数映射 `effEyeHeight`，水平快速收近时会带动垂直速度飙升。**修复**：为 `camEyeHeightSmooth` 建立独立临界阻尼垂直弹簧（限速 `1.15 m/s`），与水平臂长 `18/16 m/s` 快速收敛彻底解耦——登台阶垂直变化降至 **`0.024 m/帧`**，同时停步 `0.40 s` 误差收敛至 **`0.0114 m`**（速度 `0.158 m/s`）。

**第二遍独立审核结论**：全量 6 项硬指标在真机式 20 s 竖屏、20 s 横屏、4 组重度遮挡、砂岩台阶攀爬、180° 环绕、俯仰全行程、多模式/override 切换与横竖屏动态切换下 **28 / 28 项 100% PASS（0 失败）**，未见残留穿模、突跳、遮挡丢失或 override 锁死风险。

### 15.3 修复前后视觉对比与逐帧量化数据

![第三人称相机修复前后 2×2 实机对比（上：绿圆顶珊瑚遮挡避让；下：贴气孔青岩防穿模）](./reference/oceanstar/shots/cam-before-after-cmp.png)

- 并排对比总览：[docs/reference/oceanstar/shots/cam-before-after-cmp.png](./reference/oceanstar/shots/cam-before-after-cmp.png)
- 横竖屏出生与登台实机截图：[cam-after-landscape-spawn.png](./reference/oceanstar/shots/cam-after-landscape-spawn.png) · [cam-after-portrait-spawn.png](./reference/oceanstar/shots/cam-after-portrait-spawn.png) · [cam-after-landscape-terrace.png](./reference/oceanstar/shots/cam-after-landscape-terrace.png) · [cam-after-portrait-terrace.png](./reference/oceanstar/shots/cam-after-portrait-terrace.png)

| 审核维度与实测项目 | 修复前（BEFORE 基线） | 修复后（AFTER 二审定稿） | 断言阈值（可机跑门禁） | 结论 |
| --- | ---: | ---: | :---: | :---: |
| **① 竖屏 20 s 走图最小净空 / 穿模帧数**（`1,262` 帧） | `-0.429 m` / **`249 帧穿模`** | **`+0.422 m`** / **`0 帧穿模`** | `≥ 0.35 m` 且 `0` 穿模 | **PASS** |
| **① 横屏 20 s 走图最小净空 / 穿模帧数**（`1,260` 帧） | `-0.149 m` / **`398 帧穿模`** | **`+0.430 m`** / **`0 帧穿模`** | `≥ 0.35 m` 且 `0` 穿模 | **PASS** |
| **① 贴气孔青岩转镜头净空**（`into-pitted-cliff`） | **`-1.717 m`**（钻入岩体看背面） | **`+1.241 m`**（滑移至开阔侧） | `≥ 0.35 m` | **PASS** |
| **② 20 s 走图单帧最大 Y 变化 / 非拖拽朝向连续** | 竖 `0.006 m`（无防穿） / Pass1 `0.99 m` | 竖 **`0.0898 m` / `0.83°`**；横 **`0.0880 m` / `0.89°`** | `ΔY ≤ 0.22 m`，`ΔDir ≤ 6.5°` | **PASS** |
| **② 登砂岩台阶平滑性（60fps，爬升 `0.42→0.78 m`）** | Pass1 突跳 `1.12 m/帧`, `20.8°/帧` | **`0.024 m/帧`**, **`1.84°/帧`**, 净空 `1.191 m` | `ΔY ≤ 0.045 m/帧`，`ΔDir ≤ 2.5°/帧` | **PASS** |
| **③ 绿圆顶珊瑚后遮挡（`behind-blob-coral`）** | 像素可见 **`0.0%`** / 屏高 `0.0%` | 像素可见 **`103.4%`** / 屏高 **`61.0%`** | 可见占比 `≥ 12%`（且净空 `≥ 0.35 m`） | **PASS** |
| **③ 叶纹石碑后遮挡（`behind-emblem-slab`）** | 像素可见 **`0.0%`** / 屏高 `0.0%` | 像素可见 **`51.4%`** / 屏高 **`51.3%`** | 可见占比 `≥ 12%`（且净空 `≥ 0.35 m`） | **PASS** |
| **③ 气孔青岩遮挡（`into-pitted-cliff`）** | 像素可见 **`12.5%`**（穿岩） | 像素可见 **`108.4%`** / 屏高 **`100.0%`** | 可见占比 `≥ 12%`（且净空 `≥ 0.35 m`） | **PASS** |
| **④ 180° 环绕距离漂移（无弦切/无甩尾）** | 笛卡尔弦切收缩 `0.327 m` | **`0.000 m`**（恒定 `4.708 m` 圆弧） | `≤ 0.35 m` | **PASS** |
| **④ 停止后 `0.40 s` 收敛（20 s 实跑 / 60fps 登台）** | 登台停步 `v = 0.394 m/s`（**FAIL**） | 20 s 收敛 **`0.121–0.132 s`**；登台 `0.40 s` 误差 **`0.0114 m`**, `v = 0.158 m/s` | `≤ 0.40 s`（`err ≤ 0.06 m`, `v ≤ 0.18 m/s`） | **PASS** |
| **⑤ `setCamera` / REF1 / 预设 / `?scene` 恢复跟随** | `setCamera→toggle` **锁死**（位移 `0 m`）；`?scene` 净空 `0.203 m` | 全部恢复 `free-play` 且主角可见，位移 **`1.91–2.13 m`**，`?scene` 净空 **`1.596 m`** | 不得锁死 override、位移 `≥ 1.5 m` | **PASS** |
| **⑥ 横竖屏构图与动态切换连续性** | 单帧 FOV 硬跳 **`15.00°`**（**FAIL**） | 横 `39.0° / 22.4%`、竖 `54.0° / 22.8%`；切换峰值 **`1.31°/帧`**、位移 `0.270 m` | 切换 `ΔFOV ≤ 4.5°/帧`，`aspectErr < 0.01` | **PASS** |

---

## 16. 音频精简与四车道合入 Mac GPU 总验（A34，`os-audio` + Merge Round 1）

### 16.1 移除主角行走 / 奔跑脚步声（A34，`os-audio`）

- **用户反馈与目标**：移除主角行走与奔跑时的程序化脚步声，避免重复踩沙噪声干扰水下探索体验，同时完整保留 `os-move` 的起跳/落地音效（`jump` / `land`）与 HUD 交互确认音（`prompt` / `confirm`）及持久化静音开关（`oceanstar.muted`）。
- **核心改动**：
  - [src/audio/sfx.ts](../src/audio/sfx.ts)：从 `SfxName` 与 `Sfx.play()` 中彻底删除 `'footstep'` 分支，保留 `'prompt' | 'confirm' | 'jump' | 'land'` 与噪声缓冲 `burst()`（供起跳/落地水下气泡及沙尘反馈使用）。
  - [src/render/ocean-star.ts](../src/render/ocean-star.ts)：移除 `this.walker.steps !== this.lastSteps` 时的 `sfx.play('footstep')` 调用，保留起跳/落地音效与脚底沙尘/真实菲涅尔气泡尾迹。
  - [e2e/smoke.mjs](../e2e/smoke.mjs)：在普通行走与 6 秒连续折返走图门禁中强制断言 `footstepSfx === 0`（`footstepSpyCalls === 0`、`walkRunSfxCalls === 0`、`footstepCountDelta === 0`、`footstepCountTotal === 0`），并校验静音开关与 UI `confirm` 音效持续可用。

### 16.2 四车道依次合入（`os-move → os-bubble → os-cam → os-audio`）Mac GPU 实拍与全门禁验收

四条车道依次合入基线 `origin/ocean-star`，全部冲突已清除且两边能力 100% 保留（并补全 `hero-foot-bubbles` 对 A29 菲涅尔着色器 `aBubbleParams` 实例化属性的绑定，使奔跑/跳跃脚底气泡同步呈现真实折射/透明质感）。在 Mac Metal GPU 上重拍 3 张标准基线图及 2 张竖屏动态交互图：

| 视角 / 状态 | Mac GPU 实拍存档 | 实测关键指标 |
| --- | --- | --- |
| **Hero 全景 (`1280×720`)** | [ocean-star-hero-1280x720.png](./reference/oceanstar/shots/ocean-star-hero-1280x720.png) | `medSat = 0.482`（`ratio = 1.099 ≤ 1.25`），5 区色相 Δ 全部 `≤ 25°`（`LOOK OK`） |
| **横屏实玩 (`844×390`)** | [ocean-star-landscape-844x390.png](./reference/oceanstar/shots/ocean-star-landscape-844x390.png) | `mean = 123.56`、`p95 = 202.14`、`darkFrac = 0.00`、`calls = 93`、`tris = 1,255,234`、`heroH = 22.4%`、`FOV = 39°` |
| **竖屏实玩 (`390×844`)** | [ocean-star-portrait-390x844.png](./reference/oceanstar/shots/ocean-star-portrait-390x844.png) | `mean = 141.70`、`calls = 80`、`tris = 1,208,524`、`heroH = 22.8%`、`FOV = 54°`、全按钮零遮挡 |
| **竖屏奔跑中 (`390×844`)** | [ocean-star-portrait-sprint-390x844.png](./reference/oceanstar/shots/ocean-star-portrait-sprint-390x844.png) | `speed = 4.08 m/s (1.90×)`、`FOV = 50.0°`、脚后 11 团沙尘 + 14 粒菲涅尔气泡尾迹、`奔跑中 · 1.9×` |
| **竖屏跳跃中 (`390×844`)** | [ocean-star-portrait-jump-390x844.png](./reference/oceanstar/shots/ocean-star-portrait-jump-390x844.png) | 离地 **`+1.222 m`**（`airTime = 0.333 s`）、接地接触影稳固投影海床、起跳尘泡上浮、`跳跃中` |

![竖屏 390x844 Mac GPU 奔跑中](./reference/oceanstar/shots/ocean-star-portrait-sprint-390x844.png)
![竖屏 390x844 Mac GPU 跳跃中](./reference/oceanstar/shots/ocean-star-portrait-jump-390x844.png)

---

## 17. 世界扩展与 360° 远景重做（`os-world` 车道）

针对用户手机真机反馈（[2026-12-06-phone-1342-horizon.jpg](./reference/oceanstar/feedback/2026-12-06-phone-1342-horizon.jpg)，南向视角地面突然断掉、后方呈 `24.81%` 空白纯蓝地平线）与原话“还有一些远处的画面没做好 要做好 多扩图 扩展一下 搞大搞真实”，在严格保持 **REF1 核心区 8 地标原位不变** 与 **海底世界观（零天空/云/太阳）** 的前提下，落地 5 项世界级扩展：

### 17.1 核心改动要点

1. **可行走面积扩至 8.13 倍 + 240×240 m 分块地形 LOD**（[src/game/ocean-star.ts](../src/game/ocean-star.ts)、[src/render/assets/ocean-star/terrainChunks.ts](../src/render/assets/ocean-star/terrainChunks.ts)）：
   - 打通南、西南、东南自然沙道与外环珊瑚浅滩，可行走总面积由基线 **`227 m²`** 扩展至 **`1,845.75 m²`**（**`8.13×`**，远超 `≥ 4×` / `908 m²` 门禁）；`0.5 m` Flood Fill 覆盖率 **`99.96%`**、最大可走坡度 **`11.70° ≤ 12°`**、逃逸格数 **`0`**（58 块实体环周礁岩 1:1 绑定碰撞体，零空气墙）。
   - 高度场与网格同步扩至 **`240 × 240 m`**，切分为 **`5 × 5 = 25` 块 `48 × 48 m` 分块地形**，实现 3 级距离 LOD（近 `LOD0` / 中 `LOD1` / 远 `LOD2`）+ 无缝解析法线 + 四周 `-1.6 m` 防裂缝裙边，外缘由 `r = 110–380 m` 深海盆地自然承接；四周 360° 地形向远处平滑抬升为海床礁坡，彻底杜绝“地面断掉”。
2. **360° 4 层实体远景 + 逐层雾化（越远越青越淡）**（[src/render/assets/ocean-star/landmarks.ts](../src/render/assets/ocean-star/landmarks.ts)、[src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts)）：
   - 保留 `ridge-backdrop` 北向 4 层以锁死 REF1/REF5/REF6 构图，同时新建 `buildExpanded360Horizon` 环绕 360° 四层实体远景：近外环层理礁脊（`r ≈ 60 m`，`horizonNear`）→ 中远环礁脊 + **8 座实体巨型海蚀石拱门** + **20 处珊瑚林/海草林剪影冠**（`r ≈ 84 m`，`horizonMid`）→ 远环青雾海峰与远景珊瑚塔（`r ≈ 128 m`，`horizonFar`）→ 深渊远山剪影（`r ≈ 174 m`，`horizonAbyss`），逐层增加青蓝散射与水雾衰减（`fogScale: 0.56 → 0.86 → 1.18 → 1.52`），彻底消除纯蓝空地平线。
3. **18 处可走近地标：远景 3D 剪影 ↔ 近景真实 GLB 几何平滑切换**（[src/render/ocean-star.ts](../src/render/ocean-star.ts)）：
   - 在全部 8 个罗盘扇区（`N/NE/E/SE/S/SW/W/NW`）的扩展浅滩外围（`r = 22–38 m`）布置 **18 处可步行抵达地标**（海蚀拱门 `reef-arch`、珊瑚林 `coral-forest`、海草林 `kelp-forest`、礁岩峰 `rock-spire`、沉没符文门 `ruin-gate`、水晶礁 `crystal-reef`）。
   - 远距渲染低面数 3D 雾化剪影（非永远平面贴片），玩家步行靠近至 `switchDist`（`22–26 m`）以内自动切换为真实高模 GLB 与多件实体组合几何；同步对全部高频 GLB 实例化批次引入视锥 + 距离 LOD 剔除，确保全开 LOD 预算稳控在 `≤ 400 calls / ≤ 1.5M tris`。
4. **中远景自然密度梯度（近 > 中 > 远 > 0）**：
   - 在扩展浅滩与外围海床按距心递减布置 **15 处中景礁群岛**、沙丘起伏、散落分支珊瑚、海草丛、卵石、贝壳、蘑菇与晶簇（近区 `397` 件 / 中区 `280` 件 / 远区 `64` 件，单位面积密度严格递减）。
5. **360° 远景体积光柱与水体体积感**：
   - 单 Draw Call 实例化体积光柱由 8 道扩至 **32 道**（保留北向核心 8 道不变，新增 12 道中环与 12 道远环 360° 光柱，采用双段距离衰减 `近亮远淡` 延伸至 `118 m`），配合水面穹顶 360° 远景水体光幕与深度雾化、13 柱上升气泡、4 群 36 条鱼群与 320 粒水下微粒，令每个方向均呈现真实水下体积光感。

### 17.2 8 方向 360° 远景截图与 REF5 / REF6 并排对照

![海洋星 360° 八方向远景总览（N/NE/E/SE/S/SW/W/NW）](./reference/oceanstar/shots/world-8dir-horizon.png)

- **8 方向单张高清原图（1280×720）**：[N 北](./reference/oceanstar/shots/world-dir-N.png) ｜ [NE 东北](./reference/oceanstar/shots/world-dir-NE.png) ｜ [E 东](./reference/oceanstar/shots/world-dir-E.png) ｜ [SE 东南](./reference/oceanstar/shots/world-dir-SE.png) ｜ [S 南（原真机反馈方向）](./reference/oceanstar/shots/world-dir-S.png) ｜ [SW 西南](./reference/oceanstar/shots/world-dir-SW.png) ｜ [W 西](./reference/oceanstar/shots/world-dir-W.png) ｜ [NW 西北](./reference/oceanstar/shots/world-dir-NW.png)

![REF5 | REF6 | OS-WORLD 扩展世界主视角三栏对照](./reference/oceanstar/shots/world-ref5-ref6-cmp.png)

![REF5 | REF6 | OS-WORLD 南向扩展远景三栏对照](./reference/oceanstar/shots/world-south-ref5-ref6-cmp.png)

![远景 3D 雾化剪影 LOD（30m）→ 走近切换真实 3D GLB 几何（10.5m）](./reference/oceanstar/shots/world-proximity-lod-cmp.png)

### 17.3 8 方向空白背景、面积与渲染预算实测（`scripts/shoot-world-horizon.mjs` & `e2e/smoke.mjs`）

| 方向 / 验收项 | 空白背景占比（门禁 `≤ 15%`） | 画面亮度标准差 `lumaStd` | Draw Calls（门禁 `≤ 400`） | Triangles（门禁 `≤ 1.5M`） | 结论 |
| --- | ---: | ---: | ---: | ---: | :---: |
| *改造前真机反馈截图（南向）* | *`24.81%`（FAIL）* | — | — | — | *改造前基线* |
| **N 北（REF1 主向）** | **`4.02%`** | `53.60` | `106` | `1,231,472` | **PASS** |
| **NE 东北** | **`4.91%`** | `53.31` | `103` | `1,228,408` | **PASS** |
| **E 东** | **`5.42%`** | `51.06` | `107` | `1,203,032` | **PASS** |
| **SE 东南** | **`4.77%`** | `47.60` | `110` | `1,203,628` | **PASS** |
| **S 南（原反馈方向）** | **`6.10%`** | `50.97` | `103` | `1,176,788` | **PASS** |
| **SW 西南** | **`10.16%`** | `51.22` | `103` | `1,159,858` | **PASS** |
| **W 西** | **`8.24%`** | `46.87` | `101` | `1,111,160` | **PASS** |
| **NW 西北** | **`3.65%`** | `48.91` | `104` | `1,210,542` | **PASS** |
| **可行走面积与扩展倍率** | **`1,845.75 m²`**（基线 `227 m²` 的 **`8.13× ≥ 4×`**） | 坡度 `11.70° ≤ 12°` | 25 分块地形（`4×LOD0 + 12×LOD1 + 9×LOD2`） | `36,760` 地形三角面 | **PASS** |
| **近/中/远三层与走近切换 LOD** | 近 `397` / 中 `280` / 远 `64`（密度严格递减） | `pl-south-arch`：`far-silhouette@30m → near-real@10.5m` | 32 道 360° 体积光柱（`1 draw call`） | 4 层 360° 远景 + 8 拱门 + 32 冠层剪影 | **PASS** |
| **REF5/REF6 色彩与核心区守恒** | 8 锚点全 `= 1`，`medSat ratio = 1.063 ≤ 1.250` | 5 区色相 Δ：`11.2° / 23.7° / 9.5° / 18.8° / 5.8°`（全 `≤ 25°`） | `122`（横屏 `844×390`） | `1,375,070`（横屏 `844×390`） | **PASS** |

---

## 18. MAP-PLAN §1（四生态带分区）与 §4（海底生态氛围）实现与 4 区对照验收（`os-biome`）

> 严格分层落地：全部 4 区地貌/配色/粗糙度/雾色/光强/散布密度与生态数据均写入纯逻辑单源 [src/game/ocean-star.ts](../src/game/ocean-star.ts)（零 `three` 导入、100% 单测可断言）；着色器、实时光照/雾混合与生态动画在 [src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts) 与 [src/render/ocean-star.ts](../src/render/ocean-star.ts) 完成。

### 18.1 四生态带（Biome）设计、走入过渡与实测数值对照

海床地形网格通过顶点属性 `aBiomeWeights`（采样自 `biomeWeightsAt(x, z)`）实现平滑 4 区混合（地面配色、粗糙度、焦散色偏、风纹沙幅值），同时 `OceanStarController.update()` 根据玩家位置以 `τ = 0.32 s` 实时平滑过渡主光/半球光强度与色温、三层水下雾色与雾浓度、水体色偏及东断崖专属大型体积光柱，走入任一区域即可一眼感知换区。

![四生态带 2×2 实拍总览对照](./reference/oceanstar/shots/biome-4zone-cmp.png)

| 生态带 | 代表特征与地貌设定 | 地面粗糙度 / 光照强度 / 雾色偏移 | 可走面积 / 散布密度（设计档位） | 数据主色相 / 目标亮度 | 实拍主色相 / 实拍均值亮度（`1280×720`） | 实拍截图 |
| --- | --- | --- | ---: | ---: | ---: | --- |
| **1. 核心浅滩 (`core`)** | 暖白沙 + 亮青蓝浅水、最亮、中密度；保留 REF1/REF5/REF6 主构图 | 粗糙度 `0.52` ｜ 光强 `1.18`（最亮）｜ 清澈亮青雾 `#1c78cc` | `124.25 m²` ｜ **`1.844 /m²`**（中，目标 `0.9–2.4`） | `186.5°` / `190.9` | **`205.1°`** / **`151.9`**（最亮） | [biome-core-1280x720.png](./reference/oceanstar/shots/biome-core-1280x720.png) |
| **2. 北珊瑚林 (`north`)** | 粉紫高饱和珊瑚林、林下微暗、密度最高（粉/紫分枝珊瑚+小珊瑚密林） | 粗糙度 `0.74` ｜ 光强 `0.78`（林下偏暗）｜ 粉紫散射雾 `#9c42b4` | `43.00 m²` ｜ **`3.256 /m²`**（最高，目标 `2.4–7.5`） | `312.6°` / `126.4` | **`267.7°`** / **`99.7`**（中偏暗） | [biome-north-1280x720.png](./reference/oceanstar/shots/biome-north-1280x720.png) |
| **3. 东断崖 (`east`)** | 冷靛深沟岩壁、最暗、3 道专属大型体积光柱自水面斜切而下 | 粗糙度 `0.88` ｜ 光强 `0.24`（最暗）｜ 深冷靛雾 `#0c0a48` ｜ 光柱 `1.95×` | `46.25 m²` ｜ **`1.039 /m²`**（低，目标 `0.15–1.2`） | `225.0°` / `73.2` | **`227.7°`** / **`79.9`**（最暗） | [biome-east-1280x720.png](./reference/oceanstar/shots/biome-east-1280x720.png) |
| **4. 南沙原 (`south`)** | 暖黄开阔沙原、强化顺水流非对称风纹沙（`2.35×`）、稀疏贝壳海草 | 粗糙度 `0.42` ｜ 光强 `0.88`（亮）｜ 暖青浅雾 `#5c8c8a` | `77.75 m²` ｜ **`0.232 /m²`**（低，目标 `0.08–0.85`） | `41.1°` / `160.4` | **`42.7°`** / **`136.8`**（亮） | [biome-south-1280x720.png](./reference/oceanstar/shots/biome-south-1280x720.png) |

#### 4 区单张高清实拍对照

- **核心浅滩（`core`）**：
  ![核心浅滩 biome-core](./reference/oceanstar/shots/biome-core-1280x720.png)
- **北珊瑚林（`north`）**：
  ![北珊瑚林 biome-north](./reference/oceanstar/shots/biome-north-1280x720.png)
- **东断崖（`east`）**：
  ![东断崖 biome-east](./reference/oceanstar/shots/biome-east-1280x720.png)
- **南沙原（`south`）**：
  ![南沙原 biome-south](./reference/oceanstar/shots/biome-south-1280x720.png)

#### 4 区两两色相差（≥ 20°）与亮度差（≥ 15）全矩阵验证（`node scripts/shoot-biomes.mjs`）

| 区域对 | 数据色相差 | 实拍色相差（门禁 `≥ 20°`） | 数据亮度差 | 实拍亮度差（门禁 `≥ 15`） | 结论 |
| --- | ---: | ---: | ---: | ---: | :---: |
| `core` ↔ `north` | `126.2°` | **`62.6°`** | `64.6` | **`52.2`** | **PASS** |
| `core` ↔ `east` | `38.5°` | **`22.6°`** | `117.7` | **`72.0`** | **PASS** |
| `core` ↔ `south` | `145.4°` | **`162.4°`** | `30.6` | **`15.1`** | **PASS** |
| `north` ↔ `east` | `87.6°` | **`40.0°`** | `53.2` | **`19.8`** | **PASS** |
| `north` ↔ `south` | `88.5°` | **`135.0°`** | `34.0` | **`37.1`** | **PASS** |
| `east` ↔ `south` | `176.1°` | **`175.0°`** | `87.2` | **`56.9`** | **PASS** |

- **密度排序实测**：`north (3.256/m²) > core (1.844/m²) > east (1.039/m²) > south (0.232/m²)`，完全符合 MAP-PLAN §1 设定；
- **亮度排序实测**：`core (151.9) > south (136.8) > north (99.7) > east (79.9)`，完全符合 MAP-PLAN §1 设定。

### 18.2 海底生态氛围（MAP-PLAN §4）实现与断言验收

| 生态要素 | 数据定义（`src/game/ocean-star.ts`） | 渲染与交互实现（`src/render/`） | 实测实例组 / 数量 | 结论 |
| --- | --- | --- | --- | :---: |
| **鱼群 3 条固定环线（靠近散开）** | `world.ecology.fishSchools`（`fish-loop-core` / `fish-loop-north` / `fish-loop-east`）+ `evaluateFishLoopPos` / `evaluateFishScatterOffset` | 3 组独立 `InstancedMesh` 沿闭合环线巡游；主角进入 `4.5–4.8 m` 范围时鱼群平滑向外/向上疾游散开并调转游向，离开后自动回队 | **3 组**（共 34 条；靠近实测同时散开 **6 条**） | **PASS** |
| **海草 3 条飘动带（流向一致）** | `world.ecology.seagrassBands`（`seagrass-band-core` / `north` / `south`），统一绑定 `SEABED_CURRENT_DIR = (0.34, 0.94)` | 3 组独立 `InstancedMesh`；顶点着色器以统一 `uCurrentDir` 驱动顺水流方向行波摆动与横向微颤 | **3 组**（44 株海草带，流向偏差 `0°`） | **PASS** |
| **气泡源点绑礁缝与沙面（成串+涟漪）** | `world.ecology.bubbleSources`（6 处 `reef-crevice` 礁缝 + 3 处 `sand-vent` 沙面，含精确海床高度与涟漪周期/半径） | 4 组按区 `InstancedMesh` 成串菲涅尔透明气泡 + 1 组 `underwater-bubble-ripples`（每源点 2 圈错相扩散涟漪） | **4 个气泡组 / 9 个源点**（6 礁缝 + 3 沙面，**18 圈涟漪**，100 粒气泡） | **PASS** |
| **珊瑚呼吸发光（0.9–1.1 慢周期）** | `CORAL_PULSE_SPEC = { min: 0.9, max: 1.1, periodSec: 6.4 }` + `coralBreathIntensityAt()` | 注入 4 种小珊瑚及 6 类珊瑚 GLB（`coral-orange/pink/purple/blue`、`blob-green`、`mushroom-pink`）片元着色器，带空间相位波 | 周期 `6.4 s`，严格钳位 `[0.90, 1.10]` | **PASS** |
| **水体深度带（浅亮青 → 深墨蓝）** | `WATER_DEPTH_BANDS`（4 档：`shallow #4ae8f8` → `mid-shoal #1ea8e8` → `deep-reef #0e52a8` → `abyss #061844`）+ `waterDepthBandAt()` | 接入 `waterSurfaceDome` 视角四段水体深度渐变 + Beer-Lambert 深度衰减与高度雾协同 | **4 档深度带**，亮度单调递减 | **PASS** |

- **渲染预算与 REF5/REF6 门禁**：`calls = 67–101 <= 400`，`tris = 1.20M–1.36M <= 1.50M`，`SEER_FAST=1 node scripts/measure-look.mjs` 全绿（`mean = 133.17`, `satRatio = 1.012 <= 1.250`, 5 区色相 Δ 均 `<= 25°`），`node e2e/smoke.mjs` 全绿，`34/34` 单测全绿。

---

## 19. 第二轮双车道合入（`os-world` + `os-biome`）与 Mac GPU 全量实拍总验（Merge Round 2）

在 `origin/ocean-star-round1`（已含 `os-move` / `os-bubble` / `os-cam` / `os-audio` 四条能力）基础上，依次合入 `os-world`（8.13× 扩展世界 + 5×5 分块地形 LOD + 360° 四层远景 + 18 处走近切换实模地标 + 32 道 360° 体积光柱）与 `os-biome`（MAP-PLAN §1 四生态带 + §4 闭环惊散鱼群 / 3 条顺流海草带 / 礁缝沙面气泡涟漪 / 珊瑚呼吸光 / 4 档水体深度带），**两边能力 100% 保留、全部冲突清零**。

### 19.1 关键融合整合点

1. **分块地形 × 四生态带顶点权重无缝合流**（[src/render/assets/ocean-star/terrainChunks.ts](../src/render/assets/ocean-star/terrainChunks.ts)）：为全部 25 块（`5×5`，含 3 级 LOD 与防裂缝裙边）分块海床几何补全 `aBiomeWeights` 四维顶点属性，使 `240×240 m` 扩展海床与四生态带配色、粗糙度、焦散偏移及南沙原风纹沙完全融合。
2. **A29 真实透明气泡 × §4 生态气泡源点 × 360° 外环冒出点三合一**（[src/game/ocean-star.ts](../src/game/ocean-star.ts)、[src/render/ocean-star.ts](../src/render/ocean-star.ts)、[src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts)）：以 `world.ecology.bubbleSources`（15 处礁缝/沙面源点，覆盖 core/north/east/south 及外环 360° 浅滩）+ 3 处中近景冒出点共 **18 处冒出点**驱动 4 个按生态带分组的 `InstancedMesh`，保留 `NormalBlending` 菲涅尔折射/反射着色器、三档小多大少分布（`118 / 51 / 21`）、错相摆动与形变、`36` 圈地形贴合扩散涟漪及 `90` 团微细沙尘扰动。
3. **四组闭环鱼群 + 三条海草带与外环海草共存 + 三角面预算稳控**：在保留 `core/north/east` 3 组惊散闭环鱼群基础上增设 `fish-loop-south`（共 **4 组 44 条鱼**），海草保留 3 组顺流海草带并单独合批外环扩展海草；同时保留东断崖 3 道专属光柱与 32 道 360° 体积光柱，优化高模小珊瑚/蘑菇/晶簇阴影投射（已有独立接触影接地），将全量融合后的渲染三角面稳控在 **`1.03M–1.33M ≤ 1.50M`**、Draw Calls **`104–130 ≤ 400`**。
4. **相机与 REF5/REF6 色彩守恒**：保留 `os-cam` 全部防穿模/防遮挡/竖屏平滑 FOV 与 `far = 480` 远裁剪面，同时支持 `os-biome` 的 `biomeOverride` 预设切换与 `τ = 0.32 s` 走入平滑过渡；微调南沙原边界起始（`z: 7.8..10.6`）与核心海草避让主道，在 8.13× 扩展世界下仍保持四区密度排序（`north 2.566 > core 0.916 > east 0.322 > south 0.137 /m²`）与 REF5/REF6 五区色相全绿。

### 19.2 Mac Metal GPU 全量重拍结果汇总

| 实拍视角 / 生态带 | Mac GPU 存档路径 | 核心实测指标 | 结论 |
| --- | --- | --- | :---: |
| **Hero 全景 (`1280×720`)** | [ocean-star-hero-1280x720.png](./reference/oceanstar/shots/ocean-star-hero-1280x720.png) | `medSat = 0.453`（`ratio = 1.034 ≤ 1.250`）；5 区色相 Δ：`10.9° / 24.0° / 9.3° / 12.7° / 8.4°`（全 `≤ 25°`） | **PASS** |
| **横屏实玩 (`844×390`)** | [ocean-star-landscape-844x390.png](./reference/oceanstar/shots/ocean-star-landscape-844x390.png) | `mean = 129.32`、`p95 = 207.45`、`darkFrac = 0.00`、`calls = 130`、`tris = 1,331,904`、`heroH = 22.4%`、`FOV = 39°` | **PASS** |
| **竖屏实玩 (`390×844`)** | [ocean-star-portrait-390x844.png](./reference/oceanstar/shots/ocean-star-portrait-390x844.png) | `mean = 145.27`、`calls = 104`、`tris = 1,222,566`、`heroH = 22.8%`、`FOV = 54°`、按钮零重叠 | **PASS** |
| **生态带 1 · 核心浅滩** | [biome-core-1280x720.png](./reference/oceanstar/shots/biome-core-1280x720.png) | `Hue = 205.7°`、`Luma = 149.4`（最亮）、`density = 0.916 /m²`、`calls = 120`、`tris = 1,233,238` | **PASS** |
| **生态带 2 · 北珊瑚林** | [biome-north-1280x720.png](./reference/oceanstar/shots/biome-north-1280x720.png) | `Hue = 264.4°`、`Luma = 96.8`、`density = 2.566 /m²`（最高）、`calls = 108`、`tris = 1,124,534` | **PASS** |
| **生态带 3 · 东断崖** | [biome-east-1280x720.png](./reference/oceanstar/shots/biome-east-1280x720.png) | `Hue = 227.2°`、`Luma = 80.7`（最暗）、`density = 0.322 /m²`、`calls = 114`、`tris = 1,089,236` | **PASS** |
| **生态带 4 · 南沙原** | [biome-south-1280x720.png](./reference/oceanstar/shots/biome-south-1280x720.png) | `Hue = 42.1°`、`Luma = 133.8`、`density = 0.137 /m²`、`calls = 108`、`tris = 1,026,688` | **PASS** |
| **四区两两差异 & 生态门禁** | [biome-4zone-cmp.png](./reference/oceanstar/shots/biome-4zone-cmp.png) | 6 组最小色相差 **`21.5° ≥ 20°`**、最小亮度差 **`15.6 ≥ 15`**；鱼群靠近惊散 **`6 条`**；`44/44` 单测、`e2e/smoke.mjs`、`measure-look.mjs` 全绿 | **PASS** |

---

## 20. 楼梯无空气墙、50° 爬坡、平滑自动上阶、高台跳跃与胶囊沿墙滑动（A31 / A35 / A36，`os-climb`）

针对用户实玩反馈 **「楼梯那里是不是做了空气墙啊 跳不上去呢」** 与 **「可走坡度提高到50度」**（`docs/DIRECTIVES.md` A31 / A35 / A36），系统根治了楼梯碰撞与移动物理的四类缺陷，并实现渲染阶梯网格与逻辑踏面数据的唯一真相源 1:1 对齐。

### 20.1 根因定位与四项核心修复

1. **① 可走坡度上限提升至 50°（沿坡面法线贴地、坡上不滑落，>50° 才不可走）**：
   - 将 [src/game/ocean-star.ts](../src/game/ocean-star.ts) `OCEAN_STAR.maxWalkableSlopeDeg` 从 `12.0°` 提升至 **`50.0°`**，新增 `terrainNormalAt()`、`worldTerrainSlopeAt()` 与 `isSlopeWalkable()`。
   - 连续坡面行走按坡面切向平面投影 3D 表面速度并紧贴法线高度（直爬与斜爬均顺畅无浮空）；松手驻足时 XZ 严格锁定（50° 陡坡上零滑落）；面对 >50° 陡坡（如 55°）时阻止上爬并自动沿等高线切向滑动。
2. **② 清除楼梯空气墙 + 单级 ≤0.35m 平滑自动上台阶**：
   - 根因：原 `buildOceanStarWorld()` 在楼梯中段横置了 7.2 m / 5.5 m 高的盒状阻挡体，且 `pointInOrientedBox` 与 Three.js 右手系 `rotY` 符号相反，导致仅有 3 级错位台阶。
   - 在 [src/game/ocean-star.ts](../src/game/ocean-star.ts) 建立统一数据源 `SANDSTONE_TERRACE_SPEC` + `SANDSTONE_TERRACE_TIERS`（16 级连续可步行雕刻砂岩阶梯，单级高差 **`0.33 m ≤ 0.35 m`**，总高差 **`+4.97 m ≥ 2.5 m`** 直达台地顶平台，台阶前沿与踏面全程零空气墙，护岩碰撞体严格退至阶梯走廊两侧与顶台后方），[src/render/assets/ocean-star/landmarks.ts](../src/render/assets/ocean-star/landmarks.ts) 直接复用该数据源生成 156 行高精水密台阶网格。
   - 修正 `OceanStarWalker` 自动上阶比较基准（`refY = max(y, curSupY)` 消除连续登阶时插值滞后误挡），并保持平滑指数垂直过渡（单帧视觉位移峰值 `3.7 cm`，无瞬移弹跳）。
3. **③ 真实物理高台跳跃（允许落上 0.3–0.6m 台阶/台地，空中禁二段跳）**：
   - 空中水平移动按脚底实时物理 `y` 判断越坎（含 `12 cm` 脚尖容差），落地检测直接取落点精确 `supportHeightAt(x, z, world)` 且不做高度上限截断；起跳后可干净落上 `0.33 m / 0.48 m / 0.58 m` 高台阶与台地（落地误差 `≤ 2 cm`），空中再次按跳严格拦截。
4. **④ 3D 胶囊碰撞 + 分步沿墙滑动（小石块/碎珊瑚不再卡死）**：
   - 将 `overlapsCollider` / `resolveCollisions` 升级为真实 3D 竖直胶囊 `[y + r, y + playerHeight - r]`（底部半球可自然掠过低矮石缘与起跳越石），统一修正全部有向盒 `worldToLocalXZ` / `localToWorldXZ` 右手系旋转，接入分步切向沿墙滑动与独立小圆岩防正心死锁偏转，并收紧低矮前景小岩核半径消除 `blob-coral` 后方夹缝陷阱。

### 20.2 楼梯上下与跳跃实拍序列（6 帧总览）

![海洋星楼梯上下与跳跃 6 帧实拍序列](./reference/oceanstar/shots/os-climb-stairs-seq.png)

| 序号 / 阶段 | 实拍单图 | 实测坐标与状态 |
| :---: | --- | --- |
| **1. 楼梯底起步上阶** | [os-climb-1-up-bottom.png](./reference/oceanstar/shots/os-climb-1-up-bottom.png) | `(4.05, 0.44, -8.97)` `[grounded]` — 梯底前沿零空气墙，自然踏上第 1 级 |
| **2. 楼梯中段平滑上阶** | [os-climb-2-up-mid.png](./reference/oceanstar/shots/os-climb-2-up-mid.png) | `(8.52, 2.42, -12.81)` `[grounded]` — 脚底与雕刻砂岩踏面 1:1 严密贴合 |
| **3. 跳跃越级上台阶** | [os-climb-3-jump-step.png](./reference/oceanstar/shots/os-climb-3-jump-step.png) | `(9.01, 3.62, -13.23)` `[airborne]` — 物理抛物线跃升并精准落上高台阶 |
| **4. 登顶台地（+4.97m）** | [os-climb-4-up-summit.png](./reference/oceanstar/shots/os-climb-4-up-summit.png) | `(12.83, 5.39, -16.57)` `[grounded]` — 稳立顶层台地，高差 `+4.97 m ≥ 2.5 m` |
| **5. 沿梯顺畅下行中段** | [os-climb-5-down-mid.png](./reference/oceanstar/shots/os-climb-5-down-mid.png) | `(7.69, 1.76, -12.12)` `[grounded]` — 顺梯下行俯瞰整片珊瑚浅滩全景 |
| **6. 回到梯底沙地** | [os-climb-6-down-bottom.png](./reference/oceanstar/shots/os-climb-6-down-bottom.png) | `(3.33, 0.42, -8.35)` `[grounded]` — 平滑过渡回湿沙浅滩，全程零卡死 |

### 20.3 机器断言与全门禁实测（`ocean-star.test.ts` + `e2e/smoke.mjs` + `measure-look.mjs`）

| 断言项 | 目标要求 | 实测结果 | 结论 |
| --- | --- | --- | :---: |
| **50° 坡可通行 / 坡上不滑落** | 50° 直爬+斜爬通过、驻足零滑落 | 单测与 e2e 均直爬 `y = 2.70 m+`，驻足滑移 `0.000 m` | **PASS** |
| **55° 坡不可通行** | >50° 不可上爬，斜碰沿等高线滑行 | 55° 直推爬升 `0.00 m`（严格阻挡），斜推沿坡底平滑侧滑 | **PASS** |
| **楼梯底到顶（高差 ≥2.5m）** | 连续上阶登顶并安全下行 | `0.42 m → 5.39 m`（高差 **`+4.97 m`**），单帧视觉 `ΔY ≤ 3.7 cm` | **PASS** |
| **楼梯正前方连按前进 2s** | 2s 内不得停在原地 | 前进距离 **`4.21 m`**，同步持续登阶 | **PASS** |
| **跳上 0.3–0.6m 台阶 & 禁二段跳** | 精确落于高台地面 ±2cm，空中禁二段跳 | 实梯跳阶 `+0.33 m` + 单测 `0.48 m / 0.58 m` 高台误差 `0.00 cm`，二段跳被拦截 | **PASS** |
| **自动上阶上限 & 全程无 >0.5s 卡死** | 单级 `≤0.35 m`，楼梯/岩块/墙体卡死 `≤0.5 s` | `maxStepHeight = 0.35 m`；全路径 `maxStall = 0.00 s`、`rockSlideStall = 0.00 s` | **PASS** |
| **渲染与色彩门禁** | `tsc` / 单测 / `build` / `smoke` / `measure-look` | `44/44` 单测全绿、`SMOKE OK`、`LOOK OK`（`satRatio = 1.109`、5 区色相全绿） | **PASS** |

---

## 21. 海底三维自由上浮 / 悬浮 / 下沉与「冲刺」改版（A37，`os-swim` 车道）

针对用户原话 **「我觉得既然是海底那么是能自由选择上浮和下沉的 把跳跃按钮去掉 换成这俩 然后奔跑改写成冲刺」**（A37，并严格遵守 A28 相机不变量与 A34 无脚步声），彻底移除跳跃按钮与弹道跳跃逻辑，升级为海底三维阻尼浮力移动系统，并将全部高度、停速、浮力微动、落地恢复、按钮文案、竖屏三键布局与相机跟随断言写入单测（[src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)）与端到端门禁（[e2e/smoke.mjs](../e2e/smoke.mjs)）。

### 21.1 核心实现要点

1. **彻底移除跳跃、空格改为上浮**（[src/input/controls.ts](../src/input/controls.ts)、[src/game/ocean-star.ts](../src/game/ocean-star.ts)、[src/audio/sfx.ts](../src/audio/sfx.ts)）：
   - 删除 `#osJumpBtn`、`iconJump`、`triggerJump`/`consumeJump`、`jumpVelocity`、`jumpHeld` 及 `'jump'` 音效分支；
   - `Space` 键改为按住持续**上浮**，`Ctrl` / `Q` 改为按住持续**下沉**；水平移动仍保持 `WASD`/方向键与左触屏摇杆，奔跑热键 `Shift` 保持 1.9× 冲刺。
2. **海底三维阻尼上浮 / 悬浮 / 下沉物理**（[src/game/ocean-star.ts](../src/game/ocean-star.ts) `OceanStarWalker`）：
   - 配置 `waterSurfaceY = 16.5 m`、安全水下上限 `maxSwimY = 13.5 m`（顶部 `1.2 m` 软减速缓冲带，主角头顶始终低于水面穹顶 ≥ 1.65 m，绝不穿出水面）、上浮稳态速率 `1.85 m/s`、下沉稳态速率 `2.45 m/s`；
   - 垂直加速阻尼 `swimAccelTau = 0.11 s`、松手减速阻尼 `swimStopTau = 0.068 s`（禁止瞬间吸附，松手后 **`0.4 s` 内竖直速度平滑归零至 `0.000 m/s`**）；
   - 水中悬浮（`swimState = 'hovering'`）叠加柔和正弦浮力微浮动（`hoverBobAmp = 0.085 m`，频率 `1.65 rad/s`），下沉接触海床时自动贴地（误差 `0.00 cm`）并无感恢复地面行走。
3. **右下三键白玻璃拟态 HUD &「冲刺」改名**（[src/ui/ocean-star/TouchPad.ts](../src/ui/ocean-star/TouchPad.ts)、[src/ui/ocean-star/OceanStarHud.ts](../src/ui/ocean-star/OceanStarHud.ts)、[src/ui/ocean-star/styles.css](../src/ui/ocean-star/styles.css)、[src/ui/ocean-star/icons.ts](../src/ui/ocean-star/icons.ts)）：
   - 右下 `.os-bottom-actions` 并列排布 **冲刺（`#osSprintBtn`）/ 上浮（`#osAscendBtn`）/ 下沉（`#osDescendBtn`）** 三键，全部复用纯白半透明 `.os-glass` 与单色线框 SVG 图标；
   - 竖屏 `390×844` 实测三键均为 **`56×56 px`（≥ 48 px）**，无跳跃按钮、无旧「奔跑」文案，与左上横幅、右上复位/静音键、左下操作提示全部零重叠、零滚动；
   - 「冲刺」保持 `1.90×` 速度倍率、步频/摆幅联动、FOV 推近与 `≤ 0.3 s` 平滑回落，并在地面与水下均喷射清晰沙尘/菲涅尔气泡尾迹。
4. **游泳姿态倾斜、菲涅尔气泡尾迹与 A28 相机垂直跟随**（[src/render/robot.ts](../src/render/robot.ts)、[src/render/ocean-star.ts](../src/render/ocean-star.ts)）：
   - 上浮时躯干平滑仰倾（`-14.1°`）、下沉时前倾俯潜（`+16°–21°`）、悬浮时柔和直立微摆配水下打水肢体动画，脚底双层接触影持续投影于正下方海床；
   - 复用 A29 真实透明菲涅尔气泡对象池（扩容至 56 枚，仍为 1 draw call），上浮/下沉/悬浮与冲刺均持续释放自然尾迹并在触及水面穹顶前自动消散；
   - 第三人称临界阻尼弹簧臂与 `enforceCameraClearance` 新增水面天花板 `CAMERA_COLLISION.maxCameraY = 15.85 m < 16.5 m`，全程垂直跟随实测无抖动（`maxΔY ≤ 0.09 m/帧`）、零穿模（`minClear ≥ 0.35 m`），遵守全部 A28 相机不变量。

### 21.2 竖屏 `390×844` 四态自检截图（地面 / 上浮中 / 悬浮 / 下沉落地）

![竖屏 390x844 四态总览：地面 / 上浮中 / 悬浮 / 下沉落地](./reference/oceanstar/shots/os-swim-portrait-4states.png)

| 状态 | 竖屏 `390×844` 实拍截图 | 实测遥测与视觉核验 |
| :---: | :---: | --- |
| **1. 地面（Ground）** | ![地面 390x844](./reference/oceanstar/shots/os-swim-ground-390x844.png) | `y = 0.113 m`、`grounded = true`、`FOV = 54.0°`；右下并列「冲刺 / 上浮 / 下沉」（各 `56×56 px`）白玻璃拟态无遮挡，无跳跃按钮 |
| **2. 上浮中（Ascend）** | ![上浮中 390x844](./reference/oceanstar/shots/os-swim-ascend-390x844.png) | 离地 **`+3.681 m`**（`vy = +1.850 m/s`）、机身仰倾 **`-14.1°`**、脚下持续涌出 `21` 粒真实菲涅尔透明气泡尾迹；「上浮」键白环激活，左上显示 `上浮中 · +3.7m`，相机平稳抬升（`camY = 5.63 m`，净空 `4.90 m`） |
| **3. 悬浮（Hover）** | ![悬浮 390x844](./reference/oceanstar/shots/os-swim-hover-390x844.png) | 松手 `0.4 s` 内 `vy` 平滑归零至 **`0.000 m/s`**；离地 **`+3.806 m`**、柔和浮力上下浮动（`hoverBobY = +8.5 cm`，全幅 `0.169 m`）、姿态柔和回正（`-1.4°`）、稀疏上升微气泡，左上显示 `水中悬浮 · +3.8m` |
| **4. 下沉落地（Land）** | ![下沉落地 390x844](./reference/oceanstar/shots/os-swim-descend-land-390x844.png) | 持续下沉回到海床（`y = 0.113 m`，落地误差 **`0.00 cm`**、`grounded = true`、`swimState = 'ground'`）；脚周扬起 `10` 团沙尘与 `27` 粒上升菲涅尔气泡尾迹，自动恢复地面行走 |

### 21.3 自动化断言与全门禁实测汇总

| 断言项 | 目标门禁（A37 + A28 + A34） | 实测结果（单测 40/40 + `e2e/smoke.mjs`） | 结论 |
| --- | --- | --- | :---: |
| 按住上浮 3s 上升高度与安全上限 | 上升 `≥ 2.5 m` 且 `≤ maxSwimY < 16.5 m` | **`+5.35 m`**（长按 12s 平滑停在 `13.50 m`，相机最高 `15.75 m < 16.5 m`） | **PASS** |
| 松手 0.4s 内竖直速度归零与浮力悬浮 | 无瞬间吸附、`0.4 s` 内 `|vy| ≤ 0.02`、悬浮微浮动 | 首帧平滑阻尼、`0.4 s` 时 **`vy = 0.000 m/s`**、`hoverBobSpan = 0.169 m` | **PASS** |
| 按住下沉 3s 落地并恢复行走 | 落到海床 `±2 cm`、恢复地面行走（无脚步声） | 2.3s 触底（误差 **`0.00 cm`**），立即恢复步行（`footstepSfx = 0`） | **PASS** |
| 冲刺按钮文案、1.9× 速度与尾迹 | 文案为「冲刺」、`≥ 1.8×`、尾迹、0.3s 平滑回落 | 文案 **`冲刺`**、**`1.90×`**、沙尘 `17` + 气泡 `17`、FOV `39.0°→35.6°→38.8°` | **PASS** |
| 上浮/下沉姿态倾斜与气泡尾迹 | 仰倾/俯潜 + 气泡尾迹 | 上浮 `-0.25 rad` / 下沉 `+0.37 rad`、上浮/下沉各释放 `≥ 8` 粒菲涅尔气泡 | **PASS** |
| 相机垂直跟随不抖不穿模（A28） | 净空 `≥ 0.35 m`、无突跳、`maxCamY < 16.5 m` | 全程最小净空 **`1.69 m`**（走图 `0.430 m`）、`maxCamY = 15.75 m`、6 项不变量全过 | **PASS** |
| 竖屏 `390×844` HUD 布局 | 无跳跃按钮、三键 `≥ 48 px` 且互不重叠、白玻璃态 | `#osJumpBtn = null`，`冲刺 / 上浮 / 下沉` 均 **`56×56 px`**、零重叠零滚动 | **PASS** |

---

## 22. 第三轮双车道合入（`os-climb` + `os-swim`）语义融合与 Mac GPU 重拍总验（Merge Round 3）

在 `origin/ocean-star-round2`（已含 8.13× 扩展世界 + 4 生态带 + 海底生态 + 真实透明气泡 + A28 相机 + A34 无脚步声）基础上，依次合入 `os-climb`（50° 爬坡、16 级无缝可上雕刻砂岩阶梯、≤0.35 m 平滑自动上阶、3D 胶囊沿墙滑动）与 `os-swim`（海底三维上浮 / 悬浮 / 下沉替代跳跃、右下「冲刺 / 上浮 / 下沉」三键白玻璃 HUD），**两边能力全部保留、零冲突标记残留**。

### 22.1 语义冲突裁决与融合修复

1. **高台阶越障语义统一（不恢复跳跃按钮）**：
   - 保留 `os-swim` 完整海底三维垂直移动（上浮 / 悬浮 / 下沉，彻底移除跳跃按钮、键盘跳跃与弹道跳跃逻辑，保留「冲刺」1.9× 文案与尾迹）；
   - 保留 `os-climb` 地面移动规则（50° 爬坡沿法线贴地且松手零滑落、>50° 阻挡并沿等高线滑行、单级 `≤ 0.35 m` 连续阶梯平滑自动上阶、3D 胶囊分步沿墙滑动与小石块防死锁偏转）；
   - 原先「跳上 `> 0.35 m` 高台阶」的能力统一改由 **「上浮越过台阶前沿 → 下沉精准落到高台阶表面并恢复地面行走」** 实现，单测（`0.48 m / 0.58 m` 高台）与实图 e2e（阶梯跨两级 `+0.66 m`）均已验证落地误差 `≤ 2 cm`。
2. **跨车道适配修复**：
   - **修复接地帧平滑上阶误吸附**：将 `os-swim` 接地底保护收敛为仅在低于支撑面 `> maxStepHeight + 0.05 m` 时兜底，避免覆盖 `os-climb` 单级 `≤ 0.35 m` 指数平滑登阶过渡（实测单帧视觉位移峰值稳控在 `3.7 cm`）；
   - **扩展水中游动边界匹配 8.1× 地图**：将 `OCEAN_STAR.swimBounds` 从旧小图 `[-14.5, 14.5] × [-15.5, 11.5]` 扩至 `[-46, 46] × [-34, 46]`，全扩展浅滩与砂岩台地顶层均可自由三维游动；
   - **北珊瑚林灌丛密度再平衡**：开放 16 级砂岩阶梯扩大可走面积后，补充北珊瑚林林下灌丛散布，保持四生态带密度排序与 `[2.4, 7.5] /m²` 门禁全绿。

### 22.2 Mac Metal GPU 全量重拍（Hero / 横屏 / 竖屏 & 竖屏上浮 / 悬浮 / 下沉落地）

![竖屏 390x844 Mac GPU 四态总览：地面 / 上浮中 / 悬浮 / 下沉落地](./reference/oceanstar/shots/os-swim-portrait-4states.png)

| 视角 / 状态 | Mac Metal GPU 实拍存档 | 实测指标 | 结论 |
| --- | --- | --- | :---: |
| **Hero 全景 (`1280×720`)** | [ocean-star-hero-1280x720.png](./reference/oceanstar/shots/ocean-star-hero-1280x720.png) | `medSat = 0.458`（`ratio = 1.044 ≤ 1.250`）；5 区色相 Δ：`10.9° / 24.0° / 9.1° / 11.2° / 8.3°`（全 `≤ 25°`） | **PASS** |
| **横屏实玩 (`844×390`)** | [ocean-star-landscape-844x390.png](./reference/oceanstar/shots/ocean-star-landscape-844x390.png) | `mean = 128.67`、`p95 = 207.40`、`darkFrac = 0.00`、`calls = 130`、`tris = 1,350,226`、`heroH = 22.4%`、`FOV = 39°` | **PASS** |
| **竖屏实玩 (`390×844`)** | [ocean-star-portrait-390x844.png](./reference/oceanstar/shots/ocean-star-portrait-390x844.png) | `mean = 145.48`、`calls = 104`、`tris = 1,239,572`、`heroH = 22.8%`、`FOV = 54°`、冲刺/上浮/下沉 `56×56 px` 零重叠 | **PASS** |
| **竖屏上浮中 (`390×844`)** | [os-swim-ascend-390x844.png](./reference/oceanstar/shots/os-swim-ascend-390x844.png) | 离地 **`+3.525 m`**（`vy = +1.850 m/s`）、`21` 粒菲涅尔气泡尾迹、左上 `上浮中 · +3.7m`、`calls = 103`、`camY = 5.47 m` | **PASS** |
| **竖屏悬浮 (`390×844`)** | [os-swim-hover-390x844.png](./reference/oceanstar/shots/os-swim-hover-390x844.png) | 离地 **`+3.928 m`**（`vy = 0.000 m/s`、`hoverBobY = +7.1 cm`）、`9` 粒微气泡、左上 `水中悬浮 · +3.9m`、`calls = 102` | **PASS** |
| **竖屏下沉落地 (`390×844`)** | [os-swim-descend-land-390x844.png](./reference/oceanstar/shots/os-swim-descend-land-390x844.png) | 稳落海床（`y = 0.113 m`，误差 **`0.00 cm`**、`grounded = true`）、`10` 团沙尘 + `27` 粒气泡尾迹、自动恢复地面行走 | **PASS** |
| **全门禁总验** | — | `tsc --noEmit`、`build-tests.sh`、`52/52` 单测、`npm run build`、`e2e/smoke.mjs`（`SMOKE OK`）、`measure-look.mjs`（`LOOK OK`）全绿 | **PASS** |

---

## 23. A38 画质精修三项：② 明暗层次 · ③ 材质分类 · ⑦ 后期（`os-post` 车道）

按 `docs/DIRECTIVES.md` A38 要求，在同一机位（`ref4-hero`，`1280×720` 无 HUD）下逐项落地 **② 明暗层次**、**③ 材质分类**、**⑦ 后期**，每项均留存前后并排对照截图与实测像素/色彩数值，并同步写入单测、`e2e/smoke.mjs` 与 `scripts/measure-look.mjs` 机器断言。

### 23.1 三项落地明细

1. **② 明暗层次（远景提亮+雾化 · 中景中调 · 前景压暗框架）**：
   - **远景提亮与雾化**（[fogRig.ts](../src/render/assets/ocean-star/fogRig.ts)、[landmarks.ts](../src/render/assets/ocean-star/landmarks.ts)、[materials.ts](../src/render/assets/ocean-star/materials.ts)）：抬升远景青紫蓝散射雾（`fogMidColor: 0x4298ee`、`fogFarColor: 0x4c94ea`）与第 2–4 层远山脊（`ridgeMid` / `ridgeFar` / `ridgeAbyss`）垂直渐变与雾化倍率（`fogScale 1.24 / 1.52`），拉开远景空气透视。
   - **中景中调**：保留中央珊瑚浅滩（`orange-coral`、`sandstone-terrace`、`emblem-slab` 与湿沙中景池）清晰受光与 Snell 亮池，`midLuma` 稳定在 `114.6`。
   - **前景压暗框架与深部暗位**（[materials.ts](../src/render/assets/ocean-star/materials.ts) `fgFrameRock` / `fgFrameSeagrass`、[ocean-star.ts](../src/render/ocean-star.ts)、[glb-loader.ts](../src/render/assets/ocean-star/glb-loader.ts)）：新增压暗前景礁岩与摇曳前景海草框架实例（`fg-frame-rocks-instanced` ×10 + `fg-frame-seagrass-instanced` ×18 + 南缘前景岩转暗，仅 `+4 calls`、零阻挡主通道与相机射线）、海床近景顶部礁檐阴影衰减，以及放开 `cave-glow` 洞口深部暗底（`albedoFloor: 0.012`），令 `darkFrac` 从 `0.00%` 升至 **`4.03%`**（目标 `2–6%`）、前景区域平均亮度较中景低 **`18.92% ≥ 12%`**，整体 `meanLuma = 124.22` 保持在 `110–215`。
2. **③ 材质分类（5 类独立预设 + 着色器真实现）**：
   - 在 [materials.ts](../src/render/assets/ocean-star/materials.ts) 建立并导出 `MATERIAL_CLASS_PRESETS`（纯数据定义同步在 [src/game/ocean-star.ts](../src/game/ocean-star.ts) `OCEAN_STAR_MATERIAL_CLASSES` 供无 `three` 依赖单测直接断言），同时接入所有程序化材质与全部 20 件 Tripo GLB + CC0 贝壳（[glb-loader.ts](../src/render/assets/ocean-star/glb-loader.ts)）：

| 材质类别 (`id`) | 粗糙度 `roughness` | 金属度 `metalness` | 边缘光 `rimStrength` / `rimPower` | 高光 `specStrength` | 专属光学着色器实现 | 覆盖资产 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| **`coral`（珊瑚）** | `0.82` | `0.02` | `0.36` / `2.6` | `0.06` | 哑光漫反射 + 暖色背光/包裹次表面透光（`subsurfaceStrength = 0.44`） | `smallCoral*`、`coral-orange/pink/purple/blue`、`blob-green`、`mushroom-pink`、`starfish` |
| **`shell`（贝壳）** | `0.18` | `0.28` | `0.48` / `4.2` | `0.46` | 低粗糙珍珠母高光 + 视角薄膜虹彩干涉（`iridescenceStrength = 0.54`） | CC0 `lambis_shell.glb`、`mats.shell`、`crystal.glb` |
| **`rock`（岩体）** | `0.90` | `0.00` | `0.18` / `3.4` | `0.10` | 高粗糙岩石微面 + 曲率/ARM 缝隙 AO 强化（`creviceAoStrength = 0.64`）+ 棱边磨损 | `boulder*`、`pebble`、`fgFrameRock`、`sandstoneTerrace`、`caveApron`、`rock-pitted-*`、`stone-emblem`、`cave-glow`、`plateau-*`、`stairs`、`arch-*` |
| **`sand`（沙地）** | `0.62` | `0.05` | `0.12` / `3.0` | `0.28` | 高频视角石英沙粒闪点（`grainStrength = 0.24`）+ 湿区低粗糙高光与菲涅尔（`wetSpecStrength = 0.44`） | 4 层高度场海床地形 `ground` |
| **`seagrass`（海草）** | `0.46` | `0.08` | `0.42` / `2.1` | `0.16` | `THREE.DoubleSide` 双面翻转法线 + 强烈背光叶片透光（`translucencyStrength = 0.56`）+ 顺流摆动 | `grass`、`seagrass`、`fgFrameSeagrass`、`seaweed-green.glb` |

3. **⑦ 后期管线升级（DOF + 8% 暗角 + 分离色调色彩分级 + Bloom 阈值微调 + 三档降级）**：
   - 在 [src/render/postprocess.ts](../src/render/postprocess.ts) 升级 `OceanStarPostPipeline`：
     - **轻微近/远景 DOF**：集成在深度感知通道 `DepthAwareOutlineAndDofPass` 中（复用场景 `DepthTexture`，零 WebGL2 反馈环），中景焦平面 `6.2–32.0 m` 保持 100% 锐利，近景 `< 6.2 m` 与远景 `> 32.0 m` 柔和散景（`high` 8-tap 黄金角散景 `2.15 px` / `medium` 4-tap `1.25 px` / `low` 关闭）。
     - **Bloom 阈值微调**：`high` 档微调至 `threshold = 0.96 / strength = 0.16 / radius = 0.42`（`medium` 档 `0.99 / 0.12 / 0.36`），精准点亮水面 Snell 窗高光、青色符文与洞口粉晶且不洗白中调。
     - **阴影偏青紫 + 高光偏暖色彩分级 & 8% 暗角**：新增 `ColorGradeVignetteShader`（紧随 `OutputPass` 之后），暗部引入青紫冷调偏移（并保护极暗缝隙不发灰）、暖/中性高光叠加金色暖调（不使青蓝水面发绿），并叠加平滑椭圆 **8% 暗角**（`vignetteStrength = 0.08`）。
     - **三档画质降级无报错**：`high`（Outline + Full DOF + Bloom + SMAA + ACES + Grade/8% Vignette，`DPR ≤ 2`、`Shadow 1024`）↔ `medium`（Outline + Lite DOF + Bloom + ACES + Grade/8% Vignette + FXAA，`DPR ≤ 1.5`、`Shadow 512`）↔ `low`（直出渲染 + ACES，`DPR ≤ 1`、关闭后处理与实时 ShadowMap 保留接触 AO），实时切换零 JS/WebGL 报错。

### 23.2 逐项前后对照截图（同一机位 `ref4-hero`，`1280×720`）

- **总前后对照（Baseline → A38 ②+③+⑦ Final）**：
  ![Baseline vs Final A38 ②+③+⑦](./reference/oceanstar/shots/os-post-cmp-overall.png)
- **分项 1：② 明暗层次（Baseline → After ② Values）**：
  ![Before vs After ② 明暗层次](./reference/oceanstar/shots/os-post-cmp-values.png)
- **分项 2：③ 材质分类（After ② Values → After ②+③ Materials）**：
  ![Before vs After ③ 材质分类](./reference/oceanstar/shots/os-post-cmp-materials.png)
- **分项 3：⑦ 后期（After ②+③ Materials → After ②+③+⑦ Post）**：
  ![Before vs After ⑦ 后期](./reference/oceanstar/shots/os-post-cmp-post.png)

### 23.3 逐阶段实测数值对照表（同机位 `1280×720` + 实玩横屏 `844×390`）

| 阶段 | 单帧存档 (`1280×720`) | `meanLuma` (`110–215`) | `darkFrac` (`2–6%`) | 远/中/前亮度 (`bg / mid / fg`) | 前景低于中景 (`≥12%`) | 饱和度 `medSat` (`ratio ≤1.25`) | 5 区色相 Δ vs REF6（左岩 / 中珊瑚 / 右台地 / 湿沙 / 水面，均 `≤25°`） | `844×390` (`mean / darkFrac`) | `calls / tris` |
| --- | --- | ---: | ---: | :---: | ---: | :---: | --- | :---: | :---: |
| **0. 基线（Before）** | [os-post-0-baseline-1280x720.png](./reference/oceanstar/shots/os-post-0-baseline-1280x720.png) | `134.23` | `0.00%` (FAIL) | `160.9 / 111.5 / 140.7` | `-26.25%` (FAIL) | `0.455` (`1.038`) | `10.9° / 23.9° / 9.1° / 14.9° / 8.5°` (均值 `13.5°`) | `128.39 / 0.01%` | `123 / 1,322k` |
| **1. After ② 明暗层次** | [os-post-1-values-1280x720.png](./reference/oceanstar/shots/os-post-1-values-1280x720.png) | `122.60` | **`3.72%`** | `162.1 / 110.9 / 95.1` | **`+14.23%`** | `0.502` (`1.145`) | `10.3° / 23.1° / 7.5° / 18.2° / 8.5°` (均值 `13.5°`) | `120.02 / 2.12%` | `127 / 1,324k` |
| **2. After ③ 材质分类** | [os-post-2-materials-1280x720.png](./reference/oceanstar/shots/os-post-2-materials-1280x720.png) | `124.65` | **`3.84%`** | `162.3 / 112.4 / 98.5` | **`+12.37%`** | `0.491` (`1.120`) | `11.0° / 23.9° / 8.8° / 3.4° / 8.5°` (均值 `11.1°`) | `122.22 / 2.08%` | `127 / 1,324k` |
| **3. After ⑦ 后期（终版）** | [os-post-3-post-1280x720.png](./reference/oceanstar/shots/os-post-3-post-1280x720.png) | **`124.22`** | **`4.03%`** | **`162.6 / 114.6 / 92.9`** | **`+18.92%`** | **`0.483` (`1.100`)** | **`10.8° / 23.8° / 8.0° / 3.1° / 13.4°`** (均值 **`11.8°`**) | **`122.45 / 2.17%`** | **`127 / 1,324k`** |

### 23.4 自动化断言与全门禁验收

- **单测**（[src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)）：断言 5 类材质预设（`coral / shell / rock / sand / seagrass`）的 `roughness`、`metalness`、`rimStrength`、`rimPower`、`specStrength` 全部两两互不相同，且各自专属光学属性（珊瑚次表面透光、贝壳虹彩低粗糙、岩体高粗糙+缝隙 AO、沙地颗粒+湿区高光、海草双面透光）及后处理/前景框架布线完整。
- **E2E 冒烟**（[e2e/smoke.mjs](../e2e/smoke.mjs)）：实测 `1280×720` 同机位 `meanLuma ∈ [110, 215]`、`darkFrac ∈ [2%, 6%]`、前景平均亮度低于中景 `≥ 12%`；实测运行时 5 类材质预设参数互不相同且全部覆盖场景网格；实测 `high → medium → low → high` 三档后处理切换真渲染帧零报错。
- **外观门禁**（[scripts/measure-look.mjs](../scripts/measure-look.mjs)）：`844×390` 与 `1280×720` 双视口均校验 `mean ∈ [110, 215]`、`darkFrac ∈ [0.02, 0.06]`、`fg < mid ≥ 12%`、`satRatio ≤ 1.25`、5 区色相 Δ `≤ 25°`。

---

## 24. 色彩与饱和度收口（A39 / A40，`os-color` 车道）

针对用户原话 **「还有就是目前感觉画面整体过饱和 甚至有种毒蘑菇软件（手机性能测试软件的毒蘑菇）的既视感」**，严格仅调整**色彩与饱和度**（材质色板、着色器逐类钳位、距离去饱和、色彩分级、自发光与 Bloom、低饱和冷暖光照；零改动地形几何、相机参数与生态数量）。

### 24.1 六项核心落地要点

1. **全局降饱和（中位饱和度 ≤ REF6 × 0.95）**：
   - 在 [src/game/ocean-star.ts](../src/game/ocean-star.ts) 定义唯一真实源 `OCEAN_STAR_COLOR_SPEC` 与 `MATERIAL_SATURATION_CAPS`；
   - 将 [src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts)、[src/render/assets/ocean-star/glb-loader.ts](../src/render/assets/ocean-star/glb-loader.ts)、[src/render/assets/ocean-star/props.ts](../src/render/assets/ocean-star/props.ts)、[src/render/assets/ocean-star/landmarks.ts](../src/render/assets/ocean-star/landmarks.ts) 中高饱和粉紫/荧光青/电光蓝全面收敛为低饱和自然水下色板，消除“毒蘑菇”荧光紫与电光蓝观感；
   - `1280×720` 主视角中位饱和度由 `0.4576`（`ratio = 1.044`）降至 **`0.2488`（`ratio = 0.567 ≤ 0.950`）**，均值亮度基本持平（`134.00 → 133.13`）。
2. **逐类材质层饱和度钳位（珊瑚 ≤0.45、岩体 ≤0.30、沙地 ≤0.25、海草 ≤0.40）**：
   - 在 CPU 侧通过 `clampRgbHexSaturation()`（保色相、保亮度并含 8-bit 量化保护）对所有材质基底色与 GLB `tint / recolor / rim` 强制钳位，并在每个材质 `userData` 记录 `colorCategory` 与 `maxSaturation`；
   - 在 GPU 侧通过共享 GLSL 函数 `osClampSrgbSaturation()`（[src/render/assets/ocean-star/fogRig.ts](../src/render/assets/ocean-star/fogRig.ts)）在地形 4 层材质、三平面岩体材质、通用卡通材质、20 件 GLB 着色器及水下光照叠加层同步强制钳位；
   - 运行时审计 `42` 套材质 100% 达标（实测最大值：`coral = 0.449 ≤ 0.45`、`rock = 0.298 ≤ 0.30`、`sand = 0.200 ≤ 0.25`、`seagrass = 0.364 ≤ 0.40`）。
3. **距离去饱和（每 20m 向雾色方向去饱和 8%，远景接近雾色）**：
   - 在 [src/render/assets/ocean-star/fogRig.ts](../src/render/assets/ocean-star/fogRig.ts)（含全局 `ShaderChunk.fog_fragment` 补丁与自定义着色器 `buildUnderwaterHeightFogGlsl`）统一实现 `1 - 0.92^(d/20)` 距离去饱和并向低饱和海雾色（`uFogMidColor = 0x7c8fa2`、`uFogFarColor = 0x82909e`）平滑过渡；
   - 同目标长焦实测（`orange-coral` 固定核心生态带）：`10m = 0.416 > 30m = 0.240 > 52m = 0.221`，严格单调递减。
4. **自发光 ×0.7、Bloom 阈值上调/强度下调、禁大块荧光边缘**：
   - 全部 GLB 自发光（`stone-emblem`、`cave-glow`、`gate-ruin`、`plateau-round`、`cave-crystal`、`coral-blue`、`crystal`）及洞窟/符文点光源均乘 `OCEAN_STAR_COLOR_SPEC.emissiveScale = 0.7` 并柔和自发光色相；
   - [src/render/postprocess.ts](../src/render/postprocess.ts) 将 `UnrealBloomPass` 由 `(threshold=1.05, strength=0.14/0.11, radius=0.36)` 调整为 **`(threshold=1.28, strength=0.08/0.06, radius=0.24)`**，同时收紧全部菲涅尔边缘光曲线（`smoothstep(0.62, 0.95, 1 - ndv)`）并减半强度、去饱和边缘色，彻底杜绝大块荧光边缘。
5. **低饱和冷暖对比（暖金主光 + 冷蓝阴影）与色彩分级**：
   - 主方向光设为低饱和暖金（`0xf6e8ca`，色相 `41°`、饱和度 `0.180`），半球光/散射补光设为低饱和冷蓝（`0xb2cce0` / `0x6c8094` / `0x9eb6cc`，饱和度 `0.20–0.27`）；
   - 着色器冷阴影由高饱和钴蓝（`vec3(0.50, 0.72, 1.12) + vec3(0.008, 0.032, 0.098)`）改为先微降饱和再叠加低饱和冷灰蓝（`vec3(0.76, 0.84, 0.96) + vec3(0.012, 0.020, 0.034)`）；
   - 后处理管线新增 `OceanStarColorGradeShader`（暖金高光 / 冷蓝阴影微分离 + 柔和高饱和肩部压缩 `0.68 → 0.80`）。
6. **自动化门禁断言全覆盖**：
   - 单测（[src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)）与画面门禁（[scripts/measure-look.mjs](../scripts/measure-look.mjs) + [scripts/ref1-metrics.mjs](../scripts/ref1-metrics.mjs)）强制断言：中位饱和度比 `≤ 0.95`、逐类材质上限、远景去饱和单调、高饱和（`> 0.85`）像素面积 `≤ 2.0%`。

### 24.2 前后对照截图（左旧 · 右新）

#### 横屏 `1280×720`（`ref4-hero` 主视角，左旧右新）

![横屏 1280x720 色彩与饱和度前后对照（左旧右新）](./reference/oceanstar/shots/color-cmp-hero-1280x720.png)

#### 竖屏 `390×844`（移动端实玩视角，左旧右新）

![竖屏 390x844 色彩与饱和度前后对照（左旧右新）](./reference/oceanstar/shots/color-cmp-portrait-390x844.png)

### 24.3 前后实测指标与门禁汇总

| 指标 / 门禁项 | 目标要求 | 改前基线（旧） | 改后实测（新） | 结论 |
| --- | --- | ---: | ---: | :---: |
| 横屏 `1280×720` 中位饱和度比（vs REF6 `0.439`） | `≤ 0.950` | `0.4576`（`ratio 1.044`） | **`0.2488`（`ratio 0.567`）** | **PASS** |
| 横屏 `1280×720` 高饱和（`>0.85`）像素面积 | `≤ 2.00%` | `11.74%`（`p90 = 0.903`） | **`0.00%`（`p90 = 0.431`）** | **PASS** |
| 横屏 `844×390` 实玩亮度与高饱和像素 | `mean 110..215` / `>0.85 ≤ 2%` | `mean 128.67` / `>0.85: 10.38%` | **`mean 126.83` / `>0.85: 0.00%`** | **PASS** |
| 竖屏 `390×844` 实玩中位饱和度与高饱和像素 | `>0.85 ≤ 2.00%` | `medSat 0.390` / `>0.85: 7.21%` | **`medSat 0.202` / `>0.85: 0.00%`** | **PASS** |
| 逐类材质层饱和度上限（42 套材质审计） | 珊瑚 `≤0.45` / 岩体 `≤0.30` / 沙地 `≤0.25` / 海草 `≤0.40` | 无强制钳位 | **`0.449 / 0.298 / 0.200 / 0.364`** | **PASS** |
| 远景距离去饱和单调性（每 20m -8% 向雾色） | `sat(10m) > sat(30m) > sat(52m)` | 无距离去饱和 | **`0.416 > 0.240 > 0.221`** | **PASS** |
| 自发光缩放 & Bloom 参数 | `×0.7` / 阈值上调 / 强度下调 | `×1.0` / `thr=1.05, str=0.14` | **`×0.7` / `thr=1.28, str=0.08, rad=0.24`** | **PASS** |
| REF6 五区环形色相偏差 | 全部 `≤ 25°` | `10.9° / 24.0° / 9.1° / 11.9° / 8.4°` | **`7.1° / 22.2° / 10.1° / 0.4° / 1.2°`**（均值 **`8.2°`**） | **PASS** |
| 全量工程门禁 | `tsc` / `build-tests` / 单测 / `build` / `smoke` / `measure-look` | — | `54/54` 单测、`SMOKE OK`、`LOOK OK` 全绿 | **PASS** |

---

## 25. 海底金色日光与自然冷暖光照升级（A39 / A27 / A38，`os-sun` 车道）

针对用户原话 **「光照不是特别自然 感觉 而且没有太阳光金色那种颜色」**，严格限定改动范围为 **灯光 / 体积光 / 雾（[src/render/ocean-star.ts](../src/render/ocean-star.ts)）与光照相关着色（[src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts)）**（零触碰地形几何、UI、生态粒子），并将 5 项机器断言写入 [scripts/measure-look.mjs](../scripts/measure-look.mjs) 与 [src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)。

### 25.1 六项核心光照改动

1. **暖金主直射光与深度衰减**（`ocean-star.ts` + `materials.ts`）：
   - 主直射光由冷白 `#fff8ec` 改为暖金 **`#ffc472`**（位于 `#ffb85c ~ #ffcf8f` 区间），自水面偏上方向 `(-7.5, 29.0, 9.0)` 射入，强度由 `2.28 → 2.65` 并随水深（`uWaterSurfaceY = 16.5 m`）作 Beer-Lambert 衰减与上浮增亮，使金色日光成为主色源。
2. **暖金色体积光柱**（`materials.ts` `createGodRayMaterial`）：
   - 彻底告别纯青/纯白 `AdditiveBlending` 泛白光束，改为暖金渐变（`uColorSurface = #ffd676` → `uColorDeep = #f4aa3a`）+ `NormalBlending` 柔光体积散射；保留水面波纹轻摆（双频相位延迟顶点摆动 + 内部流光丝）、柔化边缘（`pow(ndv, 2.75) * smoothstep(0, 0.22, ndv)`）、近亮远淡（`distAtten` 两段衰减）与珊瑚/岩体深度遮挡。
3. **暖金焦散光斑 × 冷蓝紫阴影冷暖对比**（`materials.ts` 地形 / 分层岩体 / GLB / 通用卡通着色器）：
   - 利用 `MeshToonMaterial` 实时 `reflectedLight.directDiffuse` 识别真实投射阴影与受光面；受光沙地与岩体/台地顶面叠加流动暖金焦散光斑（`#ffd272 ~ #ffd87c`）与暖金湿沙高光/顶缘光；投射阴影、岩缝、洞窟与底面抑制焦散并转入深邃冷蓝紫（`B/R = 1.990`），形成清晰的冷暖明暗层次。
4. **水下散射分层与环境青蓝降比**（`ocean-star.ts` + `materials.ts`）：
   - 核心区半球环境光强度由 `1.22 → 0.80`（天光 `#42a8e4`、地反冷蓝紫 `#263274`）、补光 `0.50 → 0.34`（`#386ed8`）、环境反射强度 `0.80 → 0.56`，让金色主光主导受光面；水下 PMREM 与水面穹顶在 Snell 窗核心融入暖金透光、外围保留清澈青蓝全内反射，近水面偏暖亮、中远与深处自然过渡为青蓝水下散射雾，整体仍明确读作水下。
5. **柔和阴影（`PCFSoftShadowMap` + 半径）**（`ocean-star.ts`）：
   - 显式锁定 `THREE.PCFSoftShadowMap`（Three.js r187 统一软 PCF 管线），高档阴影贴图提至 `2048×2048`、`sun.shadow.radius = 4.5`、`bias = -0.0007`、`normalBias = 0.085`，阴影边缘自然柔化、无锯齿无悬浮。
6. **机器断言接入测试与门禁**（`scripts/measure-look.mjs` + `src/game/ocean-star.test.ts`）：
   - 在 `measure-look.mjs` 的 `1280×720` 主视角门禁新增光柱区 `R/B ≥ 1.15`、阴影区 `B/R ≥ 1.10`、水面到地面 5 帯亮度单调递减，叠加既有中位饱和度比 `≤ 1.25` 与 5 区色相偏差 `≤ 25°` 共同作为强阻断门禁；单测同步校验暖金主光色域、`PCFSoftShadowMap` + 阴影半径、暖金体积光色相与门禁接线。

### 25.2 横屏 `1280×720` 与竖屏 `390×844` 前后对照截图

#### 横屏 `1280×720` 前后对照（左：改前纯青环境光 ｜ 右：改后暖金日光 + 冷蓝紫阴影）

![横屏 1280x720 光照前后对照](./reference/oceanstar/shots/os-sun-cmp-landscape-1280x720.png)

#### 竖屏 `390×844` 前后对照（左：改前 ｜ 右：改后暖金体积光柱 + 沙地暖金焦散）

![竖屏 390x844 光照前后对照](./reference/oceanstar/shots/os-sun-cmp-portrait-390x844.png)

| 视图 | 改前存档 | 改后存档 | 并排对照 |
| --- | --- | --- | --- |
| **横屏 `1280×720`** | [os-sun-before-1280x720.png](./reference/oceanstar/shots/os-sun-before-1280x720.png) | [os-sun-after-1280x720.png](./reference/oceanstar/shots/os-sun-after-1280x720.png) | [os-sun-cmp-landscape-1280x720.png](./reference/oceanstar/shots/os-sun-cmp-landscape-1280x720.png) |
| **竖屏 `390×844`** | [os-sun-before-390x844.png](./reference/oceanstar/shots/os-sun-before-390x844.png) | [os-sun-after-390x844.png](./reference/oceanstar/shots/os-sun-after-390x844.png) | [os-sun-cmp-portrait-390x844.png](./reference/oceanstar/shots/os-sun-cmp-portrait-390x844.png) |

### 25.3 实测指标与门禁总表（Mac Metal GPU）

| 断言项 | 目标要求 | 改后实测结果 | 结论 |
| --- | --- | --- | :---: |
| **主直射光色域** | `#ffb85c ~ #ffcf8f` 暖金 | `#ffc472`（强度 `2.65` + 水深衰减） | **PASS** |
| **柔和阴影** | `PCFSoftShadowMap` + 柔化半径 | `PCFSoftShadowMap`、`2048×2048`、`radius = 4.5` | **PASS** |
| **光柱区 `R/B`** | `≥ 1.15` | **`1.251`**（`n = 5,871` 核心像素，`meanR = 215.6 / meanB = 172.4`） | **PASS** |
| **阴影区 `B/R`** | `≥ 1.10` | **`1.990`**（`n = 51,058` 阴影像素，`luma ≤ 83.5`） | **PASS** |
| **水面到地面亮度单调递减** | 5 帯严格递减 `b0 > b1 > b2 > b3 > b4` | **`[182.30 > 156.25 > 102.09 > 99.49 > 85.33]`**（降幅 `96.97`） | **PASS** |
| **中位饱和度比** | `≤ 1.25` | **`1.082`**（`0.474 / ref6 0.439`） | **PASS** |
| **5 区色相偏差（vs REF6）** | 全部 `≤ 25°` | 左岩 **`7.6°`** / 中珊瑚 **`18.8°`** / 右台地 **`7.8°`** / 湿沙 **`4.3°`** / 水面 **`4.3°`**（均值 **`8.6°`**） | **PASS** |
| **横/竖屏亮度与预算** | 横屏 `mean ∈ [110, 215]`、`calls ≤ 400`、`tris ≤ 1.5M` | 横屏 `mean = 121.80`（`p95 = 208.43`、`calls = 130`、`tris = 1.35M`）；竖屏 `mean = 131.96`（`calls = 104`、`tris = 1.24M`） | **PASS** |

---

## 26. A38 专项升级：④ 水中生活感、⑤ 水反射与岸线过渡、⑥ 镜头构图（`os-water` 车道）

围绕 A38 三项专项要求，在 `os-water` 分支按 ④ → ⑤ → ⑥ 顺序逐项落地并以同机位 `1280×720` 与竖屏 `390×844` 实拍留档对照（脚本 [scripts/shoot-a38-compare.mjs](../scripts/shoot-a38-compare.mjs)），全部渲染与几何数据统一由 [src/game/ocean-star.ts](../src/game/ocean-star.ts)（不 import `three`）驱动，着色器与实例化实现位于 [src/render/assets/ocean-star/props.ts](../src/render/assets/ocean-star/props.ts)、[src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts) 与 [src/render/ocean-star.ts](../src/render/ocean-star.ts)。

### 26.1 逐项技术方案

1. **④ 水中生活感（全 `InstancedMesh` 合批 + 错相动态）**：
   - **鱼群密度翻倍并分 3 个深度层**：原 4 群 44 条鱼扩编为 **6 群 98 条鱼（`2.23×` 原值）**，划分为 `shallow`（浅水层 `y ≈ 8.1–8.4 m`，32 条，浅海亮青背光着色）、`mid`（中水层 `y ≈ 4.6–5.8 m`，34 条，中层钴青礁鱼）、`deep`（深水层 `y ≈ 2.05–2.35 m`，32 条，近底深靛蓝礁鱼）三个显式深度层；每条鱼携带独立 `aFishParams`（相位/摆尾频/微色差/层号）在顶点着色器做正弦躯干-尾鳍波动，保留靠近惊散回队行为。
   - **飘浮水母（18 只 · 1 次 `InstancedMesh`）**：自定义花瓣伞盖 + 4 条分段触须几何（~136 tris/只），`NormalBlending` 半透明菲涅尔荧光着色器（青蓝/粉紫双色系），按个体相位驱动伞盖节律收缩、浮力上冲与触须相位滞后摆动。
   - **群游小鱼（100 条 · 5 群 · 1 次 `InstancedMesh`）**：紧凑 3D 菱形鱼体 + 叉尾（14 tris/条），沿 5 条礁石/浅滩/珊瑚冠紧致回环成群游动，顶点高频摆尾叠加侧身银青反光闪烁。
   - **海草 3 生态分带（`shallow-shoal` / `mid-meadow` / `deep-reef`）**：在遵循统一海流 `SEABED_CURRENT_DIR` 的基础上，为 3 条海草带配置独立生态着色、摆幅（`0.13 / 0.18 / 0.24`）、摆频（`1.18 / 0.98 / 0.82`）与行波相位差（`4.05 / 0.45 / 2.15 rad`）。
   - **悬浮藻类丝带（44 条 · 1 次 `InstancedMesh`）**：6 段渐细透光丝带（12 tris/条），顶点多频行波 S 形卷曲 + 顺流漂浮，各丝带严格错相。

2. **⑤ 水反射 + 湿沙→浅水→深水三段过渡 + 岸边泡沫带**：
   - **实时平面镜像反射层（`water-reflection-layer`，`384×216 RGBA WebGLRenderTarget`）**：每帧主渲染前由镜像反射相机（跨 `planeY = 7.2 m` 垂直镜像，跳过阴影与微粒、切换防反馈兜底贴图杜绝 WebGL2 feedback loop）将真实 3D 地标（橙珊瑚、蓝岩峭壁、砂岩阶梯、珊瑚林与远景山脊）渲染至离屏反射纹理；`waterSurfaceDome` 通过分辨率无关裁剪空间 UV `(u, 1-v)` 叠加 6 列波面法线折射扰动实时采样该反射纹理，令水面穹顶真实映出波纹扭曲的场景倒影而非纯程序噪声。
   - **湿沙 → 浅水 → 深水三段过渡与岸边泡沫带**：在海床四层 PBR 地形着色器中引入连续水深阶段场 `waterStageT`——Stage 1 湿沙（高耸受光暖金湿沙与微反光）、Stage 2 浅水（浅礁通道青绿水膜与微弱实时倒影光泽）、Stage 3 深水（深槽与外盆 Beer-Lambert 深海青蓝吸收），并在湿沙/浅水交界线及岩岸/砂岩台阶接缝处叠加顺水流呼吸脉动的蕾丝状有机海沫带（`foamBandMask`）。

3. **⑥ 镜头构图（默认机位下沉 0.3–0.5m + FOV 略收 + 前景岩体/珊瑚画框 + A28 不变量）**：
   - **默认机位与视野**：`OCEAN_STAR_CAMERAS.freePlay` 将 `eyeHeightOffset` 由 `1.52 m → 1.12 m`、`defaultPitch` 由 `0.09 → 0.088`、`fovLandscape` 由 `39° → 36.5°`（收窄 `2.5°`，仍在 `35–40°` 区间）、`fovPortrait` 由 `54° → 51°`（收窄 `3.0°`），`distLandscape/Portrait` 微调为 `8.55 / 5.85 m` 以维持主角屏高 `23.1% / 23.6%`（`18–25%` 区间）；实测默认机位高度较基线精确下降 **`0.381 m`（横屏）/ `0.389 m`（竖屏）**，严格落在 `0.30–0.50 m` 区间，视线由前景湿沙与主角自然仰望指向主地标 `orange-coral`（`NDC (-0.104, +0.101)`）。
   - **前景框架岩体/珊瑚（`foreground-frame-rock-coral`）**：于默认画面左下（`fg-frame-left`, `(-2.42, y, 10.15)`）与右下（`fg-frame-right`, `(2.78, y, 9.80)`）前景构筑层理礁岩 + 粉/紫/橙/青珊瑚簇作为自然画面框架，位于主角前方（`frameDepth 4.33 m < heroDepth 8.46 m`）、稳落视野边角（`NDC x ∈ [-1.302, -0.816]`），与主角包围盒零重叠且不遮挡视线；底座岩体注册入 `buildCameraObstacles` 保障自由绕行不穿模，同时避免在水平横移时触发虚假遮挡急拉（6s 行走镜头速度尖峰仅 `1.20× ≤ 3×`）。

### 26.2 每项前后对照截图（同机位 `1280×720` + 竖屏 `390×844`）

- **④ 水中生活感（Baseline vs After ④）**：
  - 横屏 `1280×720` 左右对照：[a38-cmp-4-life-1280x720.png](./reference/oceanstar/shots/a38-cmp-4-life-1280x720.png)（单图：[baseline](./reference/oceanstar/shots/a38-0-baseline-1280x720.png) → [after ④](./reference/oceanstar/shots/a38-4-life-1280x720.png)）
  - 竖屏 `390×844` 左右对照：[a38-cmp-4-life-390x844.png](./reference/oceanstar/shots/a38-cmp-4-life-390x844.png)（单图：[baseline](./reference/oceanstar/shots/a38-0-baseline-390x844.png) → [after ④](./reference/oceanstar/shots/a38-4-life-390x844.png)）

  ![A38 ④ 水中生活感 1280x720 前后对照](./reference/oceanstar/shots/a38-cmp-4-life-1280x720.png)

- **⑤ 水反射与岸线过渡（After ④ vs After ⑤）**：
  - 横屏 `1280×720` 左右对照：[a38-cmp-5-reflect-1280x720.png](./reference/oceanstar/shots/a38-cmp-5-reflect-1280x720.png)（单图：[before ⑤](./reference/oceanstar/shots/a38-4-life-1280x720.png) → [after ⑤](./reference/oceanstar/shots/a38-5-reflect-1280x720.png)）
  - 竖屏 `390×844` 左右对照：[a38-cmp-5-reflect-390x844.png](./reference/oceanstar/shots/a38-cmp-5-reflect-390x844.png)（单图：[before ⑤](./reference/oceanstar/shots/a38-4-life-390x844.png) → [after ⑤](./reference/oceanstar/shots/a38-5-reflect-390x844.png)）

  ![A38 ⑤ 水反射与岸线过渡 1280x720 前后对照](./reference/oceanstar/shots/a38-cmp-5-reflect-1280x720.png)

- **⑥ 镜头构图（After ⑤ vs After ⑥）**：
  - 横屏 `1280×720` 左右对照：[a38-cmp-6-camera-1280x720.png](./reference/oceanstar/shots/a38-cmp-6-camera-1280x720.png)（单图：[before ⑥](./reference/oceanstar/shots/a38-5-reflect-1280x720.png) → [after ⑥](./reference/oceanstar/shots/a38-6-camera-1280x720.png)）
  - 竖屏 `390×844` 左右对照：[a38-cmp-6-camera-390x844.png](./reference/oceanstar/shots/a38-cmp-6-camera-390x844.png)（单图：[before ⑥](./reference/oceanstar/shots/a38-5-reflect-390x844.png) → [after ⑥](./reference/oceanstar/shots/a38-6-camera-390x844.png)）

  ![A38 ⑥ 镜头构图 1280x720 前后对照](./reference/oceanstar/shots/a38-cmp-6-camera-1280x720.png)

### 26.3 逐阶段实测数值对照表（Mac Metal GPU）

| 阶段 | 视口 | Draw Calls | 三角面 (`tris`) | 主鱼群（层数 / 总数） | 群游小鱼 / 水母 / 藻带 / 海草带 | 气泡+微粒+生态漂浮总数 | 水面反射可见度（RT 覆盖 / 色差 Std / 穹顶像素差 / 可见占比） | 默认机位 Y / FOV / 主角屏高 |
| --- | --- | ---: | ---: | --- | --- | ---: | --- | --- |
| **0. 基线（Baseline）** | `1280×720` | `127` | `1,332,724` | `1 层 / 44 条` | `0 / 0 / 0 / 3 组(无分带)` | `510` | 无反射层（`0%`） | `2.366 m` / `39.0°` / `22.4%` |
| **0. 基线（Baseline）** | `390×844` | `104` | `1,239,572` | `1 层 / 44 条` | `0 / 0 / 0 / 3 组(无分带)` | `510` | 无反射层（`0%`） | `2.137 m` / `54.0°` / `22.8%` |
| **④ 水中生活感后** | `1280×720` | `128` (`+1`) | `1,336,712` (`+4k`) | **`3 层 / 98 条` (`2.23×`)** | **`100 / 18 / 44 / 3 生态带`** | **`572`** | 无反射层（`0%`） | `2.366 m` / `39.0°` / `22.4%` |
| **④ 水中生活感后** | `390×844` | `105` (`+1`) | `1,243,560` (`+4k`) | **`3 层 / 98 条` (`2.23×`)** | **`100 / 18 / 44 / 3 生态带`** | **`572`** | 无反射层（`0%`） | `2.137 m` / `54.0°` / `22.8%` |
| **⑤ 水反射 + 岸线后** | `1280×720` | `128` (`+0`) | `1,336,712` (`+0`) | `3 层 / 98 条` | `100 / 18 / 44 / 3 生态带` | `572` | **`100%` / `Std 36.14` / `Δmean 19.62, max 178` / `83.6%`** | `2.366 m` / `39.0°` / `22.4%` |
| **⑤ 水反射 + 岸线后** | `390×844` | `105` (`+0`) | `1,243,560` (`+0`) | `3 层 / 98 条` | `100 / 18 / 44 / 3 生态带` | `572` | **`100%` / `Std 26.45` / `Δmean 14.72, max 134` / `97.3%`** | `2.137 m` / `54.0°` / `22.8%` |
| **⑥ 镜头构图终版** | `1280×720` | **`135`** (`≤400`) | **`1,334,240`** (`≤1.5M`) | **`3 层 / 98 条`** | **`100 / 18 / 44 / 3 生态带`** | **`572`** | **`100%` / `Std 36.37` / `Δmean 20.20, max 178` / `91.8%`** | **`1.985 m (-0.381 m)` / `36.5° (-2.5°)` / `23.1%`** |
| **⑥ 镜头构图终版** | `390×844` | **`107`** (`≤400`) | **`1,243,880`** (`≤1.5M`) | **`3 层 / 98 条`** | **`100 / 18 / 44 / 3 生态带`** | **`572`** | **`100%` / `Std 27.35` / `Δmean 15.93, max 137` / `98.1%`** | **`1.748 m (-0.389 m)` / `51.0° (-3.0°)` / `23.6%`** |

### 26.4 A38 机器断言与全量门禁实测汇总

| 断言 / 门禁项 | 目标要求 | 实测结果 | 结论 |
| --- | --- | --- | :---: |
| **鱼群分层与密度** | 分层数 `= 3` 且总数 `≥ 2×44 = 88` | **`3` 层**（shallow 32 / mid 34 / deep 32）共 **`98` 条（`2.23×`）**；另含 100 条群游小鱼、18 只水母、44 条悬浮藻带、3 生态海草带（全错相动态） | **PASS** |
| **反射层存在与像素可检出** | 反射层存在、反映真实场景、像素可检出 + 三段过渡 + 岸边泡沫 | `water-reflection-layer` `384×216` 实时镜像 RT，`rtCoverage=100%`、`rtColorStd=36.37–37.80`、穹顶像素差 `Δmean=20.20–22.68 / max=178`、可见占比 **`90.7–91.8%`**（竖屏 `98.1%`）、`pixelDetectable=true` | **PASS** |
| **默认机位高度下降 & FOV 收窄** | 默认机位高度降 `0.30–0.50 m`、FOV 略收 | 横屏降 **`-0.381 m`**（`2.366→1.985 m`）、FOV `39°→36.5°`；竖屏降 **`-0.389 m`**（`2.137→1.748 m`）、FOV `54°→51.0°` | **PASS** |
| **前景框架在视野内且不挡主角** | 框架遮挡物在 FOV 内、位于前景且不挡主角、视线指向主地标 | `fg-frame-left` `inFov=true`、`isForeground=true`（`4.33 m < 8.46 m`）、`blocksHero=false`、`heroOverlap=false`、`orange-coral` 位于中心视线 `NDC (-0.104, +0.101)` | **PASS** |
| **A28 相机 6 项不变量** | 不穿模 `≥0.35 m`、XY/Y 阻尼、遮挡回退 `≥12%`、模式切换恢复跟随 | `minClear=0.430 m ≥ 0.35 m`、`stepΔY=0.037 m`、`camSpike=1.20× ≤ 3×`、`stop@0.4s=0.000 m`、`orbitDrift=0.000 m`、`occVis≥62%`、`overrideEscape=ok` | **PASS** |
| **全量 6 项工程与画质门禁** | `tsc` / `build-tests` / `node --test` / `build` / `smoke` / `measure-look` | `tsc --noEmit` 0 错、`56/56` 单测全绿、`npm run build` PASS、`e2e/smoke.mjs` **`SMOKE OK`**、`SEER_FAST=1` & 全量 `measure-look.mjs` **`LOOK OK`**（`satRatio=1.031 ≤ 1.250`、5 区色相 Δ `10.2°/23.0°/8.5°/21.6°/6.5°` 全 `≤ 25°`） | **PASS** |

---

## 27. Round 4 三车道总合入与 Mac GPU 实拍验收（`ocean-star-round4`：`os-color` + `os-sun` + `os-water`）

基于 `origin/ocean-star-round3` 依次无损合入 `origin/os-color`（A40 降饱和/逐类钳位/距离去饱和/色彩分级）、`origin/os-sun`（A39 暖金主光/暖金光柱/冷蓝紫阴影/柔和 PCF 阴影）与 `origin/os-water`（A38 ④ 水中生活感、⑤ 实时平面水反射与三段岸线泡沫、⑥ 低机位构图与前景画框），完整保留全部三方功能、历史轮次记录及全部机器断言。

### 27.1 语义融合：「暖金主光但低饱和」协同架构

1. **金色来自色相而非高饱和**（[src/render/ocean-star.ts](../src/render/ocean-star.ts) + [src/render/assets/ocean-star/materials.ts](../src/render/assets/ocean-star/materials.ts)）：
   - 主方向光取暖金色域低饱和端 **`#ffcf8f`**（色相 `34.3°`，强度 `2.55` + 水深 Beer-Lambert 衰减），配合 `PCFSoftShadowMap`（`2048×2048`、`radius = 4.5`）与低饱和冷灰蓝半球环境光（`0xb2cce0` / `0x5c6d88`，强度 `0.84`）、散射补光（`0x9eb6cc`，强度 `0.34`），让暖金直射光主导受光面、阴影保持自然冷蓝紫。
   - 体积光柱采用 `NormalBlending` 柔光暖金香槟渐变（`uColorSurface = #edd598`、`uColorDeep = #dab97a`、`uOpacity = 0.52`），在清澈海水中呈现丝绸般暖金光束（`godRay R/B = 1.261 ≥ 1.150`）且不制造高饱和刺眼黄条（全屏高饱和 `>0.85` 像素仅 **`0.20% ≤ 2.00%`**）。
2. **逐类材质钳位 + 距离去饱和 + 后处理色彩分级补偿**（[src/render/postprocess.ts](../src/render/postprocess.ts) + [src/game/ocean-star.ts](../src/game/ocean-star.ts)）：
   - 材质层保留 100% 逐类饱和度上限（`coral ≤ 0.45`、`rock ≤ 0.30`、`sand ≤ 0.25`、`seagrass ≤ 0.40`），同时为 `os-water` 新增的 3 生态海草带（`seagrassShallow/Mid/Deep`）、水母与悬浮藻带接入低饱和水下色板与分类审计；远景保持 `8%/20m` 单调距离去饱和向柔和灰蓝海雾（`0x7496b8` / `0x7692b2`）过渡。
   - 补偿调色集中在后处理 `OceanStarColorGradeShader` 色彩分级层完成：暖金高光微调 `(1.045, 1.012, 0.945)` × 冷蓝紫阴影微调 `(0.915, 0.968, 1.080)` × 全局饱和度克制 `uGlobalSat = 0.95` × 柔和饱和肩部 `0.64 → 0.78`，并保持 Bloom `(threshold = 1.28, strength = 0.08/0.06, radius = 0.24)` 与自发光 `×0.7`，使 `os-color` 与 `os-sun` 协同而非互相抵消。
3. **三方生态、水反射与镜头构图无损共存**：
   - `waterSurfaceDome` 同时承载 `os-water` 实时 `384×216` 平面反射纹理（`reflVis = 91%`）、`os-sun` Snell 窗暖金太阳光核与 `os-color` 柔和饱和上限（`≤ 0.58`）；海床着色器完整保留湿沙 → 浅水 → 深水三段过渡、岸边蕾丝泡沫带、暖金焦散、冷蓝紫阴影与每层饱和度钳位。

### 27.2 Mac Metal GPU 全套实拍与 REF5/REF6 三栏对照

#### REF5 ｜ REF6 ｜ Round 4 三栏对照（`2880×540`）

![REF5 / REF6 / Round 4 三栏对照](./reference/oceanstar/shots/round4-ref5-ref6-cmp.png)

#### 竖屏 390×844 四态游动实拍（海床待机 / 上浮中 / 水中悬浮 / 下沉落地）

![Round 4 竖屏四态游动实拍](./reference/oceanstar/shots/os-swim-portrait-4states.png)

| 画面 / 门禁项 | 存档链接 | Round 4 实测结果（Mac Metal GPU） | 结论 |
| --- | --- | --- | :---: |
| **主视角 Hero (`1280×720`)** | [ocean-star-hero-1280x720.png](./reference/oceanstar/shots/ocean-star-hero-1280x720.png) | `medSat = 0.240 / ref6 0.439`（**`ratio = 0.547 ≤ 0.950`**）、`highSat = 0.20% ≤ 2.00%`、5 区色相 Δ **`2.2° / 23.9° / 4.4° / 20.3° / 4.7°`**（均值 `11.1°`，全 `≤ 25°`） | **PASS** |
| **金色日光与冷暖光照门禁** | [round4-ref5-ref6-cmp.png](./reference/oceanstar/shots/round4-ref5-ref6-cmp.png) | 光柱 **`R/B = 1.261 ≥ 1.150`**、阴影 **`B/R = 1.456 ≥ 1.100`**、5 帯垂直亮度单调递减 **`[175.58 > 147.39 > 107.61 > 104.40 > 82.97]`**、`PCFSoftShadowMap` `radius = 4.5` | **PASS** |
| **逐类钳位与距离去饱和** | — | `coral = 0.449 ≤ 0.45`、`rock = 0.298 ≤ 0.30`、`sand = 0.200 ≤ 0.25`、`seagrass = 0.364 ≤ 0.40`（`42` 套材质）；距离去饱和 **`10m = 0.322 > 30m = 0.244 > 52m = 0.090`**；`emissive = 0.7`、`bloom(1.28, 0.08, 0.24)` | **PASS** |
| **横屏实玩 (`844×390`)** | [ocean-star-landscape-844x390.png](./reference/oceanstar/shots/ocean-star-landscape-844x390.png) | `mean = 121.46`、`p95 = 204.63`、`darkFrac = 0.00`、`highSat = 0.28%`、`calls = 137`、`tris = 1,354,326`、`FOV = 36.5°`、`heroH = 23.1%`、`camDrop = -0.381 m` | **PASS** |
| **竖屏实玩 (`390×844`)** | [ocean-star-portrait-390x844.png](./reference/oceanstar/shots/ocean-star-portrait-390x844.png) | `mean = 135.52`、`p95 = 213.01`、`darkFrac = 0.00`、`highSat = 0.38%`、`calls = 107`、`tris = 1,243,880`、`FOV = 51.0°`、`heroH = 23.6%` | **PASS** |
| **竖屏上浮中 (`390×844`)** | [os-swim-ascend-390x844.png](./reference/oceanstar/shots/os-swim-ascend-390x844.png) | 离地 **`+3.865 m`**（`vy = +1.850 m/s`、`camY = 5.42 m`）、左上 `上浮中 · +3.9m`（实拍 `+4.1m`）、可见水面实时珊瑚倒影与气泡尾迹、`calls = 106` | **PASS** |
| **竖屏水中悬浮 (`390×844`)** | [os-swim-hover-390x844.png](./reference/oceanstar/shots/os-swim-hover-390x844.png) | 离地 **`+4.301 m`**（`vy = 0.000 m/s`）、左上 `水中悬浮 · +4.3m`、水面折射波纹倒影 + 暖金光柱 + 水母群同框、`calls = 105` | **PASS** |
| **竖屏下沉落地 (`390×844`)** | [os-swim-descend-land-390x844.png](./reference/oceanstar/shots/os-swim-descend-land-390x844.png) | 稳落海床（`y = 0.113 m`、`grounded = true`）、海床焦散 + 岸边蕾丝泡沫清晰、自动恢复地面行走、`calls = 108` | **PASS** |
| **全量工程与画面门禁** | — | `tsc --noEmit`、`build-tests.sh`、`60/60` 单测、`npm run build`、`e2e/smoke.mjs`（`SMOKE OK`）、`SEER_FAST=1` & 全量 `measure-look.mjs`（`LOOK OK`）全绿 | **PASS** |


---

## 27. Round 5 三车道总合入与 Mac GPU 实拍验收（`ocean-star-round5`：`os-q1` + `os-q2` + `os-diag`）

基于 `origin/ocean-star-round4` 依次无损合入 `origin/os-q1`（地形与材质大改 #01/#02/#03/#04/#06/#10 + 6 件高面数 GLB 资产替换）、`origin/os-q2`（GLSL3 体积光柱加色混合 + 深度软交 + 6 步阴影截断 / 48.6° Snell 窗与 TIR 平面倒影 / 12-sample 靛蓝 SSAO / 2-tap 彩色轮廓线 + 8-tap 景深 DOF / 4096 全图阴影）与 `origin/os-diag`（竖屏相机安全框与遮挡求解强化 + 远景岩体层理/高分辨率地平线/光柱水面羽化修复），完整保留全部三方改动、历史轮次记录及全部机器断言。

### 27.1 三方语义融合要点

1. **光柱加色混合 × q1 材质自定义 × diag 水面羽化**：保留 `os-q2` GLSL3 `AdditiveBlending` + `VolumetricGodRayPass`（Layer 2）+ 场景 `DepthTexture` 软交与 6 步 `sampler2DShadow` 阴影截断，同时融进 `os-diag` 的 `uWaterSurfaceY` 水面羽化与多丝束轮廓柔化（消除 `+10m/+12m` 悬浮平顶截断）和指数强度压缩（防止过曝纸带感），并与 `os-q1` 材质色彩校准及 `uGlobalSat = 1.22` 分级一致。
2. **diag 相机安全框 × A28 既定不变量并存**：保留 `os-diag` 的地形脊线扫掠（`sweepCameraTerrainCrest`）、低障碍优先抬升、双向（正向+反向）地标网格射线检测、`minFrameDist` + 紧角 FOV 补偿、轨道逃逸候选与屏幕分析安全框（`minFeetNdcY` / `maxHeadNdcY` / `maxAbsNdcX`），与 A28 六大不变量（`minClear ≥ 0.35m`、步进 `ΔY` 平滑、停步收敛、无轨道漂移、遮挡可见度、模式切换逃逸）完全共存。
3. **q1 6 件高面数 GLB × diag 远景岩体层理 × 零像素条纹不变量**：6 件高面数 GLB（`rock-pitted-a` / `coral-orange` / `stone-emblem` / `plateau-a` / `cave-glow` / `stairs`，均 `≥ 11,800 tris`）同步更新并通过 `glb-loader` 与单测断言；将 `os-diag` 远景悬崖阴影/雾后岩体层理颗粒改用 `os-q1` 的连续 `osSmoothNoise`（彻底杜绝 `osHash21(floor(...))` 体素条纹与 `fwidth(geomN)` 低模线框）；同时合并 `os-q1` 三尺度域扭曲有机沙纹 + 1024px Voronoi 焦散、`os-diag` 陡坡三平面岩层映射 + 10 行阶梯海崖烘焙曲率、与 `os-q2` 全图 4096 阴影与冷靛暗部托底。

### 27.2 Mac Metal GPU 全套实拍与 REF5/REF6 三栏对照

#### REF5 ｜ Round 5 (`q1 + q2 + diag`) ｜ REF6 三栏对照

![REF5 / Round 5 / REF6 三栏对照](./reference/oceanstar/shots/round5-ref5-ref6-cmp.png)

#### 四生态带实拍（Core / North / East / South）

![Round 5 四生态带实拍](./reference/oceanstar/shots/biome-4zone-cmp.png)

| 画面 / 门禁项 | 存档链接 | Round 5 实测结果（Mac Metal GPU） | 结论 |
| --- | --- | --- | :---: |
| **主视角 Hero (`1280×720`)** | [ocean-star-hero-1280x720.png](./reference/oceanstar/shots/ocean-star-hero-1280x720.png) | `medSat = 0.303 / ref6 0.439`（**`ratio = 0.692 ≤ 0.950`**）、`highSat = 0.50% ≤ 2.00%`、5 区色相 Δ **`0.7° / 8.5° / 9.9° / 22.8° / 3.9°`**（均值 `9.2°`，全 `≤ 25°`） | **PASS** |
| **金色日光与冷暖光照门禁** | [round5-ref5-ref6-cmp.png](./reference/oceanstar/shots/round5-ref5-ref6-cmp.png) | 光柱 **`R/B = 1.195 ≥ 1.150`**、阴影 **`B/R = 1.702 ≥ 1.100`**、5 带垂直亮度严格单调 **`[168.37 > 149.37 > 104.21 > 103.34 > 88.12]`**、`4096×4096` 全图软阴影 + 12-tap 靛蓝 SSAO | **PASS** |
| **地形/材质/高面数资产断言** | [round5-rock-closeup-1280x720.png](./reference/oceanstar/shots/round5-rock-closeup-1280x720.png) | Voronoi 1024px 焦散过曝 **`0.01% ≤ 5.00%`**、岩体体素条纹 `meanVertDiff = 4.73 ≤ 6.0` / `highJump = 1.52% ≤ 2.5%`、3 尺度域扭曲沙纹、`coralSSS = 11`、贝壳虹彩（`str=0.44, ior=1.38, 380nm`）、6 件高面数 GLB（`min = 11,800 tris`） | **PASS** |
| **横屏实玩 (`844×390`)** | [ocean-star-landscape-844x390.png](./reference/oceanstar/shots/ocean-star-landscape-844x390.png) | `mean = 120.97`、`p95 = 207.76`、`darkFrac = 0.00`、`highSat = 0.56%`、`calls = 169`、`tris = 2,043,266`、`FOV = 36.5°`、`heroH = 23.1%`、`ao = 432` | **PASS** |
| **竖屏实玩 (`390×844`)** | [ocean-star-portrait-390x844.png](./reference/oceanstar/shots/ocean-star-portrait-390x844.png) | `mean = 130.36`、`p95 = 216.10`、`darkFrac = 0.00`、`highSat = 0.97%`、`calls = 138`、`tris = 1,842,284`、`FOV = 51.0°`、`heroH = 23.1%` | **PASS** |
| **抬头水面 (`1280×720`)** | [round5-lookup-water-1280x720.png](./reference/oceanstar/shots/round5-lookup-water-1280x720.png) | 48.6° 物理 Snell 窗通透清晰 + 窗外暗宝石蓝 TIR 平面镜反射真实阶梯与珊瑚（零窗内油泥重影） | **PASS** |
| **悬浮 +10m (`1280×720`)** | [round5-hover-10m-1280x720.png](./reference/oceanstar/shots/round5-hover-10m-1280x720.png) | 角色稳悬 `+10m`，体积光柱近水面自然羽化消融（无平顶截断），底部珊瑚与远景山脊清晰入画 | **PASS** |
| **四生态带 (`1280×720`)** | [biome-4zone-cmp.png](./reference/oceanstar/shots/biome-4zone-cmp.png) | Core / North / East / South 四区色相、密度与光照氛围分化清晰，东断崖冷靛暗部无 `#000` 死黑 | **PASS** |
| **岩体近景 (`1280×720`)** | [round5-rock-closeup-1280x720.png](./reference/oceanstar/shots/round5-rock-closeup-1280x720.png) | 高面数符文石正面青蓝光符 + 多孔崖体零体素条纹 + 珊瑚逆光 SSS + 半埋虹彩贝壳 + Voronoi 焦散 | **PASS** |
| **远景平视 (`1280×720`)** | [round5-far-level-1280x720.png](./reference/oceanstar/shots/round5-far-level-1280x720.png) | 360° 多层阶梯海崖与岩拱门具备真实层理起伏与雾后肌理，远景光柱柔边无硬边纸片感 | **PASS** |
| **diag 专项门禁 (`diag-verify.mjs`)** | [diag-after](./reference/oceanstar/shots/diag-after/after-c1-pitch-walk.png) | 8s 竖屏连续审计 `heroH=[17.9%..27.0%]`、`minClear=1.136m`、`pixelVis=85.0%–99.0%`、远景 Sobel 比 `93.6% / 69.6% ≥ 60%`、`maxFlat=3.10% / 1.35% ≤ 8%`、光柱边缘硬度 `p95=0.0613 / 0.0158 ≤ 0.15`（**`DIAG_VERIFY OK`**） | **PASS** |
| **全量工程与画面门禁** | — | `tsc --noEmit`、`build-tests.sh`、`62/62` 单测、`npm run build`、`e2e/smoke.mjs`（`SMOKE OK`）、`SEER_FAST=1` & 全量 `measure-look.mjs`（`LOOK OK`）、`e2e/diag-verify.mjs`（`DIAG_VERIFY OK`）全绿 | **PASS** |

---

## 28. A47 台阶延伸至水面 + 远景真地形几何改造（分支 `os-stairs`）

针对用户 2026-12-08 真机反馈（[2026-12-08-stairs-1.jpg](./reference/oceanstar/feedback/2026-12-08-stairs-1.jpg)、[2026-12-08-stairs-2.jpg](./reference/oceanstar/feedback/2026-12-08-stairs-2.jpg)，见 `docs/DIRECTIVES.md` **A47**），在不改动主角赛尔模型、不做任何减面的前提下完成两项核心改造：

### 28.1 改造要点

1. **砂岩阶梯连续向上延伸至水面（`src/game/ocean-star.ts` + `src/render/assets/ocean-star/landmarks.ts` + `src/render/ocean-star.ts`）**：
   - 将 `SANDSTONE_TERRACE_TIERS` 从原 `16` 级（止步 `y = 5.39m`，上方为不可走的大块装饰台阶）连续加高至 **`47` 级全可行走阶梯**，单级踢高严格 `≤ 0.33m`（`≤ 0.35m` 自动上阶上限）、踏深 `≥ 0.54m`，一路攀升至 **`y = 15.48m` 顶部观水/入水口平台**（距水面穹顶 `waterSurfaceY = 16.50m` 仅差 **`1.02m ≤ 1.5m`**）。
   - 沿阶梯中心线 `relU` 参数化重建整块一体成型砂岩体（`96×264` 精细砌块网格），双侧一体雕刻连续石护栏/防滑矮墙与间隔石墩（边缘防护），外侧以宽幅阶梯岩体护肩直接扎入海床下 `y = -2.4m` 并与东北侧地形山体无缝融合（绝不悬空）；顶部平台留设双水晶石柱入水口缺口，抬眼即见头顶 48.6° Snell 亮区与水面波纹及阶梯倒影。
   - 物理碰撞体与护栏、护肩及顶平台后背岩崖 1:1 对齐，同时清除原阻挡中段平台的围栏巨石，实现海底入口至 `y = 15.48m` 顶平台连续步行零卡死（`maxStall = 0.00s`），全图 flood-fill 可达高度达 `15.48m` 且零边界泄漏（`escapedEnclosureCount = 0`）。
2. **远景山体彻底告别零厚度卡片/折纸带，全面改用真地形体块 + 真实 GLB 岩峰与碎石坡脚**：
   - 删除原薄壁折纸条带构造器 `buildSculptedRidgeStrip`、`buildRadialSculptedRidgeArc` 及原 `192` 面单层薄片 `createUnderwaterAbyssalBasin`。
   - 新建统一二维高度场体积山体地形构造器 `buildVolumetricTerrainMountainBlock` / `buildVolumetricRadialTerrainRing` + 四边封闭裙边 `appendTerrainBlockSkirts`：为 `ridge-layer-1..4` 与 `horizon-ring-1..4` 以及外围深海盆地生成纵深 `26m–64m` 的真实 3D 山脉地形网格（多尺度域扭曲山峰/支脉、水平岩层阶地层理、前后凹型塌坡护裙、连续二维解析法线消除纸片白边）。
   - 在外围山体近中两层叠加 **`21` 座真实 GLB 岩峰/台地资产**（`rock-pitted-b.glb` + `plateau-a.glb` 实例化，深扎山体不浮空）与 **`51` 块碎石坡脚岩块**（`distant-talus-scree-instanced`），远景三层均有实体 3D 网格，全场景面积 `> 200㎡` 且厚度 `≤ 0.25m`（含厚度 `= 0`）的背景几何数量严格为 **`0`**。

### 28.2 竖屏 `390×844` 与横屏 `1280×720` 前后对照

- **横屏 `1280×720` 主视角（Hero REF1，Before vs After）**：
  - 对照图：[a47-cmp-hero-1280x720.png](./reference/oceanstar/shots/a47-cmp-hero-1280x720.png)（[before](./reference/oceanstar/shots/a47-before-hero-1280x720.png) → [after](./reference/oceanstar/shots/a47-after-hero-1280x720.png)）

  ![A47 横屏 1280x720 主视角前后对照](./reference/oceanstar/shots/a47-cmp-hero-1280x720.png)

- **横屏 `1280×720` 台阶仰视水面与远景山（Before vs After）**：
  - 对照图：[a47-cmp-stairs-1280x720.png](./reference/oceanstar/shots/a47-cmp-stairs-1280x720.png)（[before](./reference/oceanstar/shots/a47-before-stairs-1280x720.png) → [after](./reference/oceanstar/shots/a47-after-stairs-1280x720.png)）

  ![A47 横屏 1280x720 台阶延伸至水面与远景真山前后对照](./reference/oceanstar/shots/a47-cmp-stairs-1280x720.png)

- **横屏 `1280×720` 阶梯顶平台 & 水面 Snell 亮区（Before `y=5.39m` vs After `y=15.48m`）**：
  - 对照图：[a47-cmp-summit-1280x720.png](./reference/oceanstar/shots/a47-cmp-summit-1280x720.png)（[before](./reference/oceanstar/shots/a47-before-summit-1280x720.png) → [after](./reference/oceanstar/shots/a47-after-summit-1280x720.png)）

  ![A47 横屏 1280x720 顶部观水平台前后对照](./reference/oceanstar/shots/a47-cmp-summit-1280x720.png)

- **横屏 `1280×720` 远景山脉真地形对照（Before vs After）**：
  - 对照图：[a47-cmp-far-1280x720.png](./reference/oceanstar/shots/a47-cmp-far-1280x720.png)（[before](./reference/oceanstar/shots/a47-before-far-1280x720.png) → [after](./reference/oceanstar/shots/a47-after-far-1280x720.png)）

  ![A47 横屏 1280x720 远景真地形前后对照](./reference/oceanstar/shots/a47-cmp-far-1280x720.png)

- **竖屏 `390×844` 台阶与远景山（对应真机反馈机位，Before vs After）**：
  - 对照图：[a47-cmp-stairs-390x844.png](./reference/oceanstar/shots/a47-cmp-stairs-390x844.png)（[before](./reference/oceanstar/shots/a47-before-stairs-390x844.png) → [after](./reference/oceanstar/shots/a47-after-stairs-390x844.png)）

  ![A47 竖屏 390x844 台阶与远景山前后对照](./reference/oceanstar/shots/a47-cmp-stairs-390x844.png)

- **竖屏 `390×844` 初始出生点实玩视角（Before vs After）**：
  - 对照图：[a47-cmp-portrait-390x844.png](./reference/oceanstar/shots/a47-cmp-portrait-390x844.png)（[before](./reference/oceanstar/shots/a47-before-portrait-390x844.png) → [after](./reference/oceanstar/shots/a47-after-portrait-390x844.png)）

  ![A47 竖屏 390x844 出生点实玩前后对照](./reference/oceanstar/shots/a47-cmp-portrait-390x844.png)

### 28.3 A47 量化指标与全门禁实测表

| 验收项 | 改造前（Before） | 改造后（After A47） | 目标判据 | 结论 |
| --- | --- | --- | --- | :---: |
| **阶梯顶阶高度 / 与水面差** | `y = 5.39m`（差 `11.11m`） | **`y = 15.48m`（差 `1.02m`）** | `waterSurfaceY - topY ≤ 1.5m` | **PASS** |
| **可行走阶数 / 单级最大抬升** | `16` 级 / `0.33m` | **`47` 级 / `0.33m`**（含双侧石护栏 + 顶平台） | 单级 `≤ 0.35m`、与山体一体 | **PASS** |
| **海底→顶平台连续步行** | 中段被阻挡止步 `5.39m` | **连续直达 `15.48m`，`maxStall = 0.00s`，`grounded = true`** | 无 `> 0.5s` 卡死 | **PASS** |
| **顶部水面 Snell 亮区与波纹** | 距水面 `11.1m` 不可直达 | **`maxL = 224`、`mean = 190.5`、`bright = 73.5%`、`std = 25.5`** | 顶平台清晰可见 Snell 亮区/波纹 | **PASS** |
| **背景零厚度大贴片检测（`>200㎡`）** | 薄壁折纸山脊 + 192 面薄片盆地 | **`backgroundFlatCardCount = 0`，`minBgThick = 2.97m`** | `= 0`（禁止 billboard/平面卡片） | **PASS** |
| **远景三层实体网格 + 真资产** | 折纸条带 | **三层实体 `[near=2, mid=2, far=5]` + `21` 座 GLB 岩峰 + `51` 块碎石坡脚** | 远景三层均有实体网格 | **PASS** |
| **渲染预算（不做减面，画质优先）** | `172 calls` / `2,023,138 tris` | **`178 calls` / `2,154,710 tris`** | `calls ≤ 400`, `tris ≤ 2.6M` | **PASS** |
| **A45/A46/REF6 画面与门禁** | — | `meanLuma=144.29`、`medSat=1.052×`、`godRay R/B=1.156`、`shadow B/R=2.237`、5 区色相 Δ `≤21.1°`、`68/68` 单测、`SMOKE OK`、`LOOK OK` | 全量门禁同步通过 | **PASS** |

## 29. 水下自然光复核（`os-natlight`）

在 Apple M5 Max 上用 Chromium 的 ANGLE Metal 后端拍摄 `239b746` 生产构建。构建产物 `index-Cc2oHCWN.js` 与线上逐字节一致。逐张查看五个机位的竖屏和横屏、`feedback/` 的 28 张 JPG（含 `f01.jpg` 到 `f19.jpg`），以及 `presets-portrait-low.png`、`presets-portrait-medium.png`、`presets-portrait-high.png`。三个档位都能看到同样的光柱轮廓。

| 现象和位置 | 根因 | 修改方案及预期效果 |
| --- | --- | --- |
| `spawn-1280x720.png` 上半部偏左和偏右，各有一对近乎等亮的直条。`spawn-390x844.png` 右上两条一直伸到台阶。`2026-12-08-shafts.jpg` 中上部的金柱也有同样的长直边。 | `materials.ts` 的 `createGodRayMaterial` 用圆筒表面法线与视线的夹角着色，散射主要集中在朝向相机的前壳上。小幅摇摆和闪烁作用在整根前壳上。 | 沿视线穿过光束体积，累加宽窄、偏心和亮度随深度变化的散射。强弱由水面波形决定，部分光束会分成短而细的支束，窄亮芯附近留下较软的半影。 |
| `east-cliff-1280x720.png` 左侧台阶顶端出现笔直、颜色接近的两根金柱。洞拱上方那束灰光紧贴石冠，光到石面才结束。`2026-12-07-far-1.jpg` 左部和 `2026-12-07-far-2.jpg` 中部有亮线贴着岩脊继续往下。 | 旧光柱按光束前壳到不透明物的深度差渐隐，内部阴影取样仍从前壳开始，阴影深度偏移为 0.0025，在 250 m 深度范围约等于 0.63 m。 | 将每条视线截到真实场景深度，再对其内部的采样点查太阳阴影图。缩小深度偏移，并在太阳投影平面分布采样形成半影。这样岩体会截断它后方的散射，岩前空间还会保留透光。 |
| `sand-close-1280x720.png` 中部有红绿分边、宽度近似的封闭线网和方块反光。`hover-8m-390x844.png` 中下部和横屏中央大片沙面被相同密度的网连续盖住。`2026-12-06-phone-live.jpg` 下半部也能看到线网铺过岩顶和沙面。 | 地形把两张重复的 Voronoi 线网逐像素取最大值，再分别用固定 UV 偏移取 RGB 通道。石材也各自采样另一份线网。石英反光用 `floor` 将一个格内的高光保持为同一个值。 | 把沙与岩投影到同一真实水面坐标，用波形挤压焦线并改变每片的聚焦强度，让亮线汇聚、变细和断开。以单一能量和水深色调着色，位置跟随受光和遮挡。把石英高光限制在有亚像素边缘的颗粒内。 |
| `surface-60deg-390x844.png` 上方约三分之二接近同一浅白。横屏中央是大片无层次的亮面，右下台阶反射像一块淡色重影。`presets-portrait-{low,medium,high}.png` 顶部和真机 `2026-12-06-phone-1338.jpg` 上半部还有粗亮带。 | `createWaterSurfaceDomeShader` 叠加宽太阳亮瓣和正弦角度光帘，随后将颜色逐通道截顶。反射在屏幕 UV 上固定偏移，透射与反射边界主要由单独的角度遮罩控制。 | 水面采用多尺度波坡法线计算折射与 Fresnel 透反分配，将反射扰动放回水面投影，太阳亮点收拢在受光波峰上。水面起伏会改变透光位置、反射形状和亮度，水柱仍有柔和的散射过渡。 |

### 29.1 同机位实拍

左右分别为改前和改后。每个画格保留原始像素，以无损 WebP 并排存储。两次拍摄均固定高档、DPR 1、动画时间 `1.25 s` 和 HUD 隐藏，相机矩阵与 FOV 逐一核对一致。出生点使用实玩相机，水面仰角为 `60°`，悬浮相机比出生点沙面高 `8 m`。拍摄命令为 `node scripts/shoot-natlight.mjs <生产构建的 /seer/ URL> <输出目录> --metrics`。

| 机位 | 竖屏 `390×844` | 横屏 `1280×720` |
| --- | --- | --- |
| 出生点 | [竖屏对照](reference/oceanstar/shots/natlight/spawn-390x844.webp) | [横屏对照](reference/oceanstar/shots/natlight/spawn-1280x720.webp) |
| 仰望水面 | [竖屏对照](reference/oceanstar/shots/natlight/surface-60deg-390x844.webp) | [横屏对照](reference/oceanstar/shots/natlight/surface-60deg-1280x720.webp) |
| 近距离看沙面焦散 | [竖屏对照](reference/oceanstar/shots/natlight/sand-close-390x844.webp) | [横屏对照](reference/oceanstar/shots/natlight/sand-close-1280x720.webp) |
| 东断崖和岩拱 | [竖屏对照](reference/oceanstar/shots/natlight/east-cliff-390x844.webp) | [横屏对照](reference/oceanstar/shots/natlight/east-cliff-1280x720.webp) |
| 悬浮 `+8 m` 俯视 | [竖屏对照](reference/oceanstar/shots/natlight/hover-8m-390x844.webp) | [横屏对照](reference/oceanstar/shots/natlight/hover-8m-1280x720.webp) |

![出生点横屏左旧右新](reference/oceanstar/shots/natlight/spawn-1280x720.webp)

![出生点竖屏左旧右新](reference/oceanstar/shots/natlight/spawn-390x844.webp)

出生点右边的亮芯沿共同的日照方向倾斜，一束逐渐散开，邻束更细更淡。断崖右侧远束由饱和金芯过渡到以蓝灰散射为主，岩拱上缘和下方洞口之间可见更明显的截光。上方水面呈现交错的透光波峰和较暗的反射边缘。沙地近景能分辨小颗粒，俯视中央则能看到亮线聚集处与间隔的暗沙。

### 29.2 自然度对照和回归门禁

`measure-look.mjs` 在高档 `1280×720` 上取 `1.25 s`、`4.75 s`、`9.5 s` 三帧。逐帧对同一画面开关待测光照，读取最终像素差值。亮度及差值使用 `0–255` 标度。四项判据在基线上均触发失败。

| 判据及取样区域 | 改前 | 改后 | 门槛 |
| --- | --- | --- | --- |
| 光柱宽度。关光柱前后取亮度差，扫描 REF1 画面上部 `7–19%`、`19–31%` 两带，以峰值一半处的宽度求变异系数，取六条剖面的中位数。 | `0.365` | `0.579` | ≥ `0.46`，各带至少 3 束，峰值亮度增量 ≥ `35` |
| 岩壁截光。东断崖画面 `x=15–85%`、`y=23–79%` 内，测量取消体积光太阳阴影后可见、在正常帧中被削弱至少一半的采样占比。 | `0–0.003%` | `2.6–10.8%` | 每帧 ≥ `2%`，并有至少 `12,000` 个受光采样 |
| 沙面焦散。在 `+8 m` 俯视的暖色沙区关闭地形焦散，统计焦散亮度贡献 ≤ `2` 的占比及亮处 P96。 | `27.7–29.0%`，P96 `41.9–44.8` | `54.7–72.4%`，P96 `38.6–69.0` | 低增量面积 `42–85%`，P96 ≥ `25` |
| 水面层次。仰望水面中央亮部的亮度 P90–P10，以及画面下缘开关反射的 P90 像素差。 | 亮度差 `3.5–6.6`，反射差 `8.0–20.3` | 亮度差 `20.0–21.0`，反射差 `9.3–17.4` | 亮度差 ≥ `12`，P90 ≥ `185`，反射差 ≥ `4` |

全量画质门禁实测饱和度比 `1.072`（脚本上限 `1.120`），五区最大色相差 `20.9°`，光柱 R/B `1.176`，阴影 B/R `2.248`。五个纵向亮度带为 `181.03 > 173.51 > 131.61 > 128.97 > 100.02`。

`node scripts/measure-perfc.mjs <基线 URL> <当前 URL> --lighting-change` 对改前改后的色差作报告，断言高档全部参数及 20 组同机位轮廓一致。中档 100 组动态缩放样本全部达标，最大 P99 差值为 `3/255`，超过 `8/255` 的面积最大为 `0.216%`。无帧率上限的高档帧时 P95 在 `844×390` 上由 `7.0 ms` 到 `7.3 ms`，在 `390×844` 上两次均为 `4.5 ms`。

`npx tsc --noEmit`、`bash scripts/build-tests.sh`、`node --test src/game/`（38 项）、`npm run build`、`node e2e/smoke.mjs`、快速与全量 `measure-look.mjs`、`measure-perfc.mjs` 均在 Mac 上通过。

## 30. A53 炎火猴与贝尔（`os-pets`）

海洋星开场加载两份 Tripo GLB。炎火猴保持在主角侧前方，水平运动和转向逐帧阻尼，跑动时轻跳、待机时轻浮。扫掠检查覆盖地形、阶梯和礁石，贴近主角时优先保持间距。12 只贝尔按固定种子分成浅滩礁群 5 只、北珊瑚林 3 只、南沙原 4 只。它们小幅摇晃和缓慢游走，玩家进入 `1.85 m` 后收低身体，沿避让方向慢速退开，拉开至 `2.35 m` 后恢复活动。

`public/models/pets/` 的 Meshopt GLB 将炎火猴从 `19,958` 面减到 `10,500` 面，贝尔从 `17,886` 面减到 `2,400` 面，总大小 `1.84 MB`。Toon 材质使用原模型的底色、法线和打包的 AO／粗糙度／金属度贴图。贝尔模型、接触阴影和 13 张名字牌各自实例化。名字牌随距离从 `29 px` 缩到 `19 px`，位于身体投影上方，使用场景深度处理遮挡，在完成色调映射和景深后合成。

### 30.1 游戏截图

使用 Apple M5 Max 的 Chromium ANGLE Metal、高档、DPR 1，从生产构建直接读取游戏画布。竖屏使用自由游玩相机和持续前进输入，取第 22 帧，主角前进 `0.40 m`，炎火猴向前跟随 `0.35 m`。画面里能辨认多只贝尔及名字牌。

![390×844 竖屏，炎火猴跟随主角，浅滩礁群的贝尔散布在道路两侧](reference/oceanstar/shots/a53-pets-follow-390x844.png)

近景使用观赏机位并隐藏主角，保留精灵的游戏位置。可查看贝尔壳面和炎火猴面部的贴图细节，以及头顶名字牌。

![1280×720 近景，贝尔与炎火猴的材质和头顶名字牌](reference/oceanstar/shots/a53-pets-close-1280x720.png)

复拍命令 `node scripts/shoot-oceanstar-pets.mjs <生产构建的 /seer/ URL> docs/reference/oceanstar/shots`。

### 30.2 验收

| 验收项 | 结果 |
| --- | --- |
| 实例与材质 | 炎火猴 1 只、贝尔 12 只、名字牌 13 张。两套 Toon 材质均加载了三张 PBR 贴图。 |
| 跟随 | 直行、冲刺、急转、折返和上浮覆盖距离和速度断言。水平中心距验收区间为 `1.26–2.65 m`，主角和炎火猴的碰撞外缘间距 `≥0.35 m`。 |
| 躲避 | 实际行走进入礁群触发退让。单测覆盖慢速位移、收低动作和离开后的恢复。 |
| 名字牌 | 横屏和俯视机位的牌面法线与相机反向视线点积均 `>0.99999`，牌底高于身体投影。以黑白底读回最终像素，最低对比 `7.97:1`。 |
| GPU 预算 | 同一帧开关整组精灵测得 `+4 draw calls`、`+39,352` 三角面，含 12 份贝尔、接触阴影和名字牌。预算分别为 `6` 和 `40,000`。 |

`npx tsc --noEmit`、`bash scripts/build-tests.sh`、`node --test src/game/`（84 项）、`npm run build`、`node e2e/smoke.mjs`、`SEER_FAST=1 node scripts/measure-look.mjs` 与全量 `node scripts/measure-look.mjs` 均通过。

## 31. A64 主游戏 HUD 白字与图标

### 31.1 修改前实拍

在 Mac Studio 上构建 `86096df`，用 Chrome 和 Apple M5 Max 的 ANGLE Metal 打开本地生产构建，以中档、`390×844`、DPR 1 进入游戏。第一张在出生点打开帧时间显示并显示冲刺状态与提示条，第二张打开画质设置。

| 实拍位置 | 修改前看到的内容 |
| --- | --- |
| 右下冲刺、上浮、下沉 | 三个小字号标签都有明显黑边。三枚图标主体呈白色，冲刺图标的短尾线偏灰。 |
| 右上 FPS 与帧时间 | 数字、`FPS` 和 `ms` 的暗边压住了白色字面。脉冲图标呈白色。 |
| 背包入口 | 「背包」两字有黑边，线框背包图标呈白色。 |
| 区域栏和提示条 | 「珊瑚浅滩」「中央沙路」「冲刺中」与「画面已恢复」都有暗轮廓。罗盘外环比指针暗。 |
| 设置面板与画质档位 | 「画质设置」、低／中／高、各档副标题、说明正文及「显示帧率」都有黑边。低档两条和中档一条分层线偏灰。 |
| 设置关闭按钮 | 按钮只显示叉形图标，线条原本为白色，边缘有一圈灰影。 |

实拍所见来自 `2px`、alpha 为 `0.72` 的黑色文字描边。Chrome 计算出的字面已经是白色（alpha `0.92–1.0`），因此只检查 `color` 会漏掉这个问题。冲刺尾线和画质图标的弱线分别用了 `0.55` 和 `0.26` 的笔画透明度。

[修改前主 HUD 与帧时间](reference/oceanstar/shots/a64/before-hud-390x844.png) · [修改前画质设置](reference/oceanstar/shots/a64/before-settings-390x844.png)

### 31.2 修改后实拍与验收

主游戏文字与图标统一为 `#fff`。去掉黑描边，使用 `0 1px 2px rgba(8,18,32,.42)` 和贴近字面的柔和阴影。SVG 以 `currentColor` 绘制，画质档位用一至三层白线区分。玻璃使用 alpha `0.08/0.14` 的白色底、白细边和 `16px` 模糊，透过玻璃的背景亮度系数为 `0.82`。

在 Mac 上打开应用了后续 A65 布局的生产构建复拍，三张修改后截图均为 `390×844`。按钮近景将出生点相机转向沙面，再裁切放大实拍的右下区域。

- [主界面，含 FPS、帧时间、冲刺状态和提示条](reference/oceanstar/shots/a64/01-hud-390x844.png)
- [按钮近景，含冲刺、上浮、下沉和背包入口](reference/oceanstar/shots/a64/02-controls-390x844.png)
- [设置面板，含三个画质档位、详情和关闭按钮](reference/oceanstar/shots/a64/03-settings-390x844.png)

Playwright 用 `TreeWalker` 遍历 HUD 的可见文本节点。各状态中计算亮度 `≥0.80`、alpha `≥0.9` 的占比均为 `100%`，亮度 `<0.35` 的节点为零。对比度取字形内部覆盖率达 `80%` 的像素位置，隐藏白色字面后读回含字影的背景颜色。分别在游戏场景和替换为纯白的场景下计算相对亮度比，逐节点断言至少 `4.5:1`。[W3C 对比度测量方法](https://www.w3.org/WAI/WCAG21/Techniques/general/G18)

| 状态 | 达标节点 | 游戏内最低对比度 | 纯白背景下最低对比度 |
| --- | ---: | ---: | ---: |
| 主 HUD | 8/8 | 8.70:1 | 6.45:1 |
| 帧时间、冲刺与提示 | 10/10 | 8.64:1 | 6.47:1 |
| 水中悬浮 | 9/9 | 8.60:1 | 6.45:1 |
| 画质设置 | 16/16 | 8.36:1 | 6.17:1 |
| 无模糊回退 | 16/16 | 14.76:1 | 13.08:1 |
| 渲染错误提示 | 12/12 | 10.19:1 | 8.54:1 |

以 `7b9227c` 为对照，定格背包的出生点背景和正面 3D 预览，以及加载页的 `7/19` 进度。两组 `390×844` 截图中，背包和加载页各有 `0 / 329,160` 个像素变化。

`npx tsc --noEmit`、`bash scripts/build-tests.sh`、`node --test src/game/`（100 项）、`npm run build`、`node e2e/smoke.mjs` 及快速、全量 `node scripts/measure-look.mjs` 均通过。

## 32. A65 主游戏 HUD 对照与复原

参考图是 2026-12-09 的手机相册截图。以相册栏之间的游戏画面作对照，参考图尺寸按游戏区宽 `390 px` 等比换算。改前图来自 `86096df` 的生产构建，使用 Mac Chrome、ANGLE Metal、中画质和 `390×844` 触屏视口，操作上浮后截取。[12 月 9 日参考图](reference/oceanstar/feedback/ref-hud-2026-12-09.jpg) · [Mac 改前截图](reference/oceanstar/shots/a65/00-hud-before-390x844.png)

| 位置 | 12 月 9 日参考图 | Mac 改前截图与计算样式 |
| --- | --- | --- |
| 左上地点卡 | 圆角玻璃卡约 `212×60 px`。小罗盘在标题左侧，下一行从圆点开始，显示完整区域和地标。标题为「海洋星 · 珊瑚浅滩」。 | 卡在 `(12, 12)`，约 `145×72 px`、圆角 `20 px`。大罗盘横跨两行，标题显示「珊瑚浅滩」，副标题显示「中央沙路」。 |
| 地点卡下方 | 与地点卡左缘对齐，圆点和「水中悬浮 · +3.2m」装在独立的小胶囊里。 | 卡下方有动态悬浮字样，容器为固定 `168×36 px`、圆角 `20 px`，从 `y=96 px` 开始。 |
| 右上 | 重置与声音两枚白色线框图标，位于并排的高圆角玻璃钮内。按钮约 `52×52 px`，右边距约 `12 px`。 | 重置、声音和画质设置在一排，三个 `48×48 px` 按钮的圆角均为 `20 px`。设置占了最右侧的位置。 |
| 左下 | 「左摇杆移动 · 右滑转视角」在一行玻璃胶囊里，紧邻底栏操作组的左侧。 | 提示条缺失。 |
| 底栏操作区 | 三钮从中线右侧排到右边缘，约 `60×60 px`，间隔约 `8 px`，离底约 `17 px`。冲刺用双箭头，上浮和下沉用竖向箭头，文字在图标下方。 | 图标和文字的上下顺序相同。按钮是 `60×60 px`、圆角 `20 px` 的圆角方形，间隔 `12 px`，离底 `12 px`。 |
| 底色、细边和文字 | 场景透过低透明玻璃显色，白色细边勾勒轮廓。白字仅有轻影，罗盘、状态圆点和按键图标也用白色。 | 玻璃底色为白色、alpha `0.08` 或 `0.14`，有 `1 px` 白色边和 `16 px` 模糊。字面虽为白色，`2 px`、alpha `0.72` 的黑描边压住了小字的笔画。亮水前的帧率和亮沙前的按钮尤其明显。 |

### 32.1 复原后实拍

以 `390×844` 触屏视口进入左岩壁区并上浮。地点卡展示完整区名，悬浮胶囊随高度更新。顶部重置和声音按钮为 `52×52 px`，底部三枚按钮为 `60×60 px`，与操作提示同排。帧率和设置入口位于右上双钮下方。HUD 用 alpha `0.08` 或 `0.14` 的白色玻璃底、`1 px` 白细边、模糊和轻字影。玻璃下限制高亮场景的亮度，让粗黑描边移除后，亮水和亮沙前的字仍清晰。

- [HUD 主界面](reference/oceanstar/shots/a65/01-hud-390x844.png)
- [三个圆钮与白字近景](reference/oceanstar/shots/a65/02-hud-closeup-390x844.png)
- [画质设置面板](reference/oceanstar/shots/a65/03-settings-390x844.png)

### 32.2 Playwright 验收

断言四个区域的位置、地点两行、悬浮胶囊贴在卡下方，以及底部图标在标签上方。上下两组圆钮的宽高比必须在 `1±0.05` 内。Playwright 遍历 HUD 内的可见文本节点，检查计算色、字影和描边，并用隐藏字形与字影后的实际背景像素计算对比度。

| 状态 | 白字达标节点 | 游戏内最低对比度 | 纯白背景下最低对比度 |
| --- | ---: | ---: | ---: |
| 主 HUD | 8/8 | 5.65:1 | 4.67:1 |
| 帧时间、冲刺与提示 | 10/10 | 5.72:1 | 4.67:1 |
| 水中悬浮 | 9/9 | 5.47:1 | 4.67:1 |
| 画质设置 | 16/16 | 5.28:1 | 4.67:1 |
| 无模糊回退 | 16/16 | 6.65:1 | 6.19:1 |
| 渲染错误提示 | 12/12 | 7.33:1 | 5.65:1 |

所有状态中，计算色亮度 `≥0.80` 且 alpha `≥0.9` 的节点占比为 `100%`，亮度 `<0.35` 的文本节点为零。端到端测试也覆盖背包交互与加载页进度、失败重试和入场过渡。

`npx tsc --noEmit`、`bash scripts/build-tests.sh`、`node --test src/game/`（50 项）、`npm run build`、`node e2e/smoke.mjs`、快速和全量 `node scripts/measure-look.mjs` 均在 Mac 上通过。

### 32.3 M6 合并截图

合并版沿用 `b48be94` 的透明玻璃。实拍在左岩壁区上浮后截取。并排图裁去参考照片的相册栏，两个游戏画面按相同宽度展示，各自保留原比例。

- [HUD 主界面 · 390×844](reference/oceanstar/shots/m6/01-hud-390x844.png)
- [底部三枚圆钮近景 · 390×844](reference/oceanstar/shots/m6/02-controls-390x844.png)
- [画质设置 · 390×844](reference/oceanstar/shots/m6/03-settings-390x844.png)
- [2026-12-09 参考图并排对照](reference/oceanstar/shots/m6/04-reference-comparison.png)
