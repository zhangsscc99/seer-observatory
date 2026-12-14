# A121 深水区梦幻感提升 · 实拍诊断与分层设计

> 对应指令：`docs/DIRECTIVES.md` **A121**（「深水区怎么做得更梦幻一些 让neon截图分析」）。  
> 原则：先实拍、再看图诊断、再分层设计、最后实现与同机位量化复验；**严禁靠整屏泛光糊弄**，梦幻感必须来自大气雾层、体积光柱、生物荧光、漂浮粒子、材质发光与色彩关系的多层协作。

---

## 1. 改前实拍基线（390×844 竖屏 · 高画质）

基线提交：`fc78920`（`os-dreamy`），使用 `node scripts/shoot-a121-dreamy.mjs --phase before` 在 Apple Metal 硬件渲染下拍摄 8 个深水区固定机位（含全部 6 个必拍地标 + 深渊裂隙 + 发光菌落），存档于 [`docs/reference/oceanstar/shots/a121/before/`](reference/oceanstar/shots/a121/before/)，完整指标见 [`before/metrics.json`](reference/oceanstar/shots/a121/before/metrics.json)。

浅水区竖屏参考基线：`meanLuma = 152.65`，`medianLuma = 158`，`medianSat = 0.4898`。  
深水区当前实测：能见度 `126.72 m`，光柱 `8` 道（高档）/ `5` 道（中档）/ `3` 道（低档），漂浮微粒 `384`，光尘 `308`，气泡 `196`，贝尔实例 `0`，炎火猴 `1`。

| 机位 | 截图 | 均亮 / 中位亮 | P10–P90 | 暗部(<45) | 中位饱和度 | 青蓝占比 | 紫粉占比 | 暖金占比 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 01 入口 | [01-entrance.png](reference/oceanstar/shots/a121/before/01-entrance.png) | 119.5 / 120 | 70–156 | 0.3% | 0.515 | 94.6% | 2.2% | 0.9% |
| 02 峡谷夹道 | [02-canyon.png](reference/oceanstar/shots/a121/before/02-canyon.png) | 112.1 / 113 | 66–151 | 0.4% | 0.542 | 83.1% | 0.3% | 14.6% |
| 03 石柱林 | [03-pillars.png](reference/oceanstar/shots/a121/before/03-pillars.png) | 78.1 / 76 | 45–113 | 9.9% | 0.711 | 89.6% | 8.0% | 0.3% |
| 04 水晶洞 | [04-crystal-cave.png](reference/oceanstar/shots/a121/before/04-crystal-cave.png) | 111.8 / 109 | 71–157 | 0.4% | 0.504 | 88.6% | 2.8% | 4.2% |
| 05 符文方尖碑 | [05-obelisk.png](reference/oceanstar/shots/a121/before/05-obelisk.png) | 104.5 / 101 | 53–160 | 3.7% | 0.615 | 97.2% | 1.2% | 0.5% |
| 06 远景总览 | [06-overview.png](reference/oceanstar/shots/a121/before/06-overview.png) | 124.7 / 114 | 62–221 | 1.2% | 0.571 | 97.0% | 1.2% | 0.8% |
| 07 深渊裂隙 | [07-fissure-arch.png](reference/oceanstar/shots/a121/before/07-fissure-arch.png) | 76.6 / 71 | 43–119 | 12.0% | 0.632 | 94.9% | 1.2% | 1.0% |
| 08 发光菌落 | [08-fungi-arch.png](reference/oceanstar/shots/a121/before/08-fungi-arch.png) | 111.8 / 106 | 64–169 | 1.1% | 0.435 | 57.5% | 11.4% | 3.6% |

---

## 2. 逐图视觉自诊：现在的深水区哪里“不梦幻”？

逐张审视全部 8 张竖屏原图，当前深水区更像“写实偏灰的冷水池”，缺少童话/幻想海底的通透层次与生命微光。具体问题定位如下：

