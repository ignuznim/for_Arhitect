/* 대지 분석 다이어그램 위의 매스 스터디 · 동지 일영
 *  계산은 3D 모형과 같은 함수(AP.Plan.mass · shadowHours · envelope)를 다이어그램 좌표(대지 중심, 북쪽 위, m)로 돌린다.
 *  매스 설정(방식·이격·층고·층수·크기)은 3D 모형과 같은 p.model.plan을 함께 쓴다 → 어느 쪽에서 고쳐도 같다.
 *  켜고 끄기는 다이어그램 쪽 p.sa.ov = { mass, shade, env }.
 */
window.AP = window.AP || {};

AP.SAMass = (() => {
  const G = () => AP.SAGeo;
  const cache = new Map();
  const remember = (k, fn) => { if (cache.has(k)) return cache.get(k); const v = fn(); cache.set(k, v); if (cache.size > 24) cache.delete(cache.keys().next().value); return v; };

  function plan(p) {
    p.model = p.model || {};
    p.model.plan = Object.assign({ on: true, mode: 'auto', setback: 1, fh: +(p.plan && p.plan.floorHeight) || 3.3, floors: 5, w: 20, d: 15, rot: 0, dx: 0, dy: 0, sun: true, hideIn: true }, p.model.plan);
    p.model.shade = Object.assign({ on: false, target: 'plan', range: '9-15' }, p.model.shade);
    return p.model.plan;
  }

  /* 매스: 법정 최대(대지 경계 이격 → 건폐율 → 정북 일조·높이 제한 → 용적률) 또는 직접 입력 상자 */
  function mass(ctx, p) {
    if (!ctx || !ctx.site) return null;
    const pl = plan(p);
    const rv = AP.Review.run(p), d = rv.density || {}, h = rv.height || {};
    const sl = pl.sun && h.applies ? h.sunlight : null;
    const key = JSON.stringify([ctx.at, ctx.site.area, pl.mode, pl.setback, pl.fh, pl.floors, pl.w, pl.d, pl.rot, pl.dx, pl.dy, pl.sun, d.maxBuildingArea, d.maxGfaAbove, sl, h.limit]);
    return remember('m|' + key, () => {
      const parcel = ctx.site.ring, auto = pl.mode === 'auto';
      let fp = auto ? AP.Plan.inset(parcel, Math.max(0, +pl.setback || 0)) : AP.Plan.rect(+pl.w || 10, +pl.d || 10, +pl.dx || 0, +pl.dy || 0, +pl.rot || 0);
      if (auto && d.maxBuildingArea) fp = AP.Plan.scaleTo(fp, d.maxBuildingArea);
      const fh = Math.max(2, +pl.fh || 3.3);
      const run = () => AP.Plan.mass({ parcel, footprint: fp, fh, sunlight: sl, hLimit: h.limit, maxGfa: auto ? d.maxGfaAbove : null, floors: auto ? 99 : Math.max(1, Math.round(+pl.floors || 1)) });
      let res = run();
      for (let i = 0; auto && d.maxBuildingArea && res.ba > d.maxBuildingArea && i < 6; i++) { fp = AP.Plan.scaleTo(fp, AP.Plan.area(fp) * Math.min(0.995, d.maxBuildingArea / res.ba)); res = run(); }
      const siteArea = AP.num(p.site.siteArea) || ctx.site.area;
      const warn = [];
      if (auto && !d.maxGfaAbove) warn.push('용도지역·대지면적을 몰라 용적률 한도 없이 쌓았습니다(01 01 대지 정보을 채우세요).');
      if (fp.some((q) => !AP.Plan.inside(q, parcel))) warn.push('매스 바닥이 대지 경계를 벗어납니다.');
      return Object.assign(res, { fp, fh, sl, d, hLimit: h.limit, auto, siteArea, bcr: siteArea ? res.ba / siteArea * 100 : null, far: siteArea ? res.gfa / siteArea * 100 : null, warn,
        basis: [auto ? `법정 최대(이격 ${pl.setback}m · 건폐율 ${d.bcr != null ? d.bcr + '%' : '?'} · 용적률 ${d.far != null ? d.far + '%' : '?'})` : `직접 입력 ${pl.w}×${pl.d}m · ${pl.floors}층`, sl ? '정북 일조 사선 적용' : '정북 일조 미적용', h.limit ? `높이 제한 ${h.limit}m` : ''].filter(Boolean) });
    });
  }

  /* 허용 범위(정북 일조 사선·높이 제한)의 계단형 덩어리: 대지 경계를 1m 격자로 */
  function envelope(ctx, p) {
    const m = mass(ctx, p); if (!m) return null;
    if (!m.sl && !m.hLimit) return null;
    const step = Math.max(1, Math.sqrt(ctx.site.area) / 40), cells = [];
    const r = ctx.site.ring, [x0, y0, x1, y1] = AP.Plan.bbox(r);
    for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
      if (!AP.Plan.inside([x, y], r)) continue;
      let hm = m.hLimit > 0 ? m.hLimit : 120;
      if (m.sl) hm = Math.min(hm, AP.Plan.sunH(AP.Plan.northDist(x, y, r) - step / 2, m.sl));
      cells.push({ x, y, h: hm });
    }
    return { step, cells };
  }

  /* 동지 일영: 매스(그리고 고르면 주변 건물)의 그늘 시간 격자 */
  function shade(ctx, p) {
    const m = mass(ctx, p); if (!m) return null;
    const sh = p.model.shade, [lon, lat] = ctx.ll;
    const R = Math.min(220, Math.max(90, Math.sqrt(ctx.site.area) * 4 + m.height * 1.6));
    const cell = Math.max(1, R / 110), [from, to] = String(sh.range || '9-15').split('-').map(Number);
    const yr = (p.model.date || AP.today()).slice(0, 4), date = `${yr}-12-22`;
    const key = JSON.stringify(['s', ctx.at, m.gfa, m.height, m.ba, R, cell, from, to, sh.target, date]);
    return remember(key, () => {
      const prisms = [];
      for (const f of m.floors) for (const [a, b, c, d] of f.boxes) prisms.push({ ring: [[a, c], [b, c], [b, d], [a, d]], h: f.top });
      const near = ctx.blds.filter((b) => G().dist(b.c, [0, 0]) < R + 60);
      if (sh.target === 'all') for (const b of near) if (b.h) prisms.push({ ring: b.ring, h: b.h });
      const res = AP.Plan.shadowHours({ prisms, R, cell, date, lat, lon, from, to });
      const H = res.hours, nx = res.nx, cls = (v) => (v >= 4 ? 4 : v >= 3 ? 3 : v >= 2 ? 2 : v >= 1 ? 1 : 0);
      const runs = { 1: [], 2: [], 3: [], 4: [] };
      for (let j = 0; j < nx; j++) {
        let s = -1, c0 = 0;
        for (let i = 0; i <= nx; i++) {
          const c = i < nx ? cls(H[j * nx + i]) : 0;
          if (c !== c0) { if (c0 > 0) runs[c0].push([s * cell - R, j * cell - R, (i - s) * cell, cell]); s = i; c0 = c; }
        }
      }
      // 대지 밖 그늘 면적, 영향받는 주변 건물(무게중심 기준)
      const area = [0, 0, 0, 0, 0];
      for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) { const c = cls(H[j * nx + i]); if (!c) continue; const q = [(i + 0.5) * cell - R, (j + 0.5) * cell - R]; if (!AP.Plan.inside(q, ctx.site.ring)) area[c] += cell * cell; }
      const at = (q) => { const i = Math.floor((q[0] + R) / cell), j = Math.floor((q[1] + R) / cell); return i < 0 || j < 0 || i >= nx || j >= nx ? 0 : H[j * nx + i]; };
      let n2 = 0, n4 = 0; const hit = [];
      for (const b of near) { const v = at(b.c); if (v >= 2) { n2++; hit.push({ b, v }); } if (v >= 4) n4++; }
      return { runs, R, cell, from, to, date, samples: res.samples, area, n2, n4, hit, target: sh.target, at };
    });
  }

  /* 다이어그램에 얹을 층(평면·원형): 그늘 → 매스(높이 단계 명암) → 매스 윤곽·이름 */
  function layers(ctx, p, ov) {
    const out = { layers: [], legend: [], facts: [], notes: [] };
    if (!ov || !ctx || !ctx.site || (!ov.mass && !ov.shade && !ov.env)) return out;
    const m = mass(ctx, p); if (!m || !m.floors.length) { out.notes.push('매스를 만들 수 없습니다(대지 경계·용도지역 확인).'); return out; }
    if (ov.shade) {
      const s = shade(ctx, p);
      out.layers.push({ id: 'ov.shade', ko: '동지 그늘 시간', feats: [1, 2, 3, 4].map((c) => ({ t: 'cells', runs: s.runs[c], role: `ov.sh${c}` })).filter((f) => f.runs.length) });
      out.legend.push({ role: 'ov.sh1', ko: '동지 그늘 1–2시간' }, { role: 'ov.sh2', ko: '2–3시간' }, { role: 'ov.sh3', ko: '3–4시간' }, { role: 'ov.sh4', ko: '4시간 이상' });
      out.facts.push(['동지 그늘(대지 밖)', `2시간+ ${Math.round(s.area[2] + s.area[3] + s.area[4]).toLocaleString()}㎡ · 4시간+ ${Math.round(s.area[4]).toLocaleString()}㎡`], ['그늘 영향 건물', `2시간+ ${s.n2}동 · 4시간+ ${s.n4}동`]);
      out.notes.push(`동지(${s.date}) ${s.from}–${s.to}시 30분 간격 그늘 시간. ${s.target === 'all' ? '계획 매스와 주변 건물(높이 아는 것)' : '계획 매스만'}의 그늘이며 지형은 평지로 봤습니다(참고값).`);
    }
    if (ov.env) {
      const e = envelope(ctx, p);
      if (e) out.layers.push({ id: 'ov.env', ko: '허용 높이(사선·높이 제한)', feats: e.cells.map((c) => ({ t: 'cells', runs: [[c.x - e.step / 2, c.y - e.step / 2, e.step, e.step]], role: c.h < 9.01 ? 'ov.env1' : c.h < 20 ? 'ov.env2' : 'ov.env3' })) });
      if (e) out.legend.push({ role: 'ov.env1', ko: '허용 높이 9m 이하' }, { role: 'ov.env2', ko: '9–20m' }, { role: 'ov.env3', ko: '20m 초과' });
    }
    if (ov.mass) {
      const K = m.floors.length, band = (k) => Math.min(4, Math.ceil(4 * k / K));
      const feats = [];
      m.floors.forEach((f, i) => { const nb = i + 1 < K ? band(m.floors[i + 1].k) : -1; if (nb === band(f.k)) return; for (const [a, b, c, d] of f.boxes) feats.push({ t: 'area', ring: [[a, c], [b, c], [b, d], [a, d]], role: `ov.m${band(f.k)}` }); });
      out.layers.push({ id: 'ov.mass', ko: '계획 매스', feats: [...feats, { t: 'area', ring: m.fp, role: 'ov.fp' }, { t: 'label', p: [0, 0], text: `지상 ${K}층 · ${Math.round(m.height)}m`, tid: 'ov.mass.lbl', role: 'lbl.mass' }] });
      out.legend.push({ role: 'ov.m1', ko: `계획 매스 저층(~${Math.ceil(K / 4)}층)` }, { role: 'ov.m4', ko: `고층(~${K}층)` });
      out.facts.unshift(['계획 매스', `지상 ${K}층 · 높이 ${m.height.toFixed(1)}m`], ['건축면적 · 연면적', `${Math.round(m.ba).toLocaleString()}㎡ · ${Math.round(m.gfa).toLocaleString()}㎡`], ['건폐율 · 용적률', `${m.bcr != null ? m.bcr.toFixed(1) : '-'}% · ${m.far != null ? m.far.toFixed(1) : '-'}%`]);
      out.notes.push(`매스: ${m.basis.join(' · ')}. 0.5m 격자 개략 계산입니다.`, ...m.warn);
    }
    return out;
  }

  /* 매스 상자 목록(등각·3D용): { ring, z0, z1 } */
  function prisms(m) {
    const out = [];
    if (!m) return out;
    for (const f of m.floors) for (const [a, b, c, d] of f.boxes) out.push({ ring: [[a, c], [b, c], [b, d], [a, d]], z0: f.z0, z1: f.top, k: f.k });
    return out;
  }

  /* 법규 검토(02)에 반영 */
  function apply(p, m) {
    const pp = p.plan = p.plan || {};
    pp.floorsAbove = m.floors.length; pp.buildingArea = Math.round(m.ba * 100) / 100; pp.gfaAbove = Math.round(m.gfa * 100) / 100; pp.height = Math.round(m.height * 10) / 10; pp.floorHeight = m.fh;
  }

  return { plan, mass, envelope, shade, layers, prisms, apply, clear: () => cache.clear() };
})();
