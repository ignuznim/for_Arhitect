/* 로컬 프록시 서버(server/server.js) 호출. 서버가 없으면 수동 입력 모드로 동작한다. */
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
  health() { return this.get('/api/health'); },
  searchAddress(q) { return this.get('/api/address', { q }); },
  parcel(params) { return this.get('/api/parcel', params); },
  law(q) { return this.get('/api/law', { q }); },
};

/* 토지이용계획 문자열 → 용도지역 코드 / 지역지구 플래그 */
AP.parseLandUse = (names) => {
  const joined = names.join(' | ');
  let zone = '';
  // 긴 이름부터 매칭 (예: '제2종일반주거지역'이 '일반주거'보다 우선)
  const zones = AP.ZONES.slice().sort((a, b) => b.name.length - a.name.length);
  for (const z of zones) if (names.some((n) => n.replace(/\s/g, '').includes(z.name))) { zone = z.code; break; }
  const flags = AP.FLAGS.filter((f) => f.keywords.some((k) => joined.includes(k))).map((f) => f.id);
  return { zone, flags };
};
