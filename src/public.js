'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const store = require('./store');
const { verifyPassword, signToken, verifyToken } = require('./auth');
const { safeResolve } = require('./fsbrowse');

// 注意：可视化编辑器（/editor、/api/editor/publish 等）已统一收敛到管理端 8787。
// 公共端 8788 只负责 /s/:id/ 分享内容服务，绝不暴露编辑器或任何写接口。

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

function contentType(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function notFound(res) {
  res.status(404).type('text/html; charset=utf-8').send(
    '<!doctype html><meta charset="utf-8"><title>404</title>' +
    '<div style="font-family:system-ui,Segoe UI,Arial;padding:60px;text-align:center;color:#555">' +
    '<h1 style="font-size:64px;margin:0;color:#999">404</h1><p>链接不存在或已停止分享。</p></div>'
  );
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      if (k) out[k] = decodeURIComponent(v);
    }
  });
  return out;
}

function loginPage(id, error) {
  return '<!doctype html><html lang="zh"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>需要密码</title><style>' +
    'body{font-family:system-ui,Segoe UI,Arial;background:#f5f6f8;margin:0;display:flex;' +
    'min-height:100vh;align-items:center;justify-content:center}' +
    '.card{background:#fff;padding:32px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.08);' +
    'width:320px;max-width:90vw}h2{margin:0 0 4px;font-size:20px;color:#222}' +
    'p{color:#888;font-size:13px;margin:0 0 20px}' +
    'input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #ddd;border-radius:8px;' +
    'font-size:15px;margin-bottom:14px}' +
    'button{width:100%;padding:12px;border:0;border-radius:8px;background:#2b6cff;color:#fff;' +
    'font-size:15px;cursor:pointer}button:hover{background:#1f5be0}' +
    '.err{color:#e14;font-size:13px;margin-bottom:12px}</style></head><body>' +
    '<form class="card" method="POST" action="/s/' + id + '/__login">' +
    '<h2>🔒 受保护的分享</h2><p>请输入访问密码后查看内容</p>' +
    (error ? '<div class="err">密码错误，请重试</div>' : '') +
    '<input type="password" name="password" placeholder="访问密码" autofocus required>' +
    '<button type="submit">进入</button></form></body></html>';
}

function createPublicApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.urlencoded({ extended: false }));

  // 登录提交
  app.post('/s/:id/__login', (req, res) => {
    const share = store.getShare(req.params.id);
    if (!share || store.isExpired(share)) return notFound(res);
    if (!share.hash) {
      // 无需密码，直接回主页
      return res.redirect(`/s/${share.id}/`);
    }
    const ok = verifyPassword(String(req.body.password || ''), share.salt, share.hash);
    if (!ok) {
      return res.status(401).type('text/html; charset=utf-8').send(loginPage(share.id, true));
    }
    const token = signToken(share.id);
    res.setHeader('Set-Cookie',
      `hs_${share.id}=${encodeURIComponent(token)}; Path=/s/${share.id}; HttpOnly; SameSite=Lax; Max-Age=86400`);
    return res.redirect(`/s/${share.id}/`);
  });

  // 内容服务（/s/:id/ 尾斜杠空路径也能命中，空 rel 由 serveShare 走目录→entry 回落）
  app.get('/s/:id/', serveShare);
  app.get('/s/:id/*', serveShare);
  app.get('/s/:id', (req, res) => res.redirect(`/s/${req.params.id}/`));

  // 根路径 / 未知路径：极简 404，不泄露管理信息
  app.use((req, res) => notFound(res));

  function serveShare(req, res) {
    const share = store.getShare(req.params.id);
    if (!share) return notFound(res);
    if (store.isExpired(share)) return notFound(res);

    // 密码校验
    if (share.hash) {
      const cookies = parseCookies(req);
      const token = cookies[`hs_${share.id}`];
      if (!verifyToken(token, share.id)) {
        return res.status(401).type('text/html; charset=utf-8').send(loginPage(share.id, false));
      }
    }

    // 解析请求的相对路径
    const rel = req.params[0] || '';
    let target = safeResolve(share.rootDir, rel);
    if (target === null) return notFound(res);

    let stat;
    try {
      stat = fs.statSync(target);
    } catch (e) {
      return notFound(res);
    }

    // 目录 -> 回落到入口文件（仅根目录回落到 entry；子目录回落 index.html）
    if (stat.isDirectory()) {
      const candidate = path.resolve(share.rootDir) === target
        ? path.join(target, share.entry)
        : path.join(target, 'index.html');
      try {
        stat = fs.statSync(candidate);
        target = candidate;
      } catch (e) {
        return notFound(res);
      }
    }

    res.setHeader('Content-Type', contentType(target));
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(target)
      .on('error', () => notFound(res))
      .pipe(res);
  }

  return app;
}

module.exports = { createPublicApp };
