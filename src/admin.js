'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const QRCode = require('qrcode');
const store = require('./store');
const { browse } = require('./fsbrowse');
const { hashPassword } = require('./auth');
const { uniqueId } = require('./ids');
const { uploadTmp, publishUploadedFiles } = require('./editorShare');

const UI_DIR = path.join(__dirname, '..', 'ui');
const EDITOR_DIR = path.join(__dirname, '..', 'ui', 'editor');
const GRAPESJS_DIR = path.join(__dirname, '..', 'node_modules', 'grapesjs', 'dist');
const UPLOADS_DIR = path.join(__dirname, '..', 'data', 'uploads');

// 检测是否为远程访问（通过 cloudflared 隧道进来的请求会带有 cf-connecting-ip header）
// 本机/局域网直接访问没有此 header，可安全区分访问来源
function isRemoteAccess(req) {
  return !!(req.headers['cf-connecting-ip'] || req.headers['cf-ipcountry'] || req.headers['cf-ray']);
}

function buildPublicUrl(cfg, id) {
  const domain = (cfg.domain || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!domain) return null;
  return `https://${domain}/s/${id}/`;
}

function shareView(cfg, s) {
  return {
    id: s.id,
    title: s.title,
    rootDir: s.rootDir,
    entry: s.entry,
    hasPassword: !!s.hash,
    expireAt: s.expireAt || null,
    expired: store.isExpired(s),
    createdAt: s.createdAt,
    favorite: !!s.favorite,
    favoritedAt: s.favoritedAt || null,
    source: s.source || 'local',
    url: buildPublicUrl(cfg, s.id)
  };
}

function createAdminApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // 静态 UI
  app.use('/', express.static(UI_DIR, { index: 'index.html' }));

  // 可视化编辑器：前端 + GrapesJS 资源
  app.get('/editor', (req, res) => res.redirect('/editor/'));
  app.use('/vendor/grapesjs', express.static(GRAPESJS_DIR));
  app.use('/editor', express.static(EDITOR_DIR, { index: 'index.html' }));

  // 读取配置
  app.get('/api/config', (req, res) => {
    res.json(store.getConfig());
  });

  // 会话信息：告诉前端当前是否允许浏览磁盘
  app.get('/api/session', (req, res) => {
    const remote = isRemoteAccess(req);
    res.json({
      ok: true,
      canBrowse: !remote,
      source: remote ? 'remote' : 'local'
    });
  });

  // 保存配置（域名 / 端口）
  app.post('/api/config', (req, res) => {
    const patch = {};
    if (typeof req.body.domain === 'string') patch.domain = req.body.domain.trim();
    if (Number.isInteger(req.body.adminPort)) patch.adminPort = req.body.adminPort;
    if (Number.isInteger(req.body.publicPort)) patch.publicPort = req.body.publicPort;
    const cfg = store.setConfig(patch);
    res.json({ ok: true, config: cfg, note: '端口修改需重启应用生效' });
  });

  // 浏览文件系统（仅本机/局域网访问，远程访问禁止）
  app.get('/api/fs', (req, res) => {
    if (isRemoteAccess(req)) {
      return res.status(403).json({ ok: false, error: '远程访问时不能浏览服务器磁盘，请使用上传功能' });
    }
    try {
      const result = browse(req.query.path || '');
      res.json({ ok: true, ...result });
    } catch (e) {
      res.status(400).json({ ok: false, error: '无法访问该目录：' + e.message });
    }
  });

  // ---------- 可视化编辑器（仅局域网；远程访问被拒绝） ----------
  // 目录浏览：复用 browse，允许在服务器磁盘上浏览
  app.get('/api/editor/tree', (req, res) => {
    if (isRemoteAccess(req)) {
      return res.status(403).json({ ok: false, error: '远程访问时不能浏览服务器磁盘，请使用「打开本机文件」' });
    }
    try {
      const result = browse(req.query.path || '');
      res.json({ ok: true, ...result });
    } catch (e) {
      res.status(400).json({ ok: false, error: '无法访问该目录：' + e.message });
    }
  });

  // 读取服务器文件
  app.get('/api/editor/file', (req, res) => {
    if (isRemoteAccess(req)) return res.status(403).json({ ok: false, error: '远程访问时不能读取服务器磁盘' });
    const p = String(req.query.path || '');
    if (!p) return res.status(400).json({ ok: false, error: '缺少 path' });
    if (!path.isAbsolute(p)) return res.status(400).json({ ok: false, error: '仅支持绝对路径' });
    try {
      const stat = fs.statSync(p);
      if (!stat.isFile()) return res.status(400).json({ ok: false, error: '所选不是文件' });
      res.json({ ok: true, path: p, content: fs.readFileSync(p, 'utf-8') });
    } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
  });

  // 写回覆盖服务器文件（写前复制 .bak 备份）
  app.post('/api/editor/file', (req, res) => {
    if (isRemoteAccess(req)) return res.status(403).json({ ok: false, error: '远程访问时不能写服务器磁盘' });
    const { path: p, content } = req.body || {};
    if (!p || content === undefined) return res.status(400).json({ ok: false, error: 'path and content required' });
    if (!path.isAbsolute(p)) return res.status(400).json({ ok: false, error: '仅支持绝对路径' });
    try {
      if (fs.existsSync(p)) fs.copyFileSync(p, p + '.bak-' + Date.now());
      fs.writeFileSync(p, content, 'utf-8');
      res.json({ ok: true, path: p, bytes: Buffer.byteLength(content, 'utf-8') });
    } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
  });

  // 编辑器发布：复用统一分享流程（沙盒上传到 data/uploads），返回外网链接
  app.post('/api/editor/publish', uploadTmp.array('files', 100), (req, res) => {
    try {
      const result = publishUploadedFiles(req.files, {
        title: req.body.title, password: req.body.password, expireHours: Number(req.body.expireHours)
      });
      res.json(result);
    } catch (e) { res.status(e.status || 500).json({ ok: false, error: e.message }); }
  });

  // 分享列表
  app.get('/api/shares', (req, res) => {
    const cfg = store.getConfig();
    res.json({ ok: true, shares: store.listShares().map((s) => shareView(cfg, s)) });
  });

  // 创建分享（从本地磁盘选择文件）
  app.post('/api/shares', (req, res) => {
    if (isRemoteAccess(req)) {
      return res.status(403).json({ ok: false, error: '远程访问时不能直接选择服务器文件，请使用上传功能' });
    }
    const filePath = String(req.body.filePath || '');
    if (!filePath) return res.status(400).json({ ok: false, error: '缺少文件路径' });

    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch (e) {
      return res.status(400).json({ ok: false, error: '文件不存在' });
    }
    if (!stat.isFile()) return res.status(400).json({ ok: false, error: '所选不是文件' });
    const ext = path.extname(filePath).toLowerCase();
    if (ext !== '.html' && ext !== '.htm') {
      return res.status(400).json({ ok: false, error: '只能分享 .html/.htm 文件' });
    }

    const rootDir = path.dirname(filePath);
    const entry = path.basename(filePath);

    // 同一路径已有未过期的本地分享 → 直接复用原链接，不重复生成
    const existing = store.findShareByPath(rootDir, entry);
    if (existing) {
      const cfg0 = store.getConfig();
      return res.json({ ok: true, reused: true, share: shareView(cfg0, existing) });
    }

    const title = String(req.body.title || '').trim() || entry;

    let salt = null;
    let hash = null;
    const password = String(req.body.password || '');
    if (password) {
      const h = hashPassword(password);
      salt = h.salt;
      hash = h.hash;
    }

    let expireAt = null;
    const expireHours = Number(req.body.expireHours);
    if (expireHours && expireHours > 0) {
      expireAt = Date.now() + expireHours * 3600 * 1000;
    }

    const id = uniqueId(store.hasShare);
    const share = {
      id, title, rootDir, entry, salt, hash, expireAt,
      createdAt: Date.now(), favorite: false, favoritedAt: null,
      source: 'local'
    };
    store.addShare(share);

    const cfg = store.getConfig();
    res.json({ ok: true, share: shareView(cfg, share) });
  });

  // 上传文件创建分享（支持多文件、文件夹结构）
  app.post('/api/upload', uploadTmp.array('files', 100), (req, res) => {
    try {
      const result = publishUploadedFiles(req.files, {
        title: req.body.title, password: req.body.password, expireHours: Number(req.body.expireHours)
      });
      res.json(result);
    } catch (e) { res.status(e.status || 500).json({ ok: false, error: e.message }); }
  });

  // 收藏 / 取消收藏（不传 favorite 则切换）
  app.patch('/api/shares/:id/favorite', (req, res) => {
    const s = store.getShare(req.params.id);
    if (!s) return res.status(404).json({ ok: false, error: '分享不存在' });
    const favorite = (req.body && typeof req.body.favorite === 'boolean')
      ? req.body.favorite
      : !s.favorite;
    const updated = store.updateShare(req.params.id, {
      favorite,
      favoritedAt: favorite ? Date.now() : null
    });
    res.json({ ok: true, share: shareView(store.getConfig(), updated) });
  });

  // 停止分享
  app.delete('/api/shares/:id', (req, res) => {
    const share = store.getShare(req.params.id);
    if (share && share.source === 'upload') {
      try { fs.rmSync(share.rootDir, { recursive: true, force: true }); }
      catch (e) { console.error('[admin] 删除上传目录失败:', e.message); }
    }
    const ok = store.removeShare(req.params.id);
    res.json({ ok });
  });

  // 生成二维码（data URL）
  app.get('/api/qrcode', async (req, res) => {
    const text = String(req.query.text || '');
    if (!text) return res.status(400).json({ ok: false, error: '缺少内容' });
    try {
      const dataUrl = await QRCode.toDataURL(text, { width: 240, margin: 1 });
      res.json({ ok: true, dataUrl });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  return app;
}

module.exports = { createAdminApp };
