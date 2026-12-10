/* 프로그램 · 평면 구성 (중간설계)
 *  용도별 면적을 슬라이더로 조절하면 기준층 판(W×D) 위에서 코어·복도·실 배치를 4가지 안으로 만들고
 *  전용률·채광·용도 적합·용적률 활용을 점수로 비교해 추천안을 낸다. 결과는 02 법규 검토에 반영할 수 있다.
 *  — 개략 계획(볼륨 스터디)용. 피난·승강기·화장실 산정은 대략값이므로 설계에서 확정.
 */
window.AP = window.AP || {};

AP.Program = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const S = { el: null, ctx: null };
  const uid = () => Math.random().toString(36).slice(2, 9);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* 용도 성격: 적정 깊이(창에서 코어·복도까지, m), 채광 필요도(0~1), 기본 호실 면적, 층고 */
  const PROF = {
    common: { depth: [4, 30], light: 0.2, unit: 0, fh: 4.5, color: '#d6d8db' },
    det: { depth: [8, 11], light: 1, unit: 85, fh: 3.0, color: '#cfe0b8' },
    mh: { depth: [8, 11], light: 1, unit: 59, fh: 2.9, color: '#b8d4a8' },
    apt: { depth: [9, 12], light: 1, unit: 84, fh: 2.9, color: '#a9cf9a' },
    n1: { depth: [8, 20], light: 0.3, unit: 40, fh: 4.2, color: '#e8b4a0' },
    n2: { depth: [8, 20], light: 0.4, unit: 60, fh: 4.0, color: '#f0c987' },
    off: { depth: [10, 15], light: 0.7, unit: 150, fh: 3.9, color: '#9fb7d3' },
    sale: { depth: [12, 35], light: 0.1, unit: 300, fh: 4.5, color: '#e79f8f' },
    hotel: { depth: [7, 9], light: 1, unit: 28, fh: 3.2, color: '#c9a7d8' },
    edu: { depth: [7, 10], light: 0.9, unit: 65, fh: 3.6, color: '#9ed0d0' },
    med: { depth: [7, 12], light: 0.7, unit: 40, fh: 3.8, color: '#f2a7b5' },
    wel: { depth: [7, 10], light: 0.9, unit: 60, fh: 3.4, color: '#d8c39a' },
    cul: { depth: [12, 35], light: 0.2, unit: 0, fh: 5.0, color: '#b7a6e0' },
    sport: { depth: [12, 35], light: 0.2, unit: 0, fh: 5.0, color: '#8fc4b0' },
  };
  const prof = (u) => PROF[u] || { depth: [8, 15], light: 0.5, unit: 0, fh: 3.6, color: '#c8c8c8' };
  const useName = (u) => (u === 'common' ? '공용(로비·주민시설)' : (AP.useByCode(u) || { name: u }).name);
  const FLOOR = [['ground', '1층(가로)'], ['low', '저층'], ['any', '무관'], ['mid', '중층'], ['high', '고층']];
  const FRANK = { ground: 0, low: 1, any: 2, mid: 2.5, high: 3 };
  const TEMPLATES = [
    { id: 'mixres', name: '근생 + 다세대', items: [['common', '로비·주차 출입', 0.04, 'ground'], ['n1', '근린생활시설(1종)', 0.12, 'ground'], ['n2', '근린생활시설(2종)', 0.14, 'low'], ['mh', '다세대 주택', 0.7, 'high']] },
    { id: 'office', name: '업무 + 근생', items: [['common', '로비', 0.05, 'ground'], ['n2', '근린생활시설', 0.15, 'ground'], ['off', '업무시설', 0.8, 'mid']] },
    { id: 'officetel', name: '오피스텔', items: [['common', '로비·커뮤니티', 0.05, 'ground'], ['n2', '근린생활시설', 0.12, 'ground'], ['off', '오피스텔(업무)', 0.83, 'high', 30]] },
    { id: 'apt', name: '공동주택', items: [['common', '주민공동시설', 0.06, 'ground'], ['apt', '아파트', 0.94, 'any']] },
    { id: 'retail', name: '판매 · 근생', items: [['sale', '판매시설', 0.5, 'ground'], ['n2', '근린생활시설', 0.5, 'high']] },
    { id: 'hotel', name: '숙박', items: [['common', '로비·라운지', 0.08, 'ground'], ['n2', '식음·근생', 0.1, 'low'], ['hotel', '객실', 0.82, 'high']] },
  ];
  const SCHEMES = [
    { id: 'center', name: '중앙 코어', desc: '코어를 가운데, 둘레 복도. 사방 창 — 업무·임대에 유리' },
    { id: 'side', name: '북측 코어 · 편복도', desc: '코어·복도를 북쪽에 모아 남향 실 확보 — 주거·숙박에 유리' },
    { id: 'double', name: '중복도 · 양단 코어', desc: '가운데 복도 양쪽 실, 양 끝 계단 — 호실이 많은 용도에 효율적' },
    { id: 'corner', name: '코너 코어 · 개방형', desc: '북동 코너 코어, 복도 없는 열린 판 — 판매·단일 임대' },
  ];

  /* ── 상태 ─────────────────────────────────────── */
  function budget(p) {
    const r = AP.Review.run(p), d = r.density || {}, sc = r.scale || {};
    const maxGfa = d.maxGfaAbove || null, maxBA = d.maxBuildingArea || null;
    const hLimit = r.height && r.height.limit ? r.height.limit : null;
    return { r, maxGfa, maxBA, hLimit, floorsAuto: sc.floorsAbove || null, siteArea: r.siteArea };
  }
  function settings(p) {
    p.prog = p.prog || {};
    const g = p.prog;
    const b = budget(p);
    if (!g.items) {
      const uses = (p.plan.uses || []).filter((u) => u.use);
      const tot = b.maxGfa ? b.maxGfa * 0.8 : 3000;
      g.items = uses.length
        ? uses.map((u) => ({ id: uid(), use: u.use, name: useName(u.use), area: Math.round(AP.num(u.area) || tot / uses.length), floor: AP.isHousing(u.use) ? 'high' : /n1|n2|sale/.test(u.use) ? 'ground' : 'any', unit: prof(u.use).unit }))
        : fromTemplate('mixres', tot);
    }
    if (!g.plate) {
      const A = AP.num(p.plan.buildingArea) || (b.maxBA ? b.maxBA * 0.9 : 400);
      const D = clamp(Math.round(Math.sqrt(A / 1.7)), 10, 24);
      g.plate = { area: Math.round(A), depth: D };
    }
    g.corr = g.corr || 1.8;
    g.sel = g.sel || null;
    g.floor = g.floor || 'typ';
    return g;
  }
  function fromTemplate(id, total) {
    const t = TEMPLATES.find((x) => x.id === id) || TEMPLATES[0];
    return t.items.map(([use, name, share, floor, unit]) => ({ id: uid(), use, name, area: Math.round(total * share / 10) * 10, floor, unit: unit ?? prof(use).unit }));
  }

  /* ── 코어 산정 (개략) ─────────────────────────── */
  function core(plate, N, gfa, items) {
    const housing = items.some((i) => AP.isHousing(i.use) || i.use === 'hotel');
    const height = N * 3.4;
    const stairs = plate > 200 || N >= 6 ? 2 : 1;
    const special = N >= 11;
    const stairA = stairs * (special ? 21 : 15.5);
    let ev = 0;
    if (N >= 6 && gfa >= 2000) ev = Math.max(1, Math.ceil(gfa / (housing ? 5000 : 3500)));
    else if (N >= 4) ev = 1;
    if (height > 31) ev = Math.max(ev, 2);
    const evA = ev * 6.3 + (ev ? Math.max(9, ev * 5) : 0);
    const wc = housing && !items.some((i) => /n1|n2|off|sale/.test(i.use)) ? 0 : Math.max(12, plate * 0.035);
    const shaft = Math.max(4, plate * 0.02);
    const area = stairA + evA + wc + shaft;
    return { stairs, special, ev, emergency: height > 31, wc, shaft, area, parts: [['계단', stairA], ['승강기·홀', evA], ['화장실', wc], ['설비 샤프트', shaft]] };
  }

  /* ── 안 만들기 ─────────────────────────────────── */
  /* 판 위 존(실 영역) 목록: {x0,y0,x1,y1, face, depth} — y가 북쪽 */
  function scheme(id, W, D, Ac, c) {
    const Z = [], cores = [], corr = [];
    const zone = (x0, y0, x1, y1, face, depth) => { if (x1 - x0 > 0.5 && y1 - y0 > 0.5) Z.push({ x0, y0, x1, y1, face, depth }); };
    if (id === 'center') {
      const cd = clamp(Math.sqrt(Ac / 1.6), 5, D - 2 * c - 8);
      const cw = Math.min(Ac / cd, W - 2 * c - 8);
      const x0 = (W - cw) / 2, y0 = (D - cd) / 2;
      cores.push([x0, y0, x0 + cw, y0 + cd]);
      const rx0 = x0 - c, ry0 = y0 - c, rx1 = x0 + cw + c, ry1 = y0 + cd + c;
      corr.push([rx0, ry0, rx1, ry0 + c], [rx0, ry1 - c, rx1, ry1], [rx0, ry0 + c, rx0 + c, ry1 - c], [rx1 - c, ry0 + c, rx1, ry1 - c]);
      zone(0, 0, W, ry0, 'S', ry0); zone(0, ry1, W, D, 'N', D - ry1);
      zone(0, ry0, rx0, ry1, 'W', rx0); zone(rx1, ry0, W, ry1, 'E', W - rx1);
    } else if (id === 'side') {
      const cdp = clamp(Math.min(7.5, D * 0.38), 5, D - c - 5);
      const cw = Math.min(Ac / cdp, W * 0.7);
      const x0 = (W - cw) / 2;
      cores.push([x0, D - cdp, x0 + cw, D]);
      const cy = D - cdp - c;
      corr.push([0, cy, W, cy + c]);
      zone(0, 0, W, cy, 'S', cy);
      zone(0, D - cdp, x0, D, 'N', cdp); zone(x0 + cw, D - cdp, W, D, 'N', cdp);
    } else if (id === 'double') {
      const cd = Math.max(c + 3, 6);
      const cw2 = Math.min(Ac / 2 / cd, W * 0.25);
      const ys = (D - cd) / 2, ye = (D + cd) / 2;
      cores.push([0, ys, cw2, ye], [W - cw2, ys, W, ye]);
      corr.push([cw2, (D - c) / 2, W - cw2, (D + c) / 2]);
      zone(0, 0, W, ys, 'S', ys); zone(0, ye, W, D, 'N', D - ye);
      zone(cw2, ys, W - cw2, (D - c) / 2, 'S', ys + ((D - c) / 2 - ys));
      zone(cw2, (D + c) / 2, W - cw2, ye, 'N', D - ye + (ye - (D + c) / 2));
    } else {
      const cd = clamp(Math.min(8.5, D * 0.42), 5, D - 4);
      const cw = Math.min(Ac / cd, W * 0.6);
      cores.push([W - cw, D - cd, W, D]);
      zone(0, 0, W, D - cd, 'S', D - cd);
      zone(0, D - cd, W - cw, D, 'N', cd);
    }
    const area = (r) => (r[2] - r[0]) * (r[3] - r[1]);
    const net = Z.reduce((a, z) => a + (z.x1 - z.x0) * (z.y1 - z.y0), 0);
    return { zones: Z, cores, corr, net, coreA: cores.reduce((a, r) => a + area(r), 0), corrA: corr.reduce((a, r) => a + area(r), 0) };
  }

  const ORIENT = { S: 1, E: 0.8, W: 0.75, N: 0.5 };
  const ZORDER = { S: 0, E: 1, W: 2, N: 3 };

  function plan(p, id) {
    const g = settings(p), b = budget(p);
    const A = Math.max(50, +g.plate.area || 0), D = clamp(+g.plate.depth || 14, 6, Math.sqrt(A) * 3), W = A / D;
    const items = g.items.filter((i) => (+i.area || 0) > 0 && i.floor !== 'below');
    const sumNet = items.reduce((a, i) => a + +i.area, 0);
    // 층수 → 코어 → 전용 면적이 서로 물리므로 두 번 맞춘다
    let N = Math.max(1, Math.ceil(sumNet / (A * 0.75))), sc, cr;
    for (let k = 0; k < 3; k++) {
      cr = core(A, N, A * N, items);
      sc = scheme(id, W, D, cr.area, g.corr);
      N = Math.max(1, Math.ceil(sumNet / Math.max(1, sc.net) - 1e-9));
    }
    // 층별 배정(선호 층 순으로 아래부터 채움)
    const queue = items.map((i) => ({ ...i, left: +i.area })).sort((a, c) => FRANK[a.floor] - FRANK[c.floor]);
    const floors = [];
    for (let f = 0; f < N; f++) {
      let cap = sc.net; const segs = [];
      while (cap > 0.5 && queue.length) {
        const it = queue[0], take = Math.min(cap, it.left);
        segs.push({ it, area: take }); it.left -= take; cap -= take;
        if (it.left <= 0.5) queue.shift();
      }
      floors.push({ k: f + 1, segs, vacant: Math.max(0, cap), fh: Math.max(...segs.map((s) => prof(s.it.use).fh), 3.0) });
    }
    // 층별 존 나누기: 채광 필요도 높은 용도부터 남측 존에
    const zs = [...sc.zones].sort((a, c) => ZORDER[a.face] - ZORDER[c.face]);
    const P_corr = sc.corr.length > 0;
    let light = 0, lightW = 0, fit = 0, fitW = 0;
    for (const fl of floors) {
      const segs = [...fl.segs].sort((a, c) => prof(c.it.use).light - prof(a.it.use).light);
      fl.parts = [];
      let zi = 0, used = 0;
      for (const sg of segs) {
        let need = sg.area;
        while (need > 0.5 && zi < zs.length) {
          const z = zs[zi], horiz = (z.x1 - z.x0) >= (z.y1 - z.y0), L = horiz ? z.x1 - z.x0 : z.y1 - z.y0, w = horiz ? z.y1 - z.y0 : z.x1 - z.x0;
          const can = (L - used) * w, take = Math.min(can, need), len = take / w;
          const r = horiz ? [z.x0 + used, z.y0, z.x0 + used + len, z.y1] : [z.x0, z.y0 + used, z.x1, z.y0 + used + len];
          fl.parts.push({ it: sg.it, r, face: z.face, depth: z.depth, area: take });
          const pr = prof(sg.it.use);
          const frac = Math.min(1, 6 / Math.max(1, z.depth)) * ORIENT[z.face];
          light += take * pr.light * frac; lightW += take * pr.light;
          const [lo, hi] = pr.depth;
          const dev = z.depth < lo ? (lo - z.depth) / lo : z.depth > hi ? (z.depth - hi) / hi : 0;
          // 복도 없는 개방형 판에서 호실이 작은 용도(주거·객실·소형 사무실)는 출입 동선이 안 나옴
          const noCorr = !P_corr && +sg.it.unit > 0 && +sg.it.unit < 150 ? 0.45 : 1;
          fit += take * Math.max(0, 1 - dev * 1.6) * noCorr; fitW += take;
          need -= take; used += len;
          if (used >= L - 0.05) { zi++; used = 0; }
        }
      }
    }
    // 최상층은 쓰는 만큼만(부분 층): 코어·복도 + 사용 전용 면적
    const last = floors[floors.length - 1];
    const lastUsed = sc.net - last.vacant;
    last.gross = Math.min(A, (A - sc.net) + lastUsed);
    last.partial = last.gross < A - 0.5;
    const gfa = A * (N - 1) + last.gross;
    const height = floors.reduce((a, f) => a + f.fh, 0);
    const eff = sc.net / A;
    const sEff = clamp((eff - 0.6) / 0.25, 0, 1) * 100;
    const sLight = lightW ? light / lightW * 100 : 100;
    const sFit = fitW ? fit / fitW * 100 : 100;
    let sFar = 100, farNote = '';
    if (b.maxGfa) { const r = gfa / b.maxGfa; sFar = r > 1.0001 ? Math.max(0, 100 - (r - 1) * 500) : r * 100; farNote = r > 1.0001 ? `용적률 초과 ${fmt((r - 1) * 100, 1)}%` : ''; }
    const issues = [];
    if (farNote) issues.push(farNote);
    if (b.maxBA && A > b.maxBA + 0.5) issues.push(`건축면적 초과(허용 ${fmt(b.maxBA, 0)}㎡)`);
    if (b.hLimit && height > b.hLimit) issues.push(`높이 제한 ${fmt(b.hLimit, 1)}m 초과`);
    if (cr.special) issues.push('11층 이상 — 특별피난계단');
    if (cr.emergency) issues.push('31m 초과 — 비상용 승강기');
    const zMin = Math.min(...sc.zones.map((z) => z.depth));
    if (zMin < 4) issues.push('실 깊이가 4m 미만인 존이 있음 — 판 깊이 조정');
    const total = sEff * 0.3 + sLight * 0.25 + sFit * 0.25 + sFar * 0.2 - (issues.some((x) => /초과/.test(x)) ? 15 : 0);
    // 호실 수 · 용도별 면적(공용 안분)
    const byUse = {};
    for (const it of items) {
      const gross = (+it.area) / eff;
      byUse[it.use] = byUse[it.use] || { use: it.use, net: 0, gross: 0, units: 0 };
      byUse[it.use].net += +it.area; byUse[it.use].gross += gross;
      if (+it.unit > 0) byUse[it.use].units += Math.floor(+it.area / +it.unit);
    }
    return { id, W, D, A, N, core: cr, sc, floors, eff, gfa, height, scores: { eff: sEff, light: sLight, fit: sFit, far: sFar }, total, issues, byUse: Object.values(byUse), sumNet };
  }

  /* 법정 주차(02 엔진 재사용) */
  function parkingFor(p, P) {
    const c = JSON.parse(JSON.stringify(p));
    applyTo(c, P);
    try { return AP.Review.run(c).parking.total; } catch (e) { return null; }
  }
  function applyTo(p, P) {
    p.plan.uses = P.byUse.filter((u) => u.use !== 'common').map((u) => ({ use: u.use, area: String(Math.round(u.gross)) }));
    // 공용 면적은 주용도에 안분
    const com = P.byUse.find((u) => u.use === 'common');
    if (com && p.plan.uses.length) {
      const tot = p.plan.uses.reduce((a, u) => a + +u.area, 0);
      for (const u of p.plan.uses) u.area = String(Math.round(+u.area + com.gross * (+u.area / tot)));
    }
    p.plan.floorsAbove = String(P.N);
    p.plan.gfaAbove = String(Math.round(P.gfa));
    p.plan.buildingArea = String(Math.round(P.A));
    p.plan.height = String(Math.round(P.height * 10) / 10);
    const hs = P.byUse.filter((u) => AP.isHousing(u.use));
    if (hs.length) {
      p.plan.units = String(hs.reduce((a, u) => a + u.units, 0));
      p.plan.exclusiveTotal = String(Math.round(hs.reduce((a, u) => a + u.net, 0)));
    }
  }

  /* ── 그림 ─────────────────────────────────────── */
  function planSvg(P, floorIdx, opt = {}) {
    const { W, D } = P, pad = Math.max(W, D) * 0.12, u = Math.max(W, D) / 400;
    const fl = P.floors[Math.min(floorIdx, P.floors.length - 1)];
    const R = (r, attrs) => `<rect x="${r[0].toFixed(2)}" y="${(-r[3]).toFixed(2)}" width="${(r[2] - r[0]).toFixed(2)}" height="${(r[3] - r[1]).toFixed(2)}" ${attrs}/>`;
    let b = R([0, 0, W, D], `fill="#fff" stroke="none"`);
    for (const z of P.sc.zones) b += R([z.x0, z.y0, z.x1, z.y1], `fill="#f3f3f1" stroke="none"`);
    for (const pt of fl.parts) {
      const pr = prof(pt.it.use);
      b += R(pt.r, `fill="${pr.color}" stroke="#fff" stroke-width="${0.8 * u}"`);
      // 호실 나누기
      const un = +pt.it.unit;
      if (un > 0 && !opt.mini) {
        const [x0, y0, x1, y1] = pt.r, horiz = (x1 - x0) >= (y1 - y0), L = horiz ? x1 - x0 : y1 - y0, w = horiz ? y1 - y0 : x1 - x0;
        const n = Math.floor(L * w / un + 1e-6);
        if (n >= 2) for (let i = 1; i < n; i++) { const t = L / n * i; b += horiz ? `<line x1="${x0 + t}" y1="${-y0}" x2="${x0 + t}" y2="${-y1}" stroke="#ffffff" stroke-width="${1.4 * u}"/>` : `<line x1="${x0}" y1="${-(y0 + t)}" x2="${x1}" y2="${-(y0 + t)}" stroke="#fff" stroke-width="${1.4 * u}"/>`; }
      }
      if (!opt.mini) {
        const cx = (pt.r[0] + pt.r[2]) / 2, cy = (pt.r[1] + pt.r[3]) / 2, wd = pt.r[2] - pt.r[0], ht = pt.r[3] - pt.r[1];
        const fs = Math.min(wd / 6, ht / 2.6, Math.max(W, D) / 34);
        if (fs > u * 5) b += `<text x="${cx}" y="${-cy}" font-size="${fs}" text-anchor="middle" fill="#23272d">${esc(pt.it.name)}</text><text x="${cx}" y="${-cy + fs * 1.15}" font-size="${fs * 0.8}" text-anchor="middle" fill="#4a5058">${fmt(pt.area, 0)}㎡${un > 0 ? ` · ${Math.max(1, Math.floor(pt.area / un + 1e-6))}실` : ''}</text>`;
      }
    }
    for (const c of P.sc.corr) b += R(c, `fill="#e4e6e9" stroke="none"`);
    for (const c of P.sc.cores) b += R(c, `fill="url(#pg-core)" stroke="#23272d" stroke-width="${1.2 * u}"`);
    b += R([0, 0, W, D], `fill="none" stroke="#23272d" stroke-width="${2.4 * u}"`);
    if (!opt.mini) {
      const cc = P.sc.cores[0];
      b += `<text x="${(cc[0] + cc[2]) / 2}" y="${-(cc[1] + cc[3]) / 2 + 1.2 * u * 4}" font-size="${Math.min(cc[2] - cc[0], cc[3] - cc[1]) / 4.5}" text-anchor="middle" font-weight="700" fill="#23272d" paint-order="stroke" stroke="#fff" stroke-width="${2 * u}">CORE</text>`;
      // 치수
      const dy = 4 * u * 3;
      b += `<line x1="0" y1="${dy}" x2="${W}" y2="${dy}" stroke="#4a5058" stroke-width="${0.8 * u}"/><text x="${W / 2}" y="${dy + 11 * u}" font-size="${10 * u}" text-anchor="middle" fill="#4a5058">${fmt(W, 1)}m</text>`;
      b += `<line x1="${W + dy}" y1="0" x2="${W + dy}" y2="${-D}" stroke="#4a5058" stroke-width="${0.8 * u}"/><text x="${W + dy + 4 * u}" y="${-D / 2}" font-size="${10 * u}" fill="#4a5058">${fmt(D, 1)}m</text>`;
      b += F.north(-pad * 0.55, -D + pad * 0.1, pad * 0.5);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-D - pad} ${W + pad * 2} ${D + pad * 2}" class="pg-svg" font-family="Pretendard, 'Noto Sans KR', sans-serif">
      <defs><pattern id="pg-core" width="${3 * u}" height="${3 * u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="${3 * u}" height="${3 * u}" fill="#c9ccd1"/><line x1="0" y1="0" x2="0" y2="${3 * u}" stroke="#8d9198" stroke-width="${0.9 * u}"/></pattern></defs>${b}</svg>`;
  }

  function stackSvg(P, b) {
    const N = P.N, Wb = 520, x0 = 70, fhPx = Math.min(26, 360 / Math.max(N, 1)), H = N * fhPx + 70;
    let s = '', y = H - 30, z = 0;
    const tot = P.sc.net;
    for (const fl of P.floors) {
      y -= fhPx;
      let x = x0;
      for (const sg of fl.segs) { const w = sg.area / P.A * Wb; s += `<rect x="${x}" y="${y}" width="${w}" height="${fhPx - 2}" fill="${prof(sg.it.use).color}"/>`; if (w > 60 && fhPx >= 14) s += `<text x="${x + 5}" y="${y + fhPx / 2 + 3}" font-size="${Math.min(11, fhPx * 0.5)}">${esc(sg.it.name)}</text>`; x += w; }
      if (fl.vacant > 0.5) s += `<rect x="${x}" y="${y}" width="${fl.vacant / P.A * Wb}" height="${fhPx - 2}" fill="${fl.partial ? '#fff' : 'url(#pg-vac)'}" stroke="#c6c9cd" ${fl.partial ? 'stroke-dasharray="3 2"' : ''}/>`;
      const cw = (P.A - tot) / P.A * Wb;
      s += `<rect x="${x0 + Wb - cw}" y="${y}" width="${cw}" height="${fhPx - 2}" fill="#9aa0a6"/>`;
      z += fl.fh;
      s += `<text x="${x0 - 8}" y="${y + fhPx / 2 + 3}" font-size="${Math.min(11, fhPx * 0.55)}" text-anchor="end">${fl.k}F</text>`;
      if (fl.k === N || fl.k % Math.ceil(N / 8) === 0) s += `<text x="${x0 + Wb + 8}" y="${y + 4}" font-size="9.5" fill="#5b6168">${fmt(z, 1)}m</text>`;
    }
    if (b.hLimit) { const yy = H - 30 - b.hLimit / (P.height / N) * fhPx; if (yy > 10) s += `<line x1="${x0 - 30}" x2="${x0 + Wb + 60}" y1="${yy}" y2="${yy}" stroke="#c0392b" stroke-dasharray="5 3"/><text x="${x0 + Wb + 8}" y="${yy - 3}" font-size="9.5" fill="#c0392b">높이 제한 ${fmt(b.hLimit, 1)}m</text>`; }
    s += `<line x1="${x0 - 30}" x2="${x0 + Wb + 60}" y1="${H - 30}" y2="${H - 30}" stroke="#23272d" stroke-width="1.5"/><text x="${x0}" y="${H - 12}" font-size="10" fill="#5b6168">판 ${fmt(P.A, 0)}㎡ · 회색: 코어·복도(${fmt((1 - P.eff) * 100, 0)}%) · 점선: 최상층 부분 층(연면적 미산입)</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x0 + Wb + 120} ${H}" class="pg-stack" font-family="Pretendard, 'Noto Sans KR', sans-serif"><defs><pattern id="pg-vac" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#c6c9cd"/></pattern></defs>${s}</svg>`;
  }

  /* ── 화면 ─────────────────────────────────────── */
  function results(p) {
    const g = settings(p), b = budget(p);
    const all = SCHEMES.map((s) => plan(p, s.id));
    const best = all.reduce((a, c) => (c.total > a.total ? c : a));
    const sel = all.find((x) => x.id === g.sel) || best;
    const fi = g.floor === 'typ' ? Math.min(sel.floors.length - 1, Math.max(0, sel.floors.length - 1 - Math.floor((sel.floors.length - 1) / 2))) : Math.min(sel.floors.length - 1, Math.max(0, +g.floor - 1));
    const park = parkingFor(p, sel);
    const bar = (v) => `<i class="pg-bar"><em style="width:${clamp(v, 0, 100)}%"></em></i>`;
    return `
      <section class="card">
        <h3>평면 구성안 비교</h3>
        <div class="pg-opts">${all.map((P) => {
          const s = SCHEMES.find((x) => x.id === P.id);
          return `<button class="pg-opt ${P.id === sel.id ? 'on' : ''}" data-pg="sel" data-id="${P.id}">
            <div class="pg-opt-h"><b>${s.name}</b>${P.id === best.id ? '<span class="badge ok">추천</span>' : ''}<span class="pg-score">${fmt(P.total, 0)}</span></div>
            ${planSvg(P, Math.min(1, P.floors.length - 1), { mini: true })}
            <small>${s.desc}</small>
            <dl>
              <dt>전용률</dt><dd>${bar(P.scores.eff)}<span>${fmt(P.eff * 100, 1)}%</span></dd>
              <dt>채광</dt><dd>${bar(P.scores.light)}<span>${fmt(P.scores.light, 0)}</span></dd>
              <dt>용도 적합</dt><dd>${bar(P.scores.fit)}<span>${fmt(P.scores.fit, 0)}</span></dd>
              <dt>용적률 활용</dt><dd>${bar(P.scores.far)}<span>${b.maxGfa ? fmt(P.gfa / b.maxGfa * 100, 0) + '%' : '-'}</span></dd>
            </dl>
            <p class="small">지상 ${P.N}층 · 연면적 ${fmt(P.gfa, 0)}㎡ · 높이 약 ${fmt(P.height, 1)}m</p>
            ${P.issues.length ? `<p class="small pg-iss">${P.issues.map(esc).join(' · ')}</p>` : ''}
          </button>`;
        }).join('')}</div>
        <p class="small muted">점수 = 전용률 30% + 채광 25%(창에서 6m 안·향 가중) + 용도 적합 25%(용도별 적정 실 깊이) + 용적률 활용 20%. 법정 한도를 넘으면 감점합니다.</p>
      </section>

      <section class="card">
        <div class="row gap wrap"><h3 class="grow">${esc(SCHEMES.find((x) => x.id === sel.id).name)} — ${sel.floors[fi].k}층 평면</h3>
          <label class="fld inline"><span>층</span><select data-pgf="floor"><option value="typ" ${g.floor === 'typ' ? 'selected' : ''}>기준층</option>${sel.floors.map((f) => `<option value="${f.k}" ${String(g.floor) === String(f.k) ? 'selected' : ''}>${f.k}층</option>`).join('')}</select></label>
        </div>
        <div class="pg-two">
          <div class="pg-plan">${planSvg(sel, fi)}</div>
          <div>
            <table class="tbl"><tbody>
              <tr><th>판(W×D)</th><td class="num">${fmt(sel.W, 1)} × ${fmt(sel.D, 1)}m = ${fmt(sel.A, 0)}㎡</td></tr>
              <tr><th>코어</th><td class="num">${fmt(sel.sc.coreA, 0)}㎡ — 계단 ${sel.core.stairs}${sel.core.special ? '(특별피난)' : ''} · 승강기 ${sel.core.ev}${sel.core.emergency ? '(비상용 포함)' : ''}</td></tr>
              <tr><th>복도</th><td class="num">${fmt(sel.sc.corrA, 0)}㎡ (폭 ${fmt(g.corr, 1)}m)</td></tr>
              <tr><th>층당 전용</th><td class="num">${fmt(sel.sc.net, 0)}㎡ · 전용률 ${fmt(sel.eff * 100, 1)}%</td></tr>
              <tr><th>규모</th><td class="num">지상 ${sel.N}층 · 연면적 ${fmt(sel.gfa, 0)}㎡${b.maxGfa ? ` / 한도 ${fmt(b.maxGfa, 0)}㎡` : ''}</td></tr>
              <tr><th>높이</th><td class="num">약 ${fmt(sel.height, 1)}m${b.hLimit ? ` / 제한 ${fmt(b.hLimit, 1)}m` : ''}</td></tr>
              <tr><th>법정 주차</th><td class="num">${park != null ? `${park}대` : '-'} <button class="small" data-tab-go="parking">주차 계획 →</button></td></tr>
            </tbody></table>
            <table class="tbl"><thead><tr><th>용도</th><th class="num">전용</th><th class="num">공용 포함</th><th class="num">호실</th></tr></thead><tbody>
              ${sel.byUse.map((u) => `<tr><td><i class="pg-sw" style="background:${prof(u.use).color}"></i>${esc(useName(u.use))}</td><td class="num">${fmt(u.net, 0)}㎡</td><td class="num">${fmt(u.gross, 0)}㎡</td><td class="num">${u.units || '-'}</td></tr>`).join('')}
            </tbody></table>
            <div class="row gap wrap"><button class="primary" data-pg="apply">이 안을 법규 검토에 반영</button><button data-pg="svg">평면 SVG</button><button data-pg="png">평면 PNG</button><button data-pg="stack-svg">적층 SVG</button></div>
            <p class="small muted">반영: 용도별 면적(공용 안분), 지상 층수, 지상 연면적, 건축면적, 높이, 세대수·전용 합계(주거). 02 법규 검토와 06 도면 목록이 이 값을 씁니다.</p>
          </div>
        </div>
      </section>

      <section class="card">
        <h3>용도 적층 (스태킹)</h3>
        <div class="pg-stackwrap">${stackSvg(sel, b)}</div>
      </section>`;
  }

  function html(p) {
    const g = settings(p), b = budget(p);
    const sum = g.items.filter((i) => i.floor !== 'below').reduce((a, i) => a + (+i.area || 0), 0);
    const maxS = Math.max(500, Math.ceil(((b.maxGfa || sum * 1.5 || 3000) * 1.0) / 100) * 100);
    const opt = (arr, v) => arr.map(([a, n]) => `<option value="${a}" ${String(v) === String(a) ? 'selected' : ''}>${esc(n)}</option>`).join('');
    const uses = [['common', '공용(로비·주민시설)'], ...AP.USES.map((u) => [u.code, u.name])];
    return `
    <div class="pg">
      <aside class="pg-panel">
        <section class="card">
          <h3>예산 · 한도</h3>
          <div class="pg-budget">
            <div><span>지상 연면적 한도</span><b>${b.maxGfa ? fmt(b.maxGfa, 0) + '㎡' : '-'}</b></div>
            <div><span>건축면적 한도</span><b>${b.maxBA ? fmt(b.maxBA, 0) + '㎡' : '-'}</b></div>
            <div><span>높이 제한</span><b>${b.hLimit ? fmt(b.hLimit, 1) + 'm' : '-'}</b></div>
          </div>
          ${!b.maxGfa ? '<p class="small muted">01 대지에서 용도지역·대지면적을 넣으면 한도가 잡힙니다.</p>' : ''}
          <div class="row gap wrap"><select id="pgTpl">${TEMPLATES.map((t) => `<option value="${t.id}">${t.name}</option>`).join('')}</select><button data-pg="tpl">템플릿 적용</button></div>
        </section>
        <section class="card">
          <h3>기준층 판</h3>
          <label class="pg-sl"><span>바닥면적 <b data-pgv="plate.area">${fmt(g.plate.area, 0)}㎡</b></span><input type="range" min="80" max="${Math.max(200, Math.round((b.maxBA || g.plate.area * 1.5) / 10) * 10)}" step="5" value="${esc(g.plate.area)}" data-pgr="plate.area"></label>
          <label class="pg-sl"><span>깊이(남북) <b data-pgv="plate.depth">${fmt(g.plate.depth, 1)}m</b></span><input type="range" min="8" max="36" step="0.5" value="${esc(g.plate.depth)}" data-pgr="plate.depth"></label>
          <label class="pg-sl"><span>복도 폭 <b data-pgv="corr">${fmt(g.corr, 1)}m</b></span><input type="range" min="1.2" max="2.4" step="0.1" value="${esc(g.corr)}" data-pgr="corr"></label>
          <p class="small muted">폭(동서) = 바닥면적 ÷ 깊이 = <b data-pgv="plate.w">${fmt(g.plate.area / g.plate.depth, 1)}m</b>${b.maxBA ? ` · 건축면적 한도 ${fmt(b.maxBA, 0)}㎡` : ''}</p>
        </section>
        <section class="card">
          <h3>용도별 면적 <small class="muted">(전용)</small></h3>
          <div class="pg-sum"><span>합계 <b data-pgv="sum">${fmt(sum, 0)}㎡</b></span>${b.maxGfa ? `<span class="muted">→ 공용 포함 약 <b data-pgv="gross">-</b></span>` : ''}</div>
          ${g.items.map((it) => `<div class="pg-item">
            <div class="pg-item-h"><i class="pg-sw" style="background:${prof(it.use).color}"></i><input value="${esc(it.name)}" data-pgi="${it.id}" data-k="name"><button class="x" data-pg="del" data-id="${it.id}" title="삭제">×</button></div>
            <label class="pg-sl"><span><b data-pgv="item.${it.id}">${fmt(+it.area, 0)}㎡</b></span><input type="range" min="0" max="${maxS}" step="10" value="${esc(it.area)}" data-pgr="item.${it.id}"></label>
            <div class="pg-item-f">
              <select data-pgi="${it.id}" data-k="use">${opt(uses, it.use)}</select>
              <select data-pgi="${it.id}" data-k="floor" title="선호 층">${opt(FLOOR, it.floor)}</select>
              <label title="호실 면적(0이면 나누지 않음)"><input type="number" step="1" value="${esc(it.unit)}" data-pgi="${it.id}" data-k="unit">㎡/실</label>
            </div></div>`).join('')}
          <div class="row gap wrap"><button data-pg="add">＋ 용도 추가</button><button class="primary" data-pg="fit" ${b.maxGfa ? '' : 'disabled'} title="가장 좋은 안의 전용률로 지상 연면적 한도를 채우도록 비율 유지하며 조정">법정 한도 맞추기</button></div>
        </section>
      </aside>
      <div class="pg-main" id="pgOut">${results(p)}</div>
    </div>`;
  }

  function draw() {
    if (!S.el || !S.el.isConnected) return;
    const y = window.scrollY;
    S.el.innerHTML = html(S.ctx.current());
    updateGross();
    window.scrollTo(0, y);
  }
  function drawOut() {
    const o = S.el && S.el.querySelector('#pgOut');
    if (!o) return draw();
    o.innerHTML = results(S.ctx.current());
    updateGross();
  }
  function updateGross() {
    const p = S.ctx.current(), g = settings(p);
    const best = SCHEMES.map((s) => plan(p, s.id)).reduce((a, c) => (c.total > a.total ? c : a));
    const sel = g.sel ? plan(p, g.sel) : best;
    const el = S.el && S.el.querySelector('[data-pgv="gross"]');
    if (el) el.textContent = `${fmt(sel.gfa, 0)}㎡ (${sel.N}층)`;
  }

  function setVal(g, path, v) {
    if (path.startsWith('item.')) { const it = g.items.find((x) => x.id === path.slice(5)); if (it) it.area = v; return; }
    const ks = path.split('.'); let o = g;
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    o[ks[ks.length - 1]] = v;
  }
  let raf = 0;
  function onInput(e) {
    const t = e.target;
    if (!t.dataset.pgr) return;
    const p = S.ctx.current(), g = settings(p), v = +t.value;
    setVal(g, t.dataset.pgr, v);
    const lab = S.el.querySelector(`[data-pgv="${t.dataset.pgr}"]`);
    if (lab) lab.textContent = t.dataset.pgr.startsWith('plate.depth') || t.dataset.pgr === 'corr' ? `${fmt(v, 1)}m` : `${fmt(v, 0)}㎡`;
    const w = S.el.querySelector('[data-pgv="plate.w"]'); if (w) w.textContent = `${fmt(g.plate.area / g.plate.depth, 1)}m`;
    const sm = S.el.querySelector('[data-pgv="sum"]'); if (sm) sm.textContent = `${fmt(g.items.filter((i) => i.floor !== 'below').reduce((a, i) => a + (+i.area || 0), 0), 0)}㎡`;
    S.ctx.save(p);
    cancelAnimationFrame(raf); raf = requestAnimationFrame(drawOut);
  }
  function onChange(e) {
    const t = e.target, p = S.ctx.current(), g = settings(p);
    if (t.dataset.pgr) { S.ctx.save(p); return; }
    if (t.dataset.pgi) {
      const it = g.items.find((x) => x.id === t.dataset.pgi);
      if (!it) return;
      const old = it.use;
      it[t.dataset.k] = t.dataset.k === 'unit' ? +t.value || 0 : t.value;
      if (t.dataset.k === 'use') { it.unit = prof(it.use).unit; if (!it.name || it.name === useName(old)) it.name = useName(it.use); }
      S.ctx.save(p); return draw();
    }
    if (t.dataset.pgf) { g[t.dataset.pgf] = t.value; S.ctx.save(p); return drawOut(); }
  }
  async function onClick(e) {
    const b = e.target.closest('[data-pg]');
    if (!b) return;
    const p = S.ctx.current(), g = settings(p), act = b.dataset.pg, B = budget(p);
    if (act === 'sel') { g.sel = b.dataset.id; S.ctx.save(p); return drawOut(); }
    if (act === 'add') { g.items.push({ id: uid(), use: 'n2', name: useName('n2'), area: 200, floor: 'any', unit: prof('n2').unit }); S.ctx.save(p); return draw(); }
    if (act === 'del') { g.items = g.items.filter((x) => x.id !== b.dataset.id); S.ctx.save(p); return draw(); }
    if (act === 'tpl') {
      const id = S.el.querySelector('#pgTpl').value;
      if (g.items.length && !confirm('지금 용도 목록을 템플릿으로 바꿀까요?')) return;
      g.items = fromTemplate(id, B.maxGfa ? B.maxGfa * 0.78 : 3000); g.sel = null; S.ctx.save(p); return draw();
    }
    if (act === 'fit') {
      // 가장 좋은 안의 전용률 기준으로, 한도(연면적·층수×판)를 넘지 않게 비율 유지 조정
      for (let k = 0; k < 6; k++) {
        const P = SCHEMES.map((s) => plan(p, s.id)).reduce((a, c) => (c.total > a.total ? c : a));
        let target = B.maxGfa;
        if (B.hLimit) target = Math.min(target, Math.floor(B.hLimit / (P.height / P.N)) * P.A);
        const full = Math.floor(target / P.A), rest = target - full * P.A;
        const tgtNet = full * P.sc.net + Math.max(0, rest - (P.A - P.sc.net)) - 1;
        const cur = g.items.filter((i) => i.floor !== 'below').reduce((a, i) => a + (+i.area || 0), 0);
        if (!cur) break;
        const f = tgtNet / cur;
        for (const it of g.items) if (it.floor !== 'below') it.area = Math.floor(+it.area * f / 5) * 5;
      }
      S.ctx.save(p); S.ctx.toast('지상 연면적 한도에 맞췄습니다.'); return draw();
    }
    const all = SCHEMES.map((s) => plan(p, s.id)), best = all.reduce((a, c) => (c.total > a.total ? c : a));
    const sel = all.find((x) => x.id === g.sel) || best;
    if (act === 'apply') { applyTo(p, sel); S.ctx.save(p); S.ctx.toast(`${SCHEMES.find((x) => x.id === sel.id).name} 안을 02 법규 검토에 반영했습니다.`); return; }
    const fi = g.floor === 'typ' ? Math.max(0, sel.floors.length - 1 - Math.floor((sel.floors.length - 1) / 2)) : Math.max(0, +g.floor - 1);
    const nm = `${p.name}_평면구성_${SCHEMES.find((x) => x.id === sel.id).name}`;
    if (act === 'svg') return F.save(nm + '.svg', planSvg(sel, fi), 'image/svg+xml');
    if (act === 'png') { try { F.save(nm + '.png', await F.png(planSvg(sel, fi), 2400)); } catch (err) { S.ctx.toast(err.message); } return; }
    if (act === 'stack-svg') return F.save(nm + '_적층.svg', stackSvg(sel, B), 'image/svg+xml');
  }

  function mount(el, p, ctx) {
    S.el = el; S.ctx = ctx;
    const fresh = !p.prog || !p.prog.items;
    settings(p);
    if (fresh) ctx.save(p);
    draw();
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    el.addEventListener('click', onClick);
  }

  return { mount, plan, core, scheme, applyTo, PROF, SCHEMES, TEMPLATES };
})();
