<div align="center">

# Smutek_Website

支持 Markdown 写作、页面可视化编辑和版本回滚的自托管个人博客。

[![Node.js 至少 22.12.0](https://img.shields.io/badge/Node.js-%E2%89%A5_22.12.0-A65F40?style=flat-square)](package.json)
[![Astro 7](https://img.shields.io/badge/Astro-7-A65F40?style=flat-square)](package.json)
[![MIT 许可证](https://img.shields.io/badge/License-MIT-A65F40?style=flat-square)](LICENSE)

[快速开始](#快速开始) · [界面预览](#界面预览) · [部署与备份](docs/DEPLOYMENT.md) · [文档索引](docs/README.md) · [更新日志](CHANGELOG.md) · [问题反馈](https://github.com/Smutek0814/Smutek_Website/issues)

适合一个人维护博客、随笔和项目集。文章保存在 Markdown 文件中，读者可以直接打开静态页面。<br>
后台编辑、评论和访问统计需要持续运行 Node.js 服务。

</div>

## 快速开始

准备 Git、Node.js 和 npm。以下命令适用于 Windows PowerShell，其他平台可按[配置指南](docs/CONFIGURATION.md)创建本地配置。

1. **获取源码并安装依赖**
   ```powershell
   git clone https://github.com/Smutek0814/Smutek_Website.git
   Set-Location Smutek_Website
   npm.cmd ci
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   ```

2. **配置管理员账号**<br>
   按[初始配置](docs/CONFIGURATION.md#初始配置)生成密码哈希和随机会话密钥，填写 `.env` 中的管理员登录名、密码哈希、会话密钥和站点地址。本地 HTTP 和线上 HTTPS 使用不同的 Cookie 设置。

3. **启动后台和前台**<br>
   在项目根目录打开两个终端，分别运行下列命令。首次启动时文章和随笔列表为空。

   | 终端 | 命令 | 默认地址 |
   | --- | --- | --- |
   | 后台与 API | `npm.cmd run admin` | [管理后台](http://localhost:4000/admin) |
   | 前台开发预览 | `npm.cmd run dev` | [博客首页](http://localhost:4321/) |

4. **发布第一篇文章**<br>
   登录后台，新建文章，填写标题、路径和正文，取消草稿状态后保存。在开发预览中检查排版，再到后台的**发布**页面执行**构建发布**。对外提供服务前，请按[部署指南](docs/DEPLOYMENT.md)配置域名、HTTPS 和反向代理。

## 界面预览

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png">
  <img src="docs/screenshots/home-light.png" alt="博客首页，顶部是七个页面入口和搜索、主题按钮，下方显示站点介绍、文章与项目入口及波浪背景" width="100%">
</picture>

截图使用隔离环境中的演示数据，随阅读环境切换明暗主题。仓库提供空站配置，便于从自己的内容开始。

## 功能

| 想做什么 | 操作与结果 |
| --- | --- |
| 写文章和随笔 | 在后台导入或编辑 Markdown，预览排版，设置草稿、分类和标签。误删后可从回收站恢复。 |
| 修改页面 | 登录后打开[可视化编辑](http://localhost:4321/?edit=1)，直接点选文案、图片或区块，调整首页、关于页和页脚。 |
| 整理作品与链接 | 维护项目详情、技术栈和外链，选择首页精选项目，审核访客提交的友链。 |
| 查找与订阅 | 读者可以按归档、分类和标签浏览文章，使用站内搜索或订阅 RSS。 |
| 管理互动 | 在后台回复、隐藏或删除评论，按需开启通知。详见[评论系统](docs/COMMENTS.md)。 |
| 管理发布 | 为版本命名，查看构建日志，回滚已发布页面和媒体，按需配置私人仓库备份。 |

## 隐私与联网

> [!IMPORTANT]
> 公开仓库前，请检查 `.env`、`data/`、`src/content/` 和 `public/`。部分页面配置受 Git 跟踪，请将自定义配置、个人媒体和评论库备份到私有位置。

访问统计用 IP 哈希区分访客。查询归属地时，后台可能将公网 IP 发送给第三方，其中一个备用接口使用 HTTP。部署前请根据站点的隐私要求决定是否保留该查询。

| 场景 | 联网行为 | 如何停用或减少外发 |
| --- | --- | --- |
| 归属地统计 | 缓存未命中时可能依次查询太平洋电脑网、ip-api.com 和 ipapi.co | 当前没有独立开关，可在服务器限制这些域名的出站请求。 |
| 项目同步与 AI 帮写 | 从 GitHub 获取公开仓库信息，手动分析时将公开资料和 README 发送给 DeepSeek | 留空 `githubUser`，手动维护项目，在后台清除 AI 密钥。 |
| 音乐与外部资源 | 在线曲源会请求解析服务，外链图片和网站图标由浏览器加载 | 使用本地音频、图片和图标，清空外部歌单配置。 |
| 评论通知 | 启用后通过 SMTP 或 Server 酱发送通知 | 在后台关闭站长通知和回复通知。 |
| 远程备份 | 配置远端后，默认在发布成功时向指定的私人 Git 仓库推送备份 | 通过 `BACKUP_ENABLED` 关闭自动备份并重启后台。 |

## 常见问题

**为什么保存后，访客看到的仍是旧页面？**<br>
保存只更新源文件。执行构建发布后，公开页面才切换版本。评论、点赞和审核结果实时生效。

**只部署静态文件可以吗？**<br>
可以浏览页面和文章。登录、保存、评论和统计依赖 Express 服务。`npm run build` 只生成 `dist/`，不会切换正在提供服务的 `current`。

**回滚能找回编辑前的源文件吗？**<br>
回滚只切换已发布的页面、数据快照和媒体。恢复源文件或评论库需要[使用备份](docs/DEPLOYMENT.md)。Windows 切换目录链接时可能短暂中断访问。

**可以同时运行多个后台进程吗？**<br>
文件写入队列仅在单个 Node.js 进程内生效，请勿让多个后台进程共用同一数据目录。

## 参与开发

修改前请阅读[开发与测试](docs/DEVELOPMENT.md)和 [API 参考](docs/API.md)，提交前运行 `npm run verify`。报告问题时请附上复现步骤、运行环境和脱敏后的错误信息。

## 致谢与许可

本项目采用 [MIT 许可证](LICENSE)。界面与交互参考了 [spring_blogs](https://github.com/RRTiamo/spring_blogs) 和 [scaffold-master](https://github.com/wbr664393425-lgtm/scaffold-master)。字体、图标和第三方组件适用各自的许可，分发时请保留[第三方声明](THIRD_PARTY_NOTICES.md)及随附的许可证。
