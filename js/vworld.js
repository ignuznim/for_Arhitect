/* 브이월드 오픈API — 브라우저에서 직접 호출 (GitHub Pages 등 정적 호스팅용)
 * 인증키는 브이월드에 등록한 서비스 URL에서만 동작하므로 브라우저에 두는 것이 브이월드의 정상 사용 방식이다.
 * CORS가 막히면 JSONP(callback)로 호출한다. */
window.AP = window.AP || {};

AP.VWorld = {
  key() { return AP.Store.settings().vworldKey || (AP.CONFIG && AP.CONFIG.vworldKey) || ''; },
  domain() { return AP.Store.settings().vworldDomain || (AP.CONFIG && AP.CONFIG.vworldDomain) || location.origin; },

  jsonp(url, timeout = 12000) {
    return new Promise((resolve, reject) => {
      const cb = '__vw' + Math.random().toString(36).slice(2);
      const s = document.createElement('script');
      const done = (fn, v) => { clearTimeout(t); delete window[cb]; s.remove(); fn(v); };
      const t = setTimeout(() => done(reject, new Error('응답 없음(인증키·등록 URL 확인)')), timeout);
      window[cb] = (data) => done(resolve, data);
      s.onerror = () => done(reject, new Error('호출 실패(인증키·등록 URL 확인)'));
      s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
      document.head.appendChild(s);
    });
  },

  async call(base, params) {
    const url = `${base}?${new URLSearchParams({ key: this.key(), domain: this.domain(), format: 'json', ...params })}`;
    let data;
    try {
      const r = await fetch(url);
      data = await r.json();
    } catch (e) {
      data = await this.jsonp(url);
    }
    const st = data && data.response && data.response.status;
    if (st === 'ERROR') throw new Error((data.response.error && data.response.error.text) || '브이월드 오류');
    return data;
  },

  findArray(obj, pred) {
    if (Array.isArray(obj)) {
      if (obj.length && typeof obj[0] === 'object' && (!pred || pred(obj[0]))) return obj;
      for (const x of obj) { const r = this.findArray(x, pred); if (r) return r; }
    } else if (obj && typeof obj === 'object') {
      for (const k of Object.keys(obj)) { const r = this.findArray(obj[k], pred); if (r) return r; }
    }
    return null;
  },

  /* 도로명·지번 둘 다로 검색해 같은 대지는 하나로 합치고, 빠진 쪽 주소는 좌표로 채운다 */
  async searchAddress(q) {
    const cats = await Promise.all(['road', 'parcel'].map((category) => this.call('https://api.vworld.kr/req/search', {
      service: 'search', request: 'search', version: '2.0', crs: 'EPSG:4326', size: '10', page: '1',
      query: q, type: 'address', category,
    }).then((data) => ((data.response && data.response.result && data.response.result.items) || []).map((it) => ({
      category,
      road: (it.address && it.address.road) || '',
      parcel: (it.address && it.address.parcel) || '',
      bldg: (it.address && it.address.bldnm) || '',
      pnu: category === 'parcel' ? it.id : '',
      x: it.point && +it.point.x, y: it.point && +it.point.y,
    }))).catch(() => [])));
    const items = AP.mergeAddress(cats[0], cats[1]);
    await Promise.all(items.filter((a) => (!a.road || !a.parcel) && a.x && a.y).slice(0, 10).map(async (a) => {
      try {
        const r = await this.call('https://api.vworld.kr/req/address', {
          service: 'address', request: 'getAddress', version: '2.0', crs: 'EPSG:4326', point: `${a.x},${a.y}`, type: 'both',
        });
        for (const x of (r.response && r.response.result) || []) {
          if (x.type === 'road' && !a.road) a.road = x.text || '';
          if (x.type === 'parcel' && !a.parcel) a.parcel = x.text || '';
        }
      } catch (_) { /* 역지오코딩 실패 시 한쪽 주소만 표시 */ }
    }));
    for (const a of items) a.title = a.road || a.parcel;
    return { items };
  },

  /* 필지 경계(경위도 외곽 링) */
  async parcelGeom(pnu) {
    const data = await this.call('https://api.vworld.kr/req/data', {
      service: 'data', request: 'GetFeature', data: 'LP_PA_CBND_BUBUN', crs: 'EPSG:4326',
      attrFilter: `pnu:=:${pnu}`, geometry: 'true', attribute: 'true', size: '10',
    });
    return AP.ringOfFeatures(this.findArray(data, (o) => o.geometry) || []);
  },

  async parcel({ pnu, x, y }) {
    let jibun = '';
    if (!pnu && x && y) {
      const data = await this.call('https://api.vworld.kr/req/data', {
        service: 'data', request: 'GetFeature', data: 'LP_PA_CBND_BUBUN', crs: 'EPSG:4326',
        geomFilter: `POINT(${x} ${y})`, size: '1',
      });
      const feats = this.findArray(data, (o) => o.properties) || [];
      if (feats[0]) { pnu = feats[0].properties.pnu; jibun = feats[0].properties.addr || ''; }
    }
    if (!pnu) throw new Error('필지(PNU)를 찾지 못했습니다.');
    const use = await this.call('https://api.vworld.kr/ned/data/getLandUseAttr', { pnu, numOfRows: '200', pageNo: '1' });
    const uses = this.findArray(use, (o) => 'prposAreaDstrcCodeNm' in o) || [];
    let ch = [];
    const year = new Date().getFullYear();
    for (const stdrYear of [year, year - 1, year - 2]) {
      try {
        const c = await this.call('https://api.vworld.kr/ned/data/getLandCharacteristics', { pnu, stdrYear: String(stdrYear), numOfRows: '10', pageNo: '1' });
        ch = this.findArray(c, (o) => 'lndpclAr' in o) || [];
        if (ch.length) break;
      } catch (_) { /* 다음 연도 */ }
    }
    const c0 = ch[0] || {};
    let ring = null;
    try { ring = await this.parcelGeom(pnu); } catch (_) { /* 경계 없이 진행 */ }
    return {
      pnu, jibun, ring,
      area: c0.lndpclAr ? +c0.lndpclAr : null,
      landCategory: c0.lndcgrCodeNm || '',
      jiga: +c0.pblntfPclnd || null, jigaYear: c0.stdrYear || '',
      landUse: uses.map((u) => ({ name: u.prposAreaDstrcCodeNm, conflict: u.cnflcAtNm || '' })),
    };
  },
};

