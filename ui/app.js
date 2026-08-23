'use strict';

const $ = (sel) => document.querySelector(sel);

// ---------- Icons (Lucide-style, 1.75px stroke) ----------
const ICON = {
  monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="3" rx="1"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>',
  drive:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/></svg>',
  arrowUp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" x2="12" y1="19" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>',
  folder:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>',
  fileCode:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m10 12-2 2 2 2"/><path d="m14 12 2 2-2 2"/></svg>',
  x:       '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  star:    '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  starOutline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  list:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/></svg>',
  upload:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
  lock:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
};
const state = {
  config: { domain: '', adminPort: 8787, publicPort: 8788 },
  cwd: null,          // 当前浏览目录（null = 盘符列表）
  selectedFile: null, // 选中的 html 绝对路径
  uploadFiles: [],    // 上传待提交的文件列表
  canBrowse: true,    // 是否允许浏览磁盘（远程访问时为 false）
  source: 'local'     // 访问来源
};

// ---------- 工具 ----------
async function api(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || ('请求失败 ' + res.status));
  }
  return data;
}

let toastTimer = null;
function toast(msg, type) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast' + (type ? ' ' + type : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>\"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]));
}

// ---------- 配置 ----------
async function loadConfig() {
  const cfg = await api('/api/config');
  state.config = cfg;
  const badge = $('#domainBadge');
  if (cfg.domain) {
    badge.textContent = cfg.domain;
    badge.className = 'badge badge-ok';
  } else {
    badge.textContent = '未配置域名';
    badge.className = 'badge badge-warn';
  }
}

function openSettings() {
  $('#cfgDomain').value = state.config.domain || '';
  $('#cfgAdminPort').value = state.config.adminPort || 8787;
  $('#cfgPublicPort').value = state.config.publicPort || 8788;
  $('#settingsModal').hidden = false;
}

async function saveSettings() {
  const body = {
    domain: $('#cfgDomain').value.trim(),
    adminPort: parseInt($('#cfgAdminPort').value, 10) || 8787,
    publicPort: parseInt($('#cfgPublicPort').value, 10) || 8788
  };
  try {
    const r = await api('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    state.config = r.config;
    $('#settingsModal').hidden = true;
    await loadConfig();
    await loadShares();
    toast('设置已保存' + (r.note ? '（' + r.note + '）' : ''), 'ok');
  } catch (e) {
    toast(e.message, 'err');
  }
}

// ---------- 会话/权限 ----------
async function loadSession() {
  try {
    const r = await api('/api/session');
    state.canBrowse = r.canBrowse;
    state.source = r.source;
  } catch (e) {
    state.canBrowse = true;
    state.source = 'local';
  }
  const browserPanel = document.querySelector('.panel.browser');
  const layout = document.querySelector('.layout');
  if (!state.canBrowse) {
    // 远程访问：隐藏左侧面板，grid 重新布局为两栏
    browserPanel.style.display = 'none';
    layout.classList.add('remote-mode');
  } else {
    browserPanel.style.display = '';
    layout.classList.remove('remote-mode');
  }
}

// ---------- 文件浏览 ----------
async function browse(pathStr) {
  const list = $('#filelist');
  list.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const q = pathStr ? ('?path=' + encodeURIComponent(pathStr)) : '';
    const data = await api('/api/fs' + q);
    state.cwd = data.current;
    renderCrumbs(data);
    renderFileList(data);
  } catch (e) {
    list.innerHTML = '<div class="err-box">' + e.message + '</div>';
    renderCrumbs({ current: null });
  }
}

function renderCrumbs(data) {
  const box = $('#crumbs');
  box.innerHTML = '';
  const root = document.createElement('span');
  root.className = 'crumb';
  root.innerHTML = ICON.monitor + ' 此电脑';
  root.onclick = () => browse('');
  box.appendChild(root);

  if (data.current) {
    const parts = data.current.split(/[\\/]/).filter(Boolean);
    let acc = '';
    parts.forEach((part, i) => {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = ' / ';
      box.appendChild(sep);
      acc = i === 0 ? (part.endsWith(':') ? part + '\\' : part) : acc + '\\' + part;
      const c = document.createElement('span');
      c.className = 'crumb';
      c.textContent = part;
      const target = acc;
      c.onclick = () => browse(target);
      box.appendChild(c);
    });
  }
}

