# A120 · 小珊瑚同机位验收

[打开 12 组前后对照](compare.html) · [反馈图](../../feedback/a119-deep-pebble-cheap.jpg) · [反馈机位改造前](deep-feedback-before.jpg) · [改造后](deep-feedback-after.jpg)

下载整个目录后可离线打开 `compare.html`，并排看图或左右拖动分界线。反馈图没有相机参数，沿用 A119 按金色晶簇、贝壳和采集标记拟合的手机机位。左下方贝壳旁的小红枝是 `entrance-shelf:101`，左后方海草旁的亮粉丛是 `deep-approach-pink`，两处原来走不同的材质。

| 水域 | 同株近景 | 中景 | 远景 | 竖屏跟随 |
| --- | --- | --- | --- | --- |
| 浅水 | [前](shallow-near-before.jpg) · [后](shallow-near-after.jpg) | [前](shallow-mid-before.jpg) · [后](shallow-mid-after.jpg) | [前](shallow-far-before.jpg) · [后](shallow-far-after.jpg) | [前](shallow-play-before.jpg) · [后](shallow-play-after.jpg) |
| 深水 | [前](deep-near-before.jpg) · [后](deep-near-after.jpg) | [前](deep-mid-before.jpg) · [后](deep-mid-after.jpg) | [前](deep-far-before.jpg) · [后](deep-far-after.jpg) | [前](deep-play-before.jpg) · [后](deep-play-after.jpg) |

## 形体与表面

旧版粉、紫、橙三款共用相似的细管分叉与球帽，青色开口没有内壁。近景中枝端与管体的接缝、明暗硬边很突出，远处细枝只占几列像素，边缘呈阶梯状。新版让枝干从宽根过渡到有厚度的生长端，连续索引环闭合管口和端面，顶点刻出小凹坑与沟脊。孔缘细节随像素密度降低而淡出。全部为不透明实体网格。

| 轮廓 | 改造前 | 改造后 | 近 / 中 / 远三角形数 |
| --- | --- | --- | ---: |
| 粉色海扇 | [前](shallow-near-before.jpg) | [后](shallow-near-after.jpg) | 2028 / 1114 / 558 |
| 紫色管状海绵 | [前](shallow-sponge-before.jpg) | [后](shallow-sponge-after.jpg) | 2880 / 1584 / 792 |
| 橙色脑珊瑚 | [前](shallow-brain-before.jpg) | [后](shallow-brain-after.jpg) | 2912 / 1602 / 800 |
| 青色树枝珊瑚 | [前](shallow-tree-before.jpg) | [后](shallow-tree-after.jpg) | 1636 / 900 / 450 |

四色共用四档柔化明暗、根梢渐变、轻微次表面散射、湿润高光和水下高度雾。深水使用 A118 的同色礁体色调。远景沿用原来的独立批次，以树枝珊瑚替换旧的地平线剪影，按原剪影量级放大。

## 覆盖与检查

- [改造前](before.json)和[改造后](after.json)按批次核对 ID 与实例坐标。浅水 115/115，深水 128/128，含远景 13 和 3 处。深水额外保留 6 丛粉色、8 丛紫色地标装饰。
- 即使所有实例都用最高精度，浅水面数从 263,616 降至 257,820，深水从 306,136 增至 314,296。这里按每个实例计入完整面数，未扣除实例化节省的存储。[逐机位增量](deltas.json)另计主视图与阴影实际提交。
- 每批选择首个实例，在固定相机距离下改变投影大小，检查三级网格的双向切换、重复提交和可见性。按实例包围盒中心深度和高度估算投影，低于 6 像素隐藏，回到 7 像素才重新显示。稀疏批次允许共用较高精度，避免少数远景另起一次绘制。
- [旧版区域对比](pre-a120-regions.json)包含 51 组预设与 85 组自适应画面，30 组预设与 50 组自适应画面超过旧容差，机位矩阵差均为零。区域视觉参考固定到渲染提交 `11631a7`，阈值不变。用 `SEER_REGIONS_PRE_A120=1 node scripts/measure-regions.mjs` 可复核原参考 `aeb8b98`，其渲染源码与改造前的 `ab5275f` 一致。

## 高档帧时

[逐帧读数](frame-time.json)来自同一台 Apple M5 Max 上的 Chrome 158 Metal。测试对象是改造前的 `ab5275f` 和最终渲染版本 `1a7ba1f`，视口 390 × 844、DPR 2。复用区域门禁全部 17 个机位。每个构建先预热 24 帧，核对相机矩阵完全一致后，按 AB、BA 交替运行 10 轮，每轮各 12 帧。逐帧计入场景更新、水面反射、后处理和 GPU 同步读回，不计浏览器等待下一帧的时间。

各区域取 120 帧的中位数，再计算新版减旧版。17 处增量的中位数为 0.00 ms，最大为 +0.10 ms，出现在沙原与深水断柱阵。帧时脚本按最差区域检查 +0.50 ms 上限。该组机位最后一帧最大增量为 39,202 个三角形、2 次绘制。

## 性能与画面门禁

[门禁明细](gates.json)记录两次独立测试的每档 17 个区域。前两次 FPS 测试期间 GPU 同时承载其他任务，部分区域未达标。等负载回落后，在未暂停其他进程、未修改门槛的情况下完整重跑，结果如下。

| 测试 | 低档最低 FPS | 中档最低 FPS | 高档最低 FPS | 高档最大 P95 | 三角形最大增量 | 绘制最大增量 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| measure-fps | 164.39 | 164.40 | 163.46 | 8.2 ms | +38,708 | +4 |
| measure-regions | 171.48 | 159.78 | 168.33 | 8.0 ms | +38,708 | +2 |

这里的面数与绘制增量使用普通跟随视角，比较 `ab5275f` 与 `1a7ba1f` 每个区域的采样中位数。综合跟随视角、定机位截图和交替帧时测试，各项最大增量分别为 39,202 个三角形、4 次绘制、0.10 ms，均在预算内。

区域画面对 `11631a7` 的 51 组预设与 85 组自适应检查均通过。相机矩阵差为零，最大 P99 为 2，像素差超过 8/255 的画面占比最高为 0.179%。

最终渲染版本通过 TypeScript、build-tests、83 项游戏单测、生产构建、smoke、scene-switch、measure-look、measure-fps 和 measure-regions。measure-look 固定机位的 LOD 像素差 P99 为 2，超过 8/255 的占比为 0.448%，未丢失材质。烟测曾分别在 A47 水面亮度、A85 战斗淡入中间帧断言处失败。保持原测试和阈值完整重跑后通过，水面亮度峰值 204，战斗遮挡率从 79.93% 降到 8.73%，战后实例矩阵和碰撞数据一致。

## 复拍

在仓库根目录运行。改造前构建使用独立临时目录，避免改动工作区。

```sh
base=$(mktemp -d)
git archive ab5275f src public assets assets-src/models/pets index.html vite.config.ts tsconfig.json package.json | tar -xf - -C "$base"
ln -s "$PWD/node_modules" "$base/node_modules"
(cd "$base" && npm run build)
npm run build
node scripts/measure-coral.mjs before "$base/dist"
node scripts/measure-coral.mjs after dist
node scripts/measure-coral-time.mjs "$base/dist" dist
```
