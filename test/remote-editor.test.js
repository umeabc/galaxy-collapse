import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { GamekeeClient } from '../src/gamekee/client.js';
import { parseGamekeeTarget, prepareEdit, readDocument } from '../src/gamekee/editor.js';
import { atlasType, changeFor, mapAtlas } from '../public/atlas-map.js';
import { atlasView } from '../public/atlas-view.js';
import { makeServices, testConfig } from './helpers.js';

const src = '//cdnimg-v2.gamekee.com/wiki2.0/pro/829/images/a.png';
const cell = (key, value, extra) => ({ key, type: 'text', value, ...extra });
const row = (key, label, ...values) => [cell(`row-${key}`, label, { isGlobal: true }), ...values];
function fixture() {
  return {
    baseData: [
      row(1, '角色名称', cell('name', '测试生')),
      row(2, '角色头像', cell('avatar', '', { custom: 1 }), cell('spare', src, { type: 'image' })),
      row(3, '技能'), row(4, '技能类型', cell('ex', 'EX技能', { isGlobal: true })),
      row(5, 'LV1', cell('ex1', '旧描述')), row(6, '技能COST', cell('cost', '5')),
      row(7, '技能类型', cell('ns', '普通技能')), row(8, 'LV1', cell('ns1', '每 30 秒')),
      row(9, '学生信息'), row(10, '个人简介', cell('bio', '简介')),
      row(11, '角色表情', cell('faces', [src], { type: 'imageset' })),
      row(12, '回忆大厅文件', cell('live', { key: 'anim' }, { type: 'live2d' })),
      row(13, '回忆大厅', cell('locked', src, { type: 'image', reallyAuth: { isOpen: true } })),
      row(14, '配音大类'), row(15, '通常', cell('title', '标题'), cell('jp', ''), cell('cn', '台词'), cell('audio', '这里放语音')),
    ],
    custom: { style: 123 }, styleData: [{ name: '皮肤1', data: [row(16, '角色名称', cell('skin', '皮肤'))] }],
  };
}
const bindings = Object.fromEntries(Object.entries({
  1: 'name', 3: 'avatar', 41: 'locked', 42: 'live', 48: 'ex', 49: 'ex1', 50: 'cost', 139: 'ns', 140: 'ns1',
  342: 'bio', 358: 'bio', 560: 'title', 561: 'jp', 562: 'cn', 564: 'audio', 2120: 'faces',
}).map(([id, key]) => [id.padStart(8, '0'), key]));
const remote = (editorType = 3, content = fixture()) => {
  const detail = { id: 42, game_id: 829, game: { alias: 'ba' }, editor_type: editorType, title: '页面标题', version: 'v1',
    updated_at: 111, entry_id: 99, type: 4, tag: '2', summary: '原摘要', thumb: '自定义封面', server_id: 0, limit_age: 1, privateInfo: 'private' };
  return {
    alias: 'ba', gameId: '829', detail, content, bindings: { ...bindings }, calls: [],
    cookieStatus: () => ({ hasUserToken: true }), getArticle: async () => ({ ...detail }),
    async readEditorBody() { return typeof this.content === 'string' ? this.content : JSON.stringify(this.content); },
    async getAtlasBindings() { return { ...this.bindings }; },
    articleUrl: id => `https://www.gamekee.com/ba/${id}`,
    async editArticle(id, payload) {
      this.calls.push({ id, payload }); this.content = payload.content_json ? JSON.parse(payload.content_json) : payload.content;
      detail.title = payload.title; detail.version += 'x';
    },
  };
};
const input = (doc, changes) => ({ kind: doc.kind, title: doc.title, revision: doc.revision, changes });
const change = { rowKey: 'row-8', key: 'ns1', type: 'text', value: '每 20 秒' };

