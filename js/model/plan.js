/* 계획설계 계산: 매스 스터디 · 정북방향 일조 사선 · 동지 일영
 * 좌표는 대지 3D 모형과 같은 원점 기준 m(x = 동, y = 북). 화면과 분리해 계산만 한다.
 */
window.AP = window.AP || {};

AP.Plan = (() => {
  const signed = (r) => { let s = 0; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  const area = (r) => Math.abs(signed(r));
  const open = (r) => (r.length > 3 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r.slice());
  const ccw = (r) => { const o = open(r); return signed(o) < 0 ? o.reverse() : o; };
  const centroid = (r) => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; };
  function inside(pt, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i], b = r[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }

  /* 안쪽으로 d(m) 들인 다각형. 오목한 대지에서 꼬이면 무게중심 쪽으로 줄인 다각형을 쓴다 */
  function inset(ring, d) {
    const r = ccw(ring), n = r.length;
    if (!d) return r;
    const lines = r.map((a, i) => {
      const b = r[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L, ny = dx / L;
      return { p: [a[0] + nx * d, a[1] + ny * d], v: [dx, dy] };
    });
    const out = [];
    for (let i = 0; i < n; i++) {
      const A = lines[(i - 1 + n) % n], B = lines[i];
      const den = A.v[0] * B.v[1] - A.v[1] * B.v[0];
      if (Math.abs(den) < 1e-9) { out.push(B.p); continue; }
      const t = ((B.p[0] - A.p[0]) * B.v[1] - (B.p[1] - A.p[1]) * B.v[0]) / den;
      out.push([A.p[0] + A.v[0] * t, A.p[1] + A.v[1] * t]);
    }
    const ok = signed(out) > 0 && out.every((q) => inside(q, r));
    if (ok) return out;
    return scaleTo(r, Math.max(0, area(r) - perimeter(r) * d));
  }
  const perimeter = (r) => r.reduce((s, a, i) => s + Math.hypot(r[(i + 1) % r.length][0] - a[0], r[(i + 1) % r.length][1] - a[1]), 0);
  function scaleTo(ring, target) {
    const a = area(ring);
    if (!(a > 0) || a <= target) return ring;
    const k = Math.sqrt(target / a), c = centroid(ring);
    return ring.map(([x, y]) => [c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k]);
  }
  function rect(w, d, cx = 0, cy = 0, rotDeg = 0) {
    const a = rotDeg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
  }

  /* 점에서 정북(+y)으로 대지 경계까지 거리 */
  function northDist(x, y, ring) {
    let best = Infinity;
    for (let i = 0, n = ring.length; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      if ((a[0] > x) === (b[0] > x)) continue;
      const yi = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
      if (yi >= y - 1e-9 && yi - y < best) best = yi - y;
    }
    return best;
  }
  /* 정북 경계에서 d(m) 떨어진 곳의 허용 높이(건축법 시행령 제86조) */
  const sunH = (d, sl) => (d < sl.near ? 0 : Math.max(sl.h, d / sl.ratio));

  /* 매스: 바닥 다각형을 격자로 나눠 층마다 허용 높이 안의 칸만 남긴다(일조 사선·높이 제한 계단형) */
  function mass(o) {
    const step = o.step || 0.5, fh = o.fh || 3.3, sl = o.sunlight;
    const fp = ccw(o.footprint);
    const [x0, y0, x1, y1] = bbox(fp);
    const cells = [];
    for (let iy = Math.floor(y0 / step); iy * step < y1; iy++) for (let ix = Math.floor(x0 / step); ix * step < x1; ix++) {
      const cx = (ix + 0.5) * step, cy = (iy + 0.5) * step;
      if (!inside([cx, cy], fp)) continue;
      let hmax = o.hLimit > 0 ? o.hLimit : Infinity;
      if (sl && o.parcel) hmax = Math.min(hmax, sunH(northDist(cx, cy, o.parcel) - step / 2, sl));
      cells.push({ ix, iy, hmax });
    }
    const cellA = step * step, floors = [];
    let gfa = 0;
    const maxF = Math.min(o.floors || 99, 99);
    for (let k = 1; k <= maxF; k++) {
      const top = k * fh;
      let act = cells.filter((c) => c.hmax >= top - 1e-6);
      if (!act.length) break;
      let a = act.length * cellA, last = false;
      if (o.maxGfa && gfa + a > o.maxGfa + 1e-6) {
        // 남은 연면적만큼 남쪽부터 채운 부분 층(셋백 층)
        const n = Math.floor((o.maxGfa - gfa) / cellA + 1e-9);
        if (!floors.length) { act = act.slice(0, Math.max(n, 0)); }
        else {
          if (n * cellA < Math.max(10, a * 0.1)) break;
          act = act.slice().sort((p, q) => p.iy - q.iy || p.ix - q.ix).slice(0, n);
        }
        if (!act.length) break;
        a = act.length * cellA; last = true;
      }
      gfa += a;
      floors.push({ k, z0: (k - 1) * fh, top, area: a, boxes: boxes(act, step), partial: last });
      if (last) break;
    }
    const ba = floors.length ? floors[0].area : 0;
    return { floors, ba, gfa, height: floors.length ? floors[floors.length - 1].top : 0, step, footArea: cells.length * cellA, clipped: cells.some((c) => c.hmax < (floors.length ? floors[floors.length - 1].top : 0)) };
  }
  /* 칸을 행별 구간으로 묶고, 같은 구간이 이어지는 행은 하나의 직사각형으로 합침 */
  function boxes(cells, step) {
    const rows = new Map();
    for (const c of cells) { if (!rows.has(c.iy)) rows.set(c.iy, []); rows.get(c.iy).push(c.ix); }
    const ys = [...rows.keys()].sort((a, b) => a - b);
    const open = new Map(), out = [];
    let prev = null;
    for (const iy of ys) {
      const xs = rows.get(iy).sort((a, b) => a - b);
      const runs = [];
      for (let i = 0; i < xs.length;) { let j = i; while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++; runs.push([xs[i], xs[j]]); i = j + 1; }
      const now = new Map();
      for (const [a, b] of runs) {
        const k = a + ':' + b, o = prev === iy - 1 ? open.get(k) : null;
        if (o) { o[3] = iy; now.set(k, o); } else { const r = [a, b, iy, iy]; out.push(r); now.set(k, r); }
      }
      open.clear(); for (const [k, v] of now) open.set(k, v);
      prev = iy;
    }
    return out.map(([a, b, c, d]) => [a * step, (b + 1) * step, c * step, (d + 1) * step]);
  }
  function bbox(r) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of r) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    return [x0, y0, x1, y1];
  }

  /* 일조 사선 허용 높이 면(대지 안 격자) */
  function envelope(parcel, sl, hLimit, step = 1, cap = 60) {
    const r = ccw(parcel), [x0, y0, x1, y1] = bbox(r);
    const nx = Math.ceil((x1 - x0) / step) + 1, ny = Math.ceil((y1 - y0) / step) + 1;
    const pos = [], idx = [], id = new Int32Array(nx * ny).fill(-1);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * step, y = y0 + j * step;
      if (!inside([x, y], r)) continue;
      let h = sl ? sunH(northDist(x, y, r), sl) : cap;
      if (hLimit > 0) h = Math.min(h, hLimit);
      id[j * nx + i] = pos.length / 3;
      pos.push(x, y, Math.min(h, cap));
    }
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = id[j * nx + i], b = id[j * nx + i + 1], c = id[(j + 1) * nx + i + 1], d = id[(j + 1) * nx + i];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      idx.push(a, b, c, a, c, d);
    }
    return { positions: pos, index: idx };
  }

  /* ── 일영(그림자 시간) ─────────────────────────
   * 각 건물을 각기둥으로 보고, 시각별 그림자 = 바닥 다각형과 평행이동 다각형의 볼록 껍질.
   * 지형은 평지로 가정. 격자 칸마다 그림자에 든 시간을 더한다. */
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function fillConvex(poly, R, cell, nx, mask) {
    const [, y0, , y1] = bbox(poly);
    const j0 = Math.max(0, Math.floor((y0 + R) / cell)), j1 = Math.min(nx - 1, Math.floor((y1 + R) / cell));
    for (let j = j0; j <= j1; j++) {
      const y = j * cell - R + cell / 2;
      let a = Infinity, b = -Infinity;
      for (let i = 0, n = poly.length; i < n; i++) {
        const p = poly[i], q = poly[(i + 1) % n];
        if ((p[1] > y) === (q[1] > y)) continue;
        const x = p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]);
        if (x < a) a = x; if (x > b) b = x;
      }
      if (a > b) continue;
      const i0 = Math.max(0, Math.ceil((a + R) / cell - 0.5)), i1 = Math.min(nx - 1, Math.floor((b + R) / cell - 0.5));
      for (let i = i0; i <= i1; i++) mask[j * nx + i] = 1;
    }
  }
  function shadowHours(o) {
    const { prisms, R, cell } = o, from = o.from ?? 9, to = o.to ?? 15, step = o.step || 0.5;
    const nx = Math.ceil(2 * R / cell);
    const hours = new Float32Array(nx * nx), mask = new Uint8Array(nx * nx);
    let samples = 0;
    for (let t = from + step / 2; t < to; t += step) {
      const s = AP.M3.sun(o.date, t, o.lat, o.lon);
      if (s.altitude <= 1) continue;
      samples++;
      const L = 1 / Math.tan(s.altitude * Math.PI / 180), az = s.azimuth * Math.PI / 180;
      const ux = -Math.sin(az) * L, uy = -Math.cos(az) * L;
      mask.fill(0);
      for (const pr of prisms) {
        if (!(pr.h > 0)) continue;
        const dx = ux * (pr.h - (pr.z || 0)), dy = uy * (pr.h - (pr.z || 0));
        const pts = pr.ring.concat(pr.ring.map(([x, y]) => [x + dx, y + dy]));
        fillConvex(hull(pts), R, cell, nx, mask);
      }
      for (let i = 0; i < mask.length; i++) if (mask[i]) hours[i] += step;
    }
    return { hours, nx, cell, R, samples };
  }

  return { area, ccw, centroid, inside, inset, scaleTo, rect, northDist, sunH, mass, envelope, shadowHours, hull, bbox };
})();