1. **远景与中景雾层发平、发灰，没有近/中/远三段空气透视**
   - **定位**：[`01-entrance.png`](reference/oceanstar/shots/a121/before/01-entrance.png) 上方 0%–35%（远处峡谷岩壁）、[`06-overview.png`](reference/oceanstar/shots/a121/before/06-overview.png) 上方 15%–45%（方尖碑后方山脊与远墙）。
   - **现象**：远处岩壁与中景石柱被同一种平淡青灰雾色（`0x155694`）糊成一片，缺少“近处清透松石青 → 中景梦幻靛蓝/微紫薄雾 → 远景深邃宝石蓝与上层水光散射”的层次拉开；远墙的横向条纹在单色雾里显得单调呆板。
   - **根因**：`DeepWaterPass` 仅用单一 `uFogColor` 按距离混合，且 `OceanStarOutputPass`（`src/render/postprocess.ts:913`）对中暗部做了 `43%` 的强去饱和灰化（`mix(rgb, vec3(luma), 0.43 * body)`），把本应幽邃梦幻的深海蓝紫与荧光薄荷色直接压成了灰泥色。

2. **体积光柱偏单调、僵硬、数量与覆盖不足，缺乏色散与水帘感**
   - **定位**：[`01-entrance.png`](reference/oceanstar/shots/a121/before/01-entrance.png) 中上方、`06-overview.png` 中上、`02-canyon.png` 右上；以及 [`03-pillars.png`](reference/oceanstar/shots/a121/before/03-pillars.png) 与 [`07-fissure-arch.png`](reference/oceanstar/shots/a121/before/07-fissure-arch.png) 上半屏（几乎看不到光柱）。
   - **现象**：主视野里只有 1 条突兀的斜直青白光管加 2 条极淡细线，半途就断在半空未能落向方尖碑肩部和海床；石柱林与深渊裂隙几乎无丁达尔光束；光柱颜色为纯单色青（`vec3(0.06, 0.64, 1.0)`），缺少水下光束应有的“暖珍珠青核心 → 柔靛蓝/微紫边缘”的层次感与水波幕帘起伏。

3. **水晶完全不发光，像哑光彩色塑料铅笔**
   - **定位**：[`04-crystal-cave.png`](reference/oceanstar/shots/a121/before/04-crystal-cave.png) 右中区域（`x=48%–98%, y=36%–60%`，金色与蓝色晶簇台）、[`05-obelisk.png`](reference/oceanstar/shots/a121/before/05-obelisk.png) 底部中右（蓝色晶簇）与左下（金色晶簇）、[`03-pillars.png`](reference/oceanstar/shots/a121/before/03-pillars.png) 左下角（金色晶簇）。
   - **现象**：金水晶呈发闷的芥末黄哑光六棱柱，蓝水晶像不透光的浅蓝塑料条；没有根暗顶亮的晶体透光梯度、没有菲涅尔玻璃边缘光、没有呼吸闪烁感、选择性发光溢光极弱（`emissiveIntensity: 0.22/0.075`，`bloom source: 0.42/0.16`），台面也几乎看不到水晶洒下的冷暖光晕。

4. **“发光菌落”实际上完全不发光，也缺少孢子与局部溢光**
   - **定位**：[`08-fungi-arch.png`](reference/oceanstar/shots/a121/before/08-fungi-arch.png) 中部（`x=28%–80%, y=40%–52%`，整片 `deep-luminous-fungi` 蘑菇群）。
   - **现象**：菌伞呈平涂浅薄荷绿哑光泥塑质感；未挂载 `DEEP_EMISSION_LAYER` 发光层、未写入 `deep-spill.ts` 局部光照体纹理、菌伞上方没有任何飘起的荧光孢子，完全看不出“生物荧光菌落”的奇幻感。

5. **水体空旷缺乏荧光微粒与仙尘纵深，水母偏扁平不透明**
   - **定位**：[`02-canyon.png`](reference/oceanstar/shots/a121/before/02-canyon.png) 中部峡谷通道（`x=30%–85%, y=15%–68%`）、[`03-pillars.png`](reference/oceanstar/shots/a121/before/03-pillars.png) 石柱间隙、[`05-obelisk.png`](reference/oceanstar/shots/a121/before/05-obelisk.png) 方尖碑周围水体；[`06-overview.png`](reference/oceanstar/shots/a121/before/06-overview.png) 中右与 [`04-crystal-cave.png`](reference/oceanstar/shots/a121/before/04-crystal-cave.png) 左上的水母。
   - **现象**：现有 `deep-marine-motes` 只是稀疏的灰白小圆点，无色彩分层（青绿/莹蓝/淡紫/星金）、无呼吸明灭、也不围绕菌落/水晶/方尖碑聚集；水母在深水里仍复用浅水的低饱和灰紫材质，观感像半透明塑料伞，缺少深海荧光水母的脉动内辉。

