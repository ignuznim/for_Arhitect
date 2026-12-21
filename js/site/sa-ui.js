/* 대지 분석 스튜디오 — 화면(대시보드)·편집·자연어 명령·내보내기
 *  상단: 프로젝트·주소·면적·범위·자료 상태 / 좌측: 분석 항목·다이어그램 유형·색 / 가운데: 미리보기(확대·이동·층 켜고 끄기)
 *  우측: 분석 정보·범례·출처·설명·생성 옵션·글자 편집 / 하단: 다이어그램 목록·전체 패널·내보내기
 *  설정(p.sa)은 프로젝트에, 받은 원자료는 IndexedDB에 둔다.
 */
window.AP = window.AP || {};

AP.SiteStudio = (() => {
  const A = () => AP.SAAnalyses, R = () => AP.SARender, Dd = () => AP.SAData;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const S = { el: null, ctx: null, app: null, pid: null, data: null, status: {}, last: null, texts: [], timer: null, busy: false, msg: '' };

  const TYPES = [
    { id: 'auto', ko: '자동 선택', short: '자동' }, { id: 'plan', ko: '평면(정사각)', short: '평면' }, { id: 'circle', ko: '원형', short: '원형' },
    { id: 'grid', ko: 'B 원형 그리드', short: '원형 그리드', note: '같은 중심·축척의 원형 지도를 2×3 또는 3×3으로 모읍니다.' },
    { id: 'iso', ko: 'A 분해 등각', short: '분해 등각', note: '실제 지형·건물 위에 분석 판을 띄워 쌓습니다. 맨 아래 현황은 항상 들어갑니다.' },
    { id: 'terrain', ko: 'C 지형 분석', short: '지형', note: '등고선 덩어리, 실제 단면, 분해 소판 6장, 경사 분포.' },
    { id: 'compare', ko: '비교(2개)', short: '비교', note: '선택한 분석과 다른 분석 하나를 나란히 놓습니다.' },
    { id: 'mass', ko: '매스 스터디', short: '매스', note: '대지와 주변 지형·건물 위에 계획 매스를 세우고, 켜면 동지 그늘 시간을 함께 봅니다.' },
    { id: '3d', ko: '3D 모형', short: '3D', note: '지형·주변 건물 3D 모형. 왼쪽에서 고른 분석 지도를 지형 위에 입히고, 매스·그림자를 켜고 끕니다. 끌어서 돌리고, 휠로 확대합니다.' },
    { id: 'panel', ko: '전체 패널(A판)', short: '패널', note: '제목·핵심 결과·자료 + 분해 등각 + 원형 그리드를 한 장에 배치합니다.' },
  ];
  const PRESETS = {
    pastel: { ko: '파스텔(기본)', theme: {} },
    mono: { ko: '흑백 선화', theme: { cat: { com: '#7b7b7b', plan: '#6a6a6a', arch: '#8f8f8f', trans: '#5d5d5d', land: '#9a9a9a', hydro: '#7a7a7a', topo: '#555555', sun: '#9b9b9b', walk: '#8a8a8a', wind: '#6f6f6f', view: '#666666', noise: '#7d7d7d' }, site: '#1f1f1f' } },
    warm: { ko: '웜 그레이', theme: { cat: { com: '#b48a7c', plan: '#8f8798', arch: '#a89a86', trans: '#b9805e', land: '#9aa384', hydro: '#8fa3ad', topo: '#76716a', sun: '#caa25a', walk: '#b6919c', wind: '#958f86', view: '#8b8a85', noise: '#a5806f' }, ground: '#f4f1ec' } },
  };
  const CAT_KO = { com: '상권', plan: '도시계획', arch: '건축', trans: '교통', land: '녹지', hydro: '수계', topo: '지형', sun: '태양', walk: '보행', wind: '바람', view: '조망', noise: '소음', site: '대지 경계' };

  function settings(p) {
    p.sa = p.sa || {};
    const s = p.sa;
    s.E = s.E || 600; s.type = s.type || 'auto'; s.sel = s.sel || 'location';
    s.gridIds = s.gridIds || ['location', 'roads', 'sun', 'figure', 'walking', 'use'];
    s.isoIds = s.isoIds || ['strategy', 'transport', 'landscape', 'hydrology'];
    s.gridCols = s.gridCols || 3; s.cmp = s.cmp || 'context';
    s.theme = s.theme || {}; s.text = s.text || {}; s.hide = s.hide || {};
    s.eye = s.eye || 12; if (s.setback == null) s.setback = 2;
    s.paper = s.paper || 'A3'; s.orient = s.orient || 'landscape'; s.dpi = s.dpi || 200;
    s.zoom = s.zoom || 0;
    s.ov = Object.assign({ mass: false, shade: false, env: false }, s.ov);
    if (s.drape == null) s.drape = true;
    return s;
  }
  const curSi = () => { try { return (S.app && S.app.current && S.app.current().si) || null; } catch (e) { return null; } };
  const opts = (s) => ({ si: curSi(), E: +s.E, ci: s.ci ? +s.ci : null, eye: +s.eye, setback: +s.setback, theme: s.theme, text: s.text, hide: s.hide, isoIds: s.isoIds, gridIds: s.gridIds, title: s.title });
  /* 매스·그늘 겹치기 옵션(프로젝트 p가 있어야 계산) */
  function full(p, s) {
    const o = opts(s), ctx = S.data, M = AP.SAMass;
    if (!ctx || !M) return o;
    const t = viewOf(s).type, any = s.ov.mass || s.ov.shade || s.ov.env;
    if (!any && t !== 'mass') return o;
    o.ovf = { ...s.ov };
    o.massObj = M.mass(ctx, p);
    o.shadeObj = s.ov.shade ? M.shade(ctx, p) : null;
    o.ov = M.layers(ctx, p, s.ov);
    if (t === 'mass') o.ov = M.layers(ctx, p, { ...s.ov, mass: true });
    return o;
  }
  function viewOf(s) {
    const an = A().byId(s.sel) || A().LIST[0];
    let t = s.type;
    if (t === 'auto') t = an.prefer === 'circle' ? 'circle' : an.prefer === 'terrain' ? 'terrain' : 'plan';
    if (t === 'grid') return { type: 'grid', ids: s.gridIds, cols: +s.gridCols };
    if (t === 'iso') return { type: 'iso', ids: s.isoIds };
    if (t === 'compare') return { type: 'compare', ids: [an.id, s.cmp] };
    return { type: t, ids: [an.id] };
  }

  /* ── 그리기 ──
   *  왼쪽: 분석 항목 / 가운데: 유형·확대·층 + 미리보기 + 내보내기 줄 / 오른쪽: 분석 정보 + 접는 설정(옵션·스타일·말로 고치기·글자)
   *  자료 상태와 [자료 받기]는 페이지 머리(sa-page.js)에 있다. */
  const det = (s, id, title, body, open) => `<details class="sa-grp" data-grp="${id}" ${(s.open || {})[id] ?? open ? 'open' : ''}><summary>${title}</summary><div class="sa-grp-b">${body}</div></details>`;
  function html(p) {
    const s = settings(p), ctx = S.data, L = A().LIST;
    const res = ctx ? A().run(ctx, s.sel, opts(s)) : null;
    const an = A().byId(s.sel);
    const view = viewOf(s);
    const single = ['plan', 'circle'].includes(view.type);
    const multi = { grid: 'gridIds', iso: 'isoIds' }[s.type];
    const optHtml = `
        <label class="sa-f">분석 범위 <select data-saf="E">${[[300, '600m'], [450, '900m'], [600, '1.2km'], [800, '1.6km'], [1000, '2km'], [1300, '2.6km']].map(([v, t]) => `<option value="${v}" ${+s.E === v ? 'selected' : ''}>${t} 사방</option>`).join('')}</select></label>
        <label class="sa-f">등고선 간격 <select data-saf="ci"><option value="">자동</option>${[1, 2, 5, 10, 20].map((v) => `<option value="${v}" ${+s.ci === v ? 'selected' : ''}>${v}m</option>`).join('')}</select></label>
        <label class="sa-f">조망 눈높이 <select data-saf="eye">${[1.6, 6, 12, 21, 30, 45].map((v) => `<option value="${v}" ${+s.eye === v ? 'selected' : ''}>${v}m</option>`).join('')}</select></label>
        <label class="sa-f">배치 이격(가정) <select data-saf="setback">${[0, 1, 2, 3, 5].map((v) => `<option value="${v}" ${+s.setback === v ? 'selected' : ''}>${v}m</option>`).join('')}</select></label>
        ${s.type === 'compare' ? `<label class="sa-f">비교 대상 <select data-saf="cmp">${L.filter((x) => x.id !== s.sel).map((x) => `<option value="${x.id}" ${s.cmp === x.id ? 'selected' : ''}>${x.no}. ${esc(x.ko)}</option>`).join('')}</select></label>` : ''}
        ${s.type === 'grid' ? `<label class="sa-f">원형 배열 <select data-saf="gridCols">${[[3, '3열'], [2, '2열']].map(([v, t]) => `<option value="${v}" ${+s.gridCols === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}`;
    const styleHtml = `
        <div class="sa-presets">${Object.entries(PRESETS).map(([k, v]) => `<button data-sa="preset" data-id="${k}" class="${(s.preset || 'pastel') === k ? 'on' : ''}">${v.ko}</button>`).join('')}</div>
        <div class="sa-colors">${Object.entries(CAT_KO).map(([k, ko]) => `<label title="${ko}"><input type="color" data-sacol="${k}" value="${(k === 'site' ? s.theme.site : (s.theme.cat || {})[k]) || (k === 'site' ? R().DEF.site : R().DEF.cat[k])}"><span>${ko}</span></label>`).join('')}</div>
        <label class="sa-f">선 두께 <input type="range" min="0.5" max="2" step="0.05" data-saft="lineScale" value="${s.theme.lineScale || 1}"></label>
        <label class="sa-f">글자 크기 <input type="range" min="0.7" max="1.6" step="0.05" data-saft="fontScale" value="${s.theme.fontScale || 1}"></label>
        <label class="sa-f">이 분석 강조 <input type="range" min="0.4" max="1.8" step="0.1" data-saemph="${an ? an.color : ''}" value="${(s.theme.emph || {})[an ? an.color : ''] || 1}"></label>
        <label class="chk"><input type="checkbox" data-saft="labels" ${s.theme.labels === false ? '' : 'checked'}> 지도 라벨 표시</label>`;
    return `<div class="sa-app">
    ${S.msg ? `<div class="sa-msg">${esc(S.msg)}<button class="sa-x" data-sa="msgx" title="닫기">×</button></div>` : ''}
    <div class="sa-body">
      <aside class="sa-left">
        ${Object.entries(A().CATS).map(([c, ko]) => `<div class="sa-cat"><div class="sa-cat-h">${c} · ${ko}</div>${L.filter((x) => x.cat === c).map((x) => {
          const r = ctx ? A().run(ctx, x.id, opts(s)) : null, on = multi ? s[multi].includes(x.id) : s.sel === x.id;
          return `<button class="sa-item ${on ? 'on' : ''}" data-sa="${multi ? 'pick' : 'sel'}" data-id="${x.id}"><i>${String(x.no).padStart(2, '0')}</i>${esc(x.ko)}${multi && on ? `<b class="sa-ord">${s[multi].indexOf(x.id) + 1}</b>` : ''}<em class="st-${r ? r.status : 'idle'} b-${r ? r.basis : ''}" title="${r ? stTxt(r) : ''}"></em></button>`;
        }).join('')}</div>`).join('')}
        <p class="sa-legend"><em class="st-ok"></em>자료 <em class="st-ok b-model"></em>추정 <em class="st-partial"></em>일부 부족 <em class="st-none"></em>부족</p>
      </aside>
      <section class="sa-center">
        <div class="sa-tool">
          <div class="sa-seg">${TYPES.map((t) => `<button class="${s.type === t.id ? 'on' : ''}" data-sa="type" data-id="${t.id}">${t.short}</button>`).join('')}</div>
          <span class="grow"></span>
          <div class="sa-ov" title="모든 유형 위에 겹쳐 봅니다"><span>겹쳐 보기</span>${[['mass', '매스'], ['env', '허용 높이'], ['shade', '동지 그림자']].filter(([k]) => !(view.type === '3d' && k === 'env')).map(([k, ko]) => `<button class="${s.ov[k] ? 'on' : ''}" data-sa="ov" data-k="${k}">${ko}</button>`).join('')}${view.type === '3d' ? `<button class="${s.drape ? 'on' : ''}" data-sa="drape" title="왼쪽에서 고른 분석 지도를 지형에 입힘">분석 입히기</button>` : ''}</div>
          <button data-sa="zoom" data-v="-1" title="축소">−</button><span class="sa-zoom">맞춤</span><button data-sa="zoom" data-v="1" title="확대">+</button><button data-sa="zoom" data-v="0" title="화면에 맞춤">⤢</button>
        </div>
        ${single && res && res.layers.length > 1 ? `<div class="sa-tool sa-tool2">${res.layers.map((l) => `<label class="sa-lay"><input type="checkbox" data-salay="${l.id}" ${s.hide[an.id] && s.hide[an.id][l.id] ? '' : 'checked'}> ${esc(l.ko)}</label>`).join('')}</div>` : ''}
        ${multi ? `<div class="sa-tool sa-tool2"><span class="muted">왼쪽 목록에서 ${s.type === 'grid' ? '원형 그리드에 넣을 항목(최대 9)' : '분해 등각에 쌓을 층(위→아래, 최대 7)'}을 눌러 넣고 뺍니다.</span>${s[multi].map((id, i) => `<span class="sa-tag">${i + 1}. ${esc(A().byId(id).ko)}<button class="sa-mini" data-sa="mv" data-list="${multi}" data-id="${id}" data-d="-1" title="앞으로">‹</button><button class="sa-mini" data-sa="mv" data-list="${multi}" data-id="${id}" data-d="1" title="뒤로">›</button></span>`).join('')}</div>` : ''}
        ${view.type === '3d' ? `<div class="sa-stage sa-stage3d"><div class="m3 sa-m3 ${s.m3panel ? 'open' : ''}" id="sa3d"></div></div>
        <div class="sa-tool sa-exp"><span class="muted">3D 모형 — 지형에 입힌 그림: ${s.drape ? esc(an.ko) : '없음'} · 매스·그림자는 위의 ‘겹쳐 보기’로 켜고 끕니다.</span><span class="grow"></span><button data-sa="m3panel" class="ghost">${s.m3panel ? '3D 설정 닫기' : '3D 설정 · 수치지형도 · 내보내기'}</button></div>` : `
        <div class="sa-stage" id="saStage"><div class="sa-canvas" id="saCanvas">${ctx ? '' : '<p class="muted">자료가 없습니다. 페이지 위의 [자료 받기]를 누르세요(01 01 대지 정보에서 주소·필지를 먼저 정하면 정확해집니다).</p>'}</div></div>
        <div class="sa-tool sa-exp">
          <span class="muted">내보내기</span>
          <select data-saf="paper">${['A1', 'A2', 'A3', 'A4'].map((v) => `<option ${s.paper === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <select data-saf="orient"><option value="landscape" ${s.orient === 'landscape' ? 'selected' : ''}>가로</option><option value="portrait" ${s.orient === 'portrait' ? 'selected' : ''}>세로</option></select>
          <select data-saf="dpi">${[150, 200, 300].map((v) => `<option value="${v}" ${+s.dpi === v ? 'selected' : ''}>${v}dpi</option>`).join('')}</select>
          <button data-sa="svg">SVG</button><button data-sa="png">PNG</button><button data-sa="pdf" title="인쇄 창에서 ‘PDF로 저장’ — 선·글자가 벡터로 저장됩니다">PDF</button>
          <span class="grow"></span>
          <button data-sa="all" class="ghost">전체 SVG 모두</button>
        </div>`}
      </section>
      <aside class="sa-right">
        ${res && single ? `<div class="sa-info"><div class="sa-info-h"><i>${String(an.no).padStart(2, '0')}</i><b>${esc(an.ko)}</b><span>${esc(an.en)}</span></div>
          <div class="sa-basis st-${res.status} b-${res.basis}">${stTxt(res)}</div>
          ${res.facts.length ? `<table class="sa-facts">${res.facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}
          ${res.missing && res.missing.length ? `<div class="sa-miss"><b>부족한 자료</b><ul>${res.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
          ${res.notes.length ? `<div class="sa-notes">${res.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
          <div class="sa-src">출처 · ${esc(srcOf(ctx, res))}</div></div>`
        : `<div class="sa-info"><div class="sa-info-h"><b>${esc(TYPES.find((t) => t.id === s.type).ko)}</b></div><p class="sa-hint">${esc(TYPES.find((t) => t.id === s.type).note || '')}</p></div>`}
        <div class="sa-nl"><input type="text" id="saNL" placeholder="말로 고치기 — 예: 교통을 주황색으로, 등고선 2m"><button data-sa="nl">적용</button></div>
        ${s.ov.mass || s.ov.shade || s.ov.env || ['mass', '3d'].includes(view.type) ? massPanel(p, s) : ''}
        ${det(s, 'opt', '생성 옵션', optHtml, true)}
        ${det(s, 'style', '색 · 선 · 글자', styleHtml, false)}
        ${det(s, 'text', '글자 · 라벨 편집', `<div class="row gap"><input type="search" id="saTextQ" placeholder="찾기" class="sa-textq"><button class="sa-mini" data-sa="textReset" title="고친 글자를 모두 원래대로">원래대로</button></div><p class="sa-hint">그림 속 글자를 누르면 여기서 바로 고칠 수 있습니다.</p><div class="sa-texts" id="saTexts"></div>`, false)}
      </aside>
    </div>
  </div>`;
  }
  /* 매스 · 그림자 설정(3D 모형과 같은 p.model.plan / p.model.shade) */
  function massPanel(p, s) {
    const M = AP.SAMass; if (!M || !S.data) return '';
    const pl = M.plan(p), sh = p.model.shade, m = M.mass(S.data, p);
    const num = (k, ko, step = 1, unit = 'm') => `<label class="sa-f">${ko} <span><input type="number" step="${step}" data-sam="${k}" value="${pl[k]}"> ${unit}</span></label>`;
    const ov = M.layers(S.data, p, { mass: true, shade: s.ov.shade });
    const body = `
      <div class="sa-seg sa-seg-s"><button class="${pl.mode === 'auto' ? 'on' : ''}" data-sa="mmode" data-v="auto">법정 최대</button><button class="${pl.mode !== 'auto' ? 'on' : ''}" data-sa="mmode" data-v="box">직접 입력</button></div>
      ${pl.mode === 'auto' ? num('setback', '대지 경계 이격', 0.5) : num('w', '가로(동서)') + num('d', '세로(남북)') + num('floors', '층수', 1, '층') + num('rot', '회전', 5, '°') + num('dx', '동쪽 이동') + num('dy', '북쪽 이동')}
      ${num('fh', '층고', 0.1)}
      <label class="chk"><input type="checkbox" data-sam="sun" ${pl.sun ? 'checked' : ''}> 정북 일조 사선 적용</label>
      ${m && m.floors.length ? `<table class="sa-facts">${ov.facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : '<p class="sa-hint">매스를 만들 수 없습니다 — 01 대지에서 용도지역·대지면적을 확인하세요.</p>'}
      ${m && m.warn.length ? `<div class="sa-miss">${m.warn.map((w) => `<p>${esc(w)}</p>`).join('')}</div>` : ''}
      <div class="sa-grp-s">동지 그림자 <select data-sas="target"><option value="plan" ${sh.target !== 'all' ? 'selected' : ''}>계획 매스만</option><option value="all" ${sh.target === 'all' ? 'selected' : ''}>매스 + 주변 건물</option></select>
        <select data-sas="range">${[['9-15', '9–15시'], ['8-16', '8–16시'], ['10-14', '10–14시']].map(([v, t]) => `<option value="${v}" ${sh.range === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      ${m && m.floors.length ? '<button data-sa="mapply" class="ghost" title="02 법규 검토의 계획 개요(층수·건축면적·연면적·높이)에 넣습니다">이 매스를 법규 검토에 반영</button>' : ''}
      <p class="sa-hint">계획 매스는 0.5m 격자 개략 계산이며, 3D 모형과 같은 설정을 함께 씁니다.</p>`;
    return det(s, 'mass', '매스 스터디 · 그림자', body, true);
  }
  const stTxt = (r) => (r.status === 'none' ? '자료 부족' : (r.basis === 'model' ? '추정 모형' : r.basis === 'derived' ? '자료 기반 산출' : '공간정보') + (r.status === 'partial' ? ' · 일부 부족' : ''));
  const srcOf = (ctx, res) => (res.src || []).map((k) => (k === 'site' ? ctx.site && ctx.site.src : ctx.prov[k] && `${ctx.prov[k].src}${ctx.prov[k].at ? ' (' + String(ctx.prov[k].at).slice(0, 10) + ')' : ''}`)).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ') || '-';

  /* 미리보기만 다시 그리기 */
  function drawStage() {
    if (S.app && S.app.onState) S.app.onState();
    const p = S.app.current(), s = settings(p), ctx = S.data;
    if (viewOf(s).type === '3d') return show3D(p, s);
    hide3D();
    const cv = S.el && S.el.querySelector('#saCanvas');
    if (!cv || !ctx) return;
    const t0 = performance.now();
    const out = R().render(ctx, viewOf(s), full(p, s));
    S.last = out.svg; S.texts = out.texts;
    cv.innerHTML = out.svg;
    fit();
    fillTexts();
    cv.dataset.ms = Math.round(performance.now() - t0);
  }
  /* ── 3D 모형(같은 자리) ── */
  function hide3D() {
    if (!S.m3) return;
    S.m3 = false;
    if (AP.Site3D) { AP.Site3D.setDrape(null); AP.Site3D.unmount(); }
  }
  async function show3D(p, s) {
    const host = S.el && S.el.querySelector('#sa3d'); if (!host) return;
    const M = AP.SAMass; if (M) M.plan(p);
    p.model.plan.on = !!s.ov.mass; p.model.shade.on = !!s.ov.shade;
    S.app.save(p);
    let M3;
    try { M3 = await AP.loadSite3D(); } catch (err) { host.innerHTML = `<p class="muted" style="padding:16px">3D 모형을 불러오지 못했습니다: ${esc(err.message)}</p>`; return; }
    if (!host.isConnected) return;
    await M3.mount(host, p, { toast: S.app.toast, embed: true });
    S.m3 = true;
    drape(p, s);
  }
  async function drape(p, s) {
    const ctx = S.data;
    if (!AP.Site3D || !S.m3) return;
    if (!s.drape || !ctx || !ctx.origin5186) return AP.Site3D.setDrape(null);
    const Ev = Math.min(+s.E, (+(p.model && p.model.radius) || 250) + 30), px = 2048;
    const svg = R().mapOnly(ctx, s.sel, opts(s), px, Ev);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image(); img.src = url; await img.decode();
      const cv = document.createElement('canvas'); cv.width = cv.height = px;
      cv.getContext('2d').drawImage(img, 0, 0, px, px);
      if (S.m3) AP.Site3D.setDrape({ canvas: cv, E: Ev, origin5186: ctx.origin5186 });
    } catch (e) { console.warn('drape', e); } finally { URL.revokeObjectURL(url); }
  }
  function fit() {
    if (!S.el) return;
    const p = S.app.current(), s = settings(p), st = S.el.querySelector('#saStage'), cv = S.el.querySelector('#saCanvas'), svg = cv && cv.querySelector('svg');
    if (!svg || !st) return;
    const vb = svg.viewBox.baseVal, availW = st.clientWidth - 24;
    const z = s.zoom || Math.min(1.4, availW / vb.width);
    svg.setAttribute('width', Math.round(vb.width * z)); svg.setAttribute('height', Math.round(vb.height * z));
    const zl = S.el.querySelector('.sa-zoom'); if (zl) zl.textContent = s.zoom ? Math.round(z * 100) + '%' : `맞춤 ${Math.round(z * 100)}%`;
  }
  function fillTexts() {
    const box = S.el.querySelector('#saTexts'); if (!box) return;
    const p = S.app.current(), s = settings(p), q = (S.el.querySelector('#saTextQ') || {}).value || '';
    const seen = new Set(), rows = [];
    for (const t of S.texts) { if (seen.has(t.tid)) continue; seen.add(t.tid); if (q && !(`${t.def} ${t.v}`.includes(q))) continue; rows.push(t); }
    box.innerHTML = rows.slice(0, 300).map((t) => `<label class="${s.text[t.tid] != null ? 'mod' : ''}${t.hidden ? ' hid' : ''}" title="${esc(t.def)}${t.hidden ? ' (공간이 없어 지도에서 생략됨)' : ''}"><input type="text" data-satext="${esc(t.tid)}" value="${esc(s.text[t.tid] != null ? s.text[t.tid] : t.def)}"></label>`).join('') + (rows.length > 300 ? `<p class="muted small">${rows.length - 300}개 더 — 찾기로 좁히세요</p>` : '');
  }

  function render() {
    if (!S.el) return;
    const p = S.app.current();
    const keep = S.el.querySelector('#saStage'), sx = keep ? keep.scrollLeft : 0, sy = keep ? keep.scrollTop : 0;
    const y = window.scrollY;
    if (S.m3 && AP.Site3D) AP.Site3D.unmount();
    S.m3 = false;
    S.el.innerHTML = html(p);
    drawStage();
    const st = S.el.querySelector('#saStage'); if (st) { st.scrollLeft = sx; st.scrollTop = sy; }
    window.scrollTo(0, y);
  }
  const later = (fn, ms = 250) => { clearTimeout(S.timer); S.timer = setTimeout(fn, ms); };

  /* ── 자료 ── */
  async function collect(p, only) {
    S.busy = true; S.msg = '자료를 받는 중…'; render();
    try {
      await Dd().collect(p, (id, st, info) => { S.status[id] = { s: st, info }; const el = S.el && S.el.querySelector('.sa-top-r'); if (el) render(); }, only);
      Dd().invalidate(p);
      S.data = await Dd().ctxOf(p);
      const errs = Object.entries(S.status).filter(([, v]) => v.s === 'err').map(([k, v]) => `${{ osm: '도로·녹지·시설', vw: '건물', dem: '표고', clim: '바람' }[k]}: ${v.info}`);
      S.msg = errs.length ? '일부 자료를 받지 못했습니다 — ' + errs.join(' / ') + ' (해당 분석은 ‘자료 부족’으로 표시)' : '';
    } catch (e) { S.msg = e.message; }
    S.busy = false; render();
  }

  /* ── 자연어 명령 ── */
  const COLORS = [[/주황|오렌지/, '#d9824b'], [/테라코타/, '#c0674a'], [/빨강|빨간|붉은|레드|적색/, '#c8463a'], [/하늘/, '#8fb8d6'], [/남색|네이비/, '#3f5a85'], [/청록|민트/, '#5ea3a0'], [/파랑|파란|푸른|블루|청색/, '#5f8fb8'], [/연두/, '#a9c48c'], [/초록|녹색|그린/, '#7fa36e'], [/노랑|노란|옐로/, '#e0b13e'], [/금색|골드/, '#c99a2e'], [/보라|라벤더|퍼플/, '#a58cc0'], [/분홍|핑크/, '#d68ea8'], [/회색|그레이/, '#8a8d91'], [/검정|검은|블랙/, '#2b2b2b'], [/베이지/, '#c9b59a'], [/갈색|브라운/, '#8f6f52']];
  const CATW = [[/상권|상가|상점/, 'com'], [/도시계획|개발계획|용도지역/, 'plan'], [/교통|도로|동선|대중교통/, 'trans'], [/수계|물|하천|배수|침수/, 'hydro'], [/녹지|조경|식생|공원|생태/, 'land'], [/지형|경사|등고선|표고/, 'topo'], [/태양|일조|해 |그림자/, 'sun'], [/보행|도보|걷/, 'walk'], [/바람|풍/, 'wind'], [/조망|가시|시야/, 'view'], [/소음/, 'noise'], [/대지 ?경계|대상지|대지를|대지의/, 'site'], [/용도/, 'use'], [/건축|건물/, 'arch']];
  function nl(p, cmd) {
    const s = settings(p), th = s.theme, done = [];
    th.cat = th.cat || {}; th.emph = th.emph || {};
    const cat = (CATW.find(([re]) => re.test(cmd)) || [])[1];
    const col = (COLORS.find(([re]) => re.test(cmd)) || [])[1];
    if (/공모전|패널 ?스타일|보드/.test(cmd)) { s.type = 'panel'; s.preset = 'pastel'; th.labels = true; th.lineScale = 1; th.fontScale = 1; s.paper = 'A1'; s.orient = 'landscape'; done.push('전체 패널(A1 가로)·공모전 보드 구성으로 정리'); }
    if (/흑백|모노/.test(cmd)) { Object.assign(th, JSON.parse(JSON.stringify(PRESETS.mono.theme))); s.preset = 'mono'; done.push('흑백 선화 테마'); }
    if (/초기화|기본 ?색|원래/.test(cmd) && !/글자/.test(cmd)) { s.theme = {}; s.preset = 'pastel'; done.push('색·선·글자 설정 초기화'); }
    if (col && cat) {
      if (cat === 'site') th.site = col; else if (cat === 'use') { /* 용도는 여러 색 — 기준색만 */ th.cat.use = col; } else th.cat[cat] = col;
      done.push(`${CAT_KO[cat] || '건물 용도'} 색 → ${col}`);
    } else if (col && !cat) done.push('어느 분석의 색인지 알 수 없어 색은 바꾸지 않았습니다(예: “교통을 주황색으로”).');
    if (/강조|진하게|두드러|부각/.test(cmd)) { if (cat) { th.emph[cat] = Math.min(2, (th.emph[cat] || 1) + 0.5); done.push(`${CAT_KO[cat]} 강조(선·면 진하게)`); } else { th.lineScale = Math.min(2, (th.lineScale || 1) * 1.2); done.push('전체 선 굵게'); } }
    if (/약하게|연하게|흐리게|덜/.test(cmd) && cat) { th.emph[cat] = Math.max(0.4, (th.emph[cat] || 1) - 0.3); done.push(`${CAT_KO[cat]} 약하게`); }
    if (/등고선/.test(cmd)) {
      const m = cmd.match(/(\d+(?:\.\d+)?)\s*m/);
      const cur = s.ci || (S.data ? A().autoCI(A().terrain(S.data, +s.E) ? A().terrain(S.data, +s.E).g : { hi: 50, lo: 0 }) : 5);
      if (m) { s.ci = +m[1]; done.push(`등고선 간격 ${s.ci}m`); } else if (/촘촘|좁|세밀|자세/.test(cmd)) { s.ci = [20, 10, 5, 2, 1].find((v) => v < cur) || 1; done.push(`등고선 간격 ${s.ci}m`); } else if (/넓|성기|굵직/.test(cmd)) { s.ci = [1, 2, 5, 10, 20].find((v) => v > cur) || 20; done.push(`등고선 간격 ${s.ci}m`); }
    }
    if (/굵게|두껍게/.test(cmd) && !/강조/.test(cmd)) { th.lineScale = Math.min(2, (th.lineScale || 1) * 1.2); done.push('선 굵게'); }
    if (/얇게|가늘게/.test(cmd)) { th.lineScale = Math.max(0.5, (th.lineScale || 1) * 0.8); done.push('선 가늘게'); }
    if (/글자|텍스트|폰트/.test(cmd)) { if (/크게/.test(cmd)) { th.fontScale = Math.min(1.6, (th.fontScale || 1) * 1.15); done.push('글자 크게'); } if (/작게/.test(cmd)) { th.fontScale = Math.max(0.7, (th.fontScale || 1) / 1.15); done.push('글자 작게'); } }
    if (/라벨|이름/.test(cmd)) { if (/숨|끄|없애|빼/.test(cmd)) { th.labels = false; done.push('지도 라벨 숨김'); } else if (/보이|켜|표시/.test(cmd)) { th.labels = true; done.push('지도 라벨 표시'); } }
    if (/범위|반경/.test(cmd)) { const m = cmd.match(/(\d+(?:\.\d+)?)\s*(km|m)/); const opts2 = [300, 450, 600, 800, 1000, 1300]; if (m) { const half = (+m[1] * (m[2] === 'km' ? 1000 : 1)) / (/반경/.test(cmd) ? 1 : 2); s.E = opts2.reduce((a, b) => (Math.abs(b - half) < Math.abs(a - half) ? b : a)); done.push(`분석 범위 사방 ${2 * s.E}m`); } else if (/넓/.test(cmd)) { s.E = opts2.find((v) => v > s.E) || 1300; done.push(`분석 범위 넓게(${2 * s.E}m)`); } else if (/좁/.test(cmd)) { s.E = [...opts2].reverse().find((v) => v < s.E) || 300; done.push(`분석 범위 좁게(${2 * s.E}m)`); } }
    for (const t of TYPES) if (cmd.includes(t.ko.replace(/^[ABC] /, '')) && t.id !== 'auto') { s.type = t.id; done.push(`유형: ${t.ko}`); break; }
    if (/원형/.test(cmd) && /그리드|6|여섯|모아/.test(cmd)) { s.type = 'grid'; done.push('유형: 원형 그리드'); }
    if (/분해|엑스플|레이어/.test(cmd)) { s.type = 'iso'; done.push('유형: 분해 등각'); }
    if (/매스|볼륨/.test(cmd)) { const off = /끄|숨|없애|빼/.test(cmd); s.ov.mass = !off; done.push(`매스 ${off ? '끔' : '켬'}`); if (/근접|크게|스터디/.test(cmd) && !off) { s.type = 'mass'; done.push('유형: 매스 스터디'); } }
    if (/그림자|그늘|일영/.test(cmd)) { const off = /끄|숨|없애|빼/.test(cmd); s.ov.shade = !off; done.push(`동지 그림자 ${off ? '끔' : '켬'}`); }
    if (/허용 ?높이|사선/.test(cmd)) { const off = /끄|숨|없애|빼/.test(cmd); s.ov.env = !off; done.push(`허용 높이 ${off ? '끔' : '켬'}`); }
    if (/3d|3D|입체|모형/.test(cmd) && !/끄/.test(cmd)) { s.type = '3d'; done.push('유형: 3D 모형'); }
    const hit = A().LIST.find((x) => cmd.includes(x.ko.replace(/ · /g, '')) || cmd.includes(x.ko));
    if (hit && /보여|열어|선택/.test(cmd)) { s.sel = hit.id; done.push(`분석: ${hit.ko}`); }
    return done.length ? done : ['알아들은 명령이 없습니다. 예: “교통 분석을 주황색 계열로”, “수계를 더 강조”, “등고선 2m 간격”, “라벨 숨겨줘”, “범위 1.6km”'];
  }

  /* ── 내보내기 ── */
  const PAPER = { A1: [841, 594], A2: [594, 420], A3: [420, 297], A4: [297, 210] };
  const fname = (p, s, ext) => `${(p.name || 'site').slice(0, 30)}_대지분석_${viewOf(s).type}${['plan', 'circle'].includes(viewOf(s).type) ? '_' + s.sel : ''}.${ext}`;
  async function exportPNG(p, s) {
    const [w, h] = PAPER[s.paper]; const mm = s.orient === 'landscape' ? Math.max(w, h) : Math.min(w, h);
    const px = Math.min(12000, Math.round(mm / 25.4 * s.dpi));
    const blob = await AP.Fig.png(S.last, px);
    AP.Fig.save(fname(p, s, 'png'), blob);
  }
  function exportPDF(p, s) {
    const [w, h] = PAPER[s.paper], land = s.orient === 'landscape';
    const pw = land ? Math.max(w, h) : Math.min(w, h), ph = land ? Math.min(w, h) : Math.max(w, h);
    const svg = S.last.replace(/<svg ([^>]*?)width="[^"]*" height="[^"]*"/, '<svg $1');
    const win = window.open('', '_blank');
    if (!win) { S.app.toast('팝업이 막혀 인쇄 창을 열지 못했습니다. 이 사이트의 팝업을 허용하세요.'); return; }
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(fname(p, s, 'pdf'))}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>@page{size:${pw}mm ${ph}mm;margin:0}html,body{margin:0;padding:0}.pg{width:${pw}mm;height:${ph}mm;display:flex;align-items:center;justify-content:center;overflow:hidden}.pg svg{width:${pw - 16}mm;height:${ph - 16}mm}</style></head>
<body><div class="pg">${svg.replace(/<svg /, '<svg preserveAspectRatio="xMidYMid meet" ')}</div><script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script></body></html>`);
    win.document.close();
  }
  async function exportAll(p, s) {
    for (const an of A().LIST) {
      const v = { type: an.prefer === 'circle' ? 'circle' : an.prefer === 'terrain' ? 'terrain' : 'plan', ids: [an.id] };
      const out = R().render(S.data, v, opts(s));
      AP.Fig.save(`${(p.name || 'site').slice(0, 30)}_${String(an.no).padStart(2, '0')}_${an.en.replace(/[^A-Z&]+/g, '-')}.svg`, out.svg, 'image/svg+xml');
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  /* ── 이벤트 ── */
  async function onClick(e) {
    const t = e.target;
    const tx = t.closest && t.closest('text[data-tid]');
    if (tx && S.el.querySelector('#saCanvas').contains(tx)) {
      const g = S.el.querySelector('[data-grp="text"]'); if (g && !g.open) { g.open = true; fillTexts(); }
      const inp = S.el.querySelector(`[data-satext="${CSS.escape(tx.dataset.tid)}"]`);
      if (inp) { inp.scrollIntoView({ block: 'center' }); inp.focus(); inp.select(); }
      return;
    }
    const b = t.closest('[data-sa]'); if (!b) return;
    e.preventDefault();
    const p = S.app.current(), s = settings(p), act = b.dataset.sa;
    const save = () => S.app.save(p);
    if (act === 'collect') return collect(p);
    if (act === 'msgx') { S.msg = ''; return render(); }
    if (act === 'type') { s.type = b.dataset.id; save(); return render(); }
    if (act === 'sel') { s.sel = b.dataset.id; if (['panel', 'terrain'].includes(s.type)) s.type = 'auto'; save(); return render(); }
    if (act === 'pick') { const k = s.type === 'grid' ? 'gridIds' : 'isoIds', id = b.dataset.id, max = k === 'gridIds' ? 9 : 7; s[k] = s[k].includes(id) ? s[k].filter((x) => x !== id) : [...s[k], id].slice(0, max); s.sel = id; save(); return render(); }
    if (act === 'preset') { s.preset = b.dataset.id; const keep = { lineScale: s.theme.lineScale, fontScale: s.theme.fontScale, labels: s.theme.labels }; s.theme = { ...JSON.parse(JSON.stringify(PRESETS[s.preset].theme)), ...keep }; save(); return render(); }
    if (act === 'zoom') { const v = +b.dataset.v; const svg = S.el.querySelector('#saCanvas svg'); const cur = s.zoom || (svg ? +svg.getAttribute('width') / svg.viewBox.baseVal.width : 1); s.zoom = v === 0 ? 0 : Math.max(0.2, Math.min(4, cur * (v > 0 ? 1.25 : 0.8))); save(); return fit(); }
    if (act === 'regen') { S.data = await Dd().ctxOf(p); Dd().invalidate(p); S.data = await Dd().ctxOf(p); return render(); }
    if (act === 'nl' || act === 'nlex') { const inp = S.el.querySelector('#saNL'); const cmd = act === 'nlex' ? b.dataset.t : inp.value; if (!cmd.trim()) return; const msg = nl(p, cmd); save(); S.msg = '명령: ' + msg.join(' · '); return render(); }
    if (act === 'ov') { s.ov[b.dataset.k] = !s.ov[b.dataset.k]; save(); return render(); }
    if (act === 'drape') { s.drape = !s.drape; save(); return render(); }
    if (act === 'm3panel') { s.m3panel = !s.m3panel; save(); const h = S.el.querySelector('#sa3d'); if (h) h.classList.toggle('open', s.m3panel); b.textContent = s.m3panel ? '3D 설정 닫기' : '3D 설정 · 수치지형도 · 내보내기'; return; }
    if (act === 'mmode') { AP.SAMass.plan(p).mode = b.dataset.v; save(); return render(); }
    if (act === 'mapply') { const m = AP.SAMass.mass(S.data, p); if (!m) return; AP.SAMass.apply(p, m); save(); return S.app.toast(`법규 검토에 반영: 지상 ${m.floors.length}층 · 건축면적 ${Math.round(m.ba)}㎡ · 연면적 ${Math.round(m.gfa)}㎡`); }
    if (act === 'textReset') { s.text = {}; save(); return drawStage(); }
    if (act === 'mv') { const L = s[b.dataset.list], i = L.indexOf(b.dataset.id), j = i + +b.dataset.d; if (j >= 0 && j < L.length) { [L[i], L[j]] = [L[j], L[i]]; save(); render(); } return; }
    if (act === 'panel') { s.type = 'panel'; save(); return render(); }
    if (act === 'svg') return AP.Fig.save(fname(p, s, 'svg'), S.last, 'image/svg+xml');
    if (act === 'png') return exportPNG(p, s);
    if (act === 'pdf') return exportPDF(p, s);
    if (act === 'all') return exportAll(p, s);
  }
  function onChange(e) {
    const t = e.target, p = S.app.current(), s = settings(p), save = () => S.app.save(p);
    if (t.dataset.saf) { const k = t.dataset.saf; s[k] = t.type === 'number' ? +t.value : t.value; if (k === 'E' || k === 'eye' || k === 'setback') { s[k] = +t.value; } if (k === 'ci') s.ci = t.value ? +t.value : null; save(); return render(); }
    if (t.dataset.saft) { s.theme[t.dataset.saft] = t.type === 'checkbox' ? t.checked : +t.value; save(); return later(drawStage, 60); }
    if (t.dataset.saemph != null) { if (!t.dataset.saemph) return; s.theme.emph = s.theme.emph || {}; s.theme.emph[t.dataset.saemph] = +t.value; save(); return later(drawStage, 60); }
    if (t.dataset.sacol) { const k = t.dataset.sacol; if (k === 'site') s.theme.site = t.value; else { s.theme.cat = s.theme.cat || {}; s.theme.cat[k] = t.value; } save(); return later(drawStage, 60); }
    if (t.dataset.sam) { const pl = AP.SAMass.plan(p), k = t.dataset.sam; pl[k] = t.type === 'checkbox' ? t.checked : +t.value; save(); return later(render, 200); }
    if (t.dataset.sas) { AP.SAMass.plan(p); p.model.shade[t.dataset.sas] = t.value; save(); return render(); }
    if (t.dataset.salay) { const an = s.sel; s.hide[an] = s.hide[an] || {}; s.hide[an][t.dataset.salay] = !t.checked; save(); return drawStage(); }
  }
  function onInput(e) {
    const t = e.target, p = S.app.current(), s = settings(p);
    if (t.dataset.satext) { const tid = t.dataset.satext, def = (S.texts.find((x) => x.tid === tid) || {}).def; if (t.value === def) delete s.text[tid]; else s.text[tid] = t.value; S.app.save(p); later(() => { drawStageKeepFocus(); }, 350); }
    if (t.id === 'saTextQ') later(fillTexts, 150);
    if (t.dataset.saft || t.dataset.saemph != null || t.dataset.sacol) onChange(e);
  }
  function drawStageKeepFocus() {
    const a = document.activeElement, tid = a && a.dataset && a.dataset.satext, pos = a && a.selectionStart;
    const p = S.app.current(), s = settings(p), cv = S.el.querySelector('#saCanvas');
    const out = R().render(S.data, viewOf(s), full(p, s)); S.last = out.svg; S.texts = out.texts; cv.innerHTML = out.svg; fit();
    if (tid) { const inp = S.el.querySelector(`[data-satext="${CSS.escape(tid)}"]`); if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) { /* */ } } }
  }
  function onKey(e) { if (e.target.id === 'saNL' && e.key === 'Enter') { e.preventDefault(); const b = S.el.querySelector('[data-sa="nl"]'); if (b) b.click(); } }
  function onWheel(e) {
    if (!e.ctrlKey && !e.metaKey) return;
    if (!e.target.closest('#saStage')) return;
    e.preventDefault();
    const p = S.app.current(), s = settings(p), svg = S.el.querySelector('#saCanvas svg'); if (!svg) return;
    const cur = s.zoom || +svg.getAttribute('width') / svg.viewBox.baseVal.width;
    s.zoom = Math.max(0.2, Math.min(4, cur * (e.deltaY < 0 ? 1.12 : 0.89))); fit();
  }
  // 끌어서 이동
  let drag = null;
  function onDown(e) { const st = e.target.closest('#saStage'); if (!st || e.button !== 0 || e.target.closest('text')) return; drag = { x: e.clientX, y: e.clientY, l: st.scrollLeft, t: st.scrollTop, st }; st.classList.add('drag'); }
  function onMove(e) { if (!drag) return; drag.st.scrollLeft = drag.l - (e.clientX - drag.x); drag.st.scrollTop = drag.t - (e.clientY - drag.y); }
  function onUp() { if (drag) drag.st.classList.remove('drag'); drag = null; }

  async function mount(el, p, app) {
    S.el = el; S.app = app;
    settings(p);
    if (S.pid !== p.id) { S.pid = p.id; S.status = {}; S.msg = ''; }
    Dd().invalidate(p);
    el.innerHTML = '<section class="card"><p class="muted">대지 분석 자료를 여는 중…</p></section>';
    const raw = await Dd().loadRaw(p);
    S.data = await Dd().ctxOf(p);
    if (S.el !== el) return;
    if (!el.dataset.bound) {
      el.dataset.bound = '1';
      el.addEventListener('click', onClick); el.addEventListener('change', onChange); el.addEventListener('input', onInput); el.addEventListener('keydown', onKey);
      el.addEventListener('toggle', (e) => { const d = e.target; if (!d.dataset || !d.dataset.grp) return; const p2 = S.app.current(), s2 = settings(p2); s2.open = s2.open || {}; s2.open[d.dataset.grp] = d.open; S.app.save(p2); if (d.dataset.grp === 'text' && d.open) fillTexts(); }, true);
      el.addEventListener('wheel', onWheel, { passive: false }); el.addEventListener('mousedown', onDown);
      window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
      window.addEventListener('resize', () => { if (S.el) fit(); });
    }
    render();
    return !!raw;   // 원자료가 없으면 페이지(sa-page.js)가 [자료 받기]를 바로 시작
  }
  function unmount() { hide3D(); S.el = null; }

  return { mount, unmount, collect, nl, refresh: () => render(), settings, viewOf, status: () => ({ status: S.status, busy: S.busy, ctx: S.data }), _S: S };
})();
