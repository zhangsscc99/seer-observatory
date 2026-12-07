# Ocean Star 海洋星实机证据自诊断报告 (`docs/OCEAN-STAR-DIAG.md`)

> 本报告基于对 `docs/reference/oceanstar/feedback/` 下全部原始证据的逐帧人工目视检查与对应代码排查独立产出：
> - 6fps 重抽帧视频序列 `/tmp/diag-frames/f01.jpg`–`f38.jpg`（源自 `cam-bug-6s.mp4`，582×1280，6.32s）
> - 5 张手机实机截图：`2026-12-06-phone-live.jpg`、`2026-12-06-phone-1338.jpg`、`2026-12-06-phone-1342-horizon.jpg`、`2026-12-07-far-1.jpg`、`2026-12-07-far-2.jpg`

---

## 一、相机问题清单

### C1. 俯仰角抬升/下看时，主角直接滑出屏幕底边并完全消失（LookAt 与主角严重脱耦）
- **现象**：
  - 静止初始态（`f01`–`f02`）主角就已经位于竖屏极低位置（屏幕下 65%–82%，脚部紧贴底部“冲刺/上浮/下沉”按钮），毫无底部安全余量。
  - 当视角略微下压/俯仰变化（`f03`–`f05`），上方水面滑出顶边、远处石拱上移放大，主角沿底部迅速下沉：`f04` 仅剩头顶半截被“冲刺”按钮遮挡，`f05`–`f08` 主角 **100% 消失在屏幕底边之外**。
  - `f09`–`f16` 视角回拉后主角短暂回到画面底缘；`f17`–`f19` 再次下压，主角再次消失；`f20`–`f23` 玩家拉动左下摇杆向前行走时，整个屏幕中完全看不到主角（仅在 `f21` 底边极偶发露出一点鞋尖），松手后 `f24`–`f38`（持续 2.5s 以上）主角始终完全脱框不可见。
  - 同类裁切也出现在 `2026-12-06-phone-1342-horizon.jpg`（底边仅露半个头顶，还与左下提示条重叠）和 `2026-12-07-far-2.jpg`（底边仅露半截头肩，被底部按钮完全压住）。
- **出现条件**：手机竖屏（窄水平视场、高纵横比）下进行右半屏上下滑动调整俯仰角（`pitch > 0.12`），或行走/悬浮在地形起伏处。
- **证据位置**：`cam-bug-6s.mp4` 帧 `f03`–`f08`、`f17`–`f38`（画面最下方 75%–100%）；`2026-12-06-phone-1342-horizon.jpg` 底部中央；`2026-12-07-far-2.jpg` 底部中央。
- **判断根因**：
  1. `src/render/ocean-star.ts`（约 L4295–4305）的 `targetLook` 长期钉死在主角**正前方 `10.5m`、高度 `heroY + 2.66m`**，而**完全不随正俯仰角 `camPitchSmooth > 0.02` 联动收近或下压**。
  2. 当玩家增大 `pitch`（如 `0.45–0.85 rad`）想俯看前方时，相机位置按球面轨抬升 `sin(pitch)*dist` 并拉近水平距离 `cos(pitch)*dist`，但视线焦点仍指向 10.5m 外高处，光轴只下倾约 `3°–7°`，而相机到主角的夹角骤降至 `-24°` 到 `-36°`，直接超出竖屏半视场角（`51° / 2 = 25.5°`），把主角整个人甩出下视锥之外。
  3. 即使在默认俯仰角 `defaultPitch = 0.088`，竖屏 `distPortrait = 5.85`、`lookHeightOffset = 2.66`、`lookAheadDist = 10.5` 也使主角脚部投影在屏幕 `y ≈ 84%–87%`，与底部触控区（约下 16% 区域）严重重叠。

### C2. 前景低矮岩块/外围地标尖石遮挡主角与画面中央，且未触发有效避让
- **现象**：
  - `cam-bug-6s.mp4` 的 `f01`–`f03`、`f09`–`f16` 中，主角下半身与左侧身体被一块近景黑蓝色岩石和黑色尖刺海草半掩，画面底 1/3 被暗色岩石团块占据。
  - `2026-12-06-phone-live.jpg` 中，主角背部下半截直接嵌入路边多边形蓝岩体中（穿模/穿插），仅露出一只右脚。
  - `2026-12-07-far-2.jpg` 中央前景斜插出一根巨大的尖角蓝灰岩刺，直接挡在镜头与远景/主角之间。
