/* 대지 분석 스튜디오 — 자료 수집·정리 (모든 다이어그램이 공유하는 하나의 바탕 자료)
 *  좌표: 대지 경계 무게중심을 원점(0,0)으로 한 로컬 미터(EPSG:5186 기준, x=동·y=북). 모든 분석·화면이 이 좌표 하나만 쓴다.
 *  출처(자료마다 기록):
 *   - 대지 경계: 지적(연속지적도) 또는 계획 경계(01 대지 정보)
 *   - 도로·철도·보행로·수계·녹지·랜드마크·생활 시설·대중교통: OpenStreetMap(Overpass)
 *   - 건물 윤곽·층수·용도: 브이월드 건물(LT_C_SPBD, 인증키 필요) → 없으면 OpenStreetMap 건물
 *   - 표고: 3D 모형 공개 표고(AWS Terrain Tiles, 한국은 SRTM 약 30m) → 없으면 직접 받음
 *   - 바람: Open-Meteo 과거 기상(ERA5 재분석, 격자 약 10~25km) — 대지 실측 아님
 *  받은 원자료는 이 브라우저(IndexedDB)에만 보관한다.
 */
window.AP = window.AP || {};

AP.SAData = (() => {
  const G = AP.SAGeo;
  const R_NET = 1500, R_BLD = 950;   // 수집 반경(m): 길·자연·시설 / 건물

  /* 도로 위계 — 폭은 OSM 폭·차로 수가 없을 때의 기본값(m) */
  const HW = {
    motorway: { r: 1, w: 24, ko: '고속·도시고속도로' }, trunk: { r: 2, w: 24, ko: '간선도로' }, primary: { r: 3, w: 20, ko: '주간선도로' },
    secondary: { r: 4, w: 15, ko: '보조간선도로' }, tertiary: { r: 5, w: 12, ko: '집산도로' }, unclassified: { r: 6, w: 8, ko: '소로' },
    residential: { r: 7, w: 6, ko: '국지도로' }, living_street: { r: 8, w: 5, ko: '생활도로' }, service: { r: 8, w: 4, ko: '이면·진입도로' },
    pedestrian: { r: 9, w: 6, ko: '보행자 전용도로' },
  };
  const FOOT = /^(footway|path|steps|cycleway|track|bridleway)$/;
  /* 건물 용도 8분류 */
  const USE = [
    { id: 'res', ko: '주거', en: 'RESIDENTIAL' }, { id: 'com', ko: '상업', en: 'COMMERCIAL' }, { id: 'off', ko: '업무', en: 'OFFICE' },
    { id: 'pub', ko: '공공', en: 'PUBLIC' }, { id: 'edu', ko: '교육', en: 'EDUCATION' }, { id: 'cul', ko: '문화', en: 'CULTURE' },
    { id: 'ind', ko: '산업', en: 'INDUSTRIAL' }, { id: 'etc', ko: '기타', en: 'OTHER' },
  ];
  // 건축물 용도 코드(앞 2자리) → 8분류
  const CODE = { '01': 'res', '02': 'res', '03': 'com', '04': 'com', '07': 'com', '15': 'com', '16': 'com', '14': 'off',
    '08': 'pub', '09': 'pub', '11': 'pub', '23': 'pub', '24': 'pub', '25': 'pub', '26': 'pub', '10': 'edu', '12': 'edu',
    '05': 'cul', '06': 'cul', '13': 'cul', '28': 'cul', '17': 'ind', '18': 'ind', '19': 'ind', '20': 'ind', '21': 'ind', '22': 'ind' };
  const VWUSE = { det: 'res', apt: 'res', nb: 'com', com: 'com', off: 'off', pub: 'pub', cul: 'cul', ind: 'ind', etc: 'etc' };
  const OSMUSE = [
    ['res', /^(house|detached|apartments|residential|terrace|dormitory|semidetached_house|bungalow|villa)$/],
    ['com', /^(retail|commercial|supermarket|kiosk|hotel|shop|mall|department_store)$/],
    ['off', /^(office)$/],
    ['pub', /^(public|civic|government|hospital|fire_station|police|train_station|transportation|townhall|clinic)$/],
    ['edu', /^(school|university|college|kindergarten)$/],
    ['cul', /^(church|temple|chapel|cathedral|mosque|shrine|museum|theatre|sports_hall|stadium|religious|library)$/],
    ['ind', /^(industrial|warehouse|factory|manufacture|garage|garages|storage_tank|service)$/],
  ];
  const osmUse = (t) => { const b = t.building, a = t.amenity || ''; for (const [id, re] of OSMUSE) if (re.test(b) || re.test(a)) return id; if (b && b !== 'yes') return 'etc'; return null; };
  const GREEN = { park: 'park', garden: 'park', nature_reserve: 'forest', common: 'park', recreation_ground: 'park', village_green: 'park', playground: 'park', pitch: 'sport',
    grass: 'grass', meadow: 'grass', grassland: 'grass', heath: 'grass', forest: 'forest', wood: 'forest', scrub: 'forest', cemetery: 'grass', orchard: 'farm', allotments: 'farm', farmland: 'farm', wetland: 'wet' };
  const POI = [
    ['food', /^(restaurant|cafe|fast_food|bar|pub|food_court)$/, '음식·카페'], ['edu', /^(school|kindergarten|university|college|library)$/, '교육'],
    ['med', /^(hospital|clinic|doctors|dentist|pharmacy)$/, '의료'], ['svc', /^(bank|post_office|police|fire_station|townhall|community_centre)$/, '공공·생활 서비스'],
    ['cul', /^(cinema|theatre|arts_centre|museum)$/, '문화'],
  ];

  /* ── 위치 ── */
  const siteLL = (p) => (p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null);
  const fwd = (ll) => AP.Proj.forward(ll[0], ll[1], '5186');

  /* ── 수집 ── */
  async function fetchOSM(ll, withBuildings) {
    const [lon, lat] = ll, A = (r) => `(around:${r},${lat},${lon})`;
    const q = `[out:json][timeout:120];
(
  way${A(R_NET)}[highway];
  way${A(R_NET)}[railway~"^(rail|subway|light_rail|tram|narrow_gauge|monorail)$"];
  nwr${A(R_NET)}[waterway~"^(river|stream|canal|drain|ditch|riverbank)$"];
  nwr${A(R_NET)}[natural~"^(water|wood|scrub|wetland|grassland|heath|tree_row|bay)$"];
  nwr${A(R_NET)}[water];
  nwr${A(R_NET)}[leisure~"^(park|garden|playground|pitch|nature_reserve|common|recreation_ground)$"];
  nwr${A(R_NET)}[landuse];
  nwr${A(R_NET)}[place=square];
  node${A(R_NET)}[natural=tree];
  nwr${A(R_NET)}[tourism~"^(attraction|museum|gallery|viewpoint)$"];
  nwr${A(R_NET)}[historic];
  nwr${A(R_NET)}[amenity~"^(restaurant|cafe|fast_food|bar|pub|food_court|school|kindergarten|university|college|library|hospital|clinic|doctors|dentist|pharmacy|bank|post_office|police|fire_station|townhall|community_centre|cinema|theatre|arts_centre|place_of_worship|marketplace)$"];
  nwr${A(R_NET)}[shop];
  node${A(R_NET)}[highway=bus_stop];
  nwr${A(R_NET)}[railway~"^(station|halt|subway_entrance)$"];
  nwr${A(R_NET)}[public_transport=station];
  ${withBuildings ? `way${A(R_BLD)}[building];` : ''}
);
out tags geom;`;
    const res = await AP.SiteInfo.overpass(q);
    return res.elements || [];
  }

  /* 경위도 원자료 → 로컬 좌표 정리 */
  function parseOSM(els, P) {
    const o = { roads: [], foot: [], rail: [], waterL: [], waterA: [], green: [], trees: [], treeRows: [], landuse: [], squares: [], landmarks: [], pois: [], stations: [], stops: [], entrances: [], buildings: [] };
    const line = (g) => (g || []).filter(Boolean).map((q) => P(q.lon, q.lat));
    const at = (e) => (e.lat != null ? P(e.lon, e.lat) : e.center ? P(e.center.lon, e.center.lat) : e.geometry && e.geometry.length ? G.centroid(line(e.geometry)) : e.bounds ? P((e.bounds.minlon + e.bounds.maxlon) / 2, (e.bounds.minlat + e.bounds.maxlat) / 2) : null);
    // 관계(멀티폴리곤): outer 구성원을 이어 링으로
    const rings = (e) => {
      if (e.type === 'way') { const r = line(e.geometry); return r.length > 2 ? [r] : []; }
      if (e.type !== 'relation') return [];
      const segs = (e.members || []).filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => line(m.geometry));
      const out = [];
      while (segs.length) {
        let cur = segs.shift();
        for (let guard = 0; guard < 500 && G.dist(cur[0], cur[cur.length - 1]) > 0.5; guard++) {
          const end = cur[cur.length - 1];
          const k = segs.findIndex((s) => G.dist(s[0], end) < 0.5 || G.dist(s[s.length - 1], end) < 0.5);
          if (k < 0) break;
          const s = segs.splice(k, 1)[0];
          cur = cur.concat(G.dist(s[0], end) < 0.5 ? s.slice(1) : s.slice().reverse().slice(1));
        }
        if (cur.length > 2) out.push(cur);
      }
      return out;
    };
    const seen = new Set();
    for (const e of els) {
      const t = e.tags || {}, id = e.type[0] + e.id;
      if (seen.has(id)) continue; seen.add(id);
      const name = t['name:ko'] || t.name || '';
      const lyr = +t.layer || 0, tunnel = t.tunnel === 'yes' || t.tunnel === 'culvert' || t.location === 'underground' || lyr < 0;
      if (t.building && e.type === 'way') {
        const r = line(e.geometry); if (r.length < 4) continue;
        const h = parseFloat(t.height) || null, lv = parseFloat(t['building:levels']) || null;
        o.buildings.push({ ring: r.slice(0, -1), h: h || (lv ? lv * 3.3 : null), hSrc: h ? 'height' : lv ? 'levels' : null, use: osmUse(t), useSrc: 'osm', name, src: 'osm' });
        continue;
      }
      if (t.highway === 'bus_stop') { const p = at(e); if (p) o.stops.push({ p, name: name || '버스 정류장' }); continue; }
      if (t.railway === 'subway_entrance') { const p = at(e); if (p) o.entrances.push({ p, name: t.ref ? `${t.ref}번 출구` : '출입구' }); continue; }
      if (/^(station|halt)$/.test(t.railway || '') || t.public_transport === 'station') {
        if (t.bus === 'yes' && !t.train && !t.subway && !t.railway) continue;
        const p = at(e); if (!p) continue;
        o.stations.push({ p, name: name || '역', kind: t.station === 'subway' || t.subway === 'yes' ? '지하철' : t.station === 'light_rail' ? '경전철' : '철도', line: t.line || t['subway:line'] || '' });
        continue;
      }
      if (t.highway && e.type === 'way') {
        const pts = line(e.geometry); if (pts.length < 2) continue;
        const hw = t.highway.replace(/_link$/, '');
        if (HW[hw] && !(hw === 'pedestrian' && t.area === 'yes')) {
          const lanes = parseFloat(t.lanes) || null, w = parseFloat(t.width) || (lanes ? lanes * 3.25 + 2 : HW[hw].w);
          o.roads.push({ pts, hw, r: HW[hw].r, w: Math.min(60, w), name, ref: t.ref || '', bridge: t.bridge === 'yes', tunnel, oneway: t.oneway === 'yes' });
        } else if (FOOT.test(hw)) o.foot.push({ pts, kind: hw, tunnel, name });
        if (t.area === 'yes' && /^(pedestrian|footway)$/.test(hw) && pts.length > 3) o.squares.push({ ring: pts, name });
        continue;
      }
      if (t.railway && e.type === 'way') { const pts = line(e.geometry); if (pts.length > 1) o.rail.push({ pts, kind: t.railway, tunnel, name: name || t.ref || '' }); continue; }
      if (t.waterway && t.waterway !== 'riverbank' && e.type === 'way') {
        const pts = line(e.geometry); if (pts.length > 1) o.waterL.push({ pts, kind: t.waterway, tunnel, name, w: parseFloat(t.width) || { river: 18, canal: 8, stream: 3, drain: 1.5, ditch: 1 }[t.waterway] || 2 });
        continue;
      }
      if (t.natural === 'water' || t.water || t.waterway === 'riverbank' || /^(reservoir|basin)$/.test(t.landuse || '') || t.natural === 'bay') { for (const r of rings(e)) o.waterA.push({ ring: r, name, kind: t.water || t.landuse || t.natural || 'water' }); continue; }
      if (t.natural === 'tree') { const p = at(e); if (p) o.trees.push(p); continue; }
      if (t.natural === 'tree_row') { const pts = line(e.geometry); if (pts.length > 1) o.treeRows.push(pts); continue; }
      const gk = GREEN[t.leisure] || GREEN[t.landuse] || GREEN[t.natural];
      if (gk) { for (const r of rings(e)) o.green.push({ ring: r, cls: gk, kind: t.leisure || t.landuse || t.natural, name }); }
      if (t.place === 'square') { for (const r of rings(e)) o.squares.push({ ring: r, name }); }
      if (t.landuse && !gk) { for (const r of rings(e)) o.landuse.push({ ring: r, kind: t.landuse }); }
      // 랜드마크(이름 있는 관광·역사·주요 공공시설)
      if (name && (t.tourism || t.historic || /^(townhall|university|college|hospital|library|museum|theatre|arts_centre|place_of_worship|marketplace)$/.test(t.amenity || '') || (gk === 'park' && t.leisure === 'park'))) {
        const p = at(e); if (p) o.landmarks.push({ p, name, kind: t.tourism || t.historic ? (t.tourism || 'historic') : t.amenity || 'park' });
      }
      if (t.amenity || t.shop) {
        const p = at(e); if (!p) continue;
        const c = t.shop ? ['shop', null, '판매·상점'] : POI.find(([, re]) => re.test(t.amenity)) || ['etc', null, '기타'];
        o.pois.push({ p, cat: c[0], name });
      }
    }
    const dedupe = (arr, tol) => { const res = []; for (const s of arr) if (!res.some((r) => r.name === s.name && G.dist(r.p, s.p) < tol)) res.push(s); return res; };
    o.stations = dedupe(o.stations, 400); o.stops = dedupe(o.stops, 40); o.landmarks = dedupe(o.landmarks, 150);
    return o;
  }

  /* ── 상태 ── */
  const S = { cache: new Map() };
  const KEY = (p) => 'sa:' + p.id;
  async function loadRaw(p) { try { return (await AP.M3.load(KEY(p))) || null; } catch (e) { return null; } }
  async function saveRaw(p, raw) { try { await AP.M3.store(KEY(p), raw); } catch (e) { /* 저장 공간 부족 등 — 이번 세션에만 유지 */ } }

  /* 3D 모형 원자료(건물·표고) */
  async function from3D(p) { try { return (await AP.M3.load(p.id)) || null; } catch (e) { return null; } }

  /* 전체 수집. onStep(id, state, info)로 진행 상황을 알린다. only: 다시 받을 출처 목록 */
  async function collect(p, onStep = () => {}, only = null) {
    const ll = siteLL(p);
    if (!ll) throw new Error('대지 위치(경위도)가 없습니다. 01 대지 정보에서 주소를 먼저 찾으세요.');
    let raw = await loadRaw(p);
    if (!raw || !raw.ll || G.dist([raw.ll[0] * 88000, raw.ll[1] * 111000], [ll[0] * 88000, ll[1] * 111000]) > 30) raw = { ll };
    const want = (id) => !only || only.includes(id);
    const r3 = await from3D(p);
    const jobs = [];
    // 건물: 브이월드(3D 모형 자료 → 직접) 우선
    if (want('vw')) jobs.push((async () => {
      if (r3 && r3.vw && r3.vw.buildings && r3.vw.buildings.length) { raw.vw = { buildings: r3.vw.buildings, at: r3.vw.at, radius: r3.vw.radius, via: '3D 모형' }; onStep('vw', 'ok'); return; }
      if (!AP.VWorld || !AP.VWorld.key()) { if (!raw.vw) raw.vw = null; onStep('vw', 'none', '브이월드 인증키 없음 — OpenStreetMap 건물로 대신'); return; }
      onStep('vw', 'busy');
      try { const v = await AP.M3.fetchVWorld(ll, R_BLD, p.site.pnus && p.site.pnus.length ? p.site.pnus : p.site.pnu); raw.vw = { buildings: v.buildings, at: v.at, radius: R_BLD, via: '직접' }; onStep('vw', 'ok'); } catch (e) { onStep('vw', 'err', e.message); }
    })());
    if (want('osm')) jobs.push((async () => {
      onStep('osm', 'busy');
      try { raw.osm = { els: await fetchOSM(ll, true), at: new Date().toISOString() }; onStep('osm', 'ok'); } catch (e) { onStep('osm', 'err', e.message); }
    })());
    if (want('dem')) jobs.push((async () => {
      if (r3 && r3.dem && r3.dem.pts && (r3.dem.half || 0) >= 1200) { raw.dem = { ...r3.dem, via: '3D 모형' }; onStep('dem', 'ok'); return; }
      onStep('dem', 'busy');
      try { raw.dem = { ...(await AP.M3.fetchDEM(ll, 1450)), half: 1450, via: '직접' }; onStep('dem', 'ok'); } catch (e) {
        if (r3 && r3.dem && r3.dem.pts) { raw.dem = { ...r3.dem, via: '3D 모형(범위 좁음)' }; onStep('dem', 'ok', '3D 모형 표고(범위 좁음)를 사용'); } else onStep('dem', 'err', e.message);
      }
    })());
    if (want('clim')) jobs.push((async () => {
      onStep('clim', 'busy');
      try { raw.clim = { ...(await AP.SiteInfo.fetchClimate(ll)), at: new Date().toISOString() }; onStep('clim', 'ok'); } catch (e) { onStep('clim', 'err', e.message); }
    })());
    await Promise.all(jobs);
    raw.at = new Date().toISOString();
    await saveRaw(p, raw);
    S.cache.delete(p.id);
    return raw;
  }

  /* ── 공유 바탕 자료(ctx) ── */
  function build(p, raw) {
    const ll = (raw && raw.ll) || siteLL(p);
    if (!ll) return null;
    const [ox, oy] = fwd(ll);
    const P0 = (lon, lat) => { const [x, y] = AP.Proj.forward(lon, lat, '5186'); return [x - ox, y - oy]; };
    // 대지 경계
    const B = AP.SiteGeo.boundary(p);
    let ring = B.ring ? B.ring.map(([lo, la]) => P0(lo, la)) : null, siteSrc = B.src === 'plan' ? '계획 대지 경계' : B.ring ? '연속지적도 필지 경계' : null;
    if (ring && G.area(ring) < 0) ring = ring.slice().reverse();
    const c = ring ? G.centroid(ring) : [0, 0];
    const P = (lon, lat) => { const q = P0(lon, lat); return [q[0] - c[0], q[1] - c[1]]; };
    const mv = (q) => [q[0] - c[0], q[1] - c[1]];
    const ctx = {
      ll, origin5186: [ox + c[0], oy + c[1]], P,
      site: ring ? { ring: ring.map(mv), area: Math.abs(G.area(ring)), src: siteSrc } : null,
      prov: {}, raw,
    };
    if (ctx.site) ctx.site.c = [0, 0];
    // 도시계획 구역·용도지역(SiteInfo가 브이월드에서 받은 것) — 받는 시점이 달라 함수로 읽는다
    const si = () => (AP.SiteInfo && AP.SiteInfo._S && AP.SiteInfo._S.data) || {};
    ctx.plans = () => si().plans || null;
    ctx.plansAt = () => si().plansAt || '';
    // OSM
    const osm = raw && raw.osm ? parseOSM(raw.osm.els, P) : null;
    ctx.osm = osm;
    if (raw && raw.osm) ctx.prov.osm = { src: 'OpenStreetMap 기여자(Overpass API)', at: raw.osm.at, lic: 'ODbL' };
    // 건물
    let blds = [], bsrc = null;
    if (raw && raw.vw && raw.vw.buildings && raw.vw.buildings.length) {
      bsrc = 'vw';
      for (const b of raw.vw.buildings) {
        let r = b.ring.map(([lo, la]) => P(lo, la)); if (r.length > 3 && G.dist(r[0], r[r.length - 1]) < 0.01) r = r.slice(0, -1);
        if (r.length < 3) continue;
        const cc = String(b.code || '').replace(/\D/g, '').slice(0, 2);
        const use = CODE[cc] || (b.use && VWUSE[b.use]) || null;
        blds.push({ ring: r, h: b.floors ? b.floors * 3.3 : null, hSrc: b.floors ? 'floors' : null, floors: b.floors || null, use, useSrc: use ? 'vw' : null, name: b.name || '', src: 'vw' });
      }
      ctx.prov.bld = { src: `브이월드 건물(GIS 건물통합정보)${raw.vw.via ? ' · ' + raw.vw.via : ''}`, at: raw.vw.at };
    } else if (osm && osm.buildings.length) {
      bsrc = 'osm'; blds = osm.buildings;
      ctx.prov.bld = { src: 'OpenStreetMap 건물', at: raw.osm.at, note: '높이·용도 태그가 없는 건물이 많음' };
    }
    for (const b of blds) { b.c = G.centroid(b.ring); b.a = Math.abs(G.area(b.ring)); }
    // 대지 안 기존 건물 제외(분석 대상 대지를 비운다) — 표시용으로는 따로 남김
    ctx.siteBlds = ctx.site ? blds.filter((b) => G.inside(b.c, ctx.site.ring)) : [];
    ctx.blds = ctx.site ? blds.filter((b) => !G.inside(b.c, ctx.site.ring)) : blds;
    ctx.bsrc = bsrc;
    ctx.bldR = bsrc === 'vw' ? Math.min(raw.vw.radius || R_BLD, R_BLD) : R_BLD;
    // 표고
    if (raw && raw.dem && raw.dem.pts) {
      const d = raw.dem.pts, pts = [];
      for (let i = 0; i < d.length; i += 3) { const q = P(d[i], d[i + 1]); if (Math.abs(q[0]) < 1600 && Math.abs(q[1]) < 1600) pts.push([q[0], q[1], d[i + 2]]); }
      ctx.dem = pts;
      ctx.demHalf = raw.dem.half || 720;
      ctx.prov.dem = { src: raw.dem.src || 'AWS Terrain Tiles(공개 표고)', at: raw.dem.at, note: '한국은 SRTM 약 30m 해상도 — 개략 지형', via: raw.dem.via };
    }
    if (raw && raw.clim) { ctx.clim = raw.clim; ctx.prov.clim = { src: `Open-Meteo 과거 기상(ERA5 재분석) ${raw.clim.year}년`, at: raw.clim.at, note: '격자 단위 재분석 자료 — 대지 실측 풍향·풍속 아님' }; }
    ctx.at = raw && raw.at;
    ctx.siteMeta = { name: p.name || '', address: p.site.address || '', area: AP.num ? AP.num(p.site.siteArea) : +p.site.siteArea || 0 };
    // 격자(지연 계산, 범위·셀 크기별 보관)
    const grids = new Map();
    ctx.grid = (E, cs) => {
      if (!ctx.dem || ctx.dem.length < 30) return null;
      const k = `${E}|${cs}`;
      if (!grids.has(k)) grids.set(k, G.demGrid(ctx.dem.filter((q) => Math.abs(q[0]) < E + 120 && Math.abs(q[1]) < E + 120), E, cs));
      return grids.get(k);
    };
    const memo = new Map();
    ctx.memo = (k, fn) => { if (!memo.has(k)) memo.set(k, fn()); return memo.get(k); };
    return ctx;
  }

  async function ctxOf(p) {
    if (S.cache.has(p.id)) return S.cache.get(p.id);
    const raw = await loadRaw(p);
    const ctx = build(p, raw || { ll: siteLL(p) });
    S.cache.set(p.id, ctx);
    return ctx;
  }
  const invalidate = (p) => S.cache.delete(p.id);

  return { HW, USE, collect, build, ctxOf, invalidate, loadRaw, siteLL, R_NET, R_BLD, POI };
})();