test('编辑地址只提取已配置站点的 ID，不请求用户输入的网址', () => {
  for (const v of [42, ' 42 ', 'https://gamekee.com/ba/42.html?ref=1#x', 'https://www.gamekee.com/ba/rich-table?id=42', 'https://www.gamekee.com/ba/42']) {
    assert.equal(parseGamekeeTarget(v, 'ba'), 42);
  }
  for (const v of [null, 0, '01', -1, '1e2', ['42'], 'https://www.gamekee.com/other/42', 'https://gamekee.com.evil.org/ba/42',
    'https://a@gamekee.com/ba/42', 'https://localhost/ba/42', 'https://gamekee.com:8443/ba/42', '9007199254740993']) {
    assert.throws(() => parseGamekeeTarget(v, 'ba'), { code: 'INVALID_GAMEKEE_TARGET' });
  }
});

test('CDN 仅请求同游戏、同文章、同版本指针，不带登录头、不跟随跳转', async () => {
  const client = new GamekeeClient({ gameId: '829', alias: 'ba', cookieText: 'userToken=private; userUid=1', fetchImpl: async (url, init) => {
    assert.equal(init.redirect, 'error'); assert.ok(init.headers.Referer); assert.ok(init.headers.Origin);
    assert.equal(init.headers.Cookie, undefined); assert.equal(init.headers['Access-Token'], undefined);
    return Response.json({ content: 'body', editor_type: 3 });
  } });
  const detail = { id: 42, editor_type: 3, version: 'v1', content_cdn: '//api-cdn.gamekee.com/wiki2.0/pro/829/content/42.json?v=v1' };
  assert.equal(await client.readEditorBody(detail), 'body');
  for (const invalid of ['http://localhost/', detail.content_cdn.replace('829','900'), detail.content_cdn.replace('42','24'),
    detail.content_cdn.replace('v1','v2'), detail.content_cdn.split('?')[0]]) {
    await assert.rejects(client.readEditorBody({ ...detail, content_cdn: invalid }), { code: 'EDITOR_CONTENT_UNAVAILABLE' });
  }
});

test('图鉴按灰色首列和技能分组定位；EX 增减等级不影响普通技能，重复绑定不丢失', () => {
  for (const extra of [false, true]) {
    const data = fixture();
    if (extra) data.baseData.splice(6, 0, row(17, 'LV6', cell('ex6', '新增一行')));
    const map = mapAtlas(data, bindings);
    const ns = map.skills[1].rows.find(r => r.label === 'LV1').slots[1];
    assert.equal(ns.name, '普通技能 / LV1');
    assert.deepEqual(changeFor(ns, '每 20 秒'), change);
    assert.equal(changeFor(ns, ns.cell.value), null);
    assert.match(map.fields.get('cost').name, /EX技能.*技能COST.*LV1/);
    assert.deepEqual(map.fields.get('bio').ids, ['00000342', '00000358']);
    assert.deepEqual(map.fields.get('avatar').alternatives, [src]);
    assert.equal(map.fields.get('spare').locked, true);
    assert.throws(() => changeFor(map.fields.get('ex'), 'TEST'));
    const placed = new Set();
    for (let page = 0; page < 6; page++) {
      const view = atlasView(page, { map, value: ref => ref?.cell.value, esc: String, field: (ref, name, type) => {
        if (ref && !ref.locked) { assert.equal(type, ref.type, name); placed.add(ref.cell.key); }
        return '';
      } });
      assert.doesNotMatch(view, /<table/);
    }
    for (const key of ['name','avatar','ex1','cost','ns1','bio','faces','audio']) assert.ok(placed.has(key), key);
  }
  assert.equal(atlasType(['00002176']), 'text');
  assert.equal(atlasType(['00002175']), 'image');
});

