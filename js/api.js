/* 외부 데이터 연결
 *  - 브이월드: 설정에 인증키가 있으면 브라우저에서 직접 호출(GitHub Pages). 없으면 로컬 서버 프록시.
 *  - 법령 개정 현황: GitHub Actions가 매일 생성하는 data/law-status.json 을 읽음. 없으면 로컬 서버.
 */
window.AP = window.AP || {};

AP.Api = {
  base() { return (AP.Store.settings().apiBase || '').replace(/\/$/, ''); },
  async get(path, params = {}) {
    if (location.protocol === 'file:' && !this.base()) throw new Error('서버 없이 파일로 열려 있습니다.');
    const q = new URLSearchParams(params).toString();
    const res = await fetch(`${this.base()}${path}${q ? '?' + q : ''}`, { headers: { Accept: 'application/json' } });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('json')) throw new Error('API 서버 응답이 아닙니다(서버 미실행).');
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },

  /* 사용 가능한 연결 확인 */
  async caps() {
    const c = { vworld: '', law: '', server: null, lawStatus: null };
    if (AP.VWorld.key()) c.vworld = 'direct';
    try {
      const r = await fetch('data/law-status.json', { cache: 'no-store' });
      if (r.ok) { c.lawStatus = await r.json(); c.law = 'file'; }
    } catch (_) { /* 없음 */ }
    try {
      c.server = await this.get('/api/health');
      if (!c.vworld && c.server.vworld) c.vworld = 'server';
      if (!c.law && c.server.law) c.law = 'server';
    } catch (_) { /* 서버 없음 */ }
    return c;
  },

  searchAddress(q, caps) { return caps.vworld === 'direct' ? AP.VWorld.searchAddress(q) : this.get('/api/address', { q }); },
  parcel(params, caps) { return caps.vworld === 'direct' ? AP.VWorld.parcel(params) : this.get('/api/parcel', params); },
  async parcelGeom(pnu, caps) {
    if (caps.vworld === 'direct') return AP.VWorld.parcelGeom(pnu);
    const r = await this.get('/api/parcelgeom', { pnu });
    return r.ring || null;
  },
  law(q) { return this.get('/api/law', { q }); },
};

/* 토지이용계획 → 용도지역 코드 / 지역지구 플래그
 *  names: 문자열 배열 또는 { name, conflict } 배열. conflict(저촉 여부)가 '접합'이면 필지 밖(맞닿기만 함)이라 뺌.
 *  zones: 필지에 걸치는 용도지역 전부('포함'·'저촉'), zone: 대표(첫째) — 면적은 도형으로 따로 구함 */
AP.parseLandUse = (names) => {
  const items = (names || []).map((n) => (typeof n === 'string' ? { name: n, conflict: '' } : { name: n.name || '', conflict: n.conflict || '' }));
  const inside = items.filter((u) => !/접합/.test(u.conflict));
  const joined = inside.map((u) => u.name).join(' | ');
  const sorted = AP.ZONES.slice().sort((a, b) => b.name.length - a.name.length);
  const zones = [];
  for (const u of inside) {
    const nm = u.name.replace(/\s/g, '');
    const z = sorted.find((x) => nm.includes(x.name));
    if (z && !zones.includes(z.code)) zones.push(z.code);
  }
  const zone = zones[0] || '';
  const flags = AP.FLAGS.filter((f) => f.keywords.some((k) => joined.includes(k))).map((f) => f.id);
  return { zone, zones, flags };
};
