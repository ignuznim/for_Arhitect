/* 대지 분석 한 페이지 (계획설계 P1)
 *  예전의 P1 대지 분석 다이어그램 · P2 대지 분석·교통 · P3 대지 3D 모형·매스를 한 화면으로 합친다.
 *  머리: 프로젝트·주소·면적·범위 + 자료 상태 + [자료 받기](하나로) → 요약 지표 → 분석 다이어그램(P1 형식)
 *        → 3D 모형·매스(화면에 보일 때 불러옴) → 교통·상권·계획·SWOT(표)
 *  각 칸은 원래 모듈(SiteStudio·Site3D·SiteInfo)이 그리고, 이 파일은 배치·자료 받기·상태 표시만 맡는다.
 */
window.AP = window.AP || {};

AP.SitePage = (() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const S = { el: null, app: null, busy: false, io: null };
  const SECS = [['sp-dg', '분석 다이어그램'], ['sp-3d', '3D 모형 · 매스'], ['sp-tr', '교통 · 상권 · 계획']];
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
    const p = S.app.current(), sa = p.sa || {}, ctx = AP.SiteStudio.status().ctx;
    const area = ctx && ctx.site ? ctx.site.area : AP.num ? AP.num(p.site.siteArea) : +p.site.siteArea;
    const has = ctx && ctx.osm;
    box.innerHTML = `<div class="sp-id"><b>${esc(p.site.address || '주소 미입력')}</b>
        <span>${area ? `대지 ${Math.round(area).toLocaleString()}㎡` : '대지면적 미입력'}</span><span>분석 범위 ${Math.round(2 * (sa.E || 600))}m 사방</span>
        ${ctx && ctx.at ? `<span>자료 ${esc(String(ctx.at).slice(0, 10))}</span>` : ''}</div>
      <div class="sp-st">${chips()}<button class="${has ? '' : 'primary'}" data-sp="collect" ${S.busy ? 'disabled' : ''}>${S.busy ? '받는 중…' : has ? '자료 다시 받기' : '자료 받기'}</button></div>`;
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

  function mount3D() {
    const root = S.el && S.el.querySelector('#m3root');
    if (!root || root.dataset.on) return;
    root.dataset.on = '1';
    AP.loadSite3D().then((M) => { if (root.isConnected) M.mount(root, S.app.current(), { toast: S.app.toast, embed: true }); })
      .catch((err) => { root.innerHTML = `<p class="muted" style="padding:16px">3D 모형을 불러오지 못했습니다: ${esc(err.message)}</p>`; });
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
      <nav class="sp-nav">${SECS.map(([id, ko]) => `<button data-sp="go" data-id="${id}">${ko}</button>`).join('')}</nav>
      <div class="sp-stats" id="spStats"></div>
      <section class="sp-sec" id="sp-dg"><header><h2>분석 다이어그램</h2><p>같은 지도·같은 중심·같은 축척으로 그린 17가지 분석. 항목을 고르고 유형을 바꾸거나, 그림의 글자를 눌러 바로 고칩니다.</p></header><div id="spStudio"></div></section>
      <section class="sp-sec" id="sp-3d"><header><h2>3D 모형 · 매스</h2><p>지형·주변 건물 위에 법정 최대 매스를 쌓고, 일조 사선·동지 일영·설계 모델을 확인합니다.</p></header><div id="m3root" class="m3 sp-m3"><p class="muted" style="padding:16px">3D 모형은 이 칸이 화면에 보이면 불러옵니다.</p></div></section>
      <section class="sp-sec" id="sp-tr"><header><h2>교통 · 상권 · 계획</h2><p>대중교통·접도 도로·보행 활력·도시계획 구역과 직접 조사한 값, SWOT 정리.</p></header><div id="spInfo"></div></section>
    </div>`;
    if (!el.dataset.spBound) {
      el.dataset.spBound = '1';
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sp]'); if (!b) return;
        if (b.dataset.sp === 'collect') collectAll();
        if (b.dataset.sp === 'go') { const t = el.querySelector('#' + b.dataset.id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (b.dataset.id === 'sp-3d') mount3D(); }
        if (b.dataset.sp === 'go-site') app.go('site');
      });
    }
    head();
    const hadRaw = await AP.SiteStudio.mount(el.querySelector('#spStudio'), p, S.app);
    if (S.el !== el) return;
    AP.SiteInfo.mount(el.querySelector('#spInfo'), p, S.app, { statsEl: el.querySelector('#spStats') });
    // 3D는 WebGL이라 칸이 보일 때 불러온다
    S.io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { mount3D(); S.io.disconnect(); } }, { rootMargin: '200px' });
    S.io.observe(el.querySelector('#sp-3d'));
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