function renderFileList(data) {
  const list = $('#filelist');
  list.innerHTML = '';

  if (!data.current && data.drives) {
    if (!data.drives.length) {
      list.innerHTML = '<div class="empty">未发现磁盘</div>';
      return;
    }
    data.drives.forEach((d) => {
      const row = mkRow(ICON.drive, d, 'dir');
      row.onclick = () => browse(d);
      list.appendChild(row);
    });
    return;
  }

  if (data.parent !== null && data.parent !== undefined) {
    const up = mkRow(ICON.arrowUp, '.. 上级目录', 'dir');
    up.onclick = () => browse(data.parent);
    list.appendChild(up);
  }

  (data.dirs || []).forEach((d) => {
    const row = mkRow(ICON.folder, d.name, 'dir');
    row.onclick = () => browse(d.path);
    list.appendChild(row);
  });

  (data.files || []).forEach((f) => {
    const row = mkRow(ICON.fileCode, f.name, 'file');
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'HTML';
    row.appendChild(tag);
    row.onclick = () => selectFile(f.path, row);
    if (state.selectedFile === f.path) row.classList.add('selected');
    list.appendChild(row);
  });

  if (!(data.dirs || []).length && !(data.files || []).length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = '此目录下没有子文件夹或 HTML 文件';
    list.appendChild(e);
  }
}

function mkRow(ico, name, kind) {
  const row = document.createElement('div');
  row.className = 'row ' + kind;
  const i = document.createElement('span');
  i.className = 'ico';
  if (ico.startsWith('<svg')) i.innerHTML = ico;
  else i.textContent = ico;
  const n = document.createElement('span');
  n.className = 'name';
  n.textContent = name;
  row.appendChild(i);
  row.appendChild(n);
  return row;
}

function selectFile(path, rowEl) {
  state.selectedFile = path;
  state.uploadFiles = [];
  renderUploadList();
  document.querySelectorAll('.row.file.selected').forEach((r) => r.classList.remove('selected'));
  if (rowEl) rowEl.classList.add('selected');
  const box = $('#selectedFile');
  box.textContent = path;
  box.className = 'selected-file has';
  $('#btnShare').disabled = false;
}

// ---------- 上传功能 ----------
function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1024 / 1024).toFixed(1) + ' MB';
}

function addUploadFiles(fileList) {
  for (const f of fileList) {
    const relPath = f.webkitRelativePath || f.name;
    state.uploadFiles.push({ file: f, relPath });
  }
  // 有上传文件时清空本地选择
  if (state.uploadFiles.length) {
    state.selectedFile = null;
    document.querySelectorAll('.row.file.selected').forEach((r) => r.classList.remove('selected'));
    $('#selectedFile').textContent = state.uploadFiles.length + ' 个文件待上传';
    $('#selectedFile').className = 'selected-file has';
    $('#btnShare').disabled = false;
  }
  renderUploadList();
}

function renderUploadList() {
  const box = $('#uploadList');
  if (!state.uploadFiles.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  const totalSize = state.uploadFiles.reduce((s, x) => s + x.file.size, 0);
  const htmlCount = state.uploadFiles.filter((x) => {
    const ext = x.relPath.split('.').pop().toLowerCase();
    return ext === 'html' || ext === 'htm';
  }).length;
  let html = '<div class="upload-summary">' +
    state.uploadFiles.length + ' 个文件 · ' + fmtSize(totalSize) +
    (htmlCount ? ' · ' + htmlCount + ' 个 HTML' : '') +
    '</div>';
  state.uploadFiles.forEach((item, idx) => {
    html += '<div class="upload-item">' +
      '<span class="fname">' + escapeHtml(item.relPath) + '</span>' +
      '<span class="fsize">' + fmtSize(item.file.size) + '</span>' +
      '<span class="fdel" data-idx="' + idx + '">' + ICON.x + '</span>' +
      '</div>';
  });
  box.innerHTML = html;
  box.querySelectorAll('.fdel').forEach((el) => {
    el.onclick = () => {
      const idx = parseInt(el.dataset.idx, 10);
      state.uploadFiles.splice(idx, 1);
      if (!state.uploadFiles.length) {
        $('#selectedFile').textContent = '尚未选择 HTML 文件';
        $('#selectedFile').className = 'selected-file none';
        $('#btnShare').disabled = !state.selectedFile;
      } else {
        $('#selectedFile').textContent = state.uploadFiles.length + ' 个文件待上传';
      }
      renderUploadList();
    };
  });
}

async function createShareByUpload() {
  if (!state.uploadFiles.length) {
    toast('请先选择文件', 'err');
    return;
  }
  const hasHtml = state.uploadFiles.some((x) => {
    const ext = x.relPath.split('.').pop().toLowerCase();
    return ext === 'html' || ext === 'htm';
  });
  if (!hasHtml) {
    toast('必须至少包含一个 .html 文件', 'err');
    return;
  }

  const fd = new FormData();
  state.uploadFiles.forEach((item) => {
    fd.append('files', item.file, item.relPath);
  });
  fd.append('title', $('#inpTitle').value.trim());
  fd.append('password', $('#inpPassword').value);
  fd.append('expireHours', parseInt($('#selExpire').value, 10) || 0);

  $('#btnShare').disabled = true;
  $('#btnShare').textContent = '上传中…';
  try {
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || '上传失败 ' + res.status);
    }
    state.uploadFiles = [];
    renderUploadList();
    $('#inpTitle').value = '';
    $('#inpPassword').value = '';
    $('#selExpire').value = '0';
    $('#selectedFile').textContent = '尚未选择 HTML 文件';
    $('#selectedFile').className = 'selected-file none';
    $('#btnShare').disabled = true;
    await loadShares();
    toast('上传并创建分享成功', 'ok');
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    $('#btnShare').disabled = false;
    $('#btnShare').textContent = '生成分享链接';
  }
}

