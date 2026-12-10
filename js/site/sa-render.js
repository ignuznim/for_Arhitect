/* 대지 분석 스튜디오 — 그래픽 (SVG 벡터, PNG·PDF 모두 같은 SVG에서 나온다)
 *  원칙: 같은 바탕 자료·같은 좌표(대지 중심 로컬 미터, 북쪽 위)·같은 범위 E를 모든 화면이 공유한다.
 *        표현은 역할(role) → 기호(선·면·패턴·점) 표로만 정한다. 색은 분석 계열(카테고리)별 한 가지 기준색에서 단계로 만든다.
 *  화면 유형: plan(정사각 평면 카드) · circle(원형 카드) · grid(원형 2×3/3×3) · iso(분해 등각 레이어) · terrain(지형 분석) · compare · panel(A판 보드)
 *  글자는 모두 data-tid를 달아 사용자가 고칠 수 있다(opts.text[tid]).
 */
window.AP = window.AP || {};

AP.SARender = (() => {
  const G = AP.SAGeo, AN = () => AP.SAAnalyses;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const n1 = (v) => (Math.round(v * 10) / 10).toString();
  const FONT = "Pretendard, 'Pretendard Variable', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', Helvetica, Arial, sans-serif";

  /* ── 색 ── */
  const hex = (c) => { const m = c.replace('#', ''); const v = m.length === 3 ? m.split('').map((x) => x + x).join('') : m; return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
  const toHex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const A = hex(a), B = hex(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
  const tint = (c, t) => mix(c, '#ffffff', t), shade = (c, t) => mix(c, '#000000', t);

  /* 기본 테마 — 채도 낮은 파스텔 */
  const DEF = {
    paper: '#ffffff', ground: '#f7f6f3', ink: '#26282b', mute: '#7b7e82', faint: '#b9b7b2',
    site: '#c8463a', siteInk: '#2b2b2b',
    cat: { arch: '#ad9f8a', trans: '#cc7a52', land: '#8fa982', hydro: '#7fa3bd', topo: '#6b7075', sun: '#d9a93f', walk: '#c48aa6', wind: '#8796ad', view: '#7d8ea3', noise: '#b07a72', com: '#b5838f', plan: '#8d8bb0', use: '#ad9f8a', site: '#c8463a' },
    use: { res: '#efd5b8', com: '#efb9a8', off: '#b8cde0', pub: '#cbbcdf', edu: '#efe1a2', cul: '#dcbad2', ind: '#cbc5b6', etc: '#e3e0da' },
    lineScale: 1, opacity: 1, fontScale: 1, labels: true, emph: {},
  };
  function theme(o = {}) {
    const t = JSON.parse(JSON.stringify(DEF));
    if (o.cat) Object.assign(t.cat, o.cat);
    if (o.use) Object.assign(t.use, o.use);
    for (const k of ['paper', 'ground', 'ink', 'site', 'siteInk', 'lineScale', 'opacity', 'fontScale', 'labels']) if (o[k] != null) t[k] = o[k];
    t.emph = o.emph || {};
    if (o.cat && o.cat.site) t.site = o.cat.site;
    return t;
  }

  /* ── 기호 표: role → { fill, stroke, sw, dash, op(면), gop(묶음 투명도), pat, real(실폭), mk(점 모양), r, arrow } ── */
  function sym(role, T) {
    const C = T.cat, ink = T.ink, S = T.site;
    const c = (k, t = 0) => (t >= 0 ? tint(C[k], t) : shade(C[k], -t));
    const [grp] = role.split('.');
    const catOf = { ov: 'site', com: 'com', pl: 'plan', flow: 'trans', pt: 'trans', heat: role.split('.')[1], loc: 'site', ctx: 'arch', fig: 'arch', use: 'use', road: 'trans', tr: 'trans', acc: 'trans', ts: 'trans', walk: 'walk', topo: 'topo', slope: 'topo', hyd: 'hydro', land: 'land', sun: 'sun', wind: 'wind', view: 'view', noise: 'noise', pot: 'site', str: 'arch' }[grp];
    const e = T.emph[catOf] || 1;
    const R = {
      site: { fill: S, op: 0.92, stroke: T.siteInk, sw: 1.1 },
      'loc.ring': { stroke: ink, sw: 0.5, dash: '2 3' },
      'loc.lm': { mk: 'circle', r: 3, fill: '#fff', stroke: ink, sw: 1 },
      'loc.st': { mk: 'station', r: 4.6, fill: '#fff', stroke: ink, sw: 1.5 },
      'ctx.h1': { fill: c('arch', 0.72) }, 'ctx.h2': { fill: c('arch', 0.5) }, 'ctx.h3': { fill: c('arch', 0.25) }, 'ctx.h4': { fill: c('arch', -0.08) },
      'ctx.hx': { fill: '#fff', pat: ['hatch', c('arch', 0.3)], stroke: c('arch', 0.3), sw: 0.4 },
      'ctx.contour': { stroke: c('topo', 0.55), sw: 0.4 },
      'fig.bld': { fill: '#1e1f21' },
      'fig.open': { fill: '#fff', pat: ['hatch', '#8e8a83'], stroke: '#8e8a83', sw: 0.45 },
      'fig.green': { fill: '#fff', pat: ['dots', c('land', -0.1)], stroke: c('land', 0.2), sw: 0.35 },
      'use.unk': { fill: '#fff', pat: ['hatch', '#c9c6c0'], stroke: '#c9c6c0', sw: 0.35 },
      'road.r1': { stroke: c('trans', -0.12), sw: 2.2, real: true, cap: 'round' }, 'road.r2': { stroke: c('trans', 0.05), sw: 1.4, real: true, cap: 'round' },
      'road.r3': { stroke: c('trans', 0.5), sw: 0.7, real: true, cap: 'round' }, 'road.ped': { stroke: c('trans', 0.35), sw: 0.9, dash: '3 2' },
      'road.foot': { stroke: c('trans', 0.25), sw: 0.55, dash: '1.4 1.8' },
      'road.x1': { mk: 'circle', r: 3.2, fill: '#fff', stroke: c('trans', -0.25), sw: 1.1 }, 'road.x2': { mk: 'circle', r: 1.5, fill: c('trans', -0.1) },
      'tr.st': { mk: 'station', r: 4.8, fill: '#fff', stroke: ink, sw: 1.5 }, 'tr.bus': { mk: 'square', r: 2.2, fill: '#fff', stroke: ink, sw: 0.8 },
      'acc.veh': { stroke: ink, sw: 2.2, arrow: true }, 'acc.ped': { stroke: S, sw: 2.4, arrow: true }, 'acc.pedpath': { stroke: S, sw: 1.3, dash: '4 2.5' },
      'ts.major': { stroke: c('trans', -0.15), sw: 3.4, cap: 'round' }, 'ts.minor': { stroke: c('trans', 0.15), sw: 1.6, cap: 'round' },
      'ts.rail': { stroke: ink, sw: 1.8, dash: '7 2' }, 'ts.railu': { stroke: ink, sw: 0.9, dash: '2 2.5' },
      'ts.tod': { fill: c('trans', 0.78), op: 0.55, stroke: c('trans', 0.1), sw: 0.6, dash: '3 2' },
      'walk.a0': { stroke: c('walk', 0.35), real: true, sw: 6, cap: 'round', gop: 0.55 }, 'walk.a1': { stroke: c('walk', 0.6), real: true, sw: 6, cap: 'round', gop: 0.55 }, 'walk.a2': { stroke: c('walk', 0.8), real: true, sw: 6, cap: 'round', gop: 0.6 },
      'walk.n0': { stroke: c('walk', -0.3), sw: 1.2 }, 'walk.n1': { stroke: c('walk', -0.05), sw: 0.9 }, 'walk.n2': { stroke: c('walk', 0.3), sw: 0.7 },
      'walk.ring': { stroke: c('walk', -0.2), sw: 0.55, dash: '2 3' }, 'walk.poi': { mk: 'circle', r: 2.6, fill: c('walk', -0.35) },
      'topo.s1': { fill: c('topo', 0.9), gop: 1 }, 'topo.s2': { fill: c('topo', 0.83) }, 'topo.s3': { fill: c('topo', 0.75) },
      'topo.c': { stroke: c('topo', 0.25), sw: 0.42 }, 'topo.idx': { stroke: c('topo', -0.2), sw: 0.95 },
      'topo.ridge': { stroke: c('topo', -0.35), sw: 0.9, dash: '7 2 1.2 2' }, 'topo.valley': { stroke: c('hydro', -0.2), sw: 0.9, dash: '1.2 2' },
      'topo.spot': { mk: 'cross', r: 3, stroke: ink, sw: 0.8 },
      'slope.c1': { fill: '#fff' }, 'slope.c2': { fill: c('topo', 0.82) }, 'slope.c3': { fill: c('topo', 0.64) }, 'slope.c4': { fill: c('topo', 0.42) }, 'slope.c5': { fill: c('topo', 0.16) },
      'slope.ct': { stroke: '#fff', sw: 0.45, op: 0.9 }, 'slope.dir': { stroke: c('topo', -0.4), sw: 0.6, arrow: true, small: true },
      'slope.lim': { stroke: S, sw: 1.1, dash: '4 2' },
      'hyd.body': { fill: c('hydro', 0.72), pat: ['wave', c('hydro', 0.2)], stroke: c('hydro', 0.1), sw: 0.5 },
      'hyd.river': { stroke: c('hydro', 0.25), sw: 1.4, real: true, cap: 'round' }, 'hyd.culvert': { stroke: c('hydro', 0.1), sw: 0.9, dash: '3 2' },
      'hyd.flow1': { stroke: c('hydro', -0.3), sw: 1.4, cap: 'round' }, 'hyd.flow2': { stroke: c('hydro', -0.05), sw: 0.6, cap: 'round' },
      'hyd.dir': { stroke: c('hydro', -0.35), sw: 0.9, arrow: true, small: true }, 'hyd.low': { fill: c('hydro', 0.82), pat: ['hatch', c('hydro', 0)], op: 0.9 },
      'hyd.site': { stroke: c('hydro', -0.4), sw: 2.2, arrow: true },
      'land.park': { fill: c('land', 0.62), pat: ['dots', c('land', -0.15)], stroke: c('land', 0), sw: 0.45 },
      'land.forest': { fill: c('land', 0.45), pat: ['tree', c('land', -0.3)], stroke: c('land', -0.1), sw: 0.45 },
      'land.grass': { fill: c('land', 0.78), pat: ['grass', c('land', -0.05)] }, 'land.sport': { fill: c('land', 0.72), pat: ['hatch', c('land', 0.1)] },
      'land.farm': { fill: c('land', 0.85), pat: ['lines', c('land', 0.25)] }, 'land.wet': { fill: c('hydro', 0.8), pat: ['grass', c('land', -0.1)] },
      'land.tree': { mk: 'circle', r: 1.9, fill: c('land', -0.25), op: 0.85 }, 'land.row': { stroke: c('land', -0.25), sw: 2.2, dash: '0.1 3', cap: 'round' },
      'land.link': { stroke: c('land', -0.35), sw: 1.4, dash: '5 3' }, 'land.siteLink': { stroke: c('land', -0.35), sw: 1.8, arrow: true },
      'sun.alt': { stroke: c('sun', -0.2), sw: 0.5, dash: '2 3' }, 'sun.horizon': { stroke: c('sun', -0.25), sw: 0.7 }, 'sun.tick': { stroke: c('sun', -0.25), sw: 0.6 },
      'sun.summer': { stroke: c('sun', -0.15), sw: 2.2, cap: 'round' }, 'sun.equinox': { stroke: c('sun', 0.05), sw: 1.4, dash: '5 3', cap: 'round' }, 'sun.winter': { stroke: mix(C.sun, '#c0643a', 0.45), sw: 2.2, cap: 'round' },
      'sun.hour': { mk: 'circle', r: 1.7, fill: c('sun', -0.35) },
      'sun.sh9': { fill: 'none', stroke: '#9b9690', sw: 0.4, dash: '2 2' }, 'sun.sh12': { fill: ink, gop: 0.16 }, 'sun.sh15': { fill: 'none', stroke: '#9b9690', sw: 0.4, dash: '2 2' },
      'wind.w': { stroke: c('wind', -0.25), sw: 0.7, arrow: true, small: true, op: 0.85 }, 'wind.s': { stroke: c('wind', 0.35), sw: 0.7, arrow: true, small: true, op: 0.85 },
      'wind.wArrow': { stroke: c('wind', -0.4), sw: 3.2, arrow: true }, 'wind.sArrow': { stroke: c('wind', 0.15), sw: 3.2, arrow: true },
      'wind.shield': { fill: c('wind', 0.55), pat: ['hatch', c('wind', -0.3)], stroke: c('wind', -0.3), sw: 0.5 }, 'wind.rose': { fill: c('wind', 0) },
      'view.open': { fill: c('view', 0.78), op: 0.7, pat: ['hatch', c('view', 0.25)], stroke: c('view', -0.1), sw: 0.7 },
      'view.far': { stroke: c('view', -0.2), sw: 1.1, op: 0.65 }, 'view.axis': { stroke: c('view', -0.4), sw: 2, dash: '7 3', arrow: true },
      'view.block': { stroke: ink, sw: 3, op: 0.55 }, 'view.lm': { stroke: c('view', -0.3), sw: 0.7, dash: '1 2' },
      'noise.g1': { stroke: c('noise', 0.2), real: true, sw: 4, gop: 0.5, cap: 'round' }, 'noise.g2': { stroke: c('noise', 0.5), real: true, sw: 4, gop: 0.5, cap: 'round' }, 'noise.g3': { stroke: c('noise', 0.75), real: true, sw: 4, gop: 0.5, cap: 'round' },
      'noise.road': { stroke: ink, sw: 0.8 }, 'noise.rail': { stroke: ink, sw: 1.2, dash: '6 2' },
      'noise.e0': { stroke: c('noise', -0.35), sw: 4 }, 'noise.e1': { stroke: c('noise', 0), sw: 3 }, 'noise.e2': { stroke: c('noise', 0.4), sw: 2.2 },
      'pot.zone': { fill: tint(S, 0.86), pat: ['hatch', tint(S, 0.35)], stroke: S, sw: 1, dash: '4 2' }, 'pot.steep': { fill: 'none', pat: ['cross', c('topo', -0.2)] },
      'pot.edgeMajor': { stroke: c('trans', -0.2), sw: 4.2 }, 'pot.edge': { stroke: c('trans', 0.2), sw: 3 },
      'pot.rel': { stroke: ink, sw: 1, dash: '3 2', arrow: true }, 'pot.relG': { stroke: c('land', -0.35), sw: 1.2, dash: '3 2', arrow: true },
      'pot.dev': { fill: '#fff', pat: ['hatch', c('arch', -0.1)], stroke: c('arch', -0.1), sw: 0.6, dash: '3 2' },
      'str.ped': { stroke: S, sw: 3.4, arrow: true }, 'str.pedpath': { stroke: S, sw: 1.2, dash: '4 2.5' }, 'str.veh': { stroke: ink, sw: 3.2, arrow: true },
      'str.view': { stroke: c('view', -0.4), sw: 2.2, dash: '8 3', arrow: true }, 'str.green': { stroke: c('land', -0.35), sw: 2.8, arrow: true },
      'str.buffer': { stroke: c('noise', 0), sw: 7, op: 0.75 }, 'str.sun': { stroke: c('sun', 0), sw: 7, op: 0.75 }, 'str.wind': { stroke: c('wind', 0), sw: 7, op: 0.75 },
      'str.zone': { fill: tint(S, 0.88), pat: ['hatch', tint(S, 0.4)], stroke: S, sw: 0.9, dash: '4 2' },
      // 매스 스터디 · 동지 그늘(겹쳐 그리기)
      'ov.sh1': { fill: '#cdd6e4', gop: 0.8 }, 'ov.sh2': { fill: '#9fb1cd', gop: 0.8 }, 'ov.sh3': { fill: '#6c86b0', gop: 0.8 }, 'ov.sh4': { fill: '#3a5585', gop: 0.8 },
      'ov.env1': { fill: tint(S, 0.8), op: 0.55 }, 'ov.env2': { fill: tint(S, 0.88), op: 0.55 }, 'ov.env3': { fill: tint(S, 0.95), op: 0.55 },
      'ov.m1': { fill: '#ebe6df', stroke: '#ebe6df', sw: 0.2 }, 'ov.m2': { fill: '#d3ccc2', stroke: '#d3ccc2', sw: 0.2 }, 'ov.m3': { fill: '#aea598', stroke: '#aea598', sw: 0.2 }, 'ov.m4': { fill: '#7f776c', stroke: '#7f776c', sw: 0.2 },
      'ov.fp': { fill: 'none', stroke: S, sw: 1.4 },
      // 교통 · 상권 · 계획
      'pt.st': { mk: 'station', r: 4.6, fill: '#fff', stroke: ink, sw: 1.5 }, 'pt.bus': { mk: 'square', r: 2, fill: '#fff', stroke: ink, sw: 0.7 },
      'pt.iso': { stroke: ink, sw: 0.5, dash: '2 2' },
      'com.pt': { mk: 'circle', r: 1.2, fill: shade(C.com, 0.35), op: 0.8 }, 'com.peak': { mk: 'circle', r: 3.2, fill: '#fff', stroke: shade(C.com, 0.4), sw: 1.2 },
      'flow.road': { stroke: '#d8d5cf', sw: 0.5 }, 'flow.cnt': { mk: 'square', r: 3, fill: '#fff', stroke: ink, sw: 1 },
      'pl.dupa': { fill: tint(C.plan, 0.82), op: 0.75, pat: ['hatch', tint(C.plan, 0.2)], stroke: shade(C.plan, 0.15), sw: 0.9, dash: '5 2' },
      'pl.restrict': { fill: 'none', pat: ['cross', tint(C.plan, 0.1)], stroke: shade(C.plan, 0.25), sw: 0.9, dash: '2 2' },
      'pl.gb': { fill: tint(C.land, 0.6), op: 0.6, pat: ['grass', shade(C.land, 0.2)], stroke: shade(C.land, 0.3), sw: 0.8 },
      'pl.lu.res': { fill: '#efe3c8', op: 0.7 }, 'pl.lu.com': { fill: '#f0d2cc', op: 0.7 }, 'pl.lu.ind': { fill: '#ddd6e8', op: 0.7 }, 'pl.lu.pub': { fill: '#dbe6f2', op: 0.7 }, 'pl.lu.green': { fill: '#d7e8cc', op: 0.7 }, 'pl.lu.cons': { fill: '#fff', pat: ['hatch', '#c9b98a'], stroke: '#c9b98a', sw: 0.5 },
      'pl.dev': { mk: 'circle', r: 5, fill: '#fff', stroke: shade(C.plan, 0.3), sw: 1.6 }, 'pl.devArrow': { stroke: shade(C.plan, 0.3), sw: 1.2, dash: '4 2', arrow: true },
      'base.road': { stroke: '#cfccc6', sw: 3 }, 'base.green': { fill: tint(C.land, 0.72) }, 'base.water': { fill: tint(C.hydro, 0.7) },
    };
    let s = R[role];
    if (!s && grp === 'use') s = { fill: T.use[role.split('.')[1]] || '#e3e0da', stroke: '#ffffff', sw: 0.35 };
    // 히트맵 칸: heat.<범주>.<1~6>  — 옅은 색에서 진한 색으로(같은 색상 계열, 채도 낮게)
    if (!s && grp === 'heat') { const [, k2, lv] = role.split('.'); const base = C[k2] || C.trans, t = [0.9, 0.78, 0.62, 0.45, 0.25, 0][Math.max(0, Math.min(5, +lv - 1))]; s = { fill: +lv >= 6 ? shade(base, 0.15) : tint(base, t), gop: 0.85 }; }
    // 교통량 흐름 선: flow.<1~5> — 굵기는 추정 교통량 등급, 실제 폭 아님
    if (!s && grp === 'flow') { const lv = +role.split('.')[1]; s = { stroke: tint(C.trans, [0.6, 0.42, 0.25, 0.08, 0][lv - 1] ?? 0.5), sw: [1, 2, 3.4, 5, 7][lv - 1] || 1, cap: 'round' }; }
    if (!s) s = { stroke: ink, sw: 0.8 };
    s = { ...s };
    s.sw = (s.sw || 0) * T.lineScale * (e > 1 ? 1 + (e - 1) * 0.6 : e < 1 ? 0.85 : 1);
    if (e !== 1 && role !== 'site') { if (s.op != null) s.op = Math.min(1, s.op * e); if (s.gop != null) s.gop = Math.min(1, s.gop * e); if (e < 1) s.gop = (s.gop || 1) * e; }
    return s;
  }

  /* ── 패턴·화살표 정의 ── */
  function Defs(pid) {
    const pats = new Map(), marks = new Map();
    return {
      pat(kind, color, sc = 1) {
        const id = `${pid}p${pats.size}`, k = kind + color + sc;
        if (pats.has(k)) return `url(#${pats.get(k).id})`;
        const s = 5 * sc; let body = '', w = s, h = s;
        if (kind === 'hatch') body = `<path d="M0 ${s}L${s} 0M${-s / 2} ${s / 2}L${s / 2} ${-s / 2}M${s / 2} ${s * 1.5}L${s * 1.5} ${s / 2}" stroke="${color}" stroke-width="${0.55 * sc}"/>`;
        else if (kind === 'cross') body = `<path d="M0 ${s}L${s} 0M0 0L${s} ${s}" stroke="${color}" stroke-width="${0.5 * sc}"/>`;
        else if (kind === 'lines') body = `<path d="M0 ${s / 2}H${s}" stroke="${color}" stroke-width="${0.5 * sc}"/>`;
        else if (kind === 'dots') { w = h = s * 1.2; body = `<circle cx="${w / 4}" cy="${h / 4}" r="${0.55 * sc}" fill="${color}"/><circle cx="${w * 0.75}" cy="${h * 0.75}" r="${0.55 * sc}" fill="${color}"/>`; }
        else if (kind === 'grass') { w = h = s * 1.6; body = `<path d="M${w * 0.2} ${h * 0.35}v-${1.6 * sc}M${w * 0.32} ${h * 0.35}l${0.7 * sc} -${1.4 * sc}M${w * 0.7} ${h * 0.85}v-${1.6 * sc}M${w * 0.82} ${h * 0.85}l${0.7 * sc} -${1.4 * sc}" stroke="${color}" stroke-width="${0.45 * sc}" fill="none"/>`; }
        else if (kind === 'tree') { w = h = s * 1.8; body = `<circle cx="${w * 0.28}" cy="${h * 0.3}" r="${1.5 * sc}" fill="none" stroke="${color}" stroke-width="${0.45 * sc}"/><circle cx="${w * 0.78}" cy="${h * 0.78}" r="${1.2 * sc}" fill="none" stroke="${color}" stroke-width="${0.45 * sc}"/>`; }
        else if (kind === 'wave') { w = s * 2; h = s * 0.9; body = `<path d="M0 ${h / 2}q${w / 4} -${h / 2.4} ${w / 2} 0t${w / 2} 0" stroke="${color}" stroke-width="${0.45 * sc}" fill="none"/>`; }
        pats.set(k, { id, svg: `<pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse">${body}</pattern>` });
        return `url(#${id})`;
      },
      arrow(color, small) {
        const k = color + (small ? 's' : '');
        if (!marks.has(k)) { const id = `${pid}m${marks.size}`; marks.set(k, { id, svg: `<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="${small ? 5 : 4}" markerHeight="${small ? 5 : 4}" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="M0 0.8L10 5L0 9.2z" fill="${color}"/></marker>` }); }
        return `url(#${marks.get(k).id})`;
      },
      svg() { return [...pats.values(), ...marks.values()].map((x) => x.svg).join(''); },
    };
  }

  /* ── 공통 그리기 도구 ── */
  let SEQ = 0;
  function Ctx(opts) {
    const T = opts.T, pid = `sa${(++SEQ).toString(36)}`;
    const defs = Defs(pid), texts = opts.reg || [];
    const fs = (v) => v * T.fontScale;
    // 편집 가능한 글자
    function text(tid, def, x, y, a = {}) {
      const v = opts.text && opts.text[tid] != null ? opts.text[tid] : def;
      texts.push({ tid, def, v });
      if (v === '' || v == null) return '';
      const halo = a.halo ? ` paint-order="stroke" stroke="${a.halo === true ? '#fff' : a.halo}" stroke-width="${a.hw || 2.6}" stroke-linejoin="round"` : '';
      const tr = a.rot ? ` transform="rotate(${n1(a.rot)} ${n1(x)} ${n1(y)})"` : '';
      const ls = a.ls ? ` letter-spacing="${a.ls}"` : '';
      return `<text data-tid="${esc(tid)}" x="${n1(x)}" y="${n1(y)}" font-size="${n1(fs(a.fs || 10))}"${a.fw ? ` font-weight="${a.fw}"` : ''} fill="${a.fill || T.ink}"${a.anchor ? ` text-anchor="${a.anchor}"` : ''}${ls}${halo}${tr}${a.italic ? ' font-style="italic"' : ''}>${esc(v)}</text>`;
    }
    const tw = (s, size) => { let w = 0; for (const ch of String(s)) w += /[ㄱ-힝]/.test(ch) ? 1 : /[A-Z0-9]/.test(ch) ? 0.66 : 0.55; return w * fs(size); };
    const val = (tid, def) => (opts.text && opts.text[tid] != null ? opts.text[tid] : def);
    return { T, pid, defs, text, tw, texts, fs, val, uid: () => `${pid}u${(++SEQ).toString(36)}` };
  }

  /* 세계 좌표 도형 → 폴리라인(원·호 포함) */
  const circPts = (p, r, a0 = 0, a1 = 360, seg = 72) => { const out = []; const n = Math.max(8, Math.round(seg * (a1 - a0) / 360)); for (let i = 0; i <= n; i++) { const t = (a0 + (a1 - a0) * i / n) * Math.PI / 180; out.push([p[0] + Math.sin(t) * r, p[1] + Math.cos(t) * r]); } return out; };
  const dPath = (pts, pr, close) => { let s = ''; for (let i = 0; i < pts.length; i++) { const [x, y] = pr(pts[i]); s += (i ? 'L' : 'M') + n1(x) + ' ' + n1(y); } return s + (close ? 'Z' : ''); };
  /* 선을 지형 위에 올릴 때 촘촘하게 */
  const densify = (pts, step) => { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], d = G.dist(a, b), n = Math.ceil(d / step); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } return out; };

  /* 스타일 속성 문자열 */
  function attrs(C, s, kind, pxPerM, f) {
    let a = '';
    if (kind === 'area') {
      const fill = s.fill || 'none';
      a += ` fill="${s.pat && fill === 'none' ? C.defs.pat(s.pat[0], s.pat[1]) : fill}"`;
      if (s.op != null && s.op < 1) a += ` fill-opacity="${s.op}"`;
      if (s.stroke) a += ` stroke="${s.stroke}" stroke-width="${n1(Math.max(0.2, s.sw))}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''} stroke-linejoin="round"`;
    } else {
      let w = s.sw || 0.8;
      if (s.real && f && f.w) w = Math.max(w * (s.sw < 3 ? 0.5 : 0.2), f.w * pxPerM);
      a += ` fill="none" stroke="${s.stroke || C.T.ink}" stroke-width="${n1(Math.max(0.25, w))}" stroke-linecap="${s.cap || 'butt'}" stroke-linejoin="round"`;
      if (s.dash || (f && f.tunnel)) a += ` stroke-dasharray="${s.dash || '3 2'}"`;
      if (s.op != null && s.op < 1) a += ` stroke-opacity="${s.op}"`;
      if (f && f.tunnel) a += ' stroke-opacity="0.45"';
      if (s.arrow) a += ` marker-end="${C.defs.arrow(s.stroke || C.T.ink, s.small)}"`;
    }
    return a;
  }
  function marker(C, s, x, y, sc = 1) {
    const r = (s.r || 2.5) * sc, sw = n1((s.sw || 0.8) * sc);
    if (s.mk === 'station') return `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${sw}"/><circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r * 0.38)}" fill="${s.stroke}"/>`;
    if (s.mk === 'square') return `<rect x="${n1(x - r)}" y="${n1(y - r)}" width="${n1(2 * r)}" height="${n1(2 * r)}" fill="${s.fill || '#fff'}" stroke="${s.stroke || 'none'}" stroke-width="${sw}"/>`;
    if (s.mk === 'cross') return `<path d="M${n1(x - r)} ${n1(y)}H${n1(x + r)}M${n1(x)} ${n1(y - r)}V${n1(y + r)}" stroke="${s.stroke}" stroke-width="${sw}"/>`;
    return `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${s.fill || '#fff'}"${s.op ? ` fill-opacity="${s.op}"` : ''}${s.stroke ? ` stroke="${s.stroke}" stroke-width="${sw}"` : ''}/>`;
  }

  /* 바람장미 */
  function rose(C, f, pr, pxPerM) {
    const [cx, cy] = pr(f.p), R = f.r * pxPerM, tot = f.data.map((r) => r.reduce((a, b) => a + b, 0)), mx = Math.max(...tot, 1);
    const cols = [0.75, 0.5, 0.25, -0.1].map((t) => (t >= 0 ? tint(C.T.cat.wind, t) : shade(C.T.cat.wind, -t)));
    let s = `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(R)}" fill="#fff" fill-opacity=".85" stroke="${C.T.faint}" stroke-width=".5"/><circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(R / 2)}" fill="none" stroke="${C.T.faint}" stroke-width=".4" stroke-dasharray="1.5 2"/>`;
    f.data.forEach((seg, i) => {
      let acc = 0; const a = i * 22.5, w = 9;
      seg.forEach((v, k) => {
        if (!v) return; const r0 = acc / mx * R, r1 = (acc + v) / mx * R; acc += v;
        const p = (r, d) => [cx + Math.sin((a + d) * Math.PI / 180) * r, cy - Math.cos((a + d) * Math.PI / 180) * r];
        const q = [p(r0, -w), p(r1, -w), p(r1, w), p(r0, w)];
        s += `<path d="M${q.map((z) => z.map(n1).join(' ')).join('L')}Z" fill="${cols[k]}" stroke="#fff" stroke-width=".3"/>`;
      });
    });
    return s + C.text('wind.rose.n', 'N', cx, cy - R - 3, { fs: 8, anchor: 'middle', fw: 700 });
  }

  /* ── 한 분석의 도형 그리기 (공통: 평면·원형·등각 판) ──
   * pr: 세계→화면, pxPerM: 1m의 화면 길이(실폭 선용), clipE: 미리 자를 범위 */
  function drawFeats(C, res, hide, pr, pxPerM, clipE, opt = {}) {
    let geo = '', lbl = [];
    for (const L of res.layers) {
      if (hide && hide[L.id]) continue;
      let g = '';
      const gop = new Map();
      for (const f of L.feats) {
        const s = sym(f.role, C.T);
        let out = '';
        if (f.t === 'area') {
          const r = G.clipPoly(f.ring, clipE); if (!r) continue;
          const d = dPath(r, pr, true);
          out = `<path d="${d}"${attrs(C, s, 'area', pxPerM, f)}/>`;
          if (s.pat && s.fill && s.fill !== 'none') out += `<path d="${d}" fill="${C.defs.pat(s.pat[0], s.pat[1])}"${s.op != null ? ` fill-opacity="${s.op}"` : ''}/>`;
        } else if (f.t === 'line' || f.t === 'arrow' || f.t === 'circle' || f.t === 'arc') {
          const pts = f.t === 'circle' ? circPts(f.p, f.r) : f.t === 'arc' ? circPts(f.p, f.r, f.a0, f.a1) : f.pts;
          if (f.t === 'circle' && s.fill) { out = `<path d="${dPath(pts, pr, true)}"${attrs(C, s, 'area', pxPerM, f)}/>`; }
          else if (f.t === 'arrow') out = `<path d="${dPath(pts, pr)}"${attrs(C, { ...s, arrow: true }, 'line', pxPerM, f)}/>`;
          else for (const seg of (f.t === 'line' ? G.clipLine(pts, clipE) : [pts])) out += `<path d="${dPath(opt.drape ? opt.drape(seg) : seg, pr)}"${attrs(C, s, 'line', pxPerM, f)}/>`;
        } else if (f.t === 'pt') {
          if (Math.abs(f.p[0]) > clipE || Math.abs(f.p[1]) > clipE) continue;
          const [x, y] = pr(f.p); out = marker(C, s, x, y, opt.mkScale || 1);
        } else if (f.t === 'cells') {
          if (!f.runs.length) continue;
          let d = '';
          for (const [x, y, w, h] of f.runs) d += dPath([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], pr, true);
          out = `<path d="${d}" fill="${s.pat && (!s.fill || s.fill === 'none') ? C.defs.pat(s.pat[0], s.pat[1]) : s.fill}"${s.op ? ` fill-opacity="${s.op}"` : ''} stroke="${s.pat && s.fill && s.fill !== 'none' ? 'none' : s.fill && s.fill !== 'none' ? s.fill : 'none'}" stroke-width=".3"/>`;
          if (s.pat && s.fill && s.fill !== 'none') out += `<path d="${d}" fill="${C.defs.pat(s.pat[0], s.pat[1])}"/>`;
        } else if (f.t === 'rose') { out = rose(C, f, pr, pxPerM); }
        else if (f.t === 'label') { if (opt.labels !== false && C.T.labels) lbl.push(f); continue; }
        if (s.gop != null && s.gop < 1) { const k = s.gop + '|' + f.role; gop.set(k, (gop.get(k) || '') + out); } else g += out;
      }
      let gg = '';
      for (const [k, v] of gop) gg += `<g opacity="${k.split('|')[0]}">${v}</g>`;
      geo += `<g data-layer="${L.id}">${gg}${g}</g>`;
    }
    return { geo, lbl };
  }

  /* 라벨 배치(겹치면 옮기거나 생략) */
  const LBL = { 'lbl.mass': [10, 700], 'lbl.com': [9, 700], 'lbl.pl': [9, 700], 'lbl.flow': [8.5, 600], 'lbl.lm': [9.5, 600], 'lbl.st': [10, 700], 'lbl.road': [8, 500], 'lbl.contour': [7.5, 500], 'lbl.spot': [8.5, 600], 'lbl.water': [9, 500], 'lbl.green': [9, 500], 'lbl.walk': [8.5, 700], 'lbl.poi': [8.5, 500], 'lbl.ring': [8, 400], 'lbl.sun': [9, 700], 'lbl.sunh': [7.5, 500], 'lbl.sunalt': [7.5, 400], 'lbl.wind': [9, 700], 'lbl.view': [9, 700], 'lbl.rel': [8.5, 600], 'lbl.str': [10, 700] };
  function placeLabels(C, lbls, pr, box, sc = 1) {
    const placed = [], out = [];
    const hit = (b) => placed.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) || b[0] < box[0] || b[2] > box[2] || b[1] < box[1] || b[3] > box[3];
    const colorOf = (role) => ({ 'lbl.water': shade(C.T.cat.hydro, 0.35), 'lbl.green': shade(C.T.cat.land, 0.4), 'lbl.walk': shade(C.T.cat.walk, 0.35), 'lbl.sun': shade(C.T.cat.sun, 0.35), 'lbl.sunh': shade(C.T.cat.sun, 0.35), 'lbl.sunalt': shade(C.T.cat.sun, 0.2), 'lbl.wind': shade(C.T.cat.wind, 0.4), 'lbl.view': shade(C.T.cat.view, 0.4), 'lbl.contour': shade(C.T.cat.topo, 0.1), 'lbl.road': shade(C.T.cat.trans, 0.35) }[role] || C.T.ink);
    const pri = (f) => ({ 'lbl.mass': 0, 'lbl.st': 0, 'lbl.str': 0, 'lbl.wind': 1, 'lbl.view': 1, 'lbl.lm': 2, 'lbl.road': 3 }[f.role] ?? 4);
    for (const f of lbls.slice().sort((a, b) => pri(a) - pri(b))) {
      const [size, fw] = LBL[f.role] || [9, 500], fsz = size * sc;
      const txt = C.val(f.tid, f.text);
      const w = C.tw(txt, fsz) + 4, h = C.fs(fsz) + 3;
      if (f.path || f.along) {
        // 선을 따라(가장 긴 구간 가운데), 글자가 뒤집히지 않게
        const pts = (f.path || f.along).map(pr);
        let best = null;
        for (let i = 0; i < pts.length - 1; i++) { const L = G.dist(pts[i], pts[i + 1]); if (!best || L > best.L) best = { L, i }; }
        if (!best) continue;
        const a = pts[best.i], b = pts[best.i + 1], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        let ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        const bb = [m[0] - w / 2, m[1] - h / 2, m[0] + w / 2, m[1] + h / 2];
        if (f.path && best.L < w * 0.6) continue;
        if (hit(bb)) continue; placed.push(bb);
        out.push(C.text(f.tid, f.text, m[0], m[1] + C.fs(fsz) * 0.35, { fs: fsz, fw, anchor: 'middle', rot: ang, halo: true, fill: colorOf(f.role), ls: f.role === 'lbl.road' ? '0.06em' : null }));
        continue;
      }
      const [x, y] = pr(f.p);
      const cand = f.lead ? [[8, -8, 'start'], [8, 12, 'start'], [-8, -8, 'end'], [-8, 12, 'end'], [14, -16, 'start'], [-14, -16, 'end']] : [[0, -6, 'middle'], [0, 12, 'middle'], [8, 3, 'start'], [-8, 3, 'end']];
      let done = false;
      for (const [dx, dy, an] of cand) {
        const tx = x + dx * sc, ty = y + dy * sc;
        const x0 = an === 'start' ? tx - 2 : an === 'end' ? tx - w + 2 : tx - w / 2;
        const bb = [x0, ty - h + 2, x0 + w, ty + 3];
        if (hit(bb)) continue;
        placed.push(bb);
        if (f.lead) out.push(`<path d="M${n1(x)} ${n1(y)}L${n1(tx + (an === 'end' ? 2 : -2))} ${n1(ty - C.fs(fsz) * 0.35)}" stroke="${C.T.ink}" stroke-width=".4" fill="none"/>`);
        out.push(C.text(f.tid, f.text, tx, ty, { fs: fsz, fw, anchor: an, halo: true, fill: colorOf(f.role) }));
        done = true; break;
      }
      if (!done) C.texts.push({ tid: f.tid, def: f.text, v: f.text, hidden: true });
    }
    return out.join('');
  }

  /* ── 바탕 지도(모든 분석 공유) ── */
  function baseMap(C, ctx, kind, pr, pxPerM, E) {
    const T = C.T, osm = ctx.osm;
    if (kind === 'none') return '';
    const ghost = kind !== 'ctx' && kind !== 'topo';
    const fg = kind === 'fg';
    let s = '';
    const area = (ring, fill, extra = '') => { const r = G.clipPoly(ring, E * 1.02); return r ? `<path d="${dPath(r, pr, true)}" fill="${fill}"${extra}/>` : ''; };
    if (osm && !fg) {
      for (const g of osm.green) if (G.near(g.ring, E, 50)) s += area(g.ring, tint(T.cat.land, ghost ? 0.86 : g.cls === 'forest' ? 0.62 : 0.72));
      for (const w of osm.waterA) if (G.near(w.ring, E, 50)) s += area(w.ring, tint(T.cat.hydro, ghost ? 0.78 : 0.62));
      for (const w of osm.waterL) if (!w.tunnel && G.near(w.pts, E, 50)) for (const seg of G.clipLine(w.pts, E * 1.02)) s += `<path d="${dPath(seg, pr)}" fill="none" stroke="${tint(T.cat.hydro, ghost ? 0.7 : 0.45)}" stroke-width="${n1(Math.max(0.6, w.w * pxPerM))}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    if (fg && osm) for (const w of osm.waterA) if (G.near(w.ring, E, 50)) s += area(w.ring, '#eeeeec');
    // 도로: 가장자리선 + 흰 노면(실폭)
    if (osm && !fg) {
      const R = osm.roads.filter((r) => !r.tunnel && G.near(r.pts, E, 60)).sort((a, b) => b.r - a.r);
      const segs = R.map((r) => ({ r, segs: G.clipLine(r.pts, E * 1.03) }));
      let cas = '', top = '';
      for (const { r, segs: sg } of segs) for (const q of sg) {
        const d = dPath(q, pr), w = Math.max(r.r <= 5 ? 1.6 : 0.9, r.w * pxPerM);
        cas += `<path d="${d}" stroke-width="${n1(w + 1)}"/>`; top += `<path d="${d}" stroke-width="${n1(w)}"/>`;
      }
      s += `<g fill="none" stroke="${ghost ? '#dedbd5' : '#c9c5be'}" stroke-linecap="round" stroke-linejoin="round">${cas}</g><g fill="none" stroke="#ffffff" stroke-linecap="round" stroke-linejoin="round">${top}</g>`;
      if (kind === 'ctx') {
        for (const f of osm.foot) if (!f.tunnel && G.near(f.pts, E, 20)) for (const q of G.clipLine(f.pts, E * 1.02)) s += `<path d="${dPath(q, pr)}" fill="none" stroke="#bdb9b2" stroke-width=".45" stroke-dasharray="1.2 1.6"/>`;
        for (const r of osm.rail) if (G.near(r.pts, E, 20)) for (const q of G.clipLine(r.pts, E * 1.02)) s += r.tunnel ? `<path d="${dPath(q, pr)}" fill="none" stroke="#9b978f" stroke-width=".6" stroke-dasharray="2 2"/>` : `<path d="${dPath(q, pr)}" fill="none" stroke="#6f6b64" stroke-width="1.6"/><path d="${dPath(q, pr)}" fill="none" stroke="#fff" stroke-width=".8" stroke-dasharray="4 4"/>`;
      }
    }
    // 건물
    if (!fg && kind !== 'use') {
      const fill = kind === 'ctx' ? '#dcd8d1' : kind === 'topo' ? 'none' : '#e9e7e3', stroke = kind === 'topo' ? '#cfccc6' : 'none';
      let d = '';
      for (const b of ctx.blds) if (Math.abs(b.c[0]) < E + 30 && Math.abs(b.c[1]) < E + 30) { const r = G.clipPoly(b.ring, E * 1.02); if (r) d += dPath(r, pr, true); }
      if (d) s += `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width=".35"/>`;
    }
    return s;
  }

  /* 축척 막대(미터 → 화면) */
  function scaleBar(C, x, y, pxPerM, maxPx = 150) {
    const nice = [10, 20, 25, 50, 100, 200, 250, 500, 1000];
    let m = nice[0]; for (const v of nice) if (v * pxPerM <= maxPx) m = v;
    const L = m * pxPerM, h = 4;
    let s = `<g data-role="scale"><rect x="${n1(x)}" y="${n1(y)}" width="${n1(L / 2)}" height="${h}" fill="${C.T.ink}"/><rect x="${n1(x + L / 2)}" y="${n1(y)}" width="${n1(L / 2)}" height="${h}" fill="#fff" stroke="${C.T.ink}" stroke-width=".6"/>`;
    s += [0, m / 2, m].map((v, i) => `<text x="${n1(x + L * i / 2)}" y="${n1(y + h + 10)}" font-size="${n1(C.fs(7.5))}" text-anchor="middle" fill="${C.T.ink}">${v}${i === 2 ? 'm' : ''}</text>`).join('');
    return s + '</g>';
  }
  function northArrow(C, x, y, sz = 16) {
    return `<g data-role="north"><path d="M${n1(x)} ${n1(y - sz)}L${n1(x + sz * 0.32)} ${n1(y + sz * 0.5)}L${n1(x)} ${n1(y + sz * 0.22)}Z" fill="${C.T.ink}"/><path d="M${n1(x)} ${n1(y - sz)}L${n1(x - sz * 0.32)} ${n1(y + sz * 0.5)}L${n1(x)} ${n1(y + sz * 0.22)}Z" fill="#fff" stroke="${C.T.ink}" stroke-width=".7"/>${C.text('north.n', 'N', x, y - sz - 4, { fs: 9, fw: 700, anchor: 'middle' })}</g>`;
  }
  /* 근거 표시(실측·산출·추정·자료 부족) */
  const BASIS = { data: ['공간정보', 'DATA'], derived: ['자료 기반 산출', 'DERIVED'], model: ['추정 모형', 'ESTIMATE'] };
  function badge(C, res, x, y, anchor = 'start') {
    const none = res.status === 'none', partial = res.status === 'partial';
    const [ko] = none ? ['자료 부족'] : BASIS[res.basis] || BASIS.data;
    const txt = ko + (partial ? ' · 일부 자료 부족' : '');
    const w = C.tw(txt, 8) + 14, x0 = anchor === 'end' ? x - w : x;
    const col = none ? C.T.site : res.basis === 'model' ? '#9a7b3f' : C.T.mute;
    return `<g data-role="badge"><rect x="${n1(x0)}" y="${n1(y - 10)}" width="${n1(w)}" height="14" fill="none" stroke="${col}" stroke-width=".7" ${res.basis === 'model' && !none ? 'stroke-dasharray="2 1.5"' : ''}/><text x="${n1(x0 + w / 2)}" y="${n1(y)}" font-size="${n1(C.fs(8))}" text-anchor="middle" fill="${col}">${esc(txt)}</text></g>`;
  }
  /* 자료 부족 표시(지도 위) */
  function missingStamp(C, res, cx, cy, w) {
    const L = (res.missing || []).slice(0, 3);
    let s = `<rect x="${n1(cx - w / 2)}" y="${n1(cy - 34 - L.length * 7)}" width="${n1(w)}" height="${n1(60 + L.length * 14)}" fill="#fff" fill-opacity=".92" stroke="${C.T.site}" stroke-width=".8"/>`;
    s += `<text x="${n1(cx)}" y="${n1(cy - 14 - L.length * 7)}" font-size="${n1(C.fs(11))}" font-weight="700" text-anchor="middle" fill="${C.T.site}" letter-spacing=".08em">DATA NOT AVAILABLE</text>`;
    s += `<text x="${n1(cx)}" y="${n1(cy + 2 - L.length * 7)}" font-size="${n1(C.fs(9.5))}" text-anchor="middle" fill="${C.T.ink}">자료 부족 — 임의로 채우지 않음</text>`;
    L.forEach((m, i) => { s += `<text x="${n1(cx)}" y="${n1(cy + 18 + i * 14 - L.length * 7)}" font-size="${n1(C.fs(8.5))}" text-anchor="middle" fill="${C.T.mute}">필요: ${esc(m)}</text>`; });
    return s;
  }

  /* ── 지도 한 장(정사각 또는 원) ── */
  function mapView(C, ctx, an, res, o, x, y, size, shape) {
    const E = o.E, k = size / (2 * E), cx = x + size / 2, cy = y + size / 2;
    const pr = (q) => [cx + q[0] * k, cy - q[1] * k];
    const clipId = C.uid();
    const sc = Math.max(0.55, Math.min(1.15, size / 760));
    const clip = shape === 'circle' ? `<clipPath id="${clipId}"><circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(size / 2)}"/></clipPath>` : `<clipPath id="${clipId}"><rect x="${n1(x)}" y="${n1(y)}" width="${n1(size)}" height="${n1(size)}"/></clipPath>`;
    const baseKind = res.status === 'none' ? 'ghost' : res.base;
    let body = `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(size)}" height="${n1(size)}" fill="${baseKind === 'fg' ? '#ffffff' : C.T.ground}"/>`;
    body += baseMap(C, ctx, baseKind, pr, k, E);
    // 선 굵기를 지도 크기에 맞춤
    const T0 = C.T; C.T = { ...T0, lineScale: T0.lineScale * sc };
    const { geo, lbl } = drawFeats(C, res, o.hide && o.hide[an.id], pr, k, E * 1.02, { mkScale: sc });
    C.T = T0;
    body += geo;
    if (ctx.site && !(o.hide && o.hide[an.id] && o.hide[an.id].site) && !res.layers.some((l) => l.id === 'site')) body += `<path d="${dPath(ctx.site.ring, pr, true)}" fill="${C.T.site}" stroke="${C.T.siteInk}" stroke-width=".8"/>`;
    const labels = C.T.labels && o.labels !== false ? placeLabels(C, lbl, pr, [x + 4, y + 4, x + size - 4, y + size - 4], sc) : '';
    let out = `<defs>${clip}</defs><g clip-path="url(#${clipId})">${body}${labels}</g>`;
    if (res.status === 'none') out += missingStamp(C, res, cx, cy, Math.min(size * 0.86, 300));
    out += shape === 'circle' ? `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(size / 2)}" fill="none" stroke="${C.T.ink}" stroke-width=".7"/>` : `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(size)}" height="${n1(size)}" fill="none" stroke="${C.T.ink}" stroke-width=".7"/>`;
    // 좌표 눈금(100m)
    if (shape !== 'circle') {
      const st = E > 900 ? 200 : 100; let t = '';
      for (let v = -Math.floor(E / st) * st; v <= E; v += st) { const px = cx + v * k, py = cy - v * k; t += `M${n1(px)} ${n1(y)}v4M${n1(px)} ${n1(y + size)}v-4M${n1(x)} ${n1(py)}h4M${n1(x + size)} ${n1(py)}h-4`; }
      out += `<path d="${t}" stroke="${C.T.ink}" stroke-width=".5"/>`;
    }
    return { svg: out, k };
  }

  /* 범례 한 줄 견본 */
  function swatch(C, role, x, y, w = 22, h = 10) {
    const s = sym(role, C.T);
    if (s.mk) return marker(C, s, x + w / 2, y + h / 2, 0.9);
    if (role.startsWith('walk.a') || role.startsWith('noise.g') || role === 'base.road') return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${s.stroke}" fill-opacity="${s.gop || 1}"/>`;
    if (s.fill || s.pat) {
      const f = s.fill && s.fill !== 'none' ? s.fill : '#fff';
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${s.op ? ` fill-opacity="${s.op}"` : ''}/>${s.pat ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${C.defs.pat(s.pat[0], s.pat[1])}"/>` : ''}${s.stroke ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${s.stroke}" stroke-width="${n1(Math.min(1.2, s.sw))}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>` : ''}`;
    }
    const sw = Math.min(5, Math.max(0.6, s.sw));
    return `<path d="M${x} ${y + h / 2}H${x + w - (s.arrow ? 3 : 0)}" stroke="${s.stroke}" stroke-width="${n1(sw)}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}${s.op ? ` stroke-opacity="${s.op}"` : ''}${s.arrow ? ` marker-end="${C.defs.arrow(s.stroke, s.small)}"` : ''} fill="none"/>`;
  }
  function legend(C, an, res, x, y, w, cols = 2, fsz = 8.5) {
    const items = res.legend || []; let s = '';
    const cw = w / cols, rh = 16;
    items.forEach((it, i) => {
      const cx = x + (i % cols) * cw, cy = y + Math.floor(i / cols) * rh;
      s += swatch(C, it.role, cx, cy, 20, 9) + C.text(`lg.${an.id}.${it.role}`, it.ko, cx + 26, cy + 8, { fs: fsz, fill: C.T.ink });
    });
    return { svg: s, h: Math.ceil(items.length / cols) * rh };
  }
  const srcText = (ctx, res) => {
    const P = ctx.prov, out = [];
    for (const k of res.src || []) {
      if (k === 'site' && ctx.site) out.push(ctx.site.src);
      else if (P[k]) out.push(`${P[k].src}${P[k].at ? ' (' + String(P[k].at).slice(0, 10) + ')' : ''}`);
    }
    return [...new Set(out)].join(' · ');
  };

  /* ── 1) 평면 카드 ── */
  function plan(ctx, an, res, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const W = 900, M = 44, size = W - 2 * M;
    let s = '';
    s += C.text(`no.${an.id}`, String(an.no).padStart(2, '0'), M, 56, { fs: 26, fw: 300, fill: T.mute });
    s += C.text(`en.${an.id}`, an.en, M + 52, 46, { fs: 15, fw: 700, ls: '0.14em' });
    s += C.text(`ko.${an.id}`, an.ko, M + 52, 64, { fs: 11.5, fill: T.mute });
    s += badge(C, res, W - M, 50, 'end');
    const my = 84;
    const mv = mapView(C, ctx, an, res, o, M, my, size, 'square');
    s += mv.svg;
    let y = my + size + 16;
    s += northArrow(C, M + 10, y + 16, 12) + scaleBar(C, M + 32, y + 8, mv.k, 160);
    s += C.text(`scale.${an.id}`, `범위 ${Math.round(2 * o.E)} × ${Math.round(2 * o.E)}m · 대지 중심 · 북쪽 위`, W - M, y + 14, { fs: 8, fill: T.mute, anchor: 'end' });
    y += 40;
    s += `<path d="M${M} ${y}H${W - M}" stroke="${T.ink}" stroke-width=".6"/>`;
    const lg = legend(C, an, res, M, y + 12, size * 0.56, 2);
    s += lg.svg;
    // 핵심 수치
    const fx = M + size * 0.6; let fy = y + 20;
    for (const [i, [k2, v]] of (res.facts || []).entries()) {
      s += C.text(`fk.${an.id}.${i}`, k2, fx, fy, { fs: 8.5, fill: T.mute });
      const lines = wrap(String(v), 30);
      lines.forEach((ln, j) => { s += C.text(`fv.${an.id}.${i}.${j}`, ln, fx + 86, fy + j * 12, { fs: 8.5, fw: 600 }); });
      fy += Math.max(1, lines.length) * 12 + 4;
    }
    y = Math.max(y + 12 + lg.h, fy) + 8;
    for (const [i, nt] of (res.notes || []).entries()) for (const [j, ln] of wrap(nt, 92).entries()) { s += C.text(`nt.${an.id}.${i}.${j}`, (j ? '  ' : '· ') + ln, M, y, { fs: 7.8, fill: T.mute }); y += 11; }
    const src = srcText(ctx, res);
    if (src) for (const [j, ln] of wrap('출처: ' + src, 100).entries()) { s += C.text(`src.${an.id}.${j}`, ln, M, y + 4, { fs: 7.3, fill: T.faint }); y += 10; }
    const H = y + 24;
    return wrapSvg(C, W, H, s, T.paper);
  }
  const wrap = (t, n) => { const out = []; let cur = ''; for (const w of String(t).split(/(\s+)/)) { if ((cur + w).length > n && cur.trim()) { out.push(cur.trim()); cur = w.trimStart(); } else cur += w; } if (cur.trim()) out.push(cur.trim()); return out; };
  function wrapSvg(C, W, H, body, bg) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${n1(H)}" width="${W}" height="${n1(H)}" font-family="${FONT}" class="sa-svg"><defs>${C.defs.svg()}</defs><rect width="${W}" height="${n1(H)}" fill="${bg}"/>${body}</svg>`;
  }

  /* ── 2) 원형 카드(단독) ── */
  function circleCard(ctx, an, res, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const W = 620, D = 500, x = (W - D) / 2, y = 40;
    let s = circleTile(C, ctx, an, res, o, x, y, D);
    const lg = legend(C, an, res, 70, y + D + 92, W - 140, 2);
    s += lg.svg;
    const H = y + D + 92 + lg.h + 20;
    return wrapSvg(C, W, H, s, T.paper);
  }
  function circleTile(C, ctx, an, res, o, x, y, D, mini = false) {
    const mv = mapView(C, ctx, an, res, { ...o, labels: mini ? o.miniLabels : o.labels }, x, y, D, 'circle');
    let s = mv.svg;
    const cx = x + D / 2;
    s += C.text(`en.${an.id}`, an.en, cx, y + D + (mini ? 24 : 32), { fs: mini ? 11 : 14, fw: 700, anchor: 'middle', ls: '0.14em' });
    s += C.text(`ko.${an.id}`, an.ko, cx, y + D + (mini ? 39 : 50), { fs: mini ? 9 : 10.5, anchor: 'middle', fill: C.T.mute });
    if (res.status !== 'ok') s += C.text(`st.${an.id}`, res.status === 'none' ? '자료 부족' : res.basis === 'model' ? '추정 모형' : '일부 자료 부족', cx, y + D + (mini ? 52 : 66), { fs: 8, anchor: 'middle', fill: res.status === 'none' ? C.T.site : C.T.mute });
    else if (res.basis === 'model') s += C.text(`st.${an.id}`, '추정 모형', cx, y + D + (mini ? 52 : 66), { fs: 8, anchor: 'middle', fill: '#9a7b3f' });
    return s;
  }

  /* ── 3) 원형 그리드 ── */
  function grid(ctx, list, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const cols = o.cols || 3, rows = Math.ceil(list.length / cols);
    const W = 1200, gap = 46, D = Math.min(320, (W - 120 - gap * (cols - 1)) / cols);
    const x0 = (W - (cols * D + (cols - 1) * gap)) / 2, y0 = 150, rowH = D + 112;
    let s = C.text('grid.title', o.title || 'ARCHITECTURAL SITE ANALYSIS', 60, 62, { fs: 22, fw: 700, ls: '0.12em' });
    s += C.text('grid.sub', `${ctx.siteMeta.address || ''}${ctx.site ? ` · 대지 ${Math.round(ctx.site.area).toLocaleString()}㎡` : ''}`, 60, 86, { fs: 11.5, fill: T.mute });
    s += C.text('grid.note', `모든 원: 같은 중심(대지)·같은 축척 · 반경 ${Math.round(o.E)}m · 북쪽 위`, 60, 104, { fs: 9, fill: T.mute });
    let legendRows = 0;
    list.forEach(({ an, res }, i) => {
      const cx = x0 + (i % cols) * (D + gap), cy = y0 + Math.floor(i / cols) * rowH;
      s += circleTile(C, ctx, an, res, { ...o, labels: o.miniLabels !== false }, cx, cy, D, true);
      // 작은 범례(최대 4줄)
      const items = (res.legend || []).filter((it) => it.role !== 'site').slice(0, 3);
      items.forEach((it, j) => { const ly = cy + D + 64 + j * 13; s += swatch(C, it.role, cx + D / 2 - 70, ly - 8, 14, 7) + C.text(`glg.${an.id}.${it.role}`, it.ko, cx + D / 2 - 51, ly, { fs: 7.6, fill: T.ink }); });
      legendRows = Math.max(legendRows, items.length);
    });
    const yb = y0 + rows * rowH + 10;
    const k = D / (2 * o.E);
    s += northArrow(C, 74, yb + 18, 12) + scaleBar(C, 96, yb + 10, k, 120);
    s += C.text('grid.src', '출처: ' + [...new Set(list.map(({ res }) => srcText(ctx, res)).join(' · ').split(' · ').filter(Boolean))].join(' · '), 240, yb + 18, { fs: 7.5, fill: T.faint });
    return wrapSvg(C, W, yb + 46, s, T.paper);
  }

  /* ── 등각 투상 공통 ── */
  const C30 = Math.cos(Math.PI / 6), S30 = 0.5;
  const isoP = (ox, oy, k, zk) => (q, z = 0) => [ox + (q[0] - q[1]) * C30 * k, oy - (q[0] + q[1]) * S30 * k - z * zk];

  /* 지형 덩어리: 셀 면(음영) + 옆면 단면(표고 그대로) */
  function terrainBlock(C, g, pj, ex, z0, opt = {}) {
    const n = g.n, E = g.E, st = g.step, Z = g.Z, base = opt.base == null ? -8 : opt.base;
    const zf = (z) => (z - z0) * ex;
    let s = '';
    // 옆면(남·서 면이 보인다): 실제 표고 단면 + 포셰(빗금)
    const side = (pts) => {
      const top = pts.map((q) => pj(q, zf(g.at(q[0], q[1]))));
      const bot = pts.slice().reverse().map((q) => pj(q, base));
      return `M${top.map((p) => p.map(n1).join(' ')).join('L')}L${bot.map((p) => p.map(n1).join(' ')).join('L')}Z`;
    };
    const S1 = [], S2 = []; for (let i = 0; i < n; i++) { S1.push([-E + i * st, -E]); S2.push([-E, -E + i * st]); }
    const face = opt.face || '#f1efeb';
    for (const pts of [S1, S2]) { const d = side(pts); s += `<path d="${d}" fill="${face}" stroke="${C.T.ink}" stroke-width=".6" stroke-linejoin="round"/>${opt.poche !== false ? `<path d="${d}" fill="${C.defs.pat('hatch', C.T.faint)}"/>` : ''}`; }
    // 윗면 셀: 먼 곳(x+y 큰 쪽)부터
    const cells = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) cells.push([i, j]);
    cells.sort((a, b) => (b[0] + b[1]) - (a[0] + a[1]));
    // 같은 색끼리 묶되 그리는 순서(먼 곳→가까운 곳)를 지키기 위해 셀 단위로 그린다
    let top = '';
    for (const [i, j] of cells) {
      const x0 = -E + i * st, y0 = -E + j * st;
      const z00 = Z[j * n + i], z10 = Z[j * n + i + 1], z01 = Z[(j + 1) * n + i], z11 = Z[(j + 1) * n + i + 1];
      const col = opt.cell ? opt.cell(i, j, z00, z10, z01, z11) : '#f7f6f2';
      const p = [pj([x0, y0], zf(z00)), pj([x0 + st, y0], zf(z10)), pj([x0 + st, y0 + st], zf(z11)), pj([x0, y0 + st], zf(z01))];
      top += `<path d="M${p.map((q) => q.map(n1).join(' ')).join('L')}Z" fill="${col}" stroke="${col}" stroke-width=".35"/>`;
    }
    s += top;
    // 윗면 테두리
    const rim = []; for (let i = 0; i < n; i++) rim.push([-E + i * st, -E]); for (let i = 1; i < n; i++) rim.push([E, -E + i * st]); for (let i = n - 2; i >= 0; i--) rim.push([-E + i * st, E]); for (let i = n - 2; i > 0; i--) rim.push([-E, -E + i * st]);
    s += `<path d="M${rim.map((q) => pj(q, zf(g.at(q[0], q[1]))).map(n1).join(' ')).join('L')}Z" fill="none" stroke="${C.T.ink}" stroke-width=".7"/>`;
    // 앞 모서리 수직선
    s += `<path d="M${pj([-E, -E], zf(g.at(-E, -E))).map(n1).join(' ')}L${pj([-E, -E], base).map(n1).join(' ')}M${pj([E, -E], zf(g.at(E, -E))).map(n1).join(' ')}L${pj([E, -E], base).map(n1).join(' ')}M${pj([-E, E], zf(g.at(-E, E))).map(n1).join(' ')}L${pj([-E, E], base).map(n1).join(' ')}" stroke="${C.T.ink}" stroke-width=".7"/>`;
    return s;
  }
  const hillCol = (C, st, zx) => (i, j, z00, z10, z01, z11) => {
    const gx = ((z10 - z00) + (z11 - z01)) / (2 * st) * zx, gy = ((z01 - z00) + (z11 - z10)) / (2 * st) * zx;
    const l = (-gx * -0.5 + -gy * 0.5 + 0.8) / Math.hypot(gx, gy, 1) / Math.hypot(0.5, 0.5, 0.8);
    const t = Math.max(0, Math.min(1, (l - 0.55) / 0.45));
    return mix('#e2e0db', '#fbfaf8', Math.round(t * 6) / 6);
  };

  /* ── 4) 분해 등각 레이어(Type A) ── */
  function iso(ctx, list, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const E = o.E, W = 1240, isoW = 760, k = isoW / (4 * E * C30), plateH = 2 * E * 2 * S30 * k;
    const gap = Math.max(130, plateH * 0.56), ox = 70 + isoW / 2;
    const g = gridIso(ctx, E);
    const relief = g ? g.hi - g.lo : 0, ex = g ? Math.min(3, Math.max(1, (E * 0.1) / Math.max(1, relief))) : 1;
    const layers = list.slice();   // 위→아래
    const nL = layers.length;
    const top = 140 + plateH / 2;
    const yOf = (i) => top + i * gap;            // i: 0=맨 위
    const baseY = yOf(nL) + (relief * ex * k) * 0.5 + 30;
    let s = '';
    s += C.text('iso.title', o.title || 'SITE ANALYSIS — EXPLODED LAYERS', 60, 60, { fs: 20, fw: 700, ls: '0.12em' });
    s += C.text('iso.sub', `${ctx.siteMeta.address || ''} · 사방 ${Math.round(2 * E)}m · 모든 층 같은 좌표·축척`, 60, 82, { fs: 10.5, fill: T.mute });
    const lx = W - 300;
    // 맨 아래: 현황(실제 지형 + 건물 매스)
    const pjB = isoP(ox, baseY, k, k);
    const osm = ctx.osm;
    const { svg: bottom, zAt } = baseBlock(C, ctx, E, g, ex, pjB, k, o, { faceBase: -24 / k, ghost: !!(o.ovf && o.ovf.mass) });
    // 분석 판(위→아래 순서로 정의, 아래→위로 그림)
    const plates = [];
    layers.forEach(({ an, res }, i) => {
      const cy = yOf(i), pj = isoP(ox, cy, k, k), pr = (q) => pj(q, 0);
      const clipId = C.uid();
      const dia = [pr([-E, -E]), pr([E, -E]), pr([E, E]), pr([-E, E])];
      let g2 = `<defs><clipPath id="${clipId}"><path d="M${dia.map((q) => q.map(n1).join(' ')).join('L')}Z"/></clipPath></defs>`;
      g2 += slab(C, pj, E, 6, T);
      g2 += `<path d="M${dia.map((q) => q.map(n1).join(' ')).join('L')}Z" fill="#ffffff" fill-opacity="${o.plateOp == null ? 0.82 : o.plateOp}" stroke="${T.ink}" stroke-width=".7"/>`;
      // 판마다 옅은 바탕(물·주요 도로) — 같은 지도임을 보여 준다
      let bm = '';
      if (osm) {
        for (const w of osm.waterA) if (G.near(w.ring, E)) { const r = G.clipPoly(w.ring, E); if (r) bm += `<path d="${dPath(r, pr, true)}" fill="${tint(T.cat.hydro, 0.82)}"/>`; }
        for (const r of osm.roads) if (!r.tunnel && r.r <= 7) for (const q of G.clipLine(r.pts, E)) bm += `<path d="${dPath(q, pr)}" fill="none" stroke="#e4e2de" stroke-width="${n1(Math.max(0.6, r.w * k * 0.8))}" stroke-linecap="round"/>`;
      }
      const T0 = C.T; C.T = { ...T0, lineScale: T0.lineScale * 0.75 };
      const { geo } = drawFeats(C, res.status === 'none' ? { layers: [] } : res, o.hide && o.hide[an.id], pr, k, E, { labels: false, mkScale: 0.7 });
      C.T = T0;
      g2 += `<g clip-path="url(#${clipId})">${bm}${geo}</g>`;
      if (ctx.site) g2 += `<path d="${dPath(ctx.site.ring, pr, true)}" fill="${T.site}" fill-opacity=".9" stroke="${T.siteInk}" stroke-width=".6"/>`;
      if (res.status === 'none') { const c0 = pr([0, 0]); g2 += `<text x="${n1(c0[0])}" y="${n1(c0[1] + 24)}" font-size="${n1(C.fs(10))}" text-anchor="middle" fill="${T.site}" font-weight="700" letter-spacing=".08em">DATA NOT AVAILABLE</text>`; }
      // 오른쪽 이름표
      const rc = pr([E, -E]);
      const ty = cy - 18;
      let tag = `<path d="M${n1(rc[0] + 6)} ${n1(rc[1])}L${n1(lx - 10)} ${n1(ty)}" stroke="${T.ink}" stroke-width=".45" fill="none"/><circle cx="${n1(rc[0] + 6)}" cy="${n1(rc[1])}" r="1.6" fill="${T.ink}"/>`;
      tag += C.text(`iso.en.${an.id}`, an.en, lx, ty - 4, { fs: 12, fw: 700, ls: '0.1em' });
      tag += C.text(`iso.ko.${an.id}`, an.ko + (res.status === 'none' ? ' — 자료 부족' : res.basis === 'model' ? ' — 추정 모형' : ''), lx, ty + 12, { fs: 9.5, fill: res.status === 'none' ? T.site : T.mute });
      (res.facts || []).slice(0, 2).forEach(([a, b], j) => { tag += C.text(`iso.f.${an.id}.${j}`, `${a} ${b}`.slice(0, 44), lx, ty + 27 + j * 12, { fs: 8.2, fill: T.ink }); });
      plates.push({ g: g2, tag, i });
    });
    // 연결선(모서리·대지)
    let links = '';
    if (nL) {
      const pT = isoP(ox, yOf(0), k, k);
      for (const cn of [[-E, -E], [E, -E], [-E, E]]) { const a = pT(cn), b = pjB(cn, zAt(cn)); links += `<path d="M${a.map(n1).join(' ')}L${b.map(n1).join(' ')}" stroke="${T.ink}" stroke-width=".4" stroke-dasharray="2 3" fill="none"/>`; }
      const a = pT([0, 0]), b = pjB([0, 0], zAt([0, 0]));
      links += `<path d="M${a.map(n1).join(' ')}L${b.map(n1).join(' ')}" stroke="${T.site}" stroke-width=".8" stroke-dasharray="3 3" fill="none"/>`;
    }
    s += `<g data-role="base">${bottom}</g>` + links;
    for (const P of plates.slice().reverse()) s += P.g;
    for (const P of plates) s += P.tag;
    // 바닥 이름표
    const rcB = pjB([E, -E], zAt([E, -E]));
    s += `<path d="M${n1(rcB[0] + 6)} ${n1(rcB[1])}L${n1(lx - 10)} ${n1(rcB[1] - 10)}" stroke="${T.ink}" stroke-width=".45" fill="none"/>`;
    s += C.text('iso.en.base', 'EXISTING CONTEXT', lx, rcB[1] - 14, { fs: 12, fw: 700, ls: '0.1em' });
    s += C.text('iso.ko.base', g ? `현황 — 실제 지형(높이 ${Math.round(ex * 10) / 10}배 과장)·건물 매스` : '현황 — 표고 자료 없음(평판)', lx, rcB[1] + 2, { fs: 9.5, fill: T.mute });
    s += C.text('iso.base.note', `건물 높이: ${ctx.bsrc === 'vw' ? '브이월드 층수×3.3m' : ctx.bsrc === 'osm' ? 'OSM 높이·층수' : '자료 없음'} · 높이 미상은 윤곽선만`, lx, rcB[1] + 16, { fs: 8, fill: T.mute });
    // 방위
    const nN = pjB([0, E * 0.22], 0), nC = pjB([0, 0], 0), ang = Math.atan2(nN[1] - nC[1], nN[0] - nC[0]);
    const nx = 96, ny = 150;
    s += `<g data-role="north"><circle cx="${nx}" cy="${ny}" r="16" fill="none" stroke="${T.ink}" stroke-width=".6"/><path d="M${n1(nx - Math.cos(ang) * 14)} ${n1(ny - Math.sin(ang) * 14)}L${n1(nx + Math.cos(ang) * 14)} ${n1(ny + Math.sin(ang) * 14)}" stroke="${T.ink}" stroke-width="1.1" marker-end="${C.defs.arrow(T.ink)}"/>${C.text('north.n', 'N', nx + Math.cos(ang) * 26, ny + Math.sin(ang) * 26 + 3, { fs: 9, fw: 700, anchor: 'middle' })}</g>`;
    const H = baseY + plateH / 2 + 24 / k * k + 70 + 30;
    return wrapSvg(C, W, H, s, T.paper);
  }
  function slab(C, pj, E, th, T) {
    const a = pj([-E, -E]), b = pj([E, -E]), d = pj([-E, E]);
    const dn = (p) => [p[0], p[1] + th];
    return `<path d="M${[d, a, dn(a), dn(d)].map((q) => q.map(n1).join(' ')).join('L')}Z" fill="#e7e4de" stroke="${T.ink}" stroke-width=".5"/><path d="M${[a, b, dn(b), dn(a)].map((q) => q.map(n1).join(' ')).join('L')}Z" fill="#d9d5ce" stroke="${T.ink}" stroke-width=".5"/>`;
  }
  function plateSvg(C, pj, E, z, fill, th) {
    const p = [pj([-E, -E], z), pj([E, -E], z), pj([E, E], z), pj([-E, E], z)];
    return slab(C, (q) => pj(q, z), E, th, C.T) + `<path d="M${p.map((q) => q.map(n1).join(' ')).join('L')}Z" fill="${fill}" stroke="${C.T.ink}" stroke-width=".7"/>`;
  }

  /* 현황 덩어리(등각): 실제 지형 + 녹지·물·도로 + 건물 매스 + (켜면) 동지 그늘·계획 매스 */
  function baseBlock(C, ctx, E, g, ex, pjB, k, o, opt = {}) {
    const T = C.T;
    let bottom = '';
    const z0 = g ? g.lo : 0;
    if (g) bottom += terrainBlock(C, g, pjB, ex, z0, { base: opt.faceBase, cell: hillCol(C, g.step, ex), face: '#efece6' });
    else bottom += plateSvg(C, pjB, E, 0, '#f7f6f2', 10);
    const zAt = (q) => (g ? (g.at(Math.max(-E, Math.min(E, q[0])), Math.max(-E, Math.min(E, q[1]))) - z0) * ex : 0);
    const drape = (pts) => densify(pts, Math.max(4, E / 40));
    const pjD = (q) => pjB(q, zAt(q));
    const osm = ctx.osm;
    if (osm) {
      for (const gr of osm.green) if (G.near(gr.ring, E)) { const r = G.clipPoly(gr.ring, E); if (r) bottom += `<path d="${dPath(drape(r.concat([r[0]])), pjD, true)}" fill="${tint(T.cat.land, 0.55)}" fill-opacity=".85"/>`; }
      for (const w of osm.waterA) if (G.near(w.ring, E)) { const r = G.clipPoly(w.ring, E); if (r) bottom += `<path d="${dPath(drape(r.concat([r[0]])), pjD, true)}" fill="${tint(T.cat.hydro, 0.45)}"/>`; }
      for (const w of osm.waterL) if (!w.tunnel) for (const q of G.clipLine(w.pts, E)) bottom += `<path d="${dPath(drape(q), pjD)}" fill="none" stroke="${tint(T.cat.hydro, 0.3)}" stroke-width="${n1(Math.max(0.8, w.w * k))}"/>`;
      for (const r of osm.roads) if (!r.tunnel && r.r <= 8) for (const q of G.clipLine(r.pts, E)) bottom += `<path d="${dPath(drape(q), pjD)}" fill="none" stroke="#ffffff" stroke-width="${n1(Math.max(0.7, r.w * k * 0.9))}" stroke-linecap="round"/>`;
    }
    // 동지 그늘(켜면): 지형 위에 시간대별 색
    const sh = o.ovf && o.ovf.shade && o.shadeObj;
    if (sh) {
      const col = { 1: '#cdd6e4', 2: '#9fb1cd', 3: '#6c86b0', 4: '#3a5585' };
      for (const c of [1, 2, 3, 4]) { let d = ''; for (const [x, y, w, h] of sh.runs[c]) { if (Math.abs(x) > E || Math.abs(y) > E) continue; d += dPath([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], (q) => pjB(q, zAt(q) + 0.2), true); } if (d) bottom += `<path d="${d}" fill="${col[c]}" fill-opacity=".78"/>`; }
    }
    if (ctx.site) bottom += `<path d="${dPath(ctx.site.ring, (q) => pjB(q, zAt(q) + 0.3), true)}" fill="${o.ovf && o.ovf.mass ? tint(T.site, 0.75) : T.site}" stroke="${T.siteInk}" stroke-width=".8"/>`;
    // 건물 매스(층수×3.3m, 높이 미상은 낮은 윤곽만) + 계획 매스(켜면)를 함께 앞뒤 순서로
    const mOn = o.ovf && o.ovf.mass && o.massObj && ctx.site;
    const items = ctx.blds.filter((b) => Math.abs(b.c[0]) < E - 2 && Math.abs(b.c[1]) < E - 2 && !(mOn && G.inside(b.c, ctx.site.ring))).map((b) => ({ ring: b.ring, c: b.c, zb: zAt(b.c), h: (b.h || 0) * (o.isoH || 1), kind: 'b' }));
    const m = o.ovf && o.ovf.mass && o.massObj;
    if (m && m.floors.length) {
      let zb = Infinity; for (const q of m.fp) zb = Math.min(zb, zAt(q)); if (!isFinite(zb)) zb = 0;
      for (const f of m.floors) for (const [a, b, c, d] of f.boxes) items.push({ ring: [[a, c], [b, c], [b, d], [a, d]], c: [(a + b) / 2, (c + d) / 2], zb: zb + f.z0, h: f.top - f.z0, kind: 'm' });
    }
    items.sort((p, q) => (opt.ghost ? (p.kind === 'm') - (q.kind === 'm') : 0) || (q.c[0] + q.c[1]) - (p.c[0] + p.c[1]) || p.zb - q.zb);
    const gh = opt.ghost ? ' fill-opacity=".42" stroke-opacity=".5"' : '';
    const mc = { top: '#fdf3f1', a: tint(T.site, 0.62), b: tint(T.site, 0.45), line: shade(T.site, 0.25) };
    for (const b of items) {
      const r0 = G.clipPoly(b.ring, E); if (!r0) continue;
      const r = G.area(r0) < 0 ? r0.slice().reverse() : r0;
      if (!b.h) { bottom += `<path d="${dPath(r, (q) => pjB(q, b.zb), true)}" fill="none" stroke="#bdb8af" stroke-width=".4"/>`; continue; }
      const isM = b.kind === 'm', ln = isM ? mc.line : '#8e897f';
      let walls = '';
      for (let i = 0; i < r.length; i++) {
        const a = r[i], c2 = r[(i + 1) % r.length];
        const nx = c2[1] - a[1], ny = -(c2[0] - a[0]);
        if (nx + ny > 0) continue;
        const p = [pjB(a, b.zb), pjB(c2, b.zb), pjB(c2, b.zb + b.h), pjB(a, b.zb + b.h)];
        walls += `<path d="M${p.map((q) => q.map(n1).join(' ')).join('L')}Z" fill="${isM ? (nx < ny ? mc.a : mc.b) : nx < ny ? '#e9e6e0' : '#d9d5ce'}" stroke="${ln}" stroke-width="${isM ? 0.45 : 0.3}"${isM ? '' : gh}/>`;
      }
      bottom += walls + `<path d="${dPath(r, (q) => pjB(q, b.zb + b.h), true)}" fill="${isM ? mc.top : '#fbfaf7'}" stroke="${ln}" stroke-width="${isM ? 0.5 : 0.35}"${isM ? '' : gh}/>`;
    }
    return { svg: bottom, zAt, pjD };
  }
  const gridIso = (ctx, E) => ctx.grid(E, Math.max(10, Math.round(E / 34)));

  /* ── 5) 지형 분석(Type C) ── */
  function terrainDiagram(ctx, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const E = o.E, W = 1300;
    const g = gridIso(ctx, E), A = AN();
    let s = C.text('ter.title', o.title || 'TERRAIN MAPPING & SITE STRATEGIES', 60, 62, { fs: 21, fw: 700, ls: '0.12em' });
    s += C.text('ter.sub', `${ctx.siteMeta.address || ''} · 사방 ${Math.round(2 * E)}m · 공개 표고 기반`, 60, 84, { fs: 10.5, fill: T.mute });
    if (!g) {
      const res = { status: 'none', missing: ['수치 표고(공개 표고 받기)'] };
      s += missingStamp(C, res, W / 2, 260, 360);
      return wrapSvg(C, W, 420, s, T.paper);
    }
    const relief = g.hi - g.lo, ex = Math.min(3.5, Math.max(1.2, (E * 0.14) / Math.max(1, relief)));
    const Tr = A.terrain(ctx, E), fine = Tr ? Tr.g : g;
    // 큰 지형 덩어리
    const kM = 700 / (4 * E * C30), oxM = 60 + 350, oyM = 140 + 2 * E * S30 * kM + relief * ex * kM + 10;
    const pjM = isoP(oxM, oyM, kM, kM), zf = (q) => (g.at(Math.max(-E, Math.min(E, q[0])), Math.max(-E, Math.min(E, q[1]))) - g.lo) * ex;
    s += terrainBlock(C, g, pjM, ex, g.lo, { base: -(110 / kM), cell: hillCol(C, g.step, ex), face: '#f2f0ec' });
    const ci = o.ci || A.autoCI(fine);
    const cts = A.contourSet(ctx, E, ci), idx = ci * 5;
    let cl = '';
    for (const c of cts) { const major = Math.abs(c.z / idx - Math.round(c.z / idx)) < 1e-6; cl += `<path d="${dPath(densify(c.pts, g.step), (q) => pjM(q, zf(q) + 0.3), c.closed)}" fill="none" stroke="${major ? T.ink : '#8d9094'}" stroke-width="${major ? 0.8 : 0.4}"/>`; }
    s += cl;
    if (ctx.site) s += `<path d="${dPath(ctx.site.ring, (q) => pjM(q, zf(q) + 0.6), true)}" fill="${T.site}" stroke="${T.siteInk}" stroke-width=".8"/>`;
    if (o.ovf && o.ovf.mass && o.massObj && o.massObj.floors.length) { let zb = Infinity; for (const q of o.massObj.fp) zb = Math.min(zb, zf(q)); s += massIso(C, o.massObj, (q, z) => pjM(q, z), (isFinite(zb) ? zb : 0) + 0.6); }
    // 단면 위치 A-A'(남북), B-B'(동서)
    const secA = [[0, -E], [0, E]], secB = [[-E, 0], [E, 0]];
    for (const [sec, nm] of [[secA, 'A'], [secB, 'B']]) {
      s += `<path d="${dPath(densify(sec, g.step), (q) => pjM(q, zf(q) + 0.5))}" fill="none" stroke="${T.site}" stroke-width=".8" stroke-dasharray="6 3"/>`;
      const e0 = pjM(sec[0], zf(sec[0])), e1 = pjM(sec[1], zf(sec[1]));
      s += C.text(`ter.sec.${nm}0`, nm, e0[0] - 10, e0[1] + 12, { fs: 10, fw: 700, fill: T.site }) + C.text(`ter.sec.${nm}1`, nm + "'", e1[0] + 4, e1[1] - 4, { fs: 10, fw: 700, fill: T.site });
    }
    // 표고 눈금(옆면)
    for (let z = Math.ceil(g.lo / idx) * idx; z <= g.hi; z += idx) { const p = pjM([-E, E], (z - g.lo) * ex); s += `<path d="M${n1(p[0] - 4)} ${n1(p[1])}H${n1(p[0])}" stroke="${T.ink}" stroke-width=".5"/>` + C.text(`ter.z.${z}`, `${z}m`, p[0] - 6, p[1] + 3, { fs: 7.5, anchor: 'end', fill: T.mute }); }
    s += C.text('ter.section.note', '옆면: 실제 표고 단면(지질·지반 정보 아님)', pjM([-E, E], (g.hi - g.lo) * ex)[0] - 40, pjM([-E, E], (g.hi - g.lo) * ex)[1] - 18, { fs: 8, fill: T.mute });
    // 오른쪽: 분해 6층(지형 모양 그대로)
    const kS = 300 / (4 * E * C30), oxS = W - 470, gapS = Math.max(108, 2 * E * S30 * kS * 0.95);
    const exS = ex;
    const ids = ['topography', 'slope', 'hydrology', 'wind', 'views', 'potential'];
    const names = [['TOPOGRAPHY', '지형'], ['SLOPE ANALYSIS', '경사'], ['WATER FLOW', '물 흐름'], ['WIND EXPOSURE', '바람 노출'], ['VIEWS', '조망'], ['SITE PLACEMENT', '배치 가능 영역']];
    const g2 = ctx.grid(E, Math.max(14, Math.round(E / 22)));
    const Sa = G.slopeAspect(g2);
    const W0 = ctx.clim ? A.prevailing(ctx.clim.rose.winter) : null;
    let stack = '';
    const tags = [];
    ids.forEach((id, i) => {
      const res = A.run(ctx, id, o), oy = 150 + 2 * E * S30 * kS + relief * exS * kS + i * gapS;
      const pj = isoP(oxS, oy, kS, kS);
      const zf2 = (q) => (g2.at(Math.max(-E, Math.min(E, q[0])), Math.max(-E, Math.min(E, q[1]))) - g2.lo) * exS;
      let cell = null, extra = '';
      const n2 = g2.n;
      if (id === 'slope') cell = (ii, jj) => { const v = Sa.S[jj * n2 + ii]; return v < 5 ? '#fbfaf8' : v < 10 ? tint(T.cat.topo, 0.8) : v < 15 ? tint(T.cat.topo, 0.62) : v < 25 ? tint(T.cat.topo, 0.42) : tint(T.cat.topo, 0.2); };
      else if (id === 'wind') cell = (ii, jj) => { if (!W0) return '#f6f5f2'; const v = Sa.S[jj * n2 + ii], a = Sa.A[jj * n2 + ii]; const face = Math.abs(((a - W0.deg) + 540) % 360 - 180); return v > 4 && face < 60 ? tint(T.cat.wind, 0.45) : v > 4 && face < 100 ? tint(T.cat.wind, 0.75) : '#fbfaf8'; };
      else if (id === 'potential') cell = (ii, jj) => (Sa.S[jj * n2 + ii] < 15 ? tint(T.cat.site, 0.86) : '#fbfaf8');
      else cell = () => '#fbfaf8';
      stack += `<g data-tlayer="${id}">` + terrainBlock(C, g2, pj, exS, g2.lo, { base: -(5 / kS), cell, poche: false, face: '#ebe8e2' });
      const dr = (pts) => densify(pts, g2.step);
      if (id === 'topography') for (const c of A.contourSet(ctx, E, ci * 2)) extra += `<path d="${dPath(dr(c.pts), (q) => pj(q, zf2(q) + 0.3))}" fill="none" stroke="${T.ink}" stroke-width=".45"/>`;
      if (id === 'hydrology' && res.status !== 'none') { const L = res.layers.find((l) => l.id === 'drain'); if (L) for (const f of L.feats) extra += `<path d="${dPath(dr(f.pts), (q) => pj(q, zf2(q) + 0.4))}" fill="none" stroke="${shade(T.cat.hydro, f.role === 'hyd.flow1' ? 0.3 : 0)}" stroke-width="${f.role === 'hyd.flow1' ? 1.2 : 0.5}"/>`; const D2 = res.layers.find((l) => l.id === 'flowdir'); if (D2) for (const f of D2.feats.slice(0, 30)) extra += `<path d="${dPath(f.pts, (q) => pj(q, zf2(q) + 0.4))}" stroke="${shade(T.cat.hydro, 0.35)}" stroke-width=".8" marker-end="${C.defs.arrow(shade(T.cat.hydro, 0.35), true)}" fill="none"/>`; }
      if (id === 'wind' && W0) { const t = (W0.deg + 180) * Math.PI / 180; for (let off = -0.6; off <= 0.61; off += 0.3) { const px = -Math.cos(t) * off * E, py = Math.sin(t) * off * E; const a = [px - Math.sin(t) * E * 0.7, py - Math.cos(t) * E * 0.7], b = [px + Math.sin(t) * E * 0.2, py + Math.cos(t) * E * 0.2]; extra += `<path d="M${pj(a, relief * exS + 18 / kS).map(n1).join(' ')}L${pj(b, relief * exS * 0.6 + 6 / kS).map(n1).join(' ')}" stroke="${shade(T.cat.wind, 0.35)}" stroke-width="1" marker-end="${C.defs.arrow(shade(T.cat.wind, 0.35), true)}" fill="none"/>`; } }
      if (id === 'views' && res.status !== 'none') { const L = res.layers.find((l) => l.id === 'open'); if (L && L.feats[0]) extra += `<path d="${dPath(dr(L.feats[0].ring), (q) => pj(q, zf2(q) + 0.5), true)}" fill="${tint(T.cat.view, 0.6)}" fill-opacity=".55" stroke="${shade(T.cat.view, 0.2)}" stroke-width=".5"/>`; const X = res.layers.find((l) => l.id === 'axis'); if (X) for (const f of X.feats.filter((f2) => f2.t === 'arrow')) extra += `<path d="${dPath(f.pts, (q) => pj(q, zf2(q) + 3))}" stroke="${shade(T.cat.view, 0.4)}" stroke-width="1.1" stroke-dasharray="4 2" marker-end="${C.defs.arrow(shade(T.cat.view, 0.4), true)}" fill="none"/>`; }
      if (id === 'potential' && ctx.site) { const ins = G.inset(ctx.site.ring, o.setback == null ? 2 : o.setback); if (ins) extra += `<path d="${dPath(ins, (q) => pj(q, zf2(q) + 0.6), true)}" fill="none" stroke="${T.site}" stroke-width=".9" stroke-dasharray="3 2"/>`; }
      if (ctx.site) extra += `<path d="${dPath(ctx.site.ring, (q) => pj(q, zf2(q) + 0.5), true)}" fill="${T.site}" stroke="${T.siteInk}" stroke-width=".5"/>`;
      if (res.status === 'none') { const c0 = pj([0, 0], relief * exS); extra += `<text x="${n1(c0[0])}" y="${n1(c0[1])}" font-size="${n1(C.fs(8.5))}" text-anchor="middle" fill="${T.site}" font-weight="700">DATA NOT AVAILABLE</text>`; }
      stack += extra + '</g>';
      const rc = pj([E, -E], zf2([E, -E]));
      tags.push({ y: rc[1], x: rc[0], en: names[i][0], ko: names[i][1], res, id });
    });
    // 아래 판부터 그리기 위해 순서를 뒤집지 않고, 위 판이 아래 판을 덮도록 역순으로 그린다
    const parts = stack.split('<g data-tlayer=').filter(Boolean).map((p) => '<g data-tlayer=' + p);
    s += parts.reverse().join('');
    const tx = W - 150;
    for (const t of tags) {
      s += `<path d="M${n1(t.x + 4)} ${n1(t.y)}L${n1(tx - 8)} ${n1(t.y - 6)}" stroke="${T.ink}" stroke-width=".4" fill="none"/>`;
      s += C.text(`ter.en.${t.id}`, t.en, tx, t.y - 10, { fs: 9.5, fw: 700, ls: '0.08em' });
      const sub = t.res.status === 'none' ? '자료 부족' : (t.res.facts && t.res.facts[0] ? `${t.res.facts[0][1]}`.slice(0, 22) : '');
      s += C.text(`ter.ko.${t.id}`, t.ko, tx, t.y + 3, { fs: 8.5, fill: T.mute });
      if (sub) s += C.text(`ter.f.${t.id}`, sub, tx, t.y + 15, { fs: 7.8, fill: t.res.status === 'none' ? T.site : T.ink });
    }
    // 아래: 단면 A-A', B-B' + 대지 경사 분포
    let y = Math.max(oyM + 170, 150 + 2 * E * S30 * kS + relief * exS * kS + 6 * gapS + 20);
    s += `<path d="M60 ${n1(y)}H${W - 60}" stroke="${T.ink}" stroke-width=".6"/>`;
    y += 18;
    const sw = (W - 120 - 60) / 3;
    s += section(C, ctx, fine, secA, 60, y, sw, 150, 'A', '남북 단면  S — N');
    s += section(C, ctx, fine, secB, 60 + sw + 30, y, sw, 150, 'B', '동서 단면  W — E');
    s += slopeBars(C, ctx, Tr, 60 + 2 * (sw + 30), y, sw, 150);
    y += 200;
    s += C.text('ter.src', `출처: ${[ctx.prov.dem && ctx.prov.dem.src, ctx.prov.bld && ctx.prov.bld.src, ctx.prov.clim && ctx.prov.clim.src].filter(Boolean).join(' · ')} · 높이 ${Math.round(ex * 10) / 10}배 과장`, 60, y, { fs: 7.5, fill: T.faint });
    return wrapSvg(C, W, y + 24, s, T.paper);
  }
  /* 실제 단면(표고 + 단면선 ±12m 안 건물) */
  function section(C, ctx, g, sec, x, y, w, h, nm, title) {
    const T = C.T, E = g.E, N = 160, pts = [];
    for (let i = 0; i <= N; i++) { const t = i / N; pts.push([sec[0][0] + (sec[1][0] - sec[0][0]) * t, sec[0][1] + (sec[1][1] - sec[0][1]) * t]); }
    const zs = pts.map((q) => g.at(q[0], q[1]));
    const along = (q) => (sec[0][0] === sec[1][0] ? q[1] : q[0]), across = (q) => (sec[0][0] === sec[1][0] ? q[0] : q[1]);
    const bl = ctx.blds.filter((b) => b.h && Math.abs(across(b.c)) < 14 && Math.abs(along(b.c)) < E);
    let zMax = Math.max(...zs), zMin = Math.min(...zs);
    for (const b of bl) zMax = Math.max(zMax, g.at(b.c[0], b.c[1]) + b.h);
    const zr = Math.max(10, zMax - zMin), sx = w / (2 * E), sz = Math.min((h - 30) / zr, sx * 4);
    const X = (a) => x + (a + E) * sx, Y = (z) => y + h - 10 - (z - zMin) * sz;
    let s = C.text(`sec.${nm}.t`, `${nm} — ${nm}'  ${title}`, x, y + 6, { fs: 9.5, fw: 700 });
    s += C.text(`sec.${nm}.s`, `높이 ${Math.round(sz / sx * 10) / 10}배 과장`, x + w, y + 6, { fs: 7.5, anchor: 'end', fill: T.mute });
    // 건물 단면
    for (const b of bl) { const [x0, y0, x1, y1] = G.bbox(b.ring); const a0 = sec[0][0] === sec[1][0] ? y0 : x0, a1 = sec[0][0] === sec[1][0] ? y1 : x1; const zb = g.at(b.c[0], b.c[1]); s += `<rect x="${n1(X(a0))}" y="${n1(Y(zb + b.h))}" width="${n1(Math.max(0.8, (a1 - a0) * sx))}" height="${n1(Math.max(0.5, b.h * sz))}" fill="#e6e3dd" stroke="#8e897f" stroke-width=".4"/>`; }
    const d = pts.map((q, i) => `${i ? 'L' : 'M'}${n1(X(along(q)))} ${n1(Y(zs[i]))}`).join('');
    s += `<path d="${d}L${n1(X(E))} ${n1(y + h)}L${n1(X(-E))} ${n1(y + h)}Z" fill="#f3f1ed"/><path d="${d}L${n1(X(E))} ${n1(y + h)}L${n1(X(-E))} ${n1(y + h)}Z" fill="${C.defs.pat('hatch', T.faint)}"/><path d="${d}" fill="none" stroke="${T.ink}" stroke-width="1"/>`;
    // 대지 구간
    if (ctx.site) { const xs = ctx.site.ring.filter((q) => Math.abs(across(q)) < 60).map(along); const a0 = Math.min(...ctx.site.ring.map(along)), a1 = Math.max(...ctx.site.ring.map(along)); void xs; s += `<path d="M${n1(X(a0))} ${n1(Y(g.at(sec[0][0] === sec[1][0] ? 0 : a0, sec[0][0] === sec[1][0] ? a0 : 0)) - 2)}L${n1(X(a1))} ${n1(Y(g.at(sec[0][0] === sec[1][0] ? 0 : a1, sec[0][0] === sec[1][0] ? a1 : 0)) - 2)}" stroke="${T.site}" stroke-width="3.2"/>`; s += C.text(`sec.${nm}.site`, '대지', X((a0 + a1) / 2), Y(g.at(0, 0)) - 8, { fs: 8, anchor: 'middle', fill: T.site, fw: 700 }); }
    // 표고 눈금
    const st = zr > 120 ? 50 : zr > 40 ? 20 : zr > 15 ? 10 : 5;
    for (let z = Math.ceil(zMin / st) * st; z <= zMax; z += st) s += `<path d="M${n1(x - 3)} ${n1(Y(z))}H${n1(x)}" stroke="${T.ink}" stroke-width=".5"/>` + C.text(`sec.${nm}.z${z}`, `${z}`, x - 5, Y(z) + 3, { fs: 7, anchor: 'end', fill: T.mute });
    s += C.text(`sec.${nm}.a`, nm, x, y + h + 10, { fs: 8.5, fw: 700, fill: T.site }) + C.text(`sec.${nm}.b`, nm + "'", x + w, y + h + 10, { fs: 8.5, fw: 700, fill: T.site, anchor: 'end' });
    return s;
  }
  function slopeBars(C, ctx, Tr, x, y, w, h) {
    const T = C.T;
    let s = C.text('sb.t', '경사 분포 — 범위 전체 / 대지 반경 100m', x, y + 6, { fs: 9.5, fw: 700 });
    if (!Tr) return s;
    const { g, sa } = Tr, n = g.n, cls = [[0, 5], [5, 10], [10, 15], [15, 25], [25, 999]], lab = ['<5%', '5–10', '10–15', '15–25', '25%+'];
    const all = cls.map(() => 0), near = cls.map(() => 0); let na = 0, nn = 0;
    for (let k = 0; k < n * n; k++) { const v = sa.S[k], c = cls.findIndex(([a, b]) => v >= a && v < b); all[c]++; na++; if (G.dist(g.xy(k % n, Math.floor(k / n)), [0, 0]) < 100) { near[c]++; nn++; } }
    const bw = (w - 20) / 5, top = y + 22, bh = h - 50;
    cls.forEach((_, i) => {
      const a = all[i] / na, b = nn ? near[i] / nn : 0, bx = x + 10 + i * bw;
      const col = [ '#fbfaf8', tint(T.cat.topo, 0.8), tint(T.cat.topo, 0.62), tint(T.cat.topo, 0.42), tint(T.cat.topo, 0.2)][i];
      s += `<rect x="${n1(bx + 4)}" y="${n1(top + bh - a * bh)}" width="${n1(bw / 2 - 6)}" height="${n1(a * bh)}" fill="${col}" stroke="${T.ink}" stroke-width=".5"/>`;
      s += `<rect x="${n1(bx + bw / 2)}" y="${n1(top + bh - b * bh)}" width="${n1(bw / 2 - 6)}" height="${n1(b * bh)}" fill="${col}" stroke="${T.site}" stroke-width=".9"/>`;
      s += C.text(`sb.l${i}`, lab[i], bx + bw / 2, top + bh + 12, { fs: 7.5, anchor: 'middle', fill: T.mute });
      s += C.text(`sb.v${i}`, `${Math.round(a * 100)} / ${Math.round(b * 100)}%`, bx + bw / 2, top + bh - Math.max(a, b) * bh - 4, { fs: 7, anchor: 'middle' });
    });
    s += `<path d="M${x} ${n1(top + bh)}H${x + w}" stroke="${T.ink}" stroke-width=".5"/>`;
    return s;
  }

  /* ── 6) 비교(두 분석 나란히) ── */
  function compare(ctx, items, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const W = 1300, size = 580, gap = 40, x0 = (W - 2 * size - gap) / 2;
    let s = '';
    items.slice(0, 2).forEach(({ an, res }, i) => {
      const x = x0 + i * (size + gap);
      s += C.text(`cmp.en.${an.id}`, `${String(an.no).padStart(2, '0')}  ${an.en}`, x, 52, { fs: 13, fw: 700, ls: '0.1em' }) + C.text(`cmp.ko.${an.id}`, an.ko, x, 68, { fs: 10, fill: T.mute });
      s += badge(C, res, x + size, 56, 'end');
      s += mapView(C, ctx, an, res, o, x, 80, size, 'square').svg;
      s += legend(C, an, res, x, 80 + size + 18, size, 2).svg;
    });
    return wrapSvg(C, W, 80 + size + 120, s, T.paper);
  }

  /* ── 7) 전체 패널(A판 비율 1:√2, 가로) ── */
  function panel(ctx, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const W = 2378, H = 1682;   // A판 가로 비율(mm×2)
    const A = AN();
    let s = `<rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="none" stroke="${T.ink}" stroke-width="1"/>`;
    // 왼쪽 제목 칸
    const cx = 80;
    s += C.text('pn.title', o.title || 'SITE ANALYSIS', cx, 130, { fs: 44, fw: 700, ls: '0.1em' });
    s += C.text('pn.title2', o.title2 || '대지 분석', cx, 172, { fs: 24, fw: 300 });
    s += `<path d="M${cx} 200H${cx + 420}" stroke="${T.ink}" stroke-width="1.4"/>`;
    const info = [['PROJECT', ctx.siteMeta.name], ['ADDRESS', ctx.siteMeta.address], ['SITE AREA', ctx.site ? `${Math.round(ctx.site.area).toLocaleString()} ㎡` : '-'], ['EXTENT', `${Math.round(2 * o.E)} × ${Math.round(2 * o.E)} m, 북쪽 위`], ['DATE', new Date().toISOString().slice(0, 10)]];
    info.forEach(([k2, v], i) => { s += C.text(`pn.ik${i}`, k2, cx, 236 + i * 30, { fs: 10, fill: T.mute, ls: '0.12em' }) + C.text(`pn.iv${i}`, v || '-', cx + 120, 236 + i * 30, { fs: 13 }); });
    // 전략 요약
    const st = A.run(ctx, 'strategy', o);
    let y = 420;
    s += C.text('pn.find', 'KEY FINDINGS', cx, y, { fs: 12, fw: 700, ls: '0.12em' }); y += 26;
    const lines = [...(st.pro || []).map((t) => ['+', t]), ...(st.con || []).map((t) => ['−', t])].slice(0, 9);
    if (!lines.length) { s += C.text('pn.find.none', '자료가 부족해 도출된 항목이 없습니다.', cx, y, { fs: 11, fill: T.mute }); y += 20; }
    lines.forEach(([m, t], i) => { for (const [j, ln] of wrap(t, 34).entries()) { s += C.text(`pn.f${i}.${j}`, (j ? '   ' : m + '  ') + ln, cx, y, { fs: 11.5 }); y += 18; } y += 6; });
    // 자료 상태
    y += 14; s += C.text('pn.data', 'DATA', cx, y, { fs: 12, fw: 700, ls: '0.12em' }); y += 24;
    for (const [i, [k2, v]] of Object.entries(ctx.prov).map(([k2, v]) => [k2, v]).entries()) { for (const [j, ln] of wrap(`${v.src}${v.note ? ' — ' + v.note : ''}`, 46).entries()) { s += C.text(`pn.d${i}.${j}`, ln, cx, y, { fs: 9.5, fill: T.mute }); y += 14; } y += 4; void k2; }
    if (ctx.site) { s += C.text('pn.dsite', `대지 경계: ${ctx.site.src}`, cx, y, { fs: 9.5, fill: T.mute }); y += 18; }
    s += C.text('pn.basis', '표기: 공간정보(자료 그대로) · 자료 기반 산출 · 추정 모형 · 자료 부족', cx, H - 90, { fs: 9, fill: T.mute });
    // 가운데: 분해 등각(내장 SVG)
    const nest = (svg, x, y2, w, h) => svg.replace(/^<svg /, `<svg x="${x}" y="${y2}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" `);
    const isoList = (o.isoIds || ['strategy', 'transport', 'landscape', 'hydrology']).map((id) => ({ an: A.byId(id), res: A.run(ctx, id, o) }));
    const isoSvg = iso(ctx, isoList, { ...o, reg: C.texts });
    s += nest(isoSvg, 540, 60, 860, H - 120);
    // 오른쪽: 원형 2×3
    const gl = (o.gridIds || ['location', 'roads', 'sun', 'figure', 'walking', 'use']).map((id) => ({ an: A.byId(id), res: RUN(ctx, id, o) }));
    const gridSvg = grid(ctx, gl, { ...o, cols: 2, reg: C.texts, title: ' ' });
    s += nest(gridSvg, 1410, 60, 910, H - 120);
    return wrapSvg(C, W, H, s, T.paper);
  }

  /* 매스·그늘·허용 높이 겹치기(평면·원형): 분석 결과를 복사해 대지 위에 얹는다 */
  function withOv(ctx, res, o) {
    const ov = o.ov;
    if (!ov || !ov.layers.length || !res || res.status === 'none') return res;
    const layers = res.layers.slice();
    if (ctx.site && !layers.some((l) => l.id === 'site')) layers.push({ id: 'site', ko: '대지', feats: [{ t: 'area', ring: ctx.site.ring, role: 'site' }] });
    return { ...res, layers: layers.concat(ov.layers), legend: (res.legend || []).concat(ov.legend), facts: ov.facts.concat(res.facts || []), notes: (res.notes || []).concat(ov.notes) };
  }
  const RUN = (ctx, id, o) => withOv(ctx, AN().run(ctx, id, o), o);

  /* 계획 매스 상자(등각): 앞뒤 순서로 벽 두 면 + 지붕 */
  function massIso(C, m, pj, zb) {
    const T = C.T, mc = { top: '#fdf3f1', a: tint(T.site, 0.62), b: tint(T.site, 0.45), line: shade(T.site, 0.25) };
    const items = [];
    for (const f of m.floors) for (const [a, b, c, d] of f.boxes) items.push({ r: [[a, c], [b, c], [b, d], [a, d]], s: a + b + c + d, z: zb + f.z0, h: f.top - f.z0 });
    items.sort((p, q) => q.s - p.s || p.z - q.z);
    let out = '';
    for (const it of items) {
      const r = it.r;
      for (let i = 0; i < 4; i++) {
        const a = r[i], c2 = r[(i + 1) % 4], nx = c2[1] - a[1], ny = -(c2[0] - a[0]);
        if (nx + ny > 0) continue;
        const p = [pj(a, it.z), pj(c2, it.z), pj(c2, it.z + it.h), pj(a, it.z + it.h)];
        out += `<path d="M${p.map((q) => q.map(n1).join(' ')).join('L')}Z" fill="${nx < ny ? mc.a : mc.b}" stroke="${mc.line}" stroke-width=".45"/>`;
      }
      out += `<path d="${dPath(r, (q) => pj(q, it.z + it.h), true)}" fill="${mc.top}" stroke="${mc.line}" stroke-width=".5"/>`;
    }
    return out;
  }

  /* ── 6) 매스 스터디 근접(등각 + 그늘 평면 + 수치) ── */
  function massView(ctx, o) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: o.reg });
    const m = o.massObj, W = 1240;
    let s = C.text('ms.title', o.title || 'MASS STUDY · WINTER SHADOW', 60, 60, { fs: 20, fw: 700, ls: '0.12em' });
    s += C.text('ms.sub', `${ctx.siteMeta.address || ''}${ctx.site ? ` · 대지 ${Math.round(ctx.site.area).toLocaleString()}㎡` : ''}`, 60, 82, { fs: 10.5, fill: T.mute });
    if (!ctx.site || !m || !m.floors.length) {
      s += missingStamp(C, { status: 'none', missing: [ctx.site ? '용도지역·대지면적(01 대지)' : '대지 경계'] }, W / 2, 260, 380);
      return wrapSvg(C, W, 420, s, T.paper);
    }
    const E = Math.max(50, Math.min(220, Math.sqrt(ctx.site.area) * 2.2 + m.height));
    const g = gridIso(ctx, E), relief = g ? g.hi - g.lo : 0, ex = 1;
    const isoW = 740, k = isoW / (4 * E * C30), ox = 60 + isoW / 2, oy = 130 + 2 * E * S30 * k + m.height * k + relief * k + 10;
    const pjB = isoP(ox, oy, k, k);
    const ovf = { mass: true, shade: !!(o.ovf && o.ovf.shade) };
    const { svg } = baseBlock(C, ctx, E, g, ex, pjB, k, { ...o, ovf }, { faceBase: -12 / k, ghost: true });
    s += svg;
    // 높이 치수
    const top = m.height, q0 = m.fp.reduce((a, q) => (q[0] - q[1] > a[0] - a[1] ? q : a), m.fp[0]);
    const zb0 = g ? (g.at(q0[0], q0[1]) - g.lo) : 0;
    const [ax, ay] = pjB(q0, zb0), [bx, by] = pjB(q0, zb0 + top);
    s += `<path d="M${n1(ax + 14)} ${n1(ay)}V${n1(by)}M${n1(ax + 10)} ${n1(ay)}h8M${n1(bx + 10)} ${n1(by)}h8" stroke="${T.ink}" stroke-width=".6"/>`;
    s += C.text('ms.h', `${top.toFixed(1)}m`, ax + 20, (ay + by) / 2 + 3, { fs: 9.5, fw: 600 });
    const yIso = oy + 30;
    // 오른쪽: 그늘 평면 + 수치
    const px = 860, size = 320;
    const res = { id: 'mass', status: 'ok', base: 'ctx', layers: [], legend: [], facts: [], notes: [] };
    const ovRes = withOv(ctx, res, o);
    const mv = mapView(C, ctx, { id: 'mass' }, ovRes, { ...o, E: Math.min(E * 1.3, (o.shadeObj ? o.shadeObj.R : E)) }, px, 110, size, 'square');
    s += mv.svg + northArrow(C, px + 10, 110 + size + 22, 11) + scaleBar(C, px + 30, 110 + size + 14, mv.k, 120);
    let y = 110 + size + 52;
    const lg = legend(C, { id: 'mass' }, ovRes, px, y, size, 2, 8);
    s += lg.svg; y += lg.h + 12;
    s += `<path d="M${px} ${y}H${px + size}" stroke="${T.ink}" stroke-width=".6"/>`; y += 18;
    for (const [i, [a, b]] of ovRes.facts.entries()) { s += C.text(`ms.fk${i}`, a, px, y, { fs: 8.8, fill: T.mute }) + C.text(`ms.fv${i}`, b, px + 104, y, { fs: 9, fw: 600 }); y += 16; }
    y += 6;
    for (const [i, nt] of ovRes.notes.entries()) for (const [j, ln] of wrap(nt, 50).entries()) { s += C.text(`ms.nt${i}.${j}`, (j ? '  ' : '· ') + ln, px, y, { fs: 7.8, fill: T.mute }); y += 11; }
    const H = Math.max(yIso, y + 20);
    return wrapSvg(C, W, H, s, T.paper);
  }

  /* ── 진입점: 유형별 ── */
  function render(ctx, view, o) {
    const A = AN();
    const reg = [];
    const oo = { ...o, reg };
    let svg = '';
    if (!ctx) return { svg: '', texts: reg };
    if (view.type === 'grid') svg = grid(ctx, view.ids.map((id) => ({ an: A.byId(id), res: RUN(ctx, id, o) })), { ...oo, cols: view.cols || 3 });
    else if (view.type === 'mass') svg = massView(ctx, oo);
    else if (view.type === 'iso') svg = iso(ctx, view.ids.map((id) => ({ an: A.byId(id), res: A.run(ctx, id, o) })), oo);
    else if (view.type === 'terrain') svg = terrainDiagram(ctx, oo);
    else if (view.type === 'compare') svg = compare(ctx, view.ids.map((id) => ({ an: A.byId(id), res: RUN(ctx, id, o) })), oo);
    else if (view.type === 'panel') svg = panel(ctx, oo);
    else {
      const an = A.byId(view.ids[0]), res = RUN(ctx, an.id, o);
      svg = view.type === 'circle' ? circleCard(ctx, an, res, oo) : plan(ctx, an, res, oo);
    }
    return { svg, texts: reg };
  }

  /* 지도만(테두리·제목 없이) — 3D 지형에 입힐 그림. Ev: 그림 반폭(m) */
  function mapOnly(ctx, id, o, px, Ev) {
    const T = theme(o.theme), C = Ctx({ T, text: o.text, reg: [] });
    const an = AN().byId(id), res = AN().run(ctx, id, o);
    const mv = mapView(C, ctx, an, res, { ...o, E: Ev, labels: false }, 0, 0, px, 'square');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${px}" width="${px}" height="${px}" font-family="${FONT}"><defs>${C.defs.svg()}</defs>${mv.svg}</svg>`;
  }

  return { render, mapOnly, theme, DEF, mix, tint, shade, sym };
})();