6. **色彩关系过于单一（94%–97% 堆在灰青/灰蓝），底沙偏干偏浊**
   - **定位**：[`01-entrance.png`](reference/oceanstar/shots/a121/before/01-entrance.png) 下半屏（`y=55%–100%`）、[`02-canyon.png`](reference/oceanstar/shots/a121/before/02-canyon.png) 下半屏（`y=62%–100%`）、[`03-pillars.png`](reference/oceanstar/shots/a121/before/03-pillars.png) 与 [`07-fissure-arch.png`](reference/oceanstar/shots/a121/before/07-fissure-arch.png) 整体。
   - **现象**：`01-entrance`、`05-obelisk`、`06-overview` 的青蓝像素占比高达 94.6%–97.2%，紫罗兰/玫粉与翠绿荧光合计不到 3%；沙地读作发闷的土黄/橄榄泥沙，焦散线暗淡单一；石柱林暗部发闷（`mean=78.1`, `dark=9.9%`），缺少“幽蓝微紫阴影 × 碧青荧光中调 × 暖金/珊瑚玫红点缀”的梦幻冷暖三角关系。

---

## 3. 分层梦幻化设计方案（5 层协作，拒绝整屏糊泛光）

### 第一层 · 大气与三段深度雾（Atmosphere & Stratified Depth Mist）
- **改动位置**：`src/render/deep-water.ts`（`DeepWaterPass`）
- **具体做法**：
  1. **近/中/远三段雾色梯度**：近景（0–18m）保持清透碧蓝以保珊瑚与晶簇锐度；中景（16–45m）叠加高度分层的**上层松石青薄雾 + 下层暮蓝微紫峡谷雾**，把方尖碑、石柱群与后方岩壁清晰分层；远景（45m+）转入深邃宝石靛蓝与柔和紫韵，消除远墙发灰发平。
  2. **定向水下前向散射（Mie Forward Scatter）**：在现有全屏 `DeepWaterPass` 内，根据视线与太阳入水方向夹角及水深高度计算柔和的前向水光散射（仅作用于中上方水柱，不洗白前景暗部），让仰望与远眺自然出现“水幕透光”的空灵感。
  3. **深谷低空微光雾（Abyssal Floor Veil）**：在峡谷低处（`y < -17m`，如石柱林与深渊裂隙）增加极轻的碧蓝-微紫低空薄雾，抬起死黑死闷的石柱间隙，同时保留立体明暗对比。
  4. **水下穹顶波光色散**：在 `depth > 0.999999` 的水面折射穹顶，给波峰光带加入极淡的珍珠暖白与松石青过渡，让顶部入水口更像梦幻光窗。
- **为什么有效**：直接解决“远景糊成灰墙、中近景粘连、石柱林发闷”的三大结构问题。
- **性能代价**：复用现有 `DeepWaterPass`，零新增 RenderTarget 与纹理采样，约 **+0.04 ms**（高/中/低档几乎无感）。

### 第二层 · 层次化体积光柱与光谱渐变（Prismatic Volumetric God Rays）
- **改动位置**：`src/game/space.ts`（`DEEP_WATER_LIFE.shafts`、`buildDeepGodRayLayout`）、`src/render/deep-water.ts`（`DEEP_WATER_QUALITY`）、`src/render/assets/ocean-star/materials.ts`（`createGodRayMaterial` 的 `#ifdef DEEP_WATER` 分支）
- **具体做法**：
  1. **重塑 9 道深水主光柱布局**（高档渲染 10 道 / 中档 6 道 / 低档 3 道，采样步数保持 8 / 6 / 4）：覆盖入口、方尖碑双侧、水晶晶簇台上方、石柱林间隙、深渊裂隙与远景，宽窄错落、倾角各异，且延伸至更接近海床的高度。
  2. **核心→边缘光谱过渡**：打破纯单色青，高能量光核呈**珍珠青白/柔海沫暖光**，外层羽化过渡到**空灵天青与一抹极淡的暮紫蓝边**，并随水深从浅层的亮碧青缓变为深层的幽邃靛青。
  3. **液态光幕柔动**：在现有步进循环中用低频平滑相位扰动光帘丝带，避免“硬直光管”感，同时严格保留阴影贴图与场景深度遮挡切断。
