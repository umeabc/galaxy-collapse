import {
  addLink, imageAddress, imageSize, insertInline, isParagraph, isRun, paragraph, pixels,
  resizeImage, splitParagraph, toggleBold, uploadedImage, webAddress,
} from './post-ops.js';

const icons = {
  bold: 'M6 4h8a4 4 0 0 1 0 8H6zm0 8h9a4 4 0 0 1 0 8H6z',
  link: 'M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  start: 'M3 5h18M3 10h11M3 15h18M3 20h11',
  center: 'M3 5h18M7 10h10M3 15h18M7 20h10',
  right: 'M3 5h18M10 10h11M3 15h18M10 20h11',
  up: 'M12 20V4m-7 7 7-7 7 7', down: 'M12 4v16m-7-7 7 7 7-7',
  prev: 'm15 5-7 7 7 7', next: 'm9 5 7 7-7 7', close: 'm6 6 12 12m0-12L6 18',
  image: 'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M16 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  add: 'M3 5h18M3 11h10M3 17h6m8-4v8m-4-4h8',
  remove: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  replace: 'M3 7h17l-4-4m5 14H4l4 4',
  preview: 'M3 9V3h6M15 3h6v6M3 15v6h6m6 0h6v-6',
};

function element(tag, cls = '', text = '') {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function button(title, icon, click, label = '') {
  const el = element('button', 'pe-btn');
  el.type = 'button';
  el.title = title;
  el.setAttribute('aria-label', title);
  if (icon) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', icons[icon]);
    svg.append(path);
    el.append(svg);
  }
  if (label) el.append(element('span', '', label));
  el.onclick = click;
  return el;
}

function input(type, label) {
  const el = element('input', 'pe-input');
  el.type = type;
  el.setAttribute('aria-label', label);
  return el;
}

function group(...controls) {
  const el = element('div', 'pe-group');
  el.append(...controls);
  return el;
}

function alignment(block) {
  if (block?.textAlign === 'end') return 'right';
  return ['center', 'right', 'justify'].includes(block?.textAlign) ? block.textAlign : 'start';
}

// One plain-text editing island per leaf. The browser never edits the Slate
// structure, nor does a paste get parsed back into marks, URLs or HTML.
function selectionOf(item) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!item.el.contains(range.startContainer) || !item.el.contains(range.endContainer)) return null;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(item.el);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return [start, start + range.toString().length];
}

function focusRun(item, [start, end] = [0, 0]) {
  item.el.focus({ preventScroll: true });
  const text = item.el.firstChild;
  const target = text?.nodeType === Node.TEXT_NODE ? text : item.el;
  const length = target.length || 0;
  window.getSelection().setBaseAndExtent(target, Math.min(start, length), target, Math.min(end, length));
}

function paintRun(el, run) {
  el.classList.toggle('pe-bold', !!run.bold);
  el.classList.toggle('pe-italic', !!run.italic);
  if (run.underline) el.style.textDecoration = 'underline';
  if (run.strike || run.strikethrough) el.style.textDecoration = 'line-through';
  const size = pixels(run.fontSize);
  if (size && size !== 18) el.style.fontSize = `${Math.min(2, Math.max(0.75, size / 18))}em`;
  for (const [mark, name] of [['color', '--pe-ink'], ['bgColor', '--pe-highlight']]) {
    const value = run[mark];
    if (typeof value === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d,.% ]+\))$/i.test(value) && CSS.supports('color', value)) {
      el.style.setProperty(name, value);
    }
  }
  el.toggleAttribute('data-pe-empty', !run.text);
}

/** Mount a disposable editor over the caller's working copy. All listeners
 * belong to the new subtree, including the file picker and dialogs. */
