# OCEAN-STAR-LOOK-PROMPTS — 二次元海底场景画质达成方法论与 Agent 提示词体系

> 对应指令：[docs/DIRECTIVES.md](./DIRECTIVES.md) **D6 / A16 / A22 / A23**
> 适用范围：Three.js `r187` + WebGL2 风格化二次元卡通渲染（《原神》级质感），以 **REF1 版式与 8 地标** 为骨架、以 **REF5 / REF6 海底世界观与 3D 体积分层** 为光影与材质标准、以 **REF2 / REF3 / REF4** 补纵深与焦散细节。
> 本文档面向后续自动执行的 Agent，所有模板均为**可直接照抄执行的工程契约**（含输入、硬禁止项、代码落点与机器验收门禁），禁止写成空泛审美散文。

---

## 1. 拆解阶梯（6 阶由粗到细，禁止跳阶）

任何一次风格化 3D 场景画质冲刺，必须严格按以下 6 阶推进；上一阶未通过机器判据前，**不得**用下一阶后处理去硬盖（例如靠 Bloom 或高饱和滤镜掩盖错误的世界观与打光）：

| 阶梯 | 名称 | 核心决策 | 唯一代码落点 | 本阶完成标志 |
| :---: | --- | --- | --- | --- |
| **L1** | **世界观与视角定调** | 先判定「水上 vs 海底」、穹顶类型（水面穹顶 vs 天空穹顶）、禁止元素清单与加载态契约（零占位一次性 reveal） | `src/render/ocean-star.ts`、`src/render/assets/ocean-star/materials.ts`、`src/main.ts` | 无任何错误世界观残留（零天空/云/太阳/地平线、零 primitive 占位） |
| **L2** | **版式与体块构图** | 锁定主验证相机（16:9 FOV/pos/lookAt）、8 个唯一锚点位置/朝向/接地深度、远景多层山脊与拱门剪影、物理碰撞与可走性 | `src/game/ocean-star.ts`、`src/render/ocean-star.ts`、`src/render/assets/ocean-star/landmarks.ts` | 8 锚点各恰好 1 实例、可走率 ≥90%、无悬浮、前景/中景/远景三段分离 |
| **L3** | **光照模型与水体散射** | 确立主光方向与色温分离（水下直射光暖白保暖地标，半球天光/暗部/雾化全青蓝）、实时软阴影 + 脚底接触 AO、三层距离雾化衰减 | `src/render/ocean-star.ts`、`src/render/assets/ocean-star/materials.ts` | `shadowMap.enabled===true`、接触 AO ≥20、远景清晰蓝移而不洗白中景 |
| **L4** | **材质分层与焦散着色** | 3 阶平滑硬边卡通 Ramp、冷靛蓝阴影偏移、手绘微笔触、湿沙反光、双层滚动细丝 Voronoi 焦散（沙地+朝上岩面）、单资产定向校色与精确自发光掩码 | `src/render/assets/ocean-star/materials.ts`、`src/render/assets/ocean-star/glb-loader.ts` | 中位饱和度 `≤ REF6 × 1.25`、5 区色相偏差全 `≤ 25°`、无自发光烤白 |
| **L5** | **后处理与画质分级** | `EffectComposer`（HDR + DepthTexture）→ 深度/亮度冷靛屏幕空间描边 → 克制阈值 Bloom → SMAA/FXAA → ACES Filmic，配 `high/medium/low` 降级 | `src/render/postprocess.ts`、`src/main.ts` | ACES + Outline + Bloom + AA 就绪、三档切换无报错、`calls ≤ 320`、`tris ≤ 700k` |
| **L6** | **水下生命力与终审收口** | 体积光束（god rays）、上升气泡串、远景鱼群剪影、悬浮微粒、海草随水流多频摆动；完成横/竖屏与 REF5/REF6 并排终审 | `src/render/ocean-star.ts`、`src/render/assets/ocean-star/props.ts`、`scripts/ref1-metrics.mjs` | 全量 6 门禁全绿、`round-<n>-cmp.png` 逐区无硬伤 |

---

## 2. 可复用提示词模板（直接喂给后续 Agent）

> 用法：每次只派 **1 个阶梯（或 1 轮迭代）**，将 `<尖括号>` 填入本轮真实文件名、实测数值与截图差异，原样作为执行 Prompt。

