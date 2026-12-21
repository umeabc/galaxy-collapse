import { isDeepStrictEqual } from 'node:util';
import { AppError, sleep } from '../util.js';
import { parseGamekeeTarget, prepareEdit, readDocument } from '../gamekee/editor.js';

const conflict = () => new AppError('远端正文、版本或图鉴绑定已变更。请先保留本地修改并重新读取，未执行强制覆盖。', {
  status: 409, code: 'EDITOR_CONFLICT',
});

/** 远端原位编辑独立于草稿、审核和发布队列，绝不调用 content/add。 */
export class EditorService {
  constructor({ publish, settings, store, log }) {
    this.publish = publish;
    this.settings = settings;
    this.store = store;
    this.log = log;
    this.pending = new Set();
  }

  async open({ kind, target } = {}) {
    const snapshot = this.settings.getSnapshot();
    const id = parseGamekeeTarget(target, snapshot.gamekeeAlias);
    const client = this.publish.gamekeeFactory(snapshot);
    const { doc } = await readDocument(client, kind, id);
    return doc;
  }

  async save(rawId, input) {
    const snapshot = this.settings.getSnapshot();
    const id = parseGamekeeTarget(rawId, snapshot.gamekeeAlias);
    if (!/^\d+$/.test(rawId) || !/^[0-9a-f]{64}$/.test(input?.revision)) throw new AppError('缺少有效的文章 ID 或版本，请重新读取');
    if (this.pending.has(id)) throw new AppError('此文章正在保存，请勿重复提交', { code: 'EDITOR_BUSY', status: 409 });
    this.pending.add(id);
    try {
      const client = this.publish.gamekeeFactory(snapshot);
      const login = client.cookieStatus();
      if (!login.hasUserToken || login.error === 'TOKEN_EXPIRED') throw new AppError('请在设置中配置 GameKee 登录凭证后保存', { code: 'AUTH_REQUIRED', status: 401 });
      const { kind } = input;
      const current = await readDocument(client, kind, id);
      if (current.doc.revision !== input.revision) throw conflict();
      const { payload, next } = prepareEdit(current, input, snapshot.maxTitleLength);
      try {
        await client.editArticle(id, payload);
      } catch (error) {
        if (String(error.code) === '100011') throw conflict();
        if (['NETWORK_ERROR', 'INVALID_RESPONSE'].includes(error.code)) {
          throw new AppError('未收到明确的保存结果，请打开原文核对后再操作，勿重复提交', { code: 'EDITOR_UNKNOWN_RESULT', status: 502 });
        }
        throw error;
      }
      // 只重试读取，不重试写入。CDN 尚未刷新或进入审核时，不将本地版本当作远端回读成功。
      let saved = null;
      for (const delay of [0, 650, 1550]) {
        if (delay) await sleep(delay);
        try {
          const after = await readDocument(client, kind, id);
          if (after.doc.title === payload.title && isDeepStrictEqual(after.data, next)) {
            saved = after.doc;
            break;
          }
        } catch { /* 暂时无法核实，继续保留本地工作副本。 */ }
      }
      if (saved) this.store.touchPublication(id);
      this.log.write({
        level: saved ? 'info' : 'warn', scope: 'editor', event: saved ? 'editor.verified' : 'editor.pending',
        message: `GameKee ${kind === 'atlas' ? '图鉴' : '帖子'} #${id} ${saved ? '已更新并回读' : '已提交，回读待核对'}`,
        details: { id, kind, changes: kind === 'atlas' ? input.changes.length : undefined },
      });
      return { verified: Boolean(saved), document: saved };
    } finally { this.pending.delete(id); }
  }
}
