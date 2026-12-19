# 收山录 · 中国经典徒步档案

当前包含 11 个档案：武功山反穿，加上《新民周刊》2025-11-17 的十条经典路线。支持地球定位、真实高程地形、搜索、筛选和逐条本地收藏。

目录涵盖武功山、墨脱、冈仁波齐、虎跳峡、雨崩、南太行、长穿毕、贡嘎、喀拉峻、乌孙古道和腾格里。冈仁波齐档案提供 OpenStreetMap 地图路线，首尾未闭合约 67 米。其余十个档案展示代表区域地形。

名单出处：https://paper.xinmin.cn/html/xmzk/2025-11-17/56/42043.html 。不是官方排名；地区代表位置不是起点，区域地形不等于完整线路覆盖。每条档案保存其地理背景来源。

运行 `python serve.py`，打开 [本地预览](http://127.0.0.1:8768/)。可直接进入 [冈仁波齐路线演示](http://127.0.0.1:8768/#kailash) 体验轨迹回放。11 个档案的资源均包含在 `dist/`。导入覆盖区域外的 GPX 时会按需联网加载公开 DEM，无需地图密钥。

## 数据

- 轨迹：随附冈仁波齐 OSM 地图路线。公开版本移除了武功山与南太行的个人导出轨迹。可以在页面上导入自己的 GPX，文件由浏览器本地处理。
- 高程：[Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)，Terrarium z12 瓦片，以 513×513 网格采样；高度默认 1.0 倍且可调，并可切换程序地形着色和卫星影像。
- [高程数据归属和许可](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。当地高程主要来自 SRTM；应保留 Mapzen、数据生产方及 AWS Open Data 来源说明。
- 地球影像：Three.js 示例 earth_atmos_2048.jpg；Three.js 0.170.0，MIT 许可证已包含在 dist/vendor。
- 轨迹以 WGS84 坐标导入，通过椭球曲率半径转换为局部米制坐标。显示路线逐三角面贴地，海拔曲线保留记录值并用 DEM 补齐缺失值；不能作为户外导航或通行依据。

全部目录地形现采用 Terrarium z12、513×513 网格，跨瓦片双线性采样，真实高程数据已打包；不依赖运行时外网地图接口。目录位于 `dist/catalog.json`，地形位于 `dist/terrains/`。切换时按需加载、缓存数据并释放旧网格。

收藏存储于 `shoushanlu:collection`，自动兼容旧的 `shoushanlu:wugong` 收藏。支持浏览器本地 GPX 导入（不上传文件），尚无登录、云端收藏或户外导航。

## 检查

`python test_catalog.py` 验证所有目录数据、真实高程范围和轨迹数据边界。

`python check_catalog_ui.py` 使用本机 Edge 检查全部 11 个档案、搜索和筛选、缺轨迹状态、回放、收藏迁移与持久化、快速切换及手机布局。需先运行预览服务，截图输出到 `checks/`。


## V2（2026-10-28）

新增本地 GPX 导入、覆盖区域外公开 DEM 按需加载、逐三角面轨迹贴地、三级 LOD、有限缓存与错误重试、平滑跟随镜头、时间轴、三种地形配色、数据面板和 WebM 视频基础。保持单个 Three.js 渲染器，保留现有 11 档案、搜索、收藏和缺轨迹状态。

GPX 限制：8 MB / 50,000 点 / 200 km 地形窗口。孤立点分段被忽略，分段之间不补连线。记录海拔与地表采样值分开显示。视频仅包含三维画面，无音频或面板。

运行 `node --test tests/*.test.mjs` 和 `python -m unittest discover`；启动预览后运行 `python check_catalog_ui.py`、`python check_v2_ui.py`。`python check_dem_live.py` 是可选真实联网与持久缓存检查。`python build.py` 验证并生成静态压缩包，不需要安装新的前端依赖。

详细实现、文件清单、验证和未完成项见 [V2-REPORT](docs/V2-REPORT.md)。

## 南太行地形细节升级（2026-10-28）

南太行代表区域使用 Mapzen / AWS Terrarium z12 的 20 张瓦片，以跨瓦片双线性采样生成 513×513 网格（约 65×59 米），其余档案保持原数据。可用 `python prepare_taihang_detail.py` 重新获取并生成。网格间距不等于原始 DEM 的测量精度；数据不保证还原小型岩壁、悬崖悬挑或路线。地形默认 1.0×，可选择 1.3×、1.6×，轨迹和地形共同缩放，记录海拔不变。显示仍是三级整幅网格 LOD，而非局部分块流式加载；未引入卫星影像或摄影测量数据。

运行 `python test_taihang_detail.py`，启动预览后运行 `python check_taihang_detail.py` 检查数据与比例切换。

## 全部区域地形细节升级（2026-10-28）

11 个档案均使用 Mapzen / AWS Terrarium z12 瓦片、513×513 规则网格和跨瓦片双线性采样。较低密度的区域可呈现更多原始高程数据中的起伏；去除人工等高线以便观察连续山体。页面数据面板显示各区域实际网格间距。网格间距和瓦片像素大小不等于源数据的实际测量精度，插值不能创造不存在的细节；卫星影像功能见下文；单凭地形高程仍无法真实重现小型岩壁和悬挑。

使用 `python prepare_terrain_detail_all.py` 重新生成升级地形，依赖 requests、Pillow、NumPy 和网络，并保持现有地形边界；该脚本跳过已达到同等规格的地形。`prepare_catalog.py` 为旧版初始目录生成脚本，会重建低密度地形和目录，不能用于更新现有目录与轨迹。运行 `python test_terrain_detail_all.py` 可检查 11 个地形的网格规格。

## 卫星地表影像

11 个目录区域按各自地形边界配准 2021 年 Sentinel-2 天然色年度合成影像，来源为 [ESA WorldCover 年度合成数据](https://esa-worldcover.org/en/data-access)，许可为 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)：© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium。数据源标称约 10 米分辨率；打包图片的实际像素间距取决于区域大小与图片尺寸，放大后不能创造原始细节。年度合成不是实时影像，也可能有积雪、云、阴影或缺失。武功山和雨崩使用附带有效数据掩膜的 PNG，缺失部分显示程序地形颜色；其他九个区域当前使用 JPEG，部分山区的黑色缺测块尚未补齐。雨崩掩膜从 WorldCover 2021 原始 COG 的 NoData 值按输出网格最近邻采样，缺失约 12.1%；并非其他卫星影像填补。

图片使用 WGS84 经纬度范围，与地形网格同范围配准；卫星影像仅改变地表外观，不提高 DEM 的测量精度或重建陡壁和悬挑。十个无路线档案仍只展示代表区域。本地导入的 GPX 不自动获取影像，仍使用地形配色；影像加载失败自动回退。卫星模式下可将已有路线录制为 WebM，成片画面持续显示影像来源署名和链接；切换路线或地表模式会取消正在进行的录制。

## 本次验收状态

`python check_all_areas.py` 检查各区域的影像加载、网格贴图方向、轨迹状态和 390×844 模拟视口，输出截图与报告至 `checks/acceptance/`。它不能验证影像对真实地物的绝对配准，也不能证明真实手机上的帧率、内存和发热。现有 9 个 JPEG 区域没有精确缺测掩膜。仍需验证更高精度地形覆盖和真实手机性能。

冈仁波齐路线由 [OSM 关系 1661963](https://www.openstreetmap.org/relation/1661963) 导出：© OpenStreetMap contributors，使用 [ODbL 1.0](https://www.openstreetmap.org/copyright)。原关系首尾约 67 米未闭合，未添加连接线。`prepare_kailash_osm.py` 可从官方关系完整 JSON 重建并校验数据；该路线是地图编辑结果，不是 GPS 实测。其余十个地区仅随附代表区域地形。

可选更高精度来源 [NASA HMA 8 m DEM](https://nsidc.org/data/hma_dem8m_mos/versions/1) 需 Earthdata 登录，且每个瓦片不是全域有效；本次匿名下载实际高程文件返回 401，尚未导入。`prepare_sentinel2_gapfill.py` 是独立的公开 Sentinel-2 场景拼接试验，结果不会自动进入应用；使用前仍需验证实际有效掩膜、配准、来源署名和补缺效果。

## 许可

项目原创代码采用 [MIT 许可证](LICENSE)。依赖、地形、影像与地图数据各自遵循原有许可：

- Three.js 及其示例地球纹理来自 [Three.js 上游项目](https://github.com/mrdoob/three.js)，见 [随附许可](dist/vendor/THREE-LICENSE.txt)。
- 高程数据遵循 [Mapzen 与数据提供方的归属和许可](https://www.mapzen.com/rights/#mapzen-terrain-tiles)。
- ESA WorldCover 2021 年度合成影像采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。仓库内影像经过裁切和重采样，部分影像附有缺失像素掩膜。© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium。
- 冈仁波齐地图路线数据遵循 [ODbL 1.0](https://www.openstreetmap.org/copyright)。© OpenStreetMap contributors。
