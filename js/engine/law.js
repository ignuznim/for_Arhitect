/* 법규 버전 선택
 *  - 'latest' 모드: 오늘 날짜 기준 시행 중인 최신 버전
 *  - 'fixed'  모드: 프로젝트 기준일(예: 건축허가 신청일)에 시행 중이던 버전 (종전 규정 적용)
 *  - 조항별 고정(pins): 특정 조항만 지정 버전으로 고정 (경과규정·특례 적용 등)
 */
window.AP = window.AP || {};

AP.Law = {
  baseDate(project) {
    return project.law.mode === 'fixed' && project.law.baseDate ? project.law.baseDate : AP.today();
  },

  versionsOf(ruleId) {
    const rule = AP.ruleById(ruleId);
    if (!rule) return [];
    const user = (AP.Store.userVersions()[ruleId] || []).map((v) => Object.assign({ user: true }, v));
    return rule.versions.concat(user).slice().sort((a, b) => (a.from || '') < (b.from || '') ? -1 : (a.from || '') > (b.from || '') ? 1 : 0);
  },

  /* 기준일에 시행 중인 버전 */
  versionAt(ruleId, date) {
    const vs = this.versionsOf(ruleId);
    let pick = null;
    for (const v of vs) if (!v.from || v.from <= date) pick = v;
    return pick || vs[0] || null;
  },

  resolve(project, ruleId) {
    const rule = AP.ruleById(ruleId);
    if (!rule) return null;
    const base = this.baseDate(project);
    const pinKey = project.law.pins && project.law.pins[ruleId];
    const vs = this.versionsOf(ruleId);
    let version = pinKey ? vs.find((v) => v.key === pinKey) : null;
    const pinned = !!version;
    if (!version) version = this.versionAt(ruleId, base);
    const current = this.versionAt(ruleId, AP.today());
    const future = vs.filter((v) => v.from && v.from > AP.today());
    return {
      rule, version, pinned, baseDate: base,
      current,
      isCurrent: current && version && current.key === version.key,
      upcoming: future, // 시행 예정 개정
    };
  },

  value(project, ruleId) {
    const r = this.resolve(project, ruleId);
    return r && r.version ? r.version.value : null;
  },

  /* 프로젝트에 실제 적용되는 조항 목록 (지역 조례 포함) */
  applicableRules(project) {
    const region = project.site.region;
    return AP.RULES.filter((r) => r.scope === 'national' || r.scope === region);
  },

  /* 국가법령정보센터 조회 결과와 비교: DB 기준일(또는 사용자 확인일) 이후 시행된 개정이 있으면 경고 */
  staleness(rule, lawInfo) {
    if (!lawInfo || !lawInfo.efYd) return null;
    const checked = AP.Store.checked()[rule.id] || AP.DB_BASELINE;
    const ef = lawInfo.efYd;
    return { efYd: ef, checked, stale: ef > checked, future: ef > AP.today() };
  },
};

AP.fmtDate = (s) => {
  if (!s) return '';
  const t = String(s).replace(/[^0-9]/g, '');
  if (t.length === 8) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  return s;
};