test('图鉴保存仅改变选中行内容及允许的媒体类型；不接受客户端替换整表或元数据', async () => {
  const client = remote(), current = await readDocument(client, 'atlas', 42);
  const edits = [change, { key:'avatar', rowKey:'row-2', type:'image', value: src },
    { key:'audio', rowKey:'row-15', type:'audio', value: src.replace('.png', '.mp3') }];
  const { payload, next } = prepareEdit(current, { ...input(current.doc, edits), entry_id: 0, tag:'7', atlas:{} }, 100);
  assert.equal(payload.entry_id, 99); assert.equal(payload.tag, '2'); assert.equal(payload.limit_age, 1);
  assert.equal(payload.ba_role.icon, src); assert.equal(payload.ba_role.name, '测试生');
  assert.equal(payload.editor_type, 3); assert.equal(payload.privateInfo, undefined); assert.equal(current.doc.privateInfo, undefined);
  const expected = fixture();
  for (const edit of edits) Object.assign(expected.baseData.flat().find(c => c.key === edit.key), { type:edit.type, value:edit.value });
  assert.deepEqual(JSON.parse(payload.content_json), expected); assert.deepEqual(next, expected);
  assert.deepEqual(current.data, fixture());
});

test('拒绝错行、首列、重复键、模板公共字段、备用位、受限资源和类型错配', async () => {
  const current = await readDocument(remote(), 'atlas', 42);
  for (const [rowKey, key, type = 'text', value = 'X'] of [
    ['row-8','ex1'], ['row-1','row-1'], ['row-4','ex'], ['row-2','spare','image',src], ['row-12','live'],
    ['row-13','locked','image',src], ['row-2','avatar','image','https://evil.org/1.png'], ['row-8','ns1','image',src],
    ['row-11','faces','imageset',['javascript:alert(1)']], ['row-1','name','text',' '], ['row-16','skin'],
  ]) assert.throws(() => prepareEdit(current, input(current.doc, [{ key, rowKey, type, value }]), 100), { code: 'INVALID_EDIT' });
  assert.throws(() => prepareEdit(current, input(current.doc, [change, change]), 100), { code:'INVALID_EDIT' });
  assert.throws(() => prepareEdit(current, input(current.doc, []), 100), { code:'NO_CHANGES' });
  const broken = remote(); broken.content.baseData[1][1].key = 'name';
  await assert.rejects(readDocument(broken, 'atlas', 42), { code:'UNSUPPORTED_EDITOR' });
  await assert.rejects(readDocument(remote(), 'post', 42), { code:'UNSUPPORTED_EDITOR' });
});

test('帖子保留原始容器、特殊节点和封面；新增图片走 GameKee，禁止外域新增', async () => {
  const body = { schema: 2, children: [{ type:'flod', title:'折叠', children:[{type:'paragraph', children:[{ text:'原文', bold:true }] }] },
    { type:'special', other:{ saved:true }, children:[{text:''}] }] };
  const current = await readDocument(remote(1,body), 'post', 42);
  const nodes = structuredClone(current.doc.nodes);
  nodes[0].children[0].children[0].text = '新正文';
  const edit = () => prepareEdit(current, { title:'原标题', nodes }, 50);
  assert.equal(edit().next.schema, 2); assert.deepEqual(edit().next.children[1],body.children[1]);
  assert.equal(edit().payload.thumb, '自定义封面'); assert.equal(edit().payload.summary,'新正文');
  nodes.push({type:'image',src,children:[{text:''}]});
  assert.deepEqual(edit().payload.image_list, [src]); assert.equal(edit().payload.thumb,src);
  nodes.at(-1).src = 'https://example.com/1.png'; assert.throws(edit, {code:'INVALID_EDIT'});
  const legacy = await readDocument(remote(0,'<p>old</p>'), 'post', 42);
  assert.equal(prepareEdit(legacy, { title:'HTML', html:'<p>new</p>' }, 50).payload.content, '<p>new</p>');
});