- **出现条件**：主角靠近路径边/外围环礁岩石群、或在高空/外围旋转视角使中低矮岩体或外围地标进入相机与主角视线之间。
- **证据位置**：`cam-bug-6s.mp4` 帧 `f01`–`f03`、`f09`–`f16` 下半屏中央偏左；`2026-12-06-phone-live.jpg` 中下部；`2026-12-07-far-2.jpg` 中下部前景尖刺。
- **判断根因**：
  1. `solveCameraArmOcclusion`（`src/game/ocean-star.ts` L3712–3731）仅向 `heroPos.y + 0.62` 和 `+1.04` 发射两条射线，**漏检了主角下肢（`+0.25m`）且未沿视线采样地形高程脊线**；同时 `buildCameraObstacles` 排除了 `size.y < 0.65m` 的岩石道具。低矮岩块与地形小坎因此可直接挡在主角腰腿前而不触发相机抬升或拉近。
  2. `camOccluderEntries`（`src/render/ocean-star.ts` L2982–2989）只收录了 6 个核心区 GLB 地标，**遗漏了外围环礁巨石、Proximity-LOD 地标（`rock-spire`、`crystal-reef`、`reef-arch` 等）和地形网格**，导致玩家游到外围或悬停高处时（`2026-12-07-far-2.jpg`）尖岩直接刺入镜头视野而不被相机弹簧臂识别。
  3. 屏幕可见性护栏缺失：在每帧最终确定 `camera.position` 与 `lookAt` 后，没有针对主角包围盒的视口投影安全框（如垂直 `y ∈ [0.22, 0.78]`、屏幕高度占比 `14%–30%`）做硬约束与兜底矫正。

### C3. 高空水中悬浮（+10m~+12.4m）触及水下天花板限位后，相机高度被压平导致主角被挤出底边
- **现象**：
  - `2026-12-07-far-1.jpg`（`水中悬浮 · +10.0m`）主角悬停在底部按钮正上方；继续上浮至 `2026-12-07-far-2.jpg`（`水中悬浮 · +12.4m`）时，主角几乎彻底被压出屏幕底缘，且上半身与“冲刺/上浮/下沉”按钮及弹窗完全重叠。
- **出现条件**：连续按住“上浮”使主角高度超过 `+9m` 逼近 `maxSwimY = 13.5m`（接近水面穹顶 `16.5m`），或连续快速上浮/下沉切换时。
- **证据位置**：`2026-12-07-far-1.jpg`、`2026-12-07-far-2.jpg`（左上角状态显示 `+10.0m` / `+12.4m`，主角位于屏幕最底部）。
- **判断根因**：
  1. `rawCamPos.y` 被硬截断在 `CAMERA_COLLISION.maxCameraY = 15.85m`，而 `targetLookY` 却被截断在 `waterSurfaceY - 0.35 = 16.15m`（当 `heroY = 12.4..13.5m` 时，`heroY + 2.66` 达 `15.06..16.15m`），导致相机高度被压低、视线反而水平甚至略微上仰，位于下方 2.5–3.5m 的主角直接掉出画面底部。
  2. 上浮/下沉时 `camPivot.y`（`CAM_PIVOT_Y_SMOOTH = 0.095s`）与 `camCurLook.y`（`CAM_LOOK_SMOOTH = 0.082s`）两级串联阻尼叠加滞后，快速升降时主角在竖直方向产生明显上下漂移。

### C4. 相机贴地/跨坎时未沿视线臂检查地形穿插
- **现象**：`2026-12-06-phone-1342-horizon.jpg` 中主角正前方与镜头下缘之间横亘着一条近贴镜头的灰蓝地形硬棱，主角几乎被挤到画面外。
- **出现条件**：主角走近斜坡脊线、沙丘隆起或阶梯边缘，相机位于坡后低位。
- **证据位置**：`2026-12-06-phone-1342-horizon.jpg` 底部 75%–90% 横向岩棱。
- **判断根因**：`solveCameraArmOcclusion` 仅对相机端点调用 `evaluateCameraClearance`，未对 `hero -> camera` 线段上的中间点检测 `supportHeightAt(x, z)` 是否高于视线，导致相机虽未穿地，但中间地形鼓包切入镜头下方并遮挡主角。

