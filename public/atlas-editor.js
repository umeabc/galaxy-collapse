import { changeFor, mapAtlas, sections } from './atlas-map.js';
import { atlasView } from './atlas-view.js';

const mediaNames = { image: '图片', imageset: '图集', audio: '音频', video: '视频' };
const mediaPattern = /^(?:https:)?\/\/cdnimg[\w-]*\.gamekee\.com\/[\w%./?&=+#@,~-]+$/i;

export function mountAtlas(root, { doc, changes, onChange, upload, imageUrl, toast, esc }) {
  const map = mapAtlas(doc.atlas, doc.bindings);
  const placements = new Map();
  let page = 0, preview = false, selected = null, drawing = 0, artwork = '回忆大厅';
  const $ = selector => root.querySelector(selector);
  const value = ref => ref && (changes.get(ref.cell.key)?.value ?? ref.cell.value);
  const display = ref => value(ref) || '';
  const keyOf = element => element?.closest('[data-ak]')?.dataset.ak;
  const fieldDom = key => [...root.querySelectorAll('[data-ak]')].filter(el => el.dataset.ak === key);
  const describe = ref => {
    const place = placements.get(ref.cell.key);
    const suffix = place && place.name && !ref.name.includes(place.name) ? ` · ${place.name}` : '';
    return `${ref.name}${suffix} · ${ref.position} · ${ref.ids.length ? `绑定 ${ref.ids.join(' / ')}` : '未绑定，原站可能不展示'}`;
  };
  const picture = (src, name) => imageUrl(src) ? `<img src="${esc(imageUrl(src))}" alt="${esc(name)}" loading="lazy" draggable="false">` : '';

  function field(ref, name, mode = 'text', cls = '') {
    if (!ref) return '';
    const key = ref.cell.key;
    const val = display(ref);
    const locked = ref.locked || mode !== ref.type;
    if (!placements.has(key)) placements.set(key, { ref, name, page: drawing, mode });
    const hint = `${name} · ${describe(ref)}${locked ? ' · 只读' : ''}`;
    const common = `data-ak="${esc(key)}" title="${esc(hint)}" aria-label="${esc(name)}" class="ba-value ${cls} ${changes.has(key) ? 'ba-changed' : ''}${locked ? ' ba-fixed' : ''}"`;
    if (mode === 'text') {
      return `<span ${common} data-empty="${esc(name)}"${locked || preview ? '' : ' contenteditable="plaintext-only" role="textbox" spellcheck="false"'}>${esc(val)}</span>`;
    }
    const link = typeof val === 'string' && mediaPattern.test(val);
    const type = mediaNames[mode];
    let inner;
    if (mode === 'image') inner = picture(val, name);
    if (mode === 'imageset' && Array.isArray(val)) inner = val.map(src => picture(src, name)).join('');
    if (mode === 'audio' || mode === 'video') inner = link ? `${type}地址` : '';
    const control = `<button type="button" ${common} data-media="${mode}" ${locked || preview ? 'disabled' : ''}>${inner || `<span class="ba-empty">＋ ${esc(name)}</span>`}</button>`;
    if (!link || !['audio', 'video'].includes(mode)) return control;
    return `<span class="ba-play"><${mode} controls preload="none" src="${esc(val.replace(/^\/\//, 'https://'))}"></${mode}>${control}</span>`;
  }

  function view(index) {
    drawing = index;
    return atlasView(index, { map, field, value, esc, preview });
  }
  // 登记所有展示位置供跨页搜索，但只挂载当前页，不预加载整本图鉴的图片。
  sections.forEach((_, index) => view(index));
  root.innerHTML = `<div class="ba-tools">
    <div class="ba-find"><input class="search-input" type="search" aria-label="按首列定位" placeholder="按首列或内容查找，如 普通技能 LV5" autocomplete="off"><div class="ba-results" hidden></div></div>
    <div class="ba-location" aria-live="polite"></div><button type="button" class="btn sm" data-reset hidden>还原此项</button>
    <button type="button" class="btn sm" data-preview>只看成品</button></div>
    <div class="ba-stage"><div class="ba-pages">${sections.map((n, i) => `<button type="button" data-page-index="${i}">${n}</button>`).join('')}</div>
      <div class="ba-visual"><div class="ba-character"></div><div class="ba-copy"></div></div>
    </div><dialog class="gk-dialog ba-dialog"></dialog>`;
  const search = $('.ba-find input'), results = $('.ba-results'), location = $('.ba-location');
  const scene = $('.ba-copy'), stage = $('.ba-stage');

  function locate(ref) {
    selected = ref;
    for (const el of root.querySelectorAll('.ba-target')) el.classList.remove('ba-target');
    if (ref) for (const el of fieldDom(ref.cell.key)) el.classList.add('ba-target');
    location.textContent = ref ? `首列：${describe(ref)}` : '点击文字直接改，点击图片替换。灰色首列只定位，不改写。';
    location.title = ref ? `字段键 ${ref.cell.key}` : '';
    $('[data-reset]').hidden = !ref || !changes.has(ref.cell.key);
  }

  function render() {
    stage.classList.toggle('ba-preview', preview);
    stage.classList.toggle('ba-growth', page === 4);
    $('[data-preview]').textContent = preview ? '继续编辑' : '只看成品';
    for (const el of root.querySelectorAll('[data-page-index]')) el.setAttribute('aria-pressed', String(+el.dataset.pageIndex === page));
    scene.innerHTML = view(page);
    const art = map.byLabel(artwork, artwork === '回忆大厅' ? 1 : 2);
    const source = hasImage(art) ? art : map.byLabel('立绘1', 2);
    const options = ['回忆大厅', ...groupArt()].filter(n => hasImage(map.byLabel(n, n === '回忆大厅' ? 1 : 2)));
    $('.ba-character').innerHTML = `${imgPanel(source)}${options.length > 1 ? `<div class="ba-art-pick">${options.map(n => `<button type="button" data-art="${esc(n)}" aria-pressed="${source?.label === n}">${esc(n)}</button>`).join('')}</div>` : ''}`;
    locate(null);
  }
  function groupArt() { return map.group('立绘').map(r => r.label).filter(n => /^立绘\d+$/.test(n)); }
  function hasImage(ref) { return ref && imageUrl(display(ref)); }
  function imgPanel(ref) {
    if (!ref) return '';
    return field(ref, `更换${ref.label}`, 'image', `ba-art ${ref.label === '回忆大厅' ? 'ba-cover' : ''}`);
  }

  function record(ref, edit) {
    const key = ref.cell.key;
    if (edit) changes.set(key, edit); else changes.delete(key);
    for (const el of fieldDom(key)) {
      el.classList.toggle('ba-changed', Boolean(edit));
      if (!el.dataset.media && el !== document.activeElement) el.textContent = display(ref);
    }
    $('[data-reset]').hidden = !selected || !changes.has(selected.cell.key);
    onChange();
  }

  function restoreView(ref) {
    const scroll = window.scrollY;
    const open = [...scene.querySelectorAll('details')].map(d => d.open);
    const ranks = new Map([...scene.querySelectorAll('.ba-levels')].map(g => [g.querySelector('[data-ak]')?.dataset.ak, g.querySelector('[aria-pressed="true"]')?.dataset.level]));
    render();
    scene.querySelectorAll('details').forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
    scene.querySelectorAll('.ba-levels').forEach(g => {
      const rank = ranks.get(g.querySelector('[data-ak]')?.dataset.ak);
      if (rank !== undefined) setLevel(g, rank);
    });
    locate(ref);
    window.scrollTo(0, scroll);
  }

  function setLevel(group, level) {
    for (const el of group.querySelectorAll('[data-rank]')) el.hidden = el.dataset.rank !== level;
    for (const el of group.querySelectorAll('[data-level]')) el.setAttribute('aria-pressed', String(el.dataset.level === level));
  }

  function findFields() {
    const words = search.value.trim().toLowerCase().split(/\s+/);
    const hits = [...placements.values()].filter(({ ref, name, page }) => {
      const text = `${ref.name} ${name} ${sections[page]} ${ref.position} ${ref.ids.join(' ')} ${ref.cell.key} ${ref.cell.type === 'text' ? display(ref) : ''}`.toLowerCase();
      return words.every(w => text.includes(w));
    }).sort((a,b) => Number(b.ref.label.toLowerCase() === words[0]) - Number(a.ref.label.toLowerCase() === words[0]));
    results.innerHTML = hits.slice(0, 80).map(({ref, name, page, mode}) => `<button type="button" data-hit="${esc(ref.cell.key)}">
      <small>${sections[page]}　${esc(ref.name)}　${esc(ref.position)}</small><b>${esc(name)}</b>　${esc(mode === 'text' ? String(display(ref)).slice(0, 48) : mediaNames[mode])}</button>`).join('') || '<p>找不到展示项，请换一个首列名称或关键词。</p>';
    results.hidden = !search.value.trim();
  }

  function jump(key) {
    results.hidden = true;
    const entry = placements.get(key);
    if (!entry) return;
    if (page !== entry.page || preview) { page = entry.page; preview = false; render(); }
    const el = fieldDom(key).find(e => scene.contains(e)) || fieldDom(key)[0];
    if (!el) return;
    for (let p = el.parentElement; p && p !== stage; p = p.parentElement) {
      if (p.tagName === 'DETAILS') p.open = true;
      if (p.dataset.rank != null) setLevel(p.closest('.ba-levels'), p.dataset.rank);
    }
    locate(entry.ref);
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  }

  function editMedia(ref, mode) {
    const dialog = $('.ba-dialog');
    const isSet = mode === 'imageset', image = isSet || mode === 'image';
    const sources = isSet ? (Array.isArray(value(ref)) ? [...value(ref)] : []) : [display(ref)].filter(Boolean);
    dialog.innerHTML = `<header><h3>${esc(ref.name)}</h3><button class="btn sm" data-close>取消</button></header>
      <div class="gk-body"><p>${esc(describe(ref))}</p><div class="ba-media-list"></div>
      ${ref.alternatives ? `<p>同一行的备用素材，点击即可选用</p><div class="ba-presets">${ref.alternatives.map((src, i) => `<button type="button" data-alt="${i}">${picture(src, `备选 ${i + 1}`)}</button>`).join('')}</div>` : ''}
      <div class="field"><label for="ba-source">GameKee ${mediaNames[mode]}地址</label><input id="ba-source" placeholder="https://cdnimg-v2.gamekee.com/…" value="${esc(isSet || !mediaPattern.test(sources[0]) ? '' : sources[0])}"></div>
      ${isSet ? '<button class="btn sm" data-add>添加地址</button>' : ''}
      ${image ? '<p>选图或粘贴后立即上传到 GameKee，保存图鉴后才会更新页面。</p><input type="file" aria-label="上传图片" accept="image/png,image/jpeg,image/webp,image/gif">' : ''}
      <p class="ba-upload-note" role="status"></p></div><footer><button class="btn primary" data-apply>应用到预览</button></footer>`;
    const input = dialog.querySelector('#ba-source'), note = dialog.querySelector('.ba-upload-note');
    function paint() {
      dialog.querySelector('.ba-media-list').innerHTML = image ? sources.map((src, i) => `<div>${picture(src, ref.label)}<button class="btn sm" data-remove="${i}">移除</button></div>`).join('') : '';
    }
    function addSource() {
      const link = input.value.trim();
      if (link && !mediaPattern.test(link)) { note.textContent = '请使用 GameKee CDN 地址'; return false; }
      if (!isSet) sources.length = 0;
      if (link) sources.push(link);
      if (isSet) input.value = '';
      note.textContent = '';
      paint();
      return true;
    }
    let busy = false;
    async function pick(file) {
      if (!file || busy) return;
      busy = true;
      for (const el of dialog.querySelectorAll('button,input')) el.disabled = true;
      note.textContent = '上传中…';
      try {
        const result = await upload(file);
        input.value = result.src;
        if (addSource()) note.textContent = `已上传 ${result.width} × ${result.height}　${result.url}`;
      } catch (error) { note.textContent = error.message; }
      finally {
        busy = false;
        for (const el of dialog.querySelectorAll('button,input')) el.disabled = false;
      }
    }
    if (image) dialog.querySelector('[type=file]').onchange = e => pick(e.target.files[0]);
    dialog.onpaste = e => { if (image && e.clipboardData.files[0]) { e.preventDefault(); pick(e.clipboardData.files[0]); } };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onclick = e => {
      if (busy) return;
      const action = e.target.closest('button')?.dataset;
      if (!action) return;
      if (action.alt != null) { input.value = ref.alternatives[Number(action.alt)]; addSource(); }
      if (action.close != null) dialog.close();
      if (action.remove != null) { sources.splice(Number(action.remove), 1); if (!isSet) input.value = ''; paint(); }
      if (action.add != null) addSource();
      if (action.apply != null && addSource()) {
        const next = isSet ? sources : sources[0] || '';
        const type = !next && ref.cell.type === 'text' ? 'text' : mode;
        record(ref, changeFor(ref, next, type));
        dialog.close();
        restoreView(ref);
      }
    };
    paint(); dialog.showModal();
  }

  search.oninput = findFields;
  search.onfocus = findFields;
  search.onkeydown = event => {
    if (event.key === 'Escape') results.hidden = true;
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault(); // 焦点随后可能转移到插图按钮，不能再触发一次默认点击。
      if (!results.hidden) results.querySelector('button')?.click();
    }
  };
  root.addEventListener('focusout', e => { if (!$('.ba-find').contains(e.relatedTarget)) results.hidden = true; });
  stage.addEventListener('focusin', e => { if (keyOf(e.target)) locate(map.fields.get(keyOf(e.target))); });
  stage.addEventListener('input', e => {
    if (!e.target.isContentEditable) return;
    const ref = map.fields.get(keyOf(e.target));
    const text = e.target.innerText.replace(/\r/g, '').replace(/\n$/, '');
    record(ref, changeFor(ref, text));
  });
  root.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || button.closest('dialog')) return;
    const d = button.dataset;
    if (d.hit) jump(d.hit);
    if (d.pageIndex != null) { page = Number(d.pageIndex); artwork = page === 4 ? '立绘1' : '回忆大厅'; render(); }
    if (d.level != null) setLevel(button.closest('.ba-levels'), d.level);
    if (d.reset != null && selected) { record(selected, null); restoreView(selected); }
    if (d.preview != null) { preview = !preview; restoreView(null); }
    if (d.art) { artwork = d.art; restoreView(null); }
    if (d.media && !button.disabled) editMedia(map.fields.get(d.ak), d.media);
  });
  render();
  return { describe: key => describe(map.fields.get(key)), jump };
}