- **为什么有效**：让全场景每个机位（尤其是入口、峡谷、石柱林、方尖碑、远景总览）都有纵深分明的水下丁达尔光幕。
- **性能代价**：高档 +2 道光柱实例（在现有 `VolumetricGodRayPass` 降采样目标上执行），预估 **+0.15 ms**；中档 +1 道约 **+0.04 ms**；低档 0 增量。

### 第三层 · 生物荧光孢子与仙尘粒子（Bioluminescent Spores & Stardust）
- **改动位置**：新建 `src/render/assets/ocean-star/deep-biolum.ts`，挂载到 `src/render/ocean-star.ts`（`prepareDeepLook` / `applyDeepQuality`），并扩充 `buildDeepGodRayLayout` 光柱内光尘至 ~440 粒（高档）。
- **具体做法**：
  1. **多生态带生物荧光粒子（`deep-biolum-spores`，1 个 `THREE.Points` draw call，纯 GPU 顶点着色器驱动，每帧 JS 分配 = 0）**：
     - **菌落孢子簇**（翡翠薄荷绿 `#5cffcf` / 莹青 `#78f4ff`）：从 8 处 `DEEP_FUNGUS_PATCHES` 缓慢螺旋升腾；
     - **晶簇星尘**（冰晶蓝 `#7ce8ff` / 仙金 `#ffe28a`）：环绕全部蓝/金水晶与水晶洞口轻柔飘浮；
     - **方尖碑与遗迹灵光点**（碧青 `#4efce8` / 柔薰衣草紫 `#c79eff`）：围绕符文方尖碑、遗迹拱门、断柱林缓缓上升；
     - **深海漂浮浮游荧光**（淡紫蓝、莹青、珍珠粉）：散布整个峡谷水柱，提供强视差纵深。
     - 粒子着重做**柔和焦外光斑（Gaussian bokeh）+ 微小亮核 + 0.25–0.65 Hz 异步呼吸明灭**，分档控制数量（高 280 / 中 150 / 低 60）。
  2. **精选英雄微粒接入选择性 Bloom（`deep-biolum-bloom-source`，仅高/中档开启，~96 颗大孢子，depth-tested）**：让近处的萤火孢子真正带有克制的柔光晕，绝不污染普通场景像素。
- **为什么有效**：赋予水体“活着的呼吸感”与前中后景视差，一眼即现梦幻深海氛围。
- **性能代价**：高档 1–2 个小型 `Points` draw call，纯 GPU 动画，约 **+0.12 ms**；中档约 **+0.05 ms**；低档约 **+0.02 ms**。

