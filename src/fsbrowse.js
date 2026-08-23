'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

/**
 * 列出 Windows 盘符（C:\, D:\ ...）。非 Windows 返回根 '/'。
 * @returns {string[]}
 */
function listDrives() {
  if (process.platform !== 'win32') return ['/'];
  const drives = [];
  // 优先用 fs 探测 A-Z，避免依赖 wmic（新版 Windows 可能已移除 wmic）
  for (let c = 67 /* C */; c <= 90 /* Z */; c += 1) {
    const letter = String.fromCharCode(c);
    const root = `${letter}:\\`;
    try {
      fs.accessSync(root, fs.constants.R_OK);
      drives.push(root);
    } catch (e) {
      /* 盘符不存在，跳过 */
    }
  }
  // 兜底：至少包含系统盘
  if (drives.length === 0) drives.push('C:\\');
  return drives;
}

/**
 * 浏览一个目录，返回其中的子目录与 html 文件。
 * @param {string} dirPath 绝对路径；为空时返回盘符列表
 * @returns {{ current: string|null, parent: string|null, drives?: string[], dirs: object[], files: object[] }}
 */
function browse(dirPath) {
  // 未指定路径：返回盘符/根列表，供前端选择起点
  if (!dirPath) {
    return {
      current: null,
      parent: null,
      drives: listDrives(),
      dirs: [],
      files: []
    };
  }

  const abs = path.resolve(dirPath);
  const stat = fs.statSync(abs); // 若不存在会抛错，由上层捕获
  if (!stat.isDirectory()) {
    throw new Error('不是一个目录');
  }

  const entries = fs.readdirSync(abs, { withFileTypes: true });
  const dirs = [];
  const files = [];

  for (const ent of entries) {
    // 跳过隐藏/系统类目录名以减少噪音（可按需放开）
    const name = ent.name;
    let full;
    try {
      full = path.join(abs, name);
    } catch (e) {
      continue;
    }
    if (ent.isDirectory()) {
      dirs.push({ name, path: full });
    } else if (ent.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (ext === '.html' || ext === '.htm') {
        files.push({ name, path: full, ext });
      }
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  files.sort((a, b) => a.name.localeCompare(b.name, 'zh'));

  // 计算父目录：
  // - 普通子目录 → 上一级路径
  // - 盘符根（如 D:\，path.dirname 等于自身）→ ''（空串代表回到盘符/根列表）
  // - 初始盘符列表视图（current 为 null）由上方早返回，parent 为 null
  const parentCandidate = path.dirname(abs);
  const parent = parentCandidate === abs ? '' : parentCandidate;

  return { current: abs, parent, dirs, files };
}

/**
 * 安全解析：确保 target 落在 root 目录内，防目录穿越。
 * @param {string} root 绝对根目录
 * @param {string} relative 请求的相对路径
 * @returns {string|null} 解析后的绝对路径；越权返回 null
 */
function safeResolve(root, relative) {
  const rootResolved = path.resolve(root);
  const decoded = decodeURIComponent(relative || '');
  const target = path.resolve(rootResolved, '.' + path.sep + decoded);
  const rel = path.relative(rootResolved, target);
  if (rel === '') return target; // 就是 root 本身
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return target;
}

module.exports = { listDrives, browse, safeResolve };
