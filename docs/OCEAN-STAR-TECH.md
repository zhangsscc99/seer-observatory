# OCEAN-STAR-TECH — 海洋星渲染技术选型自评与管线设计

> 对应目标：[GOAL-ITERATE.md](../GOAL-ITERATE.md) / 参考标准：[docs/OCEAN-STAR-REFERENCE.md](./OCEAN-STAR-REFERENCE.md)（REF1 50% / REF2 25% / REF3 15% / REF4 10%，§5 二次元卡通渲染画质基线）
> 引擎约束：Three.js `r187`（不换引擎），目标移动端 `DPR ≤ 2`、draw calls `≤ 320`、三角面 `≤ 700k`、`public/models/oceanstar/ ≤ 14 MB`、移动端 p95 帧时 `≤ 22 ms`。

---

## 1. 候选渲染方案横向评估

针对「海洋星 · 珊瑚浅滩」（约 20 件风格化低中模 GLB + 程序化地表/远山/天空 + 第三人称赛尔主角，需要向 REF1 版式与《原神》式二次元卡通渲染看齐），评估以下 **3 套**候选方案：

### 方案 A：纯前向渲染 + 少量自定义着色器（零后处理）

- **做法**：保持单次 `renderer.render(scene, camera)`，在 `MeshToonMaterial.onBeforeCompile` 中手写 3 阶 ramp、冷紫阴影、边缘光与沙地焦散，用反向外扩壳（inverted-hull）做局部描边，不引入 `EffectComposer`。
- **能达成 REF1 / §5 的哪几条**：
  - ✅ 2–3 阶卡通明暗、冷紫阴影、边缘光、手绘感微颗粒、沙地焦散、海草风摆。
  - ❌ **无法**提供发光水晶/符文/云层的柔和辉光（Bloom），自发光区域显得生硬平涂。
  - ❌ 反向外扩描边对 20 件 Tripo 扫描风格低模（非手工平滑法线）极易出现破面、双倍顶点数（三角面翻倍逼近预算上限）和内缝漏黑线。
  - ⚠️ 仅靠浏览器默认 MSAA，强对比边缘与高光处易锯齿闪烁。
- **移动端代价**：最低（1 个主渲染 Pass，无离屏 RT 带宽消耗，p95 约 `8–12 ms`）。
- **实现复杂度**：低。
- **主要风险**：难以达成工业级二次元质感（缺 Bloom / 干净的屏幕空间轮廓线 / 统一后处理调色），且反向外扩描边会直接导致三角面暴涨并破坏 Tripo GLB 轮廓。

### 方案 B：`EffectComposer` 后处理链 + 定制二次元卡通着色器 + 混合阴影/AO（**推荐**）

- **做法**：
  1. **前向主 Pass（带深度纹理的 HalfFloat RT）**：
     - 开启 `renderer.shadowMap.enabled = true`（`PCFSoftShadowMap`，太阳主光紧贴活动区域投影）+ 岩块/珊瑚/主角脚下**软接触阴影贴片（Contact Shadow / AO Decals）**，彻底消除悬浮感。
     - 统一升级 `MeshToonMaterial` 卡通着色器为**《原神》式 3 阶平滑硬边 Ramp**：受光面暖白、过渡带柔和高光、背光面偏冷蓝紫（而非发灰）、清晰方向性边缘光（Rim Light）、手绘笔触颗粒噪点、风摆动画。
     - 沙地采用**动态双层风格化焦散着色器**（`uCausticMap` + 程序化波纹叠加，受光照与距离调制）+ 近/中/远**三层大气雾与高度空气透视** + 斜射**体积光束**（柔光贴片）+ 稀疏微粒。
     - 资产加载器同时支持 **Draco + Meshopt + KTX2/Basis**（现有 20 件 GLB 为 Draco + 1024px WebP，总计 `2.40 MB ≪ 14 MB`，零回归并保留向 KTX2/Meshopt 平滑升级能力）；重复珊瑚/海草/蘑菇/岩石全走 `InstancedMesh` + **距离 LoD**。
  2. **后处理链（`EffectComposer`）**：
     - `RenderPass`（渲染场景至含 `DepthTexture` 的 HDR RT）
     - `ScreenSpaceOutlinePass`（基于深度 + 亮度梯度 Sobel 的屏幕空间细描边，描边着色为冷靛蓝紫，随距离雾化衰减，不增加任何几何面数）
     - `UnrealBloomPass`（高阈值 `0.86`、低强度 `0.22–0.28`，仅对水晶、石碑符文、洞口暖光与云缘起柔辉）
     - `OutputPass`（标准 ACES Filmic 色调映射 + sRGB 输出）
     - `SMAAPass`（高/中档抗锯齿；低档自动降级为 `FXAA` 或直出 MSAA）
