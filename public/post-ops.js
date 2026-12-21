// Work on the original Slate objects, never on parsed/normalised preview HTML.
export const isRun = node => typeof node?.text === 'string' && (!node.type || node.type === 'text');
export const isParagraph = node => typeof node?.type === 'string' && /^(paragraph|header[1-5])$/.test(node.type);

export function paragraph(children = [{ text: '' }], textAlign = 'start') {
  return { type: 'paragraph', customClass: null, lineHeight: '', textAlign, indent: '0px', children };
}

// A split keeps all marks, including the ones this editor doesn't understand.
// Never duplicate a GameKee node key when making a new sibling.
function fragment(original, changes) {
  const copy = { ...original, ...changes };
  delete copy.key;
  return copy;
}

function position(list, node) {
  const index = list.indexOf(node);
  if (index < 0) throw new Error('插入位置已改变，请重新选择。');
  return index;
}

export function toggleBold(list, run, [start, end]) {
  if (start !== end) {
    const index = position(list, run);
    const before = run.text.slice(0, start);
    const after = run.text.slice(end);
    if (after) list.splice(index + 1, 0, fragment(run, { text: after }));
    if (before) list.splice(index, 0, fragment(run, { text: before }));
    run.text = run.text.slice(start, end);
  }
  run.bold = !run.bold;
}

// Slate inline elements need text neighbours, even at a paragraph boundary.
export function insertInline(list, run, [start, end], inline) {
  const index = position(list, run);
  const after = fragment(run, { text: run.text.slice(end) });
  run.text = run.text.slice(0, start);
  list.splice(index + 1, 0, inline, after);
}

export function addLink(list, run, range, url, label) {
  const text = fragment(run, { text: label || url });
  insertInline(list, run, range, { type: 'link', url, children: [text] });
  return text;
}

// Split at the caret, leaving the heading and any block-specific fields on
// the first paragraph. If inside a link, preserve it on both sides.
export function splitParagraph(block, run, [start, end], link = null) {
  const index = position(block.children, link || run);
  const leaf = link ? position(link.children, run) : index;
  const tail = block.children.splice(index + 1);
  const next = fragment(run, { text: run.text.slice(end) });
  run.text = run.text.slice(0, start);
  let focus = next;
  if (link) {
    const children = link.children.splice(leaf + 1);
    if (next.text || children.length) {
      tail.unshift(fragment(link, { children: [next, ...children] }));
    } else {
      // Pressing Enter at the end of a link exits it.
      focus = { text: '' };
      tail.unshift(focus);
    }
  } else {
    tail.unshift(next);
  }
  return { block: paragraph(tail, block.textAlign), focus };
}

export function webAddress(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!/^https?:\/\/[^/]/i.test(url) || /[\s\\\x00-\x1f\x7f]/.test(url)) return '';
  try {
    const { username, password } = new URL(url);
    return username || password ? '' : url;
  } catch {
    return '';
  }
}

export function imageAddress(src) {
  return webAddress(typeof src === 'string' && src.startsWith('//') ? `https:${src}` : src);
}

export function pixels(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return 0;
  if (!/^(?:\d{1,6}(?:\.\d+)?)(?:px)?$/.test(value)) return 0;
  return Math.round(parseFloat(value));
}

// Prefer the source dimensions over the rounded display height, so repeated
// resizing never accumulates rounding errors. Older posts only have style.
export function imageSize(image, preview) {
  const encoded = typeof image.src === 'string' && image.src.match(/\/w_(\d+)\/h_(\d+)\//);
  const w = pixels(image.style?.width);
  const h = pixels(image.style?.height);
  const width = pixels(encoded?.[1]) || preview?.naturalWidth || w;
  const height = pixels(encoded?.[2]) || preview?.naturalHeight || h;
  return { width: w || width, height: h || height, naturalWidth: width, naturalHeight: height };
}

export function resizeImage(image, width, { naturalWidth, naturalHeight }) {
  if (!naturalWidth || !naturalHeight || !Number.isInteger(width) || width < 1) return false;
  const height = Math.max(1, Math.round(width * naturalHeight / naturalWidth));
  image.style = { ...image.style, width: `${width}px`, height: `${height}px` };
  image.isAdaptive = false;
  return true;
}

export function uploadedImage({ src, width, height }, existing) {
  if (!imageAddress(src).startsWith('https://') || !pixels(width) || !pixels(height)) {
    throw new Error('上传结果缺少有效的图片地址或尺寸，正文未修改。');
  }
  const image = existing || {
    type: 'image', key: Array.from(crypto.getRandomValues(new Uint8Array(8)), n => n.toString(16).padStart(2, '0')).join(''),
    alt: '', isAdaptive: true, children: [{ text: '' }],
  };
  const adaptive = image.isAdaptive;
  const fixed = adaptive === false && pixels(image.style?.width);
  resizeImage(image, fixed || pixels(width), { naturalWidth: pixels(width), naturalHeight: pixels(height) });
  image.isAdaptive = adaptive ?? true;
  image.src = src.replace(/^https:/, '');
  return image;
}