### 模板 T1 — 世界观纠正与穹顶重建（对应 L1）

```text
【任务阶段】L1 · 世界观与上方穹顶锁定（海底 seabed）
【唯一参考】先读取 docs/OCEAN-STAR-REFERENCE.md §7 与 docs/reference/oceanstar/REF5-underwater-3d-lite.jpg、REF6-underwater-3d-clear.jpg。
【必须改什么】
1. 彻底删除任何陆地/水上元素：天空穹顶、云层、太阳圆盘、暖色地平线、花粉微粒（如存在 `ocean-star-sky` 节点必须移除）。
2. 在 src/render/assets/ocean-star/materials.ts 实现从下往上看的水面穹顶着色器 `waterSurfaceDome`：
   - 底部水体深海青蓝 -> 中部孔雀蓝 -> 上部透视压缩的水平波纹水面底面（暗青波谷 + 亮青波峰）；
   - 顶部偏左上设紧致 Snell 透光高光带，输出必须做红通道压制与上限钳位（避免 ACES 后泛白失饱和）；
   - 严禁出现云朵、太阳与地平线。
3. 将 PMREM 环境贴图替换为水下版本（上方青蓝水面 + 下方湿沙反射）。
4. 在 verifyRuntime() 暴露 `underwater: { hasWaterSurfaceDome, hasSkyDome, ... }` 并写入 e2e/smoke.mjs 断言。
【硬禁止】
- 禁止 git reset；禁止恢复任何 primitive 占位模型或降级回退可见物；禁止把构建/截图丢后台后退出。
【验收命令】
npx tsc --noEmit && bash scripts/build-tests.sh && node --test src/game/ && npm run build && node e2e/smoke.mjs
```

### 模板 T2 — 8 地标版式、接地与远景纵深校准（对应 L2）

```text
【任务阶段】L2 · 版式体块与接地校准
【唯一参考】对比 docs/reference/oceanstar/REF1-coast-highest-weight.jpg（版式/8地标）与上一轮对照图 <docs/reference/oceanstar/shots/round-N-cmp.png>。
【本轮发现的体块差异】
- <差异1：例如 pitted-cliff 烘焙残留石碑遮挡左侧气孔岩面，需旋转 rotY 并微调位移>
- <差异2：例如 orange-coral 底座略浮，需下沉 y 偏移并补紧致接触阴影>
- <差异3：例如远景山脊与礁拱过高遮住上方水面穹顶，需下压拱顶高度让出顶部 18% 水面视野>
【约束】
- 保持 src/game/ocean-star.ts 零 `three` 导入；8 个锚点（pitted-cliff / emblem-slab / orange-coral / sandstone-terrace / cave-opening / blob-coral / starfish / ridge-backdrop）严格各 1 实例；
- 可走覆盖率 >= 90%，台级高差 <= 0.45m，零空气墙。
【验收命令】
npx tsc --noEmit && bash scripts/build-tests.sh && node --test src/game/ && npm run build && ROUND=<N+1> node scripts/shoot-ocean-star.mjs
```

### 模板 T3 — 水下主光、色温分离与三层雾化（对应 L3）

```text
【任务阶段】L3 · 水下光照模型与青蓝深度雾
【参考基准】REF5 / REF6 水下观感（整体青蓝环境 + 暖色仅作地标点缀）。
【物理与风格规则】
1. 直射主光（DirectionalLight）自上方水面偏左上（约 (-5, 29, 11)）向下投射软阴影（PCFSoftShadowMap 1024），色温保持中性微暖白（0xfff5e4），确保浅水直射下的湿沙与橙珊瑚不被洗成青灰。
2. 半球光（HemisphereLight）顶部用饱和青蓝水面色（0x3abcf6）、底部用湿沙暖反光（0xba9662）；背向补光用深海蓝（0x1f76dc）。
3. 着色器三层水下散射雾：`uFogNearStart ~ 18m`、`uFogMidEnd ~ 46m`（0x1e74d0）、`uFogFarEnd ~ 92m`（0x164ea8），保证中景地标鲜明、远景山脊明显蓝移。
4. 所有实体岩块、珊瑚、蘑菇与主角脚下必须保留深海靛蓝接触阴影贴片（contactShadowCount >= 20）。
【验收】检查 `round-<N>-cmp.png` 亮度均值在 120–145（贴近 REF5 129.7 / REF6 132.6）且无悬浮感。
```

