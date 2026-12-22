/* 도면 관리(중간설계~)
 *  - 도면 목록: 표준 도면 구성(설계 단계·층수 기준)을 만들고 번호·축척·상태·리비전을 관리
 *  - 발행: 선택한 도면을 목적·수신처와 함께 발행 → DWG 생성(dwg-issue.js), 리비전 증가, 송부서 기록
 *  - 인쇄용 시트: 도면 목록표·건축개요(A3 가로, 표제란 포함), 도면 송부서(A4)
 */
window.AP = window.AP || {};

AP.Drawings = (() => {
  const DISC = [
    { id: 'A', name: '건축' }, { id: 'S', name: '구조' }, { id: 'M', name: '기계' }, { id: 'E', name: '전기' },
    { id: 'F', name: '소방' }, { id: 'C', name: '토목' }, { id: 'L', name: '조경' }, { id: 'I', name: '인테리어' },
  ];
  const STAGES = [{ id: 'sd', name: '계획설계' }, { id: 'dd', name: '중간설계' }, { id: 'cd', name: '실시설계' }];
  const STATUS = [{ id: 'todo', name: '작성 전' }, { id: 'doing', name: '작성 중' }, { id: 'review', name: '검토 중' }, { id: 'done', name: '완료' }];
  const PURPOSE = ['검토용', '협의용', '심의용', '허가용', '입찰용', '시공용'];
  const SIZE = 'A3'; // 도면 크기는 A3로 고정
  const ORDER = { sd: 0, dd: 1, cd: 2 };

  function state(p) {
    p.dwg = p.dwg || {};
    const d = p.dwg;
    d.meta = Object.assign({ office: '', architect: '', projNo: '', stage: 'dd', structure: '', mainUse: '', ba: '' }, d.meta);
    d.sheets = d.sheets || [];
    d.issues = d.issues || [];
    for (const s of d.sheets) s.size = SIZE;
    for (const x of d.issues) for (const s of x.sheets) s.size = SIZE;
    return d;
  }

  /* 표준 도면 구성. st: 'sd' | 'dd' | 'cd' — 해당 단계까지의 도면 */
  function standard(p, st, review) {
    const sc = review.scale || {};
    const below = Math.max(0, Math.round(+sc.floorsBelow || 0)), above = Math.max(1, Math.round(+sc.floorsAbove || 1));
    const plan = '1/200'; // A3 기준. 발행할 때 A3에 들어가는 축척으로 맞춤
    const L = [];
    const add = (stage, disc, no, title, scale = 'NONE', size = SIZE) => { if (ORDER[stage] <= ORDER[st]) L.push({ disc, no, title, scale, size }); };
    add('sd', 'A', 'A-001', '표지');
    add('sd', 'A', 'A-002', '도면 목록');
    add('sd', 'A', 'A-003', '건축 개요');
    add('sd', 'A', 'A-004', '면적표 · 구적도', '1/300');
    add('sd', 'A', 'A-005', '법규 검토표');
    add('dd', 'A', 'A-006', '범례 · 일반 사항');
    add('dd', 'A', 'A-007', '실내 재료 마감표');
    add('sd', 'A', 'A-101', '대지 현황도', '1/500');
    add('sd', 'A', 'A-102', '배치도', '1/300');
    add('dd', 'A', 'A-103', '주차 계획도', '1/300');
    add('dd', 'A', 'A-104', '조경 계획도', '1/300');
    add('cd', 'A', 'A-105', '우 · 오수 배치도', '1/300');
    let n = 201;
    for (let b = below; b >= 1; b--) add('sd', 'A', `A-${n++}`, `지하 ${b}층 평면도`, plan);
    for (let f = 1; f <= above; f++) add('sd', 'A', `A-${n++}`, `지상 ${f}층 평면도`, plan);
    add('sd', 'A', `A-${n++}`, '지붕층 평면도', plan);
    add('sd', 'A', 'A-301', '입면도 (정면 · 배면)', plan);
    add('sd', 'A', 'A-302', '입면도 (좌측 · 우측)', plan);
    add('sd', 'A', 'A-401', '종단면도', plan);
    add('sd', 'A', 'A-402', '횡단면도', plan);
    add('dd', 'A', 'A-501', '계단 상세도', '1/50');
    add('dd', 'A', 'A-502', '승강기 · 코어 상세도', '1/50');
    add('dd', 'A', 'A-503', '주단면 상세도', '1/30');
    add('cd', 'A', 'A-504', '부분 상세도', '1/20');
    add('dd', 'A', 'A-601', '창호 일람표', '1/50');
    add('cd', 'A', 'A-602', '창호 상세도', '1/10');
    if (ORDER.cd <= ORDER[st]) { let c = 701; for (let b = below; b >= 1; b--) add('cd', 'A', `A-${c++}`, `지하 ${b}층 천장도`, '1/100'); for (let f = 1; f <= above; f++) add('cd', 'A', `A-${c++}`, `지상 ${f}층 천장도`, '1/100'); }
    add('sd', 'A', 'A-801', '투시도 · 조감도');
    if (review.height && review.height.applies) add('sd', 'A', 'A-901', '일조 검토도 (정북방향)', '1/300');
    add('dd', 'A', 'A-902', '피난 · 방화 구획도', '1/200');
    add('dd', 'A', 'A-903', '장애인 편의시설 계획도', '1/200');
    add('dd', 'S', 'S-001', '구조 일반 사항');
    add('dd', 'S', 'S-101', '기초 평면도', '1/100');
    add('dd', 'S', 'S-201', '구조 평면도 (기준층)', '1/100');
    add('cd', 'S', 'S-301', '부재 일람표', '1/30');
    add('cd', 'S', 'S-401', '배근 상세도', '1/30');
    add('dd', 'M', 'M-001', '기계 일반 사항 · 장비 일람표');
    add('dd', 'M', 'M-101', '기계 계통도');
    add('cd', 'M', 'M-201', '기계 평면도 (기준층)', '1/100');
    add('dd', 'E', 'E-001', '전기 일반 사항');
    add('dd', 'E', 'E-101', '단선 결선도');
    add('cd', 'E', 'E-201', '전등 · 전열 평면도 (기준층)', '1/100');
    add('cd', 'E', 'E-301', '통신 계통도');
    add('dd', 'F', 'F-001', '소방 일반 사항');
    add('dd', 'F', 'F-101', '소방 계통도');
    add('cd', 'F', 'F-201', '소방 평면도 (기준층)', '1/100');
    if (below) add('dd', 'C', 'C-201', '흙막이 계획도', '1/200');
    add('cd', 'C', 'C-101', '토목 배치도 (우수 · 배수)', '1/300');
    add('cd', 'L', 'L-101', '조경 식재 평면도', '1/300');
    return L;
  }

  /* 표준 구성 중 목록에 없는 번호만 추가 */
  function addStandard(p, st, review) {
    const d = state(p), have = new Set(d.sheets.map((s) => s.no));
    let n = 0;
    for (const x of standard(p, st, review)) {
      if (have.has(x.no)) continue;
      d.sheets.push({ id: 'dw_' + AP.uid(), ...x, status: 'todo', rev: null, revs: [], note: '' });
      n++;
    }
    sort(d);
    return n;
  }
  function sort(d) {
    const di = (x) => { const i = DISC.findIndex((k) => k.id === x.disc); return i < 0 ? 99 : i; };
    d.sheets.sort((a, b) => di(a) - di(b) || String(a.no).localeCompare(String(b.no), 'en', { numeric: true }));
  }

  /* 선택 도면 발행: 리비전 증가(최초 0) + 송부 기록 */
  function issue(p, ids, info) {
    const d = state(p), sheets = d.sheets.filter((s) => ids.includes(s.id));
    if (!sheets.length) return null;
    const rec = { id: 'is_' + AP.uid(), date: info.date || AP.today(), purpose: info.purpose || '검토용', to: info.to || '', note: info.note || '', sheets: [] };
    for (const s of sheets) {
      s.rev = s.rev == null ? 0 : s.rev + 1;
      s.revs = s.revs || [];
      s.revs.push({ rev: s.rev, date: rec.date, desc: rec.purpose + (rec.note ? ` · ${rec.note}` : '') });
      rec.sheets.push({ id: s.id, no: s.no, title: s.title, rev: s.rev, size: s.size });
    }
    d.issues.unshift(rec);
    return rec;
  }
  /* 발행 취소: 기록을 지우고, 그 발행으로 올라간 리비전을 되돌림(이후 발행이 없을 때만) */
  function unissue(p, id) {
    const d = state(p), rec = d.issues.find((x) => x.id === id);
    if (!rec) return;
    for (const r of rec.sheets) {
      const s = d.sheets.find((x) => x.id === r.id);
      if (!s || s.rev !== r.rev) continue;
      s.revs = (s.revs || []).filter((v) => !(v.rev === r.rev && v.date === rec.date));
      s.rev = s.revs.length ? s.revs[s.revs.length - 1].rev : null;
    }
    d.issues = d.issues.filter((x) => x.id !== id);
  }

  const lastIssue = (s) => (s.revs && s.revs.length ? s.revs[s.revs.length - 1].date : '');

  function toCSV(p) {
    const d = state(p);
    const rows = [['분야', '도면번호', '도면명', '축척', '크기', '상태', 'Rev', '최종 발행', '비고']].concat(d.sheets.map((s) => [
      (DISC.find((x) => x.id === s.disc) || {}).name || s.disc, s.no, s.title, s.scale, s.size, (STATUS.find((x) => x.id === s.status) || {}).name || '', s.rev ?? '', lastIssue(s), s.note]));
    return '﻿' + rows.map((x) => x.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  /* ── 인쇄용 시트 ─────────────────────────────── */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, dg = 2) => (n == null || n === '' || !isFinite(n) ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: dg }));
  const CSS = `
    @page { size: A3 landscape; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; color: #111; font-size: 10.5pt; background: #888; }
    .sheet { width: 420mm; height: 297mm; padding: 10mm; background: #fff; margin: 0 auto 8mm; page-break-after: always; display: flex; }
    .frame { flex: 1; border: 0.6mm solid #111; display: grid; grid-template-columns: 1fr 62mm; min-width: 0; }
    .body { padding: 9mm 10mm; overflow: hidden; }
    .body h1 { font-size: 15pt; margin: 0 0 6mm; letter-spacing: .02em; border-bottom: 0.4mm solid #111; padding-bottom: 2.5mm; }
    .tb { border-left: 0.6mm solid #111; display: flex; flex-direction: column; font-size: 8.5pt; }
    .tb div { border-bottom: 0.25mm solid #111; padding: 2mm 3mm; }
    .tb span { display: block; color: #555; font-size: 7pt; margin-bottom: 0.8mm; }
    .tb b { font-size: 10pt; font-weight: 600; word-break: keep-all; }
    .tb .grow { flex: 1; }
    .tb .no b { font-size: 16pt; letter-spacing: .02em; }
    .tb .two { display: grid; grid-template-columns: 1fr 1fr; padding: 0; }
    .tb .two > div { border-bottom: 0; }
    .tb .two > div + div { border-left: 0.25mm solid #111; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 0.25mm solid #333; padding: 1.6mm 2.4mm; text-align: left; vertical-align: top; }
    th { background: #f0f0f0; font-weight: 600; white-space: nowrap; }
    td.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cols { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; align-items: start; }
    .cols table { font-size: 8.5pt; }
    .cols th, .cols td { padding: 1.1mm 1.8mm; }
    .note { margin-top: 4mm; font-size: 8pt; color: #444; }
    .ov th { width: 34mm; }
    .ov td.sub { color: #444; }
    .a4 { width: 210mm; height: 297mm; padding: 16mm; display: block; }
    .a4 h1 { font-size: 16pt; text-align: center; letter-spacing: .3em; margin: 4mm 0 10mm; }
    .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; margin-top: 14mm; }
    .sign div { border-top: 0.3mm solid #111; padding-top: 2mm; font-size: 9pt; }
    @media print { body { background: none; } .sheet { margin: 0; } }
  `;
  function titleBlock(p, d, no, title, scale) {
    const m = d.meta;
    return `<aside class="tb">
      <div><span>설계사무소</span><b>${esc(m.office || ' ')}</b></div>
      <div><span>건축사</span><b>${esc(m.architect || ' ')}</b></div>
      <div><span>공사명</span><b>${esc(p.name)}</b></div>
      <div><span>대지위치</span><b>${esc(p.site.address || ' ')}</b></div>
      <div class="grow"></div>
      <div><span>설계 단계</span><b>${esc((STAGES.find((x) => x.id === m.stage) || {}).name || '')}</b></div>
      <div class="two"><div><span>프로젝트 번호</span><b>${esc(m.projNo || '-')}</b></div><div><span>일자</span><b>${esc(AP.today())}</b></div></div>
      <div><span>도면명</span><b>${esc(title)}</b></div>
      <div class="two"><div><span>축척</span><b>${esc(scale || 'NONE')}</b></div><div class="no"><span>도면번호</span><b>${esc(no)}</b></div></div>
    </aside>`;
  }
  const page = (title, body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;

  function listSheet(p) {
    const d = state(p), rows = d.sheets, per = 34, cols = 3;
    const chunks = [];
    for (let i = 0; i < Math.max(rows.length, 1); i += per) chunks.push(rows.slice(i, i + per));
    const pages = [];
    for (let i = 0; i < chunks.length; i += cols) pages.push(chunks.slice(i, i + cols));
    const me = rows.find((s) => /도면\s*목록/.test(s.title));
    const no = me ? me.no : 'A-002';
    return page(`${p.name} 도면 목록`, pages.map((pg, k) => `<section class="sheet"><div class="frame"><div class="body">
      <h1>도면 목록${pages.length > 1 ? ` (${k + 1}/${pages.length})` : ''}</h1>
      <div class="cols">${pg.map((ch) => `<table><thead><tr><th>번호</th><th>도면명</th><th>축척</th><th>Rev</th></tr></thead><tbody>
        ${ch.map((s) => `<tr><td>${esc(s.no)}</td><td>${esc(s.title)}</td><td>${esc(s.scale)}</td><td class="n">${s.rev ?? '-'}</td></tr>`).join('')}</tbody></table>`).join('')}</div>
      <p class="note">총 ${rows.length}장 · Rev는 발행 차수(최초 0) · ${esc(AP.today())} 기준</p>
    </div>${titleBlock(p, d, no, '도면 목록', 'NONE')}</div></section>`).join(''));
  }

  function overviewSheet(p, r) {
    const d = state(p), m = d.meta, s = p.site, dn = r.density || {}, sc = r.scale || {}, z = r.zone;
    const sa = r.siteArea;
    const ba = AP.num(m.ba) ?? AP.num(p.plan.buildingArea);
    const pct = (a) => (a != null && sa ? `${fmt(a / sa * 100)} %` : '-');
    const flags = (s.flags || []).map((f) => (AP.FLAGS || []).find((x) => x.id === f)).filter(Boolean).map((x) => x.name);
    const uses = (r.planUses || []).map((u) => `${u.name}${u.area ? ` ${fmt(u.area)}㎡` : ''}`).join(', ');
    const row = (k, plan, allow, sub) => `<tr><th>${k}</th><td>${plan}</td><td class="sub">${allow || ''}</td>${sub != null ? `<td class="sub">${sub}</td>` : '<td></td>'}</tr>`;
    const me = d.sheets.find((x) => /건축\s*개요/.test(x.title));
    return page(`${p.name} 건축개요`, `<section class="sheet"><div class="frame"><div class="body">
      <h1>건축 개요</h1>
      <table class="ov"><thead><tr><th>구분</th><th>계획</th><th>법정 · 허용</th><th>비고</th></tr></thead><tbody>
        ${row('공사명', esc(p.name), '', '')}
        ${row('대지위치', esc([s.address, s.jibun && s.jibun !== s.address ? `(${s.jibun})` : ''].filter(Boolean).join(' ')), '', '')}
        ${row('지역 · 지구', esc([z ? z.name : '', ...flags].filter(Boolean).join(', ') || '-'), '', '')}
        ${row('대지면적', sa ? `${fmt(sa)} ㎡` : '-', '', '')}
        ${row('건축면적', ba != null ? `${fmt(ba)} ㎡` : '-', dn.maxBuildingArea ? `${fmt(dn.maxBuildingArea)} ㎡ 이하` : '', '')}
        ${row('건폐율', pct(ba), dn.bcr != null ? `${fmt(dn.bcr)} % 이하` : '', esc(dn.basis || ''))}
        ${row('연면적', sc.gfaTotal ? `${fmt(sc.gfaTotal)} ㎡` : '-', '', sc.gfaTotalEstimated ? '추정값' : '')}
        ${row('용적률 산정용 연면적', sc.gfaAbove ? `${fmt(sc.gfaAbove)} ㎡` : '-', dn.maxGfaAbove ? `${fmt(dn.maxGfaAbove)} ㎡ 이하` : '', sc.gfaAboveEstimated ? '추정값' : '')}
        ${row('용적률', pct(sc.gfaAbove), dn.far != null ? `${fmt(dn.far)} % 이하` : '', '')}
        ${row('규모', `지하 ${fmt(sc.floorsBelow || 0, 0)}층, 지상 ${fmt(sc.floorsAbove, 0)}층`, '', '')}
        ${row('높이', sc.height ? `${fmt(sc.height)} m` : '-', r.height && r.height.limit ? `${fmt(r.height.limit)} m 이하` : '', '')}
        ${row('구조', esc(m.structure || '-'), '', '')}
        ${row('주용도', esc(m.mainUse || uses || '-'), '', '')}
        ${row('주차대수', r.parking && r.parking.total ? `${fmt(r.parking.total, 0)} 대 이상` : '-', '', '법정 대수(02 법규 검토)')}
        ${row('조경면적', r.landscape && r.landscape.area ? `${fmt(r.landscape.area)} ㎡ 이상` : '-', r.landscape && r.landscape.ratio ? `대지면적의 ${r.landscape.ratio} %` : '', esc(r.landscape ? r.landscape.basis || '' : ''))}
      </tbody></table>
      <p class="note">값은 ARCH·REVIEW 02 법규 검토 기준(법규 기준일 ${esc(AP.Law.baseDate(p))})입니다. 제출 전 최종 도면 수치로 확인하세요.</p>
    </div>${titleBlock(p, d, me ? me.no : 'A-003', '건축 개요', 'NONE')}</div></section>`);
  }

  function transmittal(p, rec) {
    const d = state(p), m = d.meta;
    return page(`${p.name} 도면 송부서`, `<style>@page { size: A4 portrait; }</style><section class="sheet a4">
      <h1>도면 송부서</h1>
      <table class="ov"><tbody>
        <tr><th>공사명</th><td>${esc(p.name)}</td><th>발행일</th><td>${esc(rec.date)}</td></tr>
        <tr><th>수신</th><td>${esc(rec.to || '-')}</td><th>발신</th><td>${esc(m.office || '-')}</td></tr>
        <tr><th>목적</th><td>${esc(rec.purpose)}</td><th>도면 수</th><td>${rec.sheets.length}장</td></tr>
      </tbody></table>
      <table style="margin-top:6mm"><thead><tr><th style="width:12mm">No</th><th style="width:26mm">도면번호</th><th>도면명</th><th style="width:16mm">Rev</th><th style="width:16mm">크기</th></tr></thead><tbody>
        ${rec.sheets.map((s, i) => `<tr><td class="n">${i + 1}</td><td>${esc(s.no)}</td><td>${esc(s.title)}</td><td class="n">${s.rev}</td><td>${esc(s.size || '')}</td></tr>`).join('')}
      </tbody></table>
      ${rec.note ? `<p class="note">비고: ${esc(rec.note)}</p>` : ''}
      <div class="sign"><div>발신 ${esc(m.architect || '')} (인)</div><div>수신 확인 (인)</div></div>
    </section>`);
  }

  /* 다른 탭의 A3 보드(대지 분석 등) — 표제란이 붙은 한 장 */
  function board(p, title, no, body, css = '') {
    const d = state(p);
    return page(`${p.name} ${title}`, `<style>${css}</style><section class="sheet"><div class="frame"><div class="body">
      <h1>${esc(title)}</h1>${body}</div>${titleBlock(p, d, no, title, 'NONE')}</div></section>`);
  }

  return { board, DISC, STAGES, STATUS, PURPOSE, SIZE, state, standard, addStandard, sort, issue, unissue, lastIssue, toCSV, listSheet, overviewSheet, transmittal };
})();
