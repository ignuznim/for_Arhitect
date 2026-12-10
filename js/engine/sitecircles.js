/* 대지 분석 — 원형 지도 6종(2×3)
 *  같은 바탕 지도(물·녹지·도로·건물)를 원으로 잘라:
 *  대지 위치 / 도로·연결 / 태양 궤적 / 건물·빈터(figure-ground) / 도보권 / 건물 용도
 */
window.AP = window.AP || {};

AP.SiteCircles = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const INK = '#23272d', MUTE = '#6b7177', RED = '#d64541';
  const GREEN = /^(grass|forest|meadow|cemetery|recreation_ground|wood|park|garden|playground|pitch)$/;
  const USE_PASTEL = { det: '#f6c9c4', apt: '#f3b6b0', nb: '#f8e3a3', off: '#b9d4ee', com: '#f2c6de', pub: '#c8e6c1', cul: '#d8cdee', ind: '#d9d4c8', etc: '#e4e4e4', none: '#e9e9e9' };

  function svg(p, A, D, opt = {}) {
    const osm = D && D.osm;
    if (!osm) return '';
    const si = p.si || {};
    const R = Math.max(200, Math.min(600, +si.circR || 450));
    const W = 1200, cr = 165, colX = [W / 2 - 380, W / 2, W / 2 + 380], rowY = [300, 720];
    const k = cr / R;
    const RD = AP.SiteInfo.ROAD;
    const c0 = A.cen;
    const blds = ((D.d3 && D.d3.buildings) || []).map((b) => ({ ...b, c: F.centroid(b.ring) })).filter((b) => F.dist(b.c, c0) < R + 60);
    const useId = (u) => (AP.M3.USES.some((x) => x.id === u) ? u : AP.M3.useOf(u));
    let uid = 0;

    function circle(cx, cy, title, en, overlay, o = {}) {
      const id = `sc-${++uid}`;
      const pr = (q) => [cx + (q[0] - c0[0]) * k, cy - (q[1] - c0[1]) * k];
      const path = (pts, close = true) => pts.map((q, i) => { const [x, y] = pr(q); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }).join('') + (close ? 'Z' : '');
      const near = (pts) => pts.some((q) => F.dist(q, c0) < R * 1.4);
      let base = `<rect x="${cx - cr}" y="${cy - cr}" width="${2 * cr}" height="${2 * cr}" fill="${o.fg ? '#fff' : '#fbfbf9'}"/>`;
      if (!o.fg) {
        for (const l of osm.landuse) if (GREEN.test(l.kind) && near(l.ring)) base += `<path d="${path(l.ring)}" fill="#dcebd3"/>`;
        for (const x of osm.parks) if (near(x.ring)) base += `<path d="${path(x.ring)}" fill="#cfe5c4"/>`;
      }
      for (const w of osm.water) if (near(w.pts)) base += w.area ? `<path d="${path(w.pts)}" fill="${o.fg ? '#e8e8e8' : '#cde6f3'}"/>` : `<path d="${path(w.pts, false)}" fill="none" stroke="${o.fg ? '#e8e8e8' : '#a9d2e8'}" stroke-width="3"/>`;
      if (o.fg) for (const b of blds) base += `<path d="${path(b.ring)}" fill="${INK}"/>`;
      else for (const b of blds) base += `<path d="${path(b.ring)}" fill="${o.use ? USE_PASTEL[useId(b.use)] || '#e4e4e4' : '#e6e6e4'}" stroke="${o.use ? '#fff' : 'none'}" stroke-width=".4"/>`;
      if (!o.fg) for (const r of osm.roads) if (RD[r.hw].rank <= 8) base += `<path d="${path(r.pts, false)}" fill="none" stroke="#c9ccd0" stroke-width="${RD[r.hw].rank <= 4 ? 1.6 : 0.7}" stroke-linecap="round"/>`;
      const ov = overlay ? overlay(pr, path) : '';
      return `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${cr}"/></clipPath>
        <g clip-path="url(#${id})">${base}${ov}</g>
        <circle cx="${cx}" cy="${cy}" r="${cr}" fill="none" stroke="#8d9399" stroke-width="1.2"/>
        <text x="${cx}" y="${cy + cr + 30}" font-size="14" font-weight="700" text-anchor="middle" fill="${INK}">${esc(title)}</text>
        <text x="${cx}" y="${cy + cr + 46}" font-size="9.5" text-anchor="middle" fill="${MUTE}" letter-spacing=".06em">${esc(en)}</text>
        ${o.note ? `<text x="${cx}" y="${cy + cr + 62}" font-size="10" text-anchor="middle" fill="#4a5058">${esc(o.note)}</text>` : ''}`;
    }
    const site = (path, fill = RED, op = 1) => `<path d="${path(A.site.ring)}" fill="${fill}" fill-opacity="${op}" stroke="${fill}" stroke-width="1.2"/>`;
    const ringAt = (pr, r, st) => { const [x, y] = pr(c0); return `<circle cx="${x}" cy="${y}" r="${r * k}" ${st}/>`; };

    let out = '';
    // 1 대지 위치
    out += circle(colX[0], rowY[0], '대지 위치', 'SITE LOCATION', (pr, path) => ringAt(pr, R * 0.55, 'fill="#8fb3e3" fill-opacity=".35" stroke="none"') + site(path) + (() => { const [x, y] = pr(c0); return `<circle cx="${x}" cy="${y}" r="5" fill="${RED}" stroke="#fff" stroke-width="1.5"/>`; })(),
      { note: `${p.site.address || ''}`.slice(0, 26) });
    // 2 도로·연결
    out += circle(colX[1], rowY[0], '도로 · 연결', 'ROADS & CONNECTIVITY', (pr, path) => {
      let s = '';
      for (const r of osm.roads.slice().sort((a, b) => RD[b.hw].rank - RD[a.hw].rank)) { const rk = RD[r.hw].rank; if (rk > 7) continue; s += `<path d="${path(r.pts, false)}" fill="none" stroke="${rk <= 3 ? '#e0603a' : rk <= 5 ? '#f0a04b' : '#f6c58c'}" stroke-width="${rk <= 3 ? 3.2 : rk <= 5 ? 2 : 1}" stroke-linecap="round"/>`; }
      const [sx, sy] = pr(c0);
      const tg = [...(A.stations || []).slice(0, 3), ...(A.stops || []).slice(0, 4)];
      for (const t of tg) { const a = Math.atan2(t.p[0] - c0[0], t.p[1] - c0[1]); const L = Math.min(F.dist(t.p, c0), R * 1.1) * k; s += `<line x1="${sx}" y1="${sy}" x2="${sx + Math.sin(a) * L}" y2="${sy - Math.cos(a) * L}" stroke="#f2b84b" stroke-width="1" marker-end="url(#sc-ar)"/>`; }
      for (const t of (A.stations || []).slice(0, 3)) { const [x, y] = pr(t.p); s += `<circle cx="${x}" cy="${y}" r="5" fill="#fff" stroke="${INK}" stroke-width="1.6"/>`; }
      return s + site(path);
    }, { note: A.st ? `${A.st.name}${/역$/.test(A.st.name) ? '' : '역'} ${fmt(A.st.d, 0)}m · 정류장 500m 안 ${A.stops500 || 0}곳` : '' });
    // 3 태양 궤적
    out += circle(colX[2], rowY[0], '태양 궤적', 'SUN PATH', (pr, path) => {
      const ll = p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null;
      const [x0, y0] = pr(c0);
      let s = `<path d="M${x0 - cr} ${y0}A${cr} ${cr} 0 0 0 ${x0 + cr} ${y0}Z" fill="#ffd54f" fill-opacity=".28"/><text x="${x0}" y="${y0 + cr - 10}" font-size="10" font-weight="700" text-anchor="middle" fill="#b07a00">S</text><text x="${x0}" y="${y0 - cr + 18}" font-size="10" font-weight="700" text-anchor="middle" fill="#8d9399">N</text>`;
      if (ll) {
        const Y = new Date().getFullYear();
        for (const [dt, w] of [[`${Y}-06-21`, 2.4], [`${Y}-03-20`, 1.4], [`${Y}-12-22`, 2.4]]) {
          const pts = [];
          for (let h = 4; h <= 20; h += 0.25) { const sn = AP.M3.sun(dt, h, ll[1], ll[0]); if (sn.altitude > 0) { const rr = cr * 0.95 * (90 - sn.altitude) / 90, a = sn.azimuth * Math.PI / 180; pts.push([x0 + Math.sin(a) * rr, y0 - Math.cos(a) * rr]); } }
          if (pts.length > 1) s += `<path d="M${pts.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}" fill="none" stroke="#e8a317" stroke-width="${w}" ${w < 2 ? 'stroke-dasharray="5 4"' : ''} marker-end="url(#sc-ar2)"/>`;
        }
        const sn = AP.M3.sun(`${Y}-06-21`, 12.5, ll[1], ll[0]), rr = cr * 0.95 * (90 - sn.altitude) / 90, a = sn.azimuth * Math.PI / 180;
        s += `<circle cx="${x0 + Math.sin(a) * rr}" cy="${y0 - Math.cos(a) * rr}" r="9" fill="#ffcf3f" stroke="#e8a317"/>`;
      }
      return s + site(path, INK, 0.9);
    }, { note: '하지 · 춘추분(점선) · 동지' });
    // 4 건물·빈터
    const builtPct = (() => { let a = 0; for (const b of blds) if (F.dist(b.c, c0) < R) a += Math.abs(F.area(b.ring)); return a / (Math.PI * R * R) * 100; })();
    out += circle(colX[0], rowY[1], '건물 · 빈터', 'BUILT VS UNBUILT', (pr, path) => site(path, RED, 0.9), { fg: true, note: blds.length ? `건폐 비율 약 ${fmt(builtPct, 0)}% (원 안)` : '건물 자료 없음(3D 탭에서 불러오기)' });
    // 5 도보권
    out += circle(colX[1], rowY[1], '도보권', 'WALKING RADIUS', (pr, path) => {
      const mx = Math.max(3, Math.floor(R * 0.92 / 80)), mins = [Math.max(1, Math.round(mx / 3)), Math.round(mx * 2 / 3), mx];
      let s = '';
      mins.slice().reverse().forEach((m, i) => { s += ringAt(pr, m * 80, `fill="${['#f4b6c2', '#ef9aac', '#e87890'][2 - i]}" fill-opacity=".28" stroke="#e05a77" stroke-width=".8"`); });
      const [x, y] = pr(c0);
      mins.forEach((m) => { s += `<text x="${x}" y="${y - m * 80 * k + 12}" font-size="9" font-weight="700" text-anchor="middle" fill="#9c2a44">${m}분</text>`; });
      return s + `<circle cx="${x}" cy="${y}" r="5" fill="${RED}" stroke="#fff" stroke-width="1.5"/>`;
    }, { note: '분당 80m 직선거리 기준' });
    // 6 건물 용도
    const usesHere = [...new Set(blds.map((b) => useId(b.use)))].filter((u) => u !== 'none');
    out += circle(colX[2], rowY[1], '건물 용도', 'BUILDING USE', (pr, path) => site(path, INK, 0.9), { use: true, note: usesHere.length ? usesHere.slice(0, 4).map((u) => (AP.M3.USES.find((x) => x.id === u) || {}).name).join(' · ') : '용도 자료 없음' });
    // 용도 범례
    const lg = usesHere.slice(0, 8);
    const lgY = rowY[1] + cr + 86;
    if (lg.length) out += `<text x="60" y="${lgY + 10}" font-size="10" font-weight="700" fill="${INK}">건물 용도</text>` + lg.map((u, i) => `<rect x="${130 + i * 128}" y="${lgY}" width="12" height="12" fill="${USE_PASTEL[u]}"/><text x="${148 + i * 128}" y="${lgY + 10}" font-size="10" fill="${INK}">${esc((AP.M3.USES.find((x) => x.id === u) || {}).name || u)}</text>`).join('');

    const H = rowY[1] + cr + 120;
    const defs = `<defs><marker id="sc-ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#f2b84b"/></marker><marker id="sc-ar2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#e8a317"/></marker></defs>`;
    const head = `<text x="60" y="64" font-size="20" font-weight="700" fill="${INK}">${esc(p.site.address || p.name || '')} — 대지 분석</text><text x="60" y="86" font-size="11" fill="${MUTE}">ARCHITECTURAL SITE ANALYSIS · 대지 중심 반경 ${fmt(R, 0)}m · 북쪽이 위</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Pretendard, 'Noto Sans KR', sans-serif" class="si-svg sl-svg">${defs}<rect width="${W}" height="${H}" fill="#fff"/>${head}${out}</svg>`;
  }

  return { svg };
})();
