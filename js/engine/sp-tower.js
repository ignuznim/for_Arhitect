/* 공동주택 동 배치 (십자형 탑상 · 판상 결합)
 *  동 = 코어 하나의 네 면에 붙인 날개(세대 하나씩). 층당 4세대 이하라 직통계단 1개소로 됨.
 *  배치 개념(실제 계획안에서 익힌 것)
 *  - 층수는 동이 아니라 날개마다 정함: 정북 일조·높이 제한, 창이 난 면에서 경계까지 거리, 옆 동과의 거리. 모자란 날개만 낮춤
 *  - 작은 세대는 날개로 만들지 않고 남향 판상(2세대 + 별도 코어)으로 탑상 옆에 붙이거나(결합), 남는 자리에 따로 세움
 *  - 옆 땅·도로가 낮은 쪽의 동은 지반을 그 높이로 내려 높이차 불이익을 없앰
 *  - 1층은 필로티로 비움(채광·동 사이 높이에서 그 층고를 뺌)
 *  - 이웃한 두 날개를 2개 층 낮춘 자리에 끝을 물린 복층 펜트하우스를 얹고, 준 연면적은 여유 있는 날개를 올려 채움
 *  좌표: 격자(u,v) 로컬 m. 동 → 모듈(날개·코어). 모듈은 f0층부터 floors층까지 있음.
 */
window.AP = window.AP || {};

