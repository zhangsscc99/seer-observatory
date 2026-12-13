# A118 深水区炎火猴与海床资产

修前构建为 `ca124c8`。验收使用 Apple M5 Max、Chromium ANGLE Metal 和生产构建。静态资产对照为高档、DPR 1。

## 侦察记录

| 依赖 | 浅水链路与修前证据 |
| --- | --- |
| 模型与纹理 | `OceanStarPets.load()` 创建名为 `yanhuohou` 的模型。GLB 加载器校验底色、法线和打包 PBR 贴图，将同一份几何与 Toon 材质缓存供两区使用。[生成链路](../../../../../src/render/ocean-star-pets.ts#L86) · [GLB 加载](../../../../../src/render/assets/ocean-star/glb-loader.ts#L1316) |
| 避障、贴地和转向 | `CompanionMotion` 读取当前世界与 `buildCameraObstacles()` 的体积。落点通过 `maxSupportHeightAround()` 采样地形和台阶，步进扫掠障碍及主角碰撞体，速度、偏航和俯仰逐帧阻尼。[跟随控制器](../../../../../src/game/ocean-star-pets.ts#L60) |
| 名字牌 | `OceanStarPetNames` 把字和描边绘入透明画布，按模型包围盒定位，面向相机并使用场景深度处理遮挡。后处理只绘制当前区的名字牌。[名字牌](../../../../../src/render/ocean-star-pet-names.ts#L12) · [合成入口](../../../../../src/main.ts#L109) |
| 场景根节点 | 浅水模型挂在 `ocean-star-pets`，深水准备的 `OceanStarPets` 挂在 `deep-water/deep-wildlife`。修前深水已经调用 `pets.load()`。运行时的浅水判断让 `OceanStarPets.update()` 跳过跟随，`OceanStar` 又在深水隐藏模型并跳过落点重置。[修前跟随分支](https://github.com/zhangsscc99/seer-observatory/blob/ca124c846ad19ecd40fbdf3e869f64329715af59/src/render/ocean-star-pets.ts#L369-L378) · [修前可见性分支](https://github.com/zhangsscc99/seer-observatory/blob/ca124c846ad19ecd40fbdf3e869f64329715af59/src/render/ocean-star.ts#L4451-L4455) · [深水装配](../../../../../src/render/ocean-star-deep.ts#L192) |

两区切换时，同一个精灵模型随主角迁入目标场景。目标区的控制器先检查原相对落点的贴地高度和障碍，再恢复该姿态或选取可用落点。浅水背包里选择贝尔时，进入深水会由队伍中的炎火猴出场，深水战斗也使用实际出场的精灵。返回浅水后使用背包里选中的贝尔。

## 海床资产缺失清单

按实际渲染场景的流送清单计数，涵盖 [共用 seabed 批次](../../../../../src/render/assets/ocean-star/seabed-props.ts#L77)、浅水地标组与 CC0 贝壳。同一批次的 LOD 和反射副本合计为一次布置。浅水使用了 19 种 Tripo GLB 和 1 种 CC0 贝壳。目录里的 `stairs` 由程序化阶梯承担，因此分母为 20 种现场资产。

| 资产 ID | 浅水实例 | 深水修前 | 深水修后 |
| --- | ---: | ---: | ---: |
| **arch-large** | 5 | **0** | 1 |
| **arch-small** | 1 | **0** | 1 |
| **blob-green** | 1 | **0** | 3 |
| **cave-crystal** | 3 | **0** | 1 |
| **cave-glow** | 1 | **0** | 1 |
| coral-blue | 27 | 19 | 19 |
| coral-orange | 21 | 15 | 15 |
| coral-pink | 43 | 29 | 29 |
| coral-purple | 32 | 26 | 26 |
| crystal | 20 | 13 | 13 |
| **gate-ruin** | 3 | **0** | 1 |
| lambis_shell | 39 | 64 | 64 |
| mushroom-pink | 24 | 24 | 24 |
| **plateau-a** | 7 | **0** | 1 |
| plateau-round | 4 | 3 | 3 |
| **rock-pitted-a** | 1 | **0** | 1 |
| rock-pitted-b | 19 | 9 | 9 |
| seaweed-green | 27 | 19 | 19 |
| **starfish** | 1 | **0** | 3 |
| **stone-emblem** | 1 | **0** | 1 |
| 实例合计 | **280** | **221** | **235** |
| 种类合计 | **20** | **10** | **20** |

共用程序化批次也有实际布置。以下按布置表统计，包含同族的各个几何变体。

| 程序化批次 | 浅水 | 深水修前及修后 |
| --- | ---: | ---: |
| 外围蓝礁岩 `boulder-blue-outer` | 36 | 37 |
| 灰礁岩 `boulder-grey` | 90 | 90 |
| 草簇 `grass-tuft` | 129 | 129 |
| 海草带及外围叶片 `seagrass-band`、`seagrass-blade-outer` | 95 | 199 |
| 小珊瑚 `small-coral` | 102 | 125 |
| 碎石 `coastal-pebbles` | 222 | 295 |
| 远景礁岩、珊瑚、海草 `far-horizon-*` | 39 / 13 / 13 | 11 / 3 / 2 |

深水复用原几何和贴图。珊瑚、海草、水晶和石材采用各自的深水色调与发光强度，统一接入深水高度雾。新增地标按资产合批，并按深水雾距设置可见范围。九个同机位中最大 draw calls 增量为 6，出现在峡谷总览，主场景与名字牌合计从 240 到 246。九次反射采样的 draw calls 增量均为 0。[修前测量](../../../../../e2e/fixtures/a118-deep-before.json) · [修后测量](measurements.json)

### 三组同资产实拍

![两区珊瑚和海草](01-coral-kelp.png)

![两区海星和球状珊瑚](02-starfish-blob.png)

![两区水晶洞](03-cave-crystal.png)

## 跟随曲线与切场景

![深水区炎火猴与玩家的距离曲线](follow-distance.png)

用 60 Hz 固定步长驱动游戏控制器，采集 10 秒、600 帧，覆盖起步、行走、冲刺、转向、上浮、下沉和停步。中心距为 1.443–1.636 m，标准差 **0.035 m**，最大单帧位移 **0.058 m**。深水绘制 1 只炎火猴及纯文字名字牌，贝尔实例为 0。

换区沿用出生点传送。切换连续性以玩家相对坐标衡量，区内单帧位移使用世界坐标。恢复时间从目标区加载结束后送入前进键开始计时，到模型移动至少 0.30 m、处于跟随距离内且名字牌入镜为止。

| HUD 切换 | 模型 | 相对位移 | 恢复跟随 |
| --- | --- | ---: | ---: |
| 浅水 → 深水 | 同一节点、可见 1 只 | 0.0006 m | 285 ms |
| 深水 → 浅水 | 同一节点、可见 1 只 | 0.0030 m | 212 ms |

`scene-switch.mjs` 另用已选贝尔的背包状态执行三轮 HUD 往返，逐次验证节点身份、相对位移、出场精灵和背包状态。[600 帧和往返原始数据](measurements.json) · [六次换区记录](scene-switch.json)

![390×844 竖屏跟拍，炎火猴与玩家沿珊瑚和海草之间前进](follow-390x844.png)

[390×844 跟拍视频 · 5.6 秒](follow-390x844.mp4)

## 亮度

沿用 A81 七个机位和原始基线 `d8d749b`。修后各机位深水中位亮度为原版的 **1.367–3.132 倍**，为对应浅水参考的 **0.462–1.019 倍**。深水能见度 **126.72 m**，总览品红占 **1.47%**、暖黄占 **0.57%**。[A81 原始记录](../a81-a82/baseline.json) · [A118 亮度测量](brightness.json)

## 门禁记录

类型检查、测试构建、82 项单测、生产构建、Smoke、切场景、完整及快速画质检查、A118 复用断言与 A81 深水亮度检查均通过。

两个性能门禁均使用 390×844 触摸视口、DPR 2、无垂直同步的 RAF 和 GPU 读回。表中每一档覆盖 17 个区域。

| 门禁 | 低档最低 FPS / 最大 P95 | 中档最低 FPS / 最大 P95 | 高档最低 FPS / 最大 P95 |
| --- | ---: | ---: | ---: |
| `measure-fps` | 201.01 / 6.50 ms | 145.39 / 8.40 ms | 127.91 / 9.60 ms |
| `measure-regions` | 209.41 / 6.30 ms | 156.62 / 7.90 ms | 126.23 / 10.00 ms |

区域像素对照固定到浅水 `84ad513` 和深水 `5682e49`。51 组预设的最大 P99 为 0/255，超过 8/255 的像素占比上界为 0.0047%。85 组中档自适应的最大 P99 为 2/255，超差占比上界为 0.1818%。两组均达到 P99 ≤ 3/255、超差占比 ≤ 0.5% 的原门槛。

## 复跑

```sh
npm run build
node e2e/scene-switch.mjs
SEER_A118_OUT=data/a118 node e2e/ocean-star-deep-reuse.mjs
SEER_DEEP_OUT=data/a118-brightness node scripts/measure-deep-content.mjs
```
