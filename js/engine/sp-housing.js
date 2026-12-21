/* 공동주택 동 배치 (판상형 · 계단실형)
 *  격자 칸마다 정해진 최대 층수(일조·채광·이격·높이 제한) 위에 동(깊이 D의 띠)을 남쪽부터 배치한다.
 *  - 동 = 모듈(세대 + 코어 + 세대)을 이어 붙인 띠. 모듈마다 층수가 다를 수 있음(계단형)
 *  - 동 사이 거리: 건축법 시행령 제86조 제3항 제2호(인동 간격) — 남쪽 동이 낮으면 0.4H(높은 동)/0.5H(낮은 동), 아니면 0.5H
 *  - 같은 띠의 동끼리는 붙이거나 측벽 간격 4m 이상
 *  - 건축면적·용적률 한도를 넘으면 층수가 적은 모듈부터 빼고, 높은 모듈부터 층을 줄임
 *  좌표: 격자(u,v) 로컬 m, v가 북쪽에 가까운 축. 결과는 Bs.toW로 실제 좌표로 바꿔 그린다.
 */
window.AP = window.AP || {};

AP.SPHousing = (() => {
  /* 세대 타입: 전용면적 → 세대 깊이(m, 발코니 제외 외벽 기준) */
  const DEPTH = [[45, 6.8], [62, 7.2], [78, 7.4], [90, 7.6], [110, 8.4], [Infinity, 9.0]];
  const depthOf = (excl) => DEPTH.find(([a]) => excl <= a)[1];
  const WALL = 1.08; // 전용 → 벽체 포함 바닥

  /* 코어 크기: 승강기·특별피난계단(부속실) 유무 */
  function coreDims(floors, o) {
    const fh = o.fh || 2.9, risers = Math.ceil(fh / 0.175);
    const sL = 2 * 1.2 + Math.ceil(risers / 2) * 0.26 + 0.4;
    const ev = floors >= 6 || (o.evFrom && floors >= o.evFrom);
    const special = floors >= 16;
    const emerg = o.tops && o.tops[floors - 1] > 31;
    const W = 2.8 + 0.4 + (ev ? 2.6 : 0) + (special || emerg ? 0.8 : 0);
    return { W, D: Math.max(sL + 0.6, 6.0), ev, special, emerg };
  }

  function layout(Bs, nmap, o) {
    const st = Bs.step;
    const keys = [...nmap.keys()].map((k) => k.split(':').map(Number));
    if (!keys.length) return null;
    const U0 = Math.min(...keys.map((k) => k[0])), U1 = Math.max(...keys.map((k) => k[0]));
    const V0 = Math.min(...keys.map((k) => k[1])), V1 = Math.max(...keys.map((k) => k[1]));
    const NU = U1 - U0 + 1, NV = V1 - V0 + 1;
    const grid = new Int16Array(NU * NV);
    for (const [k, n] of nmap) { const [u, v] = k.split(':').map(Number); grid[(v - V0) * NU + (u - U0)] = n; }
    const types = o.types.filter((t) => t.excl > 0);
    const D = Math.max(...types.map((t) => t.depth || depthOf(t.excl)));
    const nD = Math.ceil(D / st - 1e-9);
    const gapR = AP.Law.value(Bs.p, 'housing.gap') || { a: 0.5, high: 0.4, low: 0.5, sideSide: 4 };
    const sideCells = Math.ceil(gapR.sideSide / st - 1e-9);
    const top = (f) => (f > 0 ? o.tops[f - 1] : 0);
    const gapNeed = (Hs, Hn) => (Hs < Hn ? Math.max(gapR.high * Hn, gapR.low * Hs) : gapR.a * Hs);

    function run(coreW, coreD) {
      // 모듈 형식: 양쪽 세대(같은/다른 타입), 한쪽 세대
      const tpl = [];
      const wu = (t) => Math.max(3, (t.excl * WALL - (coreW / 2) * Math.max(0, D - coreD)) / D);
      for (let i = 0; i < types.length; i++) for (let j = i; j < types.length; j++) tpl.push({ a: types[i], b: types[j], W: wu(types[i]) + coreW + wu(types[j]) });
      for (const t of types) tpl.push({ a: t, b: null, W: t.excl * WALL / D + coreW });
      tpl.forEach((t) => { t.w = Math.ceil(t.W / st - 1e-9); t.n = t.b ? 2 : 1; });
      const memo = new Map();
      // 띠(v행부터 nD행)의 열별 최대 층수
      function row(v) {
        if (memo.has(v)) return memo.get(v);
        const f = new Int16Array(NU).fill(999);
        for (let r = 0; r < nD; r++) {
          const vv = v + r;
          if (vv > NV - 1) { f.fill(0); break; }
          for (let u = 0; u < NU; u++) f[u] = Math.min(f[u], grid[vv * NU + u]);
        }
        for (let u = 0; u < NU; u++) if (f[u] === 999) f[u] = 0;
        // 구간 최솟값(희소표)
        const lg = Math.ceil(Math.log2(NU + 1)), sp = [f];
        for (let k = 1; k <= lg; k++) { const prev = sp[k - 1], cur = new Int16Array(NU); for (let u = 0; u + (1 << k) <= NU; u++) cur[u] = Math.min(prev[u], prev[u + (1 << (k - 1))]); sp.push(cur); }
        const qmin = (a, w) => { const k = Math.floor(Math.log2(w)); return Math.min(sp[k][a], sp[k][a + w - (1 << k)]); };
        // DP: g[x] 마지막 모듈이 x에서 끝남, h[x] x까지 최대
        const g = new Float64Array(NU + 1).fill(-1), h = new Float64Array(NU + 1), from = new Array(NU + 1), hFrom = new Int32Array(NU + 1).fill(-1);
        for (let x = 1; x <= NU; x++) {
          h[x] = h[x - 1]; hFrom[x] = hFrom[x - 1];
          for (const t of tpl) {
            if (t.w > x) continue;
            const a = x - t.w;
            let fl = Math.min(qmin(a, t.w), o.cap);
            if (fl < o.minF) continue;
            const val = fl * (t.W * D - coreW * coreD * 0.7); // 전용 위주(코어 몫 감점) — 2세대 조합이 유리
            // 앞 모듈과 붙이거나(같은 동) 측벽 간격을 두고 새 동
            let best = 0, pv = null;
            if (g[a] >= 0 && g[a] > best) { best = g[a]; pv = { at: a, join: true }; }
            const b = a - sideCells;
            if (b >= 0 && h[b] > best) { best = h[b]; pv = { at: b, join: false, end: hFrom[b] }; }
            if (val + best > g[x]) { g[x] = val + best; from[x] = { t, fl, a, pv }; }
          }
          if (g[x] > h[x]) { h[x] = g[x]; hFrom[x] = x; }
        }
        // 되짚기
        const mods = [];
        let x = hFrom[NU];
        while (x > 0 && from[x]) {
          const c = from[x];
          mods.push({ u0: U0 + c.a, u1: U0 + x, tpl: c.t, floors: c.fl, join: c.pv && c.pv.join });
          if (!c.pv) break;
          x = c.pv.join ? c.pv.at : c.pv.end;
          if (x == null || x < 0) break;
        }
        mods.reverse();
        const r = { v: V0 + v, mods, H: mods.length ? top(Math.max(...mods.map((m) => m.floors))) : 0, area: mods.reduce((s, m) => s + m.tpl.W * D * m.floors, 0) };
        memo.set(v, r);
        return r;
      }
      let best = null;
      const maxStart = Math.min(NV - nD, Math.ceil(15 / st));
      for (let s0 = 0; s0 <= Math.max(0, maxStart); s0 += Math.max(1, Math.round(1 / st))) {
        const slabs = [];
        let v = s0;
        while (v + nD <= NV) {
          const r = row(v);
          if (!r.mods.length) { v++; continue; }
          if (slabs.length) {
            const pv = slabs[slabs.length - 1];
            const gap = (v - (pv.v - V0 + nD)) * st;
            if (gap < gapNeed(pv.H, r.H) - 1e-6) { v++; continue; }
          }
          slabs.push(r);
          v += nD + 1;
        }
        const res = cap(slabs.map((r) => ({ v: r.v, mods: r.mods.map((m) => Object.assign({}, m)) })));
        if (!best || res.gfa > best.gfa + 0.5 || (Math.abs(res.gfa - best.gfa) <= 0.5 && res.units > best.units)) best = res;
      }
      return best;
    }

    /* 건축면적·용적률 한도 맞추기 */
    function cap(slabs) {
      const all = () => slabs.flatMap((s) => s.mods);
      const A = (m) => (m.u1 - m.u0) * st * D;
      let ba = all().reduce((s, m) => s + A(m), 0);
      while (o.maxBA && ba > o.maxBA + 1e-6) {
        const ms = all(); if (!ms.length) break;
        const w = ms.reduce((a, m) => (m.floors < a.floors ? m : a));
        for (const s of slabs) s.mods = s.mods.filter((m) => m !== w);
        ba -= A(w);
      }
      const gfaOf = () => all().reduce((s, m) => s + A(m) * m.floors, 0);
      let gfa = gfaOf();
      while (o.maxGfa && gfa > o.maxGfa + 1e-6) {
        const ms = all(); if (!ms.length) break;
        const hi = ms.reduce((a, m) => (m.floors > a.floors || (m.floors === a.floors && A(m) < A(a)) ? m : a));
        if (hi.floors > o.minF) { hi.floors--; gfa -= A(hi); }
        else { const lo = ms.reduce((a, m) => (A(m) * m.floors < A(a) * a.floors ? m : a)); for (const s of slabs) s.mods = s.mods.filter((m) => m !== lo); gfa -= A(lo) * lo.floors; ba -= A(lo); }
      }
      // 동 나누기: 붙은 모듈끼리 한 동
      const dongs = [];
      for (const s of slabs) {
        let cur = null;
        for (const m of s.mods) {
          if (!cur || m.u0 !== cur.u1) { cur = { v0: s.v, v1: s.v + nD, mods: [], u0: m.u0, u1: m.u1 }; dongs.push(cur); }
          cur.mods.push(m); cur.u1 = m.u1;
        }
      }
      dongs.forEach((d, i) => { d.no = 101 + i; d.floors = Math.max(...d.mods.map((m) => m.floors)); d.H = top(d.floors); });
      const units = all().reduce((s, m) => s + m.tpl.n * m.floors, 0);
      const byType = {};
      for (const m of all()) for (const t of [m.tpl.a, m.tpl.b].filter(Boolean)) byType[t.name] = (byType[t.name] || 0) + m.floors;
      return { dongs: dongs.filter((d) => d.mods.length), ba: all().reduce((s, m) => s + A(m), 0), gfa: gfaOf(), units, byType, D, nD };
    }

    // 코어 크기는 층수에 따라 다르므로 두 번 맞춤
    let cd = coreDims(Math.min(o.cap, 15), o), res = run(cd.W, cd.D);
    if (res && res.dongs.length) {
      const fm = Math.max(...res.dongs.map((d) => d.floors));
      const cd2 = coreDims(fm, o);
      if (Math.abs(cd2.W - cd.W) > 0.05) { cd = cd2; res = run(cd.W, cd.D) || res; }
    }
    if (!res) return null;
    res.core = cd;
    // 모듈별 세대·코어 사각형(로컬 m)
    for (const d of res.dongs) for (const m of d.mods) {
      const x0 = m.u0 * st, y0 = d.v0 * st, Dm = res.D;
      const W = (m.u1 - m.u0) * st;
      const wa = m.tpl.b ? (W - cd.W) * (m.tpl.a.excl / (m.tpl.a.excl + m.tpl.b.excl)) : W - cd.W;
      const cx0 = x0 + wa, cx1 = cx0 + cd.W;
      m.core = [cx0, y0 + Dm - cd.D, cx1, y0 + Dm];
      m.units = [{ t: m.tpl.a, poly: [[x0, y0], [(cx0 + cx1) / 2, y0], [(cx0 + cx1) / 2, y0 + Dm - cd.D], [cx0, y0 + Dm - cd.D], [cx0, y0 + Dm], [x0, y0 + Dm]] }];
      if (m.tpl.b) m.units.push({ t: m.tpl.b, poly: [[(cx0 + cx1) / 2, y0], [x0 + W, y0], [x0 + W, y0 + Dm], [cx1, y0 + Dm], [cx1, y0 + Dm - cd.D], [(cx0 + cx1) / 2, y0 + Dm - cd.D]] });
      else m.units[0].poly = [[x0, y0], [x0 + W, y0], [x0 + W, y0 + Dm - cd.D], [cx0, y0 + Dm - cd.D], [cx0, y0 + Dm], [x0, y0 + Dm]];
      m.rect = [x0, y0, x0 + W, y0 + Dm];
    }
    return res;
  }

  return { layout, depthOf, coreDims, WALL };
})();
