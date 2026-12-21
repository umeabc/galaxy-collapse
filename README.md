# galaxy-collapse

B 站 → GameKee 的发布与编辑工作台。订阅 B 站账号，抓取动态或专栏并转换为 GameKee 文章；经过审核与队列后发布，也可以直接编辑已发布的帖子和碧蓝档案图鉴。

全程本地运行，SQLite 保存数据，WebUI 无需构建。技术架构、接口、图鉴字段映射和运维细节见 [brief.md](brief.md)，公告与编辑器专项说明见 [docs/](docs/)。

## 功能

- **订阅与手工加入**：按账号订阅 B 站动态或专栏，只抓取订阅时刻之后的内容；也支持粘贴单篇链接或 Markdown。
- **审核与发布**：关键字、可选的 AI 审核、草稿编辑、发布队列、日限/间隔/时间窗口；发布记录可回查。
- **三服公告**：自动抓取碧蓝档案日服、国际服、国服公告，按设置自动审核/发布。
- **帖子编辑器**：粘贴 GameKee 帖子链接，直接在原帖版式中改字、换图、调宽和调整对齐，原位保存。
- **图鉴编辑器**：按碧蓝档案角色展示页所见即所得编辑，支持角色技能、学生档案、语音台词、影画鉴赏、养成模拟、角色评测六个区域。
- **图片直传**：选择图片后立即上传 GameKee，返回可复制的 HTTPS 地址；文章仍需主动确认保存。
- 浅色 / 深色主题，桌面与移动端可用。

## 快速开始

要求 Node.js >= 20。

```bash
git clone https://github.com/umeabc/galaxy-collapse.git
cd galaxy-collapse
npm install
cp .env.example .env
npm start
```

打开 <http://127.0.0.1:3100>。首次启动可以只用 `127.0.0.1` 和默认 SQLite 路径，不配置账号也能浏览界面。

常用环境变量：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `3100` | 服务端口 |
| `HOST` | `127.0.0.1` | 监听地址；放到反向代理后面时才考虑改为 `0.0.0.0` |
| `DB_PATH` | `./data/galaxy.sqlite` | SQLite 数据文件 |
| `DATA_DIR` | `./data` | 数据目录 |
| `GAMEKEE_GAME_ID` / `GAMEKEE_GAME_ALIAS` | `829` / `ba` | GameKee 游戏参数 |
| `ALLOWED_ORIGINS` | 空 | 额外允许的访问来源，多个用英文逗号分隔；反代改写 Host 时配置 |

其余配置见 [.env.example](.env.example)。环境变量只提供启动默认值，WebUI「设置」保存在数据库中的配置优先。

### 首次配置

1. 打开「设置 → GameKee」，粘贴登录 Cookie。至少需要 `userToken` 和 `userUid`；如含 `obs_client_params` 会优先使用其中的临时凭证。只在要上传图片或保存在线编辑时使用，且账号需要对应站点的写权限。
2. 在「设置 → 订阅账号」添加 B 站 UID，选择动态或专栏。匿名也可抓公开内容，配置 B 站 Cookie 更稳定。
3. 需要自动审核时，在设置中启用 AI 审核并填写兼容 `/chat/completions` 的服务。
4. 国际服公告通常需要公告代理；按「设置 → 公告」配置。

不要提交 Cookie、`.env` 或 `data/`。界面和日志不会回显完整密钥，但浏览器中的本机暂存和导出的 Cookie 文件仍应妥善保管。

## 如何使用

### 发布一篇内容

1. 在「手工加入」粘贴 B 站专栏/opus 链接，或直接填写 Markdown；也可以在订阅后点「立即同步」批量获取新内容。
2. 在「草稿」查看或修改正文。保存草稿会重新触发审核；审核通过后可「入队」等待自动发布，或「立即发布」。
3. 在「队列」查看配额、发布时间窗口和结果，失败项可重试或取消。
4. 发布记录中会保存 GameKee 文章 ID。需要修改时，用「编辑原帖」进入原位编辑器；「覆盖更新」会用旧草稿全文替换线上文章。

「公告」页可查看三个区服的同步状态、最近草稿和立即同步按钮，并可开启自动抓取。只有开启自动发布后审核通过的公告才会自动入队。

### 在线编辑 GameKee 帖子

1. 打开「帖子编辑器」，粘贴 GameKee 当前站点的文章链接或数字 ID，点「读取」。公开读取不消耗登录 Cookie。
2. 点文字、标题或图片直接编辑；工具栏可插入/替换图片、调整宽度、对齐、增删或移动段落。表格和折叠块中也可以编辑图文，未支持的复杂节点会保留为只读。
3. 图片一经选择就上传到 GameKee，可在图片预览中复制地址。取消编辑不会删除已上传文件。
4. 点「核对并保存」检查变更，确认目标 ID 后才会提交。保存前会重新读取远端并核对版本，发现冲突会阻止覆盖；回读未确认时不要重复提交。
5. `Ctrl+S` 只暂存在当前浏览器，不会提交线上。共享电脑请不要依赖它保存私密内容。

