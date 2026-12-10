/* 대지 구성 — 여러 필지를 하나의 대지로
 *  - 필지 목록(주소·PNU·면적·지목·용도지역·지역지구·제척 면적·포함 여부)
 *  - 지적 경계 합치기 → 대지경계선(평면도를 넣기 전까지 계획 기준)
 *  - 계획 대지경계(배치도·평면도 DXF): 넣으면 이후 계획은 이 경계 기준(제척 반영)
 *  - 합친 대지의 면적·용도지역 구성(가중평균용)·지역지구를 p.site에 반영
 * 경계 좌표는 경위도로 보관하고, 쓰는 곳에서 각자 좌표계로 바꾼다.
 */
window.AP = window.AP || {};

AP.SiteGeo = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
  const uid = () => Math.random().toString(36).slice(2, 9);
  const fwd = (q, crs = '5186') => AP.Proj.forward(q[0], q[1], crs);
  const inv = (q, crs = '5186') => AP.Proj.inverse(q[0], q[1], crs);
  const ccw = (r) => (F.area(r) < 0 ? [...r].reverse() : r);
  const inc = (x) => x.include !== false;
  let ctx = null;

  /* ── 필지 목록 ──────────────────────────────── */
  function list(p) {
    const s = p.site;
    if (!s.parcels) {
      s.parcels = [];
      // 이전 버전: 단일 필지 정보를 첫 필지로
      if (s.pnu || (s.jibun && num(s.siteArea))) {
        const parsed = AP.parseLandUse((s.landUseRaw || []).map((u) => u.name));
        s.parcels.push({ id: uid(), address: s.address, jibun: s.jibun, pnu: s.pnu, lon: s.lon, lat: s.lat, area: num(s.siteArea), landCategory: s.landCategory,
          landUse: s.landUseRaw || [], zone: s.zone || parsed.zone, flags: parsed.flags, ring: null, include: true, excl: '' });
        s.flagsAuto = parsed.flags;
      }
    }
    return s.parcels;
  }
  const active = (p) => list(p).filter(inc);

  /* ── 경계 합치기 ─────────────────────────────── */
  /* 지적 필지(미터 좌표 링)들을 합친 외곽. 맞닿은 변(다른 필지의 꼭짓점이 변 위에 있는 경우 포함)은 지운다. */
  function union(rings, tol = 0.08) {
    if (!rings.length) return [];
    if (rings.length === 1) return [ccw(rings[0])];
    const key = (q) => `${Math.round(q[0] / tol)},${Math.round(q[1] / tol)}`;
    const rep = new Map();
    const snap = (q) => { const k = key(q); if (!rep.has(k)) rep.set(k, q); return rep.get(k); };
    const R = rings.map((r) => ccw(r).map(snap));
    const verts = [...rep.values()];
    const edges = [];
    for (const r of R) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      if (a === b) continue;
      const L = F.dist(a, b);
      const mids = verts.filter((v) => v !== a && v !== b && F.segDist(v, a, b) < tol * 1.5)
        .map((v) => [((v[0] - a[0]) * (b[0] - a[0]) + (v[1] - a[1]) * (b[1] - a[1])) / (L * L), v]).filter(([t]) => t > 0 && t < 1).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
      const seq = [a, ...mids, b];
      for (let k = 0; k < seq.length - 1; k++) edges.push([seq[k], seq[k + 1]]);
    }
    const cnt = new Map();
    const ek = (a, b) => key(a) + '>' + key(b);
    for (const [a, b] of edges) cnt.set(ek(a, b), (cnt.get(ek(a, b)) || 0) + 1);
    const keep = [];
    for (const [a, b] of edges) {
      const back = ek(b, a);
      if (cnt.get(back) > 0) { cnt.set(back, cnt.get(back) - 1); cnt.set(ek(a, b), cnt.get(ek(a, b)) - 1); continue; }
      if (cnt.get(ek(a, b)) > 0) keep.push([a, b]);
    }
    // 이어 붙이기
    const from = new Map();
    for (const e of keep) { const k = key(e[0]); if (!from.has(k)) from.set(k, []); from.get(k).push(e); }
    const used = new Set(), out = [];
    for (const e of keep) {
      if (used.has(e)) continue;
      const ring = [e[0]]; let cur = e;
      for (let g = 0; g < keep.length + 1; g++) {
        used.add(cur); ring.push(cur[1]);
        const nx = (from.get(key(cur[1])) || []).find((x) => !used.has(x));
        if (!nx) break;
        cur = nx;
      }
      if (ring.length > 3 && key(ring[0]) === key(ring[ring.length - 1])) { ring.pop(); out.push(ring); }
    }
    // 같은 직선 위 꼭짓점 정리
    const clean = (r) => r.filter((q, i) => { const a = r[(i - 1 + r.length) % r.length], b = r[(i + 1) % r.length]; return F.segDist(q, a, b) > tol * 0.5; });
    return out.map(clean).filter((r) => r.length >= 3 && Math.abs(F.area(r)) > 1).sort((a, b) => Math.abs(F.area(b)) - Math.abs(F.area(a))).map(ccw);
  }

  /* 지적 합친 경계(5186 미터) */
  function cadastreM(p) {
    const rs = active(p).filter((x) => x.ring && x.ring.length > 2).map((x) => x.ring.map((q) => fwd(q)));
    return { parts: union(rs), parcels: rs, missing: active(p).filter((x) => !x.ring || x.ring.length < 3).length };
  }

  /* 계획 대지경계(5186 미터) */
  function planM(p) {
    const b = p.site.planB;
    if (!b || !b.raw || b.raw.length < 3) return null;
    const s = +b.scale || 1;
    if (b.mode === 'tm') {
      const crs = b.crs || '5186';
      return b.raw.map(([x, y]) => fwd(inv([x * s + (+b.dx || 0), y * s + (+b.dy || 0)], crs)));
    }
    const [cx, cy] = b.c || F.centroid(b.raw), a = (+b.rot || 0) * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
    const an = b.anchor || [0, 0];
    return b.raw.map(([x, y]) => { const u = (x - cx) * s, v = (y - cy) * s; return [an[0] + u * co - v * si + (+b.dx || 0), an[1] + u * si + v * co + (+b.dy || 0)]; });
  }

  /* 계획에 쓸 대지경계: 계획 경계(적용 시) > 지적 합친 경계 > 없음 */
  function boundary(p) {
    const cad = cadastreM(p), pl = planM(p);
    const usePlan = pl && p.site.planB.on !== false;
    const ring = usePlan ? ccw(pl) : cad.parts[0] || null;
    const toLL = (r) => r.map((q) => inv(q));
    return {
      src: usePlan ? 'plan' : ring ? 'cadastre' : null,
      ringM: ring, ring: ring ? toLL(ring) : null, area: ring ? Math.abs(F.area(ring)) : 0,
      cad: cad.parts[0] || null, cadArea: cad.parts[0] ? Math.abs(F.area(cad.parts[0])) : 0, cadParts: cad.parts.length, missing: cad.missing,
      parcelsM: cad.parcels, planM: pl,
    };
  }
  /* 경위도 링 → 지정 좌표계, origin(같은 좌표계)을 뺀 로컬 좌표 */
  function project(ringLL, crs = '5186', origin = [0, 0]) {
    return ringLL.map((q) => { const [x, y] = fwd(q, crs); return [x - origin[0], y - origin[1]]; });
  }
  /* 계획용 로컬 링(없으면 null) */
  function localRing(p, crs, origin) {
    const b = boundary(p);
    return b.ring ? { ring: ccw(project(b.ring, crs, origin)), src: b.src } : null;
  }

  /* ── 합친 대지 → p.site ─────────────────────── */
  function sync(p) {
    const s = p.site, all = list(p);
    if (!all.length) return;
    const P = active(p);
    let cad = 0, excl = 0;
    const zA = {};
    for (const x of P) {
      const a = num(x.area) ?? (x.ring ? Math.abs(F.area(x.ring.map((q) => fwd(q)))) : 0);
      const e = Math.min(a, num(x.excl) || 0);
      cad += a; excl += e;
      const z = x.zone || s.zone || '';
      zA[z] = (zA[z] || 0) + (a - e);
    }
    const b = boundary(p);
    const site = b.src === 'plan' ? b.area : cad - excl;
    s.cadArea = Math.round(cad * 100) / 100; s.exclArea = Math.round(excl * 100) / 100;
    s.siteArea = site ? String(Math.round(site * 100) / 100) : s.siteArea;
    const tot = Object.values(zA).reduce((a, v) => a + v, 0) || 1;
    s.zones = Object.entries(zA).filter(([z, a]) => z && a > 0).map(([zone, a]) => ({ zone, area: Math.round(a / tot * site * 100) / 100 })).sort((a, c) => c.area - a.area);
    if (s.zones.length) s.zone = s.zones[0].zone;
    const prev = s.flagsAuto || [];
    const manual = (s.flags || []).filter((f) => !prev.includes(f));
    const auto = [...new Set(P.flatMap((x) => x.flags || []))];
    s.flags = [...new Set([...manual, ...auto])]; s.flagsAuto = auto;
    const first = P[0] || all[0];
    s.pnu = first.pnu || ''; s.pnus = P.map((x) => x.pnu).filter(Boolean);
    s.jibun = first.jibun || '';
    s.landCategory = [...new Set(P.map((x) => x.landCategory).filter(Boolean))].join(', ');
    const seen = new Set();
    s.landUseRaw = P.flatMap((x) => x.landUse || []).filter((u) => (seen.has(u.name) ? false : seen.add(u.name)));
    // 위치: 경계 중심(없으면 필지 좌표 면적 가중)
    if (b.ringM) { const c = inv(F.centroid(b.ringM)); s.lon = +c[0].toFixed(7); s.lat = +c[1].toFixed(7); }
    else {
      const w = P.filter((x) => x.lon && x.lat);
      if (w.length) { const t = w.reduce((a, x) => a + (num(x.area) || 1), 0); s.lon = +(w.reduce((a, x) => a + x.lon * (num(x.area) || 1), 0) / t).toFixed(7); s.lat = +(w.reduce((a, x) => a + x.lat * (num(x.area) || 1), 0) / t).toFixed(7); }
    }
  }
  const label = (p) => { const P = active(p); return P.length > 1 ? ` 외 ${P.length - 1}필지` : ''; };

  /* ── 계획 대지경계 넣기 ─────────────────────── */
  const BLAYER = /대지|경계|BOUN|BND|SITE|LOT|PL[-_ ]?LINE|부지/i;
  function readDXF(text, name) {
    const dx = AP.DXF.parse(text);
    const rings = [];
    for (const e of dx.ents) {
      if (e.t !== 'L' || e.p.length < 9) continue;
      const r = []; for (let i = 0; i < e.p.length; i += 3) r.push([e.p[i], e.p[i + 1]]);
      const closed = e.c || F.dist(r[0], r[r.length - 1]) < 1e-6 * Math.max(1, Math.abs(r[0][0]));
      if (!closed) continue;
      if (F.dist(r[0], r[r.length - 1]) < 1e-9) r.pop();
      if (r.length >= 3) rings.push({ l: e.l, r, a: Math.abs(F.area(r)) });
    }
    if (!rings.length) throw new Error('DXF에서 닫힌 폴리라인을 찾지 못했습니다. 대지경계선을 닫힌 폴리라인으로 그려 주세요.');
    rings.sort((a, b) => (BLAYER.test(b.l) - BLAYER.test(a.l)) || b.a - a.a);
    const cands = rings.slice(0, 12).map((x) => ({ l: x.l, a: x.a, r: x.r.map((q) => [+q[0].toFixed(4), +q[1].toFixed(4)]) }));
    return { name, cands };
  }
  function iou(A, B) {
    const [x0, y0, x1, y1] = AP.Plan.bbox(A.concat(B));
    const n = 50, dx = (x1 - x0) / n, dy = (y1 - y0) / n;
    let i = 0, u = 0;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const q = [x0 + (a + 0.5) * dx, y0 + (b + 0.5) * dy], ia = F.inside(q, A), ib = F.inside(q, B);
      if (ia && ib) i++; if (ia || ib) u++;
    }
    return u ? i / u : 0;
  }
  const edgeAngs = (r) => r.map((q, i) => { const n = r[(i + 1) % r.length]; return [Math.atan2(n[1] - q[1], n[0] - q[0]), F.dist(q, n)]; }).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);

  /* 넣은 경계를 지적 경계에 맞추기(좌표가 TM이면 그대로) */
  function place(p, ci, force) {
    const b = p.site.planB, raw = b.cands[ci || 0].r;
    b.ci = ci || 0; b.raw = raw; b.dx = 0; b.dy = 0; b.rot = 0; b.c = F.centroid(raw);
    const [x0, y0, x1, y1] = AP.Plan.bbox(raw);
    const tmM = x0 > 50000 && x1 < 1500000 && y0 > 50000 && y1 < 2500000 && x1 - x0 < 5000;
    const tmMM = x0 > 5e7 && x1 < 1.5e9 && y0 > 5e7 && y1 < 2.5e9;
    if (force !== 'fit' && (tmM || tmMM || force === 'tm')) { b.mode = 'tm'; b.scale = tmMM ? 0.001 : 1; b.crs = AP.Proj.guess(x0 * b.scale, y0 * b.scale); b.fit = null; return; }
    b.mode = 'fit';
    const cad = cadastreM(p).parts[0];
    const A = Math.abs(F.area(raw));
    if (cad) {
      const ca = Math.abs(F.area(cad));
      b.scale = [1, 0.01, 0.001].reduce((best, s) => (Math.abs(Math.log(A * s * s / ca)) < Math.abs(Math.log(A * best * best / ca)) ? s : best), 1);
      b.anchor = F.centroid(cad);
      let best = { v: -1, rot: 0 };
      for (const ap of edgeAngs(raw)) for (const ac of edgeAngs(cad)) for (let k = 0; k < 4; k++) {
        const rot = ((ac - ap) * 180 / Math.PI + k * 90 + 720) % 360;
        b.rot = rot;
        const v = iou(planM(p), cad);
        if (v > best.v) best = { v, rot };
      }
      b.rot = Math.round(best.rot * 100) / 100 % 360; if (b.rot > 180) b.rot = Math.round((b.rot - 360) * 100) / 100; b.fit = Math.round(best.v * 1000) / 10;
    } else {
      const span = Math.max(x1 - x0, y1 - y0);
      b.scale = span > 2000 ? 0.001 : span > 300 ? 0.01 : 1;
      const ll = p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null;
      b.anchor = ll ? fwd(ll) : [0, 0];
      b.fit = null;
    }
  }

  /* ── 화면(01 대지 탭 안의 카드) ─────────────── */
  function preview(p, B) {
    const rings = [...B.parcelsM, ...(B.planM ? [B.planM] : [])];
    if (!rings.length) return '';
    const all = rings.flat();
    const [x0, y0, x1, y1] = AP.Plan.bbox(all);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.12 + 3, W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad, u = Math.max(W, H) / 500;
    const P = (r) => F.path(r);
    let s = '';
    const act = active(p).filter((x) => x.ring && x.ring.length > 2);
    B.parcelsM.forEach((r, i) => {
      s += `<path d="${P(r)}" fill="#f1f2f3" stroke="#8d9198" stroke-width="${u}"/>`;
      const c = F.centroid(r), x = act[i];
      s += `<text x="${c[0].toFixed(1)}" y="${(-c[1]).toFixed(1)}" font-size="${11 * u}" text-anchor="middle" fill="#4a5058">${i + 1}${x && num(x.excl) ? ` (제척 ${fmt(num(x.excl), 0)}㎡)` : ''}</text>`;
    });
    if (B.cad) s += `<path d="${P(B.cad)}" fill="none" stroke="#c0392b" stroke-width="${2.4 * u}" ${B.src === 'plan' ? `stroke-dasharray="${5 * u} ${3 * u}" opacity=".6"` : ''}/>`;
    if (B.planM) s += `<path d="${P(B.planM)}" fill="#1f4e7922" stroke="#1f4e79" stroke-width="${2.4 * u}" ${B.src === 'plan' ? '' : `stroke-dasharray="${5 * u} ${3 * u}"`}/>`;
    s += F.north(x1 + pad * 0.55, -y1 - pad * 0.3, pad * 0.5) + F.scaleBar(x0, -y0 + pad * 0.6, Math.max(W, H) * 0.5, 1, 10 * u);
    return `<svg class="sg-svg" viewBox="${x0 - pad} ${-y1 - pad} ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Pretendard, sans-serif">${s}</svg>`;
  }

  function card(p, caps) {
    const s = p.site, L = list(p), B = boundary(p);
    const zoneOpt = (v) => `<option value=""></option>${AP.ZONES.map((z) => `<option value="${z.code}" ${v === z.code ? 'selected' : ''}>${esc(z.name)}</option>`).join('')}`;
    const pb = s.planB;
    const cadSum = L.filter(inc).reduce((a, x) => a + (num(x.area) || 0), 0), exSum = L.filter(inc).reduce((a, x) => a + Math.min(num(x.area) || 0, num(x.excl) || 0), 0);
    const multiZone = (s.zones || []).length > 1;
    return `
    <section class="card">
      <div class="row gap wrap"><h2 class="grow">대지 구성 · 대지경계선</h2>
        ${L.some((x) => !x.ring) && caps.vworld ? '<button data-sg="geom">필지 경계 불러오기</button>' : ''}
        <button data-sg="add-manual">＋ 필지 직접 추가</button></div>
      <p class="small muted">위에서 주소를 검색해 고를 때마다 필지가 추가됩니다. 여러 필지를 합쳐 하나의 대지로 검토·계획하고, 지적 경계를 합쳐 대지경계선을 그립니다. 일부 제척 면적은 필지별로 입력하세요.</p>
      ${L.length ? `<table class="tbl sg-tbl"><thead><tr><th>포함</th><th>#</th><th>지번 · 도로명</th><th>지목</th><th class="num">면적(㎡)</th><th>용도지역</th><th>지역·지구</th><th class="num">제척(㎡)</th><th>경계</th><th></th></tr></thead><tbody>
        ${L.map((x, i) => `<tr class="${inc(x) ? '' : 'off'}">
          <td><input type="checkbox" data-sg-p="${x.id}" data-k="include" ${inc(x) ? 'checked' : ''}></td><td>${i + 1}</td>
          <td><input data-sg-p="${x.id}" data-k="jibun" value="${esc(x.jibun || '')}" placeholder="지번"><div class="small muted">${esc(x.address && x.address !== x.jibun ? x.address : '')}${x.pnu ? ` · PNU ${esc(x.pnu)}` : ''}</div></td>
          <td><input data-sg-p="${x.id}" data-k="landCategory" value="${esc(x.landCategory || '')}" class="sg-s"></td>
          <td><input type="number" step="any" data-sg-p="${x.id}" data-k="area" value="${esc(x.area ?? '')}" class="n"></td>
          <td><select data-sg-p="${x.id}" data-k="zone">${zoneOpt(x.zone)}</select>${(x.landUse || []).filter((u) => AP.ZONES.some((z) => u.name.replace(/\s/g, '').includes(z.name))).length > 1 ? '<div class="small sg-warn">필지 안 용도지역 둘 이상 — 면적 확인</div>' : ''}</td>
          <td class="small">${(x.flags || []).map((f) => esc((AP.flagById(f) || {}).name || f)).join(', ') || '<span class="muted">-</span>'}</td>
          <td><input type="number" step="any" data-sg-p="${x.id}" data-k="excl" value="${esc(x.excl ?? '')}" class="n" placeholder="0"></td>
          <td class="small">${x.ring ? '<b class="badge ok">있음</b>' : '<span class="muted">없음</span>'}</td>
          <td><button class="x" data-sg="del" data-id="${x.id}" title="필지 삭제">×</button></td></tr>`).join('')}
      </tbody><tfoot><tr><th colspan="4">합계 ${L.filter(inc).length}필지</th><th class="num">${fmt(cadSum)}</th><th colspan="2">${(s.zones || []).map((z) => `${esc((AP.zoneByCode(z.zone) || {}).name || z.zone)} ${fmt(z.area)}㎡`).join(' · ')}</th><th class="num">${fmt(exSum)}</th><th colspan="2"></th></tr></tfoot></table>` : '<p class="muted small">필지가 없습니다. 주소를 검색해 대지를 고르면 첫 필지가 들어갑니다.</p>'}
      ${multiZone ? `<p class="small sg-note">용도지역이 둘 이상입니다 — 건폐율·용적률은 면적 비율 가중평균으로 산정하고(국토계획법 제84조), 그 밖의 건축 제한은 가장 넓은 용도지역(${esc(AP.zoneByCode(s.zones[0].zone).name)}) 기준입니다. ${Math.min(...s.zones.map((z) => z.area)) > 330 ? '가장 작은 부분이 330㎡를 넘어 각 부분에 해당 용도지역 규정이 따로 적용됩니다(건축물 배치 확인).' : ''}</p>` : ''}
      ${L.length ? `<div class="sg-two">
        <div class="sg-fig">${preview(p, B) || '<p class="muted small" style="padding:20px">필지 경계가 없습니다. 브이월드 인증키가 있으면 [필지 경계 불러오기]로 지적 경계를 받아 대지경계선을 그립니다.</p>'}</div>
        <div>
          <table class="tbl"><tbody>
            <tr><th>지적 면적 합계</th><td class="num">${fmt(cadSum)} ㎡${B.cadArea ? ` <span class="muted small">(경계 도형 ${fmt(B.cadArea)}㎡)</span>` : ''}</td></tr>
            <tr><th>제척 면적</th><td class="num">${fmt(B.src === 'plan' ? Math.max(0, cadSum - B.area) : exSum)} ㎡ ${B.src === 'plan' ? '<span class="muted small">(지적 합계 − 계획 대지)</span>' : ''}</td></tr>
            <tr><th>대지면적(적용)</th><td class="num"><b>${fmt(num(s.siteArea))} ㎡</b> <span class="muted small">${B.src === 'plan' ? '계획 대지경계 기준' : '지적 − 제척'}</span></td></tr>
            <tr><th>계획 기준 경계</th><td>${B.src === 'plan' ? '<b class="badge ok">계획 대지경계(평면도)</b>' : B.src === 'cadastre' ? '<b class="badge chk">지적 합친 경계</b>' : '<span class="muted">없음(대지면적으로 가상 대지)</span>'}${B.cadParts > 1 ? ' <span class="sg-warn small">필지가 서로 떨어져 있습니다 — 가장 큰 덩어리를 씁니다</span>' : ''}${B.missing ? ` <span class="muted small">경계 없는 필지 ${B.missing}개</span>` : ''}</td></tr>
          </tbody></table>
          <h4>계획 대지경계 (배치도 · 평면도 DXF)</h4>
          <p class="small muted">분할·제척으로 대지가 지적과 달라지면 계획 대지경계를 넣으세요. 넣기 전까지는 지적 필지대로, 넣은 뒤에는 이 경계로 3D 매스·일영·대지 분석·주차 계획을 합니다.</p>
          <label class="btn">DXF·DWG 불러오기<input type="file" accept=".dxf,.dwg" data-sg-file hidden></label>
          ${pb && pb.raw ? `<div class="sg-plan">
            <div class="row gap wrap"><b>${esc(pb.name)}</b>
              <label class="chk"><input type="checkbox" data-sg-b="on" ${pb.on !== false ? 'checked' : ''}> 계획 기준으로 사용</label>
              <button class="x" data-sg="plan-del" title="계획 대지경계 삭제">×</button></div>
            <div class="grid4">
              <label class="fld"><span>경계선</span><select data-sg-b="ci">${pb.cands.map((c, i) => `<option value="${i}" ${+pb.ci === i ? 'selected' : ''}>${esc(c.l)} · ${fmt(c.a * (pb.scale || 1) ** 2, 0)}㎡</option>`).join('')}</select></label>
              <label class="fld"><span>배치</span><select data-sg-b="mode"><option value="tm" ${pb.mode === 'tm' ? 'selected' : ''}>도면 좌표 그대로(TM)</option><option value="fit" ${pb.mode === 'fit' ? 'selected' : ''}>지적에 맞춤</option></select></label>
              <label class="fld"><span>단위</span><select data-sg-b="scale">${[[1, 'm'], [0.01, 'cm'], [0.001, 'mm']].map(([v, n]) => `<option value="${v}" ${+pb.scale === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
              ${pb.mode === 'tm' ? `<label class="fld"><span>좌표계</span><select data-sg-b="crs">${['5186', '5185', '5187', '5188'].map((c) => `<option ${pb.crs === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : `<label class="fld"><span>회전</span><input type="number" step="0.1" data-sg-b="rot" value="${esc(pb.rot)}"><em>°</em></label>`}
              <label class="fld"><span>동쪽 이동</span><input type="number" step="0.1" data-sg-b="dx" value="${esc(pb.dx || 0)}"><em>m</em></label>
              <label class="fld"><span>북쪽 이동</span><input type="number" step="0.1" data-sg-b="dy" value="${esc(pb.dy || 0)}"><em>m</em></label>
            </div>
            <p class="small">계획 대지 ${fmt(B.planM ? Math.abs(F.area(B.planM)) : 0)}㎡${pb.mode === 'fit' && pb.fit != null ? ` · 지적과 겹침 ${fmt(pb.fit, 1)}%` : ''} <button class="small" data-sg="refit">다시 자동 맞춤</button></p>
          </div>` : ''}
        </div>
      </div>` : ''}
    </section>`;
  }

  /* ── 이벤트 ─────────────────────────────────── */
  const cur = () => ctx.current();
  function commit(p, msg) { sync(p); ctx.save(p); if (msg) ctx.toast(msg); ctx.render(); }

  async function fetchGeom(p) {
    const L = list(p).filter((x) => !x.ring && x.pnu);
    if (!L.length) return;
    ctx.toast('필지 경계를 불러오는 중…');
    let ok = 0;
    for (const x of L) { try { const r = await AP.Api.parcelGeom(x.pnu, ctx.caps()); if (r) { x.ring = r; ok++; } } catch (e) { /* 다음 */ } }
    commit(p, ok ? `필지 경계 ${ok}개를 불러왔습니다.` : '필지 경계를 받지 못했습니다(인증키·네트워크 확인).');
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sg]');
    if (!b || !ctx) return;
    const p = cur(), act = b.dataset.sg;
    if (act === 'del') { p.site.parcels = list(p).filter((x) => x.id !== b.dataset.id); return commit(p); }
    if (act === 'add-manual') { list(p).push({ id: uid(), jibun: '', area: '', zone: p.site.zone || '', flags: [], landUse: [], include: true, excl: '', ring: null }); return commit(p); }
    if (act === 'geom') return fetchGeom(p);
    if (act === 'plan-del') { delete p.site.planB; return commit(p, '계획 대지경계를 지웠습니다. 지적 경계로 계획합니다.'); }
    if (act === 'refit') { place(p, +p.site.planB.ci || 0, p.site.planB.mode); return commit(p); }
  });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (!ctx) return;
    if (t.dataset.sgP) {
      const p = cur(), x = list(p).find((q) => q.id === t.dataset.sgP);
      if (!x) return;
      const k = t.dataset.k;
      x[k] = t.type === 'checkbox' ? t.checked : k === 'area' || k === 'excl' ? (t.value === '' ? '' : +t.value) : t.value;
      return commit(p);
    }
    if (t.dataset.sgB) {
      const p = cur(), b = p.site.planB, k = t.dataset.sgB;
      if (!b) return;
      if (k === 'on') b.on = t.checked;
      else if (k === 'ci') place(p, +t.value, b.mode);
      else if (k === 'mode') place(p, +b.ci || 0, t.value);
      else if (k === 'crs') b.crs = t.value;
      else b[k] = +t.value || 0;
      return commit(p);
    }
    if (t.matches('[data-sg-file]') && t.files[0]) {
      const p = cur(), f = t.files[0];
      try {
        if (/\.dwg$/i.test(f.name)) ctx.toast('DWG를 DXF로 변환하는 중…');
        const d = readDXF(await AP.DXF.readFile(f.name, await f.arrayBuffer()), f.name);
        p.site.planB = { name: f.name, cands: d.cands, on: true };
        place(p, 0);
        commit(p, p.site.planB.mode === 'tm' ? '도면 좌표(TM)로 계획 대지경계를 놓았습니다.' : `지적 경계에 맞춰 놓았습니다${p.site.planB.fit != null ? `(겹침 ${p.site.planB.fit}%)` : ''}. 회전·이동으로 고칠 수 있습니다.`);
      } catch (err) { ctx.toast(err.message); }
      t.value = '';
    }
  });

  function bind(c) { ctx = c; }

  return { list, active, union, boundary, project, localRing, sync, label, card, bind, readDXF, place, planM, cadastreM };
})();
