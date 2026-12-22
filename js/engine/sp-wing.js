/* 도로변 꺾임 판 — 넓은 도로에서 시작하는 배치(주상복합·오피스텔 대안)
 *  순서: ① 가장 넓은 도로 쪽 건축선에 첫 열을 붙인다
 *        ② 도로변이 상업지역 띠면 첫 열+복도가 그 폭 안에 들도록 세대 깊이를 조절해 본다
 *        ③ 뒷열은 정북·채광 높이가 허용하는 자리에만 놓는다(북쪽은 비게 됨)
 *        ④ 꺾이는 곳에 주 코어, 먼 끝에 둘째 계단 ⑤ 날개는 남향 편복도 또는 중복도, 법규선에서 멈춘다
 *        ⑥ 층수는 높이 한도가 아니라 용적률(용도지역별 몫·주거 상한)에서 역산한다
 *  모든 치수는 격자 칸에 맞춘다. 결과의 세대·복도 직사각형을 층 평면(AP.SPFloor)이 그대로 쓴다.
 */
window.AP = window.AP || {};

AP.SPWing = (() => {
  const CORR = 1.8, STAIR = 3.2, MIN_DEPTH = 4.8;

  /* 도로 쪽에서 본 좌표: s = 도로에서 안쪽으로, t = 도로와 나란히 */
  function frame(Bs, A) {
    const E = Bs.E, rd = Bs.rd, w = (e) => (rd[e.i].road ? +rd[e.i].w || 0 : 0);
    const e = E.reduce((a, x) => (w(x) > w(a) + 0.5 || (Math.abs(w(x) - w(a)) <= 0.5 && x.L > a.L) ? x : a));
    const o = Bs.toL(0, 0), q = Bs.toL(-e.out[0], -e.out[1]), nu = q[0] - o[0], nv = q[1] - o[1];
    const byU = Math.abs(nu) >= Math.abs(nv), sg = (byU ? nu : nv) > 0 ? 1 : -1;
    const st0 = (c) => (byU ? [sg * c.iu, c.iv] : [sg * c.iv, c.iu]);
    let S0 = Infinity, S1 = -Infinity, T0 = Infinity, T1 = -Infinity;
    for (const x of A) { const [s, t] = st0(x.c); S0 = Math.min(S0, s); S1 = Math.max(S1, s); T0 = Math.min(T0, t); T1 = Math.max(T1, t); }
    const NS = S1 - S0 + 1, NT = T1 - T0 + 1, grid = new Array(NS * NT).fill(null);
    for (const x of A) { const [s, t] = st0(x.c); grid[(s - S0) * NT + t - T0] = x; }
    // (s, t) 칸 직사각형 → 격자 칸 직사각형 [iu0, iv0, iu1, iv1)
    const cellR = ([s0, t0, s1, t1]) => {
      const a = sg > 0 ? s0 + S0 : -(s1 - 1 + S0), b = sg > 0 ? s1 + S0 : -(s0 + S0) + 1;
      return byU ? [a, t0 + T0, b, t1 + T0] : [t0 + T0, a, t1 + T0, b];
    };
    // t가 커지는 쪽이 남쪽인 정도(1 = 정남)
    const z = Bs.toW(0, 0), k = byU ? Bs.toW(0, 1) : Bs.toW(1, 0), southT = -(k[1] - z[1]);
    return { e, w: w(e), NS, NT, grid, cellR, southT };
  }
  const prefix = (NS, NT, f) => {
    const P = new Int32Array((NS + 1) * (NT + 1));
    for (let s = 0; s < NS; s++) for (let t = 0; t < NT; t++) P[(s + 1) * (NT + 1) + t + 1] = f(s * NT + t) + P[s * (NT + 1) + t + 1] + P[(s + 1) * (NT + 1) + t] - P[s * (NT + 1) + t];
    return ([s0, t0, s1, t1]) => (s0 < 0 || t0 < 0 || s1 > NS || t1 > NT || s1 <= s0 || t1 <= t0 ? 0 : P[s1 * (NT + 1) + t1] - P[s0 * (NT + 1) + t1] - P[s1 * (NT + 1) + t0] + P[s0 * (NT + 1) + t0]);
  };
  const areaOf = (r) => (r[2] - r[0]) * (r[3] - r[1]);

  /* o: { cand, pod, podZ(저층부 지역별 연면적), capZ, resZ, baZ, unitA(바닥), depth, coreA, maxN, stairs } → 가장 좋은 판 */
  function layout(Bs, o) {
    const st = Bs.step, cellA = st * st, A = o.cand.filter((x) => x.n > o.pod);
    if (!A.length) return null;
    const G = frame(Bs, A), { NS, NT, grid } = G, cl = (m) => Math.ceil(m / st - 1e-6);
    const zk = (x) => (o.capZ['*'] != null ? '*' : x.c.z), zones = [...new Set(A.map(zk))];
    if (zones.some((z) => o.capZ[z] == null)) return null;
    const Zp = zones.map((z) => prefix(NS, NT, (i) => (grid[i] && zk(grid[i]) === z ? 1 : 0)));
    const com = prefix(NS, NT, (i) => (grid[i] && (AP.zoneByCode(grid[i].c.z) || {}).group === '상업' ? 1 : 0));
    const c = cl(CORR), dw = Math.max(cl(MIN_DEPTH), Math.round(o.depth / st)), ss = cl(STAIR);
    const uw = (d) => o.unitA / (d * st) / st; // 세대 폭(칸, 소수)
    const maxN = Math.min(o.maxN, Math.max(...A.map((x) => x.n)));
    const sunny = G.southT >= 0 ? 1 : -1, bothSides = Math.abs(G.southT) < 0.4;
    let best = null;
    for (let N = maxN; N > o.pod; N--) {
      const F1 = N - o.pod, ok = prefix(NS, NT, (i) => (grid[i] && grid[i].n >= N ? 1 : 0)), full = (r) => ok(r) === areaOf(r) && areaOf(r) > 0;
      for (let s0 = 0; s0 <= Math.ceil(3 / st); s0++) {
        const deps = [dw];
        { // 상업지역 띠 폭에 맞춘 깊이
          let m = -1, hit = 0; for (let t = 0; t < NT; t++) { let k = 0; while (com([s0 + k, t, s0 + k + 1, t + 1])) k++; if (k) { hit++; m = m < 0 ? k : Math.min(m, k); } }
          if (hit > NT * 0.6 && m - c >= cl(MIN_DEPTH) && m - c < dw) deps.push(m - c);
        }
        for (const d1 of deps) {
          const D1 = d1 + c, s1 = s0 + D1, w1 = uw(d1), w2 = uw(dw);
          // 첫 열: 가장 긴 구간
          let ra = 0, rb = 0; for (let t = 0; t < NT;) { if (!full([s0, t, s1, t + 1])) { t++; continue; } let e = t; while (e < NT && full([s0, e, s1, e + 1])) e++; if (e - t > rb - ra) { ra = t; rb = e; } t = e; }
          const nMax = Math.floor((rb - ra) / w1 + 1e-6);
          for (let nF = nMax; nF >= Math.max(2, nMax - 2); nF--) {
            const LF = Math.min(rb - ra, Math.ceil(nF * w1 - 1e-6));
            for (const a of new Set([ra, rb - LF])) {
              const b = a + LF, cx = Math.ceil(o.coreA / cellA / dw - 1e-9);
              const slots = (from, dir, lim) => { // 뒷열: 코어·날개 옆에서 바깥으로 세대를 놓음
                const out = []; for (let i = 0; i < 12; i++) { const p = from + dir * Math.round(i * w2), q = from + dir * Math.round((i + 1) * w2); const r = dir > 0 ? [s1, p, s1 + dw, q] : [s1, q, s1 + dw, p]; if ((dir > 0 ? q > lim : q < lim) || !full(r)) { // 남는 폭이 원룸 하나(3.4m)는 되면 작은 세대로 채움
                    for (let k = Math.min(Math.round(w2), Math.abs(lim - p)); k >= cl(3.4); k--) { const z = dir > 0 ? [s1, p, s1 + dw, p + k] : [s1, p - k, s1 + dw, p]; if (full(z)) { z.small = true; out.push(z); break; } }
                    break; } out.push(r); } return out;
              };
              const sides = bothSides ? [1, -1] : [sunny];
              const tryPlan = (type, sd, lo, hi, core, wing) => {
                // lo~hi: 코어·날개가 차지하는 t 범위. 둘째 계단은 더 먼 끝(안 되면 다른 끝)
                const ends = [[a, -1, lo - a], [b, 1, b - hi]].sort((p, q) => q[2] - p[2]);
                let st2 = null, la = a, lb = b;
                for (const [t, dir, len] of ends) {
                  const r = dir < 0 ? [s1, t, s1 + dw, t + ss] : [s1, t - ss, s1 + dw, t];
                  if (len >= ss && full(r)) { st2 = { r, end: dir }; if (dir < 0) la = a + ss; else lb = b - ss; break; }
                }
                const back = [...slots(lo, -1, la), ...slots(hi, 1, lb)];
                if (!st2 && o.stairs > 1 && !(wing && wing.stair)) return;
                const rects = [[s0, a, s1, b], core, ...(st2 ? [st2.r] : []), ...back, ...(wing ? wing.parts : [])];
                // 코어가 날개 안(중복도)이면 넓이를 두 번 세지 않음
                const zr = zones.map(() => 0); for (const r of rects) { if (wing && r === core && wing.coreIn) continue; Zp.forEach((f, i) => { zr[i] += f(r) * cellA; }); }
                const plate = zr.reduce((p, q) => p + q, 0);
                let tot = 0;
                for (let i = 0; i < zones.length; i++) {
                  const z = zones[i], g = zr[i] * F1;
                  if (zr[i] > o.baZ[z] + 1e-6 || (o.podZ[z] || 0) + g > o.capZ[z] + 1e-6 || (o.resZ && o.resZ[z] != null && g > o.resZ[z] + 1e-6)) return;
                  tot += g;
                }
                const nW = wing ? wing.S.length + wing.N.length : 0, n = nF + back.length + nW;
                const sunW = wing ? (bothSides ? nW * 0.5 : wing.S.length) : 0, front = bothSides ? (faceS(G, Bs) ? nF : back.length) : (nF + back.length) * 0.5;
                const q = 0.6 * (sunW + front) / n + 0.15 * n * o.unitA / Math.max(1, plate - o.coreA);
                const util = tot / o.room, score = util + 0.35 * q - (back.length || nW ? 0 : 0.05);
                if (!best || score > best.score + 1e-9) best = { score, util, N, F1, plate, n, nF, d1, dw, s0, a, b, s1, core, st2, back, wing, type, zr: Object.fromEntries(zones.map((z, i) => [z, zr[i]])), trim: d1 < dw };
              };
              // 날개 없음: 코어를 뒷열 가운데 부근에
              for (let t = a; t + cx <= b; t += 2) { const r = [s1, t, s1 + dw, t + cx]; if (full(r)) tryPlan('I', 1, t, t + cx, r, null); }
              for (const sd of sides) for (const dbl of [false, true]) {
                const Wc = dw + c + (dbl ? dw : 0), lc = Math.ceil(o.coreA / cellA / dw - 1e-9);
                for (let t = a; t + Wc <= b; t += 2) {
                  // sd > 0: 세대가 t가 큰 쪽(남)
                  const uS = sd > 0 ? [t + Wc - dw, t + Wc] : [t, t + dw], cr = sd > 0 ? [t + Wc - dw - c, t + Wc - dw] : [t + dw, t + dw + c], uN = dbl ? (sd > 0 ? [t, t + dw] : [t + Wc - dw, t + Wc]) : null;
                  let core = null, lo = t, hi = t + Wc;
                  if (!dbl) { core = sd > 0 ? [s1, t - cx, s1 + dw, t] : [s1, t + Wc, s1 + dw, t + Wc + cx]; if (core[1] < a || core[3] > b || !full(core)) continue; lo = Math.min(lo, core[1]); hi = Math.max(hi, core[3]); }
                  else core = [s1, uN[0], s1 + lc, uN[1]];
                  for (let k = 1; k <= 14; k++) {
                    const Lu = Math.ceil(k * w2 - 1e-6), es = k >= 3 ? ss : 0, L = Lu + es;
                    if (dbl && L < lc) continue;
                    const box = [s1, t, s1 + L, t + Wc]; if (!full(box)) break;
                    const row = (from, to, tt) => { const m = Math.floor((to - from) / w2 + 1e-6), out = []; for (let i = 0; i < m; i++) out.push([from + Math.round(i * (to - from) / m), tt[0], from + Math.round((i + 1) * (to - from) / m), tt[1]]); return out; };
                    const S = row(s1, s1 + Lu, uS), Nn = dbl ? row(s1 + lc, s1 + Lu, uN) : [];
                    // 끝 계단: 편복도는 세대 줄 끝, 중복도는 북쪽 줄 끝
                    const eR = es ? [s1 + Lu, (dbl ? uN : uS)[0], s1 + L, (dbl ? uN : uS)[1]] : null;
                    // 중복도 끝: 계단 맞은편 남쪽 줄 자투리는 짓지 않음
                    const nc = [Math.min(cr[0], uN ? uN[0] : cr[0]), Math.max(cr[1], uN ? uN[1] : cr[1])];
                    const parts = dbl && es ? [[s1, t, s1 + Lu, t + Wc], [s1 + Lu, nc[0], s1 + L, nc[1]]] : [box];
                    tryPlan(dbl ? 'D' : 'S', sd, lo, hi, core, { box, parts, S, N: Nn, corr: [s1, cr[0], s1 + L, cr[1]], stair: eR, dbl, coreIn: dbl, sd });
                  }
                }
              }
            }
          }
        }
      }
    }
    if (!best) return null;
    const B = best, M = (r) => G.cellR(r), m = (r) => M(r).map((v) => v * st);
    const front = []; for (let i = 0; i < B.nF; i++) front.push([B.s0, B.a + Math.round(i * (B.b - B.a) / B.nF), B.s0 + B.d1, B.a + Math.round((i + 1) * (B.b - B.a) / B.nF)]);
    const rects = [[B.s0, B.a, B.s1, B.b], B.core, ...(B.st2 ? [B.st2.r] : []), ...B.back, ...(B.wing ? B.wing.parts : [])];
    const set = new Set(), cells = [];
    for (const [p, q, r, s] of rects) for (let i = p; i < r; i++) for (let j = q; j < s; j++) { const k = i * NT + j; if (!set.has(k)) { set.add(k); cells.push(grid[k]); } }
    const units = [...front, ...B.back, ...(B.wing ? [...B.wing.S, ...B.wing.N] : [])].map((r) => m(r));
    return Object.assign(B, { G, cells, units, corrs: [m([B.s0 + B.d1, B.a, B.s1, B.b]), ...(B.wing ? [m(B.wing.corr)] : [])], coreR: M(B.core),
      stairR: [...(B.st2 ? [M(B.st2.r)] : []), ...(B.wing && B.wing.stair ? [M(B.wing.stair)] : [])], hN: Math.min(...cells.map((x) => x.n)), len: (B.b - B.a) * st, frontDep: B.d1 * st, dep: B.dw * st, fill: B.back.filter((r) => r.small).length, wingLen: B.wing ? (B.wing.box[2] - B.wing.box[0]) * st : 0 });
  }
  const faceS = (G, Bs) => G.e.out[1] < 0;

  return { layout, frame, CORR, STAIR };
})();
