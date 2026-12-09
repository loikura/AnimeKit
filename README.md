# AnimeKit · 番剧制作与评分

番剧制作和评分共用一套数据接入与浏览器图片导出能力。

- [制作站](docs/studio.md)支持番剧分档、追番统计、自动评语、喜好表和 PNG 导出。
- [番剧评分](docs/rankings.md)支持 AniList、IMDb 与 Bangumi，包含中文片名匹配、SQLite 快照、分页和榜单图片导出。

## 使用

将本仓库克隆到 [YoruCore](https://github.com/loikura/YoruCore) 同级目录。在 YoruCore 运行 `node assemble.mjs` 安装各模块，再安装依赖并启动。SQLite 迁移随主站启动执行。

打开 `/studio` 使用制作站，打开 `/ratings` 查看番剧评分。评分同步需要访问上游服务，当上游暂不可达时网页可以继续读取已有快照。可选的 [像素街景](https://github.com/loikura/PixelStreet) 为评分页面提供背景动效。

## 许可

原创代码采用 [MIT](LICENSE)。数据、依赖及素材各自遵循其上游许可。
