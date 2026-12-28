/* UI */
(function () {
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 2) => (n == null || n === '' || !isFinite(n) ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d }));
  const lawLink = (rule) => `https://www.law.go.kr/${rule.ordinance ? '자치법규' : '법령'}/${encodeURIComponent(rule.law.split(' / ')[0].replace(/\s/g, ''))}`;

  const state = { tab: 'site', projectId: null, addrResults: [], lawCheck: {}, caps: {}, addVersionFor: null, msg: '' };

  /* 지역지구별 관련 법령 */
  const FLAG_LAWS = {
    dupa: ['국토의 계획 및 이용에 관한 법률 제49조~제54조(지구단위계획)'],
    altitude: ['국토의 계획 및 이용에 관한 법률 제37조(용도지구)', '해당 도시관리계획 결정'],
    landscape: ['국토의 계획 및 이용에 관한 법률 제37조', '경관법', '시·도 경관조례'],
    fireproof: ['건축법 제51조(방화지구 안의 건축물)'],
    heritage: ['국가유산기본법', '문화유산의 보존 및 활용에 관한 법률(현상변경 허가)'],
    military: ['군사기지 및 군사시설 보호법'],
    edu: ['교육환경 보호에 관한 법률'],
    gb: ['개발제한구역의 지정 및 관리에 관한 특별조치법'],
    redevelop: ['도시 및 주거환경정비법', '도시재정비 촉진을 위한 특별법'],
    road: ['국토의 계획 및 이용에 관한 법률(도시·군계획시설)', '도로법'],
    forest: ['산지관리법(산지전용허가)'],
    farm: ['농지법(농지전용허가)'],
    river: ['하천법', '소하천정비법'],
    livestock: ['가축분뇨의 관리 및 이용에 관한 법률'],
    aviation: ['공항시설법(장애물 제한표면)'],
  };

  /* ── 프로젝트 ─────────────────────────────── */
  function current() {
    let p = state.projectId && AP.Store.getProject(state.projectId);
    if (!p) {
      const list = AP.Store.projects();
      p = list[0];
      if (!p) { p = AP.newProject('새 프로젝트'); AP.Store.saveProjects([p]); } // 빈 기본 프로젝트는 수정 전까지 GitHub에 올리지 않음
      state.projectId = p.id;
    }
    return p;
  }
  function save(p) { AP.Store.saveProject(p); }
  function setPath(obj, path, value) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]] = o[ks[i]] ?? {};
    o[ks[ks.length - 1]] = value;
  }
  function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
  }

  /* ── 공통 위젯 ────────────────────────────── */
  /* 건폐율·용적률 표: 용도지역별 상한 후보와 최솟값 */
  const densityRows = (d) => {
    const multi = (d.parts || []).length > 1;
    const cell = (v, min, extra = '') => (v == null ? '<span class="muted">DB 미수록</span>' : v === min ? `<b>${extra}${fmt(v)}%</b>` : `${extra}${fmt(v)}%`);
    return (d.parts || []).map((z) => {
      const ind = multi ? '└ ' : '';
      const cls = multi ? ' class="small"' : '';
      return `${multi ? `<tr class="sub"><td colspan="3"><b>${esc(z.name)}</b> ${fmt(z.area)}㎡</td></tr>` : ''}
        <tr><td${cls}>${ind}국토계획법 제77·78조(법률)</td><td${cls}>${cell(z.actBcr, z.bcr)}</td><td${cls}>${cell(z.actFar, z.far)}</td></tr>
        <tr><td${cls}>${ind}국토계획법 시행령 제84·85조</td><td${cls}>${cell(z.law.bcr, z.bcr)}</td><td${cls}>${z.law.farMax === z.far ? `<b>${fmt(z.law.farMin)}~${fmt(z.law.farMax)}%</b>` : `${fmt(z.law.farMin)}~${fmt(z.law.farMax)}%`}</td></tr>
        <tr><td${cls}>${ind}조례 (${esc(z.ordSource || d.urbanOrdinance || '미선택')})</td><td${cls}>${cell(z.ordBcr, z.bcr)}</td><td${cls}>${cell(z.ordFar, z.far)}</td></tr>
        ${z.dupaBcr != null || z.dupaFar != null ? `<tr><td${cls}>${ind}지구단위계획(입력값)</td><td${cls}>${z.dupaBcr != null ? cell(z.dupaBcr, z.bcr) : '-'}</td><td${cls}>${z.dupaFar != null ? cell(z.dupaFar, z.far) : '-'}</td></tr>` : ''}
        ${multi ? `<tr><td class="small">${ind}<b>최솟값</b>${d.mode === 'each' ? ' · 부분 최대 규모' : ''}</td><td class="small"><b>${fmt(z.bcr)}%</b>${d.mode === 'each' ? ` · ${fmt(z.maxBA)}㎡` : ''}</td><td class="small"><b>${fmt(z.far)}%</b>${d.mode === 'each' ? ` · ${fmt(z.maxGFA)}㎡` : ''}</td></tr>` : ''}`;
    }).join('');
  };
  const input = (p, path, opt = {}) => {
    const v = getPath(p, path) ?? '';
    return `<label class="fld ${opt.cls || ''}"><span>${esc(opt.label)}</span>
      <input data-bind="${path}" type="${opt.type || 'text'}" value="${esc(v)}" placeholder="${esc(opt.ph || '')}" ${opt.step ? `step="${opt.step}"` : ''}>
      ${opt.unit ? `<em>${esc(opt.unit)}</em>` : ''}</label>`;
  };
  /* 자동값(상한·추정)을 보여주고, 사용자가 고치면 그 값을 쓰는 입력칸 */
  const autoInput = (p, path, autoVal, opt = {}) => {
    const uv = getPath(p, path);
    const user = uv !== '' && uv != null;
    const v = user ? uv : (autoVal ?? '');
    return `<label class="fld ${user ? 'user' : 'auto'}"><span>${esc(opt.label)} ${user
      ? `<button class="x reset" data-act="reset-field" data-path="${path}" title="자동값(${esc(autoVal ?? '-')})으로 되돌리기">↺ 자동</button>`
      : '<i class="tag">자동</i>'}</span>
      <input data-bind="${path}" data-auto="${esc(autoVal ?? '')}" type="number" step="${opt.step || 'any'}" value="${esc(v)}">
      ${opt.unit ? `<em>${esc(opt.unit)}</em>` : ''}${opt.hint ? `<small class="hint">${esc(opt.hint)}</small>` : ''}</label>`;
  };
  const badge = (status) => ({
    required: '<b class="badge req">필요</b>', check: '<b class="badge chk">검토 필요</b>', na: '<b class="badge na">해당 없음</b>', custom: '<b class="badge cus">추가</b>',
    O: '<b class="badge ok">허용</b>', C: '<b class="badge chk">조례·조건부</b>', X: '<b class="badge req">불허</b>', '?': '<b class="badge na">?</b>',
  }[status] || '');

  /* ── 렌더 ─────────────────────────────────── */
  /* ── 메뉴: 건축 업무 흐름(기획 → 설계 → 인허가·관리) 순서 ── */
  const NAV = [
    { g: '1 기획 · 규모 검토', items: [
      ['site', '01', '대지 정보', '주소·필지·용도지역·지역지구·지구단위계획'],
      ['review', '02', '법규 · 규모 검토', '건폐율·용적률·높이·주차·인허가 판정·주거 사업'],
      ['studio', '03', '대지 분석 · 매스', '교통·상권·일조·3D 매스 스터디'] ] },
    { g: '2 설계', items: [
      ['siteplan', '04', '배치 계획 · 개요', '법규 자동 배치·코어·용도별 최대안·건축개요'],
      ['program', '05', '프로그램 · 평면', '실 구성·면적표'],
      ['parking', '06', '주차 계획', '지하 이격·주차 배치'],
      ['drawings', '07', '도면 목록 · 발행', '도면 목록·표제란·발행 기록'] ] },
    { g: '3 인허가 · 사업 관리', items: [
      ['schedule', '08', '인허가 일정 · 체크리스트', '개략 공정표·단계별 할 일'],
      ['records', '09', '협의 · 기록 · 비용', '보완·협의 기록·연락처·비용'] ] },
    { g: '직장 생활', foot: true, items: [
      ['pay', '₩', '급여 계산', '월급·연봉 실수령, 퇴직금, 실업급여, 수당·연차'] ] },
    { g: '관리', foot: true, items: [
      ['law', 'DB', '법규 기준 · DB', '적용 기준일·조항 버전·개정 현황'],
      ['settings', 'SET', '프로젝트 · 설정', '내보내기·저장소·외부 연결'] ] },
  ];
  const NAV_FLAT = NAV.flatMap((g) => g.items.map(([id, no, name, desc]) => ({ id, no, name, desc, g: g.g, foot: g.foot })));
  const ALIAS = { project: 'law', lawdb: 'law', checklist: 'schedule', siteinfo: 'studio', model: 'studio' };
  function renderNav() {
    const on = state.tab === 'report' ? 'review' : state.tab;
    $('#tabs').innerHTML = NAV.map((g) => `<div class="nav-group ${g.foot ? 'foot' : ''}">${esc(g.g)}</div>${g.items.map(([id, no, name, desc]) =>
      `<button data-tab="${id}" class="${on === id ? 'on' : ''}" title="${esc(desc)}"><i>${no}</i>${esc(name)}</button>`).join('')}`).join('');
  }
  /* 이전·다음 단계 이동 (업무 흐름 순서) */
  function stepNav() {
    const L = NAV_FLAT.filter((x) => !x.foot), i = L.findIndex((x) => x.id === (state.tab === 'report' ? 'review' : state.tab));
    if (i < 0) return '';
    const prev = L[i - 1], next = L[i + 1];
    return `<nav class="stepnav no-print">${prev ? `<button data-tab-go="${prev.id}"><small>이전 단계</small>← ${prev.no} ${esc(prev.name)}</button>` : '<span></span>'}
      ${next ? `<button class="next" data-tab-go="${next.id}"><small>다음 단계 · ${esc(next.desc)}</small>${next.no} ${esc(next.name)} →</button>` : '<span></span>'}</nav>`;
  }

  /* ── 접기 카드: 주요 내용만 펼쳐 두고 나머지는 접음. 펼침 상태는 이 브라우저에 기억 ── */
  const FOLDS = (() => { try { return JSON.parse(localStorage.getItem('ap.folds') || '{}'); } catch { return {}; } })();
  AP.fold = (key, head, body, o = {}) => {
    const open = state.tab === 'report' || state.ckPrint || (FOLDS[key] ?? !!o.open);
    return `<details class="${o.sub ? 'fold sub' : 'card fold'} ${o.cls || ''}" data-fold="${esc(key)}" ${open ? 'open' : ''}>
      <summary><span class="fold-t">${head}</span>${o.note ? `<span class="fold-note">${o.note}</span>` : ''}<span class="fold-hint"></span></summary>
      <div class="fold-body">${body}</div></details>`;
  };
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches || !d.matches('details[data-fold]') || state.tab === 'report') return;
    FOLDS[d.dataset.fold] = d.open;
    try { localStorage.setItem('ap.folds', JSON.stringify(FOLDS)); } catch { /* 저장 공간 없음 */ }
  }, true);
  AP.foldOpen = (key, def) => state.tab === 'report' || !!state.ckPrint || (FOLDS[key] ?? !!def);
  const fold = AP.fold;
  /* 토지이음 토지이용계획 열람 상세 — PNU(19자리)만으로 해당 필지가 바로 열림 */
  AP.eumLand = (pnu) => `https://www.eum.go.kr/web/ar/lu/luLandDet.jsp?pnu=${encodeURIComponent(pnu)}&mode=search&isNoScr=script&selGbn=umd`;

  /* 그리는 도중(입력칸이 지워지며 생기는 blur→change 등)에 다시 그리기가 겹치면 끝난 뒤 한 번 더 그림 */
  let rendering = false, renderAgain = false;
  function render() {
    if (rendering) { renderAgain = true; return; }
    rendering = true;
    try { renderNow(); } finally { rendering = false; }
    if (renderAgain) { renderAgain = false; render(); }
  }
  function renderNow() {
    if (state.tab === 'home' && hasSite(current())) state.tab = 'review';
    if (ALIAS[state.tab]) { if (state.tab === 'checklist') state.schedView = 'checklist'; state.tab = ALIAS[state.tab]; }
    const p = current();
    const sel = $('#projectSelect');
    sel.innerHTML = AP.Store.projects().map((x) => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    renderNav();
    const nav = NAV_FLAT.find((x) => x.id === (state.tab === 'report' ? 'review' : state.tab)) || {};
    $('#pageStep').textContent = nav.foot ? nav.g : `${nav.g || ''} · ${nav.no || ''}`;
    $('#pageTitle').textContent = state.tab === 'report' ? '법규 검토 보고서' : nav.name || '';
    $('#ctx').innerHTML = contextBar(p);
    const view = $('#view');
    const fn = { home: viewHome, site: viewSite, review: viewReview, report: viewReport, schedule: viewSchedule, records: viewRecords, drawings: viewDrawings, studio: viewMod, siteplan: viewMod, parking: viewMod, program: viewMod, pay: viewMod, law: viewLaw, settings: viewSettings }[state.tab] || viewSite;
    view.innerHTML = fn(p) + (['studio', 'report', 'home'].includes(state.tab) ? '' : stepNav());
    document.body.classList.toggle('home-mode', state.tab === 'home');
    document.body.classList.toggle('pay-mode', state.tab === 'pay'); // 대지·프로젝트와 상관없는 화면
    if (state.focusAddr) {
      state.focusAddr = false;
      const ai = view.querySelector('[data-addr-q]');
      if (ai) { ai.focus(); ai.setSelectionRange(ai.value.length, ai.value.length); }
    }
    if (state.tab !== 'studio' && AP.Site3D) AP.Site3D.unmount();
    if (MODS[state.tab] && AP[MODS[state.tab]]) AP[MODS[state.tab]].mount($('#modroot'), p, modCtx);
    document.body.classList.toggle('report-mode', state.tab === 'report');
    document.body.classList.toggle('tab-wide', state.tab === 'studio');
    // 모바일(가로 메뉴): 선택한 메뉴가 보이도록 메뉴 줄만 가로로 이동 — 첫 화면에서 메뉴가 다시 보인 뒤에 계산
    const tabs = $('#tabs'), on = tabs.querySelector('button.on');
    if (on && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2;
  }

  /* 첫 화면: 주소 검색창 하나. 대지를 고르면 바로 02 법규 · 규모 검토로 */
  const hasSite = (p) => !!((p.site.parcels || []).length || p.site.zone);   // 주소를 조회해 대지가 정해졌는가
  function viewHome(p) {
    const others = AP.Store.projects().filter((x) => x.id !== p.id && hasSite(x));
    const busy = /중…$/.test(state.msg || '');
    return `<div class="home">
      <div class="home-brand">ARCH·REVIEW</div>
      <h1>어디에 지을까요?</h1>
      <p class="home-sub">대지 주소를 넣으면 용도지역·건폐율·용적률·높이·주차·필요한 인허가를 바로 검토합니다.</p>
      <div class="home-search">
        <input data-addr-q value="${esc(state.addrInput || '')}" placeholder="도로명 또는 지번 주소 — 예: 마포구 월드컵북로 396" autocomplete="off" autofocus>
        <button class="primary" data-act="lookup" ${busy ? 'disabled' : ''}>${busy ? '조회 중…' : '검토 시작'}</button>
      </div>
      ${state.addrResults.length ? `<ul class="addr-drop home-drop" role="listbox">${state.addrResults.map((a, i) => `<li class="${i === state.addrSel ? 'on' : ''}" data-act-li="pick-addr" data-i="${i}" role="option">
        <div><i class="tag">도로명</i>${a.road ? esc(a.road) : '<span class="muted">-</span>'}${a.bldg ? ` <span class="muted">(${esc(a.bldg)})</span>` : ''}</div>
        <div><i class="tag">지번</i>${a.parcel ? esc(a.parcel) : '<span class="muted">-</span>'}</div></li>`).join('')}</ul>` : ''}
      <p class="home-msg">${esc(state.msg || '')}</p>
      <div class="home-links">
        <button class="link" data-tab-go="site">주소 없이 직접 입력</button>
        <span>·</span><button class="link" data-tab-go="pay">급여 계산</button>
        ${others.length ? `<span>·</span><select data-act-sel="open-project"><option value="">이전 프로젝트 열기 (${others.length})</option>${others.map((x) => `<option value="${x.id}">${esc(x.name)} — ${esc(x.site.address || '')}</option>`).join('')}</select>` : ''}
      </div>
    </div>`;
  }

  /* 용도지역 표시 — 한 대지에 둘 이상이면 모두(면적과 함께) */
  function zonesLabel(s, z) {
    const zs = (s.zones || []).filter((x) => x && x.zone);
    if (zs.length > 1) return zs.map((x) => ((AP.zoneByCode(x.zone) || {}).name || x.zone) + (+x.area ? ` ${fmt(+x.area)}㎡` : '')).join(' · ');
    return z ? z.name : '';
  }
  /* 프로젝트 핵심 정보 (모든 화면 상단) */
  function contextBar(p) {
    const s = p.site, z = AP.zoneByCode(s.zone);
    const place = [(AP.regionById(s.region) || {}).name, s.sigungu].filter(Boolean).join(' ');
    const item = (k, v, cls = '') => `<div class="${cls}"><span>${k}</span><b>${v || '<em>미입력</em>'}</b></div>`;
    return item('주소', esc(s.address || '') + (s.address ? esc(AP.SiteGeo.label(p)) : ''), 'wide') + item('지자체', esc(place)) + item('용도지역', esc(zonesLabel(s, z)))
      + item('대지면적', s.siteArea ? `${fmt(AP.num(s.siteArea))} ㎡` : '', 'num')
      + `<div class="num link-cell" data-tab-go="law" title="법규 적용 기준 바꾸기"><span>법규 기준일 ↗</span><b>${esc(AP.Law.baseDate(p))} <small>${p.law.mode === 'fixed' ? '고정' : '최신'}</small></b></div>`;
  }

  /* 대지 분석 · 주차 계획 · 평면 구성 — 각 모듈이 #modroot 안을 직접 그리고 이벤트를 처리 */
  const MODS = { studio: 'SitePage', siteplan: 'SitePlan', parking: 'Parking', program: 'Program', pay: 'Pay' };
  function viewMod() { return '<div id="modroot" class="modroot"></div>'; }
  const modCtx0 = { current: () => current(), save: (p) => save(p), toast: (m) => toast(m), render: () => render(), caps: () => state.caps || {} };
  AP.SiteGeo.bind(modCtx0);
  AP.Dupa.bind(modCtx0);
  AP.Housing.bind(modCtx0);
  const modCtx = { current: () => current(), save: (p) => save(p), toast: (m) => toast(m), openSheet: (h) => openSheet(h), render: () => render(), go: (tab) => { state.tab = tab; render(); window.scrollTo(0, 0); } };

  /* 대지 3D 모형 (js/model/site3d.js — 대지 분석 페이지에서 처음 보일 때 불러옴) */
  let modelLoading = null;
  AP.loadSite3D = () => {
    if (AP.Site3D) return Promise.resolve(AP.Site3D);
    modelLoading = modelLoading || import(new URL('js/model/site3d.js' + ((document.querySelector('script[src*="js/app.js"]') || {}).src || '').replace(/^[^?]*/, ''), document.baseURI).href).then(() => AP.Site3D).catch((err) => { modelLoading = null; throw err; });
    return modelLoading;
  };

  /* 관리: 법규 기준 · DB (적용 기준일 + 조항별 버전 + 수록 조항·개정 현황) */
  function viewLaw(p) { return lawBasis(p) + viewLawDB(p); }
  function lawBasis(p) {
    const rules = AP.Law.applicableRules(p);
    const base = AP.Law.baseDate(p);
    return `


    <section class="card">
      <h2>법규 적용 기준</h2>
      <p class="muted small">법규는 시행일별 버전으로 관리됩니다. 진행 상황에 따라 최신 법규 또는 특정 시점의 종전 규정을 적용합니다.</p>
      <div class="radio-cards">
        <label class="rc ${p.law.mode === 'latest' ? 'on' : ''}"><input type="radio" name="lawmode" value="latest" data-bind="law.mode" ${p.law.mode === 'latest' ? 'checked' : ''}>
          <b>최신 법규 적용</b><span>오늘(${AP.today()}) 시행 중인 규정으로 검토합니다. 계획 초기 단계에 권장.</span></label>
        <label class="rc ${p.law.mode === 'fixed' ? 'on' : ''}"><input type="radio" name="lawmode" value="fixed" data-bind="law.mode" ${p.law.mode === 'fixed' ? 'checked' : ''}>
          <b>기준일 고정(종전 규정)</b><span>지정한 날짜에 시행 중이던 규정으로 검토합니다. 허가 신청 후 개정된 경우 등 경과규정 적용 시.</span></label>
      </div>
      ${p.law.mode === 'fixed' ? `<div class="grid3">
        ${input(p, 'law.baseDate', { label: '기준일', type: 'date' })}
        <label class="fld"><span>기준일 사유</span><select data-bind="law.baseReason">
          ${['', '건축허가 신청일', '건축심의 신청일', '사전결정 신청일', '지구단위계획 결정고시일', '설계 계약일', '기타'].map((x) => `<option ${p.law.baseReason === x ? 'selected' : ''}>${x}</option>`).join('')}
        </select></label>
      </div>` : ''}
      <p class="callout">현재 적용 기준일: <b>${base}</b> ${p.law.mode === 'fixed' ? `(${esc(p.law.baseReason || '기준일 고정')})` : '(최신)'}</p>

    </section>
    ${fold('law-pins', '조항별 적용 버전', `      <p class="muted small">경과규정·특례 등으로 개별 조항만 다른 버전을 고정할 수 있습니다. '자동'은 위 기준일을 따릅니다.</p>
      <table class="tbl">
        <thead><tr><th>구분</th><th>조항</th><th>근거</th><th>적용 버전</th><th>상태</th></tr></thead>
        <tbody>${rules.map((r) => {
          const res = AP.Law.resolve(p, r.id);
          const vs = AP.Law.versionsOf(r.id);
          const st = res.isCurrent ? '<b class="badge ok">현행</b>' : '<b class="badge chk">종전 규정</b>';
          const up = res.upcoming.length ? ` <b class="badge cus">시행예정 ${esc(res.upcoming[0].from)}</b>` : '';
          return `<tr><td>${esc(r.category)}</td><td>${esc(r.title)}${r.verify ? ' <span class="warn-dot" title="개략값 — 원문 확인 권장">⚠</span>' : ''}</td>
            <td class="small">${esc(r.law)} ${esc(r.article)}</td>
            <td><select data-pin="${r.id}"><option value="">자동 (${esc(res.pinned ? '' : res.version.label)})</option>
              ${vs.map((v) => `<option value="${esc(v.key)}" ${p.law.pins[r.id] === v.key ? 'selected' : ''}>${esc(v.label)}${v.from ? ' · ' + v.from : ''}${v.user ? ' (사용자)' : ''}</option>`).join('')}</select></td>
            <td>${st}${res.pinned ? ' <b class="badge cus">고정</b>' : ''}${up}</td></tr>`;
        }).join('')}</tbody>
      </table>
      <div class="row gap"><button data-act="to-latest">모든 조항 최신 법규로 갱신</button></div>`, { note: `경과규정·특례로 일부 조항만 다른 버전을 쓸 때 — ${rules.length}개 조항 ${Object.keys(p.law.pins || {}).length ? `· 개별 고정 ${Object.keys(p.law.pins).length}개` : ''}` })}`;
  }

  /* 1. 대지 · 관련 법규 */
  function viewSite(p) {
    const s = p.site;
    const caps = state.caps || {};
    return `
    <section class="card">
      <h2>대지 위치</h2>
      <div class="row gap align-end">
        <label class="fld grow"><span>${(s.parcels || []).length ? '주소 검색 — 다른 곳이면 새 대지로 바뀌고, 맞닿은 필지(250m 안)면 대지 구성에 추가됩니다' : '주소(도로명 또는 지번) — Enter로 검색'}</span>
          <input data-addr-q value="${esc(state.addrInput || '')}" placeholder="${(s.parcels || []).length ? '추가하거나 바꿀 주소 — 예: 상암동 1601' : '예: 마포구 월드컵북로 396 또는 상암동 1601'}" autocomplete="off"></label>
        <button class="primary" data-act="lookup">주소 조회</button>
        ${(s.parcels || []).length ? '<button data-act="site-new" title="지금 대지의 필지·용도지역·지역지구를 지우고 새 주소로 시작합니다">새 대지로 시작</button>' : ''}
        ${(() => { const pnu = s.pnu || ((AP.SiteGeo.active(p)[0] || {}).pnu); return pnu
          ? `<a class="btn" href="${esc(AP.eumLand(pnu))}" target="_blank" rel="noopener" title="토지이음 토지이용계획 열람 — PNU ${esc(pnu)}">토지이음에서 보기 ↗</a>`
          : '<a class="btn" href="https://www.eum.go.kr/web/am/amMain.jsp" target="_blank" rel="noopener" title="대지를 조회하면 그 필지가 바로 열립니다">토지이음 열기 ↗</a>'; })()}
      </div>
      ${state.addrResults.length ? `<ul class="addr-drop" role="listbox">${state.addrResults.map((a, i) => `<li class="${i === state.addrSel ? 'on' : ''}" data-act-li="pick-addr" data-i="${i}" role="option">
        <div><i class="tag">도로명</i>${a.road ? esc(a.road) : '<span class="muted">-</span>'}${a.bldg ? ` <span class="muted">(${esc(a.bldg)})</span>` : ''}</div>
        <div><i class="tag">지번</i>${a.parcel ? esc(a.parcel) : '<span class="muted">-</span>'}</div></li>`).join('')}</ul>
        <p class="small muted">↑↓로 고르고 Enter, 또는 클릭해서 필지를 선택하세요${(s.parcels || []).length ? (state.addMode === 'new' ? ' — 고른 필지로 <b>새 대지</b>를 시작합니다' : ' — 지금 대지와 250m 안이면 대지 구성에 <b>추가</b>, 더 멀면 <b>새 대지</b>로 바뀝니다') : ''}. Esc로 닫습니다.</p>` : ''}
      <p class="muted small">${caps.vworld ? '브이월드 API 연결됨 — 주소 조회 시 용도지역·지역지구·대지면적을 자동 입력합니다.'
        : '자동 조회를 쓰려면 <b>프로젝트 · 설정 → 외부 데이터 연결</b>에 브이월드 인증키를 입력하세요. 지금은 아래 항목을 직접 입력하는 <b>수동 모드</b>입니다.'}
        ${state.msg ? `<br><b>${esc(state.msg)}</b>` : ''}</p>
      ${s.landUseRaw && s.landUseRaw.length ? fold('site-landuse', '토지이용계획 조회 원문', `<ul class="chips">${s.landUseRaw.map((u) => `<li>${esc(u.name)}${u.conflict ? ` <em>(${esc(u.conflict)})</em>` : ''}</li>`).join('')}</ul>`, { sub: true, note: `${s.landUseRaw.length}건 · ${esc(s.lookupAt)} · PNU ${esc(s.pnu)}` }) : ''}
    </section>

    ${AP.SiteGeo.card(p, state.caps || {})}

    <section class="card">
      <h2>대지 현황</h2>
      <div class="grid4">
        <label class="fld"><span>광역 지자체</span><select data-bind="site.region"><option value="">선택</option>
          ${AP.REGIONS.map((r) => `<option value="${r.id}" ${s.region === r.id ? 'selected' : ''}>${r.name}</option>`).join('')}</select></label>
        <label class="fld"><span>기초 지자체(시·군·구)</span><select data-bind="site.sigungu" ${(AP.SIGUNGU[s.region] || []).length ? '' : 'disabled'}><option value="">${s.region === 'sejong' ? '해당 없음(단층제)' : '선택'}</option>
          ${(AP.SIGUNGU[s.region] || []).map((n) => `<option ${s.sigungu === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="fld"><span>용도지역${(s.zones || []).length > 1 ? ' <i class="tag">필지별 · 제84조</i>' : ''}</span><select data-bind="site.zone" ${(s.parcels || []).length > 1 ? 'disabled title="필지별 용도지역은 위 대지 구성 표에서 정합니다"' : ''}><option value="">선택</option>
          ${AP.ZONES.map((z) => `<option value="${z.code}" ${s.zone === z.code ? 'selected' : ''}>${z.name}</option>`).join('')}</select></label>
        ${input(p, 'site.siteArea', { label: (s.parcels || []).length ? '대지면적(필지 합계 − 제척)' : '대지면적', unit: '㎡', type: 'number' })}
        ${input(p, 'site.landCategory', { label: '지목', ph: '대, 전, 답, 임야…' })}
        ${input(p, 'site.roadWidth', { label: '접도 도로 너비', unit: 'm', type: 'number' })}
        ${input(p, 'site.frontage', { label: '도로 접함 길이', unit: 'm', type: 'number' })}
        ${input(p, 'site.heightLimit', { label: '높이 제한(고도지구 등)', unit: 'm', type: 'number' })}
      </div>
      <h3 class="mt">지역 · 지구 · 구역</h3>
      <div class="flag-on">${s.flags.filter(AP.flagById).length ? s.flags.filter(AP.flagById).map((f) => `<span class="chip on">${esc(AP.flagById(f).name)}</span>`).join(' ') : '<span class="muted small">해당 없음 (주소 조회 시 자동 선택)</span>'}</div>
      ${fold('site-flags', '지역·지구·구역 직접 고르기', `<div class="flags">${AP.FLAGS.map((f) => `<label class="chk" title="${esc(f.name)}"><input type="checkbox" data-flag="${f.id}" ${s.flags.includes(f.id) ? 'checked' : ''}><span>${esc(f.short || f.name)}</span></label>`).join('')}</div>`, { sub: true, note: `${AP.FLAGS.length}개 항목 중 ${s.flags.length}개 해당` })}
      ${(s.zones || []).length > 1 && (s.zones || []).some((z) => (AP.zoneByCode(z.zone) || {}).group === '상업') ? `<label class="chk"><input type="checkbox" data-bind="site.stripCommercial" ${s.stripCommercial ? 'checked' : ''}> 도로변에 띠 모양으로 지정된 상업지역에 걸침 <span class="small muted">(국토계획법 시행령 제94조: 가중평균 기준 660㎡)</span></label>` : ''}
    </section>

    ${s.flags.includes('dupa') ? fold('site-dupa', '지구단위계획', `
      <div class="grid4">
        ${input(p, 'site.dupaBcr', { label: '건폐율(결정)', unit: '%', type: 'number' })}
        ${input(p, 'site.dupaFar', { label: '적용 용적률(기준/허용)', unit: '%', type: 'number' })}
        ${input(p, 'site.dupaHeight', { label: '최고 높이(결정)', unit: 'm', type: 'number' })}
        <label class="chk"><input type="checkbox" data-bind="site.dupaChange" ${s.dupaChange ? 'checked' : ''}> 지구단위계획 변경 필요</label></div>
      <p class="small muted">결정값은 법규 검토의 건폐율·용적률·높이 상한 비교에 들어갑니다. 아래에서 고시를 찾아 최종 고시 값을 바로 적용할 수 있습니다.</p>
      ${fold('dupa-find', '고시 찾기 · 고시 이력', AP.Dupa.card(p, state.caps || {}), { sub: true, open: !s.dupaFar, note: `${esc(s.dupaName || '구역명 미입력')} · 기록 ${(s.dupaGosi || []).length}건` })}`,
      { open: true, note: [s.dupaBcr && `건폐율 ${esc(s.dupaBcr)}%`, s.dupaFar && `용적률 ${esc(s.dupaFar)}%`, s.dupaHeight && `높이 ${esc(s.dupaHeight)}m`].filter(Boolean).join(' · ') || '결정값 미입력' }) : ''}`;
  }

  /* 용도 선택지: 해당 용도지역에서 건축할 수 없는 용도(X)는 빼고, 조례·조건부(C)는 표시 */
  function useOptions(zone, selected) {
    return AP.USES.map((x) => {
      const st = zone ? AP.useStatus(zone.code, x.code) : '';
      if (st === 'X' && x.code !== selected) return '';
      const tag = st === 'C' ? ' (조례·조건부)' : st === 'X' ? ' (불허 — 변경 필요)' : '';
      return `<option value="${x.code}" ${selected === x.code ? 'selected' : ''}>${x.name}${tag}</option>`;
    }).join('');
  }

  /* 02. 법규 · 규모 검토 — 위: 핵심 결과 요약 + 계획안 입력 / 아래: 항목별 검토(주요 항목만 펼침) */
  function viewReview(p) {
    const r = AP.Review.run(p);
    const pl = p.plan;
    const hasHousing = (pl.uses || []).some((u) => u.use === 'apt' || u.use === 'mh');
    const extra = ['special', 'landChange', 'demolish', 'forSale'].filter((k) => pl[k]).length;
    return `
    ${reviewSummary(p, r)}
    <section class="card">
      <h2>계획안</h2>
      <p class="muted small"><i class="tag">자동</i> 점선 칸은 상한 기준 최대 규모입니다. 값을 고치면 수정값이 적용되고, <b>↺ 자동</b>으로 되돌립니다.</p>
      <div class="grid4">
        ${autoInput(p, 'plan.bcr', r.density.autoBcr, { label: '적용 건폐율', unit: '%', hint: r.density.autoBasis })}
        ${autoInput(p, 'plan.far', r.density.autoFar, { label: '적용 용적률', unit: '%', hint: r.density.autoBasis })}
        ${autoInput(p, 'plan.floorsAbove', r.scale.auto.floorsAbove, { label: '지상 층수', unit: '층', step: 1 })}
        ${autoInput(p, 'plan.height', r.scale.auto.height, { label: '건축물 높이', unit: 'm', hint: r.height.limit != null ? `높이 제한 ${fmt(r.height.limit)}m` : '' })}
      </div>
      ${fold('rv-scale-in', '세부 규모 입력', `<div class="grid4">
        ${autoInput(p, 'plan.floorsBelow', r.scale.auto.floorsBelow, { label: '지하 층수', unit: '층', step: 1 })}
        ${autoInput(p, 'plan.floorHeight', r.scale.auto.floorHeight, { label: '평균 층고', unit: 'm' })}
        ${autoInput(p, 'plan.gfaAbove', r.scale.auto.gfaAbove, { label: '용적률 산정 연면적', unit: '㎡' })}
        ${autoInput(p, 'plan.gfaTotal', r.scale.auto.gfaTotal, { label: '연면적 합계', unit: '㎡', hint: '지하층 대지면적 70% 가정' })}
        ${autoInput(p, 'plan.depth', r.scale.auto.depth, { label: '최대 굴착깊이', unit: 'm', hint: '지하층당 3.6m + 1.5m 가정' })}
      </div>`, { sub: true, note: `지하 ${fmt(r.scale.floorsBelow)}층 · 연면적 ${fmt(r.scale.gfaTotal)}㎡ · 굴착 ${fmt(r.scale.depth)}m` })}
      <h3 class="mt">용도</h3>
      <p class="muted small">${r.zone ? `${esc(r.zone.name)}에서 건축할 수 없는 용도는 선택지에서 뺐습니다(${AP.USES.filter((x) => AP.useStatus(r.zone.code, x.code) === 'X').length}개).` : '대지 정보에서 용도지역을 정하면 건축할 수 없는 용도가 선택지에서 빠집니다.'}</p>
      <table class="tbl uses">
        <thead><tr><th>용도</th><th>바닥면적(㎡)</th><th>가능 여부</th><th></th></tr></thead>
        <tbody>${(pl.uses || []).map((u, i) => `<tr>
          <td><select data-use-i="${i}" data-k="use"><option value="">선택</option>${useOptions(r.zone, u.use)}</select></td>
          <td><input type="number" data-use-i="${i}" data-k="area" value="${esc(u.area)}"></td>
          <td>${u.use && r.zone ? badge(AP.useStatus(r.zone.code, u.use)) : ''}</td>
          <td><button class="ghost" data-act="del-use" data-i="${i}">삭제</button></td></tr>`).join('')}
        </tbody>
      </table>
      <button data-act="add-use">＋ 용도 추가</button>
      ${hasHousing ? `<div class="grid4 mt">${input(p, 'plan.units', { label: '세대수', unit: '세대', type: 'number' }) + input(p, 'plan.exclusiveTotal', { label: '전용면적 합계', unit: '㎡', type: 'number' }) + input(p, 'plan.smallUnits', { label: '전용 60㎡ 이하 세대', unit: '세대', type: 'number' })}</div>` : ''}
      ${fold('rv-extra', '인허가 판정에 쓰는 추가 조건', `<div class="row gap">
        <label class="chk"><input type="checkbox" data-bind="plan.special" ${pl.special ? 'checked' : ''}> 특수구조 건축물(장스팬·캔틸레버 등)</label>
        <label class="chk"><input type="checkbox" data-bind="plan.landChange" ${pl.landChange ? 'checked' : ''}> 토지형질변경 수반</label>
        <label class="chk"><input type="checkbox" data-bind="plan.demolish" ${pl.demolish ? 'checked' : ''}> 기존 건축물 해체</label>
        <label class="chk"><input type="checkbox" data-bind="plan.forSale" ${pl.forSale ? 'checked' : ''}> 분양 예정</label>
      </div>`, { sub: true, note: extra ? `${extra}개 해당` : '특수구조·형질변경·해체·분양' })}
    </section>
    ${reviewBody(p, r)}`;
  }

  /* 검토 결과 한눈에 보기 */
  function reviewSummary(p, r) {
    const d = r.density, sc = r.scale;
    const req = r.processes.filter((x) => x.status === 'required' && !['predesign', 'schematic', 'permitdesign', 'detail', 'tender', 'construction', 'maintenance'].includes(x.id)).length;
    const over = r.height.limit != null && sc.height > r.height.limit;
    const kpi = (k, v, sub = '', cls = '') => `<div class="stat ${cls}"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    return `<section class="card rv-sum">
      <div class="row wrap rv-kpi">
        ${kpi('적용 건폐율 / 용적률', `${fmt(d.bcr)}% / ${fmt(d.far)}%`, esc(d.basis || ''))}
        ${kpi('최대 건축면적', `${fmt(d.maxBuildingArea)}㎡`)}
        ${kpi('최대 지상 연면적', `${fmt(d.maxGfaAbove)}㎡`)}
        ${kpi('높이', `${fmt(sc.height)}m`, r.height.limit != null ? `제한 ${fmt(r.height.limit)}m${over ? ' 초과' : ''}` : '', over ? 'bad' : '')}
        ${kpi('법정 주차', r.parking.items.length ? `${fmt(r.parking.total, 0)}대` : '-', r.parking.items.length ? '' : '용도·면적 입력 시')}
        ${kpi('필요 인허가·심의', `${req}건`)}
      </div>
      <div class="row gap"><button class="primary" data-act="report">보고서 보기 · 인쇄</button><button data-tab-go="schedule">인허가 일정 보기 →</button></div>
    </section>`;
  }

  function reviewBody(p, r) {
    const d = r.density, sc = r.scale, s = p.site;
    const est = (v, e) => `${fmt(v)}${e ? ' <span class="est">추정</span>' : ''}`;
    const ords = AP.ordinances(s.region, s.sigungu);
    const rules = AP.Law.applicableRules(p);
    const procs = r.processes.filter((x) => x.status !== 'na' && !['predesign', 'schematic', 'permitdesign', 'detail', 'tender', 'construction', 'maintenance'].includes(x.id));
    const ucnt = (st) => r.uses.filter((u) => u.status === st).length;
    return `
    ${r.warnings.length ? `<section class="card warn"><h3>확인 필요 사항</h3><ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></section>` : ''}
    ${fold('rv-site', '1. 대지 개요', `
      <table class="kv">
        <tr><th>지자체</th><td>${esc([(AP.regionById(s.region) || {}).name, s.sigungu].filter(Boolean).join(' ') || '-')}</td></tr>
        <tr><th>주소</th><td>${esc(s.address || '-')}${s.jibun ? ` <span class="small muted">(${esc(s.jibun)})</span>` : ''}</td></tr>
        <tr><th>용도지역</th><td>${esc(zonesLabel(s, r.zone) || '-')}</td></tr>
        <tr><th>지역·지구·구역</th><td>${r.flagNotes.length ? r.flagNotes.map((f) => esc(f.name)).join(', ') : '-'}</td></tr>
        <tr><th>대지면적</th><td>${fmt(r.siteArea)} ㎡ ${s.landCategory ? `· 지목 ${esc(s.landCategory)}` : ''}${s.exclArea ? ` · 제척 ${fmt(s.exclArea)}㎡ 제외` : ''}${s.planB && s.planB.on !== false ? ' · 계획 대지경계 기준' : ''}</td></tr>
        ${AP.SiteGeo.active(p).length > 1 ? `<tr><th>대지 구성</th><td>${AP.SiteGeo.active(p).map((x, i) => `${i + 1}. ${esc(x.jibun || x.address || '-')} ${x.area ? fmt(x.area) + '㎡' : ''}${x.zone ? ` (${esc(AP.zoneByCode(x.zone).name)})` : ''}${AP.num(x.excl) ? ` 제척 ${fmt(AP.num(x.excl))}㎡` : ''}`).join('<br>')}</td></tr>` : ''}
        <tr><th>법규 적용 기준일</th><td>${esc(r.baseDate)} ${p.law.mode === 'fixed' ? `(기준일 고정${p.law.baseReason ? ': ' + esc(p.law.baseReason) : ''})` : '(최신 법규)'}</td></tr>
      </table>`, { note: '상단 요약줄과 같은 내용 — 보고서용' })}
    ${fold('rv-density', '2. 건폐율 · 용적률', `
      <table class="tbl">
        <thead><tr><th></th><th>건폐율</th><th>용적률</th></tr></thead>
        <tbody>
          ${densityRows(d)}
          <tr class="hl"><td><b>적용${d.mode === 'avg' ? ' (가중평균)' : d.mode === 'each' ? ' (환산)' : ''}</b> <span class="small muted">${esc(d.basis || '')}</span></td><td><b>${fmt(d.bcr)}%</b>${d.userBcr ? ' <b class="badge cus">수정</b>' : ''}</td><td><b>${fmt(d.far)}%</b>${d.userFar ? ' <b class="badge cus">수정</b>' : ''}</td></tr>
          <tr><td>최대 규모</td><td>건축면적 ${fmt(d.maxBuildingArea)} ㎡</td><td>지상 연면적 ${fmt(d.maxGfaAbove)} ㎡</td></tr>
        </tbody>
      </table>
      <p class="small muted">적용값 = 국토계획법(법률)·시행령·조례·지구단위계획 상한 중 가장 작은 값(굵게 표시). 완화 규정(공개공지, 기부채납, 지구단위계획 인센티브 등)은 반영되지 않았습니다 — 주거 공급 사업의 완화는 9번 항목에서 봅니다.</p>`, { open: true, note: `${fmt(d.bcr)}% / ${fmt(d.far)}%` })}
    ${fold('rv-scale', '3. 검토 규모', `
      <table class="kv">
        <tr><th>지상 / 지하 층수</th><td>${est(sc.floorsAbove, sc.floorsAboveEstimated)} 층 / ${fmt(sc.floorsBelow)} 층</td></tr>
        <tr><th>높이</th><td>${est(sc.height, sc.heightEstimated)} m</td></tr>
        <tr><th>용적률 산정 연면적</th><td>${est(sc.gfaAbove, sc.gfaAboveEstimated)} ㎡</td></tr>
        <tr><th>연면적 합계</th><td>${est(sc.gfaTotal, sc.gfaTotalEstimated)} ㎡</td></tr>
        <tr><th>굴착깊이</th><td>${est(sc.depth, sc.depthEstimated)} m</td></tr>
        <tr><th>건축물 분류</th><td>${[r.cls.multiuse && '다중이용 건축물', r.cls.semi && '준다중이용 건축물', r.cls.special && '특수구조 건축물', r.cls.structEngineer && '구조기술사 협력 대상', r.cls.energy && '에너지절약계획서 제출 대상', r.cls.metroPermit && '특별시장·광역시장 허가 대상'].filter(Boolean).join(' · ') || '일반 건축물'}</td></tr>
      </table>`, { note: `지상 ${fmt(sc.floorsAbove)}층 / 지하 ${fmt(sc.floorsBelow)}층 · 연면적 ${fmt(sc.gfaTotal)}㎡` })}
    ${fold('rv-height', '4. 높이 · 일조', `
      ${r.height.applies ? `<p>정북방향 일조 기준(${esc(AP.Law.resolve(p, 'sunlight').version.label)}): 높이 ${r.height.sunlight.h}m 이하 ${r.height.sunlight.near}m 이상 이격 / ${r.height.sunlight.h}m 초과 부분 높이의 1/2 이상 이격</p>
        <div class="sun">${r.height.steps.map((x) => `<div><b>${x.h}m</b><span>${x.d}m</span></div>`).join('')}</div>
        ${r.height.planSetback != null ? `<p>검토 높이 ${fmt(r.scale.height)}m → 정북 인접대지경계선에서 최소 <b>${fmt(r.height.planSetback)}m</b> 이격</p>` : ''}`
        : '<p>전용·일반주거지역이 아니어서 정북방향 일조 높이 제한은 적용되지 않습니다(채광 등 공동주택 인동간격 별도).</p>'}
      ${r.height.limit != null ? `<p>높이 제한(고도지구·지구단위계획 등): <b>${fmt(r.height.limit)}m</b>${r.scale.height > r.height.limit ? ' <b class="badge req">초과</b>' : ''}</p>` : ''}`,
      { open: true, note: [r.height.applies && r.height.planSetback != null && `정북 이격 ${fmt(r.height.planSetback)}m`, r.height.limit != null && `높이 제한 ${fmt(r.height.limit)}m`].filter(Boolean).join(' · ') || (r.height.applies ? '정북 일조 적용' : '정북 일조 미적용') })}
    ${fold('rv-road', '5. 대지와 도로 · 주차 · 조경', `
      <table class="kv">
        <tr><th>접도 요건</th><td>너비 ${r.road.reqRoad}m 이상 도로에 ${r.road.reqFront}m 이상 접함 ${r.road.large ? '(연면적 2천㎡ 이상)' : ''} · 현황 ${r.road.roadWidth != null ? r.road.roadWidth + 'm 도로' : '미입력'}${r.road.frontage != null ? ' / ' + r.road.frontage + 'm 접함' : ''}</td></tr>
        <tr><th>법정 주차대수</th><td>${r.parking.items.length ? `<b>${fmt(r.parking.total, 0)} 대</b> 이상<ul class="small">${r.parking.items.map((i) => `<li>${esc(i.name)} ${fmt(i.area)}㎡ · ${esc(i.unit)} → ${fmt(i.count)}대</li>`).join('')}</ul>${(r.parking.notes || []).map((n) => `<span class="small muted">${esc(n)}</span>`).join('')}` : '계획 용도·면적 입력 시 산정'}</td></tr>
        <tr><th>조경면적</th><td>${r.landscape.area != null ? `대지면적의 ${r.landscape.ratio}% = <b>${fmt(r.landscape.area)} ㎡</b> 이상 ` : ''}<span class="small muted">${esc(r.landscape.basis)}</span></td></tr>
      </table>`, { open: true, note: [r.parking.items.length && `주차 ${fmt(r.parking.total, 0)}대`, r.landscape.area != null && `조경 ${fmt(r.landscape.area)}㎡`].filter(Boolean).join(' · ') })}
    ${fold('rv-proc', '6. 필요 인허가 · 심의 · 평가', `
      <table class="tbl">
        <thead><tr><th>행위</th><th>판정</th><th>근거</th></tr></thead>
        <tbody>${procs.map((x) => `<tr><td>${esc(AP.processById(x.id).name)}</td><td>${badge(x.status)}</td><td class="small">${esc(x.reason)}</td></tr>`).join('')}</tbody>
      </table>`, { open: true, note: `필요 ${procs.filter((x) => x.status === 'required').length} · 검토 ${procs.filter((x) => x.status === 'check').length}` })}
    ${fold('rv-uses', `7. 건축 가능 용도 <span class="muted small">(${esc(r.zone ? r.zone.name : '')} · 개략)</span>`, `
      <div class="use-grid">${r.uses.map((u) => `<div class="use u-${u.status}">${esc(u.name)}${badge(u.status)}</div>`).join('')}</div>
      <p class="small muted">국토계획법 시행령 별표2~22를 대분류로 요약한 것입니다. 세부 용도(단란주점·안마시술소·관람장 등)와 규모 조건, 조례 허용 여부를 반드시 확인하세요.</p>`,
      { note: r.zone ? `가능 ${ucnt('O')} · 조건부 ${ucnt('C')} · 불가 ${ucnt('X')}` : '용도지역 미선택' })}
    ${r.flagNotes.length || r.notes.length ? fold('rv-flags', '8. 지역·지구 유의사항', `<ul>${r.flagNotes.map((f) => `<li><b>${esc(f.name)}</b> — ${esc(f.note)}</li>`).join('')}${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`, { note: `${r.flagNotes.length + r.notes.length}건` }) : ''}
    ${AP.Housing.card(p, '9. 주거 공급 촉진 사업 검토')}
    ${fold('rv-laws', '10. 적용 법규 · 조례', `
      <p class="muted small">적용 기준일 <b>${AP.Law.baseDate(p)}</b> ${p.law.mode === 'fixed' ? '(기준일 고정)' : '(최신)'} · 기준일·조항 버전은 <button class="link" data-tab-go="law">법규 기준 · DB</button>에서 바꿉니다.</p>
      <table class="tbl small">
        <thead><tr><th>분야</th><th>법령 · 조항</th><th>내용</th><th>적용 버전</th></tr></thead>
        <tbody>${rules.map((rl) => {
          const res = AP.Law.resolve(p, rl.id);
          return `<tr><td>${esc(rl.category)}</td><td><a href="${lawLink(rl)}" target="_blank" rel="noopener">${esc(rl.law)}</a><br><span class="muted">${esc(rl.article)}</span></td>
            <td>${esc(rl.title)}${rl.verify ? ' ⚠' : ''}<br><span class="muted">${esc(res.version.note || '')}</span></td>
            <td>${esc(res.version.label)}${res.version.from ? ' (' + res.version.from + ')' : ''}${res.pinned ? ' <b class="badge cus">고정</b>' : ''}${res.isCurrent ? '' : ' <b class="badge chk">종전</b>'}</td></tr>`;
        }).join('')}
        ${s.flags.filter(AP.flagById).map((f) => `<tr><td>지역·지구</td><td>${(FLAG_LAWS[f] || []).map(esc).join('<br>')}</td><td>${esc(AP.flagById(f).name)}<br><span class="muted">${esc(AP.flagById(f).note)}</span></td><td>원문 확인</td></tr>`).join('')}
        </tbody>
      </table>
      <h4 class="mt">적용 조례</h4>
      <p class="muted small">특별시·광역시는 건폐율·용적률을 시 조례로, 건축·주차 위임사항을 자치구 조례로 정합니다. 도 지역은 시·군 조례가 정합니다.</p>
      ${ords.length ? `<table class="tbl small">
        <thead><tr><th>구분</th><th>조례</th><th>수준</th><th>주요 규정</th><th>DB 수록</th></tr></thead>
        <tbody>${ords.map((o) => `<tr><td>${{ urban: '도시계획', building: '건축', parking: '주차' }[o.kind]}</td>
          <td><a href="${AP.ordinanceLink(o.name)}" target="_blank" rel="noopener">${esc(o.name)}</a></td><td>${o.level}</td>
          <td>${esc(o.governs)}</td>
          <td>${AP.RULES.some((x) => x.ordinance && x.law === o.name) ? '<b class="badge ok">수록</b>' : '<span class="muted">미수록 — 원문 확인</span>'}</td></tr>`).join('')}</tbody>
      </table>` : '<p class="muted">광역 지자체를 선택하세요.</p>'}
      <p class="small muted">⚠ 표시는 개략값입니다. 본 검토는 계획 단계 참고용이며, 인허가 전 법령·조례 원문과 관계기관 협의로 확인해야 합니다.</p>`,
      { note: `법령 ${rules.length}개 조항 · 조례 ${ords.length}건${s.flags.length ? ` · 지역·지구 ${s.flags.length}건` : ''}` })}`;
  }

  /* 보고서 */
  function viewReport(p) {
    const r = AP.Review.run(p);
    const sched = AP.Schedule.build(p, r);
    return `
    <div class="report-actions no-print"><button data-tab-go="review">← 검토로 돌아가기</button><button class="primary" data-act="print">인쇄 / PDF 저장</button></div>
    <article class="report">
      <header class="rep-head">
        <div><h1>법규 검토 보고서</h1><p>${esc(p.name)}</p></div>
        <div class="small">작성일 ${AP.today()}<br>법규 기준일 ${esc(r.baseDate)} ${p.law.mode === 'fixed' ? '(고정)' : '(최신)'}</div>
      </header>
      <section class="rep-summary">
        <div><span>용도지역</span><b>${esc(zonesLabel(p.site, r.zone) || '-')}</b></div>
        <div><span>대지면적</span><b>${fmt(r.siteArea)}㎡</b></div>
        <div><span>건폐율 / 용적률</span><b>${fmt(r.density.bcr)}% / ${fmt(r.density.far)}%</b></div>
        <div><span>최대 지상 연면적</span><b>${fmt(r.density.maxGfaAbove)}㎡</b></div>
        <div><span>법정 주차</span><b>${r.parking.items.length ? fmt(r.parking.total, 0) + '대' : '-'}</b></div>
        <div><span>개략 사업기간</span><b>${sched.totalWeeks}주 (약 ${Math.round(sched.totalWeeks / 4.345)}개월)</b></div>
      </section>
      ${reviewBody(p, r)}
      <section class="card">
        <h3>11. 개략 일정</h3>
        ${ganttHTML(sched, false)}
        <p class="small muted">착수 ${sched.start} → 사용승인 ${AP.Schedule.addWeeks(sched.start, sched.totalWeeks)} (총 ${sched.totalWeeks}주)</p>
      </section>
      ${reportProgress(p, r, sched)}
    </article>`;
  }

  /* 보고서: 단계별 업무 현황 · 미결 협의 */
  function reportProgress(p, r, sched) {
    const ck = AP.Checklist.build(p, r, sched);
    const rec = AP.Records.state(p);
    const open = AP.Records.open(p);
    const sn = Object.fromEntries(ck.stages.map((x) => [x.id, x.name]));
    const touched = ck.summary.done || ck.summary.doing || rec.entries.length;
    if (!touched) return '';
    const tot = AP.Records.costTotals(p);
    return `<section class="card">
      <h3>12. 단계별 업무 현황</h3>
      <table class="tbl small"><thead><tr><th>단계</th><th>기간</th><th>진행</th><th>미결 기록</th><th>다음 할 일</th></tr></thead><tbody>
      ${ck.stages.filter((x) => x.included).map((x) => {
        const next = x.items.find((i) => i.judge === 'required' && i.status !== 'done' && i.status !== 'skip');
        return `<tr><td>${esc(x.name)}</td><td>${x.start.slice(2)} ~ ${x.end.slice(2)}</td><td>${x.done}/${x.total}</td><td>${AP.Records.open(p, x.id).length || ''}</td><td>${next ? esc(next.title) : x.total ? '완료' : ''}</td></tr>`;
      }).join('')}</tbody></table>
      ${open.length ? `<h4 class="mt">미결 보완·협의 사항</h4><ul class="small">${open.map((e) => `<li>[${esc(sn[e.stage] || '')}] ${esc(AP.Records.typeName(e.type))} — ${esc(e.text)}${e.due ? ` (기한 ${esc(e.due)})` : ''}</li>`).join('')}</ul>` : ''}
      ${rec.costs.length ? `<p class="small">인허가 비용: 예상 ${tot.plan.toLocaleString('ko-KR')}원 · 확정 ${tot.fixed.toLocaleString('ko-KR')}원 · 납부 ${tot.paid.toLocaleString('ko-KR')}원</p>` : ''}
    </section>`;
  }

  /* 07. 인허가 일정 · 체크리스트 — 같은 단계 구분을 쓰므로 한 화면의 두 보기로 묶음 */
  function viewSchedule(p) {
    const v = state.schedView === 'checklist' ? 'checklist' : 'gantt';
    const r = AP.Review.run(p), sched = AP.Schedule.build(p, r), sm = AP.Checklist.build(p, r, sched).summary;
    return `<div class="subtabs no-print">
      <button class="${v === 'gantt' ? 'on' : ''}" data-act="sched-view" data-v="gantt">개략 공정표 <small>${sched.totalWeeks}주 · 약 ${Math.round(sched.totalWeeks / 4.345)}개월</small></button>
      <button class="${v === 'checklist' ? 'on' : ''}" data-act="sched-view" data-v="checklist">단계별 체크리스트 <small>${sm.total ? Math.round(sm.done / sm.total * 100) : 0}% · ${sm.done}/${sm.total}${sm.overdue ? ` · 기한 경과 ${sm.overdue}` : ''}</small></button>
    </div>${v === 'checklist' ? viewChecklist(p) : viewGantt(p)}`;
  }
  function viewGantt(p) {
    const r = AP.Review.run(p);
    const sched = AP.Schedule.build(p, r);
    const ov = p.schedule.overrides;
    const optional = sched.all.filter((t) => !t.include && !t.custom);
    const endDate = AP.Schedule.addWeeks(sched.start, sched.totalWeeks);
    return `
    <section class="card">
      <h2>개략 일정</h2>
      <div class="row gap align-end">
        ${input(p, 'schedule.startDate', { label: '착수일', type: 'date' })}
        <div class="stat"><span>총 기간</span><b>${sched.totalWeeks}주 · 약 ${Math.round(sched.totalWeeks / 4.345)}개월</b></div>
        <div class="stat"><span>사용승인 예정</span><b>${endDate}</b></div>
        <div class="grow"></div>
        <button data-act="csv">CSV 내보내기</button>
        <button data-act="sched-reset">기본값으로 초기화</button>
      </div>
      <p class="muted small">기간·지연을 바꾸면 후속 행위가 자동으로 조정됩니다. <span class="crit-sample"></span>주공정(전체 기간을 결정하는 행위)</p>
      <div class="legend">${Object.entries(AP.PHASES).map(([k, v]) => `<span><i style="background:${v.color}"></i>${v.name}</span>`).join('')}</div>
      ${ganttHTML(sched, true, ov)}
    </section>

    ${fold('sc-optional', '추가 가능한 행위', `
      <p class="muted small">법규 검토상 '검토 필요' 또는 '해당 없음'으로 판정된 행위입니다. 필요하면 체크해 일정에 넣으세요.</p>
      <table class="tbl">
        <thead><tr><th></th><th>행위</th><th>판정</th><th>근거</th></tr></thead>
        <tbody>${optional.map((t) => `<tr><td><input type="checkbox" data-sched-inc="${t.id}"></td><td>${esc(t.name)}</td><td>${badge(t.status)}</td><td class="small">${esc(t.reason || t.desc)}</td></tr>`).join('')}</tbody>
      </table>`, { note: `검토 필요·해당 없음으로 빠진 행위 ${optional.length}개` })}
    ${fold('sc-custom', '행위 직접 추가', `
      <div class="row gap align-end wrap">
        <label class="fld grow"><span>행위명</span><input id="cName" placeholder="예: 도시계획시설 결정, 사전재해영향성 검토, 공공기여 협상…"></label>
        <label class="fld"><span>기간(주)</span><input id="cDur" type="number" value="4" style="width:6em"></label>
        <label class="fld"><span>선행 행위</span><select id="cDep">${sched.all.filter((t) => t.include).map((t) => `<option value="${t.id}" ${t.id === 'schematic' ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
        <label class="fld"><span>후행 행위(이 행위 완료 후 시작)</span><select id="cSucc"><option value="">없음</option>${sched.all.filter((t) => t.include).map((t) => `<option value="${t.id}" ${t.id === 'permit' ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
        <button class="primary" data-act="add-custom">추가</button>
      </div>`, { note: '도시계획시설 결정·공공기여 협상 등 목록에 없는 절차' })}`;
  }

  function ganttHTML(sched, editable, ov = {}) {
    const total = Math.max(sched.totalWeeks, 1);
    const pct = (w) => (w / total * 100).toFixed(3) + '%';
    // 월 눈금
    const ticks = [];
    const s = new Date(sched.start + 'T00:00:00');
    const e = new Date(AP.Schedule.addWeeks(sched.start, total) + 'T00:00:00');
    const m = new Date(s.getFullYear(), s.getMonth() + 1, 1);
    const stepM = total > 160 ? 6 : total > 80 ? 3 : 1;
    while (m <= e) {
      const w = (m - s) / (7 * 864e5);
      if (m.getMonth() % stepM === 0) ticks.push(`<i style="left:${pct(w)}"><span>${m.getFullYear() % 100}.${String(m.getMonth() + 1).padStart(2, '0')}</span></i>`);
      m.setMonth(m.getMonth() + 1);
    }
    return `<div class="gantt ${editable ? 'editable' : ''}">
      <div class="g-row g-head"><div class="g-name">행위</div>${editable ? '<div class="g-num">기간(주)</div><div class="g-num">지연(주)</div>' : '<div class="g-num">기간</div>'}<div class="g-date">시작 ~ 종료</div><div class="g-bar"><div class="ticks">${ticks.join('')}</div></div></div>
      ${sched.tasks.map((t) => {
        const color = (AP.PHASES[t.phase] || AP.PHASES.custom).color;
        const changed = ov[t.id] && (ov[t.id].duration != null || ov[t.id].lag);
        return `<div class="g-row ${t.critical ? 'crit' : ''}">
          <div class="g-name">${editable ? (t.custom ? `<button class="x" data-act="del-custom" data-id="${t.id}" title="삭제">×</button>` : `<input type="checkbox" checked data-sched-inc="${t.id}" title="일정에서 제외">`) : ''}
            <span title="${esc(t.reason)}">${esc(t.name)}</span>${t.status === 'check' ? ' <b class="badge chk">검토</b>' : ''}</div>
          ${editable ? `<div class="g-num"><input type="number" min="0" step="1" value="${t.duration}" data-dur="${t.id}" class="${changed ? 'changed' : ''}" title="기본 ${t.defaultDuration}주"></div>
            <div class="g-num"><input type="number" min="0" step="1" value="${t.lag}" data-lag="${t.id}"></div>` : `<div class="g-num">${t.duration}주</div>`}
          <div class="g-date small">${AP.Schedule.addWeeks(sched.start, t.es).slice(2)} ~ ${AP.Schedule.addWeeks(sched.start, t.ef).slice(2)}</div>
          <div class="g-bar"><div class="bar" style="left:${pct(t.es)};width:${t.duration ? pct(t.duration) : '2px'};background:${color}" title="${esc(t.name)} · ${t.duration}주${t.slack ? ' · 여유 ' + t.slack + '주' : ''}"></div></div>
        </div>`;
      }).join('')}
    </div>`;
  }


  /* 07-2. 단계별 체크리스트 */
  function viewChecklist(p) {
    const r = AP.Review.run(p);
    const sched = AP.Schedule.build(p, r);
    const ck = AP.Checklist.build(p, r, sched);
    const sm = ck.summary;
    const f = state.ckFilter || 'all';
    const show = (i) => (i.judge ? (f === 'open' ? i.status !== 'done' && i.status !== 'skip' : f === 'required' ? i.judge === 'required' : true) : state.ckShowNA);
    const pct = sm.total ? Math.round(sm.done / sm.total * 100) : 0;
    const included = ck.stages.filter((x) => x.included);
    // 기본으로 펼칠 단계: 현재 진행 단계, 없으면 첫 미완료 단계
    if (!state.ckOpen) {
      const cur = included.filter((x) => x.current).map((x) => x.id);
      const first = included.find((x) => x.total && x.done < x.total);
      state.ckOpen = new Set(cur.length ? cur : first ? [first.id] : []);
    }
    const judgeBadge = (j) => (j === 'required' ? badge('required') : j === 'check' ? badge('check') : j === 'custom' ? badge('custom') : badge('na'));
    const row = (i) => `
          <div class="ck-row s-${i.status} ${i.judge ? '' : 'na'}">
            <select data-ck="${esc(i.id)}" data-k="status">${AP.CHECK_STATUS.map((x) => `<option value="${x.id}" ${i.status === x.id ? 'selected' : ''}>${x.name}</option>`).join('')}</select>
            <div class="ck-title"><b>${esc(i.title)}</b>${i.verify ? ' <span class="warn-dot" title="개략 기준 — 원문 확인">⚠</span>' : ''} ${judgeBadge(i.judge)}
              ${i.basis || i.detail ? `<div class="small muted">${esc(i.basis || '')}${i.basis && i.detail ? ' · ' : ''}${esc(i.detail || '')}</div>` : ''}</div>
            <input data-ck="${esc(i.id)}" data-k="owner" value="${esc(i.owner)}" placeholder="담당">
            <input data-ck="${esc(i.id)}" data-k="due" type="date" value="${esc(i.due || i.autoDue)}" class="${i.due ? 'user' : 'auto'}" title="${i.autoDue ? '단계 종료일 연계: ' + i.autoDue : ''}">
            <input data-ck="${esc(i.id)}" data-k="memo" value="${esc(i.memo)}" placeholder="메모">
            ${i.custom ? `<button class="x" data-act="ck-del" data-id="${esc(i.id)}" title="삭제">×</button>` : '<span></span>'}
          </div>`;
    const stageCard = (sg) => {
      const open = state.ckOpen.has(sg.id) || state.ckPrint;
      const list = sg.items.filter(show);
      const color = (AP.PHASES[sg.phase] || AP.PHASES.custom).color;
      const done = sg.total && sg.done === sg.total;
      return `<section class="card ck-stage ${open ? 'open' : ''} ${done ? 'complete' : ''}">
        <div class="ck-head" data-ck-toggle="${esc(sg.id)}">
          <i class="dot" style="background:${color}"></i>
          <b>${esc(sg.name)}</b>
          ${sg.current ? '<b class="badge cus">진행 기간</b>' : ''}${AP.Records.open(p, sg.id).length ? `<b class="badge chk">미결 기록 ${AP.Records.open(p, sg.id).length}</b>` : ''}${sg.overdue ? `<b class="badge req">기한 경과 ${sg.overdue}</b>` : ''}${done ? '<b class="badge ok">완료</b>' : ''}
          <span class="small muted">${sg.start.slice(2)} ~ ${sg.end.slice(2)}</span>
          <span class="grow"></span>
          <span class="mini-track"><i style="width:${sg.total ? Math.round(sg.done / sg.total * 100) : 0}%"></i></span>
          <span class="small">${sg.done}/${sg.total}</span>
          <span class="caret">${open ? '▾' : '▸'}</span>
        </div>
        ${open ? `<div class="ck-body">
          ${sg.reason && sg.reason !== '기본 절차' ? `<p class="small muted">판정 근거: ${esc(sg.reason)}</p>` : ''}
          ${list.length ? `<div class="ck-list">${list.map(row).join('')}</div>` : `<p class="muted small">${sg.items.length ? '필터에 맞는 항목이 없습니다.' : '아직 등록된 항목이 없습니다. 아래에서 직접 추가하세요.'}</p>`}
          <div class="row gap ck-add no-print"><input placeholder="이 단계에 항목 직접 추가" data-ck-new="${esc(sg.id)}" class="grow"><button data-act="ck-add" data-stage="${esc(sg.id)}">추가</button></div>
        </div>` : ''}
      </section>`;
    };
    const excluded = ck.stages.filter((x) => !x.included && AP.processById(x.id));
    return `
    <section class="card">
      <h2>진행 현황</h2>
      <p class="muted small">일정표의 단계별로 항목이 법규 검토 결과에 맞춰 자동 선정됩니다. 기한의 점선 칸은 단계 종료일 연계값이며 직접 수정할 수 있습니다. ⚠ 기준은 원문 확인 필요.</p>
      <div class="ck-summary">
        <div class="stat"><span>진행률</span><b>${pct}%</b> <small>${sm.done}/${sm.total} 항목</small></div>
        <div class="stat"><span>완료 단계</span><b>${sm.stagesDone}/${sm.stages}</b></div>
        <div class="stat"><span>진행중 항목</span><b>${sm.doing}</b></div>
        <div class="stat ${sm.overdue ? 'bad' : ''}"><span>기한 경과</span><b>${sm.overdue}</b></div>
        <div class="stat"><span>미결 협의 기록</span><b>${AP.Records.open(p).length}</b></div>
      </div>
      <div class="ck-tools">
        <div class="seg">${[['all', '전체'], ['open', '미완료'], ['required', '필요 항목']].map(([k, n]) => `<button class="${f === k ? 'on' : ''}" data-act="ck-filter" data-f="${k}">${n}</button>`).join('')}</div>
        <label class="chk small"><input type="checkbox" data-act-chk="ck-na" ${state.ckShowNA ? 'checked' : ''}> 해당 없음 보기</label>
        <button data-act="ck-expand">모두 펼치기</button><button data-act="ck-collapse">모두 접기</button>
        <span class="grow"></span>
        <button data-act="ck-csv">CSV</button><button data-act="ck-print">인쇄</button>
      </div>
      <div class="bar-track"><i style="width:${pct}%"></i></div>
    </section>
    <div class="ck-stages">${included.map(stageCard).join('')}</div>
    ${excluded.length ? `<div class="no-print">${fold('ck-excluded', '일정에 없는 단계', `
      <p class="muted small">법규 검토상 해당 없음·검토 필요로 판정되어 일정에서 빠진 단계입니다. 필요하면 일정에 넣으세요. 체크리스트도 함께 생깁니다.</p>
      <div class="chips-row">${excluded.map((x) => `<button class="ghost" data-act="ck-include" data-id="${esc(x.id)}">＋ ${esc(x.name)} ${x.status === 'check' ? '<b class="badge chk">검토</b>' : ''}</button>`).join('')}</div>`, { note: `${excluded.length}개 — 필요하면 일정에 넣기` })}</div>` : ''}`;
  }

  /* 08. 협의·기록·비용 */
  function viewRecords(p) {
    const rec = AP.Records.state(p);
    const r = AP.Review.run(p);
    const sched = AP.Schedule.build(p, r);
    const ck = AP.Checklist.build(p, r, sched);
    const stages = ck.stages.filter((x) => x.included);
    const stName = Object.fromEntries(ck.stages.map((x) => [x.id, x.name]));
    const open = AP.Records.open(p), over = AP.Records.overdue(p);
    const tot = AP.Records.costTotals(p);
    const f = state.recFilter || 'all';
    const entries = rec.entries
      .filter((e) => (f === 'open' ? open.includes(e) : f === 'supp' ? e.type === 'supp' : true))
      .slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const won = (v) => (v ? Number(v).toLocaleString('ko-KR') + '원' : '-');
    const sel = (list, v, attrs, empty) => `<select ${attrs}>${empty != null ? `<option value="">${empty}</option>` : ''}${list.map(([k, n]) => `<option value="${esc(k)}" ${v === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    const contactsOpt = rec.contacts.map((c) => [c.id, [c.org, c.name].filter(Boolean).join(' ') || '(이름 없음)']);
    const cands = AP.Records.costCandidates(p, ck);
    return `
    <section class="card">
      <h2>현황</h2>
      <div class="ck-summary">
        <div class="stat"><span>미결 기록</span><b>${open.length}</b></div>
        <div class="stat ${over.length ? 'bad' : ''}"><span>조치 기한 경과</span><b>${over.length}</b></div>
        <div class="stat"><span>협의처</span><b>${rec.contacts.length}</b></div>
        <div class="stat"><span>비용(예상 / 확정 / 납부)</span><b>${won(tot.plan)}</b> <small>${won(tot.fixed)} / ${won(tot.paid)}</small></div>
      </div>
    </section>

    <section class="card">
      <h3>기록</h3>
      <div class="rec-form">
        <input type="date" id="rDate" value="${AP.today()}">
        ${sel(AP.Records.TYPES.map((t) => [t.id, t.name]), 'supp', 'id="rType"')}
        ${sel(stages.map((x) => [x.id, x.name]), (stages.find((x) => x.current) || {}).id || 'permit', 'id="rStage"')}
        ${sel(contactsOpt, '', 'id="rContact"', '협의처')}
        <input id="rText" placeholder="내용 (예: 소방서 — 피난계단 전실 면적 보완)">
        <input type="date" id="rDue" title="조치 기한">
        <button class="primary" data-act="rec-add">기록 추가</button>
      </div>
      <div class="row gap"><div class="seg">${[['all', '전체'], ['open', '미결'], ['supp', '보완 요청']].map(([k, n]) => `<button class="${f === k ? 'on' : ''}" data-act="rec-filter" data-f="${k}">${n}</button>`).join('')}</div>
        <span class="grow"></span><button data-act="rec-csv">CSV</button></div>
      ${entries.length ? `<div class="rec-list">
        <div class="rec-row rec-headrow"><span>일자</span><span>구분</span><span>단계</span><span>협의처</span><span>내용</span><span>조치 기한</span><span>조치 결과</span><span>상태</span><span></span></div>
        ${entries.map((e) => `<div class="rec-row ${e.status === 'done' ? 'done' : ''} ${open.includes(e) && e.due && e.due < AP.today() ? 'late' : ''}">
          <input type="date" value="${esc(e.date)}" data-rec="entries" data-id="${e.id}" data-k="date">
          ${sel(AP.Records.TYPES.map((t) => [t.id, t.name]), e.type, `data-rec="entries" data-id="${e.id}" data-k="type"`)}
          ${sel(ck.stages.map((x) => [x.id, x.name]), e.stage, `data-rec="entries" data-id="${e.id}" data-k="stage"`)}
          ${sel(contactsOpt, e.contact, `data-rec="entries" data-id="${e.id}" data-k="contact"`, '-')}
          <input value="${esc(e.text)}" data-rec="entries" data-id="${e.id}" data-k="text">
          <input type="date" value="${esc(e.due)}" data-rec="entries" data-id="${e.id}" data-k="due">
          <input value="${esc(e.result)}" placeholder="조치 내용" data-rec="entries" data-id="${e.id}" data-k="result">
          ${sel([['open', '미결'], ['done', '완료']], e.status || 'open', `data-rec="entries" data-id="${e.id}" data-k="status"`)}
          <button class="x" data-act="rec-del" data-list="entries" data-id="${e.id}" title="삭제">×</button>
        </div>`).join('')}</div>` : '<p class="muted small">기록이 없습니다.</p>'}
    </section>

    ${fold('rec-contacts', '협의처 연락처', `
      ${rec.contacts.length ? `<table class="tbl rec-tbl"><thead><tr><th>기관·부서</th><th>담당자</th><th>전화</th><th>이메일</th><th>관련 단계</th><th>메모</th><th></th></tr></thead><tbody>
        ${rec.contacts.map((c) => `<tr>
          <td><input value="${esc(c.org)}" placeholder="예: ○○구청 건축과" data-rec="contacts" data-id="${c.id}" data-k="org"></td>
          <td><input value="${esc(c.name)}" data-rec="contacts" data-id="${c.id}" data-k="name"></td>
          <td><input value="${esc(c.tel)}" data-rec="contacts" data-id="${c.id}" data-k="tel"></td>
          <td><input value="${esc(c.email)}" data-rec="contacts" data-id="${c.id}" data-k="email"></td>
          <td>${sel(ck.stages.map((x) => [x.id, x.name]), c.stage, `data-rec="contacts" data-id="${c.id}" data-k="stage"`, '-')}</td>
          <td><input value="${esc(c.memo)}" data-rec="contacts" data-id="${c.id}" data-k="memo"></td>
          <td><button class="x" data-act="rec-del" data-list="contacts" data-id="${c.id}" title="삭제">×</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted small">등록된 협의처가 없습니다.</p>'}
      <div class="row gap"><button data-act="contact-add">＋ 협의처 추가</button>
        ${['건축과(인허가)', '소방서(예방과)', '도시계획과', '교통행정과', '하수과·상수도사업소', '도로관리과'].map((n) => `<button class="ghost small" data-act="contact-add" data-org="${n}">＋ ${n}</button>`).join('')}</div>
`, { open: false, note: `${rec.contacts.length}곳` })}

    ${fold('rec-costs', '인허가 비용', `
      <p class="muted small">부담금·세금·용역비 단가는 지자체와 시점마다 달라 자동으로 계산하지 않습니다. 프로젝트에 해당하는 항목을 불러온 뒤 고지서·견적 금액을 입력하세요.</p>
      ${rec.costs.length ? `<table class="tbl rec-tbl"><thead><tr><th>항목</th><th>구분</th><th>단계</th><th>예상 금액(원)</th><th>확정 금액(원)</th><th>일자</th><th>상태</th><th>메모</th><th></th></tr></thead><tbody>
        ${rec.costs.map((c) => `<tr class="${c.status === 'paid' ? 'paid' : ''}">
          <td><input value="${esc(c.name)}" data-rec="costs" data-id="${c.id}" data-k="name"></td>
          <td><input value="${esc(c.kind)}" data-rec="costs" data-id="${c.id}" data-k="kind" style="width:6em"></td>
          <td>${sel(ck.stages.map((x) => [x.id, x.name]), c.stage, `data-rec="costs" data-id="${c.id}" data-k="stage"`, '-')}</td>
          <td><input type="number" value="${esc(c.plan)}" data-rec="costs" data-id="${c.id}" data-k="plan" class="num"></td>
          <td><input type="number" value="${esc(c.fixed)}" data-rec="costs" data-id="${c.id}" data-k="fixed" class="num"></td>
          <td><input type="date" value="${esc(c.date)}" data-rec="costs" data-id="${c.id}" data-k="date"></td>
          <td>${sel(AP.Records.COST_STATUS.map((x) => [x.id, x.name]), c.status || 'plan', `data-rec="costs" data-id="${c.id}" data-k="status"`)}</td>
          <td><input value="${esc(c.memo)}" data-rec="costs" data-id="${c.id}" data-k="memo"></td>
          <td><button class="x" data-act="rec-del" data-list="costs" data-id="${c.id}" title="삭제">×</button></td></tr>`).join('')}
        <tr class="hl"><td colspan="3"><b>합계</b></td><td class="num"><b>${won(tot.plan)}</b></td><td class="num"><b>${won(tot.fixed)}</b></td><td colspan="4" class="small">납부 완료 ${won(tot.paid)}</td></tr>
        </tbody></table>` : '<p class="muted small">등록된 비용 항목이 없습니다.</p>'}
      <div class="row gap wrap">
        ${cands.length ? `<button class="primary" data-act="cost-load">해당 비용 항목 불러오기 (${cands.length})</button><span class="small muted">${cands.map((c) => esc(c.name)).join(', ')}</span>` : '<span class="small muted">불러올 비용 항목이 더 없습니다.</span>'}
        <button data-act="cost-add">＋ 직접 추가</button>
      </div>
`, { open: false, note: rec.costs.length ? `${rec.costs.length}개 항목 · 예상 ${won(tot.plan)}` : '부담금·세금·용역비 — 항목 불러오기' })}`;
  }


  /* 도면 목록 · 발행 (중간설계~) */
  function viewDrawings(p) {
    const D = AP.Drawings, d = D.state(p), m = d.meta, r = AP.Review.run(p);
    const sel = state.dwgSel = state.dwgSel || new Set();
    for (const id of [...sel]) if (!d.sheets.some((s) => s.id === id)) sel.delete(id);
    const f = state.dwgFilter || 'all';
    const list = d.sheets.filter((s) => f === 'all' || s.disc === f);
    const opt = (arr, v) => arr.map(([k, n]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(n)}</option>`).join('');
    const cnt = Object.fromEntries(D.STATUS.map((x) => [x.id, d.sheets.filter((s) => s.status === x.id).length]));
    const discs = D.DISC.filter((x) => d.sheets.some((s) => s.disc === x.id));
    const metaIn = (k, label, ph = '') => `<label class="fld"><span>${label}</span><input data-bind="dwg.meta.${k}" value="${esc(m[k])}" placeholder="${esc(ph)}"></label>`;
    const usesAuto = (r.planUses || []).map((u) => u.name).join(', ');
    return `
    <section class="card">
      <h2>현황</h2>
      <div class="ck-summary">
        <div class="stat"><span>도면</span><b>${d.sheets.length}</b> <small>장</small></div>
        ${D.STATUS.map((x) => `<div class="stat"><span>${x.name}</span><b>${cnt[x.id]}</b></div>`).join('')}
        <div class="stat"><span>발행</span><b>${d.issues.length}</b> <small>회</small></div>
      </div>
    </section>



    <section class="card">
      <h3>도면 목록</h3>
      <div class="row gap wrap">
        <select id="dwgStage">${opt(D.STAGES.map((x) => [x.id, `${x.name}까지`]), m.stage)}</select>
        <button class="${d.sheets.length ? '' : 'primary'}" data-act="dwg-std">표준 도면 구성 추가</button>
        <button data-act="dwg-add">＋ 도면 추가</button>
        <span class="grow"></span>
        ${d.sheets.length ? `<div class="seg">${[['all', '전체'], ...discs.map((x) => [x.id, x.name])].map(([k, n]) => `<button class="${f === k ? 'on' : ''}" data-act="dwg-filter" data-f="${k}">${n}</button>`).join('')}</div>
        <button data-act="dwg-csv">CSV</button>` : ''}
      </div>
      ${list.length ? `<table class="tbl dwg-tbl"><thead><tr>
          <th><input type="checkbox" data-dwgsel-all ${list.every((s) => sel.has(s.id)) ? 'checked' : ''} title="모두 선택"></th>
          <th>분야</th><th>도면번호</th><th>도면명</th><th>축척</th><th>크기</th><th>CAD</th><th>상태</th><th class="num">Rev</th><th>최종 발행</th><th>비고</th><th></th></tr></thead><tbody>
        ${list.map((s) => `<tr class="${sel.has(s.id) ? 'hl' : ''} st-${s.status}">
          <td><input type="checkbox" data-dwgsel="${s.id}" ${sel.has(s.id) ? 'checked' : ''}></td>
          <td><select data-dwg="${s.id}" data-k="disc">${opt(D.DISC.map((x) => [x.id, `${x.id} ${x.name}`]), s.disc)}</select></td>
          <td><input value="${esc(s.no)}" data-dwg="${s.id}" data-k="no" class="dwg-no"></td>
          <td><input value="${esc(s.title)}" data-dwg="${s.id}" data-k="title"></td>
          <td><input value="${esc(s.scale)}" data-dwg="${s.id}" data-k="scale" class="dwg-sc"></td>
          <td class="num">${D.SIZE}</td>
          <td class="small">${AP.DwgIssue.kindOf(s) ? '자동 작도' : '<span class="muted">도곽만</span>'}</td>
          <td><select data-dwg="${s.id}" data-k="status">${opt(D.STATUS.map((x) => [x.id, x.name]), s.status)}</select></td>
          <td class="num">${s.rev == null ? '<span class="muted">-</span>' : `<b title="${esc((s.revs || []).map((v) => `Rev.${v.rev} ${v.date} ${v.desc}`).join('\n'))}">${s.rev}</b>`}</td>
          <td class="num small">${esc(D.lastIssue(s)) || '<span class="muted">-</span>'}</td>
          <td><input value="${esc(s.note)}" data-dwg="${s.id}" data-k="note"></td>
          <td><button class="x" data-act="dwg-del" data-id="${s.id}" title="삭제">×</button></td></tr>`).join('')}
      </tbody></table>` : `<p class="muted small">도면이 없습니다. 설계 단계를 고르고 [표준 도면 구성 추가]를 누르면 층수(02 법규 검토 기준)에 맞춘 도면 목록을 만듭니다.</p>`}
    </section>

    <section class="card">
      <h3>도면 발행</h3>
      <div class="rec-form dwg-form">
        <input type="date" id="isDate" value="${AP.today()}">
        <select id="isPurpose">${opt(D.PURPOSE.map((x) => [x, x]), state.isLast ? state.isLast.purpose : '검토용')}</select>
        <input id="isTo" value="${esc(state.isLast ? state.isLast.to : '')}" placeholder="수신처 (예: ○○구청 건축과, 구조 협력사)">
        <input id="isNote" placeholder="메모 (예: 1차 보완 반영)">
        <button class="primary" data-act="dwg-issue" ${sel.size ? '' : 'disabled'}>선택 도면 발행 · DWG 받기 (${sel.size}장)</button>
      </div>
      <p class="small muted">발행하면 선택한 도면이 A3 도곽·표제란을 갖춘 CAD 파일(DWG) 하나로 만들어져 내려받아지고, 리비전이 올라갑니다(최초 0). '자동 작도'는 04 배치 계획에서 적용한(없으면 고른) 안으로 그리고 A3에 들어가는 축척으로 맞춥니다. '도곽만'은 내용이 빈 도곽이라 CAD에서 직접 그려야 합니다.</p>
      ${d.issues.length ? `<table class="tbl"><thead><tr><th>발행일</th><th>목적</th><th>수신처</th><th>도면</th><th>메모</th><th></th></tr></thead><tbody>
        ${d.issues.map((x) => `<tr><td class="num">${esc(x.date)}</td><td>${esc(x.purpose)}</td><td>${esc(x.to || '-')}</td>
          <td title="${esc(x.sheets.map((s) => `${s.no} ${s.title} Rev.${s.rev}`).join('\n'))}">${x.sheets.length}장 <span class="muted small">${esc(x.sheets.slice(0, 3).map((s) => s.no).join(', '))}${x.sheets.length > 3 ? ' …' : ''}</span></td>
          <td>${esc(x.note)}</td>
          <td><div class="row gap"><button class="small" data-act="dwg-again" data-id="${x.id}" title="지금 설계안으로 다시 만듭니다">DWG</button><button class="small" data-act="dwg-print-tr" data-id="${x.id}">송부서</button><button class="x" data-act="dwg-unissue" data-id="${x.id}" title="발행 취소">×</button></div></td></tr>`).join('')}
      </tbody></table>` : ''}
    </section>
    ${fold('dwg-meta', '표제란 · 개요 정보', `
      <div class="grid4">
        ${metaIn('office', '설계사무소')}
        ${metaIn('architect', '건축사(설계자)')}
        ${metaIn('projNo', '프로젝트 번호', '예: 2026-012')}
        <label class="fld"><span>설계 단계</span><select data-bind="dwg.meta.stage">${opt(D.STAGES.map((x) => [x.id, x.name]), m.stage)}</select></label>
        ${metaIn('structure', '구조', '예: 철근콘크리트조')}
        ${metaIn('mainUse', '주용도', usesAuto || '예: 제2종 근린생활시설')}
        <label class="fld"><span>건축면적(계획)</span><input type="number" step="any" data-bind="dwg.meta.ba" value="${esc(m.ba)}" placeholder="${esc(p.plan.buildingArea || '')}"><em>㎡</em></label>
      </div>
      <p class="small muted">표제란과 건축개요 시트에 들어갑니다. 건축면적은 비우면 3D 모형 [법규 검토에 반영] 값을 씁니다.</p>
      <div class="row gap"><button data-act="dwg-print-ov">건축개요 시트 인쇄 (A3)</button><button data-act="dwg-print-list" ${d.sheets.length ? '' : 'disabled'}>도면 목록표 인쇄 (A3)</button></div>
`, { note: '도면 표제란·건축개요 시트에 들어가는 설계사·프로젝트 정보' })}`;
  }

  /* 발행 도면 → DWG 한 파일로 내려받기 */
  async function issueDwg(p, rec, btn) {
    const d = AP.Drawings.state(p), sheets = rec.sheets.map((r) => { const s = d.sheets.find((x) => x.id === r.id); return s && { s, r }; }).filter(Boolean).map((x) => x.s);
    if (!sheets.length) { toast('목록에 남아 있는 도면이 없습니다.'); return false; }
    btn.disabled = true; btn.textContent = 'DWG 만드는 중…';
    await new Promise((f) => setTimeout(f, 40));
    try {
      const q = await AP.DwgIssue.dwg(p, sheets, rec);
      AP.Fig.save(`${p.name}_${rec.purpose}_${rec.date}.dwg`, new Blob([q.buf], { type: 'application/acad' }));
      const empty = q.info.filter((x) => !x.body);
      toast(`${sheets.length}장을 DWG로 만들었습니다.${empty.length ? ` 이 중 ${empty.length}장은 도곽만 있습니다(${empty.slice(0, 4).map((x) => x.no).join(', ')}${empty.length > 4 ? ' …' : ''}).` : ''}`);
      return true;
    } catch (e) { console.error(e); toast('DWG를 만들지 못해 발행하지 않았습니다. (' + (e.message || e) + ')'); return false; }
  }

  /* 인쇄용 시트를 새 창에서 열기 */
  function openSheet(html) {
    const w = window.open('', '_blank');
    if (!w) return toast('팝업이 막혔습니다. 이 사이트의 팝업을 허용하세요.');
    w.document.open(); w.document.write(html); w.document.close();
    w.focus();
    setTimeout(() => { try { w.print(); } catch (e) { /* 미리보기만 */ } }, 400);
  }

  /* 법규 DB */
  function viewLawDB(p) {
    const checked = AP.Store.checked();
    const settings = AP.Store.settings();
    const caps = state.caps || {};
    const ls = caps.lawStatus;
    const add = state.addVersionFor && AP.ruleById(state.addVersionFor);
    const stale = AP.RULES.filter((r) => { const lc = state.lawCheck[r.lawQuery]; const st = lc && !lc.error ? AP.Law.staleness(r, lc) : null; return st && st.stale; }).length;
    return `
    ${fold('lawdb', '수록 조항 · 개정 현황', `
      <p class="muted">DB 수록 기준일 <b>${AP.DB_BASELINE}</b>. 국가법령정보센터에서 각 법령의 현행 시행일자를 조회해, DB 기준일(또는 사용자 확인일) 이후 개정된 법령을 표시합니다(GitHub Actions가 매일 자동 조회).
      개정 내용을 확인한 뒤 수치가 바뀌었으면 <b>버전 추가</b>로 새 시행일의 값을 등록하고, 바뀌지 않았으면 <b>확인 완료</b>를 누르세요.</p>
      <div class="row gap">
        <button class="primary" data-act="law-check" ${caps.law ? '' : 'disabled'}>개정 현황 불러오기</button>
        <span class="small muted">${ls ? `자동 조회 결과: ${esc(AP.fmtDate(ls.generatedAt).slice(0, 10))} 기준` : caps.law ? '로컬 서버로 조회' : '자동 조회 결과 없음 — 저장소 Secrets에 LAW_OC를 등록하면 매일 자동 조회됩니다. 지금은 원문 링크로 직접 확인하세요.'}</span>
      </div>
      <table class="tbl">
        <thead><tr><th>조항</th><th>법령</th><th>버전(시행일)</th><th>법령 현행 시행일</th><th>확인일</th><th></th></tr></thead>
        <tbody>${AP.RULES.map((r) => {
          const vs = AP.Law.versionsOf(r.id);
          const lc = state.lawCheck[r.lawQuery];
          const st = lc && !lc.error ? AP.Law.staleness(r, lc) : null;
          return `<tr class="${st && st.stale ? 'stale' : ''}">
            <td>${esc(r.title)}${r.verify ? ' <span class="warn-dot" title="개략값">⚠</span>' : ''}<br><span class="small muted">${esc(r.scope === 'national' ? '전국' : (AP.regionById(r.scope) || {}).name)}</span></td>
            <td class="small"><a href="${lawLink(r)}" target="_blank" rel="noopener">${esc(r.law)}</a><br>${esc(r.article)}</td>
            <td class="small">${vs.map((v) => `<div>${esc(v.label)}${v.from ? ' · ' + v.from : ''}${v.user ? ` <button class="x" data-act="del-version" data-rule="${r.id}" data-key="${esc(v.key)}" title="삭제">×</button>` : ''}</div>`).join('')}</td>
            <td class="small">${lc ? (lc.error ? `<span class="muted">${esc(lc.error)}</span>` : `${AP.fmtDate(lc.efYd)}${st && st.stale ? ' <b class="badge req">개정 확인 필요</b>' : ' <b class="badge ok">반영됨</b>'}${st && st.future ? ' <b class="badge cus">시행예정</b>' : ''}${lc.link ? ` <a href="${esc(lc.link)}" target="_blank" rel="noopener">원문</a>` : ''}`) : '-'}</td>
            <td class="small">${esc(checked[r.id] || AP.DB_BASELINE)}</td>
            <td class="nowrap"><button data-act="add-version" data-rule="${r.id}">버전 추가</button> <button class="ghost" data-act="mark-checked" data-rule="${r.id}">확인 완료</button></td></tr>`;
        }).join('')}</tbody>
      </table>`, { open: !!stale || !!add, note: `DB 기준일 ${AP.DB_BASELINE} · ${AP.RULES.length}개 조항${stale ? ` · <b class="badge req">개정 확인 필요 ${stale}</b>` : ''}` })}
    ${add ? `<section class="card" id="addVersion">
      <h3>버전 추가 — ${esc(add.title)}</h3>
      <p class="muted small">개정 법령의 시행일과 바뀐 값을 입력합니다. 값은 현재 버전을 복사해 두었으니 바뀐 숫자만 고치세요. 프로젝트는 기준일에 따라 자동으로 이 버전을 쓰게 됩니다.</p>
      <div class="grid3">
        <label class="fld"><span>시행일</span><input id="vFrom" type="date" value="${AP.today()}"></label>
        <label class="fld"><span>버전 이름</span><input id="vLabel" placeholder="예: 2026.3.1 시행 개정"></label>
        <label class="fld"><span>설명</span><input id="vNote" value="${esc(AP.Law.versionAt(add.id, AP.today()).note || '')}"></label>
      </div>
      <label class="fld"><span>값(JSON)</span><textarea id="vValue" rows="10">${esc(JSON.stringify(AP.Law.versionAt(add.id, '9999-12-31').value, null, 2))}</textarea></label>
      <div class="row gap"><button class="primary" data-act="save-version" data-rule="${add.id}">저장</button><button data-act="cancel-version">취소</button></div>
    </section>` : ''}
`;
  }


  /* 설정 */
  function viewSettings(p) {
    const st = AP.Store.settings();
    const caps = state.caps || {};
    const gh = AP.GH.status;
    return `
    <section class="card">
      <h2>프로젝트 정보</h2>
      <div class="grid3">
        ${input(p, 'name', { label: '프로젝트명' })}
        <label class="fld"><span>생성</span><input disabled value="${esc(p.createdAt.slice(0, 10))}"></label>
        <label class="fld"><span>수정</span><input disabled value="${esc((p.updatedAt || '').slice(0, 16).replace('T', ' '))}"></label>
      </div>
      <div class="row gap">
        <button data-act="export">프로젝트 내보내기(JSON)</button>
        <label class="btn">가져오기<input type="file" accept=".json" data-act="import" hidden></label>
        <button data-act="duplicate">복제</button>
        <button class="danger" data-act="delete">삭제</button>
      </div>
    </section>
    ${fold('set-gh', 'GitHub 저장소에 프로젝트 저장', `
      <p class="muted">프로젝트와 사용자 법규 DB를 사이트와 같은 GitHub 저장소의 <b>${esc(AP.GH.cfg().branch)}</b> 브랜치에 저장합니다. 어느 PC에서든 같은 토큰과 비밀번호로 연결하면 같은 프로젝트를 이어서 작업할 수 있습니다.</p>
      <p class="callout small"><b>비공개 보관</b> — 저장소는 공개지만, 프로젝트 내용은 이 브라우저에서 <b>프로젝트 비밀번호로 암호화(AES-256)</b>한 뒤 올라갑니다. 저장소에는 암호문만 남고, 파일명·커밋 메시지에도 프로젝트 이름이 들어가지 않습니다. 비밀번호를 잃어버리면 복구할 수 없으니 따로 보관하세요.</p>
      <div class="grid4">
        <label class="fld"><span>토큰 (Fine-grained PAT)</span><input id="ghToken" type="password" value="${esc(st.ghToken || '')}" placeholder="github_pat_…"></label>
        <label class="fld"><span>프로젝트 비밀번호</span><input id="ghPass" type="password" value="${esc(st.ghPass || '')}" placeholder="모든 PC에서 같은 비밀번호"></label>
        <label class="fld"><span>저장소</span><input id="ghRepo" value="${esc(st.ghRepo || '')}" placeholder="${esc(AP.CONFIG.ghRepo)}"></label>
        <label class="fld"><span>브랜치 / 폴더</span><input id="ghBranch" value="${esc(st.ghBranch || '')}" placeholder="${esc(AP.CONFIG.ghBranch)} / ${esc(AP.CONFIG.ghPath)}"></label>
      </div>
      <div class="row gap">
        <button class="primary" data-act="gh-connect">저장 · 연결</button>
        <button data-act="gh-sync" ${AP.GH.enabled() ? '' : 'disabled'}>지금 동기화</button>
        <button class="ghost" data-act="gh-off" ${AP.GH.enabled() ? '' : 'disabled'}>연결 해제</button>
      </div>
      <p class="small">상태: ${AP.GH.enabled() ? `${{ ok: '✔', sync: '…', error: '✖', off: '' }[gh.state] || ''} ${esc(gh.msg)} ${gh.at ? '(' + esc(gh.at) + ')' : ''}` : '연결 안 됨 — 이 브라우저에만 저장 중'}</p>
      <details><summary>토큰 만드는 방법</summary><ol class="small">
        <li>GitHub → 오른쪽 위 프로필 → Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b> → Generate new token</li>
        <li>Repository access: <b>Only select repositories</b> → <b>${esc(AP.CONFIG.ghRepo)}</b> 선택</li>
        <li>Permissions → Repository permissions → <b>Contents: Read and write</b></li>
        <li>생성된 토큰을 위에 붙여 넣기. 토큰과 비밀번호는 이 브라우저에만 저장되며 저장소에 올라가지 않습니다.</li>
      </ol></details>
`, { open: !AP.GH.enabled(), note: AP.GH.enabled() ? `연결됨 · ${esc(gh.msg || '')}` : '연결 안 됨 — 이 브라우저에만 저장 중' })}
    ${fold('set-ext', '외부 데이터 연결', `
      <p class="muted small">${AP.CONFIG.vworldKey ? '사이트 기본 인증키가 설정되어 있어 입력하지 않아도 됩니다. 아래에 입력하면 이 브라우저에서만 다른 키를 씁니다.' : '사이트 기본 인증키가 없습니다(js/config.js). 아래에 입력하면 이 브라우저에서 사용합니다.'} 브이월드 키는 등록한 서비스 URL에서만 동작합니다.</p>
      <div class="grid3">
        <label class="fld"><span>브이월드 인증키</span><input id="vwKey" type="password" value="${esc(st.vworldKey || '')}" placeholder="${AP.CONFIG.vworldKey ? '사이트 기본 키 사용 중' : '발급받은 인증키'}"></label>
        <label class="fld"><span>브이월드 등록 서비스 URL</span><input id="vwDomain" value="${esc(st.vworldDomain || '')}" placeholder="${esc(AP.CONFIG.vworldDomain || location.origin)}"></label>
        <label class="fld"><span>로컬 API 서버(선택)</span><input id="apiBase" value="${esc(st.apiBase || '')}" placeholder="예: http://localhost:8787"></label>
      </div>
      <div class="row gap"><button class="primary" data-act="save-settings">저장 · 연결 확인</button></div>
      <p class="small muted">연결 상태: 브이월드 ${caps.vworld === 'direct' ? '✔ 직접 호출' : caps.vworld === 'server' ? '✔ 로컬 서버' : '✖ 미설정(수동 모드)'} · 법령 개정 현황 ${caps.law === 'file' ? '✔ 자동 조회 파일' : caps.law === 'server' ? '✔ 로컬 서버' : '✖ 없음'}</p>
`, { note: `브이월드 ${caps.vworld ? '✔' : '✖'} · 법령 개정 조회 ${caps.law ? '✔' : '✖'} · 로컬 서버 ${caps.server ? '✔' : '✖'}` })}`;
  }

  /* ── 이벤트 ───────────────────────────────── */
  function onChange(e) {
    const t = e.target;
    const p = current();
    if (t.dataset && t.dataset.actSel === 'open-project' && t.value) { state.projectId = t.value; state.tab = 'review'; state.addrResults = []; state.msg = ''; return render(); }
    if (t.id === 'projectSelect') { state.ckOpen = null; state.projectId = t.value; state.addrInput = ''; state.addrResults = []; state.msg = ''; return render(); }
    if (t.dataset.bind) {
      let v = t.type === 'checkbox' ? t.checked : t.value;
      if (t.dataset.auto != null && (v === '' || (t.dataset.auto !== '' && Number(v) === Number(t.dataset.auto)))) v = '';
      setPath(p, t.dataset.bind, v);
      if (t.dataset.bind === 'site.address') { detectPlace(p, v); if (!(p.site.parcels || []).length) p.site.lon = p.site.lat = null; }
      if (t.dataset.bind === 'site.zone' && (p.site.parcels || []).length === 1) { p.site.parcels[0].zone = v; AP.SiteGeo.sync(p); }   // 주소를 직접 고치면 위치는 다시 조회 전까지 미정
      if (t.dataset.bind === 'site.region') p.site.sigungu = '';
      save(p); return render();
    }
    if (t.dataset.dwg) {
      const s = AP.Drawings.state(p).sheets.find((x) => x.id === t.dataset.dwg);
      if (s) { s[t.dataset.k] = t.value; if (t.dataset.k === 'no' || t.dataset.k === 'disc') AP.Drawings.sort(p.dwg); save(p); }
      return render();
    }
    if (t.dataset.dwgsel != null || t.dataset.dwgselAll != null) {
      const sel = state.dwgSel = state.dwgSel || new Set();
      if (t.dataset.dwgsel) { if (t.checked) sel.add(t.dataset.dwgsel); else sel.delete(t.dataset.dwgsel); }
      else { const f = state.dwgFilter || 'all'; for (const s of AP.Drawings.state(p).sheets) if (f === 'all' || s.disc === f) { if (t.checked) sel.add(s.id); else sel.delete(s.id); } }
      return render();
    }
    if (t.dataset.rec) {
      const row = AP.Records.state(p)[t.dataset.rec].find((x) => x.id === t.dataset.id);
      if (row) { row[t.dataset.k] = t.value; save(p); }
      return render();
    }
    if (t.dataset.ck) {
      const st = AP.Checklist.state(p);
      const it = (st.items[t.dataset.ck] = st.items[t.dataset.ck] || {});
      it[t.dataset.k] = t.value;
      if (t.dataset.k === 'due' && t.classList.contains('auto') && t.title.endsWith(t.value)) it.due = '';
      save(p); return render();
    }
    if (t.dataset.actChk === 'ck-na') { state.ckShowNA = t.checked; return render(); }
    if (t.dataset.flag) {
      const f = t.dataset.flag;
      p.site.flags = t.checked ? [...new Set([...p.site.flags, f])] : p.site.flags.filter((x) => x !== f);
      save(p); return render();
    }
    if (t.dataset.pin) {
      if (t.value) p.law.pins[t.dataset.pin] = t.value; else delete p.law.pins[t.dataset.pin];
      save(p); return render();
    }
    if (t.dataset.useI != null) {
      p.plan.uses[+t.dataset.useI][t.dataset.k] = t.value;
      save(p); return render();
    }
    if (t.dataset.dur || t.dataset.lag) {
      const id = t.dataset.dur || t.dataset.lag, key = t.dataset.dur ? 'duration' : 'lag';
      const v = Math.max(0, Math.round(+t.value || 0));
      const c = p.schedule.custom.find((x) => x.id === id);
      if (c) c[key] = v; else (p.schedule.overrides[id] = p.schedule.overrides[id] || {})[key] = v;
      save(p); return render();
    }
    if (t.dataset.schedInc) {
      const id = t.dataset.schedInc;
      const c = p.schedule.custom.find((x) => x.id === id);
      if (c) c.include = t.checked; else (p.schedule.overrides[id] = p.schedule.overrides[id] || {}).include = t.checked;
      save(p); return render();
    }
    if (t.dataset.act === 'import' && t.files[0]) {
      t.files[0].text().then((txt) => {
        try {
          const obj = JSON.parse(txt);
          const np = Object.assign(AP.newProject(), obj, { id: AP.uid() });
          AP.Store.saveProject(np); state.projectId = np.id; toast('가져왔습니다.'); render();
        } catch (err) { toast('JSON을 읽을 수 없습니다.'); }
      });
    }
  }

  async function onClick(e) {
    const tg = e.target.closest('[data-ck-toggle]');
    if (tg) {
      const id = tg.dataset.ckToggle;
      state.ckOpen = state.ckOpen || new Set();
      if (state.ckOpen.has(id)) state.ckOpen.delete(id); else state.ckOpen.add(id);
      return render();
    }
    const b = e.target.closest('button, [data-tab-go]');
    if (!b) return;
    if (b.dataset.tab) { state.tab = b.dataset.tab; return render(); }
    if (b.dataset.tabGo) { state.tab = b.dataset.tabGo; render(); return window.scrollTo(0, 0); }
    if (b.id === 'btnNewProject') {
      const np = AP.newProject('새 프로젝트'); AP.Store.saveProject(np); state.projectId = np.id; state.tab = 'home';
      state.addrResults = []; state.msg = ''; state.focusAddr = true; state.addrInput = '';
      return render();
    }
    const p = current();
    const act = b.dataset.act;
    switch (act) {
      case 'dwg-std': {
        const n = AP.Drawings.addStandard(p, $('#dwgStage').value, AP.Review.run(p));
        save(p); toast(n ? `도면 ${n}장을 추가했습니다.` : '추가할 표준 도면이 없습니다(이미 있는 번호는 건너뜀).'); render(); break;
      }
      case 'dwg-add': {
        const d = AP.Drawings.state(p), f = state.dwgFilter && state.dwgFilter !== 'all' ? state.dwgFilter : 'A';
        d.sheets.push({ id: 'dw_' + AP.uid(), disc: f, no: `${f}-`, title: '', scale: '1/100', size: AP.Drawings.SIZE, status: 'todo', rev: null, revs: [], note: '' });
        save(p); render(); break;
      }
      case 'dwg-del': {
        const d = AP.Drawings.state(p), s = d.sheets.find((x) => x.id === b.dataset.id);
        if (s && s.rev != null && !confirm(`${s.no} ${s.title}은(는) 발행 기록이 있습니다. 목록에서 지울까요?`)) break;
        d.sheets = d.sheets.filter((x) => x.id !== b.dataset.id); save(p); render(); break;
      }
      case 'dwg-filter': state.dwgFilter = b.dataset.f; render(); break;
      case 'dwg-csv': download(`${p.name}_도면목록.csv`, AP.Drawings.toCSV(p), 'text/csv'); break;
      case 'dwg-print-list': openSheet(AP.Drawings.listSheet(p)); break;
      case 'dwg-print-ov': openSheet(AP.Drawings.overviewSheet(p, AP.Review.run(p))); break;
      case 'dwg-issue': {
        const ids = [...(state.dwgSel || [])];
        const rec = AP.Drawings.issue(p, ids, { date: $('#isDate').value, purpose: $('#isPurpose').value, to: $('#isTo').value.trim(), note: $('#isNote').value.trim() });
        if (!rec) break;
        const ok = await issueDwg(p, rec, b);
        if (!ok) { AP.Drawings.unissue(p, rec.id); save(p); render(); break; }
        state.isLast = { purpose: rec.purpose, to: rec.to };
        state.dwgSel = new Set(); save(p); render(); break;
      }
      case 'dwg-again': { const rec = AP.Drawings.state(p).issues.find((x) => x.id === b.dataset.id); if (rec) { await issueDwg(p, rec, b); save(p); render(); } break; }
      case 'dwg-unissue':
        if (!confirm('이 발행 기록을 지우고 리비전을 되돌릴까요?')) break;
        AP.Drawings.unissue(p, b.dataset.id); save(p); render(); break;
      case 'dwg-print-tr': { const rec = AP.Drawings.state(p).issues.find((x) => x.id === b.dataset.id); if (rec) openSheet(AP.Drawings.transmittal(p, rec)); break; }
      case 'export': download(`${p.name}.json`, JSON.stringify(p, null, 2), 'application/json'); break;
      case 'duplicate': { const np = JSON.parse(JSON.stringify(p)); np.id = AP.uid(); np.name += ' (사본)'; np.createdAt = new Date().toISOString(); AP.Store.saveProject(np); state.projectId = np.id; render(); break; }
      case 'delete': if (confirm(`'${p.name}' 프로젝트를 삭제할까요?`)) { AP.Store.deleteProject(p.id); state.projectId = null; render(); } break;
      case 'to-latest': p.law.mode = 'latest'; p.law.pins = {}; save(p); toast('모든 조항을 최신 법규로 갱신했습니다.'); render(); break;
      case 'lookup': { const q = ((document.querySelector('[data-addr-q]') || {}).value ?? state.addrInput ?? '').trim(); state.addrQuery = q; await lookupAddress(p, q); break; }
      case 'site-new': {
        if (!confirm('지금 대지의 필지·용도지역·지역지구·조례 값을 지우고 새 주소로 시작할까요? (계획 규모·일정 등 다른 값은 그대로)')) break;
        resetSite(p); p.site.address = ''; state.addrInput = ''; state.addrResults = []; state.msg = '대지를 비웠습니다. 새 주소를 검색하세요.'; save(p); render(); break;
      }
      case 'pick-addr': await pickAddress(p, state.addrResults[+b.dataset.i]); break;
      case 'rec-filter': state.recFilter = b.dataset.f; render(); break;
      case 'rec-add': {
        const text = $('#rText').value.trim();
        if (!text) return toast('내용을 입력하세요.');
        AP.Records.state(p).entries.push({ id: 'r_' + AP.uid(), date: $('#rDate').value || AP.today(), type: $('#rType').value, stage: $('#rStage').value,
          contact: $('#rContact').value, text, due: $('#rDue').value, result: '', status: 'open' });
        save(p); render(); break;
      }
      case 'rec-del': {
        if (!confirm('삭제할까요?')) return;
        const st = AP.Records.state(p);
        st[b.dataset.list] = st[b.dataset.list].filter((x) => x.id !== b.dataset.id);
        save(p); render(); break;
      }
      case 'contact-add': AP.Records.state(p).contacts.push({ id: 'k_' + AP.uid(), org: b.dataset.org || '', name: '', tel: '', email: '', stage: '', memo: '' }); save(p); render(); break;
      case 'cost-add': AP.Records.state(p).costs.push({ id: 'm_' + AP.uid(), name: '', kind: '', stage: '', plan: '', fixed: '', date: '', status: 'plan', memo: '' }); save(p); render(); break;
      case 'cost-load': {
        const r = AP.Review.run(p); const ck = AP.Checklist.build(p, r, AP.Schedule.build(p, r));
        const st = AP.Records.state(p);
        for (const c of AP.Records.costCandidates(p, ck)) st.costs.push({ id: 'm_' + AP.uid(), key: c.key, name: c.name, kind: c.kind, stage: c.stage, plan: '', fixed: '', date: '', status: 'plan', memo: '' });
        save(p); toast('비용 항목을 불러왔습니다. 금액을 입력하세요.'); render(); break;
      }
      case 'rec-csv': {
        const st = AP.Records.state(p); const r = AP.Review.run(p); const ck = AP.Checklist.build(p, r, AP.Schedule.build(p, r));
        const sn = Object.fromEntries(ck.stages.map((x) => [x.id, x.name])); const cn = Object.fromEntries(st.contacts.map((c) => [c.id, [c.org, c.name].filter(Boolean).join(' ')]));
        const rows = [['일자', '구분', '단계', '협의처', '내용', '조치 기한', '조치 결과', '상태']].concat(st.entries.map((e) => [e.date, AP.Records.typeName(e.type), sn[e.stage] || '', cn[e.contact] || '', e.text, e.due, e.result, e.status === 'done' ? '완료' : '미결']));
        download(`${p.name}_협의기록.csv`, '\ufeff' + rows.map((x) => x.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv'); break;
      }
      case 'ck-filter': state.ckFilter = b.dataset.f; render(); break;
      case 'ck-csv': { const r = AP.Review.run(p); download(`${p.name}_허가체크리스트.csv`, AP.Checklist.toCSV(AP.Checklist.build(p, r, AP.Schedule.build(p, r))), 'text/csv'); break; }
      case 'ck-add': {
        const el = document.querySelector(`[data-ck-new="${b.dataset.stage}"]`);
        if (!el.value.trim()) return toast('항목 이름을 입력하세요.');
        AP.Checklist.state(p).custom.push({ id: 'cu_' + AP.uid(), stage: b.dataset.stage, title: el.value.trim() });
        save(p); render(); break;
      }
      case 'ck-expand': { const r = AP.Review.run(p); state.ckOpen = new Set(AP.Schedule.build(p, r).tasks.map((t) => t.id)); render(); break; }
      case 'ck-collapse': state.ckOpen = new Set(); render(); break;
      case 'ck-print': state.ckPrint = true; render(); setTimeout(() => { window.print(); state.ckPrint = false; render(); }, 50); break;
      case 'ck-include': (p.schedule.overrides[b.dataset.id] = p.schedule.overrides[b.dataset.id] || {}).include = true; save(p); state.ckOpen.add(b.dataset.id); toast('일정에 넣었습니다.'); render(); break;
      case 'ck-del': { const st = AP.Checklist.state(p); st.custom = st.custom.filter((x) => x.id !== b.dataset.id); delete st.items[b.dataset.id]; save(p); render(); break; }
      case 'reset-field': setPath(p, b.dataset.path, ''); save(p); render(); break;
      case 'add-use': p.plan.uses.push({ use: '', area: '' }); save(p); render(); break;
      case 'del-use': p.plan.uses.splice(+b.dataset.i, 1); save(p); render(); break;
      case 'report': state.tab = 'report'; render(); window.scrollTo(0, 0); break;
      case 'print': window.print(); break;
      case 'sched-view': state.schedView = b.dataset.v; render(); break;
      case 'csv': { const r = AP.Review.run(p); download(`${p.name}_일정.csv`, AP.Schedule.toCSV(AP.Schedule.build(p, r)), 'text/csv'); break; }
      case 'sched-reset': if (confirm('일정 조정값(기간·지연·포함 여부)을 기본값으로 되돌릴까요? 직접 추가한 행위는 유지됩니다.')) { p.schedule.overrides = {}; save(p); render(); } break;
      case 'add-custom': {
        const name = $('#cName').value.trim();
        if (!name) return toast('행위명을 입력하세요.');
        p.schedule.custom.push({ id: 'c_' + AP.uid(), name, duration: Math.max(0, +$('#cDur').value || 0), lag: 0, deps: [$('#cDep').value].filter(Boolean), succ: [$('#cSucc').value].filter(Boolean), include: true });
        save(p); render(); break;
      }
      case 'del-custom': p.schedule.custom = p.schedule.custom.filter((x) => x.id !== b.dataset.id); save(p); render(); break;
      case 'law-check': await lawCheck(); break;
      case 'add-version': state.addVersionFor = b.dataset.rule; render(); $('#addVersion').scrollIntoView({ behavior: 'smooth' }); break;
      case 'cancel-version': state.addVersionFor = null; render(); break;
      case 'save-version': {
        let value;
        try { value = JSON.parse($('#vValue').value); } catch (err) { return toast('값(JSON) 형식이 올바르지 않습니다.'); }
        const from = $('#vFrom').value;
        if (!from) return toast('시행일을 입력하세요.');
        const uv = AP.Store.userVersions();
        (uv[b.dataset.rule] = uv[b.dataset.rule] || []).push({ key: 'u_' + AP.uid(), from, label: $('#vLabel').value || `${from} 시행(사용자)`, value, note: $('#vNote').value });
        AP.Store.saveUserVersions(uv);
        const ck = AP.Store.checked(); ck[b.dataset.rule] = AP.today(); AP.Store.saveChecked(ck);
        state.addVersionFor = null; toast('버전을 추가했습니다.'); render(); break;
      }
      case 'del-version': {
        if (!confirm('이 사용자 버전을 삭제할까요?')) return;
        const uv = AP.Store.userVersions();
        uv[b.dataset.rule] = (uv[b.dataset.rule] || []).filter((v) => v.key !== b.dataset.key);
        AP.Store.saveUserVersions(uv); render(); break;
      }
      case 'mark-checked': { const ck = AP.Store.checked(); ck[b.dataset.rule] = AP.today(); AP.Store.saveChecked(ck); toast('확인일을 기록했습니다.'); render(); break; }
      case 'save-settings': {
        const s = AP.Store.settings();
        s.apiBase = $('#apiBase').value.trim(); s.vworldKey = $('#vwKey').value.trim(); s.vworldDomain = $('#vwDomain').value.trim();
        AP.Store.saveSettings(s);
        await refreshCaps(); toast(state.caps.vworld ? '저장했습니다. 01 대지 정보에서 주소 조회를 해보세요.' : '저장했습니다(브이월드 미설정).'); render(); break;
      }
      case 'gh-connect': {
        const s = AP.Store.settings();
        s.ghRepo = $('#ghRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/$/g, '');
        const [br, path] = $('#ghBranch').value.split('/').map((x) => x.trim());
        s.ghBranch = br || ''; s.ghPath = path || '';
        s.ghToken = $('#ghToken').value.trim(); s.ghPass = $('#ghPass').value;
        AP.Store.saveSettings(s);
        if (!AP.GH.enabled()) { toast('토큰과 프로젝트 비밀번호를 입력하세요.'); return render(); }
        try {
          const info = await AP.GH.test();
          await AP.GH.pull(); state.projectId = null;
          toast(`GitHub에 연결했습니다 (${info.private ? '비공개' : '공개'} 저장소 · 암호화 저장).`);
        } catch (err) { AP.GH.setStatus('error', err.message); toast('연결 실패: ' + err.message); }
        render(); break;
      }
      case 'gh-sync': try { await AP.GH.pull(); state.projectId = null; toast('동기화했습니다.'); } catch (err) { toast('동기화 실패: ' + err.message); } render(); break;
      case 'gh-off': { const s = AP.Store.settings(); s.ghToken = ''; s.ghPass = ''; AP.Store.saveSettings(s); AP.GH.setStatus('off'); toast('연결을 해제했습니다. 데이터는 이 브라우저에 남아 있습니다.'); render(); break; }
    }
  }

  /* 주소 → 광역·기초 지자체 */
  function detectPlace(p, addr) {
    const rg = AP.detectRegion(addr);
    if (!rg) return;
    if (rg !== p.site.region) { p.site.region = rg; p.site.sigungu = ''; }
    const sg = AP.detectSigungu(addr, rg);
    if (sg) p.site.sigungu = sg;
  }

  /* 주소 검색 — 검색칸(q)은 대지 주소와 따로 두고, 대지로 등록되면 비운다 */
  async function lookupAddress(p, q) {
    q = String(q ?? state.addrInput ?? '').trim();
    if (!q) return toast('주소를 입력하세요.');
    state.addrInput = q;
    if (!(state.caps && state.caps.vworld)) {
      // 자동 조회 없음(수동 모드): 입력한 주소를 그대로 대지 주소로 등록
      const was = [p.site.region, p.site.sigungu];
      p.site.address = q; detectPlace(p, q); state.addrInput = '';
      // 자동 조회가 없을 때: 지자체가 바뀌었으면 이전 대지의 용도지역·지역지구·필지를 지운다(직접 다시 입력)
      const changed = (was[0] && p.site.region !== was[0]) || (was[1] && p.site.sigungu && p.site.sigungu !== was[1]);
      if (changed && (p.site.zone || (p.site.parcels || []).length || (p.site.flags || []).length)) { resetSite(p); state.msg = '주소의 지자체가 바뀌어 이전 대지의 필지·용도지역·지역지구를 지웠습니다. 자동 조회 불가(서버/인증키 없음) — 용도지역 등은 직접 입력하세요.'; }
      else state.msg = '자동 조회 불가(서버/인증키 없음) — 지자체를 주소로 판별했습니다. 용도지역·지역지구가 이전 주소 값이면 직접 고치세요.';
      if (state.tab === 'home') state.tab = 'site';
      save(p); return render();
    }
    try {
      state.msg = '조회 중…'; render();
      const r = await AP.Api.searchAddress(q, state.caps);
      state.addrResults = r.items || []; state.addrSel = 0; state.focusAddr = true;
      state.msg = state.addrResults.length ? '검색 결과에서 대지를 선택하세요.' : '검색 결과가 없습니다.';
      if (state.addrResults.length === 1) return pickAddress(p, state.addrResults[0]);
    } catch (err) { state.msg = '조회 실패: ' + err.message; }
    render();
  }

  /* 새 주소 점(경위도)이 기존 필지들에서 lim(m)보다 먼가 */
  function farFrom(L, pt, lim) {
    const dm = (q) => Math.hypot((q[0] - pt[0]) * 111320 * Math.cos(pt[1] * Math.PI / 180), (q[1] - pt[1]) * 110540);
    let best = Infinity;
    for (const x of L) {
      if (x.lon && x.lat) best = Math.min(best, dm([x.lon, x.lat]));
      for (const q of x.ring || []) best = Math.min(best, dm(q));
    }
    return isFinite(best) && best > lim;
  }
  /* 대지 비우기: 필지·용도지역·지역지구·조례·지구단위계획 값 등 위치에 딸린 값만 지우고, 주소 입력값은 둔다 */
  function resetSite(p) {
    const keep = { address: p.site.address };
    p.site = Object.assign(AP.newProject().site, keep, { parcels: [], flagsAuto: [], zones: [], lon: null, lat: null });
    detectPlace(p, p.site.address);
  }

  async function pickAddress(p, a) {
    try {
      state.msg = '토지이용계획 조회 중…'; render();
      const d = await AP.Api.parcel(a.pnu ? { pnu: a.pnu } : { x: a.x, y: a.y }, state.caps);
      const parsed = AP.parseLandUse(d.landUse);
      let L = AP.SiteGeo.list(p);
      state.addrResults = [];
      if (L.some((x) => x.pnu && x.pnu === d.pnu)) { state.msg = '이미 대지 구성에 들어 있는 필지입니다.'; return render(); }
      // 기존 대지와 떨어진 곳(맞닿은 필지가 아님)이면 필지 추가가 아니라 새 대지로 바꾼다 — 이전 주소의 용도지역·지역지구가 남지 않게
      const pt = a.x && a.y ? [+a.x, +a.y] : d.ring && d.ring.length ? d.ring[0] : null;
      const far = L.length && pt && farFrom(L, pt, 250);
      const moved = far || (L.length && state.addMode === 'new');
      if (moved) { resetSite(p); L = AP.SiteGeo.list(p); }
      state.addMode = null;
      const first = !L.length;
      L.push({ id: AP.uid(), address: a.road || a.parcel || a.title || '', road: a.road || '', jibun: a.parcel || d.jibun, pnu: d.pnu,
        lon: a.x ? +a.x : null, lat: a.y ? +a.y : null, area: d.area ?? null, landCategory: d.landCategory || '', jiga: d.jiga ?? null, jigaYear: d.jigaYear || '',
        landUse: d.landUse, zone: parsed.zone || '', zones: parsed.zones, flags: parsed.flags, ring: d.ring || null, include: true, excl: '' });
      // 한 필지에 용도지역이 둘 이상 — 브이월드 용도지역 도형과 겹쳐 지역별 면적을 구함(국토계획법 제84조 산정용)
      let zMsg = '';
      if (parsed.zones.length > 1) {
        state.msg = '필지 안 용도지역별 면적 계산 중…'; render();
        const x = L[L.length - 1];
        const r = await AP.ZoneGeo.apply(x);
        zMsg = r ? ` · 한 필지에 ${x.zoneParts.filter((z) => z.area > 0).map((z) => `${AP.zoneByCode(z.zone).name} ${z.area}㎡`).join(' + ')} (용도지역 도형으로 산정)`
          : ` · 한 필지에 용도지역 ${parsed.zones.length}개 — 지역별 면적을 구하지 못했습니다(${x.zoneErr || ''}). 대지 구성 표에 면적을 넣어 주세요.`;
      }
      if (!first) p.site.address = L[0].address || L[0].jibun || p.site.address;   // 필지 추가: 대지 주소는 첫 필지 그대로
      if (first) {
        Object.assign(p.site, { address: a.road || a.parcel || a.title || p.site.address, lookupAt: AP.today() });
        detectPlace(p, p.site.address); if (!p.site.sigungu) detectPlace(p, a.parcel || d.jibun || '');
      }
      p.site.lookupAt = AP.today();
      AP.SiteGeo.sync(p);
      if (/^새 프로젝트/.test(p.name || '') && p.site.address) p.name = p.site.address;
      save(p);
      state.addrInput = ''; state.addrQuery = '';   // 대지로 등록했으니 검색칸은 비움
      if (state.tab === 'home') { state.tab = 'review'; window.scrollTo(0, 0); }
      const n = AP.SiteGeo.active(p).length;
      state.msg = `${moved ? '새 대지로 바꿨습니다(이전 주소의 필지·용도지역·지역지구는 지움) · ' : ''}${first ? '조회 완료' : `필지 추가 — 모두 ${n}필지`} · ${parsed.zone ? AP.zoneByCode(parsed.zone).name : '용도지역 자동 판별 실패(직접 선택)'}${d.ring ? '' : ' · 필지 경계 없음'}${zMsg}`;
    } catch (err) { state.msg = '토지이용계획 조회 실패: ' + err.message; }
    render();
  }

  async function lawCheck() {
    if (state.caps.lawStatus) { state.lawCheck = Object.assign({}, state.caps.lawStatus.items || {}); return render(); }
    const queries = [...new Set(AP.RULES.map((r) => r.lawQuery))];
    toast('국가법령정보센터 조회 중…');
    await Promise.all(queries.map(async (q) => {
      try {
        const r = await AP.Api.law(q);
        const norm = (s) => (s || '').replace(/\s/g, '');
        const hit = r.items.find((x) => norm(x.name) === norm(q)) || r.items[0];
        state.lawCheck[q] = hit ? { efYd: AP.fmtDate(hit.efYd), link: hit.link, name: hit.name } : { error: '검색 결과 없음' };
      } catch (err) { state.lawCheck[q] = { error: err.message }; }
    }));
    render();
  }

  async function refreshCaps() {
    state.caps = await AP.Api.caps();
    if (state.caps.lawStatus) state.lawCheck = Object.assign({}, state.caps.lawStatus.items || {});
  }

  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* 주소 입력: Enter 검색, ↑↓ 선택, Esc 닫기 */
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t.matches || !t.matches('[data-addr-q]')) return;
    const list = state.addrResults || [];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!list.length) return;
      e.preventDefault();
      state.addrSel = ((state.addrSel ?? -1) + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      document.querySelectorAll('.addr-drop li').forEach((li, i) => { li.classList.toggle('on', i === state.addrSel); if (i === state.addrSel) li.scrollIntoView({ block: 'nearest' }); });
      return;
    }
    if (e.key === 'Escape') { state.addrResults = []; state.focusAddr = true; return render(); }
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const p = current();
    const v = t.value.trim();
    if (list.length && v === (state.addrQuery || '') && state.addrSel != null && list[state.addrSel]) return pickAddress(p, list[state.addrSel]);
    state.addrQuery = v;
    lookupAddress(p, v);
  });
  document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('[data-addr-q]')) state.addrInput = e.target.value; });
  document.addEventListener('click', (e) => {
    const li = e.target.closest('[data-act-li="pick-addr"]');
    if (li) pickAddress(current(), state.addrResults[+li.dataset.i]);
  });
  document.addEventListener('change', onChange);
  document.addEventListener('click', onClick);
  AP.GH.onStatus = (st) => {
    const el = $('#syncState');
    if (!el) return;
    el.className = 'sync ' + st.state;
    el.textContent = st.state === 'off' ? '이 브라우저에 저장' : st.state === 'ok' ? `GitHub 저장됨 ${st.at}` : st.state === 'sync' ? `GitHub ${st.msg}…` : 'GitHub 오류';
    el.title = st.msg || '';
  };
  (async () => {
    if (AP.GH.enabled()) {
      $('#view').innerHTML = '<section class="card"><p>GitHub에서 프로젝트를 불러오는 중…</p></section>';
      try { await AP.GH.pull(); } catch (err) { toast('GitHub 불러오기 실패 — 이 브라우저의 사본으로 엽니다. (' + err.message + ')'); }
    }
    if (!hasSite(current())) { state.tab = 'home'; state.focusAddr = true; }
    render();
    await refreshCaps();
    render();
  })();

  AP._state = state; AP._render = render; // 디버그용
})();
