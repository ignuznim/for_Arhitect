/* 법규 검토 엔진: 대지 조건 + 계획안 + 법규 DB(버전 선택) → 검토 결과 */
window.AP = window.AP || {};

const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
const round = (v, d = 2) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

AP.Review = {
  run(project) {
    const L = AP.Law, s = project.site, p = project.plan;
    const used = new Set();
    const val = (id) => { used.add(id); return L.value(project, id); };
    const out = { warnings: [], notes: [], baseDate: L.baseDate(project) };

    const zone = AP.zoneByCode(s.zone);
    const siteArea = num(s.siteArea);
    const region = AP.regionById(s.region);
    out.zone = zone; out.siteArea = siteArea; out.region = region;
    if (!zone) out.warnings.push('용도지역을 선택하세요.');
    if (!siteArea) out.warnings.push('대지면적을 입력하세요.');

    /* ── 1. 건폐율 · 용적률 ───────────────────────── */
    const d = {};
    if (zone) {
      const law = val('zoning.law')[zone.code];
      d.lawBcr = law.bcr; d.lawFarMin = law.farMin; d.lawFarMax = law.farMax;
      let ordBcr = null, ordFar = null, ordSource = null;
      if (num(s.ordBcr) != null || num(s.ordFar) != null) {
        ordBcr = num(s.ordBcr); ordFar = num(s.ordFar); ordSource = '사용자 입력(조례)';
      } else if (s.region === 'seoul') {
        const t = val('zoning.seoul')[zone.code];
        if (t) { ordBcr = t.bcr; ordFar = t.far; ordSource = '서울특별시 도시계획 조례'; }
      }
      d.ordBcr = ordBcr; d.ordFar = ordFar; d.ordSource = ordSource;
      if (!ordSource) out.warnings.push(`${region ? region.name : '해당 지자체'} 도시계획조례의 건폐율·용적률을 확인해 입력하세요. 현재는 법령 상한으로 계산합니다.`);
      d.bcr = ordBcr ?? law.bcr; d.far = ordFar ?? law.farMax;
      d.basis = ordSource || '국토계획법 시행령 상한';
      if (s.flags.includes('dupa')) {
        if (num(s.dupaBcr) != null || num(s.dupaFar) != null) {
          if (num(s.dupaBcr) != null) d.bcr = num(s.dupaBcr);
          if (num(s.dupaFar) != null) d.far = num(s.dupaFar);
          d.basis = '지구단위계획(사용자 입력)';
        } else {
          out.warnings.push('지구단위계획구역입니다. 결정도서의 건폐율·용적률(기준/허용/상한)을 입력하면 우선 적용됩니다.');
        }
      }
      if (siteArea) {
        d.maxBuildingArea = round(siteArea * d.bcr / 100);
        d.maxGfaAbove = round(siteArea * d.far / 100);
      }
    }
    out.density = d;

    /* ── 2. 계획 규모(입력값이 없으면 최대 규모로 추정) ─────── */
    const est = {};
    const gfaAboveIn = num(p.gfaAbove), floorsAboveIn = num(p.floorsAbove), floorsBelowIn = num(p.floorsBelow);
    est.gfaAbove = gfaAboveIn ?? d.maxGfaAbove ?? null;
    est.gfaAboveEstimated = gfaAboveIn == null;
    est.floorsAbove = floorsAboveIn ?? (d.maxGfaAbove && d.maxBuildingArea ? Math.ceil(d.maxGfaAbove / d.maxBuildingArea) : null);
    est.floorsAboveEstimated = floorsAboveIn == null;
    est.floorsBelow = floorsBelowIn ?? 0;
    est.depth = num(p.depth) ?? (est.floorsBelow ? round(est.floorsBelow * 3.6 + 1.5, 1) : 0);
    est.depthEstimated = num(p.depth) == null && est.floorsBelow > 0;
    est.gfaTotal = num(p.gfaTotal) ?? (est.gfaAbove != null ? round(est.gfaAbove + est.floorsBelow * (siteArea || 0) * 0.7) : null);
    est.gfaTotalEstimated = num(p.gfaTotal) == null;
    est.height = num(p.height) ?? (est.floorsAbove ? round(est.floorsAbove * 3.3, 1) : null);
    est.heightEstimated = num(p.height) == null;
    out.scale = est;

    // 계획안 적합성
    if (d.maxGfaAbove && gfaAboveIn != null && gfaAboveIn > d.maxGfaAbove)
      out.warnings.push(`계획 지상 연면적(${gfaAboveIn.toLocaleString()}㎡)이 허용 용적률 기준 ${d.maxGfaAbove.toLocaleString()}㎡를 초과합니다.`);

    /* ── 3. 건축 가능 용도 ────────────────────────── */
    out.uses = zone ? AP.USES.map((u) => ({ code: u.code, name: u.name, status: AP.useStatus(zone.code, u.code) })) : [];
    const planUses = (p.uses || []).filter((u) => u.use);
    out.planUses = planUses.map((u) => {
      const st = zone ? AP.useStatus(zone.code, u.use) : '?';
      if (st === 'X') out.warnings.push(`계획 용도 '${AP.useByCode(u.use).name}'은(는) ${zone.name}에서 원칙적으로 건축할 수 없습니다.`);
      return { code: u.use, name: AP.useByCode(u.use).name, area: num(u.area) || 0, status: st };
    });
    if (zone && zone.code === 'R1G' && est.floorsAbove > 4 && planUses.some((u) => AP.isHousing(u.use)))
      out.notes.push('제1종일반주거지역은 4층 이하 주택 중심(아파트 불허) — 층수 제한 확인.');

    /* ── 4. 높이 · 일조 ───────────────────────────── */
    const h = {};
    if (zone && zone.residential) {
      const sl = val('sunlight');
      h.sunlight = sl;
      h.applies = true;
      const steps = [];
      const maxH = Math.max(est.height || 0, 30);
      for (let x = 3; x <= Math.min(maxH, 60); x += 3) steps.push({ h: x, d: x <= sl.h ? sl.near : round(x * sl.ratio, 2) });
      h.steps = steps;
      if (est.height) h.planSetback = est.height <= sl.h ? sl.near : round(est.height * sl.ratio, 2);
    } else h.applies = false;
    if (s.flags.includes('altitude')) h.altitude = num(s.heightLimit);
    if (num(s.heightLimit) != null) h.limit = num(s.heightLimit);
    out.height = h;

    /* ── 5. 대지와 도로 ───────────────────────────── */
    const ra = val('road.access');
    const isFactory = planUses.some((u) => u.use === 'fac');
    const large = est.gfaTotal != null && est.gfaTotal >= (isFactory ? ra.largeGfaFactory : ra.largeGfa);
    const roadW = num(s.roadWidth), front = num(s.frontage);
    out.road = {
      rule: ra, large, roadWidth: roadW, frontage: front,
      reqRoad: large ? ra.largeRoad : 4, reqFront: large ? ra.largeFront : ra.minFront,
    };
    if (roadW != null && roadW < out.road.reqRoad) out.warnings.push(`접도 도로 너비 ${roadW}m < 요구 ${out.road.reqRoad}m (건축선 후퇴 또는 규모 조정 검토)`);
    if (front != null && front < out.road.reqFront) out.warnings.push(`도로 접함 길이 ${front}m < 요구 ${out.road.reqFront}m`);

    /* ── 6. 주차 ──────────────────────────────────── */
    const pk = { items: [], total: 0 };
    const lawP = val('parking.law');
    const seoulP = s.region === 'seoul' ? val('parking.seoul') : null;
    let frac = 0;
    for (const u of planUses) {
      if (!u.area && !AP.isHousing(u.use)) continue;
      if (u.use === 'det') {
        const r = lawP.det; const a = num(u.area) || 0;
        const c = a <= r.base ? 0 : a <= r.first ? 1 : 1 + (a - r.first) / r.per;
        pk.items.push({ name: '단독주택', area: a, unit: `50㎡초과 1대 + 150㎡초과분 ${r.per}㎡당 1대`, count: round(c, 2) });
        frac += c;
      } else if (u.use === 'apt' || u.use === 'mh') {
        continue; // 아래에서 일괄 계산
      } else {
        const unit = (seoulP && seoulP[u.use]) || lawP[u.use] || lawP.other;
        const c = (num(u.area) || 0) / unit;
        pk.items.push({ name: AP.useByCode(u.use).name, area: num(u.area), unit: `${unit}㎡당 1대${seoulP && seoulP[u.use] ? ' (서울 조례)' : ''}`, count: round(c, 2) });
        frac += c;
      }
    }
    let total = Math.floor(frac) + (frac - Math.floor(frac) >= 0.5 ? 1 : 0);
    if (planUses.some((u) => u.use === 'apt' || u.use === 'mh')) {
      const hp = val('parking.housing');
      const units = num(p.units), excl = num(p.exclusiveTotal), small = num(p.smallUnits) || 0;
      if (units && excl) {
        const tier = s.region === 'seoul' ? 'special' : region && region.metro ? 'metro' : 'city';
        const [a85] = hp.tiers[tier];
        const avg = excl / units;
        const byArea = avg <= 85 ? excl / a85 : excl / hp.tiers[tier][1];
        const byUnit = (units - small) * hp.perUnit + small * hp.perSmallUnit;
        const c = Math.ceil(Math.max(byArea, byUnit));
        pk.items.push({ name: '공동주택', area: excl, unit: `전용합계 ${avg <= 85 ? a85 : hp.tiers[tier][1]}㎡당 1대 vs 세대당 1대(60㎡이하 0.7)`, count: c });
        total += c;
        if (tier === 'city') pk.notes = ['공동주택: 시 지역 기준 적용(군 지역은 완화) — 확인 필요'];
      } else out.warnings.push('공동주택 주차 산정을 위해 세대수와 전용면적 합계를 입력하세요.');
    }
    pk.total = total;
    out.parking = pk;

    /* ── 7. 조경 ──────────────────────────────────── */
    if (s.region === 'seoul' && siteArea) {
      const ls = val('landscape.seoul');
      if (siteArea >= ls.minSite) {
        const g = est.gfaTotal || 0;
        const step = ls.steps.find((x) => g >= x.gfa);
        out.landscape = { ratio: step.ratio, area: round(siteArea * step.ratio / 100), basis: '서울특별시 건축 조례' };
      } else out.landscape = { ratio: 0, area: 0, basis: '대지면적 200㎡ 미만 — 조경 의무 없음' };
    } else out.landscape = { basis: '해당 지자체 건축조례 확인 필요(통상 대지면적의 5~15%)' };

    /* ── 8. 건축물 분류 ───────────────────────────── */
    const mu = val('multiuse');
    const sumUses = (codes) => planUses.filter((u) => codes.includes(u.code || u.use)).reduce((a, u) => a + (num(u.area) || 0), 0);
    const muArea = sumUses(AP.MULTIUSE_USES), semiArea = sumUses(AP.SEMI_MULTIUSE_USES);
    const cls = {
      multiuse: muArea >= mu.multiArea || (est.floorsAbove || 0) >= mu.multiFloors,
      semi: semiArea >= mu.semiArea,
      special: !!p.special,
      muArea, semiArea,
    };
    if (cls.multiuse) cls.semi = false;
    cls.structEngineer = (est.floorsAbove || 0) >= val('struct.engineer').floors || cls.multiuse || cls.semi || cls.special;
    cls.energy = (est.gfaTotal || 0) >= val('energy').gfa;
    const pa = val('permit.authority');
    cls.metroPermit = region && region.metro && ((est.floorsAbove || 0) + (est.floorsBelow || 0) >= pa.floors || (est.gfaTotal || 0) >= pa.gfa);
    out.cls = cls;

    /* ── 9. 필요 인허가 · 심의 판정 ───────────────── */
    out.processes = this.evaluateProcesses(project, out, val);

    /* ── 10. 지역지구 유의사항 ────────────────────── */
    out.flagNotes = s.flags.map((f) => AP.flagById(f)).filter(Boolean);

    /* 적용된 조항과 버전 */
    out.applied = [...used].map((id) => L.resolve(project, id));
    return out;
  },

  evaluateProcesses(project, r, val) {
    const s = project.site, p = project.plan, est = r.scale, zone = r.zone, cls = r.cls;
    const res = {};
    const set = (id, status, reason) => { res[id] = { id, status, reason }; };
    const always = ['predesign', 'schematic', 'permitdesign', 'permit', 'detail', 'start', 'construction', 'completion'];
    always.forEach((id) => set(id, 'required', '기본 절차'));
    const permit = res.permit;
    if (cls.metroPermit) permit.reason = '특별시장·광역시장 허가 대상(21층 이상 또는 연면적 10만㎡ 이상)';
    if (cls.energy) permit.reason += ' · 에너지절약계획서 제출';

    // 지구단위계획
    if (s.flags.includes('dupa')) {
      if (s.dupaChange) set('dupa', 'required', '지구단위계획 변경 필요(사용자 지정)');
      else set('dupa', 'check', '지구단위계획구역 — 결정 내용 준수 시 변경 불필요');
    }
    // 개발행위
    const nonUrban = zone && ['녹지', '관리', '농림', '자연환경보전'].includes(zone.group);
    if (p.landChange) set('devact', 'required', '토지형질변경 수반(사용자 지정)');
    else if (nonUrban) set('devact', 'required', `${zone.name} — 개발행위허가(토지형질변경) 및 도시계획위원회 심의 가능성`);
    if (zone && r.siteArea) {
      const ds = val('devact.size');
      const lim = ds[zone.code] ?? ds[zone.group];
      if (lim && r.siteArea > lim) r.warnings.push(`대지면적이 개발행위허가 규모(${lim.toLocaleString()}㎡)를 초과 — 도시·군계획사업 또는 지구단위계획 등 검토`);
    }
    if (s.flags.includes('forest')) set('sanji', 'required', '산지 포함');
    if (s.flags.includes('farm') || /^(전|답|과수원|과)$/.test(s.landCategory || '')) set('nongji', 'required', '농지(지목 전·답·과) 또는 농업진흥지역');
    if (s.flags.includes('heritage')) set('heritage', 'required', '역사문화환경 보존지역 등');
    if (s.flags.includes('military') || s.flags.includes('aviation')) set('military', 'required', '군사시설 보호구역·비행안전구역 등');
    if (zone && r.siteArea) {
      const es = val('env.small');
      if (es[zone.code] && r.siteArea >= es[zone.code]) set('envsmall', 'required', `${zone.name} 사업면적 ${es[zone.code].toLocaleString()}㎡ 이상`);
    }
    const tr = val('traffic');
    if ((est.gfaTotal || 0) >= tr.checkGfa) set('traffic', 'check', `연면적 ${Math.round(est.gfaTotal).toLocaleString()}㎡ — 도시교통정비 촉진법 별표1 대상 여부 확인`);
    if (s.flags.includes('landscape')) set('landscape', 'required', '경관지구');
    else if (cls.multiuse || (est.floorsAbove || 0) >= 16) set('landscape', 'check', '대규모·고층 건축물 — 경관조례 심의 대상 여부 확인');
    const ug = val('underground');
    if (est.depth >= ug.full) set('underground', 'required', `굴착깊이 ${est.depth}m ≥ ${ug.full}m — 지하안전평가`);
    else if (est.depth >= ug.small) {
      set('underground', 'required', `굴착깊이 ${est.depth}m (${ug.small}~${ug.full}m) — 소규모 지하안전평가`);
      res.underground.duration = 8;
    }
    const fp = val('fire.pbd');
    const isApt = (p.uses || []).some((u) => u.use === 'apt');
    const totalFloors = (est.floorsAbove || 0) + (est.floorsBelow || 0);
    if ((!isApt && (est.gfaTotal || 0) >= fp.gfa) ||
        (isApt ? (est.floorsAbove >= fp.aptFloors || est.height >= fp.aptHeight) : (totalFloors >= fp.floors || est.height >= fp.height)) ||
        (p.uses || []).filter((u) => u.use === 'wh').reduce((a, u) => a + (num(u.area) || 0), 0) >= fp.warehouse)
      set('firepbd', 'required', '소방 성능위주설계 대상 규모');
    // 건축심의
    const reasons = [];
    if (cls.multiuse) reasons.push('다중이용 건축물');
    if (cls.special) reasons.push('특수구조 건축물');
    if ((est.floorsAbove || 0) >= 16) reasons.push('16층 이상');
    if (reasons.length) set('archreview', 'required', reasons.join(', '));
    else if (cls.semi) set('archreview', 'check', '준다중이용 건축물 — 조례상 심의 대상 여부 확인');
    if (s.region === 'seoul' && res.archreview) {
      const rs = val('review.seoul');
      if ((est.floorsAbove || 0) >= rs.cityFloors || (est.gfaTotal || 0) >= rs.cityGfa) res.archreview.reason += ' → 서울시 건축위원회';
      else res.archreview.reason += ' → 자치구 건축위원회';
    }
    // 구조 · 굴토
    if (cls.multiuse || cls.special) set('structreview', 'required', '다중이용·특수구조 건축물 구조안전 심의');
    else if (cls.semi) set('structreview', 'check', '준다중이용 — 구조안전 심의 대상 여부 확인');
    if (s.region === 'seoul') {
      const rs = val('review.seoul');
      if (est.floorsBelow >= rs.excavFloorsBelow || est.depth >= rs.excavDepth) set('excavreview', 'check', '지하 2층 이상 또는 굴착 10m 이상 — 굴토 심의 대상 여부 확인');
    } else if (est.depth >= 10) set('excavreview', 'check', '깊은 굴착 — 지자체 굴토 심의 여부 확인');

    // 공사기간
    res.construction.duration = AP.estimateConstructionWeeks(est.floorsAbove, est.floorsBelow);
    res.construction.reason = `지상 ${est.floorsAbove || 0}층 / 지하 ${est.floorsBelow || 0}층 기준 개략 산정`;

    return AP.PROCESSES.map((pr) => res[pr.id] || { id: pr.id, status: 'na', reason: '' });
  },
};
AP.num = num;
AP.round = round;