AP.SPTower = (() => {
  const WALL = 1.08, SLAB_D = 7.2;
  const widthOf = (excl) => (excl <= 62 ? 7.2 : excl <= 90 ? 8.2 : 9.0); // 날개 폭
  const DIR = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const area = (r) => (r[2] - r[0]) * (r[3] - r[1]);
  const poly = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];

  /* o: tops, cap, minF(주택 최소 층수), types, maxBA, maxGfa, fh0, pil(1층 필로티), combo(판상 결합·단독 판상),
        nAt(iu, iv, g) 지반을 g m 내렸을 때 칸의 층수, lightK(u, v), lows: 내려 볼 지반 깊이[], levelAt(변 번호) 그 변 바깥 땅의 높이(우리 대지 기준) */
  function layout(Bs, nmap, o) {
    const st = Bs.step, types = o.types.filter((t) => t.excl > 0).slice().sort((a, b) => b.excl - a.excl);
    if (!types.length || !nmap.size) return null;
    const gr = AP.Law.value(Bs.p, 'housing.gap') || {}, gA = gr.a || 0.5, gMin = gr.sideWin || 8, gSide = gr.sideSide || 4;
    const pil = o.pil ? 1 : 0, minF = o.minF + pil, less = pil ? o.fh0 : 0;
    const topL = (n) => (n > 0 ? o.tops[n - 1] - less : 0); // 채광·동 사이 거리에 쓰는 높이(필로티 층고 제외)
    const floorsAt = (h) => { let n = 0; while (n < o.cap && topL(n + 1) <= h + 1e-6) n++; return n; };

    // 칸 격자(지반 높이별)
    let U0 = Infinity, U1 = -Infinity, V0 = Infinity, V1 = -Infinity;
    const ks = [...nmap.keys()].map((k) => { const [u, v] = k.split(':').map(Number); U0 = Math.min(U0, u); U1 = Math.max(U1, u); V0 = Math.min(V0, v); V1 = Math.max(V1, v); return [u, v]; });
    const NU = U1 - U0 + 1, NV = V1 - V0 + 1, Gs = [0, ...(o.lows || [])];
    const grids = Gs.map((g) => { const a = new Int16Array(NU * NV); for (const [u, v] of ks) a[(v - V0) * NU + u - U0] = g ? o.nAt(u, v, g) : nmap.get(u + ':' + v); return a; });
    const minN = (r, gi) => {
      const a = Math.floor(r[0] / st + 1e-6) - U0, b = Math.ceil(r[2] / st - 1e-6) - U0, c = Math.floor(r[1] / st + 1e-6) - V0, d = Math.ceil(r[3] / st - 1e-6) - V0;
      if (a < 0 || c < 0 || b > NU || d > NV) return 0;
      const grid = grids[gi]; let m = 999;
      for (let v = c; v < d; v++) for (let u = a; u < b; u++) { const x = grid[v * NU + u]; if (x < m) { m = x; if (!m) return 0; } }
      return m;
    };
    const o0 = Bs.toW(0, 0), dirW = DIR.map(([a, b]) => { const q = Bs.toW(a, b); return [q[0] - o0[0], q[1] - o0[1]]; });
    const R = Bs.lightRing;
    /* q에서 d 방향으로 경계(도로는 중심선)까지 거리와 그 변 바깥 땅의 높이 */
    const ray = (q, d) => {
      let m = Infinity, e = -1;
      for (let i = 0; i < R.length; i++) {
        const a = R[i], b = R[(i + 1) % R.length], ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
        if (Math.abs(den) < 1e-9) continue;
        const wx = a[0] - q[0], wy = a[1] - q[1], t = (wx * ey - wy * ex) / den, s = (wx * d[1] - wy * d[0]) / den;
        if (t >= -1e-6 && s >= -1e-9 && s <= 1 + 1e-9 && t < m) { m = t; e = i; }
      }
      return [m, e];
    };
    /* 벽면(방향 k)에서 허용되는 높이: 거리 × 배수 − 높이차의 절반(우리 땅이 더 높을 때 평균 지표면) */
    const wallH = (r, k, lk, g) => {
      const [dx, dy] = DIR[k], p0 = dx ? [dx > 0 ? r[2] : r[0], r[1]] : [r[0], dy > 0 ? r[3] : r[1]], p1 = dx ? [p0[0], r[3]] : [r[2], p0[1]];
      const n = Math.max(2, Math.ceil(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2));
      let h = Infinity, d = Infinity, dl = 0;
      for (let i = 0; i <= n; i++) {
        const [t, e] = ray(Bs.toW(p0[0] + (p1[0] - p0[0]) * i / n, p0[1] + (p1[1] - p0[1]) * i / n), dirW[k]);
        const lv = Math.min(0, o.levelAt(e) + g), x = t * lk + lv / 2;
        if (x < h) { h = x; d = t; dl = lv; }
      }
      return { h, d, dl };
    };

    // ── 동 모양 ──
    const big = types[0], small = types[types.length - 1], sm = small.excl <= 75 ? small : null;
    const bySouth = [0, 1, 2, 3].sort((a, b) => dirW[a][1] - dirW[b][1]), kS = bySouth[0];
    const C = Math.max(8.2, ...types.map((t) => widthOf(t.excl)));
    const wingRect = (cx, cy, k, t) => {
      const w = widthOf(t.excl), L = t.excl * WALL / w, [dx, dy] = DIR[k], h = C / 2;
      return dx ? [dx > 0 ? cx + h : cx - h - L, cy - w / 2, dx > 0 ? cx + h + L : cx - h, cy + w / 2] : [cx - w / 2, dy > 0 ? cy + h : cy - h - L, cx + w / 2, dy > 0 ? cy + h + L : cy - h];
    };
    const SC = { W: 5.8, D: 6.2 };
    /* 판상: 남쪽(kS) 앞면, 뒤쪽 가운데 코어. (ax, f) 축에서 along = 길이 방향 */
    const slabAt = (s0, f0) => { // s0: 길이 방향 시작, f0: 앞면 위치(남쪽 끝)
      const L = 2 * sm.excl * WALL / SLAB_D, [dx, dy] = DIR[kS], sg = dx || dy; // sg: 앞면이 +쪽이면 1
      const mk = (a0, a1, b0, b1) => { const lo = sg > 0 ? f0 - b1 : f0 + b0, hi = sg > 0 ? f0 - b0 : f0 + b1; return dx ? [lo, a0, hi, a1] : [a0, lo, a1, hi]; };
      const m = s0 + L / 2;
      return { r: mk(s0, s0 + L, 0, SLAB_D), core: mk(m - SC.W / 2, m + SC.W / 2, SLAB_D, SLAB_D + SC.D), us: [mk(s0, m, 0, SLAB_D), mk(m, s0 + L, 0, SLAB_D)], L };
    };
    const tpls = [];
    const allOf = (t) => [t, t, t, t];
    if (o.combo) {
      const bigs = types.filter((t) => t !== sm || types.length === 1);
      for (const t of bigs) tpls.push({ T: allOf(t) });
      for (let i = 0; i < bigs.length; i++) for (let j = i + 1; j < bigs.length; j++) { const a = []; bySouth.forEach((k, q) => { a[k] = q < 2 ? bigs[i] : bigs[j]; }); tpls.push({ T: a }); }
      if (sm) { const sides = [(kS + 1) % 4, (kS + 3) % 4]; for (const k of sides) tpls.push({ T: allOf(big), slab: k }); tpls.push({ free: 1 }, { free: 2 }); }
    } else {
      for (const t of types) tpls.push({ T: allOf(t) });
      for (let i = 0; i < types.length; i++) for (let j = i + 1; j < types.length; j++) { const a = []; bySouth.forEach((k, q) => { a[k] = q < 2 ? types[i] : types[j]; }); tpls.push({ T: a }); }
    }

    // ── 자리 후보 ──
    const stride = Math.max(st, 1.5, Math.sqrt(nmap.size * st * st / 1200)), cand = [];
    const lim = (r, faces, gi, nc) => { // 창이 난 면들(faces)로 본 단독 층수
      const g = Gs[gi], n1 = Math.min(minN(r, gi), nc, o.cap); if (n1 < minF) return null;
      const lk = o.lightK((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
      let w = null; if (lk) for (const f of faces) { const x = wallH(r, f, lk, g); if (!w || x.h < w.h) w = x; }
      const n2 = w ? floorsAt(w.h) : 80, n = Math.min(n1, n2);
      return n < minF ? null : { n, ld: w ? w.d : null, dl: w ? w.dl : 0, by: n2 < n1 ? 'light' : 'env' };
    };
    const addSlab = (ws, cores, s, gi) => {
      const cn = minN(s.core, gi); if (cn < minF) return false;
      const x = lim(s.r, [kS, (kS + 2) % 4], gi, cn); if (!x) return false;
      cores.push({ r: s.core, of: [ws.length], slab: true }); ws.push(Object.assign(x, { slab: true, t: sm, r: s.r, us: s.us, A: area(s.r), k: kS })); return true;
    };
    for (let gi = 0; gi < Gs.length; gi++) for (let cy = V0 * st + C / 2; cy < (V1 + 1) * st; cy += stride) for (let cx = U0 * st + C / 2; cx < (U1 + 1) * st; cx += stride) {
      if (gi && !o.nearLow(cx, cy, Gs[gi])) continue;
      const core = [cx - C / 2, cy - C / 2, cx + C / 2, cy + C / 2], nc = minN(core, gi);
      for (const T of tpls) {
        const ws = [], cores = [];
        if (T.free) {
          const ax = DIR[kS][0] ? cy : cx, fr = DIR[kS][0] ? cx : cy; let s0 = ax, ok = true;
          for (let i = 0; i < T.free && ok; i++) { const s = slabAt(s0, fr); ok = addSlab(ws, cores, s, gi); s0 += s.L; }
          if (!ok) continue;
          const b = ws.reduce((a, w) => [Math.min(a[0], w.r[0]), Math.min(a[1], w.r[1]), Math.max(a[2], w.r[2]), Math.max(a[3], w.r[3])], [1e9, 1e9, -1e9, -1e9]);
          cand.push({ cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, gi, ws, cores, free: true });
          continue;
        }
        if (nc < minF) continue;
        cores.push({ r: core, of: [], hub: true });
        for (let k = 0; k < 4; k++) {
          if (T.slab === k) continue;
          const r = wingRect(cx, cy, k, T.T[k]), x = lim(r, [k, (k + 1) % 4, (k + 3) % 4], gi, nc);
          if (x) { cores[0].of.push(ws.length); ws.push(Object.assign(x, { k, t: T.T[k], r, A: area(r) })); }
        }
        if (T.slab != null) {
          if (ws.length < 3) continue;
          const [dx, dy] = DIR[T.slab], pos = dx + dy > 0, L = 2 * sm.excl * WALL / SLAB_D, ax = dx ? cx : cy;
          const f = DIR[kS][0] ? cx + DIR[kS][0] * C / 2 : cy + DIR[kS][1] * C / 2;
          if (!addSlab(ws, cores, slabAt(pos ? ax + C / 2 : ax - C / 2 - L, f), gi)) continue;
        } else if (ws.length < 3) continue;
        cand.push({ cx, cy, gi, ws, cores });
      }
    }
    if (!cand.length) return null;
    for (const c of cand) { c.A = c.ws.reduce((a, w) => a + w.A, 0) + c.cores.reduce((a, x) => a + area(x.r), 0); c.nu = c.ws.reduce((a, w) => a + (w.slab ? 2 : 1), 0); c.ns = c.ws.reduce((a, w) => a + (w.slab ? 2 : 0), 0); c.rad = Math.max(...[...c.ws, ...c.cores].map(({ r }) => Math.max(r[2] - c.cx, c.cx - r[0], r[3] - c.cy, c.cy - r[1]))); }

    /* 두 부분 사이에서 허용되는 층수: 마주 보면 거리/배수, 엇갈리면 최소 거리만(어기면 0) */
    const pairN = (a, b, sa, sb) => {
      const du = Math.max(a[0] - b[2], b[0] - a[2]), dv = Math.max(a[1] - b[3], b[1] - a[3]);
      if (du > -0.01 && dv > -0.01) return Math.hypot(Math.max(0, du), Math.max(0, dv)) >= gMin - 1e-6 ? 99 : 0;
      const d = Math.max(du, dv);
      if (sa && sb && (DIR[kS][0] ? dv : du) === d) return d >= gSide ? 99 : 0; // 판상 측벽끼리
      return d < gMin ? 0 : d / gA;
    };
    // 지반이 다른 두 동: 낮은 쪽에서 본 높이로 비교
    const pairF = (h, up) => (h === 99 ? 99 : h === 0 ? 0 : floorsAt(h - up));
    /* 후보 c와 동 q 사이의 제약: c 날개별 층수, q 날개별 층수 */
    const relate = (c, q) => { const m = q.rc || (q.rc = new Map()); let r = m.get(c); if (r === undefined) m.set(c, r = relate0(c, q)); return r; };
    const relate0 = (c, q) => {
      const far = c.rad + q.rad + topL(o.cap) * gA + 1; if (Math.abs(q.cx - c.cx) > far && Math.abs(q.cy - c.cy) > far) return null;
      const g = Gs[c.gi] - Gs[q.gi], uc = Math.max(0, -g), uq = Math.max(0, g); // c가 높으면 c 높이에 더함
      const a = c.ws.map(() => 99), b = q.ws.map(() => 99);
      const put = (ra, rb, sa, sb, ia, ib) => { const h = pairN(ra, rb, sa, sb); if (h === 99) return true; if (!h) return false; const na = pairF(h, uc), nb = pairF(h, uq); if (na < minF || nb < minF) return false; for (const i of ia) a[i] = Math.min(a[i], na); for (const j of ib) b[j] = Math.min(b[j], nb); return true; };
      for (let i = 0; i < c.ws.length; i++) { for (let j = 0; j < q.ws.length; j++) if (!put(c.ws[i].r, q.ws[j].r, c.ws[i].slab, q.ws[j].slab, [i], [j])) return 0; for (const x of q.cores) if (!put(c.ws[i].r, x.r, c.ws[i].slab, x.slab, [i], x.of)) return 0; }
      for (const y of c.cores) { for (let j = 0; j < q.ws.length; j++) if (!put(y.r, q.ws[j].r, y.slab, q.ws[j].slab, y.of, [j])) return 0; for (const x of q.cores) if (!pairN(y.r, x.r)) return 0; }
      return { a, b };
    };
    const coreN = (c, n) => c.cores.map((x) => Math.max(...x.of.map((i) => n[i])));
    const val = (n, c) => { let s = 0; c.ws.forEach((w, i) => { s += w.A * (n[i] - pil); }); const m = coreN(c, n); c.cores.forEach((x, i) => { s += area(x.r) * m[i]; }); return s; };
    // 고를 때의 값: 같은 동에서 혼자 너무 낮은 날개(가장 높은 날개의 40% 미만)는 연면적을 낮춰 셈
    const worth = (n, c) => { let s = 0; const m = coreN(c, n), h = Math.max(...n); c.ws.forEach((w, i) => { s += w.A * (n[i] - pil) * (!w.slab && n[i] < 0.4 * h ? 0.5 : 1); }); c.cores.forEach((x, i) => { s += area(x.r) * m[i]; }); return s; };
    const maxBA = o.maxBA || Infinity, maxG = o.maxGfa || Infinity;
    const gfaOf = (P) => P.reduce((a, q) => a + val(q.n, q.c), 0);
    const xs = cand.map((c) => c.cx), ys = cand.map((c) => c.cy), X0 = Math.min(...xs), Y0 = Math.min(...ys), XW = Math.max(1, Math.max(...xs) - X0), YW = Math.max(1, Math.max(...ys) - Y0);
    const base = cand.map((c) => ({ solo: null, c }));

    function fill(cap, d, solo) {
      const P = []; let live = base.map((x) => ({ c: x.c, n: x.c.ws.map((w) => Math.min(w.n, cap)), rel: [] })), ba = 0;
      for (const phase of o.combo && sm ? (solo ? [1] : [0, 1]) : [0]) for (let guard = 0; guard < 80; guard++) {
        const G = gfaOf(P); if (G >= maxG) break;
        const uT = P.reduce((a, q) => a + q.c.nu, 0), uS = P.reduce((a, q) => a + q.c.ns, 0);
        let pick = null;
        for (const x of live) {
          const c = x.c; if (!!c.free !== !!phase || ba + c.A > maxBA + 1e-6) continue;
          if (c.ns && !solo && (uS + c.ns) / (uT + c.nu) > 0.34) continue; // 판상(작은 세대) 비율은 1/3까지
          let loss = 0;
          for (const { q, b } of x.rel) { let ch = false; const qn = q.n.map((v, j) => { if (v > b[j]) { ch = true; return b[j]; } return v; }); if (ch) loss += worth(q.n, q.c) - worth(qn, q.c); }
          const net = worth(x.n, c) - loss; if (net <= 0) continue;
          const w = net * (1 + 0.5 * (d[0] * ((c.cx - X0) / XW - 0.5) + d[1] * ((c.cy - Y0) / YW - 0.5)));
          if (!pick || w > pick.w) pick = { w, x };
        }
        if (!pick) break;
        const x = pick.x, q = { c: x.c, n: x.n.slice() };
        for (const { q: p, b } of x.rel) p.n = p.n.map((v, j) => Math.min(v, b[j]));
        P.push(q); ba += x.c.A;
        live = live.filter((y) => {
          if (y === x) return false;
          const r = relate(y.c, q.c); if (r === 0) return false;
          if (r) { for (let i = 0; i < y.n.length; i++) if (r.a[i] < y.n[i]) y.n[i] = r.a[i]; if (r.b.some((v, j) => v < q.c.ws[j].n)) y.rel.push({ q, b: r.b }); }
          return true;
        });
      }
      return P;
    }
    const nMax = Math.max(...cand.map((c) => Math.max(...c.ws.map((w) => w.n))));
    const caps = [...new Set([1, 0.85, 0.7, 0.55].map((f) => Math.max(minF, Math.round(nMax * f))))];
    const dirs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    // 연면적이 비슷하면 동 수가 적은(땅을 비우는) 쪽
    const score = (P) => { const g = gfaOf(P), w = P.reduce((s, q) => s + worth(q.n, q.c), 0); return Math.min(g, maxG) * (0.85 + 0.15 * w / g) * (1 - 0.02 * (P.length - 1)); };
    let best = null;
    for (const cap of caps) for (const d of dirs) for (const solo of o.combo && !cand.some((c) => !c.free) ? [true] : [false]) {
      const P = fill(cap, d, solo); if (!P.length) continue;
      const w = score(P); if (!best || w > best.w + 1e-6) best = { w, P, cap };
    }
    if (!best) return null;
    let P = best.P;
    for (const q of P) q.by = q.n.map((n, i) => (n < Math.min(q.c.ws[i].n, best.cap) ? 'gap' : n < q.c.ws[i].n ? 'cap' : q.c.ws[i].by));

    // 용적률 한도: 높은 날개부터(같으면 북쪽 날개부터) 한 층씩
    const south = (w) => (w.slab ? 1 : -dirW[w.k][1]);
    while (gfaOf(P) > maxG + 1e-6) {
      let m = null; for (const q of P) q.n.forEach((n, i) => { const s = south(q.c.ws[i]); if (!m || n > m.n || (n === m.n && s < m.s - 0.01)) m = { q, i, n, s }; });
      if (m.n <= minF) { P.sort((a, b) => Math.max(...a.n) - Math.max(...b.n)); P.shift(); if (!P.length) return null; } else { m.q.n[m.i]--; m.q.by[m.i] = 'far'; }
    }
    // ── 복층 펜트하우스 ──
    const pents = o.pent ? penthouse() : 0;
    function penthouse() {
      const hubOf = (q) => q.c.cores.find((x) => x.hub), un = P.reduce((a, q) => a + q.c.ws.reduce((s, w, i) => s + (w.slab ? 2 : 1) * (q.n[i] - pil), 0), 0);
      const want = Math.max(1, Math.round(un / 100)); let made = 0;
      const opt = [];
      for (const q of P) { if (!hubOf(q)) continue;
        for (let k = 0; k < 4; k++) { const i = q.c.ws.findIndex((w) => !w.slab && w.k === k), j = q.c.ws.findIndex((w) => !w.slab && w.k === (k + 1) % 4); if (i < 0 || j < 0) continue;
          const b = Math.min(q.n[i], q.n[j]); if (b - 2 < minF || Math.abs(q.n[i] - q.n[j]) > 2) continue;
          opt.push({ q, i, j, b, w: (south(q.c.ws[i]) + south(q.c.ws[j])) * 10 + b * 0.2 - Math.abs(q.n[i] - q.n[j]) }); } }
      opt.sort((a, b) => b.w - a.w);
      for (const x of opt) { if (made >= want) break; if (x.q.pent) continue;
        const cut = (w) => { const r = w.r.slice(), [dx, dy] = DIR[w.k], L = 0.4 * (dx ? r[2] - r[0] : r[3] - r[1]); if (dx > 0) r[2] -= L; else if (dx < 0) r[0] += L; else if (dy > 0) r[3] -= L; else r[1] += L; return r; };
        x.q.n[x.i] = x.q.n[x.j] = x.b - 2; x.q.by[x.i] = x.q.by[x.j] = 'pent';
        const wi = x.q.c.ws[x.i], wj = x.q.c.ws[x.j], [lo, up] = south(wi) >= south(wj) ? [wj, wi] : [wi, wj];
        x.q.pent = { b: x.b, i: x.i, j: x.j, rects: [[cut(up), x.b - 1], [cut(lo), x.b - 1], [cut(up), x.b]], ks: [wi.k, wj.k] };
        x.q.pent.A = x.q.pent.rects.reduce((a, [r]) => a + area(r), 0); made++;
      }
      // 준 연면적을 여유 있는 날개로
      if (made && !o.noRefill) for (let guard = 0; guard < 400; guard++) {
        let m = null; const G = total();
        for (const q of P) q.c.ws.forEach((w, i) => {
          if (q.by[i] === 'pent' || q.n[i] >= w.n || q.n[i] >= best.cap) return;
          for (const p of P) if (p !== q) { const r = relate(q.c, p.c); if (r && (r.a[i] <= q.n[i])) return; }
          const s = south(w), was = q.n[i]; if (m && (was > m.was || (was === m.was && s <= m.s))) return;
          q.n[i]++; const ok = total() <= maxG + 1e-6; q.n[i]--; if (ok) m = { q, i, was, s };
        });
        if (!m) break; m.q.n[m.i]++;
      }
      return made;
    }
    function hubTop(q, xi) { const x = q.c.cores[xi], m = Math.max(...x.of.map((i) => q.n[i])); return x.hub && q.pent ? Math.max(m, q.pent.b) : m; }
    function total() { return P.reduce((a, q) => a + q.c.ws.reduce((s, w, i) => s + w.A * (q.n[i] - pil), 0) + q.c.cores.reduce((s, x, i) => s + area(x.r) * hubTop(q, i), 0) + (q.pent ? q.pent.A : 0), 0); }

    // ── 결과: 동 → 모듈 ──
    const dongs = P.map((q) => {
      const c = q.c, hub = c.cores.find((x) => x.hub), hc = hub ? [(hub.r[0] + hub.r[2]) / 2, (hub.r[1] + hub.r[3]) / 2] : [c.cx, c.cy];
      const d = { tower: true, free: !!c.free, g: Gs[c.gi], gi: c.gi, u0: hc[0] / st, u1: hc[0] / st, v0: hc[1] / st, v1: hc[1] / st, mods: [] };
      const mk = (r, x) => Object.assign({ rect: r, u0: r[0] / st, u1: r[2] / st }, x);
      c.ws.forEach((w, i) => { const co = c.cores.find((x) => x.of.includes(i));
        d.mods.push(mk(w.r, { wing: true, slab: !!w.slab, k: w.k, south: -dirW[w.k][1], east: dirW[w.k][0], hub: co.r, floors: q.n[i], ld: w.ld, dl: w.dl, by: q.by[i], tpl: { a: w.t, b: w.slab ? w.t : null, n: w.slab ? 2 : 1 }, units: (w.us || [w.r]).map((r) => ({ t: w.t, poly: poly(r) })) })); });
      if (q.pent) { const ex = Math.round(q.pent.A / WALL), t = { name: '펜트', excl: ex, pent: true };
        q.pent.rects.forEach(([r, f], i) => d.mods.push(mk(r, { wing: true, pent: true, part: i > 0, f0: f, floors: f, k: q.pent.ks[0], south: -dirW[kS][1], east: 0, hub: hub.r, by: 'pent', tpl: { a: i ? null : t, b: null, n: i ? 0 : 1 }, units: [{ t: i ? { name: i === 2 ? '펜트 위층' : '펜트', excl: ex, pent: true } : t, poly: poly(r), part: i > 0 }] }))); }
      c.cores.forEach((x, i) => d.mods.push(mk(x.r, { hubMod: true, hub4: !!x.hub, core: x.r, floors: hubTop(q, i), tpl: { a: null, b: null, n: 0 }, units: [] })));
      return d;
    });
    dongs.sort((a, b) => { const p = Bs.toW(a.u0 * st, a.v0 * st), q = Bs.toW(b.u0 * st, b.v0 * st); return Math.round((q[1] - p[1]) / 15) || p[0] - q[0]; });
    return sync({ tower: true, combo: !!o.combo, pil, minF, less, dongs, C, D: C, core: { W: C, D: C }, pents });
  }
  /* 날개가 바뀐 뒤: 코어 층수 = 붙은 날개 중 가장 높은 층, 세대 셋 미만인 탑상·코어 없는 판상은 뺌, 합계 다시 */
  function sync(L) {
    const A = (m) => area(m.rect), pil = L.pil || 0;
    for (const d of L.dongs) {
      const hub = d.mods.find((m) => m.hub4), W = d.mods.filter((m) => m.wing);
      if (hub && W.filter((m) => m.hub === hub.rect && !m.pent).length < (W.some((m) => m.slab) ? 2 : 3)) { d.mods = []; continue; }
      for (const h of d.mods.filter((m) => m.hubMod)) { const on = W.filter((m) => m.hub === h.rect); if (on.length) h.floors = Math.max(...on.map((m) => m.floors)); else h.dead = true; }
      d.mods = d.mods.filter((m) => !m.dead);
    }
    L.dongs = L.dongs.filter((d) => d.mods.some((m) => m.wing));
    L.dongs.forEach((d, i) => { d.no = 101 + i; d.floors = Math.max(...d.mods.map((m) => m.floors)); });
    const ms = L.dongs.flatMap((d) => d.mods);
    for (const m of ms) m.nf = m.floors - (m.f0 || 1) + 1 - (pil && m.wing && !m.f0 ? 1 : 0); // 용적률에 드는 층수
    L.ba = ms.reduce((a, m) => a + (m.f0 ? 0 : A(m)), 0); L.gfa = ms.reduce((a, m) => a + A(m) * m.nf, 0);
    L.units = ms.reduce((a, m) => a + m.tpl.n * m.nf, 0);
    L.byType = {}; for (const m of ms) for (const t of [m.tpl.a, m.tpl.b]) if (t) L.byType[t.name] = (L.byType[t.name] || 0) + m.nf;
    return L;
  }
  /* 코어 안: 네 날개로 통하는 ㅏ자 홀, 왼쪽 위 계단, 오른쪽 승강기 */
  const door = (c) => [c[0] + 1.4, c[1] + 2.0];
  return { layout, sync, widthOf, door, area };
})();