### 模板 T4 — 卡通材质分层、湿沙焦散与单资产定向校色（对应 L4）

```text
【任务阶段】L4 · 材质分层、流动焦散与 5 区色相/饱和度收敛
【输入数据】上一轮 `scripts/measure-look.mjs` 输出：
- medSat=<当前值> (ratio=<当前值>, 上限 <= 1.250)
- 5 区色相偏差：<粘贴 5 行 hue 实测输出>
【调整规则】
1. 湿沙地（materials.ts）：底色保持低中饱和暖沙米（~#dec8a2），叠加双层滚动细丝 Voronoi 焦散（edge 阈值 <= 0.06、幂次 >= 3.0、世界 UV 频率 0.22–0.31），叠加微弱菲涅尔湿沙反光。
2. 岩体与台阶（glb-loader.ts）：对朝上法线（smoothstep(0.18, 0.74, N.y)）投射轻度细丝青色焦散（0.07–0.15），禁止粗大网格条纹；岩体暗部走深海靛蓝偏移，不发灰。
3. 定向色域修正：
   - 橙珊瑚（coral-orange）在 ACES 下易偏朱红，需抬高 G/R 比例至 ~0.66 锚定琥珀橙；
   - 叶纹石碑（stone-emblem）石体压暗至哑光冷灰蓝并限制高亮上限，发光掩码严格限定高 (G-R)&(B-R) 的雕刻叶纹像素，禁止石面烤白；
   - 右侧台地（plateau-a / stairs）冷转暖奶油砂岩，纵面保留强冷蓝阴影形成阶梯体积感；
   - 洞窟（cave-glow）外岩走冷钢蓝灰，洞内保持深暗底色衬托暖粉晶簇与局部点光。
【验收】`node scripts/measure-look.mjs` 输出 `LOOK OK`（`satRatio <= 1.25` 且 5 区色相偏差全部 `<= 25°`）。
```

### 模板 T5 — 后处理链与移动端降级校验（对应 L5）

```text
【任务阶段】L5 · 后处理调优与画质档位降级
【代码落点】src/render/postprocess.ts、src/main.ts
【约束】
1. 管线顺序固定：`RenderPass(HDR+DepthTexture)` -> `DepthAwareOutlinePass(深海靛蓝 0x1b3872，远距淡出)` -> `UnrealBloomPass(阈值 >= 1.04，强度 0.12–0.16，仅对自发光与水光点起辉)` -> `SMAAPass(high)` -> `OutputPass(ACES)` -> `FXAAPass(medium)`；`low` 档直出原生 ACES + 保留接触 AO。
2. 严禁出现 WebGL2 深度缓冲读写反馈环（renderTarget2 必须独立挂载 DepthTexture）。
3. draw calls <= 320，triangles <= 700k，DPR <= 2。
【验收】`node e2e/smoke.mjs` 验证 high/medium/low 三档切换、0 console/page error、预算全绿。
```

### 模板 T6 — 水下氛围生命力与单轮自审闭环（对应 L6）

```text
【任务阶段】L6 · 体积光束/气泡/鱼群/海草摆动 + 第 <N> 轮视觉自审
【必须完成】
1. 体积光束（god rays）：>= 6 道斜向青蓝光柱置于中远景水体（z ~ -16..-21，y 偏上），锐利边缘（pow(sin, 2.5)）与适度不透明度（0.12–0.15），绝不洗白中景珊瑚。
2. 氛围生命力（全走 InstancedMesh / Points，低 draw call）：
   - 5 柱上升菲涅尔气泡串（>= 40 粒，带正弦漂移与顶端缩放消隐）；
   - 2 群远景鱼群剪影（>= 12 条，沿椭圆轨迹切线朝向游动于上方青蓝水窗中）；
   - 悬浮海洋微粒（>= 120 粒缓慢漂浮）；
   - 海草与珊瑚多频水流摆动（低频波浪叠加）。
3. 同步执行全套 6 门禁 + `ROUND=<N> node scripts/shoot-ocean-star.mjs`，打开 `round-<N>-cmp.png` 逐区列出差异并回填 `docs/OCEAN-STAR.md` 迭代记录表。
```