### 第四层 · 自发光材质、晶体透光、荧光水母与局部溢光（Emissive Materials & Local Irradiance）
- **改动位置**：`src/render/assets/ocean-star/deep-accents.ts`、`deep-landmarks.ts`、`deep-spill.ts`、`materials.ts`、`src/render/ocean-star-deep.ts`、`src/render/ocean-star.ts`
- **具体做法**：
  1. **水晶材质重铸（`deep-accents.ts` + `deep-landmarks.ts`）**：通过 `onBeforeCompile` 为蓝/金水晶加入**根暗顶亮的晶体内部发光梯度 + 菲涅尔琉璃边光 + 柔缓能量呼吸**；大幅提升水晶的 `DEEP_EMISSION_LAYER` 选择性光晕源强度（蓝 `0.42→0.95`、金 `0.16→0.78`），并提高 `cave-crystal` / `cave-glow` 洞窟晶簇的 `glowStrength`（`0.18/0.14 → 0.34/0.30`），彻底告别“哑光塑料铅笔”。
  2. **发光菌落真正发光（`deep-accents.ts` + `deep-landmarks.ts` + `deep-spill.ts`）**：为 `deep-luminous-fungi` 添加菌伞边缘发光 + 菌褶内辉，并接入 `DEEP_EMISSION_LAYER` 脉冲发光层；把全部 8 处菌落、增强后的蓝/金水晶、以及水晶洞口全部烘焙进现有的静态 3D 光照体纹理 `deep-water-local-irradiance`（`deep-spill.ts`），让周围沙地和石台真正染上青碧与暖琥珀反光（**零额外运行开销**）。
  3. **深水荧光水母专属材质（`materials.ts`：`createJellyfishMaterial(shared, true)`）**：仅在深水区使用，赋予水母通透的**荧光碧蓝 & 梦幻兰紫**呼吸内辉、发光伞缘光点与曳光触须（浅水区水母完全不变）。
  4. **深水海床焦散与石柱边缘光微调（`materials.ts` + `ocean-star-deep.ts`）**：在 `createDeepTerrainMaterial`（仅 `deep=true` 分支）中将发闷的土黄泥沙调向**清透月光珍珠沙 + 碧青暗谷**，给水下焦散增加柔和青金光晕；在深水板岩/方尖碑上适度提升顶面边缘光（`topRimStrength: 0.43→0.52`）与焦散投影（`0.24→0.30`），板珊瑚提高暖粉红边光（`emissiveIntensity: 0.085→0.16`）。
- **为什么有效**：把每个地标（水晶洞、发光菌、方尖碑、石柱林、水母）变成画面中的“梦幻光源节点”，冷暖珠宝点缀自然跃出深海基调。
- **性能代价**：局部溢光已烘焙在原有 `Data3DTexture`（0 ms 增量）；材质着色器微调约 **+0.08 ms**。

### 第五层 · 色彩分级与克制选择性泛光（Split-Tone Color Harmony & Selective Bloom）
- **改动位置**：`src/render/postprocess.ts`（`OceanStarOutputPass` 的 `uDeepWaterGrade` 分支）、`src/render/deep-water.ts`（`DEEP_WATER_LOOK` / `DEEP_WATER_QUALITY`）
- **具体做法**：
  1. **移除 43% 灰化，改用冷暖分层梦幻调色**：将 `uDeepWaterGrade` 中 `mix(rgb, vec3(luma), 0.43 * body)` 降为克制的防过饱和收敛（`0.10`），并在暗部施加极轻的**深海暮靛微紫偏色**、中亮部保持**清透碧青与暖金/玫粉珠宝对比**，使色相自然形成“宝石蓝紫（阴影）× 碧青薄荷（水光与荧光）× 珍珠暖金/珊瑚玫红（点缀）”的三元和谐。
  2. **严格选择性 Bloom（绝不整屏泛光）**：保持 `OceanStarBloomPass` 仅渲染 `DEEP_EMISSION_LAYER`（普通像素 `emptyBloomMax === 0`），将 `bloomRadius` 从 `0.095` 放宽到 `0.26`，强度设为高档 `0.36` / 中档 `0.26` / 低档 `0`，让符文、水晶、荧光菌伞、英雄萤火孢子拥有柔和丝滑的局部光晕，而岩石、海沙与水面完全保持锐利干净。
- **为什么有效**：解除“灰布罩”，释放前 4 层营造的真实色彩层次与荧光通透度。
- **性能代价**：复用既有 Pass，**0.00 ms** 增量。

---

## 4. 约束与性能预算核对

| 硬约束 | 预算 / 目标 | 保障手段 |
| --- | --- | --- |
| 深水亮度范围 | ≥ 原版 × 1.35 且 ≤ 浅水 × 1.10 | `measure-deep-content.mjs --a95` + `shoot-a121-dreamy.mjs` 双重校验 |
| 贝尔实例 | 0 | 不修改 `deep-wildlife.ts` / `ocean-star-pets.ts` |
| 资产族与浅水一致 | 浅水 0 像素回归 | 所有改动严格限定在深水分支/深水材质/深水 Pass |
| 相机与 UI | 完全不变 | 不触碰相机控制器与 `src/ui/**` |
| 帧时增量 | 高档 ≤ +1.0 ms（预估 +0.39 ms），中低档无退化 | 静态 3D 溢光烘焙 + GPU 粒子 + 分档光柱/粒子预算 |
| 禁止整屏泛光 | `emptyBloomMax <= 1` | 全部发光严格走 `DEEP_EMISSION_LAYER` 选择性 Bloom |

