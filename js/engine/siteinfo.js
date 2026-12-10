/* 대지 분석 · 교통 · 상권 · 계획 (계획설계 P1 대지 분석 페이지의 한 칸)
 *  - 대중교통(역·정류장), 도로 위계와 추정 교통량, 보행 활력(유동인구 대용 지표), 주변 시설
 *  - 기후(바람장미·기온·강수), 태양 궤적
 *  - 지구단위계획 등 도시계획 구역(브이월드) + 직접 입력한 주변 개발계획
 *  - 대지 분석 한 페이지(js/site/sa-page.js)의 '핵심 지표'와 '교통·상권·계획' 칸을 그린다(다이어그램은 대지 분석 다이어그램이 맡음)
 * 외부 자료: OpenStreetMap(Overpass), Open-Meteo 과거 기상, 브이월드. 받은 자료는 이 브라우저(IndexedDB)에만 보관.
 */
window.AP = window.AP || {};

AP.SiteInfo = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const S = { el: null, ctx: null, pid: null, data: null, loading: null, busy: {}, err: {}, dg: null };

  /* ── 기준 ─────────────────────────────────────── */
  /* 도로 위계 → 추정 교통량(일 교통량 범위, 참고치)과 기본 폭 */
  const ROAD = {
    motorway:     { name: '고속·도시고속도로', rank: 1, grade: '매우 많음', aadt: '50,000대 이상', w: 25, color: '#7d1f1f' },
    trunk:        { name: '간선도로(국도급)', rank: 2, grade: '매우 많음', aadt: '30,000~60,000대', w: 25, color: '#a63a2a' },
    primary:      { name: '주간선도로',       rank: 3, grade: '많음',     aadt: '20,000~40,000대', w: 20, color: '#c0632b' },
    secondary:    { name: '보조간선도로',     rank: 4, grade: '많음~보통', aadt: '10,000~25,000대', w: 15, color: '#d39b3a' },
    tertiary:     { name: '집산도로',         rank: 5, grade: '보통',     aadt: '4,000~12,000대', w: 12, color: '#c9b860' },
    unclassified: { name: '소로',             rank: 6, grade: '적음',     aadt: '1,000~4,000대', w: 8, color: '#9aa0a6' },
    residential:  { name: '국지도로(생활권)', rank: 7, grade: '적음',     aadt: '500~3,000대', w: 6, color: '#a9aeb4' },
    living_street:{ name: '생활도로',         rank: 8, grade: '매우 적음', aadt: '500대 미만', w: 4, color: '#bcc0c5' },
    service:      { name: '이면·진입도로',    rank: 8, grade: '매우 적음', aadt: '500대 미만', w: 4, color: '#c5c8cc' },
    pedestrian:   { name: '보행자 도로',      rank: 9, grade: '차량 없음', aadt: '-', w: 4, color: '#6f8f5f' },
  };
  const roadCls = (hw) => ROAD[String(hw || '').replace(/_link$/, '')] || null;
  const PLAN_LAYERS = [
    { id: 'LT_C_UPISUQ161', name: '지구단위계획구역' },
    { id: 'LT_C_UPISUQ171', name: '개발행위허가제한지역' },
    { id: 'LT_C_UD801', name: '개발제한구역' },
    { id: 'LT_C_UQ111', name: '용도지역', zoning: true },
  ];
  const DEV_KIND = ['지구단위계획', '재개발·재건축(정비사업)', '도시계획시설(도로·공원 등)', '역세권·교통 사업', '대규모 개발사업', '공공시설', '기타'];
  const DEV_STATUS = ['구상·계획', '결정·고시', '사업 진행', '준공'];
  const POI_CAT = [
    { id: 'food', name: '음식·카페', test: (t) => /^(restaurant|cafe|fast_food|bar|pub|food_court)$/.test(t.amenity) },
    { id: 'retail', name: '판매·상점', test: (t) => !!t.shop || t.amenity === 'marketplace' },
    { id: 'svc', name: '생활 서비스', test: (t) => /^(bank|pharmacy|post_office|police|fire_station|townhall|community_centre|library|cinema|theatre)$/.test(t.amenity) },
    { id: 'edu', name: '교육', test: (t) => /^(school|kindergarten|university|college)$/.test(t.amenity) },
    { id: 'med', name: '의료', test: (t) => /^(hospital|clinic|doctors|dentist)$/.test(t.amenity) },
    { id: 'etc', name: '기타', test: () => true },
  ];
  const LANDUSE = {
    residential: ['주거', '#efe3c8'], commercial: ['상업·업무', '#f0d2cc'], retail: ['상업·업무', '#f0d2cc'], industrial: ['공업', '#ddd6e8'],
    education: ['교육', '#dbe6f2'], religious: ['종교', '#e6e0d6'], military: ['군사', '#d6d6d6'], construction: ['공사 중', '#f3ecd0'],
    grass: ['녹지', '#d7e8cc'], forest: ['녹지', '#c6dcb8'], meadow: ['녹지', '#d7e8cc'], farmland: ['농지', '#ecefd2'], cemetery: ['녹지', '#d7e8cc'], recreation_ground: ['녹지', '#d7e8cc'],
  };
  const LINKS = {
    traffic: [['서울 교통정보(TOPIS) 교통량', 'https://topis.seoul.go.kr'], ['국가교통DB(KTDB)', 'https://www.ktdb.go.kr'], ['도로교통량 통계정보', 'https://www.road.re.kr']],
    pop: [['서울 열린데이터광장 생활인구', 'https://data.seoul.go.kr'], ['서울시 상권분석서비스', 'https://golmok.seoul.go.kr'], ['소상공인 상권정보', 'https://sg.sbiz.or.kr']],
    plan: [['토지이음(토지이용계획·고시)', 'https://www.eum.go.kr'], ['서울 도시계획포털', 'https://urban.seoul.go.kr'], ['정비사업 정보몽땅(서울)', 'https://cleanup.seoul.go.kr']],
  };

  /* ── 상태 ─────────────────────────────────────── */
  function settings(p) {
    p.si = p.si || {};
    const s = p.si;
    s.traffic = s.traffic || []; s.pop = s.pop || []; s.devs = s.devs || [];
    s.swot = s.swot || { S: '', W: '', O: '', T: '' };
    return s;
  }
  const siteLL = (p) => (p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null);
  const key = (p) => 'si:' + p.id;
  const uid = () => Math.random().toString(36).slice(2, 9);

  /* 경위도 → 대지 중심 기준 미터 좌표 */
  function projector(ll) {
    const [x0, y0] = AP.Proj.forward(ll[0], ll[1], '5186');
    return (lon, lat) => { const [x, y] = AP.Proj.forward(lon, lat, '5186'); return [x - x0, y - y0]; };
  }
  const moved = (a, b) => !a || !b || Math.hypot((a[0] - b[0]) * 88000, (a[1] - b[1]) * 111000) > 30;

  /* ── 외부 자료 ───────────────────────────────── */
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  async function overpass(q) {
    let last;
    for (const url of OVERPASS) {
      try {
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
      } catch (e) { last = e; }
    }
    throw new Error('OpenStreetMap 자료를 받지 못했습니다(' + (last ? last.message : '') + ').');
  }

  async function fetchOSM(ll) {
    const [lon, lat] = ll, A = (r) => `(around:${r},${lat},${lon})`;
    const q = `[out:json][timeout:40];
(
  node${A(1000)}[highway=bus_stop];
  node${A(1000)}[public_transport=platform][bus=yes];
  nwr${A(1500)}[railway~"^(station|halt)$"];
  nwr${A(1500)}[public_transport=station];
  node${A(1000)}[railway=subway_entrance];
)->.t;
.t out center tags;
way${A(450)}[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"];
out tags geom;
(
  nw${A(500)}[shop];
  nw${A(500)}[amenity~"^(restaurant|cafe|fast_food|bar|pub|food_court|bank|pharmacy|post_office|police|fire_station|townhall|community_centre|library|cinema|theatre|school|kindergarten|university|college|hospital|clinic|doctors|dentist|marketplace)$"];
  way${A(600)}[leisure~"^(park|playground|garden|pitch)$"];
  way${A(600)}[landuse];
  way${A(600)}[natural~"^(water|wood)$"];
  way${A(600)}[waterway~"^(river|stream|canal)$"];
);
out tags geom;`;
    const res = await overpass(q);
    return parseOSM(res.elements || [], ll);
  }

  function parseOSM(els, ll) {
    const P = projector(ll);
    const at = (e) => (e.lat != null ? P(e.lon, e.lat) : e.center ? P(e.center.lon, e.center.lat) : e.geometry && e.geometry.length ? F.centroid(e.geometry.map((g) => P(g.lon, g.lat))) : null);
    const line = (e) => (e.geometry || []).filter(Boolean).map((g) => P(g.lon, g.lat));
    const out = { stops: [], stations: [], entrances: [], roads: [], pois: [], parks: [], landuse: [], water: [] };
    const seen = new Set();
    for (const e of els) {
      const t = e.tags || {}, id = e.type + e.id;
      if (seen.has(id)) continue; seen.add(id);
      const name = t['name:ko'] || t.name || '';
      if (t.highway === 'bus_stop' || (t.public_transport === 'platform' && t.bus === 'yes')) {
        const p = at(e); if (p) out.stops.push({ name: name || '버스 정류장', p, ref: t.ref || t['ref:ko'] || '' });
      } else if (t.railway === 'subway_entrance') {
        const p = at(e); if (p) out.entrances.push({ name: t.ref ? `${t.ref}번 출구` : '출입구', p });
      } else if (/^(station|halt)$/.test(t.railway || '') || t.public_transport === 'station') {
        if (t.bus === 'yes' && !t.train && !t.subway) continue;
        const p = at(e);
        const kind = t.station === 'subway' || t.subway === 'yes' ? '지하철' : t.station === 'light_rail' || t.light_rail === 'yes' ? '경전철' : '철도';
        if (p) out.stations.push({ name: name || '역', p, kind, line: t.line || t['subway:line'] || t.operator || '' });
      } else if (t.highway && e.geometry) {
        const c = roadCls(t.highway); if (!c) continue;
        const lanes = parseFloat(t.lanes) || null, width = parseFloat(t.width) || null;
        out.roads.push({ name: name || t.ref || '', hw: t.highway.replace(/_link$/, ''), link: /_link$/.test(t.highway), lanes, width: width || (lanes ? lanes * 3.25 + 3 : c.w), oneway: t.oneway === 'yes', pts: line(e) });
      } else if ((t.shop || t.amenity) && !t.landuse) {
        const p = at(e); if (!p) continue;
        const cat = POI_CAT.find((c) => c.test(t)).id;
        out.pois.push({ name, p, cat });
      } else if (t.leisure || t.natural === 'wood') {
        const r = line(e); if (r.length > 2) out.parks.push({ name, ring: r, kind: t.leisure || 'wood' });
      } else if (t.landuse) {
        const r = line(e); if (r.length > 2 && LANDUSE[t.landuse]) out.landuse.push({ kind: t.landuse, ring: r });
      } else if (t.natural === 'water' || t.waterway) {
        const r = line(e); if (r.length > 1) out.water.push({ name, pts: r, area: t.natural === 'water' });
      }
    }
    // 같은 이름의 역(승강장·역사 중복)은 가장 가까운 것 하나만
    const dedupe = (arr, tol) => {
      const res = [];
      for (const s of arr.sort((a, b) => Math.hypot(...a.p) - Math.hypot(...b.p))) if (!res.some((r) => r.name === s.name && F.dist(r.p, s.p) < tol)) res.push(s);
      return res;
    };
    out.stations = dedupe(out.stations, 400);
    out.stops = dedupe(out.stops, 60);
    return out;
  }

  async function fetchClimate(ll) {
    const y = new Date().getFullYear() - 1;
    const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${ll[1].toFixed(4)}&longitude=${ll[0].toFixed(4)}&start_date=${y}-01-01&end_date=${y}-12-31`
      + '&hourly=wind_speed_10m,wind_direction_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&wind_speed_unit=ms&timezone=Asia%2FSeoul';
    const r = await fetch(u);
    if (!r.ok) throw new Error(`기상 자료를 받지 못했습니다(HTTP ${r.status}).`);
    const j = await r.json();
    return climateOf(j, y);
  }
  const CLS = [0.5, 2, 4, 6];   // 풍속 구간 경계(m/s)
  function climateOf(j, year) {
    const h = j.hourly || {}, d = j.daily || {};
    const rose = { all: [], winter: [], summer: [] };
    for (const k of Object.keys(rose)) rose[k] = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
    const calm = { all: 0, winter: 0, summer: 0 }, tot = { all: 0, winter: 0, summer: 0 };
    let sum = 0;
    (h.time || []).forEach((t, i) => {
      const v = h.wind_speed_10m[i], dir = h.wind_direction_10m[i];
      if (v == null || dir == null) return;
      const mo = +t.slice(5, 7);
      const groups = ['all', mo === 12 || mo <= 2 ? 'winter' : mo >= 6 && mo <= 8 ? 'summer' : null].filter(Boolean);
      sum += v;
      for (const g of groups) {
        tot[g]++;
        if (v < CLS[0]) { calm[g]++; continue; }
        const c = v < CLS[1] ? 0 : v < CLS[2] ? 1 : v < CLS[3] ? 2 : 3;
        rose[g][Math.round(dir / 22.5) % 16][c]++;
      }
    });
    for (const g of Object.keys(rose)) if (tot[g]) rose[g] = rose[g].map((s) => s.map((c) => c / tot[g] * 100));
    const months = Array.from({ length: 12 }, () => ({ tmax: 0, tmin: 0, pr: 0, n: 0 }));
    (d.time || []).forEach((t, i) => {
      const m = months[+t.slice(5, 7) - 1];
      if (d.temperature_2m_max[i] == null) return;
      m.tmax += d.temperature_2m_max[i]; m.tmin += d.temperature_2m_min[i]; m.pr += d.precipitation_sum[i] || 0; m.n++;
    });
    return {
      year, rose, calm: Object.fromEntries(Object.keys(calm).map((g) => [g, tot[g] ? calm[g] / tot[g] * 100 : 0])),
      mean: tot.all ? sum / tot.all : null,
      months: months.map((m) => (m.n ? { tmax: m.tmax / m.n, tmin: m.tmin / m.n, pr: m.pr } : null)),
    };
  }
  const prevailing = (rose) => {
    if (!rose) return null;
    const s = rose.map((r) => r.reduce((a, b) => a + b, 0));
    const i = s.indexOf(Math.max(...s));
    return { deg: i * 22.5, name: F.dir8(i * 22.5), pct: s[i] };
  };

  async function fetchPlans(ll) {
    if (!AP.VWorld.key()) throw new Error('브이월드 인증키가 없습니다(설정 탭).');
    const bbox = AP.M3.llBox(ll, 800), P = projector(ll);
    const out = [], zoning = [], errs = [];
    for (const L of PLAN_LAYERS) {
      try {
        const feats = await AP.M3.vwLayer(L.id, bbox, 3);
        for (const f of feats) {
          const pr = f.properties || {};
          const nm = pr.dgm_nm || pr.uname || pr.ucode_nm || pr.alias || pr.name || pr.sig_nam || L.name;
          for (const ring of AP.M3.ringsOf(f.geometry)) {
            const r = ring.map(([lo, la]) => P(lo, la));
            const inside = F.inside([0, 0], r);
            const z = { layer: L.id, kind: L.name, name: String(nm), ring: r, ll: ring, inside, dist: inside ? 0 : F.polyDist([0, 0], r) };
            if (L.zoning) { if (zoning.length < 400) zoning.push(z); } else out.push(z);
          }
        }
      } catch (e) { errs.push(`${L.name}: ${e.message}`); }
    }
    if (errs.length === PLAN_LAYERS.length) throw new Error(errs[0]);
    out.sort((a, b) => a.dist - b.dist);
    return { zones: out.slice(0, 60), zoning, errs };
  }

  /* 3D 모형에서 받은 대지 경계·주변 건물·표고 */
  async function from3D(p, ll, fetchDem = false) {
    let raw = null;
    try { raw = await AP.M3.load(p.id); } catch (e) { /* 없음 */ }
    // 3D 모형에서 지형을 아직 안 불러왔으면 공개 표고(키 불필요)를 직접 받아 둔다
    if (!(raw && raw.dem && raw.dem.pts)) {
      const k = ll.map((v) => v.toFixed(5)).join(',');
      if (S.demCache && S.demCache.k === k) raw = { ...(raw || {}), dem: S.demCache.dem };
      else if (fetchDem) {
        try { const dem = await AP.M3.fetchDEM(ll, 720); S.demCache = { k, dem }; raw = { ...(raw || {}), dem }; } catch (e) { S.err.dem = e.message; }
      }
    }
    const P = projector(ll);
    const res = { site: null, buildings: [], slope: null, dem: null };
    const B = AP.SiteGeo.boundary(p);
    if (B.ring) { res.site = B.ring.map(([lo, la]) => P(lo, la)); res.src = B.src; }
    if (raw && raw.vw) {
      const pc = (raw.vw.parcels || []).find((x) => x.site);
      if (pc && !res.site) res.site = pc.ring.map(([lo, la]) => P(lo, la));
      for (const b of raw.vw.buildings || []) {
        const r = b.ring.map(([lo, la]) => P(lo, la));
        const c = F.centroid(r);
        if (Math.hypot(...c) < 420) res.buildings.push({ ring: r, use: b.use, floors: b.floors });
      }
    }
    if (raw && raw.dem && raw.dem.pts) {
      // 레이어 다이어그램용 표고점(대지 중심 700m 안)
      const dp = raw.dem.pts, dem = [];
      for (let i = 0; i < dp.length; i += 3) { const [x, y] = P(dp[i], dp[i + 1]); if (Math.abs(x) < 700 && Math.abs(y) < 700) dem.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(dp[i + 2] * 100) / 100]); }
      res.dem = dem;
      // 대지 주변 80m 표고점으로 평면 맞추기 → 경사도·경사 방향
      const pts = raw.dem.pts, A = [];
      for (let i = 0; i < pts.length; i += 3) { const [x, y] = P(pts[i], pts[i + 1]); if (Math.hypot(x, y) < 80) A.push([x, y, pts[i + 2]]); }
      if (A.length >= 6) {
        let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0; const n = A.length;
        for (const [x, y, z] of A) { sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z; }
        const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], V = [sxz, syz, sz];
        const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
        const D = det(M);
        if (Math.abs(D) > 1e-9) {
          const col = (k) => M.map((r, i) => r.map((v, j) => (j === k ? V[i] : v)));
          const a = det(col(0)) / D, b = det(col(1)) / D;
          const zs = A.map((q) => q[2]);
          res.slope = { pct: Math.hypot(a, b) * 100, down: F.bearing([0, 0], [-a, -b]), min: Math.min(...zs), max: Math.max(...zs) };
        }
      }
    }
    return res;
  }

  /* ── 분석 ─────────────────────────────────────── */
  function nearestOn(p, pts) {
    let best = [pts[0], Infinity];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      const q = [a[0] + t * dx, a[1] + t * dy], d = F.dist(p, q);
      if (d < best[1]) best = [q, d];
    }
    return best;
  }
  const walkMin = (d) => Math.max(1, Math.round(d * 1.3 / 80));

  function siteGeom(p, d3) {
    const B = AP.SiteGeo.boundary(p), ll = S.data && S.data.ll;
    if (B.ring && ll) { const P = projector(ll); return { ring: B.ring.map(([lo, la]) => P(lo, la)), virtual: false }; }
    if (d3 && d3.site && d3.site.length > 2) return { ring: d3.site, virtual: false };
    const a = AP.num(p.site.siteArea);
    const w = a > 0 ? Math.sqrt(a) : 20;
    return { ring: [[-w / 2, -w / 2], [w / 2, -w / 2], [w / 2, w / 2], [-w / 2, w / 2]], virtual: true };
  }

  function analyze(p) {
    const D = S.data || {}, osm = D.osm, si = settings(p);
    const site = siteGeom(p, D.d3);
    const ring = site.ring, cen = F.centroid(ring);
    const A = { site, cen };
    if (osm) {
      const dOf = (q) => Math.max(0, F.inside(q, ring) ? 0 : F.polyDist(q, ring));
      A.stations = osm.stations.map((s) => ({ ...s, d: dOf(s.p) })).sort((a, b) => a.d - b.d);
      A.stops = osm.stops.map((s) => ({ ...s, d: dOf(s.p) })).sort((a, b) => a.d - b.d);
      A.st = A.stations[0] || null;
      A.stop = A.stops[0] || null;
      A.stops300 = A.stops.filter((s) => s.d <= 300).length;
      A.stops500 = A.stops.filter((s) => s.d <= 500).length;
      A.tod = !A.st ? '역세권 아님(1.5km 내 역 없음)' : A.st.d <= 250 ? '1차 역세권(250m 이내)' : A.st.d <= 500 ? '2차 역세권(500m 이내)' : A.st.d <= 1000 ? '역 영향권(1km 이내)' : '역세권 밖';
      // 접도 도로
      const fr = [];
      for (const r of osm.roads) {
        if (r.pts.length < 2) continue;
        let best = [null, Infinity], onRing = null;
        for (const v of ring) { const [q, dd] = nearestOn(v, r.pts); if (dd < best[1]) { best = [q, dd]; onRing = v; } }
        for (const q of r.pts) { const dd = F.polyDist(q, ring); if (dd < best[1]) { best = [q, dd]; onRing = null; } }
        r._d = best[1]; r._q = best[0];
        if (best[1] <= r.width / 2 + 8 && r.hw !== 'pedestrian') fr.push({ ...r, d: best[1], q: best[0], side: F.dir8(F.bearing(cen, best[0])), onRing });
      }
      // 같은 도로(이름·위계) 묶기
      const fm = new Map();
      for (const r of fr.sort((a, b) => ROAD[a.hw].rank - ROAD[b.hw].rank || a.d - b.d)) {
        const k = (r.name || r.hw) + '|' + r.side;
        if (!fm.has(k)) fm.set(k, r);
      }
      A.front = [...fm.values()];
      A.majors = osm.roads.filter((r) => ROAD[r.hw].rank <= 4).sort((a, b) => a._d - b._d);
      A.nearMajor = A.majors[0] || null;
      // 차량 출입: 접도 도로 중 교통량이 적고 폭이 확보되는 도로
      const cand = A.front.filter((r) => ROAD[r.hw].rank >= 5 && r.width >= 4).sort((a, b) => ROAD[b.hw].rank - ROAD[a.hw].rank || b.width - a.width);
      const veh = cand.find((r) => ROAD[r.hw].rank <= 7) || cand[0] || A.front[A.front.length - 1] || null;
      if (veh) {
        const [rp] = nearestOn(veh.q, ring.concat([ring[0]]));
        A.veh = { road: veh, from: veh.q, to: rp, major: ROAD[veh.hw].rank <= 4 };
      }
      // 보행 주출입: 가장 가까운 역(없으면 정류장) 방향
      const tgt = (A.st && A.st.d < 800 ? A.st : A.stop) || null;
      if (tgt) {
        const [rp] = nearestOn(tgt.p, ring.concat([ring[0]]));
        A.ped = { to: rp, target: tgt, side: F.dir8(F.bearing(cen, rp)) };
      }
      A.noise = A.front.filter((r) => ROAD[r.hw].rank <= 4).map((r) => r.side);
      // 주변 시설
      A.pois = osm.pois.map((x) => ({ ...x, d: Math.hypot(x.p[0] - cen[0], x.p[1] - cen[1]) }));
      A.poi400 = A.pois.filter((x) => x.d <= 400);
      A.poiCat = POI_CAT.map((c) => ({ ...c, n: A.poi400.filter((x) => x.cat === c.id).length }));
      // 보행 활력 지수(추정) — 역 거리, 정류장 수, 400m 내 생활 시설, 간선 접도
      const sTr = !A.st ? 0 : A.st.d <= 250 ? 30 : A.st.d <= 500 ? 24 : A.st.d <= 1000 ? 12 : 0;
      const sBus = Math.min(15, A.stops500 * 2.5);
      const sPoi = Math.min(35, Math.sqrt(A.poi400.length) * 4.5);
      const ped = osm.roads.filter((r) => r._d < 300 && (r.hw === 'pedestrian' || r.hw === 'living_street' || r.hw === 'residential')).length;
      const sNet = Math.min(10, ped * 0.8);
      const sFront = A.front.some((r) => ROAD[r.hw].rank >= 3 && ROAD[r.hw].rank <= 5) ? 10 : A.front.length ? 5 : 0;
      const score = Math.round(sTr + sBus + sPoi + sNet + sFront);
      A.walk = { score, parts: [['역 접근', sTr, 30], ['버스 정류장', sBus, 15], ['생활 시설 밀도', sPoi, 35], ['보행 가로망', sNet, 10], ['가로 접면', sFront, 10]],
        grade: score >= 80 ? '매우 높음' : score >= 60 ? '높음' : score >= 40 ? '보통' : score >= 20 ? '낮음' : '매우 낮음' };
    }
    const cl = D.clim;
    if (cl) { A.windW = prevailing(cl.rose.winter); A.windS = prevailing(cl.rose.summer); A.windA = prevailing(cl.rose.all); }
    A.zones = D.plans ? D.plans.zones : [];
    A.inZones = A.zones.filter((z) => z.inside);
    A.devs = si.devs;
    A.slope = D.d3 && D.d3.slope;
    return A;
  }

  /* SWOT 자동 제안 */
  function suggest(p, A) {
    const L = { S: [], W: [], O: [], T: [] };
    if (A.st) {
      const t = `${A.st.kind} ${A.st.name}${/역$/.test(A.st.name) ? '' : '역'} ${fmt(A.st.d, 0)}m(도보 약 ${walkMin(A.st.d)}분) — ${A.tod}`;
      (A.st.d <= 500 ? L.S : A.st.d > 1000 ? L.W : L.S).push(t);
    } else if (S.data && S.data.osm) L.W.push('1.5km 안에 철도·지하철역 없음 — 버스 의존');
    if (A.stops500 != null) (A.stops500 >= 3 ? L.S : A.stops500 === 0 ? L.W : L.S).push(`500m 안 버스 정류장 ${A.stops500}곳`);
    if (A.front && A.front.length) {
      const maj = A.front.filter((r) => ROAD[r.hw].rank <= 4);
      if (maj.length) { L.S.push(`${maj[0].name || ROAD[maj[0].hw].name} 접면 — 가시성·접근성 양호`); L.W.push(`${A.noise.join('·')}측 간선도로 소음·매연 — 저층 완충, 창호·배치 고려`); }
      if (A.front.length >= 2) L.S.push(`${A.front.length}면 접도(${A.front.map((r) => r.side).join('·')}) — 차량·보행 동선 분리 가능`);
      if (A.veh && A.veh.major) L.T.push('차량 출입이 간선도로에 면함 — 가감속 차로·교통영향평가 협의 가능성');
    } else if (S.data && S.data.osm) L.W.push('지도상 접도 도로가 확인되지 않음 — 현황 측량·도로 확인 필요');
    if (A.walk) (A.walk.score >= 60 ? L.S : A.walk.score < 30 ? L.W : L.O).push(`보행 활력 지수(추정) ${A.walk.score} — ${A.walk.grade}`);
    if (A.poiCat) { const f = A.poiCat.find((c) => c.id === 'food'), r = A.poiCat.find((c) => c.id === 'retail'); if (f && r && f.n + r.n >= 30) L.O.push(`400m 안 음식·상점 ${f.n + r.n}곳 — 저층 근린생활시설 수요`); }
    for (const z of A.inZones) L.O.push(`${z.kind}(${z.name}) 안 — 결정도서의 용도·높이·건축선 확인`);
    for (const z of A.zones.filter((x) => !x.inside && x.dist < 300).slice(0, 3)) L.O.push(`${fmt(z.dist, 0)}m 거리 ${z.kind}(${z.name})`);
    for (const d of A.devs) if (d.name) (/(공사|정비|재개발|재건축)/.test(d.kind + d.name) ? L.T : L.O).push(`${d.kind || '개발계획'}: ${d.name}${d.status ? ` (${d.status})` : ''}`);
    if (A.windW) L.W.push(`겨울 주풍 ${A.windW.name}풍 — 주출입구·외부공간 바람막이`);
    if (A.windS) L.O.push(`여름 주풍 ${A.windS.name}풍 — 통풍 축 활용`);
    if (A.slope) (A.slope.pct >= 10 ? L.W : A.slope.pct >= 3 ? L.O : L.S).push(`평균 경사 ${fmt(A.slope.pct, 1)}%(${F.dir8(A.slope.down)}쪽으로 낮아짐)${A.slope.pct >= 3 ? ' — 지형 레벨차 활용(주차·근생 출입 분리)' : ''}`);
    const r = AP.Review.run(p);
    if (r.height && r.height.applies) L.T.push('정북 일조 사선 적용 — 북측 매스 후퇴');
    return L;
  }

  /* ── 화면 ─────────────────────────────────────── */
  const stat = (k, v, sub) => `<div class="stat"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const links = (arr) => arr.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)} ↗</a>`).join('');

  function statsHtml(p) {
    const ll = siteLL(p), D = S.data || {};
    if (!ll) return '';
    const A = analyze(p), osm = D.osm;
    if (!osm && !D.clim && !A.slope) return '';
    return `<div class="ck-summary si-stats">
        ${osm ? stat('가장 가까운 역', A.st ? `${esc(A.st.name)}` : '없음', A.st ? `${fmt(A.st.d, 0)}m · 도보 ${walkMin(A.st.d)}분 · ${esc(A.tod)}` : '1.5km 내') : ''}
        ${osm ? stat('버스 정류장', `${A.stops500}곳`, `500m 내 · 300m 내 ${A.stops300}곳${A.stop ? ` · 최근접 ${fmt(A.stop.d, 0)}m` : ''}`) : ''}
        ${osm ? stat('접도 도로', A.front.length ? `${A.front.length}면` : '확인 안 됨', A.front.map((r) => `${r.side} ${ROAD[r.hw].name} ${fmt(r.width, 0)}m`).join(' · ')) : ''}
        ${osm ? stat('차량 통행(추정)', A.front.length ? ROAD[A.front[0].hw].grade : '-', A.front.length ? `${esc(A.front[0].name || ROAD[A.front[0].hw].name)} · ${ROAD[A.front[0].hw].aadt}/일` : '') : ''}
        ${osm ? stat('보행 활력 지수', `${A.walk.score}<small>/100</small>`, `${A.walk.grade} · 유동인구 대용 추정치`) : ''}
        ${stat('도시계획 구역', A.inZones.length ? `${A.inZones.length}건 포함` : D.plans ? '포함 없음' : '-', A.inZones.map((z) => esc(z.kind)).join(', ') || (D.plans ? `800m 내 ${A.zones.length}건` : '브이월드 키 필요'))}
        ${D.clim ? stat('주풍향', `${A.windW ? A.windW.name : '-'} / ${A.windS ? A.windS.name : '-'}`, '겨울 / 여름') : ''}
        ${A.slope ? stat('대지 경사', `${fmt(A.slope.pct, 1)}%`, `${F.dir8(A.slope.down)}쪽으로 낮아짐 · 표고 ${fmt(A.slope.min, 0)}~${fmt(A.slope.max, 0)}m`) : ''}
      </div>`;
  }

  /* 교통 · 상권 · 계획 · SWOT */
  function html(p) {
    const si = settings(p), ll = siteLL(p), D = S.data || {};
    if (!ll) return '<p class="muted">대지 위치가 없습니다. <b>01 대지 · 관련 법규</b>에서 주소를 검색해 선택하면 주변 교통·도로·시설·도시계획 정보를 불러옵니다.</p>';
    const A = analyze(p), osm = D.osm, sug = suggest(p, A);
    const tr = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    const rowIn = (list, r, k, ph = '', type = 'text', cls = '') => `<input class="${cls}" type="${type}" data-sil="${list}" data-id="${r.id}" data-k="${k}" value="${esc(r[k] ?? '')}" placeholder="${esc(ph)}">`;
    const selIn = (list, r, k, arr) => `<select data-sil="${list}" data-id="${r.id}" data-k="${k}"><option value=""></option>${arr.map((x) => `<option ${r[k] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    return `
    ${osm ? `<div class="grid2 si-grid">
    <section class="card">
      <h3>대중교통</h3>
      <table class="tbl"><thead><tr><th>구분</th><th>이름</th><th class="num">거리</th><th class="num">도보</th></tr></thead><tbody>
        ${[...A.stations.slice(0, 5).map((s) => ({ ...s, k: s.kind })), ...A.stops.slice(0, 8).map((s) => ({ ...s, k: '버스' }))].map((s) => tr([esc(s.k), `${esc(s.name)}${s.line ? ` <span class="muted small">${esc(s.line)}</span>` : ''}${s.ref ? ` <span class="muted small">#${esc(s.ref)}</span>` : ''}`, `<span class="num">${fmt(s.d, 0)}m</span>`, `<span class="num">${walkMin(s.d)}분</span>`])).join('') || '<tr><td colspan="4" class="muted">주변에 대중교통 자료가 없습니다.</td></tr>'}
      </tbody></table>
      <p class="small muted">거리는 대지 경계에서 직선거리, 도보 시간은 ×1.3 우회율·분당 80m. 노선·배차는 각 운영기관에서 확인하세요.</p>
    </section>

    <section class="card">
      <h3>도로 · 차량 통행</h3>
      <table class="tbl"><thead><tr><th>위치</th><th>도로</th><th>위계</th><th class="num">폭(추정)</th><th>추정 교통량</th></tr></thead><tbody>
        ${[...A.front.map((r) => ({ ...r, where: `접도 ${r.side}` })), ...A.majors.filter((r) => !A.front.some((f) => f.name === r.name && f.hw === r.hw)).slice(0, 3).map((r) => ({ ...r, where: `${fmt(r._d, 0)}m` }))]
          .map((r) => tr([esc(r.where), esc(r.name || '-'), esc(ROAD[r.hw].name), `<span class="num">${fmt(r.width, 0)}m${r.lanes ? ` · ${r.lanes}차로` : ''}</span>`, `<b>${ROAD[r.hw].grade}</b> <span class="muted small">${ROAD[r.hw].aadt}/일</span>`])).join('') || '<tr><td colspan="5" class="muted">도로 자료가 없습니다.</td></tr>'}
      </tbody></table>
      ${A.veh ? `<p class="small"><b>차량 출입 권장:</b> ${esc(A.veh.road.side)}측 ${esc(A.veh.road.name || ROAD[A.veh.road.hw].name)}${A.veh.major ? ' — 간선도로라 가감속 차로·교차로 이격 협의 필요' : ' — 교통량이 적은 도로로 진출입해 간선 흐름 방해를 줄임'}. ${A.ped ? `<b>보행 주출입:</b> ${esc(A.ped.side)}측(${esc(A.ped.target.name)} 방향).` : ''}</p>` : ''}
      <h4>실측 · 공식 교통량</h4>
      <table class="tbl si-edit"><thead><tr><th>도로·지점</th><th>일 교통량(대)</th><th>첨두시(대/시)</th><th>조사일</th><th>출처</th><th></th></tr></thead><tbody>
        ${si.traffic.map((r) => `<tr><td>${rowIn('traffic', r, 'road', '예: ○○대로 ○○교차로')}</td><td>${rowIn('traffic', r, 'aadt', '', 'number', 'n')}</td><td>${rowIn('traffic', r, 'peak', '', 'number', 'n')}</td><td>${rowIn('traffic', r, 'date', '', 'date')}</td><td>${rowIn('traffic', r, 'src', 'TOPIS·현장 조사')}</td><td><button class="x" data-si="del" data-list="traffic" data-id="${r.id}">×</button></td></tr>`).join('')}
      </tbody></table>
      <div class="row gap wrap"><button data-si="add" data-list="traffic">＋ 교통량 입력</button><span class="si-links">${links(LINKS.traffic)}</span></div>
    </section>

    <section class="card">
      <h3>유동인구 · 상권</h3>
      <div class="si-walk">
        <div class="si-score"><b>${A.walk.score}</b><span>/100 · ${A.walk.grade}</span></div>
        <div class="si-bars">${A.walk.parts.map(([n, v, m]) => `<div><span>${n}</span><i><em style="width:${v / m * 100}%"></em></i><b>${fmt(v, 0)}/${m}</b></div>`).join('')}</div>
      </div>
      <p class="small muted">보행 활력 지수는 역·정류장 접근성과 400m 안 생활 시설 밀도로 만든 <b>추정 지표</b>입니다. 실제 유동인구는 아래 공식 자료로 확인해 입력하세요.</p>
      <div class="si-cats">${A.poiCat.filter((c) => c.n).map((c) => `<span><b>${c.n}</b> ${c.name}</span>`).join('') || '<span class="muted">400m 안 시설 자료 없음</span>'}</div>
      <h4>실측 · 공식 유동인구</h4>
      <table class="tbl si-edit"><thead><tr><th>지점</th><th>인원</th><th>단위</th><th>시간대</th><th>출처</th><th></th></tr></thead><tbody>
        ${si.pop.map((r) => `<tr><td>${rowIn('pop', r, 'place', '예: 대지 전면 보도')}</td><td>${rowIn('pop', r, 'count', '', 'number', 'n')}</td><td>${selIn('pop', r, 'unit', ['명/시간', '명/일', '명(생활인구)'])}</td><td>${rowIn('pop', r, 'time', '예: 평일 18~19시')}</td><td>${rowIn('pop', r, 'src', '생활인구·현장 계수')}</td><td><button class="x" data-si="del" data-list="pop" data-id="${r.id}">×</button></td></tr>`).join('')}
      </tbody></table>
      <div class="row gap wrap"><button data-si="add" data-list="pop">＋ 유동인구 입력</button><span class="si-links">${links(LINKS.pop)}</span></div>
    </section>` : '<div class="grid2 si-grid">'}

    <section class="card">
      <h3>개발계획 · 지구단위계획</h3>
      ${D.plans ? (A.zones.length ? `<table class="tbl"><thead><tr><th>구분</th><th>이름</th><th>관계</th></tr></thead><tbody>
        ${A.zones.slice(0, 12).map((z) => tr([esc(z.kind), esc(z.name), z.inside ? '<b class="badge req">대지 포함</b>' : `${fmt(z.dist, 0)}m`])).join('')}</tbody></table>` : '<p class="muted small">800m 안에서 조회된 도시계획 구역이 없습니다.</p>')
        + (D.plans.errs && D.plans.errs.length ? `<p class="small muted">일부 레이어 조회 실패: ${esc(D.plans.errs.join(' / '))}</p>` : '')
        : `<p class="muted small">${S.err.plans ? esc(S.err.plans) : '브이월드 인증키가 있으면 지구단위계획구역 등 도시계획 구역을 함께 조회합니다.'}</p>`}
      <p class="small muted">브이월드 도시계획 레이어 조회는 참고용입니다(레이어 구성이 바뀔 수 있음). 결정 내용은 토지이음 고시문·결정도서로 확인하세요.</p>
      <h4>주변 개발계획 (직접 정리)</h4>
      <table class="tbl si-edit"><thead><tr><th>사업·계획명</th><th>유형</th><th>단계</th><th>방향</th><th>거리(m)</th><th>메모·영향</th><th></th></tr></thead><tbody>
        ${si.devs.map((r) => `<tr><td>${rowIn('devs', r, 'name', '예: ○○역세권 지구단위계획')}</td><td>${selIn('devs', r, 'kind', DEV_KIND)}</td><td>${selIn('devs', r, 'status', DEV_STATUS)}</td><td>${selIn('devs', r, 'dir', ['북', '북동', '동', '남동', '남', '남서', '서', '북서'])}</td><td>${rowIn('devs', r, 'dist', '', 'number', 'n')}</td><td>${rowIn('devs', r, 'note', '용도·높이 계획, 완공 시기 등')}</td><td><button class="x" data-si="del" data-list="devs" data-id="${r.id}">×</button></td></tr>`).join('')}
      </tbody></table>
      <div class="row gap wrap"><button data-si="add" data-list="devs">＋ 개발계획 추가</button><span class="si-links">${links(LINKS.plan)}${p.site.pnu ? `<a href="https://www.eum.go.kr/web/ar/lu/luLandDet.jsp?isNoScr=script&mode=search&pnu=${esc(p.site.pnu)}" target="_blank" rel="noopener">이 필지 토지이용계획 ↗</a>` : ''}</span></div>
      <p class="small muted">방향·거리를 넣으면 토지이용 다이어그램에 표시됩니다.</p>
    </section>

    <section class="card">
      <h3>SWOT 정리</h3>
      <div class="si-swot">
        ${[['S', '강점'], ['W', '약점'], ['O', '기회'], ['T', '위협']].map(([k, n]) => `<label class="si-sw si-${k}"><span><b>${k}</b> ${n}</span><textarea data-sif="swot.${k}" rows="6" placeholder="${esc(sug[k].slice(0, 2).join('\n'))}">${esc(si.swot[k])}</textarea></label>`).join('')}
      </div>
      <div class="row gap"><button data-si="swot-fill">분석 결과로 채우기</button><span class="small muted">빈 칸에는 분석 결과에서 뽑은 문장을 넣고, 이미 쓴 내용은 그대로 둡니다. 보드 인쇄에 들어갑니다.</span></div>
    </section>
    </div>`;
  }

  /* ── 불러오기 ───────────────────────────────── */
  async function loadAll(p) {
    const ll = siteLL(p);
    if (!ll) return;
    const D = S.data = Object.assign(S.data && !moved(S.data.ll, ll) ? S.data : {}, { ll, at: new Date().toISOString() });
    S.err = {};
    const job = async (id, fn, apply) => {
      S.busy[id] = true; draw();
      try { apply(await fn()); D[id + 'At'] = new Date().toISOString(); } catch (e) { S.err[id] = e.message; }
      S.busy[id] = false; draw();
    };
    D.d3 = await from3D(p, ll, true);
    // 대지 분석 다이어그램이 받아 둔 원자료(같은 위치)가 있으면 그대로 쓴다 — 같은 OSM을 두 번 받지 않음
    let shared = null;
    try { shared = AP.SAData ? await AP.SAData.loadRaw(p) : null; } catch (e) { shared = null; }
    if (shared && shared.ll && moved(shared.ll, ll)) shared = null;
    await Promise.all([
      job('osm', async () => (shared && shared.osm && shared.osm.els ? parseOSM(shared.osm.els, ll) : fetchOSM(ll)), (v) => { D.osm = v; }),
      job('clim', async () => (shared && shared.clim ? shared.clim : fetchClimate(ll)), (v) => { D.clim = v; }),
      job('plans', () => fetchPlans(ll), (v) => { D.plans = v; }),
    ]);
    try { await AP.M3.store(key(p), D); } catch (e) { /* 보관 실패는 무시 */ }
    draw();

  }

  /* ── 마운트 · 이벤트 ─────────────────────────── */
  function draw() {
    if (!S.el || !S.el.isConnected) return;
    const p = S.ctx.current();
    const y = window.scrollY;
    S.el.innerHTML = html(p);
    if (S.statsEl) S.statsEl.innerHTML = statsHtml(p);
    window.scrollTo(0, y);
    if (S.ctx.onState) S.ctx.onState();
  }

  /* el: 표 칸, opt.statsEl: 핵심 지표 칸(페이지 맨 위) */
  async function mount(el, p, ctx, opt = {}) {
    S.el = el; S.ctx = ctx; S.statsEl = opt.statsEl || null;
    settings(p);
    if (S.pid !== p.id) {
      S.pid = p.id; S.data = null; S.err = {}; S.busy = {};
      S.opening = (async () => {
        let d = null;
        try { d = await AP.M3.load(key(p)) || null; } catch (e) { d = null; }
        const ll = siteLL(p);
        if (ll) {
          d = d || { ll };
          try { d.d3 = await from3D(p, ll); } catch (e) { /* 없음 */ }
        }
        if (S.pid === p.id) S.data = d;
        // 표고가 없으면 뒤에서 받아 와 다시 그린다
        if (ll && d && d.d3 && !d.d3.dem) from3D(p, ll, true).then((r) => { if (S.pid === p.id && S.data === d && r.dem) { d.d3 = r; draw(); } }).catch(() => {});
      })();
    }
    if (!S.data) {
      el.innerHTML = '<p class="muted">교통·상권 자료를 여는 중…</p>';
      await S.opening;
    }
    if (S.el !== el || !el.isConnected) return;
    draw();
    if (!el.dataset.bound) { el.dataset.bound = '1'; el.addEventListener('click', onClick); el.addEventListener('change', onChange); }
  }

  function onChange(e) {
    const t = e.target, p = S.ctx.current(), si = settings(p);
    if (t.dataset.sif) {
      const ks = t.dataset.sif.split('.');
      let o = si; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
      o[ks[ks.length - 1]] = t.type === 'checkbox' ? t.checked : t.value;
      S.ctx.save(p);
      return;
    }
    if (t.dataset.sil) {
      const r = si[t.dataset.sil].find((x) => x.id === t.dataset.id);
      if (r) { r[t.dataset.k] = t.value; S.ctx.save(p); }
    }
  }

  async function onClick(e) {
    const b = e.target.closest('[data-si]');
    if (!b) return;
    const p = S.ctx.current(), si = settings(p), act = b.dataset.si;
    if (act === 'add') { si[b.dataset.list].push({ id: uid() }); S.ctx.save(p); return draw(); }
    if (act === 'del') { si[b.dataset.list] = si[b.dataset.list].filter((x) => x.id !== b.dataset.id); S.ctx.save(p); return draw(); }
    if (act === 'swot-fill') {
      const sug = suggest(p, analyze(p));
      for (const k of ['S', 'W', 'O', 'T']) {
        const have = (si.swot[k] || '').split(/\n+/).filter(Boolean);
        si.swot[k] = [...have, ...sug[k].filter((x) => !have.includes(x))].join('\n');
      }
      S.ctx.save(p); return draw();
    }
  }

  function unmount() { S.el = null; }

  const status = () => ({ busy: S.busy, err: S.err, plans: S.data && S.data.plans, at: S.data && S.data.plansAt });
  return { mount, unmount, loadAll, statsHtml, status, analyze, parseOSM, climateOf, suggest, ROAD, overpass, fetchClimate, prevailing, _S: S };
})();
