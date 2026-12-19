# 数据来源与当前限制

- 地形：Mapzen / AWS Terrain Tiles Terrarium z12，513×513 网格。网格间距不等于原始高程测量精度；不能据此重建小型岩壁或悬挑。数据来源与许可见 https://github.com/tilezen/joerd/blob/master/docs/attribution.md 。
- 影像：© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium，CC BY 4.0。数据及许可见 https://esa-worldcover.org/en/data-access 。天然色影像约 10 米源分辨率，为年度合成而非实时画面。
- 武功山和雨崩影像带有效像素掩膜，雨崩在 2048×2048 输出网格上约 12.1% 缺测，以程序地形配色显示；其他九个区域的 JPEG 尚未获得缺测掩膜，可能出现黑色缺测。图像与地形使用相同的经纬度边界，未经过实地控制点检验。
- 冈仁波齐为 [OSM 关系 1661963](https://www.openstreetmap.org/relation/1661963) 地图路线，© OpenStreetMap contributors，遵循 [ODbL 1.0](https://www.openstreetmap.org/copyright)：不是实测轨迹，首尾约 67 米未闭合，海拔采样自 DEM；其余十个档案只展示代表区域。路线贴合现有地形网格。
- 卫星模式录制的 WebM 将影像来源和链接写入画面；录制仅适用于已有轨迹，不含音频。切换路线或地表模式将取消当前录制。
- 当前版本仍需缺测填补、更高精度地形、完整路线及真实手机性能验证，尚不能作为完整高精度实景还原的最终验收版本。请勿用于户外导航或通行决策。
