'use strict';
const crypto = require('crypto');

/**
 * 用 scrypt 生成密码哈希。返回 { salt, hash }，均为 hex 字符串。
 * @param {string} password
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return { salt, hash };
}

/**
 * 校验密码是否匹配已存储的 salt/hash。
 * @param {string} password
 * @param {string} salt
 * @param {string} hash
 * @returns {boolean}
 */
function verifyPassword(password, salt, hash) {
  if (!salt || !hash) return false;
  try {
    const candidate = crypto.scryptSync(password, salt, 32);
    const stored = Buffer.from(hash, 'hex');
    if (candidate.length !== stored.length) return false;
    return crypto.timingSafeEqual(candidate, stored);
  } catch (e) {
    return false;
  }
}

// 进程级别的会话签名密钥（重启后失效，需重新输入分享密码，符合安全预期）
const SESSION_SECRET = crypto.randomBytes(32);

/**
 * 为某个分享签发一个访问令牌（用于 cookie）。
 * @param {string} shareId
 * @returns {string} token，格式 base64url(payload).sig
 */
function signToken(shareId) {
  const payload = Buffer.from(JSON.stringify({ id: shareId, t: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/**
 * 校验访问令牌是否对该分享有效。
 * @param {string} token
 * @param {string} shareId
 * @returns {boolean}
 */
function verifyToken(token, shareId) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return false;
  } catch (e) {
    return false;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.id === shareId;
  } catch (e) {
    return false;
  }
}

module.exports = { hashPassword, verifyPassword, signToken, verifyToken };
