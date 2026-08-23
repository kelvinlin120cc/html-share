'use strict';
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const store = require('./store');
const { hashPassword } = require('./auth');
const { uniqueId } = require('./ids');

const UPLOADS_DIR = path.join(__dirname, '..', 'data', 'uploads');

// 把客户端文件名净化为安全的相对路径：去盘符/前导斜杠、丢弃 ".." / "." 段，
// 保留合法的子目录结构（支持文件夹上传），防止路径穿越写出 shareDir。
function safeRelPath(rel) {
  let p = String(rel || '').replace(/\\/g, '/');
  p = p.replace(/^[A-Za-z]:/, '').replace(/^\/+/, '');
  const parts = p.split('/').filter((seg) => seg && seg !== '..' && seg !== '.');
  return parts.join('/');
}

// 判断 target 是否严格位于 base 之内（防穿越双保险）。
function isInside(base, target) {
  const rel = path.relative(base, target);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// 编辑器发布用的临时上传（与 admin 端 /api/upload 同配置）
const uploadTmp = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      cb(null, UPLOADS_DIR);
    },
    filename: (req, file, cb) => {
      // multer 1.x originalname 按 latin1 存原始字节，浏览器中文名多为 UTF-8
      const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
      file.originalname = name;
      cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + name);
    }
  }),
  limits: { fileSize: 50 * 1024 * 1024 }
});

/**
 * 把 multer 已落盘的临时文件整理成一次分享（沙盒存到 data/uploads/<id>/）。
 * 供 admin 端 /api/upload 与 editor 的 /api/editor/publish 共用，保证分享流程一致。
 * @param {Array} files multer 的 req.files
 * @param {{title?:string, password?:string, expireHours?:number}} opts
 * @returns {{ok:true, id:string, title:string, url:string|null}}
 */
function publishUploadedFiles(files, opts) {
  opts = opts || {};
  if (!files || !files.length) {
    const e = new Error('未收到任何文件'); e.status = 400; throw e;
  }
  const htmlFiles = files.filter((f) => {
    const ext = path.extname(f.originalname).toLowerCase();
    return ext === '.html' || ext === '.htm';
  });
  if (!htmlFiles.length) {
    files.forEach((f) => { try { fs.unlinkSync(f.path); } catch (e) {} });
    const e = new Error('必须至少上传一个 .html/.htm 文件'); e.status = 400; throw e;
  }
  const entryFile = htmlFiles.find((f) => {
    const base = path.basename(f.originalname).toLowerCase();
    return base === 'index.html' || base === 'index.htm';
  }) || htmlFiles[0];

  const id = uniqueId(store.hasShare);
  const shareDir = path.join(UPLOADS_DIR, id);
  fs.mkdirSync(shareDir, { recursive: true });

  for (const f of files) {
    const rawRel = f.originalname || path.basename(f.path);
    const relPath = safeRelPath(rawRel);
    if (!relPath) {
      try { fs.unlinkSync(f.path); } catch (e) {}
      continue;
    }
    const target = path.join(shareDir, relPath);
    if (!isInside(shareDir, target)) {
      try { fs.unlinkSync(f.path); } catch (e) {}
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try { fs.renameSync(f.path, target); }
    catch (e) { fs.copyFileSync(f.path, target); try { fs.unlinkSync(f.path); } catch (_) {} }
  }

  const entryRel = safeRelPath(entryFile.originalname) || 'index.html';
  const title = (opts.title || '').trim() || entryFile.originalname;

  let salt = null, hash = null;
  if (opts.password) {
    const h = hashPassword(opts.password);
    salt = h.salt; hash = h.hash;
  }
  let expireAt = null;
  if (opts.expireHours && opts.expireHours > 0) {
    expireAt = Date.now() + opts.expireHours * 3600 * 1000;
  }

  const share = {
    id, title, rootDir: shareDir, entry: entryRel,
    salt, hash, expireAt, createdAt: Date.now(),
    favorite: false, favoritedAt: null, source: 'upload'
  };
  store.addShare(share);

  const url = publicUrl(id);
  return { ok: true, id, title, url };
}

function publicUrl(id) {
  const domain = (store.getConfig().domain || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return domain ? `https://${domain}/s/${id}/` : null;
}

module.exports = { uploadTmp, publishUploadedFiles, publicUrl, UPLOADS_DIR };