- **能达成 REF1 / §5 的哪几条**：
  - ✅ **全部达成**：2–3 阶卡通 ramp + 冷紫阴影 + 柔和高光 + 清晰边缘光 + 手绘感贴图 + 干净屏幕空间描边 + 真实软阴影与脚底接触 AO + 动态沙地焦散 + 斜射体积光 + 三层雾与空气透视 + ACES + 轻 Bloom + SMAA 抗锯齿 + 海草风摆 + 稀疏粒子。
- **移动端代价**：中高可控（DPR ≤ 2，高档约 `14–19 ms`；开启分级降级后中低端机可压回 `≤ 16–20 ms`；显存增量约 `12–18 MB` 离屏缓冲）。
- **实现复杂度**：中等（全部基于 `three/addons` 原生模块，零外部重型依赖）。
- **主要风险**：
  - 低端移动端/软件渲染下高分辨率 `UnrealBloomPass` + `SMAAPass` 带宽压力大 → 必须内建画质档位自动降级与 URL 参数覆盖（`?quality=high|medium|low`）。
  - 后处理叠加可能导致饱和度抬高或过曝 → 必须通过 ACES 曝光校准与自动化取色断言门禁（中位饱和度 ≤ REF1×1.25、5 区色相偏差 ≤ 25°）锁定。

### 方案 C：全场景离线烘焙 Lightmap / AO 贴图 + 前向实时补光

- **做法**：在 Blender 中把 20 件资产与地形整合成大场景离线烘焙 Lightmap/AO（第二套 UV2），运行时直接叠加光照贴图 + 少量实时补光。
- **能达成 REF1 / §5 的哪几条**：
  - ✅ 静态间接光与大场景 AO 极柔和，运行时 GPU 开销极低。
  - ❌ 本项目布局仍在持续对照 REF1 迭代（位移/旋转/缩放与新增摆件频繁变动），每次微调都要重烤全套 UV2 贴图，**迭代周期不可接受**。
  - ❌ `InstancedMesh` 重复珊瑚/蘑菇/岩石共享同一份 UV，无法共用唯一世界烘焙贴图；动植物风摆与主角移动阴影无法被静态烘焙覆盖。
  - ❌ 额外 UV2 光照贴图会迅速吞噬 `≤ 14 MB` 资产预算。
- **移动端代价**：运行时最低（`9–13 ms`），但包体与显存占用高。
- **实现复杂度**：高（需 Blender 离线管线 + UV2 展开 + 自动化重烤）。
- **主要风险**：彻底锁死美术迭代效率，与本阶段「多轮对照 REF1 实时修改光照/材质/布局」高度冲突。

---

## 2. 明确本项目**不需要**的技术及理由

| 技术 | 为何本项目不需要 |
| --- | --- |
| **3DGS（3D Gaussian Splatting）** | 3DGS 适合庞镇 2 这类**实拍照片级三维重建**；海洋星是**风格化二次元卡通低模可交互游戏场景**，需要动态光照、卡通阶梯阴影、实体碰撞地形、风摆动画和可控色板校准，3DGS 体积大、无法重打光、无物理网格且风格完全相悖。 |
| **实时光追 / SSR（屏幕空间反射）** | REF1 是浅滩沙地与卡通岩体，非镜面玻璃/写实深水；SSR 在移动端成本极高且易产生风格化画面不需要的写实噪点与边缘伪影。 |
| **全屏重型 SSAO / GTAO** | 多采样屏幕空间 AO 在移动端 DPR 2 下会额外吃掉 `6–10 ms` 带宽，且在卡通大色块上容易出现“脏灰噪点”；使用「太阳实时软阴影 + 资产底部软接触阴影贴片 + 着色器半球/法线冷紫腔体着色」视觉更干净（贴近《原神》做法），成本不到 1/5。 |
| **延迟渲染（Deferred Shading）** | 本场景光源数量极少（1 主太阳光 + 1 半球天光 + 1 背光补光 + 2 局域点光），延迟渲染 G-Buffer 显存与带宽开销远大于前向，且不支持原生透明/自定义卡通着色灵活度。 |
| **体积云光线步进（Raymarched Volumetric Clouds）** | 卡通积云用天空穹顶多层 FBM 阶梯云着色器（带暖奶油高光与淡紫背光）即可达到与 REF1 高度一致的手绘云感，零步进开销。 |

