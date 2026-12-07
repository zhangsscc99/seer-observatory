> **开工必读顺序（唯一真实源）**：`docs/00-INDEX.md` → `docs/DIRECTIVES.md`（用户原话）→ `docs/STATE.md` → 本任务书。
> 任务书与 DIRECTIVES/REFERENCE 冲突时，以前两者为准。每轮结束更新 `docs/STATE.md` 并回填本任务书完成项。

# GOAL（第五阶段）— 把画质拉到"能看"的档：免费素材 + 贴图重绘 + 密度 + 构图

> 用户原话（2026-12-06）：
> 「这些你都可以试试 以及网上优质免费素材也可以下载采用 模型不能质量太低了 但是也别滥用api生成素材 一次生成超过10个肯定要跟我确认」

对应 `docs/OCEAN-STAR-QUALITY-GAP.md` 的 ③④⑤（①②由迭代轮做）。
画风/版式基准不变：`docs/OCEAN-STAR-REFERENCE.md`（REF1 权重最高）+ §5 二次元卡通渲染。

## 1. 免费素材（允许下载，必须 CC0/公有领域，可商用、可改）

优先顺序（都在白名单内，下载后一律登记到 `THIRD_PARTY_NOTICES.md`：源 URL + 许可证 + 作者 + 用途）：

- **Poly Haven**（CC0）：HDRI 天空/环境光、岩石/沙地 PBR 贴图、少量植被模型
- **ambientCG**（CC0）：沙地/岩石/砂岩 PBR 贴图集（albedo/normal/roughness/AO）
- **Quaternius**（CC0）：Stylized Nature / Ultimate Nature 包（草簇、灌木、珊瑚状植物、石块）
- **KayKit**（CC0）：Nature/Forest 资源包里的石块、木桩、蘑菇类
- **three.js examples**（MIT）：Water.js + waternormals.jpg 等成熟实现
- 其它 CC0 源（OpenGameArt 里标注 CC0 的）需逐个核对许可证页

禁止：来源不明、需署名以外的限制性许可（CC-BY-NC/ND、个人使用）、以及任何"看着像"的抓取。
每个下载包在 `assets-src/third-party/<来源>/` 保留原始许可证文件。

## 1.5 地形与材质（用户追加：「地形是可以参考开源项目优质源码的。用好看的材质和地形」）

允许并鼓励**参考/采用优质开源实现**（必须 MIT / CC0 / Apache-2.0，登记 `THIRD_PARTY_NOTICES.md`）。候选：

- **three.js 官方 examples（MIT）**：`webgl_geometry_terrain`（高度图地形）、`webgl_shaders_sky`（Preetham 天空）、
  `Water`/`Water2` + `waternormals.jpg`（水面）、`webgl_materials_envmaps`（PMREM 环境光）
- **噪声与地形生成（MIT）**：`simplex-noise`、`fast-noise-lite`（JS 移植）——用于高度场、侵蚀、细节扰动
- **Triplanar/多层混合烘焙思路（MIT 示例与社区通用做法）**：按高度与坡度混合 沙地/岩石/砂岩 三套材质，
  避免 UV 拉伸；再叠 macro variation 打散平铺感
- **贴图（CC0）**：Poly Haven / ambientCG 的沙地、砂岩、岩石 PBR 套图（albedo/normal/roughness/AO）

地形实现要求（不是"贴个平面"）：

1. **有真实高度场**：沙丘/台地/缓坡用噪声 + 平滑，主行走区坡度≤12°，台级≤0.45m，边界由地形收口不用空气墙；
2. **三套材质按高度+坡度混合**（沙地/湿沙/砂岩/岩石），带 macro variation 与 detail normal，近看不糊、远看不重复；
3. **风格化着色**：在 `onBeforeCompile` 里覆盖为标准二段式 ramp + 冷紫阴影 + 边缘光，与资产材质统一；
4. **焦散与湿边**：浅水/湿沙区加滚动 caustic 与湿润高光带（REF3）；
5. **天空**：渐变天空穹顶 + 体积云贴片（参考 `webgl_shaders_sky`），远景三层雾；HDRI 走 PMREM 提供环境光；
6. **性能**：地形分块 + LOD（远块降分辨率）、所有贴图 KTX2 压缩、tris 计入总预算。

## 2. 模型质量（现有 Tripo 资产太糙）

- 允许**重新生成关键 hero 资产**：单批 ≤10 个（超过必须先问用户）。建议首批 6 个：
  中央橙珊瑚、气孔青蓝岩壁、带叶纹立石、砂岩台地层、洞口岩体、主角赛尔机器人（如现有 express 太糙）。
  生成参数：`face_limit` 提到 12000–20000、`texture/pbr: true`，必要时先用多角度参考图再建模。
- 免费素材里的高质模型可直接用（CC0），优先用现成的而不是再花钱生成。
- 所有 glb 仍走压缩（draco/meshopt + KTX2 纹理），**用户 2026-12-06 追加：「面数高没关系 优先画质」** → 预算放宽：场景总三角面 ≤ **1,500,000**、draw calls ≤ 400、
  `public/models/oceanstar/` 总量 ≤ **40 MB**、单件 ≤ 6 MB；首屏加载可接受 4–6s（有进度条），不再为了省面数压模型精度。

