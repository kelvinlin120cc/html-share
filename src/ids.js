'use strict';
const crypto = require('crypto');

/**
 * 生成一个 url-safe 的短分享 id。
 * 8 字节随机 -> base64url，约 11 位字符，不含本地文件信息，不可预测。
 * @returns {string}
 */
function newId() {
  return crypto.randomBytes(8).toString('base64url');
}

/**
 * 在已存在 id 集合中生成一个不重复的 id（极小概率碰撞时重试）。
 * @param {(id: string) => boolean} exists 判断 id 是否已存在
 * @returns {string}
 */
function uniqueId(exists) {
  let id = newId();
  let guard = 0;
  while (exists(id) && guard < 10) {
    id = newId();
    guard += 1;
  }
  return id;
}

module.exports = { newId, uniqueId };
