# 数据来源

> 每个来源记下：用途、地址、许可、从本机是否可用、下载日期、文件大小。
> 界面里必须出现的署名见文末。

| 来源 | 用途 | 地址 | 许可 | 本机可用 | 下载日期 | 大小 | 备注 |
|---|---|---|---|---|---|---|---|
| OpenStreetMap（Geofabrik 浙江提取包） | 杭州：建筑轮廓、道路、铁路、水面、土地利用、地名 | https://download.geofabrik.de/asia/china/zhejiang/zhejiang-latest.osm.pbf | ODbL，© OpenStreetMap 贡献者 | 可达，约 300 KB/s | 2026-11-22 | 91.5 MB | 提取后 45,338 个建筑轮廓（含 3 公里边距） |
| OpenStreetMap（Geofabrik 上海提取包） | 上海：同上 | https://download.geofabrik.de/asia/china/shanghai/shanghai-latest.osm.pbf | ODbL，© OpenStreetMap 贡献者 | 可达 | 2026-11-23 | 25.0 MB | 上海的 OSM 比浙江的少得多 |
| OpenStreetMap（Geofabrik 关东提取包） | 东京：建筑轮廓、道路、铁路、水面、土地利用、地名 | https://download.geofabrik.de/asia/japan/kanto/kanto-latest.osm.pbf | ODbL，© OpenStreetMap 贡献者 | 可达 | 2026-12-01 | 526.7 MB | 一都六县在一个包里；东京的 OSM 建筑与街具（信号灯、横道）标注密度四城最高 |
| OpenStreetMap（Geofabrik 纽约州+新泽西州提取包） | 纽约：同上；市界跨州，泽西城在新泽西州，两包拼用（sources.py 认一列地址） | https://download.geofabrik.de/north-america/us/new-york-latest.osm.pbf + …/new-jersey-latest.osm.pbf | ODbL，© OpenStreetMap 贡献者 | 可达 | 2026-12-01 | 499.5 + 166.1 MB | 纽约的 building:levels 与 height 标签不少，楼高另有 GloBFP 兜底 |
| 3D-GloBFP（亚洲） | 楼高；OSM 缺失处的建筑轮廓 | 按 1.25 度分块的瓦片，在 figshare 的十个部分里（全部链接在 Zenodo 记录 10.5281/zenodo.15487006 的 `data_links.txt`）；杭州用 2434 一块，上海用 2432、2433、2434、2435 四块 | CC BY 4.0 | 可达，约 180 KB/s–3 MB/s | 2026-11-22（2434）、2026-11-23（上海三块） | 211.4 / 218.0 / 70.6 / 68.2 MB | 每块解压后一个 shapefile。city.json 的 `files` 表给出每块的 ndownloader 地址，管线自己取（2026-11-23 实测脚本能下载到文件，不再只应答浏览器；拿不到时照旧提示手工放） | 2020 年数据；论文报告在中国的楼高误差约 13 m |
| CNBH-10m | 楼高（备用） | https://data.casearth.cn/dataset/68f3561c9418b437b22b4741 | 待核实 | 待验证 | | 待定 | 页面需要脚本渲染，获取条件未知 |
| Copernicus GLO-30 | 地形高程 | https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_{tile}_DEM/Copernicus_DSM_COG_10_{tile}_DEM.tif（`{tile}` 如 `N30_00_E120_00`） | Copernicus 许可，需署名 | 可达，约 350 KB/s | 2026-11-22（杭州）、2026-11-23（上海） | 每块约 48 MB | 3600×3600，浮点预测编码，读它需要 imagecodecs | 杭州一块（东经 120–121、北纬 30–31）；上海两块（N31、N30 各 E121，主城区跨北纬 31 度整线） |
| FABDEM V1-2 | 地形（裸地版，东京与纽约在用） | HuggingFace 镜像逐块直链：`https://huggingface.co/buckets/links-ads/fabdem/resolve/tiles/<区域桶>/<块名>_FABDEM_V1-2.tif`（块名如 `N40W074`；官方在 data.bris，DOI 10.5523/bris.s5hqmjcdj8yo2ibzi9b4ew3sn，一整包 296 GB） | CC BY 4.0（© University of Bristol） | 可达 | 2026-12-01 | 每块 10–33 MB | **GLO-30 在高楼城市是"含楼顶的表面模型"**（雷达量的是屋顶：曼哈顿 75–180 m 的"楼丘"、圣帕特里克脚下 +55 m）——FABDEM 是在 GLO-30 上用机器学习去掉林与楼的裸地版；city.json 的 `demUrl` 按瓦片名给地址，管线照常下载；纽约再配 `demFilter: 240`（240 米的形态学开运算，洗掉残留的楼包，台地的边缘不啃）。东京的 FABDEM 干净（山手台地 9–42 m 与真实一致），不用开
| Terrarium 高程瓦片 | 地形（备用） | https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png | 待核实 | 待验证 | | | 该处有 z12 至 z15 |
| ESA WorldCover 2021 | 土地覆盖（林地、耕地） | https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif（`{tile}` 如 `N30E120`） | CC BY 4.0 | 可达，约 330 KB/s | 2026-11-22 | 93.4 MB | **三度一块**（N30E120 = 北纬 30–33、东经 120–123）：杭州和上海用同一块 |
| Natural Earth 1:110m 陆地 | 首页地球的陆地骨架（点阵） | https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson | 公有领域 | 可达，约 1 MB | 2026-11-23 | 642 KB | 烘成 180 行陆地点阵（11,925 点，12.9 KB）进 `app/globe-land.json`，页面自己的文件，不进桶 |
| Overture Maps Foundation Places | 店铺与生活服务的补充（OSM 之外）：名称、类别、品牌、营业状态 | `s3://overturemaps-us-west-2/release/2026-11-18.0/theme=places/type=place/` | CDLA-Permissive-2.0 | 可达（duckdb + httpfs 直读） | 2026-11-30 | 每城 0.2–1 MB（按框裁出） | `pipeline/pixelcity/pois.py` 自己查；WGS-84（实测到最近道路中位 15 米，无 GCJ 偏移）；杭州 3,778、上海 19,936、成都 3,278、北京 11,961 条；东京、纽约首次跨出中国，bbox 下推不受国界影响 |
| Foursquare Open Source Places | 店铺补充（可选，更密） | https://huggingface.co/datasets/foursquare/fsq-os-places（Apache-2.0） | Apache-2.0 | 数据集要登录应答条款：`.env` 里放 `HF_TOKEN` 才抓 | 待定 | 全球 parquet 约 12 GB，按框裁出 | 同 `pois.py`；`python -m pixelcity.pois <城市> fetch` 自己试 |
| 高德/百度 POI | （未用）覆盖最全的商业 POI | 开放平台 API | 服务条款禁止缓存与再分发 | 配额不足：个人认证搜索 5,000 次/月，一座城要几万次查询 | — | — | 记下来是为说清为什么不用：免费配额做不到城市级，付费再说；`pois.py` 的门是开着的，配额够了就能接 |
| pixel-plays | 上色规则的移植来源 | https://github.com/amirmushichge/pixel-plays | 代码 MIT；音乐不在 MIT 内 | 已克隆到 `reference/pixel-plays` | 2026-11-22 | | 只读参照，不参与构建 |

