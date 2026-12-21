/* 한 필지에 걸친 용도지역 나누기
 *  - 토지이용계획에서 '포함'·'저촉'으로 나온 용도지역이 둘 이상이면, 브이월드 용도지역 도형(LT_C_UQ111 도시지역 ·
 *    112 관리 · 113 농림 · 114 자연환경보전)을 필지 경계와 겹쳐 지역별 면적을 구한다.
 *  - 면적: 필지 안을 촘촘한 점(약 4만 개)으로 나눠 어느 용도지역 도형에 드는지 세고, 공부상 필지 면적에 비례 배분.
 *  - 결과: parts [{zone, area}], rings [{zone, ring(경위도), holes}] — 배치 계획이 칸마다 용도지역을 정하는 데 씀.
 */
window.AP = window.AP || {};

AP.ZoneGeo = (() => {
  const F = AP.Fig;
  const LAYERS = ['LT_C_UQ111', 'LT_C_UQ112', 'LT_C_UQ113', 'LT_C_UQ114'];
  const fwd = (q) => AP.Proj.forward(q[0], q[1], '5186');
  const SORTED = () => AP.ZONES.slice().sort((a, b) => b.name.length - a.name.length);
  function codeOf(props) {
    const vals = Object.values(props || {}).filter((v) => typeof v === 'string');
    for (const v of vals) { const n = v.replace(/\s/g, ''); const z = SORTED().find((x) => n.includes(x.name)); if (z) return z.code; }
    return '';
  }
  /* 점이 다각형(구멍 포함, 짝홀 규칙)에 드는가 */
  function inPoly(q, rings) {
    let c = false;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i], b = r[j];
      if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  /* 사각형으로 자르기(서덜랜드-호지먼, 모든 다각형에 대해 안쪽 판정은 그대로 유지됨) */
  function clipRect(ring, [x0, y0, x1, y1]) {
    let out = ring;
    const edges = [[(q) => q[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
      [(q) => q[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
      [(q) => q[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
      [(q) => q[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
    for (const [ins, cut] of edges) {
      if (!out.length) break;
      const src = out; out = [];
      for (let i = 0; i < src.length; i++) {
        const a = src[(i + src.length - 1) % src.length], b = src[i];
        if (ins(b)) { if (!ins(a)) out.push(cut(a, b)); out.push(b); } else if (ins(a)) out.push(cut(a, b));
      }
    }
    return out;
  }
  const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

  /* 필지 링(경위도) 안 용도지역 면적 */
  async function split(parcel, want) {
    if (!parcel.ring || parcel.ring.length < 3) throw new Error('필지 경계가 없습니다');
    const ringM = parcel.ring.map(fwd);
    const [bx0, by0, bx1, by1] = ringM.reduce((b, q) => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 30, box = [bx0 - pad, by0 - pad, bx1 + pad, by1 + pad];
    const sw = AP.Proj.inverse(box[0], box[1], '5186'), ne = AP.Proj.inverse(box[2], box[3], '5186');
    const llBox = [sw[0], sw[1], ne[0], ne[1]];
    const feats = [];
    const errs = [];
    for (const L of LAYERS) {
      try { feats.push(...(await AP.M3.vwLayer(L, llBox, 2))); } catch (e) { errs.push(e.message); }
    }
    if (!feats.length) throw new Error(errs[0] || '용도지역 도형을 찾지 못했습니다');
    const polys = [];
    for (const f of feats) {
      const z = codeOf(f.properties);
      if (!z || (want && want.length && !want.includes(z))) continue;
      for (const pl of polysOf(f.geometry)) {
        const rs = pl.map((r) => clipRect(r.map(fwd), box)).filter((r) => r.length >= 3);
        if (rs.length && Math.abs(F.area(rs[0])) > 0.5) polys.push({ zone: z, rings: rs });
      }
    }
    if (!polys.length) throw new Error('필지 둘레에 해당 용도지역 도형이 없습니다');
    // 점 세기
    const A = Math.abs(F.area(ringM)), st = Math.max(0.1, Math.sqrt(A / 40000));
    const cnt = {}; let tot = 0, none = 0;
    for (let y = by0 + st / 2; y < by1; y += st) for (let x = bx0 + st / 2; x < bx1; x += st) {
      const q = [x, y];
      if (!inPoly(q, [ringM])) continue;
      tot++;
      const hit = polys.find((P) => inPoly(q, P.rings));
      if (hit) cnt[hit.zone] = (cnt[hit.zone] || 0) + 1; else none++;
    }
    if (!tot) throw new Error('필지가 너무 작습니다');
    const known = tot - none;
    if (!known) throw new Error('필지 안에 용도지역 도형이 겹치지 않습니다');
    const area = +parcel.area || A;
    // 어느 도형에도 안 든 점(도형 경계 틈)은 비율대로 나눔
    const parts = Object.entries(cnt).map(([zone, n]) => ({ zone, area: Math.round(area * n / known * 100) / 100, auto: true })).sort((a, b) => b.area - a.area);
    const d = Math.round((area - parts.reduce((a, x) => a + x.area, 0)) * 100) / 100;
    if (parts.length) parts[0].area = Math.round((parts[0].area + d) * 100) / 100;
    const inv = (q) => AP.Proj.inverse(q[0], q[1], '5186');
    const rings = polys.filter((P) => cnt[P.zone]).map((P) => ({ zone: P.zone, ring: P.rings[0].map(inv), holes: P.rings.slice(1).map((h) => h.map(inv)) }));
    return { parts, rings, gap: none / tot };
  }

  /* 필지에 나눔 결과 넣기(필지 경계·용도지역 둘 이상일 때) */
  async function apply(parcel) {
    const zs = parcel.zones || [];
    if (zs.length < 2) { delete parcel.zoneParts; delete parcel.zoneRings; return null; }
    try {
      const r = await split(parcel, zs);
      parcel.zoneParts = r.parts;
      // 토지이용계획에는 있는데 도형에서 면적이 안 나온 지역(경계에 아주 조금 걸침)도 0㎡로 남김
      for (const z of zs) if (!parcel.zoneParts.some((x) => x.zone === z)) parcel.zoneParts.push({ zone: z, area: 0, auto: true });
      parcel.zoneRings = r.rings; parcel.zoneSrc = 'vworld'; parcel.zoneAt = AP.today();
      parcel.zone = parcel.zoneParts[0].zone;
      return r;
    } catch (e) {
      // 면적을 모르면 직접 입력하도록 빈 칸으로
      if (!parcel.zoneParts || !parcel.zoneParts.length) parcel.zoneParts = zs.map((z, i) => ({ zone: z, area: i ? '' : '', auto: false }));
      parcel.zoneSrc = 'manual'; parcel.zoneErr = e.message;
      return null;
    }
  }

  return { split, apply, codeOf, inPoly, clipRect };
})();
