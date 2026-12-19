# 收山录 / 3D 轨迹演示 V2


## 实现范围

| 需求 | 结果 |
| --- | --- |
| 真实 DEM | 继续使用 11 个已打包区域；导入区域超出覆盖时，按需获取 AWS/Mapzen Terrarium，不需要密钥 |
| GPX | GPX 1.0/1.1，trk/trkseg 与 rte，命名空间，海拔与时间，XML/坐标/体积检查；重复点清理；不连跨段空隙 |
| 坐标 | WGS84 椭球曲率半径的局部米制投影，东 X、南 Z、高 Y，世界单位 km；高程显示倍率 1.6 |
| 贴地 | 折线在网格行列和三角形边界切分，顶点与线段均匹配当前 LOD 的三角面；8 m 显示抬高防深度冲突，不更改海拔曲线 |
| 标记 | 起点、终点、轨迹最高点；分段边界的里程相同也能精确选择对应点；孤立点分段不作为可播放路线 |
| 播放 | 按地理里程推进，15/30/70 秒与 1/2/4 倍速，暂停、拖动、结尾重播；进度按实际经过时间更新，后台自动暂停 |
| 跟随 | 可开关的平滑镜头，操作场景自动取消跟随；跟随摄像机位于区域内时，按实际显示表面抬高避免穿地 |
| LOD | 三级网格与滞回阈值；由最终镜头位置统一选择 LOD，路线/标记/行者使用同一采样器 |
| 缓存 | 6 个 JSON 资源、24 张内存瓦片、最多 64 张 CacheStorage 瓦片；最多四路请求、18 秒超时、切换取消；无效数据不缓存，损坏瓦片自动淘汰重取 |
| 错误与性能 | 保留上一个有效场景，重试/继续浏览；拒绝极地、跨日期变更线、超过 200 km 窗口、超过 8 MB/50,000 点、贴地后超过 200,000 顶点的输入；旧几何和材质释放 |
| P1 | 三种地形配色、时间轴、累计升降/点数/分段/记录时长/海拔来源面板；浏览器 WebM 录制与下载基础 |

## 验证方式

- `node --test tests/geo.test.mjs`：11 项，包括三角面与所有 LOD 线段中点精度、孤立分段、极限输入、缓存淘汰。
- `python test_catalog.py`：原有目录/DEM/轨迹数据回归。
- `python check_catalog_ui.py`：11 档案、搜索、筛选、收藏迁移与持久化、快速切换、手机布局。
- `python check_v2_ui.py`：7 种解析检查、分段与缺失高程、转义、跟随、LOD、掉帧计时、损坏 JSON 重试、损坏瓦片恢复、离线文件输入、模拟网络错误、导入竞态、真实 WebM 下载和浏览器解码、资源上限、手机布局。合成瓦片仅测试解码/异常处理，不视为真实 DEM 数据。
- `python check_dem_live.py`：独立真实联网检查，无模拟数据；2026-10-28 Edge 在 7°E/46°N 附近取得 257×257 DEM，高程 2795.94–3301.35 m；新文档阻断网络后仍通过持久缓存得到相同结果。
- `python build.py`：校验 HTML ID、资源依赖、所有应用 JS 语法、11 个 DEM 索引，打包现有静态产物；输出 `checks/build-result.json` 和 `checks/shoushanlu-v2-static.tar.gz`。

截图与验证输出位于被忽略的 `checks/`。未读取或提交工作区外层 `.env`，源码忽略 `.env*`、`.pem`、`.key`，静态打包仅包含 `dist`。

## 文件与职责

- `dist/app.js`：现有页面接入、单渲染器、选择/导入状态、播放与跟随、数据面板、视频录制。
- `dist/geo.mjs`：坐标、距离、轨迹分段、地形验证、三角面采样、精确折线贴地、LRU。
- `dist/gpx.mjs`：本地 GPX 解析与边界检查。
- `dist/dem.mjs`：在线 Terrarium、瓦片解码、限流、取消与内存/持久缓存。
- `dist/terrain-view.mjs`：三级地形、配色、地表路线、标记、资源释放。
- `dist/dem-index.json`：已打包区域覆盖范围。
- `dist/index.html`、`dist/style.css`：沿原有风格增加控件与移动布局。
- `serve.py`：补充 `.mjs` 类型；`build.py`：静态验证打包。
- `tests/geo.test.mjs`、`check_v2_ui.py`、`check_dem_live.py`：新增验证。