### 在线编辑图鉴

1. 打开「图鉴编辑器」，粘贴碧蓝档案图鉴链接或 ID。测试使用 `743689`，正式示例 `680448`。
2. 按展示页六个区域浏览：角色技能、学生档案、语音台词、影画鉴赏、养成模拟、角色评测。可以直接点击文字和图片修改；技能页可切换等级。
3. 顶部搜索支持首列名称、内容和绑定编号，例如 `普通技能 LV5`。它会定位到对应的技能等级和字段，而不是依赖固定行号。
4. 点「只看成品」核对实际排版；点「还原此项」撤回选中字段。图片可从本行备用素材选择、上传新图或填写 GameKee CDN 地址。
5. 同样使用「核对并保存」。确认页会按「首列 / 分区 / 等级」列出原值和新值；版本或绑定变化时不会强制覆盖。

图鉴编辑以原站灰色第一列为锚点，不修改首列、模板公共字段、受限素材、Live2D 或皮肤结构。改动只提交选中的单元格，不会把整份图鉴当作表格写回。具体对应关系与支持范围见 [brief.md](brief.md)。

### 与草稿的关系

原位编辑不创建新帖，也不经过审核队列，更不会回写旧草稿。之后如果对同一篇文章点击「覆盖更新」，旧草稿会覆盖整篇线上正文，包括原位编辑的内容。进行大量改动前建议先「暂存本机」。

## 部署

推荐使用 Node.js 20、独立非 root 用户、systemd，以及带 HTTPS 的反向代理。`better-sqlite3` 含原生模块，首次安装需要能获取对应 Node 版本的预编译包或本机构建工具。

```bash
# 1. 放置代码与持久目录
sudo useradd --system --home /opt/galaxy-collapse --shell /usr/sbin/nologin galaxy
sudo mkdir -p /opt/galaxy-collapse/{app,data,backups}
sudo chown -R galaxy:galaxy /opt/galaxy-collapse
sudo -u galaxy git clone https://github.com/umeabc/galaxy-collapse.git /opt/galaxy-collapse/app
cd /opt/galaxy-collapse/app
sudo -u galaxy cp .env.example .env
# 编辑 .env，至少按部署方式设置 HOST、PORT、DB_PATH；不要把 .env 提交到仓库

# 2. 安装生产依赖
sudo -u galaxy npm ci --omit=dev
```

`/etc/systemd/system/galaxy-collapse.service` 示例：

```ini
[Unit]
Description=galaxy-collapse
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=galaxy
Group=galaxy
WorkingDirectory=/opt/galaxy-collapse/app
EnvironmentFile=/opt/galaxy-collapse/app/.env
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now galaxy-collapse
curl -fsS http://127.0.0.1:3100/api/health
```

如果通过反向代理访问，让应用监听仅本机或内网，再由 Nginx/Caddy 提供 HTTPS。这个工作台拥有写文章和上传图片的权限，**不要直接暴露到公网或不可信网络**；反向代理应限制来源，并保留同源校验和足够的上传大小限制（单图上限 30 MiB）。

反向代理必须保留原始 Host（包括非默认端口），Nginx 示例：

```nginx
proxy_set_header Host $http_host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
```

如果反代无法修改 Host（例如改成不带端口的域名），请在 `.env` 中设置完整访问来源，例如 `ALLOWED_ORIGINS=https://example.com:4007`，多个来源用逗号分隔并重启服务。否则浏览器会因 `Origin` 与后端 `Host` 不一致而收到 `403 FORBIDDEN_ORIGIN`：静态首页能显示，但 `/app.js` 被拒绝，整个界面无法操作。URL 内嵌 Basic Auth 密码时，`#`、`@`、`*` 等字符需要 URL 编码，或直接在浏览器登录框输入。

### 更新与回滚

更新前备份数据库和上一版代码，然后在独立目录安装依赖并运行 `npm test`，确认无误再替换代码并重启：

```bash
cd /opt/galaxy-collapse/app
sudo -u galaxy npm test
sudo systemctl restart galaxy-collapse
curl -fsS http://127.0.0.1:3100/api/health
```

数据库位于 `DB_PATH`（默认 `data/galaxy.sqlite`），升级前请停止服务或使用 SQLite 在线备份。回滚时恢复上一版代码和备份数据库，再重启服务。不要删除 `data/` 或覆盖生产 `.env`。

## 测试与资料

```bash
npm test
```

测试覆盖抓取、转换、审核、队列、发布、图片上传、帖子节点编辑、图鉴首列定位、版本冲突和 API 安全限制；默认使用本地数据与 mock，不会修改线上文章。

- [brief.md](brief.md)：架构、接口、字段映射、安全边界、测试与运维记录
- [docs/gamekee-editor.md](docs/gamekee-editor.md)：GameKee 编辑器接口与富文本节点
- [docs/announcements.md](docs/announcements.md)：公告源与自动发布
- [docs/bilibili.md](docs/bilibili.md)：B 站接口与抓取细节

仅发布获得授权或允许转载的内容，并自行确认目标站点规则。