// ---------- 创建分享 ----------
async function createShare() {
  if (!state.selectedFile) return;
  const body = {
    filePath: state.selectedFile,
    title: $('#inpTitle').value.trim(),
    password: $('#inpPassword').value,
    expireHours: parseInt($('#selExpire').value, 10) || 0
  };
  $('#btnShare').disabled = true;
  try {
    const r = await api('/api/shares', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    $('#inpTitle').value = '';
    $('#inpPassword').value = '';
    $('#selExpire').value = '0';
    await loadShares();
    if (!r.share.url) {
      toast('已创建分享，但尚未配置域名，请到「设置」填写', 'err');
    } else if (r.reused) {
      try { await navigator.clipboard.writeText(r.share.url); } catch (e) {}
      window.prompt('该文件已有分享，已复用原链接（已复制）：', r.share.url);
      toast('已复用原有分享链接', 'ok');
    } else {
      toast('分享已创建', 'ok');
    }
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    $('#btnShare').disabled = false;
  }
}

// ---------- 分享列表 ----------
async function loadShares() {
  const box = $('#sharelist');
  try {
    const r = await api('/api/shares');
    if (!r.shares.length) {
      box.innerHTML = '<div class="empty">暂无分享</div>';
      return;
    }
    box.innerHTML = '';

    const favs = r.shares.filter((s) => s.favorite)
      .sort((a, b) => (b.favoritedAt || 0) - (a.favoritedAt || 0));
    const rest = r.shares.filter((s) => !s.favorite)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (favs.length) box.appendChild(renderSection('fav', '收藏', favs));
    if (favs.length && rest.length) {
      const hr = document.createElement('div');
      hr.className = 'section-divider';
      box.appendChild(hr);
    }
    if (rest.length) {
      box.appendChild(renderSection('normal', favs.length ? '其他分享' : '全部分享', rest));
    }
  } catch (e) {
    box.innerHTML = '<div class="err-box">' + e.message + '</div>';
  }
}

function renderSection(kind, label, items) {
  const sec = document.createElement('section');
  sec.className = 'share-section ' + kind;

  const head = document.createElement('div');
  head.className = 'section-head';
  const lab = document.createElement('span');
  lab.className = 'sh-label';
  lab.textContent = label;
  const cnt = document.createElement('span');
  cnt.className = 'sh-count';
  cnt.textContent = items.length;
  head.appendChild(lab);
  head.appendChild(cnt);
  sec.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'share-grid';
  items.forEach((s) => grid.appendChild(renderShare(s)));
  sec.appendChild(grid);

  return sec;
}

function renderShare(s) {
  const item = document.createElement('div');
  item.className = 'share-item' + (s.favorite ? ' fav' : '');

  const head = document.createElement('div');
  head.className = 'st-head';

  const title = document.createElement('div');
  title.className = 'st-title';
  title.textContent = s.title;
  title.title = s.title;
  head.appendChild(title);

  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'star-btn' + (s.favorite ? ' on' : '');
  star.innerHTML = s.favorite ? ICON.star : ICON.starOutline;
  star.title = s.favorite ? '取消收藏' : '收藏';
  star.setAttribute('aria-label', star.title);
  star.onclick = (e) => {
    e.stopPropagation();
    toggleFavorite(s.id, !s.favorite, star);
  };
  head.appendChild(star);

  item.appendChild(head);

  const meta = document.createElement('div');
  meta.className = 'st-meta';
  let chips = '<span class="chip">' + fmtTime(s.createdAt) + '</span>';
  if (s.source === 'upload') chips += '<span class="chip up">上传</span>';
  if (s.hasPassword) chips += '<span class="chip pw">密码</span>';
  if (s.expireAt) {
    chips += '<span class="chip ' + (s.expired ? 'exp' : '') + '">' +
      (s.expired ? '已过期' : '至 ' + fmtTime(s.expireAt)) + '</span>';
  }
  meta.innerHTML = chips;
  item.appendChild(meta);

  const url = document.createElement('div');
  if (s.url) {
    url.className = 'st-url';
    url.textContent = s.url;
  } else {
    url.className = 'st-url none';
    url.textContent = '（未配置域名，无法生成链接）';
  }
  item.appendChild(url);

  const actions = document.createElement('div');
  actions.className = 'share-actions';

  if (s.url) {
    const copy = mkBtn('复制链接', 'btn btn-sm btn-primary', () => {
      navigator.clipboard.writeText(s.url)
        .then(() => toast('链接已复制', 'ok'))
        .catch(() => toast('复制失败，请手动选择', 'err'));
    });
    const qr = mkBtn('二维码', 'btn btn-sm', () => showQr(s.url));
    const open = mkBtn('打开', 'btn btn-sm', () => window.open(s.url, '_blank'));
    actions.appendChild(copy);
    actions.appendChild(qr);
    actions.appendChild(open);
  }
  const stop = mkBtn('停止分享', 'btn btn-sm btn-danger', () => stopShare(s.id));
  actions.appendChild(stop);
  item.appendChild(actions);

  return item;
}

function mkBtn(text, cls, onClick) {
  const b = document.createElement('button');
  b.className = cls;
  b.textContent = text;
  b.onclick = onClick;
  return b;
}

async function toggleFavorite(id, favorite, btn) {
  if (btn) btn.disabled = true;
  try {
    await api('/api/shares/' + id + '/favorite', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite })
    });
    await loadShares();
    toast(favorite ? '已加入收藏' : '已取消收藏', 'ok');
  } catch (e) {
    toast(e.message, 'err');
    if (btn) btn.disabled = false;
  }
}

