# A111 烈焰冲撞｜实拍审视

基线为 `origin/main` 的 `92d633e`，包含 A101、A104、A105、A106。单 agent，`gpt-6.3-astra`，effort = high。先用生产构建拍摄并检查下面五组连续帧，再修改渲染。

## 如何读图

Chrome / Metal，高档 720 × 960。以出招后 426 ms 的首次命中为零点。各图从左至右、从上到下读，格号 n 对应 round((n − 9) × 1000 / 60) ms，每组 94 帧。重点格为 0（−150）、9（命中）、27（+300）、39（+500）、57（+800）、69（+1000）、81（+1200）、93（+1400）。灼烧结算在 +490、+990 ms，第 39、69 格是各自结算后的第一帧。

[玩家默认](reference/oceanstar/shots/a111/baseline-player.jpg) · [正面](reference/oceanstar/shots/a111/baseline-front.jpg) · [侧 45°](reference/oceanstar/shots/a111/baseline-side.jpg) · [低机位仰视](reference/oceanstar/shots/a111/baseline-low.jpg) · [近景](reference/oceanstar/shots/a111/baseline-near.jpg)

先读玩家帧，再在同一仿真时刻离线重绘四个观察角度。近景距落点 2.44 m，低机位高 0.18 m。玩家镜头沿用 A104 判据，逐帧匹配基线。原版冲刺和受击已有变焦与扰动，不能把“镜头保持”误测为所有帧等于第一帧。

## 改前清单

| 截图和帧号 | 区域 | 看到的问题与原因 |
| --- | --- | --- |
| [玩家 0–14](reference/oceanstar/shots/a111/baseline-player.jpg)、[近景 8–19](reference/oceanstar/shots/a111/baseline-near.jpg) | 左侧冲刺末端、两只精灵交叠处 | −150 ms 仍能顺着金色拖尾读出冲撞方向。命中时星芒压过受击者，随后炎火猴短暂挡住贝尔。强光能标出撞点，但持续加亮会吞掉受击轮廓。保留短闪与顿帧，把辨识度改进放到冲开后。 |
| [近景 24–34](reference/oceanstar/shots/a111/baseline-near.jpg)、[仰视 20–30](reference/oceanstar/shots/a111/baseline-low.jpg) | 左下蓝白火根至贝尔腹部 | 蓝光从沙面连成斜块，局部比金色前沿更抢眼。按整柱高度归一化的软边和过厚的反应层叠加，脚下缺少一条窄亮接触边。 |
| [玩家 27–38](reference/oceanstar/shots/a111/baseline-player.jpg)、[侧面 25–40](reference/oceanstar/shots/a111/baseline-side.jpg) | 中腰两股金线交叉处、背风侧 | 两股轮廓清楚，但橙红填充在交叉处连成厚片。外侧细丝和内部燃料的温差偏小，缺少能看穿的暗缝，很难辨认前股从后股剥离的过程。 |
| [近景 37–44、67–74](reference/oceanstar/shots/a111/baseline-near.jpg) | 贝尔脸侧、腹甲与右下前景 | 两次灼烧能看到壳上的焦斑和抽动。第一次腹甲被亮焰洗淡，第二次一串椭圆亮斑横穿身前。前景火舌在主柱消退后仍用同一发射尺寸，近大远小放大了遮挡。 |
| [正面 52–78](reference/oceanstar/shots/a111/baseline-front.jpg)、[侧面 57–81](reference/oceanstar/shots/a111/baseline-side.jpg) | 柱高约 55% 的烟团和金点 | 到顶后渐散已有上飘感，但新烟和炽屑反复从同一高度出现。主柱变薄后，半空留下一团近圆形褐烟和同高亮点，上下缺少过渡。 |
| [仰视 74–93](reference/oceanstar/shots/a111/baseline-low.jpg)、[近景 78–93](reference/oceanstar/shots/a111/baseline-near.jpg) | 脚边最后一圈蒸汽和沙面 | 末帧已干净，消退前足侧仍有几团亮雾。保留气泡和余温，减少残火对它们的覆盖，不延长特效。 |

## 四处改动

[正面视频](reference/oceanstar/shots/a111/front.mp4) · [侧面 90° 视频](reference/oceanstar/shots/a111/side.mp4) · [低机位 +800 ms](reference/oceanstar/shots/a111/low.jpg) · [第一次灼烧 +500 ms](reference/oceanstar/shots/a111/burn.jpg)

