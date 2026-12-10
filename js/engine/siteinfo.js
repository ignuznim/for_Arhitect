/* 대지 분석 · 교통 (계획설계)
 *  - 대중교통(역·정류장), 도로 위계와 추정 교통량, 보행 활력(유동인구 대용 지표), 주변 시설
 *  - 기후(바람장미·기온·강수), 태양 궤적
 *  - 지구단위계획 등 도시계획 구역(브이월드) + 직접 입력한 주변 개발계획
 *  - 다이어그램 5종(SVG·PNG) + A3 대지 분석 보드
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
  const DG = [
    { id: 'layers', name: '레이어 매핑' },
    { id: 'terrain', name: '지형 매핑' },
    { id: 'circles', name: '원형 분석 6종' },
    { id: 'access', name: '교통 접근성' },
    { id: 'roads', name: '도로 위계 · 동선' },
    { id: 'land', name: '토지이용 · 개발계획' },
    { id: 'sun', name: '태양 궤적' },
    { id: 'wind', name: '바람 · 기후' },
  ];

  /* ── 상태 ─────────────────────────────────────── */
  function settings(p) {
    p.si = p.si || {};
    const s = p.si;
    s.traffic = s.traffic || []; s.pop = s.pop || []; s.devs = s.devs || [];
    s.swot = s.swot || { S: '', W: '', O: '', T: '' };
    s.dg = s.dg || 'layers';
    s.labels = s.labels !== false;
    s.layerOn = Object.assign({ hydro: true, green: true, move: true, plan: true, arch: true }, s.layerOn || {});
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
    const out = [], errs = [];
    for (const L of PLAN_LAYERS) {
      try {
        const feats = await AP.M3.vwLayer(L.id, bbox, 3);
        for (const f of feats) {
          const pr = f.properties || {};
          const nm = pr.dgm_nm || pr.uname || pr.ucode_nm || pr.alias || pr.name || pr.sig_nam || L.name;
          for (const ring of AP.M3.ringsOf(f.geometry)) {
            const r = ring.map(([lo, la]) => P(lo, la));
            const inside = F.inside([0, 0], r);
            out.push({ layer: L.id, kind: L.name, name: String(nm), ring: r, inside, dist: inside ? 0 : F.polyDist([0, 0], r) });
          }
        }
      } catch (e) { errs.push(`${L.name}: ${e.message}`); }
    }
    if (errs.length === PLAN_LAYERS.length) throw new Error(errs[0]);
    out.sort((a, b) => a.dist - b.dist);
    return { zones: out.slice(0, 60), errs };
  }

  /* 3D 탭에서 받은 대지 경계·주변 건물·표고 */
  async function from3D(p, ll, fetchDem = false) {
    let raw = null;
    try { raw = await AP.M3.load(p.id); } catch (e) { /* 없음 */ }
    // 3D 탭에서 지형을 아직 안 불러왔으면 공개 표고(키 불필요)를 직접 받아 둔다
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

  /* ── 다이어그램 ──────────────────────────────── */
  const RED = '#c0392b', INK = '#23272d';
  function frame(H, body, opt = {}) {
    const u = H / 400;
    const legend = (opt.legend || []).map(([kind, color, label], i) => {
      const y = H - 18 * u - i * 17 * u, x = -H + 14 * u;
      const sw = kind === 'line' ? `<line x1="${x}" y1="${y}" x2="${x + 18 * u}" y2="${y}" stroke="${color}" stroke-width="${3.4 * u}"/>`
        : kind === 'dash' ? `<line x1="${x}" y1="${y}" x2="${x + 18 * u}" y2="${y}" stroke="${color}" stroke-width="${2 * u}" stroke-dasharray="${4 * u} ${3 * u}"/>`
          : kind === 'dot' ? `<circle cx="${x + 9 * u}" cy="${y}" r="${4 * u}" fill="${color}" stroke="#fff" stroke-width="${u}"/>`
            : `<rect x="${x}" y="${y - 5 * u}" width="${18 * u}" height="${10 * u}" fill="${color}" stroke="#888" stroke-width="${0.5 * u}"/>`;
      return `${sw}<text x="${x + 24 * u}" y="${y + 4 * u}" font-size="${11 * u}" fill="${INK}">${esc(label)}</text>`;
    }).join('');
    const lh = (opt.legend || []).length;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-H} ${-H} ${2 * H} ${2 * H}" font-family="Pretendard, 'Noto Sans KR', sans-serif" class="si-svg">
      ${F.defs('si')}<rect x="${-H}" y="${-H}" width="${2 * H}" height="${2 * H}" fill="#fbfbfa"/>
      ${body}
      ${lh ? `<rect x="${-H + 6 * u}" y="${H - 30 * u - (lh - 1) * 17 * u}" width="${150 * u}" height="${(lh - 1) * 17 * u + 26 * u}" fill="#fff" opacity=".88" stroke="#d0d3d6" stroke-width="${0.6 * u}"/>${legend}` : ''}
      ${opt.title ? `<text x="${-H + 12 * u}" y="${-H + 24 * u}" font-size="${16 * u}" font-weight="700" fill="${INK}">${esc(opt.title)}</text>` : ''}
      ${opt.sub ? `<text x="${-H + 12 * u}" y="${-H + 41 * u}" font-size="${10.5 * u}" fill="#5b6168">${esc(opt.sub)}</text>` : ''}
      ${opt.geo !== false ? F.north(H - 30 * u, -H + 34 * u, 26 * u) + F.scaleBar(H - 20 * u - F.niceLen(H * 0.6), H - 22 * u, H * 0.6, 1, 9 * u) : ''}
    </svg>`;
  }
  const P = F.path;
  const lbl = (x, y, t, u, o = {}) => `<text x="${x.toFixed(1)}" y="${(-y).toFixed(1)}" font-size="${(o.fs || 10) * u}" ${o.anchor ? `text-anchor="${o.anchor}"` : ''} ${o.bold ? 'font-weight="700"' : ''} fill="${o.color || INK}" paint-order="stroke" stroke="#fff" stroke-width="${2.6 * u}" stroke-linejoin="round">${esc(t)}</text>`;
  const siteShape = (A, u) => `<path d="${P(A.site.ring)}" fill="${RED}" fill-opacity=".18" stroke="${RED}" stroke-width="${2.2 * u}" ${A.site.virtual ? `stroke-dasharray="${5 * u} ${3 * u}"` : ''}/>`;
  const roadsThin = (osm, u, keepTo) => osm.roads.filter((r) => !keepTo || r._d < keepTo).map((r) => `<path d="${P(r.pts, false)}" fill="none" stroke="#c6c9cd" stroke-width="${Math.max(0.6 * u, Math.min(r.width, 30) * (ROAD[r.hw].rank <= 4 ? 0.9 : 0.6))}" stroke-linecap="round"/>`).join('');
  const arrow = (a, b, color, u, dash) => `<line x1="${a[0].toFixed(1)}" y1="${(-a[1]).toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${(-b[1]).toFixed(1)}" stroke="${color}" stroke-width="${3 * u}" marker-end="url(#si-ar)" ${dash ? `stroke-dasharray="${5 * u} ${3 * u}"` : ''}/>`;
  const extend = (a, b, k) => [b[0] + (b[0] - a[0]) / (F.dist(a, b) || 1) * k, b[1] + (b[1] - a[1]) / (F.dist(a, b) || 1) * k];

  function dgAccess(p, A, labels) {
    const osm = S.data.osm, H = 1150, u = H / 400;
    let b = '';
    for (const [r, t] of [[1000, '1km · 도보 16분'], [500, '500m · 도보 8분'], [250, '250m · 도보 4분']])
      b += `<circle cx="${A.cen[0]}" cy="${-A.cen[1]}" r="${r}" fill="${r === 250 ? '#c0392b0d' : 'none'}" stroke="#8a9097" stroke-width="${0.9 * u}" stroke-dasharray="${6 * u} ${4 * u}"/>` + lbl(A.cen[0] + r * 0.71, A.cen[1] + r * 0.71 + 6 * u, t, u, { fs: 9.5, color: '#5b6168' });
    b += roadsThin(osm, u);
    b += osm.parks.map((k) => `<path d="${P(k.ring)}" fill="#d7e8cc" stroke="none"/>`).join('');
    b += siteShape(A, u);
    if (A.st) b += `<line x1="${A.cen[0]}" y1="${-A.cen[1]}" x2="${A.st.p[0]}" y2="${-A.st.p[1]}" stroke="${RED}" stroke-width="${1.6 * u}" stroke-dasharray="${3 * u} ${3 * u}"/>`
      + lbl((A.cen[0] + A.st.p[0]) / 2, (A.cen[1] + A.st.p[1]) / 2, `${fmt(A.st.d, 0)}m · 약 ${walkMin(A.st.d)}분`, u, { fs: 10, bold: true, color: RED });
    b += A.stops.filter((s) => s.d < 1100).map((s, i) => `<circle cx="${s.p[0]}" cy="${-s.p[1]}" r="${5 * u}" fill="#1f4e79" stroke="#fff" stroke-width="${1.2 * u}"/>` + (labels && i < 6 ? lbl(s.p[0] + 7 * u, s.p[1] - 3 * u, s.name, u, { fs: 8.5, color: '#1f4e79' }) : '')).join('');
    b += (osm.entrances || []).map((e) => `<rect x="${e.p[0] - 2.5 * u}" y="${-e.p[1] - 2.5 * u}" width="${5 * u}" height="${5 * u}" fill="#fff" stroke="${INK}" stroke-width="${u}"/>`).join('');
    b += A.stations.filter((s) => s.d < 1500).map((s) => `<rect x="${s.p[0] - 8 * u}" y="${-s.p[1] - 8 * u}" width="${16 * u}" height="${16 * u}" fill="${INK}"/><text x="${s.p[0]}" y="${-s.p[1] + 4 * u}" font-size="${10 * u}" text-anchor="middle" fill="#fff" font-weight="700">${s.kind === '철도' ? 'R' : 'M'}</text>` + lbl(s.p[0] + 12 * u, s.p[1] + 2 * u, `${s.name}${/역$/.test(s.name) ? '' : '역'}${s.line ? ` (${s.line})` : ''}`, u, { fs: 11, bold: true })).join('');
    return frame(H, b, { title: '교통 접근성', sub: `가장 가까운 역 ${A.st ? `${A.st.name} ${fmt(A.st.d, 0)}m` : '없음'} · 500m 내 버스 정류장 ${A.stops500}곳 · 도보 시간은 직선거리×1.3, 분당 80m`,
      legend: [['rect', '#f3d7d3', '대상지'], ['dot', '#1f4e79', '버스 정류장'], ['rect', INK, '철도·지하철역'], ['dash', '#8a9097', '도보권(250·500·1000m)']] });
  }

  function dgRoads(p, A, labels) {
    const osm = S.data.osm, H = 320, u = H / 400;
    let b = '';
    b += (S.data.d3 ? S.data.d3.buildings : []).map((x) => `<path d="${P(x.ring)}" fill="#e7e8ea" stroke="#d2d4d7" stroke-width="${0.4 * u}"/>`).join('');
    const rs = osm.roads.filter((r) => r._d < 420).sort((a, b2) => ROAD[b2.hw].rank - ROAD[a.hw].rank);
    b += rs.map((r) => `<path d="${P(r.pts, false)}" fill="none" stroke="${ROAD[r.hw].color}" stroke-opacity="${r.hw === 'pedestrian' ? 0.5 : 0.85}" stroke-width="${Math.min(r.width, 40)}" stroke-linecap="butt" stroke-linejoin="round"/>`).join('');
    b += rs.filter((r) => r.oneway).map((r) => { const i = Math.floor(r.pts.length / 2); const a = r.pts[Math.max(0, i - 1)], c = r.pts[Math.min(r.pts.length - 1, i)]; return a !== c ? `<line x1="${a[0]}" y1="${-a[1]}" x2="${c[0]}" y2="${-c[1]}" stroke="#fff" stroke-width="${1.4 * u}" marker-end="url(#si-ar)"/>` : ''; }).join('');
    b += siteShape(A, u);
    // 소음 노출 면
    for (const r of A.front.filter((x) => ROAD[x.hw].rank <= 4)) {
      const m = [(r.q[0] + A.cen[0]) / 2, (r.q[1] + A.cen[1]) / 2];
      b += `<circle cx="${m[0]}" cy="${-m[1]}" r="${Math.max(12, r.width) * 0.9}" fill="url(#si-hatch2)" stroke="${RED}" stroke-width="${0.8 * u}" stroke-dasharray="${2 * u} ${2 * u}"/>` + lbl(m[0], m[1] - 3, '소음·매연', u, { fs: 9, color: RED, anchor: 'middle' });
    }
    if (A.veh) b += arrow(extend(A.veh.to, A.veh.from, 10), extend(A.veh.from, A.veh.to, 6), INK, u) + lbl(A.veh.from[0], A.veh.from[1] + 10, '차량 출입(권장)', u, { fs: 10, bold: true, anchor: 'middle' });
    if (A.ped) { const from = extend(A.ped.target.p, A.ped.to, -34); b += arrow(from, extend(from, A.ped.to, 4), RED, u, true) + lbl(from[0], from[1] + 7, `보행 주출입 (${A.ped.target.name} 방향)`, u, { fs: 9.5, bold: true, color: RED, anchor: 'middle' }); }
    if (labels) {
      const done = new Set();
      for (const r of rs.filter((x) => x._d < 260 && ROAD[x.hw].rank <= 7 && x.pts.length > 1)) {
        const k = r.name || r.hw; if (done.has(k)) continue; done.add(k);
        const q = r._q || r.pts[0];
        b += lbl(q[0], q[1] + r.width / 2 + 4, `${r.name ? r.name + ' · ' : ''}${ROAD[r.hw].name} 약 ${fmt(r.width, 0)}m`, u, { fs: 9, anchor: 'middle', color: '#3d4148' });
      }
    }
    const used = [...new Set(rs.map((r) => r.hw))].sort((a, c) => ROAD[a].rank - ROAD[c].rank).slice(0, 5);
    return frame(H, b, { title: '도로 위계 · 차량 동선', sub: `접도 ${A.front.length}면 · 선 두께는 추정 도로 폭(차로 수×3.25m+보도) · 교통량은 위계 기반 추정`,
      legend: [...used.map((h) => ['line', ROAD[h].color, `${ROAD[h].name} (${ROAD[h].grade})`]), ['dash', RED, '보행 주출입'], ['line', INK, '차량 출입(권장)']].slice(0, 7) });
  }

  const USE3D = () => Object.fromEntries((AP.M3.USES || []).map((x) => [x.id, x]));
  function dgLand(p, A, labels) {
    const osm = S.data.osm, H = 420, u = H / 400, U = USE3D();
    let b = '';
    b += osm.landuse.map((l) => `<path d="${P(l.ring)}" fill="${LANDUSE[l.kind][1]}" stroke="none"/>`).join('');
    b += osm.parks.map((k) => `<path d="${P(k.ring)}" fill="#cfe3c2" stroke="#9fbf8f" stroke-width="${0.5 * u}"/>`).join('');
    b += osm.water.map((w) => (w.area ? `<path d="${P(w.pts)}" fill="#bcd4ea"/>` : `<path d="${P(w.pts, false)}" fill="none" stroke="#8fb3d6" stroke-width="${4 * u}"/>`)).join('');
    b += roadsThin(osm, u, 450);
    const bl = S.data.d3 ? S.data.d3.buildings : [];
    b += bl.map((x) => `<path d="${P(x.ring)}" fill="${(U[x.use] || U.none || { color: '#ccc' }).color}" stroke="#8d9198" stroke-width="${0.4 * u}"/>`).join('');
    b += A.zones.map((z) => `<path d="${P(z.ring)}" fill="url(#si-hatch)" fill-opacity=".5" stroke="#1f4e79" stroke-width="${1.6 * u}" stroke-dasharray="${7 * u} ${3 * u}"/>`).join('');
    if (labels) b += A.zones.slice(0, 6).map((z) => { const c = F.centroid(z.ring); return lbl(c[0], c[1], `${z.kind}: ${z.name}`, u, { fs: 9, color: '#1f4e79', anchor: 'middle', bold: true }); }).join('');
    const catCol = { food: '#d35400', retail: '#8e44ad', svc: '#16a085', edu: '#2c6fbb', med: '#c0392b', etc: '#7f8c8d' };
    b += A.pois.filter((x) => x.d < 420).map((x) => `<circle cx="${x.p[0]}" cy="${-x.p[1]}" r="${2.6 * u}" fill="${catCol[x.cat]}" opacity=".85"/>`).join('');
    // 직접 입력한 개발계획(방향·거리)
    for (const d of A.devs.filter((x) => x.name && AP.num(x.dist) != null)) {
      const r = Math.min(AP.num(d.dist), 400), ang = ({ 북: 0, 북동: 45, 동: 90, 남동: 135, 남: 180, 남서: 225, 서: 270, 북서: 315 }[d.dir] ?? 45) * Math.PI / 180;
      const q = [Math.sin(ang) * r, Math.cos(ang) * r];
      b += `<circle cx="${q[0]}" cy="${-q[1]}" r="${16 * u}" fill="#1f4e7922" stroke="#1f4e79" stroke-width="${1.4 * u}"/>` + lbl(q[0], q[1] - 26 * u, d.name, u, { fs: 9.5, anchor: 'middle', bold: true, color: '#1f4e79' });
    }
    b += siteShape(A, u);
    const lu = [...new Set(osm.landuse.map((l) => LANDUSE[l.kind][0]))].map((n) => ['rect', Object.values(LANDUSE).find((v) => v[0] === n)[1], n]);
    const bu = [...new Set(bl.map((x) => x.use))].filter((k) => U[k]).slice(0, 4).map((k) => ['rect', U[k].color, `건물: ${U[k].name}`]);
    return frame(H, b, { title: '토지이용 · 개발계획', sub: `건물 용도는 3D 탭의 브이월드 자료 · 빗금은 도시계획 구역 · 점은 생활 시설(400m 내 ${A.poi400.length}곳)`,
      legend: [...lu.slice(0, 3), ...bu, ['rect', 'url(#si-hatch)', '도시계획 구역'], ['rect', '#f3d7d3', '대상지']].slice(0, 8) });
  }

  function dgSun(p, A) {
    const ll = siteLL(p), Y = new Date().getFullYear(), R = 160, H = 200, u = H / 400;
    let b = '';
    for (const alt of [0, 15, 30, 45, 60, 75]) b += `<circle r="${R * (90 - alt) / 90}" fill="none" stroke="${alt ? '#d5d8dc' : '#8a9097'}" stroke-width="${(alt ? 0.6 : 1.2) * u}"/>` + (alt ? `<text x="${2 * u}" y="${-(R * (90 - alt) / 90) - 1.5 * u}" font-size="${8 * u}" fill="#8a9097">${alt}°</text>` : '');
    for (let az = 0; az < 360; az += 30) { const a = az * Math.PI / 180; b += `<line x1="0" y1="0" x2="${Math.sin(a) * R}" y2="${-Math.cos(a) * R}" stroke="#e1e3e6" stroke-width="${0.5 * u}"/><text x="${Math.sin(a) * (R + 10 * u)}" y="${-Math.cos(a) * (R + 10 * u) + 3 * u}" font-size="${(az % 90 ? 8 : 11) * u}" text-anchor="middle" fill="${az % 90 ? '#8a9097' : INK}" font-weight="${az % 90 ? 400 : 700}">${az % 90 ? az + '°' : ['N', 'E', 'S', 'W'][az / 90]}</text>`; }
    // 대상지 윤곽(축소)
    const ext = Math.max(...A.site.ring.map((q) => Math.max(Math.abs(q[0] - A.cen[0]), Math.abs(q[1] - A.cen[1])))) || 1;
    b += `<path d="${P(A.site.ring.map((q) => [(q[0] - A.cen[0]) / ext * 22, (q[1] - A.cen[1]) / ext * 22]))}" fill="${RED}" fill-opacity=".14" stroke="${RED}" stroke-width="${u}"/>`;
    const days = [[`${Y}-12-22`, '동지', '#1f4e79'], [`${Y}-03-20`, '춘·추분', '#8a7a2c'], [`${Y}-06-21`, '하지', RED]];
    const rows = [];
    if (ll) for (const [dt, nm, col] of days) {
      const pts = [], ticks = []; let rise = null, set = null, noon = { altitude: -90 };
      for (let h = 4; h <= 20.001; h += 0.25) {
        const s = AP.M3.sun(dt, h, ll[1], ll[0]);
        if (s.altitude > 0) { const r = R * (90 - s.altitude) / 90, a = s.azimuth * Math.PI / 180; pts.push([Math.sin(a) * r, Math.cos(a) * r]); if (rise == null) rise = h; set = h; if (Number.isInteger(h)) ticks.push([Math.sin(a) * r, Math.cos(a) * r, h]); if (s.altitude > noon.altitude) noon = s; }
      }
      b += `<path d="${P(pts, false)}" fill="none" stroke="${col}" stroke-width="${2.2 * u}"/>` + ticks.map(([x, y, h]) => `<circle cx="${x}" cy="${-y}" r="${2.2 * u}" fill="${col}"/>${h % 2 === 0 ? `<text x="${x}" y="${-y - 4 * u}" font-size="${7.5 * u}" text-anchor="middle" fill="${col}">${h}시</text>` : ''}`).join('');
      const hm = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
      rows.push([nm, col, rise != null ? `${hm(rise)}~${hm(set)} · 남중 ${fmt(noon.altitude, 1)}°` : '-']);
    }
    b += rows.map(([nm, col, t], i) => `<rect x="${-H + 12 * u}" y="${H - 64 * u + i * 16 * u}" width="${14 * u}" height="${4 * u}" fill="${col}"/><text x="${-H + 30 * u}" y="${H - 60 * u + i * 16 * u + 2 * u}" font-size="${10 * u}" fill="${INK}"><tspan font-weight="700">${nm}</tspan> ${esc(t)}</text>`).join('');
    return frame(H, b, { title: '태양 궤적도', sub: ll ? `위도 ${ll[1].toFixed(3)}° · 경도 ${ll[0].toFixed(3)}° · 지방 표준시(KST) · 원 안쪽일수록 고도가 높음` : '위치(01 대지 주소 검색)가 필요합니다', geo: false });
  }

  function dgWind(p, A) {
    const cl = S.data.clim;
    const W = 640, Hh = 340;
    if (!cl) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Hh}"><text x="20" y="40" font-size="14">기후 자료가 없습니다.</text></svg>`;
    const rose = cl.rose.all, R = 112, cx = 160, cy = 178;
    const maxF = Math.max(...rose.map((s) => s.reduce((a, c) => a + c, 0)), 1);
    const sc = R / Math.ceil(maxF / 2) / 2;
    const COL = ['#c9d6e3', '#8fb0cf', '#4f7fae', '#1f4e79'];
    let b = '';
    for (let k = 1; k <= Math.ceil(maxF / 2); k++) b += `<circle cx="${cx}" cy="${cy}" r="${k * 2 * sc}" fill="none" stroke="#e1e3e6" stroke-width=".7"/><text x="${cx + 2}" y="${cy - k * 2 * sc - 2}" font-size="8" fill="#8a9097">${k * 2}%</text>`;
    rose.forEach((s, i) => {
      let r0 = 0; const a0 = (i * 22.5 - 9) * Math.PI / 180, a1 = (i * 22.5 + 9) * Math.PI / 180;
      s.forEach((v, c) => {
        const r1 = r0 + v * sc;
        if (v > 0) b += `<path d="M${cx + Math.sin(a0) * r0} ${cy - Math.cos(a0) * r0}L${cx + Math.sin(a0) * r1} ${cy - Math.cos(a0) * r1}A${r1} ${r1} 0 0 1 ${cx + Math.sin(a1) * r1} ${cy - Math.cos(a1) * r1}L${cx + Math.sin(a1) * r0} ${cy - Math.cos(a1) * r0}${r0 ? `A${r0} ${r0} 0 0 0 ${cx + Math.sin(a0) * r0} ${cy - Math.cos(a0) * r0}` : ''}Z" fill="${COL[c]}" stroke="#fff" stroke-width=".5"/>`;
        r0 = r1;
      });
    });
    for (const [t, a] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) b += `<text x="${cx + Math.sin(a * Math.PI / 180) * (R + 12)}" y="${cy - Math.cos(a * Math.PI / 180) * (R + 12) + 4}" font-size="11" font-weight="700" text-anchor="middle">${t}</text>`;
    for (const [w, col, nm] of [[A.windW, '#1f4e79', '겨울'], [A.windS, RED, '여름']]) if (w) { const a = w.deg * Math.PI / 180; b += `<line x1="${cx + Math.sin(a) * (R + 26)}" y1="${cy - Math.cos(a) * (R + 26)}" x2="${cx + Math.sin(a) * (R - 8)}" y2="${cy - Math.cos(a) * (R - 8)}" stroke="${col}" stroke-width="2.4" marker-end="url(#si-ar)"/><text x="${cx + Math.sin(a) * (R + 34)}" y="${cy - Math.cos(a) * (R + 34) + 4}" font-size="9.5" text-anchor="middle" fill="${col}" font-weight="700">${nm}</text>`; }
    b += ['0.5~2', '2~4', '4~6', '6+ m/s'].map((t, i) => `<rect x="${20 + i * 62}" y="${Hh - 22}" width="12" height="9" fill="${COL[i]}"/><text x="${36 + i * 62}" y="${Hh - 14}" font-size="9">${t}</text>`).join('');
    // 월별 기온·강수
    const gx = 330, gw = 290, gy = 70, gh = 190, ms = cl.months;
    const tmin = Math.min(...ms.filter(Boolean).map((m) => m.tmin), 0), tmax = Math.max(...ms.filter(Boolean).map((m) => m.tmax), 30);
    const pmax = Math.max(...ms.filter(Boolean).map((m) => m.pr), 100);
    const ty = (t) => gy + gh - (t - tmin) / (tmax - tmin) * gh, bw = gw / 12;
    b += `<line x1="${gx}" y1="${gy + gh}" x2="${gx + gw}" y2="${gy + gh}" stroke="#8a9097"/>`;
    if (tmin < 0) b += `<line x1="${gx}" y1="${ty(0)}" x2="${gx + gw}" y2="${ty(0)}" stroke="#c6c9cd" stroke-dasharray="3 3"/><text x="${gx - 4}" y="${ty(0) + 3}" font-size="8" text-anchor="end" fill="#8a9097">0°</text>`;
    ms.forEach((m, i) => { if (!m) return; const h = m.pr / pmax * gh * 0.6; b += `<rect x="${gx + i * bw + bw * 0.2}" y="${gy + gh - h}" width="${bw * 0.6}" height="${h}" fill="#cfdceb"/><text x="${gx + i * bw + bw / 2}" y="${gy + gh + 12}" font-size="8.5" text-anchor="middle">${i + 1}</text>`; });
    const line = (k, col) => `<path d="${ms.map((m, i) => (m ? `${i && ms[i - 1] ? 'L' : 'M'}${gx + i * bw + bw / 2} ${ty(m[k])}` : '')).join('')}" fill="none" stroke="${col}" stroke-width="2"/>` + ms.map((m, i) => (m ? `<circle cx="${gx + i * bw + bw / 2}" cy="${ty(m[k])}" r="2.2" fill="${col}"/>` : '')).join('');
    b += line('tmax', RED) + line('tmin', '#1f4e79');
    b += `<text x="${gx + gw}" y="${ty(tmax) - 4}" font-size="8.5" text-anchor="end" fill="${RED}">최고 ${fmt(tmax, 1)}°</text><text x="${gx + 2}" y="${ty(tmin) - 6}" font-size="8.5" fill="#1f4e79">최저 ${fmt(tmin, 1)}°</text>`;
    b += `<text x="${gx}" y="${gy - 10}" font-size="11" font-weight="700">월평균 기온 · 월 강수량</text><rect x="${gx + 150}" y="${gy - 19}" width="10" height="9" fill="#cfdceb"/><text x="${gx + 164}" y="${gy - 11}" font-size="9">강수(최대 ${fmt(pmax, 0)}mm)</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Hh}" font-family="Pretendard, 'Noto Sans KR', sans-serif" class="si-svg">${F.defs('si')}<rect width="${W}" height="${Hh}" fill="#fbfbfa"/>
      <text x="16" y="26" font-size="16" font-weight="700">바람 · 기후 (${cl.year}년)</text>
      <text x="16" y="43" font-size="10.5" fill="#5b6168">바람장미: 연간 풍향 빈도(풍속 구간별) · 무풍 ${fmt(cl.calm.all, 1)}% · 평균 풍속 ${fmt(cl.mean, 1)}m/s · 화살표는 계절 주풍(불어오는 방향)</text>
      ${b}</svg>`;
  }

  function diagram(p, id, A, labels = true) {
    if (id === 'layers') return AP.SiteLayers.svg(p, A, S.data, { labels });
    if (id === 'terrain') return AP.SiteTerrain.svg(p, A, S.data, { labels });
    if (id === 'circles') return AP.SiteCircles.svg(p, A, S.data, { labels });
    if (id === 'sun') return dgSun(p, A);
    if (id === 'wind') return dgWind(p, A);
    if (!S.data || !S.data.osm) return '';
    return { access: dgAccess, roads: dgRoads, land: dgLand }[id](p, A, labels);
  }

  /* ── 화면 ─────────────────────────────────────── */
  const stat = (k, v, sub) => `<div class="stat"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const links = (arr) => arr.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)} ↗</a>`).join('');
  const srcBadge = (id, label, at, n) => {
    const b = S.busy[id], e = S.err[id];
    return `<div class="si-src ${b ? 'busy' : e ? 'err' : at ? 'ok' : ''}"><b>${label}</b><span>${b ? '불러오는 중…' : e ? esc(e) : at ? `${esc(at.slice(0, 10))}${n != null ? ` · ${n}` : ''}` : '아직 없음'}</span></div>`;
  };

  function html(p) {
    const si = settings(p), ll = siteLL(p), D = S.data || {};
    if (!ll) return `<section class="card"><h2>대지 분석 · 교통</h2><p class="muted">대지 위치가 없습니다. <b>01 대지 · 관련 법규</b>에서 주소를 검색해 선택하면 주변 교통·도로·시설·기후·도시계획 정보를 불러옵니다.</p><button data-tab-go="site">01 대지로 이동</button></section>`;
    const stale = D.ll && moved(D.ll, ll);
    const A = analyze(p);
    const osm = D.osm;
    const dgId = si.dg;
    const svg = diagram(p, dgId, A, si.labels);
    const sug = suggest(p, A);
    const tr = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    const rowIn = (list, r, k, ph = '', type = 'text', cls = '') => `<input class="${cls}" type="${type}" data-sil="${list}" data-id="${r.id}" data-k="${k}" value="${esc(r[k] ?? '')}" placeholder="${esc(ph)}">`;
    const selIn = (list, r, k, arr) => `<select data-sil="${list}" data-id="${r.id}" data-k="${k}"><option value=""></option>${arr.map((x) => `<option ${r[k] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    return `
    <section class="card">
      <div class="row gap wrap si-head">
        <div class="grow"><h2>대지 분석 · 교통</h2>
          <p class="muted small">${esc(p.site.address || '')} · ${ll[1].toFixed(5)}, ${ll[0].toFixed(5)} · 반경 1km(교통) / 450m(도로) / 500m(시설)</p></div>
        <button class="primary" data-si="load" ${Object.values(S.busy).some(Boolean) ? 'disabled' : ''}>${D.at ? '다시 불러오기' : '주변 정보 불러오기'}</button>
      </div>
      ${stale ? '<p class="warn-line">대지 위치가 바뀌었습니다. [다시 불러오기]를 누르세요.</p>' : ''}
      <div class="si-srcs">
        ${srcBadge('osm', '교통·도로·시설 (OpenStreetMap)', D.osmAt, osm ? `역 ${osm.stations.length} · 정류장 ${osm.stops.length} · 도로 ${osm.roads.length} · 시설 ${osm.pois.length}` : null)}
        ${srcBadge('clim', '기후 (Open-Meteo 과거 기상)', D.climAt, D.clim ? `${D.clim.year}년` : null)}
        ${srcBadge('plans', '도시계획 구역 (브이월드)', D.plansAt, D.plans ? `${D.plans.zones.length}건` : null)}
        ${srcBadge('d3', '대지 경계·건물·표고 (3D 탭)', D.d3 ? (D.at || '') : '', D.d3 ? `${D.d3.site ? '지적 경계' : '가상 경계'} · 건물 ${D.d3.buildings.length}` : null)}
      </div>
    </section>

    ${osm || D.clim ? `<section class="card">
      <h3>핵심 지표</h3>
      <div class="ck-summary si-stats">
        ${osm ? stat('가장 가까운 역', A.st ? `${esc(A.st.name)}` : '없음', A.st ? `${fmt(A.st.d, 0)}m · 도보 ${walkMin(A.st.d)}분 · ${esc(A.tod)}` : '1.5km 내') : ''}
        ${osm ? stat('버스 정류장', `${A.stops500}곳`, `500m 내 · 300m 내 ${A.stops300}곳${A.stop ? ` · 최근접 ${fmt(A.stop.d, 0)}m` : ''}`) : ''}
        ${osm ? stat('접도 도로', A.front.length ? `${A.front.length}면` : '확인 안 됨', A.front.map((r) => `${r.side} ${ROAD[r.hw].name} ${fmt(r.width, 0)}m`).join(' · ')) : ''}
        ${osm ? stat('차량 통행(추정)', A.front.length ? ROAD[A.front[0].hw].grade : '-', A.front.length ? `${esc(A.front[0].name || ROAD[A.front[0].hw].name)} · ${ROAD[A.front[0].hw].aadt}/일` : '') : ''}
        ${osm ? stat('보행 활력 지수', `${A.walk.score}<small>/100</small>`, `${A.walk.grade} · 유동인구 대용 추정치`) : ''}
        ${stat('도시계획 구역', A.inZones.length ? `${A.inZones.length}건 포함` : D.plans ? '포함 없음' : '-', A.inZones.map((z) => esc(z.kind)).join(', ') || (D.plans ? `800m 내 ${A.zones.length}건` : '브이월드 키 필요'))}
        ${D.clim ? stat('주풍향', `${A.windW ? A.windW.name : '-'} / ${A.windS ? A.windS.name : '-'}`, '겨울 / 여름') : ''}
        ${A.slope ? stat('대지 경사', `${fmt(A.slope.pct, 1)}%`, `${F.dir8(A.slope.down)}쪽으로 낮아짐 · 표고 ${fmt(A.slope.min, 0)}~${fmt(A.slope.max, 0)}m`) : ''}
      </div>
    </section>` : ''}

    <section class="card">
      <div class="row gap wrap"><h3 class="grow">대지 분석 다이어그램</h3>
        <div class="seg">${DG.map((g) => `<button class="${dgId === g.id ? 'on' : ''}" data-si="dg" data-id="${g.id}">${g.name}</button>`).join('')}</div>
      </div>
      ${dgId === 'layers' ? `<div class="row gap wrap small si-layer-opts"><span class="muted">층</span>${AP.SiteLayers.LAYERS.map((L) => `<label class="chk"><input type="checkbox" data-sif="layerOn.${L.id}" ${si.layerOn[L.id] ? 'checked' : ''}> ${esc(L.ko)}</label>`).join('')}
        <label class="chk">범위 <select data-sif="layerR">${[[200, '400m'], [320, '640m'], [420, '840m']].map(([v, t]) => `<option value="${v}" ${+(si.layerR || 320) === v ? 'selected' : ''}>${t} 사방</option>`).join('')}</select></label>
        ${D.d3 && D.d3.dem ? '' : `<span class="muted">${S.err.dem ? '공개 표고를 받지 못했습니다: ' + esc(S.err.dem) : '공개 표고를 받는 중이거나 아직 없습니다 — [다시 불러오기]를 누르세요.'}</span>`}</div>` : ''}
      ${dgId === 'terrain' ? `<div class="row gap wrap small si-layer-opts"><label class="chk">범위 <select data-sif="terR">${[[150, '300m'], [220, '440m'], [320, '640m']].map(([v, t]) => `<option value="${v}" ${+(si.terR || 220) === v ? 'selected' : ''}>${t} 사방</option>`).join('')}</select></label>
        <span class="muted">지층은 개념 단면이며, 조망은 눈높이 12m · 주변 건물 높이를 반영합니다.</span>
        ${D.d3 && D.d3.dem ? '' : `<span class="muted">${S.err.dem ? '공개 표고를 받지 못했습니다: ' + esc(S.err.dem) : '공개 표고를 받는 중이거나 아직 없습니다 — [다시 불러오기]를 누르세요.'}</span>`}</div>` : ''}
      ${dgId === 'circles' ? `<div class="row gap wrap small si-layer-opts"><label class="chk">원 반경 <select data-sif="circR">${[[300, '300m'], [450, '450m'], [600, '600m']].map(([v, t]) => `<option value="${v}" ${+(si.circR || 450) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        ${D.d3 && D.d3.buildings && D.d3.buildings.length ? '' : '<span class="muted">건물·용도 원은 3D 탭에서 주변 건물을 불러온 뒤 [다시 불러오기]를 누르면 채워집니다.</span>'}</div>` : ''}
      <div class="si-fig ${/^(layers|terrain|circles)$/.test(dgId) ? 'tall' : ''}">${svg || '<p class="muted">먼저 [주변 정보 불러오기]를 누르세요.</p>'}</div>
      <div class="row gap wrap">
        <label class="chk"><input type="checkbox" data-sif="labels" ${si.labels ? 'checked' : ''}> 이름 표시</label>
        <span class="grow"></span>
        <button data-si="svg" ${svg ? '' : 'disabled'}>SVG</button>
        <button data-si="png" ${svg ? '' : 'disabled'}>PNG</button>
        <button class="primary" data-si="board" ${osm ? '' : 'disabled'}>대지 분석 보드 인쇄 (A3)</button>
      </div>
      <p class="small muted">SVG는 일러스트레이터·인디자인에서 바로 편집할 수 있습니다. 다이어그램은 OpenStreetMap 기준이라 현황과 다를 수 있으니 현장 조사로 확인하세요.</p>
    </section>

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

  /* ── 보드 ─────────────────────────────────────── */
  function board(p) {
    const si = settings(p), A = analyze(p);
    const fig = (id) => `<figure>${diagram(p, id, A, si.labels)}</figure>`;
    const wind = S.data.clim ? `<figure class="wide">${dgWind(p, A)}</figure>` : '';
    const li = (arr) => arr.filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('');
    const sw = (k) => (si.swot[k] || '').split(/\n+/).filter(Boolean);
    const css = `.bd { display: grid; grid-template-columns: 1fr 1fr 1fr 86mm; grid-template-rows: auto auto; gap: 4mm; font-size: 8pt; }
      .bd figure { margin: 0; border: 0.25mm solid #999; } .bd figure svg { display: block; width: 100%; height: auto; }
      .bd figure.wide { grid-column: span 2; } .bd .side { grid-row: span 2; grid-column: 4; display: flex; flex-direction: column; gap: 3mm; }
      .bd h4 { font-size: 9pt; margin: 0 0 1mm; border-bottom: 0.3mm solid #111; } .bd ul { margin: 0; padding-left: 4mm; } .bd li { margin: 0.4mm 0; }
      .bd table td, .bd table th { padding: 0.8mm 1.4mm; font-size: 7.5pt; }`;
    const body = `<div class="bd">${fig('access')}${fig('roads')}${fig('land')}
      <div class="side">
        <div><h4>교통</h4><ul>${li([A.st ? `${A.st.name}역 ${fmt(A.st.d, 0)}m(도보 ${walkMin(A.st.d)}분) · ${A.tod}` : '1.5km 내 역 없음', `버스 정류장 500m 내 ${A.stops500}곳`, ...A.front.map((r) => `접도 ${r.side}: ${r.name || ROAD[r.hw].name} 약 ${fmt(r.width, 0)}m · 통행 ${ROAD[r.hw].grade}(추정 ${ROAD[r.hw].aadt}/일)`),
          ...si.traffic.filter((r) => r.road).map((r) => `실측 ${r.road}: ${fmt(AP.num(r.aadt), 0)}대/일${r.src ? ` (${r.src})` : ''}`)])}</ul></div>
        <div><h4>보행 · 상권</h4><ul>${li([`보행 활력 지수(추정) ${A.walk.score}/100 · ${A.walk.grade}`, `400m 내 생활 시설 ${A.poi400.length}곳 (${A.poiCat.filter((c) => c.n).map((c) => `${c.name} ${c.n}`).join(', ')})`,
          ...si.pop.filter((r) => r.place).map((r) => `${r.place}: ${fmt(AP.num(r.count), 0)}${r.unit || ''} ${r.time || ''}`)])}</ul></div>
        <div><h4>도시계획 · 개발계획</h4><ul>${li([...A.inZones.map((z) => `대지 포함: ${z.kind} ${z.name}`), ...A.zones.filter((z) => !z.inside).slice(0, 3).map((z) => `${fmt(z.dist, 0)}m: ${z.kind} ${z.name}`), ...si.devs.filter((d) => d.name).map((d) => `${d.name}${d.kind ? ` · ${d.kind}` : ''}${d.status ? ` · ${d.status}` : ''}${d.note ? ` — ${d.note}` : ''}`)]) || '<li>-</li>'}</ul></div>
        <div><h4>환경</h4><ul>${li([A.windW && `겨울 주풍 ${A.windW.name} / 여름 주풍 ${A.windS ? A.windS.name : '-'}`, A.slope && `평균 경사 ${fmt(A.slope.pct, 1)}% (${F.dir8(A.slope.down)}쪽 하향)`, A.noise.length && `소음 노출: ${A.noise.join('·')}측 간선도로`])}</ul></div>
        <table><tbody>${[['S', '강점'], ['W', '약점'], ['O', '기회'], ['T', '위협']].map(([k, n]) => `<tr><th>${k} ${n}</th><td><ul>${li(sw(k))}</ul></td></tr>`).join('')}</tbody></table>
      </div>
      ${fig('sun')}${wind}</div>
      <p class="note">자료: OpenStreetMap 기여자(ODbL), Open-Meteo, 브이월드. 교통량·유동인구는 도로 위계·시설 밀도 기반 추정치이며 실측·공식 자료로 대체하세요. ${esc(AP.today())}</p>`;
    return AP.Drawings.board(p, '대지 분석', 'A-010', body, css);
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
    await Promise.all([
      job('osm', () => fetchOSM(ll), (v) => { D.osm = v; }),
      job('clim', () => fetchClimate(ll), (v) => { D.clim = v; }),
      job('plans', () => fetchPlans(ll), (v) => { D.plans = v; }),
    ]);
    try { await AP.M3.store(key(p), D); } catch (e) { /* 보관 실패는 무시 */ }
    draw();
    if (S.ctx) S.ctx.toast(Object.keys(S.err).length ? '일부 자료를 받지 못했습니다. 각 항목의 상태를 확인하세요.' : '주변 정보를 불러왔습니다.');
  }

  /* ── 마운트 · 이벤트 ─────────────────────────── */
  function draw() {
    if (!S.el || !S.el.isConnected) return;
    const p = S.ctx.current();
    const y = window.scrollY;
    S.el.innerHTML = html(p);
    window.scrollTo(0, y);
  }

  async function mount(el, p, ctx) {
    S.el = el; S.ctx = ctx;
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
      el.innerHTML = '<section class="card"><p class="muted">대지 분석 자료를 여는 중…</p></section>';
      await S.opening;
    }
    if (S.el !== el || !el.isConnected) return;
    draw();
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    const ll = siteLL(p);
    if (ll && S.data && !S.data.osm && S.tried !== p.id && !Object.values(S.busy).some(Boolean)) { S.tried = p.id; loadAll(p); }
  }

  function onChange(e) {
    const t = e.target, p = S.ctx.current(), si = settings(p);
    if (t.dataset.sif) {
      const ks = t.dataset.sif.split('.');
      let o = si; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
      o[ks[ks.length - 1]] = t.type === 'checkbox' ? t.checked : t.value;
      S.ctx.save(p);
      if (t.type === 'checkbox' || t.tagName === 'SELECT') draw();
      return;
    }
    if (t.dataset.sil) {
      const r = si[t.dataset.sil].find((x) => x.id === t.dataset.id);
      if (r) { r[t.dataset.k] = t.value; S.ctx.save(p); }
      if (t.dataset.sil === 'devs' && si.dg === 'land') draw();
    }
  }

  async function onClick(e) {
    const b = e.target.closest('[data-si]');
    if (!b) return;
    const p = S.ctx.current(), si = settings(p), act = b.dataset.si;
    if (act === 'load') { S.tried = p.id; return loadAll(p); }
    if (act === 'dg') { si.dg = b.dataset.id; S.ctx.save(p); return draw(); }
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
    const A = analyze(p), svg = diagram(p, si.dg, A, si.labels);
    const nm = `${p.name}_대지분석_${(DG.find((g) => g.id === si.dg) || {}).name || si.dg}`;
    if (act === 'svg' && svg) return F.save(nm + '.svg', F.standalone(svg), 'image/svg+xml');
    if (act === 'png' && svg) { try { F.save(nm + '.png', await F.png(svg, 2400)); } catch (err) { S.ctx.toast(err.message); } return; }
    if (act === 'board') return S.ctx.openSheet(board(p));
  }

  function unmount() { S.el = null; }

  return { mount, unmount, analyze, parseOSM, climateOf, suggest, ROAD, _S: S };
})();