## 3. 贴图重绘（不用 AI 生图，程序化/手绘式）

- 关键 6–8 件按参考图配色重做贴图：底色渐变 + 手绘笔触噪点 + 烘焙 AO + 自发光遮罩；
  用 canvas/CanvasTexture 生成并入库为 PNG，或直接采用 ambientCG/PolyHaven 的 CC0 PBR 贴图做基底再调色。
- 必须落地：岩石分层纹理、珊瑚枝干明暗渐变、沙地颗粒 + 焦散、岩壁气孔的内阴影。

## 4. 元素密度（同屏 ~20 → 150+）

- 现有 20 件全部 `InstancedMesh` 多实例散布（每件 3–15 个，按参考图密度分布）；
- 免费素材补：草簇、碎石、小珊瑚、贝壳、海草；再补程序化气泡/微尘粒子；
- 散布规则写在 `src/game/ocean-star.ts` 的布局数据里（可被测试断言），禁止在渲染层随机硬编码；
- 断言：同屏实例数 ≥150、draw calls ≤400、tris ≤ 1,500,000。

## 5. 相机与构图

- 对齐 REF1 机位：低机位、略仰、FOV 约 35–40°，主角占画面高度 18–25%，8 锚点同屏可见；
- 提供 2 组机位（REF1 复刻位 / 自由游玩位），截图脚本用复刻位。

## 5.5 UI 统一为白色半透明玻璃拟态（DIRECTIVES C5）

- 所有按钮 / 面板 / 提示条 / 加载界面 / 错误提示统一一套 token（集中 `src/ui/ocean-star/theme.ts`）：
  `backdrop-filter: blur(14px)` + 白底 `rgba(255,255,255,0.14)`、1px 白细边 `rgba(255,255,255,0.35)`、
  柔和外阴影 + 内侧 1px 高光、圆角 16–22px；字色白色（正文 .92、次要 .72）；
- **禁止**：彩色实心按钮、渐变色块、emoji 图标、粗描边、霓虹发光；不允许每个按钮各自一套色。
- 移动端：热区 ≥48px、竖屏不滚动；玻璃效果在低端机降级为 `rgba(255,255,255,0.18)` 实底（保留观感层次）。
- 断言：`src/ui/ocean-star/` 之外无 HUD 色值硬编码；按钮计算样式含 `backdrop-filter`；对比度满足白字可读（≥4.5:1 于实际背景）。

## 6. 门禁

- 每轮：`tsc --noEmit`、`node --test src/game/`、`npm run build`、`node e2e/smoke.mjs`、`node scripts/measure-look.mjs`
- 新增断言：实例数 ≥150、`public/models` ≤20MB、无占位节点、首帧 `heroSource==='express'`、draw calls/tris 上限。
- 迭代记录写进 `docs/OCEAN-STAR.md`；第三方素材写 `THIRD_PARTY_NOTICES.md`。

## 7. 交付

- 至少 3 轮迭代，每轮 `round-<n>-cmp.png` 对照图（左 REF1 / 右本轮）。
- 汇报：新增素材清单与许可证、重生成资产清单与花费、密度与性能实测、与 REF1 的差距逐项。
- 在 `ocean-star` 分支 commit，不 merge、不 push。

## 分工（用户 2026-12-06 明确）

- **视觉审核、画质迭代、所有迭代文档都由你（neon）完成**：自己截图、自己与 REF1/REF2/REF3/REF4 并排比对、
  自己写 `round-<n>-cmp.png` 与 `docs/OCEAN-STAR.md` 迭代记录、自己给结论。
- Hermes 不替你看图下审美结论、不代写文档；它只负责派单、跑机器门禁（tsc/test/build/e2e/measure-look/HTTP/体积断言）、搬运产物与部署。
- 所以：**不要把“看起来怎样”的判断留给汇报对象**，每一轮都要有你的截图 + 你的差异清单 + 你的修改理由。

## 8. 交付一份「画质方法论 + 提示词体系」文档（DIRECTIVES D6）

写 `docs/OCEAN-STAR-LOOK-PROMPTS.md`，由 neon 自己总结，要求**可直接被后续 agent 照抄执行**：

1. **拆解阶梯**：参考图 → 版式/体块比例 → 材质分层（底色/渐变/AO/细节/自发光）→ 光照（主光/天光/反弹/接触阴影/雾层次）
   → 后处理（色调映射/泛光/边缘/抗锯齿/暗角）→ 相机与构图（FOV/机位/主角占比）。每层写「要达成什么、判据是什么、失败长什么样」。
2. **提示词模板**：每个层级给 1–3 条可直接粘贴的指令模板（角色/材质/光照/后处理/镜头/验收），带占位符说明与参数建议值。
3. **判据映射**：每条模板 → 机器断言（截图差异、像素统计、draw calls/三角面、色相与饱和度区间、实例数）。
4. **参考图对应表**：REF1/2/3/4 各自负责哪些提示词条目（含权重）。
5. **失败案例库**：你这次试过但更糟的做法 + 数据证据 + 为什么不采用。
6. 文档末尾给一份「新 agent 30 分钟上手清单」（读什么、先跑什么命令、先截图哪个机位）。