左侧 MAIN，右侧 A111。两段均取命中后 [150, 1150) ms，1440 × 960、60 fps、各 1 秒。每对画面共用出招时刻、机位和仿真步长。下表是高档实拍读数，区域按原始单幅图的左上角 x、y、宽、高给出。颜色阈值用于比较局部观感，不能直接换算为火焰温度或粒子数。

| 改动与同帧对照 | 改法 | 取样区域及变化 |
| --- | --- | --- |
| [火根接触 · 近景 +300 ms](reference/oceanstar/shots/a111/root.jpg) | 蓝焰原有高度衰减上限 0.52 m，叠加随湍流变化的 0.28 m 截止。靠近接收面的厚焰衰减上限从 0.42 m 降到 0.31 m，保留沙面蓝边，让腹甲露出。 | (0, 650, 360, 310) 中偏蓝亮色面积 **26.02% → 1.67%**，蓝色仍在脚边，垂直跨度 140 → 56 px。 |
| [双螺旋丝化 · 玩家 +350 ms](reference/oceanstar/shots/a111/filaments.jpg) | 复用原有噪声场，在两股火焰背风侧削薄燃料，保留金色前沿。丝线增热系数 0 → 0.18，背风面降温系数 0 → 0.19，冠口不挖空。 | (268, 224, 180, 458) 中暖色像素的三像素横向绿通道平均绝对差 **12.560 → 18.069**（+43.9%），暖色面积 80.53% → 76.43%。金线之间的暗缝更清楚。 |
| [烟与炽屑 · 侧 45° +1000 ms](reference/oceanstar/shots/a111/cinders.jpg) | 原来从柱高 55% 处向上 0.24 / 0.40 m 内发烟 / 炽屑，改为沿柱高 34% 的区间发射。区间随冷却从 33%–67% 上移到 50%–84%。每批仍为 4 团烟、9 枚炽屑。 | (244, 162, 232, 360) 中亮屑的垂直跨度 **89 → 170 px**，密集的中层亮团分散到余烟两侧。 |
| [灼烧时的残火 · 近景 +1000 ms](reference/oceanstar/shots/a111/skirt.jpg) | 仅缩小后续新生的低火舌。发射外半径从固定 0.76 m 改为随冷却降至 0.42 m，单粒基础尺寸上限 0.221 → 0.143 m。已升起的火柱继续向上消散。 | (0, 520, 200, 320) 中暖亮面积 **40.65% → 6.53%**。第二次灼烧时能分清壳上焦斑、足侧气泡和近地余火。 |

[原始像素统计](reference/oceanstar/shots/a111/pixels.json) 由 [对照脚本](../scripts/compare-blaze-review.mjs) 读取未加标签的 JPEG。垂直跨度取选中像素所在行的 P95 减 P5。横向差只统计相距 3 px 的两个暖色像素，避免把背景边缘计入。固定色阈值和全部区域见脚本。

## 约束回归

- **镜头与战斗**。94 个时刻的玩家世界矩阵、投影矩阵、震动值、战斗阶段、HP、灼烧次数、体积高度和粒子数逐项相等。威力仍为 125，测试对手 HP 依次为 37 → 6 → 4 → 2。未改精灵动作、相机、流程或 UI。默认镜头在全盛期仍会裁掉冠口，正面全景用于检查完整高度。
- **旋转**。将 [旧版](reference/oceanstar/shots/a111/rings-before.json) 与 [新版](reference/oceanstar/shots/a111/rings-after.json) 的 21% / 79% 高度截面沿双螺旋半周周期展开。+150 至 +1050 ms 分别转过 367.88° → 366.44°、389.29° → 389.10°，方向一致。额外尝试的 A104 旧脚本 `check-blaze.mjs` 在 main 即报 `Missing spiral signal`。两版均在 +1076 ms 结束体积绘制，旧脚本还会采到 +1150 ms，首个无信号样点为 +1083 ms。这里复用相同的 `sampleRings` 测有效区间，未改旧脚本。
- **收势**。[三档测量](reference/oceanstar/shots/a111/release.json) 以满高为 0 ms，观察其后 200–700 ms。高档可见底边恒为 −0.080 m，顶边从 8.832 m 升至 9.216 m，31 个采样点密度和亮度逐帧下降。高档平均不透明度由旧版 0.2561 → 0.0330 调整为 0.2482 → 0.0317。中低档测得的体积密度和亮度曲线保持一致。三档镜头哈希均匹配，结束前 17 ms 到结束后 50 ms 的清理采样均无残留。
- **成本**。高档沿用 32 步、原采样纹理和原绘制批次，实拍粒子峰值 403 → 403，池容量 448。中低档仍是 20 / 14 步，新增的细丝、火根处理与粒子分布仅用于高档烈焰冲撞。

