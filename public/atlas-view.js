// 每个位置都通过首列标签取值。field() 同时登记显示位置，供检索、跳转和保存核对共用。
export function atlasView(page, { map, field, value, esc, preview = false }) {
  const { byLabel: find, group } = map;
  const txt = (ref, name, cls = '') => field(ref, name, 'text', cls);
  const img = (ref, name, cls = '') => field(ref, name, 'image', cls);
  const text = (label, cls, name = label) => txt(find(label), name, cls);
  const icon = (label, col = 1, cls = 'ba-icon') => img(find(label, col), label, cls);
  const has = ref => Boolean(ref && value(ref)?.length);
  const bound = row => row.slots.filter(f => f.ids.length);
  const more = (label, body, open = false) => body ? `<details class="ba-expand"${open ? ' open' : ''}><summary>${esc(label)}</summary>${body}</details>` : '';
  const line = (name, body) => body ? `<div class="ba-line"><span>${esc(name)}</span><div>${body}</div></div>` : '';
  const labelValue = (ref, name, suffix = '') => `<div class="ba-fact"><b>${txt(ref, name)}${suffix}</b><small>${esc(name)}</small></div>`;

  function banner(profile = false) {
    const title = profile ? `<div><small>${txt(find('假名注音', 2), '假名')}</small><h2>${text('全名')}</h2>
      <div class="ba-identity">繁中译名 ${text('繁中译名')}　简中译名 ${text('简中译名')}</div></div>` :
      `<div><h2>${text('角色名称')} ${icon('稀有度', 2, 'ba-stars')}</h2>
      <div class="ba-identity">${page === 2 ? text('声优') : ['攻击类型', '防御类型', '作用', '所属学园'].map(n => icon(n, 2)).join('')}</div></div>`;
    const aside = profile ? `<div class="ba-campus">${icon('所属学园', 2)} ${text('所属学园')}</div>` : page === 2 ? '' :
      `<div class="ba-role">${icon('位置', 2, 'ba-strip')}${icon('战术作用', 2, 'ba-strip')}</div>
      <div class="ba-terrain">${['市街', '屋外', '屋内'].map(n => `<span title="${n}">${icon(n, 2)}${text(n)}</span>`).join('')}</div>`;
    return `<header class="ba-banner">${icon('角色头像', 1, 'ba-avatar')}${title}${aside}</header>`;
  }

  function levels(rows, name) {
    const list = rows.filter(r => /^LV\d+$/i.test(r.label));
    if (!list.length) return '';
    let current = list.findLastIndex(r => has(r.slots[1]));
    if (current < 0) current = 0;
    return `<div class="ba-levels"><div class="ba-switch" aria-label="${esc(name)}等级">${list.map((r, i) =>
      `<button type="button" data-level="${i}" aria-pressed="${current === i}">${esc(r.label)}</button>`).join('')}</div>
      ${list.map((r, i) => {
        const cost = rows[rows.indexOf(r) + 1];
        return `<div data-rank="${i}" ${current === i ? '' : 'hidden'}>${cost?.label === '技能COST' ? `<span class="ba-cost">COST ${txt(cost.slots[1], `${name} ${r.label} 消耗`)}</span>` : ''}
          ${txt(r.slots[1], `${name} ${r.label} 技能描述`, 'ba-description')}</div>`;
      }).join('')}</div>`;
  }

  function skillCard({ name, rows }) {
    const slot = label => rows.find(r => r.label === label)?.slots[1];
    const main = slot('技能名称');
    const html = `<article class="ba-skill"><div class="ba-skill-head">${img(slot('技能图标'), `${name}图标`, 'ba-skill-icon')}
      <strong>${txt(main, `${name}名称`)}</strong><small>${txt(slot('技能类型'), name)}</small></div>${levels(rows, name)}</article>`;
    return has(main) || has(slot('技能类型')) || rows.some(r => /^LV/.test(r.label) && has(r.slots[1])) ? html : preview ? '' : more(name, html);
  }

  function materials(area) {
    const rows = group(area);
    return more(area, rows.map((r, i) => {
      if (!/^LV\d+$/i.test(r.label)) return '';
      const nums = rows[i + 1];
      return line(r.label, `<div class="ba-items">${bound(r).map(f => `<div>${img(f, '升级材料', 'ba-mat')}
          ${nums?.slots[f.col]?.ids.length && (!nums.label || nums.label === '所需个数') ? txt(nums.slots[f.col], `${r.label} 材料数量`) : ''}</div>`).join('')}</div>`);
    }).join(''));
  }

  function weapon() {
    const rows = group('专武', 0);
    const head = rows.find(r => r.label === '专武数值');
    const stats = rows.filter(r => ['攻击力', '生命值', '治愈力'].includes(r.label));
    const lv = head?.slots.filter(f => has(f)) || [];
    return `<h3 class="ba-rule">专武</h3><div class="ba-weapon">${icon('专武图标', 1, 'ba-gun')}
      <div class="ba-levels"><div class="ba-switch">${lv.map((f, i) => `<button data-level="${i}" aria-pressed="${i === lv.length - 1}">${esc(value(f))}</button>`).join('')}</div>
      ${lv.map((f, i) => `<div class="ba-facts" data-rank="${i}" ${i === lv.length - 1 ? '' : 'hidden'}>${stats.map(r => labelValue(r.slots[f.col], r.label)).join('')}</div>`).join('')}</div></div>
      <h4>${text('专武名称')}</h4>${text('专武描述', 'ba-description')}
      <div class="ba-skill"><div class="ba-skill-head">${img(find('技能图标', 1, '专武'), '专武技能图标', 'ba-skill-icon')}
      <strong>${text('★2技能名称')}</strong></div>${levels(rows, '专武技能')}</div>
      ${line('★3', icon('★3', 2) + text('★3'))}${line('★4', text('★4'))}`;
  }

  function skillPage() {
    const basics = ['稀有度', '所属学园', '作用', '攻击类型', '防御类型', '武器类型', '装备1', '装备2', '装备3'];
    const secondary = s => !has(s.rows[0]?.slots[1]) && !s.rows.some(r => has(r.slots[1]) && (r.label === '技能名称' || /^LV/.test(r.label)));
    const empty = map.skills.filter(secondary);
    return `${banner()}<div class="ba-skills">${map.skills.filter(s => !secondary(s)).map(skillCard).join('')}</div>
      ${!preview && empty.length ? more('备用技能', empty.map(skillCard).join('')) : ''}
      ${materials('EX技能升级材料')}${materials('其他技能升级材料')}
      ${more('技能名词', group('技能名词').filter(r => bound(r).length).map(r => line(r.label, img(r.slots[1], '名词图标', 'ba-icon') + txt(r.slots[2], '名词解释'))).join(''))}
      ${weapon()}
      ${more('爱用品', `<h4>${icon('爱用品图标')} ${text('爱用品名称')}</h4>${text('爱用品描述', 'ba-description')}
        ${line('T1 效果', text('T1效果'))}${line('T2 效果', icon('T2技能图标') + text('T2效果'))}
        ${line('T2 材料', group('爱用品', 0).filter(r => r.label === 'T2所需升级材料').flatMap(bound).map(f => img(f, 'T2 升级材料', 'ba-mat')).join(''))}
        ${txt(find('技能描述', 1, '爱用品'), '爱用品技能描述', 'ba-description')}${levels(group('爱用品', 0), '爱用品技能')}`, has(find('爱用品名称')))}
      ${more('角色属性与装备', basics.map(n => line(n, (n.startsWith('装备') || n === '武器类型' ? icon(n, 2) : '') + text(n))).join(''))}`;
  }

  function profilePage() {
    const gifts = group('礼物偏好').flatMap(bound);
    const gift = f => img(f, '礼物', 'ba-mat');
    return `${banner(true)}<div class="ba-facts">${['年龄', '生日', '身高', '画师', '实装日期', '回忆大厅解锁等级'].map(n => labelValue(find(n), n === '回忆大厅解锁等级' ? '回忆大厅' : n, n === '回忆大厅解锁等级' ? ' 级解锁' : '')).join('')}</div>
      <div class="ba-paper">${['兴趣爱好', 'MomoTalk状态消息', '声优', '个人简介'].map(n => line(n, text(n))).join('')}</div>
      ${more('读音与考据', group('学生信息').filter(r => ['假名注音','角色考据','专武考据'].includes(r.label)).map(r => line(r.label, bound(r).map(f => txt(f, r.label)).join(' '))).join(''))}
      <h4>礼物偏好</h4><div class="ba-items">${gifts.filter(has).map(gift).join('')}</div>
      ${preview ? '' : more('添加礼物', `<div class="ba-items">${gifts.filter(f => !has(f)).map(gift).join('')}</div>`)}
      <h4>互动家具</h4>${group('互动家具').filter(r => bound(r).length).map(r => `<div class="ba-furniture">${bound(r).map(f => img(f, r.label, 'ba-wide')).join('')}</div>`).join('')}
      ${more('情人节巧克力', icon('巧克力图', 1, 'ba-mat') + text('巧克力名称') + text('巧克力简介', 'ba-description'), has(find('巧克力名称')))}
      <h4>相关同名角色</h4><div class="ba-items">${group('相关同名角色').filter(r => r.label === '同名角色名称').map(r => `<div>${img(r.slots[2], '同名角色头像', 'ba-avatar')} ${txt(r.slots[1], '同名角色名称')}${more('链接', txt(r.slots[3], '同名角色链接'))}</div>`).join('')}</div>`;
  }

  function voicePage() {
    const rows = group('语音台词').filter(r => r.slots[1]?.ids.length && (!preview || bound(r).slice(1).some(has)));
    const names = [...new Set(rows.map(r => r.label))];
    return banner() + names.map((name, i) => more(name, rows.filter(r => r.label === name).map(r => {
      const [_, title, jp, cn, audio, extra, zh, kr] = r.slots;
      const caption = `${name} · ${value(title) || '台词'}`;
      return `<div class="ba-paper"><div class="ba-voice-head"><strong>${txt(title, caption)}</strong>${field(audio, `${caption} 日配`, 'audio')}</div>
        ${txt(cn, `${caption} 中文台词`, 'ba-description')}${more('原文与其他配音', line('原文', txt(jp, `${caption} 日文台词`)) +
          line('补充', txt(extra, `${caption} 补充`)) + line('中配', field(zh, `${caption} 中配`, 'audio')) + line('韩配', field(kr, `${caption} 韩配`, 'audio')))}</div>`;
    }).join(''), i === 0)).join('');
  }

  function galleryPage() {
    const art = group('立绘').filter(r => /^立绘\d+$/.test(r.label));
    return `<h3>官方介绍</h3>${group('官方介绍').filter(r => /^官方介绍\d+$/.test(r.label)).map(r => img(r.slots[1], r.label, 'ba-wide')).join('')}
      <h3>回忆大厅</h3>${icon('回忆大厅', 1, 'ba-wide')}${line('BGM', field(find('BGM'), '大厅音乐', 'audio'))}
      <h3>立绘</h3><div class="ba-portraits">${art.map(r => `<div>${img(r.slots[2], r.label, 'ba-wide')}${txt(r.slots[1], `${r.label}名称`)}</div>`).join('')}</div>
      <h3>表情</h3>${field(find('角色表情'), '角色表情', 'imageset')}
      ${['设定集','本家画','官方衍生','视频'].map(n => more(n, group(n).filter(r => bound(r).length).map(r => line(r.label || r.parent, bound(r).map(f => {
        if (f.type === 'video') return field(f, r.label, 'video');
        if (f.type === 'text') return txt(f, r.label || `${r.parent}说明`);
        return img(f, r.label || r.parent, 'ba-mat');
      }).join(' '))).join(''))).join('')}`;
  }

  function growthPage() {
    const attrs = ['初始数据','顶级数据'];
    const format = (r, start = 1) => r.slots.filter(f => f.col >= start && f.col % 2 === start % 2 && r.slots[f.col + 1]?.ids.length)
      .map(f => `<div class="ba-pair">${txt(f, '属性名称')} ${txt(r.slots[f.col + 1], value(f) || '属性值')}</div>`).join('');
    const gear = group('满级装备');
    return `<h2>${text('角色名称')}</h2><div class="ba-levels"><div class="ba-switch"><button data-level="0" aria-pressed="false">初始能力</button><button data-level="1" aria-pressed="true">最大培养</button></div>
      ${attrs.map((n, idx) => `<div class="ba-stats" data-rank="${idx}" ${idx ? '' : 'hidden'}>${group(n).flatMap(r => bound(r).map(f => {
        const label = f.col === 1 ? r.label : value(r.slots[f.col - 1]);
        return `<div>${esc(label)}<b>${txt(f, `${n} ${label}`)}</b></div>`;
      })).join('')}</div>`).join('')}</div>
      <h4>专武　Lv.60</h4><div class="ba-facts">${icon('专武图标', 1, 'ba-gun')}${['攻击力','生命值','治愈力'].map(n => labelValue(find(n, 5, '专武'), n)).join('')}</div>
      <h4>装备</h4>${gear.filter(r => r.slots[1]?.ids.length).map((r,i) => {
        const extra = gear[gear.indexOf(r) + 1];
        return line(`装备 ${i + 1}`, icon(`装备${i+1}`, 2) + txt(r.slots[1], '装备阶级') + format(r, 2) + (extra && !extra.label ? format(extra, 2) : ''));
      }).join('')}
      <h4>爱用品</h4>${group('爱用品', 4).map(r => format(r)).join('')}
      <h4>能力解放</h4>${group('能力解放', 4).map(r => format(r)).join('')}
      ${more('附加属性与材料', group('能力解放', 1).map(r => {
        if (r.label.startsWith('附加属性')) return line(value(r.slots[1]) || r.label, txt(r.slots[2], r.label));
        return bound(r).map(f => img(f, '能力解放材料', 'ba-mat')).join('');
      }).join(''))}
      <h4>羁绊等级奖励</h4>${group('羁绊等级奖励').filter(r => r.label.startsWith('羁绊角色')).map(r => line(r.label, img(r.slots[1], '羁绊角色头像', 'ba-mat') + format(r, 2))).join('')}`;
  }

  function ratingPage() {
    const ratings = group('角色评测').filter(r => r.label && !['综合评分', '角色评测'].includes(r.label));
    return `${banner()}<div class="ba-paper"><div class="ba-total">${icon('综合评分', 1, 'ba-skill-icon')}综合评分：${txt(find('综合评分', 2), '综合评分')}</div>
      <div class="ba-rating">${ratings.map(r => `<div><small>${img(r.slots[1], `${r.label}图标`, 'ba-icon')} ${esc(r.label)}</small><b>${txt(r.slots[2], r.label)}</b></div>`).join('')}</div></div>
      ${more('技能简介', ['EX','NS','PS','SS'].map(n => line(n, text(n))).join(''), group('技能简介').some(r => has(r.slots[1])))}
      <article class="ba-paper"><h3>就业场合</h3>${text('就业场合', 'ba-description')}</article>
      <article class="ba-paper"><h3>抽取建议</h3>${text('抽取与培养建议', 'ba-description')}</article>`;
  }
  return [skillPage, profilePage, voicePage, galleryPage, growthPage, ratingPage][page]();
}
