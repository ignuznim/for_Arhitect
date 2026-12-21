/* 도식(SVG) 공용 도구 — 대지 분석 · 주차 계획 · 평면 구성 탭이 함께 쓴다 */
window.AP = window.AP || {};

AP.Fig = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 1) => (n == null || n === '' || !isFinite(n) ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d }));
  const r1 = (v) => Math.round(v * 10) / 10;

  /* 링(점 배열) → SVG path. fy: y를 뒤집을지(북쪽이 위) */
  const path = (ring, close = true) => ring.length ? 'M' + ring.map(([x, y]) => `${r1(x)} ${r1(-y)}`).join('L') + (close ? 'Z' : '') : '';

  /* 축척 막대 — 길이(m)를 보기 좋은 값으로 */
  function niceLen(span) {
    const target = span / 5;
    const p = 10 ** Math.floor(Math.log10(target));
    return [1, 2, 5, 10].map((k) => k * p).find((v) => v >= target) || target;
  }
  function scaleBar(x, y, span, unit = 1, fs = span / 60) {
    const L = niceLen(span), h = fs / 4;
    return `<g class="fx-scale" font-size="${r1(fs)}">
      <rect x="${r1(x)}" y="${r1(y)}" width="${r1(L / 2)}" height="${r1(h)}" fill="#111"/>
      <rect x="${r1(x + L / 2)}" y="${r1(y)}" width="${r1(L / 2)}" height="${r1(h)}" fill="#fff" stroke="#111" stroke-width="${r1(h / 4)}"/>
      <text x="${r1(x)}" y="${r1(y - h)}" fill="#111">0</text>
      <text x="${r1(x + L)}" y="${r1(y - h)}" text-anchor="end" fill="#111">${fmt(L * unit, 1)}m</text></g>`;
  }
  function north(x, y, size) {
    const s = size;
    return `<g class="fx-north" transform="translate(${r1(x)} ${r1(y)})">
      <circle r="${r1(s * 0.62)}" fill="#fff" stroke="#111" stroke-width="${r1(s / 30)}"/>
      <path d="M0 ${r1(-s * 0.5)}L${r1(s * 0.22)} ${r1(s * 0.32)}L0 ${r1(s * 0.16)}Z" fill="#111"/>
      <path d="M0 ${r1(-s * 0.5)}L${r1(-s * 0.22)} ${r1(s * 0.32)}L0 ${r1(s * 0.16)}Z" fill="#fff" stroke="#111" stroke-width="${r1(s / 40)}"/>
      <text y="${r1(-s * 0.7)}" text-anchor="middle" font-size="${r1(s * 0.38)}" font-weight="700" fill="#111">N</text></g>`;
  }
  /* 화살표(끝 표시) 정의 */
  const defs = (id = 'fx') => `<defs>
    <marker id="${id}-ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="context-stroke"/></marker>
    <pattern id="${id}-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#9aa0a6" stroke-width="1.2"/></pattern>
    <pattern id="${id}-hatch2" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#c0392b" stroke-width="0.8" opacity=".6"/></pattern>
  </defs>`;

  /* SVG 문자열 → PNG(Blob) */
  async function png(svg, width = 2400) {
    const m = svg.match(/viewBox="([-\d.\s]+)"/);
    const vb = m ? m[1].trim().split(/\s+/).map(Number) : [0, 0, 1000, 1000];
    const w = width, h = Math.round(width * vb[3] / vb[2]);
    let src = svg.replace(/<svg /, `<svg width="${w}" height="${h}" `);
    if (!/xmlns=/.test(src)) src = src.replace(/<svg /, '<svg xmlns="http://www.w3.org/2000/svg" ');
    const url = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml' }));
    try {
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('그림을 만들지 못했습니다.')); i.src = url; });
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(im, 0, 0, w, h);
      return await new Promise((res) => cv.toBlob(res, 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }
  function save(name, blobOrText, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type }));
    a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    a.style.display = 'none'; document.body.appendChild(a); // 문서에 붙여야 파일 이름이 지켜지는 브라우저가 있음
    a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  const standalone = (svg) => (/xmlns=/.test(svg) ? svg : svg.replace(/<svg /, '<svg xmlns="http://www.w3.org/2000/svg" '));

  /* 기하 */
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function polyDist(p, ring, close = true) {
    let d = Infinity;
    const n = ring.length;
    for (let i = 0; i < (close ? n : n - 1); i++) d = Math.min(d, segDist(p, ring[i], ring[(i + 1) % n]));
    return d;
  }
  function inside([x, y], ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  const area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
  const centroid = (r) => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; };
  /* 방위(도, 북=0 시계방향) → 8방위 이름 */
  const DIR8 = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
  const dir8 = (deg) => DIR8[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
  const bearing = (from, to) => (Math.atan2(to[0] - from[0], to[1] - from[1]) * 180 / Math.PI + 360) % 360;

  return { esc, fmt, path, scaleBar, north, defs, png, save, standalone, niceLen, dist, segDist, polyDist, inside, area, centroid, dir8, bearing };
})();