test('保存前检查版本、正文、绑定和并发；写入仅一次并回读 JSON 全量一致', async t => {
  const s = makeServices(), client = remote(); t.after(() => s.db.close());
  s.publish.gamekeeFactory = () => client;
  const open = () => s.editor.open({kind:'atlas', target:42});
  const doc = await open(), data = input(doc,[change]);
  client.bindings = Object.fromEntries(Object.entries(bindings).reverse());
  assert.equal((await open()).revision,doc.revision);
  client.bindings['00000562'] = 'moved';
  await assert.rejects(s.editor.save(42,data),{code:'EDITOR_CONFLICT'});
  client.bindings = bindings; client.content.baseData[7][1].value = '并发更新';
  await assert.rejects(s.editor.save(42,data),{code:'EDITOR_CONFLICT'});
  client.content = fixture(); assert.equal(client.calls.length,0);
  const save = s.editor.save(42,data);
  await assert.rejects(s.editor.save(42,data),{code:'EDITOR_BUSY'});
  const result = await save;
  assert.equal(result.verified,true); assert.equal(client.calls.length,1); assert.equal(client.calls[0].id,42);
  assert.notEqual(result.document.revision,doc.revision); assert.equal(result.document.atlas.baseData[7][1].value, change.value);
  await assert.rejects(s.editor.save(42,data),{code:'EDITOR_CONFLICT'});
  client.editArticle = async () => { throw Object.assign(new Error(),{code:'NETWORK_ERROR'}); };
  await assert.rejects(s.editor.save(42,input(result.document,[{...change,value:'回退'}])),{code:'EDITOR_UNKNOWN_RESULT'});
});

test('编辑器 HTTP：同源检查、匿名只读、二进制上传、帖子原位改写及错误回传', async t => {
  const { app, services:s, close } = createApp({ config:testConfig(), startWorker:false });
  const server = app.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => { server.close(); close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/gamekee/editor`;
  const client = remote(1,[{type:'paragraph', children:[{text:'原文'}]}]);
  s.publish.gamekeeFactory = () => client;
  const post = (path,body,headers={}) => fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  assert.equal((await post('/open',{}, {origin:'https://example.org'})).status,403);
  const response = await post('/open',{kind:'post',target:'https://www.gamekee.com/ba/42'});
  assert.equal(response.headers.get('cache-control'),'no-store');
  const doc = await response.json(); doc.nodes[0].children[0].text = '更新';
  client.cookieStatus = () => ({hasUserToken:false});
  assert.equal((await post('/42/save',doc)).status,401);
  client.cookieStatus = () => ({hasUserToken:true});
  const saved = await (await post('/42/save',doc)).json(); assert.equal(saved.verified,true);
  assert.equal((await post('/42/save',doc)).status,409); assert.equal(client.calls.length,1);
  s.publish.uploadEditorImage = async bytes => { assert.deepEqual(bytes,Buffer.from([1,2,3])); return {src}; };
  const image = await fetch(base+'/image',{ method:'POST',headers:{'Content-Type':'application/octet-stream'},body:Buffer.from([1,2,3]) });
  assert.deepEqual(await image.json(),{src});
});

test('图鉴预览：旧 CDN 二进制图片按图片头识别，非图片、超长及非白名单地址不转发', async t => {
  const { app, services, close } = createApp({ config: testConfig(), startWorker: false });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.close(); close(); });
  const get = (url = `https:${src}`) => fetch(`http://127.0.0.1:${server.address().port}/api/proxy/image?url=${encodeURIComponent(url)}`);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const headers = { 'Content-Type': 'binary/octet-stream' };
  services.publish.fetchImpl = async (url, opts) => {
    assert.equal(opts.redirect, 'error'); assert.equal(opts.headers.Cookie, undefined);
    return new Response(png, { headers });
  };
  const image = await get();
  assert.equal(image.status, 200); assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  services.publish.fetchImpl = async () => new Response('<svg/>', { headers });
  assert.equal((await get()).status, 502);
  services.publish.fetchImpl = async () => new Response(png, { headers: { ...headers, 'Content-Length': String(31*1024*1024) } });
  assert.equal((await get()).status, 413);
  assert.equal((await get('https://localhost/image.png')).status, 403);
});