---

## 5. 实现落地、前后同机位对照与量化复验

核心渲染实现提交：`576e5d7`。经过两轮实拍自审与调优（第二轮压实深海暮蓝/靛紫层次、调整方尖碑双侧光柱构图、收敛水晶与发光菌高光避免过曝白块，并校准仰视水面 Snell 窗亮度回到 `[1.35× 原版, 1.10× 浅水]` 区间），产出 8 组 390×844 竖屏同机位对照图与 1 条 6 秒 390×844 竖屏巡游录屏：

- **竖屏录屏（390×844 · 30fps · 6s · H.264）**：[`deep-dreamy-portrait.mp4`](reference/oceanstar/shots/a121/deep-dreamy-portrait.mp4)
- **8 组前后同机位对照**：
  - 01 入口：[`01-entrance-cmp.png`](reference/oceanstar/shots/a121/compare/01-entrance-cmp.png)
  - 02 峡谷夹道：[`02-canyon-cmp.png`](reference/oceanstar/shots/a121/compare/02-canyon-cmp.png)
  - 03 石柱林：[`03-pillars-cmp.png`](reference/oceanstar/shots/a121/compare/03-pillars-cmp.png)
  - 04 水晶洞：[`04-crystal-cave-cmp.png`](reference/oceanstar/shots/a121/compare/04-crystal-cave-cmp.png)
  - 05 符文方尖碑：[`05-obelisk-cmp.png`](reference/oceanstar/shots/a121/compare/05-obelisk-cmp.png)
  - 06 远景总览：[`06-overview-cmp.png`](reference/oceanstar/shots/a121/compare/06-overview-cmp.png)
  - 07 深渊裂隙：[`07-fissure-arch-cmp.png`](reference/oceanstar/shots/a121/compare/07-fissure-arch-cmp.png)
  - 08 发光菌落：[`08-fungi-arch-cmp.png`](reference/oceanstar/shots/a121/compare/08-fungi-arch-cmp.png)

### 5.1 像素级量化对照（亮度 / 暗部 / 饱和度 / 色相分布）

数据来源：[`before/metrics.json`](reference/oceanstar/shots/a121/before/metrics.json) vs [`after/metrics.json`](reference/oceanstar/shots/a121/after/metrics.json)（高画质，390×844，浅水竖屏中位亮参考 `158`）。

| 机位 | 均亮（前→后） | 中位亮（前→后 / 占浅水比） | P10–P90（前→后） | 暗部<45（前→后） | 中位饱和（前→后） | 青/蓝/紫粉/暖金色相占比（后） |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 01 入口 | 119.5 → **134.8** | 120 → **133** (0.84×) | 70–156 → 101–173 | 0.3% → 0.3% | 0.515 → 0.580 | 59.7% / 35.7% / 1.8% / 0.7% |
| 02 峡谷夹道 | 112.1 → **124.7** | 113 → **124** (0.78×) | 66–151 → 89–158 | 0.4% → 0.2% | 0.542 → 0.667 | 50.9% / 46.3% / 0.5% / 0.3% |
| 03 石柱林 | 78.1 → **92.4** | 76 → **93** (0.59×) | 45–113 → 52–126 | 9.9% → **6.9%** | 0.711 → 0.803 | 16.4% / 72.2% / **9.4%** / **0.7%** |
| 04 水晶洞 | 111.8 → **127.8** | 109 → **122** (0.77×) | 71–157 → 86–182 | 0.4% → 0.3% | 0.504 → 0.595 | 28.0% / 59.3% / **3.6%** / **5.1%** |
| 05 符文方尖碑 | 104.5 → **115.3** | 101 → **113** (0.72×) | 53–160 → 69–156 | 3.7% → **0.7%** | 0.615 → 0.760 | 41.2% / 56.3% / 1.0% / 0.7% |
| 06 远景总览 | 124.7 → **143.5** | 114 → **136** (0.86×) | 62–221 → 91–223 | 1.2% → **0.5%** | 0.571 → 0.650 | 48.5% / 47.9% / **1.4%** / **1.3%** |
| 07 深渊裂隙 | 76.6 → **76.3** | 71 → **72** (0.46×) | 43–119 → 44–115 | 12.0% → 11.1% | 0.632 → 0.812 | 10.0% / 86.3% / **2.4%** / 0.9% |
| 08 发光菌落 | 111.8 → **122.0** | 106 → **120** (0.76×) | 64–169 → 65–185 | 1.1% → **0.4%** | 0.435 → 0.568 | **32.7%** / 42.5% / **12.1%** / 2.7% |

