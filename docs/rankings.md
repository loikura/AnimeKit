# Yorunote 番剧评分

AniList、IMDb、Bangumi 多来源评分，支持区分作品及单集、按时段查看、分页、缓存及榜单 PNG 导出。中文译名匹配使用 Bangumi 数据和 OpenCC，图片资源由本地后端代理。

## 使用

将 `public/` 与 `server/` 合到图文站核心，随核心安装 `bangumi-data`、`opencc-js` 和数据库迁移。评分界面由 `GET /api/anime-rankings` 对应的站点路由提供数据，源和时段由网页控制。`rankingImageBlob(entries, options)` 可在浏览器中独立生成 PNG。动态背景可装配像素街景模块。

实时数据需要相关服务可访问，SQLite 会保留已同步榜单。上游数据、节目海报、IMDb 下载文件及数据集条款由相应供应方维护。

## 许可

原创代码采用 [MIT](../LICENSE)，允许使用、修改和再分发。第三方依赖及另行下载的素材按各自许可使用。
