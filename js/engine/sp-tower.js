/* 공동주택 동 배치 (십자형 탑상)
 *  코어 하나의 네 면에 세대를 하나씩 붙인 동(층당 4세대 이하 → 직통계단 1개소)을 놓는다.
 *  - 층수는 동이 아니라 날개마다 정함: 정북 일조·높이 제한(칸), 채광창이 난 세 면(끝·양옆)에서 대지경계까지 거리, 옆 동 날개와의 거리
 *  - 거리가 모자라면 그 날개만 낮추고, 5개 층이 안 되는 날개는 뺌(세 날개까지)
 *  - 옆 동과 창이 마주 보지 않게 엇갈리면 거리가 덜 필요하므로 자리를 바꿔 가며 연면적이 큰 조합을 찾음
 *  좌표: 격자(u,v) 로컬 m. 결과 모양은 SPHousing.layout과 같음(동 → 모듈: 날개 4 + 코어 1).
 */
window.AP = window.AP || {};

AP.SPTower = (() => {
  const WALL = 1.08;
  const widthOf = (excl) => (excl <= 62 ? 7.2 : excl <= 90 ? 8.2 : 9.0); // 날개 폭
  const DIR = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  function layout(Bs, nmap, o) {
    const st = Bs.step, types = o.types.filter((t) => t.excl > 0).slice().sort((a, b) => b.excl - a.excl);
    if (!types.length || !nmap.size) return null;
    const gr = AP.Law.value(Bs.p, 'housing.gap') || {}, gA = gr.a || 0.5, gMin = gr.sideWin || 8;
    const topH = (n) => (n > 0 ? o.tops[n - 1] : 0);
    const floorsAt = (h) => { let n = 0; while (n < o.cap && o.tops[n] <= h + 1e-6) n++; return n; };

    // 칸 격자
    let U0 = Infinity, U1 = -Infinity, V0 = Infinity, V1 = -Infinity;
    const ks = [...nmap].map(([k, x]) => { const [u, v] = k.split(':').map(Number); U0 = Math.min(U0, u); U1 = Math.max(U1, u); V0 = Math.min(V0, v); V1 = Math.max(V1, v); return [u, v, x]; });
    const NU = U1 - U0 + 1, NV = V1 - V0 + 1, grid = new Int16Array(NU * NV);
    for (const [u, v, n] of ks) grid[(v - V0) * NU + u - U0] = n;
    const minN = (r) => {
      const a = Math.floor(r[0] / st + 1e-6) - U0, b = Math.ceil(r[2] / st - 1e-6) - U0, c = Math.floor(r[1] / st + 1e-6) - V0, d = Math.ceil(r[3] / st - 1e-6) - V0;
      if (a < 0 || c < 0 || b > NU || d > NV) return 0;
      let m = 999; for (let v = c; v < d; v++) for (let u = a; u < b; u++) { const x = grid[v * NU + u]; if (x < m) { m = x; if (!m) return 0; } }
      return m;
    };
    // 방향 벡터(실제 좌표)와 남쪽 정도
    const o0 = Bs.toW(0, 0), dirW = DIR.map(([a, b]) => { const q = Bs.toW(a, b); return [q[0] - o0[0], q[1] - o0[1]]; });
    const R = Bs.lightRing;
    const ray = (q, d) => { // q에서 d 방향으로 경계(도로는 중심선)까지
      let m = Infinity;
      for (let i = 0; i < R.length; i++) {
        const a = R[i], b = R[(i + 1) % R.length], ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
        if (Math.abs(den) < 1e-9) continue;
        const wx = a[0] - q[0], wy = a[1] - q[1], t = (wx * ey - wy * ex) / den, s = (wx * d[1] - wy * d[0]) / den;
        if (t >= -1e-6 && s >= -1e-9 && s <= 1 + 1e-9 && t < m) m = t;
      }
      return m;
    };
    const wallDist = (r, k) => {
      const [dx, dy] = DIR[k], p0 = dx ? [dx > 0 ? r[2] : r[0], r[1]] : [r[0], dy > 0 ? r[3] : r[1]], p1 = dx ? [p0[0], r[3]] : [r[2], p0[1]];
      const n = Math.max(2, Math.ceil(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2));
      let m = Infinity; for (let i = 0; i <= n; i++) m = Math.min(m, ray(Bs.toW(p0[0] + (p1[0] - p0[0]) * i / n, p0[1] + (p1[1] - p0[1]) * i / n), dirW[k]));
      return m;
    };

    // 날개별 타입 조합: 모두 같은 타입 / 남쪽에 가까운 두 날개만 큰 타입
    const bySouth = [0, 1, 2, 3].sort((a, b) => dirW[a][1] - dirW[b][1]);
    const tpls = types.map((t) => [t, t, t, t]);
    for (let i = 0; i < types.length; i++) for (let j = i + 1; j < types.length; j++) { const a = []; bySouth.forEach((k, q) => { a[k] = q < 2 ? types[i] : types[j]; }); tpls.push(a); }
    const C = Math.max(8.2, ...types.map((t) => widthOf(t.excl))), coreA = C * C;
    const wingRect = (cx, cy, k, t) => {
      const w = widthOf(t.excl), L = t.excl * WALL / w, [dx, dy] = DIR[k], h = C / 2;
      return dx ? [dx > 0 ? cx + h : cx - h - L, cy - w / 2, dx > 0 ? cx + h + L : cx - h, cy + w / 2] : [cx - w / 2, dy > 0 ? cy + h : cy - h - L, cx + w / 2, dy > 0 ? cy + h + L : cy - h];
    };
    const area = (r) => (r[2] - r[0]) * (r[3] - r[1]);

    // 자리 후보: 날개마다 단독으로 가능한 층수와 정한 이유
    const stride = Math.max(st, 1.5, Math.sqrt(nmap.size * st * st / 1500));
    const cand = [];
    for (let cy = V0 * st + C / 2; cy < (V1 + 1) * st; cy += stride) for (let cx = U0 * st + C / 2; cx < (U1 + 1) * st; cx += stride) {
      const core = [cx - C / 2, cy - C / 2, cx + C / 2, cy + C / 2], nc = minN(core);
      if (nc < o.minF) continue;
      for (const T of tpls) {
        const ws = [];
        for (let k = 0; k < 4; k++) {
          const r = wingRect(cx, cy, k, T[k]), n1 = Math.min(minN(r), nc, o.cap);
          if (n1 < o.minF) continue;
          const lk = o.lightK((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
          let ld = Infinity, lf = 0;
          if (lk) for (const f of [k, (k + 1) % 4, (k + 3) % 4]) { const d = wallDist(r, f); if (d < ld) { ld = d; lf = f; } }
          const n2 = lk ? floorsAt(ld * lk) : 80, n = Math.min(n1, n2);
          if (n >= o.minF) ws.push({ k, t: T[k], r, n, A: area(r), ld, lf, by: n2 < n1 ? 'light' : 'env' });
        }
        if (ws.length >= 3) cand.push({ cx, cy, core, ws });
      }
    }
    if (!cand.length) return null;

    // 두 직사각형 사이에서 허용되는 높이: 마주 보면(투영이 겹치면) 거리/배수, 엇갈리면 최소 거리만
    const facing = (a, b) => {
      const du = Math.max(a[0] - b[2], b[0] - a[2]), dv = Math.max(a[1] - b[3], b[1] - a[3]);
      if (du > -0.01 && dv > -0.01) return Math.hypot(Math.max(0, du), Math.max(0, dv)) >= gMin ? Infinity : 0;
      const d = Math.max(du, dv);
      return d < gMin ? 0 : d / gA;
    };
    const val = (n, ws) => { let s = 0, m = 0; for (let i = 0; i < ws.length; i++) { s += ws[i].A * n[i]; if (n[i] > m) m = n[i]; } return s + m * coreA; };
    const reach = (Math.max(...cand.map((c) => Math.max(...c.ws.map((w) => Math.max(w.r[2] - c.cx, c.cx - w.r[0], w.r[3] - c.cy, c.cy - w.r[1]))))));
    // 이미 놓인 동 P에 후보 c를 더했을 때의 층수와 순증가
    function tryAdd(P, c, cap) {
      const n = c.ws.map((w) => Math.min(w.n, cap));
      let loss = 0; const cut = [];
      for (const q of P) {
        const far = 2 * reach + topH(cap) * gA;
        if (Math.abs(q.c.cx - c.cx) > far || Math.abs(q.c.cy - c.cy) > far) continue;
        const qn = q.n.slice(); let ch = false;
        for (let i = 0; i < c.ws.length; i++) for (let j = 0; j < q.c.ws.length; j++) {
          if (!qn[j]) continue;
          const h = facing(c.ws[i].r, q.c.ws[j].r); if (h === Infinity) continue;
          const m = floorsAt(h); if (m < o.minF) return null; // 이 자리는 버리고 다른 자리를 찾음
          if (n[i] > m) n[i] = m;
          if (qn[j] > m) { qn[j] = m; ch = true; }
        }
        for (let i = 0; i < c.ws.length; i++) { const h = facing(c.ws[i].r, q.c.core); if (h !== Infinity) { const m = floorsAt(h); if (m < Math.max(...qn)) return null; n[i] = Math.min(n[i], m); } }
        for (let j = 0; j < q.c.ws.length; j++) { const h = facing(q.c.ws[j].r, c.core); if (h !== Infinity) { const m = floorsAt(h); if (m < Math.max(...n)) return null; if (qn[j] > m) { qn[j] = m; ch = true; } } }
        if (facing(c.core, q.c.core) === 0) return null;
        if (ch) { loss += worth(q.n, q.c.ws) - worth(qn, q.c.ws); cut.push([q, qn]); }
      }
      if (Math.min(...n) < o.minF) return null;
      return { c, n, cut, net: worth(n, c.ws) - loss };
    }
    // 고를 때의 값: 같은 동에서 혼자 너무 낮은 날개(가장 높은 날개의 40% 미만)는 연면적을 낮춰 셈
    const worth = (n, ws) => { const m = Math.max(...n); let s = m * coreA; for (let i = 0; i < ws.length; i++) s += ws[i].A * n[i] * (n[i] < 0.4 * m ? 0.5 : 1); return s; };
    const baOf = (P) => P.reduce((a, q) => a + coreA + q.c.ws.reduce((s, w) => s + w.A, 0), 0), gfaOf = (P) => P.reduce((a, q) => a + val(q.n, q.c.ws), 0);
    const maxBA = o.maxBA || Infinity, maxG = o.maxGfa || Infinity;
    const xs = cand.map((c) => c.cx), ys = cand.map((c) => c.cy), X0 = Math.min(...xs), Y0 = Math.min(...ys), XW = Math.max(1, Math.max(...xs) - X0), YW = Math.max(1, Math.max(...ys) - Y0);
    function fill(P, cap, d) {
      for (let guard = 0; guard < 60; guard++) {
        if (gfaOf(P) >= maxG) break;
        const ba = baOf(P); let pick = null;
        for (const c of cand) {
          if (ba + coreA + c.ws.reduce((s, w) => s + w.A, 0) > maxBA + 1e-6) continue;
          const t = tryAdd(P, c, cap); if (!t || t.net <= 0) continue;
          t.w = t.net * (1 + 0.5 * (d[0] * ((c.cx - X0) / XW - 0.5) + d[1] * ((c.cy - Y0) / YW - 0.5)));
          if (!pick || t.w > pick.w) pick = t;
        }
        if (!pick) break;
        for (const [q, qn] of pick.cut) q.n = qn;
        P.push({ c: pick.c, n: pick.n });
      }
      return P;
    }
    const nMax = Math.max(...cand.map((c) => Math.max(...c.ws.map((w) => w.n))));
    const caps = [...new Set([1, 0.85, 0.7, 0.55].map((f) => Math.max(o.minF, Math.round(nMax * f))))];
    const dirs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    let best = null;
    // 연면적이 비슷하면 동 수가 적은(땅을 비우는) 쪽
    const score = (P) => { const g = gfaOf(P), w = P.reduce((s, q) => s + worth(q.n, q.c.ws), 0); return Math.min(g, maxG) * (0.85 + 0.15 * w / g) * (1 - 0.02 * (P.length - 1)); };
    const t0 = Date.now();
    for (const cap of caps) for (const d of dirs) {
      if (best && Date.now() - t0 > 2500) break;
      const P = fill([], cap, d); if (!P.length) continue;
      const w = score(P); if (!best || w > best.w + 1e-6) best = { w, P, cap };
    }
    if (!best) return null;

    // 결과: 동 → 모듈(날개·코어)
    const dongs = best.P.map((q) => {
      const c = q.c, d = { tower: true, u0: c.cx / st, u1: c.cx / st, v0: c.cy / st, v1: c.cy / st, mods: [] };
      c.ws.forEach((w, i) => d.mods.push({ wing: true, k: w.k, south: -dirW[w.k][1], rect: w.r, hub: c.core, u0: w.r[0] / st, u1: w.r[2] / st, floors: q.n[i], ld: w.ld, lf: w.lf,
        by: q.n[i] < Math.min(w.n, best.cap) ? 'gap' : q.n[i] < w.n ? 'cap' : w.by, tpl: { a: w.t, b: null, n: 1 },
        units: [{ t: w.t, poly: [[w.r[0], w.r[1]], [w.r[2], w.r[1]], [w.r[2], w.r[3]], [w.r[0], w.r[3]]] }] }));
      d.mods.push({ hubMod: true, core: c.core, rect: c.core, u0: c.core[0] / st, u1: c.core[2] / st, floors: Math.max(...q.n), tpl: { a: null, b: null, n: 0 }, units: [] });
      return d;
    });
    // 남서쪽부터 번호
    dongs.sort((a, b) => { const p = Bs.toW(a.u0 * st, a.v0 * st), q = Bs.toW(b.u0 * st, b.v0 * st); return Math.round((q[1] - p[1]) / 15) || p[0] - q[0]; });
    const L = { tower: true, dongs, D: C, C, core: { W: C, D: C } };
    // 용적률 한도: 높은 날개부터(같으면 북쪽 날개부터) 한 층씩
    for (sync(L); L.gfa > maxG + 1e-6;) {
      const ws = L.dongs.flatMap((d) => d.mods.filter((m) => m.wing));
      const m = ws.reduce((a, x) => (x.floors > a.floors || (x.floors === a.floors && x.south < a.south - 0.01) ? x : a));
      if (m.floors <= o.minF) { L.dongs.sort((a, b) => a.floors - b.floors).shift(); } else { m.floors--; m.by = 'far'; }
      sync(L);
      if (!L.dongs.length) return null;
    }
    return L;
  }
  /* 날개가 바뀐 뒤: 코어 층수 = 가장 높은 날개, 날개 셋 미만인 동은 뺌, 합계 다시 */
  function sync(L) {
    for (const d of L.dongs) { const ws = d.mods.filter((m) => m.wing), h = d.mods.find((m) => m.hubMod); if (ws.length < 3 || !h) { d.mods = []; continue; } h.floors = Math.max(...ws.map((m) => m.floors)); }
    L.dongs = L.dongs.filter((d) => d.mods.length);
    L.dongs.forEach((d, i) => { d.no = 101 + i; d.floors = Math.max(...d.mods.map((m) => m.floors)); });
    const ms = L.dongs.flatMap((d) => d.mods), A = (m) => (m.rect[2] - m.rect[0]) * (m.rect[3] - m.rect[1]);
    L.ba = ms.reduce((a, m) => a + A(m), 0); L.gfa = ms.reduce((a, m) => a + A(m) * m.floors, 0);
    L.units = ms.reduce((a, m) => a + m.tpl.n * m.floors, 0);
    L.byType = {}; for (const m of ms) if (m.tpl.a) L.byType[m.tpl.a.name] = (L.byType[m.tpl.a.name] || 0) + m.floors;
    return L;
  }
  /* 코어 안: 네 날개로 통하는 ㅏ자 홀, 왼쪽 위 계단, 오른쪽 승강기 */
  const door = (c) => [c[0] + 1.4, c[1] + 2.0];
  return { layout, sync, widthOf, door };
})();