---

## 3. 最终选择与落地架构

**最终选择：方案 B（`EffectComposer` 后处理链 + 定制二次元卡通着色器 + 实时软阴影 & 接触 AO + 距离 LoD）。**

### 核心理由
1. **视觉上限最高且最贴合 REF1 + §5**：能同时交付工业级后处理（ACES + 轻 Bloom + SMAA + 屏幕空间冷靛描边）与精准可控的二次元卡通光影（3 阶 ramp、冷紫阴影、边缘光、手绘感颗粒、沙地动态焦散、斜射体积光、三层大气雾）。
2. **完全基于 `three r187` 原生能力**：无额外重型依赖，配合 §0「全量加载完再一次性 reveal」策略（主角 `seer-express.glb` + 20 件场景 GLB 共 2.40 MB 并行加载，加载期间展示海洋星主题进度加载界面，失败可原地重试、绝不退回任何丑陋占位）。
3. **资产与性能双达标**：现有 Draco + WebP 资产包保持 `2.40 MB`（远低于 `14 MB`），同时在加载器中挂载 `MeshoptDecoder` 与 `KTX2Loader` 扩展接口；重复植被/珊瑚/蘑菇/岩石走 `InstancedMesh` + 距离 LoD，draw calls 严控在 `≤ 320`、三角面 `≤ 700k`。

### 移动端画质分级与降级策略（保底 p95 ≤ 22 ms）

运行时根据设备硬件/屏幕/渲染器能力自动选择档位（也可通过 `?quality=high|medium|low` 强制测试，并暴露在 `window.__seer.quality`）：

| 档位 | 适用环境 | DPR 上限 | 后处理链 | 阴影分辨率 | LoD 距离倍率 | 保住的核心视觉特征 |
| --- | --- | :---: | --- | :---: | :---: | --- |
| **`high`** | 桌面 GPU / 旗舰手机 | `2.0` | `RenderPass` → `OutlinePass` → `UnrealBloomPass` → `OutputPass(ACES)` → `SMAAPass` | `1024×1024` PCFSoft | `1.0×` | 完整 100% 特性：细描边、柔辉光、SMAA、实时软阴影、接触 AO、焦散、体积光、三层雾 |
| **`medium`** | 中端移动 GPU / 触屏平板 | `1.5` | `RenderPass` → `OutlinePass` → `UnrealBloomPass(半分辨率)` → `OutputPass(ACES)` → `FXAAPass` | `512×512` PCFSoft | `0.8×` | 保住卡通 3 阶光影、冷紫阴影、描边、轻 Bloom、接触 AO、动态焦散、三层雾与全部地标 |
| **`low`** | 入门手机 / 软件渲染降级 | `1.0` | 直出主 Pass（原生 ACES ToneMapping + 硬件 MSAA） | 关闭实时 ShadowMap，**保留接触阴影 AO 贴片** | `0.65×` | 仍保住 REF1 完整配色、3 阶卡通 ramp、冷紫阴影、边缘光、脚底接触 AO（绝不悬浮）、动态焦散与三层雾 |

> **口径说明**：本机 CI/自动化校验运行在 Headless Chromium + SwiftShader 软件 WebGL 下，软件帧率不可直接等同手机真机帧率；每轮迭代将同时记录：(a) `high`/`medium`/`low` 档位下的实测 draw calls、三角面、显存 RT 数量；(b) 同机降级档位相对帧时比值与像素填充预算估算，明确标注软件口径，不拿 headless 冒充真机 p95。

---

## 4. 对应代码与门禁落点