export function mountPost(root, { nodes, onChange, upload, imageUrl, toast }) {
  const editor = element('div', 'pe-editor');
  const tools = element('div', 'pe-tools');
  const bar = element('div', 'pe-bar');
  const sheet = element('div', 'pe-sheet');
  const canvas = element('div', 'pe-canvas');
  const dialog = element('dialog', 'pe-dialog');
  const status = element('div', 'pe-status');
  status.setAttribute('role', 'status');
  status.hidden = true;
  const append = button('在文末添加段落', 'add', () => addParagraph(true), '在文末添加段落');
  append.classList.add('pe-append');
  sheet.append(canvas, append);
  editor.append(tools, sheet, dialog);
  root.replaceChildren(editor);

  // Node identity, not a stale numerical path, anchors a pending upload.
  const registry = new Map();
  const previews = new WeakMap();
  const images = [];
  const closed = new WeakSet();
  let active = null;
  let busy = false;

  const type = element('select', 'pe-type');
  type.setAttribute('aria-label', '段落样式');
  type.add(new Option('正文', 'paragraph'));
  for (let i = 1; i <= 5; i++) type.add(new Option(`标题 ${i}`, `header${i}`));
  type.onchange = () => {
    const { block, el } = active.line;
    block.type = type.value;
    el.dataset.peType = block.type;
    if (active.kind === 'text') focusRun(active, rangeOf(active));
    onChange();
  };
  const bold = button('加粗选区或当前文字（Ctrl+B）', 'bold', applyBold);
  const link = button('编辑链接（Ctrl+K）', 'link', editLink, '链接');
  const textTools = group(type, bold, link);
  const aligns = ['start', 'center', 'right'].map((key, i) => {
    const control = button(['左对齐', '居中对齐', '右对齐'][i], key, () => {
      const { line } = active;
      if (line.standalone) {
        // A rare bare top-level image has no alignment field of its own.
        line.list.splice(line.list.indexOf(line.block), 1, paragraph([{ text: '' }, line.block, { text: '' }], key));
        return changed(active.node);
      }
      line.block.textAlign = key;
      line.el.style.textAlign = key;
      syncTools();
      onChange();
    });
    control.dataset.peAlign = key;
    return control;
  });
  const prev = button('上一张图片', 'prev', () => goImage(-1));
  const next = button('下一张图片', 'next', () => goImage(1));
  const counter = element('span', 'pe-counter');
  const imageNav = group(prev, counter, next);
  const preview = button('预览并复制图片地址', 'preview', previewImage, '预览');
  const replace = button('替换图片', 'replace', () => chooseImage(true), '替换');
  const imageTools = group(preview, replace);
  const insert = button('插入图片', 'image', () => chooseImage(false), '插入图片');
  const add = button('在下方添加段落', 'add', () => addParagraph(false), '添加段落');
  const up = button('上移段落', 'up', () => move(-1));
  const down = button('下移段落', 'down', () => move(1));
  const remove = button('删除段落', 'remove', removeActive);
  remove.classList.add('pe-remove');
  const actions = group(insert, add);
  actions.classList.add('pe-insert');
  bar.append(textTools, imageNav, group(...aligns), imageTools, actions, group(up, down, remove));

  const slider = input('range', '等比调宽');
  const width = input('number', '图片宽度（像素）');
  const dimensions = element('span', 'pe-dimensions');
  width.min = slider.min = '1';
  width.max = '999999';
  slider.oninput = width.oninput = event => changeWidth(event.target.valueAsNumber);
  width.onchange = syncImageTools;
  width.onkeydown = event => { if (event.key === 'Enter') width.blur(); };
  const adaptive = input('checkbox', '自适应');
  adaptive.onchange = () => {
    active.node.isAdaptive = adaptive.checked;
    layoutImage(active);
    onChange();
  };
  const autoLabel = element('label', 'pe-auto');
  autoLabel.append(adaptive, '自适应');
  const alt = input('text', '替代文字');
  alt.placeholder = '替代文字，描述图片内容';
  alt.oninput = () => {
    active.node.alt = alt.value;
    active.picture.alt = alt.value;
    onChange();
  };
  const imageOptions = element('div', 'pe-options');
  const scope = element('span', 'pe-scope', '对齐作用于整段');
  imageOptions.append(group(element('span', '', '宽度'), slider, width, dimensions, autoLabel), alt, scope);
  tools.append(bar, imageOptions, status);
  // Keep the document selection while using toolbar buttons with a mouse.
  tools.onmousedown = event => { if (event.target.closest('button')) event.preventDefault(); };

  function syncImageTools() {
    if (active?.kind !== 'image') return;
    const { node, size } = active;
    active.el.dataset.peAlign = alignment(active.line.block);
    const w = pixels(node.style?.width) || size.width;
    const h = pixels(node.style?.height) || size.height;
    slider.max = String(Math.max(1200, w, size.naturalWidth));
    width.value = w || '';
    slider.value = w || 1;
    dimensions.textContent = h ? `× ${h} px` : 'px';
    adaptive.checked = !!node.isAdaptive;
    slider.disabled = width.disabled = !size.naturalWidth || !size.naturalHeight;
    width.title = width.disabled ? '缺少图片尺寸，请等待预览加载或替换图片' : '输入宽度后等比缩放';
  }

  function syncTools() {
    const line = active?.line;
    const text = active?.kind === 'text';
    const image = active?.kind === 'image';
    const index = line?.list?.indexOf(line.block) ?? -1;
    const movable = line?.ordinary && index >= 0;
    imageTools.hidden = imageOptions.hidden = imageNav.hidden = !image;
    textTools.hidden = image;
    type.disabled = !line?.ordinary;
    type.value = line?.ordinary ? line.block.type : 'paragraph';
    bold.disabled = !text;
    bold.setAttribute('aria-pressed', String(text && !!active.node.bold));
    link.disabled = !text || (line.standalone && !active.link);
    link.setAttribute('aria-pressed', String(!!active?.link));
    for (const el of aligns) {
      el.disabled = !line || (line.standalone && !image);
      el.setAttribute('aria-pressed', String(!!line && alignment(line.block) === el.dataset.peAlign));
    }
    up.disabled = !movable || index === 0;
    down.disabled = !movable || index === line.list.length - 1;
    remove.disabled = !image && (!movable || line.protected);
    remove.title = image ? '删除图片' : '删除段落';
    remove.setAttribute('aria-label', remove.title);
    insert.disabled = replace.disabled = busy;
    if (image) {
      const i = images.indexOf(active);
      counter.textContent = `${i + 1} / ${images.length}`;
      prev.disabled = i === 0;
      next.disabled = i === images.length - 1;
      alt.value = typeof active.node.alt === 'string' ? active.node.alt : '';
      scope.hidden = line.standalone || !line.block.children.some(node => node !== active.node && (!isRun(node) || node.text.trim()));
      syncImageTools();
    }
  }

  function select(item) {
    if (item && active === item) return;
    active?.el.classList.remove('pe-selected');
    active?.line.el.classList.remove('pe-current');
    active = item;
    active?.el.classList.add('pe-selected');
    active?.line.el.classList.add('pe-current');
    syncTools();
  }

  function reveal(item) {
    if (!item) return;
    for (let el = item.el.parentElement; el && el !== canvas; el = el.parentElement) {
      if (el.tagName === 'DETAILS') el.open = true;
    }
    editor.style.setProperty('--pe-tool-height', `${tools.offsetHeight + 12}px`);
    item.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function goImage(delta) {
    const item = images[images.indexOf(active) + delta];
    if (!item) return;
    select(item);
    item.el.focus({ preventScroll: true });
    reveal(item);
  }

  function layoutImage(item) {
    const { size, node, el, picture } = item;
    const w = node.isAdaptive ? size.naturalWidth : pixels(node.style?.width) || size.width;
    el.style.width = w ? `${w}px` : '';
    if (size.naturalWidth && size.naturalHeight) {
      picture.style.aspectRatio = `auto ${size.naturalWidth} / ${size.naturalHeight}`;
    }
  }

  function changeWidth(value) {
    if (value > Number(width.max) || !resizeImage(active.node, value, active.size)) return;
    syncImageTools();
    layoutImage(active);
    onChange();
  }

  function resizeHandle(item, side) {
    const grip = element('span', `pe-grip pe-${side}`);
    grip.setAttribute('aria-hidden', 'true');
    grip.title = '拖动以等比缩放';
    grip.onpointerdown = event => {
      if (event.button !== 0 || item !== active || width.disabled) return;
      event.preventDefault();
      const start = item.el.getBoundingClientRect().width;
      const align = alignment(item.line.block);
      const scale = (side === 'left' ? -1 : 1) * (align === 'center' ? 2 : 1);
      grip.setPointerCapture(event.pointerId);
      grip.onpointermove = move => {
        const w = Math.round(start + (move.clientX - event.clientX) * scale);
        if (active === item) changeWidth(Math.max(1, Math.min(item.line.el.clientWidth, w)));
      };
      grip.onlostpointercapture = () => { grip.onpointermove = null; };
    };
    return grip;
  }

  function proxyAddress(src) {
    if (typeof src !== 'string') return '';
    const proxy = imageUrl(src);
    if (!proxy) return '';
    try {
      const url = new URL(proxy, document.baseURI);
      return url.origin === location.origin && /^https?:$/.test(url.protocol) ? url.href : '';
    } catch { return ''; }
  }

  function drawImage(item) {
    const { node, el } = item;
    el.type = 'button';
    el.title = '选择图片，双击预览';
    el.setAttribute('aria-label', `图片 ${images.length + 1}`);
    el.ondblclick = event => { if (!event.target.closest('.pe-grip')) previewImage(); };
    const proxy = proxyAddress(node.src);
    // Reuse loaded image elements when a structural edit rebuilds the sheet.
    // This also keeps intrinsic sizing stable when the proxy is not cacheable.
    const cached = previews.get(node);
    const picture = cached?.src === proxy ? cached : element('img');
    item.picture = picture;
    picture.alt = typeof node.alt === 'string' ? node.alt : '';
    picture.loading = 'lazy';
    picture.decoding = 'async';
    picture.draggable = false;
    item.size = imageSize(node, picture);
    layoutImage(item);
    picture.onload = () => {
      item.size = imageSize(node, picture);
      layoutImage(item);
      if (active === item) syncImageTools();
    };
    picture.onerror = () => {
      if (previews.get(node) === picture) previews.delete(node);
      el.replaceChildren(element('span', 'pe-missing', '图片暂不可预览'));
    };
    // Never fall back to the raw remote source when the proxy refuses it.
    if (proxy) {
      if (picture !== cached) picture.src = proxy;
      previews.set(node, picture);
      el.append(picture, resizeHandle(item, 'left'), resizeHandle(item, 'right'));
    } else picture.onerror();
    images.push(item);
  }

  function rangeOf(item) {
    return selectionOf(item) || item.range || [item.node.text.length, item.node.text.length];
  }

  function applyBold() {
    if (active?.kind !== 'text') return;
    const [start, end] = rangeOf(active);
    toggleBold(active.list, active.node, [start, end]);
    if (start !== end) return changed(active.node, [0, end - start]);
    paintRun(active.el, active.node);
    syncTools();
    onChange();
  }

  function insertPlain(item, text) {
    const [start, end] = rangeOf(item);
    const { node, el } = item;
    el.textContent = node.text.slice(0, start) + text + node.text.slice(end);
    el.oninput();
    focusRun(item, [start + text.length, start + text.length]);
  }

  function enter(item, soft) {
    const { block, ordinary, list } = item.line;
    if (soft || !ordinary) return insertPlain(item, '\n');
    const split = splitParagraph(block, item.node, rangeOf(item), item.link);
    list.splice(list.indexOf(block) + 1, 0, split.block);
    changed(split.focus, [0, 0]);
  }

  function drawText(item) {
    const { el, node } = item;
    el.setAttribute('contenteditable', 'plaintext-only');
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', item.link ? '链接文字' : '正文');
    el.spellcheck = false;
    el.textContent = node.text;
    paintRun(el, node);
    el.onblur = () => { item.range = selectionOf(item) || item.range; };
    el.oninput = () => {
      if (node.text === el.textContent) return;
      node.text = el.textContent;
      el.toggleAttribute('data-pe-empty', !node.text);
      item.range = null;
      onChange();
    };
    el.onpaste = event => {
      event.preventDefault();
      const text = event.clipboardData?.getData('text/plain');
      if (text) insertPlain(item, text.replace(/\r\n?/g, '\n'));
      else if (event.clipboardData?.files.length) toast('请用“插入图片”上传图片。');
    };
    el.ondrop = event => event.preventDefault();
    el.onbeforeinput = event => {
      if (event.isComposing || !['insertParagraph', 'insertLineBreak'].includes(event.inputType)) return;
      event.preventDefault();
      enter(item, event.inputType === 'insertLineBreak');
    };
    el.onkeydown = event => {
      if (event.isComposing || event.keyCode === 229) return;
      const key = event.key.toLowerCase();
      if (key === 'enter') {
        event.preventDefault();
        enter(item, event.shiftKey);
      } else if ((event.metaKey || event.ctrlKey) && ['b', 'k'].includes(key)) {
        event.preventDefault();
        if (key === 'b') applyBold();
        else if (!link.disabled) editLink();
      } else if (!event.shiftKey && (key === 'arrowright' || key === 'arrowleft')) {
        const [start, end] = rangeOf(item);
        const right = key === 'arrowright';
        if (start !== end || start !== (right ? node.text.length : 0)) return;
        const siblings = item.line.items;
        const other = siblings[siblings.indexOf(item) + (right ? 1 : -1)];
        if (!other) return;
        event.preventDefault();
        if (other.kind === 'image') other.el.focus();
        else {
          const at = right ? 0 : other.node.text.length;
          focusRun(other, [at, at]);
        }
      }
    };
  }

  function unsupported(node) {
    const name = typeof node?.type === 'string' ? node.type.slice(0, 40) : '特殊内容';
    return element('span', 'pe-unsupported', `${name}（只读保留）`);
  }

  function inline(parent, node, list, line, link = null) {
    if (node?.type === 'link' && !link && node.children?.length && Array.isArray(node.children)) {
      const wrapper = element('span', 'pe-link');
      for (const child of node.children) inline(wrapper, child, node.children, line, node);
      parent.append(wrapper);
      return;
    }
    const image = node?.type === 'image';
    if (!image && !isRun(node)) {
      line.protected = true;
      parent.append(unsupported(node));
      return;
    }
    const el = image ? element('button', 'pe-image') : element('span', 'pe-run');
    const item = { kind: image ? 'image' : 'text', el, node, list, line, link };
    el.onclick = el.onfocus = () => select(item);
    line.items.push(item);
    registry.set(node, item);
    if (image) drawImage(item);
    else drawText(item);
    parent.append(el);
  }

  function drawLine(block, list, top, standalone = false) {
    const el = element('div', 'pe-line');
    const ordinary = isParagraph(block) && !standalone;
    const line = { block, list, el, top, ordinary, standalone, items: [] };
    el.dataset.peType = ordinary ? block.type : 'paragraph';
    el.style.textAlign = alignment(block);
    if (standalone) inline(el, block, list, line);
    else for (const node of block.children) inline(el, node, block.children, line);
    if (line.items.length === 1 && line.items[0].kind === 'text') line.items[0].el.classList.add('pe-single');
    if (!line.items.length && !standalone) {
      const create = button('添加文字', null, () => {
        const run = { text: '' };
        block.children.push(run);
        changed(run, [0, 0]);
      }, '添加文字');
      el.append(create);
    }
    el.onclick = event => {
      if (event.target !== el) return;
      const item = line.items.find(v => v.kind === 'image') || line.items.at(-1);
      if (!item) return;
      if (item.kind === 'image') item.el.focus({ preventScroll: true });
      else focusRun(item, [item.node.text.length, item.node.text.length]);
    };
    return el;
  }

  function drawCellContent(parent, node, top) {
    if (node.children.every(child => isRun(child) || ['image', 'link'].includes(child?.type))) {
      parent.append(drawLine(node, null, top));
    } else drawBlocks(parent, node.children, top);
  }

  function drawTable(node, top) {
    const frame = element('div', 'pe-table');
    const table = element('table');
    const body = element('tbody');
    for (const row of node.children) {
      const tr = element('tr');
      if (row?.type !== 'table-row' || !Array.isArray(row.children)) {
        const td = element('td');
        td.append(unsupported(row));
        tr.append(td);
      } else for (const cell of row.children) {
        const td = element(cell?.isHeader ? 'th' : 'td');
        td.colSpan = Math.min(100, pixels(cell?.colSpan) || 1);
        td.rowSpan = Math.min(100, pixels(cell?.rowSpan) || 1);
        const w = pixels(cell?.width);
        if (w) td.style.width = `${Math.min(w, 878)}px`;
        if (cell?.type === 'table-cell' && Array.isArray(cell.children)) drawCellContent(td, cell, top);
        else td.append(unsupported(cell));
        tr.append(td);
      }
      body.append(tr);
    }
    table.append(body);
    frame.append(table);
    return frame;
  }

  function drawBlocks(parent, list, outer) {
    for (const node of list) {
      const top = outer || node;
      if (isRun(node) || node?.type === 'image' || (node?.type === 'link' && Array.isArray(node.children))) {
        parent.append(drawLine(node, list, top, true));
      } else if (node?.type === 'divider') parent.append(element('hr', 'pe-rule'));
      else if (!Array.isArray(node?.children)) parent.append(unsupported(node));
      else if (isParagraph(node)) parent.append(drawLine(node, list, top));
      else if (node.type === 'table') parent.append(drawTable(node, top));
      else if (node.type === 'numbered-list' || node.type === 'bulleted-list') {
        const listEl = element(node.type === 'numbered-list' ? 'ol' : 'ul', 'pe-list');
        drawBlocks(listEl, node.children, top);
        parent.append(listEl);
      } else if (node.type === 'list-item') {
        const li = element('li');
        drawCellContent(li, node, top);
        parent.append(li);
      } else if (['flod', 'fold', 'tabs', 'tab', 'tabs-item', 'tab-item', 'grid', 'grid-item'].includes(node.type)) {
        const section = element('details', 'pe-section');
        const fallback = node.type.startsWith('tab') ? '选项卡' : node.type.startsWith('grid') ? '分栏' : '折叠内容';
        section.append(element('summary', '', typeof node.title === 'string' && node.title || fallback));
        section.open = !closed.has(node);
        section.ontoggle = () => {
          if (!section.isConnected) return;
          if (section.open) closed.delete(node);
          else closed.add(node);
        };
        drawBlocks(section, node.children, top);
        parent.append(section);
      } else parent.append(unsupported(node));
    }
  }

  function render(target, range) {
    registry.clear();
    images.length = 0;
    const fragment = document.createDocumentFragment();
    drawBlocks(fragment, nodes);
    canvas.replaceChildren(fragment);
    const item = registry.get(target) || registry.values().next().value;
    select(item || null);
    if (item && target) {
      if (range && item.kind === 'text') focusRun(item, range);
      else if (item.kind === 'image') item.el.focus({ preventScroll: true });
      reveal(item);
    }
  }

  function changed(target, range) {
    render(target, range);
    onChange();
  }

  function insertBlock(block, anchor, before = false) {
    const list = anchor?.ordinary ? anchor.list : nodes;
    const index = anchor ? list.indexOf(anchor.ordinary ? anchor.block : anchor.top) : -1;
    list.splice(index < 0 ? list.length : index + (before ? 0 : 1), 0, block);
  }

  function addParagraph(atEnd) {
    const block = paragraph();
    insertBlock(block, atEnd ? null : active?.line);
    changed(block.children[0], [0, 0]);
  }

  function move(delta) {
    const { list, block } = active.line;
    const i = list.indexOf(block);
    list.splice(i, 1);
    list.splice(i + delta, 0, block);
    changed(active.node, active.kind === 'text' ? rangeOf(active) : undefined);
  }

  function openDialog(title, wide = false) {
    const close = button('关闭', 'close', () => dialog.close());
    const heading = element('div', 'pe-dialog-title');
    heading.append(element('strong', '', title), close);
    dialog.setAttribute('aria-label', title);
    dialog.classList.toggle('pe-wide', wide);
    dialog.replaceChildren(heading);
  }

  function primary(label, click) {
    const el = button(label, null, click, label);
    el.classList.add('pe-primary');
    return el;
  }

  function removeActive() {
    const { node, list, line, kind } = active;
    const image = kind === 'image';
    const label = image ? '删除图片' : '删除段落';
    openDialog(label);
    const message = image ? '从正文中移除这张图片？不会删除图床文件。' : '删除整段内容，包括其中的图片和链接？';
    const cancel = button('取消', null, () => dialog.close(), '取消');
    const confirm = primary(label, () => {
      dialog.close();
      const siblings = image ? list : line.list;
      const index = siblings.indexOf(image ? node : line.block);
      siblings.splice(index, 1);
      if (image && !line.standalone && !list.length) list.push({ text: '' });
      if (!siblings.length && siblings !== nodes) siblings.push(paragraph());
      const near = siblings[index] || siblings[index - 1];
      changed(isParagraph(near) ? near.children[0] : near);
    });
    dialog.append(element('p', '', message), group(cancel, confirm));
    dialog.showModal();
    cancel.focus();
  }

  function editLink() {
    const item = active;
    const range = rangeOf(item);
    openDialog(item.link ? '编辑链接' : '添加链接');
    const url = input('url', '链接地址');
    url.placeholder = 'https://';
    url.value = typeof item.link?.url === 'string' ? item.link.url : '';
    const label = input('text', '链接文字');
    label.placeholder = '链接文字（默认使用地址）';
    label.value = item.node.text.slice(...range);
    if (!item.link) dialog.append(label);
    const ok = primary('应用', () => {
      const address = webAddress(url.value);
      if (!address) {
        url.setCustomValidity('请输入有效的 http:// 或 https:// 地址。');
        url.reportValidity();
        return;
      }
      dialog.close();
      if (item.link) {
        item.link.url = address;
        onChange();
        focusRun(item, range);
      } else {
        const text = addLink(item.list, item.node, range, address, label.value);
        changed(text, [0, text.text.length]);
      }
    });
    const controls = group(ok);
    if (item.link) controls.prepend(button('移除链接', null, () => {
      const list = item.line.standalone ? item.line.list : item.line.block.children;
      list.splice(list.indexOf(item.link), 1, ...item.link.children);
      dialog.close();
      changed(item.node, range);
    }, '移除链接'));
    url.oninput = () => url.setCustomValidity('');
    url.onkeydown = label.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); ok.click(); }
    };
    dialog.append(url, controls);
    dialog.showModal();
    url.focus();
    url.select();
  }

  function previewImage() {
    const { node, picture } = active;
    openDialog('图片预览', true);
    if (picture.parentElement) {
      const full = element('img', 'pe-full');
      full.alt = picture.alt;
      full.src = picture.src;
      dialog.append(full);
    } else dialog.append(element('p', '', '无法预览这张图片，原地址已保留。'));
    const address = imageAddress(node.src);
    if (address) {
      const output = input('text', '图片地址');
      output.value = address;
      output.readOnly = true;
      const copy = primary('复制地址', async () => {
        try {
          await navigator.clipboard.writeText(address);
          copy.textContent = '已复制';
        } catch {
          output.select();
          copy.textContent = '请手动复制';
        }
      });
      dialog.append(group(output, copy));
    }
    dialog.showModal();
  }

  function chooseImage(replacing) {
    if (busy) return;
    const anchor = active;
    const canInline = anchor?.kind === 'text' && !anchor.link && !anchor.line.standalone;
    const offset = canInline ? rangeOf(anchor)[1] : 0;
    const text = anchor?.node.text;
    openDialog(replacing ? '替换图片' : '插入图片');
    const placement = element('select', 'pe-input');
    placement.setAttribute('aria-label', '插图位置');
    if (!replacing && anchor) {
      const where = anchor.line.ordinary ? '当前段落' : '当前内容';
      placement.add(new Option(`${where}下方（单独成段）`, 'after'));
      if (canInline) placement.add(new Option('光标处（与文字同段）', 'inline'));
      placement.add(new Option(`${where}上方（单独成段）`, 'before'));
      dialog.append(placement);
    }
    const picker = input('file', '选择图片');
    picker.accept = 'image/png,image/jpeg,image/webp,image/gif';
    picker.hidden = true;
    const choose = primary('选择图片并上传', () => picker.click());
    picker.onchange = async () => {
      const file = picker.files[0];
      if (!file || busy) return;
      dialog.close();
      const mode = placement.value;
      busy = true;
      status.hidden = false;
      status.textContent = '正在上传图片至 GameKee…';
      syncTools();
      try {
        const uploaded = await upload(file);
        if (!editor.isConnected || !root.contains(editor)) return;
        const item = anchor && registry.get(anchor.node);
        const stale = anchor && (!item || (mode === 'inline' && item.node.text !== text));
        if (stale) throw new Error('图片已上传，但插入位置已改变。请重新选择位置。');
        const image = uploadedImage(uploaded, replacing ? item.node : undefined);
        if (!replacing) {
          if (mode === 'inline') insertInline(item.list, item.node, [offset, offset], image);
          else insertBlock(paragraph([{ text: '' }, image, { text: '' }], 'center'), item?.line, mode === 'before');
        }
        changed(image);
        toast('图片已上传，可在预览中复制地址。', 'ok');
      } catch (error) {
        if (editor.isConnected && root.contains(editor)) toast(error.message || '上传图片失败，请重试。', 'error');
      } finally {
        busy = false;
        status.hidden = true;
        syncTools();
      }
    };
    dialog.append(element('p', '', '选择后立即上传至 GameKee 图床。提交文章后，帖子才会更新。'), picker, choose);
    dialog.showModal();
  }

  render();
}
