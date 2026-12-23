/* 배치 계획 · 건축개요 (자동)
 *  대지 경계(지적)에 법규를 모두 걸어 용도별 최대 규모 배치안을 만든다.
 *  - 건폐율·용적률: 02 법규 검토 값(용도지역이 둘 이상이면 면적 가중평균, 국토계획법 제84조)
 *  - 건축선: 도로 너비 4m 미만이면 중심선에서 2m 후퇴(건축법 제46조) — 후퇴 부분은 대지면적에서 제외
 *  - 대지 안의 공지: 건축선·인접 대지경계선에서 용도별 거리(건축법 시행령 제80조의2, 건축조례)
 *  - 정북 일조: 10m 이하 1.5m, 초과 부분 높이의 1/2(영 제86조 제1항), 북쪽이 도로면 도로 반대편 경계 기준(제6항)
 *  - 공동주택 채광: 채광창(남측 가정) 방향 인접 경계까지 거리의 2배(준주거·근린상업 4배) 이하(제86조 제3항)
 *  - 높이 제한(고도지구·지구단위), 제1종일반주거 4층 이하, 다세대·연립 주택 층수 4개 층 이하
 *  - 코어: 직통계단 수·종류, 보행거리, 승용·비상용 승강기 대수(영 제34·35·89·90조, 설비규칙 별표1의2)
 *  - 주차: 02 엔진 법정 대수 → 지하 이격 거리만큼 들인 지하층 외곽에 코어·램프를 빼고 자동 배치해 층수 산정
 *  격자(기본 0.25~1m) 단위로 계산하므로 경계 부근에서 격자 크기만큼의 오차가 있다.
 */
window.AP = window.AP || {};

