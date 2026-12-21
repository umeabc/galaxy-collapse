import { mountPost } from './post-editor.js';
import { mountAtlas } from './atlas-editor.js';

function imageUrl(src) {
  try {
    const url = new URL(src, 'https://www.gamekee.com/');
    if (!src || !/^(?:https?:)?\/\//i.test(src) || !/(^|\.)(gamekee|hdslb|bilibili)\.com$/.test(url.hostname) || url.port || url.username || url.password) return '';
    url.protocol = 'https:';
    return `/api/proxy/image?url=${encodeURIComponent(url.href)}`;
  } catch { return ''; }
}

// 旧 HTML 帖按原文保留，绝不把远端 HTML 作为本地页面执行。
function mountLegacy(root, { html, upload, onChange, toast }) {
  root.innerHTML = `<div class="field gk-legacy"><label>旧版 HTML 源码</label><textarea rows="24" spellcheck="false" aria-label="HTML 正文"></textarea>
    <div class="actions">插图对齐<select aria-label="插图对齐"><option value="center">居中</option><option value="left">左对齐</option><option value="right">右对齐</option></select>
    <label>选图后立即上传并在光标处插入 <input type="file" accept="image/png,image/jpeg,image/gif,image/webp"></label></div></div>`;
  const area = root.querySelector('textarea');
  area.value = html;
  area.oninput = onChange;
  root.querySelector('input').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const { src, width } = await upload(file);
      area.setRangeText(`<p style="text-align:${root.querySelector('select').value}"><img src="${src}" width="${width}" alt=""></p>`, area.selectionStart, area.selectionEnd, 'end');
      onChange();
    } catch (error) { toast(error.message, 'error'); }
    finally { e.target.value = ''; }
  };
  return { read: () => area.value };
}

