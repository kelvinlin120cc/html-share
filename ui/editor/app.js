(function () {
  'use strict';

  // ---------- Icons (Lucide-style, 2px stroke) ----------
  const ICON = {
    cornerUp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>',
    drive:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/></svg>',
    folder:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>',
    fileCode: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m10 12-2 2 2 2"/><path d="m14 12 2 2-2 2"/></svg>',
    check:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><polyline points="20 6 9 17 4 12"/></svg>',
    folderOpen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>',
  };

  // ---------- 1. 初始化 GrapesJS 编辑器 ----------
  const editor = grapesjs.init({
    container: '#gjs',
    height: '100%',
    width: 'auto',
    fromElement: false,
    storageManager: false,
    assetManager: { upload: false },
    selectorManager: { componentFirst: true },
  });

  // 可拖拽的基础组件（用于增删模块 / 调布局）
  editor.BlockManager.add('text', { label: '文本', category: '基础', content: { tagName: 'div', type: 'text', editable: true, children: ['双击编辑这段文字'] } });
  editor.BlockManager.add('heading', { label: '标题', category: '基础', content: { tagName: 'h2', type: 'text', editable: true, children: ['标题文字'] } });
  editor.BlockManager.add('image', { label: '图片', category: '基础', content: { tagName: 'img', attributes: { src: 'https://placehold.co/360x200' } } });
  editor.BlockManager.add('button', { label: '按钮', category: '基础', content: { tagName: 'button', type: 'text', editable: true, children: ['按钮'] } });
  editor.BlockManager.add('2col', { label: '两栏', category: '布局', content: '<div style="display:flex;gap:16px"><div style="flex:1;min-height:64px;padding:14px;background:#f0f2f6;border-radius:8px">左栏</div><div style="flex:1;min-height:64px;padding:14px;background:#f0f2f6;border-radius:8px">右栏</div></div>' });
  editor.BlockManager.add('3col', { label: '三栏', category: '布局', content: '<div style="display:flex;gap:16px"><div style="flex:1;min-height:64px;padding:14px;background:#f0f2f6;border-radius:8px">栏1</div><div style="flex:1;min-height:64px;padding:14px;background:#f0f2f6;border-radius:8px">栏2</div><div style="flex:1;min-height:64px;padding:14px;background:#f0f2f6;border-radius:8px">栏3</div></div>' });
  editor.BlockManager.add('divider', { label: '分隔线', category: '布局', content: '<hr style="border:none;border-top:1px solid #e0e0e0;margin:16px 0">' });

  // ---------- 2. 全局状态 ----------
  const state = { relPath: null, source: null, headHtml: '', trailingScripts: '', fileHandle: null };

  // ---------- 3. DOM 引用 ----------
  const $ = (id) => document.getElementById(id);
  const fileInput = $('file-input');
  const treeEl = $('tree');
  const treePathEl = $('tree-path');
  const currentFileEl = $('current-file');
  const emptyHint = $('empty-hint');
  const sidebarEl = $('sidebar');
  const btnSave = $('btn-save');

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function updateCurrentFile(text) {
    currentFileEl.textContent = text || '未打开文件';
    emptyHint.style.display = 'none';
  }

  // ---------- 4. 把完整 HTML 解析并载入编辑器 ----------
  function loadHtmlIntoEditor(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const head = doc.head.cloneNode(true);
    let css = '';
    head.querySelectorAll('style').forEach((s) => { css += s.textContent + '\n'; s.remove(); });
    state.headHtml = head.outerHTML;
    const body = doc.body.cloneNode(true);
    const scripts = [];
    body.querySelectorAll('script').forEach((s) => { scripts.push(s.outerHTML); s.remove(); });
    state.trailingScripts = scripts.join('\n');
    editor.setComponents(body.innerHTML);
    editor.setStyle(css);
  }

  function assembleFullHtml() {
    const css = editor.getCss();
    let bodyHtml = editor.getHtml();
    if (state.trailingScripts) bodyHtml += '\n' + state.trailingScripts;
    const newStyle = '<style>\n' + css + '\n</style>';
    let head = state.headHtml || '<head></head>';
    if (head.includes('</head>')) head = head.replace('</head>', newStyle + '\n</head>');
    else head += newStyle;
    return '<!DOCTYPE html>\n<html lang="zh-CN">\n' + head + '\n<body>\n' + bodyHtml + '\n</body>\n</html>';
  }

  // ---------- 5. 打开文件 ----------
  // 5a. 打开服务器文件（仅局域网）
  async function openServerFile(absPath) {
    try {
      const r = await fetch('/api/editor/file?path=' + encodeURIComponent(absPath));
      const data = await r.json();
      if (!data.ok) return toast('打开失败：' + data.error);
      loadHtmlIntoEditor(data.content);
      state.relPath = absPath;
      state.source = 'server';
      updateCurrentFile('服务器：' + absPath);
      toast('已打开 ' + absPath);
    } catch (e) { toast('打开失败：' + e.message); }
  }

  // 5b. 打开本机文件（<input type=file> 回退，供不支持 File System Access API 的浏览器使用）

  // ---------- 6. 服务器文件树（复用 /api/editor/tree，绝对路径） ----------
  async function loadTree(rel) {
    try {
      const r = await fetch('/api/editor/tree?path=' + encodeURIComponent(rel || ''));
      const data = await r.json();
      if (!data.ok) return toast('列举失败：' + data.error);
      renderTree(data);
    } catch (e) { toast('列举失败：' + e.message); }
  }

  function renderTree(data) {
    treePathEl.textContent = data.current ? data.current : '盘符';
    let html = '';
    if (data.parent !== null && data.parent !== undefined) {
      html += `<div class="tree-item" data-nav="dir" data-path="${escapeAttr(data.parent)}"><span class="ico">${ICON.cornerUp}</span><span class="label">..</span></div>`;
    }
    (data.drives || []).forEach((d) => {
      html += `<div class="tree-item dir" data-nav="dir" data-path="${escapeAttr(d)}"><span class="ico">${ICON.drive}</span><span class="label">${escapeHtml(d)}</span></div>`;
    });
    (data.dirs || []).forEach((d) => {
      html += `<div class="tree-item dir" data-nav="dir" data-path="${escapeAttr(d.path)}"><span class="ico">${ICON.folder}</span><span class="label">${escapeHtml(d.name)}</span></div>`;
    });
    (data.files || []).forEach((f) => {
      const sel = state.relPath === f.path ? ' selected' : '';
      html += `<div class="tree-item file html${sel}" data-nav="file" data-path="${escapeAttr(f.path)}"><span class="ico">${ICON.fileCode}</span><span class="label">${escapeHtml(f.name)}</span></div>`;
    });
    if (!html) html = '<div class="tree-item" style="color:var(--faint)">无 HTML 文件</div>';
    treeEl.innerHTML = html;
    treeEl.querySelectorAll('.tree-item').forEach((el) => {
      el.addEventListener('click', () => {
        const nav = el.getAttribute('data-nav');
        const p = el.getAttribute('data-path');
        if (nav === 'dir') loadTree(p);
        else if (nav === 'file') openServerFile(p);
      });
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/'/g, '&#39;'); }

  function basename(p) { return String(p).split(/[\\/]/).pop(); }

  // ---------- 7. 保存 / 预览 / 下载 / 分享 ----------
  // 检测浏览器是否支持 File System Access API（Chrome/Edge 桌面版支持，可直接写回客户端原文件）
  const fsAccessSupported = typeof window.showOpenFilePicker === 'function';

  // 用 File System Access API 打开本机文件（拿到可写句柄，保存时直接覆盖原文件）
  async function openLocalFileWithPicker() {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: 'HTML 文件', accept: { 'text/html': ['.html', '.htm'] } }],
        multiple: false
      });
      const file = await handle.getFile();
      const content = await file.text();
      loadHtmlIntoEditor(content);
      state.relPath = null;
      state.source = 'local';
      state.fileHandle = handle;
      updateCurrentFile('本机：' + file.name);
      toast('已打开本机文件 ' + file.name);
    } catch (e) {
      if (e && e.name === 'AbortError') return; // 用户取消，不提示
      toast('打开文件失败：' + e.message);
    }
  }

  // 旧方式：<input type=file>（不支持 FSA 的浏览器回退；无法直接写回，只能下载）
  fileInput.addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      loadHtmlIntoEditor(reader.result);
      state.relPath = null;
      state.source = 'local';
      state.fileHandle = null;
      updateCurrentFile('本机：' + f.name);
      toast('已打开本机文件 ' + f.name + '（此浏览器不支持直接覆盖，可用下载）');
    };
    reader.readAsText(f);
    fileInput.value = '';
  });

  // 保存覆盖到客户端本机文件（通过 File System Access API 的可写句柄）
  async function saveToLocalHandle() {
    if (!state.fileHandle) return false;
    const full = assembleFullHtml();
    try {
      const writable = await state.fileHandle.createWritable();
      await writable.write(full);
      await writable.close();
      toast('已保存覆盖本机文件 ' + state.fileHandle.name);
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return true; // 用户拒绝，不报错
      toast('保存到本机失败：' + e.message);
      return false;
    }
  }

  $('btn-open-file').addEventListener('click', () => {
    if (fsAccessSupported) openLocalFileWithPicker();
    else fileInput.click();
  });

  btnSave.addEventListener('click', async () => {
    // 1) 本机文件 + 可写句柄（File System Access API）：直接覆盖客户端原文件
    if (state.source === 'local' && state.fileHandle) {
      await saveToLocalHandle();
      return;
    }
    // 2) 服务器文件（仅局域网）：写回服务器磁盘
    if (state.source === 'server' && state.relPath) {
      const full = assembleFullHtml();
      try {
        const r = await fetch('/api/editor/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: state.relPath, content: full }),
        });
        const data = await r.json();
        if (data.ok) toast('已保存覆盖 ' + state.relPath);
        else toast('保存失败：' + data.error);
      } catch (e) { toast('保存失败：' + e.message); }
      return;
    }
    // 3) 本机文件但浏览器不支持 FSA：无法写回，引导下载
    toast('此浏览器不支持直接覆盖本机文件，请用「下载」保存为 .html（Chrome/Edge 可直接覆盖）');
  });

  $('btn-preview').addEventListener('click', () => {
    const full = assembleFullHtml();
    const w = window.open('', '_blank');
    if (!w) return toast('预览被浏览器拦截，请允许弹出窗口');
    w.document.open();
    w.document.write(full);
    w.document.close();
  });

  $('btn-export').addEventListener('click', () => {
    const full = assembleFullHtml();
    const blob = new Blob([full], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = basename(state.relPath || 'export') + '.html';
    a.click();
    toast('已下载 HTML 文件到本机');
  });

  // ---------- 7b. 生成分享链接（弹窗：标题/密码/有效期，复用主分享页逻辑） ----------
  const shareModal = $('share-modal');
  let shareBusy = false;

  function openShareModal() {
    if (!state.source) {
      return toast('请先打开一个 HTML 文件再分享');
    }
    $('share-title').value = '';
    $('share-password').value = '';
    $('share-expire').value = '0';
    $('share-hint').textContent = state.source === 'server'
      ? '将按当前服务器文件路径生成链接；同一路径已有分享则复用原链接。'
      : '将把当前编辑内容上传到服务器沙盒并生成外网链接。';
    $('share-confirm').disabled = false;
    $('share-confirm').textContent = '确认生成';
    shareModal.classList.remove('hidden');
    setTimeout(() => $('share-title').focus(), 50);
  }
  function closeShareModal() { shareModal.classList.add('hidden'); }

  async function confirmShare() {
    if (shareBusy) return;
    const title = $('share-title').value.trim();
    const password = $('share-password').value;
    const expireHours = parseInt($('share-expire').value, 10) || 0;
    const btn = $('share-confirm');
    shareBusy = true;
    btn.disabled = true; btn.textContent = '生成中…';
    try {
      let data;
      if (state.source === 'server' && state.relPath) {
        // 服务器文件：先保存当前编辑内容到磁盘，再按本地路径创建/复用分享（同路径复用原链接）
        const full = assembleFullHtml();
        const sv = await fetch('/api/editor/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: state.relPath, content: full })
        });
        const svData = await sv.json();
        if (!svData.ok) throw new Error('保存失败：' + svData.error);
        const r = await fetch('/api/shares', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filePath: state.relPath, title, password, expireHours })
        });
        data = await r.json();
        if (!data.ok) throw new Error(data.error || '生成失败');
        data = { ...data, url: data.share && data.share.url };
      } else {
        // 客户端本机文件：上传当前编辑内容到沙盒生成链接
        const full = assembleFullHtml();
        const name = basename(state.relPath || 'edited') + '.html';
        const file = new File([full], name, { type: 'text/html' });
        const fd = new FormData();
        fd.append('files', file);
        if (title) fd.append('title', title);
        if (password) fd.append('password', password);
        fd.append('expireHours', String(expireHours));
        const r = await fetch('/api/editor/publish', { method: 'POST', body: fd });
        data = await r.json();
      }
      closeShareModal();
      if (data.ok && data.url) {
        try { await navigator.clipboard.writeText(data.url); } catch (e) {}
        window.prompt(
          data.reused ? '该文件已有分享，已复用原链接（已复制）：' : '分享链接（已复制到剪贴板）：',
          data.url
        );
        toast(data.reused ? '已复用原有分享链接' : '已生成分享链接');
      } else if (data.ok) {
        toast('已生成分享，但未配置外网域名，请在管理端设置域名后获取链接');
      } else {
        toast('发布失败：' + (data.error || '未知错误'));
      }
    } catch (e) {
      toast('发布失败：' + e.message);
    } finally {
      shareBusy = false;
      btn.disabled = false; btn.textContent = '确认生成';
    }
  }

  $('btn-share').addEventListener('click', openShareModal);
  $('share-close').addEventListener('click', closeShareModal);
  $('share-cancel').addEventListener('click', closeShareModal);
  $('share-confirm').addEventListener('click', confirmShare);
  shareModal.addEventListener('click', (e) => { if (e.target === shareModal) closeShareModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !shareModal.classList.contains('hidden')) closeShareModal();
    if (e.key === 'Enter' && !shareModal.classList.contains('hidden')) confirmShare();
  });

  // 撤销 / 重做
  $('btn-undo').addEventListener('click', () => editor.runCommand('core:undo'));
  $('btn-redo').addEventListener('click', () => editor.runCommand('core:redo'));

  // ---------- 8. 配色替换 ----------
  const colorModal = $('color-modal');
  $('btn-colors').addEventListener('click', () => {
    const colors = extractColors();
    const grid = $('color-grid');
    if (!colors.length) { grid.innerHTML = '<div style="color:#9aa1ad">当前文件中未检测到颜色值。</div>'; }
    else {
      grid.innerHTML = colors.map((c) => `<div class="color-swatch" data-color="${c}" style="background:${c}" title="${c}"></div>`).join('');
      grid.querySelectorAll('.color-swatch').forEach((sw) => {
        sw.addEventListener('click', () => { $('old-color').value = sw.getAttribute('data-color'); });
      });
    }
    colorModal.classList.remove('hidden');
  });
  $('color-close').addEventListener('click', () => colorModal.classList.add('hidden'));
  colorModal.addEventListener('click', (e) => { if (e.target === colorModal) colorModal.classList.add('hidden'); });

  $('btn-replace-color').addEventListener('click', () => {
    const oldC = $('old-color').value.trim().toLowerCase();
    const newC = $('new-color').value.trim();
    if (!oldC) return toast('请填写旧色');
    let css = editor.getCss();
    if (!css.includes(oldC)) return toast('当前样式中未找到该颜色');
    css = css.split(oldC).join(newC);
    editor.setStyle(css);
    toast('已替换 ' + oldC + ' → ' + newC);
  });

  function extractColors() {
    const css = editor.getCss() || '';
    const set = new Set();
    const re = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
    let m;
    while ((m = re.exec(css)) !== null) set.add(m[0].toLowerCase());
    return [...set];
  }

  // ---------- 9. 启动：检测模式（局域网=完整；远程=仅本机文件） ----------
  (async function init() {
    let canBrowse = true;
    try {
      const r = await fetch('/api/session');
      const s = await r.json();
      canBrowse = !!s.canBrowse;
    } catch (e) { canBrowse = true; }

    if (!canBrowse) {
      // 远程客户端模式：隐藏服务器磁盘浏览；可打开本机文件并直接覆盖（FSA）或下载/分享
      sidebarEl.hidden = true;
      btnSave.style.display = '';
      // 保留按钮内 SVG 图标，只改文字
      $('btn-open-file').innerHTML = ICON.folderOpen + ' 打开本机文件';
      emptyHint.style.display = '';
      emptyHint.innerHTML =
        '<div class="empty-icon">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2Z"/></svg>' +
        '</div>' +
        '<div class="empty-text">点击「打开本机文件」选择 HTML</div>' +
        '<div class="empty-sub">编辑后可直接保存覆盖（Chrome / Edge）</div>';
      if (!fsAccessSupported) {
        toast('远程模式：当前浏览器不支持直接覆盖，可用「下载」保存');
      } else {
        toast('远程模式：打开本机 HTML 后可直接保存覆盖原文件');
      }
    } else {
      // 局域网/本机模式：显示服务器文件树，隐藏"打开本机文件"入口
      sidebarEl.hidden = false;
      $('btn-open-file').style.display = 'none';
      emptyHint.style.display = '';
      emptyHint.innerHTML =
        '<div class="empty-icon">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>' +
        '</div>' +
        '<div class="empty-text">从左侧文件树选择一个 HTML 文件</div>' +
        '<div class="empty-sub">支持可视化编辑与保存覆盖</div>';
      loadTree('');
    }
  })();
})();
