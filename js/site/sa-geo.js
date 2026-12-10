/* 대지 분석 스튜디오 — 기하·래스터 연산 (그리기와 무관한 순수 계산)
 *  좌표는 모두 대지 기준 로컬 미터(EPSG:5186을 원점 이동, x=동, y=북).
 *  - 자르기(정사각형), 곡선 다듬기(Chaikin)
 *  - 표고점 → 규칙 격자(보간 + 가우시안 평활), 등고선(마칭 스퀘어 + 선 잇기 + 평활)
 *  - 경사·경사 방향, 함몰 메우기(priority-flood) + D8 흐름 누적, 능선·계곡, 지형 위치 지수
 *  - 가시권(지형 + 건물 높이), 보행 네트워크 최단 거리(Dijkstra)
 */
window.AP = window.AP || {};

AP.SAGeo = (() => {
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  const centroid = (r) => {
    let a = 0, x = 0, y = 0;
    for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], f = p[0] * q[1] - q[0] * p[1]; a += f; x += (p[0] + q[0]) * f; y += (p[1] + q[1]) * f; }
    if (Math.abs(a) < 1e-9) { let sx = 0, sy = 0; for (const p of r) { sx += p[0]; sy += p[1]; } return [sx / r.length, sy / r.length]; }
    return [x / (3 * a), y / (3 * a)];
  };
  const inside = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  const lineDist = (p, pts) => { let d = Infinity; for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(p, pts[i], pts[i + 1])); return d; };
  const ringDist = (p, r) => (inside(p, r) ? 0 : lineDist(p, r.concat([r[0]])));
  const bbox = (pts) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of pts) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; } return [a, b, c, d]; };
  const len = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; };
  const bearing = (a, b) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI) + 360) % 360;
  const DIR8 = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
  const dir8 = (deg) => DIR8[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
  const rot = (deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return (q) => [q[0] * c - q[1] * s, q[0] * s + q[1] * c]; };

  /* ── 자르기: 축 정렬 사각형 [-E,E]² ── */
  function clipPoly(ring, E) {
    let out = ring;
    const edges = [[0, -E, 1], [0, E, -1], [1, -E, 1], [1, E, -1]];
    for (const [ax, v, s] of edges) {
      const inp = out; out = [];
      if (!inp.length) break;
      for (let i = 0; i < inp.length; i++) {
        const a = inp[i], b = inp[(i + 1) % inp.length];
        const ia = (a[ax] - v) * s >= 0, ib = (b[ax] - v) * s >= 0;
        if (ia) out.push(a);
        if (ia !== ib) { const t = (v - a[ax]) / (b[ax] - a[ax]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
    }
    return out.length > 2 ? out : null;
  }
  function clipLine(pts, E) {
    const res = []; let cur = [];
    const flush = () => { if (cur.length > 1) res.push(cur); cur = []; };
    for (let i = 0; i < pts.length - 1; i++) {
      let [x0, y0] = pts[i], [x1, y1] = pts[i + 1], t0 = 0, t1 = 1;
      const dx = x1 - x0, dy = y1 - y0;
      const P = [-dx, dx, -dy, dy], Q = [x0 + E, E - x0, y0 + E, E - y0];
      let ok = true;
      for (let k = 0; k < 4; k++) {
        if (P[k] === 0) { if (Q[k] < 0) { ok = false; break; } continue; }
        const r = Q[k] / P[k];
        if (P[k] < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
      }
      if (!ok) { flush(); continue; }
      const a = [x0 + dx * t0, y0 + dy * t0], b = [x0 + dx * t1, y0 + dy * t1];
      if (!cur.length) cur.push(a);
      cur.push(b);
      if (t1 < 1) flush();
    }
    flush();
    return res;
  }
  // 범위(사방 E+pad) 안에 걸치는지: 꼭짓점이 모두 밖이어도 범위를 덮는 큰 도형(용도지역·공원)을 놓치지 않게 외접 사각형 겹침으로 본다
  const near = (pts, E, pad = 0) => { const L = E + pad; if (pts.some((q) => Math.abs(q[0]) <= L && Math.abs(q[1]) <= L)) return true; const [a, b, c, d] = bbox(pts); return a <= L && c >= -L && b <= L && d >= -L; };

  /* Chaikin 곡선 다듬기 */
  function chaikin(pts, it = 2, closed = false) {
    let p = pts;
    for (let k = 0; k < it; k++) {
      if (p.length < 3) return p;
      const o = closed ? [] : [p[0]];
      const n = closed ? p.length : p.length - 1;
      for (let i = 0; i < n; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      if (!closed) o.push(p[p.length - 1]);
      p = o;
    }
    return p;
  }
  /* 점 줄이기(Douglas-Peucker) */
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const st = [[0, pts.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let m = -1, md = tol;
      for (let i = a + 1; i < b; i++) { const d = segDist(pts[i], pts[a], pts[b]); if (d > md) { md = d; m = i; } }
      if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  /* ── 표고 격자 ──
   * pts: [[x,y,z]] (공개 표고, 약 30m 원자료). 셀 cs(m)의 정규 격자로 보간한 뒤 가우시안 평활 —
   * 원자료의 계단 모양을 지우되 지형의 큰 형태는 유지한다. */
  function demGrid(pts, E, cs) {
    const n = Math.max(8, Math.round(2 * E / cs) + 1), step = 2 * E / (n - 1);
    // 1) 원자료 간격으로 묶은 거친 격자(평균)
    const bb = bbox(pts), A = Math.max(1, (bb[2] - bb[0]) * (bb[3] - bb[1]));
    const sp = Math.max(8, Math.sqrt(A / pts.length));
    const cn = Math.ceil(2 * (E + sp * 2) / sp) + 1, c0 = -(E + sp * 2);
    const sum = new Float64Array(cn * cn), cnt = new Uint32Array(cn * cn);
    for (const [x, y, z] of pts) {
      const i = Math.round((x - c0) / sp), j = Math.round((y - c0) / sp);
      if (i < 0 || j < 0 || i >= cn || j >= cn || !isFinite(z)) continue;
      sum[j * cn + i] += z; cnt[j * cn + i]++;
    }
    const C = new Float64Array(cn * cn).fill(NaN);
    for (let k = 0; k < C.length; k++) if (cnt[k]) C[k] = sum[k] / cnt[k];
    // 빈 칸은 이웃 평균으로 채우기(여러 번)
    for (let pass = 0; pass < 30; pass++) {
      let left = 0;
      const nx = C.slice();
      for (let j = 0; j < cn; j++) for (let i = 0; i < cn; i++) {
        const k = j * cn + i; if (!isNaN(C[k])) continue;
        let s = 0, c = 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= cn || jj >= cn) continue; const v = C[jj * cn + ii]; if (!isNaN(v)) { s += v; c++; } }
        if (c) nx[k] = s / c; else left++;
      }
      C.set(nx);
      if (!left) break;
    }
    const cat = (x, y) => {
      const fx = (x - c0) / sp, fy = (y - c0) / sp, i = Math.max(0, Math.min(cn - 2, Math.floor(fx))), j = Math.max(0, Math.min(cn - 2, Math.floor(fy)));
      const tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
      const v = (ii, jj) => { const z = C[jj * cn + ii]; return isNaN(z) ? 0 : z; };
      return (v(i, j) * (1 - tx) + v(i + 1, j) * tx) * (1 - ty) + (v(i, j + 1) * (1 - tx) + v(i + 1, j + 1) * tx) * ty;
    };
    // 2) 고운 격자로 이중선형 보간
    let Z = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) Z[j * n + i] = cat(-E + i * step, -E + j * step);
    // 3) 가우시안 평활(원자료 간격의 절반 정도)
    const sig = Math.max(0.8, sp * 0.45 / step);
    Z = blur(Z, n, sig);
    let lo = Infinity, hi = -Infinity; for (const z of Z) { if (z < lo) lo = z; if (z > hi) hi = z; }
    const at = (x, y) => {
      const fx = (x + E) / step, fy = (y + E) / step, i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fy)));
      const tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
      return (Z[j * n + i] * (1 - tx) + Z[j * n + i + 1] * tx) * (1 - ty) + (Z[(j + 1) * n + i] * (1 - tx) + Z[(j + 1) * n + i + 1] * tx) * ty;
    };
    return { n, step, E, Z, lo, hi, at, srcSpacing: sp, xy: (i, j) => [-E + i * step, -E + j * step] };
  }
  function blur(Z, n, sig) {
    const r = Math.ceil(sig * 2.5), w = []; let ws = 0;
    for (let k = -r; k <= r; k++) { const v = Math.exp(-k * k / (2 * sig * sig)); w.push(v); ws += v; }
    const tmp = new Float64Array(n * n), out = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let k = -r; k <= r; k++) s += Z[j * n + Math.max(0, Math.min(n - 1, i + k))] * w[k + r]; tmp[j * n + i] = s / ws; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let k = -r; k <= r; k++) s += tmp[Math.max(0, Math.min(n - 1, j + k)) * n + i] * w[k + r]; out[j * n + i] = s / ws; }
    return out;
  }

  /* ── 등고선: 마칭 스퀘어 → 교차점(변 번호) 기준으로 선 잇기 → 평활 ── */
  function contours(G, iv, opt = {}) {
    const { n, Z, step, E } = G, out = [];
    const start = Math.ceil(G.lo / iv) * iv;
    for (let lv = start; lv <= G.hi; lv += iv) {
      const L = lv + 1e-6;
      // 변 id: 가로변 h(i,j) = (j*n+i)*2, 세로변 v(i,j) = (j*n+i)*2+1
      const pt = new Map(), adj = new Map();
      const cross = (id, x0, y0, z0, x1, y1, z1) => { if (!pt.has(id)) { const t = (L - z0) / (z1 - z0); pt.set(id, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); } return id; };
      const link = (a, b) => { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); };
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
        const z00 = Z[j * n + i], z10 = Z[j * n + i + 1], z01 = Z[(j + 1) * n + i], z11 = Z[(j + 1) * n + i + 1];
        const c = (z00 > L ? 1 : 0) | (z10 > L ? 2 : 0) | (z11 > L ? 4 : 0) | (z01 > L ? 8 : 0);
        if (c === 0 || c === 15) continue;
        const x0 = -E + i * step, y0 = -E + j * step, x1 = x0 + step, y1 = y0 + step;
        const eB = () => cross((j * n + i) * 2, x0, y0, z00, x1, y0, z10);
        const eT = () => cross(((j + 1) * n + i) * 2, x0, y1, z01, x1, y1, z11);
        const eL = () => cross((j * n + i) * 2 + 1, x0, y0, z00, x0, y1, z01);
        const eR = () => cross((j * n + i + 1) * 2 + 1, x1, y0, z10, x1, y1, z11);
        const ctr = (z00 + z10 + z01 + z11) / 4 > L;
        switch (c) {
          case 1: case 14: link(eL(), eB()); break;
          case 2: case 13: link(eB(), eR()); break;
          case 3: case 12: link(eL(), eR()); break;
          case 4: case 11: link(eR(), eT()); break;
          case 6: case 9: link(eB(), eT()); break;
          case 7: case 8: link(eL(), eT()); break;
          case 5: if (ctr) { link(eL(), eT()); link(eB(), eR()); } else { link(eL(), eB()); link(eR(), eT()); } break;
          case 10: if (ctr) { link(eL(), eB()); link(eR(), eT()); } else { link(eL(), eT()); link(eB(), eR()); } break;
        }
      }
      // 선 잇기
      const used = new Set();
      const walk = (s) => {
        const ids = [s]; used.add(s);
        let cur = s;
        for (;;) { const nx = (adj.get(cur) || []).find((x) => !used.has(x)); if (nx == null) break; used.add(nx); ids.push(nx); cur = nx; }
        return ids;
      };
      for (const [id, nb] of adj) if (nb.length === 1 && !used.has(id)) { const ids = walk(id); out.push({ z: lv, pts: ids.map((k) => pt.get(k)), closed: false }); }
      for (const [id] of adj) if (!used.has(id)) { const ids = walk(id); out.push({ z: lv, pts: ids.map((k) => pt.get(k)), closed: true }); }
    }
    const it = opt.smooth == null ? 2 : opt.smooth;
    for (const c of out) { c.pts = chaikin(simplify(c.pts, step * 0.12), it, c.closed); }
    return out.filter((c) => c.pts.length > 2 && len(c.pts) > step * 2);
  }

  /* ── 지형 해석: 경사(%)·경사 방향(내리막 방위각) ── */
  function slopeAspect(G) {
    const { n, Z, step } = G, S = new Float32Array(n * n), Asp = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const zx = (Z[j * n + Math.min(n - 1, i + 1)] - Z[j * n + Math.max(0, i - 1)]) / (step * (i > 0 && i < n - 1 ? 2 : 1));
      const zy = (Z[Math.min(n - 1, j + 1) * n + i] - Z[Math.max(0, j - 1) * n + i]) / (step * (j > 0 && j < n - 1 ? 2 : 1));
      S[j * n + i] = Math.hypot(zx, zy) * 100;
      Asp[j * n + i] = ((Math.atan2(-zx, -zy) * 180 / Math.PI) + 360) % 360;  // 내리막 방향(북=0, 시계방향)
    }
    return { S, A: Asp };
  }

  /* 함몰 메우기(priority-flood) → 흐름 방향(D8) → 누적 */
  function hydro(G) {
    const { n, Z } = G, N = n * n, F = Float64Array.from(Z), done = new Uint8Array(N);
    // 이진 힙
    const hv = [], hk = [];
    const push = (k, v) => { hv.push(v); hk.push(k); let i = hv.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (hv[p] <= hv[i]) break; [hv[p], hv[i]] = [hv[i], hv[p]]; [hk[p], hk[i]] = [hk[i], hk[p]]; i = p; } };
    const pop = () => { const k = hk[0]; const lv = hv.pop(), lk = hk.pop(); if (hv.length) { hv[0] = lv; hk[0] = lk; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hv.length && hv[l] < hv[m]) m = l; if (r < hv.length && hv[r] < hv[m]) m = r; if (m === i) break; [hv[m], hv[i]] = [hv[i], hv[m]]; [hk[m], hk[i]] = [hk[i], hk[m]]; i = m; } } return k; };
    for (let i = 0; i < n; i++) for (const k of [i, (n - 1) * n + i, i * n, i * n + n - 1]) if (!done[k]) { done[k] = 1; push(k, F[k]); }
    const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
    while (hv.length) {
      const k = pop(), i = k % n, j = (k - i) / n;
      for (const [di, dj] of NB) {
        const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const q = jj * n + ii; if (done[q]) continue;
        done[q] = 1; F[q] = Math.max(F[q], F[k] + 1e-4); push(q, F[q]);
      }
    }
    const to = new Int32Array(N).fill(-1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i; let best = -1, bs = 0;
      for (const [di, dj] of NB) {
        const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const q = jj * n + ii, s = (F[k] - F[q]) / Math.hypot(di, dj);
        if (s > bs) { bs = s; best = q; }
      }
      to[k] = best;
    }
    const order = Array.from({ length: N }, (_, k) => k).sort((a, b) => F[b] - F[a]);
    const acc = new Float64Array(N).fill(1);
    for (const k of order) if (to[k] >= 0) acc[to[k]] += acc[k];
    const depth = new Float64Array(N); for (let k = 0; k < N; k++) depth[k] = F[k] - Z[k];
    return { to, acc, depth, filled: F };
  }
  /* 흐름 누적이 문턱 이상인 격자를 상류→하류 사슬(선)로 */
  function streams(G, H, thr) {
    const { n } = G, N = n * n, on = new Uint8Array(N), lines = [];
    for (let k = 0; k < N; k++) if (H.acc[k] >= thr) on[k] = 1;
    const hasUp = new Uint8Array(N); for (let k = 0; k < N; k++) if (on[k] && H.to[k] >= 0 && on[H.to[k]]) hasUp[H.to[k]] = 1;
    const seen = new Uint8Array(N);
    for (let k = 0; k < N; k++) {
      if (!on[k] || hasUp[k]) continue;
      let cur = k; const pts = []; let a = 0;
      while (cur >= 0 && on[cur]) { const i = cur % n, j = (cur - i) / n; pts.push(G.xy(i, j)); a = H.acc[cur]; if (seen[cur]) break; seen[cur] = 1; cur = H.to[cur]; }
      if (pts.length > 2) lines.push({ pts: chaikin(pts, 2), acc: a });
    }
    return lines;
  }
  /* 지형 위치 지수(주변 r 안 평균 대비 높이) — 음수가 크면 오목한 저지 */
  function tpi(G, r) {
    const { n, Z, step } = G, rc = Math.max(1, Math.round(r / step));
    // 적분 영상으로 사각 평균
    const I = new Float64Array((n + 1) * (n + 1));
    for (let j = 0; j < n; j++) { let s = 0; for (let i = 0; i < n; i++) { s += Z[j * n + i]; I[(j + 1) * (n + 1) + i + 1] = I[j * (n + 1) + i + 1] + s; } }
    const out = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - rc), b = Math.max(0, j - rc), c = Math.min(n, i + rc + 1), d = Math.min(n, j + rc + 1);
      const s = I[d * (n + 1) + c] - I[b * (n + 1) + c] - I[d * (n + 1) + a] + I[b * (n + 1) + a];
      out[j * n + i] = Z[j * n + i] - s / ((c - a) * (d - b));
    }
    return out;
  }
  /* 격자 값이 조건을 만족하는 셀들을 사각형 목록으로 (행마다 이어 붙여 요소 수를 줄임) */
  function cellRuns(G, test) {
    const { n, step, E } = G, runs = [];
    for (let j = 0; j < n; j++) {
      let s = -1;
      for (let i = 0; i <= n; i++) {
        const ok = i < n && test(j * n + i);
        if (ok && s < 0) s = i;
        if (!ok && s >= 0) { runs.push([-E + (s - 0.5) * step, -E + (j - 0.5) * step, (i - s) * step, step]); s = -1; }
      }
    }
    return runs;
  }

  /* ── 가시권: 눈높이 eye(m), 지형 + 건물(높이 h) ──
   * 1° 간격 광선마다 처음 시선을 가로막는 지점까지의 거리(열린 거리)와, 멀리 보이는 구간을 구한다. */
  function viewshed(o) {
    const { G, c, eye = 1.6, blds = [], maxD = 800, step = 5 } = o;
    // 건물 높이 래스터(셀 step)
    const E = maxD + 10, m = Math.ceil(2 * E / step), Hb = new Float32Array(m * m);
    for (const b of blds) {
      if (!b.h) continue;
      const [x0, y0, x1, y1] = bbox(b.ring);
      if (x1 < c[0] - E || x0 > c[0] + E || y1 < c[1] - E || y0 > c[1] + E) continue;
      for (let y = Math.floor((y0 - c[1] + E) / step); y <= Math.ceil((y1 - c[1] + E) / step); y++) for (let x = Math.floor((x0 - c[0] + E) / step); x <= Math.ceil((x1 - c[0] + E) / step); x++) {
        if (x < 0 || y < 0 || x >= m || y >= m) continue;
        const q = [c[0] - E + x * step, c[1] - E + y * step];
        if (inside(q, b.ring)) Hb[y * m + x] = Math.max(Hb[y * m + x], b.h);
      }
    }
    const gz = (x, y) => (G ? G.at(Math.max(-G.E, Math.min(G.E, x)), Math.max(-G.E, Math.min(G.E, y))) : 0);
    const z0 = gz(c[0], c[1]) + eye;
    const rays = [];
    for (let a = 0; a < 360; a++) {
      const t = a * Math.PI / 180, dx = Math.sin(t), dy = Math.cos(t);
      let maxAng = -Infinity, open = maxD, blocked = false, far = [];
      let segS = null;
      for (let d = step; d <= maxD; d += step) {
        const x = c[0] + dx * d, y = c[1] + dy * d;
        if (G && (Math.abs(x) > G.E || Math.abs(y) > G.E)) { open = blocked ? open : d; break; }
        const xi = Math.round((x - c[0] + E) / step), yi = Math.round((y - c[1] + E) / step);
        const hb = xi >= 0 && yi >= 0 && xi < m && yi < m ? Hb[yi * m + xi] : 0;
        const zg = gz(x, y), ztop = zg + hb;
        const angT = (ztop - z0) / d, angG = (zg + Math.min(hb, 1.6) - z0) / d;
        const vis = Math.max(angT, angG) >= maxAng;
        if (vis) { if (segS == null) segS = d; } else if (segS != null) { far.push([segS, d]); segS = null; }
        if (angT > maxAng) {
          // 높은 장애물(건물 or 시선보다 높은 지형) — 첫 차단 거리
          if (!blocked && (hb > 2 || (zg - z0) / d > 0.02) && d > 15) { open = d; blocked = true; }
          maxAng = angT;
        }
      }
      if (segS != null) far.push([segS, maxD]);
      rays.push({ a, open, far });
    }
    return { rays, z0, maxD };
  }

  /* ── 보행 네트워크 최단 거리 ── */
  // lines: 점 배열 또는 { pts, lv }(lv: 0 지상, 그 밖은 다리·지하 — 같은 층끼리만 교차점에서 잇는다)
  function walkGraph(lines) {
    const key = (q) => `${Math.round(q[0] * 2)},${Math.round(q[1] * 2)}`;
    const id = new Map(), P = [], adj = [];
    const node = (q) => { const k = key(q); let i = id.get(k); if (i == null) { i = P.length; id.set(k, i); P.push(q); adj.push([]); } return i; };
    // 선분 모으기
    const S = [];
    for (const L of lines) { const pts = Array.isArray(L) ? L : L.pts, lv = Array.isArray(L) ? 0 : (L.lv || 0); for (let i = 0; i < pts.length - 1; i++) S.push({ a: pts[i], b: pts[i + 1], lv, cut: [] }); }
    // 공간 해시로 교차 찾기(꼭짓점을 공유하지 않는 교차로·횡단 보행로 연결)
    const cs = 40, H = new Map();
    S.forEach((g, i) => {
      const x0 = Math.floor(Math.min(g.a[0], g.b[0]) / cs), x1 = Math.floor(Math.max(g.a[0], g.b[0]) / cs), y0 = Math.floor(Math.min(g.a[1], g.b[1]) / cs), y1 = Math.floor(Math.max(g.a[1], g.b[1]) / cs);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return;
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + ',' + y; (H.get(k) || H.set(k, []).get(k)).push(i); }
    });
    const seen = new Set();
    for (const arr of H.values()) for (let u = 0; u < arr.length; u++) for (let v = u + 1; v < arr.length; v++) {
      const i = arr[u], j = arr[v], pk = i < j ? i * 1e7 + j : j * 1e7 + i; if (seen.has(pk)) continue; seen.add(pk);
      const g = S[i], h = S[j]; if (g.lv !== h.lv) continue;
      const r = [g.b[0] - g.a[0], g.b[1] - g.a[1]], q = [h.b[0] - h.a[0], h.b[1] - h.a[1]], den = r[0] * q[1] - r[1] * q[0];
      if (Math.abs(den) < 1e-9) continue;
      const w = [h.a[0] - g.a[0], h.a[1] - g.a[1]], t = (w[0] * q[1] - w[1] * q[0]) / den, s2 = (w[0] * r[1] - w[1] * r[0]) / den;
      if (t <= 1e-6 || t >= 1 - 1e-6 || s2 <= 1e-6 || s2 >= 1 - 1e-6) continue;
      g.cut.push(t); h.cut.push(s2);
    }
    for (const g of S) {
      const ts = [0, ...g.cut.sort((a, b) => a - b), 1], pts = ts.map((t) => [g.a[0] + (g.b[0] - g.a[0]) * t, g.a[1] + (g.b[1] - g.a[1]) * t]);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = node(pts[i]), b = node(pts[i + 1]); if (a === b) continue;
        const d = dist(P[a], P[b]); adj[a].push([b, d]); adj[b].push([a, d]);
      }
    }
    return { P, adj };
  }
  function dijkstra(g, sources) {
    const D = new Float64Array(g.P.length).fill(Infinity);
    const hv = [], hk = [];
    const push = (k, v) => { hv.push(v); hk.push(k); let i = hv.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (hv[p] <= hv[i]) break; [hv[p], hv[i]] = [hv[i], hv[p]]; [hk[p], hk[i]] = [hk[i], hk[p]]; i = p; } };
    const pop = () => { const k = hk[0], v = hv[0]; const lv = hv.pop(), lk = hk.pop(); if (hv.length) { hv[0] = lv; hk[0] = lk; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hv.length && hv[l] < hv[m]) m = l; if (r < hv.length && hv[r] < hv[m]) m = r; if (m === i) break; [hv[m], hv[i]] = [hv[i], hv[m]]; [hk[m], hk[i]] = [hk[i], hk[m]]; i = m; } } return [k, v]; };
    for (const [k, d0] of sources) if (d0 < D[k]) { D[k] = d0; push(k, d0); }
    while (hv.length) {
      const [k, d] = pop(); if (d > D[k]) continue;
      for (const [q, w] of g.adj[k]) if (d + w < D[q]) { D[q] = d + w; push(q, d + w); }
    }
    return D;
  }

  /* 볼록 껍질 */
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (const q of p.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  /* 다각형 안쪽으로 d(m) 들이기(볼록·완만한 대지용 근사: 변을 평행 이동한 뒤 이웃 변과 교차) */
  function inset(ring, d) {
    const r = area(ring) < 0 ? ring.slice().reverse() : ring, n = r.length, out = [];
    const off = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; const nx = -dy / L * d, ny = dx / L * d; return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]]; };
    for (let i = 0; i < n; i++) {
      const [a1, b1] = off(r[(i - 1 + n) % n], r[i]), [a2, b2] = off(r[i], r[(i + 1) % n]);
      const d1 = [b1[0] - a1[0], b1[1] - a1[1]], d2 = [b2[0] - a2[0], b2[1] - a2[1]], den = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(den) < 1e-9) { out.push(b1); continue; }
      const t = ((a2[0] - a1[0]) * d2[1] - (a2[1] - a1[1]) * d2[0]) / den;
      out.push([a1[0] + d1[0] * t, a1[1] + d1[1] * t]);
    }
    return Math.abs(area(out)) > 1 && area(out) > 0 ? out : null;
  }

  return { dist, area, centroid, inside, segDist, lineDist, ringDist, bbox, len, bearing, dir8, rot, clipPoly, clipLine, near, chaikin, simplify, demGrid, blur, contours, slopeAspect, hydro, streams, tpi, cellRuns, viewshed, walkGraph, dijkstra, hull, inset };
})();