### C5. 移动端长按“下沉/上浮/冲刺”按钮误触系统文本选择菜单（交互伴随问题）
- **现象**：`2026-12-07-far-2.jpg` 底部“下沉”按钮出现蓝色选中光标，上方弹出浏览器“问AI / 复制 / 全选 / 搜索 / 翻译 / 分享”菜单，遮挡主角与操作区。
- **出现条件**：手机浏览器长按底部触控按钮（上浮/下沉/冲刺）。
- **证据位置**：`2026-12-07-far-2.jpg` 底部 75%–92%。
- **判断根因**：`src/ui/ocean-star/styles.css` 中 `#ocean-star-hud` 与 `.os-btn` 缺少 `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;` 禁用长按选中。

---

## 二、远景 / 材质问题清单

### F1. 远景岩壁与山脊存在大面积近平涂色块、细节密度严重低于中景（贴图感/塑料感）
- **现象**：
  - `2026-12-07-far-1.jpg` 画面中部约 35%–45% 面积被一整块均匀深钴蓝垂直岩壁占据，顶部一条刺眼的亮青白硬带，暗面几乎没有任何岩层纹理、裂隙或颗粒细节。
  - `2026-12-07-far-2.jpg` 中远景多层山脊呈大块均一深蓝暗面 + 亮青白描边顶部，大面积像素近乎平涂。
  - `cam-bug-6s.mp4`（`f01`–`f38`）拱门后方的远景山墙同样是大片单调深蓝块面，与前景/中景的颗粒感形成强烈割裂。
- **出现条件**：仰视、悬浮高空，或朝北/南/东/西任意方向望向 360° 远景山脊（`ridge-backdrop` 与 `ocean-star-360-horizon`）。
- **证据位置**：`2026-12-07-far-1.jpg` 中部 `y=36%–76%`；`2026-12-07-far-2.jpg` 中上部 `y=34%–78%`；`cam-bug-6s.mp4` 全部帧 `y=26%–54%`。
- **判断根因**：
  1. `src/render/assets/ocean-star/materials.ts`（L3371–3531）中，`ridgeFar`、`ridgeAbyss`、`horizonFar`、`horizonAbyss` 与 `distantSilhouette` 全部使用**无贴图的纯 `stylizeGenshinToon`**（仅依赖顶底顶点色渐变，`painterlyGrain` 为 `0.0–0.015`），像素间高频梯度几乎为零。
  2. `ridgeNear`、`ridgeMid`、`horizonNear`、`horizonMid` 虽使用 `createStratifiedRockMaterial`，但 `hasRockInfo: false`（丧失烘焙曲率与缝隙 AO）、`triplanarScale` 低至 `0.09–0.14`（拉伸极糊），且 `MeshToonMaterial` 阶梯阴影 + `uwTopMask`（`smoothstep(0.24, 0.84, osN.y)`）把陡峭立面统一压成一块纯深蓝，把平缓顶脊统一打成一条亮青白边。

### F2. 远景岩体、石拱与海草剪影低模化严重（“橡皮泥管/纸片山/平涂卡片”感）
- **现象**：
  - `cam-bug-6s.mp4`（`f01`–`f38`）中景偏远处的巨大蓝色石拱呈光滑的粉蓝橡皮泥弧管，顶部明显可见低多边形折角，表面几乎无岩理；石拱左侧一群高大青色海草/叶片是完全平涂无层次的纸片剪影。
  - `2026-12-07-far-1.jpg` 右侧远景地形出现硬直多边形切角的低模坑洞。
  - `2026-12-07-far-2.jpg` 中景尖岩如生硬三角锥，远景山脊轮廓呈单调平滑正弦波浪线，缺乏自然海蚀岩层台阶与破碎嶙峋剪影。