## 参考与许可证边界

本次没有引入六个项目的源码或运行时依赖，未混用渲染器。仅采用适用的设计方向：

| 项目 | 本次采用的方向 |
| --- | --- |
| [three-map-terrain](https://github.com/whidrubeld/three-map-terrain) | XYZ 高程瓦片、局部地理坐标与地表对象 |
| [Ridgeline](https://github.com/fblln/ridgeline) | 已打包 DEM 优先、导入与地形生成分离 |
| [MONOLITH Terrain](https://github.com/kaolti/monolith-terrain) | 延续地形分层配色与等高线的单 Three.js 材质方案 |
| [TrailReplay](https://github.com/bresca-ai/TrailReplay) | 浏览器内 GPX、回放与视频出口 |
| [TrailPrint-3D](https://github.com/baozjj/TrailPrint-3D) | DEM 与轨迹分开处理；实体导出留后续 |
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) | 数据源、瓦片缓存与渲染分工；本次不引入其渲染器 |

保留 vendored Three.js 的 MIT 许可证；高程数据保留 [AWS 数据集](https://registry.opendata.aws/terrain-tiles/) 和 [Mapzen/原始数据提供方归属](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) 链接。未添加任何 API Key、Token 或商业地图源。

## 限制与后续

### 地球定位交互补充

点击地球光点会沿球面平滑聚焦到对应区域；同一光点可重复聚焦，无需重新加载地形。缩放按钮与滚轮支持连续操作并限制相机距离，拖动、重置或切换视角可中断动画；系统开启“减少动态效果”时直接定位。聚焦后收起大标题，保留进入山体按钮和原有页面风格。

新增 `dist/camera-motion.mjs`、`tests/camera-motion.test.mjs` 与 `check_globe_zoom.py`。新增 5 项相机数学测试与地球交互浏览器回归，涵盖持续滚动响应及延迟数据响应不覆盖后续重置；原目录、GPX、地形和播放回归另行运行。

后续交互：第一次点击光点聚焦地区，第二次点击同一光点进入山体（支持快速连点和等待数据期间的第二次点击）。地球到山体使用 900 ms 放大淡出及山体镜头缓入；旧画面仅为临时 2D 帧快照，继续保持一个 Three.js 渲染器。重置、拖动、切换模式或加载其他路线会释放快照；减少动态效果时直接进入。`check_mountain_entry.py` 覆盖上述交互、淡出中间帧和移动布局。

- 局部投影是有限区域近似，不是全球地球曲面引擎；GCJ-02/BD-09 不会自动纠偏。贴地“精确”指匹配当前显示的 DEM 网格，不能超越源 DEM 精度。
- 轨迹分段间瞬移而不补画连线；缺失海拔由 DEM 补足，升降累计可能包含记录噪声。
- 现有 10 条缺少可核实轨迹的档案继续保持待补状态，未生成猜测线路。
- 视频基础为实时 WebM，仅包含三维画面，不含 DOM 面板、音频、MP4 转码、离线逐帧或 4K 保证；尺寸取当前场景画布。
- 极大文件、全球流式四叉树/Worker、卫星贴图、照片叙事、镜头关键帧、GPX 云存储和 STL/GLB 作为 P2/后续。
- 最终发布状态以本次 Sites 工具返回为准；本报告不把本地构建当作线上部署。

## 独立审查

已进行一次只读审查。发现并修复：自动 LOD 与采样时序不一致、结构无效 JSON 缓存妨碍重试、孤立分段端点与分段边界选点不一致。对应测试已覆盖。审查未对真实 DEM 可用性、发布、完整手机视觉和跟随碰撞保证作判断：真实数据源另做联网和缓存验证，手机另做截图检查，跟随位置另加地面高度保护，发布另以工具结果确认。
