import { isDeepStrictEqual } from 'node:util';
import { AppError, safeJsonParse, sha256 } from '../util.js';
import { mapAtlas } from '../../public/atlas-map.js';

const bad = (message, code = 'INVALID_EDIT') => new AppError(message, { code, status: 400 });
const unsupported = message => new AppError(message, { code: 'UNSUPPORTED_EDITOR', status: 422 });

/** 只提取 ID；不请求用户粘贴的 URL。文章地址与站点编辑页地址均可用。 */
export function parseGamekeeTarget(target, alias) {
  const invalid = () => bad(`请提供当前站点的 GameKee 链接（/${alias}/数字）或文章 ID`, 'INVALID_GAMEKEE_TARGET');
  if (!['string', 'number'].includes(typeof target)) throw invalid();
  let id = String(target).trim();
  if (!/^\d+$/.test(id)) {
    let url;
    try { url = new URL(id); } catch { throw invalid(); }
    if (!['http:', 'https:'].includes(url.protocol) || !['www.gamekee.com', 'gamekee.com'].includes(url.hostname) ||
        url.username || url.password || url.port) throw invalid();
    const match = url.pathname.match(/^\/([^/]+)\/(\d+(?:\.html)?|editor|rich-table)\/?$/i);
    if (!match || match[1] !== alias) throw invalid();
    id = /^\d/.test(match[2]) ? match[2].replace(/\.html$/i, '') : url.searchParams.get('id');
  }
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw invalid();
  return Number(id);
}

function indexAtlas(data) {
  const cells = new Map();
  const invalid = () => unsupported('图鉴结构或字段键异常，不能安全定位单元格');
  if (!Array.isArray(data?.baseData) || !data.baseData.length || !Array.isArray(data.styleData)) throw invalid();
  for (const rows of [data.baseData, ...data.styleData.map(style => style?.data)]) {
    if (!Array.isArray(rows)) throw invalid();
    for (const row of rows) {
      if (!Array.isArray(row)) throw invalid();
      for (const cell of row) {
        if (typeof cell?.key !== 'string' || !cell.key || cells.has(cell.key)) throw invalid();
        cells.set(cell.key, cell);
      }
    }
  }
  return cells;
}

// 与 /ba/rich-table 一样，使用绑定编号查询角色索引，不能依赖行号或示例图鉴里的 key。
const ROLE_FIELDS = {
  name: 1, icon: 3, zszy: 4, xy: 5, zy: 8, wz: 14, sj: 15, sw: 17, sn: 19,
  // 原站 fy/gj 读取的是嵌套对象上不存在的 value，且其绑定名与灰栏相反；不猜测写入索引。
  wq: 21, image: 30, st: 2285, level: 2305,
};

function roleIndex(cells, bindings) {
  const role = { is_hget: 1, is_limit: '', is_shop_get: 1, jspf: '', zbw: '' };
  for (const [field, id] of Object.entries(ROLE_FIELDS)) {
    const cell = cells.get(bindings[String(id).padStart(8, '0')]);
    if (!cell) continue; // 旧模板可能没有社团等绑定；不要用示例或其他行的值补齐。
    const value = cell.reallyAuth?.isOpen ? cell.reallyAuth.backupImg : cell.value;
    if (typeof value === 'string') role[field] = value;
  }
  if (!role.name?.trim()) throw bad('图鉴角色名称不能为空，请核对角色名称和模板绑定');
  return role;
}

function mediaUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^(?:https:)?\/\//i.test(value) || /[\s\\"'<>]/.test(value)) return false;
  try {
    const url = new URL(value, 'https://www.gamekee.com');
    return /^cdnimg[\w-]*\.gamekee\.com$/.test(url.hostname) && !url.port && !url.username && !url.password && url.pathname !== '/';
  } catch { return false; }
}

