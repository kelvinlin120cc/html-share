'use strict';
const os = require('os');
const store = require('./src/store');
const { createAdminApp } = require('./src/admin');
const { createPublicApp } = require('./src/public');

function lanIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

function main() {
  const cfg = store.getConfig();
  const adminPort = cfg.adminPort || 8787;
  const publicPort = cfg.publicPort || 8788;

  const adminApp = createAdminApp();
  const publicApp = createPublicApp();

  // 管理端：绑定 0.0.0.0，供局域网设备访问（不要被隧道指向）
  adminApp.listen(adminPort, '0.0.0.0', () => {
    const ips = lanIPs();
    console.log('==============================================');
    console.log(' HTML 分享工具已启动');
    console.log('----------------------------------------------');
    console.log(' 管理界面（仅局域网）：');
    console.log(`   本机:    http://localhost:${adminPort}`);
    ips.forEach((ip) => console.log(`   局域网:  http://${ip}:${adminPort}`));
    console.log('----------------------------------------------');
  });

  // 公共端：绑定 127.0.0.1，仅供 cloudflared 隧道转发（不直接暴露到局域网）
  publicApp.listen(publicPort, '127.0.0.1', () => {
    console.log(` 公共分享服务：http://127.0.0.1:${publicPort}  (供 cloudflared 指向)`);
    const domain = (cfg.domain || '').trim();
    if (domain) {
      console.log(` 对外域名:   https://${domain}`);
    } else {
      console.log(' 提示: 尚未配置对外域名，请在管理界面「设置」中填写。');
    }
    console.log('==============================================');
  });
}

main();
