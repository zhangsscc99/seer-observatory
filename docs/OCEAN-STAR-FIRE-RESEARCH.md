# 海洋星 · 火焰选型与实拍（A99–A101）

2026-12-12，three r187，WebGL2。先用 curl 读取上游源码、浅克隆核对实现，再对 40f011b 生产包定帧。下列链接指向这次阅读的实现。仅借鉴算法和拆层方式，保留本项目自己的着色器、资源与战斗时钟。

## 上游实现

### 1. [mrdoob/three.js · webgpu_volume_fire.html](https://github.com/mrdoob/three.js/blob/dev/examples/webgpu_volume_fire.html)

- 做法。预计算三维 curlNoise。沿速度回溯做 semi-Lagrangian 平流，加入热浮力、重量与涡流。算散度，压力纹理交替做 Jacobi，再减压力梯度，最后输运密度和温度。所读 dev 版压力迭代 2 次，VolumeNodeMaterial 沿视线走 16 步，向主光再探 2 步做自阴影。黑体风格三段渐变配合半宽半高体积 pass。
- 借鉴。大尺度风场和小尺度撕裂分开，温度单独决定发射色。密度积累决定遮挡，不能只把亮色相加。
- 代价高。WebGL2 没有该 compute 和 storage texture 写入路径。可用 2D 图集双缓冲，每格映射一个 z 切片，边界留保护像素并手动插值相邻层。按上述流程已有速度、散度、两次压力、投影、染料共 6 次全网格绘制，另计注入。还需检查浮点附件支持。

### 2. [dgreenheck/threejs-fire-pro · c284f0b](https://github.com/dgreenheck/threejs-fire-pro/tree/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine)