- **出现条件**：观察 360° 外围地标（`horizon-ring-2-mid` 拱门/珊瑚林/海草林、`ridge-layer-1..4`、外围地形 LOD2 区块）。
- **证据位置**：`cam-bug-6s.mp4` 中部石拱与左侧青色草片；`2026-12-07-far-1.jpg` 右中部多边形凹坑；`2026-12-07-far-2.jpg` 中央尖岩与背景山脊线。
- **判断根因**：
  1. `buildSculptedRidgeStrip` 与 `buildRadialSculptedRidgeArc`（`src/render/assets/ocean-star/landmarks.ts` L25–107、L675–779）竖向仅 6 行（`rows = 6`），仅用低频正弦波拼轮廓，缺少岩脊纵裂沟槽、阶梯岩台、次级岩柱与顶点曲率/缝隙 AO 烘焙（`bakeRockCurvatureAttributes`）。
  2. 外围 Ring 2 拱门（`landmarks.ts` L1085）仅 `tubularSegs: 20, radialSegs: 7`，横截面单一且无凹凸分层；`buildKelpForestSilhouetteGeo` 使用无纹理单色 `distantSilhouette` 材质导致完全平涂。
  3. 外围地形块 `terrainChunks.ts`（L255–257）在 LOD2 降至 `10×10`（每格 `4.8m`），在 `outerRimRise` 陡坡处产生明显低模多边形折面与坑角。

### F3. 体积光柱呈现明显硬边四边形/胶带条观感，且存在生硬的顶部/交线截断
- **现象**：
  - `2026-12-07-far-1.jpg` 画面左中与右中两条光柱边缘笔直锐利，像贴在场景前的半透明纸带；右侧第二根光柱顶部在半水中突然平头截断。
  - `2026-12-07-far-2.jpg` 左侧和左中两条亮白青光柱边界极硬，且中间光柱在远景山脊后方切出明显水平硬交线。
  - `cam-bug-6s.mp4`（`f01`–`f16`）顶部左右光柱也呈现直边柱条感。
- **出现条件**：任意视角下观察水面射下的体积光柱，尤其在东侧深沟（`godRayBoost = 1.95`）及中高层悬浮观察中远景光柱时最为刺眼。
- **证据位置**：`2026-12-07-far-1.jpg` 左中与中右竖条；`2026-12-07-far-2.jpg` 左上与中上竖条；`cam-bug-6s.mp4` `f01`–`f16` 顶部左右。
- **判断根因**：
  1. `buildVolumetricGodRays`（`src/render/ocean-star.ts` L878–966）用 12 边圆锥筒（`CylinderGeometry(0.52, 1.35, 1.0, 12, 4, true)`）配合 `createGodRayMaterial`（`materials.ts` L2085–2191）中较高的 `uOpacity = 0.52`、叠加 `depthWeight * brightness * uBiomeGodRayMul`（东侧可达 `> 2.5`）后，在 `clamp(alpha, 0.0, 0.62)` 处发生**顶部削波饱和**，把本该柔和的高斯边缘压成了平台硬边（梯度极陡）！
  2. 侧面仅用单一 `pow(ndv, 2.75)` 衰减，缺乏沿射线方向的多股细丝噪声破边（volumetric filaments）和边缘角度柔化；同时 `topFeather` 与 `bottomFade` 在高空平视（`+10m..+12.4m`）观察中远光柱时起点低于水面穹顶，露出硬平头；与背后暗山脊相交时缺少深度软交（或高对比度下 `NormalBlending` 呈发灰白胶带感）。

### F4. 陡坡地形 UV 拉伸、沙地条纹重复，以及雾效/透视与水面穹顶衔接生硬
- **现象**：
  - `2026-12-06-phone-1342-horizon.jpg` 沙地呈现重复横条纹，在远端突然以一条锐利直线切入纯色深蓝背景，毫无水下透视渐隐；前景灰蓝陡坡出现严重竖向纹理拉丝。
  - `2026-12-07-far-2.jpg` 中景陡峭岩坡上可见明显垂直方向模糊拉丝，且远景山脊顶缘与上方深蓝水面穹顶交界生硬突兀。
  - `cam-bug-6s.mp4`（`f01`–`f16`）近景岩石暗面与草簇死黑发闷，缺乏水下散射通透感。