---

## 3. 机器可验证判据总表

每一阶与每一轮迭代都以**自动化脚本退出码为 0** 作为客观判据，杜绝“肉眼觉得差不多”：

| 类别 | 断言项 | 阈值 / 精确条件 | 执行脚本 | 对应阶梯 |
| --- | --- | --- | --- | :---: |
| **类型与纯逻辑** | TypeScript 编译 + 逻辑单测 | `0` 错误，`20/20` tests pass（改测试后先 `bash scripts/build-tests.sh`） | `npx tsc --noEmit && node --test src/game/` | L1–L2 |
| **8 地标唯一性** | 8 锚点数据层 + 场景图计数 | 每项严格 `=== 1` | `ocean-star.test.ts` & `e2e/smoke.mjs` | L2 |
| **可走性与封口** | 0.5m Flood Fill / 台级 / 逃逸 | 覆盖率 `>= 90%`、可走面积 `>= 100 m²`、台级 `<= 0.45m`、无 `y < -0.30`、逃逸 `=== 0` | `ocean-star.test.ts` & `e2e/smoke.mjs` | L2 |
| **零占位契约 (§0)** | 首帧即最终态 + 失败重试 | `heroSource==='express'`、`glbs===20/20`、`hasPrimitiveRobotNodes===false`、`loadingVisible===false`；断网停在加载页可重试恢复 | `e2e/smoke.mjs` & `measure-look.mjs` | L1 |
| **海底世界观 (§7)** | 水面穹顶 + 零天空 + 水下元素 | `hasWaterSurfaceDome===true`、`hasSkyDome===false`、`godRayCount>=4`、`bubbleCount>=20`、`fishCount>=8`、`moteCount>=60` | `e2e/smoke.mjs` & `measure-look.mjs` | L1 / L6 |
| **光照与焦散** | 软阴影 + 接触 AO + 沙地焦散 | `shadowMapEnabled===true`、`contactShadowCount>=20`、`groundCaustics.enabled===true && hasCausticMap && strength>0` | `e2e/smoke.mjs` & `measure-look.mjs` | L3 / L4 |
| **后处理与性能** | EffectComposer + 预算 + 包体 | `aces && bloom && outline`、三档切换成功、`calls<=320`、`tris<=700k`、`public/models/oceanstar/<=14MB`、`DPR<=2` | `e2e/smoke.mjs` & `ocean-star.test.ts` | L5 |
| **横屏亮度带** | `844×390` 实玩帧亮度分布 | `mean ∈ [110, 215]`、`p95 >= 175`、`darkFrac <= 0.05` | `scripts/measure-look.mjs` | L3 / L5 |
| **水下取色门禁** | `1280×720` 对照 REF6（兼报 REF5） | 中位饱和度 `shot / ref6 <= 1.250`；5 区（左岩壁/中珊瑚/右台地/前景湿沙/上方水面）环形平均色相偏差全部 `<= 25°` | `scripts/measure-look.mjs` & `ref1-metrics.mjs` | L4 / L6 |
| **竖屏适配** | `390×844` 移动端 HUD | 零横向/纵向滚动条、全部按钮 `>= 48×48px`、按钮与区域条零重叠 | `e2e/smoke.mjs` | L5 / L6 |

---

## 4. 参考图对应表（REF1–REF6 职责边界）

