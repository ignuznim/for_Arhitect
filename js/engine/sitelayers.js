/* 대지 분석 — 레이어 매핑 다이어그램(등각 투상, 층별 분해)
 *  맨 아래: 현황(지형·토지이용·건물 덩어리) / 위로 반투명 판: 수계·지형, 녹지·오픈스페이스, 교통, 도시계획·개발, 건축·대지
 *  각 판 오른쪽에 지시선과 분석 요약. 자료는 대지 분석 탭이 받은 OSM·브이월드·3D 탭 자료를 그대로 씀.
 */
window.AP = window.AP || {};

AP.SiteLayers = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const C30 = Math.cos(Math.PI / 6), S30 = 0.5;
  const RED = '#c0392b', INK = '#23272d', MUTE = '#6b7177';
  /* 위에서 아래 순서(레퍼런스: 건축 → 교통 → 조경 → 수계 → 현황) */
  const LAYERS = [
    { id: 'arch', ko: '건축 · 대지', en: 'Urban Fabric & Site' },
    { id: 'plan', ko: '도시계획 · 개발', en: 'Planning & Development' },
    { id: 'move', ko: '교통 · 보행', en: 'Transportation & Mobility' },
    { id: 'green', ko: '녹지 · 오픈스페이스', en: 'Landscape & Open Space' },
    { id: 'hydro', ko: '수계 · 지형', en: 'Hydrology & Topography' },
  ];
  const GREEN = /^(grass|forest|meadow|cemetery|recreation_ground)$/;
  const DIR = { 북: 0, 북동: 45, 동: 90, 남동: 135, 남: 180, 남서: 225, 서: 270, 북서: 315 };

  /* ── 자르기(정사각형 [-R,R]²) ───────────────── */
  function clipPoly(ring, R) {
    let out = ring;
    const edges = [[(q) => q[0] >= -R, (a, b) => cut(a, b, 0, -R)], [(q) => q[0] <= R, (a, b) => cut(a, b, 0, R)], [(q) => q[1] >= -R, (a, b) => cut(a, b, 1, -R)], [(q) => q[1] <= R, (a, b) => cut(a, b, 1, R)]];
    for (const [ins, ix] of edges) {
      const inp = out; out = [];
      if (!inp.length) break;
      for (let i = 0; i < inp.length; i++) {
        const a = inp[(i + inp.length - 1) % inp.length], b = inp[i];
        if (ins(b)) { if (!ins(a)) out.push(ix(a, b)); out.push(b); } else if (ins(a)) out.push(ix(a, b));
      }
    }
    return out.length > 2 ? out : null;
  }
  function cut(a, b, k, v) { const t = (v - a[k]) / (b[k] - a[k]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  function clipLine(pts, R) {
    const res = []; let cur = [];
    const inside = (q) => Math.abs(q[0]) <= R && Math.abs(q[1]) <= R;
    for (let i = 0; i < pts.length - 1; i++) {
      let a = pts[i], b = pts[i + 1], t0 = 0, t1 = 1;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      let ok = true;
      for (const [p, q] of [[-dx, a[0] + R], [dx, R - a[0]], [-dy, a[1] + R], [dy, R - a[1]]]) {
        if (p === 0) { if (q < 0) { ok = false; break; } continue; }
        const r = q / p;
        if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
      }
      if (!ok) { if (cur.length > 1) res.push(cur); cur = []; continue; }
      const A = [a[0] + dx * t0, a[1] + dy * t0], B = [a[0] + dx * t1, a[1] + dy * t1];
      if (!cur.length) cur.push(A);
      cur.push(B);
      if (t1 < 1 || !inside(b)) { if (cur.length > 1) res.push(cur); cur = []; }
    }
    if (cur.length > 1) res.push(cur);
    return res;
  }

  /* ── 지형 격자 ──────────────────────────────── */
  function grid(pts, R, n) {
    if (!pts || pts.length < 10) return null;
    const step = (2 * R) / n, Z = [];
    const near = pts.filter((q) => Math.abs(q[0]) < R * 1.3 && Math.abs(q[1]) < R * 1.3);
    if (near.length < 10) return null;
    for (let j = 0; j <= n; j++) {
      const row = [];
      for (let i = 0; i <= n; i++) {
        const x = -R + i * step, y = -R + j * step;
        let sw = 0, sz = 0;
        for (const q of near) { const d2 = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d2 > 9 * step * step + 3600) continue; const w = 1 / (d2 + 25); sw += w; sz += w * q[2]; }
        row.push(sw ? sz / sw : null);
      }
      Z.push(row);
    }
    let lo = Infinity, hi = -Infinity;
    for (const r of Z) for (const z of r) if (z != null) { lo = Math.min(lo, z); hi = Math.max(hi, z); }
    if (!isFinite(lo)) return null;
    for (const r of Z) for (let i = 0; i < r.length; i++) if (r[i] == null) r[i] = lo;
    const at = (x, y) => {
      const fx = Math.max(0, Math.min(n - 1e-9, (x + R) / step)), fy = Math.max(0, Math.min(n - 1e-9, (y + R) / step));
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
      return Z[j][i] * (1 - u) * (1 - v) + Z[j][i + 1] * u * (1 - v) + Z[j + 1][i] * (1 - u) * v + Z[j + 1][i + 1] * u * v;
    };
    return { Z, n, step, lo, hi, at };
  }
  /* 등고선(격자 사각형마다 선분) */
  function contours(G, R, iv) {
    const segs = [];
    if (!G) return segs;
    const start = Math.ceil(G.lo / iv) * iv;
    for (let L = start; L <= G.hi; L += iv) {
      for (let j = 0; j < G.n; j++) for (let i = 0; i < G.n; i++) {
        const x0 = -R + i * G.step, y0 = -R + j * G.step, s = G.step;
        const c = [[x0, y0, G.Z[j][i]], [x0 + s, y0, G.Z[j][i + 1]], [x0 + s, y0 + s, G.Z[j + 1][i + 1]], [x0, y0 + s, G.Z[j + 1][i]]];
        const pts = [];
        for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4]; if ((a[2] - L) * (b[2] - L) < 0) { const t = (L - a[2]) / (b[2] - a[2]); pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
        if (pts.length >= 2) segs.push({ a: pts[0], b: pts[1], L, major: Math.round(L / iv) % 5 === 0 });
        if (pts.length === 4) segs.push({ a: pts[2], b: pts[3], L, major: Math.round(L / iv) % 5 === 0 });
      }
    }
    return segs;
  }

  /* ── 그리기 ─────────────────────────────────── */
  function svg(p, A, D, opt = {}) {
    const osm = D && D.osm;
    if (!osm) return '';
    const si = p.si || {}, on = Object.assign({ hydro: true, green: true, move: true, plan: true, arch: true }, si.layerOn || {});
    const labels = opt.labels !== false;
    const R = Math.max(150, Math.min(450, +si.layerR || 320));
    const W = 1200, isoW = 760, k = isoW / (4 * R * C30);
    const planeH = 2 * R * k;                       // 판의 화면 높이
    const act = LAYERS.filter((L) => on[L.id]);
    const gap = Math.max(150, planeH * 0.62);
    const ox = 60 + isoW / 2;
    const top = 150;
    const G = grid(D.d3 && D.d3.dem, R, 44);
    const relief = G ? G.hi - G.lo : 0;
    const ex = G && relief > 0 ? Math.min(3, Math.max(1, (planeH * 0.16) / (relief * k))) : 1;
    const zOf = (x, y) => (G ? (G.at(x, y) - G.lo) * ex : 0);
    const baseY = top + planeH / 2 + act.length * gap + (G ? relief * ex * k : 0);
    const thick = 34;
    // 판 k의 중심 화면 y
    const planeY = (i) => top + planeH / 2 + i * gap;  // i = 0(맨 위)
    const pr = (x, y, cy, z = 0) => [ox + (x - y) * C30 * k, cy - (x + y) * S30 * k - z * k];
    const pathOf = (pts, cy, close = true, zf) => pts.map((q, i) => { const [sx, sy] = pr(q[0], q[1], cy, zf ? zf(q[0], q[1]) : 0); return `${i ? 'L' : 'M'}${sx.toFixed(1)} ${sy.toFixed(1)}`; }).join('') + (close ? 'Z' : '');
    const corners = [[-R, -R], [R, -R], [R, R], [-R, R]];
    const u = 1;
    let out = '';

    /* 세로 안내선(판 모서리) */
    const levels = act.map((_, i) => planeY(i));
    const guides = corners.map(([x, y]) => { const a = pr(x, y, levels[0]), b = pr(x, y, baseY, zOf(x, y)); return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#b8bcc1" stroke-width=".7" stroke-dasharray="3 4"/>`; }).join('');
    out += guides;

    /* ── 바닥: 현황(지형 덩어리) ── */
    let g = '';
    // 옆면(흙): 앞쪽 두 변 (y=-R, x=-R) 이 화면 아래쪽
    const side = (pts) => {
      const topEdge = pts.map(([x, y]) => pr(x, y, baseY, zOf(x, y)));
      const bot = pts.slice().reverse().map(([x, y]) => pr(x, y, baseY, -thick / k));
      return `<path d="${[...topEdge, ...bot].map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('')}Z" fill="#b59b7c" stroke="#8b7357" stroke-width=".6"/>`;
    };
    const edge = (a, b, n = 44) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
    g += side(edge([-R, R], [-R, -R])) + side(edge([-R, -R], [R, -R]));
    // 지형 면(색 + 음영)
    if (G) {
      const cells = [];
      for (let j = 0; j < G.n; j++) for (let i = 0; i < G.n; i++) cells.push([i, j]);
      cells.sort((a, b) => (b[0] + b[1]) - (a[0] + a[1]));
      for (const [i, j] of cells) {
        const x0 = -R + i * G.step, y0 = -R + j * G.step, s = G.step;
        const z00 = G.Z[j][i], z10 = G.Z[j][i + 1], z11 = G.Z[j + 1][i + 1], z01 = G.Z[j + 1][i];
        const dzx = ((z10 + z11) - (z00 + z01)) / (2 * s), dzy = ((z01 + z11) - (z00 + z10)) / (2 * s);
        const shade = Math.max(0.55, Math.min(1.12, 0.92 + (-dzx * 0.7 - dzy * 0.7) * 3 * ex));
        const t = relief ? ((z00 + z11) / 2 - G.lo) / relief : 0;
        const base = [218 - t * 18, 226 - t * 36, 200 - t * 50].map((v) => Math.round(Math.max(0, Math.min(255, v * shade))));
        const q = [[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s]];
        g += `<path d="${pathOf(q, baseY, true, zOf)}" fill="rgb(${base})" stroke="rgb(${base})" stroke-width=".4"/>`;
      }
    } else g += `<path d="${pathOf(corners, baseY)}" fill="#e4e8d8" stroke="#b8bcc1" stroke-width=".6"/>`;
    // 토지이용·녹지·수면
    for (const l of osm.landuse) { const c = clipPoly(l.ring, R); if (c) g += `<path d="${pathOf(c, baseY, true, zOf)}" fill="${GREEN.test(l.kind) ? '#9fc285' : l.kind === 'residential' ? '#e7dcc3' : /commercial|retail/.test(l.kind) ? '#e9cdc3' : '#ddd7c9'}" fill-opacity=".55" stroke="none"/>`; }
    for (const k2 of osm.parks) { const c = clipPoly(k2.ring, R); if (c) g += `<path d="${pathOf(c, baseY, true, zOf)}" fill="#8fbb73" fill-opacity=".7" stroke="none"/>`; }
    for (const w of osm.water) {
      if (w.area) { const c = clipPoly(w.pts, R); if (c) g += `<path d="${pathOf(c, baseY, true, zOf)}" fill="#7fa9cc"/>`; }
      else for (const s of clipLine(w.pts, R)) g += `<path d="${pathOf(s, baseY, false, zOf)}" fill="none" stroke="#7fa9cc" stroke-width="2.4"/>`;
    }
    for (const r of osm.roads) for (const s of clipLine(r.pts, R)) g += `<path d="${pathOf(s, baseY, false, zOf)}" fill="none" stroke="#fbfaf6" stroke-width="${Math.max(0.8, Math.min(r.width, 30) * k * 0.75)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    // 건물 덩어리
    const blds = ((D.d3 && D.d3.buildings) || []).map((b) => ({ ...b, c: F.centroid(b.ring) })).filter((b) => Math.abs(b.c[0]) < R && Math.abs(b.c[1]) < R);
    blds.sort((a, b) => (b.c[0] + b.c[1]) - (a.c[0] + a.c[1]));
    for (const b of blds) {
      const r = clipPoly(b.ring, R); if (!r) continue;
      const z0 = zOf(b.c[0], b.c[1]), h = Math.max(3, (+b.floors || 2) * 3.3);
      const ring = F.area(r) < 0 ? r.slice().reverse() : r;
      let walls = '';
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], c = ring[(i + 1) % ring.length];
        const nx = c[1] - a[1], ny = -(c[0] - a[0]);       // 바깥 법선(반시계 링)
        if (nx + ny >= 0) continue;                         // 보는 쪽(남서)으로 향한 벽만
        const P1 = pr(a[0], a[1], baseY, z0), P2 = pr(c[0], c[1], baseY, z0), P3 = pr(c[0], c[1], baseY, z0 + h), P4 = pr(a[0], a[1], baseY, z0 + h);
        walls += `<path d="M${P1}L${P2}L${P3}L${P4}Z" fill="${nx < ny ? '#cfcac0' : '#bdb7ab'}" stroke="#9d978b" stroke-width=".35"/>`;
      }
      g += walls + `<path d="${pathOf(ring, baseY, true, () => z0 + h)}" fill="#f1efe9" stroke="#9d978b" stroke-width=".4"/>`;
    }
    // 대지
    const site = clipPoly(A.site.ring, R);
    if (site) g += `<path d="${pathOf(site, baseY, true, zOf)}" fill="${RED}" fill-opacity=".55" stroke="${RED}" stroke-width="1.6"/>`;
    out += g;

    /* ── 위 판들 ── */
    const ring = (pts, cy, st) => `<path d="${pathOf(pts, cy)}" ${st}/>`;
    const line = (pts, cy, st) => clipLine(pts, R).map((s) => `<path d="${pathOf(s, cy, false)}" fill="none" ${st}/>`).join('');
    const dot = (q, cy, r, fill, stroke = '#fff') => { if (Math.abs(q[0]) > R || Math.abs(q[1]) > R) return ''; const [x, y] = pr(q[0], q[1], cy); return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${r}" ry="${r * 0.62}" fill="${fill}" stroke="${stroke}" stroke-width=".8"/>`; };
    const text = (q, cy, t, o = {}) => { if (!labels || Math.abs(q[0]) > R || Math.abs(q[1]) > R) return ''; const [x, y] = pr(q[0], q[1], cy); return `<text x="${(x + (o.dx || 6)).toFixed(1)}" y="${(y + (o.dy || 3)).toFixed(1)}" font-size="${o.fs || 9}" fill="${o.color || INK}" ${o.bold ? 'font-weight="700"' : ''} paint-order="stroke" stroke="#fff" stroke-width="2.4" stroke-linejoin="round">${esc(t)}</text>`; };
    const circ = (c, r, n = 72) => Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos(i / n * 2 * Math.PI), c[1] + r * Math.sin(i / n * 2 * Math.PI)]);
    const siteOn = (cy, st = `fill="${RED}" fill-opacity=".22" stroke="${RED}" stroke-width="1.2"`) => (site ? ring(site, cy, st) : '');
    const notes = {};

    const draw = {
      hydro(cy) {
        let s = '';
        const segs = contours(G, R, relief > 60 ? 10 : relief > 20 ? 5 : 2);
        for (const c of segs) { const a = pr(c.a[0], c.a[1], cy), b = pr(c.b[0], c.b[1], cy); s += `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#a89f8c" stroke-width="${c.major ? 0.9 : 0.45}"/>`; }
        let nw = 0;
        for (const w of osm.water) {
          if (w.area) { const c = clipPoly(w.pts, R); if (c) { s += ring(c, cy, 'fill="#9cc3e6" fill-opacity=".7" stroke="#4f8fc6" stroke-width=".8"'); nw++; } }
          else { const ls = clipLine(w.pts, R); if (ls.length) nw++; s += ls.map((q) => `<path d="${pathOf(q, cy, false)}" fill="none" stroke="#4f8fc6" stroke-width="1.6"/>`).join(''); }
        }
        s += siteOn(cy);
        if (A.slope) {
          const a = A.slope.down * Math.PI / 180, L = Math.min(R * 0.35, 120), c = A.cen;
          const e = [c[0] + Math.sin(a) * L, c[1] + Math.cos(a) * L];
          const P1 = pr(c[0], c[1], cy), P2 = pr(e[0], e[1], cy);
          s += `<line x1="${P1[0]}" y1="${P1[1]}" x2="${P2[0]}" y2="${P2[1]}" stroke="#4f8fc6" stroke-width="2" marker-end="url(#sl-ar-b)"/>` + text(e, cy, `경사 ${fmt(A.slope.pct, 1)}%`, { color: '#2f6ea5', bold: true });
        }
        notes.hydro = [G ? `표고 ${fmt(G.lo, 0)}~${fmt(G.hi, 0)}m · 고저차 ${fmt(relief, 0)}m` : '표고 자료 없음(3D 탭에서 지형을 불러오면 표시)', A.slope ? `대지 경사 ${fmt(A.slope.pct, 1)}% · ${F.dir8(A.slope.down)}쪽으로 낮아짐` : '', nw ? `하천·수면 ${nw}곳` : '주변 하천·수면 없음'];
        return s;
      },
      green(cy) {
        let s = '';
        const greens = [...osm.parks.map((x) => ({ ring: x.ring, name: x.name, kind: x.kind })), ...osm.landuse.filter((l) => GREEN.test(l.kind)).map((l) => ({ ring: l.ring, name: '', kind: l.kind }))];
        let area = 0;
        const cs = [];
        for (const x of greens) {
          const c = clipPoly(x.ring, R); if (!c) continue;
          area += Math.abs(F.area(c));
          s += ring(c, cy, `fill="${x.kind === 'wood' || x.kind === 'forest' ? '#8dbb6e' : '#b5d99c'}" fill-opacity=".75" stroke="#6b9a4f" stroke-width=".7"`);
          cs.push({ c: F.centroid(c), a: Math.abs(F.area(c)), name: x.name });
        }
        // 녹지 연결(가까운 녹지끼리, 250m 이내)
        cs.sort((a, b) => b.a - a.a);
        const big = cs.slice(0, 14);
        for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) {
          const d = F.dist(big[i].c, big[j].c);
          if (d < 250) { const a = pr(big[i].c[0], big[i].c[1], cy), b = pr(big[j].c[0], big[j].c[1], cy); s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#4f8a3a" stroke-width="1.2" stroke-dasharray="5 4"/>`; }
        }
        s += ring(clipPoly(circ(A.cen, 300), R) || [], cy, 'fill="none" stroke="#4f8a3a" stroke-width=".8" stroke-dasharray="2 3"');
        s += siteOn(cy);
        big.filter((x) => x.name).slice(0, 4).forEach((x) => { s += text(x.c, cy, x.name, { color: '#3f6f2c' }); });
        const near = cs.filter((x) => F.dist(x.c, A.cen) < 300).length;
        notes.green = [`녹지 면적 비율 ${fmt(area / (4 * R * R) * 100, 1)}% (범위 안)`, `300m 안 녹지 ${near}곳`, '점선: 250m 안 녹지 연결 가능 축'];
        return s;
      },
      move(cy) {
        let s = '';
        const RD = AP.SiteInfo.ROAD;
        for (const rr of [250, 500]) { const c = clipPoly(circ(A.cen, rr), R); if (c) s += ring(c, cy, `fill="none" stroke="#8a9097" stroke-width=".7" stroke-dasharray="4 4"`) + text([A.cen[0] + rr * 0.7, A.cen[1] - rr * 0.7], cy, `${rr}m`, { color: MUTE, fs: 8 }); }
        const roads = osm.roads.slice().sort((a, b) => RD[b.hw].rank - RD[a.hw].rank);
        for (const r of roads) { const c = RD[r.hw]; s += line(r.pts, cy, `stroke="${c.rank <= 4 ? c.color : '#b9bdc2'}" stroke-width="${c.rank <= 2 ? 3.2 : c.rank <= 4 ? 2.4 : c.rank <= 6 ? 1.2 : 0.7}" stroke-linecap="round"`); }
        s += siteOn(cy);
        for (const st of A.stops || []) s += dot(st.p, cy, 2.6, '#1f4e79');
        for (const st of A.stations || []) { s += dot(st.p, cy, 6.5, INK) + text(st.p, cy, `${st.name}${/역$/.test(st.name) ? '' : '역'}`, { bold: true, fs: 10, dx: 9 }); }
        if (A.st && Math.abs(A.st.p[0]) <= R && Math.abs(A.st.p[1]) <= R) { const a = pr(A.st.p[0], A.st.p[1], cy), b = pr(A.cen[0], A.cen[1], cy); s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${RED}" stroke-width="1.4" stroke-dasharray="4 3"/>`; }
        if (A.veh) { const a = pr(A.veh.from[0], A.veh.from[1], cy), b = pr(A.veh.to[0], A.veh.to[1], cy); s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#d35400" stroke-width="2" marker-end="url(#sl-ar-o)"/>`; }
        if (A.ped) { const t = A.ped.target.p, a = pr(t[0], t[1], cy), b = pr(A.ped.to[0], A.ped.to[1], cy); if (Math.abs(t[0]) <= R && Math.abs(t[1]) <= R) s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#1f4e79" stroke-width="1.6" stroke-dasharray="2 3" marker-end="url(#sl-ar-n)"/>`; }
        notes.move = [A.st ? `${A.st.name}${/역$/.test(A.st.name) ? '' : '역'} ${fmt(A.st.d, 0)}m · ${A.tod}` : '1.5km 안 역 없음', `버스 정류장 500m 안 ${A.stops500 || 0}곳`, A.front && A.front.length ? `접도: ${A.front.map((r) => `${r.side} ${RD[r.hw].name}`).join(', ')}` : '접도 도로 확인 필요'];
        return s;
      },
      plan(cy) {
        let s = '';
        for (const l of osm.landuse) { if (GREEN.test(l.kind)) continue; const c = clipPoly(l.ring, R); if (c) s += ring(c, cy, `fill="${l.kind === 'residential' ? '#efe3c8' : /commercial|retail/.test(l.kind) ? '#f0d2cc' : l.kind === 'industrial' ? '#ddd6e8' : '#e9e6de'}" fill-opacity=".45" stroke="none"`); }
        const zones = (A.zones || []);
        zones.forEach((z, i) => { const c = clipPoly(z.ring, R); if (!c) return; s += ring(c, cy, `fill="#7d5ba6" fill-opacity=".08" stroke="#7d5ba6" stroke-width="1.1" stroke-dasharray="6 3"`); if (i < 4) s += text(F.centroid(c), cy, z.name, { color: '#5e3f86', fs: 8.5 }); });
        s += siteOn(cy);
        for (const d of A.devs || []) {
          const dist = +d.dist; if (!(dist > 0) || DIR[d.dir] == null) continue;
          const a = DIR[d.dir] * Math.PI / 180, q = [A.cen[0] + Math.sin(a) * dist, A.cen[1] + Math.cos(a) * dist];
          s += dot(q, cy, 5, '#e67e22') + text(q, cy, d.name || d.kind || '개발계획', { color: '#a5520f', bold: true });
        }
        notes.plan = [A.inZones && A.inZones.length ? `대지 포함: ${[...new Set(A.inZones.map((z) => z.kind))].join(', ')}` : '대지에 걸친 계획 구역 없음(브이월드 조회 기준)', zones.length ? `주변 계획 구역 ${zones.length}건` : '', (A.devs || []).filter((d) => d.name).length ? `입력한 개발계획 ${(A.devs || []).filter((d) => d.name).length}건` : '주변 개발계획은 표에 입력하면 표시'];
        return s;
      },
      arch(cy) {
        let s = '';
        for (const b of blds) { const r = clipPoly(b.ring, R); if (r) s += ring(r, cy, `fill="${(+b.floors || 0) >= 10 ? '#9ea4ab' : (+b.floors || 0) >= 5 ? '#bfc4c9' : '#dadde0'}" stroke="#8d9399" stroke-width=".35"`); }
        if (!blds.length) for (const l of osm.landuse) { const c = clipPoly(l.ring, R); if (c && !GREEN.test(l.kind)) s += ring(c, cy, 'fill="#e2e4e6" stroke="none"'); }
        const col = { food: '#e67e22', retail: '#c0392b', svc: '#2980b9', edu: '#8e44ad', med: '#16a085', etc: '#7f8c8d' };
        for (const x of (A.pois || []).filter((q) => q.d < R)) s += dot(x.p, cy, 1.8, col[x.cat] || '#7f8c8d', 'none');
        s += siteOn(cy, `fill="${RED}" fill-opacity=".75" stroke="${RED}" stroke-width="1.6"`);
        const a = AP.num(p.site.siteArea);
        s += text(A.cen, cy, `대상지${a ? ` ${fmt(a, 0)}㎡` : ''}`, { bold: true, color: RED, fs: 11, dx: 12, dy: -6 });
        const fl = blds.map((b) => +b.floors || 0).filter(Boolean);
        notes.arch = [blds.length ? `주변 건물 ${blds.length}동 · 평균 ${fmt(fl.reduce((x, y) => x + y, 0) / (fl.length || 1), 1)}층 · 최고 ${Math.max(0, ...fl)}층` : '건물 자료 없음(3D 탭에서 브이월드 건물을 불러오면 표시)', `400m 안 생활 시설 ${(A.poi400 || []).length}곳`, A.walk ? `보행 활력 지수 ${A.walk.score}/100 (${A.walk.grade})` : ''];
        return s;
      },
    };

    // 위 판: 아래부터 그려야 위 판이 덮음 → act 역순
    const planes = act.map((L, i) => ({ L, cy: planeY(i) }));
    // 판 두께(앞쪽 두 면) + 판마다 옅은 바탕 지도(물·주요 도로)
    const SLAB = 7;
    const slab = (cy) => {
      const f = (a, b) => { const A1 = pr(a[0], a[1], cy), B1 = pr(b[0], b[1], cy); return `<path d="M${A1}L${B1}L${B1[0]} ${B1[1] + SLAB}L${A1[0]} ${A1[1] + SLAB}Z" fill="#e6e7e5" stroke="#9aa0a6" stroke-width=".6"/>`; };
      return f([-R, R], [-R, -R]) + f([-R, -R], [R, -R]);
    };
    const baseMap = (cy) => {
      let s = '';
      for (const w of osm.water) {
        if (w.area) { const c = clipPoly(w.pts, R); if (c) s += ring(c, cy, 'fill="#cfe2f0" stroke="none"'); }
        else s += line(w.pts, cy, 'stroke="#cfe2f0" stroke-width="2.2"');
      }
      const RD = AP.SiteInfo.ROAD;
      for (const r of osm.roads) if (RD[r.hw].rank <= 7) s += line(r.pts, cy, `stroke="#e3e4e2" stroke-width="${RD[r.hw].rank <= 4 ? 2.2 : 1}" stroke-linecap="round"`);
      return s;
    };
    for (const { L, cy } of planes.slice().reverse()) {
      out += `<g data-layer="${L.id}">${slab(cy)}${ring(corners, cy, 'fill="#fbfbf9" fill-opacity=".94" stroke="#9aa0a6" stroke-width=".8"')}${baseMap(cy)}${draw[L.id](cy)}</g>`;
    }
    // 대지 기둥(층을 꿰는 붉은 점선)
    if (site) {
      const c = A.cen, b = pr(c[0], c[1], baseY, zOf(c[0], c[1])), a = pr(c[0], c[1], levels[0]);
      out += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${RED}" stroke-width="1" stroke-dasharray="2 4" opacity=".7"/>`;
    }

    /* 지시선 + 설명(오른쪽 정렬) */
    const lx = W - 330;
    const tag = (cy, ko, en, ls) => {
      const [x, y] = pr(R, -R, cy);
      const lines = (ls || []).filter(Boolean);
      return `<line x1="${x + 4}" y1="${y}" x2="${lx - 10}" y2="${y}" stroke="${INK}" stroke-width=".6"/><circle cx="${x + 4}" cy="${y}" r="2" fill="${INK}"/>
        <text x="${lx}" y="${y - 4}" font-size="15" font-weight="700" fill="${INK}">${esc(ko)}</text><text x="${lx}" y="${y + 12}" font-size="10" fill="${MUTE}" letter-spacing=".04em">${esc(en.toUpperCase())}</text>
        ${lines.map((t, i) => `<text x="${lx}" y="${y + 30 + i * 14}" font-size="10.5" fill="#3d4349">· ${esc(t)}</text>`).join('')}`;
    };
    for (const { L, cy } of planes) out += tag(cy, L.ko, L.en, notes[L.id]);
    const ctxNotes = [`범위 ${fmt(2 * R, 0)}m × ${fmt(2 * R, 0)}m · 대지 중심`, G && ex > 1.05 ? `지형 높이 ${fmt(ex, 1)}배 과장` : '', 'OpenStreetMap · 브이월드 · 공개 표고'];
    out += tag(baseY, '현황', 'Existing Context', ctxNotes);

    // 방위: 등각 판에서 북쪽(+y)은 화면 왼쪽 위
    const nx0 = 92, ny0 = top + 30, nd = [-C30, -S30];
    out += `<g><ellipse cx="${nx0}" cy="${ny0}" rx="26" ry="15" fill="none" stroke="${MUTE}" stroke-width=".7"/><line x1="${nx0 - nd[0] * 22}" y1="${ny0 - nd[1] * 22}" x2="${nx0 + nd[0] * 30}" y2="${ny0 + nd[1] * 30}" stroke="${INK}" stroke-width="1.6" marker-end="url(#sl-ar)"/><text x="${nx0 + nd[0] * 30 - 14}" y="${ny0 + nd[1] * 30 - 4}" font-size="13" font-weight="700" fill="${INK}">N</text></g>`;
    const H = baseY + planeH / 2 + thick + 50;
    const head = `<rect x="40" y="36" width="318" height="40" fill="${INK}"/><text x="54" y="64" font-size="22" font-weight="700" fill="#fff">대지 분석 레이어 다이어그램</text>
      <text x="40" y="100" font-size="12" fill="${MUTE}">${esc(p.name || '')} · ${esc(p.site.address || '')}${AP.SiteGeo ? esc(AP.SiteGeo.label(p)) : ''}</text>`;
    const defs = `<defs>${[['sl-ar', INK], ['sl-ar-b', '#2f6ea5'], ['sl-ar-o', '#d35400'], ['sl-ar-n', '#1f4e79']].map(([id, c]) => `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('')}</defs>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.round(H)}" font-family="Pretendard, 'Noto Sans KR', sans-serif" class="si-svg sl-svg">${defs}<rect width="${W}" height="${Math.round(H)}" fill="#fff"/>${head}${out}</svg>`;
  }

  return { svg, LAYERS, clipPoly, clipLine, grid, contours };
})();
