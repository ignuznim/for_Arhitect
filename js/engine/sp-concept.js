/* 계획 개념 — 실제 계획안에서 익힌 배치 방법을 '어떤 땅에서 → 어떻게'로 정리하고, 지금 안에 쓰였는지와 이유를 보여 줌
 *  + 조건 비교: 현행 용도지역과 종상향, 필지 범위를 바꿔 가며 같은 표에 담음 */
window.AP = window.AP || {};

AP.SPConcept = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), f = (n, d = 0) => (+n).toLocaleString('ko-KR', { maximumFractionDigits: d });
  const mods = (r) => (r.dongs || []).flatMap((d) => d.mods), why = (r, k) => ((r.why || []).find((x) => x[0] === k) || [])[1];
  const lows = (R) => R.Bs.levels.filter((v) => v <= -1.5);
  /* on(r, R): 쓰였으면 설명, 아니면 '' / no(R, p): 안 쓰인 이유 / use: 이 개념을 쓰는 용도 */
  const LIST = [
    { n: '큰길 건축선에 첫 열 붙이기', when: '폭 20m 이상 큰길에 접하고 그쪽이 상업지역일 때', how: '큰길을 따라 세대를 한 줄로 붙여 높이 제한이 약한 땅부터 채움', on: (r) => r.wing && why(r, '첫 열'), no: () => '꺾임 판이 아님 — 주상복합·오피스텔의 배치 기준에서 고를 수 있음' },
    { n: '세대 깊이를 상업지역 띠에 맞추기', when: '큰길 쪽 상업지역 띠가 얕을 때', how: '세대 깊이를 줄여 첫 열과 복도를 띠 안에 넣어 정북·채광 제한을 피함', on: (r) => why(r, '열의 폭'), no: () => '깊이를 줄여야 할 상업지역 띠가 없음' },
    { n: '꺾임부에 코어, 먼 끝에 둘째 계단', when: '두 열이 ㄱ자로 만날 때', how: '채광이 불리한 꺾임부에 승강기·계단을 모으고 반대쪽 끝에 계단을 하나 더 둠', on: (r) => r.wing && [why(r, '코어'), why(r, '둘째 계단')].filter(Boolean).join('. '), no: () => '꺾임 판이 아님' },
    { n: '남향 날개를 제한선까지', when: '뒤쪽 땅이 깊을 때', how: '안쪽으로 날개를 꺾어 남향 세대를 두고, 층수가 허용되는 선에서 멈춤', on: (r) => why(r, '날개'), no: () => '안쪽으로 날개를 낼 깊이가 없거나 꺾임 판이 아님' },
    { n: '남는 폭에 작은 세대', when: '같은 평형을 늘어놓고 끝에 3.4m 이상 남을 때', how: '버리지 않고 작은 세대 하나로 채워 판 끝을 맞춤', on: (r) => why(r, '자투리 세대'), no: () => '세대를 나눈 뒤 한 세대가 될 만큼 남는 폭이 없음' },
    { n: '용도용적제에 맞춘 층 쌓기', when: '상업지역 주거복합일 때', how: '주거용 용적률 상한까지 주거를 쌓고 나머지는 아래층 상가·업무로 채움', on: (r) => r.mixInfo && r.mixInfo.non > 0 && `주거 ${f(r.mixInfo.res)}㎡ · 주거 외 ${f(r.mixInfo.non)}㎡(${f(r.mixInfo.share, 1)}%)`, no: (R) => (R.Bs.res ? '이 용도는 주거복합이 아님' : '상업지역 주거복합 상한이 걸리지 않는 땅') },
    { n: '용도지역 부분마다 한도 지키기', when: '한 땅에 용도지역이 둘 이상 걸칠 때', how: '지역마다 건축면적·연면적 한도와 높이 제한을 따로 걸어 동 위치를 정함', on: (r, R) => R.Bs.zcap && `${Object.keys(R.Bs.zcap).length}개 지역의 한도를 따로 적용`, no: (R) => (R.Bs.ZG ? '작은 부분이 330㎡ 이하라 가중평균으로 적용' : '용도지역이 하나') },
    { n: '날개마다 층수 다르게', when: '정북·채광·옆 동 거리가 방향마다 다를 때', how: '코어 하나에 세대를 네 방향으로 붙이고, 제한에 걸린 날개만 낮춤', on: (r) => { const w = mods(r).filter((m) => m.wing && !m.pent && !m.slab), d = r.tower && r.dongs.filter((q) => new Set(q.mods.filter((m) => m.wing && !m.pent).map((m) => m.floors)).size > 1).length; return d ? `${d}개 동에서 날개 층수를 다르게 함(${Math.min(...w.map((m) => m.floors))}~${Math.max(...w.map((m) => m.floors))}층)` : ''; }, no: () => '탑상 배치가 아님 — 아파트 배치 기준에서 고를 수 있음' },
    { n: '작은 평형은 남향 판상으로 붙이기', when: '60㎡ 안팎과 84㎡를 섞을 때', how: '작은 평형 두 세대를 코어가 따로 있는 남향 판상으로 탑상 옆에 붙이거나 빈자리에 따로 세움', on: (r) => { const s = mods(r).filter((m) => m.slab), j = r.tower ? s.filter((m) => !m.dong.free).length : 0; return s.length ? `붙인 판상 ${j}개, 따로 세운 판상 ${s.length - j}개` : ''; }, no: () => "아파트 배치 기준 '탑상 + 판상'에서 씀" },
    { n: '1층 필로티', when: '탑상 동을 여러 개 놓을 때', how: '1층을 비워 통로로 쓰고, 채광·동 사이 높이에서 그 층고를 뺌', on: (r) => r.tower && r.tower.pil && `용적률에서 ${f(r.floors[0].area - r.floors[0].gfa)}㎡ 빠짐`, no: () => '탑상 배치가 아니거나 1층 필로티를 껐음' },
    { n: '복층 펜트하우스', when: '용적률 한도는 찼는데 높이에 여유가 있을 때', how: '이웃한 두 날개를 2개 층 낮춘 자리에 테라스가 있는 복층 한 세대를 얹고, 줄인 면적은 다른 날개를 올려 채움', on: (r) => r.tower && r.tower.pents && `${mods(r).filter((m) => m.pent && !m.part).length}세대`, no: () => "'탑상 + 판상' 배치이고 단지가 크거나(연면적 3만㎡ 이상) 직접 켰을 때 씀" },
    { n: '낮은 땅 쪽 동의 지반 내리기', when: '옆 땅이나 도로가 1.5m 이상 낮을 때', how: '그쪽 동의 바닥을 바깥 땅 높이로 내려 높이차만큼 잃던 층수를 되찾음', on: (r) => { const d = (r.dongs || []).filter((x) => x.g); return d.length && d.map((x) => `${x.no}동 ${f(x.g, 1)}m`).join(', '); }, no: (R) => (lows(R).length ? '지반을 내려도 이 배치에서는 층수가 늘지 않음' : '바깥 땅이 낮은 변이 없음 — 변 표에 땅 높이를 넣으면 검토함') },
    { n: '낮은 도로에서 지하로 바로 들어가기', when: '도로가 지하 1층 높이(2.7~7m)만큼 낮을 때', how: '경사로 없이 지하 1층에 들어가고, 드러나는 도로변은 옹벽 대신 상가로 씀', on: (r) => r.pk && r.pk.level && `${r.pk.level.e + 1}번 도로가 ${f(r.pk.level.lv, 1)}m 낮음`, no: (R) => (R.Bs.levels.some((v, i) => R.Bs.rd[i].road && v <= -2.7) ? '지하 한 층으로 주차가 다 들어가지 않거나 높이차가 7m를 넘음' : '그만큼 낮은 도로가 없음') },
    { n: '땅 범위와 용도지역을 바꿔 비교', when: '필지를 더 사거나 용도지역을 올릴 수 있을 때', how: '같은 방법으로 조건마다 안을 만들어 연면적·세대·주차를 나란히 봄', on: (r, R, g) => (g.cmp || []).length > 1 && `조건 ${g.cmp.length}개를 담음`, no: () => "'조건 비교'에 두 조건 이상을 담으면 나란히 보임" },
  ];

  function card(p, R, r) {
    const g = AP.SitePlan.settings(p), others = R.list.filter((x) => x.ok && x !== r);
    const rows = LIST.map((c) => {
      const t = (q) => { try { return c.on(q, R, g) || ''; } catch (e) { console.error(e); return ''; } };
      const v = t(r); if (v) return { c, k: 0, v };
      const o = others.find(t); if (o) return { c, k: 1, v: `${o.sc.short} 안에서 씀 — ${t(o)}` };
      return { c, k: 2, v: c.no(R, p) };
    }).sort((a, b) => a.k - b.k);
    const n = rows.filter((x) => x.k === 0).length;
    return AP.fold('sp-concept', `계획 개념 — 이 안에 쓴 것 ${n}개 / ${LIST.length}개`, `<div class="tbl-scroll"><table class="tbl sp-con"><thead><tr><th>개념</th><th>쓰는 조건 → 방법</th><th>이 땅에서</th></tr></thead><tbody>
      ${rows.map(({ c, k, v }) => `<tr class="${k ? 'off' : ''}"><th>${esc(c.n)}</th><td class="small">${esc(c.when)} → ${esc(c.how)}</td><td class="small">${k === 0 ? '<b>씀</b> — ' : k === 2 ? '안 씀 — ' : ''}${esc(v)}</td></tr>`).join('')}</tbody></table></div>`, { open: true });
  }

  /* ── 조건 비교 ── */
  const zn = (z) => (AP.zoneByCode(z) || {}).name || z;
  function snap(q, R, id) {
    const ok = R.list.filter((x) => x.ok); if (!ok.length) return null;
    const same = ok.find((x) => x.id === id), use = [...new Set([same, R.best].filter(Boolean))], Bs = R.Bs;
    const zs = [...new Set((Bs.d.parts || []).map((z) => z.name))], pcs = (q.site.parcels || []).filter((x) => x.on !== false).length;
    return { key: `${Math.round(Bs.siteEff)}|${Bs.up ? Bs.up.to : ''}`, area: Bs.siteEff, pcs, up: Bs.up ? zn(Bs.up.to) : '', zone: zs.join(' + ') || zn(q.site.zone), pub: Bs.up ? Bs.up.pub : 0,
      rows: use.map((r) => ({ nm: r.sc.short, best: r === R.best, gfa: r.gfa, far: r.far, bcr: r.bcr, N: r.N, B: r.floorsB || 0, units: r.units || 0, u: r.sc.kind === 'offi' ? '실' : '세대', req: r.parkReq.total, plan: r.parkPlan || 0, iss: r.issues.length })) };
  }
  /* 지금 조건과(both면) 반대 조건을 계산해 담음. 같은 조건은 새 값으로 바꿈 */
  function add(p, both) {
    const SP = AP.SitePlan, g = SP.settings(p), R = SP.compute(p); if (!R.list) return 0;
    const cur = SP.selected(p, R), id = cur && cur.id, out = [snap(p, R, id)];
    if (both) {
      const S = SP._S, keep = { key: S.key, res: S.res, part: S.part }, q = JSON.parse(JSON.stringify(p));
      q.sp.up = Object.assign({}, q.sp.up, { on: !g.up.on }); q.sp.cmp = [];
      try { S.part = null; out.push(snap(q, SP.compute(q), id)); } finally { Object.assign(S, keep); }
    }
    const list = (g.cmp || []).slice();
    for (const s of out) if (s) { const i = list.findIndex((x) => x.key === s.key); if (i < 0) list.push(s); else list[i] = s; }
    g.cmp = list.sort((a, b) => a.area - b.area || (a.up ? 1 : 0) - (b.up ? 1 : 0)).slice(0, 8);
    return out.filter(Boolean).length;
  }
  function cmpCard(p) {
    const g = AP.SitePlan.settings(p), L = g.cmp || [], seoul = p.site.region === 'seoul';
    return `<section class="card"><h3>조건 비교 <span class="small muted">— 용도지역(현행·종상향)과 필지 범위를 바꿔 가며 나란히 봄</span></h3>
      <div class="row gap wrap">${seoul ? '<button data-sp-cmp="both">현행·종상향 함께 계산</button>' : ''}<button data-sp-cmp="one">지금 조건 담기</button>${L.length ? '<button data-sp-cmp="clear">비우기</button>' : ''}</div>
      ${L.length ? `<div class="tbl-scroll"><table class="tbl sp-zone"><thead><tr><th>조건</th><th>대지</th><th>용도</th><th>연면적㎡<br>용적률</th><th>규모</th><th>세대·호실</th><th>주차<br>법정/계획</th><th>확인</th></tr></thead><tbody>
        ${L.map((s) => s.rows.map((r, i) => `<tr>${i ? '' : `<td rowspan="${s.rows.length}"><b>${s.up ? '종상향' : '현행'}</b><br><span class="small muted">${esc(s.zone)}${s.pub ? `<br>공공기여 ${f(s.pub)}㎡` : ''}</span></td><td class="num" rowspan="${s.rows.length}">${f(s.area)}㎡${s.pcs ? `<br><span class="small muted">${s.pcs}필지</span>` : ''}</td>`}
          <td>${esc(r.nm)}${r.best ? '<br><span class="small muted">최대 연면적</span>' : ''}</td><td class="num">${f(r.gfa)}<br><span class="small muted">${f(r.far, 1)}%</span></td><td class="num">${r.B ? `B${r.B} / ` : ''}${r.N}F</td><td class="num">${r.units ? f(r.units) + r.u : '-'}</td><td class="num">${f(r.req)} / ${f(r.plan)}</td><td class="num">${r.iss ? r.iss + '건' : '없음'}</td></tr>`).join('')).join('')}</tbody></table></div>
        <p class="small muted">담을 때의 값입니다. 가정을 고친 뒤에는 다시 담으세요. 필지 범위는 01 대지 정보에서 필지를 켜고 끈 뒤 담으면 됩니다.</p>` : ''}</section>`;
  }
  return { LIST, card, cmpCard, add };
})();
