/* 건축허가 체크리스트 항목
 * when(c) → 'required'(필요) | 'check'(검토 필요) | null(해당 없음)
 * c = { r: 법규검토 결과, p: 프로젝트, proc(id): 인허가 판정, area(codes): 용도 면적 합, flag(id), units }
 * task: 기한을 연계할 일정 행위 id, at: 'start' | 'end'
 * verify: 기준 수치가 개략값이므로 원문 확인 권장
 */
window.AP = window.AP || {};

AP.CHECK_CATS = [
  { id: 'doc',     name: '허가 신청 도서' },
  { id: 'review',  name: '심의·평가 결과 반영' },
  { id: 'consult', name: '관계기관 협의·의제' },
  { id: 'design',  name: '설계 기준 검토' },
  { id: 'fee',     name: '부담금·비용' },
  { id: 'after',   name: '허가 후 · 착공 전' },
];

AP.CHECK_STATUS = [
  { id: 'todo',  name: '미착수' },
  { id: 'doing', name: '진행중' },
  { id: 'done',  name: '완료' },
  { id: 'skip',  name: '해당없음' },
];

(() => {
  const R = 'required', C = 'check';
  const sc = (c) => c.r.scale;
  const housing = (c) => (c.p.plan.uses || []).some((u) => u.use === 'apt' || u.use === 'mh');
  const PUBLIC_USES = ['n1', 'n2', 'cul', 'rel', 'sale', 'med', 'edu', 'wel', 'sport', 'off', 'hotel', 'apt', 'mh'];

  AP.CHECK_ITEMS = [
    /* ── 허가 신청 도서 ── */
    { id: 'doc.app', cat: 'doc', title: '건축허가 신청서 (세움터 전자 접수)', basis: '건축법 제11조, 시행규칙 제6조', task: 'permit', at: 'start', when: () => R },
    { id: 'doc.owner', cat: 'doc', title: '대지 소유권·사용권 증명', basis: '건축법 시행규칙 제6조',
      detail: '토지 등기사항증명서, 타인 소유 토지는 토지사용승낙서. 공유지분·건축물 동의 요건 확인', task: 'permit', at: 'start', when: () => R },
    { id: 'doc.drawings', cat: 'doc', title: '기본설계도서 (건축계획서·배치도·평면도·입면도·단면도)', basis: '건축법 시행규칙 별표2', task: 'permit', at: 'start', when: () => R },
    { id: 'doc.struct', cat: 'doc', title: '구조도·구조계산서 / 구조안전 확인서', basis: '건축법 제48조, 시행령 제32조', verify: true,
      detail: '2층 이상, 연면적 200㎡ 이상, 높이 13m 이상 등', task: 'permit', at: 'start',
      when: (c) => (sc(c).floorsAbove >= 2 || sc(c).gfaTotal >= 200 || sc(c).height >= 13 ? R : C) },
    { id: 'doc.seismic', cat: 'doc', title: '내진능력 공개', basis: '건축법 제48조의3', verify: true, task: 'permit', at: 'start',
      when: (c) => (sc(c).floorsAbove >= 2 || sc(c).gfaTotal >= 200 ? R : null) },
    { id: 'doc.structeng', cat: 'doc', title: '건축구조기술사 협력(서명·날인)', basis: '건축법 시행령 제91조의3', task: 'permit', at: 'start',
      detail: '6층 이상, 다중이용·준다중이용, 특수구조 등', when: (c) => (c.r.cls.structEngineer ? R : null) },
    { id: 'doc.mep', cat: 'doc', title: '건축설비(기계·전기) 기술사 협력', basis: '건축법 시행령 제91조의3', verify: true, task: 'permit', at: 'start',
      detail: '연면적 1만㎡ 이상 등', when: (c) => (sc(c).gfaTotal >= 10000 ? R : null) },
    { id: 'doc.fire', cat: 'doc', title: '소방설비도·소방시설 설계', basis: '건축법 시행규칙 별표2', task: 'permit', at: 'start',
      when: (c) => (sc(c).gfaTotal >= 400 ? R : C) },
    { id: 'doc.energy', cat: 'doc', title: '에너지절약계획서', basis: '녹색건축물 조성 지원법 제14조', task: 'permit', at: 'start',
      when: (c) => (c.r.cls.energy ? R : null) },
    { id: 'doc.green', cat: 'doc', title: '녹색건축·에너지효율등급·제로에너지건축물 인증 의무 여부', basis: '녹색건축물 조성 지원법', verify: true, task: 'permit', at: 'start',
      detail: '공공건축물 및 일정 규모 이상 공동주택 등 의무 대상 확인', when: (c) => (sc(c).gfaTotal >= 1000 || housing(c) ? C : null) },
    { id: 'doc.soil', cat: 'doc', title: '지반조사 보고서(토질·기초)', basis: '건축물의 구조기준 등에 관한 규칙', task: 'permit', at: 'start',
      when: (c) => (sc(c).depth >= 10 ? R : sc(c).floorsBelow > 0 || sc(c).floorsAbove >= 6 ? C : null) },

    /* ── 관계기관 협의 · 의제 ── */
    { id: 'con.firedong', cat: 'consult', title: '소방 건축허가 동의', basis: '소방시설 설치 및 관리에 관한 법률 제6조', task: 'permit', at: 'end',
      detail: '연면적 400㎡ 이상 등 동의 대상', when: (c) => (sc(c).gfaTotal >= 400 ? R : C) },
    { id: 'con.housing', cat: 'consult', title: '주택건설사업계획승인 대상 여부', basis: '주택법 제15조', verify: true, task: 'permit', at: 'start',
      detail: '공동주택 30세대(일부 50세대) 이상이면 건축허가가 아닌 사업계획승인 절차', when: (c) => (housing(c) ? (c.units >= 30 ? R : C) : null) },
    { id: 'con.disabled', cat: 'consult', title: '장애인 등 편의시설 설치 적합성 확인', basis: '장애인·노인·임산부 등의 편의증진 보장에 관한 법률 제7조', task: 'permit', at: 'end',
      when: (c) => (c.r.planUses.some((u) => PUBLIC_USES.includes(u.code)) ? R : C) },
    { id: 'con.edu', cat: 'consult', title: '교육환경보호구역 금지행위·시설 검토', basis: '교육환경 보호에 관한 법률 제9조', task: 'permit', at: 'start',
      when: (c) => (c.flag('edu') ? R : null) },
    { id: 'con.relic', cat: 'consult', title: '매장유산 지표조사', basis: '매장유산 보호 및 조사에 관한 법률 제6조', verify: true, task: 'permit', at: 'start',
      detail: '사업면적 3만㎡ 이상 의무, 그 미만도 유존지역이면 협의', when: (c) => (c.r.siteArea >= 30000 ? R : c.flag('heritage') ? C : null) },
    { id: 'con.sewer', cat: 'consult', title: '하수도 — 배수설비 설치 / 개인하수처리시설', basis: '하수도법 제27조, 제34조', task: 'permit', at: 'end',
      detail: '공공하수처리구역 안·밖 여부 확인', when: () => C },
    { id: 'con.water', cat: 'consult', title: '상수도 급수공사 협의', basis: '수도법·지자체 급수조례', task: 'permit', at: 'end', when: () => C },
    { id: 'con.road', cat: 'consult', title: '도로 점용·연결 허가(차량 출입구, 공사 중 점용)', basis: '도로법 제52조, 제61조', task: 'permit', at: 'end', when: () => C },
    { id: 'con.power', cat: 'consult', title: '전기 공급 협의(수전 용량·변전실·한전 협의)', basis: '전기사업법', task: 'detail', at: 'start',
      when: (c) => (sc(c).gfaTotal >= 3000 ? C : null) },
    { id: 'con.telecom', cat: 'consult', title: '구내 정보통신설비 설계·착공 전 설계도 확인', basis: '정보통신공사업법', verify: true, task: 'start', at: 'start',
      when: (c) => (sc(c).floorsAbove >= 6 || sc(c).gfaTotal >= 5000 ? C : null) },
    { id: 'con.gas', cat: 'consult', title: '도시가스 공급 협의', basis: '도시가스사업법', task: 'detail', at: 'start', when: (c) => (sc(c).gfaTotal >= 1000 ? C : null) },

    /* ── 설계 기준 검토 ── */
    { id: 'des.setback', cat: 'design', title: '건축선·대지 안의 공지', basis: '건축법 제46조, 제58조 / 건축조례', task: 'permit', at: 'start', when: () => R },
    { id: 'des.sunlight', cat: 'design', title: '정북방향 일조 사선', basis: '건축법 시행령 제86조', task: 'permit', at: 'start',
      when: (c) => (c.r.height.applies ? R : null) },
    { id: 'des.height', cat: 'design', title: '높이 제한(고도지구·가로구역·비행안전구역)', basis: '건축법 제60조 / 도시관리계획', task: 'permit', at: 'start',
      when: (c) => (c.r.height.limit != null || c.flag('altitude') || c.flag('aviation') || c.flag('military') ? R : C) },
    { id: 'des.stair', cat: 'design', title: '직통계단·피난계단·특별피난계단', basis: '건축법 시행령 제34조, 제35조', task: 'permit', at: 'start',
      detail: (c) => (sc(c).floorsAbove >= 11 || sc(c).floorsBelow >= 3 ? '11층 이상 또는 지하 3층 이하 → 특별피난계단' : sc(c).floorsAbove >= 5 || sc(c).floorsBelow >= 2 ? '5층 이상 또는 지하 2층 이하 → 피난계단' : '직통계단 보행거리 확인'),
      when: () => R },
    { id: 'des.elev', cat: 'design', title: '승용 승강기 설치', basis: '건축법 제64조', task: 'permit', at: 'start',
      detail: '6층 이상 + 연면적 2천㎡ 이상', when: (c) => (sc(c).floorsAbove >= 6 && sc(c).gfaTotal >= 2000 ? R : null) },
    { id: 'des.emerelev', cat: 'design', title: '비상용 승강기 설치', basis: '건축법 제64조 제2항', task: 'permit', at: 'start',
      detail: '높이 31m 초과', when: (c) => (sc(c).height > 31 ? R : null) },
    { id: 'des.firecomp', cat: 'design', title: '방화구획', basis: '건축법 시행령 제46조', task: 'permit', at: 'start',
      detail: '연면적 1천㎡ 초과', when: (c) => (sc(c).gfaTotal > 1000 ? R : null) },
    { id: 'des.finish', cat: 'design', title: '내부 마감재료·외벽 마감재료(난연 성능)', basis: '건축법 제52조, 시행령 제61조', task: 'permit', at: 'start', when: () => R },
    { id: 'des.refuge', cat: 'design', title: '피난안전구역(준초고층·초고층)', basis: '건축법 시행령 제34조', task: 'permit', at: 'start',
      when: (c) => (sc(c).floorsAbove >= 30 || sc(c).height >= 120 ? R : null) },
    { id: 'des.openspace', cat: 'design', title: '공개공지 확보', basis: '건축법 제43조, 시행령 제27조의2', task: 'permit', at: 'start',
      detail: '일반주거·준주거·상업·준공업지역의 문화집회·종교·판매·업무·숙박 등 바닥면적 5천㎡ 이상',
      when: (c) => (c.r.zone && ['R1G', 'R2G', 'R3G', 'RQ', 'CC', 'CG', 'CN', 'CD', 'IQ'].includes(c.r.zone.code) && c.area(['cul', 'rel', 'sale', 'off', 'hotel']) >= 5000 ? R : null) },
    { id: 'des.parking', cat: 'design', title: '부설주차장 대수·구조(차로·경사로·주차구획)', basis: '주차장법 제19조, 시행규칙 제6조', task: 'permit', at: 'start',
      detail: (c) => (c.r.parking.items.length ? `법정 ${c.r.parking.total}대 이상` : '계획 용도 입력 시 산정'), when: () => R },
    { id: 'des.landscape', cat: 'design', title: '조경 면적·식재 기준', basis: '건축법 제42조 / 건축조례', task: 'permit', at: 'start',
      detail: (c) => (c.r.landscape.area ? `대지면적의 ${c.r.landscape.ratio}% = ${c.r.landscape.area}㎡ 이상` : c.r.landscape.basis),
      when: (c) => (c.r.siteArea >= 200 ? R : null) },
    { id: 'des.multiuse', cat: 'design', title: '다중이용 건축물 구조·피난·방화 강화 기준', basis: '건축법 시행령 제2조 제17호 등', task: 'permit', at: 'start',
      when: (c) => (c.r.cls.multiuse ? R : c.r.cls.semi ? C : null) },
    { id: 'des.crime', cat: 'design', title: '범죄예방 건축기준', basis: '건축법 제53조의2', verify: true, task: 'permit', at: 'start',
      when: (c) => (c.r.planUses.some((u) => ['apt', 'mh', 'n1', 'n2', 'off', 'hotel', 'edu', 'wel'].includes(u.code)) ? C : null) },
    { id: 'des.art', cat: 'design', title: '건축물 미술작품 설치', basis: '문화예술진흥법 제9조', verify: true, task: 'construction', at: 'end',
      detail: '연면적 1만㎡ 이상 등 — 건축비용의 일정 비율', when: (c) => (sc(c).gfaTotal >= 10000 ? R : null) },
    { id: 'des.rain', cat: 'design', title: '빗물이용시설·우수유출 저감시설', basis: '물의 재이용 촉진 및 지원에 관한 법률 / 자연재해대책법', verify: true, task: 'permit', at: 'start',
      when: (c) => ((c.r.density.maxBuildingArea || 0) >= 1000 || sc(c).gfaTotal >= 10000 ? C : null) },

    /* ── 부담금 · 비용 ── */
    { id: 'fee.license', cat: 'fee', title: '등록면허세·국민주택채권 매입', basis: '지방세법 / 주택도시기금법', task: 'permit', at: 'end', when: () => R },
    { id: 'fee.sewer', cat: 'fee', title: '하수도 원인자부담금', basis: '하수도법 제61조', task: 'start', at: 'start', when: () => C },
    { id: 'fee.water', cat: 'fee', title: '상수도 원인자부담금', basis: '수도법 제71조', task: 'start', at: 'start', when: () => C },
    { id: 'fee.wide', cat: 'fee', title: '광역교통시설부담금', basis: '대도시권 광역교통 관리에 관한 특별법', verify: true, task: 'start', at: 'start',
      when: (c) => (housing(c) && c.units >= 20 && c.r.region && c.r.region.metro ? C : housing(c) && c.units >= 20 ? C : null) },
    { id: 'fee.school', cat: 'fee', title: '학교용지부담금', basis: '학교용지 확보 등에 관한 특례법', verify: true, task: 'completion', at: 'start',
      when: (c) => (housing(c) && c.units >= 100 ? C : null) },
    { id: 'fee.devcharge', cat: 'fee', title: '개발부담금', basis: '개발이익 환수에 관한 법률', verify: true, task: 'completion', at: 'end',
      when: (c) => (c.r.zone && ['녹지', '관리', '농림', '자연환경보전'].includes(c.r.zone.group) && c.r.siteArea >= 1650 ? C : null) },
    { id: 'fee.trafficcharge', cat: 'fee', title: '교통유발부담금(사용승인 후 매년)', basis: '도시교통정비 촉진법 제36조', verify: true, task: 'completion', at: 'end',
      when: (c) => (sc(c).gfaTotal >= 1000 && !(c.p.plan.uses || []).every((u) => AP.isHousing(u.use)) ? C : null) },

    /* ── 허가 후 · 착공 전 ── */
    { id: 'aft.conditions', cat: 'after', title: '허가 조건·협의 조건 이행 계획', basis: '건축허가서', task: 'detail', at: 'start', when: () => R },
    { id: 'aft.validity', cat: 'after', title: '착공 기한 관리(허가일부터 2년, 공장 3년)', basis: '건축법 제11조 제7항', task: 'permit', at: 'end', when: () => R },
    { id: 'aft.supervisor', cat: 'after', title: '공사감리자 지정·감리계약', basis: '건축법 제25조', task: 'start', at: 'start', when: () => R },
    { id: 'aft.safety', cat: 'after', title: '안전관리계획서', basis: '건설기술 진흥법 제62조, 시행령 제98조', verify: true, task: 'start', at: 'start',
      detail: '10층 이상, 지하 10m 이상 굴착 등', when: (c) => (sc(c).floorsAbove >= 10 || sc(c).depth >= 10 ? R : null) },
    { id: 'aft.hazard', cat: 'after', title: '유해위험방지계획서', basis: '산업안전보건법 제42조', verify: true, task: 'start', at: 'start',
      detail: '높이 31m 이상, 연면적 3만㎡ 이상, 굴착 10m 이상 등', when: (c) => (sc(c).height >= 31 || sc(c).gfaTotal >= 30000 || sc(c).depth >= 10 ? R : null) },
    { id: 'aft.demolish', cat: 'after', title: '기존 건축물 해체 허가·신고 / 석면 조사', basis: '건축물관리법 제30조, 석면안전관리법', task: 'start', at: 'start', when: () => C },
    { id: 'aft.start', cat: 'after', title: '착공신고(공사·감리 계약서, 설계도서 등)', basis: '건축법 제21조', task: 'start', at: 'start', when: () => R },
  ];
})();
