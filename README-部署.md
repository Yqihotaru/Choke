# Choke! 干净部署包

这个包里带一份**干净演示库**，只有：

- 完整数据库结构（23 个迁移）
- **194,819 张卡池数据**
- 迁移记录（`schema_migrations`）
- **没有任何用户账号、邮箱、osu! 绑定、卡组、市场挂单或邮件**

朋友第一次启动后，用「游客试玩」或邮箱注册即可。

## 运行环境

- Node.js **22.12+**
- pnpm **9+**
- PostgreSQL **16**

Windows 如果使用便携版 PostgreSQL，放在 `E:\pgsql`，数据目录 `E:\pgdata`，端口 `55432`，可以直接用仓库里的 `scripts\postgres.ps1 start|status|stop`。

## 一键部署

解压后，在包根目录打开 PowerShell：

```powershell
.\deploy.ps1 -DatabaseUrl "postgres://postgres:你的密码@127.0.0.1:5432/choke" -Force -Run
```

如果你的 PostgreSQL 是本地便携版（无密码、端口 55432）：

```powershell
.\deploy.ps1 -DatabaseUrl "postgres://postgres@127.0.0.1:55432/choke" -PgBin "E:\pgsql\bin" -Force -Run
```

脚本会：

1. 创建/清空目标数据库（`-Force` 表示允许清空）
2. 恢复 `data\choke-demo.dump`
3. 生成 `.env`（如果不存在），写入 `DATABASE_URL`，并生成随机 `SESSION_SECRET`
4. 执行 `pnpm install --frozen-lockfile`
5. `-Run` 时调用 `start-choke.bat`，启动 API 和前端并打开浏览器

之后日常启动只要：

```powershell
.\start-choke.bat
```

或分别开两个窗口：

```powershell
pnpm dev:api
pnpm dev
```

访问：

- 前端：http://localhost:5207
- API：http://localhost:3100/health

## 关于 osu! 登录

包里的 `.env` 默认保留 `OSU_CLIENT_ID` / `OSU_CLIENT_SECRET` 占位符。

- **游客试玩 / 邮箱注册**不需要 osu! OAuth，可以直接进游戏。
- 市场、本体卡、部分账号功能需要绑定 osu!，这时要在 `.env` 填自己的 osu! OAuth 应用，并把回调地址设成 `http://localhost:3100/auth/osu/callback`。
- `SESSION_SECRET` 已自动生成，不要随便改；改了会让现有登录失效。

## 卡池 dump 的两种用法

`data\choke-demo.dump` 是完整演示库（结构 + 卡池 + 迁移记录），推荐直接用。

`data\choke-cards.dump` 只有 `cards` 表的数据，适合恢复到你已有的数据库：

```powershell
# 目标库必须已经有表结构（先启动一次 API，让 migrations 跑完）
pg_restore -h 127.0.0.1 -p 5432 -U postgres -d choke `
  --data-only -t cards data\choke-cards.dump
```

## 手动恢复（不用脚本）

```powershell
createdb -h 127.0.0.1 -p 5432 -U postgres choke
pg_restore -h 127.0.0.1 -p 5432 -U postgres -d choke `
  --no-owner --no-privileges --clean --if-exists data\choke-demo.dump
```

然后复制 `.env.example` 为 `.env`，填 `DATABASE_URL`，再 `pnpm install` 和 `pnpm dev:api`。

## 常见问题

- **找不到 psql / pg_restore**：安装 PostgreSQL 16，或加 `-PgBin "C:\Program Files\PostgreSQL\16\bin"`。
- **连不上数据库**：确认 PostgreSQL 服务在跑、端口正确、用户名密码正确；便携版脚本是 `E:\pgsql` + 端口 `55432`。
- **`pg_restore` 版本不匹配**：用 PostgreSQL 16 自带的 `pg_restore`。
- **端口被占用**：API 默认 3100，前端默认 5207；先关掉占用进程，或改 `.env` 里的地址。
- **卡池是空的**：说明恢复的不是 `choke-demo.dump`，或者只恢复了结构；重新恢复完整 dump。

## 上线时的服务器日志

API 把日志写到标准输出，一行一个 JSON，**每个请求只写一行**：

```json
{"level":30,"time":1796475724222,"reqId":"req-1","method":"GET","url":"/users/u1/quests","userId":"u1","ip":"1.2.3.4","status":200,"ms":9.9,"msg":"request"}
```

- `level`：30 是正常（2xx、3xx），40 是 4xx（未登录、参数错、越权），50 是 5xx（同时会有一条带堆栈的 `unhandled server error`）。
- `userId`：从登录 cookie 里读出来的，没登录的请求没有这个字段。查某个玩家的问题直接按它过滤。
- `ip`：放在 Nginx / Cloudflare 后面时必须设 `TRUST_PROXY=1`（或代理的 IP 列表），否则这里记的全是代理地址，登录限流也会退化成所有人共用一个桶。
- 客户端中途断开的请求会记一行 `request aborted`。

按玩家或按状态码过滤（装了 `jq` 的话）：

```bash
grep '"userId":"某个用户id"' api.log | jq -c '[.time,.method,.url,.status,.ms]'
jq -c 'select(.level >= 40)' api.log
```

### 一定要配日志轮转

日志不轮转的话，磁盘迟早被写满，API 和数据库会一起挂。下面是两种常见做法，**二选一**。这些配置我没有在 Linux 服务器上实际跑过，第一次配完请手动执行一次 `logrotate -d` 或 `journalctl --disk-usage` 确认生效。

**做法 A：systemd 托管 + journald（最省事）**

服务单元里不用管日志，journald 会接管标准输出。限制它的体积和保留天数，编辑 `/etc/systemd/journald.conf`：

```ini
[Journal]
SystemMaxUse=500M
MaxRetentionSec=14day
Compress=yes
```

然后 `systemctl restart systemd-journald`。查看：`journalctl -u choke-api --since today -o cat`（`-o cat` 只输出原始 JSON）。

**做法 B：写文件 + logrotate**

服务单元里把输出追加到文件：

```ini
[Service]
StandardOutput=append:/var/log/choke/api.log
StandardError=append:/var/log/choke/api.log
```

新建 `/etc/logrotate.d/choke`：

```
/var/log/choke/api.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
```

- `rotate 14` + `compress`：保留 14 天，旧的压成 `.gz`。重复很多的 JSON 日志压缩比很高，但具体多大取决于你的流量，上线后看 `ls -lh /var/log/choke/` 再调天数。
- `copytruncate`：先复制再清空，不用重启 API。代价是复制和清空之间的极少数几行可能丢，对访问日志可以接受。
- 如果用 pm2：`pm2 install pm2-logrotate`，再 `pm2 set pm2-logrotate:max_size 50M`、`pm2 set pm2-logrotate:retain 14`、`pm2 set pm2-logrotate:compress true`。

Windows 没有自带的日志轮转。本地试玩不用管；如果要长期在 Windows 上跑，把输出重定向到文件，再用计划任务每天归档并删除旧文件。

## 版权提醒

`public\battle-bg\` 里有几张从本机 osu! 谱面背景截取的**临时占位图**，只适合本地试玩，不要公开分发或用于正式发布。上线前替换成有授权的素材。
