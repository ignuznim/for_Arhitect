/* 대지 분석 — 지형 매핑 · 대지 전략 (흑백 선화)
 *  큰 지형 덩어리(등고선 + 옆면 개념 지층) 위로 분해 레이어 6장:
 *    지형 / 경사 분석 / 물 흐름 / 바람 노출 / 조망 / 배치 후보
 *  아래 하위 다이어그램 3개: 일조·향(동지) / 배수·집수 / 이동 경로
 *  자료: 3D 탭 공개 표고(약 30m 격자), 기후(바람), OSM 도로·역, 브이월드 건물(조망 가림)
 */
window.AP = window.AP || {};

AP.SiteTerrain = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const C30 = Math.cos(Math.PI / 6), S30 = 0.5;
  const INK = '#1f2328', MUTE = '#6b7177', RED = '#c0392b';

  /* 격자 해석: 경사(%)·내리막 방향(방위각)·D8 흐름 누적 */
  function analyse(G) {
    const n = G.n, s = G.step, Z = G.Z;
    const cell = [];
    for (let j = 0; j < n; j++) {
      const row = [];
      for (let i = 0; i < n; i++) {
        const gx = ((Z[j][i + 1] + Z[j + 1][i + 1]) - (Z[j][i] + Z[j + 1][i])) / (2 * s);
        const gy = ((Z[j + 1][i] + Z[j + 1][i + 1]) - (Z[j][i] + Z[j][i + 1])) / (2 * s);
        row.push({ slope: Math.hypot(gx, gy) * 100, down: (Math.atan2(-gx, -gy) * 180 / Math.PI + 360) % 360, gx, gy });
      }
      cell.push(row);
    }
    // 격자점 D8
    const N = n + 1, acc = Array.from({ length: N }, () => new Array(N).fill(1)), to = Array.from({ length: N }, () => new Array(N).fill(null));
    const order = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) order.push([i, j]);
    for (const [i, j] of order) {
      let best = null, bd = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const d = (Z[j][i] - Z[b][a]) / (Math.hypot(di, dj) * s);
        if (d > bd) { bd = d; best = [a, b]; }
      }
      to[j][i] = best;
    }
    order.sort((p, q) => Z[q[1]][q[0]] - Z[p[1]][p[0]]);
    for (const [i, j] of order) { const t = to[j][i]; if (t) acc[t[1]][t[0]] += acc[j][i]; }
    return { cell, acc, to };
  }

  /* 조망: 대지 중심 눈높이에서 72방향 시선 — 지형·건물로 가려지는 지평 각도 */
  function views(G, R, c, eye, blds) {
    const rays = [];
    const bh = (x, y) => { let h = 0; for (const b of blds) if (Math.abs(b.c[0] - x) < 60 && Math.abs(b.c[1] - y) < 60 && F.inside([x, y], b.ring)) h = Math.max(h, (+b.floors || 2) * 3.3); return h; };
    const z0 = G.at(c[0], c[1]) + eye;
    for (let k = 0; k < 72; k++) {
      const a = k * 5 * Math.PI / 180, dx = Math.sin(a), dy = Math.cos(a);
      let maxAng = -Infinity, far = 0, block = null;
      for (let d = 15; d < R * 1.35; d += G.step / 2) {
        const x = c[0] + dx * d, y = c[1] + dy * d;
        if (Math.abs(x) > R || Math.abs(y) > R) break;
        const z = G.at(x, y) + bh(x, y), ang = Math.atan2(z - z0, d);
        if (ang >= maxAng) { maxAng = ang; far = d; } else if (!block) block = d;
      }
      rays.push({ az: k * 5, horizon: maxAng * 180 / Math.PI, far, end: [c[0] + dx * far, c[1] + dy * far] });
    }
    // 지평이 낮은(열린) 방향 묶음 3개
    const open = rays.slice().sort((a, b) => a.horizon - b.horizon);
    const picks = [];
    for (const r of open) { if (picks.length >= 3) break; if (picks.every((p) => Math.abs(((p.az - r.az + 540) % 360) - 180) > 40)) picks.push(r); }
    return { rays, picks };
  }

  function svg(p, A, D, opt = {}) {
    const si = p.si || {};
    const R = Math.max(120, Math.min(420, +si.terR || 220));
    const dem = D && D.d3 && D.d3.dem;
    const G = dem && AP.SiteLayers.grid(dem, R, 40);
    const W = 1200;
    if (!G) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 220" font-family="Pretendard, sans-serif"><rect width="${W}" height="220" fill="#fff"/><text x="40" y="70" font-size="20" font-weight="700">지형 매핑</text><text x="40" y="110" font-size="14" fill="${MUTE}">표고 자료가 없습니다. 3D 탭에서 지형을 불러온 뒤 대지 분석에서 [다시 불러오기]를 누르세요.</text></svg>`;
    const T = analyse(G);
    const relief = Math.max(1, G.hi - G.lo);
    const c = A.cen;
    const blds = ((D.d3 && D.d3.buildings) || []).map((b) => ({ ...b, c: F.centroid(b.ring) })).filter((b) => Math.abs(b.c[0]) < R && Math.abs(b.c[1]) < R);
    const V = views(G, R, c, 12, blds);
    const site = AP.SiteLayers.clipPoly(A.site.ring, R);
    const cellIJ = (x, y) => [Math.max(0, Math.min(G.n - 1, Math.floor((x + R) / G.step))), Math.max(0, Math.min(G.n - 1, Math.floor((y + R) / G.step)))];
    const cutLines = (pts) => AP.SiteLayers.clipLine(pts, R);

    /* 투상기 */
    const proj = (ox, oy, k, ex) => (x, y, z) => [ox + (x - y) * C30 * k, oy - (x + y) * S30 * k - (z - G.lo) * ex * k];
    const P2 = (a) => `${a[0].toFixed(1)} ${a[1].toFixed(1)}`;
    const iv = relief > 80 ? 10 : relief > 30 ? 5 : relief > 12 ? 2 : 1;

    /* 지형 면: 칸을 뒤에서 앞으로 — 칸 채움 + 칸 안 등고선 */
    function surface(pj, o = {}) {
      const cells = [];
      for (let j = 0; j < G.n; j++) for (let i = 0; i < G.n; i++) cells.push([i, j]);
      cells.sort((a, b) => (b[0] + b[1]) - (a[0] + a[1]));
      let s = '';
      for (const [i, j] of cells) {
        const x0 = -R + i * G.step, y0 = -R + j * G.step, st = G.step;
        const q = [[x0, y0, G.Z[j][i]], [x0 + st, y0, G.Z[j][i + 1]], [x0 + st, y0 + st, G.Z[j + 1][i + 1]], [x0, y0 + st, G.Z[j + 1][i]]];
        const pts = q.map(([x, y, z]) => pj(x, y, z));
        const fill = o.fill ? o.fill(i, j, T.cell[j][i]) : '#ffffff';
        s += `<path d="M${pts.map(P2).join('L')}Z" fill="${fill}" stroke="${fill}" stroke-width=".5"/>`;
        if (o.contours !== false) {
          for (let L = Math.ceil(G.lo / iv) * iv; L <= G.hi; L += iv) {
            const cp = [];
            for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; if ((a[2] - L) * (b[2] - L) < 0) { const t = (L - a[2]) / (b[2] - a[2]); cp.push(pj(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, L)); } }
            const major = Math.round(L / iv) % 5 === 0;
            for (let e = 0; e + 1 < cp.length; e += 2) s += `<line x1="${cp[e][0].toFixed(1)}" y1="${cp[e][1].toFixed(1)}" x2="${cp[e + 1][0].toFixed(1)}" y2="${cp[e + 1][1].toFixed(1)}" stroke="${o.cline || '#3a3f45'}" stroke-width="${major ? (o.cw || 0.5) * 1.9 : (o.cw || 0.5)}"/>`;
          }
        }
      }
      return s;
    }
    /* 옆면 + 개념 지층 */
    function sides(pj, thickPx, strata) {
      const edge = (a, b, m = 40) => Array.from({ length: m + 1 }, (_, t) => [a[0] + (b[0] - a[0]) * t / m, a[1] + (b[1] - a[1]) * t / m]);
      let s = '';
      for (const E of [edge([-R, R], [-R, -R]), edge([-R, -R], [R, -R])]) {
        const top = E.map(([x, y]) => pj(x, y, G.at(x, y)));
        const bot = E.map(([x, y]) => { const q = pj(x, y, G.lo); return [q[0], q[1] + thickPx]; });
        const poly = (A1, B1, fill, st = INK) => `<path d="M${A1.map(P2).join('L')}L${B1.slice().reverse().map(P2).join('L')}Z" fill="${fill}" stroke="${st}" stroke-width=".7"/>`;
        if (!strata) { s += poly(top, bot, '#f4f4f2'); continue; }
        const t1 = top.map((q) => [q[0], q[1] + 4]);
        const t2 = top.map((q, i) => [q[0], q[1] + 4 + (bot[i][1] - q[1] - 4) * (0.3 + 0.06 * Math.sin(i / 4))]);
        s += poly(top, t1, '#d8d2c4') + poly(t1, t2, 'url(#tr-dot)') + poly(t2, bot, 'url(#tr-hatch)');
      }
      return s;
    }
    const sitePath = (pj, st) => (site ? `<path d="M${site.map(([x, y]) => P2(pj(x, y, G.at(x, y)))).join('L')}Z" ${st}/>` : '');
    const arrow = (a, b, st = `stroke="${INK}" stroke-width="1.2"`) => `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" ${st} marker-end="url(#tr-ar)"/>`;
    const flatPlane = (pj, zf) => { const cs = [[-R, -R], [R, -R], [R, R], [-R, R]]; return `<path d="M${cs.map(([x, y]) => P2(pj(x, y, zf))).join('L')}Z" fill="#fff" fill-opacity=".6" stroke="${INK}" stroke-width=".6"/>`; };

    /* ── 배치 ── */
    const ex = Math.max(1, Math.min(5, (380 / C30 * 0.22) / (relief * (760 / (4 * R * C30)))));
    const kM = 760 / (4 * R * C30), planeM = 2 * R * kM;
    const kS = kM * 0.5, planeS = 2 * R * kS;
    const stackX = 470, gapS = 108;
    const stackTop = 150;
    const layerY = (i) => stackTop + planeS / 2 + relief * ex * kS + i * gapS;
    const mainY = layerY(5) + planeS / 2 + 70 + relief * ex * kM + planeM / 2;
    const thickM = 120;
    const subTop = mainY + planeM / 2 + thickM + 120;
    const kSub = 330 / (4 * R * C30), planeSub = 2 * R * kSub;
    const H = subTop + planeSub + relief * ex * kSub + 40 + 90;
    let out = '';

    /* 분해 레이어 6장 */
    const lx = W - 330;
    const tag = (y, x0, ko, en, sub) => `<line x1="${x0}" y1="${y}" x2="${lx - 10}" y2="${y}" stroke="${INK}" stroke-width=".5" stroke-dasharray="2 2"/><text x="${lx}" y="${y - 2}" font-size="13" font-weight="700" fill="${INK}">${esc(ko)}</text><text x="${lx}" y="${y + 12}" font-size="9" fill="${MUTE}" letter-spacing=".05em">${esc(en)}</text>${(sub || []).filter(Boolean).map((t, i) => `<text x="${lx}" y="${y + 26 + i * 12}" font-size="9.5" fill="#3d4349">${esc(t)}</text>`).join('')}`;
    const SL = [[5, '#ffffff'], [10, '#e6e6e4'], [20, '#c9c9c6'], [30, '#9e9e9a'], [Infinity, '#6d6d69']];
    const slopeFill = (cl) => SL.find(([t]) => cl.slope < t)[1];
    const winter = A.windW, summer = A.windS;
    const windFrom = winter ? winter.deg : 315;
    const expo = (cl) => { const f = windFrom * Math.PI / 180, dn = cl.down * Math.PI / 180; const e = Math.cos(dn - f) * Math.min(1, cl.slope / 25); return e > 0.15 ? (e > 0.5 ? '#9a9a96' : '#cfcfcb') : '#ffffff'; };
    const accMax = Math.max(...T.acc.flat());
    const drain = (pj, o = {}) => {
      let s = '';
      const thr = Math.max(6, accMax * 0.035);
      for (let j = 0; j <= G.n; j++) for (let i = 0; i <= G.n; i++) {
        const a = T.acc[j][i], t = T.to[j][i];
        if (a < thr || !t) continue;
        const x0 = -R + i * G.step, y0 = -R + j * G.step, x1 = -R + t[0] * G.step, y1 = -R + t[1] * G.step;
        const A1 = pj(x0, y0, G.Z[j][i]), B1 = pj(x1, y1, G.Z[t[1]][t[0]]);
        s += `<line x1="${A1[0].toFixed(1)}" y1="${A1[1].toFixed(1)}" x2="${B1[0].toFixed(1)}" y2="${B1[1].toFixed(1)}" stroke="${o.col || '#2f6ea5'}" stroke-width="${Math.min(3.4, 0.6 + Math.log(a / thr + 1) * 0.9)}" stroke-linecap="round"/>`;
      }
      return s;
    };
    const flowArrows = (pj) => {
      let s = '';
      const m = Math.max(2, Math.round(G.n / 8));
      for (let j = m / 2; j < G.n; j += m) for (let i = m / 2; i < G.n; i += m) {
        const cl = T.cell[Math.floor(j)][Math.floor(i)]; if (cl.slope < 3) continue;
        const x = -R + (i + 0.5) * G.step, y = -R + (j + 0.5) * G.step, a = cl.down * Math.PI / 180, L = G.step * m * 0.38;
        const x2 = x + Math.sin(a) * L, y2 = y + Math.cos(a) * L;
        s += arrow(pj(x, y, G.at(x, y)), pj(x2, y2, G.at(x2, y2)), 'stroke="#2f6ea5" stroke-width=".9"');
      }
      return s;
    };
    const windArrows = (pj, zf, from, col, lab) => {
      if (from == null) return '';
      const a = (from + 180) * Math.PI / 180, d = [Math.sin(a), Math.cos(a)], nrm = [d[1], -d[0]];
      let s = '';
      for (const off of [-0.45, 0, 0.45]) {
        const st = [-d[0] * R * 1.15 + nrm[0] * off * R, -d[1] * R * 1.15 + nrm[1] * off * R], en = [st[0] + d[0] * R * 0.75, st[1] + d[1] * R * 0.75];
        s += arrow(pj(st[0], st[1], zf), pj(en[0], en[1], zf), `stroke="${col}" stroke-width="1.6"`);
      }
      const q = pj(-d[0] * R * 1.15, -d[1] * R * 1.15, zf);
      return s + `<text x="${q[0]}" y="${q[1] - 6}" font-size="9" fill="${col}" text-anchor="middle">${esc(lab)}</text>`;
    };

    const stack = [
      { ko: '지형', en: 'TOPOGRAPHY', sub: [`표고 ${fmt(G.lo, 0)}~${fmt(G.hi, 0)}m · 등고선 ${iv}m 간격`], draw: (pj) => surface(pj, { cw: 0.4 }) + sitePath(pj, `fill="${RED}" fill-opacity=".25" stroke="${RED}" stroke-width="1"`) },
      { ko: '경사 분석', en: 'SLOPE ANALYSIS', sub: ['흰색 5% 미만 → 진한 회색 30% 이상', `대지 평균 경사 ${A.slope ? fmt(A.slope.pct, 1) + '%' : '-'}`], draw: (pj) => surface(pj, { fill: (i, j, cl) => slopeFill(cl), contours: false }) + sitePath(pj, `fill="none" stroke="${RED}" stroke-width="1.2"`) },
      { ko: '물 흐름', en: 'WATER FLOW', sub: ['화살표: 빗물이 흐르는 방향', '굵은 선: 모이는 배수 경로'], draw: (pj) => surface(pj, { cline: '#b9bcc0', cw: 0.35 }) + drain(pj) + flowArrows(pj) + sitePath(pj, `fill="none" stroke="${RED}" stroke-width="1.2"`) },
      { ko: '바람 노출', en: 'WIND EXPOSURE', sub: [winter ? `겨울 ${winter.name}풍 ${fmt(winter.pct, 0)}% · 여름 ${summer ? summer.name : '-'}풍` : '기후 자료 없음(북서풍 가정)', '회색: 겨울 바람을 정면으로 받는 사면'], flat: true, draw: (pj, zf) => surface((x, y, z) => pj(x, y, z), { fill: (i, j, cl) => expo(cl), cline: '#c3c6ca', cw: 0.3 }) + windArrows(pj, zf, windFrom, INK, '겨울') + (summer ? windArrows(pj, zf, summer.deg, '#8a7a2c', '여름') : '') },
      { ko: '조망', en: 'VIEWS', sub: [`열린 방향 ${V.picks.map((r) => F.dir8(r.az)).join(' · ')}`, '눈높이 12m(약 4층) · 지형·건물 가림'], flat: true, draw: (pj, zf) => { let s = flatPlane(pj, zf); const pts = V.rays.map((r) => pj(r.end[0], r.end[1], zf)); s += `<path d="M${pts.map(P2).join('L')}Z" fill="#d9dadc" fill-opacity=".7" stroke="#8d9399" stroke-width=".5"/>`; for (const r of V.picks) for (const da of [-12, 12]) { const a = (r.az + da) * Math.PI / 180, e = [c[0] + Math.sin(a) * R * 0.95, c[1] + Math.cos(a) * R * 0.95]; const P0 = pj(c[0], c[1], zf), P1 = pj(e[0], e[1], zf); s += `<line x1="${P0[0]}" y1="${P0[1]}" x2="${P1[0]}" y2="${P1[1]}" stroke="${INK}" stroke-width=".9"/>`; } const q = pj(c[0], c[1], zf); return s + `<circle cx="${q[0]}" cy="${q[1]}" r="3" fill="${RED}"/>`; } },
      { ko: '배치 후보', en: 'SITE PLACEMENT', sub: ['점선: 대지 경계', '빗금: 대지 안 경사 10% 미만(배치 유리)'], flat: true, draw: (pj, zf) => { let s = flatPlane(pj, zf); if (site) { s += `<path d="M${site.map(([x, y]) => P2(pj(x, y, zf))).join('L')}Z" fill="none" stroke="${INK}" stroke-width="1.2" stroke-dasharray="5 3"/>`; const [x0, y0, x1, y1] = AP.Plan.bbox(site); const st = Math.max(1, Math.min(x1 - x0, y1 - y0) / 12); for (let x = x0 + st / 2; x < x1; x += st) for (let y = y0 + st / 2; y < y1; y += st) { if (!F.inside([x, y], site)) continue; const [i, j] = cellIJ(x, y); if (T.cell[j][i].slope >= 10) continue; const a = pj(x - st / 2, y - st / 2, zf), b = pj(x + st / 2, y + st / 2, zf); s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${INK}" stroke-width=".5"/>`; } } return s; } },
    ];
    // 위에서 아래 순서로 놓되, 아래 판부터 그려 위 판이 덮게
    const stackOut = [];
    stack.forEach((L, i) => {
      const cy = layerY(i), pj = proj(stackX, cy, kS, L.flat ? 0 : ex), zf = G.lo;
      const right = pj(R, -R, L.flat ? G.lo : G.at(R, -R));
      stackOut.push({ g: `<g>${L.flat ? '' : sides(pj, 4, false)}${L.draw(pj, zf)}</g>`, tag: tag(right[1], right[0] + 6, L.ko, L.en, L.sub) });
    });
    // 안내선(가운데 대지 → 본 덩어리)
    const pjM = proj(stackX, mainY, kM, ex);
    const cTop = proj(stackX, layerY(0), kS, ex)(c[0], c[1], G.at(c[0], c[1])), cMain = pjM(c[0], c[1], G.at(c[0], c[1]));
    out += `<line x1="${cTop[0]}" y1="${cTop[1]}" x2="${cMain[0]}" y2="${cMain[1]}" stroke="${RED}" stroke-width=".8" stroke-dasharray="2 4"/>`;
    for (const cn of [[-R, -R], [R, -R], [R, R], [-R, R]]) { const a = proj(stackX, layerY(5), kS, 0)(cn[0], cn[1], G.lo), b = pjM(cn[0], cn[1], G.at(cn[0], cn[1])); out += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#9aa0a6" stroke-width=".5" stroke-dasharray="2 3"/>`; }
    for (const L of stackOut.slice().reverse()) out += L.g;
    for (const L of stackOut) out += L.tag;

    /* 본 덩어리 */
    out += sides(pjM, thickM, true) + surface(pjM, { fill: (i, j, cl) => { const sh = Math.round(250 - Math.max(0, Math.min(1, (cl.gx + cl.gy) * 0.8 + 0.2)) * 10); return `rgb(${sh},${sh},${sh - 2})`; } });
    out += sitePath(pjM, `fill="${RED}" fill-opacity=".3" stroke="${RED}" stroke-width="1.6"`);
    // 등고선 표고 글자(굵은 등고선 몇 개)
    {
      let lab = 0;
      for (let L = Math.ceil(G.lo / (iv * 5)) * iv * 5; L <= G.hi && lab < 6; L += iv * 5) {
        for (let j = Math.floor(G.n / 3); j < G.n && lab < 6; j += 7) {
          let found = false;
          for (let i = 1; i < G.n; i++) { const z0 = G.Z[j][i - 1], z1 = G.Z[j][i]; if ((z0 - L) * (z1 - L) < 0) { const t = (L - z0) / (z1 - z0), x = -R + (i - 1 + t) * G.step, y = -R + j * G.step, q = pjM(x, y, L); out += `<text x="${q[0].toFixed(1)}" y="${(q[1] - 2).toFixed(1)}" font-size="8" fill="${INK}" text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="2">${L}m</text>`; lab++; found = true; break; } }
          if (found) break;
        }
      }
    }
    // 지층 이름(왼쪽)
    {
      const e = [-R, R * 0.2], top = pjM(e[0], e[1], G.at(e[0], e[1])), bot = pjM(e[0], e[1], G.lo);
      const ys = [top[1] + 2, top[1] + 4 + (bot[1] + thickM - top[1] - 4) * 0.15, top[1] + 4 + (bot[1] + thickM - top[1]) * 0.62];
      [['표토', '(얇은 층)'], ['자갈 · 퇴적층', ''], ['기반암', '(개념 단면)']].forEach(([a, b], i) => { out += `<line x1="${top[0] - 4}" y1="${ys[i]}" x2="14" y2="${ys[i]}" stroke="${INK}" stroke-width=".5"/><text x="14" y="${ys[i] - 4}" font-size="10" font-weight="700" fill="${INK}">${a}</text>${b ? `<text x="14" y="${ys[i] + 11}" font-size="8.5" fill="${MUTE}">${b}</text>` : ''}`; });
    }
    const compass = (x, y, r = 14) => { const d = [-C30, -S30]; return `<g><circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${INK}" stroke-width=".7"/><line x1="${x - d[0] * r * 0.7}" y1="${y - d[1] * r * 0.7}" x2="${x + d[0] * r * 0.9}" y2="${y + d[1] * r * 0.9}" stroke="${INK}" stroke-width="1.2" marker-end="url(#tr-ar)"/><text x="${x + d[0] * r * 1.5}" y="${y + d[1] * r * 1.5}" font-size="9" font-weight="700" text-anchor="middle">N</text></g>`; };
    { const q = pjM(R, -R, G.lo); out += compass(q[0] + 40, q[1] + thickM - 10); }
    out += `<text x="${W - 330}" y="${mainY - 10}" font-size="13" font-weight="700" fill="${INK}">대지 지형</text><text x="${W - 330}" y="${mainY + 6}" font-size="9.5" fill="${MUTE}">범위 ${fmt(2 * R, 0)}m 사방 · 높이 ${fmt(ex, 1)}배 과장</text><text x="${W - 330}" y="${mainY + 20}" font-size="9.5" fill="${MUTE}">공개 표고(약 30m 격자) 기준 — 실측 지형과 다를 수 있음</text>`;

    /* 하위 다이어그램 3개 */
    const subs = [
      { t: '하위 다이어그램 01 · 일조와 향', s: '동지 정오 해가 비추는 사면(밝을수록 유리)', draw: (pj) => {
        const ll = p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null; const sun = ll ? AP.M3.sun(`${new Date().getFullYear()}-12-22`, 12.5, ll[1], ll[0]) : { altitude: 29, azimuth: 180 };
        const al = sun.altitude * Math.PI / 180, az = sun.azimuth * Math.PI / 180, sv = [Math.sin(az) * Math.cos(al), Math.cos(az) * Math.cos(al), Math.sin(al)];
        return surface(pj, { cline: '#9ea2a7', cw: 0.35, fill: (i, j, cl) => { const nz = 1 / Math.hypot(cl.gx, cl.gy, 1), d = (-cl.gx * sv[0] - cl.gy * sv[1] + sv[2]) * nz; const v = Math.round(150 + Math.max(0, Math.min(1, d)) * 105); return `rgb(${v},${v},${Math.round(v * 0.93)})`; } }) + sitePath(pj, `fill="none" stroke="${RED}" stroke-width="1.2"`);
      } },
      { t: '하위 다이어그램 02 · 배수와 집수', s: '물이 모이는 골짜기 · 저지대 주의', draw: (pj) => surface(pj, { cline: '#b9bcc0', cw: 0.3, fill: (i, j) => { const a = Math.max(T.acc[j][i], T.acc[j + 1][i + 1]); return a > accMax * 0.08 ? '#cfe0ee' : a > accMax * 0.02 ? '#e9f1f7' : '#fff'; } }) + drain(pj, { col: '#1f4e79' }) + sitePath(pj, `fill="none" stroke="${RED}" stroke-width="1.2"`) },
      { t: '하위 다이어그램 03 · 이동 경로', s: '도로 위계 · 역 방향 · 차량·보행 진입', draw: (pj) => {
        let s = surface(pj, { cline: '#c3c6ca', cw: 0.3 });
        const RD = AP.SiteInfo.ROAD, osm = D.osm;
        if (osm) for (const r of osm.roads) for (const seg of cutLines(r.pts)) s += `<path d="M${seg.map(([x, y]) => P2(pj(x, y, G.at(x, y)))).join('L')}" fill="none" stroke="${INK}" stroke-width="${RD[r.hw].rank <= 4 ? 1.8 : 0.7}" ${RD[r.hw].rank >= 7 ? 'stroke-dasharray="3 2"' : ''}/>`;
        if (A.st) { const a = Math.atan2(A.st.p[0] - c[0], A.st.p[1] - c[1]), e = [c[0] + Math.sin(a) * R * 0.9, c[1] + Math.cos(a) * R * 0.9]; s += arrow(pj(c[0], c[1], G.at(c[0], c[1])), pj(e[0], e[1], G.at(e[0], e[1])), `stroke="${RED}" stroke-width="1.4" stroke-dasharray="4 3"`); }
        if (A.veh) s += arrow(pj(A.veh.from[0], A.veh.from[1], G.at(A.veh.from[0], A.veh.from[1])), pj(A.veh.to[0], A.veh.to[1], G.at(A.veh.to[0], A.veh.to[1])), `stroke="#d35400" stroke-width="1.8"`);
        return s + sitePath(pj, `fill="${RED}" fill-opacity=".35" stroke="${RED}" stroke-width="1.2"`);
      } },
    ];
    subs.forEach((S, i) => {
      const cx = 60 + 165 + i * 370 * (W - 120) / 1110, cy = subTop + planeSub / 2 + relief * ex * kSub;
      const pj = proj(cx, cy, kSub, ex);
      out += sides(pj, 28, false) + S.draw(pj);
      const by = cy + planeSub / 2 + 28 + 26;
      out += `<text x="${cx - 165}" y="${by}" font-size="11" font-weight="700" fill="${INK}">${esc(S.t)}</text><text x="${cx - 165}" y="${by + 14}" font-size="9.5" fill="${MUTE}">${esc(S.s)}</text>`;
      const q = pj(R, -R, G.lo); out += compass(q[0] + 14, q[1] + 10, 9);
    });

    const defs = `<defs>
      <marker id="tr-ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="${INK}"/></marker>
      <pattern id="tr-dot" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#f3f1ec"/><circle cx="1.5" cy="1.5" r=".7" fill="#7d7a72"/><circle cx="4.5" cy="4.2" r=".5" fill="#7d7a72"/></pattern>
      <pattern id="tr-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="7" height="7" fill="#fafaf8"/><line x1="0" y1="0" x2="0" y2="7" stroke="#9a9a96" stroke-width=".6"/></pattern>
    </defs>`;
    const head = `<rect x="40" y="36" width="250" height="40" fill="${INK}"/><text x="54" y="64" font-size="22" font-weight="700" fill="#fff">지형 매핑 · 대지 전략</text>
      <text x="40" y="100" font-size="12" fill="${MUTE}">${esc(p.name || '')} · ${esc(p.site.address || '')}${AP.SiteGeo ? esc(AP.SiteGeo.label(p)) : ''} · TERRAIN MAPPING &amp; SITE STRATEGIES</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.round(H)}" font-family="Pretendard, 'Noto Sans KR', sans-serif" class="si-svg sl-svg">${defs}<rect width="${W}" height="${Math.round(H)}" fill="#fff"/>${head}${out}</svg>`;
  }

  return { svg, analyse, views };
})();
