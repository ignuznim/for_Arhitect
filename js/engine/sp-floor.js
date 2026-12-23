/* 층별 평면 — 배치안(AP.SitePlan)에서 층 평면을 만들고 피난·방화구획을 검토
 *  - 하나의 도면 모델 {ents, texts, check}을 화면(SVG)·DWG·DXF가 함께 씀
 *  - 오피스텔·다세대: 판을 직사각형으로 나눠 중복도(1.8m)·편복도(1.2m)와 호실(전용 × 1.08)을 나눔(영 제48조)
 *  - 아파트: 계단실형 모듈(코어 1 + 2세대), 세대별 대피공간(영 제46조 제4항)
 *  - 근생: 1층은 도로 쪽 점포 + 뒤쪽 창고, 2층부터 복도로 닿는 임대 칸, 업무: 개방형, 창고: 도크·하역장·기둥 간격
 *  - 피난: 바닥 격자 최단 경로(AP.SPPlan.walk) — 가장 먼 곳에서 직통계단까지 경로를 그림(영 제34조)
 *  - 방화구획: 층별 면적 한도(영 제46조, 스프링클러 3배)로 나누고, 호실 경계벽에 맞춤
 */
window.AP = window.AP || {};

AP.SPFloor = (() => {
  const F = AP.Fig, fmt = F.fmt, esc = F.esc;
  const LAYERS = [
    { name: 'A-SITE', color: 1 }, { name: 'A-LINE', color: 30 }, { name: 'A-ROAD', color: 8 }, { name: 'A-BSMT', color: 6 },
    { name: 'A-BLDG', color: 7 }, { name: 'A-CORE', color: 8 }, { name: 'A-STAIR', color: 4 }, { name: 'A-ELEV', color: 6 },
    { name: 'A-UNIT', color: 5 }, { name: 'A-CORR', color: 9 }, { name: 'A-REFUGE', color: 2 }, { name: 'A-FIRE', color: 1 }, { name: 'A-EVAC', color: 3 },
    { name: 'A-PARK', color: 3 }, { name: 'A-PARK-AISLE', color: 8 }, { name: 'A-PARK-DIS', color: 5 }, { name: 'A-PARK-EV', color: 2 }, { name: 'A-RAMP', color: 6 },
    { name: 'A-TEXT', color: 7 }, { name: 'A-TITLE', color: 7 },
  ];
  const R4 = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  const C = new Map(); // 캐시: r → {k: model}

  /* 모델 만들기 도우미(로컬 m → 세계 좌표) */
  function mk(Bs) {
    const M = { ents: [], texts: [] };
    const W = (q) => Bs.toW(q[0], q[1]);
    M.poly = (l, pts, closed = true, o = {}) => { M.ents.push(Object.assign({ l, closed, pts: pts.map(W) }, o)); };
    M.polyW = (l, pts, closed = true, o = {}) => { M.ents.push(Object.assign({ l, closed, pts }, o)); };
    M.rect = (l, r, o) => M.poly(l, R4(r), true, o);
    M.line = (l, a, b, o) => M.poly(l, [a, b], false, o);
    M.text = (l, q, s, h, o = {}) => { const w = W(q); M.texts.push(Object.assign({ t: 'text', l, x: w[0], y: w[1], h, s: String(s) }, o)); };
    M.textW = (l, w, s, h, o = {}) => { M.texts.push(Object.assign({ t: 'text', l, x: w[0], y: w[1], h, s: String(s) }, o)); };
    return M;
  }

  /* 층별 보행거리 한도(영 제34조 제1항): 내화 50m, 16층 이상 공동주택의 16층 이상 층 40m */
  const walkLim = (Bs, r, k) => { const R = AP.Law.value(Bs.p, 'core.law') || { walk: 50, walkHousing16: 40 }; return r.sc.housing && k >= 16 ? R.walkHousing16 : R.walk; };
  /* 코어 사각형(로컬 m) */
  const coreRect = (c, st) => (c.mod ? c.mod.core : [c.r[0] * st, c.r[1] * st, c.r[2] * st, c.r[3] * st]);
  const coreCells = (c, st) => (c.r ? c.r : [Math.floor(c.mod.core[0] / st + 1e-6), Math.floor(c.mod.core[1] / st + 1e-6), Math.ceil(c.mod.core[2] / st - 1e-6), Math.ceil(c.mod.core[3] / st - 1e-6)]);

  /* 계단·승강기 기호 */
  function drawCore(M, rc, c, spec) {
    const [x0, y0, x1, y1] = rc, w = x1 - x0, h = y1 - y0;
    M.rect('A-CORE', rc, { fill: '#e7e9ee' });
    // 계단: 짧은 변 쪽에 폭 2.8m, 길이 sL
    const along = h >= w ? 'v' : 'u';
    const sw = Math.min(2.8, along === 'v' ? w : h), sl = Math.min(spec.sL || 6, along === 'v' ? h : w);
    const S = along === 'v' ? [x0, y0, x0 + sw, y0 + sl] : [x0, y0, x0 + sl, y0 + sw];
    M.rect('A-STAIR', S);
    const land = 1.2;
    if (along === 'v') {
      const xm = S[0] + sw / 2;
      M.line('A-STAIR', [xm, S[1] + land], [xm, S[3] - land]);
      for (let y = S[1] + land; y <= S[3] - land + 1e-6; y += 0.26) M.line('A-STAIR', [S[0], y], [S[2], y]);
    } else {
      const ym = S[1] + sw / 2;
      M.line('A-STAIR', [S[0] + land, ym], [S[2] - land, ym]);
      for (let x = S[0] + land; x <= S[2] - land + 1e-6; x += 0.26) M.line('A-STAIR', [x, S[1]], [x, S[3]]);
    }
    // 승강기
    const n = c.ev || 0, e = 2.3;
    const ev = [], fits = Math.floor(((along === 'v' ? w : h) - sw - 0.2) / (e + 0.2) + 1e-6), per = Math.max(2, fits > 0 && Math.ceil(n / 2) > fits ? Math.min(Math.ceil(n / fits), Math.floor((along === 'v' ? h : w) / (e + 0.2))) : 2);
    for (let i = 0; i < n; i++) {
      let r;
      if (along === 'v') { const xx = S[2] + 0.2 + Math.floor(i / per) * (e + 0.2), yy = y1 - e - 0.2 - (i % per) * (e + 0.2); r = [xx, yy, xx + e, yy + e]; }
      else { const yy = S[3] + 0.2 + Math.floor(i / per) * (e + 0.2), xx = x1 - e - 0.2 - (i % per) * (e + 0.2); r = [xx, yy, xx + e, yy + e]; }
      const bad = (q) => q[0] < x0 - 1e-6 || q[2] > x1 + 1e-6 || q[1] < y0 - 1e-6 || q[3] > y1 + 1e-6;
      // 계단 옆에 안 들어가면(좁고 긴 코어) 계단 끝 쪽에 한 줄로
      if (bad(r)) { r = along === 'v' ? [x0 + 0.2 + i * (e + 0.2), y1 - e - 0.2, x0 + (i + 1) * (e + 0.2), y1 - 0.2] : [x1 - e - 0.2, y0 + 0.2 + i * (e + 0.2), x1 - 0.2, y0 + (i + 1) * (e + 0.2)]; if (bad(r) || (along === 'v' ? r[1] < S[3] : r[0] < S[2])) break; }
      ev.push(r);
      M.rect('A-ELEV', r); M.line('A-ELEV', [r[0], r[1]], [r[2], r[3]]); M.line('A-ELEV', [r[0], r[3]], [r[2], r[1]]);
    }
    const tq = along === 'v' ? [S[0] + sw / 2, (S[1] + S[3]) / 2] : [(S[0] + S[2]) / 2, S[1] + sw / 2];
    M.text('A-TEXT', tq, c.main === false ? '계단' : spec.stairs && spec.type === 'special' ? '특별피난' : spec.type === 'escape' ? '피난계단' : '직통계단', 0.4, { bg: '#fff', small: true });
    return { stair: S, ev };
  }

  /* 십자형 코어: 아래쪽 가로 홀(좌·우·아래 날개) + 세로 홀(위 날개), 왼쪽 위 계단, 오른쪽 승강기 */
  function drawHub(M, rc, c, spec) {
    const [x0, y0, x1, y1] = rc, yb = y0 + 2.0, sl = Math.min(spec.sL || 6, y1 - yb);
    M.rect('A-CORE', rc, { fill: '#e7e9ee' });
    M.rect('A-CORE', [x0, y0, x1, yb], { fill: '#f8fafc' }); M.rect('A-CORE', [x0 + 2.8, yb, x0 + 5.0, y1], { fill: '#f8fafc' });
    const S = [x0, yb, x0 + 2.8, yb + sl], xm = x0 + 1.4;
    M.rect('A-STAIR', S); M.line('A-STAIR', [xm, S[1] + 1.2], [xm, S[3] - 1.2]);
    for (let y = S[1] + 1.2; y <= S[3] - 1.2 + 1e-6; y += 0.26) M.line('A-STAIR', [S[0], y], [S[2], y]);
    const ev = [];
    for (let i = 0; i < Math.min(2, c.ev || 0); i++) { const r = [x0 + 5.1, yb + 0.1 + i * 2.5, x0 + 7.4, yb + 2.4 + i * 2.5]; ev.push(r); M.rect('A-ELEV', r); M.line('A-ELEV', [r[0], r[1]], [r[2], r[3]]); M.line('A-ELEV', [r[0], r[3]], [r[2], r[1]]); }
    M.text('A-TEXT', [xm, (S[1] + S[3]) / 2], spec.type === 'special' ? '특별피난' : spec.type === 'escape' ? '피난계단' : '직통계단', 0.4, { bg: '#fff', small: true });
    M.text('A-TEXT', [(x0 + x1) / 2, y0 + 1.0], '홀', 0.45, { small: true });
    return { stair: S, ev };
  }

  /* 칸 집합 안의 가장 큰 직사각형(최소 변 길이 조건) */
  function maxRect(keys, minB) {
    if (!keys.size) return null;
    let U0 = Infinity, V0 = Infinity, U1 = -Infinity, V1 = -Infinity;
    for (const k of keys) { const [u, v] = k.split(':').map(Number); U0 = Math.min(U0, u); V0 = Math.min(V0, v); U1 = Math.max(U1, u); V1 = Math.max(V1, v); }
    const w = U1 - U0 + 1, H = new Int32Array(w);
    let best = null, bestA = 0;
    for (let v = V0; v <= V1; v++) {
      for (let i = 0; i < w; i++) H[i] = keys.has((U0 + i) + ':' + v) ? H[i] + 1 : 0;
      const st = [];
      for (let i = 0; i <= w; i++) {
        const hh = i < w ? H[i] : 0;
        let start = i;
        while (st.length && st[st.length - 1][1] >= hh) {
          const [s, sh] = st.pop();
          const wd = i - s, a = wd * sh;
          if (a > bestA && wd >= minB && sh >= minB) { bestA = a; best = [U0 + s, v - sh + 1, U0 + i, v + 1]; }
          start = s;
        }
        st.push([start, hh]);
      }
    }
    return best;
  }

  /* 직사각형(로컬 m)을 복도 + 호실로 나눔 */
  function subdivide(rc, o, northIsHighV) {
    const [a0, b0, a1, b1] = rc, Lu = a1 - a0, Lv = b1 - b0;
    const alongU = Lu >= Lv, len = alongU ? Lu : Lv, dep = alongU ? Lv : Lu;
    const out = { units: [], corr: null, kind: '', parts: [] };
    const A = o.A, td = o.depth, cw = o.cw || 1.8, sw = o.sw || 1.2;
    // 복도 방향 좌표 → 직사각형
    const R = (s0, s1, d0, d1) => (alongU ? [a0 + s0, b0 + d0, a0 + s1, b0 + d1] : [a0 + d0, b0 + s0, a0 + d1, b0 + s1]);
    let rows = [];
    if (dep >= 2 * td * 0.72 + cw) { const sd = (dep - cw) / 2; rows = [[0, sd], [sd + cw, dep]]; out.corr = R(0, len, sd, sd + cw); out.kind = `중복도 ${cw}m`; }
    else if (dep >= td * 0.6 + sw) {
      // 편복도는 북쪽(남향 호실)
      const nHigh = alongU ? northIsHighV : false;
      if (nHigh) { rows = [[0, dep - sw]]; out.corr = R(0, len, dep - sw, dep); } else { rows = [[sw, dep]]; out.corr = R(0, len, 0, sw); }
      out.kind = `편복도 ${sw}m`;
    } else { rows = [[0, dep]]; out.kind = '복도 없음(코어 홀 접근)'; }
    for (const [d0, d1] of rows) {
      const sd = d1 - d0, w = A / sd;
      const n = Math.floor(len / w + 1e-6);
      if (n < 1 || sd < 3.2) { out.parts.push(R(0, len, d0, d1)); continue; }
      const ww = len / n;
      for (let i = 0; i < n; i++) out.units.push({ r: R(i * ww, (i + 1) * ww, d0, d1), area: ww * sd });
    }
    out.alongU = alongU;
    return out;
  }

  /* 근생 점포 나누기
     1층: 가게는 길에서 보여야 하므로 도로 쪽 변을 따라 폭 6m 안팎으로 나누고, 깊이 15m를 넘는 뒤쪽은 창고·주방·하역으로 둠
     2층부터: 길에서 바로 들어가지 못하므로 코어에서 복도로 닿는 100㎡ 안팎 임대 칸 — 판이 작으면 한 층을 한 임차인이 씀 */
  function shopSplit(Bs, rc, k) {
    const L = [rc[2] - rc[0], rc[3] - rc[1]], ar = L[0] * L[1], o0 = Bs.toW(0, 0);
    if (k > 1) {
      if (ar < 220) return { shops: [{ r: rc, t: '임대' }], back: [] };
      const dv = subdivide(rc, { A: 100, depth: 9 }, false);
      if (dv.units.length) return { shops: dv.units.map((u) => ({ r: u.r, t: '임대' })), corr: dv.corr, back: dv.parts };
      return { shops: [{ r: rc, t: '임대' }], back: [] };
    }
    let best = null;
    for (const [i, n] of [[0, [-1, 0]], [1, [1, 0]], [2, [0, -1]], [3, [0, 1]]]) {
      const w = Bs.toW(...n), c = Bs.toW(...[[rc[0], (rc[1] + rc[3]) / 2], [rc[2], (rc[1] + rc[3]) / 2], [(rc[0] + rc[2]) / 2, rc[1]], [(rc[0] + rc[2]) / 2, rc[3]]][i]);
      for (const e of Bs.E) if (Bs.rd[e.i].road) {
        const dot = (w[0] - o0[0]) * e.out[0] + (w[1] - o0[1]) * e.out[1]; if (dot < 0.7) continue;
        const s = F.segDist(c, e.a, e.b) - Math.min(20, +Bs.rd[e.i].w || 0) * 0.3 - (i < 2 ? L[1] : L[0]) * 0.1;
        if (!best || s < best.s) best = { s, i };
      }
    }
    const i = best ? best.i : L[0] >= L[1] ? 2 : 0, vert = i < 2, len = vert ? L[1] : L[0], dep = vert ? L[0] : L[1], d = dep > 18 ? 15 : dep;
    const n = Math.max(1, Math.round(len / (d > 10 ? 6 : 7))), ww = len / n;
    const box = (a, b, x, y) => (i === 0 ? [rc[0] + x, rc[1] + a, rc[0] + y, rc[1] + b] : i === 1 ? [rc[2] - y, rc[1] + a, rc[2] - x, rc[1] + b] : i === 2 ? [rc[0] + a, rc[1] + x, rc[0] + b, rc[1] + y] : [rc[0] + a, rc[3] - y, rc[0] + b, rc[3] - x]);
    return { shops: Array.from({ length: n }, (_, j) => ({ r: box(j * ww, (j + 1) * ww, 0, d), t: '점포' })), back: dep > d ? [box(0, len, d, dep)] : [], front: true };
  }
  /* 한 층의 실 구성을 여러 덩어리에 나눔: 큰 실부터 큰 덩어리에 채우고, 자투리는 앞 실에 붙임 → rooms 순서대로 [[이름, 면적]…] */
  function allot(rooms, list) {
    const A = rooms.map((q) => (q[2] - q[0]) * (q[3] - q[1])), T = A.reduce((a, b) => a + b, 0), tot = list.reduce((a, x) => a + x[1], 0);
    const z = list.map((x) => [x[0], x[1] / tot * T]).sort((a, b) => b[1] - a[1]), out = rooms.map(() => []);
    let i = 0;
    for (const j of A.map((_, k) => k).sort((a, b) => A[b] - A[a])) {
      let left = A[j];
      while (left > 0.01) {
        while (i < z.length - 1 && z[i][1] < 0.01) i++;
        const last = i === z.length - 1, tiny = Math.max(20, A[j] * 0.15);
        let t = last ? left : Math.min(left, z[i][1]);
        if (left - t < tiny) t = left; // 남는 자리가 너무 작으면 이 실이 다 씀
        if (t < tiny && out[j].length) { out[j][out[j].length - 1][1] += t; } else out[j].push([z[i][0], t]);
        z[i][1] = last ? z[i][1] : Math.max(0, z[i][1] - t); left -= t;
      }
    }
    return out;
  }
  /* 용도별 실 구성(자료표의 이름·비율)대로 한 판을 나눔: 첫 실은 길이 방향으로 크게, 나머지는 남은 띠에 쌓음. 넓은 실에는 기둥 자리 */
  function zoneRoom(M, rc, list, span) {
    const L = [rc[2] - rc[0], rc[3] - rc[1]], u = L[0] >= L[1], tot = list.reduce((a, x) => a + x[1], 0);
    const box = (a, b, c, d) => (u ? [rc[0] + a * L[0], rc[1] + c * L[1], rc[0] + b * L[0], rc[1] + d * L[1]] : [rc[0] + c * L[0], rc[1] + a * L[1], rc[0] + d * L[0], rc[1] + b * L[1]]);
    const big = list.slice().sort((a, b) => b[1] - a[1]), k = big[0][1] / tot, out = [[big[0][0], box(0, k, 0, 1), true]];
    let c = 0; for (const x of big.slice(1)) { const d = x[1] / tot / (1 - k); out.push([x[0], box(k, 1, c, c + d)]); c += d; }
    for (const [t, q, main] of out) {
      const w = q[2] - q[0], h = q[3] - q[1], s = Math.min(0.8, Math.min(w, h) * 0.22, w / Math.max(4, t.length) * 1.1), m = [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
      M.rect('A-UNIT', q, { fill: main ? '#eef5ff' : '#f7f7f5' });
      if (span && w * h > span * span * 2) { const nx = Math.max(1, Math.round(w / span)), ny = Math.max(1, Math.round(h / span)); for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const x = Math.min(q[2] - 0.35, Math.max(q[0] + 0.35, q[0] + i * w / nx)), y = Math.min(q[3] - 0.35, Math.max(q[1] + 0.35, q[1] + j * h / ny)); M.rect('A-CORE', [x - 0.3, y - 0.3, x + 0.3, y + 0.3], { fill: '#1f2937' }); } }
      M.text('A-TEXT', m, t, s, { bg: '#fff' }); M.text('A-TEXT', [m[0], m[1] - s * 1.5], `${fmt(w * h, 0)}㎡`, s * 0.7, { fill: '#64748b', bg: '#fff' });
    }
  }
  /* 물류창고 한 칸: 마당 쪽에 도크·하역장, 반대쪽에 사무·부속, 가운데는 11m 안팎 기둥 간격의 보관 공간 */
  function whRoom(Bs, M, rc, r, k, rooms) {
    const e = r.yard && Bs.E[r.yard.e], o0 = Bs.toW(0, 0), dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const i = e ? dirs.map((n, j) => { const w = Bs.toW(...n); return [(w[0] - o0[0]) * e.out[0] + (w[1] - o0[1]) * e.out[1], j]; }).sort((a, b) => b[0] - a[0])[0][1] : 2;
    const L = [rc[2] - rc[0], rc[3] - rc[1]], vert = i < 2, len = vert ? L[1] : L[0], dep = vert ? L[0] : L[1], ar = L[0] * L[1];
    const box = (a, b, x, y) => (i === 0 ? [rc[0] + x, rc[1] + a, rc[0] + y, rc[1] + b] : i === 1 ? [rc[2] - y, rc[1] + a, rc[2] - x, rc[1] + b] : i === 2 ? [rc[0] + a, rc[1] + x, rc[0] + b, rc[1] + y] : [rc[0] + a, rc[3] - y, rc[0] + b, rc[3] - x]);
    M.rect('A-UNIT', rc, { fill: '#f3f6fb' });
    const mid = (q) => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
    let docks = 0;
    // 건물 앞선(도크가 붙는 선)까지의 거리 — 앞에 코어 옆 띠가 있으면 그 띠까지 하역장으로 쓰고 도크는 앞선에만 둠
    const front = (q) => (i === 0 ? q[0] : i === 1 ? -q[2] : i === 2 ? q[1] : -q[3]), gap = front(rc) - Math.min(...rooms.map(front));
    if (dep <= 12 && gap < 1.5 && len > 6 && rooms.some((q) => q !== rc && front(q) > front(rc) + 1.5)) {
      M.rect('A-UNIT', rc, { fill: '#fff6e8' });
      if (k === 1) { docks = Math.floor(len / 4); for (let j = 0; j < docks; j++) M.rect('A-UNIT', box(j * 4 + 0.6, j * 4 + 3.4, 0, 1.2), { fill: '#fde2b8' }); }
      M.text('A-TEXT', mid(rc), k === 1 ? `하역장 · 도크 ${docks}개` : '하역장', 0.8, { bg: '#fff' });
      return docks;
    }
    if (dep > 26 && len > 20) {
      const back = gap > 1.5, dk = box(0, len, 0, back ? Math.max(3, 9 - gap) : 9); M.rect('A-UNIT', dk, { fill: '#fff6e8' });
      if (k === 1 && !back) { docks = Math.floor(len / 4); for (let j = 0; j < docks; j++) { const q = box(j * 4 + 0.6, j * 4 + 3.4, 0, 1.2); M.rect('A-UNIT', q, { fill: '#fde2b8' }); } }
      M.text('A-TEXT', mid(dk), k === 1 ? (back ? '하역장' : `하역장 9m · 도크 ${docks}개(4m 간격)`) : '화물 승강기 앞 하역장', 0.9, { bg: '#fff' });
      if (k === 1) { const of = box(0, Math.min(len, 24), dep - 7, dep); M.rect('A-UNIT', of, { fill: '#eef5ff' }); M.text('A-TEXT', mid(of), '사무·휴게·화장실', 0.8); }
    }
    const nx = Math.max(1, Math.round(L[0] / 11)), ny = Math.max(1, Math.round(L[1] / 11));
    if (ar > 300) for (let a = 0; a <= nx; a++) for (let b = 0; b <= ny; b++) { const x = Math.min(rc[2] - 0.4, Math.max(rc[0] + 0.4, rc[0] + a * L[0] / nx)), y = Math.min(rc[3] - 0.4, Math.max(rc[1] + 0.4, rc[1] + b * L[1] / ny)); M.rect('A-CORE', [x - 0.4, y - 0.4, x + 0.4, y + 0.4], { fill: '#1f2937' }); }
    M.text('A-TEXT', mid(rc), `보관 ${fmt(ar, 0)}㎡${ar > 300 ? ` · 기둥 ${fmt(L[0] / nx, 1)}×${fmt(L[1] / ny, 1)}m` : ''}`, Math.min(1, L[0] / 14), { bg: '#fff' });
    return docks;
  }
  /* 호실·세대의 향과 통풍: 외기에 면한 변(칸 밖)을 찾아 세계 좌표 방향으로
     향 = 외기 면 중 가장 남쪽을 보는 면(정남 ±45° 남향, ±135° 안 동·서향, 나머지 북향)
     통풍 = 마주 보는 두 면이 외기(또는 한 면 외기 + 반대편 편복도 너머 외기) → 맞통풍, 이웃한 두 면 → 2면 개방, 한 면 → 단방향 */
  function aspectOf(Bs, rc, keys, st, corrs) {
    const K = AP.SPPlan.key, o0 = Bs.toW(0, 0);
    const inK = (x, y) => keys.has(K(Math.floor(x / st), Math.floor(y / st)));
    const inCorr = (x, y) => corrs.some((c) => x > c.r[0] && x < c.r[2] && y > c.r[1] && y < c.r[3]);
    const [a0, b0, a1, b1] = rc;
    const sides = [
      { n: [-1, 0], at: (t, d) => [a0 - d, b0 + (b1 - b0) * t], len: b1 - b0 },
      { n: [1, 0], at: (t, d) => [a1 + d, b0 + (b1 - b0) * t], len: b1 - b0 },
      { n: [0, -1], at: (t, d) => [a0 + (a1 - a0) * t, b0 - d], len: a1 - a0 },
      { n: [0, 1], at: (t, d) => [a0 + (a1 - a0) * t, b1 + d], len: a1 - a0 },
    ];
    const T = [0.2, 0.5, 0.8], e = st * 0.5;
    for (const sd of sides) {
      // 바깥으로 lim m 안에 판 밖이 나오면 외기(호실로 못 쓴 1.5m 남짓 자투리는 발코니·벽으로 봄)
      const out = (t, d0, lim) => { for (let d = d0; d <= lim + 1e-6; d += st) if (!inK(...sd.at(t, d))) return true; return false; };
      sd.ext = T.filter((t) => out(t, e, 1.6)).length >= 2;
      sd.corr = !sd.ext && T.filter((t) => inCorr(...sd.at(t, 0.3))).length >= 2;
      // 편복도 너머 외기(복도 폭 1.2m + 자투리)
      sd.thru = sd.corr && T.filter((t) => out(t, 1.2 + e, 1.2 + 1.6)).length >= 2;
      const w = Bs.toW(sd.n[0], sd.n[1]), L = Math.hypot(w[0] - o0[0], w[1] - o0[1]) || 1;
      sd.cosS = -(w[1] - o0[1]) / L; // 남쪽을 볼수록 1
    }
    const ex = sides.filter((x) => x.ext);
    if (!ex.length) return { asp: 'none', vent: 'none', cosS: -1 };
    const bestS = ex.reduce((a, x) => (x.cosS > a.cosS ? x : a));
    const asp = bestS.cosS >= 0.707 ? 'S' : bestS.cosS > -0.707 ? 'EW' : 'N';
    const opp = (i) => i ^ 1;
    let vent = 'single';
    for (let i = 0; i < 4; i++) if (sides[i].ext && (sides[opp(i)].ext || sides[opp(i)].thru)) vent = 'cross';
    if (vent === 'single' && ex.length >= 2) vent = 'corner';
    return { asp, vent, cosS: bestS.cosS };
  }
  const ASP = { S: '남', EW: '동·서', N: '북', none: '-' };

  /* ── 지상층(격자 매스) ───────────────────────── */
  function cellFloor(Bs, r, f, opt = {}) {
    const st = Bs.step, M = mk(Bs), sc = r.sc, spec = r.spec, K = AP.SPPlan.key;
    const keys = new Set(f.cells.map((x) => K(x.c.iu, x.c.iv)));
    // 여러 동이면 이 층까지 올라온 동의 코어만
    const Cs = r.cores.filter((c) => (c.bar == null && !f.partial) || keys.has(K(c.r[0], c.r[1])));
    const cores = Cs.map((c) => ({ c, cr: coreCells(c, st) }));
    const inCore = (u, v) => cores.some(({ cr }) => u >= cr[0] && u < cr[2] && v >= cr[1] && v < cr[3]);
    // 외곽선
    for (const loop of AP.SPPlan.outline(keys).map((l) => AP.SPPlan.smooth(l, 1))) M.poly('A-BLDG', loop.map(([u, v]) => [u * st, v * st]), true, { fill: '#ffffff', w: 2 });
    const free = new Set([...keys].filter((k) => { const [u, v] = k.split(':').map(Number); return !inCore(u, v); }));
    // 북쪽이 v 큰 쪽인지
    const dW = Bs.toW(0, 1), northIsHighV = dW[1] > 0;
    const units = [], rooms = [], corrs = [], shops = [];
    const isUnitUse = (sc.housing || sc.kind === 'offi' || sc.room) && f.use === sc.use && !f.pil && !f.open;
    // 주상복합 주거층 안 근린생활 칸(f.n2)은 따로 나눔
    const groups = f.n2 && isUnitUse ? [[...free].filter((k) => !f.n2.has(k)), [...free].filter((k) => f.n2.has(k))] : [[...free]];
    // 여러 동: 코어가 있는 토막과 없는 토막을 먼저 나눔 — 세대 줄이 판 깊이를 다 쓰도록
    const shopG = groups.length > 1 ? 1 : -1;
    if (r.bars && isUnitUse) {
      const byU = Math.abs(Bs.toW(0, 1)[1] - Bs.toW(0, 0)[1]) >= Math.abs(Bs.toW(1, 0)[1] - Bs.toW(0, 0)[1]); // 판이 u 방향으로 긺
      const barAt = new Map(f.cells.map((x) => [K(x.c.iu, x.c.iv), x.bar]));
      const seg = new Set(cores.flatMap(({ c, cr }) => { const o = []; for (let t = byU ? cr[0] : cr[1]; t < (byU ? cr[2] : cr[3]); t++) o.push(c.bar + '|' + t); return o; }));
      const at = (k) => seg.has(barAt.get(k) + '|' + k.split(':')[byU ? 0 : 1]);
      const g0 = groups[0]; groups[0] = g0.filter((k) => !at(k)); groups.push(g0.filter(at));
    }
    const minB = Math.ceil(4 / st), strip = isUnitUse ? minB : Math.ceil(2.4 / st); // 실이 줄지은 층이 아니면 계단 옆 좁은 띠도 창고·통로로 씀
    let restA = 0;
    const wing = r.wing && isUnitUse && !f.n2 ? r.wing : null; // 꺾임 판: 세대·복도 자리가 이미 정해짐
    if (wing) for (const q of wing.corrs) { M.rect('A-CORR', q, { fill: '#f1f3f6' }); corrs.push({ r: q, kind: `복도 ${AP.SPWing.CORR}m` }); }
    else groups.forEach((g, gi) => {
      const rest = new Set(g);
      for (let it = 0; it < 14; it++) {
        let R = maxRect(rest, minB); const big = (q, m) => q && (q[2] - q[0]) * (q[3] - q[1]) * st * st >= m;
        if (!big(R, 24)) R = strip < minB ? maxRect(rest, strip) : null;
        if (!big(R, 12)) break;
        for (let u = R[0]; u < R[2]; u++) for (let v = R[1]; v < R[3]; v++) rest.delete(K(u, v));
        const rc = R.map((x) => x * st); if (gi === shopG) rc.shop = true;
        rooms.push(rc);
      }
      restA += rest.size * st * st;
    });
    const cuts = [];
    let shop = 0, docks = 0, zones = null;
    const drawUnit = (u) => {
      units.push(u);
      M.rect('A-UNIT', u.r, { fill: sc.kind === 'offi' || sc.room ? '#eef5ff' : '#eefaf1' });
      const c = [(u.r[0] + u.r[2]) / 2, (u.r[1] + u.r[3]) / 2], mn = Math.min(u.r[2] - u.r[0], u.r[3] - u.r[1]);
      M.text('A-TEXT', [c[0], c[1] + (mn >= 4 ? 0.35 : 0)], `${units.length}`, Math.min(0.55, mn * 0.22));
      if (mn >= 4) M.text('A-TEXT', [c[0], c[1] - 0.5], `${fmt(u.area / 1.08, 1)}㎡`, 0.38, { fill: '#64748b', small: true });
    };
    if (wing) for (const q of wing.units) { drawUnit({ r: q, area: (q[2] - q[0]) * (q[3] - q[1]) }); cuts.push(q[2]); }
    for (const rc of rooms) {
      const ar = (rc[2] - rc[0]) * (rc[3] - rc[1]);
      if (f.pil) continue;
      if (isUnitUse && !rc.shop) {
        const A = (r.unit || 26) * 1.08;
        const dv = subdivide(rc, { A, cw: sc.room && sc.room.cw, sw: sc.room && sc.room.sw, depth: sc.room ? sc.room.d : sc.kind === 'offi' ? 6.6 : AP.SPHousing.depthOf(r.unit || 59) }, northIsHighV);
        if (dv.corr) { M.rect('A-CORR', dv.corr, { fill: '#f1f3f6' }); corrs.push({ r: dv.corr, kind: dv.kind }); }
        for (const u of dv.units) {
          drawUnit(u);
          cuts.push(dv.alongU ? u.r[2] : null);
        }
        for (const q of dv.parts) M.rect('A-UNIT', q, { fill: '#f7f7f5', label: '공용' });
      } else if (f.use === 'n2' || rc.shop) {
        const sp = Math.min(rc[2] - rc[0], rc[3] - rc[1]) < 3.9 ? { shops: [], back: [rc] } : shopSplit(Bs, rc, f.k);
        if (sp.corr) { M.rect('A-CORR', sp.corr, { fill: '#f1f3f6' }); corrs.push({ r: sp.corr, kind: '복도 1.8m' }); }
        for (const { r: q, t } of sp.shops) {
          shop++;
          M.rect('A-UNIT', q, { fill: '#fff6e8' });
          const h = Math.min(0.5, (q[2] - q[0]) * 0.13);
          M.text('A-TEXT', [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2], `${t} ${shop}`, h);
          M.text('A-TEXT', [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2 - 0.75], `${fmt((q[2] - q[0]) * (q[3] - q[1]), 1)}㎡`, h * 0.76, { fill: '#64748b' });
          (isUnitUse ? shops : units).push({ r: q, area: (q[2] - q[0]) * (q[3] - q[1]), shop: true });
        }
        for (const q of sp.back) { M.rect('A-UNIT', q, { fill: '#f7f7f5' }); M.text('A-TEXT', [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2], f.k === 1 ? '창고·주방·하역' : '공용', 0.42, { fill: '#64748b' }); }
      } else if (sc.wh) {
        docks += whRoom(Bs, M, rc, r, f.k, rooms);
      } else {
        const U = AP.USE_PLAN[sc.id] || {}, L = (f.k === 1 && U.g) || U.t || [['실', 1]], open = rooms.filter((q) => !q.shop);
        zones = zones || allot(open, L);
        zoneRoom(M, rc, zones[open.indexOf(rc)], U.span);
      }
    }
    // 세대·호실의 향·통풍
    const Q = { n: 0, S: 0, EW: 0, N: 0, cross: 0, corner: 0, single: 0 };
    if (isUnitUse) for (const un of units) {
      if (un.shop) continue;
      Object.assign(un, aspectOf(Bs, un.r, keys, st, corrs));
      Q.n++; if (Q[un.asp] != null) Q[un.asp]++; if (Q[un.vent] != null) Q[un.vent]++;
      const c = [(un.r[0] + un.r[2]) / 2, (un.r[1] + un.r[3]) / 2], mn = Math.min(un.r[2] - un.r[0], un.r[3] - un.r[1]);
      if (mn >= 3) M.text('A-TEXT', [c[0], c[1] - (mn >= 4 ? 1.05 : 0.5)], `${ASP[un.asp]}${un.vent === 'cross' ? '·맞통풍' : un.vent === 'corner' ? '·2면' : ''}`, 0.34, { fill: un.asp === 'N' ? '#b91c1c' : un.asp === 'S' ? '#15803d' : '#b45309', small: true });
    }
    // 필로티(주차)
    if (f.pil) {
      let cu = 0, cv = 0; for (const x of f.cells) { cu += (x.c.iu + 0.5) * st; cv += (x.c.iv + 0.5) * st; }
      M.text('A-TITLE', [cu / f.cells.length, cv / f.cells.length], '필로티 주차', 0.9, { bg: '#fff' });
      const L0 = r.pk && r.pk.groundLayout;
      if (L0) drawStalls(M, L0);
    }
    // 코어
    const cd = Cs.map((c) => drawCore(M, coreRect(c, st), c, spec));
    // 방화구획
    const sprinkler = r.N >= 6 || (opt.sprinkler ?? false);
    const limit = AP.SPPlan.compartLimit(Bs.p, f.k, { sprinkler, nonComb: true });
    const freeArr = [...free].map((k) => { const [iu, iv] = k.split(':').map(Number); return { iu, iv }; });
    const comp = compartments(M, freeArr, limit, st, cuts.filter((x) => x != null).map((x) => Math.round(x / st)));
    // 피난: 가장 먼 곳 → 직통계단
    const w = AP.SPPlan.walk(keys, cores.map(({ c, cr }) => ({ r: cr, stair: c.stair })), st);
    const wl = walkLim(Bs, r, f.k);
    drawWalk(M, w, st, wl);
    const unitIssue = isUnitUse && !units.length;
    const check = {
      walk: w.max, walkLim: wl, walkOK: w.max <= wl + 1e-6, unreach: w.unreach,
      comp: comp.n, compMax: comp.max, compLim: limit, compOK: comp.max <= limit + 1e-6, sprinkler,
      stairs: Cs.filter((c) => c.stair).length, stairsReq: r.bars ? Math.max(1, r.bars.filter((b) => Cs.some((c) => c.bar === b.i)).reduce((a, b) => a + (f.k >= 3 && b.needStairs >= 2 && f.cells.filter((x) => x.bar === b.i).length * st * st - Cs.filter((c) => c.bar === b.i).reduce((q, c) => q + c.area, 0) >= 300 ? 2 : 1), 0)) : f.partial && (f.k < 3 || f.area - Cs.reduce((q, c) => q + c.area, 0) < (sc.housing || sc.kind === 'offi' ? 300 : sc.two || 400)) ? 1 : spec.stairs,
      units: isUnitUse ? units.length : f.use === 'n2' ? units.length : null, corr: [...new Set(corrs.map((x) => x.kind))].join(', '),
      rest: restA, issues: [], q: Q,
    };
    if (!check.walkOK) check.issues.push(`보행거리 ${fmt(w.max, 1)}m > ${wl}m`);
    if (w.unreach > 0.5) check.issues.push(`계단에 닿지 않는 부분 ${fmt(w.unreach, 0)}㎡`);
    if (!check.compOK) check.issues.push(`방화구획 ${fmt(comp.max, 0)}㎡ > ${fmt(limit, 0)}㎡`);
    if (unitIssue) check.issues.push('호실을 나눌 수 있는 판이 없음');
    if (check.stairs < check.stairsReq) check.issues.push(`직통계단 ${check.stairs}/${check.stairsReq}개소`);
    if (shops.length) check.shops = shops.length;
    if (docks) { check.docks = docks; check.corr = `도크 ${docks}개`; }
    return { M, check, units, shops, cores: cd, comp };
  }

  /* 방화구획: 띠로 나누고, 가까운 호실 경계(±3m)에 맞춤 */
  function compartments(M, cellsArr, limit, st, snaps) {
    const cellA = st * st;
    const base = AP.SPPlan.compartments(cellsArr, limit, cellA);
    let cuts = base.cuts.slice();
    if (snaps.length) cuts = cuts.map((c) => { let b = c, bd = Infinity; for (const s of snaps) { const d = Math.abs(s - c); if (d < bd && d * st <= 3) { bd = d; b = s; } } return b; });
    cuts = [...new Set(cuts)].sort((a, b) => a - b);
    const parts = new Array(cuts.length + 1).fill(0);
    for (const x of cellsArr) { let i = 0; while (i < cuts.length && x.iu >= cuts[i]) i++; parts[i] += cellA; }
    // 구획선
    for (const c of cuts) {
      const vs = [...new Set(cellsArr.filter((x) => x.iu === c || x.iu === c - 1).map((x) => x.iv))].sort((a, b) => a - b);
      for (let i = 0; i < vs.length;) { let j = i; while (j + 1 < vs.length && vs[j + 1] === vs[j] + 1) j++; M.line('A-FIRE', [c * st, vs[i] * st], [c * st, (vs[j] + 1) * st], { w: 2.2, dash: true }); i = j + 1; }
    }
    return { n: parts.filter((a) => a > 0).length, max: Math.max(...parts), parts, cuts };
  }

  function drawWalk(M, w, st, lim) {
    if (!w || !w.path || w.path.length < 2) return;
    const pts = w.path.map(([u, v]) => [(u + 0.5) * st, (v + 0.5) * st]);
    const out = pts.filter((q, i) => { if (!i || i === pts.length - 1) return true; const a = pts[i - 1], b = pts[i + 1]; return Math.abs((q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0])) > 1e-6; });
    M.poly('A-EVAC', out, false, { w: 1.8, arrow: true, ok: w.max <= lim + 1e-6 });
    M.text('A-EVAC', [pts[0][0], pts[0][1] + 0.9], `피난 ${fmt(w.max, 1)}m / ${lim}m`, 0.55, { fill: w.max <= lim + 1e-6 ? '#15803d' : '#dc2626', bg: '#fff' });
  }

  function drawStalls(M, L) {
    const back = (q) => (L.back ? L.back(q) : q);
    const W = (rc) => R4(rc).map(back);
    for (const a of L.aisles || []) M.polyW('A-PARK-AISLE', W(a), true, { fill: '#eef0f3' });
    if (L.cross) M.polyW('A-PARK-AISLE', W(L.cross), true, { fill: '#eef0f3' });
    for (const s of L.stalls || []) {
      const l = s.type === 'dis' ? 'A-PARK-DIS' : s.type === 'ev' ? 'A-PARK-EV' : 'A-PARK';
      M.polyW(l, W(s.rc), true, { fill: { dis: '#dbe7f6', ev: '#e8f7ec', ext: '#eef3f9', light: '#fdf6e3', fam: '#fde8ef' }[s.type] || '#ffffff' });
      if (s.walk) M.polyW('A-PARK-DIS', W(s.walk), true, { fill: '#f1f5fb' });
      M.textW('A-TEXT', back([(s.rc[0] + s.rc[2]) / 2, (s.rc[1] + s.rc[3]) / 2]), { dis: '장', ev: 'EV', ext: '확', light: '경', fam: '배' }[s.type] || String(s.no || ''), 0.42);
    }
  }

  /* ── 아파트 층 ─────────────────────────────── */
  function slabFloor(Bs, r, f) {
    const M = mk(Bs), spec = r.spec;
    const sprinkler = true; // 아파트: 스프링클러 전 층(소방시설법 시행령 별표4)
    const limit = AP.SPPlan.compartLimit(Bs.p, f.k, { sprinkler, nonComb: true });
    const dW = Bs.toW(0, 1), northHigh = dW[1] > 0;
    let walk = 0, compMax = 0, n = 0, path = null;
    const wl = walkLim(Bs, r, f.k);
    const units = [];
    const dongs = new Set();
    for (const m of f.mods) {
      dongs.add(m.dong);
      if (m.hubMod && !m.hub4) { drawCore(M, m.core, r.cores.find((x) => x.mod === m) || { ev: 1, stair: true }, spec); continue; }
      if (m.hubMod) { drawHub(M, m.core, r.cores.find((x) => x.mod === m) || { ev: 1 }, spec); continue; }
      M.rect('A-BLDG', m.rect, { fill: '#ffffff', w: 2 });
      if (f.pil) { M.text('A-TEXT', [(m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2], '필로티', 0.7, { fill: '#64748b' }); continue; }
      for (const un of m.units) {
        if (!un.part) n++;
        const ar = Math.abs(F.area(un.poly));
        M.poly('A-UNIT', un.poly, true, { fill: un.t.excl <= 60 ? '#eefaf1' : '#eef5ff' });
        const xs = un.poly.map((q) => q[0]), ys = un.poly.map((q) => q[1]);
        const c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2 - 0.8];
        M.text('A-TEXT', c, `${un.t.name}`, 0.7);
        M.text('A-TEXT', [c[0], c[1] - 0.95], `전용 ${fmt(un.t.excl, 1)}㎡ · 바닥 ${fmt(ar, 1)}㎡`, 0.38, { fill: '#64748b' });
        units.push({ t: un.t, area: ar, mod: m, poly: un.poly });
        compMax = Math.max(compMax, ar);
        // 대피공간(4층 이상) — 남쪽 바깥 모서리 발코니 쪽 2㎡(1.4 × 1.5)
        if (f.k >= 4) {
          const sY = northHigh ? Math.min(...ys) : Math.max(...ys), sgn = northHigh ? 1 : -1;
          const outerX = Math.abs(Math.min(...xs) - m.rect[0]) < 1e-6 ? Math.min(...xs) : Math.max(...xs), sx = outerX === Math.min(...xs) ? 1 : -1;
          const q = [outerX, sY, outerX + sx * 1.5, sY + sgn * 1.4];
          M.rect('A-REFUGE', [Math.min(q[0], q[2]), Math.min(q[1], q[3]), Math.max(q[0], q[2]), Math.max(q[1], q[3])], { fill: '#fff1c2' });
        }
        // 피난: 세대 가장 먼 모서리 → 계단실 출입구
        const door = m.slab ? [(m.hub[0] + m.hub[2]) / 2, (m.hub[1] + m.hub[3]) / 2] : m.wing ? AP.SPTower.door(m.hub) : [(m.core[0] + m.core[2]) / 2, northHigh ? m.core[1] : m.core[3]];
        // 십자형: 날개 안에서 홀 쪽으로 나와 계단 앞으로
        const wg = m.wing && !m.slab, hx = wg ? (m.k % 2 ? null : (m.k === 2 ? m.hub[0] + 3.9 : door[0])) : door[0], hy = wg ? m.hub[1] + 1.0 : 0;
        for (const q of un.poly) { const d = Math.abs(q[0] - door[0]) + Math.abs(q[1] - door[1]) + (wg && m.k === 2 ? 2 * 1.0 + Math.max(0, m.hub[0] + 3.9 - Math.max(q[0], door[0])) * 2 : 0); if (d > walk) { walk = d; path = !wg ? [q, [door[0], q[1]], door] : hx == null ? [q, [q[0], hy], [door[0], hy], door] : [q, [hx, q[1]], [hx, hy], [door[0], hy], door]; } }
      }
      if (m.wing) continue;
      const c = r.cores.find((x) => x.mod === m) || { ev: 1, stair: true };
      drawCore(M, m.core, c, spec);
    }
    for (const d of dongs) {
      const ms = f.mods.filter((m) => m.dong === d);
      const x0 = Math.min(...ms.map((m) => m.rect[0])), x1 = Math.max(...ms.map((m) => m.rect[2])), y1 = Math.max(...ms.map((m) => m.rect[3])), y0 = Math.min(...ms.map((m) => m.rect[1]));
      M.text('A-TITLE', [(x0 + x1) / 2, northHigh ? y1 + 1.6 : y0 - 1.6], `${d.no}동 ${f.k}층`, 1.0, { bold: true });
    }
    if (path) {
      M.poly('A-EVAC', path, false, { w: 1.8, arrow: true, ok: walk <= wl });
      M.text('A-EVAC', [path[0][0], path[0][1] + (northHigh ? -0.9 : 0.9)], `피난 ${fmt(walk, 1)}m / ${wl}m`, 0.55, { fill: walk <= wl ? '#15803d' : '#dc2626', bg: '#fff' });
    }
    const nCore = f.mods.filter((m) => m.core).length;
    const check = {
      walk, walkLim: wl, walkOK: walk <= wl + 1e-6, unreach: 0,
      comp: n + nCore, compMax, compLim: limit, compOK: compMax <= limit + 1e-6, sprinkler, compKind: '세대·계단실별',
      stairs: nCore, stairsReq: nCore, units: n, corr: r.tower ? '코어 홀(층당 4세대 이하)' : '계단실형(복도 없음)', refuge: f.k >= 4, issues: [],
    };
    if (!check.walkOK) check.issues.push(`보행거리 ${fmt(walk, 1)}m > ${wl}m`);
    if (!check.compOK) check.issues.push(`세대 면적 ${fmt(compMax, 0)}㎡ > 방화구획 ${fmt(limit, 0)}㎡ — 세대 안 구획 필요`);
    return { M, check, units };
  }

  /* ── 지하층 ───────────────────────────────── */
  function basementFloor(Bs, r, i) {
    const M = mk(Bs), st = Bs.step, pk = r.pk || {}, K = AP.SPPlan.key;
    if (!pk.Bm) return null;
    M.polyW('A-BSMT', pk.Bm, true, { fill: '#ffffff', w: 2 });
    if (pk.layout) drawStalls(M, pk.layout);
    if (pk.ramp) { M.polyW('A-RAMP', pk.ramp.ring, true, { hatch: true }); M.polyW('A-RAMP', [pk.ramp.top, pk.ramp.bot], false, { arrow: true }); }
    // 기계·전기실(첫 지하층)
    const cd = r.cores.map((c) => drawCore(M, coreRect(c, st), Object.assign({}, c, { ev: c.ev }), r.spec));
    // 칸: 지하 외곽 안
    for (const x of pk.extra || []) drawCore(M, x.r.map((v) => v * st), { ev: 0, main: false }, r.spec);
    const cells = Bs.cells.filter((c) => F.inside(c.c, pk.Bm));
    const keys = new Set(cells.map((c) => K(c.iu, c.iv)));
    const cores = r.cores.filter((c) => c.stair).map((c) => ({ r: coreCells(c, st), stair: true })).concat((pk.extra || []).map((x) => ({ r: x.r, stair: true })));
    const inCore = (u, v) => cores.some(({ r: cr }) => u >= cr[0] && u < cr[2] && v >= cr[1] && v < cr[3]);
    const freeArr = cells.filter((c) => !inCore(c.iu, c.iv)).map((c) => ({ iu: c.iu, iv: c.iv }));
    const limit = AP.SPPlan.compartLimit(Bs.p, 1, { sprinkler: true, nonComb: true });
    const comp = compartments(M, freeArr, limit, st, []);
    const w = AP.SPPlan.walk(keys, cores, st);
    const wlB = walkLim(Bs, r, 1);
    drawWalk(M, w, st, wlB);
    const n = pk.perB || 0;
    const check = { walk: w.max, walkLim: wlB, walkOK: w.max <= wlB + 1e-6, unreach: w.unreach, comp: comp.n, compMax: comp.max, compLim: limit, compOK: comp.max <= limit + 1e-6, sprinkler: true,
      stairs: cores.length, stairsReq: Math.min(2, Math.max(1, cores.length)), units: null, park: n, corr: '', issues: [] };
    if (!check.walkOK) check.issues.push(`보행거리 ${fmt(w.max, 1)}m > ${wlB}m`);
    if (!check.compOK) check.issues.push(`방화구획 ${fmt(comp.max, 0)}㎡ > ${fmt(limit, 0)}㎡`);
    const meA = i === 1 ? pk.me : 0;
    return { M, check, park: n, me: meA, cores: cd };
  }

  /* ── 배치도 ───────────────────────────────── */
  function sitePlan(Bs, r) {
    const M = mk(Bs), st = Bs.step;
    for (const e of Bs.E) if (Bs.rd[e.i].road) {
      const w = +Bs.rd[e.i].w || 0;
      M.polyW('A-ROAD', [e.a, e.b, [e.b[0] + e.out[0] * w, e.b[1] + e.out[1] * w], [e.a[0] + e.out[0] * w, e.a[1] + e.out[1] * w]], true, { fill: '#eceff3' });
      M.textW('A-TEXT', [(e.a[0] + e.b[0]) / 2 + e.out[0] * w / 2, (e.a[1] + e.b[1]) / 2 + e.out[1] * w / 2], `도로 ${fmt(w, 1)}m`, 0.9);
    }
    M.polyW('A-SITE', Bs.ring, true, { w: 2, dash: true });
    if (Bs.lineRing && Bs.lineRing !== Bs.ring) M.polyW('A-LINE', Bs.lineRing, true);
    if (r.pk && r.pk.Bm) M.polyW('A-BSMT', r.pk.Bm, true, { dash: true });
    if (r.dongs) {
      for (const d of r.dongs) for (const m of d.mods) { M.rect('A-BLDG', m.rect, { fill: '#ffffff', w: m.f0 ? 1 : 2 }); if (m.hubMod || m.part || d.mods.some((x) => x.pent && x !== m && x.rect[0] < m.rect[2] - 0.1 && x.rect[2] > m.rect[0] + 0.1 && x.rect[1] < m.rect[3] - 0.1 && x.rect[3] > m.rect[1] + 0.1)) continue; M.text('A-TEXT', [(m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2 - (m.wing ? 0 : 1.2)], m.pent ? `${m.f0 - 1}F+펜트` : `${m.floors}F`, 0.8); }
      for (const d of r.dongs) if (!d.tower) M.text('A-TITLE', [(d.u0 + d.u1) / 2 * st, (d.v0 + d.v1) / 2 * st + 0.6], `${d.no}동`, 1.3, { bold: true });
    } else {
      const cnt = new Map();
      for (const f of r.floors) for (const x of f.cells) { const k = x.c.iu + ':' + x.c.iv; cnt.set(k, (cnt.get(k) || 0) + 1); }
      const byN = new Map();
      for (const [k, n] of cnt) { if (!byN.has(n)) byN.set(n, new Set()); byN.get(n).add(k); }
      for (const loop of AP.SPPlan.outline(new Set(cnt.keys())).map((l) => AP.SPPlan.smooth(l, 1))) M.poly('A-BLDG', loop.map(([u, v]) => [u * st, v * st]), true, { fill: '#ffffff', w: 2 });
      for (const [n, ks] of byN) {
        for (const loop of AP.SPPlan.outline(ks).map((l) => AP.SPPlan.smooth(l, 1))) {
          M.poly('A-BLDG', loop.map(([u, v]) => [u * st, v * st]), true, { w: 0.6 });
        }
        const R = maxRect(ks, 2);
        if (R && (R[2] - R[0]) * (R[3] - R[1]) * st * st > 6) M.text('A-TEXT', [(R[0] + R[2]) / 2 * st, (R[1] + R[3]) / 2 * st], `${n}F`, 0.9, { bold: true });
      }
    }
    for (const c of r.cores) { const q = coreRect(c, st); M.rect('A-CORE', q, { fill: r.tower ? '#ffffff' : '#1f2937' }); if (r.tower && (c.mod.hub4 || c.mod.dong.free && c.mod === c.mod.dong.mods.find((m) => m.hubMod))) M.text('A-TITLE', [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2], `${c.mod.dong.no}동`, 1.3, { bold: true }); }
    if (r.pk && r.pk.ramp) { M.polyW('A-RAMP', r.pk.ramp.ring, true, { hatch: true }); M.polyW('A-RAMP', [r.pk.ramp.top, r.pk.ramp.bot], false, { arrow: true }); }
    return { M, site: true };
  }

  /* ── 층 목록(같은 평면은 묶음) ───────────────── */
  const band = (k) => (k >= 16 ? 'X' : k >= 11 ? 'H' : k >= 4 ? 'M' : k >= 2 ? 'L' : 'G');
  function sig(f) { return (f.mods ? (f.pil ? 'P' : '') + f.mods.map((m) => m.dong.no + ':' + m.u0 + ':' + (m.f0 || '')).join(',') : f.cells.length + ':' + (f.cells[0] && f.cells[0].c.iu) + ':' + f.use + ':' + (f.pil ? 1 : 0) + ':' + (f.units ?? '') + ':' + (f.n2A || 0) + (f.k === 1 ? 'g' : '') + (f.open ? 'o' : '')) + ':' + band(f.k); }
  function floorsOf(r) {
    const out = [];
    for (const f of r.floors) {
      const s = sig(f), last = out[out.length - 1];
      if (last && last.sig === s) { last.k1 = f.k; last.ks.push(f.k); continue; }
      out.push({ key: 'F' + f.k, sig: s, k0: f.k, k1: f.k, ks: [f.k], f });
    }
    for (let i = 1; i <= (r.floorsB ?? (r.pk && r.pk.floorsB) ?? 0); i++) out.unshift({ key: 'B' + i, b: i, ks: [], label: `B${i}` });
    out.forEach((x) => { if (!x.b) x.label = x.k0 === x.k1 ? `${x.k0}F` : `${x.k0}F~${x.k1}F`; });
    return out;
  }
  function model(Bs, r, key) {
    let c = C.get(r); if (!c) { c = new Map(); C.set(r, c); }
    if (c.has(key)) return c.get(key);
    let m;
    if (key === 'site') m = sitePlan(Bs, r);
    else if (key[0] === 'B') m = basementFloor(Bs, r, +key.slice(1));
    else { const f = r.floors.find((x) => x.k === +key.slice(1)); m = f ? (f.mods ? slabFloor(Bs, r, f) : cellFloor(Bs, r, f)) : null; }
    c.set(key, m);
    return m;
  }
  /* 모든 층 검토 */
  function review(Bs, r) {
    return floorsOf(r).map((g) => {
      const m = model(Bs, r, g.key);
      return { g, check: m ? m.check : null };
    });
  }
  /* 평면에서 나온 호실 수를 배치안 값으로(오피스텔·다세대) */
  function adopt(Bs, r) {
    if (r.dongs || !(r.sc.housing || r.sc.kind === 'offi' || r.sc.room) || !r.unit) return;
    let units = 0, excl = 0, small = 0;
    const q = { n: 0, S: 0, EW: 0, N: 0, cross: 0, corner: 0, single: 0, uA: 0, net: 0, rest: 0 };
    for (const f of r.floors) {
      if (f.use !== r.sc.use || f.pil || f.open) continue;
      const m = cellFloor(Bs, r, f);
      for (const k of ['n', 'S', 'EW', 'N', 'cross', 'corner', 'single']) q[k] += m.check.q[k];
      q.uA += m.units.filter((u) => !u.shop).reduce((a, u) => a + u.area, 0);
      q.net += Math.max(0, f.area - (f.n2A || 0) - f.core);
      q.rest += m.check.rest || 0;
      f.units = m.units.length;
      f.excl = m.units.reduce((a, u) => a + u.area / 1.08, 0);
      f.corr = Math.max(0, f.area - (f.n2A || 0) - f.core - m.units.reduce((a, u) => a + u.area, 0));
      units += f.units; excl += f.excl; if (r.unit <= 60) small += f.units;
    }
    if (units) Object.assign(r, { units, excl, small, unitsFrom: 'plan' });
    if (q.n) { q.eff = q.net ? q.uA / q.net : 0; r.qual = q; }
    C.delete(r);
  }

  /* ── SVG ─────────────────────────────────── */
  const STY = {
    'A-SITE': 'stroke="#c0392b" fill="none"', 'A-LINE': 'stroke="#e67e22" fill="none"', 'A-ROAD': 'stroke="none"', 'A-BSMT': 'stroke="#8b5cf6"',
    'A-BLDG': 'stroke="#111827"', 'A-CORE': 'stroke="#111827"', 'A-STAIR': 'stroke="#334155" fill="none"', 'A-ELEV': 'stroke="#334155" fill="none"',
    'A-UNIT': 'stroke="#64748b"', 'A-CORR': 'stroke="#94a3b8"', 'A-REFUGE': 'stroke="#b45309"', 'A-FIRE': 'stroke="#dc2626" fill="none"', 'A-EVAC': 'stroke="#16a34a" fill="none"',
    'A-PARK': 'stroke="#94a3b8"', 'A-PARK-AISLE': 'stroke="none"', 'A-PARK-DIS': 'stroke="#2563eb"', 'A-PARK-EV': 'stroke="#16a34a"', 'A-RAMP': 'stroke="#8b5cf6"',
  };
  const ORDER = ['A-ROAD', 'A-BSMT', 'A-PARK-AISLE', 'A-BLDG', 'A-CORR', 'A-UNIT', 'A-PARK', 'A-PARK-DIS', 'A-PARK-EV', 'A-REFUGE', 'A-RAMP', 'A-CORE', 'A-STAIR', 'A-ELEV', 'A-SITE', 'A-LINE', 'A-FIRE', 'A-EVAC'];
  function svgOf(Bs, mdl, opt = {}) {
    if (!mdl) return '';
    const M = mdl.M;
    const all = M.ents.flatMap((e) => e.pts).concat(mdl.site ? Bs.ring : []);
    const xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.06 + 2, W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2, u = Math.max(W, H) / 420;
    const P = (pts, closed) => pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(2)} ${(-q[1]).toFixed(2)}`).join('') + (closed ? 'Z' : '');
    let b = '';
    const ents = M.ents.slice().sort((a, c) => ORDER.indexOf(a.l) - ORDER.indexOf(c.l));
    for (const e of ents) {
      if (opt.hide && opt.hide.includes(e.l)) continue;
      const sw = (e.w || (e.l === 'A-STAIR' || e.l === 'A-ELEV' ? 0.5 : 0.8)) * u;
      const fill = e.hatch ? 'url(#fp-hatch)' : e.fill && e.closed ? e.fill : 'none';
      b += `<path d="${P(e.pts, e.closed)}" ${STY[e.l] || 'stroke="#333"'} fill="${fill}" stroke-width="${sw}"${e.dash ? ` stroke-dasharray="${6 * u} ${3 * u}"` : ''}${e.arrow ? ` marker-end="url(#fp-ar${e.l === 'A-EVAC' ? (e.ok === false ? 'r' : 'g') : 'p'})"` : ''}${e.l === 'A-EVAC' && e.ok === false ? ' style="stroke:#dc2626"' : ''}/>`;
    }
    for (const t of M.texts) {
      if (opt.hide && opt.hide.includes(t.l)) continue;
      const fs = t.small ? t.h : Math.max(t.h, Math.min(7 * u, t.h * 2.2));
      if (t.bg) b += `<text x="${t.x.toFixed(2)}" y="${(-t.y).toFixed(2)}" font-size="${fs}" text-anchor="middle" dominant-baseline="middle" stroke="#fff" stroke-width="${fs * 0.35}" fill="#fff">${esc(t.s)}</text>`;
      b += `<text x="${t.x.toFixed(2)}" y="${(-t.y).toFixed(2)}" font-size="${fs}" text-anchor="middle" dominant-baseline="middle" fill="${t.fill || '#111827'}"${t.bold ? ' font-weight="700"' : ''}>${esc(t.s)}</text>`;
    }
    b += F.north(x1 + pad * 0.5, -y1 + pad * 0.1, 20 * u);
    b += F.scaleBar(x0, -y0 + pad * 0.6, Math.max(W, H) * 0.4, 1, 9 * u);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0 - pad} ${-y1 - pad} ${W} ${H}" class="sp-svg" font-family="Pretendard, 'Noto Sans KR', sans-serif">
      <defs>${['g:#16a34a', 'r:#dc2626', 'p:#8b5cf6'].map((s) => { const [k, c] = s.split(':'); return `<marker id="fp-ar${k}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="${c}"/></marker>`; }).join('')}
      <pattern id="fp-hatch" width="${4 * u}" height="${4 * u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${4 * u}" stroke="#8b5cf6" stroke-width="${0.7 * u}"/></pattern></defs>
      <rect x="${x0 - pad}" y="${-y1 - pad}" width="${W}" height="${H}" fill="#fff"/>${b}</svg>`;
  }

  /* ── DWG · DXF (mm) ─────────────────────── */
  function sheets(Bs, r, title) {
    const list = [{ key: 'site', label: '배치도' }].concat(floorsOf(r).map((g) => ({ key: g.key, label: g.b ? `지하${g.b}층 평면도` : `${g.label} 평면도` })));
    const out = { ents: [], texts: [] };
    let ox = 0;
    const all = Bs.ring.concat(r.pk && r.pk.Bm ? r.pk.Bm : []);
    const bx = [Math.min(...all.map((q) => q[0])), Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[0])), Math.max(...all.map((q) => q[1]))];
    const Wd = bx[2] - bx[0] + 20;
    for (const s of list) {
      const m = model(Bs, r, s.key);
      if (!m) continue;
      const T = (q) => [(q[0] - bx[0] + ox) * 1000, (q[1] - bx[1]) * 1000];
      out.ents.push({ l: 'A-SITE', closed: true, pts: Bs.ring.map(T) });
      for (const e of m.M.ents) if (!(s.key === 'site' && e.l === 'A-SITE')) out.ents.push({ l: e.l, closed: e.closed, pts: e.pts.map(T) });
      for (const t of m.M.texts) { const q = T([t.x, t.y]); out.texts.push({ t: 'text', l: t.l, x: q[0], y: q[1], h: t.h * 1000, s: t.s }); }
      const tq = T([bx[0], bx[1] - 4]);
      out.texts.push({ t: 'text', l: 'A-TITLE', x: tq[0] + (bx[2] - bx[0]) * 500, y: tq[1], h: 1500, s: `${title} — ${s.label}` });
      ox += Wd;
    }
    return out;
  }
  function dxf(Bs, r, title) {
    const s = sheets(Bs, r, title);
    // AP.DXF.write는 왼쪽 아래 기준 문자 — 가운데 맞춤 대신 약간 왼쪽으로
    const texts = s.texts.map((t) => Object.assign({}, t, { x: t.x - t.h * 0.3 * String(t.s).length }));
    return AP.DXF.write(LAYERS, s.ents.concat(texts));
  }
  const dwg = (Bs, r, title) => { const s = sheets(Bs, r, title); return toDwg({ ents: s.ents, texts: s.texts.map((t) => Object.assign({}, t, { al: 'c' })) }, LAYERS); };
  /* 도형·문자(mm) → DWG(AutoCAD 2018). 문자 al: l·c·r(세로는 가운데), rot: 라디안 */
  async function toDwg(s, layers) {
    const m = await AP.DXF.acad();
    const doc = new m.CadDocument();
    doc.header.insUnits = 4; // mm
    for (const st of doc.textStyles) st.filename = 'malgun.ttf'; // 기본 글꼴(txt.shx)은 한글이 '?'로 나옴
    const L = {};
    for (const l of layers) { const x = new m.Layer(l.name); x.color = new m.Color(l.color); doc.layers.add(x); L[l.name] = x; }
    for (const e of s.ents) {
      if (e.pts.length < 2) continue;
      if (e.pts.length === 2 && !e.closed) { const ln = new m.Line(new m.XYZ(e.pts[0][0], e.pts[0][1], 0), new m.XYZ(e.pts[1][0], e.pts[1][1], 0)); ln.layer = L[e.l]; doc.entities.add(ln); continue; }
      const pl = new m.LwPolyline(e.pts.map((q) => new m.XY(q[0], q[1])));
      pl.isClosed = !!e.closed; pl.layer = L[e.l]; doc.entities.add(pl);
    }
    for (const t of s.texts) {
      if (!String(t.s).trim()) continue;
      const x = new m.TextEntity(String(t.s)), w = t.w || t.h * 0.6 * String(t.s).length, k = t.al === 'c' ? 0.5 : t.al === 'r' ? 1 : 0, c = Math.cos(t.rot || 0), n = Math.sin(t.rot || 0);
      x.height = t.h; x.rotation = t.rot || 0;
      x.horizontalAlignment = t.al === 'c' ? 1 : t.al === 'r' ? 2 : 0; x.verticalAlignment = 2;
      x.alignmentPoint = new m.XYZ(t.x, t.y, 0);
      x.insertPoint = new m.XYZ(t.x - w * k * c + t.h / 2 * n, t.y - w * k * n - t.h / 2 * c, 0);
      x.layer = L[t.l] || L['A-TEXT'];
      doc.entities.add(x);
    }
    return m.DwgWriter.writeToBuffer(doc);
  }

  return { walkLim, coreCells, model, floorsOf, review, adopt, svgOf, dxf, dwg, toDwg, sheets, LAYERS, _t: { maxRect, subdivide } };
})();