## 验收和帧时

Apple M5 Max，Chrome 158.0.8127.108 / ANGLE Metal，桌面模拟 390 × 844 触屏。帧率为关闭显示刷新上限并同步回读的吞吐量，未做手机真机推断。

- 类型检查、测试包重建、77 项游戏测试、生产构建、冒烟、快速与完整画质、FPS 和区域门禁全部通过。冒烟中的战斗 / 探索均为 60.0 FPS。画质门禁中 1280 × 720 平均亮度 142.32，固定相机 LOD 对照 P99 为 1/255，超过 8/255 的像素为 0.309%。
- 在同一技能内切换高 → 中 → 低 → 高，烈焰冲撞的高档着色开关依次为 1、0、0、1，火焰车均为 0。第一版用运行时分支，中档 DPR 2 整帧均值增加 0.048 ms，因此改用编译开关，移除中低档步进中的额外指令。以下结果均为最终版本。
- [帧率门禁](reference/oceanstar/shots/a111/fps.json) 覆盖 17 个位置 × 3 档，低 / 中 / 高最低分别为 168.0 / 154.4 / 168.0 FPS，高档最慢 P95 为 8.1 ms。
- [区域门禁](reference/oceanstar/shots/a111/regions.json) 覆盖 17 个位置 × 3 档，低 / 中 / 高最低分别为 165.6 / 159.1 / 168.5 FPS，高档最慢 P95 为 7.7 ms。门禁内置画质基准为 `84ad513`，各位置像素差 P99 最大为 0/255，超过 8/255 的面积最大 0.0047%，相机矩阵最大差 0。

[技能整帧原始数据](reference/oceanstar/shots/a111/perf.json) 取自同一出招，按档位从命中采到燃烧结束。两版各预热一轮，随后六轮交替先后，每八帧切换版本，以回读同步整帧。下表单位均为 ms，增量按每轮两版均值之差求平均，区间为六个配对差的双侧 95% t 区间，未四舍五入前计算。

| 档位-DPR | 中位数 | P95 | 全段均值 | 均值增量 | 增量区间 |
| --- | --- | --- | --- | --- | --- |
| high-1 | 3.9 → 3.9 | 4.7 → 4.8 | 3.873 → 3.899 | 0.026 | -0.030 至 0.083 |
| medium-1 | 3.7 → 3.6 | 4.6 → 4.5 | 3.723 → 3.707 | -0.015 | -0.057 至 0.026 |
| low-1 | 2.4 → 2.4 | 3.3 → 3.2 | 2.461 → 2.471 | 0.010 | -0.024 至 0.045 |
| high-2 | 5.1 → 5.1 | 6 → 6 | 5.013 → 5.038 | 0.026 | -0.042 至 0.093 |
| medium-2 | 3.7 → 3.7 | 4.6 → 4.6 | 3.700 → 3.750 | 0.050 | -0.018 至 0.117 |
| low-2 | 2.3 → 2.3 | 3.1 → 3.2 | 2.358 → 2.355 | -0.003 | -0.034 至 0.028 |

高档两个 DPR 的全段均值均增加 0.026 ms，P95 最大增量为 0.1 ms，低于 +1.0 ms 的预算。中低档四组的增量区间均包含 0。中档 DPR 2 的均值点估计仍为 +0.050 ms，中位数和 P95 均未变，本次未检出统计显著的整帧退化。

## 复现

分别构建 `92d633e` 和待测版，为两份独立生产构建启动预览服务。以下示例使用 4301 和 4302 端口。对照脚本需要 ffmpeg 和 macOS Helvetica 字体。

```sh
base=http://127.0.0.1:4301/seer/
next=http://127.0.0.1:4302/seer/
d=data/a111
node scripts/shoot-blaze-review.mjs "$base" "$d/before"
node scripts/shoot-blaze-review.mjs "$next" "$d/after" "$d/before"
node scripts/compare-blaze-review.mjs "$d/before" "$d/after" "$d/evidence"
node scripts/measure-blaze-release.mjs "$base" "$next" "$d/release"
node scripts/bench-blaze.mjs "$base" "$next" "$d/perf.json"
```