| 参考图 | 文件路径 | 核心管辖内容 | 对应提示词模板 | 主要映射代码与区域 |
| --- | --- | --- | :---: | --- |
| **REF1** | `docs/reference/oceanstar/REF1-coast-highest-weight.jpg` | **版式与 8 地标唯一基准**：左 1/3 气孔岩壁、左下叶纹石碑、中央偏上橙珊瑚、右上层叠砂岩台地、右中洞口与暖晶、右前绿团块珊瑚、中前海星、背景紫蓝山脊与拱门（**不采用其蓝天白云光照**，已被 §7 取代） | **T2** | `src/game/ocean-star.ts`、`src/render/ocean-star.ts`（8 锚点与 `ref4-hero` 主相机） |
| **REF2** | `docs/reference/oceanstar/REF2-underwater-panorama.jpg` | **大场景纵深与远景礁拱**：多层远山剪影、左远景大礁拱（`arch-large`）、次礁拱（`arch-small`）、圆形台地（`plateau-round`）、深水透视 | **T2 / T3** | `src/render/assets/ocean-star/landmarks.ts`、`ocean-star.ts`（`ocean-star-distant-vistas`） |
| **REF3** | `docs/reference/oceanstar/REF3-underwater-path.jpg` | **沙路过渡带与地面焦散**：中央弯曲沙路、两侧岩块/粉紫珊瑚/小蘑菇/海草过渡、动态 Voronoi 焦散光斑 | **T4** | `materials.ts`（`createCausticTexture` / `createWetSandTexture`）、`ocean-star.ts`（地面与过渡摆件） |
| **REF4** | `docs/reference/oceanstar/REF4-underwater-arch.jpg` | **符文发光与前景小件**：发光符文拱门（`gate-ruin`）、青色晶簇（`crystal`）、海星与上升气泡氛围 | **T4 / T6** | `glb-loader.ts`（`cyan` 自发光掩码）、`ocean-star.ts`（气泡串与晶簇） |
| **REF5** | `docs/reference/oceanstar/REF5-underwater-3d-lite.jpg` | **海底氛围与 3D 体积感校准**：上方波纹水面与明显斜向体积光束、青蓝环境基调、朝上岩壁与湿沙上的发光焦散网、气孔暗部、气泡链与远景鱼群剪影 | **T1 / T3 / T4 / T6** | `materials.ts`（`waterSurfaceDome` / `godRay` / `bubble` / 焦散）、`glb-loader.ts`（朝上岩面焦散）、`ocean-star.ts`（鱼群/气泡/光柱） |
| **REF6** | `docs/reference/oceanstar/REF6-underwater-3d-clear.jpg` | **海底清晰度、材质分层与取色基准**：干净的湿沙暖斑与钢蓝岩体分层、清晰的砂岩阶梯冷暗面、鲜明琥珀橙珊瑚点缀、克制的整体饱和度（`medSat = 0.439`） | **T3 / T4 / T5** | `scripts/ref1-metrics.mjs`（5 区色相与饱和度主基准）、`glb-loader.ts`（20 件材质校色）、`postprocess.ts` |

---

## 5. 失败案例库（真实踩坑记录，防重复犯错）

