'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const QRCode = require('qrcode');
const multer = require('multer');
const store = require('./store');
const { browse } = require('./fsbrowse');
const { hashPassword } = require('./auth');
const { uniqueId } = require('./ids');

const UI_DIR = path.join(__dirname, '..', 'ui');
const UPLOADS_DIR = path.join(__dirname, '..', 'data', 'uploads');

// 检测是否为远程访问（通过 cloudflared 隧道进来的请求会带有 cf-connecting-ip header）
// 本机/局域网直接访问没有此 header，可安全区分访问来源
function isRemoteAccess(req) {
  return !!(req.headers['cf-connecting-ip'] || req.headers['cf-ipcountry'] || req.headers['cf-ray']);
}

// 上传存储：先存到临时位置，创建分享时再移动到最终目录
const uploadTmp = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      cb(null, UPLOADS_DIR);
    },
    filename: (req, file, cb) => {
      // multer 1.x 的 originalname 按 latin1 存储原始字节
      // 浏览器发送的中文文件名通常是 UTF-8 编码
      // 用 Buffer 从 latin1 还原原始字节再按 utf8 解码
      const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
      file.originalname = name;
      // 临时文件用时间戳+随机串避免重名
      cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + name);
    }
  }),
  limits: { fileSize: 50 * 1024 * 1024 }
});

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
    if (!req.files || !req.files.length) {
      return res.status(400).json({ ok: false, error: '未收到任何文件' });
    }

    const htmlFiles = req.files.filter((f) => {
      const ext = path.extname(f.originalname).toLowerCase();
      return ext === '.html' || ext === '.htm';
    });
    if (!htmlFiles.length) {
      req.files.forEach((f) => { try { fs.unlinkSync(f.path); } catch (e) {} });
      return res.status(400).json({ ok: false, error: '必须至少上传一个 .html/.htm 文件' });
    }

    let entryFile = htmlFiles.find((f) => {
      const base = path.basename(f.originalname).toLowerCase();
      return base === 'index.html' || base === 'index.htm';
    }) || htmlFiles[0];

    const id = uniqueId(store.hasShare);
    const shareDir = path.join(UPLOADS_DIR, id);
    fs.mkdirSync(shareDir, { recursive: true });

    for (const f of req.files) {
      const relPath = f.originalname || path.basename(f.path);
      const target = path.join(shareDir, relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      try {
        fs.renameSync(f.path, target);
      } catch (e) {
        fs.copyFileSync(f.path, target);
        fs.unlinkSync(f.path);
      }
    }

    const entryRel = entryFile.originalname;
    const title = (String(req.body.title || '').trim()) || entryFile.originalname;

    let salt = null, hash = null;
    const password = String(req.body.password || '');
    if (password) {
      const h = hashPassword(password);
      salt = h.salt; hash = h.hash;
    }

    let expireAt = null;
    const expireHours = Number(req.body.expireHours);
    if (expireHours && expireHours > 0) {
      expireAt = Date.now() + expireHours * 3600 * 1000;
    }

    const share = {
      id, title, rootDir: shareDir, entry: entryRel,
      salt, hash, expireAt, createdAt: Date.now(),
      favorite: false, favoritedAt: null,
      source: 'upload'
    };
    store.addShare(share);

    res.json({ ok: true, share: shareView(store.getConfig(), share) });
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
