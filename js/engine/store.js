/* 로컬 저장소: 프로젝트, 사용자 추가 법규 버전, 설정 */
window.AP = window.AP || {};

AP.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
AP.today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

AP.Store = {
  _get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  },
  _set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },

  projects() { return this._get('ap.projects', []); },
  saveProjects(list) { this._set('ap.projects', list); },
  _sync(fn) { if (AP.GH && AP.GH.enabled()) fn(AP.GH); },
  getProject(id) { return this.projects().find((p) => p.id === id) || null; },
  saveProject(p) {
    p.updatedAt = new Date().toISOString();
    const list = this.projects();
    const i = list.findIndex((x) => x.id === p.id);
    if (i >= 0) list[i] = p; else list.unshift(p);
    this.saveProjects(list);
    this._sync((gh) => gh.pushProject(p));
  },
  deleteProject(id) {
    const p = this.getProject(id);
    this.saveProjects(this.projects().filter((x) => x.id !== id));
    this._sync((gh) => gh.removeProject(id, p && p.name));
  },

  /* { ruleId: [ {key, from, label, value, note, user:true} ] } */
  userVersions() { return this._get('ap.userVersions', {}); },
  saveUserVersions(v, fromRemote) { this._set('ap.userVersions', v); if (!fromRemote) this._sync((gh) => gh.pushLawDB()); },

  /* { ruleId: 'YYYY-MM-DD' } 사용자가 원문 확인을 마친 날짜 */
  checked() { return this._get('ap.checked', {}); },
  saveChecked(v, fromRemote) { this._set('ap.checked', v); if (!fromRemote) this._sync((gh) => gh.pushLawDB()); },

  settings() { return Object.assign({ apiBase: '' }, this._get('ap.settings', {})); },
  saveSettings(s) { this._set('ap.settings', s); },
};

AP.newProject = (name) => ({
  id: AP.uid(),
  name: name || '새 프로젝트',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  law: { mode: 'latest', baseDate: AP.today(), baseReason: '', pins: {} },
  site: {
    address: '', region: '', sigungu: '', pnu: '', jibun: '', siteArea: '', zone: '', flags: [],
    roadWidth: '', frontage: '', landCategory: '', landUseRaw: [], lookupAt: '',
    dupaChange: false, dupaBcr: '', dupaFar: '', ordBcr: '', ordFar: '', heightLimit: '',
  },
  plan: {
    uses: [], bcr: '', far: '', floorHeight: '', floorsAbove: '', floorsBelow: '', depth: '', height: '',
    gfaAbove: '', gfaTotal: '', units: '', exclusiveTotal: '', smallUnits: '', special: false, landChange: false,
  },
  schedule: { startDate: AP.today(), overrides: {}, custom: [] },
});
