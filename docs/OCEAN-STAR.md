# OCEAN-STAR — 海洋星 · 珊瑚浅滩（`ocean-star`）场景设计文档（第二阶段：20 件 Tripo 真资产接入）

- 场景 ID：`ocean-star`
- 入口：根路径 `/` 直接进入海洋星（带赛尔主角第三人称），`?scene=ocean-star` 仍可直达（支持 `?scene=ocean-star&oceanStarFallback=1` 强制验证程序化回退路径）
- 唯一参考标准：[docs/OCEAN-STAR-REFERENCE.md](./OCEAN-STAR-REFERENCE.md)（4 图固定权重：**REF1 50% 最高权重** / REF2 25% 远景纵深 / REF3 15% 沙地焦散与过渡带 / REF4 10% 符文拱门与前景小件）
- 美术定位：**风格化卡通渲染（cel-shaded）珊瑚浅滩**——20 件 Tripo 真资产经 `@gltf-transform/cli` 无损拓扑 Draco + 1024px WebP 压缩（46.23 MB → 2.40 MB），加载时统一转 4 阶卡通着色 + REF1 高饱和色板校正（不改动 glb 原件），保留全部第一阶段程序化占位与自动回退。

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
| `OceanStarHud.ts`、`index.ts` | 挂载至 `#ocean-star-hud` 的 HUD 组合入口与统一导出 |