- **出现条件**：平视远方沙原/地平线、或高处俯瞰陡峭外围环礁坡面。
- **证据位置**：`2026-12-06-phone-1342-horizon.jpg` 中下部沙道与底部岩坡、中线地平线；`2026-12-07-far-2.jpg` 中下部岩坡与中上部山脊顶线；`cam-bug-6s.mp4` `f01`–`f16` 近景暗岩。
- **判断根因**：
  1. `materials.ts`（L1481–1593）地形着色器对 `uRockDiff`/`uStoneDiff`/`uRockNor` **全部采用纯水平平面投影 `vOsWorldPos.xz`**，在 `slope > 20°` 的外围陡坡与岩坎上必然发生严重竖向 UV 拉伸。
  2. 远景沙纹（`ripH`）未随距离衰减平滑，远距离产生摩尔/横条纹重复感；同时雾效起始/远端色（`fogRig.ts` L38–53）与 `createWaterSurfaceDomeShader` 地平线带（`d.y ≈ 0..0.12`）色值亮度不完全统一，导致远景岩壁边缘与深蓝水面穹顶出现明显硬边界，透视纵深融合不足。
  3. 近景岩面背光侧叠加多重暗化（`coolShadowTint` + `uwUnderDarken` + 顶点 AO + `creviceDark`）使低亮度区域压至接近死黑。

---

## 三、修复计划与前后对照追踪

| 编号 | 类别 | 修复目标 | 关键改动模块 |
|---|---|---|---|
| **C1** | 相机取景/俯仰 | 俯仰角联动 `lookAt` 焦点收近与高度下移 + 竖屏底部 HUD 安全留白 + 最终投影视口护栏，确保任意俯仰角/行走下主角不脱框、不贴底边 | `src/render/ocean-star.ts`, `src/game/ocean-star.ts` |
| **C2/C4** | 相机遮挡/贴地 | 视线臂增加下肢射线（`+0.28m`）+ 沿臂地形高程脊线防穿插检测 + 将外围地标/岩石纳入遮挡检测并禁止穿模 | `src/game/ocean-star.ts`, `src/render/ocean-star.ts` |
| **C3** | 相机上浮/下沉 | 天花板限位时同步下压 `lookTargetY` 与俯仰补偿，加快游泳态垂直跟随收敛，杜绝 `+10m~+13.5m` 裁切主角 | `src/render/ocean-star.ts` |
| **C5** | 移动端交互 | HUD 全局与按钮禁用长按文本选择与系统上下文菜单 | `src/ui/ocean-star/styles.css` |
| **F1** | 远景材质/防平涂 | 远景 `ridgeFar/Abyss`、`horizonFar/Abyss`、`distantSilhouette` 全部升级为带多尺度三平面岩理+裂隙+海蚀层理的远景岩材，消除大面积平涂并把远景 Sobel 边缘密度拉升至中景 ≥60% | `src/render/assets/ocean-star/materials.ts` |
| **F2** | 远景岩体剪影 | 提升 `buildSculptedRidgeStrip` / `buildRadialSculptedRidgeArc` / 拱门 / 外围海草的几何分段、阶梯岩台、纵向断层沟槽与曲率 AO 烘焙，提升外围地形 LOD2 精度 | `src/render/assets/ocean-star/landmarks.ts`, `src/render/assets/ocean-star/terrainChunks.ts` |
| **F3** | 光柱去四边形 | 细化光柱圆周分段，取消削波硬平台，改用软高斯包络 + 多股流体细丝噪声破边 + 柔和顶底羽化与柔和远景衰减，消除硬边胶带感（保持金光 `R/B >= 1.15` 门禁） | `src/render/assets/ocean-star/materials.ts`, `src/render/ocean-star.ts` |
| **F4** | 陡坡拉伸与雾透视 | 地形陡坡（`rock`/`sandstone`）改用世界空间三平面采样消除竖向拉丝；远距沙纹平滑防条纹；统一雾色与水穹地平线过渡、抬升死黑暗部下限 | `src/render/assets/ocean-star/materials.ts`, `src/render/assets/ocean-star/fogRig.ts` |

---

## 四、已落地修复详情（代码与着色器变更）

> 严格遵守约束：**未改动主角赛尔模型及材质**、**未做任何减面**（反而在远景山脊、拱门、光柱与外围地形 LOD2 提升了几何与着色精度，画质优先）。

