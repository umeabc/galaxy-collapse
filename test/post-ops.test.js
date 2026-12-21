import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addLink, imageAddress, imageSize, insertInline, isParagraph, isRun, paragraph, pixels,
  resizeImage, splitParagraph, toggleBold, uploadedImage, webAddress,
} from '../public/post-ops.js';

const uploaded = { src: '//cdnimg-v2.gamekee.com/wiki2.0/w_900/h_600/file.png', width: 900, height: 600 };

test('编辑帖子：只加粗选区，保留未知标记、相邻节点及唯一 key', () => {
  const run = { text: '前🙂后', color: '#456', key: 'keep', custom: { font: 42 } };
  const other = { type: 'card', text: '只读', payload: { id: 7 } };
  const children = [run, other];
  toggleBold(children, run, [1, 3]);
  assert.equal(children[1], run);
  assert.deepEqual(children.slice(0, 3).map(n => n.text), ['前', '🙂', '后']);
  assert.deepEqual(children.slice(0, 3).map(n => n.bold), [undefined, true, undefined]);
  assert.deepEqual(children.slice(0, 3).map(n => n.key), [undefined, 'keep', undefined]);
  assert.ok(children.slice(0, 3).every(n => n.color === '#456' && n.custom.font === 42));
  assert.equal(children[3], other);
  assert.equal(isRun(other), false);
  toggleBold(children, run, [1, 1]);
  assert.equal(run.bold, false);
  assert.equal(children.length, 4);
});

test('编辑帖子：链接仅替换所选文字，单元格中的行内图保留前后文本', () => {
  const text = { text: '点击这里查看', italic: true };
  const block = paragraph([text]);
  const label = addLink(block.children, text, [2, 4], 'https://example.org', '原文');
  assert.deepEqual(block.children, [
    { text: '点击', italic: true },
    { type: 'link', url: 'https://example.org', children: [{ text: '原文', italic: true }] },
    { text: '查看', italic: true },
  ]);
  assert.equal(block.children[1].children[0], label);
  const image = uploadedImage(uploaded);
  insertInline(block.children, text, [0, 0], image);
  assert.equal(block.children[0].text, '');
  assert.equal(block.children[1], image);
  assert.equal(block.children[2].text, '点击');
  assert.equal(block.children[4].text, '查看');
  const original = structuredClone(block);
  assert.throws(() => insertInline(block.children, { text: '' }, [0, 0], image), /位置/);
  assert.deepEqual(block, original);
});

test('编辑帖子：标题回车分段保留样式与图片，未知内容不做归一化', () => {
  const run = { text: '标题和正文', fontSize: '18px', custom: true };
  const untouched = { type: 'widget', data: [1, 2] };
  const image = uploadedImage(uploaded);
  const heading = { type: 'header5', key: 'head', textAlign: 'center', children: [run, image, untouched] };
  const { block, focus } = splitParagraph(heading, run, [2, 3]);
  assert.equal(isParagraph(heading), true);
  assert.equal(isParagraph({ type: 'header6' }), false);
  assert.equal(heading.key, 'head');
  assert.equal(heading.children.length, 1);
  assert.equal(run.text, '标题');
  assert.equal(block.type, 'paragraph');
  assert.equal(block.textAlign, 'center');
  assert.deepEqual(focus, { text: '正文', fontSize: '18px', custom: true });
  assert.equal(block.children[1], image);
  assert.equal(block.children[2], untouched);
});

test('编辑帖子：链接内回车保留链接两侧的样式和后续内容，末尾回车退出链接', () => {
  const run = { text: 'AB', color: '#111' };
  const last = { text: 'C', bold: true };
  const link = { type: 'link', url: 'https://example.com', custom: true, children: [run, last] };
  const after = { text: 'D' };
  const original = paragraph([link, after]);
  const { block } = splitParagraph(original, run, [1, 1], link);
  assert.equal(original.children[0], link);
  assert.deepEqual(link.children, [{ text: 'A', color: '#111' }]);
  assert.deepEqual(block.children[0], { ...link, children: [{ text: 'B', color: '#111' }, last] });
  assert.equal(block.children[1], after);
  const next = splitParagraph(block, last, [1, 1], block.children[0]);
  assert.deepEqual(next.block.children, [{ text: '' }, after]);
});

test('编辑帖子：上传生成协议相对图片，重复缩放以原图比例为准', () => {
  const image = uploadedImage({ ...uploaded, src: `https:${uploaded.src}` });
  assert.equal(image.src, uploaded.src);
  assert.match(image.key, /^[0-9a-f]{16}$/);
  assert.deepEqual(image.children, [{ text: '' }]);
  assert.equal(image.isAdaptive, true);
  assert.equal(resizeImage(image, 1, imageSize(image)), true);
  assert.equal(resizeImage(image, 450, imageSize(image)), true);
  assert.deepEqual(image.style, { width: '450px', height: '300px' });
  assert.equal(image.isAdaptive, false);
  assert.equal(resizeImage(image, 0, imageSize(image)), false);
  assert.equal(resizeImage(image, 200, {}), false);
  assert.deepEqual(image.style, { width: '450px', height: '300px' });
});

test('编辑帖子：替换保留指定宽度、替代文字和自定义字段，非法返回值不污染原图', () => {
  const old = { type: 'image', src: '//example.org/old', key: 'stable', alt: '封面', isAdaptive: false,
    style: { width: '300px', height: '600px', border: 'round' }, children: [{ text: '' }], extra: 19 };
  const snapshot = structuredClone(old);
  assert.throws(() => uploadedImage({ ...uploaded, src: 'data:image/png,invalid' }, old), /上传结果/);
  assert.throws(() => uploadedImage({ ...uploaded, height: 0 }, old), /上传结果/);
  assert.deepEqual(old, snapshot);
  assert.equal(uploadedImage(uploaded, old), old);
  assert.deepEqual(old, { ...snapshot, src: uploaded.src, style: { ...snapshot.style, height: '200px' } });
  const fallback = imageSize({ style: { width: '70px' } }, { naturalWidth: 200, naturalHeight: 160 });
  assert.equal(fallback.width, 70);
  assert.equal(fallback.naturalHeight, 160);
});

test('编辑帖子：地址不允许脚本、凭据、空白或相对链接；尺寸不允许 CSS 表达式', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,<h1>', 'https://a:b@host', 'https://',
    'https://ex ample.com', 'https://host/\nanother', '//example.org', null]) assert.equal(webAddress(value), '');
  assert.equal(webAddress(' https://example.org/中文?q=1 '), 'https://example.org/中文?q=1');
  assert.equal(imageAddress(uploaded.src), `https:${uploaded.src}`);
  assert.equal(imageAddress('javascript:alert(1)'), '');
  assert.equal(pixels('12px; background:url(https://example.org)'), 0);
  assert.equal(pixels('123.6px'), 124);
});