| # | 失败做法（实测踩坑） | 现象与数值证据 | 根因分析 | 正确解法 |
| :-: | --- | --- | --- | --- |
| **F1** | **把海底场景做成水上蓝天沙滩**（Round 1） | 顶部出现暖桃色天空、积云与太阳光晕；画面完全违背海洋星海底设定，被用户直接叫停 | 机械照搬 REF1 顶部天空，忽略用户原话「注意是海底的场景」与 REF5/REF6 水下透光模型 | 按 §7 删除 `ocean-star-sky`，改为透视波纹水面穹顶 `waterSurfaceDome` + 体积光束 + 青蓝散射雾 + 气泡/鱼群/微粒 |
| **F2** | **高亮度水面穹顶 + 7 层重叠 Additive 光柱 + 低阈值 Bloom**（Round 2） | `water-surface` 饱和度暴跌至 **`0.022`**（REF6 为 `0.751`），画面左上与中景橙珊瑚被糊成一片奶白雾 | 穹顶输出 `1.18` + 多层 `AdditiveBlending(0.17)` 叠穿 `1.6+`，叠加 `Bloom(threshold=0.96)` 在 ACES Filmic 高光压平段直接漂白 | 穹顶压低 R 通道并限幅 `(0.56, 0.94, 1.02)`；光柱移至中远景水体且收窄剖面（`pow(sin, 2.5)`）；Bloom 阈值保持 `1.05` 仅照亮真自发光 |
| **F3** | **主直射光也刷成冷青色（`0xdaf6ff`）+ 强青湿沙高光**（Round 2） | `foreground-sand` 色相跑偏至 **`200.9°`**（Δ `162.3°` FAIL），湿沙变灰绿泥地，暖地标全暗淡 | 真实浅海底直射阳光仍偏中性暖白，只有环境天光/暗部/远处散射是青蓝；主光刷青会把暖色反照率乘死 | 实行**色温分离**：主光中性微暖白（`0xfff5e4`），半球顶光/背光/阴影偏移/三层雾全用深海青蓝；湿沙色相瞬间回到暖金米（Δ `16.8°` PASS） |
| **F4** | **大步长粗边 Voronoi 焦散直接铺满前景色块与洞窟岩体**（Round 2） | 沙地像龟裂黄土块，前景蓝岩与洞口表面被粗大白色几何条纹割裂 | `edge = 1 - (d2 - d1)/0.088` 线太宽且世界 UV 频率过低（`0.14`），在低模大平石面上显脏 | 收紧 Voronoi 细丝宽度（`0.056` + `pow(..., 3.0)`），提高世界 UV 频率（沙地 `0.23/0.31`，岩体 `0.26/0.34`），岩体强度压至 `0.07–0.14` |
| **F5** | **叶纹石碑宽松青色掩码 + 高自发光强度（`glow=1.4`）**（Round 2–3） | 石碑整块正面烤成一片惨白发光冰块，看不清叶纹与倒角石面 | Tripo 烘焙贴图在叶纹周围已有大面积浅青泛光，低阈值 `g-r > 0.16` 误把整面浅石判成发光区 | 压暗石体基底至哑光冷钢蓝并钳位亮度上限 `min(osLum, 0.78)`；收紧掩码阈值（`g-r > 0.22 && b-r > 0.24`）并将 `glowStrength` 降到 `0.55` |
| **F6** | **全场景同步提饱和 + 橙珊瑚低 G/R 比例**（Round 3） | `medSat ratio = 1.299 > 1.250` FAIL；`center-coral` 色相 **`267.5°`**（Δ `27.2°` FAIL）偏红发紫 | 沙地过黄、岩体过电光蓝抬高全图饱和中位数；橙珊瑚在 ACES 色调映射下低 `G/R`（0.54）会向朱红偏移，与蓝色山脊环形平均后拉向紫色 | 温和回收沙地/洞窟/台阶饱和度（`satRatio` 降至 **`1.217`**），将橙珊瑚 `G/R` 提至 `0.66` + 暖琥珀 `0xffac3c`（`center-coral` Δ 降至 **`12.6°`**，vs REF5 仅 **`2.2°`**） |

---

## 6. 30 分钟上手清单（新 Agent / 开发者标准 SOP）

| 时间段 | 动作 | 具体命令 / 检查点 | 产出 |
| :---: | --- | --- | --- |
| **00–05 min** | **读唯一真实源 + 看图** | 按序读 `docs/00-INDEX.md` → `docs/DIRECTIVES.md` → `docs/STATE.md` → `docs/OCEAN-STAR-REFERENCE.md`（§7）；同时打开 `REF1`、`REF5`、`REF6` 与最新 `round-<N>-cmp.png` | 明确本轮只改哪 1–2 个阶梯，不破坏已锁定约束 |
| **05–10 min** | **跑现网基线，锁定当前数值** | `npx tsc --noEmit && node --test src/game/ && npm run build && SEER_FAST=1 node scripts/measure-look.mjs` | 记录改动前 `meanLuma`、`satRatio`、5 区色相 Δ、`calls/tris` |
| **10–20 min** | **套用对应模板单点修改** | 从本文 §2 选 T1–T6 中对应模板修改渲染参数/着色器/摆位；若改了 `src/game/*.test.ts` 立刻跑 `bash scripts/build-tests.sh` | 干净小步 Diff（严禁 `git reset`，严禁引入占位模型） |
| **20–27 min** | **前台同步跑全套 6 门禁 + 截图** | 依次前台执行：<br>`npx tsc --noEmit`<br>`bash scripts/build-tests.sh && node --test src/game/`<br>`npm run build`<br>`ROUND=<N+1> node scripts/shoot-ocean-star.mjs`<br>`node e2e/smoke.mjs`<br>`node scripts/measure-look.mjs` | 产出新 `round-<N+1>-cmp.png`（REF5 \| REF6 \| 本轮三栏并排）与全绿门禁日志 |
| **27–30 min** | **看图自审 + 写文档 + 提交** | 用图像工具打开 `round-<N+1>-cmp.png`、横屏与竖屏实玩图；将差异、改动与真实数值写入 `docs/OCEAN-STAR.md` 迭代记录表与 `docs/STATE.md`；在 `ocean-star` 分支 commit | 可复现的图像证据 + 数据台账 + 干净提交 |
