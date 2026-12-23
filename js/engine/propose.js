/* 기획 제안 — 땅을 보고 스스로 판단하는 순서
 *  1 법규 → 2 현행 최대 규모 → 3 사업성 → 4 모자랄 때만 용적률을 올리는 방법을 낮은 단계부터 → 5 오답 소거 → 6 추천안(계획설계) → 7 개요로 사업성 재확인·진행 판정
 *  - 사업성이 목표를 넘으면 상향을 계산하지도 제안하지도 않는다. 한 단계 더 올리는 것은 늘어난 기간·공공기여를 빼고도 이익의 현재가치가 뚜렷이 늘 때만.
 *  - 값마다 '자료'(출처 있음)와 '가정'(근거 없음, 고쳐야 함)을 구분해 보여 준다. */
window.AP = window.AP || {};

AP.Propose = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f = (n, d = 0) => (+n || 0).toLocaleString('ko-KR', { maximumFractionDigits: d }), PY = 3.305785;
  const eok = (v) => `${f(v / 1e4, Math.abs(v) < 1e6 ? 1 : 0)}억`, py = (v) => `${f(v * PY)}만원/평`; // 안쪽 단위: 만원, 만원/㎡
  const UN = (sc) => AP.SitePlan.uN(sc), UC = (sc) => AP.SitePlan.uC(sc);
  const zn = (z) => (AP.zoneByCode(z) || {}).name || z;
  const RANK = { R2G: 4, R3G: 5, RQ: 6, CN: 7, CG: 8 };
  const S = { key: '', reg: {}, busy: '', run: 0, st: {}, jiga: {} };

  /* ── 가정값 ── [기본값, 단위, 이름, 자료/가정, 설명] */
  const APT = { seoul: 1894.9, metro: 1121.5, big: 607.9, etc: 440.7 };
  const tier = (p) => { const r = p.site.region; return r === 'seoul' ? 'seoul' : ['gyeonggi', 'incheon'].includes(r) ? 'metro' : ['busan', 'daegu', 'gwangju', 'daejeon', 'ulsan', 'sejong'].includes(r) ? 'big' : 'etc'; };
  const SRC = '자료', GUESS = '가정', RBI = '한국부동산원 2025 건물신축단가표 용도별 평균(2차 문서)';
  function defs(p) {
    const U = box(p).a, a = +U.apt > 0 ? +U.apt : APT[tier(p)], jg = jigaOf(p), X = {};
    // 자료표에서 온 용도: 매각가(분양·매각 용도만)와 공사비
    for (const [k, u] of Object.entries(AP.USE_PLAN)) if (u.name && k !== 'wh') {
      if (u.p) X[k] = [a * u.p, '만원/㎡', `${u.short} 매각가(지상 연면적)`, GUESS, `아파트 공급 단가의 ${Math.round(u.p * 100)}%`];
      X['c_' + k] = [u.c, '만원/㎡', `공사비 — ${u.short}`, u.cs ? SRC : GUESS, u.cs ? RBI : '공개된 단가를 찾지 못함'];
    }
    return Object.assign({
      land: [jg ? jg.v / 0.655 / 1e4 : null, '만원/㎡', '토지비', jg ? SRC : GUESS, jg ? `개별공시지가 ${f(jg.v)}원/㎡${jg.y ? `(${jg.y})` : ''} ÷ 시세반영률 65.5%` : '공시지가를 받지 못함 — 직접 넣어 주세요'],
      apt: [APT[tier(p)], '만원/㎡', '아파트 분양가(공급면적)', SRC, '주택도시보증공사 2026.11 민간아파트 지역 평균. 동네 시세와 크게 다를 수 있음'],
      mh: [a * 0.65, '만원/㎡', '다세대·연립 분양가(공급면적)', GUESS, '아파트의 65%'],
      offi: [a / 0.75 * 0.5, '만원/㎡', '오피스텔 분양가(전용면적)', GUESS, '아파트 전용 단가의 50%'],
      n1: [a * 1.2, '만원/㎡', '1층 상가 분양가(층 면적)', GUESS, '아파트 공급 단가의 1.2배'],
      n2: [a * 1.2 * 0.48, '만원/㎡', '2층 이상 상가 분양가(층 면적)', GUESS, '1층의 48%(지난 분양 조사에서 2·3층 비율)'],
      off: [a * 0.45, '만원/㎡', '업무시설 매각가(지상 연면적)', GUESS, '아파트 공급 단가의 45%'],
      wh: [tier(p) === 'seoul' || tier(p) === 'metro' ? 216 : 150, '만원/㎡', '물류창고 매각가(연면적)', tier(p) === 'seoul' || tier(p) === 'metro' ? SRC : GUESS, '수도권 평균 거래가 평당 715만원, 그 밖은 70%로 가정'],
      cApt: [216, '만원/㎡', '공사비 — 아파트·주상복합(지하 포함 연면적)', SRC, '2026년 도급계약 중앙값 평당 713만원'],
      cMh: [205, '만원/㎡', '공사비 — 다세대·연립', SRC, '평당 679만원(2025)'],
      cOffi: [195, '만원/㎡', '공사비 — 오피스텔', SRC, RBI],
      cOff: [210, '만원/㎡', '공사비 — 업무', GUESS, '오피스텔보다 조금 높게 둠'],
      cN2: [192, '만원/㎡', '공사비 — 근생', SRC, RBI],
      cWh: [86, '만원/㎡', '공사비 — 물류창고', SRC, RBI + '. 저온은 훨씬 높음'],
      high: [15, '%', '30층 이상 공사비 가산', GUESS, '고층건축물 피난·구조 부담. 21~29층은 그 1/3'],
      deep: [30, '%', '지하 3층부터 공사비 가산', GUESS, '흙막이·굴착 부담'],
      soft: [6, '%', '설계·감리·인허가(공사비 대비)', GUESS, ''],
      sell: [5, '%', '분양·광고·부담금·예비비(매출 대비)', GUESS, '분양대행 1.5~6%, 광고 1~2%, 예비비 1% 자료를 묶음'],
      acq: [4.6, '%', '토지 취득세 등', SRC, '일반 세율. 법인 중과는 따로 확인'],
      rate: [8.5, '%', '금융 이자율(연)', SRC, 'PF 이자 연 7~10%의 가운데'],
      ltv: [70, '%', '토지비 대출 비율', GUESS, '공사비는 절반을 대출로 봄(나머지는 분양대금)'],
      goal: [10, '%', '목표 이익률(이익 ÷ 매출)', GUESS, '정해진 합격선은 없음 — 사업 주체가 정할 값'],
      cap: [6, '%', '운영 사업의 연 수익률', GUESS, '총사업비에 대해 해마다 남아야 하는 비율'],
      disc: [10, '%', '기간 할인율(연)', GUESS, '늦게 버는 이익을 깎아 보는 비율'],
    }, X);
  }
  const jigaOf = (p) => {
    const P = AP.SiteGeo.active(p); if (!P.length) return null;
    let a = 0, v = 0, y = ''; for (const x of P) { const j = x.jiga ?? S.jiga[x.pnu], m = AP.num(x.area) || 0; if (!(j > 0)) return null; a += m; v += j * m; y = x.jigaYear || y; }
    return a ? { v: v / a, y } : null;
  };
  const box = (p) => { const g = AP.SitePlan.settings(p); g.pp = g.pp || { a: {} }; return g.pp; };
  function assume(p) { const D = defs(p), U = box(p).a, o = {}; for (const k in D) o[k] = U[k] !== '' && U[k] != null && isFinite(+U[k]) ? +U[k] : D[k][0]; return o; }

  /* ── 사업성 ── 만원 단위 */
  const EXTRA = (n) => (n <= 0 ? 0 : n <= 2 ? 12 : n === 3 ? 18 : 24); // 용도지역 상향에 더 걸리는 달(가정: 공개 사례에서 위원회~착공 1~2년)
  function months(r, extra) {
    const W = (id) => (AP.processById(id) || {}).duration || 0, big = r.sc.housing && r.units >= 30;
    const pre = W('predesign') + W('schematic') + (r.gfaTotal >= 3000 || r.N >= 16 ? W('archreview') : 0) + W('permitdesign') + W(big ? 'housingplan' : 'permit') + W('detail') + W('tender') + W('start');
    return { pre: pre / 4.345 + extra, con: (AP.estimateConstructionWeeks(r.N, r.floorsB) + W('completion')) / 4.345 };
  }
  function fin(r, A, reg, siteA, k = {}) {
    const pub = r.gfa > 0 ? Math.min(0.9, (reg.pub || 0) / r.gfa) : 0, sc = r.sc;
    let shop1 = 0, shop2 = 0, res = 0;
    for (const x of r.floors) { if (x.pil) continue; const n = x.use === 'n2' ? x.area : x.n2A || 0; if (x.k === 1) shop1 += n; else shop2 += n; res += x.area - n; }
    const main = sc.id === 'det' ? res * A.det : sc.housing ? Math.min(res, r.excl / 0.75) * (sc.id === 'mh' ? A.mh : A.apt) : sc.kind === 'offi' ? r.excl * A.offi : sc.id !== 'n2' ? res * (A[sc.id] || 0) : 0;
    const rev = (main + shop1 * A.n1 + shop2 * A.n2) * (1 - pub) * (1 + (k.price || 0));
    const unit = { apt: A.cApt, mix: A.cApt, mh: A.cMh, offi: A.cOffi, off: A.cOff, n2: A.cN2, wh: A.cWh }[r.id] || A['c_' + r.id];
    const hi = r.N >= 30 ? A.high : r.N >= 21 ? A.high / 3 : 0, below = r.gfaBelow || 0, B = r.floorsB || 0;
    const up = r.gfaTotal - below, deep = B > 2 ? below / B * (B - 2) * A.deep / 100 : 0;
    const con = (up * (1 + hi / 100) + below + deep) * unit * (1 + (k.con || 0));
    const T = months(r, reg.extra || 0), yr = (T.pre + T.con) / 12, i = A.rate / 100;
    const fixed = con * (1 + A.soft / 100) + con * 0.5 * i * T.con / 12 * 0.5; // 공사비 대출은 공사 기간 평균 절반
    const lk = 1 + A.acq / 100 + A.ltv / 100 * i * yr; // 토지비 1원에 붙는 세금·이자까지
    const sell = A.sell / 100, land = A.land != null ? A.land * siteA : null;
    if (AP.USE_PLAN[r.id] && AP.USE_PLAN[r.id].type === 'op') { // 운영 사업: 팔아서 남기는 것이 아니라 해마다 벌어야 할 돈으로 봄
      const cost = fixed + (land || 0) * lk;
      return { op: true, rev: 0, con, land, cost, yr, T, pubR: pub, need: cost * A.cap / 100, perA: cost * A.cap / 100 / 12 / Math.max(1, up) * 1e4, finC: fixed - con * (1 + A.soft / 100) + (land || 0) * A.ltv / 100 * i * yr, fixed };
    }
    const maxLand = (rev * (1 - sell - A.goal / 100) - fixed) / lk / siteA; // 목표 이익률이 되는 토지비
    if (land == null) return { rev, con, yr, T, maxLand, pubR: pub, land: null };
    const cost = fixed + land * lk + rev * sell, profit = rev - cost, be = rev > 0 ? (fixed + land * lk) / (rev * (1 - sell)) : Infinity;
    return { rev, con, land, cost, profit, margin: rev > 0 ? profit / rev * 100 : -100, yr, T, maxLand, pubR: pub, be, pv: profit / (1 + A.disc / 100) ** yr, annual: cost > 0 ? profit / cost / yr * 100 : 0, exit: rev > 0 ? (land * A.ltv / 100 + con * 0.5) / rev * 100 : 0, finC: fixed - con * (1 + A.soft / 100) + land * A.ltv / 100 * i * yr };
  }

  /* ── 오답 소거 ── 쓸 수 없거나 쓰기 나쁜 안을 이유와 함께 뺌 */
  /* 도면 단계에서 선을 옮겨 풀 수 있는 것은 오답이 아니라 '손볼 점' */
  const small = (r, t) => /방화구획/.test(t) || (/보행거리 ([\d.]+)m > ([\d.]+)m/.test(t) && +RegExp.$1 <= +RegExp.$2 * 1.1) || /^[^~]*F: 호실을 나눌 수 있는 판이 없음/.test(t) || (/닿지 않는 부분 ([\d,.]+)㎡/.test(t) && +RegExp.$1.replace(/,/g, '') <= Math.max(3, r.ba * 0.03));
  const fixes = (r) => (r.ok ? r.issues.filter((t) => small(r, t)) : []);
  function wrong(r, Bs) {
    if (!r.ok) return r.issues.slice(0, 2);
    const w = r.issues.filter((t) => !small(r, t)).slice(0, 2), q = r.qual;
    // 넓은 건물은 6m 이상 도로에 4m 이상 접해야 함(건축법 시행령 제28조 제2항)
    if (Bs) {
      const g = AP.SitePlan.settings(Bs.p), mw = Math.max(0, ...Bs.rd.filter((x) => x.road).map((x) => +x.w || 0)), lim = r.id === 'fac' ? 3000 : 2000;
      if (!(g.roads && g.roads.guessed) && mw < 6 && r.gfaTotal >= lim) w.push(`연면적 ${f(lim)}㎡ 이상인데 접한 도로가 ${f(mw, 1)}m — 6m 이상 필요(건축법 시행령 제28조 제2항)`);
    }
    const req = r.parkReq ? r.parkReq.total : 0;
    if (r.floorsB == null || (r.parkPlan || 0) < req) w.push(`주차 ${r.floorsB == null ? 0 : r.parkPlan || 0}대 — 법정 ${req}대를 못 채움`);
    if (q && q.n) {
      if (r.sc.housing && q.N / q.n > 0.3) w.push(`북향 ${UN(r.sc)} ${f(q.N / q.n * 100)}% — 팔기도 살기도 어려움`);
      if (q.eff < 0.6) w.push(`바닥의 ${f(q.eff * 100)}%만 ${UN(r.sc)}로 나뉨 — 남는 면적이 많음`);
    }
    const core = r.floors.reduce((a, x) => a + (x.pil ? 0 : x.core || 0), 0), all = r.floors.reduce((a, x) => a + (x.pil ? 0 : x.area), 0);
    if (all && core / all > 0.35) w.push(`바닥의 ${f(core / all * 100)}%가 코어 — 층마다 쓸 면적이 모자람`);
    if (r.id === 'n2' && r.N >= 6) w.push(`${r.N}층 모두 상가 — 위층까지 채울 상가 수요의 근거가 없음`);
    return w;
  }

  /* ── 용적률을 올리는 방법과 이 땅의 자격 ── st: ok 충족 · no 미달 · chk 확인 필요 */
  function options(p) {
    const s = p.site, g = AP.SitePlan.settings(p), pp = box(p), main = s.zone, area = AP.num(s.siteArea) || 0, out = [];
    if (s.region !== 'seoul') return { list: [], none: '서울 밖은 시·군마다 상향 제도와 공공기여 기준이 달라 자동으로 제안하지 않습니다. 지구단위계획 수립이나 역세권 사업을 해당 시·군에 확인하세요.' };
    const rx = AP.SitePlan.relaxFar(p);
    if (rx) out.push({ id: 'relax', name: `소규모 건축물 한시 완화(용적률 ${rx}%)`, up: { on: false, relax: true }, steps: 0, extra: 0, cond: [
      { t: '용도지역을 바꾸지 않아 기간이 거의 늘지 않음', st: 'ok' }, { t: '주택 30세대 미만, 전용 85㎡ 이하(안을 만든 뒤 거름)', st: 'ok' }, { t: '2028.5.18까지', st: 'ok' }, ...((s.flags || []).includes('dupa') ? [{ t: '지구단위계획에 완화가 반영됐는지', st: 'chk' }] : [])] });
    if (!RANK[main] || main === 'CG') return { list: out, none: out.length ? '' : main === 'CG' ? '이미 일반상업지역이라 더 올릴 단계가 없습니다.' : `${zn(main)}은 역세권 활성화사업의 상향 대상이 아닙니다.` };
    const st = S.st[p.id], rd = (g.roads && g.roads.list || []).filter((x) => x.road), guess = !g.roads || g.roads.guessed, w = rd.map((x) => +x.w || 0);
    const cond = [
      !st || st.err ? { t: '역에서 250m(환승역·지역중심 350m) 안', st: 'chk', v: st ? '역 자료를 받지 못함' : '역을 찾는 중' }
        : { t: '역에서 250m(환승역·지역중심 350m) 안', st: st.d <= 250 ? 'ok' : st.d <= 450 ? 'chk' : 'no', v: isFinite(st.d) ? `${st.name} 약 ${f(st.d)}m${st.d > 250 && st.d <= 450 ? ' — 환승역·지역중심인지, 승강장 기준 거리 확인' : ''}` : '1.5km 안에 역 없음' },
      { t: '대지 1,500㎡ 이상(가로구역의 절반 이상)', st: area < 1500 ? 'no' : 'chk', v: area < 1500 ? `${f(area)}㎡ — ${f(1500 - area)}㎡ 모자람. 옆 필지를 합치면 다시 봄` : `${f(area)}㎡, 가로구역 비율은 확인` },
      { t: '도로 4m 이상 두 면, 그중 8m 이상 한 면', st: !guess && w.filter((x) => x >= 4).length >= 2 && Math.max(...w) >= 8 ? 'ok' : 'chk', v: guess ? '도로 폭이 가정값 — 아래 변 표에서 고치면 다시 봄' : `접한 도로 ${w.map((x) => f(x, 1) + 'm').join(', ') || '없음'}(가로구역 전체로 확인)` },
      { t: '30년 넘은 건물 60% 이상', st: pp.old === 'y' ? 'ok' : pp.old === 'n' ? 'no' : 'chk', v: `<select data-pp-a="old"><option value="">모름</option><option value="y" ${pp.old === 'y' ? 'selected' : ''}>충족</option><option value="n" ${pp.old === 'n' ? 'selected' : ''}>미달</option></select>`, raw: true },
    ];
    for (const to of ['RQ', 'CN', 'CG']) if (RANK[to] > RANK[main]) { const n = RANK[to] - RANK[main]; out.push({ id: to, name: `역세권 활성화사업 — ${zn(to)}(${n}단계)`, up: { on: true, relax: false, to }, steps: n, extra: EXTRA(n), cond, zone: true }); }
    return { list: out, none: '', cond };
  }

  /* ── 조건 하나의 안들을 계산 ── */
  const cloneOf = (p, up) => { const q = JSON.parse(JSON.stringify(p)), g = AP.SitePlan.settings(q); g.up = Object.assign({}, g.up, up); return q; };
  function calc(p, o) {
    const SP = AP.SitePlan, K = SP._S, keep = { key: K.key, res: K.res, part: K.part }, q = cloneOf(p, o.up);
    try { const R = SP.compute(q); return { R, pub: R.Bs && R.Bs.up ? R.Bs.up.pub : 0, extra: o.extra || 0 }; } finally { Object.assign(K, keep); }
  }
  const baseKey = (p) => { const q = JSON.parse(JSON.stringify(p)), g = AP.SitePlan.settings(q); g.up = null; return p.id + AP.SitePlan.sigOf(q); };
  const NOW = { id: 'now', name: '현행 용도지역', up: { on: false, relax: false }, steps: 0, extra: 0 };

  /* 한 조건의 안을 거르고 가장 나은 안을 고름 */
  function judge(p, o, A) {
    const c = S.reg[o.id]; if (!c) return null;
    if (c.R.err || !c.R.list) return { o, c, rows: [], best: null };
    const siteA = c.R.Bs.siteOff, L = AP.Law.value(p, 'relax.seoul') || {};
    const rows = c.R.list.map((r) => {
      const w = wrong(r, c.R.Bs), x = { r, w, f: r.ok ? fin(r, A, c, siteA) : null };
      if (o.id === 'relax' && r.ok && r.sc.housing && r.units > (L.maxUnits || 29)) w.push(`${r.units}세대 — 30세대부터 사업계획승인 대상이라 완화를 받지 못함`);
      if (x.f && !x.f.op && x.f.land != null && x.f.profit < 0 && !w.length) x.loss = true;
      return x;
    });
    const val = (x) => (x.f.op ? x.r.gfa : A.land != null ? x.f.pv : x.f.maxLand), ok = rows.filter((x) => x.r.ok), good = ok.filter((x) => !x.w.length), pool = good.length ? good : [];
    let best = pool.length ? pool.reduce((a, x) => (val(x) > val(a) ? x : a)) : null;
    // 값이 거의 같으면(3% 안) 더 빨리 끝나는 안
    if (best) { const v = val(best), n = pool.filter((x) => val(x) >= v - Math.abs(v) * 0.03).sort((a, b) => a.f.yr - b.f.yr)[0]; if (n) best = n; }
    // 다 걸리면 가장 덜 걸리는 안을 '보완 필요'로
    const fix = !best && ok.length ? ok.reduce((a, x) => (x.w.length < a.w.length || (x.w.length === a.w.length && val(x) > val(a)) ? x : a)) : null;
    return { o, c, rows, best: best || fix, fix: !!fix, siteA, val };
  }
  /* 지역 평균 분양가와 이 땅값이 서로 맞지 않으면(감당할 토지비가 실제의 2배를 넘거나 절반이 안 되면) 이익률을 믿을 수 없음 */
  const priceKey = (r) => (r.id === 'n2' ? 'n1' : r.id === 'mix' ? 'apt' : r.id);
  const odd = (p, j, A) => { const x = j && j.best && j.best.f, U = box(p).a; if (!x || x.op || x.land == null || U.apt != null || U[priceKey(j.best.r)] != null) return 0; const k = x.maxLand / A.land; return k > 2 ? 1 : k < 0.5 ? -1 : 0; };
  const grade = (j, A) => { // go 진행 · fix 보완 · stop 중단 · na 토지비 없음
    if (!j || !j.best) return 'stop'; const x = j.best.f; if (x.op) return j.fix ? 'fix' : 'op'; if (x.land == null) return 'na';
    if (x.margin < 0) return 'stop'; const low = fin(j.best.r, A, j.c, j.siteA, { price: -0.1 });
    return !j.fix && x.margin >= A.goal && low.profit >= 0 ? 'go' : 'fix';
  };
  const G = { go: ['ok', '진행 검토 가능'], fix: ['warn', '보완 후 재검토'], stop: ['err', '이 조건으로는 중단 권고'], na: ['warn', '토지비를 넣으면 판정'], op: ['info', '운영 사업 — 수익으로 판단'], price: ['warn', '분양가를 확인해야 판정'] }, GR = { go: 3, op: 3, fix: 2, na: 1, stop: 0 };

  /* 지금 가진 계산으로 판단. 더 계산할 조건이 있으면 need 로 알림 */
  function plan(p) {
    const A = assume(p), pp = box(p), now = judge(p, NOW, A); if (!now) return { need: NOW };
    const opt = options(p), g0 = grade(now, A), lack = !['go', 'na', 'op'].includes(g0);
    const tried = [], out = { A, now, g0, opt, tried, pick: now, lack, look: lack || !!pp.more };
    if (!out.look) return out;
    let cur = now;
    for (const o of opt.list) {
      const no = o.cond.find((c) => c.st === 'no');
      if (no) { tried.push({ o, skip: `${no.t} — ${no.raw ? '미달로 표시함' : no.v}` }); continue; }
      const j = judge(p, o, A); if (!j) { out.need = out.need || o; continue; }
      if (out.need) continue;
      const t = { o, j, g: grade(j, A) }; tried.push(t);
      if (!j.best || j.fix) { t.no = '쓸 수 있는 안이 남지 않음'; continue; }
      if (j.best.f.op) { t.no = `연면적 ${f(j.best.r.gfa)}㎡까지 — 필요한 면적이 현행으로 모자랄 때만 고를 이유가 있음`; continue; }
      if (A.land == null) { t.no = '토지비가 없어 비교만 함'; continue; }
      const a = cur.best && !cur.fix ? cur.best.f : null, b = j.best.f, gc = grade(cur, A), th = gc === 'go' ? 0.2 : 0.1;
      const gain = a ? (b.pv - a.pv) / Math.max(1, Math.abs(a.pv)) : Infinity;
      t.gain = gain; t.dT = a ? (b.yr - a.yr) * 12 : 0;
      if (a && gain <= th) t.no = `앞 단계보다 이익의 현재가치가 ${gain > 0 ? `${f(gain * 100)}%만 늘어` : '줄어'} ${t.dT > 0.5 ? `${f(t.dT)}개월을 더 들일 이유가 없음` : '고르지 않음'}`;
      else if (GR[t.g] < GR[gc]) t.no = '가격이 떨어질 때 견디는 힘이 더 약함';
      else if (b.pv <= 0) { t.no = '올려도 이익이 나지 않음'; if (!a || b.pv > a.pv) t.less = true; }
      else { if (lack) cur = j; t.yes = true; if (!lack) t.no = '현행으로 목표를 넘어 필요 없음(비교용)'; }
    }
    out.pick = cur; out.g = grade(cur, A);
    return out;
  }

  /* ── 자동 실행 ── 필요한 조건만 차례로 계산. 화면이 멈추지 않게 조건 사이에 쉼 */
  const tick = (ms) => new Promise((ok) => setTimeout(ok, ms));
  async function start(ctx, redraw) {
    const p = ctx.current(), k = baseKey(p);
    if (S.key !== k) { S.key = k; S.reg = {}; S.done = ''; S.run++; S.busy = ''; }
    if (S.busy) return;
    side(p, ctx, redraw);
    if (!plan(p).need) return follow(ctx, redraw);
    const run = S.run; S.busy = '현행 용도지역으로 검토하는 중…'; redraw();
    for (;;) {
      await tick(40); if (S.run !== run) return;
      const q = ctx.current(); if (baseKey(q) !== S.key) { S.busy = ''; return redraw(); }
      const n = plan(q).need; if (!n) break;
      S.busy = `${n.name} 조건으로 검토하는 중…`; note(S.busy); await tick(30);
      try { S.reg[n.id] = calc(q, n); } catch (e) { console.error(e); S.reg[n.id] = { R: { err: e.message }, pub: 0, extra: 0 }; }
    }
    S.busy = ''; if (!follow(ctx, redraw)) redraw();
  }
  const note = (t) => { const e = document.querySelector('.pp-busy'); if (e) e.textContent = t; };
  /* 직접 고른 것이 없으면 아래 화면이 추천안을 보여 주게 함 */
  function follow(ctx, redraw) {
    const p = ctx.current(), g = AP.SitePlan.settings(p); if (g.follow == null && g.up.on) g.follow = false;
    if (g.follow === false || g.applied || g.design) return false;
    const P = plan(p); if (P.need || !P.pick.best) return false;
    return set(p, P) ? (ctx.save(p), redraw(), true) : false;
  }
  function set(p, P) {
    const g = AP.SitePlan.settings(p), u = Object.assign({}, g.up, P.pick.o.up), id = P.pick.best.r.id;
    if (JSON.stringify(u) === JSON.stringify(g.up) && g.sel === id) return false;
    g.up = u; g.sel = id; return true;
  }
  /* 역 거리·공시지가: 없으면 한 번만 받아 옴 */
  async function side(p, ctx, redraw) {
    const s = p.site;
    if (!S.st[p.id] || S.st[p.id].ll !== s.lon + ',' + s.lat) {
      const me = S.st[p.id] = { ll: s.lon + ',' + s.lat, err: true };
      if (s.region === 'seoul' && s.lon && s.lat && RANK[s.zone]) (async () => {
        try {
          const A = `(around:1500,${s.lat},${s.lon})`, r = await AP.SiteInfo.overpass(`[out:json][timeout:25];(nwr${A}[railway~"^(station|halt)$"];nwr${A}[public_transport=station];node${A}[railway=subway_entrance];);out center tags;`);
          const o = AP.SiteInfo.parseOSM(r.elements || [], [+s.lon, +s.lat]), B = AP.SiteGeo.boundary(p), c = B.ringM && AP.Proj.forward(+s.lon, +s.lat, '5186');
          const ring = B.ringM ? B.ringM.map(([x, y]) => [x - c[0], y - c[1]]) : null, d = (q) => (ring ? (AP.Fig.inside(q, ring) ? 0 : AP.Fig.polyDist(q, ring)) : Math.hypot(...q));
          const a = o.stations.map((x) => ({ n: x.name, d: d(x.p) })).sort((x, y) => x.d - y.d)[0], e = Math.min(Infinity, ...o.entrances.map((x) => d(x.p)));
          Object.assign(me, { err: false, d: Math.min(a ? a.d : Infinity, e), name: a ? (/역$/.test(a.n) ? a.n : a.n + '역') : '역' });
        } catch (x) { console.warn('역 자료', x.message); }
        if (S.st[p.id] === me && !me.err) redraw();
      })();
    }
    const miss = AP.SiteGeo.active(p).filter((x) => x.pnu && !(x.jiga > 0) && S.jiga[x.pnu] === undefined);
    if (miss.length && box(p).a.land == null) {
      for (const x of miss) S.jiga[x.pnu] = null;
      const got = await Promise.all(miss.map(async (x) => { try { const d = await AP.Api.parcel({ pnu: x.pnu }, (AP._state || {}).caps); if (d.jiga > 0) { S.jiga[x.pnu] = d.jiga; return 1; } } catch (e) { console.warn('공시지가', e.message); } return 0; }));
      if (got.some(Boolean)) redraw();
    }
  }

  /* ── 배치 판단 설명 ── */
  function split(r) {
    const n = r.dongs ? new Set(r.dongs.map((d) => d.no)).size : r.bars ? r.bars.length : 1, al = r.alts || [], on = al.find((x) => x.on), one = al.find((x) => x.k === 'max'), many = al.find((x) => x.k === 'bars'), pc = (a, b) => f(Math.abs(a / b - 1) * 100);
    const S1 = (x) => `${f((x.qual.S || 0) / Math.max(1, x.qual.n) * 100)}%`;
    if (r.dongs) return n > 1 ? `${n}개 동 — 아파트는 세대 깊이가 정해져 있어 한 덩어리로 채울 수 없음. 동 사이 거리와 채광을 지키며 들어가는 만큼 나눔` : '1개 동 — 동 사이 거리를 두고 하나 더 놓을 자리가 없음';
    if (n > 1) return `${n}개 동으로 나눔 — ${one ? `한 덩어리면 남향 ${S1(one)}, 나누면 ${S1(on)}. 연면적은 ${on.gfa >= one.gfa ? '줄지 않음' : pc(on.gfa, one.gfa) + '% 줄어듦'}` : '남향과 맞통풍이 나아짐'}`;
    if (many && many.bars > 1) return `1개 동 — ${many.bars}개 동으로 나누면 연면적이 ${many.gfa < one.gfa ? pc(many.gfa, one.gfa) + '% 줄고' : '늘지만'} 남향은 ${S1(one)}에서 ${S1(many)}가 되는 데 그쳐, 코어를 더 둘 이유가 없음`;
    return '1개 동 — 나눌 만큼 땅이 크지 않거나 이 용도는 한 판으로 쓰는 편이 나음';
  }
  function program(r) {
    const o = [], B = r.floorsB || 0, fl = r.floors, main = r.sc.short, top = fl.length;
    if (B) o.push([`지하 ${B > 1 ? `1~${B}` : 1}층`, '주차·기계실', `법정 ${f(r.parkReq.total)}대, 계획 ${f(r.parkPlan)}대`]);
    const shopT = (k) => (k === 1 ? ['소매·음식점·카페', '길에서 보이고 바로 들어가는 층. 도로 쪽으로 점포를 나누고 뒤는 창고·주방'] : k === 2 ? ['음식점·의원·미용', '계단 한 번으로 닿는 층'] : k === top ? ['식음·사무소', '옥상·테라스를 함께 쓸 수 있음'] : ['학원·의원·사무소', '목적을 갖고 찾는 업종']);
    const push = (a, b, t, w) => o.push([a === b ? `${a}층` : `${a}~${b}층`, t, w]);
    for (let i = 0; i < fl.length;) {
      const x = fl[i], kind = x.pil ? 'p' : x.use === 'n2' ? 'n' + shopT(x.k)[0] : 'm'; let j = i;
      while (j + 1 < fl.length && !!fl[j + 1].open === !!x.open && (fl[j + 1].pil ? 'p' : fl[j + 1].use === 'n2' ? 'n' + shopT(fl[j + 1].k)[0] : 'm') === kind) j++;
      if (r.sc.plan && x.k === 1 && !x.pil) j = i;
      const g = fl.slice(i, j + 1), u = g.reduce((a, y) => a + (y.units || 0), 0);
      if (kind === 'p') push(x.k, fl[j].k, '필로티 주차', '건물 밑을 주차장으로 써서 지하를 줄임');
      else if (kind[0] === 'n') push(x.k, fl[j].k, ...shopT(x.k));
      else if (r.sc.plan && !u && !r.sc.wh) { const L = (x.k === 1 && r.sc.g) || r.sc.t; push(x.k, fl[j].k, L.map((q) => q[0]).join(', '), `${f(g.reduce((a, y) => a + y.area, 0))}㎡`); }
      else push(x.k, fl[j].k, r.sc.wh ? '보관·하역' : r.sc.room ? r.sc.room.n : main, r.sc.wh ? (x.k === 1 ? '마당 쪽 도크, 뒤쪽 사무·휴게' : '화물 승강기로 연결') : u ? `${f(u)}${UC(r.sc)}` : `${f(g.reduce((a, y) => a + y.area, 0))}㎡`);
      i = j + 1;
    }
    return o;
  }

  /* ── 화면 ── */
  const chip = (k, t) => `<span class="chip ${k}">${esc(t)}</span>`, mark = { ok: ['ok', '충족'], no: ['err', '미달'], chk: ['warn', '확인 필요'] };
  function card(p) {
    const wrap = (b) => `<section class="card pp"><h3>기획 제안 <span class="small muted">— 법규 → 최대 규모 → 사업성 → 필요할 때만 상향 → 오답 소거 → 계획설계</span></h3>${b}</section>`;
    const P = S.key === baseKey(p) ? plan(p) : { need: true };
    const pick0 = usePick(p);
    if (S.busy || P.need) return wrap(`${pick0}<p class="muted pp-busy">${esc(S.busy || '검토를 준비하는 중…')}</p>`);
    const { A, now, g0, opt, tried, pick, lack } = P, b = pick.best, D = defs(p), U = box(p).a, g = AP.SitePlan.settings(p), Bs = now.c.R.Bs;
    if (!Bs) return wrap(`<p class="warn-line">${esc(now.c.R.err || '계산하지 못했습니다.')}</p>`);
    if (!b) return wrap(`${pick0}<p>${chip('err', '중단 권고')} 이 땅에서 법규를 지키며 지을 수 있는 안이 없습니다.</p>${dropped(now)}${usesHtml(p)}`);
    const r = b.r, x = b.f, gr0 = grade(pick, A), od = odd(p, pick, A), gr = od && gr0 !== 'op' ? 'price' : gr0, up = pick !== now, op = !!x.op, na = !op && x.land == null, KS = keysFor(p, pick, D), soft = KS.filter((k) => D[k][3] === GUESS && U[k] == null).length;
    const size = (q) => `${q.floorsB ? `지하 ${q.floorsB}층 · ` : ''}지상 ${q.N}층, 연면적 ${f(q.gfaTotal)}㎡${q.units ? `, ${f(q.units)}${UC(q.sc)}` : ''}`;
    const unitK = priceKey(r), low = na || op ? null : fin(r, A, pick.c, pick.siteA, { price: -0.1 }), hiC = na || op ? null : fin(r, A, pick.c, pick.siteA, { con: 0.1 });
    const say = op ? `총사업비 약 ${eok(x.cost)}${x.land == null ? '(토지비 빼고)' : ''}. 연 ${f(A.cap, 1)}%를 남기려면 비용을 뺀 운영 수익이 해마다 ${eok(x.need)}(지상 연면적 1㎡에 월 ${f(x.perA)}원) 필요합니다. 준비에 약 ${f(x.yr, 1)}년이 걸립니다.` : na ? `토지비가 평당 ${f(x.maxLand * PY)}만원 이하이면 목표 이익률 ${f(A.goal)}%가 됩니다.`
      : `이익률 ${f(x.margin, 1)}%(목표 ${f(A.goal)}%), 약 ${f(x.yr, 1)}년. ${D[unitK][2]}가 ${py(A[unitK] * x.be)}이면 이익이 0입니다.${od ? ` 다만 지역 평균 분양가로는 감당할 토지비가 실제 땅값의 ${f(x.maxLand / A.land, 1)}배로 나와, 이 동네 분양가와 맞지 않는 것으로 보입니다. 동네 분양가를 넣어 주세요.` : ''}`;
    const why = op ? '' : up ? `현행 용도지역으로는 ${now.best && !now.fix ? `이익률이 ${f(now.best.f.margin, 1)}%라` : '쓸 만한 안이 없어'} ${pick.o.name}까지 올리는 쪽을 권합니다.` : na ? '토지비가 없어 상향이 필요한지는 아직 판단하지 않았습니다.' : g0 === 'go' ? '현행 용도지역으로 목표를 넘으므로 용도지역 상향은 필요 없습니다.'
      : tried.some((t) => t.j) ? '용적률을 올리는 방법도 봤지만 현행보다 뚜렷이 낫지 않습니다.' : '현행으로는 목표에 못 미치고, 이 땅에서 쓸 수 있는 상향 방법도 찾지 못했습니다.';
    const cond = up && pick.o.cond.filter((c) => c.st === 'chk').map((c) => c.t);
    const steps = [
      ['법규', `${(Bs.d.parts || []).map((z) => z.name).join(' + ') || zn(p.site.zone)} · 건폐율 ${f(Bs.kB * 100, 1)}% · 용적률 ${f(Bs.kF * 100, 1)}%${Bs.sl ? ' · 정북 일조' : ''}${Bs.hLimit ? ` · 높이 ${f(Bs.hLimit, 1)}m` : ''}`],
      ['현행 최대 규모', now.c.R.best ? `${now.c.R.best.sc.short} ${size(now.c.R.best)}` : '만들 수 있는 안 없음'],
      ['현행 사업성', now.best ? (now.best.f.op ? '운영 수익으로 판단' : now.best.f.land == null ? '토지비 없음 — 판정 보류' : `${now.best.r.sc.short} 이익률 ${f(now.best.f.margin, 1)}% → ${g0 === 'go' ? '충분' : '부족'}${now.fix ? '(보완할 점 있음)' : ''}`) : '남는 안 없음'],
      ['상향 검토', !P.look ? (op ? '필요한 면적이 모자랄 때만' : na ? '토지비를 넣은 뒤' : '필요 없음') : up ? pick.o.name : tried.some((t) => t.j) ? '올리지 않음' : '쓸 수 있는 방법 없음'],
      ['추천안', `${r.sc.short} ${size(r)}`],
    ];
    const isSel = g.sel === r.id && !!g.up.on === !!pick.o.up.on && !!g.up.relax === !!pick.o.up.relax && (!g.up.on || g.up.to === pick.o.up.to);
    return wrap(`${pick0}
      <div class="pp-top"><p class="pp-say">${chip(...G[gr])} <b>${esc(r.sc.short)}${up ? ` · ${esc(pick.o.name)}` : ' · 현행 용도지역'}</b></p>
        <p>${esc(say)} ${esc(why)}</p>
        ${pick.fix ? `<p class="warn-line">모든 안이 걸러져 가장 덜 걸리는 안을 보여 줍니다. 보완할 점: ${esc(b.w.join(' · '))}</p>` : ''}
        ${cond && cond.length ? `<p class="warn-line">먼저 확인할 자격: ${esc(cond.join(' · '))}</p>` : ''}
        <p class="small muted">${soft ? `계산에 쓴 값 ${KS.length}개 중 ${soft}개는 근거 없는 가정입니다. 분양가와 공사비를 이 동네 값으로 고치기 전에는 임시 판정으로 보세요.` : '가정값을 모두 직접 넣었습니다.'}</p>
        <div class="row gap wrap">${isSel ? '<span class="small muted">아래 배치도·평면·개요가 이 추천안입니다.</span>' : '<button class="primary" data-pp="open">추천안을 아래에서 보기</button>'}</div></div>
      <ol class="pp-steps">${steps.map(([k, v]) => `<li><b>${k}</b><span>${esc(v)}</span></li>`).join('')}</ol>
      ${usesHtml(p)}
      ${AP.fold('pp-up', '용적률을 올리는 방법', upHtml(P), { sub: true, open: lack, note: !P.look ? (op ? '' : na ? '토지비를 넣은 뒤 판단' : '이 땅에는 필요 없음') : up ? '제안함' : '제안하지 않음' })}
      ${AP.fold('pp-out', '오답 소거', dropped(pick), { sub: true, open: true, note: `${pick.rows.length}개 안 중 ${pick.rows.filter((q) => q.w.length).length}개 제외` })}
      ${AP.fold('pp-plan', '추천안의 배치와 층별 용도', `<p><b>동 나누기</b> — ${esc(split(r))}</p>${r.yard ? `<p><b>하역 마당</b> — ${r.yard.e + 1}번 도로 쪽 ${r.yard.d}m</p>` : ''}
        <div class="tbl-scroll"><table class="tbl"><thead><tr><th>층</th><th>용도</th><th>이유·규모</th></tr></thead><tbody>${program(r).map((q) => `<tr><td class="nw">${esc(q[0])}</td><td>${esc(q[1])}</td><td class="small">${esc(q[2])}</td></tr>`).join('')}</tbody></table></div>
        ${needHtml(r)}`, { sub: true, open: true })}
      ${AP.fold('pp-fin', '사업성 계산', finHtml(x, A, r, low, hiC, pick), { sub: true, open: true })}
      ${AP.fold('pp-as', '계산에 쓴 값 고치기', `<div class="tbl-scroll"><table class="tbl pp-as"><thead><tr><th>항목</th><th>값</th><th>근거</th></tr></thead><tbody>${KS.map((k) => [k, D[k]]).map(([k, d]) => `<tr><td>${esc(d[2])}</td>
          <td class="nw"><input type="number" step="any" class="w8" data-pp-a="${k}" value="${esc(U[k] ?? '')}" placeholder="${d[0] == null ? '입력' : +d[0].toFixed(1)}"> ${esc(d[1])}</td><td class="small">${U[k] != null && U[k] !== '' ? chip('ok', '직접 입력') : chip(d[3] === SRC ? 'info' : 'warn', d[3])} ${esc(d[4])}</td></tr>`).join('')}</tbody></table></div>
          <p class="small muted">1평 = 3.3058㎡. 칸을 비우면 기본값으로 돌아갑니다. 부가가치세, 법인세, 임대 수입, 기부채납 보상은 넣지 않았습니다.</p>`, { sub: true, note: `가정 ${soft}개` })}`);
  }
  function upHtml(P) {
    const { opt, tried, now, pick, A } = P;
    if (!P.look) return `<p>${now.best.f.op ? '운영 사업은 분양 이익으로 견주지 않습니다. 현행 용적률로 필요한 면적이 나오지 않을 때만 상향을 보세요.' : A.land == null ? '토지비가 있어야 사업성이 모자라는지 알 수 있습니다.' : '현행 용도지역의 안이 목표 이익률을 넘고 분양가가 10% 떨어져도 손해가 나지 않습니다. 상향은 기간과 공공기여만 늘리므로 계산하지 않았습니다.'}</p>${opt.list.length ? '<button data-pp="more">그래도 비교해 보기</button>' : ''}`;
    const row = (nm, j, t) => { const x = j && j.best && j.best.f; return `<tr class="${pick === j ? 'on' : ''}"><td><b>${esc(nm)}</b></td>${x ? `<td>${esc(j.best.r.sc.short)}<br><span class="small muted">${j.best.r.N}층 · ${f(j.best.r.far)}%</span></td><td class="num">${x.pubR ? f(x.pubR * 100, 1) + '%' : '-'}</td><td class="num">${f(x.yr, 1)}년</td><td class="num">${x.op ? `사업비 ${eok(x.cost)}` : x.land == null ? `토지비 ${py(x.maxLand)}까지` : `${eok(x.profit)}<br><span class="small muted">${f(x.margin, 1)}%</span>`}</td><td class="num">${x.op || x.land == null ? '-' : eok(x.pv)}</td>` : '<td colspan="5" class="muted">-</td>'}<td class="small">${esc(t)}</td></tr>`; };
    return `${opt.none ? `<p>${esc(opt.none)}</p>` : ''}${opt.cond ? `<table class="tbl"><thead><tr><th>역세권 활성화사업 자격</th><th>이 땅</th></tr></thead><tbody>${opt.cond.map((c) => `<tr><td>${esc(c.t)}</td><td>${chip(...mark[c.st])} ${c.raw ? c.v : esc(c.v || '')}</td></tr>`).join('')}</tbody></table>` : ''}
      ${opt.list.length ? `<div class="tbl-scroll"><table class="tbl"><thead><tr><th>단계</th><th>가장 나은 안</th><th>공공기여</th><th>기간</th><th>이익</th><th>이익의<br>현재가치</th><th>판단</th></tr></thead><tbody>${row('현행', now, pick === now ? '이대로' : '모자람')}${tried.map((t) => row(t.o.name, t.j, t.skip ? `제외 — ${t.skip}` : t.no || (pick === t.j ? '추천' : '다음 단계가 더 나음'))).join('')}</tbody></table></div>
      <p class="small muted">낮은 단계부터 봅니다. 한 단계 더 올리는 것은 늘어난 기간과 공공기여를 빼고도 이익의 현재가치가 10% 넘게(이미 목표를 넘었으면 20% 넘게) 늘 때만 고릅니다. 상향에 더 걸리는 기간은 1·2단계 12개월, 3단계 18개월, 4단계 24개월로 가정했습니다.</p>` : ''}`;
  }
  function dropped(j) {
    const R = [...j.rows].sort((a, b) => a.w.length - b.w.length);
    return `<div class="tbl-scroll"><table class="tbl"><thead><tr><th>안</th><th>규모</th><th>이익률</th><th>판단</th></tr></thead><tbody>${R.map((x) => `<tr class="${x === j.best ? 'on' : ''}"><td><b>${esc(x.r.sc.short)}</b></td><td class="num">${x.r.ok ? `${x.r.N}층 · ${f(x.r.gfa)}㎡` : '-'}</td><td class="num">${x.f && !x.f.op && x.f.land != null ? f(x.f.margin, 1) + '%' : '-'}</td>
      <td class="small">${x === j.best ? (j.fix ? '<b>보완 필요</b> — ' + esc(x.w.join(' · ')) : x.f.op ? '<b>추천</b> — 법규를 지키는 가장 큰 안' : x.f.land != null && x.f.profit < 0 ? '<b>가장 나음</b> — 남은 안이 모두 손해라 그중 덜한 안' : '<b>추천</b> — 남은 안 중 이익이 가장 크거나, 비슷하면 더 빨리 끝남') : x.w.length ? `제외 — ${esc(x.w.join(' · '))}` : x.loss ? '남음 — 법규는 맞지만 손해' : '남음 — 추천안보다 이익이 작음'}${fixes(x.r).length && !(x.w.length && x !== j.best) ? `<br><span class="muted">도면에서 손볼 점: ${esc(fixes(x.r).slice(0, 2).join(' · '))}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function finHtml(x, A, r, low, hiC, j) {
    if (x.op) return `<table class="tbl"><tbody><tr><th>토지비</th><td class="num">${x.land == null ? '입력 필요' : eok(x.land)}</td></tr><tr><th>공사비</th><td class="num">${eok(x.con)}</td></tr><tr><th>총사업비</th><td class="num"><b>${eok(x.cost)}</b></td></tr><tr><th>필요한 연 운영 수익</th><td class="num"><b>${eok(x.need)}</b></td></tr><tr><th>기간</th><td class="num">${f(x.yr, 1)}년</td></tr></tbody></table>`;
    if (x.land == null) return `<table class="tbl"><tbody><tr><th>매출</th><td class="num">${eok(x.rev)}</td></tr><tr><th>공사비</th><td class="num">${eok(x.con)}</td></tr><tr><th>기간</th><td class="num">${f(x.yr, 1)}년</td></tr><tr><th>감당할 수 있는 토지비</th><td class="num"><b>${py(x.maxLand)}</b></td></tr></tbody></table>`;
    const t = (a, b, c = '') => `<tr><th>${a}</th><td class="num">${b}</td><td class="small muted">${c}</td></tr>`;
    return `<table class="tbl"><tbody>${t('매출', eok(x.rev), x.pubR ? `공공기여 ${f(x.pubR * 100, 1)}%를 뺀 값` : '')}${t('토지비', eok(x.land), py(A.land))}${t('공사비', eok(x.con), `지하 포함 ${f(r.gfaTotal)}㎡`)}${t('그 밖의 비용', eok(x.cost - x.land - x.con), `이 중 이자 ${eok(x.finC)}`)}
      ${t('이익', `<b>${eok(x.profit)}</b>`, `매출의 ${f(x.margin, 1)}% · 들인 돈 대비 연 ${f(x.annual, 1)}%`)}${t('기간', `${f(x.yr, 1)}년`, `착공 전 ${f(x.T.pre)}개월 + 공사 ${f(x.T.con)}개월`)}${t('분양가 10% 하락', `${f(low.margin, 1)}%`, low.profit < 0 ? '손해로 바뀜' : '이익이 남음')}${t('공사비 10% 상승', `${f(hiC.margin, 1)}%`, hiC.profit < 0 ? '손해로 바뀜' : '이익이 남음')}
      ${t('대출을 갚는 분양률', `${f(x.exit)}%`, '매출 중 이만큼 들어와야 대출 원금이 갚아짐')}${t('감당할 수 있는 토지비', py(x.maxLand), `목표 이익률 ${f(A.goal)}% 기준`)}</tbody></table>`;
  }
  /* 하려는 용도 고르기 */
  function usePick(p) {
    const u = box(p).use || '';
    return `<label class="fld inl pp-use"><span>하려는 용도</span><select data-pp-a="use"><option value="">정하지 않음 — 땅에 맞는 용도를 앱이 고름</option>${AP.USES.map((x) => `<option value="${x.code}" ${u === x.code ? 'selected' : ''}>${esc(x.name)}${AP.useFit(p, x.code).st === 'X' ? ' (이 지역 불허)' : ''}</option>`).join('')}</select></label>`;
  }
  /* 모든 용도: 지을 수 있는지, 이 땅과 어울리는지 */
  function usesHtml(p) {
    const cur = box(p).use || '', rows = AP.USES.map((x) => { const t = AP.useFit(p, x.code), U = AP.USE_PLAN[x.code === 'n1' ? 'n2' : x.code] || {}; return { x, t, U, k: t.st === 'X' ? 2 : t.no ? 1 : 0 }; }).sort((a, b) => a.k - b.k);
    return AP.fold('pp-uses', '지을 수 있는 용도', `<div class="tbl-scroll"><table class="tbl pp-ut"><thead><tr><th>용도</th><th>이 땅에서</th><th>먼저 볼 것</th><th></th></tr></thead><tbody>${rows.map(({ x, t, U, k }) => `<tr class="${cur === x.code ? 'on' : ''}"><td><b>${esc(x.name)}</b><br><span class="small muted">${U.type === 'op' ? '운영 사업' : '분양·매각'}</span></td>
      <td class="small">${k === 2 ? chip('err', '불허') : k === 1 ? chip('warn', '어울리지 않음') : t.st === 'C' ? chip('info', '조건부') : chip('ok', '가능')} ${esc(k === 0 ? (t.st === 'C' ? '세부 용도와 규모를 조례에서 확인' : '') : t.no)}</td><td class="small">${esc((U.need || []).slice(0, 2).join(' · '))}</td>
      <td>${k === 2 || cur === x.code ? '' : `<button data-pp="use" data-u="${x.code}">이 용도로</button>`}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">허용 여부는 국토계획법 시행령 별표를 용도 묶음으로 줄인 표라 세부 용도와 조례를 확인해야 합니다. 대지·도로 크기는 통상값입니다. 운영 사업은 용도를 정했을 때만 계획합니다.</p>`, { sub: true, note: `가능·조건부 ${rows.filter((q) => !q.k).length}개` });
  }
  const needHtml = (r) => { const U = AP.USE_PLAN[r.id]; return U && U.need ? `<p><b>이 용도에서 챙길 것</b></p><ul class="small">${U.need.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''; };
  /* 지금 나온 안들이 쓰는 가정값만 */
  function keysFor(p, j, D) {
    const ids = j.rows.map((x) => x.r.id), has = (...a) => a.some((i) => ids.includes(i)), C = { apt: 'cApt', mix: 'cApt', mh: 'cMh', offi: 'cOffi', off: 'cOff', n2: 'cN2', wh: 'cWh' }, on = new Set(['land', 'apt', 'high', 'deep', 'soft', 'acq', 'rate', 'ltv']);
    for (const i of ids) { on.add(C[i] || 'c_' + i); if (D[i] && i !== 'n2') on.add(i); }
    if (has('n2', 'mix', 'offi', 'off')) { on.add('n1'); on.add('n2'); }
    for (const k of ids.every((i) => (AP.USE_PLAN[i] || {}).type === 'op') ? ['cap'] : ['sell', 'goal', 'disc']) on.add(k);
    return Object.keys(D).filter((k) => on.has(k));
  }
  function click(p, b) {
    const g = AP.SitePlan.settings(p);
    if (b.dataset.pp === 'use') { box(p).use = b.dataset.u; box(p).more = false; g.follow = true; return true; }
    if (b.dataset.pp === 'more') { box(p).more = true; return true; }
    if (b.dataset.pp === 'open') { const P = plan(p); g.follow = true; if (!P.need && P.pick.best) set(p, P); return true; }
    return false;
  }
  function change(p, t) { const pp = box(p), k = t.dataset.ppA; if (k === 'old') pp.old = t.value; else if (k === 'use') { pp.use = t.value; pp.more = false; AP.SitePlan.settings(p).follow = true; } else if (t.value === '') delete pp.a[k]; else pp.a[k] = +t.value; }
  return { card, start, click, change, plan, fin, assume, options, _S: S };
})();
