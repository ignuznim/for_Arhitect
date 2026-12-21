/* 지구단위계획 고시 찾기
 *  - 구역명: 브이월드 지구단위계획 도형(LT_C_UPISUQ161)에서 대지가 속한 구역을 찾음
 *  - 고시 검색: 토지이음 고시정보(구역명 검색, EUC-KR) · 서울 도시계획포털 · 포털 검색 링크
 *              로컬 서버가 있으면 토지이음 고시 목록을 직접 받아 최신순으로 보여 줌
 *  - 고시 이력: 결정·변경 고시를 기록하고, 가장 최근 고시의 건폐율·용적률·높이를 검토에 적용
 */
window.AP = window.AP || {};

AP.Dupa = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
  const uid = () => Math.random().toString(36).slice(2, 10);
  let ctx = null;
  const S = { busy: '', found: null, err: '', all: false };   // 화면 상태(저장 안 함)

  /* ── EUC-KR 퍼센트 인코딩(토지이음 검색은 EUC-KR만 받음) ── */
  let EUC = null;
  function eucMap() {
    if (EUC) return EUC;
    EUC = new Map();
    const d = new TextDecoder('euc-kr');
    for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x41; b <= 0xfe; b++) {
      const c = d.decode(new Uint8Array([a, b]));
      if (c.length === 1 && c !== '�' && !EUC.has(c)) EUC.set(c, [a, b]);
    }
    return EUC;
  }
  function eucKr(str) {
    const m = eucMap();
    let out = '';
    for (const ch of String(str)) {
      const cp = ch.codePointAt(0);
      if (cp < 0x80) out += /[A-Za-z0-9\-_.~]/.test(ch) ? ch : '%' + cp.toString(16).toUpperCase().padStart(2, '0');
      else if (m.has(ch)) out += m.get(ch).map((x) => '%' + x.toString(16).toUpperCase()).join('');
    }
    return out;
  }
  const EUM = 'https://www.eum.go.kr/web/gs/gv/gvGosiList.jsp';
  const eumUrl = (q) => `${EUM}?pageNo=1&zonenm=${eucKr(q)}&startdt=&enddt=&chrgorg=&selSggCd=&select2=&select_3=&gosino=&prj_nm=&prj_cat_cd=&geul_yn=&gihyung_yn=&silsi_yn=&mobile_yn=`;
  // 검색어: '○○ 지구단위계획구역' → '○○' (구역명 핵심어)
  const core = (name) => String(name || '').replace(/\(.*?\)/g, ' ').replace(/지구단위계획(구역)?/g, ' ').replace(/\s+/g, ' ').trim();
  // 검색어 후보: 가운뎃점·마침표·쉼표 등으로 이어진 이름은 고시명 표기가 달라(·/./, 혹은 붙여 씀) 그대로는 검색되지 않는 일이 많다
  const SEP = /[\s·ㆍ・‧∙•.,，、/~\-–—()\[\]「」『』"'“”]+/;
  const STOP = new Set(['일대', '일원', '주변', '지구', '구역', '지역', '부지', '외', '등']);
  function tokens(name) {
    const c = core(name);
    const out = [];
    for (const w of c.split(SEP)) {
      const v = w.replace(/(번지|번지일대)$/, '').trim();
      if (v.length < 2 || STOP.has(v) || /^\d+$/.test(v) || /^(제?\d종)?(일반|전용)?(주거|상업|공업|녹지)지역$/.test(v) || v === '준공업지역' || v === '준주거지역') continue;
      if (!out.includes(v)) out.push(v);
    }
    return out;
  }
  // 기본 검색어: 사용자가 고른 것, 없으면 첫 핵심어
  const queryOf = (s) => (s.dupaQ && tokens(s.dupaName).concat([core(s.dupaName).replace(SEP, ' ')]).includes(s.dupaQ) ? s.dupaQ : tokens(s.dupaName)[0] || core(s.dupaName));
  const seoulUrl = (q, pnu) => `https://urban.seoul.go.kr/view/map/main.html?${q ? `searchTxt=${encodeURIComponent(q)}` : pnu ? `pnu=${pnu}` : ''}`;

  /* ── 고시 제목으로 구분 추정 ── */
  const kindOf = (t) => (/폐지/.test(t) ? '폐지' : /변경/.test(t) ? '변경' : /결정/.test(t) ? '결정' : /지형도면/.test(t) ? '지형도면' : '');
  const dateKey = (d) => String(d || '').replace(/[^\d]/g, '').padEnd(8, '0');

  function state(p) {
    const s = p.site;
    s.dupaGosi = s.dupaGosi || [];
    return s;
  }
  const sorted = (s) => s.dupaGosi.slice().sort((a, b) => dateKey(b.date).localeCompare(dateKey(a.date)));
  // 최종값: 변경 고시는 바뀐 항목만 담으므로 항목마다 그 항목이 들어 있는 가장 최근 고시의 값
  function latest(s) {
    const L = sorted(s), out = {};
    for (const k of ['bcr', 'far', 'height']) {
      const g = L.find((x) => num(x[k]) != null);
      if (g) out[k] = { v: num(g[k]), id: g.id, date: g.date || '', no: g.no || '' };
    }
    return Object.keys(out).length ? out : null;
  }
  const lastIds = (f) => new Set(f ? Object.values(f).map((x) => x.id) : []);

  /* ── 브이월드에서 대지가 속한 지구단위계획구역 ── */
  function inRing(pt, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  async function findZone(p) {
    const s = p.site;
    if (!AP.VWorld.key()) throw new Error('브이월드 인증키가 없어 구역을 자동으로 찾을 수 없습니다(설정 탭). 구역명을 직접 입력하세요.');
    if (s.lon == null || s.lat == null) throw new Error('대지 위치가 없습니다. 주소를 먼저 조회하세요.');
    const ll = [+s.lon, +s.lat];
    const feats = await AP.M3.vwLayer('LT_C_UPISUQ161', AP.M3.llBox(ll, 60), 2);
    const hit = [];
    for (const f of feats) {
      const pr = f.properties || {};
      const inside = AP.M3.ringsOf(f.geometry).some((r) => inRing(ll, r));
      hit.push({ inside, name: String(pr.dgm_nm || pr.uname || pr.ucode_nm || pr.alias || '지구단위계획구역'), attrs: pr });
    }
    hit.sort((a, b) => b.inside - a.inside);
    return hit;
  }

  /* ── 화면 ── */
  function card(p, caps) {
    const s = state(p);
    if (!s.flags.includes('dupa')) return '';
    const name = s.dupaName || '';
    const q = queryOf(s), toks = tokens(name);
    const L = sorted(s), last = latest(s), ids = lastIds(last);
    const fin = (k, u) => (last && last[k] ? `${u} ${fmt(last[k].v)}${k === 'height' ? 'm' : '%'}` : '');
    const region = AP.regionById(s.region);
    const naver = `https://search.naver.com/search.naver?query=${encodeURIComponent(`${region ? region.name : ''} ${s.sigungu || ''} ${q || ''} 지구단위계획 결정 변경 고시`.replace(/\s+/g, ' ').trim())}`;
    const sgg = (s.pnu || '').slice(0, 5);
    const attrs = s.dupaInfo && s.dupaInfo.attrs ? Object.entries(s.dupaInfo.attrs).filter(([k, v]) => v != null && v !== '' && !/geom|mnum|^gid$|^id$/i.test(k)) : [];
    const here = [region && region.name.slice(0, 2), s.sigungu].filter(Boolean);
    const isDupa = (g) => /지구단위/.test(g.title || '') || /지구단위/.test(g.zone || '');
    const found = S.found ? S.found.filter((g) => S.all || isDupa(g)) : null;
    const hidden = S.found ? S.found.length - found.length : 0;
    const mark = (g) => (here.some((h) => String(g.org || '').includes(h) || String(g.title || '').includes(h)) ? ' <b class="badge">관할</b>' : '');
    return `<div class="subcard dupa"><h4>지구단위계획 — 고시 찾기</h4>
      <div class="dupa-row">
        <label class="fld grow"><span>구역명</span><input data-dupa-f="name" value="${esc(name)}" placeholder="예: ○○ 지구단위계획구역"></label>
        <button data-dupa="zone" ${S.busy ? 'disabled' : ''}>${S.busy === 'zone' ? '찾는 중…' : '대지 위치로 구역 찾기'}</button>
      </div>
      ${s.dupaInfo && s.dupaInfo.list && s.dupaInfo.list.length > 1 ? `<p class="small">주변 구역: ${s.dupaInfo.list.map((z) => `<button class="link" data-dupa="pick" data-n="${esc(z.name)}">${esc(z.name)}${z.inside ? ' ✓' : ''}</button>`).join(' · ')}</p>` : ''}
      ${attrs.length ? `<p class="small muted">브이월드 구역 속성: ${attrs.slice(0, 8).map(([k, v]) => `${esc(k)} ${esc(v)}`).join(' · ')}</p>` : ''}
      ${toks.length > 1 ? `<p class="small">검색어: ${toks.map((w) => `<button class="chip ${w === q ? 'on' : ''}" data-dupa="q" data-q="${esc(w)}">${esc(w)}</button>`).join(' ')} <span class="muted">— 이름에 ·(가운뎃점)이나 .이 있으면 고시마다 표기가 달라 한 단어로 찾는 편이 정확합니다.</span></p>` : ''}
      <div class="dupa-links">
        <a class="btn" href="${q ? esc(eumUrl(q)) : EUM}" target="_blank" rel="noopener">토지이음 고시 검색${q ? ` “${esc(q)}”` : ''}</a>
        ${s.region === 'seoul' ? `<a class="btn" href="${esc(seoulUrl(q))}" target="_blank" rel="noopener">서울도시공간포털 검색${q ? ` “${esc(q)}”` : ''}</a>${s.pnu ? `<a class="btn" href="${esc(seoulUrl('', s.pnu))}" target="_blank" rel="noopener">서울도시공간포털 필지 보기</a>` : ''}` : ''}
        <a class="btn" href="${esc(naver)}" target="_blank" rel="noopener">시·구청 고시문 검색</a>
        ${caps.server ? `<button data-dupa="search" ${!q || S.busy ? 'disabled' : ''}>${S.busy === 'search' ? '불러오는 중…' : '고시 목록 불러오기'}</button>` : ''}
      </div>
      <p class="small muted">토지이음·서울도시공간포털 모두 구역명의 일부로 검색합니다. 결정 고시 뒤에 나온 <b>변경 고시</b>까지 모두 확인해야 최종 내용입니다. ${caps.server ? '' : '로컬 서버를 실행하면 목록을 이 화면으로 바로 불러옵니다.'}</p>
      ${S.err ? `<p class="small sg-warn">${esc(S.err)}</p>` : ''}
      ${S.found ? `<p class="small"><label class="chk"><input type="checkbox" data-dupa-f="all" ${S.all ? 'checked' : ''}> 지구단위계획 외 고시도 보기</label>${hidden ? ` <span class="muted">(${hidden}건 숨김)</span>` : ''}</p>` : ''}
      ${found ? (found.length ? `<table class="tbl small"><thead><tr><th>고시일</th><th>고시번호</th><th>고시명</th><th>기관</th><th>출처</th><th></th></tr></thead><tbody>
        ${found.map((g) => `<tr><td>${esc(g.date)}</td><td>${esc(g.no)}</td><td>${g.kind ? `<span class="muted">[${esc(g.kind)}]</span> ` : ''}${g.url ? `<a href="${esc(g.url)}" target="_blank" rel="noopener">${esc(g.title)}</a>` : esc(g.title)}${mark(g)}${g.location ? `<div class="small muted">${esc(g.location)}</div>` : ''}</td><td>${esc(g.org || '')}</td><td class="muted">${esc(g.src || '')}</td>
          <td>${s.dupaGosi.some((x) => x.url && x.url === g.url) ? '<span class="muted">추가됨</span>' : `<button data-dupa="add-found" data-i="${S.found.indexOf(g)}">이력에 추가</button>`}</td></tr>`).join('')}
        </tbody></table>` : '<p class="small muted">검색 결과가 없습니다. 구역명을 줄여서(예: 지명만) 다시 찾아보세요.</p>') : ''}
      <h4>고시 이력 <span class="small muted">최신순 · 항목마다 가장 최근 고시의 값이 최종값(변경 고시에 없는 항목은 이전 고시 값)</span></h4>
      ${L.length ? `<div class="dupa-scroll"><table class="tbl small dupa-hist"><thead><tr><th>고시일</th><th>고시번호</th><th>구분</th><th>고시명·원문</th><th>건폐율(%)</th><th>용적률(%)</th><th>높이(m)</th><th></th></tr></thead><tbody>
        ${L.map((g) => `<tr class="${ids.has(g.id) ? 'hl' : ''}">
          <td><input data-dupa-g="${g.id}" data-k="date" value="${esc(g.date || '')}" placeholder="2026-01-01" class="sg-s"></td>
          <td><input data-dupa-g="${g.id}" data-k="no" value="${esc(g.no || '')}" placeholder="제2026-○호" class="sg-s"></td>
          <td><select data-dupa-g="${g.id}" data-k="kind">${['', '결정', '변경', '폐지', '지형도면'].map((k) => `<option ${g.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
          <td><input data-dupa-g="${g.id}" data-k="title" value="${esc(g.title || '')}" placeholder="고시명">${g.url ? ` <a href="${esc(g.url)}" target="_blank" rel="noopener">원문</a>` : ''}${ids.has(g.id) ? ` <b class="badge">최종 ${['bcr', 'far', 'height'].filter((k) => last[k] && last[k].id === g.id).map((k) => ({ bcr: '건폐율', far: '용적률', height: '높이' })[k]).join('·')}</b>` : ''}</td>
          <td><input type="number" step="any" data-dupa-g="${g.id}" data-k="bcr" value="${esc(g.bcr ?? '')}" class="n"></td>
          <td><input type="number" step="any" data-dupa-g="${g.id}" data-k="far" value="${esc(g.far ?? '')}" class="n"></td>
          <td><input type="number" step="any" data-dupa-g="${g.id}" data-k="height" value="${esc(g.height ?? '')}" class="n"></td>
          <td><button class="x" data-dupa="del" data-id="${g.id}" title="삭제">×</button></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="small muted">기록한 고시가 없습니다. 위 검색에서 추가하거나 직접 추가하세요.</p>'}
      <div class="dupa-links"><button data-dupa="add">＋ 고시 직접 추가</button>
        ${last ? `<button class="primary" data-dupa="apply">최종 고시 값 적용 (${[fin('bcr', '건폐율'), fin('far', '용적률'), fin('height', '높이')].filter(Boolean).join(' · ')})</button>` : ''}</div>
      <p class="small muted">획지마다 수치가 다르면 이 대지가 속한 획지의 값을 넣으세요. 적용하면 아래 결정값 칸에 들어가 건폐율·용적률 상한 비교에 포함됩니다.</p>
    </div>`;
  }

  /* ── 동작 ── */
  const cur = () => ctx.current();
  const commit = (p, msg) => { ctx.save(p); if (msg) ctx.toast(msg); ctx.render(); };

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-dupa]');
    if (!b || !ctx) return;
    const p = cur(); if (!p) return;
    const s = state(p), act = b.dataset.dupa;
    if (act === 'zone') {
      S.busy = 'zone'; S.err = ''; ctx.render();
      try {
        const list = await findZone(p);
        const inside = list.filter((z) => z.inside);
        s.dupaInfo = { list: list.slice(0, 8).map(({ inside, name }) => ({ inside, name })), attrs: (inside[0] || {}).attrs || null, at: new Date().toISOString() };
        if (inside.length) { s.dupaName = inside[0].name; s.dupaQ = ''; S.found = null; }
        else S.err = list.length ? '대지가 구역 도형 안에 들지 않습니다. 주변 구역 중에서 고르거나 직접 입력하세요.' : '브이월드 지구단위계획 도형에서 이 위치의 구역을 찾지 못했습니다. 구역명을 직접 입력하세요.';
      } catch (err) { S.err = err.message; }
      S.busy = '';
      return commit(p);
    }
    if (act === 'pick') { s.dupaName = b.dataset.n; s.dupaQ = ''; S.found = null; return commit(p); }
    if (act === 'q') { s.dupaQ = b.dataset.q; S.found = null; return commit(p); }
    if (act === 'search') {
      const q = queryOf(s);
      S.busy = 'search'; S.err = ''; ctx.render();
      try {
        const r = await AP.Api.get('/api/gosi', { q, region: s.region || '' });
        S.found = (r.items || []).sort((a, c) => dateKey(c.date).localeCompare(dateKey(a.date)));
        if ((r.errors || []).length) S.err = `일부 출처를 불러오지 못했습니다: ${r.errors.join(' / ')}`;
      } catch (err) { S.found = null; S.err = `고시 목록을 불러오지 못했습니다: ${err.message} — 위 검색 버튼으로 확인하세요.`; }
      S.busy = '';
      return ctx.render();
    }
    if (act === 'add-found') {
      const g = S.found && S.found[+b.dataset.i]; if (!g) return;
      s.dupaGosi.push({ id: uid(), date: g.date || '', no: g.no || '', kind: kindOf(`${g.kind || ''} ${g.title || ''}`), title: g.title || '', url: g.url || '', bcr: '', far: '', height: '' });
      return commit(p, '고시 이력에 추가했습니다. 원문에서 이 대지 획지의 건폐율·용적률을 확인해 넣으세요.');
    }
    if (act === 'add') { s.dupaGosi.push({ id: uid(), date: '', no: '', kind: '', title: '', url: '', bcr: '', far: '', height: '' }); return commit(p); }
    if (act === 'del') { s.dupaGosi = s.dupaGosi.filter((g) => g.id !== b.dataset.id); return commit(p); }
    if (act === 'apply') {
      const f = latest(s); if (!f) return;
      if (f.bcr) s.dupaBcr = String(f.bcr.v);
      if (f.far) s.dupaFar = String(f.far.v);
      if (f.height) s.dupaHeight = String(f.height.v);
      const src = [...new Set(Object.values(f).map((x) => `${x.date} ${x.no}`.trim()))].join(', ');
      return commit(p, `최종 고시 값을 적용했습니다(${src}).`);
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!ctx || !(t.dataset.dupaF || t.dataset.dupaG)) return;
    const p = cur(); if (!p) return;
    const s = state(p);
    if (t.dataset.dupaF === 'all') { S.all = t.checked; return ctx.render(); }
    if (t.dataset.dupaF === 'name') { s.dupaName = t.value.trim(); s.dupaQ = ''; S.found = null; return commit(p); }
    const g = s.dupaGosi.find((x) => x.id === t.dataset.dupaG); if (!g) return;
    g[t.dataset.k] = t.value;
    if (t.dataset.k === 'title' && !g.kind) g.kind = kindOf(t.value);
    commit(p);
  });

  function bind(c) { ctx = c; }
  return { card, bind, eucKr, eumUrl, core, tokens, kindOf, latest };
})();