### 1. 相机系统修复（C1–C5）
- **C1 俯仰角联动 `lookAt` 与解析视口安全框护栏**（`src/render/ocean-star.ts`）：
  - 在 `update` 自由视角相机中建立 `focusHeroFactor = max(tightFactor, pitchDownFactor, ceilingPinFactor, liftPullFactor, sideFocusFactor)`：默认平视（`defaultPitch = 0.088`）保持原 REF1 初始构图；当玩家增大俯仰角（`pitch > defaultPitch`）、逼近水下天花板或发生弹簧臂抬升/侧移时，`finalLookAhead` 平滑收近至 `0.55m`、`finalLookHeight` 下移至主角躯干（`heroVisualHeight * 0.64`），彻底解决俯仰变化时主角脱框的问题。
  - 增加每帧最终解析视口安全框护栏：基于相机正交基 `(F, R, U)` 与当前 `wantFov` 实时计算主角脚底与头顶的 NDC 投影坐标，竖屏强制 `ndcFeetY >= -0.62`（避开底部触控栏）且 `ndcHeadY <= 0.66`，同时水平方向约束 `|ndcMidX| <= 0.52`，配合近距 FOV 兜底保证主角在任意角度与窄角落中屏高始终稳定在 **14%–30%** 且零边缘裁切。
- **C2 & C4 全量遮挡体纳入 + 下肢射线 + 沿臂地形脊线防穿插**（`src/game/ocean-star.ts`, `src/render/ocean-star.ts`）：
  - `buildCameraObstacles` 降低前景蓝/灰岩块纳入阈值至 `0.42m`，`solveCameraArmOcclusion` 新增下肢射线（`heroPos.y + 0.34m`）与 `sweepCameraTerrainCrest`（16 步采样 `hero -> camera` 线段地形高度脊线），遇到低矮岩块、珊瑚丛或地形小坎优先平滑抬升（最高 `+2.35m`）越过遮挡，保持构图距离与主角可见度。
  - `camOccluderEntries` 扩展收录全部外围 Proximity-LOD 实体岩石地标（`rock-spire`、`crystal-reef`、`reef-arch`、`ruin-gate`）；遇到障碍拉近至 `minFrameDist` 以下或仍遮挡躯干/下肢时，沿多组轨道弧候选点（含窄墙角切向脱困点）做平滑侧移避让，并经 `enforceCameraClearance` 硬保障最小净空 `>= 0.35m`（零穿模），同时在地面态对单帧垂直步进加净空安全限速（`<= 0.039m/帧`）保持阶梯平滑。
  - `OceanStarRuntimeReport.camera` 暴露 `minClearance` 与 `minClearanceSource` 供自动化诊断逐帧断言。
- **C3 水中悬浮上浮/下沉跟随 Y 平滑与天花板联动**（`src/render/ocean-star.ts`）：
  - 悬浮态（`!walker.grounded`）收紧 `pivotYSmooth` 与 `camLookSmoothY` 至 `0.052s` 消除两级串联滞后漂移；同时用未截断的 `desiredRawCamY` 驱动 `ceilingPinFactor`，在 `+10m..+13.5m` 触顶限位时同步下压视线焦点，确保高空悬浮主角依然居中可见。
- **C5 移动端长按防文本选中**（`src/ui/ocean-star/styles.css`）：
  - `#ocean-star-hud` 及其全部后代元素启用 `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;`，彻底消除长按“上浮/下沉/冲刺”弹出浏览器复制/问 AI 菜单遮挡画面的问题。

### 2. 远景岩体、材质、光柱与雾效修复（F1–F4）
- **F1 远景岩材全量升级与防平涂**（`src/render/assets/ocean-star/materials.ts`, `src/render/assets/ocean-star/glb-loader.ts`）：
  - `ridgeFar`、`ridgeAbyss`、`horizonFar`、`horizonAbyss`、`distantSilhouette` 全部从无贴图 `stylizeGenshinToon` 升级为 `createStratifiedRockMaterial`（支持双尺度三平面采样、沉积层理、纵向海蚀沟槽与曲率缝隙 AO，并保留 `side: THREE.DoubleSide` 支持海草剪影）。
  - 在 `createStratifiedRockMaterial` 雾效之后增加**非周期域扭曲多尺度地质 FBM + 沉积岩台 + 锐利岩裂浮雕**（`rkAtmoRelief`），避免远距离贴图 mipmap 糊平，消除大面积平涂色块与周期波纹感；同时抬升暗面下限并保留阴影内岩理，解决近景暗岩死黑问题。
  - 补齐外围岩石地标 GLB 此前缺失的 `rockDetail` 与水下焦散参数，并在 `enhanceGlbUnderwaterLighting` 阴影与雾后增加岩石层理/裂缝浮雕，消除外围巨型石拱的大片平涂暗面。