- **后处理与画质分级**：`src/render/postprocess.ts`（`OceanStarPostPipeline`：`EffectComposer` + 深度/亮度屏幕空间 Sobel 描边 + `UnrealBloomPass` + `OutputPass` + `SMAAPass`/`FXAAPass` + 动态画质切换）。
- **二次元卡通着色器与加载器**：`src/render/assets/ocean-star/glb-loader.ts` & `src/render/assets/ocean-star/materials.ts`（3 阶冷紫阴影卡通 ramp、手绘细粒笔触、边缘光、动态沙地焦散 `uCausticMap`/`uCausticStrength`、三层雾与空气透视、Draco + Meshopt + KTX2Loader 注册）。
- **接触阴影 / 体积光 / LoD**：`src/render/ocean-star.ts`（实时太阳阴影 + 实体接触阴影贴片批次 + 体积光束贴片 + 稀疏粒子 + `InstancedMesh` 距离 LoD 管理器）。
- **长期机器断言**：
  - `src/game/ocean-star.test.ts`：8 锚点唯一、可走性、20 件 GLB `≤ 14 MB`、无旧场景残留、无程序化占位残留、独立 UI。
  - `e2e/smoke.mjs`：等待 `ocean-star:ready` 事件（零 `waitForTimeout` 猜时），断言首帧可见时 `heroSource === 'express'`、`glbs === 20/20`、场景内无任何 primitive 机器人节点、加载界面在 ready 后不可见；阻断资源时停留在加载界面并展示重试按钮，解除阻断点击重试后正常进入；draw calls `≤ 320`、三角面 `≤ 700k`、`shadowMap.enabled === true` + 接触阴影 AO、沙地焦散 uniform 存在、后处理链就绪。
  - `scripts/measure-look.mjs` & `scripts/shoot-ocean-star.mjs`：等 `ocean-star:ready`、横/竖屏亮度门禁 + **REF5 / REF6 海底三栏并排对照图 `round-<n>-cmp.png`** + **取色断言**（中位饱和度 `≤ REF6 × 1.25`、5 区平均色相偏差 `≤ 25°`）。

---

## 5. 海底世界观重构增量（§7 / §0.5，Round 2–4 实测落地）

按用户纠正（「注意是海底的场景」），方案 B 在**不增加任何离屏 RenderPass**的前提下完成了全面水下化升级：

- **水面穹顶取代天空穹顶**：移除原 `createSkyShader`（天空/云/太阳/地平线），改用 `createWaterSurfaceDomeShader`（透视压缩的水平波纹水面底面 + 顶部偏左上 Snell 透光高光带 + 水体纵深渐变 + 隐式水光帘，红通道压制防 ACES 洗白）。
- **浅海色温分离光照**：主方向光保持中性微暖白自上而下投射软阴影，保障湿沙与橙珊瑚/砂岩暖色地标不发灰；半球顶光、背光补光、着色器冷阴影偏移与 18m/46m/92m 三层雾化全部采用深海青蓝散射。
- **细丝双层 Voronoi 焦散复用**：同一张 256px 无缝焦散纹理同时驱动湿沙地面与朝上法线岩体/崖壁/台地（零额外纹理带宽），搭配湿沙菲涅尔反光。
- **低开销水下生命力**：7 道斜向体积光柱 + 140 粒悬浮海洋微粒（`Points` 1 draw call）+ 5 柱 50 粒菲涅尔上升气泡串（`InstancedMesh` 1 draw call）+ 2 群 16 条远景鱼群剪影（`InstancedMesh` 1 draw call）+ 海草/珊瑚双频水流顶点摆动。
- **Round 4 实测渲染开销（Headless SwiftShader 口径，不可直接等同真机 p95）**：
  - `1280×720` 主机位（`high` 档）：**71 draw calls / 457,298 tris**（远低于 `320 calls / 700k tris` 上限）
  - `844×390` 横屏实玩（`high` 档）：**74 draw calls / 481,300 tris**、61 枚接触 AO、4 组 LoD 管理批次
  - `390×844` 竖屏实玩（`high` 档）：**66 draw calls / 450,732 tris**
  - `public/models/oceanstar/` 20 件资产合计 **2.40 MB**（远低于 `14 MB` 预算）。
