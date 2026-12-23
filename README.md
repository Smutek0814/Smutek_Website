# Smutek_Website

把文章、随笔和作品做成自己的博客。Smutek_Website 面向独立写作者和项目维护者，支持 Markdown 写作、可视化页面编辑，以及自托管发布和回滚。

[本地启动](#本地启动) · [第一次定制](#第一次定制) · [部署与备份](docs/DEPLOYMENT.md) · [问题反馈](https://github.com/Smutek0814/Smutek_Website/issues)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png">
  <img src="docs/screenshots/home-light.png" alt="博客首页展示站点介绍、文章和项目入口，顶部提供页面导航、搜索与主题切换">
</picture>

首页截图使用演示内容。克隆仓库后可以从空站开始写作。

## 选择使用方式

- **只发布静态博客**。适合在源码中维护内容。用 `npm run build` 生成 `dist/`，交给静态托管服务。登录、后台编辑、评论和访问统计需要后台服务。
- **部署完整博客**。运行 Node.js 后台，使用浏览器写作、审批友链、管理评论和发布版本。上线时参照[部署指南](docs/DEPLOYMENT.md)配置 HTTPS 和反向代理。

## 本地启动

准备 Git、Node.js 22.12.0 或更新版本及 npm。以下命令使用 Windows PowerShell。

1. 克隆仓库，在仓库根目录安装依赖。

   ```powershell
   git clone https://github.com/Smutek0814/Smutek_Website.git
   Set-Location Smutek_Website
   npm.cmd ci
   ```

2. 只预览页面时，在仓库根目录运行 `npm.cmd run dev`，打开[博客首页](http://localhost:4321/)。如果终端提示端口已占用，请使用终端打印的地址。
3. 需要后台时，按[初始配置](docs/CONFIGURATION.md#初始配置)从 `.env.example` 创建本地配置，设置管理员登录名、密码哈希和会话密钥。本地 HTTP 的 `COOKIE_SECURE` 设为 `false`，线上 HTTPS 设为 `true`。
4. 保持预览运行，从仓库根目录另开一个终端运行 `npm.cmd run admin`。打开[管理后台](http://localhost:4000/admin)，用刚设置的管理员账号登录。此工作区的 `admin` 命令会先构建编辑界面，再启动后台。

## 第一次定制

1. 回到博客首页，找到站点介绍。登录后台后打开[可视化工作区](http://localhost:4000/admin/edit/)，在预览中点选首页文案。
2. 修改首页介绍并保存。刷新开发预览，确认新文案出现在首页。通过源码维护时，可直接在 `data/profile.json` 修改首页内容。
3. 写第一篇文章时，进入后台「文章 → 新建文章」，填写标题、路径和 Markdown 正文，关闭草稿后保存。打开开发预览中的文章，核对标题与正文。

## 发布与维护

- **发布**。在后台「构建发布」执行构建，然后打开「查看发布结果」。保存只更新待发布内容。`npm run build` 只生成 `dist/`。完整部署通过发布流程切换 `current`。
- **回滚**。后台可切换到已发布的页面和媒体快照。恢复源文件或评论库时，使用[部署与备份指南](docs/DEPLOYMENT.md)中的恢复流程。
- **整理内容**。文章支持分类、标签、归档、搜索和 RSS。后台可以维护项目、链接、公告和歌单，误删的文章及随笔可从回收站恢复。
- **管理互动**。评论、点赞与审核实时生效，配置见[评论系统](docs/COMMENTS.md)。同一数据目录由一个后台进程负责写入。

## 数据与联网

文章、页面设置和上传资源分别存放在 `src/content/`、`data/` 和 `public/`。公开仓库前，检查这些受 Git 跟踪的目录，把自定义配置、个人媒体和评论库备份到私有位置。

访问统计使用 IP 哈希区分访客。归属地缓存未命中时，后台可能向太平洋电脑网、ip-api.com 或 ipapi.co 发送公网 IP，其中一个备用接口使用 HTTP。部署时可通过服务器出站策略限制这些域名。

- 配置 GitHub 项目同步后，构建会获取公开仓库信息。手动使用 AI 分析时会向 DeepSeek 发送公开资料和 README。留空 `githubUser` 可手动维护项目，AI 密钥可在后台清除。
- 浏览器会加载配置中的外链图片和图标，在线曲源会调用解析服务。可改用本地媒体。
- 评论通知开启后通过 SMTP 或 Server 酱发送，可在后台关闭。配置远端备份后，发布成功时可自动推送到指定私有仓库，可用 `BACKUP_ENABLED` 关闭并重启后台。

## 开发与许可

[配置指南](docs/CONFIGURATION.md) · [开发与测试](docs/DEVELOPMENT.md) · [API](docs/API.md) · [文档索引](docs/README.md) · [更新日志](CHANGELOG.md)

开发验证入口为 `npm run verify`。反馈问题时请附运行环境、复现步骤和脱敏后的错误信息。

代码采用 [MIT 许可证](LICENSE)。字体、图标和其他资源的授权见[第三方声明](THIRD_PARTY_NOTICES.md)。界面与交互参考了 [spring_blogs](https://github.com/RRTiamo/spring_blogs) 和 [scaffold-master](https://github.com/wbr664393425-lgtm/scaffold-master)。
