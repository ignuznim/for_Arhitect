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

  async searchAddress(q) {
    const out = [];
    for (const category of ['road', 'parcel']) {
      const data = await this.call('https://api.vworld.kr/req/search', {
        service: 'search', request: 'search', version: '2.0', crs: 'EPSG:4326', size: '10', page: '1',
        query: q, type: 'address', category,
      });
      const items = (data.response && data.response.result && data.response.result.items) || [];
      for (const it of items) out.push({
        category,
        title: (it.address && (it.address.road || it.address.parcel)) || it.title || '',
        road: (it.address && it.address.road) || '',
        parcel: (it.address && it.address.parcel) || '',
        pnu: category === 'parcel' ? it.id : '',
        x: it.point && it.point.x, y: it.point && it.point.y,
      });
      if (out.length) break;
    }
    return { items: out };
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
    return {
      pnu, jibun,
      area: c0.lndpclAr ? +c0.lndpclAr : null,
      landCategory: c0.lndcgrCodeNm || '',
      landUse: uses.map((u) => ({ name: u.prposAreaDstrcCodeNm, conflict: u.cnflcAtNm || '' })),
    };
  },
};
