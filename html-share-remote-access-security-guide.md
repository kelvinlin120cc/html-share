# html-share 远程访问安全配置指南

> 适用时间：2026-08-16 后
> 基于：html-share + cloudflared 命名隧道 + Cloudflare Zero Trust Access
> 目标：远程可访问 html-share 管理端，进行上传 + 生成分享；但 **无法浏览服务器磁盘**，且 **管理端需先通过邮箱 OTP 登录**

---

## 一、安全架构总览

```
┌─────────────────────────────────────────────────────────────────────┐
│ A. 远程用户 → share-admin.goodinsight.online （管理操作）             │
├─────────────────────────────────────────────────────────────────────┤
│  ① Cloudflare Access ──→ 邮箱 OTP 登录（第一层：身份验证）            │
│  ② cloudflared 隧道 ──→ 注入 cf-connecting-ip header                 │
│  ③ 127.0.0.1:8787 ──→ 检测到 header = 「远程模式」                    │
│                        ✅ 上传文件、生成/停止/收藏分享                  │
│                        ❌ 浏览服务器磁盘（/api/fs 返回 403）           │
│                        ❌ 选本地文件创建分享（/api/shares 返回 403）   │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│ B. 任何人 → share.goodinsight.online/s/<id>/ （访问分享内容）         │
├─────────────────────────────────────────────────────────────────────┤
│  ① cloudflared 隧道 ──→ **不经过 Access**（无需登录）                 │
│  ② 127.0.0.1:8788 ──→ 公共分享端口（只读分享内容）                    │
│                        （可选）分享级密码保护（第二层：访问控制）       │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│ C. 本机/局域网用户 → http://localhost:8787 （管理员操作）              │
├─────────────────────────────────────────────────────────────────────┤
│  ① 直连 127.0.0.1:8787 ──→ 无 cf-connecting-ip = 「本地模式」         │
│                        ✅ 浏览本机磁盘 + 选择 HTML + 创建分享           │
│                        ✅ 上传文件 + 创建分享                          │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 二、前置条件检查清单

| 项目 | 命令 / 操作 | 预期结果 | 是否已满足 |
|---|---|---|---|
| html-share 服务运行 | `python guard.py status --human` | 服务存活：是 + 守护进程运行中 | ⬜ 自行确认 |
| cloudflared 进程运行 | `Get-Process cloudflared` | 有进程 | ⬜ 自行确认 |
| 命名隧道存在 | `cloudflared tunnel list` | ID `5ccb0a33-1a7b-46cf-b7cc-e553056e3819` 在线 | ⬜ 自行确认 |
| cloudflared config.yml | 路径 `C:\Users\Kelvinlin\.cloudflared\config.yml` | 见第三节配置 | ⬜ 按第三节修改 |
| html-share 域名配置已设 | `http://localhost:8787/api/config` | `domain: share.goodinsight.online` | ⬜ 未设置会弹窗提示 |
| Cloudflare 账号 | 已登录 [one.dash.cloudflare.com](https://one.dash.cloudflare.com) | 能进入 Zero Trust | ⬜ 自行确认 |

---

## 三、cloudflared config.yml 配置（两个子域名分流）

文件路径：`C:\Users\Kelvinlin\.cloudflared\config.yml`

```yaml
tunnel: 5ccb0a33-1a7b-46cf-b7cc-e553056e3819
credentials-file: C:\Users\Kelvinlin\.cloudflared\5ccb0a33-1a7b-46cf-b7cc-e553056e3819.json

ingress:
  # ── 管理端（远程访问 + Access 保护）──
  - hostname: share-admin.goodinsight.online
    service: http://127.0.0.1:8787

  # ── 公共分享端口（任何人打开分享链接走这里）──
  - hostname: share.goodinsight.online
    service: http://127.0.0.1:8788

  # ── 其他已有服务 ──
  - hostname: fns.goodinsight.online
    service: http://127.0.0.1:9000
  - hostname: vr.goodinsight.online
    service: http://127.0.0.1:5899

  # 兜底：404
  - service: http_status:404
```

**修改后必须重启 cloudflared 才能加载**（用第六节脚本）。

---

## 四、DNS 路由添加（share-admin 子域名）

在 **管理员 PowerShell** 中执行：

```powershell
# 添加 share-admin.goodinsight.online 的 CNAME 解析 → 现有隧道
cloudflared tunnel route dns 5ccb0a33-1a7b-46cf-b7cc-e553056e3819 share-admin.goodinsight.online

# 验证已生效（应返回 CNAME → *.cfargotunnel.com）
nslookup share-admin.goodinsight.online
```

**注意：** 只需为 `share-admin` 添加一次，`share` 子域名之前已添加过。

---

## 五、Cloudflare Access 配置（保护管理端 share-admin）

> **这是最关键的一步——没有 Access，远程访问虽然仍会禁磁盘浏览，但任何人打开 share-admin 都能上传/删分享**。

### 5.1 创建 Self-hosted Application

1. 打开 [**https://one.dash.cloudflare.com**](https://one.dash.cloudflare.com)
2. 左侧菜单 → **Access → Applications** → **Add an application**
3. 选择 **Self-hosted**
4. **Configure app** 页面填写：

| 字段 | 值 | 说明 |
|---|---|---|
| Application name | `html-share 管理端` | 展示用名称 |
| Subdomain | `share-admin` | ⚠️ **必须精确填这个**，不能用 `*` |
| Domain | `goodinsight.online` | 从下拉列表选择 |
| Path | 留空 | 不需要子路径 |
| Application logo | 可选上传 | 不影响功能 |
| Session duration | `1 day` / `1 week` | 每次登录有效期，建议 1 day |

5. **Identity providers**：至少勾选 **One-time PIN**（邮箱验证码登录，最通用）
6. 点 **Next**

### 5.2 添加 Allow 策略（只允许你自己的邮箱进入）

点 **Add a policy**，填写：

| 字段 | 值 |
|---|---|
| Policy name | `Allow only me` |
| Action | `Allow` |

**Include 规则（必须有一条匹配）：**

| Selector | Compare type | Value |
|---|---|---|
| Emails | is | `<你的邮箱>@goodinsight.online`（或你常用的邮箱） |

- 可以加多条 Emails 规则，多个邮箱用 **Include → Or**
- ⚠️ **不要**把 Include 留空，不要把 Emails 的值设成 `*@*`，否则任何人都能进

点 **Next**

### 5.3 Setup 页

保持默认，直接点 **Add application** 完成。

### 5.4 验证 Access 立即生效

```powershell
try {
    $r = Invoke-WebRequest -Uri "https://share-admin.goodinsight.online/" -UseBasicParsing -TimeoutSec 15 -MaximumRedirection 0
    Write-Host "状态码: $($r.StatusCode)"
} catch {
    $code = $_.Exception.Response.StatusCode.value__
    $loc = $_.Exception.Response.Headers["Location"]
    Write-Host "状态码: $code"
    Write-Host "跳转: $loc"
    if ($code -eq 302 -and $loc -like "*cloudflareaccess.com*") {
        Write-Host "✅ Access 保护已生效（远程打开会跳登录页）"
    } else {
        Write-Host "❌ 异常：没跳登录页！检查配置"
    }
}
```

---

## 六、cloudflared 重启加载新配置

每次修改 `config.yml` 或新增 DNS 路由后，在 **管理员 PowerShell** 执行：

```powershell
& "D:\Tool\tunnel-ops\restart-cloudflared.ps1"
```

脚本自动完成：
1. 停止 cloudflared 计划任务
2. 杀掉任何残留的旧 cloudflared 进程（含 SYSTEM）
3. 重新启动 cloudflared 计划任务
4. 验证 `share` / `share-admin` 两个子域名是否通

**⚠️ 注意：** 重启 cloudflared 期间（约 10 秒）两个子域名都会短暂不可用。

---

## 七、html-share 管理端 + 公共分享端口 双域名连通性验证

```powershell
Write-Host "=== 1. 管理端：跳 Access 登录 ==="
try {
    $r = Invoke-WebRequest -Uri "https://share-admin.goodinsight.online/" -UseBasicParsing -TimeoutSec 15 -MaximumRedirection 0
} catch {
    $code = $_.Exception.Response.StatusCode.value__
    $loc = $_.Exception.Response.Headers["Location"]
    if ($code -eq 302 -and $loc -like "*cloudflareaccess.com*") {
        Write-Host "✅ 管理端 → 跳 Access 登录"
    } else {
        Write-Host "❌ 管理端：$code"
    }
}

Write-Host "`n=== 2. 公共分享端口：直接 200 / 404，不跳登录 ==="
try {
    $r = Invoke-WebRequest -Uri "https://share.goodinsight.online/s/test-verify/" -UseBasicParsing -TimeoutSec 15 -MaximumRedirection 0
    Write-Host "✅ 状态码: $($r.StatusCode)"
} catch {
    $code = $_.Exception.Response.StatusCode.value__
    $loc = $_.Exception.Response.Headers["Location"]
    if ($loc -like "*cloudflareaccess.com*") {
        Write-Host "❌ 严重：分享端口也被 Access 保护了！检查是否用了通配符 *"
    } elseif ($code -eq 404) {
        Write-Host "✅ 公共端口：404（正常，test-verify 不存在，不需要登录）"
    } else {
        Write-Host "⚠️  公共端口状态码: $code"
    }
}

Write-Host "`n=== 3. html-share 后端远程访问隔离（通过隧道访问 8787 时禁磁盘） ==="
# 模拟 cloudflared 注入的 header
$s1 = curl.exe -s "http://127.0.0.1:8787/api/session"
Write-Host "本地 /api/session: $s1（canBrowse 应为 true）"

$s2 = curl.exe -H "cf-connecting-ip: 1.2.3.4" -s -w " [%{http_code}]" "http://127.0.0.1:8787/api/fs"
Write-Host "远程 /api/fs:    $s2（error + 403）"

$s3 = curl.exe -H "cf-connecting-ip: 1.2.3.4" -X POST -s -w " [%{http_code}]" "http://127.0.0.1:8787/api/upload"
Write-Host "远程 /api/upload:$s3（400，说明上传接口可用）"
```

**8 项预期结果对照：**

| # | 测试项 | 预期 |
|---|---|---|
| 1 | 管理端首页 | 302 跳 `cloudflareaccess.com` |
| 2 | 公共分享 /s/... | 404 或 200，**绝不**跳 Access |
| 3 | 本地 /api/session | `canBrowse: true, source: local` |
| 4 | 远程 /api/fs | `ok: false` + HTTP 403 |
| 5 | 远程 /api/upload | `ok: false` + HTTP 400（≠403/404） |

**全部对得上 = 安全隔离完整 ✅**

---

## 八、日常使用流程

### 8.1 远程（不在家时）创建分享

1. 浏览器打开 → `https://share-admin.goodinsight.online`
2. **自动跳 Cloudflare Access 登录页** → 输入邮箱 → 查收验证码邮件 → 输入 6 位 PIN 登录
3. 登录后进入 html-share 管理界面：
   - 左侧会看到「**🔒 远程访问模式**」提示卡（说明磁盘浏览已禁用）
   - 在中间面板顶部找到拖拽上传区
4. 操作方式：
   - **方式 A**：直接把 `.html` 及其依赖的 CSS/JS/图片一起拖进上传区
   - **方式 B**：点「选择文件夹」→ 选中你要分享的整个 HTML 项目文件夹
   - **方式 C**：点「选择文件」→ 多选所有相关文件
5. 上传区显示文件列表 → 可点 ⊗ 删除不需要的文件
6. 填写分享配置（可选）：
   - 标题：默认用入口 HTML 文件名
   - 访问密码：建议对非公开内容设置
   - 有效期：1 小时 / 1 天 / 7 天 / 永久
7. 点 **「生成分享链接」** → 右侧分享列表出现新条目（标记「📤 上传」）
8. 点 **「复制链接」** → 得到 `https://share.goodinsight.online/s/<id>/` → 发给对方

### 8.2 本地（服务器前）创建分享

1. 本机打开 → `http://localhost:8787`
2. 左侧正常显示磁盘目录 → 浏览到目标 HTML 文件
3. 点击 `.html` 文件（或用上传区）
4. 点 **「生成分享链接」** → 后续同上

### 8.3 对方如何打开分享

对方无需登录，直接在浏览器打开你发的链接：
```
https://share.goodinsight.online/s/<id>/
```
- 如果设了密码 → 先输入密码 → 正常展示
- 如果没设密码 → 直接打开 HTML 内容

---

## 九、html-share 服务的启停 / 状态检查（含命令速查）

在 **管理员 PowerShell** 中执行：

```powershell
# 定义别名（复制粘贴即可用）
$py = "C:\Users\Kelvinlin\.workbuddy\binaries\python\versions\3.13.12\python.exe"
$guard = "D:\Tool\html-share\scripts\guard.py"

# 查看状态
& $py $guard status --human

# 启动（计划任务托管，关闭终端不影响）
& $py $guard start --human

# 停止看门狗（不再自动拉起服务）
& $py $guard stop --human

# 重启看门狗
& $py $guard restart --human
```

或者双击 `.bat` 脚本：

| 功能 | 脚本路径 |
|---|---|
| 启动（需管理员） | `D:\Tool\html-share\scripts\html-share-start.bat` |
| 看门狗状态 | `D:\Tool\html-share\scripts\guard-status.bat` |
| 停看门狗（需管理员） | `D:\Tool\html-share\scripts\guard-stop.bat` |
| 启看门狗（需管理员） | `D:\Tool\html-share\scripts\guard-start.bat` |

---

## 十、常见问题排查

### Q1. 远程打开 share-admin，Access 登录后白屏或报错 403？

**原因**：Access Application 的 Public hostname 配置错误，或 html-share 后端 `/api/session` 被反向代理缓存。

**排查步骤：**
```powershell
# 1. 直接测 html-share 后端（绕过 Cloudflare，模拟远程）
curl.exe -H "cf-connecting-ip: 1.2.3.4" -s "http://127.0.0.1:8787/api/session"
# → {"ok":true,"canBrowse":false,"source":"remote"}

# 2. 如果后端正常，重启 cloudflared（清除隧道缓存）
& "D:\Tool\tunnel-ops\restart-cloudflared.ps1"
```

### Q2. 远程上传文件时报 「未收到任何文件」？

**原因**：可能是 cloudflared 隧道对 multipart 上传有限制，或文件 > 50MB。

**排查：**
- 单文件最大 50MB（[admin.js](file:///d:/Tool/html-share/src/admin.js) 中 `limits: { fileSize: 50 * 1024 * 1024 }`）
- 检查 `data/uploads/` 目录是否存在且可写
- 在 Access → Application → Settings → Browser rendering，确保没有开启「Inject Cloudflare Mark」（会破坏 multipart 编码）

### Q3. 生成的分享链接是 `https:///s/<id>/`（域名中间空了）？

**原因**：html-share 未配置对外 domain。

**修复：**
1. 打开 `http://localhost:8787` → 右上角「⚙ 设置」
2. 填写 `share.goodinsight.online`（不带 https://，不带尾斜杠）
3. 保存，再生成分享链接

### Q4. 分享链接打开是 404？

排查顺序：
1. 确认 html-share 服务运行 → 看门狗 status 显示「服务存活：是」
2. 确认 cloudflared 运行 → `Get-Process cloudflared`
3. 本机先测公共端：`http://127.0.0.1:8788/s/<id>/` → 如果也 404，说明分享 ID 过期/已停止
4. 如果本机能打开，公网不行 → 重启 cloudflared → 确认 config.yml 中 `share.goodinsight.online` → `8788`

### Q5. 想关闭远程访问，怎么办？

两种方法：

| 方法 | 操作 | 效果 |
|---|---|---|
| **禁用 Access 应用（推荐）** | one.dash.cloudflare.com → Access → Applications → 找到 html-share 管理端 → Toggle 开关 → 关 | 远程打开 share-admin 显示「This app is not enabled」，但服务本身不影响 |
| **移除 DNS 路由** | `cloudflared tunnel route dns remove 5ccb0a33-1a7b-46cf-b7cc-e553056e3819 share-admin.goodinsight.online` | share-admin 子域名解析失效 |

### Q6. 上传创建的分享存在哪里？

- 路径：`D:\Tool\html-share\data\uploads\<share-id>\`
- 每个分享一个单独子目录，保留原始文件夹结构
- **停止分享时**（DELETE /api/shares/:id），该目录会**连同内容一起被删除**（见 [admin.js](file:///d:/Tool/html-share/src/admin.js#L239-L248)）
- **停止服务时**不会删除；只有在管理界面点「停止分享」才删

---

## 十一、安全自查清单（每个季度跑一次）

```
□ Cloudflare Access 策略中仍只有受信任的邮箱
□ Session duration 未设成无限期（建议 ≤ 1 week）
□ html-share 的 config.yml 两个子域名仍正确分流（8787 / 8788）
□ 验证脚本「第七节」8 项全通过
□ html-share 代码版本是 2026-08-16 之后的（有 isRemoteAccess 防护）
□ 没有任何其他隧道（如 quick tunnel）指向 127.0.0.1:8787
```

---

## 十二、快速命令速查卡（复制粘贴用）

```powershell
# ──────────── 工具路径 ────────────
$py = "C:\Users\Kelvinlin\.workbuddy\binaries\python\versions\3.13.12\python.exe"
$guard = "D:\Tool\html-share\scripts\guard.py"

# ──────────── html-share 服务 ────────────
& $py $guard status --human     # 查看状态
& $py $guard start --human      # 启动（需管理员）
& $py $guard stop --human       # 停止（需管理员）
& $py $guard restart --human    # 重启（需管理员）

# ──────────── cloudflared ────────────
& "D:\Tool\tunnel-ops\restart-cloudflared.ps1"  # 重启 cloudflared（加载新配置）
cloudflared tunnel list                                   # 隧道状态
cloudflared tunnel route dns list 5ccb0a33-1a7b-46cf-b7cc-e553056e3819  # 现有 DNS 路由

# ──────────── 安全隔离验证（一键） ─────
curl.exe -s "http://127.0.0.1:8787/api/session"
curl.exe -H "cf-connecting-ip: 1.2.3.4" -s -w " [%{http_code}]" "http://127.0.0.1:8787/api/fs"
curl.exe -H "cf-connecting-ip: 1.2.3.4" -X POST -s -w " [%{http_code}]" "http://127.0.0.1:8787/api/upload"
```
