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

    /* ── 1. 건폐율 · 용적률 — 적용 가능한 상한을 자동값으로, 사용자가 수정하면 그 값 ── */
    const d = {};
    const ords = AP.ordinances(s.region, s.sigungu);
    const urbanOrd = ords.find((o) => o.kind === 'urban');
    d.urbanOrdinance = urbanOrd ? urbanOrd.name : '';
    if (zone) {
      /* 용도지역 하나에 걸리는 상한 후보 — 적용값은 그중 가장 작은 값 */
      const ACT = { 주거: [70, 500], 상업: [90, 1500], 공업: [70, 400], 녹지: [20, 100], 농림: [20, 80], 자연환경보전: [20, 80] };
      const actCap = (z) => (z.code === 'MPL' ? [40, 100] : z.group === '관리' ? [20, 80] : ACT[z.group] || [null, null]);
      const dupaOn = s.flags.includes('dupa');
      const dB = dupaOn ? num(s.dupaBcr) : null, dF = dupaOn ? num(s.dupaFar) : null;
      const limits = (code) => {
        const z = AP.zoneByCode(code), lw = val('zoning.law')[code], [aB, aF] = actCap(z);
        let ob = null, of = null, os = null;
        if (s.region === 'seoul') {
          const t = val('zoning.seoul')[code];
          if (t) { ob = t.bcr; of = t.far; os = '서울특별시 도시계획 조례'; }
        }
        const cands = (k) => [
          { src: '국토계획법 제77·78조', short: '법률', v: k === 'bcr' ? aB : aF },
          { src: '국토계획법 시행령 제84·85조', short: '시행령', v: k === 'bcr' ? lw.bcr : lw.farMax },
          { src: os || '도시계획 조례', short: '조례', v: k === 'bcr' ? ob : of },
          { src: '지구단위계획', short: '지구단위', v: k === 'bcr' ? dB : dF },
        ].filter((c) => c.v != null);
        const pick = (k) => { const c = cands(k); const m = Math.min(...c.map((x) => x.v)); return { v: m, by: c.filter((x) => x.v === m).map((x) => x.short) }; };
        const b = pick('bcr'), f = pick('far');
        return { zone: code, name: z.name, group: z.group, actBcr: aB, actFar: aF, law: lw, ordBcr: ob, ordFar: of, ordSource: os,
          dupaBcr: dB, dupaFar: dF, bcr: b.v, far: f.v, bcrBy: b.by, farBy: f.by };
      };
      const main = limits(zone.code);
      d.lawBcr = main.law.bcr; d.lawFarMin = main.law.farMin; d.lawFarMax = main.law.farMax;
      d.ordBcr = main.ordBcr; d.ordFar = main.ordFar; d.ordSource = main.ordSource;
      const parts = (s.zones || []).filter((z) => AP.zoneByCode(z.zone) && num(z.area) > 0);
      let rows, mode = 'single', aBcr, aFar, aBasis, rawB = null, rawF = null;
      if (parts.length > 1) {
        rows = parts.map((z) => Object.assign(limits(z.zone), { area: num(z.area) }));
        const tot = rows.reduce((a, z) => a + z.area, 0);
        const sorted = rows.slice().sort((a, b) => a.area - b.area), smallest = sorted[0];
        const strip = !!s.stripCommercial && rows.some((z) => z.group === '상업');
        const th = strip ? 660 : 330;
        const green = rows.some((z) => z.group === '녹지');
        const greenExempt = green && smallest.group === '녹지' && smallest.area <= th && rows.filter((z) => z.group === '녹지').length === 1;
        mode = smallest.area <= th && !(green && !greenExempt) ? 'avg' : 'each';
        rows.forEach((z) => { z.maxBA = round(z.area * z.bcr / 100); z.maxGFA = round(z.area * z.far / 100); });
        rawB = rows.reduce((a, z) => a + z.bcr * z.area, 0) / tot; rawF = rows.reduce((a, z) => a + z.far * z.area, 0) / tot;
        aBcr = round(rawB, 2); aFar = round(rawF, 2);
        const list = rows.map((z) => `${z.name} ${z.area}㎡`).join(', ');
        if (mode === 'avg') {
          aBasis = `용도지역별 최소 상한의 면적 가중평균(국토계획법 제84조 제1항)`;
          out.notes.push(`대지가 ${list}에 걸칩니다. 가장 작은 부분(${smallest.name} ${smallest.area}㎡)이 ${th}㎡ 이하${strip ? '(도로변 띠 모양 상업지역 기준 660㎡)' : ''} — 건폐율·용적률은 각 부분 상한의 면적 가중평균, 그 밖의 건축 제한은 가장 넓은 부분의 용도지역 기준(국토계획법 제84조 제1항).`);
        } else {
          aBasis = '용도지역별 각각 적용 — 합계를 대지 전체로 환산(국토계획법 제84조)';
          out.notes.push(green && !greenExempt
            ? `대지가 녹지지역과 다른 용도지역에 걸칩니다(${list}). 각 부분에 해당 용도지역의 건폐율·용적률과 건축 제한을 각각 적용합니다(국토계획법 제84조 제3항). 표의 부분별 최대 규모를 넘지 않게 배치하세요.`
            : `대지가 ${list}에 걸치고 가장 작은 부분이 ${th}㎡를 넘습니다${strip ? '(도로변 띠 모양 상업지역 기준 660㎡)' : ''}. 가중평균이 아니라 각 부분에 해당 용도지역의 건폐율·용적률을 각각 적용합니다(국토계획법 제84조 제1항). 적용 %는 부분별 최대 규모 합계를 대지 전체로 환산한 값입니다.`);
        }
        if (s.flags.includes('altitude'))
          out.notes.push('대지 일부가 고도지구에 걸치면 건축물과 대지 전부에 고도지구 규정이 적용됩니다(국토계획법 제84조 제1항 단서).');
        d.threshold = th; d.strip = strip; d.hasCommercial = rows.some((z) => z.group === '상업');
      } else {
        rows = [Object.assign(main, { area: siteArea })];
        aBcr = main.bcr; aFar = main.far;
        const by = (a) => a.join('·');
        aBasis = `상한 중 최솟값 — 건폐율 ${by(main.bcrBy)}, 용적률 ${by(main.farBy)}`;
      }
      d.parts = rows; d.mode = mode;
      d.minBcr = aBcr; d.minFar = aFar;
      d.autoBcr = aBcr; d.autoFar = aFar; d.autoBasis = aBasis;
      // 사용자 수정값 (구버전 호환: site.ordBcr/ordFar)
      const uBcr = num(p.bcr) ?? num(s.ordBcr), uFar = num(p.far) ?? num(s.ordFar);
      d.bcr = uBcr ?? aBcr; d.far = uFar ?? aFar;
      d.userBcr = uBcr != null; d.userFar = uFar != null;
      d.basis = d.userBcr || d.userFar ? `사용자 수정 (자동값: ${aBasis})` : aBasis;
      if (!main.ordSource && !d.userBcr && !d.userFar)
        out.warnings.push(`${d.urbanOrdinance || '해당 시·군 도시계획조례'}의 건폐율·용적률이 DB에 없어 국토계획법 시행령 상한까지만 비교했습니다. 조례 값이 더 작으면 그 값으로 수정하세요.`);
      if (d.userBcr && d.bcr > aBcr) out.warnings.push(`입력한 건폐율 ${d.bcr}%가 법규 상한 중 최솟값 ${aBcr}%를 초과합니다(완화 근거 확인).`);
      if (d.userFar && d.far > aFar) out.warnings.push(`입력한 용적률 ${d.far}%가 법규 상한 중 최솟값 ${aFar}%를 초과합니다(완화 근거 확인).`);
      if (dupaOn && dB == null && dF == null)
        out.warnings.push('지구단위계획구역입니다. 결정도서의 건폐율·용적률을 01 대지 정보의 지구단위계획 칸에 입력하면 상한 후보에 포함됩니다.');
      if (dupaOn && (dB != null || dF != null))
        out.notes.push('지구단위계획 결정값을 상한 후보에 넣어 가장 작은 값을 적용했습니다. 인센티브로 조례보다 완화된 값이 결정된 경우에는 건폐율·용적률을 직접 수정하세요(국토계획법 제52조 제3항).');
      if (siteArea) {
        d.maxBuildingArea = round(siteArea * (d.userBcr ? d.bcr : rawB ?? d.bcr) / 100);
        d.maxGfaAbove = round(siteArea * (d.userFar ? d.far : rawF ?? d.far) / 100);
      }
    }
    out.density = d;

    /* ── 2. 계획 규모 — 최대 규모를 자동값으로, 사용자가 수정하면 그 값 ─────── */
    const est = {}, auto = {};
    const fh = num(p.floorHeight) ?? 3.3;
    // 높이 제한: 고도지구 등 입력값과 지구단위계획 결정 높이 중 작은 값
    const hCands = [num(s.heightLimit), s.flags.includes('dupa') ? num(s.dupaHeight) : null].filter((v) => v != null && v > 0);
    const hLimit = hCands.length ? Math.min(...hCands) : null;
    auto.floorHeight = 3.3;
    auto.floorsAbove = d.maxGfaAbove && d.maxBuildingArea ? Math.ceil(d.maxGfaAbove / d.maxBuildingArea - 1e-9) : null;
    if (auto.floorsAbove && hLimit) auto.floorsAbove = Math.min(auto.floorsAbove, Math.max(1, Math.floor(hLimit / fh)));
    est.floorsAbove = num(p.floorsAbove) ?? auto.floorsAbove;
    auto.height = est.floorsAbove ? round(est.floorsAbove * fh, 1) : null;
    if (auto.height && hLimit) auto.height = Math.min(auto.height, hLimit);
    est.height = num(p.height) ?? auto.height;
    auto.gfaAbove = d.maxGfaAbove != null ? round(Math.min(d.maxGfaAbove, est.floorsAbove && d.maxBuildingArea ? est.floorsAbove * d.maxBuildingArea : d.maxGfaAbove)) : null;
    est.gfaAbove = num(p.gfaAbove) ?? auto.gfaAbove;
    auto.floorsBelow = 0;
    est.floorsBelow = num(p.floorsBelow) ?? 0;
    auto.depth = est.floorsBelow ? round(est.floorsBelow * 3.6 + 1.5, 1) : 0;
    est.depth = num(p.depth) ?? auto.depth;
    auto.gfaTotal = est.gfaAbove != null ? round(est.gfaAbove + est.floorsBelow * (siteArea || 0) * 0.7) : null;
    est.gfaTotal = num(p.gfaTotal) ?? auto.gfaTotal;
    est.floorsAboveEstimated = num(p.floorsAbove) == null;
    est.heightEstimated = num(p.height) == null;
    est.gfaAboveEstimated = num(p.gfaAbove) == null;
    est.depthEstimated = num(p.depth) == null && est.floorsBelow > 0;
    est.gfaTotalEstimated = num(p.gfaTotal) == null;
    est.auto = auto;
    out.scale = est;
    const gfaAboveIn = num(p.gfaAbove);
    if (hLimit && est.height > hLimit) out.warnings.push(`건축물 높이 ${est.height}m가 높이 제한 ${hLimit}m를 초과합니다.`);

    // 계획안 적합성
    if (d.maxGfaAbove && gfaAboveIn != null && gfaAboveIn > d.maxGfaAbove)
      out.warnings.push(`계획 지상 연면적(${gfaAboveIn.toLocaleString()}㎡)이 허용 용적률 기준 ${d.maxGfaAbove.toLocaleString()}㎡를 초과합니다.`);

    /* ── 3. 건축 가능 용도 ────────────────────────── */
    out.uses = zone ? AP.USES.map((u) => ({ code: u.code, name: u.name, status: AP.useStatus(zone.code, u.code) })) : [];
    const planUses = (p.uses || []).filter((u) => u.use);
    const otherZones = (s.zones || []).map((z) => z.zone).filter((c) => zone && c !== zone.code && AP.zoneByCode(c));
    out.planUses = planUses.map((u) => {
      const st = zone ? AP.useStatus(zone.code, u.use) : '?';
      for (const c of otherZones) if (AP.useStatus(c, u.use) === 'X') out.notes.push(`계획 용도 '${AP.useByCode(u.use).name}'은(는) 대지 일부(${AP.zoneByCode(c).name})에서 불허 — 해당 부분 배치 확인.`);
      if (st === 'X') out.warnings.push(`계획 용도 '${AP.useByCode(u.use).name}'은(는) ${zone.name}에서 원칙적으로 건축할 수 없습니다.`);
      return { code: u.use, name: AP.useByCode(u.use).name, area: num(u.area) || 0, status: st };
    });
    if (zone && zone.code === 'R1G' && est.floorsAbove > 4 && planUses.some((u) => AP.isHousing(u.use)))
      out.notes.push('제1종일반주거지역은 4층 이하 주택 중심(아파트 불허) — 층수 제한 확인.');

    /* ── 4. 높이 · 일조 ───────────────────────────── */
    const h = {};
    // 정북 일조(건축법 제61조 제1항)는 전용·일반주거지역 안에 있는 부분에 적용 — 대지 일부만 걸려도 그 부분에는 적용
    const resParts = (s.zones || []).filter((z) => (AP.zoneByCode(z.zone) || {}).residential && num(z.area) > 0);
    if ((zone && zone.residential) || resParts.length) {
      const sl = val('sunlight');
      h.sunlight = sl;
      h.applies = true;
      if (!(zone && zone.residential)) { h.partial = resParts.map((z) => z.zone); out.notes.push(`대지 일부(${resParts.map((z) => AP.zoneByCode(z.zone).name).join(', ')})가 전용·일반주거지역 — 그 부분에 정북 일조 높이 제한 적용(건축법 제61조 제1항). 04 배치 계획은 칸마다 용도지역을 구분해 적용합니다.`); }
      const steps = [];
      const maxH = Math.max(est.height || 0, 30);
      for (let x = 3; x <= Math.min(maxH, 60); x += 3) steps.push({ h: x, d: x <= sl.h ? sl.near : round(x * sl.ratio, 2) });
      h.steps = steps;
      if (est.height) h.planSetback = est.height <= sl.h ? sl.near : round(est.height * sl.ratio, 2);
    } else h.applies = false;
    if (s.flags.includes('altitude')) h.altitude = num(s.heightLimit);
    if (hLimit != null) h.limit = hLimit;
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
      if (u.kind === 'offi') {
        // 오피스텔: 주차장법 시행령 별표1 — 주택건설기준 등에 관한 규정 제27조 제1항 방식(호실·전용면적)
        const hp = val('parking.housing'), n = num(u.units) || 0, ex = num(u.excl) || 0, sm = num(u.small) || 0;
        if (n && ex) {
          const tier = s.region === 'seoul' ? 'special' : region && region.metro ? 'metro' : 'city';
          const avg = ex / n, per = avg <= 85 ? hp.tiers[tier][0] : hp.tiers[tier][1];
          const c = Math.max(ex / per, (n - sm) * hp.perUnit + sm * hp.perSmallUnit);
          pk.items.push({ name: '오피스텔', area: num(u.area), unit: `호실 ${n}실 · 전용 ${round(ex, 1)}㎡ — 전용합계 ${per}㎡당 1대 vs 실당 1대(60㎡ 이하 0.7)`, count: round(c, 2) });
          frac += c;
        } else {
          const unit = (seoulP && seoulP.off) || lawP.off;
          const c = (num(u.area) || 0) / unit;
          pk.items.push({ name: '오피스텔(호실 미입력)', area: num(u.area), unit: `${unit}㎡당 1대 — 호실·전용면적을 넣으면 주택 기준으로 산정`, count: round(c, 2) });
          frac += c;
        }
        continue;
      }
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
    const always = ['predesign', 'schematic', 'permitdesign', 'permit', 'detail', 'tender', 'start', 'construction', 'completion', 'registration'];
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
    if (cls.multiuse || cls.metroPermit || (est.gfaTotal || 0) >= 10000 || ['녹지', '관리', '농림', '자연환경보전'].includes(zone && zone.group))
      set('prior', 'check', '대규모·심의 대상·비도시지역 — 허가 전 사전결정으로 건축 가능 여부 확인 검토(건축법 제10조)');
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

    // 재해영향평가 · 교육환경평가
    if ((r.siteArea || 0) >= 5000) set('disaster', 'check', `대지면적 ${Math.round(r.siteArea).toLocaleString()}㎡ — 소규모 재해영향평가 대상 여부 확인(자연재해대책법)`);
    if (s.flags.includes('edu')) {
      if ((est.floorsAbove || 0) >= 21 || (est.gfaTotal || 0) >= 100000) set('eduenv', 'required', '교육환경보호구역 안 21층 이상 또는 연면적 10만㎡ 이상');
    }
    // 주택건설사업계획승인
    const isHousingPlan = (p.uses || []).some((u) => u.use === 'apt' || u.use === 'mh');
    const units = num(p.units) || 0;
    if (isHousingPlan && units >= 30) set('housingplan', 'check', `공동주택 ${units}세대 — 주택법 사업계획승인 대상 여부 확인(30세대, 유형에 따라 50세대 이상). 대상이면 건축허가 행위를 제외`);
    else if (isHousingPlan && !units) set('housingplan', 'check', '공동주택 — 세대수를 입력하면 사업계획승인 대상 여부를 판단');
    // 해체 · 분양 · 유지관리
    if (p.demolish) set('demolition', 'required', '기존 건축물 해체(사용자 지정)');
    if (p.forSale) set('sale', 'required', '분양 예정(사용자 지정)');
    else if (isHousingPlan && units >= 30) set('sale', 'check', '공동주택 — 분양 시 입주자모집공고 승인');
    set('maintenance', 'check', '준공 후 업무 — 필요하면 일정에 포함');

    // 공사기간
    res.construction.duration = AP.estimateConstructionWeeks(est.floorsAbove, est.floorsBelow);
    res.construction.reason = `지상 ${est.floorsAbove || 0}층 / 지하 ${est.floorsBelow || 0}층 기준 개략 산정`;

    return AP.PROCESSES.map((pr) => res[pr.id] || { id: pr.id, status: 'na', reason: '' });
  },
};
AP.num = num;
AP.round = round;
