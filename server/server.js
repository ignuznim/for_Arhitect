#!/usr/bin/env node
/* 건축 법규검토 도구 — 로컬 서버
 *  - 정적 파일 제공 (프로젝트 루트)
 *  - 공공 API 프록시: 브라우저에서 직접 호출할 수 없는 API(키 보호, CORS)를 대신 호출
 *      /api/health                 사용 가능한 API 확인
 *      /api/address?q=주소          브이월드 주소 검색
 *      /api/parcel?pnu= | x=&y=     필지 정보 + 토지이용계획(용도지역·지구·구역) + 경계
 *      /api/parcelgeom?pnu=         필지 경계(경위도)
 *      /api/law?q=법령명            국가법령정보센터 법령 검색(시행일자)
 *      /api/gosi?q=구역명&region=   토지이음 고시정보 + (서울) 서울도시공간포털 지구단위계획 고시 목록(키 불필요)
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
    jiga: +c0.pblntfPclnd || null, jigaYear: c0.stdrYear || '',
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

/* ── 토지이음 고시정보: 구역명 검색(EUC-KR) → 목록 ── */
let EUC = null;
function eucKr(str) {
  if (!EUC) {
    EUC = new Map();
    const d = new TextDecoder('euc-kr');
    for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x41; b <= 0xfe; b++) {
      const c = d.decode(new Uint8Array([a, b]));
      if (c.length === 1 && c !== '�' && !EUC.has(c)) EUC.set(c, [a, b]);
    }
  }
  let out = '';
  for (const ch of String(str)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out += /[A-Za-z0-9\-_.~]/.test(ch) ? ch : '%' + cp.toString(16).toUpperCase().padStart(2, '0');
    else if (EUC.has(ch)) out += EUC.get(ch).map((x) => '%' + x.toString(16).toUpperCase()).join('');
  }
  return out;
}
const unent = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
function parseGosiList(html, base) {
  // 토지이음 목록 행: <td>고시일</td><td title="고시번호">…</td><td><a href='gvGosiDet.jsp?seq=…' title='고시제목'>[구분] 고시제목</a></td><td title="담당기관">…</td>
  const items = [];
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const tr of html.split(/<tr[\s>]/i).slice(1)) {
    const row = tr.split(/<\/tr>/i)[0];
    const a = row.match(/<a[^>]+href=["']([^"']*gvGosiDet[^"']*)["'][^>]*?(?:title=["']([^"']*)["'])?[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    const cells = [...row.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)].map((m) => ({ attr: m[1], text: unent(m[2]) }));
    const date = ((cells.find((c) => /^\d{4}[-.]\d{1,2}[-.]\d{1,2}$/.test(c.text)) || {}).text || '').replace(/\./g, '-');
    const raw = unent(a[3]);
    const kind = (raw.match(/^\[([^\]]+)\]/) || [])[1] || '';
    const title = unent(a[2] || '') || raw.replace(/^\[[^\]]+\]\s*/, '');
    const noCell = cells.find((c) => c.text !== date && /제\s*\d{2,4}\s*-\s*\d+\s*호|고시\s*제/.test(c.text));
    const no = noCell ? noCell.text : '';
    const rest = cells.filter((c) => c !== noCell && c.text !== date && !c.text.includes(title.slice(0, 10)));
    const org = (rest.pop() || {}).text || '';
    let url = a[1].replace(/&amp;/g, '&');
    try { url = new URL(url, base).href; } catch (_) { /* 그대로 */ }
    if (title) items.push({ date, no, title, kind, org, url });
  }
  return items;
}
async function gosiSearch(q, pages = 3) {
  const base = 'https://www.eum.go.kr/web/gs/gv/gvGosiList.jsp';
  const all = [];
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `${base}?pageNo=${pageNo}&listSize=50&zonenm=${eucKr(q)}&startdt=&enddt=&chrgorg=&selSggCd=&select2=&select_3=&gosino=&prj_nm=&prj_cat_cd=&geul_yn=&gihyung_yn=&silsi_yn=&mobile_yn=`;
    let r;
    try { r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' }, signal: AbortSignal.timeout(25000) }); }
    catch (e) { throw new Error('토지이음에 접속하지 못했습니다(사이트 점검 또는 해외 접속 차단)'); }
    if (!r.ok) throw new Error(`토지이음 HTTP ${r.status}`);
    const buf = new Uint8Array(await r.arrayBuffer());
    const head = new TextDecoder('latin1').decode(buf.slice(0, 3000));
    const cs = ((r.headers.get('content-type') || '').match(/charset=([\w-]+)/i) || head.match(/charset=["']?([\w-]+)/i) || [, 'utf-8'])[1];
    let html;
    try { html = new TextDecoder(cs.toLowerCase()).decode(buf); } catch (_) { html = new TextDecoder('utf-8').decode(buf); }
    const items = parseGosiList(html, base);
    all.push(...items);
    if (items.length < 50) break;
  }
  return all.map((g) => ({ ...g, src: '토지이음' }));
}

/* ── 서울도시공간포털 지구단위계획 검색(공개 JSON) → 고시 목록(원문 PDF 포함) ── */
async function seoulPlanSearch(q) {
  const B = 'https://urban.seoul.go.kr';
  const post = async (p, body) => {
    const r = await fetch(B + p, { method: 'POST', signal: AbortSignal.timeout(25000), headers: { 'Content-Type': 'application/json; charset=UTF-8', Referer: B + '/view/map/main.html', 'User-Agent': 'Mozilla/5.0' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`서울도시공간포털 HTTP ${r.status}`);
    return r.json();
  };
  let d;
  try { d = await post('/api/srch/integrated.json', { searchMode: 'map', searchGubun: 'mapSearch', classifyType: 'dstPlan', keywordList: [q], pageNo: 1, pageSize: 30 }); }
  catch (e) { throw new Error(e.message.startsWith('서울') ? e.message : '서울도시공간포털에 접속하지 못했습니다'); }
  const rows = ((d.dstPlan || {}).content || []).filter((c) => c.tnNtfc);
  const seen = new Set();
  const uniq = rows.filter((c) => (seen.has(c.tnNtfc.noticeCode) ? false : seen.add(c.tnNtfc.noticeCode)));
  return Promise.all(uniq.slice(0, 30).map(async (c) => {
    const n = c.tnNtfc;
    let url = `${B}/view/map/main.html?searchTxt=${encodeURIComponent(q)}`;
    try {
      const dt = await post('/ntfc/getNtfcDt.json', { noticeCode: n.noticeCode });
      const im = dt && dt.tnNtfcImage;
      if (im && im.aImagePath && im.aImageName) url = `${B}/${im.aImagePath}/${encodeURIComponent(im.aImageName)}`;
    } catch (_) { /* 원문 링크 없이 */ }
    const site = (c.siteCodeNm && (c.siteCodeNm.siteName || c.siteCodeNm)) || '';
    return {
      date: String(n.noticeDate || c.firstDate || '').slice(0, 10), no: n.noticeNo ? `제${n.noticeNo}호` : (c.firstDateInfo || ''),
      title: n.title || c.zoneName || '', org: typeof site === 'string' ? site : '', url, zone: c.zoneName || '', location: c.locationName || '', src: '서울도시공간포털',
    };
  }));
}

async function gosiAll(q, region) {
  const items = [], errors = [];
  const jobs = [gosiSearch(q).then((x) => items.push(...x)).catch((e) => errors.push(`토지이음: ${e.message}`))];
  if (region === 'seoul') jobs.push(seoulPlanSearch(q).then((x) => items.push(...x)).catch((e) => errors.push(`서울도시공간포털: ${e.message}`)));
  await Promise.all(jobs);
  // 같은 고시(고시번호 숫자 + 고시일)는 하나로
  const key = (g) => `${String(g.no).replace(/[^\d-]/g, '')}|${g.date}`;
  const seen = new Map();
  for (const g of items) { const k = key(g); if (!seen.has(k)) seen.set(k, g); else if (g.src === '서울도시공간포털') seen.set(k, { ...seen.get(k), url: g.url, src: '토지이음·서울' }); }
  return { q, items: [...seen.values()], errors };
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (u.pathname === '/api/health') return send(res, 200, { ok: true, vworld: !!VWORLD_KEY, law: !!LAW_OC, gosi: true });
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
    if (u.pathname === '/api/gosi') {
      const q = (u.searchParams.get('q') || '').trim();
      if (!q) return send(res, 400, { error: '검색어(구역명)가 없습니다.' });
      return send(res, 200, await gosiAll(q, u.searchParams.get('region') || ''));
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
