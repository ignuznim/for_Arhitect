/* 주차 계획 (중간설계)
 *  평면(대지 경계에서 지하 이격 거리만큼 들인 지하층 외곽 · DXF · 이미지)을 넣으면 직각 주차 구획을 자동 배치하고 법정 대수와 비교한다.
 *  - 주차단위구획: 일반 2.5×5.0, 확장형 2.6×5.2, 장애인 3.3×5.0, 차로 6.0m(직각주차)
 *  - 배치: 주 방향(긴 변 2개와 그 직각) × 모듈 오프셋 × 연결 차로 위치를 훑어 가장 많이 놓이는 안
 *  - 결과는 개략 배치(계획 검토용) — 램프·기둥 경간·회전 반경은 설계 도면에서 확정
 */
window.AP = window.AP || {};

AP.Parking = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const S = { el: null, ctx: null, pid: null, store: null, res: null, resKey: '', tool: null, pts: [], cal: [], hover: null, opening: null };
  const uid = () => Math.random().toString(36).slice(2, 9);
  const TYPE = {
    std: { name: '일반형', w: 2.5, d: 5.0, fill: '#ffffff' },
    ext: { name: '확장형', w: 2.6, d: 5.2, fill: '#eef3f9' },
    dis: { name: '장애인', w: 3.3, d: 5.0, fill: '#dbe7f6' },
    ev:  { name: '전기차', w: 2.5, d: 5.0, fill: '#e3f1e0' },
    light: { name: '경형', w: 2.0, d: 3.6, fill: '#fdf6e3' },
    fam: { name: '가족배려', w: 2.6, d: 5.2, fill: '#fde8ef' },
  };

  function settings(p) {
    p.pk = p.pk || {};
    const k = p.pk;
    if (!k.src || k.src === 'rect') k.src = 'site'; // 사각형 입력은 없앰 → 대지 경계(지하)
    delete k.rect;
    k.opt = Object.assign({ aisle: 6, ext: 30, dis: 3, ev: 5, light: 10, fam: 10, floors: '', fh: 3.6, angle: 'auto' }, k.opt || {});
    k.unit = k.unit || 'auto';
    return k;
  }
  const key = (p) => 'pk:' + p.id;

  /* ── 기하 ─────────────────────────────────────── */
  const inside = F.inside;
  const rot = ([x, y], c, s) => [x * c - y * s, x * s + y * c];
  function bbox(r) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; }
  const segX = (a, b, c, d) => {
    const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };

  /* 사각형 [x0,y0,x1,y1]이 경계 안이고 장애물과 겹치지 않는지 */
  function rectOK(R, B, holes) {
    const [x0, y0, x1, y1] = R, e = 0.005;
    const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (const q of [[x0 + e, y0 + e], [x1 - e, y0 + e], [x1 - e, y1 - e], [x0 + e, y1 - e]]) if (!inside(q, B)) return false;
    for (const [x, y] of B) if (x > x0 + 1e-6 && x < x1 - 1e-6 && y > y0 + 1e-6 && y < y1 - 1e-6) return false;
    for (let i = 0; i < 4; i++) for (let j = 0; j < B.length; j++) if (segX(c[i], c[(i + 1) % 4], B[j], B[(j + 1) % B.length])) return false;
    for (const H of holes) {
      const hb = H.bb;
      if (hb[2] <= x0 || hb[0] >= x1 || hb[3] <= y0 || hb[1] >= y1) continue;
      for (const [x, y] of H.r) if (x > x0 && x < x1 && y > y0 && y < y1) return false;
      for (const q of c) if (inside(q, H.r)) return false;
      if (inside([(x0 + x1) / 2, (y0 + y1) / 2], H.r)) return false;
      for (let i = 0; i < 4; i++) for (let j = 0; j < H.r.length; j++) if (segX(c[i], c[(i + 1) % 4], H.r[j], H.r[(j + 1) % H.r.length])) return false;
    }
    return true;
  }
  const ptFree = (q, B, holes) => inside(q, B) && !holes.some((H) => !(H.bb && (q[0] < H.bb[0] || q[0] > H.bb[2] || q[1] < H.bb[1] || q[1] > H.bb[3])) && inside(q, H.r));

  /* ── 배치 ─────────────────────────────────────── */
  /* 한 방향(θ)·오프셋·연결 차로 위치에서의 배치 */
  function layoutOne(B0, H0, E0, th, off, crossAt, o) {
    const c = Math.cos(-th), s = Math.sin(-th);
    const B = B0.map((q) => rot(q, c, s));
    const holes = H0.map((h) => { const r = h.map((q) => rot(q, c, s)); return { r, bb: bbox(r) }; });
    const E = E0 ? rot(E0, c, s) : null;
    const [x0, y0, x1, y1] = bbox(B);
    const A = o.aisle, D = o.depth, per = 2 * D + A;
    // 연결(세로) 차로
    let xc = crossAt === 'entry' && E ? E[0] : crossAt === 'left' ? x0 + A / 2 + 0.2 : crossAt === 'right' ? x1 - A / 2 - 0.2 : (x0 + x1) / 2;
    xc = Math.max(x0 + A / 2, Math.min(x1 - A / 2, xc));
    const cross = [xc - A / 2, xc + A / 2];
    const rows = [], aisles = [];
    for (let ys = y0 - per + off; ys < y1; ys += per) {
      const ay = [ys + D, ys + D + A];
      const mid = (ay[0] + ay[1]) / 2;
      // 차로가 연결 차로와 이어지는지
      if (!ptFree([xc, mid], B, holes)) continue;
      // 차로 구간(연결 차로에서 양쪽으로 이어진 부분)
      let L = xc, R = xc;
      const st = 0.25;
      while (L - st > x0 && ptFree([L - st, ay[0] + 0.3], B, holes) && ptFree([L - st, ay[1] - 0.3], B, holes) && ptFree([L - st, mid], B, holes)) L -= st;
      while (R + st < x1 && ptFree([R + st, ay[0] + 0.3], B, holes) && ptFree([R + st, ay[1] - 0.3], B, holes) && ptFree([R + st, mid], B, holes)) R += st;
      if (R - L < A) continue;
      aisles.push([L, ay[0], R, ay[1]]);
      rows.push({ y: [ys, ys + D], face: 'up', ax: [L, R], aisle: ay });
      rows.push({ y: [ay[1], ay[1] + D], face: 'down', ax: [L, R], aisle: ay });
    }
    const placeRow = (row, w) => {
      const out = [];
      const [L, R] = row.ax;
      let x = L;
      while (x + w <= R + 1e-6) {
        if (x < cross[1] && x + w > cross[0]) { x = Math.max(x + 0.25, cross[1]); continue; }
        const rc = [x, row.y[0], x + w, row.y[1]];
        if (rectOK(rc, B, holes)) { out.push(rc); x += w; } else x += 0.25;
      }
      return out;
    };
    for (const r of rows) { r.w = TYPE.std.w; r.st = placeRow(r, r.w); }
    const count = () => rows.reduce((a, r) => a + r.st.length, 0);
    // 확장형 비율 맞추기 — 진입부에서 가까운 줄부터 2.6m 폭으로
    if (o.ext > 0) {
      const order = rows.map((r, i) => [i, E ? Math.abs((r.y[0] + r.y[1]) / 2 - E[1]) : i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
      for (const i of order) {
        const n = count(), ext = rows.filter((r) => r.w === TYPE.ext.w).reduce((a, r) => a + r.st.length, 0);
        if (ext >= Math.ceil(n * o.ext / 100)) break;
        rows[i].w = TYPE.ext.w; rows[i].st = placeRow(rows[i], rows[i].w);
      }
    }
    const back = (q) => rot(q, Math.cos(th), Math.sin(th));
    const stalls = [];
    for (const r of rows) r.st.forEach((rc, k) => stalls.push({ rc, row: r, k, type: r.w === TYPE.ext.w ? 'ext' : 'std', face: r.face }));
    return { th, off, crossAt, n: stalls.length, stalls, rows, aisles, cross: [cross[0], y0, cross[1], y1], B, holes, E, back };
  }

  function edgeAngles(B) {
    const es = B.map((q, i) => { const r = B[(i + 1) % B.length]; return { a: Math.atan2(r[1] - q[1], r[0] - q[0]), L: F.dist(q, r) }; }).sort((a, b) => b.L - a.L);
    const out = [];
    for (const e of es.slice(0, 3)) for (const a of [e.a, e.a + Math.PI / 2]) {
      const n = ((a % Math.PI) + Math.PI) % Math.PI;
      if (!out.some((x) => Math.abs(x - n) < 0.02 || Math.abs(Math.abs(x - n) - Math.PI) < 0.02)) out.push(n);
    }
    return out.slice(0, 4);
  }

  function layout(B, holes, E, o) {
    const opt = { aisle: +o.aisle || 6, depth: o.ext > 0 ? TYPE.ext.d : TYPE.std.d, ext: +o.ext || 0 };
    const angles = o.angle === 'auto' ? edgeAngles(B) : [(+o.angle || 0) * Math.PI / 180];
    const per = 2 * opt.depth + opt.aisle;
    let best = null;
    for (const th of angles) for (const crossAt of (E ? ['entry', 'left', 'right'] : ['left', 'right', 'mid'])) for (let off = 0; off < per; off += 0.5) {
      const r = layoutOne(B, holes, E, th, off, crossAt, opt);
      if (!best || r.n > best.n) best = r;
    }
    if (!best) return null;
    assign(best, E, o);
    return best;
  }

  /* 장애인·전기차 구획 지정 — 진입부에서 가까운 순 */
  function assign(r, E, o) {
    const total0 = r.stalls.length;
    const cen = (s) => [(s.rc[0] + s.rc[2]) / 2, (s.rc[1] + s.rc[3]) / 2];
    const E2 = r.E || [r.cross[0], r.cross[1]];
    const nd = total0 >= 10 ? Math.max(1, Math.ceil(total0 * (+o.dis || 0) / 100)) : 0;
    // 장애인·가족배려는 승강기(코어) 가까이, 없으면 진입부 가까이
    const cores = (r.holes || []).map((h) => { const q = h.r; return [q.reduce((a, x) => a + x[0], 0) / q.length, q.reduce((a, x) => a + x[1], 0) / q.length]; });
    const near = (s) => (cores.length ? Math.min(...cores.map((c) => F.dist(cen(s), c))) : F.dist(cen(s), E2));
    const byDist = [...r.stalls].sort((a, b) => near(a) - near(b));
    let made = 0;
    for (const s of byDist) {
      if (made >= nd) break;
      if (s.type === 'dis' || s.dead) continue;
      // 같은 줄 이웃 구획과 합쳐 3.3m 폭
      const nb = r.stalls.find((t) => t.row === s.row && !t.dead && t.type !== 'dis' && Math.abs(t.rc[0] - s.rc[2]) < 1e-6) || r.stalls.find((t) => t.row === s.row && !t.dead && t.type !== 'dis' && Math.abs(t.rc[2] - s.rc[0]) < 1e-6);
      if (!nb) continue;
      const x0 = Math.min(s.rc[0], nb.rc[0]);
      s.type = 'dis'; s.rc = [x0, s.rc[1], x0 + TYPE.dis.w, s.rc[3]]; s.walk = [x0 + TYPE.dis.w, s.rc[1], Math.max(s.rc[2], nb.rc[2]), s.rc[3]];
      nb.dead = true; made++;
    }
    r.stalls = r.stalls.filter((s) => !s.dead);
    // 가족배려(임산부·영유아 동반, 서울시 조례 30면 이상 10%) — 확장형 우선, 코어 가까이
    const nf = r.stalls.length >= (+o.famFrom || 30) ? Math.ceil(r.stalls.length * (+o.fam || 0) / 100) : 0;
    let fm = 0;
    for (const s of [...r.stalls].sort((a, b) => (a.type === 'ext' ? 0 : 1) - (b.type === 'ext' ? 0 : 1) || near(a) - near(b))) { if (fm >= nf) break; if (s.type === 'ext' || s.type === 'std') { s.type = 'fam'; fm++; } }
    // 경형 — 진입부에서 먼 일반형
    const nl = Math.floor(r.stalls.length * (+o.light || 0) / 100);
    let lt = 0;
    for (const s of [...r.stalls].sort((a, b) => F.dist(cen(b), E2) - F.dist(cen(a), E2))) { if (lt >= nl) break; if (s.type === 'std') { s.type = 'light'; lt++; } }
    const ne = Math.ceil(r.stalls.length * (+o.ev || 0) / 100);
    let ev = 0;
    for (const s of [...r.stalls].sort((a, b) => F.dist(cen(a), E2) - F.dist(cen(b), E2))) { if (ev >= ne) break; if (s.type === 'std') { s.type = 'ev'; ev++; } }
    r.n = r.stalls.length;
    r.count = { std: 0, ext: 0, dis: 0, ev: 0, light: 0, fam: 0 };
    for (const s of r.stalls) r.count[s.type]++;
    // 번호: 줄 순서 → x 순서
    r.stalls.sort((a, b) => a.row.y[0] - b.row.y[0] || a.rc[0] - b.rc[0]).forEach((s, i) => { s.no = i + 1; });
  }

  /* ── 입력 → 경계 ──────────────────────────────── */
  function unitScale(k, span) {
    if (k.unit === 'mm') return 0.001;
    if (k.unit === 'cm') return 0.01;
    if (k.unit === 'm') return 1;
    return span > 2000 ? 0.001 : span > 300 ? 0.01 : 1;
  }
  const closedRings = (ents) => ents.filter((e) => e.t === 'L' && e.p.length >= 9).map((e) => {
    const r = []; for (let i = 0; i < e.p.length; i += 3) r.push([e.p[i], e.p[i + 1]]);
    const cl = e.c || F.dist(r[0], r[r.length - 1]) < 1e-3 * Math.max(1, F.dist(r[0], r[1]));
    if (cl && F.dist(r[0], r[r.length - 1]) < 1e-9) r.pop();
    return cl && r.length >= 3 ? { l: e.l, r, a: Math.abs(F.area(r)) } : null;
  }).filter(Boolean);

  /* 현재 입력에서 경계(m)·장애물·배경선·진입점 */
  function geometry(p) {
    const k = settings(p), st = S.store || {};
    if (k.src === 'site') {
      const r = st.site;
      if (!r) return null;
      // 지하층 외곽 = 대지 경계에서 지하 이격 거리만큼 안으로(04 배치 계획과 같은 값)
      const sp = AP.SitePlan ? AP.SitePlan.settings(p) : { bsmt: 1 };
      const bs = Math.max(0, +sp.bsmt || 0);
      const B = bs ? AP.Plan.inset(r, bs) : r;
      const ap = sp.applied || null;
      const auto = ap ? (ap.cores || []).concat(ap.ramp ? [ap.ramp] : []) : [];
      return { B, site: r, bsmt: bs, holes: auto.concat((k.rholes || []).map((h) => h.r)), autoHoles: auto.length, bg: [], E: k.entry || (ap && ap.E) || B[0], unit: 1, off: [0, 0], applied: ap };
    }
    if (k.src === 'dxf') {
      const dx = st.dxf;
      if (!dx) return null;
      const rings = closedRings(dx.ents);
      if (!rings.length) return { err: 'DXF에서 닫힌 폴리라인을 찾지 못했습니다. 주차장 외곽선을 닫힌 폴리라인으로 그려 주세요.' };
      const cand = k.bLayer ? rings.filter((x) => x.l === k.bLayer) : rings;
      const outer = (cand.length ? cand : rings).reduce((a, b) => (b.a > a.a ? b : a));
      const bb = bbox(outer.r), span = Math.max(bb[2] - bb[0], bb[3] - bb[1]);
      const sc = unitScale(k, span), off = [bb[0], bb[1]];
      const tf = (q) => [(q[0] - off[0]) * sc, (q[1] - off[1]) * sc];
      const B = outer.r.map(tf);
      const holes = rings.filter((x) => x !== outer && x.a < outer.a * 0.5 && x.a * sc * sc > 0.04 && inside(F.centroid(x.r), outer.r) && (!k.hLayers || !k.hLayers.length || k.hLayers.includes(x.l))).map((x) => x.r.map(tf));
      const bg = [];
      for (const e of dx.ents) if (e.t === 'L') for (let i = 0; i + 5 < e.p.length && bg.length < 60000; i += 3) bg.push([...tf([e.p[i], e.p[i + 1]]), ...tf([e.p[i + 3], e.p[i + 4]])]);
      return { B, holes: holes.concat((k.rholes || []).map((h) => h.r)), bg, E: k.entry || B[0], unit: sc, off, layers: [...new Set(rings.map((x) => x.l))], area: outer.a * sc * sc };
    }
    if (k.src === 'img') {
      if (!st.img) return null;
      if (!k.img || !k.img.scale) return { need: 'scale' };
      if (!k.img.B || k.img.B.length < 3) return { need: 'boundary' };
      return { B: k.img.B, holes: (k.rholes || []).map((h) => h.r), bg: [], E: k.entry || k.img.B[0], unit: 1, off: [0, 0], img: true };
    }
    return null;
  }

  /* ── 그림 ─────────────────────────────────────── */
  function svgOf(p, G, r, opt = {}) {
    const k = settings(p);
    const [x0, y0, x1, y1] = bbox(G.site || G.B);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.06 + 2;
    const W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2, u = Math.max(W, H) / 900;
    const vb = `${x0 - pad} ${-y1 - pad} ${W} ${H}`;
    const T = (q) => (r ? r.back(q) : q);
    const poly = (pts, attrs) => `<path d="${F.path(pts)}" ${attrs}/>`;
    const rectPts = (rc) => [[rc[0], rc[1]], [rc[2], rc[1]], [rc[2], rc[3]], [rc[0], rc[3]]].map(T);
    let b = '';
    if (G.img && S.store && S.store.img && k.img && k.img.scale) {
      const im = S.store.img, s = k.img.scale;
      b += `<image href="${im.url}" x="0" y="${-im.h * s}" width="${im.w * s}" height="${im.h * s}" opacity="${opt.dimImg ? 0.45 : 0.7}" preserveAspectRatio="none"/>`;
    }
    if (G.bg && G.bg.length) b += `<path d="${G.bg.map((l) => `M${l[0].toFixed(2)} ${(-l[1]).toFixed(2)}L${l[2].toFixed(2)} ${(-l[3]).toFixed(2)}`).join('')}" stroke="#b9bdc2" stroke-width="${0.6 * u}" fill="none"/>`;
    b += poly(G.B, `fill="#f6f6f4" fill-opacity="${G.img ? 0.35 : 1}" stroke="#23272d" stroke-width="${2.2 * u}"`);
    if (G.site) b += poly(G.site, `fill="none" stroke="#c0392b" stroke-width="${1.4 * u}" stroke-dasharray="${8 * u} ${3 * u} ${2 * u} ${3 * u}"`);
    if (r) {
      b += r.aisles.map((a) => poly(rectPts(a), 'fill="#e9ebee" stroke="none"')).join('');
      // 연결 차로(경계 안만 보이도록 경계로 자름)
      b += `<clipPath id="pk-clip"><path d="${F.path(G.B)}"/></clipPath>`;
      b += `<g clip-path="url(#pk-clip)">${poly(rectPts(r.cross), 'fill="#e9ebee" stroke="none"')}</g>`;
      // 주행 방향 표시
      for (const a of r.aisles) {
        const ym = (a[1] + a[3]) / 2, L = a[2] - a[0];
        for (let t = 0.15; t < 1; t += Math.max(0.2, 14 / L)) {
          const p1 = T([a[0] + L * t, ym]), p2 = T([a[0] + L * t + 2.2, ym]);
          b += `<line x1="${p1[0]}" y1="${-p1[1]}" x2="${p2[0]}" y2="${-p2[1]}" stroke="#9aa0a6" stroke-width="${1.4 * u}" marker-end="url(#pk-ar)"/>`;
        }
      }
      for (const s of r.stalls) {
        b += poly(rectPts(s.rc), `fill="${TYPE[s.type].fill}" stroke="#4a5058" stroke-width="${0.9 * u}"`);
        if (s.walk) b += poly(rectPts(s.walk), `fill="url(#pk-hatch)" stroke="#4a5058" stroke-width="${0.6 * u}"`);
        const c = T([(s.rc[0] + s.rc[2]) / 2, (s.rc[1] + s.rc[3]) / 2]);
        const fs = Math.min(1.1, (s.rc[2] - s.rc[0]) * 0.42);
        if (opt.labels !== false) b += `<text x="${c[0].toFixed(2)}" y="${(-c[1] + fs * 0.35).toFixed(2)}" font-size="${fs}" text-anchor="middle" fill="${s.type === 'std' || s.type === 'ext' ? '#4a5058' : '#1f4e79'}" font-weight="${s.type === 'std' ? 400 : 700}">${s.type === 'dis' ? '♿' : s.type === 'ev' ? 'EV' : s.type === 'light' ? '경' : s.type === 'fam' ? '배려' : s.no}</text>`;
      }
    }
    for (const h of G.holes) b += poly(h, `fill="url(#pk-hatch)" stroke="#23272d" stroke-width="${1.2 * u}"`);
    // 진입
    if (G.E) b += `<circle cx="${G.E[0]}" cy="${-G.E[1]}" r="${9 * u}" fill="#c0392b"/><text x="${G.E[0]}" y="${-G.E[1] + 3.5 * u}" font-size="${10 * u}" text-anchor="middle" fill="#fff" font-weight="700">IN</text>`;
    // 그리는 중
    if (opt.draft) b += opt.draft;
    const sb = F.scaleBar(x0, -y0 + pad * 0.6, Math.max(W, H) * 0.5, 1, 10 * u);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" class="pk-svg" font-family="Pretendard, 'Noto Sans KR', sans-serif">
      <defs><marker id="pk-ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#9aa0a6"/></marker>
      <pattern id="pk-hatch" width="${4 * u}" height="${4 * u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${4 * u}" stroke="#6b7178" stroke-width="${0.8 * u}"/></pattern></defs>
      <rect x="${x0 - pad}" y="${-y1 - pad}" width="${W}" height="${H}" fill="#fff"/>${b}${sb}</svg>`;
  }

  function dxfOut(p, G, r) {
    const T = (q) => { const w = r.back(q); return [w[0] / G.unit + G.off[0], w[1] / G.unit + G.off[1]]; };
    const pts = (rc) => [[rc[0], rc[1]], [rc[2], rc[1]], [rc[2], rc[3]], [rc[0], rc[3]]].map(T);
    const L = { std: 'P-STALL', ext: 'P-STALL-EXT', dis: 'P-STALL-DIS', ev: 'P-STALL-EV', light: 'P-STALL-LIGHT', fam: 'P-STALL-FAM' };
    const ents = [];
    ents.push({ l: 'P-BNDY', closed: true, pts: G.B.map((q) => [q[0] / G.unit + G.off[0], q[1] / G.unit + G.off[1]]) });
    for (const a of r.aisles) ents.push({ l: 'P-AISLE', closed: true, pts: pts(a) });
    ents.push({ l: 'P-AISLE', closed: true, pts: pts(r.cross) });
    for (const s of r.stalls) {
      ents.push({ l: L[s.type], closed: true, pts: pts(s.rc) });
      if (s.walk) ents.push({ l: 'P-STALL-DIS', closed: true, pts: pts(s.walk) });
      const c = T([(s.rc[0] + s.rc[2]) / 2 - 0.4, (s.rc[1] + s.rc[3]) / 2]);
      ents.push({ t: 'text', l: 'P-TEXT', x: c[0], y: c[1], h: 0.5 / G.unit, s: s.type === 'dis' ? 'H' : s.type === 'ev' ? 'EV' : s.type === 'light' ? 'L' : s.type === 'fam' ? 'F' : String(s.no) });
    }
    return AP.DXF.write([{ name: 'P-BNDY', color: 7 }, { name: 'P-AISLE', color: 8 }, { name: 'P-STALL', color: 3 }, { name: 'P-STALL-EXT', color: 4 }, { name: 'P-STALL-DIS', color: 5 }, { name: 'P-STALL-EV', color: 2 }, { name: 'P-STALL-LIGHT', color: 40 }, { name: 'P-STALL-FAM', color: 210 }, { name: 'P-TEXT', color: 7 }], ents);
  }

  /* ── 화면 ─────────────────────────────────────── */
  const SRC = [['site', '대지 경계(지하)'], ['dxf', 'CAD 평면(DXF·DWG)'], ['img', '평면 이미지']];
  function compute(p) {
    const k = settings(p), G = geometry(p);
    if (!G || G.err || G.need) return { G, r: null };
    const sig = JSON.stringify([k.src, k.opt, k.entry, k.rholes, k.unit, k.bLayer, k.hLayers, k.img && k.img.B, S.store && S.store.sig, k.src === 'site' && [G.B, G.holes]]);
    if (S.resKey !== sig) { S.resKey = sig; S.res = layout(G.B, G.holes, G.E, k.opt); }
    return { G, r: S.res };
  }

  /* 대지 경계(지하) 입력 — 지하 이격 거리 검토 */
  function siteBox(p, G) {
    const sp = AP.SitePlan ? AP.SitePlan.settings(p) : { bsmt: 1 };
    const A0 = G && G.site ? Math.abs(F.area(G.site)) : 0, A1 = G && G.B ? Math.abs(F.area(G.B)) : 0;
    const ap = G && G.applied;
    return `<label class="fld"><span>지하 이격 거리</span><input type="number" step="0.1" min="0" data-pk-bsmt value="${esc(sp.bsmt)}"><em>m</em></label>
      ${G && G.site ? `<p class="small">대지 경계 ${fmt(A0, 1)}㎡ → 지하층 외곽 ${fmt(A1, 1)}㎡ (둘레 ${fmt(G.site.reduce((a, q, i) => a + F.dist(q, G.site[(i + 1) % G.site.length]), 0), 1)}m × ${fmt(G.bsmt, 2)}m 들임)</p>` : ''}
      <p class="small muted">지하층은 건축선을 넘을 수 있으나(건축법 제47조 단서) 인접 대지 경계는 넘을 수 없습니다. 흙막이 벽체·시공 여유로 통상 1.0~1.5m 띄웁니다. 대지 경계는 01 대지 정보의 지적(또는 계획 경계)입니다.</p>
      ${ap ? `<p class="small">04 배치 계획 적용안의 코어 ${(ap.cores || []).length}개${ap.ramp ? '·경사로' : ''}를 장애물로 뺐습니다. <button class="link" data-pk="go-siteplan">배치 계획 보기</button></p>` : '<p class="small muted">04 배치 계획에서 안을 적용하면 코어·경사로 위치가 자동으로 장애물로 들어갑니다. <button class="link" data-pk="go-siteplan">배치 계획으로</button></p>'}`;
  }

  function html(p) {
    const k = settings(p), o = k.opt, rv = AP.Review.run(p);
    const req = rv.parking ? rv.parking.total : 0;
    const { G, r } = compute(p);
    const fl = Math.max(1, Math.round(+o.floors || 0) || 1);
    const per = r ? r.n : 0, cap = per * fl;
    const needFl = per ? Math.ceil(req / per) : null;
    const area = G && G.B ? Math.abs(F.area(G.B)) : 0;
    const tool = S.tool;
    const toolBtn = (id, label) => `<button class="${tool === id ? 'on' : ''}" data-pk="tool" data-id="${id}">${label}</button>`;
    let draft = '';
    if (tool === 'scale' && S.cal.length) draft = S.cal.map((q) => `<circle cx="${q[0]}" cy="${-q[1]}" r="0.6" fill="#c0392b"/>`).join('');
    if ((tool === 'boundary' || tool === 'hole') && S.pts.length) draft = `<path d="${F.path(S.pts, false)}" fill="none" stroke="#c0392b" stroke-width="0.25" stroke-dasharray="0.6 0.4"/>` + S.pts.map((q) => `<circle cx="${q[0]}" cy="${-q[1]}" r="0.35" fill="#c0392b"/>`).join('');
    let figure = '';
    if (k.src === 'img' && S.store && S.store.img && (!k.img || !k.img.scale)) {
      const im = S.store.img;
      figure = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-im.h} ${im.w} ${im.h}" class="pk-svg" data-imgpx="1"><image href="${im.url}" x="0" y="${-im.h}" width="${im.w}" height="${im.h}"/>${S.cal.map((q) => `<circle cx="${q[0]}" cy="${-q[1]}" r="${im.w / 150}" fill="#c0392b"/>`).join('')}</svg>`;
    } else if (G && G.B) figure = svgOf(p, G, r, { draft, labels: k.labels !== false });
    else if (G && G.need === 'boundary') figure = svgOf(p, { B: [[0, 0], [S.store.img.w * k.img.scale, 0], [S.store.img.w * k.img.scale, S.store.img.h * k.img.scale], [0, S.store.img.h * k.img.scale]], holes: [], img: true, E: null }, null, { draft, dimImg: true });
    const msg = G && G.err ? G.err : !G ? (k.src === 'dxf' ? 'DXF·DWG 평면을 넣어 주세요(끌어다 놓기 가능).' : k.src === 'img' ? '평면 이미지(PNG·JPG)를 넣어 주세요.' : k.src === 'site' ? '대지 경계를 불러오지 못했습니다. 01 대지 정보에서 필지를 조회하거나 대지면적을 입력하세요.' : '')
      : G.need === 'scale' ? '① 축척 맞추기: [축척 두 점]을 누르고 평면에서 길이를 아는 두 점(예: 기둥 중심 간 8.4m)을 클릭하세요.'
        : G.need === 'boundary' ? '② [주차 영역 그리기]로 주차장 외곽을 차례로 클릭하고, 첫 점을 다시 누르거나 [닫기]로 마칩니다.' : '';
    const opt = (arr, v) => arr.map(([a, n]) => `<option value="${a}" ${String(v) === String(a) ? 'selected' : ''}>${n}</option>`).join('');
    return `
    <div class="pk">
      <aside class="pk-panel">
        <section class="card">
          <h3>평면 입력</h3>
          <div class="seg seg-wrap">${SRC.map(([id, n]) => `<button class="${k.src === id ? 'on' : ''}" data-pk="src" data-id="${id}">${n}</button>`).join('')}</div>
          ${k.src === 'dxf' ? `<label class="btn block">DXF·DWG 평면 불러오기<input type="file" accept=".dxf,.dwg" data-pk-file="dxf" hidden></label>
            ${S.store && S.store.dxf ? `<p class="small">${esc(S.store.dxf.name)} · 레이어 ${G && G.layers ? G.layers.length : 0}개${G && G.area ? ` · 외곽 ${fmt(G.area, 0)}㎡` : ''}</p>
            <label class="fld"><span>외곽선 레이어</span><select data-pkf="bLayer"><option value="">자동(가장 큰 닫힌 선)</option>${(G && G.layers || []).map((l) => `<option ${k.bLayer === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
            <label class="fld"><span>도면 단위</span><select data-pkf="unit">${opt([['auto', '자동'], ['mm', 'mm'], ['cm', 'cm'], ['m', 'm']], k.unit)}</select></label>` : ''}
            <p class="small muted">가장 큰 닫힌 폴리라인을 주차 영역, 그 안의 닫힌 폴리라인(코어·기둥·램프)을 장애물로 봅니다. 결과 DXF는 원래 좌표·단위로 나갑니다.</p>` : ''}
          ${k.src === 'img' ? `<label class="btn block">평면 이미지 불러오기<input type="file" accept="image/*" data-pk-file="img" hidden></label>
            ${S.store && S.store.img ? `<div class="seg seg-wrap">${toolBtn('scale', '축척 두 점')}${toolBtn('boundary', '주차 영역 그리기')}</div>
              ${k.img && k.img.scale ? `<p class="small">축척 1px = ${fmt(k.img.scale * 1000, 1)}mm ${k.img.B ? `· 영역 ${fmt(Math.abs(F.area(k.img.B)), 0)}㎡` : ''}</p>` : ''}` : ''}
            <p class="small muted">스캔·캡처한 평면도 위에 직접 그립니다. 이미지는 이 브라우저에만 보관됩니다.</p>` : ''}
          ${k.src === 'site' ? siteBox(p, G) : ''}
          ${G && G.B ? `<div class="seg seg-wrap">${toolBtn('entry', '진입 위치')}${toolBtn('hole', '장애물 추가')}${(k.rholes || []).length ? '<button data-pk="clear-holes">장애물 지우기</button>' : ''}</div>` : ''}
          ${S.pts.length ? `<div class="row gap"><button class="primary" data-pk="close">닫기 (${S.pts.length}점)</button><button data-pk="undo">한 점 취소</button><button data-pk="cancel">취소</button></div>` : ''}
        </section>
        <section class="card">
          <h3>배치 조건</h3>
          <div class="grid2">
            <label class="fld"><span>차로 폭</span><input type="number" step="0.1" data-pkf="opt.aisle" value="${esc(o.aisle)}"><em>m</em></label>
            <label class="fld"><span>배치 방향</span><select data-pkf="opt.angle">${opt([['auto', '자동(벽 방향)'], ['0', '0°'], ['90', '90°'], ['45', '45°']], o.angle)}</select></label>
            <label class="fld"><span>확장형 비율</span><input type="number" step="1" data-pkf="opt.ext" value="${esc(o.ext)}"><em>%</em></label>
            <label class="fld"><span>장애인 비율</span><input type="number" step="0.5" data-pkf="opt.dis" value="${esc(o.dis)}"><em>%</em></label>
            <label class="fld"><span>전기차 비율</span><input type="number" step="1" data-pkf="opt.ev" value="${esc(o.ev)}"><em>%</em></label>
            <label class="fld"><span>경형 비율</span><input type="number" step="1" data-pkf="opt.light" value="${esc(o.light)}"><em>%</em></label>
            <label class="fld"><span>가족배려 비율</span><input type="number" step="1" data-pkf="opt.fam" value="${esc(o.fam)}"><em>%</em></label>
            ${true ? `<label class="fld"><span>주차층 수</span><input type="number" step="1" min="1" data-pkf="opt.floors" value="${esc(o.floors)}" placeholder="${needFl || 1}"><em>층</em></label>` : ''}
          </div>
          <p class="small muted">직각주차 기준(주차장법 시행규칙): 일반 2.5×5.0m, 확장형 2.6×5.2m, 장애인 3.3×5.0m, 차로 6.0m. 확장형 의무 비율·장애인·전기차 비율은 규모와 조례에 따라 다르니 확인하세요.</p>
        </section>
      </aside>
      <div class="pk-main">
        <section class="card">
          <div class="ck-summary pk-stats">
            <div class="stat"><span>배치 대수</span><b>${r ? per : '-'}</b><small>층당</small></div>
            ${true ? `<div class="stat"><span>${fl}개 층 합계</span><b>${r ? cap : '-'}</b><small>대</small></div>` : ''}
            <div class="stat ${req && r ? (cap >= req ? 'ok' : 'bad') : ''}"><span>법정 대수</span><b>${req || '-'}</b><small>${req ? (r ? (cap >= req ? `충족 (+${cap - req})` : `부족 ${req - cap}대`) : '') : '02 법규 검토에 용도·면적 입력'}</small></div>
            ${r ? `<div class="stat"><span>필요 주차층</span><b>${needFl || '-'}</b><small>층(이 평면 기준)</small></div>` : ''}
            ${r ? `<div class="stat"><span>대당 면적</span><b>${fmt(area / Math.max(1, per), 1)}</b><small>㎡/대 (통상 30~35)</small></div>` : ''}
          </div>
          ${r ? `<p class="small">구획: 일반 ${r.count.std} · 확장형 ${r.count.ext}${per ? ` (${fmt(r.count.ext / per * 100, 0)}%)` : ''} · 장애인 ${r.count.dis} · 전기차 ${r.count.ev} · 경형 ${r.count.light} · 가족배려 ${r.count.fam} · 방향 ${fmt(((r.th * 180 / Math.PI) % 180 + 180) % 180, 0)}°
            ${+o.floors !== 0 && fl > 0 ? ` · 램프(직선 17%) 약 ${fmt((+o.fh || 3.6) / 0.17, 1)}m 필요` : ''}</p>` : ''}
          ${msg ? `<p class="warn-line">${esc(msg)}</p>` : ''}
          <div class="pk-fig ${tool ? 'picking' : ''}">${figure || '<div class="pk-drop">평면을 여기로 끌어다 놓을 수 있습니다 (DXF · DWG · PNG · JPG)</div>'}</div>
          <div class="row gap wrap">
            <label class="chk"><input type="checkbox" data-pkf="labels" ${k.labels !== false ? 'checked' : ''}> 번호 표시</label>
            <span class="grow"></span>
            <button data-pk="svg" ${r ? '' : 'disabled'}>SVG</button><button data-pk="png" ${r ? '' : 'disabled'}>PNG</button><button class="primary" data-pk="dxf" ${r ? '' : 'disabled'}>DXF (구획·차로)</button>
            <button data-pk="apply" ${r ? '' : 'disabled'} title="02 법규 검토의 지하 층수에 반영">지하 층수 반영</button>
          </div>
          <p class="small muted">자동 배치는 개략 검토용입니다. 기둥 경간(통상 8.1~8.4m에 3대), 회전 반경, 램프·경사로, 보행 통로는 설계에서 확정하세요.</p>
        </section>
      </div>
    </div>`;
  }

  /* ── 이벤트 ───────────────────────────────────── */
  function draw() {
    if (!S.el || !S.el.isConnected) return;
    const y = window.scrollY;
    S.el.innerHTML = html(S.ctx.current());
    window.scrollTo(0, y);
  }
  const p_ = () => S.ctx.current();
  const saveStore = async (p) => { S.store.sig = uid(); try { await AP.M3.store(key(p), S.store); } catch (e) { S.ctx.toast('이 브라우저에 저장하지 못했습니다(파일이 큼).'); } };

  async function openFile(f) {
    const p = p_(), k = settings(p);
    S.store = S.store || {};
    if (/\.(dxf|dwg)$/i.test(f.name)) {
      const buf = await f.arrayBuffer();
      try {
        if (/\.dwg$/i.test(f.name)) S.ctx.toast('DWG를 DXF로 변환하는 중…');
        const dx = AP.DXF.parse(await AP.DXF.readFile(f.name, buf));
        S.store.dxf = { name: f.name, ents: dx.ents.filter((e) => e.t === 'L') };
        k.src = 'dxf'; k.entry = null; k.rholes = []; k.bLayer = '';
      } catch (e) { return S.ctx.toast(e.message); }
    } else if (/^image\//.test(f.type)) {
      const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      S.store.img = { url, w: im.naturalWidth, h: im.naturalHeight, name: f.name };
      k.src = 'img'; k.img = {}; k.entry = null; k.rholes = []; S.tool = 'scale'; S.cal = [];
    } else return S.ctx.toast('DXF 또는 이미지 파일을 넣어 주세요.');
    S.ctx.save(p); await saveStore(p); draw();
  }

  function svgPoint(e) {
    const svg = e.target.closest('svg.pk-svg');
    if (!svg) return null;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { q: [q.x, -q.y], img: svg.dataset.imgpx === '1' };
  }

  function onFigClick(e) {
    if (!S.tool) return false;
    const hit = svgPoint(e);
    if (!hit) return false;
    const p = p_(), k = settings(p);
    let q = hit.q;
    if (S.tool === 'scale') {
      // 축척 전에는 픽셀 좌표, 축척 후에는 m 좌표 → 픽셀로 환산해 보관
      if (!hit.img && k.img && k.img.scale) q = [q[0] / k.img.scale, q[1] / k.img.scale];
      S.cal.push(q);
      if (S.cal.length === 2) {
        const px = F.dist(S.cal[0], S.cal[1]);
        const L = parseFloat(prompt('두 점 사이 실제 거리(m)를 입력하세요.', '8.4'));
        if (L > 0 && px > 0) {
          const old = k.img && k.img.scale;
          k.img = k.img || {}; k.img.scale = L / px;
          if (old && k.img.B) k.img.B = k.img.B.map((v) => [v[0] / old * k.img.scale, v[1] / old * k.img.scale]);
          S.tool = k.img.B ? null : 'boundary'; S.ctx.save(p);
        }
        S.cal = [];
      }
      draw(); return true;
    }
    if (S.tool === 'entry') { k.entry = q; S.tool = null; S.ctx.save(p); draw(); return true; }
    if (S.tool === 'boundary' || S.tool === 'hole') {
      if (S.pts.length >= 3 && F.dist(q, S.pts[0]) < Math.max(0.8, F.dist(S.pts[0], S.pts[1]) * 0.06)) return finish(), true;
      if (S.tool === 'hole' && S.pts.length === 1 && e.shiftKey) {
        const a = S.pts[0]; S.pts = [a, [q[0], a[1]], q, [a[0], q[1]]]; return finish(), true;
      }
      S.pts.push(q); draw(); return true;
    }
    return false;
  }
  function finish() {
    const p = p_(), k = settings(p);
    if (S.pts.length >= 3) {
      if (S.tool === 'boundary') { k.img = k.img || {}; k.img.B = AP.Plan.ccw(S.pts); }
      else (k.rholes = k.rholes || []).push({ id: uid(), r: S.pts });
      S.ctx.save(p);
    }
    S.pts = []; S.tool = null; draw();
  }

  async function onClick(e) {
    if (e.target.closest('.pk-fig') && onFigClick(e)) return;
    const b = e.target.closest('[data-pk]');
    if (!b) return;
    const p = p_(), k = settings(p), act = b.dataset.pk;
    if (act === 'src') { k.src = b.dataset.id; k.entry = null; S.tool = null; S.pts = []; S.ctx.save(p); if (k.src === 'site') await loadSite(p); return draw(); }
    if (act === 'tool') { S.tool = S.tool === b.dataset.id ? null : b.dataset.id; S.pts = []; S.cal = []; if (S.tool === 'boundary' && k.img) k.img.B = null; return draw(); }
    if (act === 'close') return finish();
    if (act === 'undo') { S.pts.pop(); return draw(); }
    if (act === 'cancel') { S.pts = []; S.tool = null; return draw(); }
    if (act === 'clear-holes') { k.rholes = []; S.ctx.save(p); return draw(); }
    if (act === 'go-siteplan') return S.ctx.go('siteplan');
    const { G, r } = compute(p);
    if (!r) return;
    const nm = `${p.name}_주차계획`;
    if (act === 'svg') return F.save(nm + '.svg', svgOf(p, G, r, { labels: k.labels !== false }), 'image/svg+xml');
    if (act === 'png') { try { F.save(nm + '.png', await F.png(svgOf(p, G, r, { labels: k.labels !== false }), 2600)); } catch (err) { S.ctx.toast(err.message); } return; }
    if (act === 'dxf') return F.save(nm + '.dxf', dxfOut(p, G, r), 'application/dxf');
    if (act === 'apply') {
      const req = (AP.Review.run(p).parking || {}).total || 0;
      const n = Math.max(1, Math.round(+k.opt.floors || 0) || (r.n ? Math.ceil(req / r.n) : 1));
      p.plan.floorsBelow = String(n); S.ctx.save(p); S.ctx.toast(`지하 ${n}층으로 반영했습니다(02 법규 검토).`); return draw();
    }
  }
  function onChange(e) {
    const t = e.target, p = p_(), k = settings(p);
    if (t.dataset.pkFile && t.files[0]) return openFile(t.files[0]);
    if (t.hasAttribute('data-pk-bsmt')) { AP.SitePlan.settings(p).bsmt = t.value; S.ctx.save(p); return draw(); }
    if (t.dataset.pkf) {
      const ks = t.dataset.pkf.split('.'); let o = k;
      for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
      o[ks[ks.length - 1]] = t.type === 'checkbox' ? t.checked : t.value;
      S.ctx.save(p); draw();
    }
  }

  /* 대지 경계(3D 모형 자료) */
  async function loadSite(p) {
    S.store = S.store || {};
    let ring = null;
    const B = AP.SiteGeo.boundary(p);
    if (B.ringM) { const [a, b] = bbox(B.ringM); ring = AP.Plan.ccw(B.ringM.map(([x, y]) => [x - a, y - b])); }
    if (!ring) try {
      const raw = await AP.M3.load(p.id);
      const pc = raw && raw.vw && (raw.vw.parcels || []).find((x) => x.site);
      if (pc) {
        const [x0, y0] = AP.Proj.forward(pc.ring[0][0], pc.ring[0][1], '5186');
        const r = AP.Plan.ccw(pc.ring.map(([lo, la]) => { const [x, y] = AP.Proj.forward(lo, la, '5186'); return [x - x0, y - y0]; }));
        const [a, b] = bbox(r); ring = r.map(([x, y]) => [x - a, y - b]);
      }
    } catch (e) { /* 없음 */ }
    if (!ring) { const a = AP.num(p.site.siteArea); if (a > 0) { const w = Math.sqrt(a); ring = [[0, 0], [w, 0], [w, w], [0, w]]; } }
    S.store.site = ring;
  }

  async function mount(el, p, ctx) {
    S.el = el; S.ctx = ctx;
    settings(p);
    if (S.pid !== p.id) {
      S.pid = p.id; S.store = null; S.res = null; S.resKey = ''; S.tool = null; S.pts = []; S.cal = [];
      S.opening = (async () => {
        let st = null;
        try { st = await AP.M3.load(key(p)); } catch (e) { st = null; }
        if (S.pid !== p.id) return;
        S.store = st || {};
        if (p.pk.src === 'site') await loadSite(p);
      })();
    }
    if (!S.store) { el.innerHTML = '<section class="card"><p class="muted">주차 계획을 여는 중…</p></section>'; await S.opening; }
    else if (p.pk.src === 'site') await loadSite(p);
    if (S.el !== el || !el.isConnected) return;
    draw();
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('dragover', (e) => { e.preventDefault(); });
    el.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
  }
  function keydown(e) {
    if (!S.el || !S.el.isConnected || !S.tool) return;
    if (e.key === 'Escape') { S.pts = []; S.tool = null; draw(); }
    if (e.key === 'Enter' && S.pts.length >= 3) finish();
  }
  document.addEventListener('keydown', keydown);

  return { mount, layout, closedRings, TYPE, _S: S };
})();
