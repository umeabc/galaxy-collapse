import test from 'node:test';
import assert from 'node:assert/strict';
import { PublishService } from '../src/services/publish.js';
import { AppError } from '../src/util.js';

// 本地生成的小图，覆盖两种 GIF 版本以及有损、无损、扩展 WebP。
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAAAAAClGgl+AAAAD0lEQVR4nGPUYmBgYkDFAAOWADQMz7GvAAAAAElFTkSuQmCC', 'base64');
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAHAAYBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKX//2Q==', 'base64');
const gif = Buffer.from('R0lGODdhBQAEAIEAACoqKgAAAAAAAAAAACwAAAAABQAEAAAICQABCBxIsGDBgAA7', 'base64');
const gif89 = Buffer.from('R0lGODlhCQAJAIEAAB4eHgAAAAAAAAAAACH5BAEUAAAALAAAAAAJAAkAAAgRAAEIHEiwoMGDCBMqXMhwYEAAOw==', 'base64');
const webp = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoIAAkAAUAmJaQAA3AA/vn4gAA=', 'base64');
const webpL = Buffer.from('UklGRiIAAABXRUJQVlA4TBYAAAAvBkABAAdQlapUpf8BgCD8b5uI6H8I', 'base64');
const webpX = Buffer.from('UklGRkgAAABXRUJQVlA4WAoAAAAQAAAACQAABwAAQUxQSAoAAAABB1DaiAhERP8DVlA4IBgAAAAwAQCdASoKAAgAAUAmJaQAA3AA/vsrwAA=', 'base64');

const login = 'userToken=mock-login; userUid=399789';
const obsParams = encodeURIComponent(JSON.stringify({
  access_key_id: 'mock-key', secret_access_key: 'mock-secret', security_token: 'mock-ticket',
  bucket_name: 'mock-bucket', server: 'obs.cn-north-1.myhuaweicloud.com', path: { image: 'images' },
}));
const obsLogin = `${login}; obs_client_params=${obsParams}`;
const cos = {
  provider: 'cos', access: 'mock-key', secret: 'mock-secret', security_token: 'mock-ticket',
  bucket_name: 'mock-bucket', region: 'ap-shanghai', path: { image: 'images' },
};

function setup(cookieText, reply = () => new Response(null, { status: 200 })) {
  const requests = [];
  const service = new PublishService({
    config: { gamekee: { baseUrl: 'https://gamekee.invalid' }, publishTimeoutMs: 5000 },
    settings: { getSnapshot: () => ({ gamekeeCookieText: cookieText, gamekeeGameId: '829', gamekeeAlias: 'ba' }) },
    fetchImpl: async (url, init) => {
      requests.push({ url: new URL(url), ...init });
      return reply(init.method);
    },
  });
  return { service, requests };
}

function checkUpload(result, request, cdn, buffer, width, height, ext) {
  assert.equal(request.method, 'PUT');
  assert.equal(request.body, buffer);
  assert.equal(request.headers['content-type'], `image/${ext === 'jpg' ? 'jpeg' : ext}`);
  assert.equal(request.headers.Cookie, undefined);
  assert.equal(request.headers['Access-Token'], undefined);
  assert.ok(request.url.pathname.startsWith(`/images/w_${width}/h_${height}/399789/`));
  assert.ok(request.url.pathname.endsWith(`.${ext}`));
  const src = `//${cdn}${request.url.pathname}`;
  assert.deepEqual(result, { url: `https:${src}`, src, width, height, bytes: buffer.length });
}

function checkError(code, status) {
  return error => {
    assert.ok(error instanceof AppError);
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    assert.equal(error.details, null);
    assert.match(error.message, /[\u4e00-\u9fff]/);
    assert.doesNotMatch(error.message, /mock-|myqcloud|myhuaweicloud/);
    return true;
  };
}

test('编辑器图片：用设置里的 Cookie 获取 COS 凭证，原图直传，只返回公开 CDN 信息', async () => {
  const { service, requests } = setup(login, method => method === 'GET'
    ? Response.json({ code: 0, data: cos }) : new Response(null, { status: 200 }));
  const result = await service.uploadEditorImage(png);
  assert.equal(requests.length, 2);
  const [get, put] = requests;
  assert.equal(get.method, 'GET');
  assert.equal(get.url.href, 'https://gamekee.invalid/v1/public/getObsCredential');
  assert.equal(get.headers.Cookie, login);
  assert.equal(get.headers['Access-Token'], 'mock-login');
  assert.equal(put.url.hostname, 'mock-bucket.cos.ap-shanghai.myqcloud.com');
  assert.equal(put.headers['x-cos-security-token'], 'mock-ticket');
  checkUpload(result, put, 'cdnimg-v2.gamekee.com', png, 3, 5, 'png');
});

