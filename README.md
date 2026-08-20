# HTML 分享工具 (html-share)

在家庭局域网 Windows 机器上运行，浏览选择本地 HTML 文件 → 一键生成分享链接 → 借助已部署的 **Cloudflared 命名隧道** 让外网（含手机流量、微信）也能打开。可随时停止分享。

## 特性

- 📁 浏览本机磁盘，选择任意 `.html/.htm` 文件
- 🚀 一键生成外网分享链接（`https://<你的域名>/s/<id>/`）
- 🔒 每个分享可单独设置**访问密码**
- ⏰ 每个分享可设置**有效期**，到期自动失效
- 📱 一键生成**二维码**，扫码打开（微信被拦时的备用方式）
- 🗂 分享**整个所在文件夹**为根目录，HTML 引用的相对 CSS/JS/图片都能正常加载
- 💾 分享列表持久化，重启进程后仍在

## 安全架构（重要）

应用在同一进程里起**两个独立监听端口**：

| 端口 | 绑定 | 用途 | 是否被隧道指向 |
|---|---|---|---|
| **管理端** `8787` | `0.0.0.0`（局域网） | 文件浏览 + 分享管理 UI | ❌ **绝不要** |
| **公共端** `8788` | `127.0.0.1` | 只服务 `/s/:id/` 分享内容 | ✅ 隧道只指向它 |

> 隧道会把整个子域映射到某个本地端口，所以**文件浏览界面绝不能被隧道暴露**。请只把隧道指向公共端口 `8788`。

## 快速开始

### 1. 安装依赖

```bash
cd D:\Tool\html-share
npm install
```

### 2. 启动应用

```bash
npm start
# 或 node server.js
```

启动后会打印管理界面地址：

```
本机:    http://localhost:8787
局域网:  http://192.168.x.x:8787
公共分享服务：http://127.0.0.1:8788  (供 cloudflared 指向)
```

浏览器打开 `http://localhost:8787` 即可使用。首次会自动弹出「设置」，填入你的对外域名。

### 3. 配置 Cloudflared（一次性，手动）

本应用**不会改动**你的 cloudflared 配置，需你手动完成一次：

**① 编辑 `C:\Users\Kelvinlin\.cloudflared\config.yml`**，在 `ingress` 列表里、`http_status:404` **之前**加一条：

```yaml
ingress:
  # ...你原有的规则保持不动...
  - hostname: share.goodinsight.online
    service: http://127.0.0.1:8788        # 指向公共端口
  - service: http_status:404              # 这条 404 必须在最后
```

**② 建立 DNS 路由**（把子域解析到隧道）：

```bash
cloudflared tunnel route dns 5ccb0a33-1a7b-46cf-b7cc-e553056e3819 share.goodinsight.online
```

**③ 重启隧道**让配置生效（按你现有的运行方式，例如 Windows 服务）：

```bash
# 若作为服务运行：
net stop cloudflared && net start cloudflared
# 若手动运行：结束原进程后重新执行 cloudflared tunnel run
```

**④ 在应用「设置」里**把「对外域名」填为 `share.goodinsight.online`。

### 4. 分享一个 HTML

1. 左侧浏览到 HTML 文件所在目录，点击选中该 `.html` 文件
2. 右侧可选填标题、访问密码、有效期
3. 点「生成分享链接」
4. 在「当前分享」里复制链接 / 生成二维码 / 打开 / 停止分享

对外访问地址形如：`https://share.goodinsight.online/s/Xk9aQ2m7Lp0/`

## 分享链接 id 生成规则

`<id>` 由后端用 `crypto.randomBytes(8)` 生成、编码为 url-safe 的 base64url（约 11 位），随机不可预测，与文件名/路径无关。删除某个分享不影响其它分享；同一文件可多次分享得到不同链接。

## 目录结构

```
html-share/
├─ server.js            # 入口：启动管理端 + 公共端两个监听
├─ package.json
├─ src/
│  ├─ store.js          # config.json / shares.json 持久化
│  ├─ fsbrowse.js       # 文件系统浏览 + 路径安全（防目录穿越）
│  ├─ ids.js            # 分享 id 生成
│  ├─ auth.js           # 密码哈希(scrypt) + 会话令牌(HMAC)
│  ├─ admin.js          # 管理端 Express（UI + /api/*）
│  └─ public.js         # 公共端 Express（/s/:id/* + 密码网关）
├─ ui/                  # 管理端原生前端
│  ├─ index.html
│  ├─ app.js
│  └─ style.css
└─ data/                # 运行时生成
   ├─ config.json       # 域名 / 端口
   └─ shares.json       # 分享记录
```

## 开机自启（可选）

若希望常驻，可用 **Windows 任务计划程序** 新建一个「登录时运行」的任务，程序填 `node`，参数填 `D:\Tool\html-share\server.js`，起始位置填 `D:\Tool\html-share`。或使用 [nssm](https://nssm.cc/) 注册为 Windows 服务。

## 常见问题

- **微信打不开？** 若提示「平台可能被恶意利用」，那是共享域名被连坐；你用的是自有域名 `goodinsight.online`，正常不会遇到。万一被拦，可用右上角「…→ 在浏览器打开」，或用二维码。
- **改了端口不生效？** 端口修改需**重启应用**；改了公共端口还要同步改 `config.yml` 里 `service:` 的端口并重启隧道。
- **相对资源加载不出来？** 确认资源与 HTML 在同一目录或其子目录下（分享以 HTML 所在文件夹为根）。

## 安全提示

- 管理界面无登录，仅限局域网使用；请勿把管理端口 `8787` 暴露到公网。
- 分享的是本机真实文件，注意别把含敏感信息的目录分享出去（分享根 = HTML 所在文件夹）。