function patchAtlas(data, changes, bindings) {
  if (!Array.isArray(changes)) throw bad('图鉴修改列表无效');
  const cells = indexAtlas(data);
  const { fields } = mapAtlas(data, bindings);
  const seen = new Set();
  for (const edit of changes) {
    // 首列是锚点，不是要修改的值。先定位首列，再匹配该行中唯一的目标键。
    const ref = fields.get(edit?.key);
    if (!ref || ref.rowKey !== edit.rowKey || seen.has(edit.key)) throw bad('图鉴首列定位不匹配、字段不存在或重复，请重新读取');
    const { cell } = ref;
    seen.add(cell.key);
    const { type = cell.type, value } = edit;
    if (ref.locked) {
      throw bad('未绑定或公共字段、受限资源和 Live2D 不允许在这里修改');
    }
    if (type !== ref.type && !(type === 'text' && cell.type === 'text' && value === '')) throw bad('修改类型与图鉴绑定不匹配');
    if (type === 'text') {
      if (typeof value !== 'string') throw bad('文本字段必须是字符串');
    } else if (type === 'imageset') {
      if (!Array.isArray(value) || !value.every(mediaUrl)) throw bad('图集必须使用 GameKee 图片地址');
    } else if (value !== '' && !mediaUrl(value)) throw bad('请上传图片或使用 GameKee CDN 地址');
    cell.type = type;
    cell.value = value;
  }
  return roleIndex(cells, bindings);
}

function postInfo(nodes, original = null) {
  if (!Array.isArray(nodes) || !nodes.length) throw bad('帖子正文必须包含内容块');
  const images = [], thumbs = [], links = new Set(), text = [];
  function visit(node, depth, restricted) {
    if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 80) throw bad('帖子内容块无效或层级过深');
    if (typeof node.text === 'string' && (!node.type || node.type === 'text')) { text.push(node.text); return; }
    if (typeof node.type !== 'string' || !Array.isArray(node.children)) throw bad('无法识别帖子节点结构');
    const hidden = restricted || node.reallyAuth?.isOpen || node.type === 'is-limit';
    if (node.type === 'image') {
      if (typeof node.src !== 'string' || (original && !original.sources.has(node.src) && !mediaUrl(node.src))) {
        throw bad('新增图片必须使用 GameKee CDN 地址');
      }
      images.push(node.src);
      if (!hidden && thumbs.length < 3) thumbs.push(node.src.split('?')[0]);
    }
    if (node.type === 'link') {
      if (original && !original.links.has(node.url) && (typeof node.url !== 'string' || !/^https?:\/\/[^\s\\]+$/i.test(node.url))) throw bad('链接仅支持 HTTP 或 HTTPS');
      links.add(node.url);
    }
    for (const child of node.children) visit(child, depth + 1, hidden);
  }
  for (const node of nodes) visit(node, 0, false);
  return { sources: new Set(images), links, images: images.map(src => src.split('?')[0]), thumbs, text: text.join('') };
}

function htmlInfo(html) {
  if (typeof html !== 'string' || !html.trim()) throw bad('HTML 正文不能为空');
  const images = [...html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/gi)].map(m => m[2]);
  return { images, thumbs: images.slice(0, 3), text: html.replace(/<[^>]+>/g, '') };
}

