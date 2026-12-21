/* 평면 검토 도구 — 피난 보행거리 · 방화구획 · 층 외곽선
 *  - 보행거리: 층 바닥 격자에서 계단실 출입구(코어 둘레 칸)까지 최단 경로(8방향, 대각선 √2)
 *    건축법 시행령 제34조 제1항: 거실 각 부분에서 직통계단까지 보행거리 30m(주요구조부 내화·불연 50m, 16층 이상 공동주택 40m)
 *  - 방화구획: 영 제46조 — 10층 이하 1,000㎡, 11층 이상 200㎡(불연 마감 500㎡), 스프링클러 3배. 바닥을 한 방향 띠로 나눔
 *  - 외곽선: 칸 집합의 경계를 닫힌 다각형으로(도면·DWG용)
 */
window.AP = window.AP || {};

AP.SPPlan = (() => {
  const key = (u, v) => u + ':' + v;

  /* 최단 보행거리: cells(Set 'iu:iv'), cores [{r:[u0,v0,u1,v1], stair}] (칸 단위) */
  function walk(cells, cores, step) {
    const inCore = (u, v) => cores.some((c) => u >= c.r[0] && u < c.r[2] && v >= c.r[1] && v < c.r[3]);
    const dist = new Map(), prev = new Map();
    const heap = [];
    const push = (d, k) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    // 출발: 계단 코어 둘레 칸(코어 밖)
    for (const c of cores.filter((x) => x.stair)) {
      const [u0, v0, u1, v1] = c.r;
      for (let u = u0 - 1; u <= u1; u++) for (const v of [v0 - 1, v1]) seed(u, v);
      for (let v = v0; v < v1; v++) for (const u of [u0 - 1, u1]) seed(u, v);
    }
    function seed(u, v) { const k = key(u, v); if (cells.has(k) && !inCore(u, v) && !dist.has(k)) { dist.set(k, 0.5); push(0.5, k); } }
    const free = (u, v) => cells.has(key(u, v)) && !inCore(u, v);
    while (heap.length) {
      const [d, k] = pop();
      if (d > dist.get(k) + 1e-9) continue;
      const [u, v] = k.split(':').map(Number);
      for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
        if (!du && !dv) continue;
        const nu = u + du, nv = v + dv;
        if (!free(nu, nv)) continue;
        if (du && dv && (!free(u + du, v) || !free(u, v + dv))) continue;
        const nd = d + (du && dv ? Math.SQRT2 : 1), nk = key(nu, nv);
        if (nd < (dist.get(nk) ?? Infinity)) { dist.set(nk, nd); prev.set(nk, k); push(nd, nk); }
      }
    }
    let far = null, max = 0, unreach = 0;
    for (const k of cells) { if (inCore(...k.split(':').map(Number))) continue; const d = dist.get(k); if (d == null) { unreach++; continue; } if (d > max) { max = d; far = k; } }
    const path = [];
    for (let k = far; k; k = prev.get(k)) path.push(k.split(':').map(Number));
    return { max: max * step, far, path, unreach: unreach * step * step, dist };
  }

  /* 방화구획 한도(㎡) */
  function compartLimit(p, floorK, o = {}) {
    const R = AP.Law.value(p, 'fire.compartment') || { low: 1000, high: 200, highNonComb: 500, sprinkler: 3 };
    const base = floorK >= 11 ? (o.nonComb ? R.highNonComb : R.high) : R.low;
    return base * (o.sprinkler ? R.sprinkler : 1);
  }
  /* 칸 집합을 u 방향 띠로 나눠 구획(같은 면적에 가깝게) — 경계선 u 좌표(칸)를 돌려줌 */
  function compartments(cellsArr, limit, cellA) {
    const area = cellsArr.length * cellA;
    const n = Math.max(1, Math.ceil(area / limit - 1e-9));
    if (n === 1) return { n, cuts: [], parts: [cellsArr] };
    const sorted = cellsArr.slice().sort((a, b) => a.iu - b.iu || a.iv - b.iv);
    const per = Math.ceil(sorted.length / n), cuts = [], parts = [];
    for (let i = 0; i < n; i++) {
      let s = sorted.slice(i * per, (i + 1) * per);
      parts.push(s);
      if (i < n - 1 && s.length) cuts.push(s[s.length - 1].iu + 1);
    }
    return { n, cuts, parts };
  }

  /* 칸 집합 → 외곽선(닫힌 다각형들, 칸 좌표) */
  function outline(cells) {
    const has = (u, v) => cells.has(key(u, v));
    const edges = new Map(); // 시작점 → 끝점들 (반시계)
    const add = (a, b) => { const k = a.join(','); if (!edges.has(k)) edges.set(k, []); edges.get(k).push(b); };
    const take = (k) => { const l = edges.get(k); if (!l) return null; const b = l.pop(); if (!l.length) edges.delete(k); return b; };
    for (const k of cells) {
      const [u, v] = k.split(':').map(Number);
      if (!has(u, v - 1)) add([u, v], [u + 1, v]);
      if (!has(u + 1, v)) add([u + 1, v], [u + 1, v + 1]);
      if (!has(u, v + 1)) add([u + 1, v + 1], [u, v + 1]);
      if (!has(u - 1, v)) add([u, v + 1], [u, v]);
    }
    const loops = [];
    while (edges.size) {
      const sk = edges.keys().next().value;
      const loop = [sk.split(',').map(Number)];
      let cur = take(sk);
      let guard = 0;
      while (guard++ < 1e6) {
        const ck = cur.join(',');
        if (ck === sk) break;
        loop.push(cur);
        const nx = take(ck);
        if (!nx) break;
        cur = nx;
      }
      // 일직선 점 줄이기
      const out = loop.filter((q, i) => { const a = loop[(i - 1 + loop.length) % loop.length], b = loop[(i + 1) % loop.length]; return !((a[0] === q[0] && q[0] === b[0]) || (a[1] === q[1] && q[1] === b[1])); });
      if (out.length >= 3) loops.push(out);
    }
    return loops;
  }

  /* 계단 모양 외곽선 → 대각선 한 줄로(닫힌 다각형 Douglas–Peucker, tol: 칸 단위)
     칸 격자 때문에 생긴 1칸 높이 계단은 사선으로 잇고, 실제 꺾인 모서리(벗어남이 tol보다 큼)는 남김 */
  function smooth(loop, tol = 1) {
    const n = loop.length;
    if (n < 5) return loop;
    const d2 = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; if (!L) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2; };
    // 기준점 두 개: 0번과 가장 먼 점
    let far = 0, fd = -1;
    for (let i = 1; i < n; i++) { const dd = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2; if (dd > fd) { fd = dd; far = i; } }
    const keep = new Uint8Array(n); keep[0] = keep[far] = 1;
    const T = tol * tol;
    const dp = (i, j) => { // i → j (순환)
      const st = [[i, j]];
      while (st.length) {
        const [a, b] = st.pop(); const len = (b - a + n) % n; if (len < 2) continue;
        let mi = -1, md = T;
        for (let k = 1; k < len; k++) { const q = (a + k) % n, dd = d2(loop[q], loop[a], loop[b]); if (dd > md) { md = dd; mi = q; } }
        if (mi >= 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
      }
    };
    dp(0, far); dp(far, 0);
    const out = loop.filter((_, i) => keep[i]);
    return out.length >= 3 ? out : loop;
  }

  return { walk, compartLimit, compartments, outline, smooth, key };
})();
