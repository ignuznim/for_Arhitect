#!/usr/bin/env node
/* 건축 법규검토 도구 — 로컬 서버
 *  - 정적 파일 제공 (프로젝트 루트)
 *  - 공공 API 프록시: 브라우저에서 직접 호출할 수 없는 API(키 보호, CORS)를 대신 호출
 *      /api/health                 사용 가능한 API 확인
 *      /api/address?q=주소          브이월드 주소 검색
 *      /api/parcel?pnu= | x=&y=     필지 정보 + 토지이용계획(용도지역·지구·구역) + 경계
 *      /api/parcelgeom?pnu=         필지 경계(경위도)
 *      /api/law?q=법령명            국가법령정보센터 법령 검색(시행일자)
 *
 * 환경변수(.env 파일도 읽음):
 *   VWORLD_KEY     브이월드 오픈API 인증키 (https://www.vworld.kr)
 *   VWORLD_DOMAIN  인증키 발급 시 등록한 서비스 URL (예: http://localhost:8787)
 *   LAW_OC         국가법령정보 공동활용 OC 값 (https://open.law.go.kr)
 *   PORT           기본 8787
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// .env 읽기
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch (_) { /* .env 없음 */ }

const PORT = +process.env.PORT || 8787;
const VWORLD_KEY = process.env.VWORLD_KEY || '';
const VWORLD_DOMAIN = process.env.VWORLD_DOMAIN || `http://localhost:${PORT}`;
const LAW_OC = process.env.LAW_OC || '';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}

async function getJSON(url) {
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  const text = await r.text();
  try { return JSON.parse(text); } catch (_) { throw new Error(`JSON 아님 (HTTP ${r.status}): ${text.slice(0, 200)}`); }
}

// 응답 구조가 서비스마다 달라 'field' 배열 등 첫 번째 객체 배열을 찾아 반환
function findArray(obj, pred) {
  if (Array.isArray(obj)) {
    if (obj.length && typeof obj[0] === 'object' && (!pred || pred(obj[0]))) return obj;
    for (const x of obj) { const r = findArray(x, pred); if (r) return r; }
  } else if (obj && typeof obj === 'object') {
    for (const k of Object.keys(obj)) { const r = findArray(obj[k], pred); if (r) return r; }
  }
  return null;
}

const vw = (base, params) => `${base}?${new URLSearchParams({ key: VWORLD_KEY, domain: VWORLD_DOMAIN, format: 'json', ...params })}`;

async function searchAddress(q) {
  const lists = await Promise.all(['road', 'parcel'].map(async (category) => {
    const data = await getJSON(vw('https://api.vworld.kr/req/search', {
      service: 'search', request: 'search', version: '2.0', crs: 'EPSG:4326', size: '10', page: '1',
      query: q, type: 'address', category,
    })).catch(() => ({}));
    const items = (data.response && data.response.result && data.response.result.items) || [];
    return items.map((it) => ({
      category,
      road: it.address && it.address.road || '',
      parcel: it.address && it.address.parcel || '',
      bldg: it.address && it.address.bldnm || '',
      pnu: category === 'parcel' ? it.id : '',
      x: it.point && +it.point.x, y: it.point && +it.point.y,
    }));
  }));
  // 같은 대지 합치기(브라우저 쪽 AP.mergeAddress와 같은 규칙)
  const norm = (t) => String(t || '').replace(/\s+/g, '').replace(/번지$/, '');
  const out = lists[1].slice();
  for (const r of lists[0]) {
    const m = out.find((p) => r.parcel && norm(r.parcel).endsWith(norm(p.parcel).slice(-8)));
    if (m) { m.road = m.road || r.road; } else out.push(r);
  }
  for (const a of out) a.title = a.road || a.parcel;
  return { items: out };
}

async function parcelGeom(pnu) {
  const data = await getJSON(vw('https://api.vworld.kr/req/data', {
    service: 'data', request: 'GetFeature', data: 'LP_PA_CBND_BUBUN', crs: 'EPSG:4326',
    attrFilter: `pnu:=:${pnu}`, geometry: 'true', attribute: 'true', size: '10',
  }));
  const feats = findArray(data, (o) => o.geometry) || [];
  let best = null, ba = 0;
  for (const f of feats) {
    const g = f.geometry || {};
    const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((pl) => pl[0]) : [];
    for (const r of rings) { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; if (Math.abs(a) > ba) { ba = Math.abs(a); best = r; } }
  }
  return best ? best.slice(0, best.length - 1).map((q) => [+q[0], +q[1]]) : null;
}