- 做法。火、烟和爆炸共用稀疏流体场。[体积积分](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/src/engine/shaders/volume-march.wgsl)从不透明深度重建终点，在每段内部抖动采样，累积辐亮度与透射率。黑体 LUT 控制发射色，烟有独立散射与自阴影。可选半分辨率。[龙卷预设](https://github.com/dgreenheck/threejs-fire-pro/blob/c284f0b13ed2234752087b8dce24f0cb38854147/editor/presets/fire-tornado.json)把绕竖轴旋转、向内吸入、上升和扰动分开配置。
- 借鉴。让壳层有可追踪的角相位，轴心独立上升。以场景深度封住积分区间，抖动仅改变采样位置。分开控制暗烟与亮焰，避免整个核心漂白。
- 代价。色板与透射积分便宜，稀疏砖块分配、计算着色器和体积光缓存重写成本很高。半宽半高可将步进像素降至约 1/4，但必须保留全分辨率深度做双边上采样，否则角色边缘会漏火。

### 3. [iamtechartist/fire-spell · 96215e1](https://github.com/iamtechartist/fire-spell/blob/96215e1bfeb3395bce5e28baf22dcb990470898b/src/sim.js)

- 做法。WebGPU 速度平流和粗网格压力求解，四通道携带烟、热、年龄和燃料。热触发燃烧，冷却生烟。[volume.js](https://github.com/iamtechartist/fire-spell/blob/96215e1bfeb3395bce5e28baf22dcb990470898b/src/volume.js)能分别查看 smoke、heat、speed 和 fuel，速度来自速度场。年轻气体轮廓锐利，薄暗烟加大步长。
- 借鉴。用粒龄驱动余烬从炽亮到炭灰，烟随寿命膨胀消散。火芯上升速度、外围燃料遮罩、温度、烟浓度各自可调。
- 代价。移植完整求解器高。复用实例缓冲中的年龄、相位与速度很低，不需多建四张场纹理。

### 4. [mattatz/THREE.Fire · 3f558dd](https://github.com/mattatz/THREE.Fire/blob/3f558dde15d814af504d5e36a8a7a93097fa9187/FireShader.js)

- 做法。光线在物体空间走 20 步，取半径和高度作为火焰纹理坐标。将三档 Ashima simplex noise 绝对值叠加，随时间平移并扭曲采样高度。
- 借鉴。用局部三维坐标保证双眼视差和绕拍一致。把湍流变形成细脊，保留向上拉长的频谱。
- 代价低。GLSL 可直接表达。但每像素最多 60 次 simplex 运算，加色还易损失内部遮挡。这里用硬件三线性插值的周期噪声替代逐步算 simplex。

### 5. [bandinopla/threejs-easyfire · 31b7b38](https://github.com/bandinopla/threejs-easyfire/blob/31b7b384a53c25ed32e3ad68fce18b8f2588ee85/src/EasyFire.ts)

- 做法。封装 WebGPU 体积材质、发射器、SDF 碰撞和涡量增强。可用 MacCormack 预测、回溯修正染料，减轻数值耗散。
- 借鉴。把地面碰撞和流场分开。只在接触带扬沙、出汽，利用已有高度查询和场景深度软化交界。
- 代价高。SDF 烘焙和修正输运都需额外读写。这里已有地形高度函数，短时技能无需为整张地图构造碰撞场。

### 6. [typeWolffo/THREE.Fire · 1b574e8](https://github.com/typeWolffo/THREE.Fire/blob/1b574e87418430ca0e4a85e3883de811140f7a40/src/FireShader.ts)

- 做法。保留 WebGL ShaderMaterial，并提供独立 TSL 路径。GLSL 默认 20 步、3 个倍频程，以逆模型矩阵定位，seed、速度、增益、频率、色调可独立设置。
- 借鉴。用相同时间和种子复现同一帧，分档控制步数，单独控制两招的形状。
- 代价低。复用本地 ShaderMaterial 即可。直接换库仍须接回深度、冷却、火光和粒子释放逻辑。

## 改动前的实拍与选择

原机位 390 × 844，高档，688 ms。火焰车高占比 66.11%、平均宽占比 42.89%，烈焰冲撞为 97.27%、33.42%。用相同机位关闭体积做像素差，扣掉光环、地光和火星。横屏近摄发现火焰车的大片亮黄连在一起，根部与焰心同色，湿地只有橙光。冲撞纵纹抖动但没有统一绕轴运动，上端逐渐缩小。战场位于水下，首场地表约 0.07 m，水面 16.5 m，须区分湿底与实际水面。

**选型**。保留 A97 的 32³ RGBA8 三维噪声（128 KiB）、体积盒、场景深度和预乘合成。按 Fire Pro 的旋转、内吸、抬升分别建模，使用解析螺旋和共转噪声，以三段黑体风格 HDR 色板加独立青焰反应带。蓝色来自美术设定，不把它解释成黑体温度。火焰车保持原扇形、升高和收束时序。细丝从噪声通道提取，投影到三维燃料场，不叠屏幕火片。

**预算**。低/中/高原火焰车 10/16/28 步，冲撞 14/20/32 步。保留上限，优先重用每步已有 3 次噪声查找，削减二次完整燃烧求值。沿用前向积分、提前退出和软深度，保留原有粒子批次与 448 个实例上限。高档实测整帧增量上限 1.5 ms，中低档以同机前后帧率核对。探索另跑 17 个区域 × 3 档，门槛低 30、中 24、高 18 FPS。

如低端设备受填充率限制，可将火焰盒单独绘到半宽半高 RGBA16F，按最近深度截断，交错梯度噪声抖动步内位置，再按四邻深度差加权回填。390 × 844、DPR 2 下单个半尺寸颜色附件约 2.51 MiB。当前选择全尺寸局部积分，避免额外附件、全屏合成以及近摄细丝被滤掉。多 pass 流体仅适合需要持续碰撞和历史反馈的场景。

## 实现与验收

[一秒实拍 MP4](reference/oceanstar/shots/a101/vortex.mp4) · [全景静帧](reference/oceanstar/shots/a101/vortex.jpg) · [逐帧角度和余烬轨迹](reference/oceanstar/shots/a101/phase.json) · [三档前后数据](reference/oceanstar/shots/a101/metrics.json)

[体积着色器](../src/render/battle-fire-volume.ts)将冲撞外壁转入随时间旋转的局部坐标。高度归一化为 h，局部角为 2.4πt − 13.8h。用单位方向的二次谐波和不对称偏置构造两条亮脊，前缘收紧，后缘延长。火芯沿 y 轴独立输运噪声，进入上方 46% 后逐渐让出中心。斜视冠口时把抖动宽度从步长的 10% 提至最多 76%，压低层纹。火焰车不进入旋转分支。

[粒子](../src/render/battle-skill-particles.ts)使用同一时间单位，120 Hz 积分垂直速度。余烬、灰片和高空火屑按各自角速度公转，半径随年龄缩小，沙尘向外扩散。烟在柱体中上段持续生成。湿底按地形采样出汽，火柱实际穿过水面时再在交线发射。水面反光由已有波面法线、反射方向和火源距离估算，湿底按视角、法线及行波调制，仅在火光开启时生效。热折射使用原深度掩码。未增加全屏 pass，也未更改两个区域的美术常量。

### 量化对照

表中的“每批”指高档持续发射阶段，间隔至少 82 ms。粒子寿命是发射时的范围，技能结束时统一清理。

|项目|40f011b|本次|
|---|---:|---:|
|冲撞统一旋转角速度|0|7.540 rad/s，432°/s|
|整柱主螺旋相位差|0|13.8 rad，约 2.20 圈|
|冲撞外形系数，h = 0.50 → 0.96|0.520 → 0.419|0.486 → 0.905|
|细噪声局部坐标倍率，横向 / 纵向|9.2 / 5.3|12.8 / 6.6|
|每个有效采样点的三维纹理读取上限，含自阴影|6|4|
|高档余烬寿命|374–720 ms，均匀|260–1020 ms，随机量的 1.45 次幂|
|地表蒸汽每批，车 / 冲撞|0 / 0|8 / 6，穿越水面另加 6|
|冲撞烟 / 灰片 / 沙尘每批|5 / 0 / 0|6 / 8 / 5|
|热折射主时间频率系数|18 rad/s|18 + 独立 42 rad/s 细波|
|冲撞高档竖屏 688 ms 高度覆盖率 / 平均宽占比|97.27% / 33.42%|99.76% / 38.10%|
|冲撞 750、850 ms 高度覆盖率|95.14%、99.05%|99.76%、100.00%|
|冲撞 688 ms 体积盒高 / 半径|8.768 / 1.112 m|8.768 / 1.112 m|
|车 / 冲撞 688 ms 活跃粒子|201 / 265|224 / 279|

首组对照用同一施法时间和战斗机位。高度覆盖按暖色差分达标行统计，平均宽为达标像素数除以达标行数及画面宽。青焰会被这一暖色阈值排除。火焰车 688 ms 暖色高占比从 66.11% 变为 61.37%，平均宽占比从 42.84% 变为 43.46%，保留原 3.46 m 扇形包围高度与冲刺轨迹。

### 旋向与升力

用 [shoot-fire-detail.mjs](../scripts/shoot-fire-detail.mjs) 固定技能时钟，从 570 到 1570 ms 每 1/30 秒采一帧，首尾共 31 个测点。前 30 帧编码成 540 × 960、30 fps 的 1 秒片段。测量时把生产着色器的 combustion 函数输出展开为两个水平圆环，每环 360 方位，每方位在 15 个半径处累积密度乘温度。取双臂对应的二次谐波相位，按 180° 周期展开。结果来自场采样，不以设定角速度直接代入。

|高度|累计角位移|单帧角增量范围|
|---|---:|---:|
|下段 21%|+439.89°|+9.85° 至 +19.98°|
|上段 79%|+431.03°|+9.06° 至 +18.36°|

两段每帧都从 +X 朝 +Z 方向旋转。用实例缓冲中固定的随机相位追踪最长一条余烬记录，670–1536.7 ms 从离地 0.487 m 上升到 3.392 m，绕轴 +326.75°。余烬个体轨迹短于整段火柱测量窗口。

### 前后镜头

左侧为基线，右侧为新版。横屏均取 WebGL 画布，微距距离按相机到取景目标计算。原机位会裁掉冠口，全景镜头主动后退。最后一组在独立浏览器测试页把施法原点升至 14.02 m，以触发 16.50 m 真实水面交线，不改变水位或游戏内站位。普通首场战斗的蒸汽见湿底一行。

|镜头|改动前|改动后|
|---|---|---|
|冲撞竖屏原机位 · 688 ms|![冲撞竖屏原机位 · 688 ms改动前](reference/oceanstar/shots/a101/portrait-before.jpg)|![冲撞竖屏原机位 · 688 ms改动后](reference/oceanstar/shots/a101/portrait-after.jpg)|
|火焰车微距 · 1.88 m|![火焰车微距 · 1.88 m改动前](reference/oceanstar/shots/a101/wheel-before.jpg)|![火焰车微距 · 1.88 m改动后](reference/oceanstar/shots/a101/wheel-after.jpg)|
|烈焰冲撞全景|![烈焰冲撞全景改动前](reference/oceanstar/shots/a101/column-before.jpg)|![烈焰冲撞全景改动后](reference/oceanstar/shots/a101/column-after.jpg)|
|冠口俯视 · 1.98 m|![冠口俯视 · 1.98 m改动前](reference/oceanstar/shots/a101/crown-before.jpg)|![冠口俯视 · 1.98 m改动后](reference/oceanstar/shots/a101/crown-after.jpg)|
|青蓝火根 · 1.85 m|![青蓝火根 · 1.85 m改动前](reference/oceanstar/shots/a101/root-before.jpg)|![青蓝火根 · 1.85 m改动后](reference/oceanstar/shots/a101/root-after.jpg)|
|余烬与烟 · 1.95 m|![余烬与烟 · 1.95 m改动前](reference/oceanstar/shots/a101/smoke-before.jpg)|![余烬与烟 · 1.95 m改动后](reference/oceanstar/shots/a101/smoke-after.jpg)|
|热扰动 · 1.94 m|![热扰动 · 1.94 m改动前](reference/oceanstar/shots/a101/heat-before.jpg)|![热扰动 · 1.94 m改动后](reference/oceanstar/shots/a101/heat-after.jpg)|
|同帧关闭折射|![同帧关闭折射改动前](reference/oceanstar/shots/a101/heat-off-before.jpg)|![同帧关闭折射改动后](reference/oceanstar/shots/a101/heat-off-after.jpg)|
|湿底蒸汽与反光|![湿底蒸汽与反光改动前](reference/oceanstar/shots/a101/steam-before.jpg)|![湿底蒸汽与反光改动后](reference/oceanstar/shots/a101/steam-after.jpg)|
|水面接触测试|![水面接触测试改动前](reference/oceanstar/shots/a101/water-before.jpg)|![水面接触测试改动后](reference/oceanstar/shots/a101/water-after.jpg)|

### 性能与复现

测试机为 Apple M5 Max，Chrome 158，ANGLE Metal。技能测试用 390 × 844 竖屏，固定在 688 ms，预热 15 帧，连续 90 帧计时，三轮均值取中位数。先后顺序为旧新、新旧、旧新。下表单位 ms，差值用未四舍五入的中位数计算。这里测的是刷新率限制下的整帧耗时，不能据此推断移动 GPU 的独立渲染耗时。没有手机真机数据。

|档位|火焰车前 → 后|增量|冲撞前 → 后|增量|
|---|---:|---:|---:|---:|
|高|16.676 → 16.658|-0.018|16.666 → 16.617|-0.049|
|中|16.670 → 16.688|+0.018|16.652 → 16.660|+0.008|
|低|16.663 → 16.664|+0.001|16.673 → 16.634|-0.039|

探索门禁 390 × 844、DPR 2，17 个区域 × 3 档全部通过。低档最低 59.80 FPS（断柱阵），中档 59.81 FPS（砂岩顶台），高档 59.80 FPS（深水区阶梯）。快速与完整画质门禁均通过，1280 × 720 平均亮度 142.32。类型检查、测试包重建、76 项游戏测试、生产构建与完整冒烟均通过，冒烟记录战斗和探索各 60.0 FPS。构建仍报告已有的大包提示。

复现时用两个独立端口分别服务 40f011b 和本次的生产构建。以下脚本在本次检出目录运行，SEER_URL 指向对应版本。热扰动对照在同一帧关闭折射，不移动相机。

```sh
export SEER_URL=http://127.0.0.1:4519/seer/
node scripts/shoot-fire-detail.mjs data/after
node scripts/shoot-fire-detail.mjs data/after --surface
for tier in low medium high; do
  SEER_TIER=$tier node scripts/shoot-fire-volume.mjs data/after-$tier --portrait
done
# 仅新版具有可展开的双臂场
node scripts/shoot-fire-detail.mjs data/clip --clip
ffmpeg -framerate 30 -i data/clip/%02d.jpg -frames:v 30 -c:v libx264 -pix_fmt yuv420p -crf 16 -movflags +faststart data/vortex.mp4
```