test('编辑器图片：站点临时凭证也可指定 OBS', async () => {
  const data = { ...cos, provider: 'obs', end_point: 'https://obs.cn-north-1.myhuaweicloud.com' };
  const { service, requests } = setup(login, method => method === 'GET'
    ? Response.json({ code: 0, data }) : new Response(null, { status: 200 }));
  const result = await service.uploadEditorImage(png);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].url.hostname, 'mock-bucket.obs.cn-north-1.myhuaweicloud.com');
  checkUpload(result, requests[1], 'cdnimg02.gamekee.com', png, 3, 5, 'png');
});

test('编辑器图片：已存 OBS 凭证无需额外请求，按实际头部设置扩展名、类型和尺寸', async () => {
  const { service, requests } = setup(obsLogin);
  for (const [image, width, height, ext] of [
    [jpeg, 6, 7, 'jpg'], [gif, 5, 4, 'gif'], [gif89, 9, 9, 'gif'],
    [webp, 8, 9, 'webp'], [webpL, 7, 6, 'webp'], [webpX, 10, 8, 'webp'],
  ]) {
    const result = await service.uploadEditorImage(image);
    assert.equal(requests.length, 1);
    const put = requests.pop();
    assert.equal(put.url.hostname, 'mock-bucket.obs.cn-north-1.myhuaweicloud.com');
    assert.equal(put.headers['x-obs-security-token'], 'mock-ticket');
    checkUpload(result, put, 'cdnimg02.gamekee.com', image, width, height, ext);
  }
});

test('编辑器图片：拒绝空数据、超限、SVG、伪装或损坏的头部和无效尺寸，不请求凭证', async () => {
  const { service, requests } = setup(login);
  for (const data of [undefined, {}, Buffer.alloc(0)]) {
    await assert.rejects(service.uploadEditorImage(data), checkError('IMAGE_REQUIRED', 400));
  }
  const tooLarge = Buffer.alloc(30 * 1024 * 1024 + 1);
  await assert.rejects(service.uploadEditorImage(tooLarge), checkError('IMAGE_TOO_LARGE', 413));
  const badByte = (image, offset) => {
    const copy = Buffer.from(image);
    copy[offset] = 0;
    return copy;
  };
  const jpegFrame = jpeg.indexOf('\xff\xc0', 0, 'latin1');
  for (const data of [
    tooLarge.subarray(1), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from('GIF89a<svg onload="alert(1)"/>;'),
    png.subarray(0, 24), badByte(png, 4), badByte(png, 12), badByte(png, 19), badByte(png, 23),
    badByte(gif, 5), badByte(gif, 6), badByte(gif, 25), badByte(jpeg, 2),
    badByte(jpeg, jpegFrame + 3), badByte(jpeg, jpegFrame + 4), jpeg.subarray(0, -2),
    badByte(webp, 23), badByte(webpL, 20), badByte(webpX, 16), webp.subarray(0, 30),
  ]) {
    await assert.rejects(service.uploadEditorImage(data), checkError('IMAGE_UNSUPPORTED', 415));
  }
  assert.equal(requests.length, 0);
});

test('编辑器图片：缺少 userUid 或 userToken、已过期时，即使有 OBS 凭证也不上传', async () => {
  const expired = Buffer.from('{"exp":1}').toString('base64url');
  for (const auth of ['', 'userUid=399789', 'userToken=mock-login', `userUid=399789; userToken=h.${expired}.s`]) {
    const { service, requests } = setup(`${auth}; obs_client_params=${obsParams}`);
    await assert.rejects(service.uploadEditorImage(png), checkError('AUTH_REQUIRED', 401));
    assert.equal(requests.length, 0);
  }
});

test('编辑器图片：凭证申请与对象存储失败时不透传敏感信息', async () => {
  const sensitive = 'mock-secret https://mock-bucket.obs.cn-north-1.myhuaweicloud.com';
  const { service } = setup(login, () => Response.json({ code: 'mock-key', msg: sensitive }));
  await assert.rejects(service.uploadEditorImage(png), checkError('IMAGE_UPLOAD_FAILED', 502));
  const auth = setup(login, method => method === 'GET'
    ? Response.json({ code: 0, data: cos }) : new Response(sensitive, { status: 403 }));
  await assert.rejects(auth.service.uploadEditorImage(png), checkError('AUTH_REQUIRED', 401));
  const obs = setup(obsLogin, () => new Response(`<Code>mock_secret</Code>${sensitive}`, { status: 500 }));
  await assert.rejects(obs.service.uploadEditorImage(png), checkError('IMAGE_UPLOAD_FAILED', 502));
});
