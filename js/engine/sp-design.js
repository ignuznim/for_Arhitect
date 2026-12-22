/* 설계안(편집·연동) — 자동 배치안을 초안으로, 층별 용도·면적·세대수·층고와 지하·기계식 주차를 사람이 고치면
 * 건폐율·용적률·높이·법정 주차·개요·02 법규 검토(p.plan)가 함께 바뀐다.
 *  - 저장: p.sp.design = { id, at, floors:[{k,use,area,gfa,units,excl,fh}], ba, B, bArea, perB, lost, mech, ground }
 *  - 도형(배치·평면)은 자동안 그대로 — 편집한 값이 도형과 다르면 알림
 */
window.AP = window.AP || {};

AP.SPDesign = (() => {
  const F = AP.Fig, fmt = F.fmt, esc = F.esc;
  const r2 = (v) => Math.round((+v || 0) * 100) / 100;
  const USES = [['apt', '아파트'], ['mh', '다세대·연립'], ['offi', '오피스텔'], ['off', '업무시설'], ['n2', '제2종 근린생활'], ['n1', '제1종 근린생활'], ['pilotis', '필로티(주차)']];
  const useName = (u) => (USES.find((x) => x[0] === u) || [u, u])[1];

  function draft(r) {
    const offi = r.sc.kind === 'offi';
    return {
      id: r.id, at: AP.today(),
      floors: r.floors.map((f) => ({ k: f.k, use: f.pil ? 'pilotis' : offi && f.use === 'off' ? 'offi' : f.use, area: r2(f.area), gfa: r2(f.gfa ?? f.area), units: f.units || 0, excl: r2(f.excl || 0), fh: r2(f.fh) })),
      ba: r2(r.ba), B: r.floorsB || 0, bArea: r.pk && r.pk.Bm ? r2(Math.abs(F.area(r.pk.Bm))) : 0, perB: (r.pk && r.pk.perB) || 0,
      lost: (r.pk && r.pk.lost) || 0, mech: (r.pk && r.pk.mech) || 0, ground: (r.pk && r.pk.ground) || 0,
    };
  }

  /* 02 법규 검토에 넣을 계획값 */
  function planOf(D) {
    const by = {};
    let units = 0, excl = 0, small = 0;
    for (const f of D.floors) {
      if (f.use === 'pilotis') { const k = D.floors.find((x) => x.use === 'apt' || x.use === 'mh') ? D.floors.find((x) => x.use === 'apt' || x.use === 'mh').use : 'mh'; by[k] = by[k] || { use: k, area: 0 }; by[k].area += +f.gfa || 0; continue; }
      const key = f.use;
      by[key] = by[key] || { use: f.use === 'offi' ? 'off' : f.use, kind: f.use === 'offi' ? 'offi' : undefined, area: 0, units: 0, excl: 0, small: 0 };
      by[key].area += +f.area || 0;
      if (f.use === 'offi' || f.use === 'apt' || f.use === 'mh') {
        const u = +f.units || 0, e = +f.excl || 0;
        by[key].units += u; by[key].excl += e; if (u && e / u <= 60) by[key].small += u;
        if (f.use !== 'offi') { units += u; excl += e; if (u && e / u <= 60) small += u; }
      }
    }
    const pl = { uses: Object.values(by).map((u) => { const x = { use: u.use, area: String(Math.round(u.area)) }; if (u.kind) Object.assign(x, { kind: 'offi', units: String(u.units), excl: String(Math.round(u.excl)), small: String(u.small) }); return x; }) };
    return { pl, units, excl, small };
  }

  /* 설계안 결과(자동안 r를 바탕으로 값만 바꾼 사본) */
  function result(p, R, r, H) {
    const g = AP.SitePlan.settings(p), D = g.design;
    if (!D || !r || D.id !== r.id) return null;
    const Bs = R.Bs;
    const floors = [];
    let top = +g.parapet || 0;
    for (const f of D.floors) {
      top += +f.fh || 0;
      floors.push({ k: f.k, use: f.use === 'offi' ? 'off' : f.use, uLabel: useName(f.use), area: +f.area || 0, gfa: f.use === 'pilotis' ? +f.gfa || 0 : +f.area || 0, units: +f.units || 0, excl: +f.excl || 0, fh: +f.fh || 0, top, pil: f.use === 'pilotis', core: r.floors[0] ? r.floors[0].core : 0, corr: 0, cells: (r.floors.find((x) => x.k === f.k) || {}).cells || [], mods: (r.floors.find((x) => x.k === f.k) || {}).mods });
    }
    const gfa = floors.reduce((a, f) => a + f.gfa, 0);
    const above = floors.reduce((a, f) => a + f.area, 0);
    const P = planOf(D);
    const offiU = D.floors.filter((f) => f.use === 'offi').reduce((a, f) => a + (+f.units || 0), 0);
    const units = P.units || offiU, excl = P.units ? P.excl : D.floors.filter((f) => f.use === 'offi').reduce((a, f) => a + (+f.excl || 0), 0);
    const pl = Object.assign(P.pl, {
      floorsAbove: String(floors.length), gfaAbove: String(r2(gfa)), buildingArea: String(r2(D.ba)), height: String(Math.round(top * 10) / 10), floorHeight: String(floors[1] ? floors[1].fh : floors[0] ? floors[0].fh : ''),
      units: P.units ? String(P.units) : '', exclusiveTotal: P.units ? String(Math.round(P.excl)) : '', smallUnits: P.units ? String(P.small) : '',
    });
    const parkReq = H.parkReq(p, pl);
    const B = Math.max(0, Math.round(+D.B || 0)), gfaBelow = B * (+D.bArea || 0);
    const parkPlan = (+D.ground || 0) + (B ? B * (+D.perB || 0) - (+D.lost || 0) : 0) + (+D.mech || 0);
    const d = Object.assign(Object.create(r), {
      edited: true, floors, N: floors.length, ba: +D.ba || 0, gfa, gfaTotal: above + gfaBelow, gfaBelow, floorsB: B, height: top,
      bcr: (+D.ba || 0) / Bs.siteEff * 100, far: gfa / Bs.siteEff * 100, units, excl, unit: units ? excl / units : r.unit, small: P.small,
      plan: pl, parkReq, parkPlan, depth: B ? B * 3.6 + 1.5 : 0,
      pk: Object.assign({}, r.pk, { req: parkReq.total, floorsB: B, perB: +D.perB || 0, mech: +D.mech || 0, ground: +D.ground || 0 }),
    });
    // 검토
    const w = [];
    if (d.ba > Bs.maxBA + 0.01) w.push(`건축면적 ${fmt(d.ba, 2)}㎡ > 허용 ${fmt(Bs.maxBA, 2)}㎡(건폐율 ${fmt(d.bcr, 2)}%)`);
    if (gfa > Bs.maxGfa + 0.01) w.push(`용적률 산정 연면적 ${fmt(gfa, 2)}㎡ > 허용 ${fmt(Bs.maxGfa, 2)}㎡(용적률 ${fmt(d.far, 2)}%)`);
    if (Bs.hLimit && top > Bs.hLimit + 1e-6) w.push(`높이 ${fmt(top, 2)}m > 제한 ${fmt(Bs.hLimit, 1)}m`);
    if (floors[0] && Math.abs(floors[0].area - d.ba) > 0.5 && !floors[0].pil) w.push(`1층 바닥면적(${fmt(floors[0].area, 1)})과 건축면적(${fmt(d.ba, 1)})이 다름 — 돌출·필로티 등 확인`);
    const maxA = Math.max(...floors.map((f) => f.area), 0);
    if (maxA > d.ba + 0.5) w.push(`가장 넓은 층(${fmt(maxA, 1)}㎡)이 건축면적보다 큼 — 건축면적을 고치세요`);
    if (Bs.rv.zone && Bs.rv.zone.code === 'R1G' && floors.length > 4) w.push('제1종일반주거지역 4층 이하');
    const hf = floors.filter((f) => f.use === 'mh').length;
    if (hf > 4) w.push(`다세대·연립 주택 층수 ${hf}개 층 > 4개 층(주택법 — 5개 층 이상이면 아파트)`);
    const af = floors.filter((f) => f.use === 'apt').length;
    if (af && af < 5) w.push(`아파트 층수 ${af}개 층 < 5개 층`);
    // 일조: 자동안보다 높아지면 형태 기준으로 다시 확인
    if (top > r.height + 0.05) {
      if (Bs.sl && r.floors[r.floors.length - 1] && r.floors[r.floors.length - 1].cells && r.floors[r.floors.length - 1].cells.length) {
        const hs = Math.min(...r.floors[r.floors.length - 1].cells.map((x) => (r.sc.housing ? x.c.hsH : x.c.hs)));
        if (top > hs + 1e-6) w.push(`높이 ${fmt(top, 2)}m — 자동안 최상층 판 위치에서 정북 일조 허용 높이 ${fmt(hs, 2)}m 초과: 위층을 북쪽 경계에서 더 물리세요`);
      } else w.push(`높이를 자동안(${fmt(r.height, 2)}m)보다 올렸습니다 — 정북 일조·채광·인동 간격을 평면에서 다시 확인`);
    }
    if (floors.length > r.N) w.push(`층수를 자동안(${r.N}층)보다 늘림 — 코어(계단 종류·승강기 대수)와 피난을 다시 검토`);
    if (parkPlan < parkReq.total) w.push(`계획 주차 ${parkPlan}대 < 법정 ${parkReq.total}대 — 지하 층수·기계식 대수를 늘리세요`);
    d.dIssues = w;
    return d;
  }

  /* 편집 표 */
  function html(p, R, r, d) {
    const g = AP.SitePlan.settings(p), D = g.design;
    if (!D || D.id !== r.id) return '';
    const opt = (v) => USES.map(([c, n]) => `<option value="${c}" ${c === v ? 'selected' : ''}>${n}</option>`).join('');
    const rows = D.floors.slice().reverse().map((f, ii) => {
      const i = D.floors.length - 1 - ii, a = r.floors.find((x) => x.k === f.k);
      const ch = (k, v) => (a && Math.abs((+v || 0) - (+(k === 'use' ? 0 : a[k]) || 0)) > 0.01 && k !== 'use' ? ' class="chg"' : '');
      return `<tr><td class="nw">${f.k}F</td>
        <td><select data-spd="${i}.use">${opt(f.use)}</select></td>
        <td><input type="number" step="0.01" class="w6" data-spd="${i}.area" value="${esc(f.area)}"${ch('area', f.area)}></td>
        <td>${f.use === 'pilotis' ? `<input type="number" step="0.01" class="w6" data-spd="${i}.gfa" value="${esc(f.gfa)}" title="필로티 층 용적률 산입분(코어 등)">` : `<span class="muted">${fmt(f.area, 2)}</span>`}</td>
        <td>${['apt', 'mh', 'offi'].includes(f.use) ? `<input type="number" step="1" min="0" class="w4" data-spd="${i}.units" value="${esc(f.units)}">` : '-'}</td>
        <td>${['apt', 'mh', 'offi'].includes(f.use) ? `<input type="number" step="0.1" min="0" class="w6" data-spd="${i}.excl" value="${esc(f.excl)}">` : '-'}</td>
        <td><input type="number" step="0.05" min="2.2" class="w4" data-spd="${i}.fh" value="${esc(f.fh)}"></td>
        <td class="num">${fmt(d.floors[i].top, 2)}</td></tr>`;
    }).join('');
    const box = (lbl, k, v, unit, step = 1, extra = '') => `<label class="fld"><span>${lbl}</span><input type="number" step="${step}" min="0" data-spd="g.${k}" value="${esc(v)}" ${extra}><em>${unit}</em></label>`;
    const Bs = R.Bs;
    const kpi = (n, v, lim, ok) => `<div class="stat ${ok ? 'ok' : 'bad'}"><span>${n}</span><b>${v}</b><small>${lim}</small></div>`;
    return `<section class="card sp-design">
      <h3>설계안 편집 · 연동 <span class="small muted">— ${esc(r.name)} 자동안(${esc(D.at)})을 초안으로, 값을 고치면 개요·법정 주차·02 법규 검토가 바로 바뀝니다</span></h3>
      <div class="stats">
        ${kpi('건폐율', `${fmt(d.bcr, 2)}%`, `허용 ${fmt(Bs.kB * 100, 2)}%`, d.ba <= Bs.maxBA + 0.01)}
        ${kpi('용적률', `${fmt(d.far, 2)}%`, `허용 ${fmt(Bs.kF * 100, 2)}% · 여유 ${fmt(Bs.maxGfa - d.gfa, 1)}㎡`, d.gfa <= Bs.maxGfa + 0.01)}
        ${kpi('높이', `${fmt(d.height, 2)}m`, Bs.hLimit ? `제한 ${fmt(Bs.hLimit, 1)}m` : `지상 ${d.N}층`, !(Bs.hLimit && d.height > Bs.hLimit))}
        ${kpi('주차', `${d.parkPlan}대`, `법정 ${d.parkReq.total}대`, d.parkPlan >= d.parkReq.total)}
        ${d.units ? kpi(r.sc.kind === 'offi' ? '호실' : '세대', `${d.units}`, `전용 합계 ${fmt(d.excl, 1)}㎡`, true) : ''}
      </div>
      ${d.dIssues.length ? `<div class="warn-box">${d.dIssues.map((x) => `<p>⚠ ${esc(x)}</p>`).join('')}</div>` : '<p class="small"><span class="ok-dot">한도 안</span> 건폐율·용적률·높이·주차가 한도 안입니다.</p>'}
      <div class="sp-grid">
        <div>
          <div class="tbl-scroll"><table class="tbl sp-dtbl"><thead><tr><th>층</th><th>용도</th><th>바닥면적㎡</th><th>용적률 산입㎡</th><th>세대·호실</th><th>전용 합계㎡</th><th>층고m</th><th>높이m</th></tr></thead><tbody>${rows}</tbody></table></div>
          <div class="row gap wrap"><button data-spd-act="add">+ 위에 층 추가</button><button data-spd-act="del">맨 위 층 삭제</button><span class="grow"></span><button data-spd-act="reset">자동안으로 되돌리기</button><button data-spd-act="off">편집 끝내기</button></div>
        </div>
        <div>
          <div class="grid2">
            ${box('건축면적', 'ba', D.ba, '㎡', 0.01)}
            ${box('지하 층수', 'B', D.B, '층', 1)}
            ${box('지하층 바닥면적(층당)', 'bArea', D.bArea, '㎡', 0.01)}
            ${box('지하 층당 자주식 주차', 'perB', D.perB, '대', 1)}
            ${box('기계실 등으로 빠지는 주차', 'lost', D.lost, '대', 1)}
            ${box('기계식(2단 승강식 등)', 'mech', D.mech, '대', 1)}
            ${box('지상 주차', 'ground', D.ground, '대', 1)}
          </div>
          <p class="small muted">높이 = 층고 합 + 옥상 난간(${fmt(+g.parapet || 0, 1)}m). 세대·호실의 전용 합계로 법정 주차(세대당·전용면적 기준)가 다시 계산됩니다. 배치도·평면 도형은 자동안 그대로이며, 층을 늘리거나 면적을 키우면 일조·피난을 다시 확인하라는 알림이 뜹니다.</p>
        </div>
      </div>
    </section>`;
  }

  /* 입력 처리 → 바뀌었으면 true */
  function onInput(p, t) {
    const g = AP.SitePlan.settings(p), D = g.design;
    if (!D || !t.dataset.spd) return false;
    const [a, k] = t.dataset.spd.split('.');
    if (a === 'g') { D[k] = t.value === '' ? 0 : +t.value; return true; }
    const f = D.floors[+a];
    if (!f) return false;
    if (k === 'use') f.use = t.value;
    else {
      const v = t.value === '' ? 0 : +t.value;
      if (k === 'units' && f.units > 0 && f.excl > 0) f.excl = r2(f.excl / f.units * v); // 세대당 전용 유지
      f[k] = v;
      if (k === 'area' && f.k === 1 && Math.abs(D.ba - (D.floors[0] ? D.floors[0].area : 0)) < 0.5) D.ba = v;
    }
    return true;
  }
  function action(p, r, act) {
    const g = AP.SitePlan.settings(p), D = g.design;
    if (act === 'start' || act === 'reset') { g.design = draft(r); return true; }
    if (!D) return false;
    if (act === 'off') { delete g.design; return true; }
    if (act === 'add') { const t = D.floors[D.floors.length - 1]; D.floors.push(Object.assign({}, t, { k: t.k + 1, use: t.use === 'pilotis' ? 'mh' : t.use })); return true; }
    if (act === 'del' && D.floors.length > 1) { D.floors.pop(); return true; }
    return false;
  }

  return { draft, result, html, onInput, action, planOf, USES, useName };
})();
