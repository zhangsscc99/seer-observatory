# OCEAN-STAR — 海洋星 · 珊瑚浅滩（`ocean-star`）场景设计文档

- 场景 ID：`ocean-star`
- 入口：`?scene=ocean-star` 或 舱内全息星图台 →「海洋星 · 珊瑚浅滩（着陆探索）」
- 核心参考：`docs/reference/oceanstar/ref4-coast-MAIN.jpg`（遵从度最高的主体参考）；`ref1/ref2/ref3` 作为同源材质/配色/氛围参考
- 美术定位：**赛尔号海洋星 · 模仿洛克王国 3D 场景 · 风格化 3A 大作**——4 阶卡通色块着色 + 暖阳/冷紫补光 + 菲涅尔边缘高光 + 100% 程序化几何与 Canvas 纹理（零外部资产）

---

## 1. 8 个核心锚点表（与 `ref4-coast-MAIN.jpg` 逐项对应）

布局数据统一定义在 [src/game/ocean-star.ts](../src/game/ocean-star.ts)（严格不 `import three`），每个锚点在场景图与数据层均恰好存在 1 个实例：

| 锚点 `name` | 区域 | 世界坐标 `(x, y, z)` | 包围尺寸 `(W × H × D)` | 与 `ref4-coast-MAIN.jpg` 对应关系 |
| --- | --- | --- | --- | --- |
| `pitted-cliff` | 左岩壁区 | `(-11.8, -0.2, -1.6)` | `11.4 × 11.8 × 13.6 m` | 左侧斜倾青蓝气孔岩壁，含 24 个暖陶红圈深孔火山口与顶部粉红分支珊瑚 |
| `emblem-slab` | 左岩壁区 | `(-5.3, 0.08, 4.4)` | `2.0 × 3.3 × 1.3 m` | 左前景五边形切面淡紫灰石碑，正面带青色发光叶纹符文（透明叠加无接缝） |
| `orange-coral` | 中央沙路 | `(-1.4, 0.25, -12.6)` | `5.4 × 7.0 × 4.2 m` | 中后景主视觉单株橙褐多分支珊瑚树，带奶油黄斑点纹理 |
| `sandstone-terrace` | 右台地区 | `(7.4, 0.0, -9.8)` | `9.6 × 6.4 × 10.4 m` | 右中后景斜向攀升的暖奶油色层叠砂岩台地，下 3 级可步行登台（级差 0.34 m） |
| `cave-opening` | 右台地区 | `(12.6, 0.15, -2.8)` | `8.2 × 6.0 × 8.6 m` | 右侧淡蓝灰切面岩体与深色拱形洞口，洞口内伫立发光粉色水晶簇与前方苔岩台 |
| `blob-coral` | 右台地区 | `(4.9, 0.05, 5.7)` | `2.4 × 2.3 × 2.2 m` | 右前景圆润亮绿团块珊瑚（表面奶油白大圆斑 + 右下小副球） |
| `starfish` | 中央沙路 | `(-1.15, 0.07, 5.15)` | `1.15 × 0.22 × 1.15 m` | 左中前景暖沙路上的亮橙色五角海星 |
| `ridge-backdrop` | 远景 | `(0.0, -0.6, -26.5)` | `72.0 × 24.0 × 18.0 m` | 远景连绵靛紫山脊、中后景标志性弧形拱脊剪影与左侧远景橙珊瑚剪影 |

---

## 2. 程序化模块化资产清单（零外部 glb / 贴图）

全部资产位于 `src/render/assets/ocean-star/`：

| 模块文件 | 资产 / 材质 | 生成方式 | 渲染批次策略 |
| --- | --- | --- | --- |
| `materials.ts` | 4 阶卡通色带 `DataTexture` + `onBeforeCompile` 菲涅尔 Rim/微风摆动 | 程序化着色器注入 | 全场景共享 1 张 `gradientMap` |
| `materials.ts` | 6 张程序化 Canvas 纹理（沙地苔藓、青蓝岩裂纹、青色叶纹+自发光、橙珊瑚斑点、层叠砂岩、绿斑团块珊瑚） | 512×512 Canvas 2D | sRGB 色彩空间，按需缓存复用 |
| `materials.ts` | 日间蓝天白云穹顶 Shader | 4 层 fBM 积云 + 暖桃地平线 + 暖阳辉光 | 单球 `BackSide` 1 draw call |
| `landmarks.ts` | 8 个主地标构建函数（`buildPittedCliff` … `buildRidgeBackdrop`） | 参数化挤压 / `TubeGeometry` / 顶点色渐变 / 同材质合并 | 每地标 1–3 draw calls |
| `props.ts` | 3 变体切面灰/蓝岩块、2 变体粉/紫分支珊瑚、橙色尖刺珊瑚簇、3 变体粉紫蘑菇簇、青色水晶簇、草簇、龙舌兰叶冠 | `DodecahedronGeometry` 量化变形 + `TubeGeometry` + 合并 | `InstancedMesh` 按变体合批 |

---

## 3. 可走性与边界收口数据

由 [src/game/ocean-star.ts](../src/game/ocean-star.ts) 的 `analyzeOceanStarWalkability(world, 0.5)` 精确验证（见 [src/game/ocean-star.test.ts](../src/game/ocean-star.test.ts)）：

- **出生点**：`(0.4, 0.04, 5.0)`，朝向 `-Z`（正面直望中央沙路与 `ref4` 主构图），落地无穿模
- **0.5 m 网格 Flood Fill 覆盖率**：`851 / 854` 格 = **99.65%**（门禁 ≥ 90%），可走总面积 **212.75 m²**
- **高程与台级**：`minReachableY = 0.00 m`（无 `y < -0.30` 掉落点），最大相邻台级高差 `0.34 m`（门禁 ≤ 0.45 m，不做攀爬系统）
- **主通道净宽**：沿中央沙路（`z ∈ [-7, +5]`）最小净宽 **5.0 m**（门禁 ≥ 2.0 m）
- **三区互通**：`左岩壁区 (left-cliff)` / `中央沙路 (center-path)` / `右台地区 (right-terrace)` 全部互通可达
- **零空气墙收口**：`escapedEnclosureCount = 0`；全部碰撞体 1:1 绑定到可见实体岩壁、台地与环周巨岩（西侧 `pitted-cliff`、北侧 `orange-coral`+岩壁、东侧 `sandstone-terrace`+`cave-opening`、南侧低矮海岸岩带）

---

## 4. 美术与性能决策说明

1. **光照与色块**：弃用太空 IBL 环境贴图，改用高饱和蓝天/暖沙 `HemisphereLight (1.45)` + 左前暖阳主光 `(1.75)` + 右后淡紫补光 `(0.55)`，配合 4 阶 `MeshToonMaterial` 与菲涅尔边缘高光，避免阴影发灰发脏。
2. **性能实测（844×390）**：Draw calls **41**（门禁 ≤ 320），三角面 **46,972**（门禁 ≤ 420k），移动端 `DPR ≤ 2`，竖屏 `390×844` 无横向滚动、退出按钮 `98×48 px`（≥ 48px）。
3. **自检截图**：存放在 `docs/reference/oceanstar/shots/`（`ocean-star-hero-1280x720.png`、`ocean-star-landscape-844x390.png`、`ocean-star-portrait-390x844.png`）。
