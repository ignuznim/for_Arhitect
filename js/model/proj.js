/* 좌표 변환: WGS84 경위도 ↔ 국내 TM 좌표계(GRS80)
 * 수치지형도는 보통 EPSG:5186(중부원점, GRS80)으로 제공된다.
 * 경위도(WGS84)와 GRS80 타원체 차이는 무시할 수준이라 같은 타원체로 계산한다. */
window.AP = window.AP || {};

AP.Proj = (() => {
  const a = 6378137, f = 1 / 298.257222101;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const e4 = e2 * e2, e6 = e4 * e2;
  const d2r = Math.PI / 180;

  const CRS = {
    '5186': { name: 'EPSG:5186 중부원점(GRS80)', lon0: 127, lat0: 38, k0: 1, fe: 200000, fn: 600000 },
    '5185': { name: 'EPSG:5185 서부원점(GRS80)', lon0: 125, lat0: 38, k0: 1, fe: 200000, fn: 600000 },
    '5187': { name: 'EPSG:5187 동부원점(GRS80)', lon0: 129, lat0: 38, k0: 1, fe: 200000, fn: 600000 },
    '5188': { name: 'EPSG:5188 동해(울릉)원점(GRS80)', lon0: 131, lat0: 38, k0: 1, fe: 200000, fn: 600000 },
    '5179': { name: 'EPSG:5179 UTM-K(GRS80)', lon0: 127.5, lat0: 38, k0: 0.9996, fe: 1000000, fn: 2000000 },
  };

  const M = (phi) => a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi
    - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi)
    - (35 * e6 / 3072) * Math.sin(6 * phi));

  function forward(lon, lat, code = '5186') {
    const c = CRS[code];
    const phi = lat * d2r, lam = lon * d2r, lam0 = c.lon0 * d2r;
    const s = Math.sin(phi), co = Math.cos(phi), t = Math.tan(phi);
    const N = a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep2 * co * co, A = (lam - lam0) * co;
    const x = c.fe + c.k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const y = c.fn + c.k0 * (M(phi) - M(c.lat0 * d2r) + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    return [x, y];
  }

  function inverse(x, y, code = '5186') {
    const c = CRS[code];
    const M1 = M(c.lat0 * d2r) + (y - c.fn) / c.k0;
    const mu = M1 / (a * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256));
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const s = Math.sin(p1), co = Math.cos(p1), t = Math.tan(p1);
    const C1 = ep2 * co * co, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = a * (1 - e2) / Math.pow(1 - e2 * s * s, 1.5);
    const D = (x - c.fe) / (N1 * c.k0);
    const phi = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lam = c.lon0 * d2r + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / co;
    return [lam / d2r, phi / d2r];
  }

  /* 좌표값 범위로 좌표계를 추정(5186 계열 / 5179) */
  function guess(x, y) {
    if (x > 700000 && y > 1300000) return '5179';
    if (x < 130000) return '5185';
    if (x > 280000 && x < 450000) return '5187';
    return '5186';
  }

  return { CRS, forward, inverse, guess };
})();