export function mountRemoteEditor(view, { kind, api, esc, toast, publications, alias }) {
  const atlas = kind === 'atlas';
  const label = atlas ? '图鉴' : '帖子';
  const initial = new URLSearchParams(location.hash.split('?')[1]).get('id');
  const shortcuts = atlas ? (alias === 'ba' ? [[743689, '新图鉴', '测试图鉴'], [680448, '志美子（魔法）', '正式图鉴']] : []) :
    publications.slice(0, 8).map(p => [p.content_id, p.draft_title, '已发布']);
  view.innerHTML = `<section class="gk-editor">
    <div class="page-head"><div><h1>${label}编辑器</h1><p>${atlas ? '按首列名称定位，直接在图鉴中修改文字和图片。' : '读取 GameKee 原帖，编辑排版和图片，不会另发新帖。'}</p></div></div>
    <form class="gk-address"><input type="text" class="search-input" required autocomplete="off" aria-label="${label}地址或 ID" placeholder="粘贴 https://www.gamekee.com/${esc(alias)}/… 或输入数字 ID"><button type="submit" class="btn primary">读取${label}</button></form>
    <div class="notice" role="status" hidden></div>
    <div class="gk-start">${shortcuts.length ? `<h2>${atlas ? '打开图鉴' : '最近发布'}</h2>${shortcuts.map(([id, title, type]) => `<button type="button" data-open-id="${esc(id)}"><span class="badge ${id === 743689 ? 'ok' : ''}">${type}</span><strong>${esc(title)}</strong><small>#${esc(id)}</small></button>`).join('')}` : ''}</div>
    <div class="gk-desk" hidden></div><dialog class="gk-dialog gk-check"></dialog>
  </section>`;
  const root = view.firstElementChild, $ = selector => root.querySelector(selector);
  const desk = $('.gk-desk'), notice = $('.notice'), dialog = $('.gk-check'), form = $('.gk-address');
  const address = form.querySelector('input');
  let doc = null, nodes, title, changes, component, busy = false, uploads = 0, modified = false, unverified = false;
  const dirty = () => modified || uploads > 0 || (busy && !!doc);
  const localKey = () => `gc-edit:${kind}:${doc.id}`;
  const message = (text, cls = 'danger') => {
    notice.textContent = text;
    notice.className = `notice ${cls}`;
    notice.hidden = !text;
    if (text) notice.scrollIntoView({ block: 'nearest' });
  };
  function snapshot() {
    return { kind, revision: doc.revision, title: title.value.trim(), ...(atlas ? { changes: [...changes.values()] } :
      doc.editorType === 1 ? { nodes } : { html: component.read() }) };
  }
  function sync() {
    form.querySelector('button').disabled = busy || uploads > 0;
    address.disabled = busy || uploads > 0;
    $('.gk-start').inert = busy;
    desk.inert = busy;
    if (!doc) return;
    const titleChanged = title.value.trim() !== doc.title;
    const bodyChanged = atlas ? changes.size > 0 : doc.editorType === 1 ? JSON.stringify(nodes) !== JSON.stringify(doc.nodes) : doc.html !== component.read();
    modified = titleChanged || bodyChanged;
    $('[data-status]').textContent = busy ? '处理中…' : uploads ? '上传图片中…' : unverified ? '等待核对' : modified ?
      (atlas ? `已修改 ${changes.size + Number(titleChanged)} 项` : '有未保存修改') : '与远端一致';
    $('[data-check]').disabled = !modified || busy || uploads > 0 || unverified || !title.value.trim();
    $('[data-stash]').disabled = !modified || busy || uploads > 0;
  }
  async function upload(file) {
    if (file.size > 30 * 1024 * 1024) throw new Error('图片超过单张 30 MiB 限制');
    uploads++; sync();
    try { return await api('/api/gamekee/editor/image', { method: 'POST', body: file }); }
    finally { uploads--; sync(); }
  }
  function mount(next, local = null) {
    doc = next;
    unverified = false;
    changes = new Map((local?.changes || []).map(c => [c.key, c]));
    nodes = doc.nodes ? structuredClone(local?.nodes || doc.nodes) : null;
    $('.gk-start').hidden = true;
    $('.page-head').hidden = true;
    desk.hidden = false;
    desk.innerHTML = `<div class="gk-titlebar"><div class="gk-title"><div class="actions"><a href="${esc(doc.url)}" target="_blank" rel="noopener noreferrer">${atlas ? doc.id === 743689 ? '测试图鉴' : '在线图鉴' : '原帖'} #${doc.id} ↗</a>
      <span>${doc.updatedAt ? esc(new Date(doc.updatedAt * 1000).toLocaleString('zh-CN', {hour12:false})) : ''}</span></div>
      <input aria-label="页面标题" title="GameKee 页面标题，与角色名称分开保存"></div>
      <div class="actions"><span data-status role="status"></span><button class="btn sm" data-stash>暂存本机</button><button class="btn sm" data-recover hidden>恢复暂存</button>
      <button class="btn primary" data-check>核对并保存</button></div></div>
      <div class="gk-receipt" hidden><span>已上传</span><input type="text" readonly aria-label="最近上传的图片地址"><button type="button" class="btn sm" data-copy-url>复制地址</button></div>
      <div class="gk-content"></div>`;
    title = $('.gk-title input');
    title.value = local?.title ?? doc.title;
    title.oninput = sync;
    const receipt = $('.gk-receipt'), url = receipt.querySelector('input');
    $('[data-copy-url]').onclick = async () => {
      try { await navigator.clipboard.writeText(url.value); toast('图片地址已复制', 'ok'); }
      catch { url.select(); toast('已选中地址，请按 Ctrl+C 复制'); }
    };
    const options = { doc, changes, nodes, html: local?.html ?? doc.html, onChange: sync,
      upload: async file => {
        const result = await upload(file);
        url.value = result.url;
        receipt.hidden = false;
        return result;
      }, imageUrl, toast, esc };
    component = (atlas ? mountAtlas : doc.editorType === 1 ? mountPost : mountLegacy)($('.gk-content'), options);
    const recover = $('[data-recover]');
    try { recover.hidden = !localStorage.getItem(localKey()); } catch { /* 本机存储不可用不影响编辑 */ }
    recover.onclick = () => {
      try {
        const saved = JSON.parse(localStorage.getItem(localKey()));
        if (saved?.revision !== doc.revision) {
          dialog.innerHTML = `<header><h3>远端已变化，不能直接套用暂存</h3><button type="button" class="btn sm" data-cancel>关闭</button></header><div class="gk-body"><p>请对照当前原文，手动复制仍需保留的内容。</p><div class="gk-stash"></div></div>`;
          const notes = dialog.querySelector('.gk-stash');
          const values = atlas ? (saved?.changes || []).map(c => `${saved.labels?.[c.key] || c.key}\n${[].concat(c.value).join('\n')}`) :
            [saved?.html || (saved?.nodes || []).map(function flatten(n) { return n.text ?? n.src ?? (n.children || []).map(flatten).join(''); }).join('\n')];
          notes.textContent = [saved?.title, ...values].join('\n\n');
          dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
          dialog.showModal();
          return;
        }
        if (!modified || confirm('用暂存内容替换当前本地修改？')) mount(doc, saved);
      } catch { message('无法读取本机暂存'); }
    };
    $('[data-stash]').onclick = () => {
      try {
        const local = snapshot();
        if (atlas) local.labels = Object.fromEntries([...changes.keys()].map(key => [key,component.describe(key)]));
        localStorage.setItem(localKey(), JSON.stringify(local));
        recover.hidden = false;
        toast('已暂存在当前浏览器，未提交 GameKee', 'ok');
      } catch { message('浏览器存储空间不足或不可用，请勿关闭页面'); }
    };
    $('[data-check]').onclick = review;
    sync();
  }

  async function open(target) {
    if (busy || uploads || (modified && !confirm('重新读取会丢弃未暂存的修改，确定继续？'))) return;
    busy = true; sync(); message('正在读取 GameKee…', 'info');
    try {
      const next = await api('/api/gamekee/editor/open', { method: 'POST', body: { kind, target } });
      if (!root.isConnected) return;
      mount(next);
      address.value = doc.url;
      history.replaceState(null, '', `#/${kind}?id=${doc.id}`);
      message('');
    } catch (error) { message(error.message); }
    finally { busy = false; sync(); }
  }

  function review() {
    const data = snapshot();
    const show = value => {
      if (Array.isArray(value)) return value.map(show).join('');
      const url = imageUrl(value);
      return url && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(value) ? `<img src="${esc(url)}" alt="图片">` : esc(value || '（空）');
    };
    const diff = (name, a, b) => `<div class="gk-diff"><strong>${esc(name)}</strong><del>${show(a)}</del><ins>${show(b)}</ins></div>`;
    let content = data.title !== doc.title ? diff('页面标题', doc.title, data.title) : '';
    if (atlas) {
      const byKey = new Map([...doc.atlas.baseData, ...doc.atlas.styleData.flatMap(s => s.data)].flat().map(c => [c.key, c]));
      for (const edit of changes.values()) content += diff(component.describe(edit.key), byKey.get(edit.key).value, edit.value);
    } else if (nodes) {
      const describe = n => n && JSON.stringify(n, (key, val) => key === 'key' ? undefined : val);
      const summary = n => {
        if (!n) return '（无）';
        if (n.type === 'image') return `图片 ${n.isAdaptive ? '自适应' : n.style?.width || ''} ${n.alt || ''} ${n.src}`;
        if (n.text != null) return n.bold ? `【粗体】${n.text}` : n.text;
        return `${n.title || ''}${(n.children || []).map(summary).join('')}${n.type === 'link' ? ` (${n.url})` : ''}`;
      };
      const outline = n => n ? `${n.type} · ${n.textAlign || 'start'}　${summary(n).slice(0, 220)}` : '';
      const labels = [];
      for (let i = 0; i < Math.max(nodes.length, doc.nodes.length); i++) {
        if (describe(nodes[i]) === describe(doc.nodes[i])) continue;
        labels.push(diff(`第 ${i+1} 块（含排版）`, outline(doc.nodes[i]), outline(nodes[i])));
      }
      content += labels.slice(0, 15).join('') + (labels.length > 15 ? `<p>共 ${labels.length} 个位置有变化，以上展示前 15 个。</p>` : '');
    } else if (data.html !== doc.html) content += diff('HTML 正文', doc.html, data.html);
    dialog.innerHTML = `<header><h3>核对${label}修改</h3><button type="button" class="btn sm" data-cancel>继续编辑</button></header>
      <div class="gk-body"><p class="notice ${atlas && doc.id !== 743689 ? 'warn' : 'info'}">将直接更新${atlas && doc.id === 743689 ? '测试图鉴' : '线上原文'} #${doc.id}「${esc(doc.title)}」，不会另发新帖。</p>${content}</div>
      <footer><button type="button" class="btn accent" data-submit>确认更新 #${doc.id}</button></footer>`;
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    dialog.querySelector('[data-submit]').onclick = () => { dialog.close(); save(data); };
    dialog.showModal();
  }
  async function save(data) {
    if (busy || uploads || unverified) return;
    busy = true; sync(); message('正在比对版本、保存并回读…', 'info');
    try {
      const result = await api(`/api/gamekee/editor/${doc.id}/save`, { method: 'POST', body: data });
      if (!root.isConnected) return;
      if (!result.verified) {
        unverified = true;
        return message('GameKee 已接收，回读尚未一致。请打开原文核对，保留本地修改后重新读取，不要重复提交。', 'warn');
      }
      try { if (JSON.parse(localStorage.getItem(localKey()))?.revision === data.revision) localStorage.removeItem(localKey()); } catch { /* 可选 */ }
      mount(result.document);
      message(`已保存并回读确认 #${doc.id}。`, 'ok');
    } catch (e) {
      unverified = !e.code || ['EDITOR_UNKNOWN_RESULT','EDITOR_CONFLICT'].includes(e.code);
      message(e.code ? e.message : '连接中断，保存结果未知。请保留本地修改并核对原文。');
    } finally { busy = false; sync(); }
  }
  form.onsubmit = e => { e.preventDefault(); open(address.value); };
  for (const btn of root.querySelectorAll('[data-open-id]')) btn.onclick = () => open(btn.dataset.openId);
  root.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && doc && !root.querySelector('dialog[open]')) {
      e.preventDefault(); $('[data-stash]').click();
    }
  });
  if (initial) { address.value = initial; open(initial); }
  return { dirty };
}