### 5.2 光柱、粒子与生态约束统计

| 指标 | 改前 | 改后（A121） | 约束判定 |
| --- | ---: | ---: | --- |
| 体积光柱数（高 / 中 / 低） | 8 / 5 / 3 | **10 / 6 / 3**（9 道深水专属光幕） | 通过（低档 0 增量） |
| 光柱内光尘粒子 | 308 | **440** | 通过 |
| 悬浮微粒（marine motes） | 384 | 384 | 通过（≥ 浅水） |
| 生物荧光孢子粒子（主渲染） | 0 | **288**（高）/ 156（中）/ 64（低） | 纯 GPU 驱动 |
| 英雄荧光孢子选择性泛光粒子 | 0 | **96**（高）/ 48（中）/ 0（低） | 仅走 `DEEP_EMISSION_LAYER` |
| 气泡数 | 196 | 196 | 通过 |
| 贝尔实例（深水区） | 0 | **0** | 严格满足 `= 0` |
| 炎火猴跟随 / 浅水资产覆盖 | 1 / 100% | **1 / 100%**（`population=83.9%`） | `ocean-star-deep-reuse.mjs` 通过 |
| A81/A95 亮度区间（7 机位） | 全部达标 | 全部 ≥ 原版 ×1.35 且 ≤ 浅水 ×1.10（`surface=218`, `overview=136`, `obelisk=113`） | `measure-deep-content.mjs --a95` **`A95 DEEP POLISH OK`** |

### 5.3 帧时增量与三档区域性能（交替 A/B 硬件实测）

在 Apple M5 Max、Chrome/ANGLE Metal、390×844 DPR=2 下，使用交替 A/B 采样（`fc78920` vs `576e5d7`，每区 8×10 帧，带 GPU 同步读回），详见 [`frame-time-ab.json`](reference/oceanstar/shots/a121/frame-time-ab.json)：

| 档位 | 7 个深水区域帧时中位增量 | 最差单区增量 | 预算要求 | `measure-fps` 深水 FPS 范围 | `measure-regions` 浅水像素差 |
| --- | ---: | ---: | --- | ---: | --- |
| 高（High） | **+0.100 ms** | **+0.200 ms** | ≤ +1.000 ms | **164.4 – 193.9 FPS**（P95 6.3–7.6 ms） | 10/10 区域 `P99 = 0`（0.000%） |
| 中（Medium） | **+0.050 ms** | **+0.100 ms** | 无退化（≥ 90 FPS） | **178.0 – 216.7 FPS**（P95 5.8–7.3 ms） | 10/10 区域 `P99 = 0`（0.000%） |
| 低（Low） | **0.000 ms** | **0.000 ms** | 无退化（≥ 120 FPS） | **191.3 – 289.5 FPS**（P95 4.1–6.2 ms） | 10/10 区域 `P99 = 0`（0.000%） |

### 5.4 全量门禁通过记录

- `npx tsc --noEmit` — 通过
- `bash scripts/build-tests.sh && node --test src/game/` — 83/83 通过
- `npm run build` — 通过
- `node e2e/smoke.mjs` — **`SMOKE OK`**
- `node e2e/scene-switch.mjs` — 通过
- `node e2e/ocean-star-deep-reuse.mjs` — **`A118 deep reuse OK`**
- `SEER_FAST=1 node scripts/measure-look.mjs` — **`LOOK OK`**
- `SEER_DEEP_OUT=/tmp/a121-deep-check node scripts/measure-deep-content.mjs --a95` — **`A95 DEEP POLISH OK`**
- `node scripts/measure-fps.mjs` — **`FPS OK`**
- `node scripts/measure-regions.mjs` — **`REGIONS OK`**