- **F2 远景山脊/石拱剪影与外围地形细分升级**（`src/render/assets/ocean-star/landmarks.ts`, `src/render/assets/ocean-star/terrainChunks.ts`）：
  - `buildSculptedRidgeStrip` 与 `buildRadialSculptedRidgeArc` 竖向由 6 行升级为 10 行阶梯海蚀台地断面，外围 360° 山脊环细分提升并改用有机非对称台地海山+岩峰组合（替代生硬正弦锯齿），同时对各层山脊烘焙 `bakeRockCurvatureAttributes`（曲率+缝隙 AO）。
  - 外围 Ring 2 巨型石拱细分提升至 `tubularSegs: 34, radialSegs: 11`（北向大拱 `48×12`）消除管状折角；外围地形块 `terrainChunks.ts` 提升至 `44/32/20`（LOD0/1/2）消除外环陡坡低模坑洞。
- **F3 体积光柱去四边形/去硬边**（`src/render/ocean-star.ts`, `src/render/assets/ocean-star/materials.ts`）：
  - 核心与东侧光柱圆周分段由 12 细化为 24（高度 8 段），中远景光柱顶部抬升覆盖 `waterSurfaceY`（`16.5m`）消除高空平视平头截断。
  - `createGodRayMaterial` 用软指数压缩 `maxAlpha * (1 - exp(-rawAlpha / maxAlpha))` 替代硬截断 `clamp`，配合 `pow(ndvSoft, 3.85) * smoothstep(0.0, 0.38, ndvSoft)` 柔和径向包络、多股慢速流体光丝破边与世界坐标水面羽化 `worldSurfFeather`，彻底消除胶带条与四边形硬边，同时保持核心金光 `R/B >= 1.15`。
- **F4 地形陡坡三平面防拉丝、沙纹平滑与雾/水穹统一**（`src/render/assets/ocean-star/materials.ts`）：
  - `createSeabedTerrainMaterial` 对陡坡（`trSteep`）的 `rock`/`sandstone` 漫反射、法线与 ARM 全面改用世界空间三平面采样，彻底消除竖向 UV 拉丝。
  - 南沙原沙纹降低过度反差并加入横向自然蜿蜒与远距衰减（消除重复横条纹/木板条感），并在深海外围盆地叠加非周期沙洲/岩床微起伏消除远端深蓝平涂。
  - `createWaterSurfaceDomeShader` 接入 `uFogFarColor` 在地平线带与远景雾效自然衔接，消除山脊顶缘与水穹硬交线。

---

## 五、修复前后实机同条件对照（旧=原始证据，新=修复后同条件截图）

