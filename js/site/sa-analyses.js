/* 대지 분석 스튜디오 — 분석 22종 (계산만 한다. 그리기는 sa-render.js)
 *  각 분석은 같은 바탕 자료(ctx)와 같은 범위(E: 대지 중심에서 사방 E m)를 쓰고, 다음을 돌려준다:
 *   { status: 'ok'|'partial'|'none', basis: 'data'|'derived'|'model',
 *     base: 바탕 지도 표현('ctx'|'ghost'|'fg'|'use'|'topo'),
 *     layers: [{ id, ko, feats: [도형] }], legend: [{ role, ko }], facts: [[항목, 값]], notes: [], src: [출처 키·문구], missing: [부족한 자료] }
 *  도형: area{ring} · line{pts, w(m)} · pt{p} · circle{p, r(m)} · arrow{pts} · label{p, text, tid} · cells{runs} · rose{p, r, data}
 *  basis — data: 공간정보·공공자료 그대로 / derived: 실제 자료로 계산(경사·흐름·태양 위치 등) / model: 단순 모형 추정(소음·바람길·가시권 등)
 */
window.AP = window.AP || {};

AP.SAAnalyses = (() => {
  const G = AP.SAGeo, D = () => AP.SAData;
  const f0 = (v, d = 0) => (v == null || !isFinite(v) ? '-' : Number(v).toLocaleString('ko-KR', { maximumFractionDigits: d, minimumFractionDigits: d }));
  const pct = (a, b) => (b ? a / b * 100 : 0);
  const WALK = 80;   // 보행 속도 m/분(4.8km/h)

  /* ── 공통 계산(같은 ctx·범위에서 한 번만) ── */
  const inBox = (q, E, pad = 0) => Math.abs(q[0]) <= E + pad && Math.abs(q[1]) <= E + pad;
  const bldsIn = (ctx, E) => ctx.blds.filter((b) => inBox(b.c, E, 40));
  function gridOf(ctx, E) { return ctx.grid(E, Math.max(6, Math.round(E / 75))); }
  function terrain(ctx, E) {
    return ctx.memo(`terr|${E}`, () => {
      const g = gridOf(ctx, E); if (!g) return null;
      const sa = G.slopeAspect(g), h = G.hydro(g);
      return { g, sa, h, tpi: G.tpi(g, 120) };
    });
  }
  function autoCI(g) { const r = g.hi - g.lo; return r > 250 ? 10 : r > 90 ? 5 : r > 35 ? 2 : 1; }
  function contourSet(ctx, E, ci) {
    return ctx.memo(`ct|${E}|${ci}`, () => { const T = terrain(ctx, E); return T ? G.contours(T.g, ci) : []; });
  }
  /* 접도 도로: 대지 경계에서 (도로 폭/2 + 10m) 안 */
  function frontage(ctx) {
    return ctx.memo('front', () => {
      if (!ctx.site || !ctx.osm) return [];
      const ring = ctx.site.ring, out = [];
      for (const r of ctx.osm.roads) {
        if (r.tunnel || r.hw === 'pedestrian') continue;
        let best = Infinity, q = null;
        for (let i = 0; i < r.pts.length - 1; i++) for (const v of ring) { const d = G.segDist(v, r.pts[i], r.pts[i + 1]); if (d < best) { best = d; q = v; } }
        for (const v of r.pts) { const d = G.ringDist(v, ring); if (d < best) { best = d; q = v; } }
        if (best <= r.w / 2 + 10) out.push({ ...r, d: best });
      }
      // 같은 도로(이름·위계) 묶기
      const m = new Map();
      for (const r of out.sort((a, b) => a.r - b.r || a.d - b.d)) { const k = (r.name || r.hw) + '|' + r.r; if (!m.has(k)) m.set(k, r); }
      return [...m.values()].map((r) => {
        // 대지 경계 위 가장 가까운 점과 도로 위 점
        let best = [Infinity], rp = null, sp = null;
        const ring2 = ring.concat([ring[0]]);
        for (let i = 0; i < ring2.length - 1; i++) for (let k = 0; k < r.pts.length - 1; k++) {
          for (const [a, s0, s1] of [[ring2[i], r.pts[k], r.pts[k + 1]], [ring2[i + 1], r.pts[k], r.pts[k + 1]]]) {
            const d = G.segDist(a, s0, s1); if (d < best[0]) { best = [d]; sp = a; rp = nearestOn(a, [s0, s1]); }
          }
          for (const a of [r.pts[k], r.pts[k + 1]]) { const d = G.segDist(a, ring2[i], ring2[i + 1]); if (d < best[0]) { best = [d]; rp = a; sp = nearestOn(a, [ring2[i], ring2[i + 1]]); } }
        }
        return { ...r, rp, sp, side: G.dir8(G.bearing([0, 0], sp)) };
      });
    });
  }
  function nearestOn(p, pts) {
    let best = [pts[0], Infinity];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      const q = [a[0] + t * dx, a[1] + t * dy], d = G.dist(p, q);
      if (d < best[1]) best = [q, d];
    }
    return best[0];
  }
  /* 보행 네트워크와 대지에서의 보행 거리 */
  function walkNet(ctx) {
    return ctx.memo('walk', () => {
      if (!ctx.osm) return null;
      const lines = [];
      for (const r of ctx.osm.roads) if (r.hw !== 'motorway' && !(r.tunnel && r.r <= 3)) lines.push({ pts: r.pts, lv: r.tunnel ? -1 : r.bridge ? 1 : 0 });
      for (const f of ctx.osm.foot) lines.push({ pts: f.pts, lv: f.tunnel ? -1 : 0 });
      if (!lines.length) return null;
      const g = G.walkGraph(lines);
      const ring = ctx.site ? ctx.site.ring : [[0, 0]];
      let src = [];
      g.P.forEach((q, i) => { const d = ctx.site ? G.ringDist(q, ring) : G.dist(q, [0, 0]); if (d <= 40) src.push([i, d]); });
      if (!src.length) { let bi = 0, bd = Infinity; g.P.forEach((q, i) => { const d = G.dist(q, [0, 0]); if (d < bd) { bd = d; bi = i; } }); src = [[bi, bd]]; }
      const Dd = G.dijkstra(g, src);
      // 임의 지점의 보행 거리: 가까운 노드 3개 중 (노드 거리 + 직선 접근) 최소
      const cell = 60, hash = new Map();
      g.P.forEach((q, i) => { const k = `${Math.floor(q[0] / cell)},${Math.floor(q[1] / cell)}`; (hash.get(k) || hash.set(k, []).get(k)).push(i); });
      const at = (p) => {
        const ci = Math.floor(p[0] / cell), cj = Math.floor(p[1] / cell); let best = Infinity;
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const i of hash.get(`${ci + a},${cj + b}`) || []) { const v = Dd[i] + G.dist(p, g.P[i]) * 1.2; if (v < best) best = v; }
        return best;
      };
      // 대지까지 경로(역 등 목적지 → 대지) 복원
      const path = (p) => {
        let bi = -1, bv = Infinity;
        g.P.forEach((q, i) => { const v = Dd[i] + G.dist(p, q) * 1.2; if (v < bv) { bv = v; bi = i; } });
        if (bi < 0 || !isFinite(Dd[bi])) return null;
        const out = [p, g.P[bi]]; let cur = bi;
        for (let guard = 0; guard < 5000; guard++) {
          let nx = -1, nv = Dd[cur];
          for (const [q, w] of g.adj[cur]) if (Dd[q] + w <= Dd[cur] + 1e-6 && Dd[q] < nv) { nv = Dd[q]; nx = q; }
          if (nx < 0) break; out.push(g.P[nx]); cur = nx;
        }
        return out;
      };
      return { g, D: Dd, at, path };
    });
  }
  /* 건물 점유 격자(바람길·그림자·가시권용) */
  function occ(blds, E, cs) {
    const n = Math.ceil(2 * E / cs), O = new Uint8Array(n * n);
    for (const b of blds) {
      const [x0, y0, x1, y1] = G.bbox(b.ring);
      for (let j = Math.max(0, Math.floor((y0 + E) / cs)); j <= Math.min(n - 1, Math.ceil((y1 + E) / cs)); j++) for (let i = Math.max(0, Math.floor((x0 + E) / cs)); i <= Math.min(n - 1, Math.ceil((x1 + E) / cs)); i++) {
        if (G.inside([-E + (i + 0.5) * cs, -E + (j + 0.5) * cs], b.ring)) O[j * n + i] = 1;
      }
    }
    return { n, cs, E, O, at: (x, y) => { const i = Math.floor((x + E) / cs), j = Math.floor((y + E) / cs); return i >= 0 && j >= 0 && i < n && j < n ? O[j * n + i] : 0; } };
  }
  const prevailing = (rose) => { if (!rose) return null; const s = rose.map((r) => r.reduce((a, b) => a + b, 0)); const i = s.indexOf(Math.max(...s)); return { deg: i * 22.5, name: G.dir8(i * 22.5), pct: s[i] }; };

  const none = (missing, notes = []) => ({ status: 'none', basis: 'data', base: 'ghost', layers: [], legend: [], facts: [], notes, src: [], missing });
  const siteLayer = (ctx) => (ctx.site ? [{ id: 'site', ko: '대지 경계', feats: [{ t: 'area', ring: ctx.site.ring, role: 'site' }] }] : []);
  const needSite = (ctx) => (!ctx.site ? ['대지 경계(01 대지 정보에서 지적 경계 불러오기)'] : []);

  /* ── 1. 대지 위치 ── */
  function location(ctx, o) {
    const E = o.E, L = [], miss = needSite(ctx);
    if (!ctx.osm) return none(['주변 공간정보(OpenStreetMap)', ...miss]);
    const rings = [250, 500, 1000].filter((r) => r <= E * 1.42);
    L.push({ id: 'rings', ko: '거리 반경', feats: rings.flatMap((r) => [{ t: 'circle', p: [0, 0], r, role: 'loc.ring' }, { t: 'label', p: [r * 0.707, r * 0.707], text: `${r}m`, tid: `loc.ring.${r}`, role: 'lbl.ring' }]) });
    const lm = ctx.osm.landmarks.filter((x) => inBox(x.p, E * 0.95)).map((x) => ({ ...x, d: G.dist(x.p, [0, 0]) })).sort((a, b) => a.d - b.d).slice(0, 10);
    L.push({ id: 'landmarks', ko: '주요 랜드마크', feats: lm.flatMap((x, i) => [{ t: 'pt', p: x.p, role: 'loc.lm' }, { t: 'label', p: x.p, text: x.name, tid: `loc.lm.${i}`, role: 'lbl.lm', lead: true }]) });
    const st = ctx.osm.stations.filter((x) => inBox(x.p, E * 0.95));
    L.push({ id: 'stations', ko: '철도·지하철역', feats: st.flatMap((x, i) => [{ t: 'pt', p: x.p, role: 'loc.st' }, { t: 'label', p: x.p, text: x.name + (/역$/.test(x.name) ? '' : '역'), tid: `loc.st.${i}`, role: 'lbl.st', lead: true }]) });
    L.push(...siteLayer(ctx));
    const near = ctx.osm.stations.map((s) => ({ ...s, d: G.dist(s.p, [0, 0]) })).sort((a, b) => a.d - b.d)[0];
    return {
      status: miss.length ? 'partial' : 'ok', basis: 'data', base: 'ctx', layers: L,
      legend: [{ role: 'site', ko: '대상지' }, { role: 'loc.lm', ko: '랜드마크' }, { role: 'loc.st', ko: '철도·지하철역' }, { role: 'loc.ring', ko: '대지 중심 거리 반경' }],
      facts: [['주소', ctx.siteMeta.address || '-'], ['대지 면적', ctx.site ? `${f0(ctx.site.area)}㎡ (${ctx.site.src})` : '-'], ['가까운 역', near ? `${near.name} 직선 ${f0(near.d)}m` : '1.5km 안 없음'], ['범위 안 랜드마크', `${lm.length}곳`]],
      notes: [], src: ['osm', 'site'], missing: miss,
    };
  }

  /* ── 2. 현황(기존 맥락) ── */
  function context(ctx, o) {
    const E = o.E, L = [];
    if (!ctx.osm && !ctx.blds.length) return none(['주변 공간정보(OpenStreetMap·브이월드)']);
    const bl = bldsIn(ctx, E);
    const known = bl.filter((b) => b.h);
    L.push({ id: 'height', ko: '건물 높이', feats: bl.map((b) => ({ t: 'area', ring: b.ring, role: !b.h ? 'ctx.hx' : b.h < 12 ? 'ctx.h1' : b.h < 25 ? 'ctx.h2' : b.h < 50 ? 'ctx.h3' : 'ctx.h4' })) });
    const T = terrain(ctx, E);
    if (T) { const ci = o.ci || autoCI(T.g) * 2; L.unshift({ id: 'contour', ko: '등고선', feats: contourSet(ctx, E, ci).map((c) => ({ t: 'line', pts: c.pts, role: 'ctx.contour' })) }); }
    L.push(...siteLayer(ctx));
    const green = ctx.osm ? ctx.osm.green.filter((g) => G.near(g.ring, E)).reduce((s, g) => s + Math.abs(G.area(G.clipPoly(g.ring, E) || [[0, 0]])), 0) : 0;
    const miss = [];
    if (!ctx.osm) miss.push('도로·녹지·수계(OpenStreetMap)');
    if (!T) miss.push('표고(등고선)');
    if (!bl.length) miss.push('건물');
    return {
      status: miss.length ? 'partial' : 'ok', basis: 'data', base: 'ctx', layers: L,
      legend: [{ role: 'ctx.h1', ko: '건물 12m 미만' }, { role: 'ctx.h2', ko: '12~25m' }, { role: 'ctx.h3', ko: '25~50m' }, { role: 'ctx.h4', ko: '50m 이상' }, ...(bl.length - known.length ? [{ role: 'ctx.hx', ko: '높이 정보 없음' }] : []), { role: 'base.road', ko: '도로' }, { role: 'base.green', ko: '녹지' }, { role: 'base.water', ko: '수계' }],
      facts: [['건물', `${f0(bl.length)}동 · 높이 정보 ${f0(pct(known.length, bl.length))}%`], ['평균 높이', known.length ? `${f0(known.reduce((s, b) => s + b.h, 0) / known.length, 1)}m (층수×3.3m 환산)` : '-'], ['녹지 면적 비율', `${f0(pct(green, 4 * E * E), 1)}%`], ['표고', T ? `${f0(T.g.lo)}~${f0(T.g.hi)}m` : '-']],
      notes: bl.length - known.length ? [`높이 정보가 없는 건물 ${f0(bl.length - known.length)}동은 별도 표시(임의 높이 부여 안 함).`] : [], src: ['bld', 'osm', 'dem'], missing: miss,
    };
  }

  /* ── 3. 건물 · 빈터 ── */
  function figure(ctx, o) {
    const E = o.E, L = [];
    const bl = bldsIn(ctx, E);
    if (!bl.length) return none(['건물 윤곽(브이월드 또는 OpenStreetMap)']);
    L.push({ id: 'built', ko: '건축 영역', feats: bl.map((b) => ({ t: 'area', ring: b.ring, role: 'fig.bld' })) });
    const open = [];
    if (ctx.osm) {
      for (const g of ctx.osm.green) if (g.cls !== 'farm' && G.near(g.ring, E)) open.push({ t: 'area', ring: g.ring, role: g.cls === 'park' || g.cls === 'sport' ? 'fig.open' : 'fig.green' });
      for (const s of ctx.osm.squares) if (G.near(s.ring, E)) open.push({ t: 'area', ring: s.ring, role: 'fig.open' });
    }
    L.unshift({ id: 'open', ko: '공공 오픈스페이스·녹지', feats: open });
    L.push(...siteLayer(ctx));
    // 비율(범위 사각형 안 — 잘라서 면적)
    const A = 4 * E * E;
    const sum = (arr) => arr.reduce((s, f) => { const c = G.clipPoly(f.ring, E); return s + (c ? Math.abs(G.area(c)) : 0); }, 0);
    const built = sum(bl), op = sum(open.filter((f) => f.role === 'fig.open')), gr = sum(open.filter((f) => f.role === 'fig.green'));
    return {
      status: ctx.osm ? 'ok' : 'partial', basis: 'data', base: 'fg', layers: L,
      legend: [{ role: 'fig.bld', ko: '건축 영역' }, { role: 'fig.open', ko: '공원·광장(공공 오픈스페이스)' }, { role: 'fig.green', ko: '녹지·공지' }, { role: 'site', ko: '대상지' }],
      facts: [['건축 영역(건폐) 비율', `${f0(pct(built, A), 1)}%`], ['비건축 영역', `${f0(100 - pct(built, A), 1)}%`], ['공공 오픈스페이스', `${f0(pct(op, A), 1)}%`], ['녹지·공지', `${f0(pct(gr, A), 1)}%`]],
      notes: ['비율은 분석 범위(정사각형) 안 면적 기준.'], src: ['bld', 'osm'], missing: ctx.osm ? [] : ['공원·녹지(OpenStreetMap)'],
    };
  }

  /* ── 4. 건물 용도 ── */
  function buildingUse(ctx, o) {
    const E = o.E, bl = bldsIn(ctx, E);
    if (!bl.length) return none(['건물 윤곽·용도(브이월드 건물 권장)']);
    const known = bl.filter((b) => b.use);
    if (!known.length) return { ...none(['건물 용도 속성(브이월드 건물 자료 권장)'], ['건물 윤곽은 있으나 용도 정보가 없어 용도를 추정하지 않았습니다.']), base: 'fg' };
    const A = {}; let tot = 0, unk = 0;
    for (const b of bl) { if (b.use) { A[b.use] = (A[b.use] || 0) + b.a; tot += b.a; } else unk += b.a; }
    const uses = D().USE.filter((u) => A[u.id]);
    const L = [{ id: 'use', ko: '건물 용도', feats: bl.map((b) => ({ t: 'area', ring: b.ring, role: b.use ? `use.${b.use}` : 'use.unk' })) }, ...siteLayer(ctx)];
    const unkP = pct(unk, tot + unk);
    return {
      status: unkP > 40 ? 'partial' : 'ok', basis: 'data', base: 'ghost', layers: L,
      legend: [...uses.map((u) => ({ role: `use.${u.id}`, ko: u.ko })), ...(unk ? [{ role: 'use.unk', ko: '용도 정보 없음' }] : [])],
      facts: [...uses.slice().sort((a, b) => A[b.id] - A[a.id]).slice(0, 5).map((u) => [u.ko, `${f0(pct(A[u.id], tot + unk), 1)}%`]), ['용도 정보 없음', `${f0(unkP, 1)}%`]],
      notes: [`비율은 건물 바닥면적(윤곽) 기준. 자료: ${ctx.bsrc === 'vw' ? '브이월드 건물 용도 코드' : 'OpenStreetMap building 태그'}.`, ...(unkP > 40 ? ['용도 정보가 없는 건물이 많아 결과를 확정하지 않습니다.'] : [])],
      src: ['bld'], missing: unkP > 40 ? ['건물 용도 속성 보완(브이월드 인증키로 건물 다시 받기)'] : [],
    };
  }

  /* ── 5. 도로 · 연결 ── */
  function roads(ctx, o) {
    const E = o.E;
    if (!ctx.osm) return none(['도로망(OpenStreetMap)']);
    const R = ctx.osm.roads.filter((r) => G.near(r.pts, E, 50));
    const cls = (r) => (r.r <= 3 ? 'road.r1' : r.r <= 5 ? 'road.r2' : r.r <= 8 ? 'road.r3' : 'road.ped');
    const L = [];
    L.push({ id: 'roads', ko: '도로 위계', feats: R.slice().sort((a, b) => b.r - a.r).map((r) => ({ t: 'line', pts: r.pts, w: r.w, role: cls(r), tunnel: r.tunnel })) });
    L.push({ id: 'foot', ko: '보행로', feats: ctx.osm.foot.filter((f) => G.near(f.pts, E, 20)).map((f) => ({ t: 'line', pts: f.pts, role: 'road.foot' })) });
    // 교차로: 차로 도로(국지도로 이상) 세 갈래 이상 모이는 점
    const cnt = new Map(), key = (q) => `${Math.round(q[0])},${Math.round(q[1])}`;
    for (const r of R) { if (r.r > 7 || r.tunnel) continue; r.pts.forEach((q, i) => { const k = key(q); const e = cnt.get(k) || { q, n: 0, r: 9 }; e.n += i === 0 || i === r.pts.length - 1 ? 1 : 2; e.r = Math.min(e.r, r.r); cnt.set(k, e); }); }
    const X = [...cnt.values()].filter((e) => e.n >= 3 && inBox(e.q, E));
    L.push({ id: 'junction', ko: '교차로', feats: X.map((e) => ({ t: 'pt', p: e.q, role: e.r <= 4 ? 'road.x1' : 'road.x2' })) });
    const st = ctx.osm.stations.filter((s) => inBox(s.p, E)), bs = ctx.osm.stops.filter((s) => inBox(s.p, E));
    L.push({ id: 'transit', ko: '대중교통', feats: [...bs.map((s) => ({ t: 'pt', p: s.p, role: 'tr.bus' })), ...st.flatMap((s, i) => [{ t: 'pt', p: s.p, role: 'tr.st' }, { t: 'label', p: s.p, text: s.name + (/역$/.test(s.name) ? '' : '역'), tid: `rd.st.${i}`, role: 'lbl.st', lead: true }])] });
    const F = frontage(ctx), acc = access(ctx);
    L.push({ id: 'entry', ko: '주요 진입 동선', feats: acc.feats });
    // 도로 이름(주간선·보조간선)
    const named = new Map();
    for (const r of R) if (r.name && r.r <= 5 && !r.tunnel) { const c = G.clipLine(r.pts, E * 0.92); const L0 = c.reduce((s, x) => s + G.len(x), 0); if (L0 > (named.get(r.name) || { L: 0 }).L) named.set(r.name, { L: L0, seg: c.sort((a, b) => G.len(b) - G.len(a))[0] }); }
    L.push({ id: 'names', ko: '도로명', feats: [...named.entries()].slice(0, 8).map(([nm, v], i) => ({ t: 'label', path: v.seg, text: nm, tid: `rd.name.${i}`, role: 'lbl.road' })) });
    L.push(...siteLayer(ctx));
    const len = (f) => R.filter(f).reduce((s, r) => s + G.clipLine(r.pts, E).reduce((a, x) => a + G.len(x), 0), 0);
    return {
      status: 'ok', basis: 'data', base: 'ghost', layers: L,
      legend: [{ role: 'road.r1', ko: '주간선(간선 이상)' }, { role: 'road.r2', ko: '보조간선·집산' }, { role: 'road.r3', ko: '국지·이면도로' }, { role: 'road.foot', ko: '보행로·계단' }, { role: 'road.x1', ko: '주요 교차로' }, { role: 'tr.st', ko: '역' }, { role: 'tr.bus', ko: '버스 정류장' }, { role: 'acc.veh', ko: '차량 진입(제안)' }, { role: 'acc.ped', ko: '보행 진입(제안)' }],
      facts: [['접도', F.length ? F.map((r) => `${r.side}측 ${r.name || D().HW[r.hw].ko}(약 ${f0(r.w)}m)`).join(', ') : '접한 도로 없음(자료 기준)'], ['범위 안 도로 연장', `${f0(len(() => true) / 1000, 1)}km (간선 ${f0(len((r) => r.r <= 4) / 1000, 1)}km)`], ['교차로', `${X.length}곳 · 밀도 ${f0(X.length / (4 * E * E / 1e6), 0)}/㎢`], ['정류장·역', `${bs.length}곳 · ${st.length}곳`]],
      notes: ['도로 폭은 OSM 폭·차로 수, 없으면 위계별 기본값. 진입 동선은 위계·접도 조건에 따른 제안(설계 판단 필요).'], src: ['osm'], missing: [],
    };
  }
  /* 진입 제안: 차량 = 접도 도로 중 위계가 낮고 폭 4m 이상, 보행 = 가까운 역(없으면 정류장)에서 오는 보행 경로 */
  function access(ctx) {
    return ctx.memo('access', () => {
      const F = frontage(ctx), feats = [], info = {};
      const veh = F.filter((r) => r.w >= 4 && r.r >= 4 && r.r <= 8).sort((a, b) => b.r - a.r || b.w - a.w)[0] || F.filter((r) => r.r <= 8).sort((a, b) => b.r - a.r)[0];
      if (veh && veh.rp && veh.sp) { feats.push({ t: 'arrow', pts: [ext(veh.sp, veh.rp, 28), veh.sp], role: 'acc.veh' }); info.veh = veh; }
      const W = walkNet(ctx);
      const tgt = ctx.osm ? [...ctx.osm.stations.map((s) => ({ ...s, k: 'st' })), ...ctx.osm.stops.map((s) => ({ ...s, k: 'bus' }))].map((s) => ({ ...s, d: G.dist(s.p, [0, 0]) })).sort((a, b) => (a.k === b.k ? a.d - b.d : a.k === 'st' ? (a.d < 900 ? -1 : 1) : (b.d < 900 ? 1 : -1)))[0] : null;
      if (tgt && W) {
        const path = W.path(tgt.p);
        if (path && path.length > 1) {
          info.ped = { target: tgt, dist: W.at(tgt.p), path };
          feats.push({ t: 'line', pts: G.chaikin(path, 1), role: 'acc.pedpath' });
          const end = path[path.length - 1], prev = path[Math.max(0, path.length - 4)];
          feats.push({ t: 'arrow', pts: [prev, end], role: 'acc.ped' });
        }
      }
      return { feats, info };
    });
  }
  const ext = (from, to, L) => { const d = G.dist(from, to) || 1; return [from[0] + (to[0] - from[0]) / d * L, from[1] + (to[1] - from[1]) / d * L]; };

  /* ── 6. 교통 전략 ── */
  function transport(ctx, o) {
    const E = o.E;
    if (!ctx.osm) return none(['도로·대중교통(OpenStreetMap)']);
    const L = [];
    const net = ctx.osm.roads.filter((r) => r.r <= 5 && G.near(r.pts, E, 50));
    L.push({ id: 'network', ko: '주요 이동 네트워크', feats: net.map((r) => ({ t: 'line', pts: r.pts, role: r.r <= 3 ? 'ts.major' : 'ts.minor', tunnel: r.tunnel })) });
    L.push({ id: 'rail', ko: '철도', feats: ctx.osm.rail.filter((r) => G.near(r.pts, E, 50)).map((r) => ({ t: 'line', pts: r.pts, role: r.tunnel ? 'ts.railu' : 'ts.rail' })) });
    const W = walkNet(ctx);
    const st = ctx.osm.stations.map((s) => ({ ...s, wd: W ? W.at(s.p) : null, d: G.dist(s.p, [0, 0]) })).filter((s) => inBox(s.p, E)).sort((a, b) => a.d - b.d);
    L.push({ id: 'nodes', ko: '교통 결절점', feats: [
      ...st.flatMap((s, i) => [{ t: 'circle', p: s.p, r: Math.min(250, E * 0.3), role: 'ts.tod' }, { t: 'pt', p: s.p, role: 'tr.st' }, { t: 'label', p: s.p, text: `${s.name}${/역$/.test(s.name) ? '' : '역'}${s.wd && isFinite(s.wd) ? ` · 도보 ${Math.max(1, Math.round(s.wd / WALK))}분` : ''}`, tid: `ts.st.${i}`, role: 'lbl.st', lead: true }]),
      ...ctx.osm.stops.filter((s) => inBox(s.p, E)).map((s) => ({ t: 'pt', p: s.p, role: 'tr.bus' })),
    ] });
    const acc = access(ctx);
    L.push({ id: 'access', ko: '차량·보행·대중교통 접근', feats: acc.feats });
    L.push(...siteLayer(ctx));
    const near = st[0], bus300 = ctx.osm.stops.filter((s) => (W ? W.at(s.p) : G.dist(s.p, [0, 0])) <= 300).length;
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [{ role: 'ts.major', ko: '간선 이동축' }, { role: 'ts.minor', ko: '보조 이동축' }, { role: 'ts.rail', ko: '철도(지상)' }, { role: 'ts.railu', ko: '철도(지하)' }, { role: 'ts.tod', ko: '역 250m 권역' }, { role: 'acc.pedpath', ko: '역→대지 보행 경로(최단)' }, { role: 'acc.veh', ko: '차량 진입(제안)' }],
      facts: [['가까운 역', near ? `${near.name} · 보행 ${f0(near.wd)}m(${Math.max(1, Math.round(near.wd / WALK))}분)` : '범위 안 없음'], ['보행 300m 안 정류장', `${bus300}곳`], ['차량 진입 후보', acc.info.veh ? `${acc.info.veh.side}측 ${acc.info.veh.name || D().HW[acc.info.veh.hw].ko}` : '접도 도로 없음'], ['보행 주진입', acc.info.ped ? `${G.dir8(G.bearing([0, 0], acc.info.ped.path[acc.info.ped.path.length - 1]))}측(${acc.info.ped.target.name} 방향)` : '-']],
      notes: ['보행 거리는 OSM 도로·보행로 네트워크 최단 거리(횡단보도·신호 대기 미반영).'], src: ['osm'], missing: [],
    };
  }

  /* ── 7. 도보권 ── */
  function walking(ctx, o) {
    const E = o.E, W = walkNet(ctx);
    if (!W) return none(['보행 네트워크(OpenStreetMap 도로·보행로)']);
    const B = [5, 10, 15].map((m) => m * WALK);
    const feats = [[], [], []], areas = [[], [], []];
    const { P, adj } = W.g, done = new Set();
    P.forEach((a, i) => {
      for (const [j] of adj[i]) {
        const k = i < j ? `${i}-${j}` : `${j}-${i}`; if (done.has(k)) continue; done.add(k);
        const b = P[j], da = W.D[i], db = W.D[j];
        if (!isFinite(da) && !isFinite(db)) continue;
        if (!G.near([a, b], E, 30)) continue;
        // 구간을 경계값에서 잘라 각 띠에 넣는다
        const cuts = [0, 1]; for (const t of B) { const u = (t - da) / (db - da); if (u > 0 && u < 1) cuts.push(u); }
        cuts.sort((x, y) => x - y);
        for (let c = 0; c < cuts.length - 1; c++) {
          const u = (cuts[c] + cuts[c + 1]) / 2, dm = da + (db - da) * u;
          const band = B.findIndex((t) => dm <= t); if (band < 0) continue;
          const p0 = [a[0] + (b[0] - a[0]) * cuts[c], a[1] + (b[1] - a[1]) * cuts[c]], p1 = [a[0] + (b[0] - a[0]) * cuts[c + 1], a[1] + (b[1] - a[1]) * cuts[c + 1]];
          feats[band].push([p0, p1]);
        }
      }
    });
    // 이어진 짧은 구간 합치기(그리기 요소 줄이기)
    const merge = (segs) => { const out = []; for (const s of segs) { const last = out[out.length - 1]; if (last && G.dist(last[last.length - 1], s[0]) < 0.01) last.push(s[1]); else out.push([s[0], s[1]]); } return out; };
    const L = [];
    L.push({ id: 'area', ko: '보행권 영역', feats: [2, 1, 0].flatMap((k) => merge(feats.slice(0, k + 1).flat()).map((pts) => ({ t: 'line', pts, w: 70, role: `walk.a${k}` }))) });
    L.push({ id: 'net', ko: '보행 네트워크(도달 시간)', feats: [0, 1, 2].flatMap((k) => merge(feats[k]).map((pts) => ({ t: 'line', pts, role: `walk.n${k}` }))) });
    L.push({ id: 'ref', ko: '직선 거리 참고원', feats: B.filter((r) => r <= E * 1.42).flatMap((r, i) => [{ t: 'circle', p: [0, 0], r, role: 'walk.ring' }, { t: 'label', p: [0, r], text: `${[5, 10, 15][i]}분`, tid: `walk.ring.${i}`, role: 'lbl.walk' }]) });
    // 주요 시설까지 보행 시간
    const cat = { food: '음식·카페', shop: '판매·상점', edu: '교육', med: '의료', svc: '공공·생활 서비스', cul: '문화', etc: '기타' };
    const pois = (ctx.osm.pois || []).map((x) => ({ ...x, wd: W.at(x.p) })).filter((x) => isFinite(x.wd));
    const cnt = (lim, c) => pois.filter((x) => x.wd <= lim && (!c || x.cat === c)).length;
    const keyF = [];
    for (const s of ctx.osm.stations) { const wd = W.at(s.p); if (isFinite(wd) && inBox(s.p, E)) keyF.push({ p: s.p, text: `${s.name}${/역$/.test(s.name) ? '' : '역'} ${Math.max(1, Math.round(wd / WALK))}분`, role: 'tr.st' }); }
    for (const k of ['edu', 'med']) { const x = pois.filter((q) => q.cat === k && q.name && inBox(q.p, E)).sort((a, b) => a.wd - b.wd)[0]; if (x) keyF.push({ p: x.p, text: `${x.name} ${Math.max(1, Math.round(x.wd / WALK))}분`, role: 'walk.poi' }); }
    const pk = (ctx.osm.green || []).filter((g) => g.cls === 'park' && g.name).map((g) => { const c = G.centroid(g.ring); return { p: c, name: g.name, wd: W.at(c) }; }).filter((g) => isFinite(g.wd) && inBox(g.p, E)).sort((a, b) => a.wd - b.wd)[0];
    if (pk) keyF.push({ p: pk.p, text: `${pk.name} ${Math.max(1, Math.round(pk.wd / WALK))}분`, role: 'walk.poi' });
    L.push({ id: 'poi', ko: '주요 시설 보행 시간', feats: keyF.flatMap((x, i) => [{ t: 'pt', p: x.p, role: x.role }, { t: 'label', p: x.p, text: x.text, tid: `walk.poi.${i}`, role: 'lbl.poi', lead: true }]) });
    L.push(...siteLayer(ctx));
    const out15 = B[2] > E;
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [{ role: 'walk.a0', ko: '5분 보행권(400m)' }, { role: 'walk.a1', ko: '10분 보행권(800m)' }, { role: 'walk.a2', ko: '15분 보행권(1,200m)' }, { role: 'walk.ring', ko: '직선 거리 참고원' }],
      facts: [['5분 안 생활 시설', `${cnt(B[0])}곳`], ['10분 안 생활 시설', `${cnt(B[1])}곳 (음식·카페 ${cnt(B[1], 'food')} · 의료 ${cnt(B[1], 'med')} · 교육 ${cnt(B[1], 'edu')})`], ['15분 안 생활 시설', `${cnt(B[2])}곳`], ['가까운 역', keyF.find((x) => x.role === 'tr.st') ? keyF.find((x) => x.role === 'tr.st').text : '범위 안 없음']],
      notes: ['보행 속도 80m/분(4.8km/h), OSM 도로·보행로 네트워크 최단 거리. 횡단 대기·경사는 반영하지 않음.', ...(out15 ? [`15분 보행권(1,200m)은 분석 범위(사방 ${f0(E)}m)를 넘는 부분이 잘려 보입니다.`] : [])],
      src: ['osm'], missing: [],
    };
  }

  /* ── 8. 지형 ── */
  function topography(ctx, o) {
    const E = o.E, T = terrain(ctx, E);
    if (!T) return none(['수치 표고(공개 표고 받기 또는 3D 모형 지형)']);
    const g = T.g, ci = o.ci || autoCI(g), idx = ci * 5;
    const C = contourSet(ctx, E, ci);
    const L = [];
    // 음영(북서 조명) 3단계
    const { n, Z, step } = g, shade = new Float32Array(n * n);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const zx = (Z[j * n + i + 1] - Z[j * n + i - 1]) / (2 * step), zy = (Z[(j + 1) * n + i] - Z[(j - 1) * n + i]) / (2 * step);
      const nx = -zx, ny = -zy, nz = 1, l = Math.hypot(nx, ny, nz), lx = -0.5, ly = 0.5, lz = 0.7071;
      shade[j * n + i] = (nx * lx + ny * ly + nz * lz) / l;
    }
    L.push({ id: 'shade', ko: '지형 음영', feats: [[0.62, 'topo.s3'], [0.72, 'topo.s2'], [0.8, 'topo.s1']].map(([t, role]) => ({ t: 'cells', runs: G.cellRuns(g, (k) => shade[k] && shade[k] < t), role })) });
    L.push({ id: 'contour', ko: `등고선(${ci}m 간격)`, feats: C.map((c) => ({ t: 'line', pts: c.pts, role: Math.abs(c.z / idx - Math.round(c.z / idx)) < 1e-6 ? 'topo.idx' : 'topo.c' })) });
    // 계곡(흐름 누적) · 능선(뒤집은 지형의 흐름 누적)
    const thr = Math.max(25, (n * n) / 120);
    const val = G.streams(g, T.h, thr);
    const inv = { ...g, Z: g.Z.map((z) => -z) };
    const ridges = G.streams(inv, G.hydro(inv), thr);
    L.push({ id: 'ridge', ko: '능선·계곡', feats: [...ridges.map((s) => ({ t: 'line', pts: s.pts, role: 'topo.ridge' })), ...val.map((s) => ({ t: 'line', pts: s.pts, role: 'topo.valley' }))] });
    // 표고 숫자: 계곡선(주곡선)에 붙이기
    const lab = [];
    for (const c of C) {
      if (Math.abs(c.z / idx - Math.round(c.z / idx)) > 1e-6 || c.pts.length < 6) continue;
      const m = c.pts[Math.floor(c.pts.length / 2)];
      if (!inBox(m, E * 0.9) || lab.some((q) => G.dist(q.p, m) < E * 0.18)) continue;
      lab.push({ t: 'label', p: m, text: `${f0(c.z)}`, tid: `topo.z.${lab.length}`, role: 'lbl.contour', along: c.pts });
    }
    // 최고·최저·대지 표고
    let hi = 0, lo = 0; for (let k = 0; k < n * n; k++) { if (Z[k] > Z[hi]) hi = k; if (Z[k] < Z[lo]) lo = k; }
    const xy = (k) => g.xy(k % n, Math.floor(k / n)), zs = g.at(0, 0);
    lab.push({ t: 'pt', p: xy(hi), role: 'topo.spot' }, { t: 'label', p: xy(hi), text: `▲ ${f0(Z[hi], 1)}m`, tid: 'topo.hi', role: 'lbl.spot' });
    lab.push({ t: 'pt', p: xy(lo), role: 'topo.spot' }, { t: 'label', p: xy(lo), text: `▼ ${f0(Z[lo], 1)}m`, tid: 'topo.lo', role: 'lbl.spot' });
    L.push({ id: 'labels', ko: '표고 표기', feats: lab });
    L.push(...siteLayer(ctx));
    const r300 = []; for (let k = 0; k < n * n; k++) if (G.dist(xy(k), [0, 0]) < 300) r300.push(Z[k]);
    return {
      status: 'ok', basis: 'data', base: 'topo', layers: L,
      legend: [{ role: 'topo.idx', ko: `계곡선(${idx}m)` }, { role: 'topo.c', ko: `주곡선(${ci}m)` }, { role: 'topo.ridge', ko: '능선' }, { role: 'topo.valley', ko: '계곡' }, { role: 'topo.s3', ko: '음영(북서 조명)' }],
      facts: [['대지 표고', `약 ${f0(zs, 1)}m`], ['범위 안 표고', `${f0(g.lo, 0)}~${f0(g.hi, 0)}m (차 ${f0(g.hi - g.lo)}m)`], ['반경 300m 기복', `${f0(Math.max(...r300) - Math.min(...r300))}m`], ['자료 해상도', `원자료 약 ${f0(g.srcSpacing)}m 간격 → ${f0(step)}m 격자 보간·평활`]],
      notes: ['공개 표고(SRTM 기반)는 개략 지형입니다. 설계 단계에서는 수치지형도(1:5,000) 또는 측량으로 확인하세요.'], src: ['dem'], missing: [],
    };
  }

  /* ── 9. 경사 ── */
  function slope(ctx, o) {
    const E = o.E, T = terrain(ctx, E);
    if (!T) return none(['수치 표고']);
    const g = T.g, S = T.sa.S, A = T.sa.A, n = g.n;
    const CL = [[5, 10, 'slope.c2'], [10, 15, 'slope.c3'], [15, 25, 'slope.c4'], [25, 999, 'slope.c5']];
    const L = [];
    L.push({ id: 'class', ko: '경사도', feats: CL.map(([a, b, role]) => ({ t: 'cells', runs: G.cellRuns(g, (k) => S[k] >= a && S[k] < b), role })) });
    L.push({ id: 'contour', ko: '등고선', feats: contourSet(ctx, E, o.ci || autoCI(g)).map((c) => ({ t: 'line', pts: c.pts, role: 'slope.ct' })) });
    // 경사 방향 화살표(성긴 격자)
    const ar = [], every = Math.max(2, Math.round(n / 16));
    for (let j = every / 2; j < n; j += every) for (let i = every / 2; i < n; i += every) {
      const k = Math.floor(j) * n + Math.floor(i); if (S[k] < 3) continue;
      const p = g.xy(Math.floor(i), Math.floor(j)), a = A[k] * Math.PI / 180, l = g.step * every * 0.38;
      ar.push({ t: 'arrow', pts: [[p[0] - Math.sin(a) * l, p[1] - Math.cos(a) * l], [p[0] + Math.sin(a) * l, p[1] + Math.cos(a) * l]], role: 'slope.dir' });
    }
    L.push({ id: 'aspect', ko: '경사 방향(내리막)', feats: ar });
    // 건축 가능(경사 15% 미만) 경계선
    const okLine = ctx.memo(`ok15|${E}`, () => { const gg = { ...g, Z: Float64Array.from(S, (s) => 15 - s) }; let lo = Infinity, hi = -Infinity; for (const z of gg.Z) { lo = Math.min(lo, z); hi = Math.max(hi, z); } gg.lo = lo; gg.hi = hi; return lo < 0 && hi > 0 ? G.contours({ ...gg, lo: -0.001, hi: 0.001 }, 1, { smooth: 2 }).filter((c) => Math.abs(c.z) < 0.5) : []; });
    L.push({ id: 'build', ko: '건축 가능 경계(15%)', feats: okLine.map((c) => ({ t: 'line', pts: c.pts, role: 'slope.lim' })) });
    L.push(...siteLayer(ctx));
    // 대지 안 통계
    let ss = 0, sn = 0, ax = 0, ay = 0;
    if (ctx.site) for (let k = 0; k < n * n; k++) { const q = g.xy(k % n, Math.floor(k / n)); if (G.inside(q, ctx.site.ring) || G.dist(q, [0, 0]) < g.step) { ss += S[k]; sn++; ax += Math.sin(A[k] * Math.PI / 180); ay += Math.cos(A[k] * Math.PI / 180); } }
    const share = (a, b) => { let c = 0; for (let k = 0; k < n * n; k++) if (S[k] >= a && S[k] < b) c++; return pct(c, n * n); };
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [{ role: 'slope.c1', ko: '5% 미만(평탄)' }, { role: 'slope.c2', ko: '5~10%' }, { role: 'slope.c3', ko: '10~15%' }, { role: 'slope.c4', ko: '15~25%' }, { role: 'slope.c5', ko: '25% 이상(급경사)' }, { role: 'slope.lim', ko: '경사 15% 경계(건축 가능 참고)' }, { role: 'slope.dir', ko: '내리막 방향' }],
      facts: [['대지 평균 경사', sn ? `${f0(ss / sn, 1)}%` : '-'], ['대지 경사 방향', sn ? `${G.dir8(((Math.atan2(ax, ay) * 180 / Math.PI) + 360) % 360)}쪽으로 낮아짐` : '-'], ['범위 안 15% 미만', `${f0(share(0, 15), 0)}%`], ['범위 안 25% 이상', `${f0(share(25, 999), 0)}%`]],
      notes: ['경사는 평활한 공개 표고에서 계산(국지적인 옹벽·절토는 나타나지 않음). 15%는 개발행위 검토용 참고 기준이며 지자체 조례 기준을 확인하세요.'], src: ['dem'], missing: [],
    };
  }

  /* ── 10. 수계 ── */
  function hydrology(ctx, o) {
    const E = o.E, T = terrain(ctx, E), L = [];
    if (!ctx.osm && !T) return none(['하천·수면(OpenStreetMap)', '수치 표고']);
    if (ctx.osm) {
      L.push({ id: 'water', ko: '하천·호수·저수지', feats: [
        ...ctx.osm.waterA.filter((w) => G.near(w.ring, E)).map((w) => ({ t: 'area', ring: w.ring, role: 'hyd.body' })),
        ...ctx.osm.waterL.filter((w) => G.near(w.pts, E, 20)).map((w) => ({ t: 'line', pts: w.pts, w: w.w, role: w.tunnel ? 'hyd.culvert' : 'hyd.river' })),
      ] });
      const nm = new Map(); for (const w of [...ctx.osm.waterL, ...ctx.osm.waterA]) if (w.name && !nm.has(w.name)) { const pts = w.pts || w.ring; const c = (w.pts ? G.clipLine(pts, E * 0.9)[0] : null); if (c || (w.ring && G.near(w.ring, E * 0.9))) nm.set(w.name, c ? { path: c } : { p: G.centroid(w.ring) }); }
      L.push({ id: 'names', ko: '수계 이름', feats: [...nm.entries()].slice(0, 6).map(([k, v], i) => ({ t: 'label', ...v, text: k, tid: `hyd.name.${i}`, role: 'lbl.water' })) });
    }
    let low = [], drain = null;
    if (T) {
      const g = T.g, n = g.n, thr = Math.max(20, (n * n) / 160);
      const st = G.streams(g, T.h, thr);
      const maxA = Math.max(...st.map((s) => s.acc), 1);
      L.push({ id: 'drain', ko: '배수 네트워크(지형 산출)', feats: st.map((s) => ({ t: 'line', pts: s.pts, role: s.acc > maxA * 0.25 ? 'hyd.flow1' : 'hyd.flow2', w: 1 })) });
      L.push({ id: 'flowdir', ko: '배수 방향', feats: st.filter((s) => s.pts.length > 8).map((s) => { const m = Math.floor(s.pts.length * 0.6); return { t: 'arrow', pts: [s.pts[m - 2], s.pts[m]], role: 'hyd.dir' }; }) });
      // 저지대: 주변 120m보다 2.5m 이상 낮고 평탄(경사 5% 미만)하거나, 함몰(메움 깊이 0.5m 이상)
      const tp = T.tpi, S = T.sa.S;
      low = G.cellRuns(g, (k) => (tp[k] < -2.5 && S[k] < 5) || T.h.depth[k] > 0.5);
      L.push({ id: 'low', ko: '저지대(지형 추정)', feats: [{ t: 'cells', runs: low, role: 'hyd.low' }] });
      const k0 = Math.round(n / 2) * n + Math.round(n / 2);
      drain = T.sa.A[k0];
      L.push({ id: 'sitedrain', ko: '대지 배수 방향', feats: [{ t: 'arrow', pts: [[0, 0], [Math.sin(drain * Math.PI / 180) * E * 0.16, Math.cos(drain * Math.PI / 180) * E * 0.16]], role: 'hyd.site' }] });
    }
    L.push(...siteLayer(ctx));
    const water = ctx.osm ? ctx.osm.waterL.concat(ctx.osm.waterA.map((w) => ({ ...w, pts: w.ring }))).map((w) => ({ ...w, d: G.lineDist([0, 0], w.pts) })).sort((a, b) => a.d - b.d)[0] : null;
    const miss = [...(T ? [] : ['수치 표고(배수·저지대 산출)']), ...(ctx.osm ? [] : ['하천·수면(OpenStreetMap)'])];
    return {
      status: miss.length ? 'partial' : 'ok', basis: T ? 'derived' : 'data', base: 'ghost', layers: L,
      legend: [{ role: 'hyd.body', ko: '수면(하천·호수·저수지)' }, { role: 'hyd.river', ko: '하천·수로' }, { role: 'hyd.culvert', ko: '복개·지하 수로' }, { role: 'hyd.flow1', ko: '주 배수 경로(지형 산출)' }, { role: 'hyd.flow2', ko: '보조 배수 경로' }, { role: 'hyd.low', ko: '저지대(지형 추정)' }],
      facts: [['가까운 수계', water ? `${water.name || water.kind || '수계'} ${f0(water.d)}m` : '범위 안 없음'], ['대지 배수 방향', drain != null ? `${G.dir8(drain)}쪽` : '-'], ['저지대(추정) 비율', T ? `${f0(pct(low.reduce((s, r) => s + r[2] * r[3], 0), 4 * E * E), 1)}%` : '-'], ['침수 위험', '공식 자료 미연결 — 확정하지 않음']],
      notes: ['배수 경로·저지대는 공개 표고로 계산한 지형 추정입니다(우수관로 미반영). 침수 위험은 생활안전지도 침수흔적도·도시침수 위험지도로 확인하세요.'],
      src: ['osm', 'dem'], missing: miss.concat(['공식 침수 위험 자료']),
    };
  }

  /* ── 11. 조경 · 녹지 ── */
  function landscape(ctx, o) {
    const E = o.E;
    if (!ctx.osm) return none(['녹지·공원(OpenStreetMap)']);
    const L = [];
    const gr = ctx.osm.green.filter((g) => G.near(g.ring, E));
    L.push({ id: 'green', ko: '녹지·공원', feats: gr.map((g) => ({ t: 'area', ring: g.ring, role: `land.${g.cls}` })) });
    L.push({ id: 'trees', ko: '수목(기록된 것)', feats: [...ctx.osm.trees.filter((q) => inBox(q, E)).map((q) => ({ t: 'pt', p: q, role: 'land.tree' })), ...ctx.osm.treeRows.filter((r) => G.near(r, E)).map((r) => ({ t: 'line', pts: r, role: 'land.row' }))] });
    // 생태 연결: 큰 녹지(2,000㎡ 이상) 사이 200m 안 가장 가까운 두 점
    const big = gr.filter((g) => Math.abs(G.area(g.ring)) > 2000 && g.cls !== 'farm');
    const links = [];
    for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) {
      let best = [Infinity];
      const A = G.simplify(big[i].ring, 5), B2 = G.simplify(big[j].ring, 5);
      for (const a of A) for (const b of B2) { const d = G.dist(a, b); if (d < best[0]) best = [d, a, b]; }
      if (best[0] > 15 && best[0] < 200) links.push({ t: 'line', pts: [best[1], best[2]], role: 'land.link' });
    }
    // 대지 → 가장 가까운 큰 녹지
    let toSite = null;
    for (const g of big) { for (const q of G.simplify(g.ring, 5)) { const d = G.dist(q, [0, 0]); if (!toSite || d < toSite.d) toSite = { d, q, g }; } }
    if (toSite && toSite.d < E) links.push({ t: 'arrow', pts: [[0, 0], toSite.q], role: 'land.siteLink' });
    L.push({ id: 'links', ko: '녹지 연결축', feats: links });
    const nm = gr.filter((g) => g.name && Math.abs(G.area(g.ring)) > 3000).slice(0, 6);
    L.push({ id: 'names', ko: '녹지 이름', feats: nm.map((g, i) => ({ t: 'label', p: G.centroid(G.clipPoly(g.ring, E * 0.9) || g.ring), text: g.name, tid: `land.name.${i}`, role: 'lbl.green' })) });
    L.push(...siteLayer(ctx));
    const sum = (f) => gr.filter(f).reduce((s, g) => { const c = G.clipPoly(g.ring, E); return s + (c ? Math.abs(G.area(c)) : 0); }, 0);
    const park = gr.filter((g) => g.cls === 'park').map((g) => ({ g, d: G.ringDist([0, 0], g.ring) })).sort((a, b) => a.d - b.d)[0];
    return {
      status: 'ok', basis: 'data', base: 'ghost', layers: L,
      legend: [{ role: 'land.park', ko: '공원' }, { role: 'land.forest', ko: '숲·산림' }, { role: 'land.grass', ko: '초지·잔디' }, { role: 'land.sport', ko: '운동장' }, { role: 'land.farm', ko: '농지' }, { role: 'land.tree', ko: '수목(OSM 기록)' }, { role: 'land.link', ko: '녹지 연결 가능 축(200m 안)' }],
      facts: [['녹지 비율', `${f0(pct(sum(() => true), 4 * E * E), 1)}% (범위 안)`], ['공원', `${f0(pct(sum((g) => g.cls === 'park'), 4 * E * E), 1)}%`], ['가까운 공원', park ? `${park.g.name || '공원'} ${f0(park.d)}m` : '범위 안 없음'], ['기록된 수목', `${ctx.osm.trees.filter((q) => inBox(q, E)).length}그루(일부만 기록됨)`]],
      notes: ['녹지는 OSM 공원·토지이용·자연 태그 기준. 수목은 개별 기록된 것만 표시(실제 수목 분포보다 적음). 연결축은 거리 기준 제안.'], src: ['osm'], missing: [],
    };
  }

  /* ── 12. 태양 궤적 ── */
  function sun(ctx, o) {
    const E = o.E, [lon, lat] = ctx.ll, L = [];
    const Y = new Date().getFullYear(), Rm = E * 0.62;
    const pos = (dt, h) => AP.M3.sun(dt, h, lat, lon);
    const toXY = (s) => { const r = Rm * (90 - s.altitude) / 90, a = s.azimuth * Math.PI / 180; return [Math.sin(a) * r, Math.cos(a) * r]; };
    const days = [[`${Y}-06-21`, '하지', 'sun.summer'], [`${Y}-03-20`, '춘추분', 'sun.equinox'], [`${Y}-12-22`, '동지', 'sun.winter']];
    // 고도 원·방위 눈금
    const grid = [30, 60].map((a) => ({ t: 'circle', p: [0, 0], r: Rm * (90 - a) / 90, role: 'sun.alt' }));
    grid.push({ t: 'circle', p: [0, 0], r: Rm, role: 'sun.horizon' });
    for (let a = 0; a < 360; a += 30) { const t = a * Math.PI / 180; grid.push({ t: 'line', pts: [[Math.sin(t) * Rm, Math.cos(t) * Rm], [Math.sin(t) * Rm * 1.05, Math.cos(t) * Rm * 1.05]], role: 'sun.tick' }); }
    grid.push(...[30, 60].map((a) => ({ t: 'label', p: [Rm * (90 - a) / 90 * 0.0, Rm * (90 - a) / 90], text: `${a}°`, tid: `sun.alt.${a}`, role: 'lbl.sunalt' })));
    L.push({ id: 'chart', ko: '태양 고도·방위', feats: grid });
    const facts = [], paths = [];
    for (const [dt, ko, role] of days) {
      const pts = [], hrs = [];
      for (let h = 4; h <= 20.01; h += 0.1) { const s = pos(dt, h); if (s.altitude > 0) pts.push(toXY(s)); }
      for (let h = 6; h <= 18; h++) { const s = pos(dt, h); if (s.altitude > 0) hrs.push({ t: 'pt', p: toXY(s), role: 'sun.hour', h }); }
      if (pts.length > 1) paths.push({ t: 'line', pts, role }, ...hrs);
      const noon = Array.from({ length: 81 }, (_, i) => pos(dt, 8 + i * 0.1)).reduce((a, b) => (b.altitude > a.altitude ? b : a));
      const rise = (() => { for (let h = 3; h < 12; h += 0.05) { const s = pos(dt, h); if (s.altitude > 0) return s; } return null; })();
      facts.push([`${ko} 남중 고도`, `${f0(noon.altitude, 1)}°${rise ? ` · 일출 방위 ${f0(rise.azimuth)}°` : ''}`]);
      if (pts.length > 1) paths.push({ t: 'label', p: pts[Math.floor(pts.length * 0.5)], text: ko, tid: `sun.${role}`, role: 'lbl.sun' });
    }
    // 시각 표기(하지 경로)
    for (const h of [9, 12, 15]) { const s = pos(days[0][0], h); if (s.altitude > 0) paths.push({ t: 'label', p: toXY(s), text: `${h}시`, tid: `sun.h${h}`, role: 'lbl.sunh' }); }
    L.push({ id: 'paths', ko: '계절별 태양 경로', feats: paths });
    // 그림자(동지 9·12·15시): 대지 주변 150m 안, 높이 정보가 있는 건물만(시각마다 합집합으로 그림)
    const RS = Math.min(150, E * 0.6), near = bldsIn(ctx, RS + 30).filter((b) => b.h && G.dist(b.c, [0, 0]) < RS);
    const sh = [];
    for (const h of [9, 12, 15]) {
      const s = pos(days[2][0], h); if (s.altitude <= 2) continue;
      const nb = h === 12 ? near : near.filter((b) => G.dist(b.c, [0, 0]) < RS * 0.5);
      const Ls = 1 / Math.tan(s.altitude * Math.PI / 180), a = (s.azimuth + 180) * Math.PI / 180;
      for (const b of nb) { const dx = Math.sin(a) * b.h * Ls, dy = Math.cos(a) * b.h * Ls; sh.push({ t: 'area', ring: G.hull([...b.ring, ...b.ring.map((q) => [q[0] + dx, q[1] + dy])]), role: `sun.sh${h}` }); }
    }
    L.unshift({ id: 'shadow', ko: '동지 그림자(9·12·15시)', feats: sh });
    L.push(...siteLayer(ctx));
    const noH = bldsIn(ctx, RS + 30).filter((b) => !b.h && G.dist(b.c, [0, 0]) < RS).length;
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [{ role: 'sun.summer', ko: '하지(6/21)' }, { role: 'sun.equinox', ko: '춘추분(3/20)' }, { role: 'sun.winter', ko: '동지(12/22)' }, { role: 'sun.alt', ko: '태양 고도 30°·60°' }, ...(sh.length ? [{ role: 'sun.sh12', ko: '동지 12시 그림자' }, { role: 'sun.sh9', ko: '동지 9·15시 그림자 윤곽' }] : [])],
      facts,
      notes: [`태양 위치는 천문 계산(NOAA 간이식)으로 정확합니다. 그림자는 대지 반경 ${RS}m 안에서 건물 높이 정보(층수×3.3m 환산)가 있는 건물만 그렸고 지형은 반영하지 않았습니다.`, ...(noH ? [`높이 정보가 없는 건물 ${noH}동은 그림자를 그리지 않았습니다.`] : [])],
      src: ['bld'], missing: near.length ? [] : ['건물 높이(그림자)'],
    };
  }

  /* ── 13. 바람 ── */
  function wind(ctx, o) {
    const E = o.E;
    if (!ctx.clim || !ctx.clim.rose) return none(['기상 자료(Open-Meteo 과거 기상)'], ['풍향·풍속 자료가 없어 바람 분석을 표시하지 않습니다.']);
    const cl = ctx.clim, W = prevailing(cl.rose.winter), Su = prevailing(cl.rose.summer), A = prevailing(cl.rose.all);
    const L = [];
    const bl = bldsIn(ctx, E);
    const O = ctx.memo(`occ|${E}`, () => occ(bl, E, 4));
    // 바람길: 계절 주풍 방향으로 평행선을 흘려 건물 사이로 열린 구간(80m 이상)만
    const paths = [];
    const flow = (deg, role, sp) => {
      const to = (deg + 180) * Math.PI / 180, dx = Math.sin(to), dy = Math.cos(to), px = -dy, py = dx;
      for (let off = -E * 1.4; off <= E * 1.4; off += sp) {
        let run = [];
        for (let s = -E * 1.45; s <= E * 1.45; s += 6) {
          const x = px * off + dx * s, y = py * off + dy * s;
          const inb = Math.abs(x) <= E && Math.abs(y) <= E;
          const blocked = !inb || O.at(x, y);
          if (!blocked) run.push([x, y]);
          if (blocked || s + 6 > E * 1.45) { if (run.length * 6 >= 80) paths.push({ t: 'arrow', pts: [run[0], run[run.length - 1]], role, long: run.length * 6 }); run = []; }
        }
      }
    };
    flow(W.deg, 'wind.w', Math.max(28, E / 14));
    flow(Su.deg, 'wind.s', Math.max(28, E / 14));
    L.push({ id: 'paths', ko: '바람길(건물 사이 열린 통로)', feats: paths.filter((p) => p.long > E * 0.35) });
    // 차폐: 겨울 주풍이 불어오는 쪽(±30°) 150m 안 건물
    const sh = bl.filter((b) => { const d = G.dist(b.c, [0, 0]); if (d > 150 || d < 3) return false; let df = Math.abs(((G.bearing([0, 0], b.c) - W.deg) + 540) % 360 - 180); return df < 30 && b.h; });
    L.push({ id: 'shield', ko: '겨울 주풍 차폐 건물', feats: sh.map((b) => ({ t: 'area', ring: b.ring, role: 'wind.shield' })) });
    L.push({ id: 'rose', ko: '바람장미(연간)', feats: [{ t: 'rose', p: [E * 0.72, -E * 0.72], r: E * 0.2, data: cl.rose.all, role: 'wind.rose' }] });
    L.push({ id: 'prev', ko: '계절 주풍', feats: [[W, 'wind.wArrow', '겨울'], [Su, 'wind.sArrow', '여름']].flatMap(([p, role, ko]) => { const t = p.deg * Math.PI / 180, r0 = E * 0.42, r1 = E * 0.16; return [{ t: 'arrow', pts: [[Math.sin(t) * r0, Math.cos(t) * r0], [Math.sin(t) * r1, Math.cos(t) * r1]], role }, { t: 'label', p: [Math.sin(t) * r0, Math.cos(t) * r0], text: `${ko} ${p.name}풍 ${f0(p.pct, 0)}%`, tid: `wind.${ko}`, role: 'lbl.wind' }]; }) });
    L.push(...siteLayer(ctx));
    return {
      status: bl.length ? 'ok' : 'partial', basis: 'data', base: 'ghost', layers: L,
      legend: [{ role: 'wind.wArrow', ko: '겨울 주풍(불어오는 방향)' }, { role: 'wind.sArrow', ko: '여름 주풍' }, { role: 'wind.w', ko: '겨울 바람길(모형)' }, { role: 'wind.s', ko: '여름 바람길(모형)' }, { role: 'wind.shield', ko: '겨울 주풍 차폐 건물' }],
      facts: [['연간 주풍', `${A.name}풍 ${f0(A.pct, 1)}%`], ['겨울 / 여름 주풍', `${W.name}풍 ${f0(W.pct, 0)}% / ${Su.name}풍 ${f0(Su.pct, 0)}%`], ['평균 풍속', `${f0(cl.mean, 1)}m/s · 무풍 ${f0(cl.calm.all, 1)}%`], ['겨울 주풍 차폐', `${sh.length}동(150m 안)`]],
      notes: [`풍향·풍속: Open-Meteo ERA5 재분석 ${cl.year}년(지상 10m, 격자 단위) — 대지 실측이 아닙니다.`, '바람길은 주풍 방향으로 건물 사이가 80m 이상 열린 통로를 그린 단순 모형입니다(유동 해석 아님).'],
      src: ['clim', 'bld'], missing: bl.length ? [] : ['건물(차폐·바람길)'],
    };
  }

  /* ── 14. 조망 · 가시성 ── */
  function views(ctx, o) {
    const E = o.E, T = terrain(ctx, E), bl = bldsIn(ctx, E);
    if (!T && !bl.length) return none(['수치 표고', '건물 높이']);
    const eye = o.eye || 12;
    const vs = ctx.memo(`vs|${E}|${eye}`, () => G.viewshed({ G: T ? T.g : null, c: [0, 0], eye, blds: bl.map((b) => ({ ring: b.ring, h: b.h || 0 })), maxD: E * 0.98, step: Math.max(4, E / 120) }));
    const L = [];
    const poly = vs.rays.map((r) => { const a = r.a * Math.PI / 180; return [Math.sin(a) * r.open, Math.cos(a) * r.open]; });
    L.push({ id: 'open', ko: '시각적 개방 영역', feats: [{ t: 'area', ring: G.chaikin(poly, 1, true), role: 'view.open' }] });
    const far = [];
    for (const r of vs.rays) { if (r.a % 2) continue; const a = r.a * Math.PI / 180; for (const [s, e] of r.far) if (s > r.open + 5 && e - s > 8) far.push({ t: 'line', pts: [[Math.sin(a) * s, Math.cos(a) * s], [Math.sin(a) * e, Math.cos(a) * e]], role: 'view.far' }); }
    L.push({ id: 'far', ko: '멀리 보이는 곳', feats: far });
    // 조망축: 열린 거리 상위 방향 묶음(40° 이상 떨어진 3개)
    const sm = vs.rays.map((r, i) => { let s = 0; for (let k = -6; k <= 6; k++) s += vs.rays[(i + k + 360) % 360].open; return s / 13; });
    const ax = [];
    for (const i of sm.map((v, i) => i).sort((a, b) => sm[b] - sm[a])) { if (ax.length >= 3) break; if (sm[i] < E * 0.2) break; if (ax.every((k) => Math.abs(((k - i) + 540) % 360 - 180) >= 40)) ax.push(i); }
    L.push({ id: 'axis', ko: '주요 조망축', feats: ax.flatMap((a, k) => { const t = a * Math.PI / 180, r = Math.max(sm[a], E * 0.3); return [{ t: 'arrow', pts: [[Math.sin(t) * 12, Math.cos(t) * 12], [Math.sin(t) * r, Math.cos(t) * r]], role: 'view.axis' }, { t: 'label', p: [Math.sin(t) * r, Math.cos(t) * r], text: `${G.dir8(a)} ${f0(sm[a])}m`, tid: `view.ax.${k}`, role: 'lbl.view' }]; }) });
    // 차폐 방향(열린 거리 40m 미만)
    const blk = []; let run = null;
    for (let a = 0; a <= 360; a++) { const r = vs.rays[a % 360]; if (r.open < 40) { if (!run) run = [a]; run[1] = a; } else if (run) { blk.push(run); run = null; } }
    if (run) blk.push(run);
    L.push({ id: 'blocked', ko: '가까이 막힌 방향', feats: blk.filter((b) => b[1] - b[0] >= 8).map((b) => ({ t: 'arc', p: [0, 0], r: E * 0.12, a0: b[0], a1: b[1], role: 'view.block' })) });
    // 보이는 랜드마크·녹지·수계
    const vis = (p) => { const a = Math.round(G.bearing([0, 0], p)) % 360, d = G.dist(p, [0, 0]), r = vs.rays[a]; return d <= r.open || r.far.some(([s, e]) => d >= s - 10 && d <= e + 10); };
    const lm = ctx.osm ? ctx.osm.landmarks.filter((x) => inBox(x.p, E * 0.95) && G.dist(x.p, [0, 0]) > 60 && vis(x.p)).slice(0, 5) : [];
    L.push({ id: 'targets', ko: '보이는 랜드마크', feats: lm.flatMap((x, i) => [{ t: 'line', pts: [[0, 0], x.p], role: 'view.lm' }, { t: 'pt', p: x.p, role: 'loc.lm' }, { t: 'label', p: x.p, text: x.name, tid: `view.lm.${i}`, role: 'lbl.lm', lead: true }]) });
    L.push(...siteLayer(ctx));
    const openShare = pct(vs.rays.filter((r) => r.open >= E * 0.5).length, 360);
    return {
      status: T && bl.length ? 'ok' : 'partial', basis: 'model', base: 'ghost', layers: L,
      legend: [{ role: 'view.open', ko: '시각적 개방 영역(첫 차폐까지)' }, { role: 'view.far', ko: '멀리 보이는 지점' }, { role: 'view.axis', ko: '주요 조망축' }, { role: 'view.block', ko: '40m 안에서 막힌 방향' }, { role: 'view.lm', ko: '보이는 랜드마크' }],
      facts: [['눈높이', `지면 + ${eye}m(약 ${Math.round(eye / 3)}층)`], ['열린 방향', ax.length ? ax.map((a) => G.dir8(a)).join(' · ') : '-'], ['개방 방향 비율', `${f0(openShare)}% (범위 절반 이상 열린 방향)`], ['보이는 랜드마크', lm.length ? lm.map((x) => x.name).join(', ') : '없음(자료 기준)']],
      notes: ['가시권은 공개 표고 + 건물 높이(층수×3.3m)로 계산한 모형입니다. 수목·간판·높이 미상 건물은 반영하지 않아 실제 조망과 다를 수 있습니다.', ...(bl.some((b) => !b.h) ? ['높이 정보가 없는 건물은 가림에서 제외(조망이 실제보다 넓게 나올 수 있음).'] : [])],
      src: ['dem', 'bld', 'osm'], missing: [...(T ? [] : ['수치 표고']), ...(bl.length ? [] : ['건물 높이'])],
    };
  }

  /* ── 15. 소음 ── */
  function noise(ctx, o) {
    const E = o.E;
    if (!ctx.osm) return none(['도로·철도(OpenStreetMap)']);
    const BAND = { 1: [35, 90, 170], 2: [30, 80, 150], 3: [25, 60, 120], 4: [18, 45, 90], 5: [10, 28, 55], rail: [30, 70, 140] };
    const src = [...ctx.osm.roads.filter((r) => r.r <= 5 && !r.tunnel && G.near(r.pts, E, 200)).map((r) => ({ pts: r.pts, b: BAND[r.r], w: r.w, kind: 'road', r: r.r })),
      ...ctx.osm.rail.filter((r) => !r.tunnel && r.kind !== 'subway' && G.near(r.pts, E, 200)).map((r) => ({ pts: r.pts, b: BAND.rail, w: 6, kind: 'rail' }))];
    if (!src.length) return { ...none([], ['범위 안에 간선 도로·지상 철도가 없어 주요 소음원이 없습니다(자료 기준).']), status: 'ok', basis: 'model' };
    const L = [];
    for (const [k, role] of [[2, 'noise.g3'], [1, 'noise.g2'], [0, 'noise.g1']]) L.push({ id: `band${k}`, ko: ['높음', '보통', '낮음'][k] + ' 영향권', feats: src.map((s) => ({ t: 'line', pts: s.pts, w: s.w + 2 * s.b[k], role })) });
    L.push({ id: 'src', ko: '주요 소음원', feats: src.map((s) => ({ t: 'line', pts: s.pts, role: s.kind === 'rail' ? 'noise.rail' : 'noise.road' })) });
    // 대지 경계별 노출
    const edge = [];
    if (ctx.site) {
      const r = ctx.site.ring;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        let g = 3; for (const s of src) { const d = G.lineDist(m, s.pts) - s.w / 2; const k = s.b.findIndex((t) => d <= t); if (k >= 0) g = Math.min(g, k); }
        if (g < 3) edge.push({ t: 'line', pts: [a, b], role: `noise.e${g}`, g });
      }
    }
    L.push({ id: 'edge', ko: '대지 경계 노출', feats: edge });
    L.push(...siteLayer(ctx));
    const worst = edge.length ? Math.min(...edge.map((e) => e.g)) : 3;
    return {
      status: 'ok', basis: 'model', base: 'ghost', layers: L,
      legend: [{ role: 'noise.g1', ko: '영향 높음(추정)' }, { role: 'noise.g2', ko: '보통(추정)' }, { role: 'noise.g3', ko: '낮음(추정)' }, { role: 'noise.road', ko: '간선·집산 도로' }, { role: 'noise.rail', ko: '지상 철도' }, { role: 'noise.e0', ko: '소음에 노출된 대지 경계' }],
      facts: [['주요 소음원', `도로 ${src.filter((s) => s.kind === 'road').length} · 철도 ${src.filter((s) => s.kind === 'rail').length}구간`], ['대지 최대 노출', ['높음', '보통', '낮음', '영향권 밖'][worst] + '(추정 등급)'], ['노출 경계', edge.length ? [...new Set(edge.filter((e) => e.g === worst).map((e) => G.dir8(G.bearing([0, 0], e.pts[0]))))].join('·') + '측' : '-']],
      notes: ['도로 위계·철도 유무로 거리 띠를 그린 상대 등급 추정입니다. 실측 소음(dB)이 아니며 교통량·방음벽·건물 차폐를 반영하지 않습니다. 확정은 소음 측정 또는 국가소음정보시스템 자료로 하세요.'],
      src: ['osm'], missing: ['실측 소음(dB) 자료'],
    };
  }

  /* ── 16. 대지 잠재력 ── */
  function potential(ctx, o) {
    const E = o.E;
    if (!ctx.site) return none(['대지 경계']);
    const L = [], F = frontage(ctx), acc = access(ctx), sb = o.setback == null ? 2 : o.setback;
    // 접도 경계 강조
    const ring = ctx.site.ring, edges = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const r = F.find((x) => G.lineDist(m, x.pts) <= x.w / 2 + 10);
      if (r) edges.push({ t: 'line', pts: [a, b], role: r.r <= 4 ? 'pot.edgeMajor' : 'pot.edge' });
    }
    L.push({ id: 'edges', ko: '도로에 접한 경계', feats: edges });
    L.push({ id: 'entry', ko: '진입 가능 지점', feats: acc.feats.filter((f) => f.t === 'arrow') });
    const ins = G.inset(ring, sb);
    const zone = [];
    if (ins) zone.push({ t: 'area', ring: ins, role: 'pot.zone' });
    // 대지 안 급경사(15% 이상) 셀
    const T = terrain(ctx, E);
    if (T) { const g = T.g, S = T.sa.S; zone.push({ t: 'cells', runs: G.cellRuns(g, (k) => S[k] >= 15 && G.inside(g.xy(k % g.n, Math.floor(k / g.n)), ring)), role: 'pot.steep' }); }
    L.push({ id: 'zone', ko: '건축 배치 가능 영역', feats: zone });
    // 주변 관계: 역·공원·수계 방향
    const rel = [];
    const near = (arr) => arr.map((x) => ({ ...x, d: G.dist(x.p, [0, 0]) })).sort((a, b) => a.d - b.d)[0];
    if (ctx.osm) {
      const st = near(ctx.osm.stations); if (st && st.d < E * 1.4) rel.push({ t: 'arrow', pts: [ext([0, 0], st.p, 30), ext([0, 0], st.p, Math.min(st.d, E * 0.85))], role: 'pot.rel' }, { t: 'label', p: ext([0, 0], st.p, Math.min(st.d, E * 0.85)), text: `${st.name}${/역$/.test(st.name) ? '' : '역'} ${f0(st.d)}m`, tid: 'pot.st', role: 'lbl.rel' });
      const pk = near(ctx.osm.green.filter((g) => g.cls === 'park' || g.cls === 'forest').map((g) => ({ p: G.centroid(g.ring), name: g.name || '녹지' })));
      if (pk && pk.d < E * 1.4) rel.push({ t: 'arrow', pts: [ext([0, 0], pk.p, 30), ext([0, 0], pk.p, Math.min(pk.d, E * 0.85))], role: 'pot.relG' }, { t: 'label', p: ext([0, 0], pk.p, Math.min(pk.d, E * 0.85)), text: `${pk.name} ${f0(pk.d)}m`, tid: 'pot.pk', role: 'lbl.rel' });
      // 개발 가능 지역(공사 중·나대지 토지이용)
      for (const l of ctx.osm.landuse) if (/^(construction|brownfield|greenfield)$/.test(l.kind) && G.near(l.ring, E)) rel.push({ t: 'area', ring: l.ring, role: 'pot.dev' });
    }
    L.push({ id: 'relation', ko: '주변 환경과의 관계', feats: rel });
    L.push(...siteLayer(ctx));
    const zA = ins ? Math.abs(G.area(ins)) : 0;
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [{ role: 'pot.zone', ko: `배치 가능 영역(경계에서 ${sb}m 이격 가정)` }, { role: 'pot.steep', ko: '대지 안 경사 15% 이상' }, { role: 'pot.edgeMajor', ko: '간선도로 접면' }, { role: 'pot.edge', ko: '도로 접면' }, { role: 'acc.veh', ko: '차량 진입 후보' }, { role: 'acc.ped', ko: '보행 진입 후보' }, { role: 'pot.dev', ko: '공사 중·나대지(OSM)' }],
      facts: [['대지 면적', `${f0(ctx.site.area)}㎡`], ['배치 가능 영역(가정)', `${f0(zA)}㎡ (${f0(pct(zA, ctx.site.area))}%)`], ['접도', F.length ? `${F.length}면 — ${F.map((r) => r.side).join('·')}` : '없음(자료 기준)'], ['진입 후보', [acc.info.veh ? `차량 ${acc.info.veh.side}측` : null, acc.info.ped ? `보행 ${acc.info.ped.target.name} 방향` : null].filter(Boolean).join(' · ') || '-']],
      notes: [`이격 ${sb}m는 검토 전 가정값입니다. 건축선·대지 안의 공지·일조 사선 등 법규 검토 결과로 확정하세요.`], src: ['site', 'osm', 'dem'], missing: T ? [] : ['수치 표고(대지 안 경사)'],
    };
  }

  /* ── 17. 건축 전략 ── */
  function strategy(ctx, o, all) {
    const E = o.E;
    if (!ctx.site) return none(['대지 경계']);
    const L = [], pro = [], con = [];
    const acc = access(ctx);
    const feats = [];
    const S = Math.sqrt(ctx.site.area) || 20, R0 = Math.max(S * 0.9, E * 0.12);
    // 보행 주진입(역 경로), 차량 진입
    for (const f of acc.feats) feats.push({ ...f, role: f.role === 'acc.pedpath' ? 'str.pedpath' : f.role === 'acc.ped' ? 'str.ped' : 'str.veh' });
    if (acc.info.ped) pro.push(`${acc.info.ped.target.name}에서 보행 ${Math.max(1, Math.round(acc.info.ped.dist / WALK))}분 — ${G.dir8(G.bearing([0, 0], acc.info.ped.path[acc.info.ped.path.length - 1]))}측을 보행 주진입·전면 공지로`);
    if (acc.info.veh) pro.push(`차량은 ${acc.info.veh.side}측 ${acc.info.veh.name || D().HW[acc.info.veh.hw].ko}에서 — 보행 동선과 분리`);
    // 일조: 남측 열림
    feats.push({ t: 'arc', p: [0, 0], r: R0 * 1.25, a0: 120, a1: 240, role: 'str.sun' });
    feats.push({ t: 'label', p: [0, -R0 * 1.45], text: '남향 채광', tid: 'str.sun', role: 'lbl.str' });
    // 조망축
    const v = all.views;
    if (v && v.status !== 'none') { const ax = v.layers.find((l) => l.id === 'axis'); if (ax && ax.feats[0]) { feats.push({ ...ax.feats[0], role: 'str.view' }); pro.push(`${v.facts[1][1].split(' · ')[0]} 방향 조망이 열림 — 주요 실·옥외 공간 배치`); } }
    // 녹지 연결
    const ls = all.landscape;
    if (ls && ls.status !== 'none') { const lk = ls.layers.find((l) => l.id === 'links'); const sl = lk && lk.feats.find((f) => f.role === 'land.siteLink'); if (sl) { feats.push({ ...sl, role: 'str.green' }); pro.push(`가까운 녹지와 ${f0(G.dist(sl.pts[0], sl.pts[1]))}m — 녹지 쪽으로 오픈스페이스 연결`); } }
    // 소음 완충
    const nz = all.noise;
    if (nz && nz.status !== 'none') { const ed = (nz.layers.find((l) => l.id === 'edge') || { feats: [] }).feats.filter((e) => e.g === 0); for (const e of ed) feats.push({ t: 'line', pts: e.pts, role: 'str.buffer' }); if (ed.length) con.push(`${[...new Set(ed.map((e) => G.dir8(G.bearing([0, 0], e.pts[0]))))].join('·')}측 도로 소음 노출(추정) — 완충 공간·비주거 용도·창 계획`); }
    // 겨울 주풍
    const wd = all.wind;
    if (wd && wd.status !== 'none' && ctx.clim) { const w = prevailing(ctx.clim.rose.winter); const t = w.deg * Math.PI / 180; feats.push({ t: 'arc', p: [0, 0], r: R0 * 1.12, a0: w.deg - 35, a1: w.deg + 35, role: 'str.wind' }); feats.push({ t: 'label', p: [Math.sin(t) * R0 * 1.35, Math.cos(t) * R0 * 1.35], text: `겨울 ${w.name}풍 차단`, tid: 'str.wind', role: 'lbl.str' }); con.push(`겨울 ${w.name}풍 ${f0(w.pct)}% — ${w.name}측 출입구·외부 공간 보호`); }
    // 경사
    const sp = all.slope;
    if (sp && sp.status !== 'none') { const m = parseFloat(sp.facts[0][1]); if (m >= 10) con.push(`대지 평균 경사 ${sp.facts[0][1]} — 단 차이를 이용한 층 구성·진입 레벨 검토`); else if (isFinite(m)) pro.push(`대지 평균 경사 ${sp.facts[0][1]} — 평탄해 배치 자유도가 높음`); }
    const hy = all.hydrology;
    if (hy && hy.status !== 'none' && hy.facts[1][1] !== '-') pro.push(`빗물은 ${hy.facts[1][1]}으로 흐름 — 그쪽에 빗물 정원·우수 처리 배치`);
    const ins = G.inset(ctx.site.ring, o.setback == null ? 2 : o.setback);
    L.push({ id: 'zone', ko: '배치 영역', feats: ins ? [{ t: 'area', ring: ins, role: 'str.zone' }] : [] });
    L.push({ id: 'strategy', ko: '전략 화살표', feats });
    L.push(...siteLayer(ctx));
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [{ role: 'str.ped', ko: '보행 주진입' }, { role: 'str.veh', ko: '차량 진입' }, { role: 'str.view', ko: '조망축' }, { role: 'str.green', ko: '녹지 연결' }, { role: 'str.buffer', ko: '소음 완충 경계' }, { role: 'str.sun', ko: '남측 채광' }, { role: 'str.wind', ko: '겨울 바람 차단' }],
      facts: [...pro.slice(0, 4).map((t, i) => [i ? '' : '장점', t]), ...con.slice(0, 3).map((t, i) => [i ? '' : '유의', t])],
      notes: ['각 전략은 앞의 분석 결과(실제 자료·계산값)에서 끌어낸 제안입니다. 자료가 부족한 항목은 전략에서 빠집니다.'], src: ['site', 'osm', 'dem', 'clim', 'bld'], missing: [],
      pro, con,
    };
  }

  /* ── 목록 ── */
  /* ══ E. 교통 · 상권 · 계획 — 표 대신 지도 위 도식(히트맵·흐름선·구역) ══ */
  // 격자 값 → 6단계 칸 묶음(heat.<범주>.<1~6>). lv(v): 0이면 칠하지 않음
  function heatCells(n, cs, E, val, lv, cat) {
    const runs = [[], [], [], [], [], [], []];
    for (let j = 0; j < n; j++) {
      let s = 0, c0 = 0;
      for (let i = 0; i <= n; i++) {
        const c = i < n ? lv(val[j * n + i]) : 0;
        if (c !== c0) { if (c0 > 0) runs[c0].push([-E + s * cs, -E + j * cs, (i - s) * cs, cs]); s = i; c0 = c; }
      }
    }
    return [1, 2, 3, 4, 5, 6].map((k) => ({ t: 'cells', runs: runs[k], role: `heat.${cat}.${k}` })).filter((f) => f.runs.length);
  }
  const heatLegend = (cat, labels) => labels.map((ko, i) => ({ role: `heat.${cat}.${i + 1}`, ko }));
  // 점 자료의 커널 밀도(가우스): 격자 n×n, 띠폭 bw(m)
  function kde(pts, E, n, bw) {
    const cs = 2 * E / n, val = new Float32Array(n * n), r = Math.ceil(2.5 * bw / cs), k2 = 1 / (2 * bw * bw);
    for (const p of pts) {
      const ci = Math.floor((p[0] + E) / cs), cj = Math.floor((p[1] + E) / cs), w = p[2] || 1;
      for (let j = Math.max(0, cj - r); j <= Math.min(n - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(n - 1, ci + r); i++) {
        const x = -E + (i + 0.5) * cs - p[0], y = -E + (j + 0.5) * cs - p[1];
        val[j * n + i] += w * Math.exp(-(x * x + y * y) * k2);
      }
    }
    return { val, cs, n };
  }
  // 보행망에서 여러 출발점(역·정류장)까지 거리: 임의 지점 → 가장 가까운 출발점 보행 거리(m)
  function netFrom(ctx, key, pts) {
    return ctx.memo('nf|' + key, () => {
      const W = walkNet(ctx); if (!W || !pts.length) return null;
      const { P } = W.g, src = [];
      for (const q of pts) { let bi = -1, bd = Infinity; P.forEach((v, i) => { const d = G.dist(v, q); if (d < bd) { bd = d; bi = i; } }); if (bi >= 0 && bd < 250) src.push([bi, bd * 1.2]); }
      if (!src.length) return null;
      const Dd = G.dijkstra(W.g, src), cell = 60, hash = new Map();
      P.forEach((q, i) => { const k = `${Math.floor(q[0] / cell)},${Math.floor(q[1] / cell)}`; (hash.get(k) || hash.set(k, []).get(k)).push(i); });
      return (p) => {
        const ci = Math.floor(p[0] / cell), cj = Math.floor(p[1] / cell); let best = Infinity;
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const i of hash.get(`${ci + a},${cj + b}`) || []) { const v = Dd[i] + G.dist(p, P[i]) * 1.2; if (v < best) best = v; }
        return best;
      };
    });
  }
  // 두 선분의 교점(없으면 null)
  const segX = (a, b, c, d) => {
    const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]], den = r[0] * q[1] - r[1] * q[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * r[0], a[1] + t * r[1]] : null;
  };
  const COMCAT = { food: '음식·카페', shop: '판매·상점', svc: '생활 서비스', med: '의료', edu: '교육', cul: '문화', etc: '기타' };
  const nGrid = (E) => Math.max(60, Math.min(110, Math.round(E / 9)));

  /* ── 18. 상권 밀도(히트맵) ── */
  function commerce(ctx, o) {
    const E = o.E;
    if (!ctx.osm) return none(['상점·음식점·시설(OpenStreetMap)']);
    const pois = ctx.osm.pois.filter((x) => inBox(x.p, E, 150) && x.cat !== 'edu');
    if (pois.length < 5) return { ...none(['상점·음식점 위치(범위 안 5곳 미만)'], ['OpenStreetMap에 등록된 상점·음식점이 너무 적어 밀도를 그릴 수 없습니다. 상권 정보(소상공인시장진흥공단 상가업소 자료)로 보완하세요.']) };
    const n = nGrid(E), bw = Math.max(50, E / 7);
    const K = kde(pois.map((x) => [x.p[0], x.p[1], x.cat === 'food' || x.cat === 'shop' ? 1 : 0.6]), E, n, bw);
    let mx = 0; for (const v of K.val) if (v > mx) mx = v;
    const lv = (v) => { const t = v / mx; return t < 0.08 ? 0 : t < 0.18 ? 1 : t < 0.3 ? 2 : t < 0.45 ? 3 : t < 0.62 ? 4 : t < 0.8 ? 5 : 6; };
    const L = [{ id: 'heat', ko: '상업 시설 밀도', feats: heatCells(n, K.cs, E, K.val, lv, 'com') }];
    L.push({ id: 'pts', ko: '시설 위치', feats: pois.filter((x) => inBox(x.p, E)).map((x) => ({ t: 'pt', p: x.p, role: 'com.pt' })) });
    // 밀집 중심(국지 최대, 상위 단계) — 이름: 반경 안 가장 많은 업종
    const peaks = [];
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const v = K.val[j * n + i]; if (v < mx * 0.55) continue;
      let top = true; for (let b = -1; b <= 1 && top; b++) for (let a = -1; a <= 1; a++) if ((a || b) && K.val[(j + b) * n + i + a] > v) { top = false; break; }
      if (top) peaks.push({ p: [-E + (i + 0.5) * K.cs, -E + (j + 0.5) * K.cs], v });
    }
    peaks.sort((a, b) => b.v - a.v);
    const pk = [];
    for (const q of peaks) if (pk.every((x) => G.dist(x.p, q.p) > bw * 2)) pk.push(q);
    const lab = pk.slice(0, 4).map((q, i) => {
      const near = pois.filter((x) => G.dist(x.p, q.p) < bw); const cnt = {}; for (const x of near) cnt[x.cat] = (cnt[x.cat] || 0) + 1;
      const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
      return [{ t: 'pt', p: q.p, role: 'com.peak' }, { t: 'label', p: q.p, text: `상권 중심 ${i + 1} · ${top ? COMCAT[top[0]] || top[0] : ''} ${near.length}곳`, tid: `com.pk${i}`, role: 'lbl.com', lead: true }];
    }).flat();
    L.push({ id: 'peak', ko: '밀집 중심', feats: lab });
    L.push(...siteLayer(ctx));
    const at = (q) => { const i = Math.floor((q[0] + E) / K.cs), j = Math.floor((q[1] + E) / K.cs); return i >= 0 && j >= 0 && i < n && j < n ? K.val[j * n + i] / mx : 0; };
    const r500 = pois.filter((x) => G.dist(x.p, [0, 0]) <= 500), by = {}; for (const x of r500) by[x.cat] = (by[x.cat] || 0) + 1;
    const d1 = pk[0] ? G.dist(pk[0].p, [0, 0]) : null;
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [...heatLegend('com', ['밀도 낮음', '', '보통', '', '', '밀도 높음']).filter((x, i) => i === 0 || i === 2 || i === 5), { role: 'com.peak', ko: '밀집 중심' }, { role: 'com.pt', ko: '상점·음식점·시설' }],
      facts: [['대지 위치 밀도', `${Math.round(at([0, 0]) * 100)}% (범위 안 최고 = 100)`], ['500m 안 시설', `${r500.length}곳 — ${Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${COMCAT[k] || k} ${v}`).join(' · ')}`], ['가장 큰 상권 중심', d1 != null ? `대지에서 ${G.dir8(G.bearing([0, 0], pk[0].p))}쪽 ${f0(d1)}m` : '-']],
      notes: [`OpenStreetMap 시설 위치의 커널 밀도(띠폭 ${f0(bw)}m, 음식·판매 가중 1, 그 밖 0.6)를 범위 안 최댓값 대비로 칠했습니다. 매출·유동인구가 아닌 ‘시설 분포’이며, OSM 등록 정도에 따라 실제보다 적게 나올 수 있습니다.`],
      src: ['osm'], missing: ['상가업소 전수 자료(소상공인시장진흥공단) — 있으면 더 정확'],
    };
  }

  /* ── 19. 대중교통 접근 시간(히트맵) ── */
  function transitHeat(ctx, o) {
    const E = o.E;
    if (!ctx.osm) return none(['역·정류장·보행망(OpenStreetMap)']);
    const st = ctx.osm.stations.filter((s) => inBox(s.p, E, 1200)), bus = ctx.osm.stops.filter((s) => inBox(s.p, E, 400));
    if (!st.length && !bus.length) return none(['역·버스 정류장(범위 주변 없음)']);
    const fR = netFrom(ctx, 'rail', st.map((s) => s.p)), fB = netFrom(ctx, 'bus', bus.map((s) => s.p));
    if (!fR && !fB) return none(['보행 네트워크(OpenStreetMap 도로·보행로)']);
    const n = nGrid(E), cs = 2 * E / n, val = new Float32Array(n * n);
    // 값 = 역까지 보행 시간(분). 역이 없으면 버스 정류장까지 보행 시간 + 3분(배차 대기 가정)
    const railMode = !!fR;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = [-E + (i + 0.5) * cs, -E + (j + 0.5) * cs];
      val[j * n + i] = railMode ? fR(q) / WALK : fB(q) / WALK + 3;
    }
    const lv = (m) => (!isFinite(m) || m > 30 ? 0 : m <= 5 ? 6 : m <= 10 ? 5 : m <= 15 ? 4 : m <= 20 ? 3 : m <= 25 ? 2 : 1);
    const L = [{ id: 'heat', ko: railMode ? '역까지 걸어서 걸리는 시간' : '버스까지 걸리는 시간', feats: heatCells(n, cs, E, val, lv, 'trans') }];
    L.push({ id: 'rail', ko: '철도', feats: ctx.osm.rail.filter((r) => G.near(r.pts, E, 50)).map((r) => ({ t: 'line', pts: r.pts, role: r.tunnel ? 'ts.railu' : 'ts.rail' })) });
    const busIn = bus.filter((s) => inBox(s.p, E));
    L.push({ id: 'bus', ko: '버스 정류장 300m 권역', feats: busIn.flatMap((s) => [{ t: 'circle', p: s.p, r: 300, role: 'pt.iso' }, { t: 'pt', p: s.p, role: 'pt.bus' }]) });
    L.push({ id: 'stops', ko: '역', feats: st.filter((s) => inBox(s.p, E)).flatMap((s, i) => [{ t: 'pt', p: s.p, role: 'pt.st' }, { t: 'label', p: s.p, text: `${s.name}${/역$/.test(s.name) ? '' : '역'}`, tid: `trh.st${i}`, role: 'lbl.st', lead: true }]) });
    L.push(...siteLayer(ctx));
    const r0 = fR ? fR([0, 0]) / WALK : null, b0 = fB ? fB([0, 0]) / WALK : null;
    let good = 0, tot = 0; for (const v of val) { tot++; if (v <= 10) good++; }
    const b300 = bus.filter((s) => (fB ? G.dist(s.p, [0, 0]) <= 300 : false)).length;
    return {
      status: 'ok', basis: 'derived', base: 'ghost', layers: L,
      legend: [...heatLegend('trans', ['25–30분', '20–25분', '15–20분', '10–15분', '5–10분', '5분 이내']).reverse(), { role: 'pt.st', ko: '철도역' }, { role: 'pt.bus', ko: '버스 정류장' }, { role: 'pt.iso', ko: '정류장 300m 권역' }],
      facts: [['대지 → 역(보행)', r0 != null && isFinite(r0) ? `${Math.max(1, Math.round(r0))}분` : '범위 안 없음'], ['대지 → 버스(보행)', b0 != null && isFinite(b0) ? `${Math.max(1, Math.round(b0))}분 · 300m 안 ${b300}곳` : '없음'], [railMode ? '역 10분 권역' : '버스 10분 권역', `범위의 ${Math.round(good / tot * 100)}%`]],
      notes: [railMode ? '색 = 각 지점에서 가장 가까운 철도역까지 걸어서 걸리는 시간(80m/분, OSM 보행망 최단 거리). 버스는 정류장과 300m(약 4분) 권역으로 따로 표시했습니다.' : '범위 주변에 철도역이 없어 버스 정류장까지 보행 시간 + 3분(배차 대기 가정)으로 칠했습니다.', '실제 배차 간격·노선·환승은 반영하지 않습니다.'],
      src: ['osm'], missing: ['노선·배차 자료(GTFS) — 있으면 실제 대기 시간 반영 가능'],
    };
  }

  /* ── 20. 차량 교통 흐름(추정 + 조사값) ── */
  function trafficFlow(ctx, o) {
    const E = o.E;
    if (!ctx.osm) return none(['도로(OpenStreetMap)']);
    const roads = ctx.osm.roads.filter((r) => !r.tunnel && G.near(r.pts, E, 40) && r.hw !== 'pedestrian' && r.hw !== 'footway');
    if (!roads.length) return none(['범위 안 도로']);
    // 위계 → 추정 등급(5: 고속·간선, 1: 국지) — 교통량 실측이 아님
    const lvOf = (r) => (r.r <= 2 ? 5 : r.r === 3 ? 4 : r.r === 4 ? 3 : r.r === 5 ? 2 : 1);
    const cnt = ((o.si && o.si.traffic) || []).filter((t) => t.road && +t.aadt > 0);
    const hit = (r) => r.name && cnt.find((t) => t.road.includes(r.name) || r.name.includes(t.road.split(/\s/)[0]));
    const L = [{ id: 'base', ko: '도로', feats: roads.filter((r) => lvOf(r) <= 1).map((r) => ({ t: 'line', pts: r.pts, role: 'flow.road' })) }];
    const flows = [];
    for (const r of roads) {
      let lv = lvOf(r); const c = hit(r);
      if (c) lv = +c.aadt >= 60000 ? 5 : +c.aadt >= 30000 ? 4 : +c.aadt >= 15000 ? 3 : +c.aadt >= 5000 ? 2 : 1;
      if (lv >= 2 || c) flows.push({ t: 'line', pts: r.pts, role: `flow.${lv}`, lv });
    }
    flows.sort((a, b) => a.lv - b.lv);
    L.push({ id: 'flow', ko: '교통 흐름(굵기 = 등급)', feats: flows });
    // 주요 교차점(등급 3 이상 도로끼리 만나는 점)
    const maj = roads.filter((r) => lvOf(r) >= 3), xs = [];
    for (let a = 0; a < maj.length; a++) for (let b = a + 1; b < maj.length; b++) {
      if ((maj[a].name && maj[a].name === maj[b].name)) continue;
      const A2 = maj[a].pts, B2 = maj[b].pts;
      for (let i = 0; i < A2.length - 1; i++) for (let k = 0; k < B2.length - 1; k++) {
        const p = segX(A2[i], A2[i + 1], B2[k], B2[k + 1]);
        if (p && inBox(p, E) && xs.every((x) => G.dist(x, p) > 60)) xs.push(p);
      }
    }
    L.push({ id: 'node', ko: '주요 교차점', feats: xs.map((p) => ({ t: 'circle', p, r: Math.max(12, E / 40), role: 'pt.iso' })) });
    // 조사값 라벨
    const lab = [];
    for (const [i, c] of cnt.entries()) { const r = roads.find((x) => x.name && (c.road.includes(x.name) || x.name.includes(c.road.split(/\s/)[0]))); if (!r) continue; const p = r.pts[Math.floor(r.pts.length / 2)]; if (!inBox(p, E)) continue; lab.push({ t: 'pt', p, role: 'flow.cnt' }, { t: 'label', p, text: `${r.name} ${(+c.aadt).toLocaleString()}대/일${c.peak ? ` · 첨두 ${(+c.peak).toLocaleString()}` : ''}`, tid: `flow.c${i}`, role: 'lbl.flow', lead: true }); }
    const top = [...new Map(roads.filter((r) => r.name && lvOf(r) >= 3).sort((a, b) => a.r - b.r).map((r) => [r.name, r])).values()].slice(0, 5);
    lab.push(...top.filter((r) => !cnt.some((c) => c.road.includes(r.name))).map((r, i) => { const p = r.pts[Math.floor(r.pts.length / 2)]; return { t: 'label', p, text: r.name, tid: `flow.n${i}`, role: 'lbl.road' }; }).filter((f) => inBox(f.p, E)));
    L.push({ id: 'cnt', ko: '조사 교통량', feats: lab });
    L.push(...siteLayer(ctx));
    const F = frontage(ctx), fl = F.length ? F.map((r) => `${r.name || D().HW[r.hw] || r.hw}(${['', '국지', '국지', '집산', '보조 간선', '간선'][lvOf(r)]})`).slice(0, 3).join(' · ') : '확인 안 됨';
    return {
      status: 'ok', basis: cnt.length ? 'derived' : 'model', base: 'ghost', layers: L,
      legend: [{ role: 'flow.5', ko: '간선(교통량 많음 추정)' }, { role: 'flow.4', ko: '보조 간선' }, { role: 'flow.3', ko: '집산' }, { role: 'flow.2', ko: '국지(주요)' }, { role: 'pt.iso', ko: '주요 교차점' }, ...(cnt.length ? [{ role: 'flow.cnt', ko: '조사 교통량 지점' }] : [])],
      facts: [['접도 도로', fl], ['주요 교차점', `${xs.length}곳(범위 안)`], ['조사 교통량', cnt.length ? `${cnt.length}건 반영(이름이 맞는 도로의 굵기를 실측 등급으로)` : '없음 — 아래 ‘직접 조사 값’에 입력하면 반영']],
      notes: ['선 굵기는 도로 위계로 정한 ‘상대 교통량 등급’ 추정이며 실제 교통량이 아닙니다. 교통량(대/일)을 입력한 도로는 그 값으로 등급을 바꿉니다(6만 이상 5 · 3만 4 · 1.5만 3 · 5천 2).'],
      src: ['osm'], missing: cnt.length ? [] : ['실측 교통량(TOPIS·국가교통DB·현장 조사)'],
    };
  }

  /* ── 21. 도시계획 · 개발계획 ── */
  const LU_ROLE = (nm) => (/주거/.test(nm) ? 'pl.lu.res' : /상업/.test(nm) ? 'pl.lu.com' : /공업/.test(nm) ? 'pl.lu.ind' : /녹지/.test(nm) ? 'pl.lu.green' : /보전|관리|농림|자연환경/.test(nm) ? 'pl.lu.cons' : null);
  const OSM_LU = { residential: 'pl.lu.res', commercial: 'pl.lu.com', retail: 'pl.lu.com', industrial: 'pl.lu.ind', railway: 'pl.lu.pub', education: 'pl.lu.pub', institutional: 'pl.lu.pub', military: 'pl.lu.pub', religious: 'pl.lu.pub', construction: 'pl.lu.cons', brownfield: 'pl.lu.cons', greenfield: 'pl.lu.green', recreation_ground: 'pl.lu.green' };
  const DIRV = { 북: 0, 북동: 45, 동: 90, 남동: 135, 남: 180, 남서: 225, 서: 270, 북서: 315 };
  function planning(ctx, o) {
    const E = o.E, pl = ctx.plans ? ctx.plans() : null, devs = ((o.si && o.si.devs) || []).filter((d) => d.name);
    const L = [], legend = [], facts = [], notes = [], missing = [];
    const prj = (z) => (z.ll ? z.ll.map(([lo, la]) => ctx.P(lo, la)) : null);
    // 용도지역(브이월드) 또는 OSM 토지이용(참고)
    const zs = pl && pl.zoning && pl.zoning.length ? pl.zoning.map((z) => ({ ring: prj(z), name: z.name })).filter((z) => z.ring && G.near(z.ring, E, 50)) : [];
    let luSrc = '';
    if (zs.length) {
      L.push({ id: 'zoning', ko: '용도지역', feats: zs.map((z) => ({ t: 'area', ring: z.ring, role: LU_ROLE(z.name) || 'pl.lu.pub' })) });
      const seen = new Set(); for (const z of zs) { const r = LU_ROLE(z.name) || 'pl.lu.pub'; if (!seen.has(r)) { seen.add(r); legend.push({ role: r, ko: { 'pl.lu.res': '주거지역', 'pl.lu.com': '상업지역', 'pl.lu.ind': '공업지역', 'pl.lu.green': '녹지지역', 'pl.lu.cons': '관리·보전 등', 'pl.lu.pub': '기타 용도' }[r] }); } }
      luSrc = '용도지역: 브이월드 도시계획(용도지역) 레이어';
      const here = zs.filter((z) => ctx.site && G.inside([0, 0], z.ring)).map((z) => z.name);
      facts.push(['대지 용도지역(지도)', here.length ? [...new Set(here)].join(' · ') : '확인 안 됨']);
    } else if (ctx.osm && ctx.osm.landuse.length) {
      const lu = ctx.osm.landuse.filter((x) => OSM_LU[x.kind] && G.near(x.ring, E, 50));
      if (lu.length) {
        L.push({ id: 'landuse', ko: '토지 이용(OSM, 참고)', feats: lu.map((x) => ({ t: 'area', ring: x.ring, role: OSM_LU[x.kind] })) });
        const seen = new Set(); for (const x of lu) { const r = OSM_LU[x.kind]; if (!seen.has(r)) { seen.add(r); legend.push({ role: r, ko: { 'pl.lu.res': '주거 이용', 'pl.lu.com': '상업 이용', 'pl.lu.ind': '공업 이용', 'pl.lu.green': '녹지 이용', 'pl.lu.cons': '공사·나대지', 'pl.lu.pub': '공공·기타' }[r] + '(OSM)' }); } }
        luSrc = '토지 이용: OpenStreetMap landuse(법정 용도지역 아님)';
      }
      missing.push('법정 용도지역 지도(브이월드 인증키로 [자료 받기])');
    } else missing.push('용도지역·토지 이용');
    // 지구단위계획 · 개발제한 · 개발행위허가제한
    if (pl && pl.zones) {
      const role = (z) => (/지구단위/.test(z.kind) ? 'pl.dupa' : /개발제한/.test(z.kind) ? 'pl.gb' : 'pl.restrict');
      const zz = pl.zones.map((z) => ({ ...z, r2: prj(z) || z.ring })).filter((z) => G.near(z.r2, E, 50));
      if (zz.length) {
        L.push({ id: 'zones', ko: '도시계획 구역', feats: zz.flatMap((z, i) => [{ t: 'area', ring: z.r2, role: role(z) }, { t: 'label', p: G.centroid(z.r2), text: z.name.slice(0, 18), tid: `pl.z${i}`, role: 'lbl.pl' }]) });
        for (const r of [...new Set(zz.map(role))]) legend.push({ role: r, ko: { 'pl.dupa': '지구단위계획구역', 'pl.gb': '개발제한구역', 'pl.restrict': '개발행위허가제한지역' }[r] });
      }
      const inZ = pl.zones.filter((z) => z.inside);
      facts.push(['대지 포함 구역', inZ.length ? inZ.map((z) => z.kind).join(' · ') : '없음(조회한 레이어 기준)']);
    } else missing.push('지구단위계획·개발제한구역(브이월드)');
    // 직접 입력한 개발계획: 방향·거리로 표시
    if (devs.length) {
      const f = [];
      devs.forEach((d, i) => {
        const a = (DIRV[d.dir] ?? null), dist = +d.dist || 0; if (a == null || !dist) return;
        const p = [Math.sin(a * Math.PI / 180) * dist, Math.cos(a * Math.PI / 180) * dist];
        if (!inBox(p, E * 1.2)) return;
        const q = [Math.max(-E, Math.min(E, p[0])), Math.max(-E, Math.min(E, p[1]))];
        f.push({ t: 'arrow', pts: [ext([0, 0], q, 30), ext(q, [0, 0], 14)], role: 'pl.devArrow' }, { t: 'pt', p: q, role: 'pl.dev' }, { t: 'label', p: q, text: `${d.name}${d.status ? ` (${d.status})` : ''}`, tid: `pl.d${i}`, role: 'lbl.pl', lead: true });
      });
      if (f.length) { L.push({ id: 'devs', ko: '개발계획(입력)', feats: f }); legend.push({ role: 'pl.dev', ko: '개발계획(직접 입력, 위치는 방향·거리 개략)' }); }
      facts.push(['입력한 개발계획', `${devs.length}건 — ${devs.slice(0, 2).map((d) => d.name).join(' · ')}`]);
    }
    if (!L.length) return none(missing.length ? missing : ['도시계획 자료'], ['브이월드 인증키가 있으면 [자료 받기]로 용도지역·지구단위계획구역을 함께 받습니다. 개발계획은 아래 ‘직접 조사 값’에 방향·거리로 넣으면 지도에 표시됩니다.']);
    L.push(...siteLayer(ctx));
    if (luSrc) notes.push(luSrc + '.');
    notes.push('도시계획 구역 경계는 공개 지도 레이어(개략)이며, 확정은 토지이음 토지이용계획확인서로 하세요.');
    return { status: missing.length ? 'partial' : 'ok', basis: 'data', base: 'ghost', layers: L, legend, facts, notes, src: ['osm'], missing };
  }

  /* ── 22. 보행 활력(종합 히트맵) ── */
  function vitality(ctx, o, all) {
    const E = o.E;
    if (!ctx.osm) return none(['도로·시설(OpenStreetMap)']);
    const W = walkNet(ctx); if (!W) return none(['보행 네트워크']);
    const n = nGrid(E), cs = 2 * E / n;
    const pois = ctx.osm.pois.filter((x) => inBox(x.p, E, 150));
    const Kc = kde(pois.map((x) => [x.p[0], x.p[1], 1]), E, n, Math.max(50, E / 7));
    // 교차점 밀도(보행망 연결성): 차수 3 이상 노드
    const nodes = []; W.g.P.forEach((q, i) => { if (W.g.adj[i].length >= 3 && inBox(q, E, 100)) nodes.push([q[0], q[1], 1]); });
    const Kn = kde(nodes, E, n, Math.max(40, E / 9));
    const fT = netFrom(ctx, 'pt', [...ctx.osm.stations.filter((s) => inBox(s.p, E, 1200)).map((s) => s.p), ...ctx.osm.stops.filter((s) => inBox(s.p, E, 400)).map((s) => s.p)]);
    const nrm = (a) => { let m = 0; for (const v of a) if (v > m) m = v; return m || 1; };
    const mc = nrm(Kc.val), mn = nrm(Kn.val), val = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = [-E + (i + 0.5) * cs, -E + (j + 0.5) * cs], k = j * n + i;
      const t = fT ? Math.max(0, 1 - fT(q) / WALK / 15) : 0;
      val[k] = 0.4 * Kc.val[k] / mc + 0.35 * t + 0.25 * Kn.val[k] / mn;
    }
    const lv = (v) => (v < 0.12 ? 0 : v < 0.22 ? 1 : v < 0.32 ? 2 : v < 0.42 ? 3 : v < 0.54 ? 4 : v < 0.68 ? 5 : 6);
    const L = [{ id: 'heat', ko: '보행 활력 지수', feats: heatCells(n, cs, E, val, lv, 'walk') }];
    L.push(...siteLayer(ctx));
    const at = (q) => { const i = Math.floor((q[0] + E) / cs), j = Math.floor((q[1] + E) / cs); return i >= 0 && j >= 0 && i < n && j < n ? val[j * n + i] : 0; };
    const sorted = Array.from(val).sort((a, b) => a - b), v0 = at([0, 0]), rank = sorted.findIndex((v) => v >= v0) / sorted.length;
    return {
      status: 'ok', basis: 'model', base: 'ghost', layers: L,
      legend: heatLegend('walk', ['낮음', '', '', '', '', '높음']).filter((x, i) => i === 0 || i === 3 || i === 5).map((x, i) => ({ ...x, ko: ['보행 활력 낮음', '보통', '높음'][i] })),
      facts: [['대지 위치 지수', `${v0.toFixed(2)} (범위 안 상위 ${Math.max(1, Math.round((1 - rank) * 100))}%)`], ['구성', '시설 밀도 40% · 대중교통 접근 35% · 가로 연결성 25%']],
      notes: ['상권 밀도·대중교통 접근 시간·교차점 밀도(가로망 촘촘함)를 0–1로 맞춰 가중합한 추정 지수입니다. 실제 유동인구가 아니며, 유동인구 조사값이 있으면 그것을 우선하세요.'],
      src: ['osm'], missing: ['유동인구(서울 생활인구·현장 계수)'],
    };
  }

  const LIST = [
    { id: 'location', no: 1, cat: 'A', ko: '대지 위치', en: 'SITE LOCATION', color: 'site', fn: location, prefer: 'circle' },
    { id: 'context', no: 2, cat: 'A', ko: '현황', en: 'EXISTING CONTEXT', color: 'arch', fn: context, prefer: 'plan' },
    { id: 'figure', no: 3, cat: 'A', ko: '건물 · 빈터', en: 'BUILT VS UNBUILT', color: 'arch', fn: figure, prefer: 'circle' },
    { id: 'use', no: 4, cat: 'A', ko: '건물 용도', en: 'BUILDING USE', color: 'use', fn: buildingUse, prefer: 'circle' },
    { id: 'roads', no: 5, cat: 'B', ko: '도로 · 연결', en: 'ROADS & CONNECTIVITY', color: 'trans', fn: roads, prefer: 'circle' },
    { id: 'transport', no: 6, cat: 'B', ko: '교통 전략', en: 'TRANSPORTATION STRATEGY', color: 'trans', fn: transport, prefer: 'plan' },
    { id: 'walking', no: 7, cat: 'B', ko: '도보권', en: 'WALKING RADIUS', color: 'walk', fn: walking, prefer: 'circle' },
    { id: 'topography', no: 8, cat: 'C', ko: '지형', en: 'TOPOGRAPHY', color: 'topo', fn: topography, prefer: 'terrain' },
    { id: 'slope', no: 9, cat: 'C', ko: '경사', en: 'SLOPE ANALYSIS', color: 'topo', fn: slope, prefer: 'plan' },
    { id: 'hydrology', no: 10, cat: 'C', ko: '수계', en: 'HYDROLOGY', color: 'hydro', fn: hydrology, prefer: 'plan' },
    { id: 'landscape', no: 11, cat: 'C', ko: '녹지 · 조경', en: 'LANDSCAPE', color: 'land', fn: landscape, prefer: 'plan' },
    { id: 'sun', no: 12, cat: 'C', ko: '태양 궤적', en: 'SUN PATH', color: 'sun', fn: sun, prefer: 'circle' },
    { id: 'wind', no: 13, cat: 'C', ko: '바람', en: 'WIND ANALYSIS', color: 'wind', fn: wind, prefer: 'plan' },
    { id: 'views', no: 14, cat: 'D', ko: '조망 · 가시성', en: 'VIEWS & VISIBILITY', color: 'view', fn: views, prefer: 'plan' },
    { id: 'noise', no: 15, cat: 'D', ko: '소음', en: 'NOISE ANALYSIS', color: 'noise', fn: noise, prefer: 'plan' },
    { id: 'potential', no: 16, cat: 'D', ko: '대지 잠재력', en: 'SITE POTENTIAL', color: 'site', fn: potential, prefer: 'plan' },
    { id: 'strategy', no: 17, cat: 'D', ko: '건축 전략', en: 'ARCHITECTURAL STRATEGY', color: 'arch', fn: strategy, prefer: 'plan' },
    { id: 'commerce', no: 18, cat: 'E', ko: '상권 밀도', en: 'COMMERCIAL DENSITY', color: 'com', fn: commerce, prefer: 'plan' },
    { id: 'transitHeat', no: 19, cat: 'E', ko: '대중교통 접근 시간', en: 'TRANSIT ACCESS TIME', color: 'trans', fn: transitHeat, prefer: 'plan' },
    { id: 'traffic', no: 20, cat: 'E', ko: '차량 교통 흐름', en: 'TRAFFIC FLOW', color: 'trans', fn: trafficFlow, prefer: 'plan', dyn: (o) => JSON.stringify(((o.si && o.si.traffic) || []).map((t) => [t.road, t.aadt, t.peak])) },
    { id: 'planning', no: 21, cat: 'E', ko: '도시계획 · 개발계획', en: 'URBAN PLANNING', color: 'plan', fn: planning, prefer: 'plan', dyn: (o, ctx) => (ctx.plansAt ? ctx.plansAt() : '') + JSON.stringify(((o.si && o.si.devs) || []).map((d) => [d.name, d.dir, d.dist, d.status])) },
    { id: 'vitality', no: 22, cat: 'E', ko: '보행 활력', en: 'STREET VITALITY', color: 'walk', fn: vitality, prefer: 'plan' },
  ];
  const CATS = { A: '기본 대지 분석', B: '교통 · 접근성', C: '자연환경', D: '건축적 잠재력', E: '교통 · 상권 · 계획 도식' };
  const byId = (id) => LIST.find((x) => x.id === id);

  /* 실행: 결과는 ctx.memo에 범위·옵션별로 보관 */
  function run(ctx, id, o) {
    const it = byId(id);
    const k = `an|${id}|${o.E}|${o.ci || ''}|${o.eye || ''}|${o.setback == null ? '' : o.setback}${it && it.dyn ? '|' + it.dyn(o, ctx) : ''}`;
    return ctx.memo(k, () => {
      try {
        const all = id === 'strategy' ? Object.fromEntries(['views', 'landscape', 'noise', 'wind', 'slope', 'hydrology'].map((x) => [x, run(ctx, x, o)])) : null;
        return it.fn(ctx, o, all);
      } catch (e) { console.error(id, e); return { ...none([]), notes: ['계산 중 오류: ' + e.message] }; }
    });
  }

  return { LIST, CATS, byId, run, terrain, contourSet, autoCI, walkNet, prevailing, WALK };
})();
