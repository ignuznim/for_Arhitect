/* 대지 3D 모형 — 데이터 처리 (화면과 무관한 부분)
 *  - 수치지형도 레이어 분류
 *  - 브이월드 주변 건물·지적 불러오기
 *  - 모형 범위로 자르기, 지형(TIN) 만들기, 높이 조회
 *  - 해 위치 계산
 *  - 모형 원본 데이터 보관(IndexedDB, 이 브라우저에만)
 */
window.AP = window.AP || {};

AP.M3 = (() => {
  /* ── 레이어 분류 ─────────────────────────────── */
  const CATS = [
    { id: 'terrain',  name: '지형면',        color: '#d8d4c8', on: true },
    { id: 'contour',  name: '등고선',        color: '#9c8f74', on: true },
    { id: 'spot',     name: '표고점',        color: '#7a6a50', on: false },
    { id: 'building', name: '건물(수치지형도)', color: '#c9ccd1', on: true },
    { id: 'vbuilding', name: '건물(브이월드)', color: '#c9ccd1', on: true },
    { id: 'road',     name: '도로·교통',      color: '#5d6168', on: true },
    { id: 'water',    name: '하천·수계',      color: '#3f78ad', on: true },
    { id: 'facility', name: '시설·지형물',    color: '#8a8f96', on: true },
    { id: 'veg',      name: '식생',          color: '#6f8f5f', on: false },
    { id: 'parcel',   name: '지적(브이월드)',  color: '#b5b9bf', on: true },
    { id: 'site',     name: '대상지',        color: '#c0392b', on: true },
    { id: 'boundary', name: '행정경계',      color: '#9a7fb0', on: false },
    { id: 'other',    name: '기타·미분류',    color: '#a0a4aa', on: false },
    { id: 'plan',     name: '계획 매스',      color: '#eeeeea', on: true },
    { id: 'envelope', name: '일조 사선 허용 범위', color: '#1f4e79', on: false },
    { id: 'shade',    name: '일영(동지)',     color: '#3d5a8a', on: true },
    { id: 'design',   name: '설계 모델',      color: '#f2f2ef', on: true },
    { id: 'ignore',   name: '사용 안 함',     color: '#cccccc', on: false },
  ];
  const catById = (id) => CATS.find((c) => c.id === id);

  /* 수치지형도 2.0 레이어 코드: 대분류 문자(A 교통, B 건물, C 시설, D 식생, E 수계, F 지형, G 경계, H 주기) + 숫자 */
  function classify(name) {
    const s = String(name || '').trim();
    const u = s.toUpperCase();
    const m = u.match(/^([A-H])\d{3}(\d{4})/);
    if (m) {
      const [, g, f] = m;
      if (g === 'F') return /^711/.test(f) ? 'contour' : /^721/.test(f) ? 'spot' : 'facility';
      return { A: 'road', B: 'building', C: 'facility', D: 'veg', E: 'water', G: 'boundary', H: 'ignore' }[g];
    }
    if (/^711\d$/.test(u)) return 'contour';
    if (/^721\d$/.test(u)) return 'spot';
    if (/등고|CONTOUR/i.test(s)) return 'contour';
    if (/표고|SPOT/i.test(s)) return 'spot';
    if (/건물|BUILD|BLDG/i.test(s)) return 'building';
    if (/도로|ROAD|교통|철도/i.test(s)) return 'road';
    if (/하천|수계|WATER|RIVER|호수|저수/i.test(s)) return 'water';
    if (/식생|VEG|수목/i.test(s)) return 'veg';
    if (/경계|BOUND/i.test(s)) return 'boundary';
    if (/주기|TEXT|ANNO/i.test(s)) return 'ignore';
    return 'other';
  }

  /* ── 건물 용도 분류 (건축물 용도코드 앞 두 자리) ─────── */
  const USES = [
    { id: 'det',   name: '단독주택',          codes: ['01'], color: '#d9c7a7', fh: 3.0 },
    { id: 'apt',   name: '공동주택',          codes: ['02'], color: '#c9b48e', fh: 2.9 },
    { id: 'nb',    name: '근린생활시설',       codes: ['03', '04'], color: '#c7ccd3', fh: 3.6 },
    { id: 'off',   name: '업무시설',          codes: ['14'], color: '#a9b8c9', fh: 3.9 },
    { id: 'com',   name: '판매·숙박·위락',     codes: ['07', '15', '16'], color: '#c8a9a3', fh: 4.0 },
    { id: 'pub',   name: '교육·의료·복지',     codes: ['09', '10', '11', '12'], color: '#b4c4ad', fh: 3.8 },
    { id: 'cul',   name: '문화·종교·운동',     codes: ['05', '06', '13', '28'], color: '#bdb3c9', fh: 4.5 },
    { id: 'ind',   name: '공장·창고',          codes: ['17', '18', '19', '22'], color: '#b7b2a8', fh: 6.0 },
    { id: 'etc',   name: '기타 용도',          codes: [], color: '#c3c3bd', fh: 3.5 },
    { id: 'none',  name: '용도 정보 없음',      codes: [], color: '#d5d7da', fh: 3.3 },
  ];
  const useOf = (code) => {
    const c = String(code || '').replace(/\D/g, '').slice(0, 2);
    if (!c) return 'none';
    const u = USES.find((x) => x.codes.includes(c));
    return u ? u.id : 'etc';
  };

  /* ── 해 위치 (NOAA 간이식) ───────────────────── */
  function sun(dateStr, hours, lat, lon, tz = 9) {
    const [Y, Mo, D] = dateStr.split('-').map(Number);
    const utc = Date.UTC(Y, Mo - 1, D, 0, 0, 0) + (hours - tz) * 3600e3;
    const jd = utc / 864e5 + 2440587.5;
    const T = (jd - 2451545) / 36525;
    const r = Math.PI / 180;
    const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
    const Ms = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const C = Math.sin(Ms * r) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Ms * r) * (0.019993 - 0.000101 * T) + Math.sin(3 * Ms * r) * 0.000289;
    const tl = L0 + C;
    const om = 125.04 - 1934.136 * T;
    const lam = tl - 0.00569 - 0.00478 * Math.sin(om * r);
    const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
    const eps = eps0 + 0.00256 * Math.cos(om * r);
    const decl = Math.asin(Math.sin(eps * r) * Math.sin(lam * r));
    const y = Math.tan(eps * r / 2) ** 2;
    const eqt = 4 / r * (y * Math.sin(2 * L0 * r) - 2 * e * Math.sin(Ms * r) + 4 * e * y * Math.sin(Ms * r) * Math.cos(2 * L0 * r)
      - 0.5 * y * y * Math.sin(4 * L0 * r) - 1.25 * e * e * Math.sin(2 * Ms * r));
    const tst = (hours * 60 + eqt + 4 * lon - 60 * tz + 1440) % 1440;
    const ha = (tst / 4 < 0 ? tst / 4 + 180 : tst / 4 - 180) * r;
    const la = lat * r;
    const cz = Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha);
    const zen = Math.acos(Math.max(-1, Math.min(1, cz)));
    let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(decl) * Math.cos(la)) / r + 180;
    az = (az + 360) % 360;
    return { altitude: 90 - zen / r, azimuth: az };
  }

  /* ── 브이월드 주변 데이터 ────────────────────── */
  async function vwLayer(data, bbox, maxPages = 10) {
    const out = [];
    for (let page = 1; page <= maxPages; page++) {
      const res = await AP.VWorld.call('https://api.vworld.kr/req/data', {
        service: 'data', request: 'GetFeature', data, crs: 'EPSG:4326', size: '1000', page: String(page),
        geomFilter: `BOX(${bbox.join(',')})`, geometry: 'true', attribute: 'true',
      });
      const r = res.response || {};
      if (r.status === 'NOT_FOUND') break;
      const feats = (r.result && r.result.featureCollection && r.result.featureCollection.features) || [];
      out.push(...feats);
      const total = r.page && +r.page.total;
      if (!feats.length || !total || page >= total) break;
    }
    return out;
  }
  /* GeoJSON (Multi)Polygon → 외곽 링 목록 */
  const ringsOf = (g) => {
    if (!g) return [];
    if (g.type === 'Polygon') return [g.coordinates[0]];
    if (g.type === 'MultiPolygon') return g.coordinates.map((pl) => pl[0]);
    return [];
  };
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^\d.\-]/g, '')); return isFinite(n) ? n : null; };

  /* 경위도 중심에서 사방 half(m) 범위의 경위도 상자 */
  function llBox(ll, half) {
    const [x0, y0] = AP.Proj.forward(ll[0], ll[1], '5186');
    const sw = AP.Proj.inverse(x0 - half, y0 - half, '5186'), ne = AP.Proj.inverse(x0 + half, y0 + half, '5186');
    return [sw[0], sw[1], ne[0], ne[1]];
  }

  /* 브이월드 주변 건물·지적 — 좌표는 경위도로 보관하고 그릴 때 좌표계로 변환 */
  async function fetchVWorld(centerLonLat, radius, sitePnu) {
    const bbox = llBox(centerLonLat, radius);
    const proj = (ring) => ring.map(([lo, la]) => [lo, la]);
    const [bf, pf] = await Promise.all([vwLayer('LT_C_SPBD', bbox), vwLayer('LP_PA_CBND_BUBUN', bbox).catch(() => [])]);
    const buildings = [];
    for (const f of bf) {
      const pr = f.properties || {};
      const floors = num(pr.gro_flo_co ?? pr.grnd_flr ?? pr.flr_co);
      const under = num(pr.und_flo_co);
      const code = String(pr.bdtyp_cd ?? pr.main_purps_cd ?? pr.bld_prps_cd ?? ''), use = useOf(code);
      for (const ring of ringsOf(f.geometry)) buildings.push({ ring: proj(ring), floors: floors || null, under, use, code, name: pr.buld_nm || pr.bld_nm || '' });
    }
    const parcels = [];
    for (const f of pf) {
      const pr = f.properties || {};
      for (const ring of ringsOf(f.geometry)) parcels.push({ ring: proj(ring), pnu: pr.pnu || '', site: !!pr.pnu && (Array.isArray(sitePnu) ? sitePnu.includes(pr.pnu) : pr.pnu === sitePnu) });
    }
    return { buildings, parcels, at: new Date().toISOString(), radius };
  }

  /* ── 공개 수치표고(AWS Terrain Tiles, terrarium 형식) ──
   * 표고 = R×256 + G + B/256 − 32768. 한국은 SRTM(약 30m) 기반이라 개략 지형용. */
  const DEM_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const r2d = 180 / Math.PI;
  const lon2t = (lon, z) => (lon + 180) / 360 * 2 ** z;
  const lat2t = (lat, z) => (1 - Math.log(Math.tan(lat / r2d) + 1 / Math.cos(lat / r2d)) / Math.PI) / 2 * 2 ** z;
  const t2lon = (x, z) => x / 2 ** z * 360 - 180;
  const t2lat = (y, z) => { const n = Math.PI - 2 * Math.PI * y / 2 ** z; return r2d * Math.atan(Math.sinh(n)); };
  const loadImg = (url) => new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => rej(new Error('표고 타일을 불러오지 못했습니다.')); im.src = url; });

  async function fetchDEM(ll, half, z = 14, stride = 2) {
    const [w, s, e, n] = llBox(ll, half);
    const x0 = Math.floor(lon2t(w, z)), x1 = Math.floor(lon2t(e, z)), y0 = Math.floor(lat2t(n, z)), y1 = Math.floor(lat2t(s, z));
    const pts = [];
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) {
      const im = await loadImg(DEM_URL(z, tx, ty));
      ctx.clearRect(0, 0, 256, 256); ctx.drawImage(im, 0, 0);
      const d = ctx.getImageData(0, 0, 256, 256).data;
      for (let py = 0; py < 256; py += stride) for (let px = 0; px < 256; px += stride) {
        const lon = t2lon(tx + (px + 0.5) / 256, z), lat = t2lat(ty + (py + 0.5) / 256, z);
        if (lon < w || lon > e || lat < s || lat > n) continue;
        const k = (py * 256 + px) * 4;
        pts.push(lon, lat, d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768);
      }
    }
    return { pts, z, half, at: new Date().toISOString(), src: 'AWS Terrain Tiles (SRTM 등 공개 표고)' };
  }

  /* ── 수치지형도 1:5,000 도엽번호(참고) ──
   * 위도 정수 2자리 + 경도 끝자리 + 1:50,000 도엽(15′, 01~16) + 1:5,000 도엽(1.5′, 001~100) */
  function sheet5000(lon, lat) {
    const la = Math.floor(lat), lo = Math.floor(lon);
    const top = (la + 1 - lat) * 60, left = (lon - lo) * 60;
    const r50 = Math.min(3, Math.floor(top / 15)), c50 = Math.min(3, Math.floor(left / 15));
    const r5 = Math.min(9, Math.floor((top - r50 * 15) / 1.5)), c5 = Math.min(9, Math.floor((left - c50 * 15) / 1.5));
    return `${la}${lo % 10}${String(r50 * 4 + c50 + 1).padStart(2, '0')}${String(r5 * 10 + c5 + 1).padStart(3, '0')}`;
  }
  function sheetsFor(ll, half) {
    const [w, s, e, n] = llBox(ll, half);
    const out = new Set();
    for (let lat = s; lat <= n + 1e-9; lat += 0.0125) for (let lon = w; lon <= e + 1e-9; lon += 0.0125) out.add(sheet5000(Math.min(lon, e), Math.min(lat, n)));
    for (const [lon, lat] of [[w, s], [w, n], [e, s], [e, n]]) out.add(sheet5000(lon, lat));
    return [...out].sort();
  }

  async function sitePoint(p) {
    if (p.site.lon && p.site.lat) return [+p.site.lon, +p.site.lat];
    const q = p.site.address || p.site.jibun;
    if (!q || !AP.VWorld.key()) return null;
    const r = await AP.VWorld.searchAddress(q);
    const it = (r.items || []).find((x) => x.x && x.y);
    return it ? [+it.x, +it.y] : null;
  }

  /* ── 모형 데이터 구성 ────────────────────────── */
  /* 원본(DXF 요소, 브이월드) + 설정 → 원점 기준 좌표의 모형 데이터 */
  function center(raw, crs) { return AP.Proj.forward(raw.lonlat[0], raw.lonlat[1], crs); }

  function prepare(raw, set) {
    const [cx, cy] = center(raw, set.crs);
    const P = (lo, la) => AP.Proj.forward(lo, la, set.crs);
    const R = set.radius;
    const inBox = (x, y, m = 0) => Math.abs(x - cx) <= R + m && Math.abs(y - cy) <= R + m;
    const layerCat = (l) => (set.layerMap && set.layerMap[l]) || classify(l);
    const out = { contours: [], spots: [], dem: [], lines: {}, buildings: [], parcels: [], warnings: [] };
    if (raw.dem) {
      const d = raw.dem.pts;
      for (let i = 0; i < d.length; i += 3) { const [x, y] = P(d[i], d[i + 1]); if (inBox(x, y, 60)) out.dem.push([x - cx, y - cy, d[i + 2]]); }
    }
    for (const c of CATS) out.lines[c.id] = [];

    for (const f of raw.dxf || []) {
      for (const e of f.ents) {
        const cat = layerCat(e.l);
        if (cat === 'ignore') continue;
        const p = e.p;
        let hit = false;
        for (let i = 0; i < p.length; i += 3) if (inBox(p[i], p[i + 1], 50)) { hit = true; break; }
        if (!hit) continue;
        const pts = [];
        for (let i = 0; i < p.length; i += 3) pts.push([p[i] - cx, p[i + 1] - cy, p[i + 2]]);
        if (cat === 'spot') {
          if (e.t === 'P' && pts[0][2]) out.spots.push(pts[0]);
          else if (e.t === 'T' && num(e.s) != null) out.spots.push([pts[0][0], pts[0][1], num(e.s)]);
          continue;
        }
        if (e.t !== 'L') continue;
        if (cat === 'contour') { out.contours.push(pts); continue; }
        if (cat === 'building') {
          const closed = e.c || (pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.01);
          if (closed && pts.length >= 3) { out.buildings.push({ ring: pts.map((q) => [q[0], q[1]]), floors: null, use: 'none', src: 'dxf' }); continue; }
        }
        out.lines[cat] = out.lines[cat] || [];
        out.lines[cat].push({ pts: pts.map((q) => [q[0], q[1]]), closed: e.c });
      }
    }

    const vw = raw.vw;
    const vb = [];
    if (vw) {
      for (const b of vw.buildings) {
        const ring = b.ring.map(([lo, la]) => { const [x, y] = P(lo, la); return [x - cx, y - cy]; });
        if (!ring.some(([x, y]) => inBox(x + cx, y + cy))) continue;
        vb.push({ ring, floors: b.floors, use: b.use, name: b.name, src: 'vw' });
      }
      for (const pc of vw.parcels) {
        const ring = pc.ring.map(([lo, la]) => { const [x, y] = P(lo, la); return [x - cx, y - cy]; });
        if (!pc.site && !ring.some(([x, y]) => inBox(x + cx, y + cy))) continue;
        out.parcels.push({ ring, site: pc.site });
      }
    }
    // 수치지형도 건물에 브이월드 건물의 층수·용도를 옮겨 적용(무게중심이 안에 있으면 같은 건물로 봄)
    if (vb.length && out.buildings.length) {
      const grid = new Map(), G = 20;
      const key = (x, y) => `${Math.floor(x / G)},${Math.floor(y / G)}`;
      for (const b of vb) { const c = centroid(b.ring); b.c = c; const k = key(c[0], c[1]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); }
      for (const d of out.buildings) {
        const bb = bounds(d.ring);
        for (let gx = Math.floor(bb[0] / G); gx <= Math.floor(bb[2] / G); gx++)
          for (let gy = Math.floor(bb[1] / G); gy <= Math.floor(bb[3] / G); gy++)
            for (const b of grid.get(`${gx},${gy}`) || []) {
              if (pointIn(b.c, d.ring) && (b.floors || 0) > (d.floors || 0)) { d.floors = b.floors; d.use = b.use; d.name = b.name; }
            }
      }
    }
    out.vbuildings = vb;
    if (!out.contours.length && (raw.dxf || []).length) out.warnings.push('수치지형도에서 모형 범위 안의 등고선을 찾지 못했습니다. 레이어 분류나 좌표계를 확인하세요.');
    // 지형 기준: 수치지형도 등고선이 있으면 우선, 없으면 공개 표고
    const dxfOk = out.contours.some((c) => c.some((q) => q[2]));
    const useDxf = dxfOk && (set.terrainSrc !== 'dem' || !out.dem.length);
    out.terrainSrc = useDxf ? 'dxf' : out.dem.length ? 'dem' : 'none';
    if (set.terrainSrc === 'dxf' && !dxfOk && out.dem.length) out.warnings.push('수치지형도 등고선이 없어 공개 표고로 지형을 만들었습니다.');
    if (!useDxf) { out.dxfContours = out.contours; out.contours = []; }
    return out;
  }

  const centroid = (ring) => { let x = 0, y = 0; for (const p of ring) { x += p[0]; y += p[1]; } return [x / ring.length, y / ring.length]; };
  const bounds = (ring) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of ring) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
  function pointIn([x, y], ring) {
    let ins = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }

  /* ── 지형: 등고선·표고점 → 삼각망(TIN) → 높이 격자 ─── */
  function terrain(data, R) {
    const pts = [];
    const step = Math.max(2, R / 150);
    for (const c of data.contours) {
      for (let i = 0; i < c.length; i++) {
        const a = c[i];
        if (!a[2] && a[2] !== 0) continue;
        if (i === 0) { pts.push(a); continue; }
        const b = c[i - 1];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const k = Math.floor(d / step);
        for (let j = 1; j <= k; j++) pts.push([b[0] + (a[0] - b[0]) * j / (k + 1), b[1] + (a[1] - b[1]) * j / (k + 1), b[2] + (a[2] - b[2]) * j / (k + 1)]);
        pts.push(a);
      }
    }
    if (data.terrainSrc === 'dxf') for (const s of data.spots) pts.push(s);
    if (data.terrainSrc === 'dem') for (const q of data.dem) pts.push(q);
    const inner = pts.filter((q) => Math.abs(q[0]) <= R + step && Math.abs(q[1]) <= R + step);
    const zs = inner.map((q) => q[2]);
    let lo = Infinity, hi = -Infinity; for (const z of zs) { if (z < lo) lo = z; if (z > hi) hi = z; }
    const varied = zs.length > 3 && hi - lo > 0.01;
    if (!varied) return { flat: true, z0: zs.length ? zs[0] : 0, zMin: 0, zMax: 0, height: () => 0, positions: null, index: null };

    // 경계 보강: 모형 범위 테두리에 가장 가까운 점의 높이로 점 추가
    const bucket = new Map(), B = Math.max(10, R / 20);
    const bk = (x, y) => `${Math.floor(x / B)},${Math.floor(y / B)}`;
    for (const q of inner) { const k = bk(q[0], q[1]); if (!bucket.has(k)) bucket.set(k, []); bucket.get(k).push(q); }
    const nearestZ = (x, y) => {
      for (let r = 0; r < 60; r++) {
        let best = null, bd = Infinity;
        const gx = Math.floor(x / B), gy = Math.floor(y / B);
        for (let i = gx - r; i <= gx + r; i++) for (let j = gy - r; j <= gy + r; j++) {
          if (Math.max(Math.abs(i - gx), Math.abs(j - gy)) !== r) continue;
          for (const q of bucket.get(`${i},${j}`) || []) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < bd) { bd = d; best = q; } }
        }
        if (best) return best[2];
      }
      return zs[0];
    };
    const edgeStep = Math.max(10, R / 25);
    for (let t = -R; t <= R + 1e-6; t += edgeStep) {
      for (const [x, y] of [[t, -R], [t, R], [-R, t], [R, t]]) inner.push([x, y, nearestZ(x, y)]);
    }
    // 같은 자리 중복 제거
    const seen = new Set(), P = [];
    for (const q of inner) { const k = `${Math.round(q[0] * 10)},${Math.round(q[1] * 10)}`; if (!seen.has(k)) { seen.add(k); P.push(q); } }

    const coords = new Float64Array(P.length * 2);
    P.forEach((q, i) => { coords[i * 2] = q[0]; coords[i * 2 + 1] = q[1]; });
    const del = new Delaunator(coords);
    const tri = [];
    for (let i = 0; i < del.triangles.length; i += 3) {
      const a = del.triangles[i], b = del.triangles[i + 1], c = del.triangles[i + 2];
      const mx = (P[a][0] + P[b][0] + P[c][0]) / 3, my = (P[a][1] + P[b][1] + P[c][1]) / 3;
      if (Math.abs(mx) > R || Math.abs(my) > R) continue;
      tri.push(a, b, c);
    }
    const positions = new Float32Array(P.length * 3);
    P.forEach((q, i) => { positions[i * 3] = q[0]; positions[i * 3 + 1] = q[1]; positions[i * 3 + 2] = q[2]; });

    // 높이 격자
    const cell = Math.max(1, (2 * R) / 500);
    const nx = Math.ceil(2 * R / cell) + 1;
    const grid = new Float32Array(nx * nx).fill(NaN);
    for (let t = 0; t < tri.length; t += 3) {
      const A = P[tri[t]], Bp = P[tri[t + 1]], C = P[tri[t + 2]];
      const x0 = Math.max(0, Math.floor((Math.min(A[0], Bp[0], C[0]) + R) / cell)), x1 = Math.min(nx - 1, Math.ceil((Math.max(A[0], Bp[0], C[0]) + R) / cell));
      const y0 = Math.max(0, Math.floor((Math.min(A[1], Bp[1], C[1]) + R) / cell)), y1 = Math.min(nx - 1, Math.ceil((Math.max(A[1], Bp[1], C[1]) + R) / cell));
      const det = (Bp[1] - C[1]) * (A[0] - C[0]) + (C[0] - Bp[0]) * (A[1] - C[1]);
      if (!det) continue;
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const x = gx * cell - R, y = gy * cell - R;
        const l1 = ((Bp[1] - C[1]) * (x - C[0]) + (C[0] - Bp[0]) * (y - C[1])) / det;
        const l2 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        grid[gy * nx + gx] = l1 * A[2] + l2 * Bp[2] + l3 * C[2];
      }
    }
    let zMin = Infinity, zMax = -Infinity; for (const q of P) { if (q[2] < zMin) zMin = q[2]; if (q[2] > zMax) zMax = q[2]; }
    const at = (gx, gy) => grid[Math.min(nx - 1, Math.max(0, gy)) * nx + Math.min(nx - 1, Math.max(0, gx))];
    const height = (x, y) => {
      const fx = (x + R) / cell, fy = (y + R) / cell;
      const gx = Math.floor(fx), gy = Math.floor(fy), tx = fx - gx, ty = fy - gy;
      const v = [at(gx, gy), at(gx + 1, gy), at(gx, gy + 1), at(gx + 1, gy + 1)];
      if (v.some(isNaN)) { const ok = v.filter((z) => !isNaN(z)); return ok.length ? ok.reduce((s, z) => s + z, 0) / ok.length : nearestZ(x, y); }
      return v[0] * (1 - tx) * (1 - ty) + v[1] * tx * (1 - ty) + v[2] * (1 - tx) * ty + v[3] * tx * ty;
    };
    return { flat: false, positions, index: tri, zMin, zMax, height, points: P.length, grid, nx, cell, R };
  }

  /* ── 높이 격자 → 등고선(마칭 스퀘어) ─────────── */
  function contoursFromGrid(T, interval) {
    const { grid, nx, cell, R } = T;
    const out = [];
    const v = (gx, gy) => grid[gy * nx + gx];
    const first = Math.ceil(T.zMin / interval) * interval;
    for (let gy = 0; gy < nx - 1; gy++) for (let gx = 0; gx < nx - 1; gx++) {
      const a = v(gx, gy), b = v(gx + 1, gy), c = v(gx + 1, gy + 1), d = v(gx, gy + 1);
      if (isNaN(a) || isNaN(b) || isNaN(c) || isNaN(d)) continue;
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      const x = gx * cell - R, y = gy * cell - R;
      for (let L = Math.max(first, Math.ceil(lo / interval) * interval); L <= hi; L += interval) {
        if (L === lo && L === hi) continue;
        const pts = [];
        const edge = (v1, v2, x1, y1, x2, y2) => { if ((v1 - L) * (v2 - L) < 0 || (v1 === L && v2 !== L)) { const t = (L - v1) / (v2 - v1); pts.push(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); } };
        edge(a, b, x, y, x + cell, y); edge(b, c, x + cell, y, x + cell, y + cell);
        edge(c, d, x + cell, y + cell, x, y + cell); edge(d, a, x, y + cell, x, y);
        for (let i = 0; i + 3 < pts.length; i += 4) out.push(pts[i], pts[i + 1], L, pts[i + 2], pts[i + 3], L);
      }
    }
    return out;
  }

  /* ── ZIP에서 DXF 꺼내기(브이월드 내려받기 파일) ── */
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('ZIP 파일을 읽을 수 없습니다.');
    const count = dv.getUint16(eocd + 10, true);
    let o = dv.getUint32(eocd + 16, true);
    const out = [];
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(o, true) !== 0x02014b50) break;
      const flag = dv.getUint16(o + 8, true), method = dv.getUint16(o + 10, true), csize = dv.getUint32(o + 20, true);
      const nlen = dv.getUint16(o + 28, true), elen = dv.getUint16(o + 30, true), clen = dv.getUint16(o + 32, true), loc = dv.getUint32(o + 42, true);
      const nameBytes = u8.subarray(o + 46, o + 46 + nlen);
      const name = new TextDecoder(flag & 0x800 ? 'utf-8' : 'euc-kr').decode(nameBytes);
      o += 46 + nlen + elen + clen;
      if (!/\.dxf$/i.test(name)) continue;
      const start = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true);
      const raw = buf.slice(start, start + csize);
      let data;
      if (method === 0) data = raw;
      else if (method === 8) data = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      else throw new Error(`${name}: 지원하지 않는 압축 방식입니다.`);
      out.push({ name: name.split('/').pop(), data });
    }
    return out;
  }

  /* ── 보관(IndexedDB) ────────────────────────── */
  const DB = 'archreview-model', ST = 'sites';
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(ST, mode); const r = fn(t.objectStore(ST)); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); };
  const load = (id) => tx('readonly', (s) => s.get(id));
  const store = (id, v) => tx('readwrite', (s) => s.put(v, id));
  const remove = (id) => tx('readwrite', (s) => s.delete(id));

  return { CATS, catById, classify, USES, useOf, sun, vwLayer, ringsOf, llBox, fetchVWorld, fetchDEM, sheetsFor, sheet5000, sitePoint, center, prepare, terrain, contoursFromGrid, unzip, centroid, bounds, pointIn, load, store, remove };
})();
