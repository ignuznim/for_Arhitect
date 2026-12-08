/* GitHub 저장소 동기화
 * 프로젝트(JSON)와 사용자 법규 DB를 GitHub 저장소에 파일로 저장한다.
 *   {path}/{프로젝트id}.json   프로젝트
 *   {path}/_lawdb.json         사용자 추가 법규 버전 · 원문 확인일
 * 브라우저는 로컬 사본(localStorage)으로 즉시 동작하고, 변경분을 잠시 뒤 GitHub에 올린다.
 * 인증: Fine-grained personal access token (대상 저장소 Contents 읽기/쓰기)
 * 모든 파일은 프로젝트 비밀번호로 암호화(js/crypto.js)해서 올리므로 공개 저장소에 두어도 내용이 보이지 않는다.
 * 커밋 메시지·파일명에도 프로젝트 이름을 쓰지 않는다(파일명은 무작위 id).
 */
window.AP = window.AP || {};

AP.GH = {
  status: { state: 'off', at: '', msg: '' }, // off | sync | ok | error
  _timers: {},
  onStatus: null,

  cfg() {
    const s = AP.Store.settings(), C = AP.CONFIG || {};
    return {
      token: s.ghToken || '', pass: s.ghPass || '',
      repo: (s.ghRepo || C.ghRepo || '').trim(), branch: s.ghBranch || C.ghBranch || 'data',
      path: (s.ghPath || C.ghPath || 'projects').replace(/^\/|\/$/g, ''),
    };
  },
  enabled() { const c = this.cfg(); return !!(c.token && c.pass && /^[\w.-]+\/[\w.-]+$/.test(c.repo)); },

  setStatus(state, msg = '') {
    this.status = { state, msg, at: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) };
    if (this.onStatus) this.onStatus(this.status);
  },

  async req(method, url, body) {
    const c = this.cfg();
    const r = await fetch(`https://api.github.com/repos/${c.repo}/${url}`, {
      method,
      headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (r.status === 404) return null;
    const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(data.message || `GitHub 오류 ${r.status}`);
      e.status = r.status; throw e;
    }
    return data;
  },

  enc(str) { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
  dec(b64) { const s = atob(b64.replace(/\n/g, '')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new TextDecoder().decode(b); },

  file(name) { const c = this.cfg(); return `${c.path}/${name}`; },
  async getFile(name) {
    const c = this.cfg();
    const d = await this.req('GET', `contents/${encodeURI(this.file(name))}?ref=${encodeURIComponent(c.branch)}`);
    if (!d) return null;
    let text;
    if (d.content) text = this.dec(d.content);
    else { // 1MB 초과 파일
      const blob = await this.req('GET', `git/blobs/${d.sha}`);
      text = this.dec(blob.content);
    }
    let json = JSON.parse(text);
    if (AP.Crypto.isEncrypted(json)) json = await AP.Crypto.decrypt(json, c.pass);
    return { sha: d.sha, json };
  },
  async putFile(name, obj, message) {
    const c = this.cfg();
    const content = this.enc(JSON.stringify(await AP.Crypto.encrypt(obj, c.pass)) + '\n');
    const put = async (sha) => this.req('PUT', `contents/${encodeURI(this.file(name))}`, { message, content, branch: c.branch, ...(sha ? { sha } : {}) });
    const sha = await this.shaOf(name);
    try { return await put(sha); }
    catch (e) {
      if (e.status === 409 || e.status === 422) return put(await this.shaOf(name));
      throw e;
    }
  },
  async shaOf(name) {
    const c = this.cfg();
    const d = await this.req('GET', `contents/${encodeURI(this.file(name))}?ref=${encodeURIComponent(c.branch)}`);
    return d && d.sha;
  },
  async deleteFile(name, message) {
    const c = this.cfg();
    const sha = await this.shaOf(name);
    if (!sha) return;
    await this.req('DELETE', `contents/${encodeURI(this.file(name))}`, { message, sha, branch: c.branch });
  },

  /* 저장용 브랜치가 없으면 기본 브랜치에서 만든다 */
  async ensureBranch(info) {
    const c = this.cfg();
    if (await this.req('GET', `branches/${encodeURIComponent(c.branch)}`)) return;
    const ref = await this.req('GET', `git/ref/heads/${encodeURIComponent(info.default_branch)}`);
    await this.req('POST', 'git/refs', { ref: `refs/heads/${c.branch}`, sha: ref.object.sha });
  },

  /* 연결 확인 */
  async test() {
    const c = this.cfg();
    const repo = await fetch(`https://api.github.com/repos/${c.repo}`, { headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json' } });
    if (!repo.ok) throw new Error(repo.status === 404 ? '저장소를 찾을 수 없습니다(이름 또는 토큰 권한 확인).' : repo.status === 401 ? '토큰이 올바르지 않습니다.' : `GitHub 오류 ${repo.status}`);
    const info = await repo.json();
    if (info.permissions && !info.permissions.push) throw new Error('토큰에 쓰기(Contents: Read and write) 권한이 없습니다.');
    await this.ensureBranch(info);
    return info;
  },

  /* GitHub → 로컬 (프로젝트별로 더 최근에 수정된 쪽을 유지, 로컬에만 있는 것은 업로드) */
  async pull() {
    if (!this.enabled()) return;
    this.setStatus('sync', '불러오는 중');
    try {
      const c = this.cfg();
      const list = (await this.req('GET', `contents/${encodeURI(c.path)}?ref=${encodeURIComponent(c.branch)}`)) || [];
      const remote = {};
      await Promise.all(list.filter((f) => f.type === 'file' && /\.json$/.test(f.name) && f.name !== '_lawdb.json').map(async (f) => {
        const r = await this.getFile(f.name);
        if (r && r.json && r.json.id) remote[r.json.id] = r.json;
      }));
      const local = AP.Store.projects();
      const merged = [];
      const toPush = [];
      const blank = (p) => p.createdAt === p.updatedAt && !p.site.address && !p.site.siteArea && !(p.plan.uses || []).length;
      for (const p of local) {
        const r = remote[p.id];
        if (!r && blank(p) && Object.keys(remote).length) continue; // 빈 기본 프로젝트는 버림
        if (!r) toPush.push(p);
        else if ((p.updatedAt || '') > (r.updatedAt || '')) { toPush.push(p); merged.push(p); }
        else merged.push(r);
        delete remote[p.id];
      }
      merged.push(...Object.values(remote));
      merged.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      AP.Store.saveProjects(merged, true);

      const law = await this.getFile('_lawdb.json');
      if (law && law.json) {
        AP.Store.saveUserVersions(law.json.userVersions || {}, true);
        AP.Store.saveChecked(law.json.checked || {}, true);
      }
      for (const p of toPush) await this.putFile(`${p.id}.json`, p, `프로젝트 저장 ${p.id}`);
      this.locked = false;
      this.setStatus('ok', 'GitHub와 동기화됨');
    } catch (e) {
      if (/비밀번호/.test(e.message)) this.locked = true; // 다른 비밀번호로 덮어쓰지 않도록 업로드 중지
      this.setStatus('error', e.message);
      throw e;
    }
  },

  /* 변경분 업로드 (연속 수정은 1.5초 모아서 한 번에) */
  queue(key, fn) {
    if (!this.enabled()) return;
    if (this.locked) { this.setStatus('error', '프로젝트 비밀번호가 맞지 않아 GitHub 저장을 멈췄습니다. 설정에서 비밀번호를 확인하세요.'); return; }
    clearTimeout(this._timers[key]);
    this.setStatus('sync', '저장 대기');
    this._timers[key] = setTimeout(async () => {
      delete this._timers[key];
      try {
        this.setStatus('sync', '저장 중');
        await fn();
        if (!Object.keys(this._timers).length) this.setStatus('ok', 'GitHub에 저장됨');
      } catch (e) { this.setStatus('error', e.message); }
    }, 1500);
  },
  pushProject(p) { this.queue('p:' + p.id, () => this.putFile(`${p.id}.json`, AP.Store.getProject(p.id) || p, `프로젝트 저장 ${p.id}`)); },
  removeProject(id) { clearTimeout(this._timers['p:' + id]); delete this._timers['p:' + id]; this.queue('d:' + id, () => this.deleteFile(`${id}.json`, `프로젝트 삭제 ${id}`)); },
  pushLawDB() { this.queue('lawdb', () => this.putFile('_lawdb.json', { userVersions: AP.Store.userVersions(), checked: AP.Store.checked() }, '사용자 법규 DB 저장')); },
};

window.addEventListener('beforeunload', (e) => {
  if (Object.keys(AP.GH._timers).length) { e.preventDefault(); e.returnValue = ''; }
});