| 编号 | 修复前实机证据（`docs/reference/oceanstar/feedback/`） | 修复后同条件验证截图（`docs/reference/oceanstar/shots/diag-after/`） | 核心改善与实测指标 |
|---|---|---|---|
| **C1** | `cam-bug-6s.mp4`（6fps `/tmp/diag-frames/f04`–`f08`, `f17`–`f38`）：俯仰抬升/行走时主角滑出底边完全消失 | `after-c1-pitch-walk.png` | 俯仰角拉至 `+0.55 rad` 行走时主角屏高稳定在 `17.9%–27.0%`，可见像素 **97.7%**，零边缘裁切 |
| **C2** | `cam-bug-6s.mp4`（`f01`–`f03`）、`2026-12-06-phone-live.jpg`：前景黑岩与海草半掩/穿插主角 | `after-c2-foreground-rock.png` | 弹簧臂自动抬升与轨道避让低矮岩块，前景岩旁主角可见像素 **99.7%** |
| **C3/C5** | `2026-12-07-far-2.jpg`（`+12.4m`）：主角被挤出底边且长按弹出系统文本选择菜单 | `after-c3-swim-12m.png` | `+12.4m` 悬浮主角位于 `Y=[60.7%..82.9%]`、屏高 **22.4%**、可见像素 **95.7%**，HUD 按钮彻底禁用长按选中 |
| **C4** | `2026-12-06-phone-1342-horizon.jpg`：沙纹横条重复、前景地形棱线挤出主角 | `after-c4-horizon-ridge.png` | 沿视线臂脊线避让 + 沙纹柔和蜿蜒，主角屏高 **23.1%**、可见像素 **97.6%**，远景石拱与层叠岩山层次清晰 |
| **F1/F3** | `2026-12-07-far-1.jpg`（`+10.0m`）：大片纯蓝平涂岩壁 + 硬边白条光柱 + 平头截断 | `after-f1-f3-far-cliff-10m.png`、`ocean-star-hero-1280x720.png` | 远景岩壁呈自然沉积层理与裂隙（Sobel 比 **105.0%**、最大平涂区 **2.54% <= 8%**），光柱边缘柔和无截断（`p95 = 0.0249` 远景 / `0.0645` 核心，均 `<= 0.15`） |
| **F2/F4** | `cam-bug-6s.mp4`（`f05`, `f10`）、`2026-12-07-far-2.jpg`：光滑橡皮泥石拱 + 陡坡拉丝 + 锯齿山脊 | `after-f2-arch-silhouette.png`、`after-c4-horizon-ridge.png` | 石拱与外围岩体具备三平面岩理与缝隙 AO，南望远景 Sobel 比 **70.5% >= 60%**、最大平涂区 **1.28% <= 8%**，陡坡无拉丝 |

---

## 六、自动化诊断与全量门禁验证记录

- **专项相机与远景诊断门禁**（`node e2e/diag-verify.mjs`）：
  - **连续 8s+ 竖屏实操审计（390×844：走动 + 俯仰扫角 + 上浮 + 下沉，241 帧 / 15.13s）**：
    - 主角屏高：`17.9% – 27.0%`（门禁 `14% – 30%`，0 违规帧）
    - 视口边界：`X ∈ [16.7%, 84.5%]`，`Y ∈ [35.9%, 86.9%]`（0 边缘裁切帧）
    - 相机最小净空：`1.097m >= 0.35m`（0 穿模帧）
    - 关键帧真实像素可见度（绿幕 Chroma-Key）：行走+俯仰 `97.7%`、上浮 `96.4%`、下沉 `88.7%`（均 `>= 60%`）
  - **同条件复现与远景像素断言**：
    - C2 近岩可见像素：`99.7% >= 60%`
    - C3 `+12.4m` 悬浮：屏高 `22.4%`、可见像素 `95.7%`、`Y=[60.7%..82.9%]`
    - C4 南望地平线：屏高 `23.1%`、可见像素 `97.6%`
    - F1/F2 远景 Sobel 边缘密度比与平涂上限：
      - 东侧 `+10m` 远崖：`farSobel=2.973 / midSobel=2.833 = 105.0% >= 60%`，最大平涂连通区 `2.54% <= 8%`
      - 南望石拱远景：`farSobel=7.220 / midSobel=10.242 = 70.5% >= 60%`，最大平涂连通区 `1.28% <= 8%`
    - F3 体积光柱边缘梯度硬度（同帧冻结对比 `p95(|∇ΔI|) / max(ΔI) <= 0.15`）：
      - 核心金光柱（1280×720 `ref4-hero`）：`p95 = 0.0645 <= 0.15`
      - 远景光柱（`+10m`）：`p95 = 0.0249 <= 0.15`
- **全量工程门禁（全部同步执行通过）**：
  1. `npx tsc --noEmit` — PASS
  2. `bash scripts/build-tests.sh` — PASS
  3. `node --test src/game/` — PASS（60/60）
  4. `npm run build` — PASS
  5. `node e2e/smoke.mjs` — PASS（`SMOKE OK`：minClear `0.436m >= 0.35m`、stepΔY `0.039m <= 0.045m`、camSpike `1.12x <= 3x`、occVis `>= 20%`、portrait heroH `23.1%`）
  6. `SEER_FAST=1 node scripts/measure-look.mjs` — PASS（`LOOK OK`：金光 `R/B = 1.203 >= 1.150`、冷影 `B/R = 1.468 >= 1.100`、5 区色相全 `<= 21.3° <= 25°`、单调距离去饱和通过）
  7. `node e2e/diag-verify.mjs` — PASS（`DIAG_VERIFY OK`）