/* GeoJSON 피처들 → 가장 큰 외곽 링(경위도) */
AP.ringOfFeatures = (feats) => {
  let best = null, ba = 0;
  for (const f of feats) {
    const g = f.geometry || {};
    const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((pl) => pl[0]) : [];
    for (const r of rings) {
      let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      if (Math.abs(a) > ba) { ba = Math.abs(a); best = r; }
    }
  }
  if (!best) return null;
  const r = best.map((q) => [+q[0], +q[1]]);
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
  return r;
};

/* 도로명 결과와 지번 결과에서 같은 대지를 찾아 합침 */
AP.mergeAddress = (roads, parcels) => {
  const norm = (t) => String(t || '').replace(/\s+/g, '').replace(/번지$/, '');
  const tail = (t) => { const k = String(t || '').replace(/번지/g, '').trim().split(/\s+/); return k.length >= 2 ? k[k.length - 2] + k[k.length - 1] : norm(t); };
  const near = (a, b) => a.x && b.x && Math.abs(a.x - b.x) < 0.0004 && Math.abs(a.y - b.y) < 0.0004;
  const out = parcels.map((p) => Object.assign({}, p));
  for (const r of roads) {
    const m = out.find((p) => (r.parcel && tail(r.parcel) === tail(p.parcel)) || (!p.road && near(r, p) && (!r.parcel || !p.parcel)));
    if (m) { m.road = m.road || r.road; m.bldg = m.bldg || r.bldg; if (!m.parcel) m.parcel = r.parcel; }
    else out.push(Object.assign({}, r));
  }
  // 도로명 검색이었으면 도로명 결과를 앞에
  return roads.length ? out.sort((a, b) => (b.road ? 1 : 0) - (a.road ? 1 : 0)) : out;
};