/** 只从远端获取元数据；不要将详情（作者、权限等）整体转发给浏览器或保存接口。 */
export async function readDocument(client, kind, id) {
  if (!['post', 'atlas'].includes(kind)) throw bad('请选择帖子或图鉴编辑器');
  const detail = await client.getArticle(id, { publicRead: true });
  if (Number(detail?.id) !== id || String(detail.game_id ?? detail.game?.id) !== client.gameId ||
      (detail.game?.alias && detail.game.alias !== client.alias) || detail.is_del) {
    throw unsupported('文章不存在、已删除或不属于当前 GameKee 站点');
  }
  const editorType = Number(detail.editor_type);
  if (kind === 'atlas' && (editorType !== 3 || client.alias !== 'ba')) throw unsupported('此地址不是碧蓝档案角色图鉴，请检查链接或改用帖子编辑器');
  if (kind === 'post' && ![0, 1].includes(editorType)) throw unsupported(editorType === 3 ? '这是角色图鉴，请在图鉴编辑器打开' : '暂不支持此类型的帖子');
  const body = await client.readEditorBody(detail);
  const data = editorType && typeof body === 'string' ? safeJsonParse(body) : body;
  let bindings;
  let content;
  if (kind === 'atlas') {
    const cells = indexAtlas(data);
    bindings = await client.getAtlasBindings();
    if (!bindings || !cells.has(bindings['00000001']) || !data.baseData.some(row =>
      row[0]?.value === '角色名称' && row[1]?.key === bindings['00000001'])) {
      throw unsupported('未取得匹配的角色图鉴首列和模板绑定，请在原站核对');
    }
    content = { atlas: data, bindings };
  } else if (editorType === 1) {
    const nodes = Array.isArray(data) ? data : data?.children;
    postInfo(nodes);
    content = { nodes };
  } else {
    htmlInfo(data);
    content = { html: data };
  }
  // 不含浏览量、评论数等与内容版本无关的动态字段。绑定对象的键顺序不是版本的一部分。
  const revision = sha256(JSON.stringify([client.gameId, id, editorType, detail.version, detail.updated_at,
    detail.title, detail.entry_id, detail.type, detail.tag, detail.server_id, detail.limit_age, data,
    bindings && Object.entries(bindings).sort()]));
  const doc = {
    kind, id, editorType, title: detail.title, revision, updatedAt: detail.updated_at,
    url: kind === 'atlas' ? `https://www.gamekee.com/${client.alias}/${id}` : client.articleUrl(id),
    ...content,
  };
  return { detail, doc, data };
}

export function prepareEdit({ detail, doc, data }, input, maxTitleLength) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || (title !== detail.title && title.length > maxTitleLength)) throw bad(`标题不能为空，最多 ${maxTitleLength} 字`);
  const common = {
    title, editor_type: doc.editorType, type: detail.type, entry_id: detail.entry_id,
    limit_age: detail.limit_age, summary: detail.summary ?? '', version: detail.version, updated_at: detail.updated_at,
    tag: detail.tag, server_id: detail.server_id, seo: detail.seo_format ?? safeJsonParse(detail.seo),
  };
  let next, payload;
  if (doc.kind === 'atlas') {
    next = structuredClone(data);
    const role = patchAtlas(next, input.changes, doc.bindings);
    payload = { ...common, content_json: JSON.stringify(next), ba_role: role, entry_role: {}, nikke_role: {} };
  } else {
    const slate = doc.editorType === 1;
    const prev = slate ? postInfo(doc.nodes) : htmlInfo(data);
    const info = slate ? postInfo(input.nodes, prev) : htmlInfo(input.html);
    if (!slate && info.images.some(url => !prev.images.includes(url) && !mediaUrl(url))) throw bad('新增图片必须使用 GameKee CDN 地址');
    next = slate ? (Array.isArray(data) ? input.nodes : { ...data, children: input.nodes }) : input.html;
    const compact = info.text.replace(/\s+/g, '');
    const summary = info.text === prev.text ? common.summary : Array.from(compact).slice(0, 150).join('');
    payload = {
      ...common, summary, game: { game_id: detail.game_id ?? detail.game.id }, content_type: detail.content_type,
      model_ids: detail.model_ids, video: detail.video_format, video_list: safeJsonParse(detail.video_list, detail.video_list),
      vote_list: detail.vote_list, is_admin: detail.is_admin, is_image_text: detail.is_image_text, is_emulator: detail.is_emulator,
      content: slate ? '' : next, content_json: slate ? JSON.stringify(next) : '', image_list: info.images,
      thumb: isDeepStrictEqual(prev.images, info.images) ? detail.thumb : info.thumbs.join(','),
    };
  }
  if (title === detail.title && isDeepStrictEqual(data, next)) throw bad('没有需要保存的修改', 'NO_CHANGES');
  return { payload, next };
}