async function parcel({ pnu, x, y }) {
  let jibun = '';
  if (!pnu && x && y) {
    const data = await getJSON(vw('https://api.vworld.kr/req/data', {
      service: 'data', request: 'GetFeature', data: 'LP_PA_CBND_BUBUN', crs: 'EPSG:4326',
      geomFilter: `POINT(${x} ${y})`, size: '1',
    }));
    const feats = findArray(data, (o) => o.properties) || [];
    if (feats[0]) { pnu = feats[0].properties.pnu; jibun = feats[0].properties.addr || feats[0].properties.jibun || ''; }
  }
  if (!pnu) throw new Error('필지(PNU)를 찾지 못했습니다.');

  const use = await getJSON(vw('https://api.vworld.kr/ned/data/getLandUseAttr', { pnu, numOfRows: '200', pageNo: '1' }));
  const uses = findArray(use, (o) => 'prposAreaDstrcCodeNm' in o) || [];

  let ch = [];
  const year = new Date().getFullYear();
  for (const stdrYear of [year, year - 1, year - 2]) {
    try {
      const c = await getJSON(vw('https://api.vworld.kr/ned/data/getLandCharacteristics', { pnu, stdrYear: String(stdrYear), numOfRows: '10', pageNo: '1' }));
      ch = findArray(c, (o) => 'lndpclAr' in o) || [];
      if (ch.length) break;
    } catch (_) { /* 다음 연도 시도 */ }
  }
  const c0 = ch[0] || {};
  let ring = null;
  try { ring = await parcelGeom(pnu); } catch (_) { /* 경계 없이 진행 */ }
  return {
    pnu, ring, jibun: jibun || c0.ldCodeNm && `${c0.ldCodeNm} ${c0.mnnmSlno || ''}` || '',
    area: c0.lndpclAr ? +c0.lndpclAr : null,
    landCategory: c0.lndcgrCodeNm || '',
    roadSide: c0.roadSideCodeNm || '',
    landUse: uses.map((u) => ({ name: u.prposAreaDstrcCodeNm, conflict: u.cnflcAtNm || '' })),
  };
}

async function lawSearch(q) {
  const url = `https://www.law.go.kr/DRF/lawSearch.do?${new URLSearchParams({ OC: LAW_OC, target: 'law', type: 'JSON', query: q, display: '20' })}`;
  const data = await getJSON(url);
  let list = (data.LawSearch && data.LawSearch.law) || [];
  if (!Array.isArray(list)) list = [list];
  const items = list.map((l) => ({
    name: l['법령명한글'], kind: l['법령구분명'], id: l['법령ID'], mst: l['법령일련번호'],
    promYd: l['공포일자'], efYd: l['시행일자'], status: l['현행연혁코드'],
    link: l['법령상세링크'] ? `https://www.law.go.kr${l['법령상세링크']}` : '',
  }));
  // 조례(자치법규)는 별도 target
  if (!items.length) {
    const d2 = await getJSON(`https://www.law.go.kr/DRF/lawSearch.do?${new URLSearchParams({ OC: LAW_OC, target: 'ordin', type: 'JSON', query: q, display: '20' })}`);
    let l2 = (d2.OrdinSearch && d2.OrdinSearch.law) || [];
    if (!Array.isArray(l2)) l2 = [l2];
    for (const l of l2) items.push({ name: l['자치법규명'], kind: '자치법규', id: l['자치법규ID'], promYd: l['공포일자'], efYd: l['시행일자'],
      link: l['자치법규상세링크'] ? `https://www.law.go.kr${l['자치법규상세링크']}` : '' });
  }
  return { items };
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (u.pathname === '/api/health') return send(res, 200, { ok: true, vworld: !!VWORLD_KEY, law: !!LAW_OC });
    if (u.pathname === '/api/address') {
      if (!VWORLD_KEY) return send(res, 400, { error: 'VWORLD_KEY가 설정되지 않았습니다.' });
      return send(res, 200, await searchAddress(u.searchParams.get('q') || ''));
    }
    if (u.pathname === '/api/parcelgeom') {
      if (!VWORLD_KEY) return send(res, 400, { error: 'VWORLD_KEY가 설정되지 않았습니다.' });
      return send(res, 200, { ring: await parcelGeom(u.searchParams.get('pnu') || '') });
    }
    if (u.pathname === '/api/parcel') {
      if (!VWORLD_KEY) return send(res, 400, { error: 'VWORLD_KEY가 설정되지 않았습니다.' });
      return send(res, 200, await parcel(Object.fromEntries(u.searchParams)));
    }
    if (u.pathname === '/api/law') {
      if (!LAW_OC) return send(res, 400, { error: 'LAW_OC가 설정되지 않았습니다.' });
      return send(res, 200, await lawSearch(u.searchParams.get('q') || ''));
    }
    if (u.pathname.startsWith('/api/')) return send(res, 404, { error: 'unknown api' });

    // 정적 파일
    let file = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname)));
    if (!file.startsWith(ROOT) || /[\\/]\.(env|git)/.test(file)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    send(res, 502, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`건축 법규검토 도구: http://localhost:${PORT}`);
  console.log(`  브이월드 API: ${VWORLD_KEY ? '사용' : '미설정(수동 입력 모드)'} / 국가법령정보 API: ${LAW_OC ? '사용' : '미설정'}`);
});
