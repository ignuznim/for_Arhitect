/* 대지 분석 한 페이지 (계획설계 P1)
 *  예전의 P1 대지 분석 다이어그램 · P2 대지 분석·교통 · P3 대지 3D 모형·매스를 한 화면으로 합친다.
 *  머리: 프로젝트·주소·면적·범위 + 자료 상태 + [자료 받기](하나로) → 요약 지표
 *  → 분석 다이어그램(겹쳐 보기: 매스·허용 높이·동지 그림자 / 유형: 평면…매스·3D) → 직접 조사 값·SWOT(접힘)
 *  각 칸은 원래 모듈(SiteStudio·Site3D·SiteInfo)이 그리고, 이 파일은 배치·자료 받기·상태 표시만 맡는다.
 */
window.AP = window.AP || {};

AP.SitePage = (() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const S = { el: null, app: null, busy: false, io: null };
  const SECS = [['sp-dg', '분석 다이어그램 · 매스 · 3D'], ['sp-tr', '직접 조사 값 · SWOT']];
  const siteLL = (p) => (p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null);

  function chips() {
    const st = AP.SiteStudio.status(), si = AP.SiteInfo.status(), ctx = st.ctx;
    const one = (id, ko, prov) => {
      const x = st.status[id] || (ctx && ctx.prov[prov] ? { s: 'ok', info: ctx.prov[prov].src } : { s: '' });
      return `<span class="sp-chip ${x.s}" title="${esc(x.info || '')}">${ko}</span>`;
    };
    const plan = si.busy.plans ? 'busy' : si.err.plans ? 'none' : si.plans ? 'ok' : '';
    return one('osm', '도로·녹지·시설', 'osm') + one('vw', '건물', 'bld') + one('dem', '표고', 'dem') + one('clim', '기상', 'clim')
      + `<span class="sp-chip ${plan}" title="${esc(si.err.plans || '브이월드 도시계획 레이어')}">도시계획</span>`;
  }
  function head() {
    const box = S.el && S.el.querySelector('#spHead');
    if (!box) return;
    sheetsLater();
    const p = S.app.current(), sa = p.sa || {}, ctx = AP.SiteStudio.status().ctx;
    const area = ctx && ctx.site ? ctx.site.area : AP.num ? AP.num(p.site.siteArea) : +p.site.siteArea;
    const has = ctx && ctx.osm;
    box.innerHTML = `<div class="sp-id"><b>${esc(p.site.address || '주소 미입력')}</b>
        <span>${area ? `대지 ${Math.round(area).toLocaleString()}㎡` : '대지면적 미입력'}</span><span>분석 범위 ${Math.round(2 * (sa.E || 600))}m 사방</span>
        ${ctx && ctx.at ? `<span>자료 ${esc(String(ctx.at).slice(0, 10))}</span>` : ''}</div>
      <div class="sp-st">${chips()}<button class="${has ? '' : 'primary'}" data-sp="collect" ${S.busy ? 'disabled' : ''}>${S.busy ? '받는 중…' : has ? '자료 다시 받기' : '자료 받기'}</button></div>`;
  }

  /* 수치지형도 1:5,000 도엽번호: 3D 모형 범위를 덮는 도엽과, 이미 넣은 DXF·ZIP이 어느 도엽인지(✓) */
  const VW_PAGE = 'https://www.vworld.kr/dtmk/dtmk_ntads_s001.do';
  let sheetT = null;
  function sheetsLater() { clearTimeout(sheetT); sheetT = setTimeout(sheets, 400); }
  async function sheets() {
    const box = S.el && S.el.querySelector('#spSheets');
    if (!box || !AP.M3) return;
    const p = S.app.current(), ll = siteLL(p);
    if (!ll) { box.innerHTML = ''; return; }
    let raw = null;
    try { raw = await AP.M3.load(p.id); } catch (e) { raw = null; }
    if (!box.isConnected) return;
    const R = +((p.model && p.model.radius) || 250), codes = AP.M3.sheetsFor(ll, R), dxf = (raw && raw.dxf) || [];
    const names = dxf.map((f) => `${f.name} ${f.from || ''}`).join(' '), got = new Set(dxf.flatMap((f) => f.sheets || []));
    const have = (c) => got.has(c) || names.includes(c) || names.includes(c.slice(0, 5) + '_' + c.slice(5)) || names.includes(c.slice(0, 5) + '-' + c.slice(5));
    const miss = codes.filter((c) => !have(c));
    box.innerHTML = `<b>수치지형도 1:5,000 도엽</b>
      <span class="sp-codes">${codes.map((c) => `<code class="${have(c) ? 'on' : ''}" data-sp="copy" data-v="${c}" title="${have(c) ? '들어옴' : '아직 없음'} — 눌러서 복사">${c}${have(c) ? ' ✓' : ''}</code>`).join('')}</span>
      <span class="sp-sh-note">${dxf.length ? (miss.length ? `${codes.length}장 중 ${codes.length - miss.length}장 들어옴` : '모두 들어옴') : `3D 모형 범위(반경 ${R}m)를 덮는 ${codes.length}장`}</span>
      <button class="small" data-sp="copy" data-v="${(dxf.length && miss.length ? miss : codes).join(', ')}">${dxf.length && miss.length ? '빠진 번호 복사' : '번호 복사'}</button>
      <a class="btn small" href="${VW_PAGE}" target="_blank" rel="noopener">브이월드에서 내려받기 ↗</a>
      <button class="small" data-sp="dxf" title="받은 ZIP을 풀지 말고 3D 화면에 끌어다 놓으면 등고선·표고점이 공개 표고보다 우선 쓰입니다">받은 파일 넣기(3D)</button>`;
  }

  /* 자료 받기 하나로: 다이어그램 원자료(OSM·건물·표고·기상) → 같은 원자료로 교통·상권 + 도시계획 구역 */
  async function collectAll() {
    if (S.busy) return;
    S.busy = true; head();
    const app = S.app;
    try {
      await AP.SiteStudio.collect(app.current());
      await AP.SiteInfo.loadAll(app.current());
    } catch (e) { app.toast(e.message); }
    S.busy = false; head();
    const st = AP.SiteStudio.status().status, si = AP.SiteInfo.status();
    const bad = Object.values(st).some((x) => x.s === 'err') || Object.keys(si.err).length;
    app.toast(bad ? '일부 자료를 받지 못했습니다. 위의 자료 상태를 확인하세요.' : '대지 분석 자료를 받았습니다.');
  }

  async function mount(el, p, app) {
    S.el = el; S.app = { ...app, onState: () => head() };
    if (S.io) S.io.disconnect();
    if (!siteLL(p)) {
      el.innerHTML = `<section class="card sp-empty"><h2>대지 분석</h2><p>대지 위치가 없습니다. <b>01 대지 · 관련 법규</b>에서 주소를 검색해 필지를 고르면, 이 페이지에서 주변 지도·지형·건물·교통·기상 자료를 받아 분석 다이어그램과 3D 모형을 만듭니다.</p><button class="primary" data-sp="go-site">01 대지로 이동</button></section>`;
      el.onclick = (e) => { if (e.target.closest('[data-sp="go-site"]')) app.go('site'); };
      return;
    }
    el.innerHTML = `<div class="sp">
      <div class="sp-head" id="spHead"></div>
      <div class="sp-sheets" id="spSheets"></div>
      <nav class="sp-nav">${SECS.map(([id, ko]) => `<button data-sp="go" data-id="${id}">${ko}</button>`).join('')}</nav>
      <div class="sp-stats" id="spStats"></div>
      <section class="sp-sec" id="sp-dg"><header><h2>분석 다이어그램</h2><p>한 화면에서 분석 지도를 고르고, 위의 <b>겹쳐 보기</b>로 매스·허용 높이·동지 그림자를 켜고 끄며, 유형을 <b>매스</b>·<b>3D</b>로 바꿔 같은 분석을 입체로 봅니다.</p></header><div id="spStudio"></div></section>
      <section class="sp-sec" id="sp-tr"><details class="sp-fold"><summary><h2>직접 조사 값 · SWOT</h2><span>교통량·유동인구·개발 계획처럼 공개 자료가 없는 값을 넣으면 다이어그램에 반영됩니다.</span></summary><div id="spInfo"></div></details></section>
    </div>`;
    if (!el.dataset.spBound) {
      el.dataset.spBound = '1';
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sp]'); if (!b) return;
        if (b.dataset.sp === 'collect') collectAll();
        if (b.dataset.sp === 'go') { const t = el.querySelector('#' + b.dataset.id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        if (b.dataset.sp === 'go-site') app.go('site');
        if (b.dataset.sp === 'copy') { const v = b.dataset.v; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => app.toast(`도엽번호 복사: ${v}`), () => app.toast(v)); }
        if (b.dataset.sp === 'dxf') {
          const q = S.app.current(); q.sa = q.sa || {}; q.sa.type = '3d'; q.sa.m3panel = true; S.app.save(q);
          AP.SiteStudio.refresh();
          const t = el.querySelector('#sp-dg'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
          app.toast('3D 화면에 받은 ZIP·DXF를 끌어다 놓으세요(왼쪽 3D 설정의 ‘정밀 지형 · 수치지형도’에도 있습니다).');
        }
      });
    }
    head();
    const hadRaw = await AP.SiteStudio.mount(el.querySelector('#spStudio'), p, S.app);
    if (S.el !== el) return;
    // 도시계획 구역을 늦게 받으면(브이월드) 다이어그램을 다시 그린다
    let plAt = null;
    let rt = null;
    const siApp = { ...S.app, save: (q) => { S.app.save(q); clearTimeout(rt); rt = setTimeout(() => { if (AP.SiteStudio._S.el) AP.SiteStudio.refresh(); }, 600); }, onState: () => { head(); const d = AP.SiteInfo._S.data, at = d && d.plansAt; if (at && at !== plAt) { plAt = at; if (plAt && AP.SiteStudio._S.el) AP.SiteStudio.refresh(); } } };
    AP.SiteInfo.mount(el.querySelector('#spInfo'), p, siApp, { statsEl: el.querySelector('#spStats') });
    // 지금 보고 있는 칸을 머리 탭에 표시
    if (S.spy) S.spy.disconnect();
    S.spy = new IntersectionObserver((es) => {
      for (const x of es) if (x.isIntersecting) el.querySelectorAll('.sp-nav button').forEach((b) => b.classList.toggle('on', b.dataset.id === x.target.id));
    }, { rootMargin: '-45% 0px -50% 0px' });
    el.querySelectorAll('.sp-sec').forEach((x) => S.spy.observe(x));
    head();
    if (!hadRaw) collectAll();   // 주소만 있으면 바로 자료 받기
  }
  function unmount() { S.el = null; if (S.io) S.io.disconnect(); if (S.spy) S.spy.disconnect(); }

  return { mount, unmount, collectAll };
})();
