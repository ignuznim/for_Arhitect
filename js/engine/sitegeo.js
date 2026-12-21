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
        const parsed = AP.parseLandUse(s.landUseRaw || []);
        s.parcels.push({ id: uid(), address: s.address, jibun: s.jibun, pnu: s.pnu, lon: s.lon, lat: s.lat, area: num(s.siteArea), landCategory: s.landCategory,
          landUse: s.landUseRaw || [], zone: s.zone || parsed.zone, flags: parsed.flags, ring: null, include: true, excl: '' });
        s.flagsAuto = parsed.flags;
      }
    }
    return s.parcels;
  }
  const active = (p) => list(p).filter(inc);
  /* 필지 안 용도지역 부분 — 둘 이상이고 면적이 모두 있을 때만 */
  const partsOf = (x) => { const zp = (x.zoneParts || []).filter((z) => z.zone && +z.area > 0).map((z) => ({ zone: z.zone, area: +z.area })); return zp.length > 1 ? zp : null; };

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

  /* 계획 대지경계(5186 미터) — 도면 원래 좌표 한 점 → 5186 */
  function xform(b) {
    const s = +b.scale || 1;
    if (b.mode === 'tm') {
      // 도면 좌표 그대로 + (지적도에 맞춘) 보정: 도면 중심 기준 회전 rot, 이동 dx·dy(5186 m)
      const crs = b.crs || '5186', base = ([x, y]) => fwd(inv([x * s, y * s], crs));
      const c5 = base(b.c || F.centroid(b.raw)), a = (+b.rot || 0) * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), dx = +b.dx || 0, dy = +b.dy || 0;
      return (q) => { const v = base(q), u = v[0] - c5[0], w = v[1] - c5[1]; return [c5[0] + u * co - w * si + dx, c5[1] + u * si + w * co + dy]; };
    }
    const [cx, cy] = b.c || F.centroid(b.raw), a = (+b.rot || 0) * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
    const an = b.anchor || [0, 0];
    return ([x, y]) => { const u = (x - cx) * s, v = (y - cy) * s; return [an[0] + u * co - v * si + (+b.dx || 0), an[1] + u * si + v * co + (+b.dy || 0)]; };
  }
  function planM(p) {
    const b = p.site.planB;
    if (!b || !b.raw || b.raw.length < 3) return null;
    return b.raw.map(xform(b));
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
    for (const x of all) if (!x.zones && (x.landUse || []).length) x.zones = AP.parseLandUse(x.landUse).zones;
    for (const x of P) {
      const a = num(x.area) ?? (x.ring ? Math.abs(F.area(x.ring.map((q) => fwd(q)))) : 0);
      const e = Math.min(a, num(x.excl) || 0);
      cad += a; excl += e;
      // 한 필지 안 용도지역별 면적(도형 산정 또는 입력) — 제척 면적은 비율대로 뺌
      const zp = partsOf(x);
      if (zp) { const t = zp.reduce((q, z) => q + z.area, 0); for (const z of zp) zA[z.zone] = (zA[z.zone] || 0) + (a - e) * z.area / t; }
      else { const z = x.zone || s.zone || ''; zA[z] = (zA[z] || 0) + (a - e); }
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
    let north = null;
    try { const nn = AP.DXF.north(dx); if (nn) north = { deg: Math.round(nn.ang * 180 / Math.PI * 100) / 100, how: nn.how }; } catch (e) { north = null; }
    return { name, cands, north };
  }
  /* 지적 경계 안쪽 고정 표본점 → 겹침(IoU) 계산기 */
  function overlap(cad, n = 120) {
    const [x0, y0, x1, y1] = AP.Plan.bbox(cad), dx = (x1 - x0) / n, dy = (y1 - y0) / n, pts = [];
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const q = [x0 + (a + 0.5) * dx, y0 + (b + 0.5) * dy]; if (F.inside(q, cad)) pts.push(q); }
    const cell = dx * dy, ca = Math.abs(F.area(cad));
    return (pl) => {
      if (!pl) return 0;
      const [px0, py0, px1, py1] = AP.Plan.bbox(pl);
      let k = 0;
      for (const q of pts) if (q[0] >= px0 && q[0] <= px1 && q[1] >= py0 && q[1] <= py1 && F.inside(q, pl)) k++;
      const I = k * cell, U = ca + Math.abs(F.area(pl)) - I;
      return U > 0 ? Math.min(1, I / U) : 0;
    };
  }
  const iou = (A, B) => overlap(B, 60)(A);
  const edgeAngs = (r, k = 4) => r.map((q, i) => { const n = r[(i + 1) % r.length]; return [Math.atan2(n[1] - q[1], n[0] - q[0]), F.dist(q, n)]; }).sort((a, b) => b[1] - a[1]).slice(0, k).map((x) => x[0]);
  const n180 = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
  const r2 = (v) => Math.round(v * 100) / 100;

  /* 넣은 경계를 지적 경계에 맞추기
   * 좌표가 TM이면 그대로. 아니면 단위 추정 → 회전(방위표가 있으면 방위표, 없으면 변 방향 후보) → 이동·회전 미세 조정 */
  function place(p, ci, force) {
    const b = p.site.planB, raw = b.cands[ci || 0].r;
    b.ci = ci || 0; b.raw = raw; b.dx = 0; b.dy = 0; b.rot = 0; b.c = F.centroid(raw); b.pairs = []; b.how = ''; b.ambig = false; b.err = null; b.dev = null; b.corr = null;
    const [x0, y0, x1, y1] = AP.Plan.bbox(raw);
    const tmM = x0 > 50000 && x1 < 1500000 && y0 > 50000 && y1 < 2500000 && x1 - x0 < 5000;
    const tmMM = x0 > 5e7 && x1 < 1.5e9 && y0 > 5e7 && y1 < 2.5e9;
    if (force !== 'fit' && (tmM || tmMM || force === 'tm')) {
      b.mode = 'tm'; b.scale = tmMM ? 0.001 : 1; b.crs = AP.Proj.guess(x0 * b.scale, y0 * b.scale); b.how = '도면 좌표(TM)'; b.corr = null;
      const cad = cadastreM(p).parts[0];
      if (cad && b.snap !== false) {
        // 측량 좌표 도면과 연속지적도는 몇 m 어긋날 수 있음 → 모양이 맞으면 지적도에 맞춰 보정(50m·10° 안에서만)
        const r = icp(p, { maxMove: 50, maxRot: 10 });
        if (r && r.ok && (r.move > 0.01 || Math.abs(r.rot) > 0.01)) { b.corr = { m: Math.round(r.move * 100) / 100, deg: Math.round(r.rot * 100) / 100 }; b.how = '도면 좌표(TM) + 지적도에 맞춰 보정'; }
      }
      b.fit = cad ? Math.round(iou(planM(p), cad) * 1000) / 10 : null;
      return;
    }
    b.mode = 'fit';
    const cad = cadastreM(p).parts[0];
    const A = Math.abs(F.area(raw));
    const nr = b.north && b.useNorth !== false ? n180(90 - b.north.deg) : null;
    if (cad) {
      const ca = Math.abs(F.area(cad));
      if (!b.scaleSet) b.scale = [1, 0.01, 0.001].reduce((best, s) => (Math.abs(Math.log(A * s * s / ca)) < Math.abs(Math.log(A * best * best / ca)) ? s : best), 1);
      b.anchor = F.centroid(cad);
      const coarse = overlap(cad, 50), fine = overlap(cad, 120);
      const ev = (f, rot, dx, dy) => { b.rot = rot; b.dx = dx; b.dy = dy; return f(planM(p)); };
      let cands = [];
      if (nr != null) cands = [nr];
      else for (const ap of edgeAngs(raw)) for (const ac of edgeAngs(cad)) for (let k = 0; k < 4; k++) cands.push(n180((ac - ap) * 180 / Math.PI + k * 90));
      const scored = [];
      for (const rot of cands) if (!scored.some((x) => Math.abs(n180(x.rot - rot)) < 0.5)) scored.push({ rot, v: ev(coarse, rot, 0, 0) });
      scored.sort((a, b) => b.v - a.v);
      let best = { v: -1 };
      const tried = [];
      for (const c of scored.slice(0, 4)) {
        let { rot } = c, dx = 0, dy = 0, v = ev(fine, rot, 0, 0), st = Math.sqrt(ca) / 6, rs = nr != null ? 0.5 : 2;
        while (st > 0.03) {
          let moved = false;
          for (const [ax, ay, ar] of [[st, 0, 0], [-st, 0, 0], [0, st, 0], [0, -st, 0], [0, 0, rs], [0, 0, -rs]]) {
            const nrot = rot + ar;
            if (nr != null && Math.abs(n180(nrot - nr)) > 3) continue;
            const w = ev(fine, nrot, dx + ax, dy + ay);
            if (w > v + 1e-6) { v = w; rot = nrot; dx += ax; dy += ay; moved = true; }
          }
          if (!moved) { st /= 2; rs /= 2; }
        }
        tried.push({ v, rot });
        if (v > best.v) best = { v, rot, dx, dy };
      }
      // 대칭 모양(직사각형 등)은 180° 뒤집어도 비슷하게 겹침 — 방위표 없으면 알림
      b.ambig = nr == null && tried.some((x) => Math.abs(n180(x.rot - best.rot)) > 20 && x.v > best.v - 0.03);
      b.rot = n180(best.rot); b.dx = best.dx; b.dy = best.dy;
      icp(p, nr != null ? { maxRot: 3 } : {});
      b.fit = Math.round(fine(planM(p)) * 1000) / 10;
      b.how = nr != null ? `방위표(${b.north.how}) + 위치 맞춤` : '경계 모양으로 자동 맞춤';
    } else {
      const span = Math.max(x1 - x0, y1 - y0);
      if (!b.scaleSet) b.scale = span > 2000 ? 0.001 : span > 300 ? 0.01 : 1;
      const ll = p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null;
      b.anchor = ll ? fwd(ll) : [0, 0];
      if (nr != null) { b.rot = r2(nr); b.how = `방위표(${b.north.how})`; }
      b.fit = null;
    }
  }

  /* 경계 정밀 맞춤(ICP): 도면 경계를 촘촘히 나눈 점 → 지적 경계의 가장 가까운 점, 강체 변환 반복
   * 같은 모양이면 cm 단위로 맞음. 일부 제척으로 다른 변은 가까운 70%만 써서 영향을 줄임 */
  function icp(p, opt = {}) {
    const b = p.site.planB, cad = cadastreM(p).parts[0];
    if (!b || !b.raw || !cad) return null;
    const segs = cad.map((q, i) => [q, cad[(i + 1) % cad.length]]);
    const nearest = (q) => {
      let bd = Infinity, bp = null;
      for (const [a, c] of segs) {
        const vx = c[0] - a[0], vy = c[1] - a[1], L = vx * vx + vy * vy;
        let t = L ? ((q[0] - a[0]) * vx + (q[1] - a[1]) * vy) / L : 0; t = Math.max(0, Math.min(1, t));
        const x = a[0] + vx * t, y = a[1] + vy * t, d = (q[0] - x) ** 2 + (q[1] - y) ** 2;
        if (d < bd) { bd = d; bp = [x, y]; }
      }
      return [bp, Math.sqrt(bd)];
    };
    const dens = (r) => {
      let L = 0; r.forEach((q, i) => { L += F.dist(q, r[(i + 1) % r.length]); });
      const st = L / 400, out = [];
      r.forEach((q, i) => { const n = r[(i + 1) % r.length], k = Math.max(1, Math.ceil(F.dist(q, n) / st)); for (let j = 0; j < k; j++) out.push([q[0] + (n[0] - q[0]) * j / k, q[1] + (n[1] - q[1]) * j / k]); });
      return out;
    };
    const keep = opt.keep || 0.7;
    const score = () => { const d = dens(planM(p)).map((q) => nearest(q)[1]).sort((x, y) => x - y); const k = Math.max(3, Math.floor(d.length * keep)); return d.slice(0, k).reduce((a, x) => a + x, 0) / k; };
    const tmC = () => { const s0 = +b.scale || 1, cr = b.crs || '5186', c = b.c || F.centroid(b.raw); return fwd(inv([c[0] * s0, c[1] * s0], cr)); };
    const save = { rot: b.rot, dx: b.dx, dy: b.dy, anchor: b.anchor };
    const o = b.mode === 'tm' ? tmC() : b.anchor || [0, 0];
    const ov = overlap(cad, 120), c0 = F.centroid(planM(p)), before = score(), iou0 = ov(planM(p));
    for (let it = 0; it < 200; it++) {
      const P = dens(planM(p)), M = P.map((q) => nearest(q));
      const idx = M.map((m, i) => [m[1], i]).sort((x, y) => x[0] - y[0]).slice(0, Math.max(3, Math.floor(P.length * keep))).map((x) => x[1]);
      const A = idx.map((i) => P[i]), B = idx.map((i) => M[i][0]);
      const ma = [0, 1].map((k) => A.reduce((s0, q) => s0 + q[k], 0) / A.length), mb = [0, 1].map((k) => B.reduce((s0, q) => s0 + q[k], 0) / B.length);
      let sxx = 0, sxy = 0;
      A.forEach((q, i) => { const ux = q[0] - ma[0], uy = q[1] - ma[1], vx = B[i][0] - mb[0], vy = B[i][1] - mb[1]; sxx += ux * vx + uy * vy; sxy += ux * vy - uy * vx; });
      const th = Math.atan2(sxy, sxx), co = Math.cos(th), si = Math.sin(th);
      const t = [mb[0] - (ma[0] * co - ma[1] * si), mb[1] - (ma[0] * si + ma[1] * co)];
      // M' = R(th)M + t 를 매개변수에 합침(회전 중심 o 고정)
      const od = [o[0] + (+b.dx || 0), o[1] + (+b.dy || 0)];
      b.rot = (+b.rot || 0) + th * 180 / Math.PI;
      b.dx = od[0] * co - od[1] * si + t[0] - o[0];
      b.dy = od[0] * si + od[1] * co + t[1] - o[1];
      if (Math.abs(th) < 1e-7 && Math.hypot(t[0], t[1]) < 1e-4) break;
    }
    // 마무리: 꼭짓점끼리 가까우면(같은 모양) 꼭짓점 짝으로 한 번 더 정확히
    {
      const PM = planM(p), pairs = [];
      for (const q of PM) { let bd = Infinity, bq = null; for (const r of cad) { const d = F.dist(q, r); if (d < bd) { bd = d; bq = r; } } if (bd < 1) pairs.push([q, bq]); }
      if (pairs.length >= 3) {
        const sv = { rot: b.rot, dx: b.dx, dy: b.dy }, sc = score();
        const ma = [0, 1].map((k) => pairs.reduce((a, x) => a + x[0][k], 0) / pairs.length), mb = [0, 1].map((k) => pairs.reduce((a, x) => a + x[1][k], 0) / pairs.length);
        let sxx = 0, sxy = 0;
        for (const [q, r] of pairs) { const ux = q[0] - ma[0], uy = q[1] - ma[1], vx = r[0] - mb[0], vy = r[1] - mb[1]; sxx += ux * vx + uy * vy; sxy += ux * vy - uy * vx; }
        const th = Math.atan2(sxy, sxx), co = Math.cos(th), si = Math.sin(th), t = [mb[0] - (ma[0] * co - ma[1] * si), mb[1] - (ma[0] * si + ma[1] * co)];
        const od = [o[0] + (+b.dx || 0), o[1] + (+b.dy || 0)];
        b.rot = (+b.rot || 0) + th * 180 / Math.PI; b.dx = od[0] * co - od[1] * si + t[0] - o[0]; b.dy = od[0] * si + od[1] * co + t[1] - o[1];
        if (score() > sc) Object.assign(b, sv);
      }
    }
    const after = score(), c1 = F.centroid(planM(p));
    const res = { before, after, move: F.dist(c0, c1), rot: n180((+b.rot || 0) - (+save.rot || 0)) };
    // 겹침이 줄면(모양이 다른 경우) 받아들이지 않음
    const bad = !(after < before - 1e-6) || ov(planM(p)) < iou0 - 0.002 || (opt.maxMove != null && res.move > opt.maxMove) || (opt.maxRot != null && Math.abs(res.rot) > opt.maxRot);
    if (bad) { Object.assign(b, save); res.ok = false; res.after = before; } else res.ok = true;
    b.rot = Math.round(n180(+b.rot || 0) * 10000) / 10000; b.dx = Math.round((+b.dx || 0) * 1000) / 1000; b.dy = Math.round((+b.dy || 0) * 1000) / 1000;
    b.dev = Math.round(res.after * 1000) / 1000;
    return res;
  }

  /* 기준점 쌍(도면 원래 좌표 r ↔ 5186 m)으로 위치 맞추기: 1쌍 이동, 2쌍 이상 회전+이동(최소제곱) */
  function solvePairs(p) {
    const b = p.site.planB, P = b.pairs || [];
    if (!P.length) return;
    if (b.mode === 'tm') { b.mode = 'fit'; b.c = F.centroid(b.raw); b.rot = 0; b.dx = 0; b.dy = 0; }
    let s = +b.scale || 1;
    const c = b.c || F.centroid(b.raw);
    const U = () => P.map((q) => [(q.r[0] - c[0]) * s, (q.r[1] - c[1]) * s]);
    let u = U(), rot = (+b.rot || 0) * Math.PI / 180;
    const M = P.map((q) => q.m);
    if (P.length >= 2) {
      const mean = (A) => [0, 1].map((k) => A.reduce((acc, q) => acc + q[k], 0) / A.length);
      const spread = (A, m) => A.reduce((acc, q) => acc + (q[0] - m[0]) ** 2 + (q[1] - m[1]) ** 2, 0);
      const mm = mean(M);
      let mu = mean(u);
      const su = spread(u, mu), ratio = su > 0 ? Math.sqrt(spread(M, mm) / su) : 1;
      // 단위가 10배 단위로 틀렸으면 바로잡음
      for (const k of [10, 100, 1000, 0.1, 0.01, 0.001]) if (Math.abs(Math.log(ratio / k)) < 0.15) { s *= k; b.scale = s; b.scaleSet = true; u = U(); mu = mean(u); break; }
      let sxx = 0, sxy = 0;
      u.forEach((q, i) => { const ux = q[0] - mu[0], uy = q[1] - mu[1], mx = M[i][0] - mm[0], my = M[i][1] - mm[1]; sxx += ux * mx + uy * my; sxy += ux * my - uy * mx; });
      rot = Math.atan2(sxy, sxx);
    }
    const co = Math.cos(rot), si = Math.sin(rot);
    const t = [0, 1].map((k) => P.reduce((a, q, i) => a + M[i][k] - (k ? u[i][0] * si + u[i][1] * co : u[i][0] * co - u[i][1] * si), 0) / P.length);
    b.rot = r2(n180(rot * 180 / Math.PI)); b.anchor = t; b.dx = 0; b.dy = 0; b.c = c;
    const f = xform(b);
    b.err = P.length >= 2 ? Math.sqrt(P.reduce((a, q) => a + F.dist(f(q.r), q.m) ** 2, 0) / P.length) : null;
    const cad = cadastreM(p).parts[0];
    b.fit = cad ? Math.round(iou(planM(p), cad) * 1000) / 10 : null;
    b.how = `기준점 ${P.length}쌍`;
  }
  const PICK = { on: false, a: null };

  /* ── 화면(01 01 대지 정보 안의 카드) ─────────────── */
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
    const pb = p.site.planB;
    if (pb && pb.raw && B.planM) {
      // 기준점 쌍: 지적 쪽 점(빨강)과 도면 쪽 점(파랑)을 선으로 잇고 번호
      const f = xform(pb);
      (pb.pairs || []).forEach((q, i) => {
        const a = f(q.r), m = q.m;
        s += `<line x1="${a[0]}" y1="${-a[1]}" x2="${m[0]}" y2="${-m[1]}" stroke="#e67e22" stroke-width="${1.5 * u}"/><circle cx="${m[0]}" cy="${-m[1]}" r="${5 * u}" fill="#e67e22"/><text x="${m[0] + 7 * u}" y="${-m[1] - 7 * u}" font-size="${12 * u}" font-weight="700" fill="#e67e22">${i + 1}</text>`;
      });
      if (PICK.on) {
        // 지금 고를 쪽을 위에 그리고, 다른 쪽은 누를 수 없게(겹친 꼭짓점 대비)
        let cs = '', ps = '';
        const seen = new Set();
        for (const r of [...B.parcelsM, ...(B.cad ? [B.cad] : [])]) for (const q of r) {
          const k = q[0].toFixed(2) + ',' + q[1].toFixed(2);
          if (seen.has(k)) continue; seen.add(k);
          cs += `<circle class="sg-v c ${PICK.a == null ? 'dim' : ''}" data-sg-v="c" data-x="${q[0]}" data-y="${q[1]}" cx="${q[0]}" cy="${-q[1]}" r="${6 * u}" stroke-width="${1.5 * u}"/>`;
        }
        B.planM.forEach((q, i) => { ps += `<circle class="sg-v p ${PICK.a === i ? 'on' : PICK.a != null ? 'dim' : ''}" data-sg-v="p" data-i="${i}" cx="${q[0]}" cy="${-q[1]}" r="${7 * u}" stroke-width="${1.5 * u}"/>`; });
        s += PICK.a == null ? cs + ps : ps + cs;
      }
    }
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
        <button data-sg="add-manual">＋ 필지 직접 추가</button>
        ${L.length ? `<button data-sg="del-all" class="ghost" title="대지 구성의 필지를 모두 지웁니다">모두 삭제${L.length > 1 ? ` (${L.length})` : ''}</button>` : ''}</div>
      <p class="small muted">위에서 지금 대지와 맞닿은(250m 안) 필지를 검색해 고르면 여기에 추가되고, 멀리 떨어진 주소를 고르면 새 대지로 바뀝니다. 여러 필지를 합쳐 하나의 대지로 검토·계획하고, 지적 경계를 합쳐 대지경계선을 그립니다. 일부 제척 면적은 필지별로 입력하세요.</p>
      ${L.length ? `<div class="tbl-scroll"><table class="tbl sg-tbl"><thead><tr><th>포함</th><th>#</th><th>지번 · 도로명</th><th>지목</th><th class="num">면적(㎡)</th><th>용도지역</th><th>지역·지구</th><th class="num">제척(㎡)</th><th>경계</th><th></th></tr></thead><tbody>
        ${L.map((x, i) => `<tr class="${inc(x) ? '' : 'off'}">
          <td><input type="checkbox" data-sg-p="${x.id}" data-k="include" ${inc(x) ? 'checked' : ''}></td><td>${i + 1}</td>
          <td><input data-sg-p="${x.id}" data-k="jibun" value="${esc(x.jibun || '')}" placeholder="지번"><div class="small muted">${esc(x.address && x.address !== x.jibun ? x.address : '')}${x.pnu ? ` · PNU ${esc(x.pnu)} <a href="${esc(AP.eumLand ? AP.eumLand(x.pnu) : 'https://www.eum.go.kr')}" target="_blank" rel="noopener" title="이 필지를 토지이음에서 열기">토지이음 ↗</a>` : ''}</div></td>
          <td><input data-sg-p="${x.id}" data-k="landCategory" value="${esc(x.landCategory || '')}" class="sg-s"></td>
          <td><input type="number" step="any" data-sg-p="${x.id}" data-k="area" value="${esc(x.area ?? '')}" class="n"></td>
          <td>${zoneCell(x, zoneOpt)}</td>
          <td class="small">${(x.flags || []).map((f) => esc((AP.flagById(f) || {}).name || f)).join(', ') || '<span class="muted">-</span>'}</td>
          <td><input type="number" step="any" data-sg-p="${x.id}" data-k="excl" value="${esc(x.excl ?? '')}" class="n" placeholder="0"></td>
          <td class="small">${x.ring ? '<b class="badge ok">있음</b>' : '<span class="muted">없음</span>'}</td>
          <td><button class="x" data-sg="del" data-id="${x.id}" title="필지 삭제">×</button></td></tr>`).join('')}
      </tbody><tfoot><tr><th colspan="4">합계 ${L.filter(inc).length}필지</th><th class="num">${fmt(cadSum)}</th><th colspan="2">${(s.zones || []).map((z) => `${esc((AP.zoneByCode(z.zone) || {}).name || z.zone)} ${fmt(z.area)}㎡`).join(' · ')}</th><th class="num">${fmt(exSum)}</th><th colspan="2"></th></tr></tfoot></table></div>` : '<p class="muted small">필지가 없습니다. 주소를 검색해 대지를 고르면 첫 필지가 들어갑니다.</p>'}
      ${multiZone ? `<p class="small sg-note">용도지역이 둘 이상입니다 — 건폐율·용적률은 면적 비율 가중평균으로 산정하고(국토계획법 제84조), 그 밖의 건축 제한은 가장 넓은 용도지역(${esc(AP.zoneByCode(s.zones[0].zone).name)}) 기준입니다. ${Math.min(...s.zones.map((z) => z.area)) > 330 ? '가장 작은 부분이 330㎡를 넘어 각 부분에 해당 용도지역 규정이 따로 적용됩니다(건축물 배치 확인).' : ''}</p>` : ''}
      ${L.length ? `<div class="sg-two">
        <div class="sg-fig ${PICK.on ? 'pick' : ''}">${PICK.on ? `<div class="sg-pickbar">${PICK.a == null ? '① 도면(파란 선)의 꼭짓점을 누르세요' : '② 같은 위치의 지적(빨간 점) 꼭짓점을 누르세요'} · 1쌍은 이동, 2쌍 이상은 회전까지 맞춥니다</div>` : ''}${preview(p, B) || '<p class="muted small" style="padding:20px">필지 경계가 없습니다. 브이월드 인증키가 있으면 [필지 경계 불러오기]로 지적 경계를 받아 대지경계선을 그립니다.</p>'}</div>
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
              ${pb.mode === 'tm' ? `<label class="fld"><span>좌표계</span><select data-sg-b="crs">${['5186', '5185', '5187', '5188'].map((c) => `<option ${pb.crs === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}
              <label class="fld"><span>회전${pb.mode === 'tm' ? '(보정)' : ''}</span><input type="number" step="0.01" data-sg-b="rot" value="${esc(pb.rot || 0)}"><em>°</em></label>
              <label class="fld"><span>동쪽 이동</span><input type="number" step="0.1" data-sg-b="dx" value="${esc(pb.dx || 0)}"><em>m</em></label>
              <label class="fld"><span>북쪽 이동</span><input type="number" step="0.1" data-sg-b="dy" value="${esc(pb.dy || 0)}"><em>m</em></label>
            </div>
            <p class="small">계획 대지 ${fmt(B.planM ? Math.abs(F.area(B.planM)) : 0)}㎡${pb.fit != null ? ` · 지적과 겹침 ${fmt(pb.fit, 1)}%` : ''}${pb.how ? ` · <span class="muted">${esc(pb.how)}</span>` : ''}${pb.err != null && (pb.pairs || []).length > 1 ? ` · 기준점 오차 ${fmt(pb.err, 2)}m` : ''}</p>
            ${pb.dev != null ? `<p class="small">경계선 차이(가까운 70% 평균) <b>${fmt(pb.dev, 2)} m</b>${pb.dev > 0.5 ? ' <span class="sg-warn">— 모양이 다르거나 덜 맞았습니다. 기준점을 찍어 보세요.</span>' : ''}</p>` : ''}
            ${pb.mode === 'tm' ? `<p class="small"><label class="chk"><input type="checkbox" data-sg-b="snap" ${pb.snap !== false ? 'checked' : ''}> 지적도(브이월드 연속지적도)에 맞춰 보정</label> ${pb.corr ? `<span class="muted">— ${fmt(pb.corr.m, 2)}m 이동 · ${fmt(pb.corr.deg, 2)}° 회전 보정. 측량 도면과 연속지적도는 몇 m 어긋날 수 있어 주변 3D·지적과 맞추려고 옮겼습니다.</span>` : ''}</p>` : ''}
            ${pb.ambig && !(pb.pairs || []).length ? '<p class="small sg-warn">경계 모양이 대칭에 가까워 방향(예: 180° 뒤집힘)이 확실하지 않습니다. 방위표를 넣거나 기준점 두 쌍을 찍어 확인하세요.</p>' : ''}
            <p class="small">${pb.north ? `방위표 인식: ${esc(pb.north.how)} — 도면에서 북쪽이 ${fmt(n180(pb.north.deg - 90), 1)}° 돌아가 있음 <label class="chk"><input type="checkbox" data-sg-b="useNorth" ${pb.useNorth !== false ? 'checked' : ''}> 방위표로 회전</label>` : '<span class="muted">방위표를 찾지 못했습니다(블록 이름 NORTH·방위 또는 블록 안 \'N\' 문자). 아래 기준점으로 맞출 수 있습니다.</span>'}</p>
            <div class="row gap wrap">
              <button class="small ${PICK.on ? 'primary' : ''}" data-sg="pick">${PICK.on ? '기준점 찍기 끝' : '기준점 찍어 맞추기'}</button>
              ${(pb.pairs || []).length ? `<button class="small" data-sg="pick-undo">마지막 기준점 취소</button><button class="small" data-sg="pick-clear">기준점 모두 지우기</button>` : ''}
              <button class="small" data-sg="icp" title="지금 위치에서 경계선끼리 점 단위로 정밀하게 맞춥니다">경계 정밀 맞춤</button>
              <button class="small" data-sg="refit">다시 자동 맞춤</button>
            </div>
          </div>` : ''}
        </div>
      </div>` : ''}
    </section>`;
  }

  /* ── 이벤트 ─────────────────────────────────── */
  const cur = () => ctx.current();
  /* 필지를 모두 지울 때: 필지에서 가져온 값도 함께 지운다(이전 대지의 법규가 남지 않게) */
  function clearAll(p) {
    const s = p.site;
    s.parcels = [];
    Object.assign(s, { zone: '', zones: [], pnu: '', pnus: [], jibun: '', landCategory: '', landUseRaw: [], siteArea: '', cadArea: 0, exclArea: 0, lon: null, lat: null, lookupAt: '' });
    const auto = s.flagsAuto || [];
    s.flags = (s.flags || []).filter((f) => !auto.includes(f)); s.flagsAuto = [];
    if (AP._state) AP._state.msg = '';
  }
  function commit(p, msg) { sync(p); ctx.save(p); if (msg) ctx.toast(msg); ctx.render(); }

  /* 필지 용도지역 칸: 하나면 고르기, 둘 이상이면 지역별 면적 */
  function zoneCell(x, zoneOpt) {
    const zp = x.zoneParts || [];
    if (zp.length < 2) return `<select data-sg-p="${x.id}" data-k="zone">${zoneOpt(x.zone)}</select>
      ${(x.zones || []).length > 1 ? `<div class="small sg-warn">필지 안 용도지역 ${x.zones.length}개 <button class="link" data-sg="zsplit" data-id="${x.id}">지역별 면적 나누기</button></div>` : ''}`;
    const sum = zp.reduce((a, z) => a + (+z.area || 0), 0), A = num(x.area);
    const miss = zp.some((z) => z.area === '' || z.area == null);
    return `<div class="sg-zp">${zp.map((z, i) => `<div class="row gap"><select data-sg-zp="${x.id}:${i}:zone">${zoneOpt(z.zone)}</select><input type="number" step="any" class="n" data-sg-zp="${x.id}:${i}:area" value="${esc(z.area ?? '')}" placeholder="㎡"></div>`).join('')}
      <div class="small ${miss || (A && Math.abs(sum - A) > 0.5) ? 'sg-warn' : 'muted'}">${x.zoneSrc === 'vworld' ? `용도지역 도형으로 산정(${esc(x.zoneAt || '')})` : '직접 입력'}${A ? ` · 합계 ${fmt(sum)} / 필지 ${fmt(A)}㎡` : ''}${miss ? ' — 면적을 넣어 주세요' : ''}${x.zoneErr && x.zoneSrc !== 'vworld' ? ` · 자동 산정 실패: ${esc(x.zoneErr)}` : ''}
      <button class="link" data-sg="zsplit" data-id="${x.id}">도형으로 다시</button> <button class="link" data-sg="zone1" data-id="${x.id}">하나로</button></div></div>`;
  }
  async function zsplit(p, x) {
    if (!x.zones || x.zones.length < 2) x.zones = [...new Set([x.zone, ...(x.zoneParts || []).map((z) => z.zone)].filter(Boolean))];
    if (x.zones.length < 2) x.zones = [x.zone, ''].filter(Boolean);
    ctx.toast('용도지역 도형으로 필지 안 면적을 계산하는 중…');
    delete x.zoneErr;
    const r = await AP.ZoneGeo.apply(x);
    commit(p, r ? `용도지역별 면적: ${x.zoneParts.map((z) => `${(AP.zoneByCode(z.zone) || {}).name || z.zone} ${fmt(z.area)}㎡`).join(' + ')}` : `자동 산정 실패(${x.zoneErr || ''}) — 면적을 직접 넣어 주세요.`);
  }

  async function fetchGeom(p) {
    const L = list(p).filter((x) => !x.ring && x.pnu);
    if (!L.length) return;
    ctx.toast('필지 경계를 불러오는 중…');
    let ok = 0;
    for (const x of L) { try { const r = await AP.Api.parcelGeom(x.pnu, ctx.caps()); if (r) { x.ring = r; ok++; } } catch (e) { /* 다음 */ } }
    commit(p, ok ? `필지 경계 ${ok}개를 불러왔습니다.` : '필지 경계를 받지 못했습니다(인증키·네트워크 확인).');
  }

  document.addEventListener('click', (e) => {
    const v = ctx && PICK.on && e.target.closest && e.target.closest('[data-sg-v]');
    if (v) {
      const p = cur(), pb = p.site.planB;
      if (!pb) return;
      if (v.dataset.sgV === 'p') { PICK.a = PICK.a === +v.dataset.i ? null : +v.dataset.i; return ctx.render(); }
      if (PICK.a == null) return ctx.toast('먼저 도면(파란 선) 쪽 꼭짓점을 누르세요.');
      pb.pairs = pb.pairs || [];
      pb.pairs.push({ r: pb.raw[PICK.a], m: [+v.dataset.x, +v.dataset.y] });
      PICK.a = null;
      solvePairs(p);
      return commit(p, pb.pairs.length === 1 ? '기준점 1쌍 — 위치를 옮겼습니다. 한 쌍 더 찍으면 회전도 맞춥니다.' : `기준점 ${pb.pairs.length}쌍으로 회전·위치를 맞췄습니다.`);
    }
    const b = e.target.closest('[data-sg]');
    if (!b || !ctx) return;
    const p = cur(), act = b.dataset.sg;
    if (act === 'del') { p.site.parcels = list(p).filter((x) => x.id !== b.dataset.id); if (!p.site.parcels.length) clearAll(p); return commit(p); }
    if (act === 'del-all') {
      if (!confirm(`대지 구성의 필지 ${list(p).length}개를 모두 지울까요? 필지에서 가져온 용도지역·지역지구·대지면적·위치도 함께 지웁니다.`)) return;
      clearAll(p); return commit(p, '필지를 모두 지웠습니다. 위에서 주소를 다시 검색하세요.');
    }
    if (act === 'add-manual') { list(p).push({ id: uid(), jibun: '', area: '', zone: p.site.zone || '', flags: [], landUse: [], include: true, excl: '', ring: null }); return commit(p); }
    if (act === 'geom') return fetchGeom(p);
    if (act === 'zsplit') { const x = list(p).find((q) => q.id === b.dataset.id); if (x) zsplit(p, x); return; }
    if (act === 'zone1') { const x = list(p).find((q) => q.id === b.dataset.id); if (x) { x.zone = (x.zoneParts || [])[0] ? x.zoneParts[0].zone : x.zone; delete x.zoneParts; delete x.zoneRings; x.zoneSrc = 'one'; } return commit(p, '필지를 용도지역 하나로 봅니다.'); }
    if (act === 'plan-del') { delete p.site.planB; return commit(p, '계획 대지경계를 지웠습니다. 지적 경계로 계획합니다.'); }
    if (act === 'refit') { PICK.on = false; PICK.a = null; place(p, +p.site.planB.ci || 0, p.site.planB.mode); return commit(p); }
    if (act === 'icp') { const r = icp(p); return commit(p, r && r.ok ? `정밀 맞춤 — ${fmt(r.move, 2)}m 이동, ${fmt(r.rot, 2)}° 회전 · 경계선 차이 ${fmt(r.after, 2)}m` : '더 맞출 곳이 없습니다(이미 가장 가깝거나 지적 경계 없음).'); }
    if (act === 'pick') { PICK.on = !PICK.on; PICK.a = null; return ctx.render(); }
    if (act === 'pick-undo' || act === 'pick-clear') {
      const pb = p.site.planB;
      if (act === 'pick-undo') pb.pairs.pop(); else pb.pairs = [];
      if (pb.pairs.length) solvePairs(p); else place(p, +pb.ci || 0, pb.mode);
      return commit(p);
    }
  });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (!ctx) return;
    if (t.dataset.sgZp) {
      const [id, i, k] = t.dataset.sgZp.split(':'), p = cur(), x = list(p).find((q) => q.id === id);
      if (!x || !x.zoneParts || !x.zoneParts[+i]) return;
      x.zoneParts[+i][k] = k === 'area' ? (t.value === '' ? '' : +t.value) : t.value;
      x.zoneParts[+i].auto = false; x.zoneSrc = 'manual';
      if (k === 'area' && x.zoneParts.length === 2 && num(x.area)) { const o = x.zoneParts[1 - +i]; if (o.auto !== false || o.area === '' || o.area == null) o.area = Math.round((num(x.area) - (+t.value || 0)) * 100) / 100; }
      if (k === 'zone') delete x.zoneRings; // 도형과 지역이 달라짐
      x.zone = x.zoneParts.slice().sort((a, b) => (+b.area || 0) - (+a.area || 0))[0].zone;
      return commit(p);
    }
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
      else if (k === 'snap') { b.snap = t.checked; place(p, +b.ci || 0, 'tm'); }
      else if (k === 'useNorth') { b.useNorth = t.checked; place(p, +b.ci || 0, 'fit'); }
      else if (k === 'scale') { b.scale = +t.value; b.scaleSet = true; if ((b.pairs || []).length) solvePairs(p); else if (b.mode === 'fit') place(p, +b.ci || 0, 'fit'); }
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
        p.site.planB = { name: f.name, cands: d.cands, north: d.north, on: true };
        PICK.on = false; PICK.a = null;
        place(p, 0);
        const pb = p.site.planB;
        commit(p, pb.mode === 'tm' ? '도면 좌표(TM)로 계획 대지경계를 놓았습니다.' : `${pb.north ? '방위표를 찾아 회전하고 ' : ''}지적 경계에 맞춰 놓았습니다${pb.fit != null ? `(겹침 ${pb.fit}%)` : ''}. 어긋나면 [기준점 찍어 맞추기]로 꼭짓점 두 쌍을 찍으세요.`);
      } catch (err) { ctx.toast(err.message); }
      t.value = '';
    }
  });

  function bind(c) { ctx = c; }

  return { list, active, union, boundary, project, localRing, sync, label, card, bind, readDXF, place, planM, cadastreM, solvePairs, xform };
})();