## 放在哪、怎么来

原始数据按来源放在 `data/raw/` 下，多座城共用：

| 数据 | 放在 | 怎么来 |
|---|---|---|
| OpenStreetMap 提取包 | `data/raw/osm/<城市>-latest.osm.pbf` | 管线自己下载，地址写在各城的 `city.json` |
| 3D-GloBFP | `data/raw/buildings/<瓦片号>/` | `city.json` 里有 `files` 表的瓦片管线自己下载解压；没有的**手工**：下载压缩包，解压到这个目录（压缩包留着也行） |
| Copernicus GLO-30 | `data/raw/dem/<瓦片>.tif` | 管线自己下载 |
| ESA WorldCover | `data/raw/landcover/<瓦片>.tif` | 管线自己下载 |
| Natural Earth 陆地多边形 | `data/raw/globe/ne_110m_land.geojson` | `node tools/bake/globe-land.mjs` 自己下载（有缓存）并烘出 `app/globe-land.json` |

管线的第一步（`sources`）检查这些在不在，缺的下载，并在每个文件旁边留一份记录（`<文件>.json`：地址、取到的那天、字节数、SHA-256；一个瓦片的 shapefile 和它的同伴合用一份）。烘焙戳 `data/baked/<城市>/bake.json` 把这些记录带上，发布时写进清单。`-latest` 的提取包每天都会变，所以记录里的校验值是"这一次用的是哪一份"的唯一凭据。

## 必须的引用

- 地图数据 © OpenStreetMap 贡献者，依 Open Database License (ODbL) 提供：https://www.openstreetmap.org/copyright
- 3D-GloBFP：Che Y., Ban Y., 2024. 3D-GloBFP: the first global three-dimensional building footprint dataset. Earth System Science Data 16, 5357–5374. 依 CC BY 4.0 提供。
- 地形：Copernicus DEM，欧盟哥白尼计划。
- 首页地球的陆地骨架：Natural Earth（公有领域），naturalearthdata.com。已出现在首页读数栏。
- 风格参照：pixel-plays by AmirMushich（MIT），concept by abhi。
