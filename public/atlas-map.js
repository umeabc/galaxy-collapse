// 图鉴行号随模板版本改变。以首列的名称划分展示区域，以行首 key + 单元格 key 提交。
export const sections = ['角色技能', '学生档案', '语音台词', '影画鉴赏', '养成模拟', '角色评测'];
const starts = new Map([
  ['角色名称', '基本信息'], ['立绘1', '立绘'], ['回忆大厅', '回忆大厅'], ['技能', '角色技能'],
  ['EX技能升级材料', 'EX技能升级材料'], ['其他技能升级材料', '其他技能升级材料'], ['技能名词', '技能名词'],
  ['专武', '专武'], ['爱用品', '爱用品'], ['学生信息', '学生信息'], ['礼物偏好', '礼物偏好'],
  ['互动家具1', '互动家具'], ['情人节巧克力', '情人节巧克力'], ['能力解放', '能力解放'],
  ['相关同名角色', '相关同名角色'], ['配音大类', '语音台词'], ['官方介绍1', '官方介绍'], ['角色表情', '表情'],
  ['设定集（日语）', '设定集'], ['本家画', '本家画'], ['官方衍生', '官方衍生'], ['视频', '视频'],
  ['初始数据', '初始数据'], ['顶级数据', '顶级数据'], ['装备', '满级装备'], ['羁绊等级奖励', '羁绊等级奖励'],
  ['角色评测', '角色评测'], ['技能简介', '技能简介'], ['就业场合', '建议'],
]);
const skillNames = ['EX技能', 'EX技能 2', 'EX技能 3', 'EX技能 4', '普通技能', '普通技能 2', '被动技能', '辅助技能'];
const pages = new Map([['学生信息', 1], ['语音台词', 2], ['官方介绍', 3], ['初始数据', 4], ['角色评测', 5]]);
const plain = cell => cell?.type === 'text' ? String(cell.value ?? '').replace(/\s+/g, '').trim() : '';

// 原站空媒体位存为 text。只允许已核实的模板绑定转换类型，不能按空白或 URL 猜测。
const imageIds = new Set([
  2, 3, 4, 6, 9, 11, 12, 13, 14, 41, 47, 60, 72, 85, 138, 151, 164, 178, 311, 324, 327, 329, 331,
  472, 485, 498, 511, 2571, 2576, 2582, 2587, 2592, 2598, 2617, 2620, 2623, 2626, 2632, 2635, 2736,
]);
for (const [from, to, step = 1] of [
  [16,40,2], [98,136,2], [191,279,2], [282,306,3], [361,437], [528,540,2], [542,557,3],
  [2116,2119], [2121,2138], [2141,2187,2], [2228,2231], [2233,2236], [2286,2304,2], [2738,2750,2], [2784,2798,2],
]) for (let i = from; i <= to; i += step) imageIds.add(i);

export function atlasType(ids) {
  for (const id of ids.map(Number)) {
    if (imageIds.has(id)) return 'image';
    if (id === 2120) return 'imageset';
    if (id === 45 || (id >= 564 && id <= 2106 && [4,5,6].includes(id % 10)) || (id >= 2313 && id <= 2315)) return 'audio';
    if (id >= 2189 && id <= 2213 && id % 2 === 1) return 'video';
    if (id >= 42 && id <= 44) return 'live2d';
  }
  return 'text';
}

export function mapAtlas(atlas, bindings) {
  const reverse = new Map();
  for (const [id, key] of Object.entries(bindings)) {
    if (!/^\d{8}$/.test(id) || !key || key === 'undefined') continue;
    if (!reverse.has(key)) reverse.set(key, []);
    reverse.get(key).push(id);
  }
  const rows = [], fields = new Map(), skills = [];
  function addRows(source, sheet = '') {
    let group = sheet || '基本信息', page = 0, context = '', level = '', parent = '', skill = null;
    source.forEach((cells, i) => {
      if (!cells.length) return;
      const label = plain(cells[0]);
      if (starts.has(label)) {
        group = starts.get(label);
        page = pages.get(group) ?? page;
        context = ''; level = ''; skill = null;
      }
      if (label === '技能类型') {
        group = '角色技能';
        context = plain(cells[1]) || skillNames[skills.length] || `技能 ${skills.length + 1}`;
        if (skills.some(s => s.name === context)) context += ` ${skills.length + 1}`;
        skill = { name: context, rows: [] };
        skills.push(skill);
      }
      if (/^LV\d+$/i.test(label)) level = label;
      if (label) parent = label;
      const row = { label, parent, group, context, page, index: i, rowKey: cells[0].key, slots: [], sheet };
      rows.push(row);
      if (skill) skill.rows.push(row);
      cells.forEach((cell, col) => {
        if (col === 0) return;
        const ids = reverse.get(cell.key) || [];
        const qualifier = label === '技能COST' || label === '所需个数' ? level : '';
        const name = [sheet, context || group, label || parent, qualifier].filter(Boolean).filter((v, n, a) => a[n - 1] !== v).join(' / ');
        const type = atlasType(ids);
        const ref = {
          cell, ids, name, page, rowKey: row.rowKey, label: label || parent, col,
          position: `${String.fromCharCode(65 + col)}${i + 1}`,
          type, locked: Boolean(!ids.length || sheet || cell.isGlobal || cell.reallyAuth?.isOpen || type === 'live2d' ||
            (type !== cell.type && !(cell.type === 'text' && (!cell.value || (type === 'audio' && cell.value === '这里放语音'))))),
        };
        row.slots[col] = ref;
        fields.set(cell.key, ref);
      });
      // 模板中同一行、同类备用图可以复用；备用位本身不写入。
      const alternatives = row.slots.filter(f => !f.ids.length && f.cell.type === 'image' && !f.cell.reallyAuth?.isOpen && f.cell.value);
      if (alternatives.length) for (const ref of row.slots.filter(f => f.ids.length && f.type === 'image')) {
        ref.alternatives = alternatives.map(f => f.cell.value);
      }
    });
  }
  addRows(atlas.baseData);
  for (const style of atlas.styleData) addRows(style.data, style.name || '皮肤');
  const group = (name, page) => rows.filter(r => !r.sheet && r.group === name && (page === undefined || r.page === page));
  const byLabel = (label, col = 1, area, occurrence = 0) => rows.filter(r => !r.sheet && r.label === label && (!area || r.group === area))[occurrence]?.slots[col];
  return { fields, rows, skills, group, byLabel };
}

export function changeFor(ref, value, type = ref.cell.type) {
  if (ref.locked) throw new Error('公共字段或特殊资源不可修改');
  if (type === ref.cell.type && JSON.stringify(value) === JSON.stringify(ref.cell.value)) return null;
  return { key: ref.cell.key, rowKey: ref.rowKey, type, value };
}