async function stopShare(id) {
  if (!confirm('确定停止该分享？链接将立即失效。')) return;
  try {
    await api('/api/shares/' + id, { method: 'DELETE' });
    await loadShares();
    toast('已停止分享', 'ok');
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function showQr(url) {
  try {
    const r = await api('/api/qrcode?text=' + encodeURIComponent(url));
    $('#qrImg').src = r.dataUrl;
    $('#qrUrl').textContent = url;
    $('#qrModal').hidden = false;
  } catch (e) {
    toast(e.message, 'err');
  }
}

// ---------- 事件绑定 ----------
function bind() {
  $('#btnSettings').onclick = openSettings;
  $('#btnCloseSettings').onclick = () => { $('#settingsModal').hidden = true; };
  $('#btnSaveSettings').onclick = saveSettings;
  $('#btnShare').onclick = () => {
    if (state.uploadFiles.length) createShareByUpload();
    else createShare();
  };
  $('#btnCloseQr').onclick = () => { $('#qrModal').hidden = true; };
  document.querySelectorAll('.modal').forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; });
  });
  // 上传区域事件
  const zone = $('#uploadZone');
  const fileInput = $('#fileInput');
  const folderInput = $('#folderInput');
  $('#btnSelectFiles').onclick = () => fileInput.click();
  $('#btnSelectFolder').onclick = () => folderInput.click();
  zone.onclick = (e) => {
    if (e.target.tagName === 'BUTTON') return;
    fileInput.click();
  };
  fileInput.onchange = () => { addUploadFiles(fileInput.files); fileInput.value = ''; };
  folderInput.onchange = () => { addUploadFiles(folderInput.files); folderInput.value = ''; };
  // 拖拽
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('dragover'); };
  zone.ondragleave = () => zone.classList.remove('dragover');
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove('dragover');
    addUploadFiles(e.dataTransfer.files);
  };
}

async function init() {
  bind();
  await loadConfig();
  await loadSession();
  if (state.canBrowse) {
    await browse('');
  }
  await loadShares();
  if (!state.config.domain) openSettings();
}

init();
