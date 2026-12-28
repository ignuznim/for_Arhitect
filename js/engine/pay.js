/* 급여 계산 — 월급·연봉 실수령, 퇴직금, 실업급여, 수당·연차. 입력값은 이 브라우저에만 저장(프로젝트·GitHub에 넣지 않음) */
(() => {
  const AP = window.AP, esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /* 해마다 바뀌는 기준. 요율은 근로자가 내는 몫(%), lt는 건강보험료에 곱하는 비율이 아니라 소득 대비 전체 요율(%) */
  const YR = {
    2026: { np: 4.75, npMin: 41e4, npMax: 659e4, hi: 3.595, lt: 0.9448, ei: 0.9, mw: 10320, ubMax: 68100 },
    2027: { np: 5, npMin: 41e4, npMax: 659e4, hi: 3.595, lt: 0.9994, ei: 0.9, mw: 10700, ubMax: 68100 },
  };
  const YS = Object.keys(YR).map(Number), clampY = (y) => Math.min(Math.max(y, YS[0]), YS[YS.length - 1]);
  const RN = { np: ['국민연금', '%'], hi: ['건강보험', '%'], lt: ['장기요양(소득 대비 전체 요율)', '%'], ei: ['고용보험', '%'], mw: ['최저임금', '원/시간'], ubMax: ['구직급여 상한', '원/일'] };
  const KEY = 'ap.pay', f10 = (v) => Math.floor(v / 10 + 1e-7) * 10, won = (v) => Math.round(v).toLocaleString('ko-KR'), man = (v) => `${(v / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}만`;
  const DEF = () => ({ v: 'm', kind: 'emp', pay: 3000000, by: 'm', free: 200000, fam: 1, kid: 0, wh: 100, sme: 0, old60: false, year: '', want: '', incl: false, cmp: '',
    start: '', end: '', w3: '', bonus: 0, leaveP: 0, ord: '', age: 35, dis: false, why: 'in', prevM: 0, hours: 40, small: false, ot: 0, nt: 0, hol: 0, hol2: 0, left: 0, rt: {} });
  let S = null, ctx = null, root = null;
  const load = () => { const d = DEF(), s = AP.Store._get(KEY, {}); return Object.assign(d, s, { rt: s.rt || {} }); };
  const keep = () => { try { AP.Store._set(KEY, S); } catch { /* 저장 공간 없음 */ } };

  /* ── 날짜(하루 단위, 시간대 영향 없음) ── */
  const D = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }, DAY = 864e5;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const addM = (t, n) => { const d = new Date(t), day = d.getUTCDate(), r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate(); return r + (Math.min(day, last) - 1) * DAY; };
  const monthsBetween = (a, b) => { let n = 0; while (addM(a, n + 1) <= b) n++; return n; }; // b는 마지막 날의 다음 날

  /* ── 월급에서 떼는 것 ── */
  const rates = (y, rt = (S || {}).rt || {}) => Object.assign({}, YR[clampY(y)], rt[clampY(y)] || {});
  function incomeTax(m, fam) { // 간이세액표: m = 비과세를 뺀 월급여
    const T = AP.PAY_TAX, k = Math.min(Math.max(1, fam), 11) - 1;
    const at = (i) => {
      if (m < T.min) return 0;
      if (m < 1e7) { let a = 0, b = T.rows.length - 1; while (a < b) { const c = (a + b + 1) >> 1; if (T.rows[c][0] <= m) a = c; else b = c - 1; } return T.rows[a][1][i] || 0; }
      const B = T.base10m[i];
      if (m === 1e7) return B;
      if (m <= 14e6) return B + (m - 10e6) * 0.98 * 0.35 + 25000;
      if (m <= 28e6) return B + 1397000 + (m - 14e6) * 0.98 * 0.38;
      if (m <= 30e6) return B + 6610600 + (m - 28e6) * 0.98 * 0.4;
      if (m <= 45e6) return B + 7394600 + (m - 30e6) * 0.4;
      if (m <= 87e6) return B + 13394600 + (m - 45e6) * 0.42;
      return B + 31034600 + (m - 87e6) * 0.45;
    };
    return fam > 11 ? Math.max(0, at(10) - (at(9) - at(10)) * (fam - 11)) : at(k);
  }
  const kidCut = (n) => (n <= 0 ? 0 : n === 1 ? 20830 : 45830 + (n - 2) * 33330);
  function net(gross, o, y) {
    if (o.kind === 'free') { const t = f10(gross * 0.03), l = f10(t * 0.1); return { gross, tax: t, loc: l, ded: t + l, net: gross - t - l, free: true }; }
    const R = rates(y, o.rt), base = Math.max(0, gross - Math.min(o.free || 0, gross));
    const np = o.old60 || !base ? 0 : f10(Math.min(Math.max(Math.floor(base / 1000) * 1000, R.npMin), R.npMax) * R.np / 100);
    const hi = f10(base * R.hi / 100), lt = f10(hi * R.lt / (R.hi * 2)), ei = f10(base * R.ei / 100);
    const t0 = Math.max(0, incomeTax(base, o.fam) - kidCut(o.kid)) * o.wh / 100, cut = o.sme ? Math.min(t0 * o.sme / 100, 2e6 / 12) : 0;
    const tax = f10(t0 - cut), loc = f10(tax * 0.1), ded = np + hi + lt + ei + tax + loc;
    return { gross, base, np, hi, lt, ei, tax, loc, cut, ded, net: gross - ded };
  }
  /* 원하는 실수령액이 나오는 세전 월급(1천원 단위) */
  function grossFor(want, o, y) { let a = 0, b = 1000; while (net(b * 1000, o, y).net < want && b < 1e6) b *= 2; while (a < b) { const c = (a + b) >> 1; if (net(c * 1000, o, y).net >= want) b = c; else a = c + 1; } return a * 1000; }

  /* ── 통상임금·평균임금 ── */
  const paidH = (h) => Math.round((Math.min(h, 40) + (h >= 15 ? Math.min(h, 40) / 40 * 8 : 0)) * 365 / 7 / 12); // 주휴를 넣은 한 달 시간(주 40시간 = 209)
  const dayH = (h) => Math.min(8, h / 5);
  function wage(s) {
    const last = D(s.end), st = D(s.start); if (last == null || st == null || last < st) return null;
    const quit = last + DAY, from = Math.max(st, addM(quit, -3)), days = Math.round((quit - from) / DAY), all = Math.round((quit - st) / DAY);
    const w3 = s.w3 !== '' ? +s.w3 : s.pay * (from > addM(quit, -3) ? days / 91 : 3);
    const add = (+s.bonus + +s.leaveP) * 3 / 12, avg = (w3 + add) / days, h = +s.hours || 40;
    const ordM = s.ord !== '' ? +s.ord : s.pay, ord = ordM / Math.max(1, paidH(h)) * dayH(h);
    return { st, last, quit, from, days, all, w3, add, avg, ordM, ord, use: Math.max(avg, ord), byOrd: ord > avg, h };
  }

  /* ── 퇴직금과 퇴직소득세 ── */
  const RATE = [[14e6, 0.06, 0], [50e6, 0.15, 126e4], [88e6, 0.24, 576e4], [15e7, 0.35, 1544e4], [3e8, 0.38, 1994e4], [5e8, 0.4, 2594e4], [1e9, 0.42, 3594e4], [Infinity, 0.45, 6594e4]];
  const prog = (b) => { const r = RATE.find((x) => b <= x[0]); return Math.max(0, b * r[1] - r[2]); };
  function sevTax(pay, yrs) {
    const y = Math.max(1, yrs), d1 = Math.min(pay, y <= 5 ? 1e6 * y : y <= 10 ? 5e6 + 2e6 * (y - 5) : y <= 20 ? 15e6 + 25e5 * (y - 10) : 4e7 + 3e6 * (y - 20)), c = (pay - d1) / y * 12;
    const d2 = c <= 8e6 ? c : c <= 7e7 ? 8e6 + (c - 8e6) * 0.6 : c <= 1e8 ? 452e5 + (c - 7e7) * 0.55 : c <= 3e8 ? 617e5 + (c - 1e8) * 0.45 : 1517e5 + (c - 3e8) * 0.35;
    const base = Math.max(0, c - d2), tax = f10(prog(base) / 12 * y), loc = f10(tax * 0.1);
    return { y, d1, conv: c, d2, base, tax, loc, net: pay - tax - loc };
  }
  function severance(s) {
    const w = wage(s); if (!w) return null;
    const m = monthsBetween(w.st, w.quit), yrs = Math.floor(m / 12) + (addM(w.st, Math.floor(m / 12) * 12) < w.quit ? 1 : 0);
    const no = w.quit < addM(w.st, 12) ? '1년 미만 근무 — 법정 퇴직금 없음' : w.h < 15 ? '주 15시간 미만 — 법정 퇴직금 없음' : '';
    const pay = no ? 0 : Math.floor(w.use * 30 * w.all / 365);
    return { w, m, no, pay, t: sevTax(pay, yrs) };
  }

  /* ── 실업급여(구직급여) ── */
  const UD = [[1, 120, 120], [3, 150, 180], [5, 180, 210], [10, 210, 240], [Infinity, 240, 270]];
  function unemp(s, yOver) {
    const w = wage(s); if (!w) return null;
    const y0 = new Date(w.last).getUTCFullYear(), y = clampY(yOver || y0), R = rates(y, s.rt), h = Math.min(8, Math.max(4, w.h / 5));
    const low = R.mw * 0.8 * h, max = Math.max(R.ubMax, R.mw * 0.8 * 8), raw = w.use * 0.6, day = Math.floor(Math.max(low, Math.min(raw, max)) + 1e-6);
    const m = monthsBetween(w.st, w.quit) + (+s.prevM || 0), row = UD.find((r) => m / 12 < r[0]), days = row[+s.age >= 50 || s.dis ? 2 : 1];
    const win = Math.min(548, w.all + (+s.prevM || 0) * 30.4), unit = Math.floor(win * 6 / 7); // 주 5일: 일한 날 5 + 주휴 1
    return { w, y, y0, low, max, raw, day, m, days, total: day * days, unit, ok: unit >= 180, by: raw <= low ? '하한액' : raw >= max ? '상한액' : '평균임금의 60%' };
  }

  /* ── 수당·연차 ── */
  function extra(s, y) {
    const h = +s.hours || 40, ordM = s.ord !== '' ? +s.ord : s.pay, mh = paidH(h), hr = ordM / Math.max(1, mh), R = rates(y, s.rt), k = s.small ? 0 : 1;
    const ot = hr * (1 + 0.5 * k) * s.ot, nt = hr * 0.5 * k * s.nt, hol = hr * (1 + 0.5 * k) * s.hol + hr * (1 + k) * s.hol2;
    let lv = null; const st = D(s.start), q = D(s.end) != null ? D(s.end) + DAY : D(AP.today()) + DAY;
    if (st != null && q > st && !s.small && h >= 15) { const m = monthsBetween(st, q), n = Math.floor(m / 12); lv = { n, m, days: n < 1 ? Math.min(11, m) : Math.min(25, 15 + Math.floor((n - 1) / 2)) }; }
    return { h, mh, ordM, hr, ot, nt, hol, sum: ot + nt + hol, mw: R.mw, mwM: R.mw * mh, ok: hr >= R.mw, lv, dayPay: hr * dayH(h), left: hr * dayH(h) * s.left };
  }

  /* ── 화면 ── */
  const V = [['m', '월급 실수령'], ['y', '연봉'], ['s', '퇴직금'], ['u', '실업급여'], ['x', '수당 · 연차']];
  const curY = () => clampY(+S.year || +AP.today().slice(0, 4));
  const money = (k, label, hint, ph) => `<label class="fld"><span>${label}</span><input type="text" inputmode="numeric" data-pay="${k}" data-money value="${S[k] === '' || S[k] == null ? '' : won(+S[k])}" placeholder="${ph || ''}"><em>원</em>${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  const annual = (hint) => `<label class="fld"><span>세전 연봉</span><input type="text" inputmode="numeric" data-pay="annual" data-money value="${won(S.pay * div())}"><em>원</em>${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  const num = (k, label, unit, hint, max) => `<label class="fld"><span>${label}</span><input type="number" min="0" ${max ? `max="${max}"` : ''} step="any" data-pay="${k}" value="${esc(S[k])}"><em>${unit}</em>${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  const sel = (k, label, L, hint) => `<label class="fld"><span>${label}</span><select data-pay="${k}">${L.map(([v, t]) => `<option value="${v}" ${String(S[k]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  const date = (k, label, hint) => `<label class="fld"><span>${label}</span><input type="date" data-pay="${k}" value="${esc(S[k])}">${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
  const chk = (k, label) => `<label class="pay-chk"><input type="checkbox" data-pay="${k}" ${S[k] ? 'checked' : ''}> ${label}</label>`;
  const yearSel = () => sel('year', '적용 연도', [['', `자동(${clampY(+AP.today().slice(0, 4))}년)`], ...YS.map((y) => [y, `${y}년`])]);
  const taxOpt = () => `${num('fam', '공제대상가족', '명', '본인 포함, 배우자·자녀 등')}${num('kid', '그중 8~20세 자녀', '명')}
    ${sel('wh', '세금 떼는 비율', [[80, '80%'], [100, '100%'], [120, '120%']], '회사에 신청한 비율. 연말정산에서 맞춰짐')}
    ${sel('sme', '중소기업 취업자 감면', [[0, '없음'], [90, '청년 90%'], [70, '60세 이상·경력단절·장애인 70%']], '업종·기간 요건은 회사나 세무서에 확인')}`;
  function form() {
    const v = S.v;
    if (v === 'm') return `${annual(`연봉을 넣으면 월급은 ${div()}로 나눠 채움`)}${money('pay', '세전 월급', '월급으로 넣어도 됨. 식대 등 비과세 포함')}
      ${sel('kind', '소득 형태', [['emp', '직장인(4대보험)'], ['free', '프리랜서(3.3%)']])}${money('free', '그중 비과세', '식대는 월 20만원까지')}${yearSel()}${taxOpt()}
      ${money('want', '받고 싶은 실수령액', '넣으면 필요한 세전 월급을 거꾸로 계산', '선택')}<div class="pay-chks">${chk('old60', '만 60세 이상(국민연금 내지 않음)')}</div>`;
    if (v === 'y') return `${annual()}
      ${money('cmp', '비교할 연봉', '이직·협상에서 제안받은 금액', '선택')}${money('free', '월 비과세')}${yearSel()}${taxOpt()}
      <div class="pay-chks">${chk('incl', '퇴직금이 들어 있는 연봉(13으로 나눔)')}${chk('old60', '만 60세 이상')}</div>`;
    const common = `${date('start', '입사일')}${date('end', '마지막 근무일')}${money('pay', '세전 월급')}`;
    const avg = `${money('w3', '마지막 3개월 임금 합계', '비우면 월급으로 계산. 기간에 연장수당 등이 있으면 직접 입력', '자동')}${money('bonus', '1년 상여금 합계')}
      ${money('leaveP', '작년분 연차수당', '퇴직 전 1년 안에 받은 미사용 연차수당')}${money('ord', '월 통상임금', '기본급 + 매달 고정 수당. 비우면 월급', '자동')}${num('hours', '주 소정근로시간', '시간', '', 40)}`;
    if (v === 's') return common + avg;
    if (v === 'u') return `${common}${num('age', '퇴사할 때 나이', '세')}${num('prevM', '전 회사에서 일한 기간', '개월', '이 회사가 첫 직장이면 0. 전 회사를 그만두고 실업급여를 받았거나, 3년 넘게 쉬고 입사했어도 0')}
      ${sel('why', '그만두는 이유', [['in', '권고사직·계약 만료·폐업 등'], ['self', '스스로 사직'], ['bad', '중대한 잘못으로 해고']])}${avg}<div class="pay-chks">${chk('dis', '장애인')}</div>`;
    return `${money('pay', '세전 월급')}${money('ord', '월 통상임금', '기본급 + 매달 고정 수당. 비우면 월급', '자동')}${num('hours', '주 소정근로시간', '시간', '', 40)}${yearSel()}
      ${num('ot', '한 달 연장근로', '시간')}${num('nt', '그중 밤 10시~아침 6시', '시간')}${num('hol', '휴일근로(하루 8시간까지)', '시간')}${num('hol2', '휴일근로(8시간 넘는 부분)', '시간')}
      ${date('start', '입사일', '연차 일수 계산용')}${num('left', '쓰지 못한 연차', '일')}<div class="pay-chks">${chk('small', '상시 근로자 5명 미만 사업장')}</div>`;
  }
  const ym = (m) => (m >= 12 ? `${Math.floor(m / 12)}년${m % 12 ? ` ${Math.round(m % 12)}개월` : ''}` : `${Math.round(m)}개월`);
  const div = () => (S.incl ? 13 : 12);
  const big = (t, v, sub) => `<div class="pay-big"><span>${t}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const rows = (L) => `<table class="tbl pay-t"><tbody>${L.filter(Boolean).map(([k, v, n, c]) => `<tr class="${c || ''}"><th>${k}</th><td class="num">${v}</td><td class="small muted">${n || ''}</td></tr>`).join('')}</tbody></table>`;
  const warn = (t) => `<p class="notice">${t}</p>`;
  function out() {
    const v = S.v, y = curY(), o = S;
    if (v === 'm') {
      const a = net(+S.pay, o, y), Y2 = YS.filter((q) => q !== y), W = +S.want ? grossFor(+S.want, o, y) : 0;
      const want = W ? `<p>실수령 ${won(+S.want)}원을 받으려면 세전 월급이 <b>${won(W)}원</b>(연 ${man(W * 12)}원) 정도여야 합니다.</p>` : '';
      if (a.free) return big('실수령', `${won(a.net)}원`, '소득세 3% + 지방소득세 0.3%') + want + rows([['소득세', won(a.tax), '3%'], ['지방소득세', won(a.loc), '소득세의 10%']]) + '<p class="small muted">다음 해 5월 종합소득세 신고 때 실제 세금과 맞춰 돌려받거나 더 냅니다. 회사 지시를 받으며 출퇴근한다면 계약 이름과 상관없이 근로자로 인정될 수 있습니다.</p>';
      const b = net(+S.pay, o, Y2[0]), L = [['국민연금', 'np', S.old60 ? '60세부터 내지 않음' : `${rates(y).np}%${a.base > rates(y).npMax ? ` · 상한 ${man(rates(y).npMax)}원 기준` : ''}`], ['건강보험', 'hi', `${rates(y).hi}%`], ['장기요양', 'lt', `건강보험료의 ${(rates(y).lt / rates(y).hi / 2 * 100).toFixed(2)}%`], ['고용보험', 'ei', `${rates(y).ei}%`],
        ['소득세', 'tax', `간이세액표 ${S.wh}%${a.cut ? ` · 감면 ${won(a.cut)}원` : ''}`], ['지방소득세', 'loc', '소득세의 10%'], ['공제 합계', 'ded', '', 'sum'], ['실수령', 'net', '', 'sum']], d = b.net - a.net;
      return big('월 실수령', `${won(a.net)}원`, `연봉 ${man(S.pay * div())}원 · 1년 실수령 ${man(a.net * 12)}원 · 매달 떼는 돈 ${won(a.ded)}원(${(a.ded / Math.max(1, a.gross) * 100).toFixed(1)}%)`) + want
        + `<table class="tbl pay-t"><thead><tr><th></th><th class="num">${y}년</th><th class="num">${Y2[0]}년</th><th>${y}년 근거</th></tr></thead><tbody>${L.map(([n, k, t, c]) => `<tr class="${c || ''}"><th>${n}</th><td class="num">${won(a[k])}</td><td class="num">${won(b[k])}</td><td class="small muted">${t}</td></tr>`).join('')}</tbody></table>
        <p class="small muted">같은 월급이면 ${Y2[0]}년 실수령이 ${d ? `${won(Math.abs(d))}원 ${d < 0 ? '적습니다' : '많습니다'}` : '같습니다'}. 소득세는 매달 어림으로 떼는 금액이고 실제 세금은 연말정산에서 정해집니다.</p>`;
    }
    if (v === 'y') {
      const e = Object.assign({}, o, { kind: 'emp' }), A = S.pay * div(), n = (an) => net(an / div(), e, y), a = n(A), c = +S.cmp ? n(+S.cmp) : null;
      const L = []; for (let x = 24e6; x <= 15e7; x += x < 6e7 ? 2e6 : x < 1e8 ? 5e6 : 1e7) L.push(x);
      const near = L.reduce((p, x) => (Math.abs(x - A) < Math.abs(p - A) ? x : p), L[0]);
      return big('월 실수령', `${won(a.net)}원`, `연봉 ${man(A)}원 → 세전 월급 ${won(A / div())}원 · 1년 실수령 ${man(a.net * 12)}원`)
        + (c ? `<p>연봉 ${man(+S.cmp)}원이면 월 실수령 <b>${won(c.net)}원</b> — 지금보다 월 ${won(Math.abs(c.net - a.net))}원, 1년 ${man(Math.abs(c.net - a.net) * 12)}원 ${c.net >= a.net ? '많습니다' : '적습니다'}. 세전 차이 ${man(Math.abs(+S.cmp - A))}원 중 ${+S.cmp !== A ? Math.round((c.net - a.net) * 12 / (+S.cmp - A) * 100) : 0}%가 손에 들어옵니다.</p>` : '')
        + (S.incl ? warn('연봉에 퇴직금을 넣어 매달 나눠 주는 약정은 원칙적으로 효력이 없습니다. 퇴직할 때 따로 받을 수 있는지 계약서를 확인하세요.') : '')
        + `<div class="tbl-scroll pay-list"><table class="tbl"><thead><tr><th>연봉</th><th class="num">세전 월급</th><th class="num">떼는 돈</th><th class="num">월 실수령</th></tr></thead><tbody>${L.map((x) => { const r = n(x); return `<tr class="${x === near ? 'hl' : ''}"><td>${man(x)}원</td><td class="num">${won(x / div())}</td><td class="num">${won(r.ded)}</td><td class="num"><b>${won(r.net)}</b></td></tr>`; }).join('')}</tbody></table></div>`;
    }
    if (v === 's' || v === 'u') {
      const w = wage(S); if (!w) return warn(S.start && S.end ? '마지막 근무일이 입사일보다 빠릅니다.' : '입사일과 마지막 근무일을 넣으면 계산합니다.');
      const basis = [['1일 평균임금', `${won(w.avg)}원`, `${iso(w.from)} ~ ${iso(w.last)} ${w.days}일 동안 ${won(w.w3)}원${w.add ? ` + 상여·연차 3개월분 ${won(w.add)}원` : ''}`], ['1일 통상임금', `${won(w.ord)}원`, `월 ${won(w.ordM)}원 ÷ ${paidH(w.h)}시간 × ${dayH(w.h)}시간`], ['적용', `${won(w.use)}원`, w.byOrd ? '평균임금이 통상임금보다 적어 통상임금을 씀' : '평균임금']];
      if (v === 's') {
        const r = severance(S), t = r.t; if (r.no) return big('퇴직금', '0원', r.no) + warn(r.no.startsWith('1년') ? `${iso(addM(w.st, 12) - DAY)}까지 근무하면 1년이 되어 퇴직금이 생깁니다. 그때 약 ${man(Math.floor(w.use * 30))}원입니다.` : '주 15시간 이상 일한 기간이 1년이 되면 받을 수 있습니다.') + rows(basis);
        return big('세금 뺀 퇴직금', `${won(t.net)}원`, `세전 ${won(r.pay)}원 · 근무 ${Math.floor(r.m / 12)}년 ${r.m % 12}개월(${won(w.all)}일)`)
          + rows([...basis, ['세전 퇴직금', `${won(r.pay)}원`, `${won(w.use)}원 × 30일 × ${won(w.all)}일 ÷ 365`, 'sum'], ['근속연수공제', `${won(t.d1)}원`, `근속 ${t.y}년(1년 미만은 올림)`], ['환산급여', `${won(t.conv)}원`, '(퇴직금 − 공제) ÷ 근속연수 × 12'], ['환산급여공제', `${won(t.d2)}원`, ''], ['퇴직소득세', `${won(t.tax)}원`, `과세표준 ${won(t.base)}원에 기본세율 ÷ 12 × ${t.y}년`], ['지방소득세', `${won(t.loc)}원`, '퇴직소득세의 10%'], ['세금 뺀 금액', `${won(t.net)}원`, '', 'sum']])
          + (w.byOrd ? warn(`${S.ord === '' ? '월급 전부를 통상임금으로 보고 계산했습니다. 기본급과 매달 고정으로 받는 수당만 ‘월 통상임금’에 넣으면 더 정확합니다. ' : ''}평균임금으로만 계산하면 세전 ${won(Math.floor(w.avg * 30 * w.all / 365))}원인데, 통상임금이 더 크면 통상임금으로 계산해야 합니다(근로기준법 제2조 제2항).`) : '')
          + `<ul class="small muted"><li>퇴직금은 원칙적으로 IRP 계좌로 받고, 이때는 세금을 떼지 않습니다. 나눠 연금으로 받으면 10년째까지 퇴직소득세가 30% 줄어듭니다.</li><li>회사는 퇴직일부터 14일 안에 지급해야 합니다(합의하면 미룰 수 있음).</li><li>퇴직연금 DC형은 해마다 연 임금의 1/12 이상이 쌓이는 방식이라 이 계산과 다릅니다. 육아휴직·병가 등이 마지막 3개월에 있으면 그 기간과 임금을 빼야 합니다.</li></ul>`;
      }
      const r = unemp(S), alt = r.y0 === 2026 ? unemp(S, 2027) : null;
      const no = S.why === 'self' ? '스스로 그만두면 원칙적으로 받을 수 없습니다. 임금 체불, 직장 내 괴롭힘, 회사 이전으로 왕복 3시간 이상 통근, 가족 간병 등 정당한 이유가 있으면 예외입니다.' : S.why === 'bad' ? '본인의 중대한 잘못으로 해고되면 받을 수 없습니다.' : !r.ok ? `퇴사 전 18개월의 가입일이 약 ${r.unit}일로 보여 180일에 모자랍니다.` : '';
      return big(no ? '받게 된다면 하루' : '하루 구직급여', `${won(r.day)}원`, `${r.days}일 동안 모두 ${won(r.total)}원 · 4주(28일)마다 약 ${won(r.day * 28)}원`) + (no ? warn(no) : '')
        + rows([...basis, ['평균임금의 60%', `${won(r.raw)}원`, ''], ['하한 ~ 상한', `${won(r.low)} ~ ${won(r.max)}원`, `${r.y}년 퇴사 기준. 하한은 최저임금의 80% × ${Math.min(8, Math.max(4, w.h / 5))}시간`], ['하루 금액', `${won(r.day)}원`, `${r.by} 적용`, 'sum'], ['받는 기간', `${r.days}일`, `${+S.prevM ? `이 회사 ${ym(r.m - S.prevM)} + 전 회사 ${ym(+S.prevM)} = ` : '일한 기간 '}${ym(r.m)}, ${+S.age >= 50 || S.dis ? '50세 이상·장애인' : '50세 미만'}`], ['가입일(어림)', `약 ${r.unit}일`, '퇴사 전 18개월에 180일 이상 필요. 주 5일이면 한 주를 6일로 셈' + (+S.prevM && w.all < 548 ? '. 전 회사 기간은 퇴사 전 18개월 안에 든 날만 인정' : '')]])
        + (alt && alt.day !== r.day ? `<p class="small">2027년 1월 1일 이후에 퇴사하면 하루 ${won(alt.day)}원입니다.</p>` : '') + (r.y0 !== r.y ? warn(`${r.y0}년 기준이 없어 ${r.y}년 기준으로 계산했습니다.`) : '')
        + (r.y === 2027 ? '<p class="small muted">2027년 상한액을 올리는 시행령 개정이 확인되지 않아 68,100원으로 두었고, 하한이 더 높아 하한이 적용됩니다. 개정되면 아래 기준값에서 고치세요.</p>' : '')
        + '<ul class="small muted"><li>퇴사 다음 날부터 12개월 안에 모두 받아야 하므로 바로 신청하는 편이 좋습니다. 처음 7일은 지급되지 않습니다.</li><li>고용24에서 구직 등록과 수급자격 교육을 마친 뒤 고용센터에 신청합니다.</li></ul>';
    }
    const x = extra(S, y);
    return big('통상시급', `${won(x.hr)}원`, `월 ${won(x.ordM)}원 ÷ ${x.mh}시간(주휴 포함)`)
      + warn(x.ok ? `${y}년 최저임금 ${won(x.mw)}원(월 ${won(x.mwM)}원)을 넘습니다.` : `${y}년 최저임금 ${won(x.mw)}원보다 적습니다. 주 ${x.h}시간이면 월 ${won(x.mwM)}원 이상이어야 합니다.`)
      + rows([['연장근로수당', `${won(x.ot)}원`, `${S.ot}시간 × ${S.small ? '1배' : '1.5배'}`], ['야간근로 가산', `${won(x.nt)}원`, S.small ? '5명 미만은 가산 의무 없음' : `${S.nt}시간 × 0.5배`], ['휴일근로수당', `${won(x.hol)}원`, S.small ? '1배' : '8시간까지 1.5배, 넘으면 2배'], ['수당 합계', `${won(x.sum)}원`, '세전', 'sum'],
        ['연차 일수', x.lv ? `${x.lv.days}일` : '-', S.small ? '5명 미만은 법정 연차 없음' : !x.lv ? '입사일을 넣으면 계산' : x.lv.n < 1 ? `근무 ${x.lv.m}개월 — 한 달 개근마다 1일(11일까지)` : `만 ${x.lv.n}년 — 15일부터 2년마다 1일씩, 25일까지`], ['미사용 연차수당', `${won(x.left)}원`, `하루 ${won(x.dayPay)}원 × ${S.left}일`, 'sum']])
      + '<p class="small muted">포괄임금 계약이면 정해진 시간만큼은 월급에 이미 들어 있을 수 있습니다. 연차 일수는 80% 이상 출근했다고 보고 입사일 기준으로 셉니다.</p>';
  }
  function ratesHtml() {
    const y = curY(), R = rates(y), own = S.rt[y] || {};
    return AP.fold('pay-rt', `${y}년 기준값`, `<div class="pay-form">${Object.entries(RN).map(([k, [n, u]]) => `<label class="fld ${own[k] != null ? 'user' : ''}"><span>${n}</span><input type="number" step="any" data-pay-r="${k}" value="${R[k]}"><em>${u}</em></label>`).join('')}</div>
      ${Object.keys(own).length ? '<p><button data-pay-reset>기본값으로 되돌리기</button></p>' : ''}
      <p class="small muted">4대보험은 근로자가 내는 몫입니다. 소득세는 2026년 3월부터 쓰는 간이세액표(소득세법 시행령 별표2)이고 2027년에도 같은 표로 계산합니다. 2027년 고용보험료율 인상안(근로자 1.0%)은 확정이 확인되지 않아 0.9%로 두었습니다. 국민연금 상한 659만원은 2027년 6월까지입니다.</p>`, { note: Object.keys(own).length ? '직접 고친 값 있음' : `국민연금 ${R.np}% · 건강 ${R.hi}% · 최저임금 ${won(R.mw)}원` });
  }
  function draw() {
    root.innerHTML = `<div class="pay"><div class="seg seg-wrap pay-tabs">${V.map(([k, n]) => `<button data-pay-v="${k}" class="${S.v === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="pay-cols"><section class="card"><h3>입력</h3><div class="pay-form">${form()}</div></section><section class="card" id="payOut" aria-live="polite"></section></div>
      <div id="payRt"></div><p class="small muted">입력한 값은 이 브라우저에만 저장되고 프로젝트나 GitHub에는 올라가지 않습니다. 실제 지급액은 회사 규정과 신고 내용에 따라 다를 수 있습니다. <button class="link" data-pay-clear>입력 지우기</button></p></div>`;
    res(); root.querySelector('#payRt').innerHTML = ratesHtml();
  }
  const res = () => { root.querySelector('#payOut').innerHTML = `<h3>결과</h3>${out()}`; };
  const INT = ['fam', 'kid'], TXT = ['kind', 'year', 'start', 'end', 'why'], AUTO = ['w3', 'ord', 'want', 'cmp'];
  function onInput(e) {
    const t = e.target, k = t.dataset.pay; if (!k) return;
    if (t.type === 'checkbox') S[k] = t.checked;
    else if (TXT.includes(k)) S[k] = t.value;
    else {
      const raw = t.value.replace(/[^\d.]/g, '');
      if (t.dataset.money != null) { const tail = t.value.length - t.selectionStart; t.value = raw ? won(+raw) : ''; const c = Math.max(0, t.value.length - tail); try { t.setSelectionRange(c, c); } catch { /* 커서를 옮길 수 없음 */ } }
      let n = raw === '' ? (AUTO.includes(k) ? '' : 0) : +raw;
      if (n !== '') { if (INT.includes(k)) n = Math.floor(n); if (k === 'fam') n = Math.max(1, n); if (k === 'hours') n = Math.min(40, n); if (t.max) n = Math.min(+t.max, n); }
      if (k === 'annual') S.pay = n / div(); else S[k] = n;
      const twin = { annual: 'pay', pay: 'annual' }[k], el = twin && root.querySelector(`[data-pay=${twin}]`); // 연봉과 월급 칸을 서로 맞춤
      if (el) el.value = won(twin === 'pay' ? S.pay : S.pay * div());
    }
    keep(); res();
    if (k === 'year') root.querySelector('#payRt').innerHTML = ratesHtml();
  }
  function mount(el, p, c) {
    ctx = c; root = el; S = load();
    if (!S.end) S.end = AP.today();
    el.addEventListener('input', (e) => {
      if (e.target.dataset.pay === 'incl') { const A = S.pay * div(); S.incl = e.target.checked; S.pay = A / div(); keep(); return res(); } // 연봉은 그대로 두고 월급만 바꿈
      onInput(e);
    });
    el.addEventListener('change', (e) => {
      const k = e.target.dataset.payR; if (!k) return;
      const y = curY(), v = parseFloat(e.target.value); S.rt[y] = S.rt[y] || {};
      if (!(v >= 0) || v === YR[y][k]) delete S.rt[y][k]; else S.rt[y][k] = v;
      keep(); res(); root.querySelector('#payRt').innerHTML = ratesHtml();
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.payV) { S.v = b.dataset.payV; keep(); draw(); } else if (b.dataset.payReset != null) { delete S.rt[curY()]; keep(); draw(); } else if (b.dataset.payClear != null) { S = Object.assign(DEF(), { v: S.v, end: AP.today() }); keep(); draw(); }
    });
    draw();
  }
  AP.Pay = { mount, net, incomeTax, grossFor, wage, severance, sevTax, unemp, extra, DEF, YR };
})();
