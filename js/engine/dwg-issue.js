/* 도면 발행 → CAD(DWG) 파일
 *  - 선택한 도면마다 A3(420×297) 도곽 + 표제란을 만들고, 04 배치 계획의 설계안에서 내용을 그려 모형 공간에 나란히 놓음
 *  - 모형 공간은 실제 크기(mm, 1:1). 도곽을 축척만큼 키워 둠 → A3에 1/n로 출력
 *  - 자동으로 그릴 수 없는 도면(구조·기계·상세 등)은 도곽·표제란만 만들고 '작성 필요'로 표시
 */
window.AP = window.AP || {};

AP.DwgIssue = (() => {
  const F = AP.Fig, fmt = F.fmt;
  const PW = 420, PH = 297, BX0 = 10, BY0 = 10, BX1 = 348, BY1 = 287, TX1 = 410; // 도면 칸, 표제란
  const SC = [10, 20, 30, 50, 60, 100, 120, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000, 3000, 5000];
  const EXTRA = [{ name: 'A-FRAME', color: 7 }, { name: 'A-TTLB', color: 7 }, { name: 'A-TABL', color: 8 }, { name: 'A-DIMS', color: 2 }, { name: 'A-LEVL', color: 3 }, { name: 'A-ELVN', color: 7 }, { name: 'A-GLAZ', color: 4 }, { name: 'A-SECT', color: 7 }, { name: 'A-NOTE', color: 1 }];
  const layers = () => AP.SPFloor.LAYERS.concat(EXTRA);

  /* 도면명 → 자동으로 그릴 내용 */
  function kindOf(s) {
    const t = String(s.title || '').replace(/\s+/g, ''); let m;
    if (s.disc !== 'A') return null;
    if ((m = /^지하(\d+)층평면도/.exec(t))) return { k: 'B', n: +m[1] };
    if ((m = /^(?:지상)?(\d+)층평면도/.exec(t))) return { k: 'F', n: +m[1] };
    const T = [[/^표지/, 'cover'], [/^도면목록/, 'list'], [/^건축개요/, 'ov'], [/^면적표/, 'area'], [/^법규검토/, 'law'], [/^대지현황/, 'lot'], [/^배치도/, 'site'], [/^주차계획도/, 'park'],
      [/^지붕층?평면도/, 'roof'], [/^입면도.*(정면|배면)/, 'el1'], [/^입면도.*(좌측|우측)/, 'el2'], [/^종단면도/, 'sec1'], [/^횡단면도/, 'sec2'], [/^계단상세/, 'core'], [/^(승강기|코어).*상세/, 'core'], [/^일조검토/, 'sun'], [/^피난.*(방화|구획)/, 'fire']];
    const x = T.find(([re]) => re.test(t));
    return x ? { k: x[1] } : null;
  }

  /* ── 종이(mm) 위에 그리기 ── */
  const tw = (s, h) => [...String(s)].reduce((a, c) => a + (c.charCodeAt(0) > 0x2000 ? 0.95 : c === ' ' ? 0.3 : 0.56), 0) * h;
  function sheet() {
    const S = { ents: [], texts: [] };
    S.line = (l, a, b) => S.ents.push({ l, closed: false, pts: [a, b] });
    S.poly = (l, pts, closed = true) => S.ents.push({ l, closed, pts });
    S.rect = (l, x0, y0, x1, y1) => S.poly(l, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    S.text = (l, x, y, s, h, al = 'l', max = 0, rot = 0) => { let hh = h; const w = tw(s, h); if (max && w > max) hh = h * max / w; S.texts.push({ l, x, y, s: String(s), h: hh, al, rot }); };
    return S;
  }
  function wrap(s, h, w) {
    const out = [];
    for (const para of String(s ?? '').split('\n')) {
      let cur = '';
      for (const word of para.split(' ')) {
        let nxt = cur ? cur + ' ' + word : word;
        if (tw(nxt, h) <= w) { cur = nxt; continue; }
        if (cur) out.push(cur);
        cur = '';
        for (const ch of word) { if (tw(cur + ch, h) > w) { out.push(cur); cur = ch; } else cur += ch; }
      }
      out.push(cur);
    }
    return out;
  }
  /* 표: rows[0]은 머리글. 돌려주는 값은 다음에 이어 쓸 y와 못 그린 행 */
  function table(S, x, y, ws, rows, h = 2.6, yMin = BY0 + 6) {
    const W = ws.reduce((a, b) => a + b, 0), top = y; let i = 0;
    S.line('A-TABL', [x, y], [x + W, y]);
    for (; i < rows.length; i++) {
      const cells = rows[i].map((c, j) => wrap(c, h, ws[j] - 3)), n = Math.max(1, ...cells.map((c) => c.length)), rh = n * h * 1.5 + 2;
      if (y - rh < yMin) break;
      let cx = x;
      cells.forEach((c, j) => { c.forEach((ln, q) => S.text('A-TEXT', cx + 1.5, y - 1 - h * 0.75 - q * h * 1.5, ln, h)); cx += ws[j]; });
      y -= rh; S.line('A-TABL', [x, y], [x + W, y]);
    }
    let cx = x; for (const w of [0, ...ws]) { cx += w; S.line('A-TABL', [cx, top], [cx, y]); }
    return { y, rest: rows.slice(i) };
  }
  function dim(S, a, b, off, txt) { // 가로·세로 치수선(종이 좌표), off: 치수선이 떨어진 거리(부호 = 방향)
    const hz = Math.abs(a[1] - b[1]) < 1e-6, p = hz ? [a[0], a[1] + off] : [a[0] + off, a[1]], q = hz ? [b[0], b[1] + off] : [b[0] + off, b[1]], g = Math.sign(off) * 1.5;
    S.line('A-DIMS', p, q);
    for (const [s, e] of [[a, p], [b, q]]) {
      S.line('A-DIMS', hz ? [s[0], s[1] + g] : [s[0] + g, s[1]], hz ? [e[0], e[1] + g] : [e[0] + g, e[1]]);
      S.line('A-DIMS', [e[0] - 0.8, e[1] - 0.8], [e[0] + 0.8, e[1] + 0.8]);
    }
    if (hz) S.text('A-DIMS', (p[0] + q[0]) / 2, p[1] + 1.6, txt, 2.2, 'c'); else S.text('A-DIMS', p[0] - 1.6, (p[1] + q[1]) / 2, txt, 2.2, 'c', 0, Math.PI / 2);
  }
  const mm = (v) => Math.round(v * 1000).toLocaleString('ko-KR');
  function north(S, x, y, a = 0) { // a: 북쪽 방향이 종이 위쪽에서 시계 방향으로 돈 각
    const R = (u, v) => [x + u * Math.cos(a) + v * Math.sin(a), y - u * Math.sin(a) + v * Math.cos(a)];
    S.poly('A-DIMS', Array.from({ length: 24 }, (_, i) => R(5 * Math.cos(i * Math.PI / 12), 5 * Math.sin(i * Math.PI / 12))));
    S.poly('A-DIMS', [R(0, 5), R(-1.8, -4), R(0, -2.4), R(1.8, -4)]);
    const t = R(0, 7.4); S.text('A-DIMS', t[0], t[1], 'N', 3, 'c');
  }
  function scaleBar(S, x, y, n) {
    const L = [1, 2, 5, 10, 20, 50, 100].filter((v) => v * 1000 / n <= 60).pop() || 1, w = L * 1000 / n;
    S.rect('A-DIMS', x, y, x + w / 2, y + 1.2); S.rect('A-DIMS', x + w / 2, y, x + w, y + 1.2);
    S.text('A-DIMS', x, y + 3.2, '0', 2, 'c'); S.text('A-DIMS', x + w, y + 3.2, `${L}m`, 2, 'c');
  }
  function frame(S, p, d, s, scale, rec) {
    const m = d.meta, X0 = BX1, w = TX1 - X0;
    S.rect('A-FRAME', 0, 0, PW, PH); S.rect('A-FRAME', BX0, BY0, TX1, BY1); S.line('A-FRAME', [X0, BY0], [X0, BY1]);
    let y = BY1;
    const row = (lab, val, h = 13, hh = 3.2) => { S.text('A-TTLB', X0 + 2.5, y - 3, lab, 1.9); const L = wrap(val || ' ', hh, w - 5).slice(0, Math.max(1, Math.floor((h - 5) / (hh * 1.4)))); L.forEach((t, i) => S.text('A-TEXT', X0 + 2.5, y - 7.4 - i * hh * 1.4, t, hh)); y -= h; S.line('A-TTLB', [X0, y], [TX1, y]); };
    row('설계사무소', m.office, 18, 4); row('건축사', m.architect); row('공사명', p.name, 18); row('대지위치', p.site.address, 18, 2.8);
    // 개정 이력
    S.text('A-TTLB', X0 + 2.5, y - 3, '개정', 1.9);
    (s.revs || []).slice(-8).forEach((v, i) => S.text('A-TEXT', X0 + 2.5, y - 8 - i * 4.2, `${v.rev}  ${v.date}  ${v.desc || ''}`, 2.1, 'l', w - 5));
    y = BY0 + 88; S.line('A-TTLB', [X0, y], [TX1, y]);
    row('설계 단계', (AP.Drawings.STAGES.find((x) => x.id === m.stage) || {}).name);
    const two = (a, b, h) => { const y0 = y, xm = X0 + w / 2; S.text('A-TTLB', X0 + 2.5, y0 - 3, a[0], 1.9); S.text('A-TTLB', xm + 2.5, y0 - 3, b[0], 1.9); S.text('A-TEXT', X0 + 2.5, y0 - h + 4.2, a[1], a[2] || 3, 'l', w / 2 - 5); S.text('A-TEXT', xm + 2.5, y0 - h + 4.2, b[1], b[2] || 3, 'l', w / 2 - 5); y -= h; S.line('A-TTLB', [X0, y], [TX1, y]); S.line('A-TTLB', [xm, y0], [xm, y]); };
    two(['프로젝트 번호', m.projNo || '-'], ['일자', rec ? rec.date : AP.today()], 13);
    two(['발행 목적', rec ? rec.purpose : '-'], ['Rev', s.rev ?? '-'], 13);
    row('도면명', s.title, 20, 4);
    two(['축척 (A3)', scale], ['도면번호', s.no, 5.5], y - BY0);
  }
  const heading = (S, t) => { S.text('A-TITLE', BX0 + 8, BY1 - 9, t, 5); S.line('A-FRAME', [BX0 + 8, BY1 - 14], [BX1 - 8, BY1 - 14]); };
  const caption = (S, cx, y, t, sc) => { S.text('A-TITLE', cx, y, t, 4, 'c'); const w = tw(t, 4) / 2 + 3; S.line('A-FRAME', [cx - w, y - 3.4], [cx + w, y - 3.4]); if (sc) S.text('A-TEXT', cx, y - 6.4, `축척 ${sc}`, 2.4, 'c'); };
  const pickN = (wM, hM, aw, ah, want) => { const need = Math.max(wM * 1000 / aw, hM * 1000 / ah, want || 0); return SC.find((v) => v >= need - 1e-6) || Math.ceil(need / 1000) * 1000; };
  const listed = (s) => { const m = /1\s*[/:]\s*(\d+)/.exec(s.scale || ''); return m ? +m[1] : 0; };
  const bb = (P) => P.reduce((a, q) => [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[0]), Math.max(a[3], q[1])], [Infinity, Infinity, -Infinity, -Infinity]);

  /* ── 설계안에서 도형 뽑기 ── */
  function context(p) {
    const cur = AP.SitePlan.current(p);
    if (!cur) return null;
    const { R, r0, r } = cur, Bs = R.Bs, st = Bs.step;
    const o = Bs.toW(0, 0), u = Bs.toW(1, 0);
    let th = Math.atan2(u[1] - o[1], u[0] - o[0]); while (th > Math.PI / 4 + 1e-9) th -= Math.PI / 2; while (th < -Math.PI / 4 - 1e-9) th += Math.PI / 2;
    const c = Math.cos(-th), sn = Math.sin(-th), Q = (w) => [w[0] * c - w[1] * sn, w[0] * sn + w[1] * c]; // 건물 축에 맞춰 돌린 좌표(m)
    const qr = (loc) => bb(loc.map((q) => Q(Bs.toW(q[0], q[1])))), R4 = (a) => [[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]];
    let z = 0;
    const fl = r0.floors.map((f) => {
      const rects = f.mods ? f.mods.map((m) => qr(R4(m.rect))) : f.cells.map((x) => { const q = Q(x.c.c); return [q[0] - st / 2, q[1] - st / 2, q[0] + st / 2, q[1] + st / 2]; });
      const o1 = { f, k: f.k, z0: z, z1: z + f.fh, rects }; z += f.fh; return o1;
    });
    const cores = r0.cores.map((x) => bb(x.ring.map(Q)));
    const B = bb(fl.flatMap((x) => x.rects.flatMap((q) => [[q[0], q[1]], [q[2], q[3]]])));
    const nB = r0.floorsB || 0, Bm = r0.pk && r0.pk.Bm;
    const base = nB && Bm ? Bs.cells.filter((x) => F.inside(x.c, Bm)).map((x) => { const q = Q(x.c); return [q[0] - st / 2, q[1] - st / 2, q[0] + st / 2, q[1] + st / 2]; }) : [];
    return { p, R, Bs, r0, r, st, th, Q, qr, R4, fl, cores, B, nB, base, H: z, model: (k) => AP.SPFloor.model(Bs, r0, k) };
  }
  const merge = (iv) => { const a = iv.slice().sort((x, y) => x[0] - y[0]), o = []; for (const [s, e] of a) { const l = o[o.length - 1]; if (l && s <= l[1] + 0.02) l[1] = Math.max(l[1], e); else o.push([s, e]); } return o; };
  const useName = (r, f) => (f.pil || f.use === 'pilotis' ? '필로티(주차)' : f.use === 'n2' ? '근린생활시설' : String(r.type || '').replace(/ \+ 근린생활시설$/, ''));

  /* 도면 모델(세계 좌표 m) → 종이 */
  function place(S, M, Tm, n, o = {}) {
    for (const e of M.ents) if (!(o.hide || []).includes(e.l)) {
      const pts = e.pts.map(Tm); S.poly(e.l, pts, e.closed);
      if (e.arrow && pts.length > 1) { const a = pts[pts.length - 2], b = pts[pts.length - 1], g = Math.atan2(b[1] - a[1], b[0] - a[0]); S.poly(e.l, [b, [b[0] - 2 * Math.cos(g - 0.35), b[1] - 2 * Math.sin(g - 0.35)], [b[0] - 2 * Math.cos(g + 0.35), b[1] - 2 * Math.sin(g + 0.35)]]); }
    }
    for (const t of M.texts) {
      if ((o.hide || []).includes(t.l) || (o.noAsp && /^(남|동·서|북|-)(·맞통풍|·2면)?$/.test(t.s))) continue;
      const q = Tm([t.x, t.y]); S.text(t.l, q[0], q[1], t.s, Math.max(1.1, Math.min(4, t.h * 1000 / n)), 'c');
    }
  }
  const CY = (BY0 + BY1) / 2 + 6, CX = (BX0 + BX1) / 2;
  function planOn(S, C, M, s, title, o = {}) {
    if (!M) return null;
    const Q = o.north ? (w) => w : C.Q, pts = o.fitQ ? [[o.fitQ[0], o.fitQ[1]], [o.fitQ[2], o.fitQ[3]]] : o.fit ? o.fit.map(Q) : M.ents.filter((e) => e.l !== 'A-ROAD').flatMap((e) => e.pts).map(Q), b = bb(pts);
    const n = pickN(b[2] - b[0], b[3] - b[1], 285, 218, listed(s)), k = 1000 / n, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const T = (q) => [CX + 4 + (q[0] - cx) * k, CY + 4 + (q[1] - cy) * k], Tm = (w) => T(Q(w));
    place(S, M, Tm, n, o);
    if (o.dims !== false) {
      const D = o.dimBox || C.B, a = T([D[0], D[1]]), c = T([D[2], D[3]]);
      dim(S, [a[0], c[1]], [c[0], c[1]], C.r0.dongs && o.dongs ? 16 : 8, mm(D[2] - D[0])); dim(S, [a[0], a[1]], [a[0], c[1]], -9, mm(D[3] - D[1]));
    }
    north(S, BX1 - 16, BY1 - 20, o.north ? 0 : C.th); scaleBar(S, BX0 + 10, BY0 + 9, n);
    caption(S, CX, BY0 + 14, title, `1/${n}`);
    return { n, T, Tm };
  }

  function elevation(S, C, dir, x0, yG, n, title) {
    const k = 1000 / n, ax = dir === 'S' || dir === 'N' ? 0 : 1, sg = dir === 'S' || dir === 'E' ? 1 : -1, near = dir === 'S' || dir === 'W' ? -1 : 1; // near: 보는 쪽으로 가까운 방향의 부호
    const lo = sg > 0 ? C.B[ax] : -C.B[ax + 2], X = (v) => x0 + (sg * v - lo) * k, Z = (z) => yG + z * k;
    let g = null;
    const flush = () => { if (g) for (const [a, b] of g.runs) { S.poly(g.pil ? 'A-GLAZ' : 'A-ELVN', [[X(a), Z(g.z0)], [X(b), Z(g.z0)], [X(b), Z(g.z1)], [X(a), Z(g.z1)]]); for (const z of g.mid) S.line('A-ELVN', [X(a), Z(z)], [X(b), Z(z)]); } };
    for (const q of C.fl) {
      const pil = !!q.f.pil, runs = merge(q.rects.map((c) => [c[ax], c[ax + 2]])), sig = pil + JSON.stringify(runs.map((x) => x.map((v) => v.toFixed(2))));
      if (g && g.sig === sig) { g.mid.push(q.z0); g.z1 = q.z1; } else { flush(); g = { sig, runs, pil, z0: q.z0, z1: q.z1, mid: [] }; }
      // 창: 평면의 세대·호실·점포가 이 면에 바로 닿는 곳(앞을 가리는 바닥이 없을 때)
      const m = pil ? null : C.model('F' + q.k), un = m ? (m.units || []).concat(m.shops || []) : [];
      for (const x of un) {
        const loc = x.r ? C.R4(x.r) : x.poly || null; if (!loc) continue;
        const c = C.qr(loc), a = c[ax], b = c[ax + 2], face = near < 0 ? c[1 - ax] : c[3 - ax], mid = (a + b) / 2;
        if (q.rects.some((w) => w[ax] <= mid && w[ax + 2] > mid && (near < 0 ? w[1 - ax] < face - 0.6 : w[3 - ax] > face + 0.6))) continue;
        const shop = q.f.use === 'n2', gw = (b - a) * (shop ? 0.84 : 0.6), s0 = shop ? 0.1 : 0.4, h0 = q.f.fh - (shop ? 0.9 : 0.6);
        S.poly('A-GLAZ', [[X(mid - gw / 2), Z(q.z0 + s0)], [X(mid + gw / 2), Z(q.z0 + s0)], [X(mid + gw / 2), Z(q.z0 + h0)], [X(mid - gw / 2), Z(q.z0 + h0)]]);
      }
    }
    flush();
    const W = (C.B[ax + 2] - C.B[ax]) * k;
    S.line('A-ELVN', [x0 - 6, yG], [x0 + W + 6, yG]);
    levels(S, C, x0 - 3, Z, k, false);
    caption(S, x0 + W / 2, yG - 9, title, `1/${n}`);
  }
  function levels(S, C, x, Z, k, base) {
    const L = C.fl.map((q) => [q.z0, `${q.k}FL`]).concat([[C.H, 'RFL']]);
    if (base) for (let i = 1; i <= C.nB; i++) L.push([-3.6 * i, `B${i}FL`]);
    let last = -1e9;
    for (const [z, t] of L.sort((a, b) => a[0] - b[0])) { const y = Z(z); S.line('A-LEVL', [x - 4, y], [x, y]); if (y - last < 2.6 && t !== 'RFL') continue; last = y; S.text('A-LEVL', x - 5, y, `${t} ${z >= 0 ? '+' : '-'}${mm(Math.abs(z))}`, 1.9, 'r'); }
    const a = Z(0), b = Z(C.H); dim(S, [x - 26, a], [x - 26, b], -4, mm(C.H));
  }
  function elevations(S, C, s, dirs, names) {
    const ax = dirs[0] === 'S' ? 0 : 1, w = C.B[ax + 2] - C.B[ax], h = C.H;
    // 가로로 나란히 / 위아래로 — 더 큰 축척
    const n1 = pickN(w, h, (BX1 - BX0 - 96) / 2, 220, listed(s)), n2 = pickN(w, h, 260, 98, listed(s)), n = Math.min(n1, n2), k = 1000 / n;
    if (n1 <= n2) { const gap = (BX1 - BX0 - 2 * w * k - 84) / 3, y = CY - h * k / 2; dirs.forEach((d, i) => elevation(S, C, d, BX0 + 36 + gap + i * (w * k + 42 + gap), y, n, names[i])); }
    else dirs.forEach((d, i) => elevation(S, C, d, CX + 14 - w * k / 2, BY1 - 20 - h * k - i * 132, n, names[i]));
    return `1/${n}`;
  }
  function sectionOn(S, C, s, ax, title) {
    // ax 0: 동서로 자름(종단), 1: 남북으로 자름(횡단) — 첫 코어 중심을 지남
    const o = 1 - ax, c0 = C.cores[0], cut = (c0[o] + c0[o + 2]) / 2, cutR = (q) => q[o] <= cut && q[o + 2] > cut;
    const site = bb(C.Bs.ring.map(C.Q)), bd = C.nB * 3.6;
    const w = site[ax + 2] - site[ax], h = C.H + bd, n = pickN(w, h, 262, 215, listed(s)), k = 1000 / n;
    const X = (v) => CX + 16 + (v - (site[ax] + site[ax + 2]) / 2) * k, yG = CY + 6 - (C.H - bd) * k / 2, Z = (z) => yG + z * k;
    const box = (l, a, b, z0, z1) => S.poly(l, [[X(a), Z(z0)], [X(b), Z(z0)], [X(b), Z(z1)], [X(a), Z(z1)]]);
    for (const q of C.fl) {
      const runs = merge(q.rects.filter(cutR).map((c) => [c[ax], c[ax + 2]]));
      for (const [a, b] of runs) { if (!q.f.pil) box('A-SECT', a, b, q.z0, q.z1); box('A-SECT', a, b, q.z1 - 0.2, q.z1); if (q.f.fh * k > 4 && (b - a) * k > 24) S.text('A-TEXT', X(b) - 2, Z(q.z0 + q.f.fh / 2 - 0.1), useName(C.r0, q.f), Math.min(2.2, q.f.fh * k * 0.4), 'r'); }
    }
    for (let i = 1; i <= C.nB; i++) for (const [a, b] of merge(C.base.filter(cutR).map((c) => [c[ax], c[ax + 2]]))) { box('A-SECT', a, b, -3.6 * i, -3.6 * (i - 1)); box('A-SECT', a, b, -3.6 * i - (i === C.nB ? 0.6 : 0.2), -3.6 * i); S.text('A-TEXT', X(b) - 2, Z(-3.6 * i + 1.7), '주차장 · 기계실', Math.min(2.2, 3.6 * k * 0.4), 'r'); }
    for (const c of C.cores) if (cutR(c)) { const f = C.fl.filter((q) => q.rects.some((r) => r[0] <= (c[0] + c[2]) / 2 && r[2] > (c[0] + c[2]) / 2 && r[1] <= (c[1] + c[3]) / 2 && r[3] > (c[1] + c[3]) / 2)); const t = f.length ? f[f.length - 1].z1 : 0; box('A-CORE', c[ax], c[ax + 2], -bd, t); S.text('A-TEXT', (X(c[ax]) + X(c[ax + 2])) / 2, Z(t) - 3, '코어', 1.9, 'c'); }
    S.line('A-SECT', [X(site[ax]) - 8, yG], [X(site[ax + 2]) + 8, yG]);
    for (const v of [site[ax], site[ax + 2]]) { S.line('A-SITE', [X(v), Z(-bd) - 2], [X(v), Z(Math.min(C.H, 12))]); S.text('A-SITE', X(v), Z(Math.min(C.H, 12)) + 2.2, '대지경계', 1.9, 'c'); }
    levels(S, C, X(site[ax]) - 6, Z, k, true);
    caption(S, CX, BY0 + 14, title, `1/${n}`); scaleBar(S, BX0 + 10, BY0 + 9, n);
    return `1/${n}`;
  }
  function sunOn(S, C, s) {
    const Bs = C.Bs, x = C.r0.cores[0].cw[0], cap = C.H + 12, Y = Bs.ring.map((a, i) => { const b = Bs.ring[(i + 1) % Bs.ring.length]; return (a[0] > x) !== (b[0] > x) ? a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) : null; }).filter((v) => v != null), y0 = Math.min(...Y), y1 = Math.max(...Y);
    const n = pickN(y1 - y0, cap, 270, 205, listed(s)), k = 1000 / n, X = (y) => CX + 14 + (y - (y0 + y1) / 2) * k, yG = CY - cap * k / 2, Z = (z) => yG + z * k;
    const near = (c) => Math.abs(c[0] - x) <= C.st * 0.75;
    for (const q of C.fl) if (q.f.cells && q.f.cells.length) for (const [a, b] of merge(q.f.cells.filter((c) => near(c.c.c)).map((c) => [c.c.c[1] - C.st / 2, c.c.c[1] + C.st / 2]))) S.rect('A-BLDG', X(a), Z(q.z0), X(b), Z(q.z1));
    // 높이 제한선: 1m 띠마다 가장 낮은 값, 남쪽으로 갈수록 낮아지지 않게(격자 톱니 제거)
    const hsOf = (c) => (C.r0.sc.housing ? c.hsH : c.hs), bin = new Map(); for (const c of Bs.cells) if (near(c.c)) { const q = Math.round(c.c[1]); bin.set(q, Math.min(bin.get(q) ?? Infinity, hsOf(c))); }
    let hi = 0; const L = [...bin.entries()].sort((a, b) => b[0] - a[0]).map(([y, h]) => { hi = Math.max(hi, h); return [y, hi]; }).filter((q) => q[1] < cap).map(([y, h]) => [X(y), Z(h)]);
    if (L.length > 1) S.poly('A-LINE', L, false);
    S.text('A-LINE', CX, BY1 - 12, L.length > 1 ? `정북 일조: ${fmt(Bs.sl.h, 1)}m 이하 ${fmt(Bs.sl.near, 1)}m, 초과 부분 높이의 ${fmt(Bs.sl.ratio, 2)}배 이상 띄움 (건축법 시행령 제86조)` : '이 단면에서는 정북 일조 높이 제한이 걸리지 않음', 2.6, 'c');
    S.line('A-SECT', [X(y0) - 8, yG], [X(y1) + 8, yG]);
    for (const [v, t] of [[y0, '남'], [y1, '북']]) { S.line('A-SITE', [X(v), yG], [X(v), Z(cap)]); S.text('A-SITE', X(v), yG - 3, t, 2.6, 'c'); }
    levels(S, C, X(y0) - 6, Z, k, false);
    caption(S, CX, BY0 + 14, '일조 검토도 — 정북방향 단면', `1/${n}`);
    return `1/${n}`;
  }
  function floorTable(C) {
    const r = C.r0, rows = [['층', '용도', '바닥면적(㎡)', '용적률 산정(㎡)', '세대·호실', '층고(m)']], n2 = (v) => fmt(v, 2);
    for (const f of r.floors.slice().reverse()) rows.push([`${f.k}층`, useName(r, f), n2(f.area), n2(f.pil ? f.gfa : f.area), f.units || '-', n2(f.fh)]);
    for (let i = 1; i <= C.nB; i++) rows.push([`지하${i}층`, '주차장 · 기계실', n2(Math.abs(F.area(r.pk.Bm))), '-', '-', '3.6']);
    rows.push(['합계', '', n2(r.gfaTotal), n2(r.gfa), r.units || '-', '']);
    return rows;
  }

  /* 대지 구적도: 삼각형으로 나눠 밑변 × 높이 ÷ 2 */
  function lotTriangles(S, C) {
    let P = C.Bs.ring.map((q) => q.slice()); if (F.dist(P[0], P[P.length - 1]) < 1e-6) P.pop();
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (P.reduce((a, q, i) => { const n = P[(i + 1) % P.length]; return a + q[0] * n[1] - q[1] * n[0]; }, 0) < 0) P.reverse();
    const all = P.slice(), T = [];
    for (let g = 0; P.length > 3 && g < 500; g++) {
      let k = -1, best = -1;
      for (let i = 0; i < P.length; i++) {
        const a = P[(i + P.length - 1) % P.length], b = P[i], c = P[(i + 1) % P.length], ar = cr(a, b, c);
        if (ar < 0 || P.some((q) => q !== a && q !== b && q !== c && cr(a, b, q) >= 0 && cr(b, c, q) >= 0 && cr(c, a, q) >= 0)) continue;
        const w = ar / Math.max(F.dist(a, b), F.dist(b, c), F.dist(c, a)) ** 2; if (w > best) { best = w; k = i; }
      }
      if (k < 0) break;
      T.push([P[(k + P.length - 1) % P.length], P[k], P[(k + 1) % P.length]]); P.splice(k, 1);
    }
    if (P.length === 3) T.push(P);
    const x0 = BX0 + 176, w = 154, b = bb(all), n = pickN(b[2] - b[0], b[3] - b[1], w - 10, 110), k = 1000 / n, X = (q) => [x0 + w / 2 + (q[0] - (b[0] + b[2]) / 2) * k, BY1 - 80 + (q[1] - (b[1] + b[3]) / 2) * k];
    const rows = [['구분', '밑변(m)', '높이(m)', '면적(㎡)']]; let sum = 0;
    T.forEach((t, i) => {
      const e = [[0, 1, 2], [1, 2, 0], [2, 0, 1]].sort((p, q) => F.dist(t[q[0]], t[q[1]]) - F.dist(t[p[0]], t[p[1]]))[0], L = F.dist(t[e[0]], t[e[1]]), A = cr(...t) / 2, h = 2 * A / L; sum += A;
      S.poly('A-SITE', t.map(X)); const u = [(t[e[1]][0] - t[e[0]][0]) / L, (t[e[1]][1] - t[e[0]][1]) / L], v = t[e[2]], s = (v[0] - t[e[0]][0]) * u[0] + (v[1] - t[e[0]][1]) * u[1];
      S.line('A-DIMS', X(v), X([t[e[0]][0] + u[0] * s, t[e[0]][1] + u[1] * s]));
      const c = X([(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3]); S.text('A-TEXT', c[0] + 3, c[1], i + 1, 3, 'c');
      rows.push([i + 1, fmt(L, 3), fmt(h, 3), fmt(A, 2)]);
    });
    rows.push(['합계', '', '', fmt(sum, 2)]);
    caption(S, x0 + w / 2, BY1 - 146, '대지 구적도', `1/${n}`);
    const e = table(S, x0, BY1 - 160, [w * 0.2, w * 0.27, w * 0.27, w * 0.26], rows, 2.3);
    S.text('A-TEXT', x0, e.y - 5, `지적 경계 도형 기준. 산정 대지면적(공부) ${fmt(C.Bs.siteOff, 2)}㎡`, 2.1);
  }

  /* 도면 하나. 돌려주는 값: {S, n(도곽 배율), scale, body(내용을 그렸는지), why} */
  function draw(p, d, s, C, rec) {
    const S = sheet(), kd = kindOf(s), t = String(s.title || '').trim();
    let scale = 'NONE', why = '', body = true;
    const need = (kk) => { if (C) return true; why = '04 배치 계획의 설계안이 없음'; body = false; return false; };
    const use = (o, w) => { if (o) scale = typeof o === 'string' ? o : `1/${o.n}`; else { body = false; why = w; } };
    const cols = (rows, ws, h, y, nCol) => { let x = BX0 + 8, rest = rows.slice(1), hd = rows[0]; for (let i = 0; i < nCol && rest.length; i++) { const q = table(S, x, y, ws, [hd, ...rest], h); rest = q.rest[0] === hd ? [] : q.rest; x += ws.reduce((a, b) => a + b, 0) + 6; } return rest.length; };
    if (!kd) { body = false; why = '자동으로 그릴 수 없는 도면'; }
    else if (kd.k === 'cover') {
      S.text('A-TITLE', CX, CY + 34, p.name, 13, 'c', 300); S.line('A-FRAME', [CX - 130, CY + 20], [CX + 130, CY + 20]);
      S.text('A-TITLE', CX, CY + 8, (AP.Drawings.STAGES.find((x) => x.id === d.meta.stage) || {}).name + ' 도서', 8, 'c');
      S.text('A-TEXT', CX, CY - 40, rec ? rec.date : AP.today(), 5, 'c'); S.text('A-TEXT', CX, CY - 54, d.meta.office || '', 6, 'c');
    } else if (kd.k === 'list') {
      heading(S, '도면 목록'); const n = d.sheets.length, nc = n > 126 ? 5 : n > 80 ? 4 : 3, W = (BX1 - BX0 - 16 - (nc - 1) * 6) / nc, h = n > 126 ? 1.9 : 2.3;
      const miss = cols([['번호', '도면명', '축척', 'Rev'], ...d.sheets.map((x) => [x.no, x.title, x.scale, x.rev ?? '-'])], [W * 0.18, W * 0.54, W * 0.17, W * 0.11], h, BY1 - 20, nc);
      if (miss) why = `목록 ${miss}줄이 한 장에 안 들어감`;
    } else if (kd.k === 'ov') { if (need()) { heading(S, '건축 개요'); table(S, BX0 + 8, BY1 - 20, [48, 150, 124], [['구분', '계획', '법정 · 비고'], ...AP.SitePlan.overview(p, C.R, C.r)], 2.9); } }
    else if (kd.k === 'area') { if (need()) { heading(S, '층별 면적표'); const R0 = floorTable(C), two = R0.length > 38, W = 158; cols(R0, [0.13, 0.27, 0.18, 0.19, 0.12, 0.11].map((v) => v * W), 2.3, BY1 - 20, two ? 2 : 1); if (two) why = '층이 많아 구적도는 빠짐'; else lotTriangles(S, C); } }
    else if (kd.k === 'law') { if (need()) { heading(S, '법규 검토표'); const L = (C.r0.laws || []).map((x, i) => [i + 1, '적용', x]), I = (C.r0.issues || []).map((x, i) => [i + 1, '확인 필요', x]); if (table(S, BX0 + 8, BY1 - 20, [10, 26, 286], [['No', '구분', '내용'], ...I, ...L, ...(C.r0.notes || []).map((x, i) => [i + 1, '비고', x])], 2.4).rest.length) why = '검토 내용 일부가 한 장에 안 들어감'; } }
    else if (kd.k === 'lot' || kd.k === 'site') {
      if (need()) {
        const Bs = C.Bs, m0 = C.model('site'), lot = kd.k === 'lot', M = lot ? { ents: m0.M.ents.filter((e) => ['A-ROAD', 'A-SITE', 'A-LINE'].includes(e.l)), texts: m0.M.texts.filter((x) => /^도로/.test(x.s)) } : m0.M;
        const o = planOn(S, C, M, s, t, { north: true, fit: Bs.ring.concat(M.ents.filter((e) => e.l === 'A-ROAD').flatMap((e) => e.pts)), dims: false });
        for (const e of Bs.E) { const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]); if (L * 1000 / o.n < 9) continue; const q = o.Tm([(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]); let a = Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]); if (a > Math.PI / 2 + 1e-6) a -= Math.PI; if (a <= -Math.PI / 2 + 1e-6) a += Math.PI; S.text('A-DIMS', q[0] + e.out[0] * 2.6, q[1] + e.out[1] * 2.6, mm(L), 2, 'c', 0, a); }
        if (lot) { const q = o.Tm(F.centroid ? F.centroid(Bs.ring) : Bs.ring[0]); S.text('A-TEXT', q[0], q[1] + 3, `대지면적 ${fmt(Bs.siteOff, 2)}㎡`, 3, 'c'); S.text('A-TEXT', q[0], q[1] - 3, (Bs.d.parts || []).length > 1 ? Bs.d.parts.map((x) => x.name).join(' · ') : Bs.rv.zone ? Bs.rv.zone.name : '', 2.6, 'c'); }
        use(o);
      }
    } else if (kd.k === 'F' || kd.k === 'fire') {
      if (need()) {
        const k = kd.k === 'F' ? kd.n : (C.fl[Math.floor(C.fl.length / 2)] || C.fl[0]).k, q = C.fl.find((x) => x.k === k);
        const T0 = kd.k === 'F' ? `지상 ${k}층 평면도` : `피난 · 방화 구획도 (${k}층)`;
        if (!q) use(null, `설계안에 지상 ${k}층이 없음(지상 ${C.fl.length}층)`);
        else { const D = bb(q.rects.flatMap((c) => [[c[0], c[1]], [c[2], c[3]]])), M = C.model('F' + k); use(planOn(S, C, M.M, s, T0, { hide: kd.k === 'F' ? ['A-EVAC', 'A-FIRE'] : [], noAsp: true, dimBox: D, fitQ: C.B, dongs: true }), '평면 없음');
          S.text('A-TEXT', BX1 - 8, BY0 + 9, `바닥면적 ${fmt(q.f.area, 2)}㎡${q.f.units ? ` · ${q.f.units}${C.r0.sc.kind === 'offi' ? '실' : '세대'}` : ''} · ${useName(C.r0, q.f)}`, 2.4, 'r'); }
      }
    } else if (kd.k === 'B' || kd.k === 'park') {
      if (need()) {
        const i = kd.k === 'B' ? kd.n : 1, pil = C.fl.find((x) => x.f.pil);
        if (i <= C.nB && C.r0.pk && C.r0.pk.Bm) { const D = bb(C.r0.pk.Bm.map(C.Q)); use(planOn(S, C, C.model('B' + i).M, s, kd.k === 'B' ? `지하 ${i}층 평면도` : '주차 계획도 (지하 1층)', { hide: ['A-EVAC', 'A-FIRE'], dimBox: D })); }
        else if (kd.k === 'park' && pil) use(planOn(S, C, C.model('F' + pil.k).M, s, '주차 계획도 (지상 1층)', { hide: ['A-EVAC', 'A-FIRE'] }));
        else use(null, kd.k === 'B' ? `설계안에 지하 ${i}층이 없음(지하 ${C.nB}층)` : '주차 배치가 없음');
      }
    } else if (kd.k === 'roof') {
      if (need()) { const m0 = C.model('site').M; use(planOn(S, C, { ents: m0.ents.filter((e) => ['A-BLDG', 'A-CORE'].includes(e.l)), texts: m0.texts.filter((x) => /^\d+F$/.test(x.s)).map((x) => Object.assign({}, x, { s: `${x.s} 지붕` })) }, s, '지붕층 평면도')); }
    } else if (kd.k === 'el1' || kd.k === 'el2') { if (need()) { use(kd.k === 'el1' ? elevations(S, C, s, ['S', 'N'], ['정면도 (남측)', '배면도 (북측)']) : elevations(S, C, s, ['W', 'E'], ['좌측면도 (서측)', '우측면도 (동측)'])); S.text('A-NOTE', BX0 + 5, BY1 - 5, '창호는 평면의 세대·점포 위치에 맞춘 개략 표시', 2); } }
    else if (kd.k === 'sec1' || kd.k === 'sec2') { if (need()) use(sectionOn(S, C, s, kd.k === 'sec1' ? 0 : 1, kd.k === 'sec1' ? '종단면도' : '횡단면도')); }
    else if (kd.k === 'sun') { if (need()) { if (C.Bs.sl) use(sunOn(S, C, s)); else use(null, '정북 일조 대상이 아님'); } }
    else if (kd.k === 'core') {
      if (need()) {
        const c = C.cores[0], q = C.fl.find((x) => x.k === Math.min(2, C.fl.length)), inC = (e) => e.pts.map(C.Q).every((v) => v[0] >= c[0] - 0.05 && v[0] <= c[2] + 0.05 && v[1] >= c[1] - 0.05 && v[1] <= c[3] + 0.05);
        const M = C.model('F' + q.k).M, ents = M.ents.filter((e) => ['A-CORE', 'A-STAIR', 'A-ELEV'].includes(e.l) && inC(e));
        if (ents.length) { use(planOn(S, C, { ents, texts: [] }, s, `${t} (${q.k}층)`, { dimBox: c })); S.text('A-TEXT', BX1 - 8, BY0 + 9, `${C.r0.spec.typeName} · 층고 ${fmt(q.f.fh, 2)}m · 코어 ${fmt((c[2] - c[0]) * (c[3] - c[1]), 1)}㎡`, 2.4, 'r'); } else use(null, '코어 도형 없음');
      }
    }
    if (!body) { S.text('A-NOTE', CX, CY + 4, '작성 필요', 8, 'c'); S.text('A-NOTE', CX, CY - 8, why, 3.2, 'c', 300); }
    const n = listed({ scale }) || 100;
    frame(S, p, d, s, body ? scale : s.scale || 'NONE', rec);
    return { S, n, scale, body, why };
  }

  /* 선택 도면 전체 → 모형 공간 도형. 도곽을 왼쪽에서 오른쪽으로 5장씩 */
  function build(p, sheets, rec) {
    const d = AP.Drawings.state(p); let C = null, err = '';
    if (sheets.some((s) => { const k = kindOf(s); return k && !['cover', 'list'].includes(k.k); })) { try { C = context(p); } catch (e) { console.error(e); err = e.message; } }
    // 목록·표제란의 축척이 실제와 같도록 먼저 축척을 정한 뒤, 도면 목록은 마지막에 그림
    const res = new Map(), one = (s) => { let q; try { q = draw(p, d, s, C, rec); } catch (e) { console.error(e); const S = sheet(); S.text('A-NOTE', CX, CY, '작성 필요 — 자동 작성 오류', 6, 'c'); frame(S, p, d, s, s.scale, rec); q = { S, n: 100, scale: s.scale, body: false, why: '작성 오류: ' + e.message }; } if (q.body) s.scale = q.scale; res.set(s, q); };
    const isList = (s) => (kindOf(s) || {}).k === 'list';
    sheets.filter((s) => !isList(s)).forEach(one); sheets.filter(isList).forEach(one);
    const out = { ents: [], texts: [] }; let y = 0;
    for (let i = 0; i < sheets.length; i += 5) {
      const row = sheets.slice(i, i + 5).map((s) => res.get(s)), hh = Math.max(...row.map((q) => q.n)) * PH; let x = 0; y -= hh;
      for (const q of row) {
        const T = (v) => [x + v[0] * q.n, y + v[1] * q.n];
        for (const e of q.S.ents) out.ents.push({ l: e.l, closed: e.closed, pts: e.pts.map(T) });
        for (const t of q.S.texts) { const v = T([t.x, t.y]); out.texts.push({ l: t.l, x: v[0], y: v[1], s: t.s, h: t.h * q.n, w: tw(t.s, t.h) * q.n, al: t.al, rot: t.rot }); }
        x += (PW + 40) * q.n;
      }
      y -= hh * 0.12;
    }
    return { out, info: sheets.map((s) => { const q = res.get(s); return { no: s.no, title: s.title, scale: q.scale, body: q.body, why: q.why }; }), err };
  }
  async function dwg(p, sheets, rec) { const b = build(p, sheets, rec); return { buf: await AP.SPFloor.toDwg(b.out, layers()), info: b.info, err: b.err }; }

  return { kindOf, build, dwg, layers };
})();
