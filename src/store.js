'use strict';
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const SHARES_FILE = path.join(DATA_DIR, 'shares.json');

const DEFAULT_CONFIG = {
  domain: '',          // 例：share.goodinsight.online（不含协议）
  adminPort: 8787,     // 管理界面端口（仅局域网）
  publicPort: 8788     // 公共分享端口（被 cloudflared 指向）
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    const raw = fs.readFileSync(file, 'utf8');
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.error(`[store] 读取 ${file} 失败：`, e.message);
    return fallback;
  }
}

function writeJson(file, data) {
  ensureDir();
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

// ---------- config ----------
let config = { ...DEFAULT_CONFIG, ...readJson(CONFIG_FILE, {}) };

function getConfig() {
  return { ...config };
}

function setConfig(patch) {
  config = { ...config, ...patch };
  writeJson(CONFIG_FILE, config);
  return getConfig();
}

// ---------- shares ----------
// share: { id, title, rootDir, entry, salt, hash, expireAt, createdAt, favorite, favoritedAt }
let shares = readJson(SHARES_FILE, []);
if (!Array.isArray(shares)) shares = [];

function persistShares() {
  writeJson(SHARES_FILE, shares);
}

function listShares() {
  return shares.map((s) => ({ ...s }));
}

function getShare(id) {
  return shares.find((s) => s.id === id) || null;
}

function hasShare(id) {
  return shares.some((s) => s.id === id);
}

function addShare(share) {
  shares.push(share);
  persistShares();
  return { ...share };
}

function updateShare(id, patch) {
  const s = shares.find((x) => x.id === id);
  if (!s) return null;
  Object.assign(s, patch);
  persistShares();
  return { ...s };
}

function removeShare(id) {
  const before = shares.length;
  shares = shares.filter((s) => s.id !== id);
  if (shares.length !== before) {
    persistShares();
    return true;
  }
  return false;
}

function isExpired(share) {
  return !!(share.expireAt && Date.now() > share.expireAt);
}

module.exports = {
  DATA_DIR,
  getConfig,
  setConfig,
  listShares,
  getShare,
  hasShare,
  addShare,
  updateShare,
  removeShare,
  isExpired
};