AP.SitePlan = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt, PL = AP.Plan;
  const num = (v) => AP.num(v);
  const S = { el: null, ctx: null, key: '', res: null, busy: false, memo: new Map() };
  const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

  /* 용도별 안 — fh0: 1층 층고, fh: 기준층 층고, unit: 세대·호실 전용면적(㎡) */
  const SCHEMES = [
    { id: 'apt', name: '공동주택(아파트)', short: '아파트', use: 'apt', ground: 'apt', fh0: 3.0, fh: 2.9, unit: 84, housing: true, perCore: 4 },
    { id: 'mix', name: '주상복합 (저층 근린생활 + 공동주택)', short: '주상복합', use: 'apt', mix: true, ground: 'n2', fh0: 4.5, fh: 3.0, unit: 59, housing: true, perCore: 8 },
    { id: 'mh', name: '다세대·연립 (1층 필로티 주차)', short: '다세대·연립', use: 'mh', ground: 'pilotis', fh0: 3.3, fh: 2.9, unit: 49, housing: true, perCore: 4, houseFloors: 4 },
    { id: 'offi', name: '오피스텔 + 1층 근린생활', short: '오피스텔', use: 'off', kind: 'offi', ground: 'n2', fh0: 4.5, fh: 3.1, unit: 26 },
    { id: 'off', name: '업무시설 + 1층 근린생활', short: '업무', use: 'off', ground: 'n2', fh0: 4.5, fh: 3.9 },
    { id: 'n2', name: '근린생활시설', short: '근생', use: 'n2', ground: 'n2', fh0: 4.5, fh: 4.0 },
    // 나머지 용도(단독·문화·종교·판매·의료·교육·노유자·운동·숙박·위락·공장·창고·자동차·방송통신)는 자료표에서 만듦(js/data/useplan.js)
    ...Object.entries(AP.USE_PLAN).filter(([, u]) => u.name).map(([id, u]) => Object.assign({ id, use: id, ground: id, plan: true, unit: u.room ? Math.round(u.room.A / 1.08) : undefined }, u)),
  ];
  const isU = (sc) => sc.kind === 'offi' || !!sc.room; // 같은 크기 실이 줄지어 있는 용도
  const uN = (sc) => (sc.room ? sc.room.n : sc.kind === 'offi' ? '호실' : '세대');
  const uC = (sc) => (sc.kind === 'offi' || sc.room ? '실' : '세대');
  /* 이번에 만들 안 — 용도를 정했으면 그 용도만, 아니면 기본 여섯에 이 땅과 맞는 분양·매각 용도를 더함 */
  const FORUSE = { apt: ['apt', 'mix'], off: ['off', 'offi'], n1: ['n2'], n2: ['n2'] };
  function active(p) {
    const g = settings(p), u = g.pp && g.pp.use;
    if (u) return (FORUSE[u] || [u]).map(byId).filter(Boolean);
    return SCHEMES.filter((sc) => g.opt[sc.id].on && (!sc.plan || (sc.type === 'sale' && !AP.useFit(p, sc.use).no)));
  }
  const byId = (id) => SCHEMES.find((x) => x.id === id);

  function settings(p) {
    p.sp = p.sp || {};
    const g = p.sp;
    g.bsmt = g.bsmt ?? 1.0;
    g.roads = g.roads || null;
    g.opt = g.opt || {};
    for (const sc of SCHEMES) g.opt[sc.id] = Object.assign({ on: true, fh0: sc.fh0, fh: sc.fh, unit: sc.unit }, sc.id === 'apt' ? { mix: '59, 84' } : {}, g.opt[sc.id] || {});
    g.parapet = g.parapet ?? 0;
    g.maxB = g.maxB ?? 4;
    g.noSun = !!g.noSun;
    g.sel = g.sel || null;
    g.pp = g.pp || { a: {} }; // 기획 제안: 하려는 용도(use), 고친 가정값(a)
    for (const o of Object.values(g.opt)) if (o.ori === 'ew') o.ori = 'bars'; // 예전 '동서 판'
    g.loss = g.loss ?? 10; // 배치 대안 자동 선택: 향·통풍을 위해 줄여도 되는 연면적(%)
    // 대안: 역세권 활성화사업 용도지역 상향(서울) — to: 변경 후 용도지역, rent: 임대주택 추가 확보(주거 용적률 완화)
    g.up = Object.assign({ on: false, to: 'CG', rent: true, cbd: false, relax: false }, g.up || {}); // relax: 소규모 건축물 한시 완화(용도지역 그대로)
    g.zoneH = g.zoneH || {}; // 용도지역별 최고높이(지구단위계획 등, m)
    return g;
  }

  /* ── 대지 ─────────────────────────────────────── */
  function bboxOf(r) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; }
  /* 주차 계획과 같은 로컬 좌표(경계 bbox 최솟점 원점, m, y=북) */
  function localRing(p) {
    const B = AP.SiteGeo.boundary(p);
    if (B.ringM) { const [a, b] = bboxOf(B.ringM); return { ring: PL.ccw(B.ringM.map(([x, y]) => [x - a, y - b])), approx: false, src: B.src, origin: [a, b] }; }
    const a = num(p.site.siteArea);
    if (a > 0) { const w = Math.sqrt(a); return { ring: [[0, 0], [w, 0], [w, w], [0, w]], approx: true, src: 'square' }; }
    return null;
  }
  /* 용도지역 도형(로컬 좌표) — 필지 안 용도지역 도형(브이월드) 또는 필지별 용도지역. 지역이 하나면 null */
  function zoneGeo(p, origin) {
    if (!origin) return null;
    const T = (q) => { const [x, y] = AP.Proj.forward(q[0], q[1], '5186'); return [x - origin[0], y - origin[1]]; };
    const P = AP.SiteGeo.active(p).filter((x) => x.ring && x.ring.length > 2).map((x) => ({
      zone: x.zone, ring: x.ring.map(T),
      zr: (x.zoneParts || []).length > 1 && x.zoneRings ? x.zoneRings.map((z) => ({ zone: z.zone, rings: [z.ring.map(T), ...(z.holes || []).map((h) => h.map(T))] })) : null,
      manual: (x.zoneParts || []).filter((z) => +z.area > 0).length > 1 && !x.zoneRings,
    }));
    const zs = new Set(); for (const x of P) { zs.add(x.zone); if (x.zr) x.zr.forEach((z) => zs.add(z.zone)); }
    const manual = P.some((x) => x.manual);
    if (zs.size < 2 && !manual) return null;
    const main = (p.site.zones && p.site.zones[0] && p.site.zones[0].zone) || p.site.zone;
    const at = (q) => {
      for (const x of P) {
        if (!F.inside(q, x.ring)) continue;
        if (x.zr) { for (const z of x.zr) if (AP.ZoneGeo.inPoly(q, z.rings)) return z.zone; }
        return x.zone;
      }
      // 계획 경계가 필지 밖으로 조금 나간 곳: 가장 가까운 필지
      let best = null, bd = Infinity; for (const x of P) { const d = F.polyDist(q, x.ring); if (d < bd) { bd = d; best = x; } }
      return best ? best.zone : main;
    };
    return { at, P, zones: [...zs], manual };
  }
  const edgesOf = (r) => r.map((a, i) => {
    const b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const out = [dy / L, -dx / L]; // ccw → 바깥쪽 법선
    const az = (Math.atan2(out[0], out[1]) * 180 / Math.PI + 360) % 360;
    return { i, a, b, L, out, az, dir: F.dir8(az) };
  });
  /* 변마다 다른 거리로 안(+)/밖(-)으로 옮긴 다각형. 꼬이면 null */
  function offsetRing(r, ds) {
    const n = r.length;
    const L = r.map((a, i) => {
      const b = r[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return { p: [a[0] - dy / l * ds[i], a[1] + dx / l * ds[i]], v: [dx, dy] };
    });
    const out = [];
    for (let i = 0; i < n; i++) {
      const A = L[(i - 1 + n) % n], B = L[i];
      const den = A.v[0] * B.v[1] - A.v[1] * B.v[0];
      if (Math.abs(den) < 1e-9) { out.push([A.p[0] + A.v[0], A.p[1] + A.v[1]], B.p); continue; }
      const t = ((B.p[0] - A.p[0]) * B.v[1] - (B.p[1] - A.p[1]) * B.v[0]) / den;
      out.push([A.p[0] + A.v[0] * t, A.p[1] + A.v[1] * t]);
    }
    return F.area(out) > 0 ? out : null;
  }
  /* 도로 변 — 저장값이 없거나 경계가 바뀌었으면 가장 긴 변을 도로로 가정 */
  function roads(p, ring) {
    const g = settings(p), sig = ring.length + ':' + Math.round(Math.abs(F.area(ring)));
    if (!g.roads || g.roads.sig !== sig) {
      const E = edgesOf(ring), w = num(p.site.roadWidth) || 6;
      const longest = E.reduce((a, e) => (e.L > a.L ? e : a));
      g.roads = { sig, list: E.map((e) => ({ road: e.i === longest.i, w })), guessed: true };
    }
    return g.roads.list;
  }

  /* 소규모 건축물 용적률 한시 완화(서울 2·3종일반주거, 용도지역이 하나일 때) */
  function relaxFar(p) {
    const s = p.site, R = s.region === 'seoul' && AP.Law.value(p, 'relax.seoul');
    if (!R || !R.far[s.zone] || (s.zones || []).filter((z) => num(z.area) > 0).length > 1 || AP.Law.baseDate(p) > R.until) return null;
    return R.far[s.zone];
  }
  function relaxed(p) {
    const v = settings(p).up.relax && !settings(p).up.on ? relaxFar(p) : null; if (!v) return null;
    const c = JSON.parse(JSON.stringify(p)); c.plan.far = String(v); return c;
  }
  /* ── 역세권 활성화사업: 용도지역 상향 대안(서울특별시 운영기준) ───── */
  const RANK = { R1E: 1, R2E: 2, R1G: 3, R2G: 4, R3G: 5, RQ: 6, CN: 7, CG: 8, CC: 9 };
  function upzone(p) {
    const g = settings(p), up = g.up;
    if (!up.on || p.site.region !== 'seoul' || !RANK[up.to]) return null;
    const R = AP.Law.value(p, 'upzone.seoul');
    if (!R) return null;
    const ord = AP.Law.value(p, 'zoning.seoul') || {};
    const can = (z) => ['R2G', 'R3G', 'RQ', 'CN', 'CG'].includes(z) && RANK[z] < RANK[up.to];
    const map = (z) => (can(z) ? up.to : z);
    const s = p.site, parts = (s.zones || []).filter((z) => AP.zoneByCode(z.zone) && num(z.area) > 0);
    const src = parts.length ? parts : [{ zone: s.zone, area: num(s.siteArea) }];
    const low = R.low && R.low.gu.includes(s.sigungu), share = low ? R.low.share : R.share;
    const top = (up.cbd ? R.topCbd[up.to] : null) ?? R.top[up.to] ?? (ord[up.to] || {}).far;
    const rows = src.map((x) => {
      const a = num(x.area) || 0, from = x.zone, to = map(from);
      const base = (ord[from] || {}).far ?? R.base[from] ?? null;
      const inc = to !== from && base != null ? Math.max(0, top - base) : 0;
      return { from, to, area: a, base, top: to !== from ? top : base, inc, pub: a * inc / 100 * share / 100, rate: to !== from && top ? inc * share / 100 / top * 100 : 0 };
    });
    if (!rows.some((r) => r.inc > 0)) return null;
    // 같은 용도지역끼리 합친 대지(검토 엔진용 복사본)
    const merged = {}; for (const r of rows) merged[r.to] = (merged[r.to] || 0) + r.area;
    const c = JSON.parse(JSON.stringify(p));
    c.site.zones = Object.entries(merged).map(([zone, area]) => ({ zone, area: String(round(area)) }));
    c.site.zone = map(s.zone);
    return { p: c, map, rows, to: up.to, top, share, low, rent: !!up.rent, cbd: !!up.cbd, pub: rows.reduce((a, r) => a + r.pub, 0) };
  }
  /* 상업지역 주거복합(서울 조례 제50조·별표16): 지역별 주거용 연면적 상한, 주거 외 용도 비율 */
  function resCaps(Bs) {
    const p = Bs.p, d = Bs.d, seoul = p.site.region === 'seoul';
    const M = seoul ? AP.Law.value(p, 'mixed.seoul') : null;
    const parts = (d.parts || []).length ? d.parts : [];
    if (!M || !parts.some((z) => z.group === '상업')) return null;
    const rent = Bs.up ? Bs.up.rent : false, cbd = Bs.up ? Bs.up.cbd : false;
    const rf = (z) => { if (z.group !== '상업') return z.far; let v = M.resFar; if (rent) v = z.zone === 'CG' ? (cbd ? M.rent.CGcbd : M.rent.CG) : M.rent[z.zone] ?? v; return Math.min(v, z.far); };
    const k = Bs.siteEff / Math.max(1, Bs.siteOff);
    const by = {}; let tot = 0;
    for (const z of parts) { const a = (num(z.area) || Bs.siteOff) * k, g = a * rf(z) / 100; by[z.zone] = (by[z.zone] || 0) + g; tot += g; }
    return { by, tot, nonRes: M.nonRes, rent, rows: parts.map((z) => ({ zone: z.zone, name: z.name, group: z.group, far: z.far, resFar: rf(z), area: (num(z.area) || Bs.siteOff) * k })) };
  }

  /* 정북/정남으로 경계까지 거리와 만나는 변의 바깥 땅 높이(우리 대지 기준 m) */
  const hitDir = (x, y, ring, lvs, sg) => {
    let d = Infinity, lv = 0;
    for (let i = 0, n = ring.length; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      if ((a[0] > x) === (b[0] > x)) continue;
      const t = sg * (a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) - y);
      if (t >= -1e-9 && t < d) { d = t; lv = lvs[i] || 0; }
    }
    return [d, lv];
  };
  /* 기준선(이격한 다각형)의 변마다 가장 가까운 대지 변의 높이차 */
  const levelsOf = (ring, E, rd) => ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    let k = 0, w = Infinity; for (const e of E) { const c = Math.abs((e.b[0] - e.a[0]) / e.L * u[1] - (e.b[1] - e.a[1]) / e.L * u[0]), x = F.segDist(m, e.a, e.b) + c * 50; if (x < w) { w = x; k = e.i; } }
    return +rd[k].lv || 0;
  });
  /* ── 대지 격자(용도와 무관한 값) ─────────────── */
  function base(p) {
    const L = localRing(p);
    if (!L) return null;
    const ring = L.ring, E = edgesOf(ring), rd = roads(p, ring), g = settings(p);
    const UP = upzone(p);
    const rv = AP.Review.run(UP ? UP.p : relaxed(p) || p), d = rv.density || {};
    const area0 = Math.abs(F.area(ring));
    // 건축선 후퇴(도로 너비 4m 미만: 중심선에서 2m)
    const back = rd.map((r) => (r.road && +r.w > 0 && +r.w < 4 ? (4 - +r.w) / 2 : 0));
    const lineRing = back.some((v) => v > 0) ? offsetRing(ring, back) : ring;
    const backArea = lineRing ? Math.max(0, area0 - Math.abs(F.area(lineRing))) : back.reduce((a, v, i) => a + v * E[i].L, 0);
    const siteOff = rv.siteArea || area0;
    const siteEff = Math.max(1, siteOff - backArea);
    const kB = d.maxBuildingArea && rv.siteArea ? d.maxBuildingArea / rv.siteArea : null;
    const kF = d.maxGfaAbove && rv.siteArea ? d.maxGfaAbove / rv.siteArea : null;
    // 일조 기준선: 북쪽 도로는 반대편 경계(영 제86조 제6항), 공동주택 채광은 도로 중심선
    const sunRing = offsetRing(ring, rd.map((r) => (r.road ? -(+r.w || 0) : 0))) || ring;
    const lightRing = offsetRing(ring, rd.map((r) => (r.road ? -(+r.w || 0) / 2 : 0))) || ring;
    // 바깥 땅과 높이차 — 정북은 두 땅의 평균 지표면, 공동주택 채광은 우리 땅이 더 높을 때만 평균(영 제119조 제1항 제5호나목)
    const sunLv = levelsOf(sunRing, E, rd), lightLv = levelsOf(lightRing, E, rd);
    const sl = rv.height && rv.height.applies && !g.noSun ? rv.height.sunlight : null;
    // 용도지역이 둘 이상이면 칸마다 지역을 정함
    let ZG = zoneGeo(p, L.origin);
    if (ZG && UP) { const at0 = ZG.at, zs = [...new Set(ZG.zones.map(UP.map))]; ZG = zs.length > 1 ? Object.assign({}, ZG, { at: (q) => UP.map(at0(q)), zones: zs }) : null; }
    const zres = (z) => !!(AP.zoneByCode(z) || {}).residential; // 정북 일조: 전용·일반주거지역(건축법 제61조 제1항)
    const hLimit = rv.height && rv.height.limit ? rv.height.limit : null;
    // 격자 방향: 가장 긴 변에 맞춤
    const lg = E.reduce((a, e) => (e.L > a.L ? e : a));
    let th = Math.atan2(lg.b[1] - lg.a[1], lg.b[0] - lg.a[0]);
    th = ((th % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); if (th > Math.PI / 4) th -= Math.PI / 2;
    const c = Math.cos(th), s = Math.sin(th);
    const toW = (u, v) => [u * c - v * s, u * s + v * c], toL = (x, y) => [x * c + y * s, -x * s + y * c];
    const loc = ring.map(([x, y]) => toL(x, y)), [u0, v0, u1, v1] = bboxOf(loc);
    const step = Math.min(1, Math.max(0.25, Math.round(Math.sqrt(area0) / 100 * 4) / 4));
    const cells = [];
    const iu0 = Math.floor(u0 / step), iv0 = Math.floor(v0 / step);
    for (let iv = iv0; iv * step < v1; iv++) for (let iu = iu0; iu * step < u1; iu++) {
      const ua = iu * step, va = iv * step;
      const pts = [[ua, va], [ua + step, va], [ua + step, va + step], [ua, va + step], [ua + step / 2, va + step / 2]].map(([u, v]) => toW(u, v));
      if (!pts.every((q) => F.inside(q, ring))) continue;
      const de = new Float32Array(E.length);
      for (const e of E) { let m = Infinity; for (const q of pts) m = Math.min(m, F.segDist(q, e.a, e.b)); de[e.i] = m; }
      let hs = Infinity, hsH = Infinity, ds = Infinity, dl = 0;
      const z = ZG ? ZG.at(pts[4]) : (rv.zone && rv.zone.code);
      const zh = +g.zoneH[z] > 0 ? +g.zoneH[z] : Infinity;
      const sunHere = sl && (!ZG || zres(z));
      for (const q of pts) {
        if (sunHere) {
          const [d1, l1] = hitDir(q[0], q[1], sunRing, sunLv, 1), [d2, l2] = hitDir(q[0], q[1], lightRing, lightLv, 1);
          hs = Math.min(hs, PL.sunH(d1, sl) + l1 / 2); hsH = Math.min(hsH, PL.sunH(d2, sl) + l2 / 2); // 공동주택은 도로 중심선(영 제86조 제6항)
        }
        const [d3, l3] = hitDir(q[0], q[1], lightRing, lightLv, -1);
        if (d3 < ds) { ds = d3; dl = Math.min(0, l3); }
      }
      cells.push({ iu, iv, c: pts[4], de, hs: Math.min(hs, zh), hsH: Math.min(hsH, zh), sunH: hsH, zh, ds, dl, y: pts[4][1], z });
    }
    // 부분별 적용(제84조: 가장 작은 부분 330㎡ 초과) — 용도지역마다 건축면적·연면적 한도
    let zcap = null;
    if (ZG && !ZG.manual && d.mode === 'each' && (d.parts || []).length > 1) {
      const k = siteEff / Math.max(1, siteOff);
      zcap = {};
      for (const z of d.parts) zcap[z.zone] = { name: z.name, area: z.area * k, ba: z.area * k * z.bcr / 100, gfa: z.area * k * z.far / 100, bcr: z.bcr, far: z.far };
    }
    // 칸 수로 본 용도지역별 면적(그림·표 확인용)
    const zArea = {}; if (ZG) for (const c of cells) zArea[c.z] = (zArea[c.z] || 0) + step * step;
    const Bs = { p, rv, d, ring, E, rd, back, lineRing, backArea, siteOff, siteEff, area0, approx: L.approx, src: L.src, sl, hLimit, th, toW, toL, step, cells, sunRing, lightRing, lightLv, sunLv, levels: rd.map((r) => +r.lv || 0),
      maxBA: kB != null ? siteEff * kB : null, maxGfa: kF != null ? siteEff * kF : null, kB, kF, ZG, zcap, zArea, origin: L.origin, up: UP };
    Bs.res = resCaps(Bs);
    return Bs;
  }

  /* 대지 안의 공지 — 용도 구분 */
  function setbackKind(sc, ctx) {
    if (sc.id === 'apt' || sc.mix) return 'apt';
    if (sc.id === 'mh') return ctx.rowh ? 'rowh' : 'mh';
    if (ctx.big) return 'big';
    return 'other';
  }
  function setbacks(Bs, sc, ctx) {
    const rule = AP.Law.value(Bs.p, Bs.p.site.region === 'seoul' ? 'setback.seoul' : 'setback.law') || AP.Law.value(Bs.p, 'setback.law');
    const z = Bs.rv.zone, commercial = z && z.group === '상업';
    const k = setbackKind(sc, ctx);
    const road = rule.road[k] || 0;
    let adj = rule.adj[k] ?? rule.adj.other;
    if (commercial && k !== 'other') adj = rule.adj.other; // 인접 대지경계선 기준은 상업지역 제외
    if (z && /E$/.test(z.code) && k !== 'apt' && k !== 'rowh' && k !== 'mh') adj = Math.max(adj, rule.adj.excl);
    return { kind: k, road, adj, ds: Bs.rd.map((r, i) => (r.road ? Bs.back[i] + road : adj)) };
  }

  /* ── 코어 산정 ─────────────────────────────────── */
  function stairLen(fh) { const risers = Math.ceil(fh / 0.175); return 2 * 1.2 + Math.ceil(risers / 2) * 0.26 + 0.4; }
  function coreSpec(sc, o, Bs) {
    const R = AP.Law.value(Bs.p, 'core.law');
    const housing = !!sc.housing, offi = sc.kind === 'offi';
    const N = o.N, fh = o.fhMax;
    const notes = [];
    // 계단 종류
    let type = 'direct';
    if (N >= (housing ? R.specialHousing : R.special) || o.NB >= 3) type = 'special';
    else if (N >= R.escape || o.NB >= 2) type = 'escape';
    const typeName = { direct: '직통계단', escape: '피난계단', special: '특별피난계단' }[type];
    // 2개소 — 3층 이상 층 거실 바닥면적
    const thr = housing || offi ? R.twoStairHousing : sc.two || R.twoStair;
    const roomMax = Math.max(0, ...o.floors.filter((f) => f.k >= 3).map((f) => f.room || 0));
    let stairs = 1;
    const fewUnits = housing && o.unitsPerCore <= 4;
    if (N >= 3 && roomMax >= thr && !fewUnits) { stairs = 2; notes.push(`3층 이상 층 거실 ${fmt(roomMax, 0)}㎡ ≥ ${thr}㎡ → 직통계단 2개소(영 제34조 제2항)`); }
    else if (fewUnits && N >= 3 && roomMax >= thr) notes.push('공동주택 층당 4세대 이하(계단실형) — 직통계단 1개소 가능(영 제34조 제2항 단서)');
    // 승강기
    const gfaAll = o.gfaTotal;
    let ev = 0, evWhy = '';
    const A6 = o.floors.filter((f) => f.k >= 6).reduce((a, f) => a + (f.room || 0), 0);
    if (N >= R.evFloors && gfaAll >= R.evGfa) {
      if (housing) { ev = 1; evWhy = '6층 이상 공동주택 — 계단실마다 1대(주택건설기준 제15조)'; }
      else {
        const busy = sc.use === 'off' || sc.use === 'hotel';
        ev = 1 + Math.ceil(Math.max(0, A6 - 3000) / (busy ? 2000 : 3000));
        evWhy = `6층 이상 거실 ${fmt(A6, 0)}㎡ — ${busy ? '업무: 3천㎡ 초과 2천㎡마다 1대' : '3천㎡ 초과 3천㎡마다 1대'}(설비규칙 별표1의2)`;
      }
    } else if (N >= 4) { ev = 1; evWhy = '법정 의무 아님(6층 미만 또는 연면적 2천㎡ 미만) — 4층 이상이라 1대 권장'; }
    let emerg = 0;
    if (o.height > R.emergH) {
      const A31 = Math.max(0, ...o.floors.filter((f) => f.top - f.fh >= R.emergH - 1e-6 || f.top > R.emergH).map((f) => f.area));
      emerg = A31 <= R.emergA ? 1 : 1 + Math.ceil((A31 - R.emergA) / R.emergStep);
      notes.push(`높이 ${fmt(o.height, 1)}m > 31m — 비상용 승강기 ${emerg}대(승용 겸용, 승강장 6㎡ 이상, 법 제64조 제2항·영 제90조)`);
    }
    const evTot = Math.max(ev, emerg);
    // 면적(코어 하나 기준)
    const sL = stairLen(fh), stairA = 2.8 * sL + (type === 'special' ? 3 : 0);
    const shaftA = 2.6 * 2.5;
    const hall = evTot ? Math.max(emerg ? 6 : 4, evTot * 2.6 * 1.8) : 0;
    const plate = Math.max(...o.floors.map((f) => f.area));
    const wc = sc.housing ? 0 : Math.max(10, plate * (sc.wh || sc.id === 'fac' ? 0.008 : isU(sc) ? 0.012 : 0.03));
    const duct = Math.max(3, plate * 0.015);
    const lobby = housing ? 4 : 0;
    const main = { stairs: 1, ev: evTot, area: stairA + evTot * shaftA + hall + wc + duct + lobby,
      parts: [[`${typeName} 1`, stairA], ...(evTot ? [[`승강기 ${evTot}대(${emerg ? '비상용 겸용' : '승용'})`, evTot * shaftA], ['승강장·홀', hall]] : []), ...(wc ? [['화장실', wc]] : []), ['설비 샤프트', duct], ...(lobby ? [['계단실 홀', lobby]] : [])] };
    const sub = { stairs: 1, ev: 0, area: stairA + 1.5, parts: [[`${typeName} 2`, stairA], ['전실·통로', 1.5]] };
    return { type, typeName, stairs, ev, emerg, evTot, evWhy, notes, main, sub, sL, walk: housing && N >= 16 ? R.walkHousing16 : R.walk };
  }

  /* 사각형 배치: 셀 집합(키 iu:iv) 안에 a×b칸 사각형이 들어가는 위치 — 점수 최대 */
  function placeRect(set, a, b, score) {
    let best = null;
    const keys = [...set.keys()].map((k) => k.split(':').map(Number));
    if (!keys.length) return null;
    const us = keys.map((k) => k[0]), vs = keys.map((k) => k[1]);
    const U0 = Math.min(...us), U1 = Math.max(...us), V0 = Math.min(...vs), V1 = Math.max(...vs);
    const W = U1 - U0 + 1, H = V1 - V0 + 1;
    const P = new Int32Array((W + 1) * (H + 1));
    for (const [u, v] of keys) P[(v - V0 + 1) * (W + 1) + (u - U0 + 1)] = 1;
    for (let j = 1; j <= H; j++) for (let i = 1; i <= W; i++) P[j * (W + 1) + i] += P[(j - 1) * (W + 1) + i] + P[j * (W + 1) + i - 1] - P[(j - 1) * (W + 1) + i - 1];
    const sum = (i0, j0, i1, j1) => P[j1 * (W + 1) + i1] - P[j0 * (W + 1) + i1] - P[j1 * (W + 1) + i0] + P[j0 * (W + 1) + i0];
    for (const [aa, bb] of [[a, b], [b, a]]) {
      if (aa > W || bb > H) continue;
      for (let j = 0; j + bb <= H; j++) for (let i = 0; i + aa <= W; i++) {
        if (sum(i, j, i + aa, j + bb) !== aa * bb) continue;
        const r = [U0 + i, V0 + j, U0 + i + aa, V0 + j + bb];
        const sc = score(r);
        if (!best || sc > best.s) best = { r, s: sc };
      }
    }
    return best ? best.r : null;
  }

  /* 칸 목록 → 칸 단위 사각형으로 묶기 */
  function boxes(list) {
    const rows = new Map();
    for (const c of list) { if (!rows.has(c.iv)) rows.set(c.iv, []); rows.get(c.iv).push(c.iu); }
    const ys = [...rows.keys()].sort((a, b) => a - b), open = new Map(), out = [];
    let prev = null;
    for (const iv of ys) {
      const xs = rows.get(iv).sort((a, b) => a - b), runs = [];
      for (let i = 0; i < xs.length;) { let j = i; while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++; runs.push([xs[i], xs[j]]); i = j + 1; }
      const now = new Map();
      for (const [a, b] of runs) {
        const k = a + ':' + b, o = prev === iv - 1 ? open.get(k) : null;
        if (o) { o[3] = iv; now.set(k, o); } else { const r = [a, iv, b, iv]; out.push(r); now.set(k, r); }
      }
      open.clear(); for (const [k, v] of now) open.set(k, v);
      prev = iv;
    }
    return out.map(([a, c, b, d]) => [a, c, b + 1, d + 1]); // [iu0, iv0, iu1, iv1) 칸 단위
  }

  /* ── 한 용도의 최대 배치안 ───────────────────── */
  function scheme(Bs, sc, ctx = {}) {
    // 주상복합: 저층 근린생활 층수를 바꿔 가며 연면적이 가장 큰 안(같으면 주거가 많은 안)
    if (sc.mix && ctx.pod == null) {
      const fix = +settings(Bs.p).opt.mix.pod;
      if (fix >= 1) return scheme(Bs, sc, Object.assign({}, ctx, { pod: Math.round(fix) }));
      if (ctx.ori === 'wing') { // 꺾임 판: 저층부를 바꿔 본 안 중 연면적이 최대치의 95% 이상이면 세대가 많은 안(위층 상가는 쓰임이 적음)
        const all = []; for (let pod = 1; pod <= 7; pod++) all.push(scheme(Bs, sc, Object.assign({}, ctx, { pod })));
        const oks = all.filter((r) => r.ok); if (!oks.length) return all[0];
        const top = Math.max(...oks.map((r) => r.gfa));
        return oks.filter((r) => r.gfa >= top * 0.95).reduce((a, r) => (r.units > a.units ? r : a));
      }
      let best = null, worse = 0;
      for (let pod = 1; pod <= 8; pod++) {
        const r = scheme(Bs, sc, Object.assign({}, ctx, { pod }));
        const better = !best || (r.ok && !best.ok) || (r.ok === best.ok && ((r.gfa || 0) > (best.gfa || 0) + 0.5 || (Math.abs((r.gfa || 0) - (best.gfa || 0)) <= 0.5 && (r.houseA || 0) > (best.houseA || 0))));
        if (better) { best = r; worse = 0; } else if (++worse >= 2) break;
      }
      return best;
    }
    const g = settings(Bs.p), o = g.opt[sc.id], rv = Bs.rv;
    const res = { sc, id: sc.id, name: sc.name, ok: true, issues: [], notes: [], laws: [] };
    // 용도 허용(제84조: 가중평균이면 가장 넓은 부분, 각각 적용이면 모든 부분)
    const zs = (Bs.d.parts || []).length > 1 ? (Bs.d.mode === 'avg' ? [Bs.d.parts.slice().sort((a, b) => b.area - a.area)[0].zone] : Bs.d.parts.map((z) => z.zone)) : [rv.zone && rv.zone.code];
    const uses = [sc.use, sc.ground === 'n2' ? 'n2' : null].filter(Boolean);
    const noZone = new Set();
    const seoulCom = (z) => Bs.p.site.region === 'seoul' && (AP.zoneByCode(z) || {}).group === '상업';
    for (const u of uses) for (const z of zs) {
      let st = AP.useStatus(z, u);
      // 서울 상업지역: 공동주택은 주거 외 용도와 복합한 주거복합건물만(조례 별표8~10·16)
      if (sc.housing && !sc.mix && AP.isHousing(u) && seoulCom(z)) {
        st = 'X';
        res.notes.push(`${AP.zoneByCode(z).name}: 공동주택만으로는 건축 불가 — 주거 외 용도 ${(AP.Law.value(Bs.p, 'mixed.seoul') || {}).nonRes || 10}% 이상 복합(주상복합 안 참고, 서울시 도시계획 조례 별표9 제1호나목·별표16)`);
        if (Bs.zcap && Bs.zcap[z]) { noZone.add(z); continue; }
        res.ok = false; res.issues.push(`${AP.zoneByCode(z).name}에서 공동주택 단독 불허(주거복합만 가능)`); continue;
      }
      if (st === 'X') {
        // 부분별 적용이고 지역 도형이 있으면 그 지역에만 짓지 않음, 아니면 안 됨
        if (Bs.zcap && Bs.zcap[z]) { noZone.add(z); res.notes.push(`${AP.zoneByCode(z).name}에서 ${AP.useByCode(u).name} 불허 — 그 부분에는 건물을 두지 않음(국토계획법 제84조)`); }
        else { res.ok = false; res.issues.push(`${AP.zoneByCode(z).name}에서 ${AP.useByCode(u).name} 불허`); }
      }
      else if (st === 'C') res.notes.push(`${AP.zoneByCode(z).name}: ${AP.useByCode(u).name}은 조례·조건부 허용 — 세부 용도·규모 확인`);
    }
    if (noZone.size) {
      const zc = {}; for (const [z, v] of Object.entries(Bs.zcap)) zc[z] = noZone.has(z) ? Object.assign({}, v, { ba: 0, gfa: 0 }) : v;
      if (Object.values(zc).every((v) => !v.ba)) { res.ok = false; res.issues.push('모든 용도지역 부분에서 불허'); return res; }
      Bs = Object.assign(Object.create(Bs), { zcap: zc, maxBA: Object.values(zc).reduce((a, v) => a + v.ba, 0), maxGfa: Object.values(zc).reduce((a, v) => a + v.gfa, 0) });
    }
    if (Bs.ZG) {
      res.laws.push(`용도지역 ${Bs.ZG.zones.map((z) => (AP.zoneByCode(z) || {}).name || z).join('·')}: 칸마다 지역을 구분 — 정북 일조는 전용·일반주거지역 부분에만(건축법 제61조 제1항), 공동주택 채광은 지역 기준`);
      if (Bs.zcap) res.laws.push(`가장 작은 부분 330㎡ 초과 — 건폐율·용적률을 부분별로 각각 적용: ${Object.values(Bs.zcap).map((v) => `${v.name} 건축면적 ${fmt(v.ba, 1)}㎡·연면적 ${fmt(v.gfa, 1)}㎡ 이하`).join(', ')}(국토계획법 제84조 제1항)`);
      if (Bs.ZG.manual) res.notes.push('필지 안 용도지역 면적을 직접 입력한 필지는 도형이 없어 필지 전체를 넓은 쪽 지역으로 보고 배치했습니다 — 01에서 [도형으로 다시]를 누르면 정확히 나눕니다.');
    }
    if (!Bs.maxBA || !Bs.maxGfa) { res.ok = false; res.issues.push('건폐율·용적률을 정할 수 없음(용도지역·대지면적 확인)'); return res; }
    if (sc.maxA && Bs.maxGfa > sc.maxA) { Bs = Object.assign(Object.create(Bs), { maxGfa: sc.maxA }); res.notes.push(`${sc.short}: 주택 바닥면적 합계 ${fmt(sc.maxA)}㎡ 이하(건축법 시행령 별표1)`); }
    const fh0 = Math.max(2.4, +o.fh0 || sc.fh0), fh = Math.max(2.4, +o.fh || sc.fh), unit = +o.unit || sc.unit || 0;
    const tops = []; for (let k = 1; k <= 80; k++) tops.push(fh0 + (k - 1) * fh + (+g.parapet || 0));
    let cap = 80;
    if (rv.zone && rv.zone.code === 'R1G') { cap = 4; res.laws.push('제1종일반주거지역 4층 이하(국토계획법 시행령 별표4)'); }
    if (sc.maxN) { cap = Math.min(cap, sc.maxN); res.notes.push(`${sc.short} ${sc.maxN}층까지만 봄 — ${sc.wh ? '더 올리려면 층마다 트럭이 올라가는 경사로가 필요해 대지와 공사비가 크게 늘어남' : '이 용도는 더 높이면 쓰임이 떨어진다고 봄(통상값)'}`); }
    if (sc.houseFloors) cap = Math.min(cap, sc.houseFloors + (sc.ground === 'pilotis' ? 1 : 0));
    if (ctx.capN) cap = Math.min(cap, ctx.capN);
    const sb = setbacks(Bs, sc, ctx);
    if (sc.yard) { // 하역 마당: 가장 넓은(같으면 긴) 도로 쪽에 트럭이 꺾어 대는 깊이를 비움
      const e = Bs.E.filter((x) => Bs.rd[x.i].road).sort((a, b) => (+Bs.rd[b.i].w || 0) - (+Bs.rd[a.i].w || 0) || b.L - a.L)[0];
      if (e) { sb.ds[e.i] = Math.max(sb.ds[e.i], sc.yard); res.yard = { e: e.i, d: sc.yard }; res.notes.push(`${e.i + 1}번 도로 쪽 ${sc.yard}m를 하역 마당으로 비움(대형 트럭 회전·접안 — 통상값 가정, 차종에 맞춰 확인)`); }
    }
    res.setback = sb;
    const light = sc.id === 'apt' || sc.mix || (sc.id === 'mh' && ctx.rowh);
    const LR = AP.Law.value(Bs.p, 'housing.light');
    const kL = rv.zone && (rv.zone.code === 'RQ' || rv.zone.code === 'CN') ? LR.ratioRQ : LR.ratio;
    const commercial = rv.zone && rv.zone.group === '상업';
    const step = Bs.step, cellA = step * step;
    // 칸마다 가능한 층수
    const cand = [], TW = ctx.ori === 'cross' || ctx.ori === 'combo';
    for (const c of Bs.cells) {
      let okc = true;
      for (let i = 0; i < sb.ds.length; i++) if (c.de[i] < sb.ds[i] - 1e-6) { okc = false; break; }
      if (!okc) continue;
      let h = Math.min(sc.housing ? c.hsH : c.hs, Bs.hLimit || Infinity);
      if (light && !TW) { // 십자형은 날개마다 창이 난 세 면으로 따로 계산
        // 공동주택 채광 높이: 칸이 속한 용도지역 기준(상업지역 제외, 준주거·근린상업 4배)
        const zc = AP.zoneByCode(c.z) || rv.zone || {};
        const k = zc.code === 'RQ' || zc.code === 'CN' ? LR.ratioRQ : LR.ratio;
        if (zc.group !== '상업') h = Math.min(h, k * c.ds + c.dl / 2);
      }
      let n = 0; while (n < cap && tops[n] <= h + 1e-6) n++;
      if (n >= 1) cand.push({ c, n });
    }
    if (!cand.length) { res.ok = false; res.issues.push('이격 거리·일조 기준을 지키면 건축 가능한 땅이 없음'); return res; }
    res.buildable = cand.length * cellA;
    const pil = sc.ground === 'pilotis';
    const M = sc.id === 'apt' ? (TW ? towerMass : slabMass)(Bs, sc, res, cand, { tops, cap, fh, fh0, ctx, o }) : cellMass(Bs, sc, res, cand, { tops, cap, fh, fh0, unit, ctx, pil });
    if (M && M.redo) return scheme(Bs, sc, M.redo);
    if (!M) { res.ok = false; if (!res.issues.length) res.issues.push('배치안을 만들 수 없음'); return res; }
    const { floors, spec, gfa } = M, ba = res.ba;
    // 용도지역별 사용량(표시·검증)
    if (Bs.ZG) {
      const zu = res.zoneUse = {}, add = (z, a, g) => { const u = zu[z] = zu[z] || { ba: 0, gfa: 0 }; u.ba += a; u.gfa += g; };
      if (res.dongs) for (const d of res.dongs) for (const m of d.mods) { const a = (m.rect[2] - m.rect[0]) * (m.rect[3] - m.rect[1]); for (const [z, f] of Object.entries(zfOf(Bs, m))) add(z, m.f0 ? 0 : a * f, a * f * (m.nf ?? m.floors)); }
      else for (const f of floors) for (const x of f.cells) add(x.c.z, f.k === 1 ? Bs.step * Bs.step : 0, f.pil ? 0 : Bs.step * Bs.step);
      if (Bs.zcap) for (const [z, v] of Object.entries(Bs.zcap)) { const u = zu[z]; if (u && (u.ba > v.ba + 0.5 || u.gfa > v.gfa + 0.5)) res.issues.push(`${v.name} 부분 한도 초과(건축면적 ${fmt(u.ba, 1)}/${fmt(v.ba, 1)}, 연면적 ${fmt(u.gfa, 1)}/${fmt(v.gfa, 1)}㎡)`); }
    }
    // 이격·일조 근거
    res.laws.push(`대지 안의 공지: 건축선 ${fmt(sb.road, 1)}m · 인접 대지경계선 ${fmt(sb.adj, 1)}m (${{ apt: '아파트', rowh: '연립주택', mh: '다세대주택', big: '다중이용 등', other: '그 밖의 건축물' }[sb.kind]})`);
    if (Bs.levels.some((v) => v)) res.laws.push('땅 높이차: 정북 일조는 옆 땅과의 평균 지표면, 공동주택 채광은 우리 땅이 더 높을 때 평균 지표면에서 높이를 잼(영 제119조 제1항 제5호나목 — 원문 대조 필요)');
    if (Bs.sl && sc.housing && Bs.rd.some((x) => x.road)) res.laws.push('정북에 도로가 있으면 공동주택은 도로 중심선, 그 밖은 반대편 경계를 인접 대지경계선으로 봄(영 제86조 제6항)');
    if (Bs.sl) res.laws.push(`정북 일조: ${Bs.sl.h}m 이하 ${Bs.sl.near}m, 초과 부분 높이의 1/${Math.round(1 / Bs.sl.ratio)} 이상`);
    if (light && !commercial && !TW) res.laws.push(`공동주택 채광: 남측 인접 경계까지 거리의 ${kL}배 이하 높이`);
    if (Bs.hLimit) res.laws.push(`높이 제한 ${fmt(Bs.hLimit, 1)}m`);
    if (pil) res.laws.push('1층 필로티(주차) — 주택 층수·용적률 산정에서 제외(건축법 시행령 별표1, 제119조)');
    // 법정 주차 · 지하 · 조경
    res.plan = planOf(Bs, res);
    res.parkReq = parkReq(Bs.p, res.plan);
    res.gfaBelow = 0;
    const ls = rv.landscape || {};
    const lsReq = Bs.p.site.region === 'seoul' && Bs.siteOff >= 200 ? Bs.siteOff * (((AP.Law.value(Bs.p, 'landscape.seoul').steps.find((x) => gfa >= x.gfa)) || { ratio: 0 }).ratio) / 100 : ls.area || 0;
    res.landscape = { req: lsReq, open: Bs.area0 - ba };
    if (res.landscape.open < lsReq) res.issues.push(`조경 ${fmt(lsReq, 1)}㎡ 필요 — 건물 밖 땅 ${fmt(res.landscape.open, 1)}㎡(옥상 조경 인정분 검토)`);
    // 공개 공지
    if (Bs.p.site.region === 'seoul' && (sc.use === 'off' || sc.kind === 'offi')) {
      const os = AP.Law.value(Bs.p, 'openspace.seoul'), zc = rv.zone && rv.zone.code;
      const zOK = ['R1G', 'R2G', 'R3G', 'RQ', 'CC', 'CG', 'CN', 'CD', 'IQ'].includes(zc);
      const ua = floors.filter((f) => f.use === sc.use).reduce((a, f) => a + f.area, 0);
      if (zOK && ua >= os.gfa) { const st = os.steps.find((x) => gfa >= x.gfa) || os.steps[os.steps.length - 1]; res.openSpace = Bs.siteOff * st.ratio / 100; res.notes.push(`공개 공지 ${fmt(res.openSpace, 1)}㎡(대지의 ${st.ratio}%) 확보 대상 — 확보 시 용적률·높이 완화 검토(건축법 제43조)`); }
    }
    res.notes.push(...spec.notes);
    return res;
  }
  /* 아파트: 판상형 동 배치(계단실형 2세대 모듈, 인동 간격) */
  const parseMix = (txt) => String(txt || '').split(/[,\s/]+/).map((x) => parseFloat(x)).filter((v) => v >= 20 && v <= 200).map((excl) => ({ name: `${Math.round(excl)}㎡`, excl, depth: AP.SPHousing.depthOf(excl) }));
  function slabMass(Bs, sc, res, cand, P) {
    const { tops, cap, fh, fh0, o } = P;
    const types = parseMix(o.mix);
    if (!types.length) types.push({ name: `${o.unit || 84}㎡`, excl: +o.unit || 84, depth: AP.SPHousing.depthOf(+o.unit || 84) });
    const zOff = Bs.zcap ? (z) => !(Bs.zcap[z] && Bs.zcap[z].ba > 0) : () => false; // 불허 지역 칸에는 처음부터 놓지 않음
    const nmap = new Map(cand.filter((x) => !zOff(x.c.z)).map((x) => [x.c.iu + ':' + x.c.iv, x.n]));
    const L = AP.SPHousing.layout(Bs, nmap, { tops, cap, minF: 5, types, maxBA: Bs.maxBA, maxGfa: Bs.maxGfa, fh });
    if (!L || !L.dongs.length) { res.ok = false; res.issues.push('5개 층 이상 아파트 동을 놓을 수 없음 — 일조·채광·이격·인동 간격을 지키면 대지가 부족'); return null; }
    if (Bs.zcap) zoneTrimSlab(Bs, L, res);
    if (!L.dongs.length) { res.ok = false; res.issues.push('용도지역 부분별 한도 안에 아파트 동을 놓을 수 없음'); return null; }
    const st = Bs.step, D = L.D, cd = L.core;
    const mods = L.dongs.flatMap((d) => d.mods.map((m) => Object.assign(m, { dong: d })));
    const maxF = Math.max(...mods.map((m) => m.floors));
    const W = (m) => (m.u1 - m.u0) * st, coreArea = cd.W * cd.D;
    const floors = [];
    for (let k = 1; k <= maxF; k++) {
      const ms = mods.filter((m) => m.floors >= k);
      const area = ms.reduce((a, m) => a + W(m) * D, 0), core = ms.length * coreArea;
      const units = ms.reduce((a, m) => a + m.tpl.n, 0), excl = ms.reduce((a, m) => a + m.tpl.a.excl + (m.tpl.b ? m.tpl.b.excl : 0), 0);
      floors.push({ k, use: 'apt', area, gfa: area, core, corr: 0, room: area - core, units, excl, fh: k === 1 ? fh0 : fh, top: tops[k - 1], cells: [], mods: ms });
    }
    const rectW = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([u, v]) => Bs.toW(u, v));
    const sL = cd.D - 0.6;
    const spec = coreSpec(sc, { N: maxF, NB: 1, fhMax: Math.max(fh0, fh), floors, gfaTotal: L.gfa * 1.3, height: tops[maxF - 1], unitsPerCore: 2 }, Bs);
    const parts = [[`${spec.typeName}`, 2.8 * sL], ...(cd.ev ? [[`승강기 1대${cd.emerg ? '(비상용 겸용)' : ''}`, 2.6 * 2.5]] : []), ['계단실 홀·전실', Math.max(0, coreArea - 2.8 * sL - (cd.ev ? 6.5 : 0))]];
    const cores = mods.map((m) => ({ ring: rectW(m.core), cw: Bs.toW((m.core[0] + m.core[2]) / 2, (m.core[1] + m.core[3]) / 2), area: coreArea, stair: true, main: true, parts, ev: cd.ev ? 1 : 0, dong: m.dong.no, mod: m }));
    let units = 0, excl = 0, small = 0;
    for (const m of mods) for (const t of [m.tpl.a, m.tpl.b].filter(Boolean)) { units += m.floors; excl += m.floors * t.excl; if (t.excl <= 60) small += m.floors; }
    // 세대 안 가장 먼 곳에서 계단실 출입구(코어 남쪽 면 가운데)까지
    let walk = 0;
    for (const m of mods) { const door = [(m.core[0] + m.core[2]) / 2, m.core[1]]; for (const un of m.units) for (const q of un.poly) walk = Math.max(walk, Math.abs(q[0] - door[0]) + Math.abs(q[1] - door[1])); }
    res.walk = walk;
    res.type = '아파트';
    Object.assign(res, { step: st, cellA: st * st, fh0, fh, unit: units ? excl / units : 0, floors, N: maxF, cores, coreA: cores.length * coreArea, spec, ba: L.ba, gfa: L.gfa, height: tops[maxF - 1],
      units, excl, small, bcr: L.ba / Bs.siteEff * 100, far: L.gfa / Bs.siteEff * 100, houseA: L.gfa, dongs: L.dongs, slab: L, byType: L.byType, types });
    const gr = AP.Law.value(Bs.p, 'housing.gap');
    res.laws.push(`동 사이 거리(인동 간격): 남쪽 동이 낮으면 높은 동 ${gr.high}H·낮은 동 ${gr.low}H, 아니면 ${gr.a}H 이상 · 측벽 ${gr.sideSide}m(영 제86조 제3항 제2호)`);
    res.laws.push(`판상형 계단실형 — 코어당 층마다 2세대(직통계단 1개소, 영 제34조 제2항 단서), 동 깊이 ${fmt(D, 1)}m`);
    return { floors, spec, gfa: L.gfa };
  }
  /* 아파트: 탑상(코어 1 + 날개, 날개마다 층수). ctx.ori 'combo'면 59㎡급 판상 결합·펜트하우스까지 */
  const WN = (m) => { const s = m.south, e = m.east; return Math.abs(s) >= Math.abs(e) ? (s > 0 ? '남' : '북') : e > 0 ? '동' : '서'; };
  function towerMass(Bs, sc, res, cand, P) {
    const { tops, cap, fh, fh0, o, ctx } = P, combo = ctx.ori === 'combo', pil = o.pil !== false;
    const types = parseMix(o.mix);
    if (!types.length) types.push({ name: `${o.unit || 84}㎡`, excl: +o.unit || 84 });
    const zOff = Bs.zcap ? (z) => !(Bs.zcap[z] && Bs.zcap[z].ba > 0) : () => false;
    const okC = cand.filter((x) => !zOff(x.c.z)), kc = (x) => x.c.iu + ':' + x.c.iv, nmap = new Map(okC.map((x) => [kc(x), x.n])), cmap = new Map(okC.map((x) => [kc(x), x.c]));
    const LR = AP.Law.value(Bs.p, 'housing.light');
    const zAt = (u, v) => AP.zoneByCode(Bs.ZG ? Bs.ZG.at(Bs.toW(u, v)) : (Bs.rv.zone || {}).code) || Bs.rv.zone || {};
    const lightK = (u, v) => { const z = zAt(u, v); return z.group === '상업' ? 0 : z.code === 'RQ' || z.code === 'CN' ? LR.ratioRQ : LR.ratio; };
    // 바깥 땅이 1.5m 이상 낮은 변 — 그 높이까지 지반을 내린 동도 후보로
    const lows = o.low === false ? [] : [...new Set(Bs.levels.filter((v) => v <= -1.5).map((v) => Math.min(12, -v)))].sort((a, b) => b - a).slice(0, 2);
    const nAt = (iu, iv, gd) => { const c = cmap.get(iu + ':' + iv); if (!c) return 0; const h = Math.min(c.sunH + gd / 2, c.zh, Bs.hLimit || Infinity); let n = 0; while (n < cap && tops[n] <= h + 1e-6) n++; return n; };
    const nearLow = (u, v, gd) => { const q = Bs.toW(u, v); return Bs.E.some((e) => Bs.levels[e.i] <= -gd + 0.01 && F.segDist(q, e.a, e.b) < 45); };
    const L = AP.SPTower.layout(Bs, nmap, { tops, cap, minF: 5, types, maxBA: Bs.maxBA, maxGfa: Bs.maxGfa, lightK, fh0, pil, combo, lows, nAt, nearLow, levelAt: (i) => (i < 0 ? 0 : Bs.lightLv[i] || 0), pent: combo && !Bs.zcap && (o.pent === 'on' || (o.pent !== 'off' && Bs.maxGfa >= 30000)) });
    if (L && Bs.zcap) zoneTrimSlab(Bs, L, res);
    if (!L || !L.dongs.length) { res.ok = false; res.issues.push('탑상 동(약 30m × 30m)을 5개 층 이상으로 놓을 자리가 없음'); return null; }
    const A = (m) => AP.SPTower.area(m.rect), o0 = Bs.toW(0, 0);
    const mods = L.dongs.flatMap((d) => d.mods.map((m) => Object.assign(m, { dong: d })));
    const wings = mods.filter((m) => m.wing), hubs = mods.filter((m) => m.hubMod), maxF = Math.max(...mods.map((m) => m.floors));
    const floors = [];
    for (let k = 1; k <= maxF; k++) {
      const ms = mods.filter((m) => m.floors >= k && (m.f0 || 1) <= k), ws = ms.filter((m) => m.wing), pl = pil && k === 1;
      const area = ms.reduce((a, m) => a + A(m), 0), core = ms.filter((m) => m.hubMod).reduce((a, m) => a + A(m), 0);
      const units = pl ? 0 : ws.reduce((a, m) => a + m.tpl.n, 0), excl = pl ? 0 : ws.reduce((a, m) => a + (m.tpl.a ? m.tpl.a.excl * m.tpl.n : 0), 0);
      floors.push({ k, use: pl ? 'pilotis' : 'apt', pil: pl || undefined, area, gfa: pl ? core : area, core, corr: 0, room: pl ? 0 : area - core, units, excl, fh: k === 1 ? fh0 : fh, top: tops[k - 1], cells: [], mods: ms });
    }
    const rectW = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([u, v]) => Bs.toW(u, v));
    const spec = coreSpec(sc, { N: maxF, NB: 1, fhMax: Math.max(fh0, fh), floors, gfaTotal: L.gfa * 1.3, height: tops[maxF - 1], unitsPerCore: 4 }, Bs);
    const evOf = (m) => (m.hub4 && m.floors >= 16 ? 2 : m.floors >= 4 ? 1 : 0); // 층당 3세대 이상 22층부터 2대 의무, 16층부터 2대로 계획
    const cores = hubs.map((m) => { const ev = evOf(m), sA = 2.8 * spec.sL; return { ring: rectW(m.core), cw: Bs.toW((m.core[0] + m.core[2]) / 2, (m.core[1] + m.core[3]) / 2), area: A(m), stair: true, main: true, ev, dong: m.dong.no, mod: m,
      parts: [[spec.typeName, sA], ...(ev ? [[`승강기 ${ev}대${tops[m.floors - 1] > 31 ? '(1대 비상용 겸용)' : ''}`, ev * 2.6 * 2.5]] : []), ['홀·전실·설비 샤프트', Math.max(0, A(m) - sA - ev * 6.5)]] }; });
    let units = 0, excl = 0, small = 0, walk = 0;
    for (const m of wings) {
      if (m.tpl.a) { const n = m.nf * m.tpl.n; units += n; excl += n * m.tpl.a.excl; if (m.tpl.a.excl <= 60) small += n; }
      const door = m.slab ? [(m.hub[0] + m.hub[2]) / 2, (m.hub[1] + m.hub[3]) / 2] : AP.SPTower.door(m.hub);
      for (const un of m.units) for (const q of un.poly) walk = Math.max(walk, Math.abs(q[0] - door[0]) + Math.abs(q[1] - door[1]));
    }
    res.walk = walk; res.type = '아파트';
    if (maxF >= 6) spec.evWhy = '6층 이상 공동주택은 계단실마다 1대, 층당 3세대 이상 조합이 22층 이상이면 2대(주택건설기준 제15조) — 16층 이상 탑상은 2대로 계획';
    const allT = types.slice(); for (const m of wings) if (m.tpl.a && m.tpl.a.pent && !allT.some((t) => t.name === m.tpl.a.name)) allT.push(m.tpl.a);
    Object.assign(res, { step: Bs.step, cellA: Bs.step ** 2, fh0, fh, unit: units ? excl / units : 0, floors, N: maxF, cores, coreA: hubs.reduce((a, m) => a + A(m), 0), spec, ba: L.ba, gfa: L.gfa, height: tops[maxF - 1],
      units, excl, small, bcr: L.ba / Bs.siteEff * 100, far: L.gfa / Bs.siteEff * 100, houseA: L.gfa, dongs: L.dongs, tower: L, byType: L.byType, types: allT });
    const gr = AP.Law.value(Bs.p, 'housing.gap');
    if (wings.some((m) => lightK((m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2))) res.laws.push(`공동주택 채광: 날개는 창이 난 세 면(끝·양옆), 판상은 앞뒤 면에서 직각으로 인접 경계(도로는 중심선)까지 거리의 ${LR.ratio}배(준주거·근린상업 ${LR.ratioRQ}배) 이하 높이(영 제86조 제3항 제1호)`);
    res.laws.push(`동 사이 거리: 마주 보는 부분끼리 높은 쪽 높이의 ${gr.a}배 이상, 최소 ${gr.sideWin}m. 엇갈려 마주 보지 않으면 ${gr.sideWin}m, 판상 측벽끼리 ${gr.sideSide}m(영 제86조 제3항 제2호 — 조례에서 더 크게 정했는지 확인)`);
    if (L.dongs.some((d) => d.g)) res.notes.push('지반을 내린 동 둘레에는 옹벽·계단이 필요하고, 지하주차장 바닥 높이는 그 동에 맞춰 조정해야 함');
    res.laws.push('탑상 — 코어당 층마다 4세대 이하(직통계단 1개소, 영 제34조 제2항 단서)');
    if (pil) res.laws.push('1층 필로티: 세대를 두지 않고 통로·마당으로 비움. 용적률에서 빼고(코어 제외), 채광·동 사이 거리의 높이에서도 그 층고를 뺌(영 제119조 제1항 제3호·제5호 — 1층 전체가 필로티일 때, 원문 대조 필요)');
    // 배치 이유
    const nm = { light: (m) => `창에서 경계까지 ${fmt(m.ld, 1)}m${m.dl < -0.05 ? `(바깥 땅이 ${fmt(-m.dl, 1)}m 낮음)` : ''}`, env: () => (Bs.sl ? '정북 일조·높이·층수 한도' : '높이·층수 한도'), gap: () => '옆 동과의 거리', cap: () => '동 사이 거리를 줄이려고 층수를 맞춤', far: () => '용적률 한도에 맞춰 낮춤', pent: () => '펜트하우스를 얹으려고 낮춤' };
    const tw = L.dongs.filter((d) => !d.free), why = res.why = [['동 모양', [tw.length ? `탑상 ${tw.length}동 — 코어 하나에 세대를 네 방향으로 붙여 세 면이 바깥에 닿음` : '', L.dongs.length > tw.length ? `판상 ${L.dongs.length - tw.length}동` : ''].filter(Boolean).join(', ')]];
    for (const d of L.dongs) {
      const ws = d.mods.filter((m) => m.wing && !m.pent).sort((a, b) => b.floors - a.floors), top = Math.max(...ws.map((m) => m.floors)), lo = ws.filter((m) => m.floors < top), pn = d.mods.find((m) => m.pent);
      const dn = (m) => (m.slab ? '판상' : WN(m)), w0 = (m) => `${dn(m)} ${m.floors}층(${m.tpl.a.name}${m.slab ? ' 2세대' : ''})`;
      why.push([`${d.no}동`, `${d.g ? `지반을 ${fmt(d.g, 1)}m 내림 · ` : ''}${ws.map(w0).join(' · ')}${pn ? ` · 펜트하우스 ${pn.f0}~${pn.f0 + 1}층` : ''}${lo.length ? ` — 낮춘 이유: ${lo.map((m) => `${dn(m)} ${nm[m.by](m)}`).join(', ')}` : ` — 층수를 정한 것: ${[...new Set(ws.map((m) => nm[m.by](m)))].join(', ')}`}`]);
    }
    return { floors, spec, gfa: L.gfa };
  }
  /* 아파트 — 용도지역 부분별 건축면적·연면적 한도(제84조, 부분별 적용)에 맞춰 모듈을 줄임 */
  /* 직사각형(국지 좌표 m) 안 용도지역 비율 — 경계에 걸친 동은 면적 비율로 나눔 */
  function zfOf(Bs, m) {
    if (m.zf) return m.zf;
    const r = m.rect, nu = 12, nv = 4, out = {};
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const z = Bs.ZG.at(Bs.toW(r[0] + (i + 0.5) * (r[2] - r[0]) / nu, r[1] + (j + 0.5) * (r[3] - r[1]) / nv)) || '?';
      out[z] = (out[z] || 0) + 1 / (nu * nv);
    }
    return (m.zf = out);
  }
  function zoneTrimSlab(Bs, L, res) {
    const zc = Bs.zcap;
    const mods = () => L.dongs.flatMap((d) => d.mods);
    const A = (m) => (m.rect[2] - m.rect[0]) * (m.rect[3] - m.rect[1]);
    const fr = (m, z) => zfOf(Bs, m)[z] || 0;
    // 십자형: 코어를 뺄 때는 동 전체, 날개를 뺀 뒤에는 코어 층수를 맞춤
    const drop = (m) => { for (const d of L.dongs) if (d.mods.includes(m)) d.mods = m.hubMod ? [] : d.mods.filter((x) => x !== m); if (L.tower) AP.SPTower.sync(L); };
    for (const [z, v] of Object.entries(zc)) {
      let guard = 0;
      while (guard++ < 500) {
        const ms = mods().filter((m) => fr(m, z) > 0);
        const ba = ms.reduce((a, m) => a + A(m) * fr(m, z), 0), gfa = ms.reduce((a, m) => a + A(m) * fr(m, z) * (m.nf ?? m.floors), 0);
        if (ba > v.ba + 1e-6) { drop(ms.reduce((a, m) => (m.floors < a.floors ? m : a))); continue; }
        if (gfa > v.gfa + 1e-6) { const cs = ms.filter((x) => !x.hubMod); if (!cs.length) { drop(ms[0]); continue; } const m = cs.reduce((a, x) => (x.floors * fr(x, z) > a.floors * fr(a, z) ? x : a)); m.floors--; if (m.floors < (L.minF || 5)) drop(m); else if (L.tower) AP.SPTower.sync(L); continue; }
        break;
      }
    }
    for (const m of mods()) if (Object.keys(zfOf(Bs, m)).some((z) => !zc[z])) drop(m); // 한도를 모르는 지역(도형 밖)에 걸친 동
    if (L.tower) return void AP.SPTower.sync(L);
    L.dongs = L.dongs.filter((d) => d.mods.length);
    L.dongs.forEach((d, i) => { d.no = 101 + i; d.floors = Math.max(...d.mods.map((m) => m.floors)); });
    L.ba = mods().reduce((a, m) => a + A(m), 0); L.gfa = mods().reduce((a, m) => a + A(m) * m.floors, 0);
    L.units = mods().reduce((a, m) => a + m.tpl.n * m.floors, 0);
    L.byType = {}; for (const m of mods()) for (const t of [m.tpl.a, m.tpl.b].filter(Boolean)) L.byType[t.name] = (L.byType[t.name] || 0) + m.floors;
  }
  /* 여러 동(ctx.ori === 'bars'): 동서로 긴 판(편복도 한 줄)을 남북으로 나란히 놓음 — 동마다 코어
     남쪽부터 줄 위치를 골라(DP) 동 사이 거리(인동 간격)를 지키면서 연면적이 가장 큰 조합을 찾고, 최고 층수도 바꿔 가며 비교 */
  function barLayout(Bs, sc, list, o) {
    const st = Bs.step, cellA = st * st, { tops, pod, Dmax, zc } = o;
    const o0 = Bs.toW(0, 0), au = Bs.toW(1, 0), av = Bs.toW(0, 1), sU = o0[1] - au[1], sV = o0[1] - av[1]; // 남쪽과 격자 축의 내적
    const byV = Math.abs(sV) >= Math.abs(sU), sg = byV ? -Math.sign(sV) : -Math.sign(sU);
    const pos = (c) => (byV ? [sg * c.iv, c.iu] : [sg * c.iu, c.iv]); // [북쪽으로 커지는 줄, 줄 방향]
    const A = list.filter((x) => x.n > pod && !(zc && !(zc[x.c.z] && zc[x.c.z].ba > 0)));
    if (!A.length) return null;
    let S0 = Infinity, S1 = -Infinity, T0 = Infinity, T1 = -Infinity;
    for (const x of A) { const [a, b] = pos(x.c); S0 = Math.min(S0, a); S1 = Math.max(S1, a); T0 = Math.min(T0, b); T1 = Math.max(T1, b); }
    const NS = S1 - S0 + 1, NT = T1 - T0 + 1, grid = new Array(NS * NT).fill(null);
    for (const x of A) { const [a, b] = pos(x.c); grid[(a - S0) * NT + b - T0] = x; }
    const gr = AP.Law.value(Bs.p, 'housing.gap') || { a: 0.5, high: 0.4, low: 0.5, sideSide: 4 };
    const H = (n) => tops[n - 1] - (pod ? tops[pod - 1] : 0);
    const gapNeed = (hs, hn) => Math.max(6, hs < hn ? Math.max(gr.high * hn, gr.low * hs) : gr.a * hs);
    const minRun = Math.ceil(14 / st), minTop = Math.ceil(14 / st), side = Math.ceil((gr.sideSide || 4) / st);
    // 줄 하나의 열별 층수를 다듬음: 짧은 토막(윗층 14m, 동 14m 미만 — 코어와 세대가 함께 들어가지 않음) 정리, 옆 동과 측벽 거리
    const tidy = (nn) => {
      const n = nn.slice(), mx = Math.max(0, ...n);
      const runs = (k) => { const r = []; for (let i = 0; i < NT;) { if (n[i] < k) { i++; continue; } let j = i; while (j < NT && n[j] >= k) j++; r.push([i, j]); i = j; } return r; };
      for (let k = mx; k > pod; k--) for (const [a, b] of runs(k)) if (b - a < (k === pod + 1 ? minRun : minTop)) for (let i = a; i < b; i++) n[i] = k === pod + 1 ? 0 : k - 1;
      const R0 = runs(pod + 1);
      for (let i = 1; i < R0.length; i++) { const lack = side - (R0[i][0] - R0[i - 1][1]); for (let q = 0; q < lack; q++) n[R0[i][0] + q] = 0; }
      return { n, runs: runs(pod + 1).filter(([a, b]) => { if (b - a >= minRun) return true; for (let i = a; i < b; i++) n[i] = 0; return false; }) };
    };
    const deps = [...new Set([Dmax + 1.2, Dmax].map((d) => Math.floor(d / st + 1e-9)))].filter((d) => d <= NS);
    const raw = []; // 줄 후보: {s, d, n(열별)}
    for (const d of deps) for (let s = 0; s + d <= NS; s++) {
      const n = new Array(NT).fill(0); let any = false;
      for (let t = 0; t < NT; t++) { let m = Infinity; for (let i = 0; i < d; i++) { const x = grid[(s + i) * NT + t]; if (!x) { m = 0; break; } m = Math.min(m, x.n); } if (m > pod) { n[t] = m; any = true; } }
      if (any) raw.push({ s, d, n });
    }
    raw.sort((a, b) => a.s - b.s);
    // 저층부(주상복합)가 쓰는 연면적은 먼저 뺌
    const room = {};
    if (zc) for (const [z, v] of Object.entries(zc)) room[z] = v.gfa - (pod ? list.filter((x) => x.c.z === z).length * cellA * pod : 0);
    else room['*'] = o.maxGfa - list.length * cellA * pod;
    const zk = (x) => (zc ? x.c.z : '*');
    let best = null;
    const top = Math.min(40, Math.max(...A.map((x) => x.n)));
    for (let cap = pod + 1; cap <= top; cap++) {
      const V = [];
      for (const r of raw) {
        const t = tidy(r.n.map((x) => Math.min(x, cap)));
        if (!t.runs.length) continue;
        V.push({ s: r.s, d: r.d, n: t.n, runs: t.runs, h: H(Math.max(...t.n)), v: t.n.reduce((a, x) => a + Math.max(0, x - pod), 0) * r.d });
      }
      if (!V.length) continue;
      const val = new Float64Array(V.length), from = new Int32Array(V.length).fill(-1);
      let e = 0;
      for (let i = 0; i < V.length; i++) {
        let m = 0;
        for (let j = 0; j < i; j++) if (val[j] > m && (V[i].s - V[j].s - V[j].d) * st >= gapNeed(V[j].h, V[i].h) - 1e-6) { m = val[j]; from[i] = j; }
        val[i] = V[i].v + m; if (val[i] > val[e]) e = i;
      }
      const rows = []; for (let i = e; i >= 0; i = from[i]) rows.unshift(V[i]);
      // 동(줄 안의 토막) → 건축면적 한도를 넘으면 층수 낮은 끝 열부터 뺌
      let bars = rows.flatMap((r, ri) => r.runs.map(([a, b]) => ({ row: ri, s: r.s, d: r.d, a, b, n: r.n })));
      const col = (b, t) => { const out = []; for (let i = 0; i < b.d; i++) out.push(grid[(b.s + i) * NT + t]); return out; };
      if (!pod) {
        const ba = {}; let tot = 0;
        for (const b of bars) for (let t = b.a; t < b.b; t++) for (const x of col(b, t)) { ba[zk(x)] = (ba[zk(x)] || 0) + cellA; tot += cellA; }
        for (let guard = 0; guard < 5000 && bars.length; guard++) {
          const bad = zc ? Object.keys(ba).find((z) => ba[z] > zc[z].ba + 1e-6) : null;
          if (!bad && tot <= o.maxBA + 1e-6) break;
          let pickE = null;
          for (const b of bars) for (const t of [b.a, b.b - 1]) {
            const cs = col(b, t); if (bad && !cs.some((x) => zk(x) === bad)) continue;
            const w = b.n[t] * 1000 + (b.b - b.a) * 0.1; if (!pickE || w < pickE.w) pickE = { b, t, cs, w };
          }
          if (!pickE) { bars = []; break; }
          const { b, t, cs } = pickE; if (t === b.a) b.a++; else b.b--;
          for (const x of cs) { ba[zk(x)] -= cellA; tot -= cellA; }
          if (b.b - b.a < minRun) { for (let q = b.a; q < b.b; q++) for (const x of col(b, q)) { ba[zk(x)] -= cellA; tot -= cellA; } bars = bars.filter((x) => x !== b); }
        }
      }
      if (!bars.length) continue;
      const g = {}; for (const b of bars) for (let t = b.a; t < b.b; t++) for (const x of col(b, t)) g[zk(x)] = (g[zk(x)] || 0) + (b.n[t] - pod) * cellA;
      const est = Object.entries(g).reduce((a, [z, v]) => a + Math.max(0, Math.min(v, room[z])), 0);
      const w = est * (1 - 0.01 * (bars.length - 1)) * (1 - 0.001 * cap);
      if (!best || w > best.w) best = { w, est, bars, col, cap };
    }
    if (!best) return null;
    // 양 끝에서 층수가 낮아지는 토막이 6m보다 짧으면 못 쓰는 자투리라 잘라 냄(코어를 끝에 붙이기 위함)
    const tail = Math.floor(6 / st);
    for (const b of best.bars) {
      const mx = Math.max(...b.n.slice(b.a, b.b)), lim = b.b - b.a - minRun;
      let i = 0; while (i < b.b - b.a && b.n[b.a + i] < mx) i++;
      let j = 0; while (j < b.b - b.a && b.n[b.b - 1 - j] < mx) j++;
      if (i <= tail && i <= lim) b.a += i;
      if (j <= tail && j <= b.b - b.a - minRun) b.b -= j;
    }
    const cells = [], bars = [];
    best.bars.forEach((b, i) => {
      for (let t = b.a; t < b.b; t++) for (const x of best.col(b, t)) cells.push({ c: x.c, n: b.n[t], bar: i });
      bars.push({ i, no: 101 + i, row: b.row, s: b.s, d: b.d, a: b.a, b: b.b, len: (b.b - b.a) * st, dep: b.d * st });
    });
    return { cells, bars, gapNeed, byV, sg };
  }
  /* 도로변 꺾임 판(ctx.ori === 'wing'): 판은 AP.SPWing이 정하고, 여기서 저층부·층수·코어 규격·면적을 맞춤 */
  function wingMass(Bs, sc, res, cand, chosen, P, pod) {
    const { tops, fh, fh0, unit } = P, st = Bs.step, cellA = st * st, zc = Bs.zcap;
    const bad = (m) => { res.ok = false; res.issues.push(m); return null; };
    if (!unit) return bad('세대·호실 면적이 없어 꺾임 판을 만들 수 없음');
    const zk = (x) => (zc ? x.c.z : '*'), zs = zc ? Object.keys(zc) : ['*'];
    const capZ = {}, baZ = {}, podZ = {}, resZ = sc.mix && Bs.res ? {} : null;
    for (const z of zs) { capZ[z] = zc ? zc[z].gfa : Bs.maxGfa; baZ[z] = zc ? zc[z].ba : Bs.maxBA; podZ[z] = 0; if (resZ && (zc ? Bs.res.by[z] : Bs.res.tot) != null) resZ[z] = zc ? Bs.res.by[z] : Bs.res.tot; }
    // 저층부(주상복합)는 건축면적 한도까지 — 용적률이 모자라면 판이 먼저 줄어듦
    if (pod) for (const x of chosen) for (let k = 1; k <= Math.min(pod, x.n); k++) podZ[zk(x)] += cellA;
    const room = zs.reduce((a, z) => a + Math.max(0, Math.min(capZ[z] - podZ[z], resZ && resZ[z] != null ? resZ[z] : Infinity)), 0);
    if (room < 200) return bad('저층부를 빼면 위층에 쓸 용적률이 거의 없음');
    const maxN = cand[0].n, est = Math.floor(room * 0.72 / (unit * 1.08));
    // 복도형 공동주택 승용승강기: 1대 + 100세대를 넘는 80세대마다 1대
    const evH = sc.housing ? 1 + (est > 100 ? Math.ceil((est - 100) / 80) : 0) : 0;
    const specOf = (N, plate) => {
      const fl = Array.from({ length: N }, (_, i) => ({ k: i + 1, area: plate, top: tops[i], fh: i ? fh : fh0, room: Math.max(0, plate * 0.8) }));
      const s = coreSpec(sc, { N, NB: 1, fhMax: Math.max(fh0, fh), floors: fl, gfaTotal: Bs.maxGfa * 1.3, height: tops[N - 1], unitsPerCore: 99 }, Bs);
      if (N >= 6 && evH > s.evTot) { const d = evH - s.evTot; s.ev = evH; s.evTot = evH; s.main = Object.assign({}, s.main, { ev: evH, area: s.main.area + d * (6.5 + 4.7), parts: [...s.main.parts, [`승강기 추가 ${d}대·홀`, d * 11.2]] }); s.evWhy = `복도형 공동주택 약 ${est}세대 — 1대 + 100세대 초과 80세대마다 1대(주택건설기준 규칙 제4조, 원문 확인 필요)`; }
      return s;
    };
    let spec = specOf(maxN, Math.min(Bs.maxBA, 900)), L = null;
    for (let it = 0; it < 2; it++) {
      L = AP.SPWing.layout(Bs, { cand, pod, podZ, capZ, resZ, baZ, room, unitA: unit * 1.08, depth: sc.kind === 'offi' ? 6.6 : AP.SPHousing.depthOf(unit), coreA: spec.main.area, maxN, stairs: spec.stairs });
      if (!L) return bad('도로변에서 꺾이는 판을 놓을 자리가 없음');
      const s2 = specOf(L.N, L.plate); if (s2.main.area >= spec.main.area - 1) { spec = s2; break; } spec = s2;
    }
    const KC = (x) => x.c.iu + ':' + x.c.iv, inL = new Set(L.cells.map(KC));
    let low = L.cells;
    if (pod) { // 저층부: 판 아래를 먼저 채우고 남는 건축면적을 둘레에
      const q = {}; for (const z of zs) q[z] = Math.floor(baZ[z] / cellA + 1e-9);
      low = []; for (const x of [...L.cells, ...chosen, ...cand]) { const k = KC(x); if (low.has2 && low.has2.has(k)) continue; if (!(q[zk(x)] > 0)) continue; q[zk(x)]--; (low.has2 = low.has2 || new Set()).add(k); low.push(x); }
    }
    // 저층부에서 판과 이어지지 않은 자투리는 뺌
    if (pod) {
      const mp = new Map(low.map((x) => [KC(x), x])), q = L.cells.filter((x) => mp.has(KC(x))).slice(0, 1), seen = new Set(q.map(KC));
      while (q.length) { const x = q.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (x.c.iu + a) + ':' + (x.c.iv + b); if (mp.has(k) && !seen.has(k)) { seen.add(k); q.push(mp.get(k)); } } }
      low = low.filter((x) => seen.has(KC(x)));
    }
    let floors = [];
    for (let k = 1; k <= L.N; k++) { const cs = k <= pod ? low.filter((x) => x.n >= k) : L.cells; floors.push({ k, cells: cs, area: cs.length * cellA, fh: k === 1 ? fh0 : fh, top: tops[k - 1] }); }
    const over = () => zs.some((z) => floors.reduce((a, f) => a + f.cells.filter((x) => zk(x) === z).length, 0) * cellA > capZ[z] + 1e-6);
    while (floors.length > pod + 1 && over()) floors.pop();
    if (over()) return bad('용적률 한도 안에서 층을 만들 수 없음');
    const N = floors.length, ctr = (r) => Bs.toW((r[0] + r[2]) / 2 * st, (r[1] + r[3]) / 2 * st);
    const mkC = (r, ex) => Object.assign({ r, cw: ctr(r), ring: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([u, v]) => Bs.toW(u * st, v * st)), area: (r[2] - r[0]) * (r[3] - r[1]) * cellA, stair: true }, ex);
    const cores = [mkC(L.coreR, { main: true, parts: spec.main.parts, ev: spec.main.ev }), ...L.stairR.map((r) => mkC(r, { main: false, parts: spec.sub.parts, ev: 0 }))];
    for (const c of cores.slice(1)) c.sep = F.dist(c.cw, cores[0].cw);
    const K = AP.SPPlan.key;
    // 넓은 저층부에서 보행거리가 넘으면 가장 먼 곳에 저층부 전용 계단(위층까지 올라가지 않음)
    const lowC = [];
    if (pod) {
      const top = floors[Math.min(pod, floors.length) - 1].cells, keys = new Set(top.map((x) => K(x.c.iu, x.c.iv))), a = Math.ceil(AP.SPWing.STAIR / st), b = Math.ceil((spec.sL + 0.6) / st);
      for (let i = 0; i < 3; i++) {
        const w = AP.SPPlan.walk(keys, [...cores, ...lowC].map((c) => ({ r: c.r, stair: true })), st);
        if (!w.far || w.max <= spec.walk * 0.95) break;
        const [fu, fv] = w.far.split(':').map(Number), m = new Map(top.filter((x) => !inL.has(KC(x)) && !lowC.some((c) => x.c.iu >= c.r[0] && x.c.iu < c.r[2] && x.c.iv >= c.r[1] && x.c.iv < c.r[3])).map((x) => [KC(x), x]));
        const r = placeRect(m, a, b, (q) => -Math.hypot((q[0] + q[2]) / 2 - fu, (q[1] + q[3]) / 2 - fv)); if (!r) break;
        lowC.push(mkC(r, { main: false, parts: spec.sub.parts, ev: 0, bar: 'pod', why: '저층부 보행거리' }));
      }
    }
    const coreA = cores.reduce((a, c) => a + c.area, 0), uA = L.units.reduce((a, r) => a + (r[2] - r[0]) * (r[3] - r[1]), 0);
    let units = 0, excl = 0, small = 0;
    for (const f of floors) {
      f.use = f.k <= pod || (f.k === 1 && sc.ground === 'n2') ? 'n2' : sc.use; f.gfa = f.area; f.core = coreA + (f.k <= pod ? lowC.reduce((a, c) => a + c.area, 0) : 0);
      const h = f.use === sc.use; f.corr = h ? Math.max(0, f.area - coreA - uA) : f.area * 0.04; f.room = Math.max(0, f.area - f.core - f.corr);
      if (h) { f.units = L.units.length; f.excl = uA / 1.08; units += f.units; excl += f.excl; if (f.excl / f.units <= 60) small += f.units; }
    }
    const gfa = floors.reduce((a, f) => a + f.area, 0), non = floors.reduce((a, f) => a + (f.use !== sc.use ? f.area : 0), 0), houseA = gfa - non, ba = floors[0].area;
    if (!units) return bad('세대·호실 층이 없음');
    if (sc.mix) {
      const need = Bs.res ? Bs.res.nonRes : 0, hf = floors.filter((f) => f.use === sc.use).length;
      res.mixInfo = { pod, res: houseA, non, share: non / gfa * 100, need, resCap: Bs.res ? Bs.res.tot : null, houseFloors: hf };
      if (need && res.mixInfo.share < need - 1e-6) return bad(`주거 외 용도 ${fmt(res.mixInfo.share, 1)}% < ${need}% — 저층 근린생활 층을 늘려야 함(서울시 도시계획 조례 별표16 제1호)`);
      res.type = `${hf >= 5 ? '아파트' : '연립·다세대주택'} + 근린생활시설`;
    } else res.type = sc.kind === 'offi' ? '오피스텔' : sc.name;
    Object.assign(res, { step: st, cellA, fh0, fh, unit, floors, N, cores, coreA, spec, ba, gfa, height: floors[N - 1].top, units, excl, small, bcr: ba / Bs.siteEff * 100, far: gfa / Bs.siteEff * 100, houseA, wing: L });
    res.walkInfo = AP.SPPlan.walk(new Set(L.cells.map((x) => K(x.c.iu, x.c.iv))), cores.map((c) => ({ r: c.r, stair: true })), st); res.walk = res.walkInfo.max;
    cores.push(...lowC);
    // 왜 이렇게 놓았는지
    const why = res.why = [], rn = L.G.w ? `폭 ${fmt(L.G.w, 0)}m 도로` : '가장 긴 변';
    why.push(['첫 열', `${rn} 쪽 건축선에 ${L.nF}${sc.housing ? '세대' : '실'}를 나란히 붙임(길이 ${fmt(L.len, 1)}m)`]);
    if (L.trim) why.push(['열의 폭', `세대 깊이를 ${fmt(L.dep, 1)}m에서 ${fmt(L.frontDep, 1)}m로 줄여 첫 열과 복도를 상업지역 띠 안에 넣음 — 이 띠는 정북·채광 높이 제한을 받지 않음`]);
    const blocked = cand.filter((x) => x.n >= L.N).length / cand.length;
    why.push(['뒷열', L.back.length ? `복도 맞은편에 ${L.back.length}${sc.housing ? '세대' : '실'}${blocked < 0.98 ? ` — ${L.N}층이 허용되는 땅(건축 가능한 땅의 ${fmt(blocked * 100, 0)}%)에만 놓음` : ''}` : blocked < 0.98 ? `${L.N}층이 허용되는 땅(${fmt(blocked * 100, 0)}%)과 용적률 몫을 넘지 않도록 비움` : '용적률 몫을 층수에 쓰고 비움']);
    if (L.fill) why.push(['자투리 세대', `뒷열 끝에 남는 폭에 작은 세대 ${L.fill}개를 넣어 판 끝을 맞춤`]);
    if (L.wing) why.push(['날개', `안쪽으로 ${fmt(L.wingLen, 1)}m 꺾어 ${L.wing.dbl ? '중복도' : '편복도'}로 ${L.wing.S.length + L.wing.N.length}${sc.housing ? '세대' : '실'}`]);
    why.push(['코어', L.wing ? '두 열이 만나 채광이 불리한 꺾임부에 승강기와 계단을 모음' : '뒷열 자리에 승강기와 계단을 모음']);
    if (L.stairR.length) why.push(['둘째 계단', `코어에서 먼 끝 ${L.stairR.length}곳에 두어 두 방향 피난을 만듦`]);
    why.push(['층수', L.hN > N ? `높이로는 ${L.hN}층까지 되지만 용적률 몫을 이 판으로 나누면 ${N}층` : `높이·일조 한도인 ${N}층까지 사용`]);
    return { floors, spec, gfa };
  }
  /* 격자 매스(근생·업무·오피스텔·다세대): 건축면적 한도 안에서 층수 많은 칸부터 */
  function cellMass(Bs, sc, res, cand, P) {
    const { tops, cap, fh, fh0, unit, ctx, pil } = P;
    const step = Bs.step, cellA = step * step;
    // 건축면적 한도 안에서 층수 많은 칸부터(같으면 남쪽부터)
    cand.sort((a, b) => b.n - a.n || a.c.y - b.c.y);
    const nBA = Math.floor(Bs.maxBA / cellA + 1e-9);
    // 용도지역 부분별 적용이면 지역마다 건축면적 몫 안에서 고름(국토계획법 제84조)
    const zc = Bs.zcap, KC = (c) => c.iu + ':' + c.iv;
    const pick = (banned) => {
      const q = zc ? Object.fromEntries(Object.entries(zc).map(([z, v]) => [z, Math.floor(v.ba / cellA + 1e-9)])) : null;
      const out = [];
      for (const x of cand) {
        if (out.length >= nBA) break;
        if (banned && banned.has(KC(x.c))) continue;
        if (q) { if (!(q[x.c.z] > 0)) continue; q[x.c.z]--; }
        out.push(x);
      }
      return out;
    };
    let chosen = pick(null);
    if (!chosen.length) { res.ok = false; res.issues.push('건축면적 한도 안에서 고를 칸이 없음'); return null; }
    // 오피스텔·다세대: 모든 호실이 외기에 면하도록 판 깊이 제한 — 외벽에서 Dmax보다 깊은 곳은 중정으로 비우고 그만큼 다른 곳에 채움
    const Dmax = sc.room ? sc.room.d + sc.room.cw / 2 + 0.3 : sc.kind === 'offi' ? 7.8 : sc.housing ? 9.2 : Infinity;
    const pod = sc.mix ? Math.max(1, ctx.pod || 1) : 0;
    let tower = null, BL = null;
    if (ctx.ori === 'wing') return wingMass(Bs, sc, res, cand, chosen, P, pod);
    if (ctx.ori === 'bars') {
      BL = Dmax < Infinity ? barLayout(Bs, sc, sc.mix ? chosen : cand, { tops, pod, Dmax, zc, maxBA: Bs.maxBA, maxGfa: Bs.maxGfa }) : null;
      if (!BL) { res.ok = false; res.issues.push('동서로 긴 동을 놓을 자리가 없음'); return null; }
      if (sc.mix) {
        tower = BL.cells;
        res.notes.push(`주상복합: 지상 1~${pod}층 근린생활 저층부 위에 주거동 여러 개(동마다 코어, 편복도 남향)`);
      } else { chosen = BL.cells.slice().sort((a, b) => b.n - a.n || a.c.y - b.c.y); }
    }
    if (BL) { /* 여러 동 — 위에서 정함 */ } else if (sc.mix) {
      // 주상복합: 저층부(근린생활)는 건축면적 그대로, 그 위 주거는 외벽에서 Dmax 안쪽만(편복도·외기 면한 세대)
      const dt = depthMap(chosen.map((x) => x.c)), K = (c) => c.iu + ':' + c.iv;
      tower = chosen.filter((x) => (dt.get(K(x.c)) - 0.5) * step <= Dmax);
      res.notes.push(`주상복합: 지상 1~${pod}층 근린생활(가로 활성화, 주거 외 용도), ${pod + 1}층부터 공동주택 — 주거부는 외벽에서 ${fmt(Dmax, 1)}m 안쪽만(모든 세대 외기에 면함)`);
    } else if (Dmax < Infinity) {
      const banned = new Set(), K = (c) => c.iu + ':' + c.iv;
      for (let it = 0; it < 8; it++) {
        const dt = depthMap(chosen.map((x) => x.c));
        let cut = 0;
        for (const x of chosen) if ((dt.get(K(x.c)) - 0.5) * step > Dmax) { banned.add(K(x.c)); cut++; }
        if (!cut) break;
        chosen = pick(banned);
      }
      if (!chosen.length) { res.ok = false; res.issues.push('판 깊이 조건으로 고를 칸이 없음'); return null; }
      chosen.sort((a, b) => b.n - a.n || a.c.y - b.c.y);
      res.court = banned.size * cellA;
      if (banned.size) res.notes.push(`판 깊이: 외벽에서 ${fmt(Dmax, 1)}m 넘는 안쪽은 중정(채광·환기)으로 비움 — 모든 ${uN(sc)}이 외기에 면하도록`);
    }
    let maxN = BL && tower ? Math.max(...tower.map((x) => x.n)) : chosen[0].n;
    const sets = []; for (let k = 1; k <= maxN; k++) sets.push((tower && k > pod ? tower : chosen).filter((x) => x.n >= k));
    while (sets.length && !sets[sets.length - 1].length) sets.pop();
    maxN = sets.length;
    // 층수·코어·용적률을 서로 맞춘다
    let core = null, floors = null, cores = [], N = maxN, NB = 1, gfaTotal = Bs.maxGfa * 1.3, spec = null, walkInfo = null;
    // 용적률 한도로 실제 올라갈 층수를 먼저 어림(승강기 대수·계단 종류가 과하게 잡히지 않게)
    { let acc = 0, k = 0; while (k < maxN) { const a = pil && k === 0 ? 40 : sets[k].length * cellA; if (acc + a > Bs.maxGfa + 1e-6) { k++; break; } acc += a; k++; } N = Math.max(1, Math.min(maxN, k)); }
    // 부분별 적용이면 지역마다 따로 어림 — 한 지역이 먼저 차도 다른 지역(예: 상업)은 더 올라갈 수 있음
    if (zc) {
      let Nz = 1; const Kz = {};
      for (const [z, v] of Object.entries(zc)) {
        const cap = sc.mix && Bs.res ? Math.max(v.gfa, 0) : v.gfa;
        let acc = 0, k = 0;
        while (k < maxN) { const a = sets[k].filter((x) => x.c.z === z).length * cellA; if (!a) break; if (acc + a > cap + 1e-6) { k++; break; } acc += a; k++; }
        Nz = Math.max(Nz, k); Kz[z] = k;
      }
      N = Math.max(1, Math.min(maxN, Nz));
      // 먼저 찬 지역의 칸은 그 층 위에서 뺀다 — 코어가 실제로 올라가는 부분에 놓이도록
      for (let k = 0; k < sets.length; k++) sets[k] = sets[k].filter((x) => Kz[x.c.z] == null || k < Kz[x.c.z]);
    }
    for (let it = 0; it < 4; it++) {
      // 코어 면적 추정
      const fl0 = sets.slice(0, N).map((s, i) => ({ k: i + 1, area: s.length * cellA, top: tops[i], fh: i ? fh : fh0 }));
      const hh = tops[N - 1];
      const roomOf = (a, cA) => Math.max(0, a - cA - corrA(sc, a));
      const upc = sc.housing && unit ? Math.floor((fl0[Math.min(1, fl0.length - 1)].area * 0.8) / (unit * 1.08)) : 0;
      spec = coreSpec(sc, { N, NB, fhMax: Math.max(fh0, fh), floors: fl0.map((f) => ({ ...f, room: roomOf(f.area, 30) })), gfaTotal, height: hh, unitsPerCore: Math.min(upc, sc.perCore || 99) }, Bs);
      // 코어 배치(가장 높은 층 안, 북쪽에 붙임)
      const top = BL ? barTops(sets, N, Bs, sc, pil, BL, { pod, tops, fh, fh0, unit, NB }) : topFor(sets, N, Bs, sc, pil, spec);
      if (!top) { N--; if (N < 1) break; continue; }
      ({ cores, N, floors } = top); walkInfo = top.walkInfo; if (BL) spec = top.spec;
      gfaTotal = floors.reduce((a, f) => a + f.area, 0) + NB * Bs.area0 * 0.8;
      // 공동주택 층당 세대수 → 코어 수 다시
      if (it >= 1) break;
    }
    if (!floors || !floors.length) { res.ok = false; res.issues.push('코어를 둘 수 있는 층이 없음 — 대지가 너무 좁거나 일조 제한이 큼'); return null; }
    // 여러 동: 칸이 속한 동의 코어까지 거리(동 순서 우선) — 덜 채우는 층은 한 동씩 비움
    const nearK = (x) => { if (!BL) return F.dist(x.c.c, cores[0].cw); const c = cores.find((q) => q.bar === x.bar); return (x.bar == null ? 0 : x.bar + 1) * 1e4 + (c ? F.dist(x.c.c, c.cw) : 0); };
    // 덜 채우는 층에서 한 동에 남길 칸: 많이 남으면(계단 2개소 대상) 두 코어 사이부터, 적으면 첫 코어에서 가까운 칸부터
    const keepBars = (cells, n) => {
      const out = [];
      for (const b of [null, ...BL.bars.map((x) => x.i)]) {
        const cs = cells.filter((x) => (x.bar == null ? null : x.bar) === b), m = Math.min(n - out.length, cs.length);
        if (m <= 0) continue;
        if (m === cs.length) { out.push(...cs); continue; }
        const C2 = cores.filter((c) => c.bar === b), ks = new Set(cs.map((x) => x.c.iu + ':' + x.c.iv)), on = C2.filter((c) => ks.has(c.r[0] + ':' + c.r[1]));
        const t = (x) => (BL.byV ? x.c.iu : x.c.iv), rg = (c) => (BL.byV ? [c.r[0], c.r[2]] : [c.r[1], c.r[3]]);
        const use = on.length > 1 && m * cellA >= 300 ? on : on.slice(0, 1);
        const lo = Math.min(...use.map((c) => rg(c)[0])), hi = Math.max(...use.map((c) => rg(c)[1])) - 1;
        const d = (x) => Math.max(0, lo - t(x), t(x) - hi);
        const q = cs.filter((x) => use.length && d(x) === 0);
        if (q.length <= m) out.push(...cs.slice().sort((p, r) => d(p) - d(r) || t(p) - t(r)).slice(0, m));
        else out.push(...cs.slice().sort((p, r) => F.dist(p.c.c, on[0].cw) - F.dist(r.c.c, on[0].cw)).slice(0, Math.min(m, Math.floor(299 / cellA))));
      }
      return out;
    };
    /* 덜 채우는 층을 곧은 선으로 자름: 한쪽 끝을 잘라 내거나 모서리를 ㄱ자로 비움. 계단실은 온전히 남거나 온전히 빠지고,
       계단이 하나만 남으면 2개소 의무 면적보다 작게 남김. 맞는 자리가 없으면 null */
    const cutFloor = (cells, n) => {
      let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
      for (const x of cells) { u0 = Math.min(u0, x.c.iu); v0 = Math.min(v0, x.c.iv); u1 = Math.max(u1, x.c.iu); v1 = Math.max(v1, x.c.iv); }
      const W = u1 - u0 + 1, H = v1 - v0 + 1, S2 = new Int32Array((W + 1) * (H + 1)), tot = cells.length, arm = Math.ceil(6 / step);
      for (const x of cells) S2[(x.c.iu - u0 + 1) * (H + 1) + x.c.iv - v0 + 1] = 1;
      for (let i = 1; i <= W; i++) for (let j = 1; j <= H; j++) S2[i * (H + 1) + j] += S2[(i - 1) * (H + 1) + j] + S2[i * (H + 1) + j - 1] - S2[(i - 1) * (H + 1) + j - 1];
      const cnt = (a, b, c, d) => S2[c * (H + 1) + d] - S2[a * (H + 1) + d] - S2[c * (H + 1) + b] + S2[a * (H + 1) + b];
      const thr = sc.housing || sc.kind === 'offi' ? 300 : sc.two || 400, nSt = cores.filter((c) => c.stair).length;
      let best = null;
      for (let q = 0; q < 4; q++) for (let w = 1; w <= W; w++) {
        if (w < W && W - w < arm) continue;
        const a = q & 1 ? W - w : 0, c = a + w;
        for (let h = 1; h <= H; h++) {
          if (h < H && H - h < arm) continue;
          if (w === W && h === H) continue;
          const b = q & 2 ? H - h : 0, d = b + h, left = tot - cnt(a, b, c, d);
          if (left > n) continue;
          let ok = true, st = 0, ev = false;
          for (const k of cores) {
            const iw = Math.min(c, k.r[2] - u0) - Math.max(a, k.r[0] - u0), ih = Math.min(d, k.r[3] - v0) - Math.max(b, k.r[1] - v0);
            if (iw > 0 && ih > 0) { if (a <= k.r[0] - u0 && c >= k.r[2] - u0 && b <= k.r[1] - v0 && d >= k.r[3] - v0) continue; ok = false; break; }
            if (k.stair) st++; if (k === cores[0]) ev = true;
          }
          if (ok && ev && st && (st >= Math.min(2, nSt) || left * cellA - cores[0].area < thr)) {
            const v = left - (w < W && h < H ? tot * 0.03 : 0); // 곧게 자르는 편을 조금 우선
            if (!best || v > best.v) best = { v, a: a + u0, b: b + v0, c: c + u0, d: d + v0 };
          }
          break; // 더 크게 비우면 남는 면적만 줄어듦
        }
      }
      if (!best) return null;
      const out = cells.filter((x) => !(x.c.iu >= best.a && x.c.iu < best.c && x.c.iv >= best.b && x.c.iv < best.d));
      // 한 덩어리로 이어지는지
      const K = new Set(out.map((x) => x.c.iu + ':' + x.c.iv)), seen = new Set(), stk = out.length ? [[out[0].c.iu, out[0].c.iv]] : [];
      if (stk.length) seen.add(stk[0].join(':'));
      while (stk.length) { const [i, j] = stk.pop(); for (const [x, y] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { const k = x + ':' + y; if (K.has(k) && !seen.has(k)) { seen.add(k); stk.push([x, y]); } } }
      return seen.size === K.size ? out : null;
    };
    const cKey = (c) => c.r[0] + ':' + c.r[1];
    const onFloor = (f) => { if (!BL && !f.partial) return cores; const ks = new Set(f.cells.map((x) => x.c.iu + ':' + x.c.iv)); return cores.filter((c) => ks.has(cKey(c))); };
    // 코어만 남은 동은 그 층에서 뺌
    const cleanBars = (f) => {
      if (!BL || f.k <= pod) return;
      for (const b of BL.bars) {
        const cs = f.cells.filter((x) => x.bar === b.i); if (!cs.length) continue;
        const cc = cores.filter((c) => c.bar === b.i).reduce((a, c) => a + c.area, 0);
        if (cs.length * cellA - cc < 25) f.cells = f.cells.filter((x) => x.bar !== b.i);
      }
      f.area = f.cells.length * cellA;
    };
    // 용도지역 부분별 연면적 한도 — 지역마다 위층부터, 코어에서 먼 칸부터 깎기(국토계획법 제84조: 각 부분에 각각 적용)
    if (zc) {
      const inCore = (x) => cores.some((c) => x.c.iu >= c.r[0] && x.c.iu < c.r[2] && x.c.iv >= c.r[1] && x.c.iv < c.r[3]);
      const used = {};
      for (const f of floors) if (!f.pil) for (const x of f.cells) used[x.c.z] = (used[x.c.z] || 0) + cellA;
      for (const [z, v] of Object.entries(zc)) {
        let over = (used[z] || 0) - v.gfa;
        for (let i = floors.length - 1; i >= 0 && over > 1e-6; i--) {
          const f = floors[i]; if (f.pil) continue;
          const zs = f.cells.filter((x) => x.c.z === z && !inCore(x)).sort((a, b) => nearK(b) - nearK(a));
          const n = Math.min(zs.length, Math.ceil(over / cellA - 1e-9));
          if (!n) continue;
          const rm = new Set(zs.slice(0, n));
          f.cells = f.cells.filter((x) => !rm.has(x)); f.area = f.cells.length * cellA; f.partial = true;
          over -= n * cellA;
        }
      }
      floors.forEach(cleanBars);
      // 코어만 남은 맨 위층은 없앰
      while (floors.length > 1) { const f = floors[floors.length - 1]; if (f.cells.filter((x) => !inCore(x)).length * cellA >= 20) break; floors.pop(); }
    }
    // 용적률 한도로 위층부터 깎기(필로티 층은 코어만 산입)
    const coreA = cores.reduce((a, c) => a + c.area, 0);
    let gfa = 0;
    const keep = [];
    for (const f of floors) {
      const fg = f.pil ? coreA : f.area;
      if (gfa + fg <= Bs.maxGfa + 1e-6) { gfa += fg; keep.push(f); continue; }
      const rest = Bs.maxGfa - gfa;
      const need = coreA + corrA(sc, rest) + (unit ? unit * 1.08 : 25);
      if (rest >= need && !f.pil) {
        // 코어에서 가까운 칸부터 남겨 부분 층
        const n = Math.floor(rest / cellA + 1e-9);
        const part = BL ? keepBars(f.cells, n) : cutFloor(f.cells, n) || f.cells.slice().sort((a, b) => nearK(a) - nearK(b)).slice(0, n);
        const pf = Object.assign({}, f, { cells: part, area: part.length * cellA, partial: true });
        cleanBars(pf);
        if (pf.cells.length) { keep.push(pf); gfa += pf.area; }
      }
      break;
    }
    const Nused = N;
    floors = keep;
    N = floors.length;
    if (!N) { res.ok = false; res.issues.push('용적률 한도 안에서 층을 만들 수 없음'); return null; }
    // 용적률로 층이 줄었으면 줄어든 층수로 코어(계단 종류·승강기)를 다시 산정
    if (N < Nused && !ctx.capN) return { redo: Object.assign({}, ctx, { capN: N }) };
    // 주상복합: 주거용 연면적 상한(서울시 조례 별표16, 상업지역 부분) — 넘는 만큼 주거층을 아래층부터 근린생활로 바꿈
    // (지역별 적용이면 그 지역 칸만 바꾸므로 한 층에 주거·근생이 함께 있을 수 있음: f.n2 = 근생 칸)
    if (sc.mix && Bs.res) {
      const KC2 = (x) => x.c.iu + ':' + x.c.iv;
      const caps = zc ? Bs.res.by : { '*': Bs.res.tot };
      const zk = (x) => (zc ? x.c.z : '*');
      const inCore = (x) => cores.some((c) => x.c.iu >= c.r[0] && x.c.iu < c.r[2] && x.c.iv >= c.r[1] && x.c.iv < c.r[3]);
      const resF = floors.filter((f) => f.k > pod);
      for (const [z, cap] of Object.entries(caps)) {
        let used = 0; for (const f of resF) for (const x of f.cells) if (zk(x) === z && !(f.n2 && f.n2.has(KC2(x)))) used += cellA;
        let over = used - cap;
        for (const f of resF) {
          if (over <= 1e-6) break;
          const zs = f.cells.filter((x) => zk(x) === z && !inCore(x) && !(f.n2 && f.n2.has(KC2(x))));
          if (!zs.length) continue;
          // 한 덩어리가 되도록 격자 순서(u, v)로
          zs.sort((a, b) => a.c.iu - b.c.iu || a.c.iv - b.c.iv);
          const n = Math.min(zs.length, Math.ceil(over / cellA - 1e-9));
          f.n2 = f.n2 || new Set();
          for (const x of zs.slice(0, n)) f.n2.add(KC2(x));
          over -= n * cellA;
        }
      }
      for (const f of resF) if (f.n2) {
        const free = f.cells.filter((x) => !inCore(x)).length;
        if (f.n2.size >= free) { f.forceN2 = true; f.n2 = null; } else f.n2A = f.n2.size * cellA;
      }
    }
    // 층별 용도·세대
    const corr = (a) => corrA(sc, a);
    let units = 0, excl = 0, small = 0;
    for (const f of floors) {
      f.use = f.pil ? 'pilotis' : (f.k === 1 && sc.ground === 'n2') || f.k <= pod || f.forceN2 ? 'n2' : sc.use;
      f.gfa = f.pil ? coreA : f.area; f.open = !!sc.room && f.k <= sc.room.base; // 실이 아닌 공용·진료 층
      const coreF = BL || f.partial ? onFloor(f).reduce((a, c) => a + c.area, 0) : coreA;
      f.core = coreF;
      const xA = f.use === sc.use ? f.n2A || 0 : 0; // 주거층 안 근린생활 면적
      f.corr = f.pil || f.use === 'n2' && N === 1 ? 0 : sc.mix && f.use === 'n2' ? f.area * 0.04 : corr(f.area - xA) + xA * 0.04;
      f.room = Math.max(0, f.area - xA - (f.pil ? f.area : coreF + f.corr - xA * 0.04));
      if ((sc.housing || isU(sc)) && f.use === sc.use && unit && !f.open) {
        f.units = Math.floor(f.room / (unit * 1.08));
        f.excl = f.units * unit;
        units += f.units; excl += f.excl; if (unit <= 60) small += f.units;
      }
    }
    const hTop = floors[N - 1].top;
    // 다세대 → 연립(주택 바닥면적 합계 660㎡ 초과), 16층 이상 = 다중이용(이격 강화)
    const houseA = floors.filter((f) => f.use === sc.use).reduce((a, f) => a + f.area - (f.n2A || 0), 0);
    // 여러 동이면 동마다 봄(지하주차장으로만 이어진 동은 각각 1개 동, 건축법 시행령 별표1 제2호다목)
    const dongA = BL ? Math.max(0, ...BL.bars.map((b) => floors.filter((f) => f.use === sc.use).reduce((a, f) => a + f.cells.filter((x) => x.bar === b.i).length * cellA, 0))) : houseA;
    if (sc.id === 'mh' && !ctx.rowh && dongA > 660) return { redo: Object.assign({}, ctx, { rowh: true }) };
    if (!ctx.big && N >= 16 && sc.id !== 'apt' && !sc.mix) return { redo: Object.assign({}, ctx, { big: true }) };
    if (sc.id === 'apt' && floors.filter((f) => f.use === 'apt').length < 5) { res.ok = false; res.issues.push(`주택 층수 ${floors.filter((f) => f.use === 'apt').length}개 층 — 아파트는 5개 층 이상(4개 층 이하면 연립·다세대)`); }
    if (sc.housing && units < 1) { res.ok = false; res.issues.push('세대를 만들 수 있는 면적이 없음'); }
    if (sc.mix) {
      const nonA = floors.reduce((a, f) => a + (f.use !== sc.use ? f.area : f.n2A || 0), 0), tot = floors.reduce((a, f) => a + f.area, 0);
      const need = Bs.res ? Bs.res.nonRes : 0;
      res.mixInfo = { pod, res: tot - nonA, non: nonA, share: tot ? nonA / tot * 100 : 0, need, resCap: Bs.res ? Bs.res.tot : null };
      if (need && res.mixInfo.share < need - 1e-6) { res.ok = false; res.issues.push(`주거 외 용도 ${fmt(res.mixInfo.share, 1)}% < ${need}% — 저층 근린생활 층을 늘려야 함(서울시 도시계획 조례 별표16 제1호)`); }
      const hf = floors.filter((f) => f.use === sc.use).length;
      res.mixInfo.houseFloors = hf;
    }
    // 결과
    const ba = floors[0].area;
    res.type = sc.mix ? `${floors.filter((f) => f.use === sc.use).length >= 5 ? '아파트' : '연립·다세대주택'} + 근린생활시설` : sc.id === 'mh' ? (ctx.rowh ? '연립주택' : '다세대주택') : sc.id === 'apt' ? '아파트' : sc.kind === 'offi' ? '오피스텔' : sc.name;
    Object.assign(res, { step, cellA, fh0, fh, unit, floors, N, cores, coreA, spec, ba, gfa, height: hTop, units, excl, small,
      bcr: ba / Bs.siteEff * 100, far: gfa / Bs.siteEff * 100, houseA });
    // 보행거리 검토
    if (BL) {
      const bs = BL.bars.map((b) => Object.assign(b, { floors: Math.max(0, ...floors.filter((f) => f.k > pod && f.cells.some((x) => x.bar === b.i)).map((f) => f.k)), cores: cores.filter((c) => c.bar === b.i).length })).filter((b) => b.floors > 0);
      bs.forEach((b, i) => { b.no = 101 + i; b.H = floors[b.floors - 1].top - (pod ? floors[pod - 1].top : 0); });
      res.bars = bs; res.gaps = [];
      const rowsN = [...new Set(bs.map((b) => b.row))].sort((a, b) => a - b);
      for (let i = 1; i < rowsN.length; i++) {
        const A = bs.filter((b) => b.row === rowsN[i - 1]), B = bs.filter((b) => b.row === rowsN[i]);
        const gap = (B[0].s - A[0].s - A[0].d) * step, need = BL.gapNeed(Math.max(...A.map((b) => b.H)), Math.max(...B.map((b) => b.H)));
        res.gaps.push({ s: A.map((b) => b.no), n: B.map((b) => b.no), gap, need });
        if (gap < need - 1e-6) res.issues.push(`동 사이 거리 ${fmt(gap, 1)}m < ${fmt(need, 1)}m`);
      }
      const gr = AP.Law.value(Bs.p, 'housing.gap');
      if (res.gaps.length) res.laws.push(`동 사이 거리 ${res.gaps.map((x) => `${x.s.join('·')}↔${x.n.join('·')}동 ${fmt(x.gap, 1)}m(필요 ${fmt(x.need, 1)}m)`).join(', ')} — ${sc.housing ? `남쪽 동이 낮으면 높은 동 ${gr.high}H·낮은 동 ${gr.low}H, 아니면 ${gr.a}H 이상(영 제86조 제3항 제2호)` : '오피스텔은 법정 인동 간격 대상이 아니지만 채광을 위해 공동주택 기준을 적용'}`);
      for (const t of barStairIssues(BL, bs)) res.issues.push(t);
    }
    const walk = walkInfo ? walkInfo.max : 0;
    res.walk = walk; res.walkInfo = walkInfo;
    if (walk > spec.walk) res.issues.push(`계단까지 보행거리 약 ${fmt(walk, 0)}m > ${spec.walk}m — 계단 추가 필요(영 제34조 제1항)`);
    if (!BL && spec.stairs >= 2 && cores.filter((c) => c.stair).length < 2) res.issues.push('직통계단 2개소를 둘 자리가 없음 — 판 형태 조정 필요');
    return { floors, spec, gfa };
  }
  /* 칸 집합의 외벽까지 거리(칸, 챔퍼 3-4 근사) */
  function depthMap(cs) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const x of cs) { a = Math.min(a, x.iu); b = Math.min(b, x.iv); c = Math.max(c, x.iu); d = Math.max(d, x.iv); }
    const W = c - a + 3, H = d - b + 3, D = new Float32Array(W * H);
    D.fill(0);
    for (const x of cs) D[(x.iv - b + 1) * W + (x.iu - a + 1)] = 1e9;
    const S2 = Math.SQRT2;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!D[i]) continue; D[i] = Math.min(D[i], D[i - 1] + 1, D[i - W] + 1, D[i - W - 1] + S2, D[i - W + 1] + S2); }
    for (let y = H - 2; y >= 1; y--) for (let x = W - 2; x >= 1; x--) { const i = y * W + x; if (!D[i]) continue; D[i] = Math.min(D[i], D[i + 1] + 1, D[i + W] + 1, D[i + W + 1] + S2, D[i + W - 1] + S2); }
    const out = new Map();
    for (const x of cs) out.set(x.iu + ':' + x.iv, D[(x.iv - b + 1) * W + (x.iu - a + 1)]);
    return out;
  }
  /* 여러 동 요약(맨 위 자투리층을 뺀 뒤의 층수로) */
  function barNote(r) {
    if (!r.bars) return;
    for (const b of r.bars) { b.floors = Math.max(0, ...r.floors.filter((f) => f.cells.some((x) => x.bar === b.i)).map((f) => f.k)); b.cores = r.cores.filter((c) => c.bar === b.i).length; }
    r.notes.push(`여러 동: ${r.bars.map((b) => `${b.no}동 ${fmt(b.len, 1)}×${fmt(b.dep, 1)}m ${b.floors}층(코어·계단 ${b.cores}개소)`).join(' / ')}${r.sc.mix ? ' — 저층부로 이어짐' : ''}`);
  }
  const barStairIssues = (BL, bs) => bs.filter((b) => b.needStairs > b.cores).map((b) => `${b.no}동 직통계단 ${b.cores}/${b.needStairs}개소 — 둘 자리가 없음`);
  const evN = (r) => (r.dongs || r.bars ? r.cores.reduce((a, c) => a + (c.ev || 0), 0) : r.spec.evTot); // 승강기 합계(아파트는 계단실마다)
  const useShort = (u, r) => (u === 'pilotis' ? '필로티(주차)' : u === 'n2' ? '근린생활' : r.sc.kind === 'offi' ? '오피스텔' : u === 'apt' ? '아파트' : u === 'mh' ? r.type : u === 'off' ? '업무' : ((AP.useByCode(u) || {}).name || u));
  const corrA = (sc, a) => (sc.mix ? a * 1.2 / (9.2 + 1.2) : sc.housing ? 0 : sc.room ? sc.room.cw * a / (2 * sc.room.d + sc.room.cw) : sc.kind === 'offi' ? 1.8 * a / (2 * 7 + 1.8) : sc.id === 'off' ? a * 0.06 : a * 0.04);

  /* 가장 높은 층 안에 코어를 놓고(북쪽에 붙임), 필요하면 둘째 계단을 멀리 둔다. 못 놓으면 층을 낮춘다 */
  /* 여러 동: 동마다 따로 코어를 놓고 층을 합침(동마다 최고 층수가 다름) */
  function barTops(sets, N0, Bs, sc, pil, BL, o) {
    const cellA = Bs.step * Bs.step, out = [], cores = [];
    for (const b of BL.bars) {
      const bs = sets.slice(0, N0).map((s, i) => (o.pod && i < o.pod ? BL.cells.filter((x) => x.bar === b.i && x.n > i) : s.filter((x) => x.bar === b.i)));
      while (bs.length && !bs[bs.length - 1].length) bs.pop();
      if (bs.length <= o.pod) continue;
      const N = bs.length, ref = bs[Math.min(N - 1, Math.max(1, o.pod))].length * cellA;
      const upf = sc.housing && o.unit ? Math.floor(ref * 0.82 / (o.unit * 1.08)) : 0;
      const spec = coreSpec(sc, { N, NB: o.NB, fhMax: Math.max(o.fh0, o.fh), floors: bs.map((s, i) => ({ k: i + 1, area: s.length * cellA, top: o.tops[i], fh: i ? o.fh : o.fh0, room: Math.max(0, s.length * cellA - 30 - corrA(sc, s.length * cellA)) })), gfaTotal: bs.reduce((a, s) => a + s.length * cellA, 0), height: o.tops[N - 1], unitsPerCore: Math.min(upf, sc.perCore || 99) }, Bs);
      const t = barCore(bs, N, Bs, sc, pil, spec, BL, b, o);
      if (!t || t.N <= o.pod) continue;
      for (const c of t.cores) { c.bar = b.i; cores.push(c); }
      out.push({ b, t, spec });
    }
    if (!out.length) return null;
    const N = Math.max(...out.map((x) => x.t.N)), lead = out.reduce((a, x) => (x.t.N > a.t.N ? x : a));
    const o1 = lead.t.floors, floors = [];
    const alive = new Map(out.map((x) => [x.b.i, x.t.N]));
    const tag = new Map(BL.cells.map((x) => [x.c, x.bar]));
    for (let k = 1; k <= N; k++) {
      const cells = k <= o.pod ? sets[k - 1].map((x) => ({ c: x.c, n: x.n, bar: tag.get(x.c) })) : sets[k - 1].filter((x) => (alive.get(x.bar) || 0) >= k);
      floors.push(Object.assign({}, o1[k - 1], { k, cells, area: cells.length * cellA }));
    }
    const walkInfo = out.map((x) => x.t.walkInfo).filter(Boolean).reduce((a, w) => (!a || w.max > a.max ? w : a), null);
    return { cores, N, floors, walkInfo, spec: lead.spec };
  }

  /* 한 동의 코어: 판 깊이 방향으로 길게(폭을 줄임), 북쪽 복도에 붙임. 계단 하나면 가운데, 둘 이상이면 양 끝부터
     둘째 계단은 거실 300㎡(직통계단 2개소 대상)가 되는 층까지만 올라감 — 위가 좁아지는 동 */
  function barCore(bs, N0, Bs, sc, pil, spec, BL, b, o) {
    const st = Bs.step, cellA = st * st, K = AP.SPPlan.key, dep = b.d;
    const al = (r) => (BL.byV ? [r[0], r[2]] : [r[1], r[3]]), ac = (r) => { const q = BL.byV ? [r[1], r[3]] : [r[0], r[2]]; return BL.sg > 0 ? q[1] : -q[0]; }; // 줄 방향 범위, 북쪽 끝
    const ctr = (r) => Bs.toW((r[0] + r[2]) / 2 * st, (r[1] + r[3]) / 2 * st);
    const ring = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([u, v]) => Bs.toW(u * st, v * st));
    const R0 = AP.Law.value(Bs.p, 'core.law'), thr = R0.twoStairHousing;
    for (let N = N0; N > o.pod; N--) {
      const top = bs[N - 1], ref = bs[Math.min(N - 1, Math.max(1, o.pod))].length * cellA;
      const list = [], used = new Set();
      const mapOf = (set) => { const m = new Map(); for (const x of set) { const k = K(x.c.iu, x.c.iv); if (!used.has(k)) m.set(k, x); } return m; };
      const put = (set, wA, dA, score, extra) => {
        const m = mapOf(set), a = Math.ceil(wA / st - 1e-9), d = Math.min(dep, Math.ceil(dA / st - 1e-9));
        const r = placeRect(m, BL.byV ? a : d, BL.byV ? d : a, (q) => (al(q)[1] - al(q)[0] === a ? 1e6 : 0) + ac(q) * 1e3 + score((al(q)[0] + al(q)[1]) / 2));
        if (!r) return null;
        for (let u = r[0]; u < r[2]; u++) for (let v = r[1]; v < r[3]; v++) used.add(K(u, v));
        const c = Object.assign({ r, cw: ctr(r), ring: ring(r), area: (r[2] - r[0]) * (r[3] - r[1]) * cellA, stair: true }, extra);
        list.push(c); return c;
      };
      const tOf = (set) => { let a = Infinity, z = -Infinity; for (const x of set) { const t = BL.byV ? x.c.iu : x.c.iv; a = Math.min(a, t); z = Math.max(z, t + 1); } return [a, z]; };
      const upf = sc.housing && o.unit ? Math.floor(ref * 0.82 / (o.unit * 1.08)) : 0;
      const nMain = sc.housing && sc.perCore <= 4 && upf ? Math.max(1, Math.ceil(upf / sc.perCore)) : 1;
      // 둘째 계단이 필요한 가장 높은 층
      let k2 = 0; if (spec.stairs >= 2 && nMain < 2) for (let k = 3; k <= N; k++) if (bs[k - 1].length * cellA - spec.main.area >= thr) k2 = k;
      const [t0, t1] = tOf(top), mid = (t0 + t1) / 2, many = nMain > 1 || k2 > 0;
      const dA = Math.min(dep * st, Math.max(spec.sL + 0.4, spec.main.area / 3.4)), wA = Math.max(3.2, spec.main.area / dA);
      let fail = false;
      for (let i = 0; i < nMain && !fail; i++) {
        const want = nMain === 1 ? (many ? t1 : mid) : t0 + (t1 - t0) * i / (nMain - 1);
        if (!put(top, wA, dA, (t) => -Math.abs(t - want), { main: true, parts: spec.main.parts, ev: spec.main.ev })) fail = true;
      }
      if (fail) continue;
      if (k2) {
        const set = bs[k2 - 1], tc = (al(list[0].r)[0] + al(list[0].r)[1]) / 2;
        const c = put(set, 3.2, spec.sL + 0.6, (t) => Math.abs(t - tc), { main: false, parts: spec.sub.parts, ev: 0 });
        if (c) { c.sep = F.dist(c.cw, list[0].cw); c.minSep = b.len * (N >= 6 ? 1 / 3 : 1 / 2); }
      }
      // 보행거리(층마다 올라온 계단만) — 넘으면 가장 먼 곳 가까이 계단 추가
      const evalW = () => {
        let worst = null;
        for (const k of new Set([1, Math.floor((N + 1) / 2), k2, N])) {
          if (!k || k > N) continue;
          const ks = new Set(bs[k - 1].map((x) => K(x.c.iu, x.c.iv)));
          const w = AP.SPPlan.walk(ks, list.filter((c) => ks.has(K(c.r[0], c.r[1]))).map((c) => ({ r: c.r, stair: true })), st);
          if (!worst || w.max > worst.max) worst = Object.assign(w, { k });
        }
        return worst;
      };
      let W = evalW();
      for (let i = 0; i < 6 && W && W.far && W.max > spec.walk; i++) {
        const [fu, fv] = W.far.split(':').map(Number), tf = BL.byV ? fu : fv;
        if (!put(bs[W.k - 1], 3.2, spec.sL + 0.6, (t) => -Math.abs(t - tf), { main: false, parts: spec.sub.parts, ev: 0, why: '보행거리' })) break;
        W = evalW();
      }
      b.needStairs = k2 ? 2 : nMain;
      const f0 = o.fh0, f1 = o.fh, par = +settings(Bs.p).parapet || 0;
      const floors = bs.slice(0, N).map((q, i) => ({ k: i + 1, cells: q, area: q.length * cellA, pil: pil && i === 0, fh: i ? f1 : f0, top: f0 + i * f1 + par }));
      return { cores: list, N, floors, walkInfo: W };
    }
    return null;
  }

  function topFor(sets, N0, Bs, sc, pil, spec) {
    const step = Bs.step, cellA = step * step;
    for (let N = N0; N >= 1; N--) {
      const topSet = sets[N - 1];
      const map = new Map(topSet.map((x) => [x.c.iu + ':' + x.c.iv, x]));
      // 공동주택: 층당 세대 수로 코어 수(계단실형 코어당 4세대 이하)
      const plate = sets[Math.min(1, N - 1)].length * cellA;
      const unit = +settings(Bs.p).opt[sc.id].unit || sc.unit || 0;
      let nCore0 = 1;
      if (sc.housing && unit) { const upf = Math.floor(plate * 0.82 / (unit * 1.08)); nCore0 = Math.max(1, Math.ceil(upf / (sc.perCore || 4))); }
      else nCore0 = Math.max(1, Math.ceil(spec.main.area / 140)); // 큰 코어는 둘 이상으로 나눔(계단도 나뉨)
      const dims = (A) => { const d = Math.min(9, Math.max(spec.sL + 0.4, Math.sqrt(A / 1.3))); return [A / d, d]; };
      const take = (r) => { for (let u = r[0]; u < r[2]; u++) for (let v = r[1]; v < r[3]; v++) map.delete(u + ':' + v); };
      const ctr = (r) => Bs.toW((r[0] + r[2]) / 2 * step, (r[1] + r[3]) / 2 * step);
      const ring = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([u, v]) => Bs.toW(u * step, v * step));
      // 위층 판의 무게중심
      let gx = 0, gy = 0; for (const x of topSet) { gx += x.c.c[0]; gy += x.c.c[1]; } gx /= topSet.length || 1; gy /= topSet.length || 1;
      // 판이 얇아 코어가 안 들어가면 코어를 더 작게 나눠 다시(층을 낮추기 전에)
      let list = [], fail = true, nCore = nCore0;
      for (nCore = nCore0; nCore <= nCore0 + 3 && fail; nCore++) {
      map.clear(); for (const x of topSet) map.set(x.c.iu + ':' + x.c.iv, x);
      list = []; fail = false;
      const each = spec.main.area / nCore + (nCore > 1 && !sc.housing ? (nCore - 1) * spec.sub.area / nCore : 0);
      for (let i = 0; i < nCore; i++) {
        const [w, d] = dims(each);
        const a = Math.ceil(w / step), b = Math.ceil(d / step);
        const prev = list.map((c) => c.cw);
        const r = placeRect(map, a, b, (rr) => {
          const q = ctr(rr);
          // 외벽(대지 경계 쪽)에 붙이고 북쪽 우선 — 남향 실과 지하 주차 차로를 비워 둠
          let s = (q[1] - gy) * 0.6 - F.polyDist(q, Bs.ring) * 4 - Math.abs(q[0] - gx) * 0.15;
          for (const pq of prev) s += Math.min(F.dist(q, pq), 30) * 3; // 코어끼리 떨어지게
          return s;
        });
        if (!r) { fail = true; break; }
        take(r);
        list.push({ r, cw: ctr(r), ring: ring(r), area: (r[2] - r[0]) * (r[3] - r[1]) * cellA, stair: true, main: true, parts: nCore > 1 ? spec.main.parts.map(([n, a]) => [n, a / nCore]) : spec.main.parts, ev: Math.ceil(spec.main.ev / nCore) });
      }
      }
      nCore--;
      if (fail) continue;
      // 둘째 직통계단: 판 대각선의 1/2(스프링클러 시 1/3) 이상 떨어지게
      const need2 = spec.stairs >= 2 && nCore < 2;
      if (need2) {
        const [w, d] = [2.8 + 0.4, spec.sL + 0.6];
        const a = Math.ceil(w / step), b = Math.ceil(d / step);
        const bb = bboxOf(topSet.map((x) => x.c.c)), diag = Math.hypot(bb[2] - bb[0], bb[3] - bb[1]);
        const minD = diag * (N >= 6 ? 1 / 3 : 1 / 2);
        const r = placeRect(map, a, b, (rr) => { const q = ctr(rr); const dd = F.dist(q, list[0].cw); return (dd >= minD ? 1000 : dd * 10) - F.polyDist(q, Bs.ring) * 4; });
        if (r) { take(r); const q = ctr(r); list.push({ r, cw: q, ring: ring(r), area: (r[2] - r[0]) * (r[3] - r[1]) * cellA, stair: true, main: false, parts: spec.sub.parts, ev: 0, sep: F.dist(q, list[0].cw), minSep: minD }); }
      }
      // 피난 보행거리(최단 경로) — 넘으면 가장 먼 곳 가까이에 직통계단을 더 둔다(영 제34조 제1항)
      const K = AP.SPPlan.key;
      const evalWalk = () => {
        const cs = list.map((c) => ({ r: c.r, stair: c.stair }));
        const idx = [...new Set([0, Math.floor((N - 1) / 2), N - 1])];
        let worst = null;
        for (const i of idx) { const w = AP.SPPlan.walk(new Set(sets[i].map((x) => K(x.c.iu, x.c.iv))), cs, step); if (!worst || w.max > worst.max) worst = Object.assign(w, { k: i + 1 }); }
        return worst;
      };
      let W = evalWalk(), added = 0;
      while (W && W.far && W.max > spec.walk && added < 6) {
        const [fu, fv] = W.far.split(':').map(Number);
        const a = Math.ceil(3.2 / step), b = Math.ceil((spec.sL + 0.6) / step);
        const r = placeRect(map, a, b, (rr) => -Math.hypot((rr[0] + rr[2]) / 2 - fu, (rr[1] + rr[3]) / 2 - fv) - F.polyDist(ctr(rr), Bs.ring) * 0.5);
        if (!r) break;
        take(r); added++;
        list.push({ r, cw: ctr(r), ring: ring(r), area: (r[2] - r[0]) * (r[3] - r[1]) * cellA, stair: true, main: false, parts: spec.sub.parts, ev: 0, why: '보행거리' });
        W = evalWalk();
      }
      const floors = sets.slice(0, N).map((s, i) => ({ k: i + 1, cells: s, area: s.length * cellA, pil: pil && i === 0 }));
      const o = settings(Bs.p).opt[sc.id];
      const f0 = Math.max(2.4, +o.fh0 || sc.fh0), f1 = Math.max(2.4, +o.fh || sc.fh);
      floors.forEach((f, i) => { f.fh = i ? f1 : f0; f.top = f0 + i * f1 + (+settings(Bs.p).parapet || 0); });
      return { cores: list, N, floors, walkInfo: W };
    }
    return null;
  }

  /* 02 법규 검토에 넣을 계획값 */
  function planOf(Bs, r) {
    const sc = r.sc, pl = { uses: [] };
    const by = {};
    for (const f of r.floors) {
      if (f.use === 'pilotis') continue;
      const key = f.use === sc.use && sc.kind ? sc.kind : f.use;
      by[key] = by[key] || { use: f.use, area: 0, kind: f.use === sc.use ? sc.kind : undefined };
      by[key].area += f.area - (f.n2A || 0);
      if (f.n2A) { by.n2 = by.n2 || { use: 'n2', area: 0 }; by.n2.area += f.n2A; }
    }
    // 필로티 층 코어 면적은 주용도에 넣음
    const pil = r.floors.find((f) => f.pil);
    if (pil) { const m = by[sc.kind || sc.use]; if (m) m.area += pil.gfa; }
    for (const u of Object.values(by)) {
      const x = { use: u.use, area: String(Math.round(u.area)) };
      if (u.kind === 'offi') Object.assign(x, { kind: 'offi', units: String(r.units), excl: String(Math.round(r.excl)), small: String(r.small) });
      pl.uses.push(x);
    }
    pl.floorsAbove = String(r.N);
    pl.gfaAbove = String(Math.round(r.gfa * 100) / 100);
    pl.buildingArea = String(Math.round(r.ba * 100) / 100);
    pl.height = String(Math.round(r.height * 10) / 10);
    pl.floorHeight = String(r.fh);
    if (sc.housing) { pl.units = String(r.units); pl.exclusiveTotal = String(Math.round(r.excl)); pl.smallUnits = String(r.small); }
    else { pl.units = ''; pl.exclusiveTotal = ''; pl.smallUnits = ''; }
    return pl;
  }
  function parkReq(p, pl) {
    const c = JSON.parse(JSON.stringify(p));
    Object.assign(c.plan, pl, { bcr: '', far: '' });
    try { const r = AP.Review.run(c).parking; return { total: r.total, items: r.items }; } catch (e) { return { total: 0, items: [] }; }
  }

  /* ── 지하 주차 · 지상 주차 ───────────────────── */
  function rampCands(Bm, Bs, W, L) {
    const roadSegs = Bs.E.filter((e) => Bs.rd[e.i].road);
    if (!roadSegs.length) return [];
    const out = [];
    const n = Bm.length;
    for (let i = 0; i < n; i++) {
      const a = Bm[i], b = Bm[(i + 1) % n], len = F.dist(a, b);
      if (len < L + 0.5) continue;
      const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], nn = [-t[1], t[0]]; // ccw → 안쪽
      for (const [s0, dir] of [[a, t], [b, [-t[0], -t[1]]]]) {
        const nrm = dir === t ? nn : nn;
        const p0 = [s0[0] + dir[0] * 0.05, s0[1] + dir[1] * 0.05];
        const r = [p0, [p0[0] + dir[0] * L, p0[1] + dir[1] * L], [p0[0] + dir[0] * L + nrm[0] * W, p0[1] + dir[1] * L + nrm[1] * W], [p0[0] + nrm[0] * W, p0[1] + nrm[1] * W]];
        if (!r.every((q) => F.inside(q, Bm) || F.polyDist(q, Bm) < 0.06)) continue;
        const top = [p0[0] + nrm[0] * W / 2, p0[1] + nrm[1] * W / 2];
        const bot = [top[0] + dir[0] * (L + 1), top[1] + dir[1] * (L + 1)];
        const dRoad = Math.min(...roadSegs.map((e) => F.segDist(top, e.a, e.b)));
        out.push({ ring: PL.ccw(r), top, bot, dRoad });
      }
    }
    return out.sort((x, y) => x.dRoad - y.dRoad).slice(0, 4);
  }
  function parking(Bs, r) {
    const g = settings(Bs.p), req = r.parkReq.total || 0;
    const pk = Object.assign({ aisle: 6, ext: 30, dis: 3, ev: 5, light: 10, fam: 10, angle: 'auto' }, (Bs.p.pk && Bs.p.pk.opt) || {});
    const out = { req, ground: 0, perB: 0, floorsB: 0, ramp: null, notes: [] };
    // 1층 필로티 주차(다세대·연립) — 건물 밑과 빈 땅
    if (r.sc.ground === 'pilotis') {
      const Bg = PL.inset(Bs.ring, 0.3);
      const L0 = AP.Parking.layout(Bg, r.cores.map((c) => c.ring), Bs.E.find((e) => Bs.rd[e.i].road) ? mid(Bs.E.find((e) => Bs.rd[e.i].road)) : null, Object.assign({}, pk, { ext: 0 }));
      const n0 = L0 ? L0.n : 0;
      const capLs = Math.max(0, Math.floor((Bs.area0 - r.coreA - r.landscape.req) / 22));
      out.ground = Math.min(n0, capLs);
      out.groundLayout = L0;
      out.notes.push(`1층 필로티·빈 땅 주차 ${out.ground}대(조경 면적을 빼고 대당 약 22㎡로 상한)`);
    }
    const rest = Math.max(0, req - out.ground);
    if (!rest) return out;
    const Bm = PL.inset(Bs.ring, Math.max(0, +g.bsmt || 0));
    out.Bm = Bm;
    const W = req >= 50 ? 6 : 3.3, fhB = 3.6, L = fhB / 0.17;
    out.rampW = W; out.rampL = L;
    const holes = r.cores.map((c) => c.ring);
    // 도로가 지하 1층 높이만큼 낮으면 경사로 없이 바로 들어감(지하 한 층으로 될 때)
    const lowE = Bs.E.filter((e) => Bs.rd[e.i].road && +Bs.rd[e.i].lv <= -2.7 && +Bs.rd[e.i].lv >= -7).sort((a, b) => b.L - a.L)[0];
    if (lowE) {
      const m = mid(lowE), ent = [m[0] - lowE.out[0] * ((+g.bsmt || 0) + 0.5), m[1] - lowE.out[1] * ((+g.bsmt || 0) + 0.5)], lay = AP.Parking.layout(Bm, holes, ent, pk);
      const lost0 = Math.ceil(Math.max(40, r.gfa * 0.03) / 30), lv = -Bs.rd[lowE.i].lv;
      if (lay && lay.n - lost0 >= rest) { out.level = { e: lowE.i, lv, ent }; out.lay0 = lay; }
      else if (lay) out.notes.push(`${lowE.i + 1}번 도로가 ${fmt(lv, 1)}m 낮아 지하 1층으로 바로 들어갈 수 있음 — 지하 2층부터는 안쪽 경사로 필요`);
      if (out.level) out.notes.push(`${lowE.i + 1}번 도로가 ${fmt(lv, 1)}m 낮아 지하 1층에 경사로 없이 진입 — 높이차가 드러나는 도로변 ${fmt(lowE.L, 0)}m에는 옹벽 대신 근린생활시설을 둘 수 있음(면적은 따로 계산)`);
    }
    const cands = out.level ? [] : rampCands(Bm, Bs, W, L);
    let best = null;
    for (const c of cands) {
      const lay = AP.Parking.layout(Bm, holes.concat([c.ring]), c.bot, pk);
      if (lay && (!best || lay.n > best.lay.n)) best = { c, lay };
    }
    if (out.level) best = { c: null, lay: out.lay0 };
    else if (!best) {
      const lay = AP.Parking.layout(Bm, holes, null, pk);
      best = { c: null, lay };
      out.notes.push('경사로(직선 17%)를 둘 곧은 변이 부족 — 기계식 주차 또는 경사로 형태 검토');
    }
    out.ramp = best.c; out.layout = best.lay;
    // 지하층 피난 보행거리 — 넘으면 가장 먼 곳에 지하 전용 직통계단(지상 출구)을 더하고 주차를 다시 배치
    {
      const st = Bs.step, K = AP.SPPlan.key, lim = (AP.Law.value(Bs.p, 'core.law') || {}).walk || 50;
      const cells = Bs.cells.filter((c) => F.inside(c.c, Bm)), keys = new Set(cells.map((c) => K(c.iu, c.iv)));
      const stairs = r.cores.filter((c) => c.stair).map((c) => ({ r: AP.SPFloor.coreCells(c, st), stair: true }));
      const a = Math.ceil(3.2 / st), b = Math.ceil(((r.spec && r.spec.sL) || 6) + 0.6) / st | 0;
      const extra = [];
      for (let it = 0, mx = Math.max(4, Math.ceil(cells.length * st * st / 2500)); it < mx; it++) { // 넓은 지하는 계단이 더 필요
        const w = AP.SPPlan.walk(keys, stairs.concat(extra.map((x) => ({ r: x.r, stair: true }))), st);
        if (!w.far || w.max <= lim) break;
        const [fu, fv] = w.far.split(':').map(Number);
        let pick = null, pd = Infinity;
        for (let du = -12; du <= 12; du++) for (let dv = -12; dv <= 12; dv++) for (const [A, B] of [[a, b], [b, a]]) {
          const u0 = fu + du - (A >> 1), v0 = fv + dv - (B >> 1);
          let okr = true;
          for (let u = u0; u < u0 + A && okr; u++) for (let v = v0; v < v0 + B; v++) if (!keys.has(K(u, v))) { okr = false; break; }
          if (!okr) continue;
          const d = Math.hypot(du, dv);
          if (d < pd) { pd = d; pick = [u0, v0, u0 + A, v0 + B]; }
        }
        if (!pick) break;
        extra.push({ r: pick, ring: [[pick[0], pick[1]], [pick[2], pick[1]], [pick[2], pick[3]], [pick[0], pick[3]]].map(([u, v]) => Bs.toW(u * st, v * st)) });
      }
      if (extra.length) {
        const lay = AP.Parking.layout(Bm, holes.concat(best.c ? [best.c.ring] : [], extra.map((x) => x.ring)), best.c ? best.c.bot : out.level ? out.level.ent : null, pk);
        if (lay) out.layout = best.lay = lay;
        out.extra = extra;
        out.notes.push(`지하 보행거리 ${lim}m 이내로 지하 전용 직통계단 ${extra.length}개소 추가(지상 출구 — 영 제34조 제1항)`);
      }
    }
    const me = Math.max(40, (r.gfa) * 0.03);
    out.me = me;
    const lost = Math.ceil(me / 30);
    out.perB = best.lay ? best.lay.n : 0;
    if (out.perB < 1) { out.notes.push('지하층에 주차 구획이 나오지 않음 — 기계식 주차 검토'); out.floorsB = null; return out; }
    out.floorsB = Math.ceil((rest + lost) / out.perB);
    out.lost = lost;
    // 자주식 우선 — 지하 층수 한도를 넘으면 부족분만 2단 승강식(퍼즐) 기계식으로
    const maxB = Math.max(1, Math.round(+g.maxB || 4));
    if (out.floorsB > maxB) {
      const c = best.lay.count || {}, slot = (c.std || 0) + (c.ext || 0) + (c.light || 0);
      let fB = maxB, mech = rest + lost - fB * out.perB;
      while (mech > fB * slot && fB < 12) { fB++; mech = rest + lost - fB * out.perB - 0; mech = Math.max(0, mech); if (mech <= fB * slot) break; }
      out.floorsB = fB; out.mech = Math.max(0, Math.min(mech, fB * slot));
      out.notes.push(`자주식 지하 ${maxB}층 한도 — 부족 ${out.mech}대는 2단 승강식(퍼즐) 기계식으로(일반 구획 위 1대, 주차층 층고 약 4.2m 이상). ${Bs.p.plan && /apt|mh/.test(r.sc.id) ? '공동주택은 기계식 주차 법정대수 인정·설치 비율을 조례로 확인' : '기계식주차장 안전도 인증·검사 대상(주차장법 제19조의5)'}`);
    }
    // 종류별 구획(층 배치 × 층수) — 확장형이 법정 대수 기준 비율에 못 미치면 비율을 올려 다시 배치
    const TR = AP.Law.value(Bs.p, 'parking.types') || { ext: 30, extFrom: 50 };
    const types = () => { out.types = {}; for (const [k, v] of Object.entries(best.lay.count || {})) out.types[k] = v * out.floorsB; };
    types();
    const needExt = req >= TR.extFrom ? Math.ceil(req * TR.ext / 100) : 0;
    if (needExt && (out.types.ext || 0) + (out.types.fam || 0) < needExt && out.floorsB) {
      const pct = Math.min(100, Math.ceil(needExt / out.floorsB / Math.max(1, best.lay.n) * 100) + 2);
      const lay = AP.Parking.layout(Bm, holes.concat(best.c ? [best.c.ring] : [], (out.extra || []).map((x) => x.ring)), best.c ? best.c.bot : null, Object.assign({}, pk, { ext: pct }));
      if (lay) {
        const c = lay.count || {}, slot = ((c.std || 0) + (c.light || 0)) * out.floorsB;
        const mech = out.mech != null ? Math.max(0, rest + lost - out.floorsB * lay.n) : 0;
        if (lay.n * out.floorsB + mech - lost >= rest && mech <= slot) { best.lay = out.layout = lay; out.perB = lay.n; if (out.mech != null) out.mech = mech; types(); }
      }
    }
    if (out.perB < 8) out.notes.push(`층당 ${out.perB}대 — 경사로 대비 효율이 낮아 기계식(승강기식) 주차가 유리할 수 있음`);
    out.notes.push(`기계·전기실 약 ${fmt(me, 0)}㎡(지상 연면적의 3%) → 주차 ${lost}대분 제외`);
    if (W === 6) out.notes.push('주차 50대 이상 — 경사로 2차로(6m) 또는 1차로 2개(주차장법 시행규칙 제6조)');
    return out;
  }
  const mid = (e) => [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];

  /* ── 전체 계산(캐시) ─────────────────────────── */
  function sigOf(p, noOpt) {
    const s = p.site, g = settings(p);
    return JSON.stringify([s.siteArea, s.zone, s.zones, s.flags, s.heightLimit, s.dupaBcr, s.dupaFar, s.dupaHeight, s.region, s.planB, (s.parcels || []).map((x) => [x.pnu, x.on, x.ring && x.ring.length]),
      p.plan.bcr, p.plan.far, p.law, g.bsmt, g.maxB, g.roads, noOpt ? 0 : g.opt, g.parapet, g.noSun, g.up, g.zoneH, g.loss, g.pp.use, (s.parcels || []).map((x) => x.zoneParts), p.housing && p.housing.center, p.pk && p.pk.opt && Object.assign({}, p.pk.opt, { floors: "" })]);
  }
  /* 평면에서 호실을 못 나눈 맨 위 자투리층은 뺌(그만큼 연면적 감소) */
  function dropEmptyTop(Bs, r) {
    const fl = r.floors, sc = r.sc;
    if (!(sc.housing || isU(sc))) return;
    let cut = 0;
    while (fl.length > 1) { const f = fl[fl.length - 1]; if (f.use !== sc.use || f.units || f.open) break; fl.pop(); cut++; }
    if (!cut) return;
    r.N = fl.length; r.gfa = fl.reduce((a, f) => a + (f.pil ? f.gfa : f.area), 0); r.far = r.gfa / Bs.siteEff * 100;
    r.height = fl[fl.length - 1].top; r.houseA = fl.filter((f) => f.use === sc.use).reduce((a, f) => a + f.area - (f.n2A || 0), 0);
    if (r.mixInfo) { const non = fl.reduce((a, f) => a + (f.use !== sc.use ? f.area : f.n2A || 0), 0); Object.assign(r.mixInfo, { res: r.gfa - non, non, share: non / r.gfa * 100, houseFloors: fl.filter((f) => f.use === sc.use).length }); }
    r.notes.push(`맨 위 ${cut}개 층은 세대·호실을 나눌 수 없는 자투리라 뺌`);
  }
  /* 향·통풍·분할 점수(0~1): 남향 1·동서 0.5·북향 0 (60%), 맞통풍 1·2면 0.5 (25%), 분할 효율(세대 면적/코어 뺀 판) (15%) */
  const pct = (a, n) => `${n ? Math.round(a / n * 100) : 0}%`;
  function qScore(r) {
    const q = r.qual; if (!q || !q.n) return 0;
    return 0.6 * (q.S + 0.5 * q.EW) / q.n + 0.25 * (q.cross + 0.5 * q.corner) / q.n + 0.15 * Math.min(1, q.eff || 0);
  }
  const ORI = { max: '최대 볼륨', bars: '여러 동', wing: '도로변 꺾임 판', slab: '판상형', cross: '십자형 탑상', combo: '탑상 + 판상' };
  /* 배치 대안 비교표 + 선택 */
  function altTable(r, g) {
    if (!r.alts) return '';
    const sel = g.opt[r.id].ori || 'auto', m = r.alts.reduce((a, x) => (r.id === 'apt' ? x.gfa > a.gfa : false) ? x : a, r.alts[0]), apt = r.id === 'apt';
    return `<div class="sp-altw"><table class="tbl sp-alt"><thead><tr><th>배치 대안</th><th>규모</th><th>연면적<br>용적률</th><th>${uN(r.sc)}</th><th>남향<br>맞통풍</th><th>분할<br>효율</th><th>점수</th></tr></thead><tbody>
      ${r.alts.map((x) => `<tr ${x.on ? 'class="on"' : ''}><th>${ORI[x.k]}${x.on ? ' ✓' : ''}${x.issues ? `<br><span class="small muted">확인 ${x.issues}건</span>` : ''}</th><td class="num">${x.bars}동<br>${x.N}층</td><td class="num">${fmt(x.gfa, 0)}㎡<br>${fmt(x.far, 0)}%${x !== m ? ` <span class="small muted">(${x.gfa >= m.gfa ? '+' : ''}${fmt((x.gfa / m.gfa - 1) * 100, 0)}%)</span>` : ''}</td><td class="num">${x.units}</td><td class="num">${pct(x.qual.S, x.units)}<br>${pct(x.qual.cross, x.units)}</td><td class="num">${fmt(x.qual.eff * 100, 0)}%</td><td class="num">${fmt(x.q * 100, 0)}</td></tr>`).join('')}
      </tbody></table></div>
      ${r.why ? `<dl class="sp-why">${r.why.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      <div class="sp-qual small"><label class="fld inl"><span>배치 기준</span><select data-sp-o="${r.id}.ori">${[['auto', '자동 비교'], ...(apt ? [['slab', '판상형(계단실형)'], ['cross', '십자형 탑상(날개별 층수)'], ['combo', '탑상 + 작은 평형 판상']] : [['max', '최대 볼륨'], ['bars', '여러 동(동마다 코어)']]), ...(r.sc.mix || r.sc.kind === 'offi' ? [['wing', '도로변 꺾임 판']] : [])].map(([v, t]) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        ${sel === 'auto' ? `<label class="fld inl"><span>허용 연면적 감소</span><input type="number" min="0" max="60" step="1" class="w5" data-sp-f="loss" value="${esc(g.loss)}"> %</label>` : ''}${r.oriMiss ? `<span class="warn-line">고른 배치(${ORI[sel]})는 이 대지에 놓을 수 없어 ${apt ? '다른 배치' : '최대 볼륨'}${apt ? '를' : '을'} 보여 줍니다.</span>` : ''}
        <span class="muted">점수 = 향 60 + 통풍 25 + 분할 효율 15. 자동은 연면적이 허용치 안에서 줄고 검토 문제가 늘지 않는 안 중 점수가 가장 높은 안${r.sc.mix ? '. 폭 20m 이상 도로에 접하면 도로변 꺾임 판을 우선' : ''}</span></div>`;
  }
  /* 판상 아파트: 계단실형 세대는 앞뒤가 외기(맞통풍), 향은 동의 앞면 방향 */
  function slabQual(Bs, r) {
    const eff = r.excl * 1.08 / Math.max(1, r.gfa - r.floors.reduce((a, f) => a + f.core, 0)); // 세대 면적 / 코어 뺀 바닥
    if (r.tower) { // 십자형: 거실이 있는 날개 끝의 방향, 양옆 창으로 맞통풍
      const q = { n: r.units, S: 0, EW: 0, N: 0, cross: r.units, corner: 0, single: 0, eff: Math.min(1, eff) };
      for (const d of r.dongs) for (const m of d.mods) if (m.wing) q[m.south >= 0.707 ? 'S' : m.south > -0.707 ? 'EW' : 'N'] += m.nf * m.tpl.n;
      return q;
    }
    const o0 = Bs.toW(0, 0), dW = Bs.toW(0, 1), northHigh = dW[1] > o0[1];
    const n = northHigh ? [0, -1] : [0, 1], w = Bs.toW(n[0], n[1]), L = Math.hypot(w[0] - o0[0], w[1] - o0[1]) || 1, cosS = -(w[1] - o0[1]) / L;
    const k = cosS >= 0.707 ? 'S' : cosS > -0.707 ? 'EW' : 'N', N = r.units || 0;
    const q = { n: N, S: 0, EW: 0, N: 0, cross: N, corner: 0, single: 0, eff: Math.min(1, eff) };
    q[k] = N; return q;
  }
  function compute(p) {
    const k = sigOf(p);
    if (S.key === k && S.res) return S.res;
    const old = S.memo.get(k); if (old) { S.key = k; S.res = old; return old; }
    // 용도별 결과를 따로 기억 — 한 용도의 가정만 바꾸면 그 용도만 다시 계산
    let C = S.part; const kb = sigOf(p, true);
    const Bs = C && C.key === kb && C.p === p ? C.Bs : base(p);
    if (!C || C.Bs !== Bs) C = S.part = { key: sigOf(p, true), p, Bs, m: {} };
    if (!Bs) { S.part = null; S.key = k; S.res = { err: '대지 경계나 대지면적이 없습니다. 01 대지 정보에서 필지를 등록하세요.' }; return S.res; }
    const g = settings(p);
    const review = (r) => { // 층별 평면 검토(피난 보행거리·방화구획·계단) 결과를 판정에 넣음
      if (!AP.SPFloor) return;
      r.issues = r.issues0.slice(); r.floorReview = AP.SPFloor.review(Bs, r);
      for (const x of r.floorReview) if (x.check) for (const t of x.check.issues) r.issues.push(`${x.g.label}: ${t}`);
    };
    const run = (sc, ctx) => {
      const r = scheme(Bs, sc, ctx);
      // 평면(호실 나누기)에서 나온 세대·호실 수로 다시 법정 주차
      if (r.ok && r.dongs == null && AP.SPFloor) { AP.SPFloor.adopt(Bs, r); dropEmptyTop(Bs, r); barNote(r); r.plan = planOf(Bs, r); r.parkReq = parkReq(Bs.p, r.plan); if (r.sc.housing && !r.units) { r.ok = false; r.issues.push('평면에서 세대를 나눌 수 없음'); } }
      r.issues0 = r.issues.slice();
      return r;
    };
    const finish = (r) => { if (r.ok) { r.pk = parking(Bs, r); review(r); if (r.dongs) r.qual = slabQual(Bs, r); } return r; };
    const make = (sc) => {
      try {
        // 아파트: 판상형과 십자형 탑상을 모두 만들어, 연면적이 허용치 안에서 줄고 문제가 늘지 않는 안 중 점수가 높은 안
        if (sc.id === 'apt') {
          const sel = ['slab', 'cross', 'combo'].includes(g.opt.apt.ori) ? g.opt.apt.ori : 'auto', ls = Math.min(60, Math.max(0, +g.loss || 0));
          const all = [['slab', {}], ['cross', { ori: 'cross' }], ['combo', { ori: 'combo' }]].map(([k, c]) => { try { return { k, r: run(sc, c) }; } catch (e) { console.error(e); return { k, r: { ok: false } }; } });
          const as = all.filter((x) => x.r.ok);
          if (!as.length) return (all.find((x) => x.r.sc) || all[0]).r;
          for (const x of as) { review(x.r); x.r.qual = slabQual(Bs, x.r); x.q = qScore(x.r); }
          const top = as.reduce((a, x) => (x.r.gfa > a.r.gfa ? x : a));
          let take = as.find((x) => x.k === sel);
          if (!take) { take = top; for (const x of as) if (x.r.issues.length <= top.r.issues.length && x.r.gfa >= top.r.gfa * (1 - ls / 100) - 1e-6 && x.q > take.q + 0.03) take = x; }
          take.r.alts = as.map((x) => ({ k: x.k, far: x.r.far, gfa: x.r.gfa, units: x.r.units, qual: x.r.qual, q: x.q, N: x.r.N, bars: x.r.dongs.length, issues: x.r.issues.length, on: x === take }));
          take.r.oriMiss = sel !== 'auto' && take.k !== sel;
          return finish(take.r);
        }
        const r = run(sc, {});
        // 배치 대안: 세대·호실을 나누는 격자 매스 안이면 '여러 동'(동서로 긴 판, 동마다 코어)도 만들어 비교
        // 자동: 검토 문제가 늘지 않고 연면적 감소가 허용치(기본 10%) 안이면서 향·통풍·분할 점수가 높은 안
        const ori = g.opt[sc.id].ori || 'auto', loss = Math.min(60, Math.max(0, +g.loss || 0));
        if (r.ok && !r.dongs && r.qual) {
          const alts = [{ k: 'max', r }];
          try { const v = run(sc, { ori: 'bars' }); if (v.ok && v.qual) alts.push({ k: 'bars', r: v }); } catch (e) { console.error(e); }
          if (sc.mix || sc.kind === 'offi') try { const v = run(sc, { ori: 'wing' }); if (v.ok && v.qual) alts.push({ k: 'wing', r: v }); } catch (e) { console.error(e); }
          for (const x of alts) { review(x.r); x.q = qScore(x.r); }
          let take = alts.find((x) => x.k === ori) || alts[0];
          if (ori === 'auto') for (const x of alts.slice(1)) if (x.r.issues.length <= r.issues.length && x.r.gfa >= r.gfa * (1 - loss / 100) - 1e-6 && x.q > alts[0].q + (x.k === 'bars' && x.r.bars && x.r.bars.length > 1 ? 0.08 : 0.03) && x.q > (take === alts[0] ? 0 : take.q)) take = x;
          // 폭 20m 이상 도로에 접한 주상복합: 도로변에서 시작하는 꺾임 판을 우선(같은 허용치 안, 문제가 늘지 않고 점수가 크게 떨어지지 않을 때)
          const wg = alts.find((x) => x.k === 'wing');
          if (ori === 'auto' && sc.mix && wg && wg.r.wing.G.w >= 20 && wg.r.issues.length <= r.issues.length && wg.r.gfa >= r.gfa * (1 - loss / 100) - 1e-6 && wg.q >= alts[0].q - 0.05) take = wg;
          take.r.alts = alts.map((x) => ({ k: x.k, far: x.r.far, gfa: x.r.gfa, units: x.r.qual.n, qual: x.r.qual, q: x.q, N: x.r.N, bars: x.r.bars ? x.r.bars.length : 1, issues: x.r.issues.length, on: x === take }));
          take.r.oriMiss = ori !== 'auto' && take.k !== ori;
          return finish(take.r);
        }
        return finish(r);
      } catch (e) { console.error(e); return { sc, id: sc.id, name: sc.name, ok: false, issues: ['계산 오류: ' + e.message], notes: [], laws: [] }; }
    };
    const list = active(Bs.p).map((sc) => {
      const ko = JSON.stringify(g.opt[sc.id]), c = C.m[sc.id];
      if (c && c.ko === ko) return c.r;
      const r = make(sc); r.fresh = true; C.m[sc.id] = { ko, r }; return r;
    });
    for (const r of list) if (r.ok && r.pk && r.fresh) {
      r.floorsB = r.pk.floorsB || 0;
      const Bm = r.pk.Bm ? Math.abs(F.area(r.pk.Bm)) : 0;
      r.gfaBelow = r.floorsB * Bm;
      r.gfaTotal = r.floors.reduce((a, f) => a + (f.pil ? f.gfa : f.area), 0) + r.gfaBelow;
      r.depth = r.floorsB ? r.floorsB * 3.6 + 1.5 : 0;
      r.parkPlan = r.pk.ground + (r.pk.floorsB ? r.pk.floorsB * r.pk.perB - (r.pk.lost || 0) + (r.pk.mech || 0) : 0);
      if (r.pk.floorsB >= 2) r.notes.push(`지하 ${r.pk.floorsB}층 — ${r.pk.floorsB >= 3 ? '특별피난계단' : '피난계단'} 대상(영 제35조)`);
    }
    for (const r of list) r.fresh = false;
    const okL = list.filter((r) => r.ok);
    const best = okL.length ? okL.reduce((a, b) => (b.gfa > a.gfa + 0.5 || (Math.abs(b.gfa - a.gfa) <= 0.5 && (b.units || 0) > (a.units || 0)) ? b : a)) : null;
    S.key = k; S.res = { Bs, list, best };
    S.memo.set(k, S.res); if (S.memo.size > 8) S.memo.delete(S.memo.keys().next().value);
    return S.res;
  }
  const selected = (p, R) => { const g = settings(p); return (R.list || []).find((r) => r.id === g.sel && r.ok) || R.best; };

  /* 도면 발행용 현재 안: 계획안으로 적용한 안, 없으면 고른 안 */
  function current(p) {
    const R = compute(p); if (!R || R.err || !R.list) return null;
    const g = settings(p), r0 = (g.applied && R.list.find((x) => x.id === g.applied.id && x.ok)) || selected(p, R);
    return r0 ? { R, r0, r: AP.SPDesign.result(p, R, r0, { parkReq }) || r0 } : null;
  }

  /* ── 적용 ─────────────────────────────────────── */
  function apply(p, r) {
    Object.assign(p.plan, r.plan, { bcr: '', far: '' });
    p.plan.floorsBelow = String(r.floorsB || 0);
    p.plan.gfaTotal = String(Math.round(r.gfaTotal * 100) / 100);
    p.plan.depth = r.depth ? String(Math.round(r.depth * 10) / 10) : '';
    const g = settings(p);
    g.applied = { id: r.id, up: JSON.stringify(g.up), at: AP.today(), cores: r.cores.map((c) => c.ring).concat(((r.pk && r.pk.extra) || []).map((x) => x.ring)), ramp: r.pk && r.pk.ramp ? r.pk.ramp.ring : null, E: r.pk && r.pk.ramp ? r.pk.ramp.bot : null, floorsB: r.floorsB || 0 };
    p.pk = p.pk || {};
    p.pk.src = 'site'; p.pk.entry = null;
    p.pk.opt = Object.assign({}, p.pk.opt || {}, { floors: r.floorsB ? String(r.floorsB) : '' });
    if (p.prog) { delete p.prog.items; delete p.prog.plate; }
  }

  /* 설계안을 고치면 계획값(02 법규 검토·주차)도 같이 — 이미 적용한 안일 때만 */
  function syncDesign(p, R, r) {
    const g = settings(p);
    if (!g.applied || g.applied.id !== r.id) return;
    const d = AP.SPDesign.result(p, R, r, { parkReq });
    apply(p, d || r);
  }
  /* ── 그림 ─────────────────────────────────────── */
  const SHADE = (n, max) => { const t = max > 1 ? (n - 1) / (max - 1) : 1; const l = Math.round(92 - t * 42); return `hsl(214 55% ${l}%)`; };
  function svg(Bs, r, opt = {}) {
    const ring = Bs.ring, [x0, y0, x1, y1] = bboxOf(ring.concat(Bs.sunRing));
    const pad = Math.max(x1 - x0, y1 - y0) * 0.08 + 3, W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2, u = Math.max(W, H) / 420;
    const P = (pts) => F.path(pts);
    let b = '';
    // 도로 띠
    for (const e of Bs.E) if (Bs.rd[e.i].road) {
      const w = +Bs.rd[e.i].w || 0;
      const q = [e.a, e.b, [e.b[0] + e.out[0] * w, e.b[1] + e.out[1] * w], [e.a[0] + e.out[0] * w, e.a[1] + e.out[1] * w]];
      b += `<path d="${P(q)}" fill="#eceff3" stroke="none"/>`;
      const m = [(e.a[0] + e.b[0]) / 2 + e.out[0] * w / 2, (e.a[1] + e.b[1]) / 2 + e.out[1] * w / 2];
      b += `<text x="${m[0].toFixed(2)}" y="${(-m[1]).toFixed(2)}" font-size="${11 * u}" text-anchor="middle" dominant-baseline="middle" fill="#6b7280">도로 ${fmt(w, 1)}m</text>`;
    }
    b += `<path d="${P(ring)}" fill="#fbfbf9" stroke="none"/>`;
    // 지하층 외곽
    if (r && r.pk && r.pk.Bm) b += `<path d="${P(r.pk.Bm)}" fill="none" stroke="#8b5cf6" stroke-width="${1.2 * u}" stroke-dasharray="${5 * u} ${3 * u}"/>`;
    // 매스(층수별 음영)
    if (r && r.ok && r.dongs) {
      const mx = Math.max(...r.dongs.map((d) => d.floors));
      const RW = (q) => [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]].map(([a, c]) => Bs.toW(a, c));
      let tx = ''; // 층수 글자는 모든 면 위에
      for (const d of r.dongs) {
        for (const m of d.mods) {
          b += `<path d="${P(RW(m.rect))}" fill="${SHADE(m.floors, mx)}" stroke="#1f2937" stroke-width="${0.6 * u}"/>`;
          for (const un of m.units) b += `<path d="${P(un.poly.map(([a, c]) => Bs.toW(a, c)))}" fill="none" stroke="#fff" stroke-width="${0.5 * u}"/>`;
          if (m.hubMod || m.part || (m.wing && !m.pent && d.mods.some((x) => x.pent && x.rect[0] < m.rect[2] - 0.1 && x.rect[2] > m.rect[0] + 0.1 && x.rect[1] < m.rect[3] - 0.1 && x.rect[3] > m.rect[1] + 0.1))) continue;
          const c = Bs.toW((m.rect[0] + m.rect[2]) / 2, m.wing ? (m.rect[1] + m.rect[3]) / 2 : m.rect[1] + 2.2);
          tx += `<text x="${c[0].toFixed(2)}" y="${(-c[1]).toFixed(2)}" font-size="${8.5 * u}" text-anchor="middle" fill="${m.pent ? '#111' : m.floors / mx > 0.55 ? '#fff' : '#1f2937'}"${m.pent ? ` stroke="#fff" stroke-width="${2 * u}" paint-order="stroke"` : ''}>${m.pent ? `<tspan x="${c[0].toFixed(2)}">${m.f0 - 1}F</tspan><tspan x="${c[0].toFixed(2)}" dy="${7.5 * u}" font-size="${6.5 * u}">+펜트</tspan>` : `${m.floors}F`}</text>`;
        }
        if (d.g) { const q = d.mods.find((m) => m.hubMod).core, c = Bs.toW(q[0], q[3] + 1.2); tx += `<text x="${c[0].toFixed(2)}" y="${(-c[1]).toFixed(2)}" font-size="${8 * u}" text-anchor="end" fill="#b45309" font-weight="600">지반 −${fmt(d.g, 1)}m</text>`; }
        if (d.tower) continue; // 동 번호는 코어 위에
        const c = Bs.toW((d.u0 * Bs.step + d.u1 * Bs.step) / 2, (d.v0 * Bs.step + d.v1 * Bs.step) / 2);
        b += `<text x="${c[0].toFixed(2)}" y="${(-c[1]).toFixed(2)}" font-size="${12 * u}" font-weight="700" text-anchor="middle" dominant-baseline="middle" fill="${d.floors / mx > 0.55 ? '#fff' : '#1f2937'}">${d.no}동</text>`;
      }
      if (r.pk && r.pk.ramp) b += `<path d="${P(r.pk.ramp.ring)}" fill="url(#sp-hatch)" stroke="#8b5cf6" stroke-width="${1 * u}"/>
        <line x1="${r.pk.ramp.top[0]}" y1="${-r.pk.ramp.top[1]}" x2="${r.pk.ramp.bot[0]}" y2="${-r.pk.ramp.bot[1]}" stroke="#8b5cf6" stroke-width="${1.6 * u}" marker-end="url(#sp-ar)"/>`;
      if (r.pk && r.pk.level) { const e = Bs.E[r.pk.level.e], q = r.pk.level.ent, c = [q[0] + e.out[0] * 7, q[1] + e.out[1] * 7]; b += `<line x1="${c[0]}" y1="${-c[1]}" x2="${q[0] - e.out[0] * 3}" y2="${-(q[1] - e.out[1] * 3)}" stroke="#8b5cf6" stroke-width="${1.6 * u}" marker-end="url(#sp-ar)"/>`; tx += `<text x="${q[0] - e.out[0] * 5}" y="${-(q[1] - e.out[1] * 5) + 10 * u}" font-size="${8 * u}" text-anchor="${e.out[0] > 0.5 ? 'end' : e.out[0] < -0.5 ? 'start' : 'middle'}" fill="#6d28d9">지하 1층 진입</text>`; }
      for (const c of r.cores) b += `<path d="${P(c.ring)}" fill="#1f2937" stroke="#fff" stroke-width="${0.5 * u}"/>${r.tower ? `<text x="${c.cw[0].toFixed(2)}" y="${(-c.cw[1]).toFixed(2)}" font-size="${8.5 * u}" font-weight="700" text-anchor="middle" dominant-baseline="middle" fill="#fff">${c.mod.hub4 || c.mod.dong.free && c.mod === c.mod.dong.mods.find((m) => m.hubMod) ? c.mod.dong.no + '동' : ''}</text>` : ''}`;
      b += tx;
    } else if (r && r.ok) {
      const cnt = new Map();
      for (const f of r.floors) for (const x of f.cells) { const k = x.c.iu + ':' + x.c.iv; cnt.set(k, (cnt.get(k) || 0) + 1); }
      const groups = new Map();
      for (const x of r.floors[0].cells) { const n = cnt.get(x.c.iu + ':' + x.c.iv) || 1; if (!groups.has(n)) groups.set(n, []); groups.get(n).push(x.c); }
      const mx = Math.max(...groups.keys());
      const SM = (ks) => AP.SPPlan.outline(ks).map((l) => AP.SPPlan.smooth(l, 1)).map((l) => P(l.map(([a, c]) => Bs.toW(a * Bs.step, c * Bs.step)))).join(' ');
      const ns = [...groups.keys()].sort((a, b2) => a - b2);
      // 층수 n 이상인 칸 전체를 외곽선 하나로(계단 모양은 사선으로) 낮은 층부터 겹쳐 칠함
      for (const n of ns) {
        const ks = new Set(); for (const [k, c] of cnt) if (c >= n) ks.add(k);
        b += `<path d="${SM(ks)}" fill="${SHADE(n, mx)}" fill-rule="evenodd" stroke="${n === ns[0] ? '#1f2937' : 'none'}" stroke-width="${0.5 * u}"/>`;
      }
      for (const [n, cs] of [...groups.entries()].sort((a, b2) => a[0] - b2[0])) {
        const bx = boxes(cs);
        const big = bx.reduce((a, q) => ((q[2] - q[0]) * (q[3] - q[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? q : a));
        const c = Bs.toW((big[0] + big[2]) / 2 * Bs.step, (big[1] + big[3]) / 2 * Bs.step);
        const ar = (big[2] - big[0]) * (big[3] - big[1]) * Bs.step * Bs.step;
        if (ar > 8) b += `<text x="${c[0].toFixed(2)}" y="${(-c[1]).toFixed(2)}" font-size="${12 * u}" text-anchor="middle" dominant-baseline="middle" font-weight="700" fill="${n / mx > 0.55 ? '#fff' : '#1f2937'}">${n}F</text>`;
      }
      if (r.pk && r.pk.ramp) b += `<path d="${P(r.pk.ramp.ring)}" fill="url(#sp-hatch)" stroke="#8b5cf6" stroke-width="${1 * u}"/>
        <line x1="${r.pk.ramp.top[0]}" y1="${-r.pk.ramp.top[1]}" x2="${r.pk.ramp.bot[0]}" y2="${-r.pk.ramp.bot[1]}" stroke="#8b5cf6" stroke-width="${1.6 * u}" marker-end="url(#sp-ar)"/>`;
      for (const c of r.cores) b += `<path d="${P(c.ring)}" fill="${c.main ? '#1f2937' : '#475569'}" stroke="#fff" stroke-width="${0.8 * u}"/><text x="${c.cw[0].toFixed(2)}" y="${(-c.cw[1]).toFixed(2)}" font-size="${9 * u}" text-anchor="middle" dominant-baseline="middle" fill="#fff">${c.main ? 'CORE' : 'ST'}</text>`;
    }
    // 용도지역 경계(칸 기준)
    if (Bs.ZG) {
      const by = new Map();
      for (const c of Bs.cells) { if (!by.has(c.z)) by.set(c.z, new Set()); by.get(c.z).add(c.iu + ':' + c.iv); }
      const cols = ['#0e7490', '#b45309', '#7c3aed', '#15803d'];
      [...by.entries()].forEach(([z, ks], i) => {
        const col = cols[i % cols.length];
        for (const loop of AP.SPPlan.outline(ks).map((l) => AP.SPPlan.smooth(l, 1))) b += `<path d="${P(loop.map(([u, v]) => Bs.toW(u * Bs.step, v * Bs.step)))}" fill="${col}" fill-opacity="0.06" stroke="${col}" stroke-width="${1.3 * u}" stroke-dasharray="${2 * u} ${2 * u}"/>`;
        const R = AP.SPFloor._t.maxRect(ks, 2);
        if (R) { const q = Bs.toW((R[0] + R[2]) / 2 * Bs.step, R[1] * Bs.step + 1.5); b += `<text x="${q[0].toFixed(2)}" y="${(-q[1]).toFixed(2)}" font-size="${9 * u}" text-anchor="middle" fill="${col}" font-weight="600">${esc((AP.zoneByCode(z) || {}).name || z)}</text>`; }
      });
    }
    // 대지 경계 · 변 번호
    b += `<path d="${P(ring)}" fill="none" stroke="#c0392b" stroke-width="${2 * u}" stroke-dasharray="${8 * u} ${3 * u} ${2 * u} ${3 * u}"/>`;
    if (Bs.lineRing && Bs.lineRing !== ring) b += `<path d="${P(Bs.lineRing)}" fill="none" stroke="#e67e22" stroke-width="${1.4 * u}"/>`;
    for (const e of Bs.E) {
      const m = mid(e), q = [m[0] - e.out[0] * 2.2 * u * 8, m[1] - e.out[1] * 2.2 * u * 8];
      b += `<g data-sp-edge="${e.i}" class="sp-edge"><line x1="${e.a[0]}" y1="${-e.a[1]}" x2="${e.b[0]}" y2="${-e.b[1]}" stroke="transparent" stroke-width="${14 * u}"/>
        <circle cx="${q[0].toFixed(2)}" cy="${(-q[1]).toFixed(2)}" r="${7 * u}" fill="${Bs.rd[e.i].road ? '#2f6fed' : '#fff'}" stroke="#2f6fed" stroke-width="${u}"/>
        <text x="${q[0].toFixed(2)}" y="${(-q[1] + 3.3 * u).toFixed(2)}" font-size="${9 * u}" text-anchor="middle" fill="${Bs.rd[e.i].road ? '#fff' : '#2f6fed'}">${e.i + 1}</text></g>`;
    }
    b += F.north(x1 + pad * 0.5, -y1 + pad * 0.2, 22 * u);
    b += F.scaleBar(x0, -y0 + pad * 0.7, Math.max(W, H) * 0.5, 1, 10 * u);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0 - pad} ${-y1 - pad} ${W} ${H}" class="sp-svg" font-family="Pretendard, 'Noto Sans KR', sans-serif">
      <defs><marker id="sp-ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#8b5cf6"/></marker>
      <pattern id="sp-hatch" width="${4 * u}" height="${4 * u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${4 * u}" stroke="#8b5cf6" stroke-width="${0.7 * u}"/></pattern></defs>
      <rect x="${x0 - pad}" y="${-y1 - pad}" width="${W}" height="${H}" fill="#fff"/>${b}</svg>`;
  }
  /* 남북 단면 — 정북 일조 사선과 층 */
  function section(Bs, r) {
    if (!r || !r.ok) return '';
    // 코어 중심을 지나는 남북선에서 칸 높이
    let x = r.cores[0].cw[0];
    if (r.bars) { // 여러 동: 모든 동을 지나도록 동마다 가운데의 평균
      const m = r.bars.map((b) => { const q = r.floors[Math.max(0, b.floors - 1)].cells.filter((c) => c.bar === b.i); return q.reduce((a, c) => a + c.c.c[0], 0) / (q.length || 1); });
      x = m.reduce((a, v) => a + v, 0) / m.length;
    }
    if (r.tower) { // 십자형: 가장 많은 동을 지나는 코어 위치
      const hit = (x0) => r.dongs.filter((d) => d.mods.some((m) => { const xs = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([a, c]) => Bs.toW(m.rect[a], m.rect[c])[0]); return Math.min(...xs) < x0 && Math.max(...xs) > x0; })).length;
      x = r.cores.map((c) => c.cw[0] + 0.01).reduce((a, v) => (hit(v) > hit(a) ? v : a));
    }
    const ys = Bs.ring.map((q) => q[1]), Y0 = Math.min(...ys) - 2, Y1 = Math.max(...ys) + 2;
    const cnt = new Map();
    for (const f of r.floors) for (const c of f.cells) { const k = c.c.iu + ':' + c.c.iv; cnt.set(k, Math.max(cnt.get(k) || 0, f.k)); }
    const near = r.floors[0].cells.filter((c) => Math.abs(c.c.c[0] - x) <= Bs.step * 0.75);
    const bars = [];
    if (r.dongs) for (const d of r.dongs) for (const m of d.mods) {
      // 이 동이 남북선(x)과 만나는 구간
      const pts = [[m.rect[0], m.rect[1]], [m.rect[2], m.rect[1]], [m.rect[2], m.rect[3]], [m.rect[0], m.rect[3]]].map(([a, c]) => Bs.toW(a, c));
      const ys = []; for (let i = 0; i < 4; i++) { const a = pts[i], c = pts[(i + 1) % 4]; if ((a[0] > x) !== (c[0] > x)) ys.push(a[1] + (c[1] - a[1]) * (x - a[0]) / (c[0] - a[0])); }
      if (ys.length === 2) bars.push({ y0: Math.min(...ys), y1: Math.max(...ys), h: r.floors[m.floors - 1].top - (+settings(Bs.p).parapet || 0) - (d.g || 0), b: (m.f0 ? r.floors[m.f0 - 2].top : 0) - (d.g || 0), no: d.no, g: d.g || 0, lab: !d.tower });
    }
    if (r.tower) for (const d of r.dongs) { const q = bars.filter((x0) => x0.no === d.no); if (q.length) q.reduce((a, b) => (b.h > a.h ? b : a)).lab = true; } // 동 이름은 가장 높은 부분에 한 번
    const H = Math.max(r.height + 4, 12), Wd = Y1 - Y0, u = Math.max(Wd, H) / 380, low = Math.max(0, ...(r.dongs || []).map((d) => d.g || 0));
    let b = `<line x1="${Y0}" y1="0" x2="${Y1}" y2="0" stroke="#111" stroke-width="${1.4 * u}"/>`;
    for (const q of bars) b += `<rect x="${q.y0.toFixed(2)}" y="${(-q.h).toFixed(2)}" width="${(q.y1 - q.y0).toFixed(2)}" height="${(q.h - (q.b || 0)).toFixed(2)}" fill="#9fb7d3" stroke="#1f2937" stroke-width="${0.4 * u}"/><text x="${((q.y0 + q.y1) / 2).toFixed(2)}" y="${(-q.h - 1.2 * u).toFixed(2)}" font-size="${8 * u}" text-anchor="middle">${q.lab ? `${q.no}동` : ''}</text>`;
    for (const d of r.dongs || []) { const q = bars.filter((z) => z.no === d.no); if (d.g && q.length) { const a = Math.max(Y0, Math.min(...q.map((z) => z.y0)) - 5), c = Math.min(Y1, Math.max(...q.map((z) => z.y1)) + 5); b += `<path d="M${a} 0V${d.g}H${c}V0" fill="none" stroke="#b45309" stroke-width="${1.2 * u}"/><text x="${a - 2 * u}" y="${d.g}" font-size="${8 * u}" text-anchor="end" fill="#b45309">지반 −${fmt(d.g, 1)}m</text>`; } }
    for (const c of near) {
      const n = cnt.get(c.c.iu + ':' + c.c.iv) || 0;
      const top = r.floors[n - 1] ? r.floors[n - 1].top - (+settings(Bs.p).parapet || 0) : 0;
      b += `<rect x="${(c.c.c[1] - Bs.step / 2).toFixed(2)}" y="${(-top).toFixed(2)}" width="${Bs.step.toFixed(2)}" height="${top.toFixed(2)}" fill="#9fb7d3"/>`;
    }
    // 북측 경계(이 선 위) + 일조 사선
    let lvN = 0; const LV = r.sc.housing ? Bs.lightLv : Bs.sunLv;
    const yN = (() => { let best = -Infinity; const SR = r.sc.housing ? Bs.lightRing : Bs.sunRing; for (let i = 0; i < SR.length; i++) { const a = SR[i], c = SR[(i + 1) % SR.length]; if ((a[0] > x) === (c[0] > x)) continue; const yi = a[1] + (c[1] - a[1]) * (x - a[0]) / (c[0] - a[0]); if (yi > best) { best = yi; lvN = LV[i] || 0; } } return best; })();
    if (Bs.sl && isFinite(yN)) {
      const sl = Bs.sl, pts = [];
      for (let h = 0; h <= H; h += 0.5) { const d = h <= sl.h ? sl.near : h * sl.ratio; pts.push([yN - d, h + lvN / 2]); }
      b += `<path d="M${pts.map(([yy, h]) => `${yy.toFixed(2)} ${(-h).toFixed(2)}`).join('L')}" fill="none" stroke="#c0392b" stroke-width="${1.2 * u}" stroke-dasharray="${4 * u} ${2 * u}"/>`;
      b += `<line x1="${yN}" y1="${-H}" x2="${yN}" y2="${2 * u}" stroke="#c0392b" stroke-width="${0.8 * u}"/><text x="${yN}" y="${-H - 2 * u}" font-size="${9 * u}" text-anchor="end" fill="#c0392b">정북 일조 기준선${lvN ? '(평균 지표면)' : ''}</text>`;
    }
    if (Bs.hLimit) b += `<line x1="${Y0}" y1="${-Bs.hLimit}" x2="${Y1}" y2="${-Bs.hLimit}" stroke="#e67e22" stroke-width="${u}" stroke-dasharray="${3 * u} ${2 * u}"/>`;
    for (const f of r.floors) b += `<text x="${Y0 + 0.4}" y="${(-(f.top - f.fh / 2)).toFixed(2)}" font-size="${8 * u}" fill="#6b7280">${f.k}F</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${Y0 - 2} ${-H - 6 * u - 2} ${Wd + 4} ${H + low + 10 * u + 4}" class="sp-sec" font-family="Pretendard, sans-serif"><g>${b}</g>
      <text x="${Y0}" y="${low + 8 * u}" font-size="${9 * u}" fill="#6b7280">남 ←</text><text x="${Y1}" y="${low + 8 * u}" font-size="${9 * u}" text-anchor="end" fill="#6b7280">→ 북</text></svg>`;
  }

  /* ── 건축개요 ─────────────────────────────────── */
  function overview(p, R, r) {
    const Bs = R.Bs, s = p.site, rv = Bs.rv, d = Bs.d;
    const flags = (s.flags || []).map((f) => (AP.FLAGS || []).find((x) => x.id === f)).filter(Boolean).map((x) => x.name);
    const zoneTxt = (d.parts || []).length > 1 ? d.parts.map((z) => `${z.name} ${fmt(z.area, 2)}㎡`).join(', ') : rv.zone ? rv.zone.name : '-';
    const useTxt = r.floors.reduce((a, f) => { const n = f.use === 'pilotis' ? '필로티(주차)' : f.use === 'n2' ? '제2종 근린생활시설' : r.type; if (!a.includes(n)) a.push(n); return a; }, []).join(', ');
    const pk = r.pk || {};
    const rows = [
      ['대지위치', [s.address, s.jibun && s.jibun !== s.address ? `(${s.jibun})` : ''].filter(Boolean).join(' ') || '-', ''],
      ['지역 · 지구', [zoneTxt, ...flags].join(', '), (d.parts || []).length > 1 ? `건폐율·용적률: ${d.mode === 'avg' ? '면적 가중평균' : '부분별 적용 합계'}(국토계획법 제84조)` : ''],
      ['대지면적', `${fmt(Bs.siteOff, 2)} ㎡`, Bs.backArea > 0.01 ? `건축선 후퇴 ${fmt(Bs.backArea, 2)}㎡ 제외 → 산정 ${fmt(Bs.siteEff, 2)}㎡` : ''],
      ['주용도', useTxt, r.type],
      ['건축면적', `${fmt(r.ba, 2)} ㎡`, `허용 ${fmt(Bs.maxBA, 2)} ㎡`],
      ['건폐율', `${fmt(r.bcr, 2)} %`, `허용 ${fmt(Bs.kB * 100, 2)} % 이하`],
      ['연면적 합계', `${fmt(r.gfaTotal, 2)} ㎡`, `지상 ${fmt(r.floors.reduce((a, f) => a + f.area, 0), 2)} / 지하 ${fmt(r.gfaBelow, 2)}`],
      ['용적률 산정용 연면적', `${fmt(r.gfa, 2)} ㎡`, `허용 ${fmt(Bs.maxGfa, 2)} ㎡`],
      ['용적률', `${fmt(r.far, 2)} %`, `허용 ${fmt(Bs.kF * 100, 2)} % 이하`],
      ['규모', `지하 ${r.floorsB || 0}층, 지상 ${r.N}층`, r.floors.some((f) => f.pil) ? '1층 필로티' : ''],
      ['높이', `${fmt(r.height, 2)} m`, Bs.hLimit ? `제한 ${fmt(Bs.hLimit, 1)} m` : ''],
      ['구조', '철근콘크리트조', '가정'],
      ...(r.units ? [[r.sc.kind === 'offi' || r.sc.room ? `${uN(r.sc)} 수` : '세대수', `${r.units} ${uC(r.sc)}`, `전용 ${fmt(r.unit, 1)}㎡형 · 전용 합계 ${fmt(r.excl, 1)}㎡`]] : []),
      ['코어', `${r.spec.typeName} ${r.cores.filter((c) => c.stair).length}개소 · 승강기 ${evN(r)}대`, r.spec.emerg ? `비상용 ${r.spec.emerg}대 겸용` : ''],
      ['주차대수', `법정 ${pk.req ?? r.parkReq.total} 대 / 계획 ${r.parkPlan ?? '-'} 대`, pk.floorsB ? `지하 ${pk.floorsB}층 × 층당 ${pk.perB}대${pk.ground ? ` + 지상 ${pk.ground}대` : ''}` : pk.ground ? `지상 ${pk.ground}대` : ''],
      ['조경면적', `법정 ${fmt(r.landscape.req, 2)} ㎡ 이상`, `건물 밖 땅 ${fmt(r.landscape.open, 2)} ㎡`],
      ...(r.openSpace ? [['공개공지', `${fmt(r.openSpace, 2)} ㎡ 이상`, '건축법 제43조']] : []),
      ...mixRows(p, Bs, r).map((x) => [x[0], x[1], x[2]]),
    ];
    return rows;
  }
  /* 주상복합·용도지역 상향 개요 행: [구분, 계획, 비고] */
  function mixRows(p, Bs, r) {
    const out = [], U = Bs.up, mi = r.mixInfo, zn = (z) => (AP.zoneByCode(z) || {}).name || z;
    if (U) {
      out.push(['용도지역 상향', U.rows.filter((x) => x.to !== x.from).map((x) => `${zn(x.from)} → ${zn(x.to)}`).join(', ') || '-', '역세권 활성화사업 운영기준 3-2-1(기준: 변경 전, 상한: 변경 후 조례 용적률)']);
      const tA = U.rows.reduce((a, x) => a + x.area * (x.top || 0) / 100, 0);
      out.push(['공공기여', `${fmt(U.pub, 2)} ㎡ (증가 용적률의 ${U.share}%)`, `연면적 대비 ${fmt(U.pub / Math.max(1, tA) * 100, 1)}% — 부지 제공 시 공공기여율로 환산(운영기준 4-1-1)`]);
    }
    if (mi) {
      out.push(['주거 연면적', `${fmt(mi.res, 2)} ㎡`, mi.resCap != null ? `주거 상한 ${fmt(mi.resCap, 2)} ㎡(서울시 도시계획 조례 별표16)` : '']);
      out.push(['주거 외 연면적', `${fmt(mi.non, 2)} ㎡ (${fmt(mi.share, 1)} %)`, mi.need ? `${mi.need}% 이상 필요(별표16 제1호)` : '']);
    }
    return out;
  }
  function csv(p, R, r) {
    const rows = overview(p, R, r);
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const fl = r.floors.map((f) => [`${f.k}층`, f.use === 'pilotis' ? '필로티(주차)' : f.use === 'n2' ? '제2종 근린생활시설' : r.type, round(f.area), round(f.gfa), round(f.core), f.units || '', round(f.fh, 2), round(f.top, 2)]);
    const B = [];
    for (let i = (r.floorsB || 0); i >= 1; i--) B.push([`지하${i}층`, '주차장·기계실', round(Math.abs(F.area(r.pk.Bm))), 0, '', '', 3.6, '']);
    return '\ufeff' + [['건축개요', p.name], [], ['구분', '계획', '비고'], ...rows, [], ['층별 개요'], ['층', '용도', '바닥면적(㎡)', '용적률 산정(㎡)', '코어(㎡)', '세대·호실', '층고(m)', '높이(m)'], ...B, ...fl]
      .map((row) => row.map(q).join(',')).join('\r\n');
  }

  /* 엑셀(xlsx) — 개요가 층별면적·주차·법규검토 시트를 수식으로 참조 */
  function book(p, R, r, r0) {
    const Bs = R.Bs, g = settings(p), XR = AP.XLSX.ref;
    const H = (...a) => a.map((v) => ({ v, s: 'h' }));
    const N2 = (v) => ({ v: round(+v || 0), s: 'n' }), I0 = (v) => ({ v: Math.round(+v || 0), s: 'i' });
    const FL = '\'층별면적\'!', PK = '\'주차\'!';
    // 층별면적
    const B = r.floorsB || 0, bA = B ? r.gfaBelow / B : 0;
    const fl = [H('층', '용도', '바닥면적(㎡)', '용적률 산입(㎡)', '코어(㎡)', '세대·호실', '전용 합계(㎡)', '층고(m)', '높이(m)')];
    for (let i = B; i >= 1; i--) fl.push([`B${i}`, '주차장·기계실', N2(bA), N2(0), '', '', '', N2(3.6), '']);
    const r1 = fl.length; // 1층 행(0부터)
    let top = 0;
    r.floors.forEach((f, i) => {
      top += f.fh;
      const row = fl.length;
      fl.push([`${f.k}F`, f.uLabel || useShort(f.use, r), N2(f.area), N2(f.gfa ?? f.area), N2(f.core), f.units ? I0(f.units) : '', f.excl ? N2(f.excl) : '', N2(f.fh),
        { f: i ? `${XR(row - 1, 8)}+${XR(row, 7)}` : `${XR(row, 7)}`, v: round(top), s: 'n' }]);
    });
    const last = fl.length - 1, tot = fl.length;
    const S = (c) => `SUM(${XR(1, c)}:${XR(last, c)})`;
    const sum = (c) => fl.slice(1).reduce((a, row) => a + (row[c] && typeof row[c] === 'object' ? +row[c].v || 0 : 0), 0);
    fl.push([{ v: '합계', s: 'b' }, '', { f: S(2), v: round(sum(2)), s: 'bn' }, { f: S(3), v: round(sum(3)), s: 'bn' }, { f: S(4), v: round(sum(4)), s: 'bn' }, { f: S(5), v: sum(5), s: 'bn' }, { f: S(6), v: round(sum(6)), s: 'bn' }, '', { f: `MAX(${XR(r1, 8)}:${XR(last, 8)})`, v: round(top), s: 'bn' }]);
    fl.push([]);
    fl.push([{ v: '지상', s: 'b' }, '', { f: `SUM(${XR(r1, 2)}:${XR(last, 2)})`, v: round(r.floors.reduce((a, f) => a + f.area, 0)), s: 'n' }]);
    fl.push([{ v: '지하', s: 'b' }, '', { f: B ? `SUM(${XR(1, 2)}:${XR(r1 - 1, 2)})` : '0', v: round(r.gfaBelow || 0), s: 'n' }]);
    const rowAbove = tot + 2, rowBelow = tot + 3;
    // 용도별면적
    const uses = [...new Set(fl.slice(1, last + 1).map((x) => x[1]))];
    const ua = [H('용도', '바닥면적(㎡)', '용적률 산입(㎡)', '세대·호실')];
    for (const u of uses) {
      const rr = ua.length, rows = fl.slice(1, last + 1).filter((x) => x[1] === u);
      const sv = (c) => rows.reduce((a, x) => a + (x[c] && typeof x[c] === 'object' ? +x[c].v || 0 : 0), 0);
      ua.push([u, { f: `SUMIF(${FL}$B$2:$B$${last + 1},A${rr + 1},${FL}$C$2:$C$${last + 1})`, v: round(sv(2)), s: 'n' }, { f: `SUMIF(${FL}$B$2:$B$${last + 1},A${rr + 1},${FL}$D$2:$D$${last + 1})`, v: round(sv(3)), s: 'n' }, { f: `SUMIF(${FL}$B$2:$B$${last + 1},A${rr + 1},${FL}$F$2:$F$${last + 1})`, v: sv(5), s: 'i' }]);
    }
    ua.push([{ v: '합계', s: 'b' }, { f: `SUM(B2:B${ua.length})`, v: round(sum(2)), s: 'bn' }, { f: `SUM(C2:C${ua.length})`, v: round(sum(3)), s: 'bn' }, { f: `SUM(D2:D${ua.length})`, v: sum(5), s: 'bn' }]);
    // 세대타입
    const ty = [H('타입', '전용면적(㎡)', '세대·호실 수', '전용 합계(㎡)')];
    if (r.units) {
      const list = r.byType && !r.edited ? Object.entries(r.byType).map(([n, c]) => [n, ((r.types || []).find((t) => t.name === n) || {}).excl || parseFloat(n), c]) : [[`${fmt(r.unit, 1)}㎡`, round(r.unit), r.units]];
      for (const [n, e, c] of list) { const rr = ty.length + 1; ty.push([n, N2(e), I0(c), { f: `B${rr}*C${rr}`, v: round(e * c), s: 'n' }]); }
      ty.push([{ v: '합계', s: 'b' }, '', { f: `SUM(C2:C${ty.length})`, v: r.units, s: 'bn' }, { f: `SUM(D2:D${ty.length})`, v: round(list.reduce((a, [, e, c]) => a + e * c, 0)), s: 'bn' }]);
    }
    // 주차
    const pk = r.pk || {}, req = r.parkReq.total || 0;
    const pr = [H('법정 주차 항목', '산정 기준', '대수')];
    for (const it of r.parkReq.items || []) pr.push([it.name, it.unit, N2(it.count)]);
    const legalRow = pr.length;
    pr.push([{ v: '법정 대수', s: 'b' }, '주차장법·조례(02 법규 검토 산정값)', { v: req, s: 'bn' }]);
    pr.push([]);
    const p0 = pr.length;
    pr.push(H('계획', '값', ''));
    pr.push(['지하 주차 층수', I0(B)]);
    pr.push(['지하 층당 자주식(대)', I0(pk.perB || 0)]);
    pr.push(['기계실 등 제외(대)', I0(pk.lost || 0)]);
    pr.push(['기계식 2단 승강식(대)', I0(pk.mech || 0)]);
    pr.push(['지상(필로티 등)(대)', I0(pk.ground || 0)]);
    const planRow = pr.length;
    pr.push([{ v: '계획 대수', s: 'b' }, { f: `B${p0 + 2}*B${p0 + 3}-B${p0 + 4}+B${p0 + 5}+B${p0 + 6}`, v: r.parkPlan || 0, s: 'bn' }, { f: `IF(B${planRow + 1}>=C${legalRow + 1},"충족","부족 "&(C${legalRow + 1}-B${planRow + 1})&"대")`, v: (r.parkPlan || 0) >= req ? '충족' : `부족 ${req - (r.parkPlan || 0)}대` }]);
    pr.push([]);
    const TR = AP.Law.value(p, 'parking.types') || {};
    const t = pk.types || {};
    pr.push(H('구획 종류', '계획(대)', '기준(대)', '판정', '근거'));
    const tyRow = (n, a, f, v, w) => { const rr = pr.length + 1; pr.push([n, I0(a), f ? { f, v, s: 'i' } : '-', f ? { f: `IF(B${rr}>=C${rr},"충족","부족")`, v: a >= v ? '충족' : '부족' } : '', w]); };
    const L = `C${legalRow + 1}`;
    tyRow('확장형(가족배려 포함)', (t.ext || 0) + (t.fam || 0), `IF(${L}>=${TR.extFrom || 50},ROUNDUP(${L}*${(TR.ext || 30) / 100},0),0)`, req >= (TR.extFrom || 50) ? Math.ceil(req * (TR.ext || 30) / 100) : 0, '주차장법 시행규칙 제3조');
    tyRow('장애인', t.dis || 0, `IF(${L}>=${TR.disFrom || 10},MAX(1,ROUNDUP(${L}*${(TR.dis || 3) / 100},0)),0)`, req >= (TR.disFrom || 10) ? Math.max(1, Math.ceil(req * (TR.dis || 3) / 100)) : 0, '장애인등편의법 시행령 별표2·조례');
    tyRow('전기차', t.ev || 0, `IF(${L}>=${TR.evFrom || 50},ROUNDUP(${L}*${(TR.ev || 5) / 100},0),0)`, req >= (TR.evFrom || 50) ? Math.ceil(req * (TR.ev || 5) / 100) : 0, '친환경자동차법 시행령');
    tyRow('가족배려', t.fam || 0, `IF(${L}>=${TR.familyFrom || 30},ROUNDUP(${L}*${(TR.family || 10) / 100},0),0)`, req >= (TR.familyFrom || 30) ? Math.ceil(req * (TR.family || 10) / 100) : 0, '서울시 주차장 조례');
    tyRow('경형', t.light || 0, null, 0, '권장(조례 확인)');
    tyRow('일반형', t.std || 0, null, 0, '');
    // 법규검토
    const lw = [H('적용 법규 · 가정')];
    for (const l of r.laws) lw.push([l]);
    for (const n of r.notes) lw.push([{ v: n, s: 'm' }]);
    lw.push([]);
    const fr0 = lw.length;
    lw.push(H('층', '피난 보행거리(m)', '한도(m)', '판정', '방화구획 최대(㎡)', '구획 한도(㎡)', '판정', '직통계단', '필요', '판정'));
    for (const x of (r0.floorReview || [])) {
      const c = x.check; if (!c) continue;
      const rr = lw.length + 1;
      lw.push([x.g.label, N2(c.walk), I0(c.walkLim), { f: `IF(B${rr}<=C${rr},"적합","초과")`, v: c.walkOK ? '적합' : '초과' }, N2(c.compMax), I0(c.compLim), { f: `IF(E${rr}<=F${rr},"적합","초과")`, v: c.compOK ? '적합' : '초과' }, I0(c.stairs), I0(c.stairsReq), { f: `IF(H${rr}>=I${rr},"적합","부족")`, v: c.stairs >= c.stairsReq ? '적합' : '부족' }]);
    }
    if (lw.length === fr0 + 1) lw.push([{ v: '층별 검토 없음', s: 'm' }]);
    for (const x of (r.dIssues || []).concat(r.issues || [])) lw.push([{ v: '⚠ ' + x, s: 'b' }]);
    // 건축개요
    const s = p.site, d = Bs.d;
    const zoneTxt = (d.parts || []).length > 1 ? d.parts.map((z) => `${z.name} ${fmt(z.area, 2)}㎡`).join(', ') : Bs.rv.zone ? Bs.rv.zone.name : '-';
    const ov = [[{ v: `건축개요 — ${p.name}`, s: 'b' }], [{ v: `${r.edited ? '설계안(편집값)' : '자동 배치안'} · ${r.name} · 법규 기준일 ${AP.Law.baseDate(p)}`, s: 'm' }], H('구분', '계획', '허용·기준', '판정', '비고')];
    const at = {};
    const add = (key, label, v, lim, judge, note) => { at[key] = ov.length + 1; ov.push([{ v: label, s: 'b' }, v, lim == null ? '' : lim, judge || '', note || '']); };
    add('loc', '대지위치', [s.address, s.jibun && s.jibun !== s.address ? `(${s.jibun})` : ''].filter(Boolean).join(' ') || '-');
    add('zone', '지역 · 지구', zoneTxt, null, '', (d.parts || []).length > 1 ? `국토계획법 제84조 — ${d.mode === 'avg' ? '면적 가중평균' : '부분별 적용 합계'}` : '');
    add('site', '대지면적(㎡)', N2(Bs.siteOff));
    add('eff', '산정 대지면적(㎡)', N2(Bs.siteEff), null, '', Bs.backArea > 0.01 ? `건축선 후퇴 ${fmt(Bs.backArea, 2)}㎡ 제외` : '');
    add('ba', '건축면적(㎡)', N2(r.ba), N2(Bs.maxBA), '', '이 칸을 고치면 건폐율이 바뀝니다');
    add('bcr', '건폐율(%)', { f: `B${at.ba}/B${at.eff}*100`, v: round(r.bcr), s: 'p' }, { v: round(Bs.kB * 100), s: 'p' }, { f: `IF(B${at.ba}<=C${at.ba}+0.005,"적합","초과")`, v: r.ba <= Bs.maxBA + 0.005 ? '적합' : '초과' });
    add('gfaT', '연면적 합계(㎡)', { f: `${FL}C${tot + 1}`, v: round(r.gfaTotal), s: 'n' }, null, '', '');
    add('above', ' 지상(㎡)', { f: `${FL}C${rowAbove + 1}`, v: round(r.floors.reduce((a, f) => a + f.area, 0)), s: 'n' });
    add('below', ' 지하(㎡)', { f: `${FL}C${rowBelow + 1}`, v: round(r.gfaBelow || 0), s: 'n' });
    add('gfa', '용적률 산정 연면적(㎡)', { f: `${FL}D${tot + 1}`, v: round(r.gfa), s: 'n' }, N2(Bs.maxGfa), { f: `IF(B${ov.length + 1}<=C${ov.length + 1}+0.005,"적합","초과")`, v: r.gfa <= Bs.maxGfa + 0.005 ? '적합' : '초과' });
    add('far', '용적률(%)', { f: `B${at.gfa}/B${at.eff}*100`, v: round(r.far), s: 'p' }, { v: round(Bs.kF * 100), s: 'p' }, '', { f: `"여유 "&TEXT(C${at.gfa}-B${at.gfa},"#,##0.00")&"㎡"`, v: `여유 ${(Bs.maxGfa - r.gfa).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡` });
    add('nb', '지하 층수', { f: `${PK}B${p0 + 2}`, v: B, s: 'i' });
    add('na', '지상 층수', { f: `COUNTA(${FL}A${r1 + 1}:A${last + 1})`, v: r.floors.length, s: 'i' }, Bs.rv.zone && Bs.rv.zone.code === 'R1G' ? 4 : '', '');
    add('h', '높이(m)', { f: `${FL}I${tot + 1}+${+g.parapet || 0}`, v: round(r.height), s: 'n' }, Bs.hLimit ? N2(Bs.hLimit) : '', Bs.hLimit ? { f: `IF(B${ov.length + 1}<=C${ov.length + 1},"적합","초과")`, v: r.height <= Bs.hLimit ? '적합' : '초과' } : '', Bs.sl ? '정북 일조 사선은 배치·단면에서 검토' : '');
    add('st', '구조', '철근콘크리트조', null, '', '가정');
    if (r.units) { add('u', r.sc.kind === 'offi' || r.sc.room ? `${uN(r.sc)} 수` : '세대수', { f: `${FL}F${tot + 1}`, v: r.units, s: 'i' }); add('ex', '전용면적 합계(㎡)', { f: `${FL}G${tot + 1}`, v: round(r.excl), s: 'n' }); }
    add('core', '코어', `${r.spec.typeName} ${r.cores.filter((c) => c.stair).length}개소 · 승강기 ${evN(r)}대`, null, '', r.spec.emerg ? `비상용 ${r.spec.emerg}대 겸용` : '');
    add('pl', '법정 주차(대)', { f: `${PK}C${legalRow + 1}`, v: req, s: 'i' });
    add('pp', '계획 주차(대)', { f: `${PK}B${planRow + 1}`, v: r.parkPlan || 0, s: 'i' }, { f: `B${at.pl}`, v: req, s: 'i' }, { f: `IF(B${ov.length + 1}>=C${ov.length + 1},"충족","부족")`, v: (r.parkPlan || 0) >= req ? '충족' : '부족' });
    add('ls', '조경면적(㎡)', N2(r.landscape.req), null, '', `건물 밖 땅 ${fmt(r.landscape.open, 2)}㎡`);
    if (r.openSpace) add('os', '공개공지(㎡)', N2(r.openSpace), null, '', '건축법 제43조');
    mixRows(p, Bs, r).forEach((x, i) => add('mx' + i, x[0], x[1], null, '', x[2]));
    // 용도용적 — 상향 대안 공공기여, 주거 상한(별표16)
    const zn = (z) => (AP.zoneByCode(z) || {}).name || z;
    const uf = [];
    if (Bs.up) {
      const U = Bs.up;
      uf.push([{ v: '역세권 활성화사업 — 용도지역 상향', s: 'b' }]);
      uf.push(H('부분', '변경 후', '면적(㎡)', '기준 용적률(%)', '상한 용적률(%)', '증가(%)', '공공기여(㎡)', '공공기여율(%)'));
      const u0 = uf.length;
      for (const x of U.rows) {
        const rr = uf.length + 1;
        uf.push([zn(x.from), zn(x.to), N2(x.area), x.base != null ? N2(x.base) : '', x.top != null ? N2(x.top) : '', { f: `E${rr}-D${rr}`, v: round(x.inc || 0), s: 'n' }, { f: `C${rr}*F${rr}/100*${U.share / 100}`, v: round(x.pub || 0), s: 'n' }, { f: `IF(E${rr}>0,G${rr}/(C${rr}*E${rr}/100)*100,0)`, v: round(x.rate || 0), s: 'p' }]);
      }
      const u1 = uf.length;
      uf.push([{ v: '합계', s: 'b' }, '', { f: `SUM(C${u0 + 1}:C${u1})`, v: round(U.rows.reduce((a, x) => a + x.area, 0)), s: 'bn' }, '', '', '', { f: `SUM(G${u0 + 1}:G${u1})`, v: round(U.pub), s: 'bn' }, '']);
      uf.push([{ v: `공공기여 = 증가 용적률 × ${U.share}% (운영기준 4-1-1). 공공임대주택 30% 이상 권장, 지상 1층 비주거, 도시형 생활주택 불가.`, s: 'm' }]);
      uf.push([]);
    }
    if (Bs.res) {
      const RC = Bs.res;
      uf.push([{ v: '주거 용적률 상한 — 서울시 도시계획 조례 별표16(상업지역 주거복합)', s: 'b' }]);
      uf.push(H('용도지역', '산정 면적(㎡)', '용적률(%)', '주거 용적률(%)', '주거 상한(㎡)'));
      const c0 = uf.length;
      for (const x of RC.rows) { const rr = uf.length + 1; uf.push([x.name, N2(x.area), N2(x.far), N2(x.resFar), { f: `B${rr}*D${rr}/100`, v: round(x.area * x.resFar / 100), s: 'n' }]); }
      uf.push([{ v: '합계', s: 'b' }, '', '', '', { f: `SUM(E${c0 + 1}:E${uf.length})`, v: round(RC.tot), s: 'bn' }]);
      uf.push([{ v: `주거 외 용도(부대시설 포함, 준주택 제외) ${RC.nonRes}% 이상. 공공임대주택 추가 확보 시 주거 용적률 완화.`, s: 'm' }]);
      if (r.mixInfo) {
        const mi = r.mixInfo;
        uf.push([]);
        uf.push(H('이 안', '연면적(㎡)', '비율(%)'));
        const m0 = uf.length + 1;
        uf.push(['주거', N2(mi.res), { f: `B${m0}/(B${m0}+B${m0 + 1})*100`, v: round(100 - mi.share), s: 'p' }]);
        uf.push(['주거 외', N2(mi.non), { f: `B${m0 + 1}/(B${m0}+B${m0 + 1})*100`, v: round(mi.share), s: 'p' }]);
      }
    }
    const sheets = [
      { name: '건축개요', cols: [22, 34, 16, 10, 40], rows: ov },
      { name: '층별면적', cols: [8, 18, 14, 14, 11, 11, 13, 9, 10], rows: fl, freeze: 1 },
      { name: '용도별면적', cols: [22, 14, 14, 12], rows: ua },
      ...(r.units ? [{ name: '세대타입', cols: [14, 13, 13, 14], rows: ty }] : []),
      ...(uf.length ? [{ name: '용도용적', cols: [22, 16, 12, 14, 14, 12, 14, 14], rows: uf }] : []),
      { name: '주차', cols: [24, 46, 12, 10, 30], rows: pr },
      { name: '법규검토', cols: [70, 14, 10, 8, 16, 14, 8, 10, 8, 8], rows: lw },
    ];
    return AP.XLSX.build(sheets);
  }

  /* ── 화면 ─────────────────────────────────────── */
  /* 대안 · 용도용적 — 현행 용도지역 / 역세권 활성화사업 용도지역 상향, 주거·비주거 비율(서울 조례 별표16) */
  function farCard(p, Bs, r) {
    const g = settings(p), seoul = p.site.region === 'seoul', up = g.up, U = Bs.up, RC = Bs.res;
    const R0 = AP.Law.value(p, 'upzone.seoul');
    if (!seoul && !RC) return '';
    const zn = (z) => (AP.zoneByCode(z) || {}).name || z;
    const sel = ['RQ', 'CN', 'CG', 'CC'].map((z) => `<option value="${z}" ${up.to === z ? 'selected' : ''}>${esc(zn(z))}</option>`).join('');
    const ctl = seoul && R0 ? `<div class="row gap wrap">
        <label class="chk"><input type="checkbox" data-sp-up="on" ${up.on ? 'checked' : ''}> 역세권 활성화사업 대안 — 용도지역 상향</label>
        <label class="fld inl"><span>변경 후</span><select data-sp-up="to">${sel}</select></label>
        <label class="chk"><input type="checkbox" data-sp-up="rent" ${up.rent ? 'checked' : ''}> 공공임대주택 추가 확보(주거 용적률 완화)</label>
        <label class="chk"><input type="checkbox" data-sp-up="cbd" ${up.cbd ? 'checked' : ''}> 서울도심</label></div>` : '';
    let tbl = '';
    if (U) {
      tbl = `<div class="tbl-scroll"><table class="tbl sp-zone"><thead><tr><th>부분</th><th>면적㎡</th><th>기준(허용)</th><th>상한</th><th>증가</th><th>공공기여(증가분의 ${U.share}%)</th><th>공공기여율(부지 환산)</th></tr></thead><tbody>
        ${U.rows.map((x) => `<tr><td>${esc(zn(x.from))}${x.to !== x.from ? ` → <b>${esc(zn(x.to))}</b>` : ' (유지)'}</td><td class="num">${fmt(x.area, 1)}</td><td class="num">${x.base != null ? fmt(x.base) + '%' : '-'}</td><td class="num">${x.top != null ? fmt(x.top) + '%' : '-'}</td>
          <td class="num">${x.inc ? fmt(x.inc) + '%' : '-'}</td><td class="num">${x.pub ? fmt(x.pub, 1) + '㎡' : '-'}</td><td class="num">${x.rate ? fmt(x.rate, 1) + '%' : '-'}</td></tr>`).join('')}
        <tr class="sum"><td>합계</td><td class="num">${fmt(U.rows.reduce((a, x) => a + x.area, 0), 1)}</td><td></td><td></td><td></td><td class="num">${fmt(U.pub, 1)}㎡</td><td class="num">${fmt(U.pub / Math.max(1, U.rows.reduce((a, x) => a + x.area * (x.top || 0) / 100, 0)) * 100, 1)}%</td></tr></tbody></table></div>
        <p class="small muted">공공기여 연면적은 대지 안 건축물(공공임대주택 30% 이상 권장, 공유오피스·복지시설 등)로 넣을 때의 양 — 상한용적률 안에 포함됩니다. 부지로 내면 공공기여율만큼 대지를 제공(운영기준 4-1-1). 지상 1층 비주거, 도시형 생활주택 불가(3-3-2·3-3-3).</p>`;
    }
    let mix = '';
    if (RC) {
      const mi = r && r.mixInfo;
      mix = `<div class="tbl-scroll"><table class="tbl sp-zone"><thead><tr><th>용도지역</th><th>용적률 상한</th><th>주거용 용적률 상한</th><th>근거</th></tr></thead><tbody>
        ${RC.rows.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${fmt(x.far)}%</td><td class="num">${fmt(x.resFar)}%</td><td class="small">${x.group === '상업' ? `조례 별표16 제2호${RC.rent ? '나목(임대주택 추가 확보)' : '가목'} · 주거 외 ${RC.nonRes}% 이상` : '—'}</td></tr>`).join('')}
        <tr class="sum"><td>주거용 연면적 상한</td><td></td><td class="num">${fmt(RC.tot, 1)}㎡</td><td class="small">${mi ? `이 안: 주거 ${fmt(mi.res, 1)}㎡ · 주거 외 ${fmt(mi.non, 1)}㎡(${fmt(mi.share, 1)}%)` : ''}</td></tr></tbody></table></div>
        <p class="small muted">서울 상업지역은 공동주택만으로 지을 수 없고(조례 별표8~10), 주거 외 용도를 연면적의 ${RC.nonRes}% 이상 넣은 주거복합건물만 허용 — 주상복합 안은 주거 상한을 넘는 만큼 아래층부터 근린생활로 바꿉니다.</p>`;
    }
    if (!ctl && !mix) return '';
    return `<section class="card"><h3>대안 · 용도용적 <span class="small muted">— 용도지역 상향(역세권 활성화사업)과 주거·비주거 배분</span></h3>${ctl}${tbl}${mix}</section>`;
  }
  function html(p) {
    const g = settings(p), R = compute(p);
    if (R.err) return `<section class="card"><p class="warn-line">${esc(R.err)}</p><button data-sp-go="site">01 대지 정보로</button></section>`;
    const Bs = R.Bs, r = selected(p, R), d = Bs.d;
    const dz = r ? AP.SPDesign.result(p, R, r, { parkReq }) : null, rr = dz || r; // 편집 중인 설계안
    const ap = g.applied;
    const edgeRows = Bs.E.map((e) => {
      const rd = Bs.rd[e.i];
      return `<tr><td>${e.i + 1}</td><td>${e.dir}</td><td class="num">${fmt(e.L, 2)}</td>
        <td><label class="chk"><input type="checkbox" data-sp-road="${e.i}" ${rd.road ? 'checked' : ''}> 도로</label></td>
        <td>${rd.road ? `<input type="number" step="0.5" min="0" class="w5" data-sp-roadw="${e.i}" value="${esc(rd.w)}"> m` : '<span class="muted">인접 대지</span>'}</td>
        <td><input type="number" step="0.5" class="w5" data-sp-lv="${e.i}" value="${esc(rd.lv ?? 0)}" title="바깥 땅(도로)이 우리 대지보다 낮으면 −, 높으면 +"> m</td>
        <td class="num">${r && r.setback ? fmt(r.setback.ds[e.i], 2) : '-'}</td><td class="num">${fmt(+g.bsmt || 0, 2)}</td></tr>`;
    }).join('');
    const parts = (d.parts || []).length > 1 ? `<div class="tbl-scroll"><table class="tbl sp-zone"><thead><tr><th>용도지역</th><th>면적</th><th>건폐율</th><th>용적률</th></tr></thead><tbody>
      ${d.parts.map((z) => `<tr><td>${esc(z.name)}</td><td class="num">${fmt(z.area, 2)}㎡</td><td class="num">${fmt(z.bcr)}%</td><td class="num">${fmt(z.far)}%</td></tr>`).join('')}
      <tr class="sum"><td>가중평균</td><td class="num">${fmt(d.parts.reduce((a, z) => a + z.area, 0), 2)}㎡</td><td class="num">${fmt(Bs.kB * 100, 2)}%</td><td class="num">${fmt(Bs.kF * 100, 2)}%</td></tr></tbody></table></div>
      <p class="small muted">${d.mode === 'avg' ? '가장 작은 부분이 330㎡ 이하 — 각 부분 상한의 면적 가중평균(국토계획법 제84조 제1항). 그 밖의 건축 제한(용도 등)은 가장 넓은 부분 기준.' : '가장 작은 부분이 330㎡ 초과 — 부분별 상한을 각각 적용해야 하며, 여기서는 그 합계(= 면적 가중평균과 같은 값)를 대지 전체 한도로 씁니다. 부분별 한도 안에 배치되는지 도면에서 확인하세요.'}</p>` : '';
    const zrows = Bs.ZG ? `<div class="tbl-scroll"><table class="tbl sp-zone"><thead><tr><th>용도지역(배치 칸 기준)</th><th>면적㎡</th>${Bs.zcap ? '<th>건축면적 한도 / 이 안</th><th>연면적 한도 / 이 안</th>' : '<th>이 안 건축면적</th><th>이 안 연면적</th>'}<th>최고높이</th></tr></thead><tbody>
      ${Object.entries(Bs.zArea).map(([z, a]) => { const c = Bs.zcap && Bs.zcap[z], u = (r && r.zoneUse && r.zoneUse[z]) || null;
        return `<tr><td>${esc((AP.zoneByCode(z) || {}).name || z)}</td><td class="num">${fmt(a, 1)}</td><td class="num">${c ? `${fmt(c.ba, 1)} / ` : ''}${u ? fmt(u.ba, 1) : '-'}</td><td class="num">${c ? `${fmt(c.gfa, 1)} / ` : ''}${u ? fmt(u.gfa, 1) : '-'}</td>
          <td><input type="number" step="1" min="0" class="w5" data-sp-zh="${esc(z)}" value="${esc(g.zoneH[z] ?? '')}" placeholder="없음" title="지구단위계획 등으로 정한 이 지역의 최고높이"> m</td></tr>`; }).join('')}</tbody></table></div>
      <p class="small muted">${Bs.zcap ? '부분별 적용 — 각 용도지역 안의 건축면적·연면적이 그 지역 한도를 넘지 않게 배치했습니다.' : '가중평균 적용 — 대지 전체 한도로 배치하고, 정북 일조·채광은 칸이 속한 지역 기준으로 걸었습니다.'}${Bs.ZG.manual ? ' 도형 없이 면적만 입력한 필지가 있어 지역 구분이 개략입니다.' : ''}</p>` : '';
    const rowsT = R.list.map((x) => {
      const on = r && x.id === r.id, best = R.best && x.id === R.best.id;
      if (!x.ok) return `<tr class="sp-off"><td>${esc(x.name)}</td><td colspan="10" class="muted">${esc(x.issues.join(' · '))}</td></tr>`;
      return `<tr class="${on ? 'on' : ''}" data-sp-sel="${x.id}"><td><b>${esc(x.short || x.sc.short)}</b>${best ? ' <span class="chip ok sp-best">최대</span>' : ''}<br><span class="small muted">${esc(x.type)}</span></td>
        <td class="num">${fmt(x.ba, 1)}<br><span class="small muted">${fmt(x.bcr, 2)}%</span></td>
        <td class="num">${fmt(x.gfa, 1)}<br><span class="small muted">${fmt(x.far, 2)}%</span></td>
        <td class="num">${x.floorsB ? `B${x.floorsB} / ` : ''}${x.N}F</td><td class="num">${fmt(x.height, 1)}m</td>
        <td class="num">${x.units ? `${x.units}${uC(x.sc)}` : '-'}</td>
        <td class="num">${x.cores.filter((c) => c.stair).length} / ${evN(x)}</td>
        <td class="num">${x.parkReq.total}대</td>
        <td class="num">${x.qual && x.qual.n ? `남 ${pct(x.qual.S, x.qual.n)} · 통풍 ${pct(x.qual.cross, x.qual.n)}<br><span class="small muted">분할 ${fmt(x.qual.eff * 100, 0)}%${x.alts ? ' · ' + ORI[x.alts.find((q) => q.on).k] : ''}</span>` : '-'}</td>
        <td class="num">${fmt(x.gfaTotal, 0)}</td>
        <td>${x.issues.length ? `<span class="warn-dot" title="${esc(x.issues.join('\n'))}">⚠ ${x.issues.length}</span>` : '<span class="ok-dot">적합</span>'}</td></tr>`;
    }).join('');
    const ov = rr ? overview(p, R, rr) : [];
    const pk = rr && rr.pk || {};
    return `
    <div class="sp">
      ${Bs.approx ? '<p class="warn-line">지적 경계가 없어 대지면적과 같은 정사각형으로 계산했습니다. 01 대지 정보에서 필지를 조회하면 실제 경계로 계산합니다.</p>' : ''}
      ${g.roads && g.roads.guessed ? '<p class="warn-line">도로에 접한 변을 가장 긴 변으로 가정했습니다. 아래 표나 그림의 변 번호를 눌러 맞게 고쳐 주세요(건축선·정북 일조 기준이 바뀝니다).</p>' : ''}
      ${AP.Propose.card(p)}
      <section class="card">
        <h3>용도별 최대 배치안 <span class="small muted">— 행을 누르면 아래에 그 안을 보여 줍니다</span></h3>
        <div class="tbl-scroll"><table class="tbl sp-cmp"><thead><tr><th>용도</th><th>건축면적㎡<br>건폐율</th><th>용적률 연면적㎡<br>용적률</th><th>규모</th><th>높이</th><th>세대·호실</th><th>계단/승강기</th><th>법정 주차</th><th title="세대·호실 중 남향(정남 ±45°)·맞통풍 비율, 분할 효율 = 세대·호실 면적 / 코어 뺀 바닥">향·통풍</th><th>연면적 합계㎡</th><th>판정</th></tr></thead>
        <tbody>${rowsT}</tbody></table></div>
        <p class="small muted">한도: 건축면적 ${fmt(Bs.maxBA, 2)}㎡(${fmt(Bs.kB * 100, 2)}%), 용적률 연면적 ${fmt(Bs.maxGfa, 2)}㎡(${fmt(Bs.kF * 100, 2)}%) · 산정 대지면적 ${fmt(Bs.siteEff, 2)}㎡ · 격자 ${Bs.step}m</p>
      </section>
      ${AP.fold('sp-manual', '직접 조건 바꿔 보기', farCard(p, Bs, rr) + AP.SPConcept.cmpCard(p), { note: '용도지역 상향·조건 비교를 손으로 — 제안과 다르게 볼 때만' })}
      ${r ? `
      <div class="sp-grid">
        <section class="card">
          <h3>${esc(r.name)} — 배치도 <span class="small muted">(층수 음영 · 변 번호를 눌러 도로 지정)</span></h3>
          <div class="sp-fig">${svg(Bs, r)}</div>
          <p class="small muted"><span class="lg" style="background:#c0392b"></span>대지 경계 ${Bs.lineRing !== Bs.ring ? '<span class="lg" style="background:#e67e22"></span>건축선(후퇴) ' : ''}<span class="lg" style="background:#8b5cf6"></span>지하층 외곽·경사로 <span class="lg" style="background:#1f2937"></span>코어</p>
          ${r.qual && r.qual.n ? `<div class="sp-qual small"><b>향·통풍·분할</b> — ${uN(r.sc)} ${r.qual.n}: 남향 ${r.qual.S} · 동·서향 ${r.qual.EW} · 북향 ${r.qual.N} / 맞통풍 ${r.qual.cross} · 2면 개방 ${r.qual.corner} · 단방향 ${r.qual.single} / 분할 효율 ${fmt(r.qual.eff * 100, 0)}%${r.qual.rest ? ` · 못 나눈 자투리 ${fmt(r.qual.rest, 0)}㎡` : ''}
</div>${altTable(r, g)}` : ''}
          <h3>남북 단면 (${r.bars ? '동 가운데' : r.tower ? '여러 동을 지나는 코어 중심' : '코어 중심'})</h3>
          <div class="sp-fig sec">${section(Bs, r)}</div>
          <div class="row gap wrap">
            <button data-sp="svg">배치도 SVG</button><button data-sp="png">PNG</button>
            <span class="grow"></span>
            ${dz ? '' : '<button data-spd-act="start">이 안으로 설계 편집</button>'}
            <button class="primary" data-sp="apply">${dz ? '설계안을 계획안으로 적용' : '이 안을 계획안으로 적용'}</button>
          </div>
          ${ap ? `<p class="small">적용됨: ${esc((byId(ap.id) || {}).name || ap.id)} · ${esc(ap.at)} — 02 법규 검토·06 주차·07 도면 개요가 이 값을 씁니다.</p>` : '<p class="small muted">적용하면 02 법규 검토의 계획 규모·용도·세대수와 주차 계획(코어·경사로 위치, 지하 층수)이 바뀝니다.</p>'}
        </section>
        <section class="card">
          <h3>건축개요 ${dz ? '<span class="chip">설계안(편집값)</span>' : '<span class="chip">자동안</span>'}</h3>
          <table class="tbl sp-ov"><tbody>${ov.map(([k, v, n]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td><td class="small muted">${esc(n)}</td></tr>`).join('')}</tbody></table>
          <div class="row gap wrap"><button class="primary" data-sp="xlsx">개요 엑셀(xlsx, 수식 연동)</button><button data-sp="csv">CSV</button><button data-sp="print">개요 인쇄</button></div>
          ${AP.fold('sp-floors', '층별 면적표', `<div class="tbl-scroll"><table class="tbl"><thead><tr><th>층</th><th>용도</th><th>바닥면적</th><th>용적률 산정</th><th>코어</th><th>복도</th><th>세대·호실</th><th>층고</th><th>높이</th></tr></thead><tbody>
            ${rr.floors.slice().reverse().map((f) => `<tr><td>${f.k}F${f.partial ? ' <span class="small muted">부분</span>' : ''}</td><td class="nw">${esc(f.uLabel || useShort(f.use, r))}</td>
              <td class="num">${fmt(f.area, 2)}</td><td class="num">${fmt(f.gfa, 2)}</td><td class="num">${fmt(f.core, 1)}</td><td class="num">${fmt(f.corr, 1)}</td><td class="num">${f.units ?? '-'}</td><td class="num">${fmt(f.fh, 2)}</td><td class="num">${fmt(f.top, 2)}</td></tr>`).join('')}
            ${rr.floorsB ? Array.from({ length: rr.floorsB }, (_, i) => `<tr><td>B${i + 1}</td><td class="nw">주차·기계실</td><td class="num">${fmt(rr.gfaBelow / rr.floorsB, 2)}</td><td class="num">0</td><td></td><td></td><td></td><td class="num">3.6</td><td></td></tr>`).join('') : ''}
          </tbody></table></div>`, { open: true, sub: true })}
          ${AP.fold('sp-core', `코어 · 피난 — ${esc(r.spec.typeName)} ${r.cores.filter((c) => c.stair).length}개소, 승강기 ${evN(r)}대`, `
            <table class="tbl"><tbody>${r.cores.map((c, i) => `<tr><th>${c.main ? `코어 ${i + 1}` : '둘째 계단'}</th><td class="num">${fmt(c.area, 1)}㎡</td><td class="small">${c.parts.map(([n, a]) => `${esc(n)} ${fmt(a, 1)}`).join(' · ')}${c.sep ? ` · 주 코어와 ${fmt(c.sep, 1)}m(필요 ${fmt(c.minSep, 1)}m)` : ''}</td></tr>`).join('')}</tbody></table>
            <ul class="small"><li>계단: ${esc(r.spec.typeName)} — ${r.N >= 5 ? `${r.N}층(5층 이상 피난계단, ${r.sc.housing ? '공동주택 16층' : '11층'} 이상 특별피난계단, 영 제35조)` : '5층 미만 직통계단(영 제34조)'}</li>
              <li>보행거리: 가장 먼 곳에서 계단까지 약 ${fmt(r.walk, 1)}m (한도 ${r.spec.walk}m, 주요구조부 내화구조 가정)</li>
              <li>승강기: ${evN(r)}대 — ${esc(r.spec.evWhy || '법정 의무 없음')}</li>
              ${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`, { sub: true })}
          ${AP.fold('sp-park', `주차 — 법정 ${pk.req ?? 0}대 · 계획 ${rr.parkPlan ?? 0}대`, `
            <ul class="small">${(r.parkReq.items || []).map((it) => `<li>${esc(it.name)}: ${esc(it.unit)} → ${fmt(it.count, 2)}대</li>`).join('')}
              ${pk.floorsB ? `<li>지하층: 대지 경계에서 ${fmt(+g.bsmt || 0, 2)}m 들인 외곽 ${fmt(Math.abs(F.area(pk.Bm)), 1)}㎡ · 코어·경사로 빼고 층당 ${pk.perB}대 → 지하 ${pk.floorsB}층</li>` : ''}
              ${pk.mech ? `<li>기계식(2단 승강식) ${pk.mech}대 — 자주식 ${(r.parkPlan || 0) - pk.mech}대</li>` : ''}
              ${pk.ramp ? `<li>경사로: 직선 ${fmt(pk.rampW, 1)}m × ${fmt(pk.rampL, 1)}m(층고 3.6m, 경사 17%)</li>` : ''}
              ${(pk.notes || []).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
            ${parkTypes(r)}
            <button data-sp-go="parking">06 주차 계획에서 배치 보기 →</button>`, { sub: true })}
          ${AP.fold('sp-law', '적용 법규 · 가정', `<ul class="small">${r.laws.map((l) => `<li>${esc(l)}</li>`).join('')}
            <li>건축선·인접 대지경계선 거리는 ${Bs.p.site.region === 'seoul' ? '서울특별시 건축 조례' : '건축법 시행령 별표2 범위의 최솟값'} 기준(법규 DB에서 수정 가능).</li>
            <li>지하층은 건축선을 넘을 수 있음(건축법 제47조 단서) — 지하 이격 거리는 흙막이·시공 여유로 정한 값.</li>
            <li>공동주택 채광창은 남쪽 벽면으로 가정. 가각 전제, 옥탑(건축면적 1/8 이하 12m 제외)은 반영하지 않음.</li>
            <li>세대·호실 수는 (층 바닥 − 코어 − 복도) ÷ (전용 × 1.08 벽체)로 개략 산정. 발코니·서비스 면적 제외.</li></ul>`, { sub: true })}
          ${r.issues.length ? `<div class="warn-box">${r.issues.map((x) => `<p>⚠ ${esc(x)}</p>`).join('')}</div>` : ''}
        </section>
      </div>` : '<section class="card"><p class="warn-line">조건에 맞는 배치안이 없습니다. 아래 조건을 확인하세요.</p></section>'}
      ${dz ? AP.SPDesign.html(p, R, r, dz) : ''}
      ${r ? planCard(Bs, r) : ''}
      ${r ? AP.SPConcept.card(p, R, r) : ''}
      <div class="sp-grid">
        <section class="card">
          <h3>대지 · 건축선 · 지하 이격</h3>
          ${parts}
          ${zrows}
          <div class="tbl-scroll"><table class="tbl sp-edges"><thead><tr><th>변</th><th>방향</th><th>길이m</th><th>구분</th><th>도로 너비</th><th title="우리 대지 지반을 0으로 볼 때 바깥 땅의 높이. 낮으면 −">바깥 땅 높이</th><th>지상 이격m</th><th>지하 이격m</th></tr></thead><tbody>${edgeRows}</tbody></table></div>
          <div class="grid2">
            <label class="fld"><span>지하 이격 거리</span><input type="number" step="0.1" min="0" data-sp-f="bsmt" value="${esc(g.bsmt)}"><em>m</em></label>
            <label class="fld"><span>자주식 지하 최대 층수</span><input type="number" step="1" min="1" max="8" data-sp-f="maxB" value="${esc(g.maxB)}"><em>층</em></label>
            <label class="fld"><span>옥상 난간 높이(높이 산입분)</span><input type="number" step="0.1" min="0" data-sp-f="parapet" value="${esc(g.parapet)}"><em>m</em></label>
          </div>
          <label class="chk"><input type="checkbox" data-sp-f="noSun" ${g.noSun ? 'checked' : ''}> 정북 인접 대지가 주거지역이 아님 — 정북 일조 제외(영 제86조 제2항)</label>
          <p class="small muted">지하 이격: 흙막이(H-pile·CIP 등) 벽체와 시공 여유를 위한 거리 — 통상 1.0~1.5m. 도로 너비 4m 미만이면 중심선에서 2m 후퇴한 선이 건축선이 되고, 후퇴 부분은 대지면적에서 빠집니다(건축법 제46조, 영 제119조).</p>
        </section>
        <section class="card">
          <h3>용도별 가정</h3>
          <div class="tbl-scroll"><table class="tbl"><thead><tr><th>안</th><th>검토</th><th>1층 층고</th><th>기준층 층고</th><th>전용면적(타입)</th></tr></thead><tbody>
            ${active(p).concat(SCHEMES.filter((x) => !x.plan && !g.opt[x.id].on)).map((sc) => { const o = g.opt[sc.id]; return `<tr><td>${esc(sc.name)}</td><td><input type="checkbox" data-sp-o="${sc.id}.on" ${o.on ? 'checked' : ''}></td>
              <td><input type="number" step="0.1" class="w5" data-sp-o="${sc.id}.fh0" value="${esc(o.fh0)}"></td><td><input type="number" step="0.1" class="w5" data-sp-o="${sc.id}.fh" value="${esc(o.fh)}"></td>
              <td>${sc.id === 'apt' ? `<input type="text" class="w8" data-sp-o="apt.mix" value="${esc(o.mix)}" title="전용면적(㎡)을 쉼표로 — 예: 59, 84"> ㎡<br><label class="chk small"><input type="checkbox" data-sp-o="apt.pil" ${o.pil !== false ? 'checked' : ''}> 탑상 1층 필로티</label> <label class="chk small"><input type="checkbox" data-sp-o="apt.low" ${o.low !== false ? 'checked' : ''}> 낮은 땅 쪽 지반 내리기</label><br><span class="small">펜트하우스</span> <select data-sp-o="apt.pent">${[['auto', '자동(3만㎡ 이상)'], ['on', '넣기'], ['off', '안 넣기']].map(([v, n]) => `<option value="${v}" ${(o.pent || 'auto') === v ? 'selected' : ''}>${n}</option>`).join('')}</select>` : sc.mix ? `<input type="number" step="1" class="w5" data-sp-o="mix.unit" value="${esc(o.unit)}"> ㎡ · 저층 근생 <input type="number" step="1" min="0" max="8" class="w4" data-sp-o="mix.pod" value="${esc(o.pod ?? '')}" placeholder="자동" title="비우면 1~8개 층 중 연면적이 가장 큰 층수"> 층` : sc.unit ? `<input type="number" step="1" class="w5" data-sp-o="${sc.id}.unit" value="${esc(o.unit)}"> ㎡` : '-'}</td></tr>`; }).join('')}
          </tbody></table></div>
          <p class="small muted">층고를 낮추면 일조 사선 안에 층이 더 들어갑니다. 공동주택 층고 2.9m(바닥 두께 포함), 근생 1층 4.5m가 통상값입니다.</p>
        </section>
      </div>
    </div>`;
  }

  /* 주차 구획 종류별 법정 기준 대비 계획 */
  function parkTypes(r) {
    const pk = r.pk || {}, t = pk.types;
    if (!t) return '';
    const R = AP.Law.value(cur(), 'parking.types') || { ext: 30, extFrom: 50, dis: 3, disFrom: 10, ev: 5, evFrom: 50, family: 10, familyFrom: 30, light: 10 };
    const tot = r.parkPlan || 0, req = r.parkReq.total || 0;
    const need = (pct, from) => (req >= (from || 0) ? Math.ceil(req * pct / 100) : 0);
    const rows = [
      ['확장형', (t.ext || 0) + (t.fam || 0), need(R.ext, R.extFrom), `${R.extFrom}대 이상 ${R.ext}%`],
      ['장애인', t.dis || 0, req >= R.disFrom ? Math.max(1, need(R.dis, R.disFrom)) : 0, `${R.disFrom}대 이상 ${R.dis}%(최소 1)`],
      ['전기차', t.ev || 0, need(R.ev, R.evFrom), `${R.evFrom}면 이상 ${R.ev}%`],
      ['가족배려', t.fam || 0, need(R.family, R.familyFrom), `${R.familyFrom}면 이상 ${R.family}%(서울시 조례)`],
      ['경형', t.light || 0, 0, `권장 ${R.light}%(법정 대수의 일부로 인정 범위 조례 확인)`],
      ['일반형', t.std || 0, null, ''],
    ];
    return `<table class="tbl"><thead><tr><th>구획</th><th>계획</th><th>기준</th><th></th></tr></thead><tbody>${rows.map(([n, a, b, w]) => `<tr><td>${n}</td><td class="num">${a}</td><td class="num">${b == null ? '-' : b}</td><td class="small">${b ? (a >= b ? '<span class="ok-dot">충족</span>' : '<span class="warn-dot">부족</span>') : ''} ${esc(w)}</td></tr>`).join('')}
      <tr class="sum"><td>합계</td><td class="num">${tot}</td><td class="num">${req}</td><td class="small">${tot >= req ? '<span class="ok-dot">충족</span>' : '<span class="warn-dot">부족</span>'}${pk.mech ? ` 기계식 ${pk.mech} 포함` : ''}</td></tr></tbody></table>`;
  }
  /* 층별 평면 · 피난 · 방화구획 */
  function planKey(r) {
    const list = AP.SPFloor.floorsOf(r);
    if (S.fl === 'site' || list.some((g) => g.key === S.fl)) return S.fl;
    return (list.find((g) => !g.b && g.k0 >= 2) || list.find((g) => !g.b) || list[0]).key;
  }
  function planCard(Bs, r) {
    const FL = AP.SPFloor, list = FL.floorsOf(r), key = planKey(r);
    const rv = r.floorReview || FL.review(Bs, r);
    const m = FL.model(Bs, r, key);
    const ok = (b) => (b ? '<span class="ok-dot">적합</span>' : '<span class="warn-dot">⚠</span>');
    const rows = rv.map(({ g, check: c }) => c ? `<tr class="${g.key === key ? 'on' : ''}" data-sp-fl="${g.key}"><td class="nw"><b>${esc(g.label)}</b></td>
      <td class="nw">${g.b ? '주차·기계실' : esc(useShort(g.f.use, r))}</td>
      <td class="num">${c.units != null ? c.units : c.park != null ? `${c.park}대` : '-'}</td>
      <td class="num">${fmt(c.walk, 1)} / ${c.walkLim}m ${ok(c.walkOK && c.unreach < 0.5)}</td>
      <td class="num">${c.compKind ? `${esc(c.compKind)} ${c.comp}` : `${c.comp}개`} · 최대 ${fmt(c.compMax, 0)} / ${fmt(c.compLim, 0)}㎡ ${ok(c.compOK)}</td>
      <td class="num">${c.stairs}${c.stairsReq ? ` / ${c.stairsReq}` : ''}</td>
      <td class="small">${esc(c.corr || '')}${c.refuge ? ' · 대피공간' : ''}</td></tr>` : '').join('');
    const c = m && m.check;
    return `<section class="card sp-plan">
      <h3>층별 평면 · 피난 동선 · 방화구획 <span class="small muted">— 층을 누르면 평면을 봅니다(같은 평면 층은 묶음)</span></h3>
      <div class="row gap wrap sp-fltabs"><button class="${key === 'site' ? 'on' : ''}" data-sp-fl="site">배치도</button>${list.map((g) => `<button class="${g.key === key ? 'on' : ''}" data-sp-fl="${g.key}">${esc(g.label)}</button>`).join('')}</div>
      <div class="sp-grid">
        <div>
          <div class="sp-fig">${FL.svgOf(Bs, m)}</div>
          <p class="small muted"><span class="lg" style="background:#dc2626"></span>방화구획선 <span class="lg" style="background:#16a34a"></span>피난 경로(가장 먼 곳 → 직통계단) <span class="lg" style="background:#1f2937"></span>코어·계단·승강기 <span class="lg" style="background:#fff1c2"></span>대피공간 <span class="lg" style="background:#f1f3f6"></span>복도</p>
          <div class="row gap wrap"><button data-sp="fsvg">이 도면 SVG</button><button data-sp="fpng">PNG</button><span class="grow"></span><button class="primary" data-sp="dwg">DWG 받기(배치도·전 층)</button><button data-sp="dxf">DXF</button></div>
          <p class="small muted">DWG(AutoCAD 2018)·DXF는 mm 단위, 배치도와 층별 평면을 가로로 이어 한 파일에 담습니다. 레이어: A-BLDG 외벽 · A-UNIT 세대·호실 · A-CORR 복도 · A-CORE/A-STAIR/A-ELEV 코어 · A-FIRE 방화구획 · A-EVAC 피난 경로 · A-PARK 주차.</p>
        </div>
        <div>
          <div class="tbl-scroll"><table class="tbl sp-cmp sp-fltbl"><thead><tr><th>층</th><th>용도</th><th>세대·호실</th><th>피난 보행거리</th><th>방화구획</th><th>직통계단</th><th>복도·기타</th></tr></thead><tbody>${rows}</tbody></table></div>
          ${c && c.issues.length ? `<div class="warn-box">${c.issues.map((x) => `<p>⚠ ${esc(x)}</p>`).join('')}</div>` : ''}
          <ul class="small">
            <li>피난 보행거리: 거실 각 부분 → 직통계단 출입구 최단 경로(실내 칸막이 미반영 — 실제 동선은 복도 경유). 한도 ${r.spec.walk}m(주요구조부 내화, 영 제34조 제1항${r.sc.housing && r.N >= 16 ? ', 16층 이상 공동주택 40m' : ''}).</li>
            <li>방화구획(영 제46조): 10층 이하 1,000㎡ · 11층 이상 200㎡(실내 마감 불연 500㎡), 스프링클러 설치 시 3배 — ${r.N >= 6 || r.dongs ? '6층 이상이라 스프링클러 설치(소방시설법 시행령 별표4)로 가정' : '스프링클러 없음으로 가정'}. 층마다 구획(3층 이상), 계단실·승강로는 별도 구획.</li>
            ${r.dongs ? '<li>아파트: 세대 경계벽·계단실로 구획, 4층 이상 세대마다 발코니 대피공간 2㎡ 이상(인접 세대 공동 3㎡, 영 제46조 제4항) — 하향식 피난구로 대체 가능.</li>' : ''}
            ${r.sc.kind === 'offi' || r.sc.housing ? '<li>복도 폭(영 제48조, 피난·방화규칙 제15조의2): 공동주택·오피스텔 중복도 1.8m · 편복도 1.2m 이상.</li>' : ''}
            ${r.unitsFrom === 'plan' ? `<li>세대·호실 수는 이 평면에서 나눈 수(전용 ${fmt(r.unit, 1)}㎡ × 1.08 벽체 기준)로 개요·법정 주차에 반영했습니다.</li>` : ''}
          </ul>
        </div>
      </div>
    </section>`;
  }

  /* ── 이벤트 ───────────────────────────────────── */
  const cur = () => S.ctx.current();
  /* 저장된 도로 정보가 아직 없으면(처음 가정한 값) 화면 계산에 쓴 값을 가져옴 */
  const withRoads = (g) => { const q = S.part && S.part.p.sp; if (!g.roads && q && q.roads) g.roads = JSON.parse(JSON.stringify(q.roads)); return g; };
  function draw() {
    if (!S.el || !S.el.isConnected) return;
    const y = window.scrollY;
    S.el.innerHTML = html(cur());
    window.scrollTo(0, y);
    AP.Propose.start(S.ctx, () => { if (S.el && S.el.isConnected) draw(); });
  }
  function later() {
    if (!S.el) return;
    S.el.innerHTML = '<section class="card"><p class="muted">배치안을 계산하는 중… (용도별로 일조·이격·코어·주차를 맞춥니다)</p></section>';
    setTimeout(draw, 30);
  }
  function printOv(p, R, r) {
    const rows = overview(p, R, r);
    const w = window.open('', '_blank');
    if (!w) return S.ctx.toast('팝업이 막혀 있습니다.');
    w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(p.name)} 건축개요</title><style>
      body{font-family:Pretendard,'Noto Sans KR',sans-serif;margin:16mm;color:#111}h1{font-size:18pt;margin:0 0 6mm}table{border-collapse:collapse;width:100%;font-size:10pt}
      th,td{border:1px solid #333;padding:2.2mm 3mm;text-align:left;vertical-align:top}th{width:34mm;background:#f2f2f2}td.n{color:#555;font-size:9pt}.fig{margin-top:6mm;display:flex;gap:6mm}.fig svg{width:50%;height:auto;border:1px solid #ccc}
      @page{size:A4 portrait;margin:0}</style></head><body><h1>건축개요 — ${esc(p.name)}</h1>
      <table><tbody>${rows.map(([k, v, n]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td><td class="n">${esc(n)}</td></tr>`).join('')}</tbody></table>
      <div class="fig">${svg(R.Bs, r)}${section(R.Bs, r)}</div>
      <p style="font-size:8.5pt;color:#555">ARCH·REVIEW 자동 배치 검토(법규 기준일 ${esc(AP.Law.baseDate(p))}) — 개략 검토값이며 설계 도면으로 확정하세요.</p>
      <script>setTimeout(()=>print(),300)<\/script></body></html>`);
    w.document.close();
  }
  async function onClick(e) {
    const p = cur(), g = withRoads(settings(p));
    if (e.target.closest('[data-pp]')) { if (AP.Propose.click(p, e.target.closest('[data-pp]'))) { S.ctx.save(p); draw(); } return; }
    const go = e.target.closest('[data-sp-go]');
    if (go) return S.ctx.go(go.dataset.spGo);
    const ed = e.target.closest('[data-sp-edge]');
    if (ed) { const i = +ed.dataset.spEdge; g.roads.list[i].road = !g.roads.list[i].road; g.roads.guessed = false; S.ctx.save(p); return later(); }
    const da = e.target.closest('[data-spd-act]');
    if (da) {
      const R = compute(p), r = selected(p, R);
      if (r && AP.SPDesign.action(p, r, da.dataset.spdAct)) { syncDesign(p, R, r); S.ctx.save(p); draw(); }
      return;
    }
    const fl = e.target.closest('[data-sp-fl]');
    if (fl) { S.fl = fl.dataset.spFl; return draw(); }
    const sel = e.target.closest('[data-sp-sel]');
    if (sel && !e.target.closest('input')) { g.sel = sel.dataset.spSel; g.follow = false; S.ctx.save(p); return draw(); }
    const cb = e.target.closest('[data-sp-cmp]');
    if (cb) {
      if (cb.dataset.spCmp === 'clear') { g.cmp = []; S.ctx.save(p); return draw(); }
      cb.disabled = true; cb.textContent = '계산 중…';
      await new Promise((ok) => setTimeout(ok, 30)); // 버튼 글자가 바뀐 뒤 계산
      AP.SPConcept.add(p, cb.dataset.spCmp === 'both'); S.ctx.save(p); return draw();
    }
    const b = e.target.closest('[data-sp]');
    if (!b) return;
    const R = compute(p), r0 = selected(p, R);
    if (!r0) return;
    const r = AP.SPDesign.result(p, R, r0, { parkReq }) || r0;
    const nm = `${p.name}_배치계획_${r.sc.short}`;
    if (b.dataset.sp === 'svg') return F.save(nm + '.svg', svg(R.Bs, r), 'image/svg+xml');
    if (b.dataset.sp === 'png') { try { F.save(nm + '.png', await F.png(svg(R.Bs, r), 2400)); } catch (err) { S.ctx.toast(err.message); } return; }
    if (b.dataset.sp === 'fsvg' || b.dataset.sp === 'fpng') {
      const key = planKey(r0), sv = AP.SPFloor.svgOf(R.Bs, AP.SPFloor.model(R.Bs, r0, key));
      const nm2 = `${nm}_${key === 'site' ? '배치도' : key}`;
      if (b.dataset.sp === 'fsvg') return F.save(nm2 + '.svg', sv, 'image/svg+xml');
      try { F.save(nm2 + '.png', await F.png(sv, 2400)); } catch (err) { S.ctx.toast(err.message); } return;
    }
    if (b.dataset.sp === 'dxf') return F.save(nm + '_도면.dxf', AP.SPFloor.dxf(R.Bs, r0, `${p.name} ${r0.name}`), 'application/dxf');
    if (b.dataset.sp === 'dwg') {
      b.disabled = true; const t0 = b.textContent; b.textContent = 'DWG 만드는 중…';
      try { const buf = await AP.SPFloor.dwg(R.Bs, r0, `${p.name} ${r0.name}`); F.save(nm + '_도면.dwg', new Blob([buf], { type: 'application/acad' })); }
      catch (err) { console.error(err); S.ctx.toast('DWG를 만들지 못했습니다 — DXF로 받아 주세요. (' + (err.message || err) + ')'); }
      finally { b.disabled = false; b.textContent = t0; }
      return;
    }
    if (b.dataset.sp === 'xlsx') return F.save(`${p.name}_건축개요_${r.sc.short}.xlsx`, book(p, R, r, r0));
    if (b.dataset.sp === 'csv') return F.save(`${p.name}_건축개요.csv`, csv(p, R, r), 'text/csv;charset=utf-8');
    if (b.dataset.sp === 'print') return printOv(p, R, r);
    if (b.dataset.sp === 'apply') {
      if (!g.design || g.design.id !== r0.id) g.design = AP.SPDesign.draft(r0);
      apply(p, AP.SPDesign.result(p, R, r0, { parkReq }) || r0); S.ctx.save(p);
      S.ctx.toast(`${r.name} 안을 계획안으로 적용했습니다 — 지상 ${r.N}층 · 지하 ${r.floorsB || 0}층, 법정 주차 ${r.parkReq.total}대.`);
      return draw();
    }
  }
  function onChange(e) {
    const t = e.target, p = cur(), g = withRoads(settings(p));
    if (t.dataset.ppA) { AP.Propose.change(p, t); S.ctx.save(p); return draw(); }
    if (t.dataset.spd) {
      if (AP.SPDesign.onInput(p, t)) { const R = compute(p), r = selected(p, R); if (r) syncDesign(p, R, r); S.ctx.save(p); draw(); }
      return;
    }
    if (t.dataset.spRoad != null) { g.roads.list[+t.dataset.spRoad].road = t.checked; g.roads.guessed = false; }
    else if (t.dataset.spRoadw != null) { g.roads.list[+t.dataset.spRoadw].w = t.value; g.roads.guessed = false; }
    else if (t.dataset.spLv != null) g.roads.list[+t.dataset.spLv].lv = +t.value || 0;
    else if (t.dataset.spF) g[t.dataset.spF] = t.type === 'checkbox' ? t.checked : t.value;
    else if (t.dataset.spO) { const [id, k] = t.dataset.spO.split('.'); g.opt[id][k] = t.type === 'checkbox' ? t.checked : t.value; }
    else if (t.dataset.spUp) g.follow = false, g.up = Object.assign({}, g.up, { [t.dataset.spUp]: t.type === 'checkbox' ? t.checked : t.value });
    else if (t.dataset.spZh) { g.zoneH = Object.assign({}, g.zoneH); if (+t.value > 0) g.zoneH[t.dataset.spZh] = +t.value; else delete g.zoneH[t.dataset.spZh]; }
    else return;
    S.ctx.save(p); later();
  }
  function mount(el, p, ctx) {
    S.el = el; S.ctx = ctx;
    settings(p);
    if (!el.dataset.spBound) { el.dataset.spBound = '1'; el.addEventListener('click', onClick); el.addEventListener('change', onChange); }
    if (S.key === sigOf(p) && S.res) draw(); else later();
  }

  return { mount, compute, selected, current, apply, overview, csv, book, svg, section, localRing, SCHEMES, settings, sigOf, active, uN, uC, relaxFar, _S: S, _t: { base, scheme, topFor, placeRect, coreSpec } };
})();
