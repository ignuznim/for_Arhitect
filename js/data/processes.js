/* 인허가·설계·공사 행위 카탈로그 (개략 일정용)
 * duration: 기본 소요기간(주), deps: 선행 행위(완료 후 시작, FS 관계)
 * phase: 단계 구분 — 일정표 색상/그룹에 사용
 * 실제 필요 여부는 engine/review.js 의 evaluateProcesses()가 법규 검토 결과로 판정한다. */
window.AP = window.AP || {};

AP.PHASES = {
  design: { name: '설계', color: '#4b6a8c' },
  review: { name: '심의·평가', color: '#c2833a' },
  permit: { name: '인허가', color: '#a8473e' },
  build:  { name: '공사', color: '#4e7d5b' },
  custom: { name: '사용자 추가', color: '#6e6a91' },
};

AP.PROCESSES = [
  { id: 'predesign', name: '사전 법규검토·대지분석', phase: 'design', duration: 2, deps: [] },
  { id: 'dupa',      name: '지구단위계획 결정(변경)', phase: 'review', duration: 26, deps: ['predesign'],
    desc: '지구단위계획 수립·변경 입안, 주민열람, 도시·건축공동위원회 심의, 결정고시' },
  { id: 'schematic', name: '계획설계',               phase: 'design', duration: 6, deps: ['predesign'] },
  { id: 'devact',    name: '개발행위허가(도시계획위원회 심의)', phase: 'review', duration: 8, deps: ['schematic'],
    desc: '토지형질변경 등. 건축허가 시 의제처리 가능하나 심의는 선행' },
  { id: 'sanji',     name: '산지전용허가 협의',       phase: 'review', duration: 8, deps: ['schematic'] },
  { id: 'nongji',    name: '농지전용허가 협의',       phase: 'review', duration: 6, deps: ['schematic'] },
  { id: 'heritage',  name: '국가유산 현상변경 허가',  phase: 'review', duration: 8, deps: ['schematic'] },
  { id: 'military',  name: '군사시설 보호구역 협의',  phase: 'review', duration: 6, deps: ['schematic'] },
  { id: 'envsmall',  name: '소규모 환경영향평가',     phase: 'review', duration: 12, deps: ['schematic'] },
  { id: 'traffic',   name: '교통영향평가',            phase: 'review', duration: 12, deps: ['schematic'] },
  { id: 'landscape', name: '경관심의',                phase: 'review', duration: 6, deps: ['schematic'] },
  { id: 'underground', name: '지하안전평가',          phase: 'review', duration: 14, deps: ['schematic'],
    desc: '평가서 작성 및 협의(소규모는 기간 단축)' },
  { id: 'firepbd',   name: '소방 성능위주설계 평가',  phase: 'review', duration: 8, deps: ['schematic'] },
  { id: 'archreview', name: '건축위원회 심의(건축심의)', phase: 'review', duration: 8, deps: ['schematic', 'prior', 'traffic', 'landscape', 'dupa'],
    desc: '지자체에 따라 교통·경관 등과 통합심의 가능' },
  { id: 'prior',     name: '사전결정 신청(건축 가능 여부)', phase: 'permit', duration: 5, deps: ['schematic'],
    desc: '건축허가 전에 건축 가능 여부·규모를 미리 결정받는 절차(건축법 제10조)' },
  { id: 'disaster',  name: '소규모 재해영향평가',     phase: 'review', duration: 8, deps: ['schematic'],
    desc: '자연재해대책법 — 일정 규모 이상 개발사업의 재해 영향(우수유출·사면) 협의' },
  { id: 'eduenv',    name: '교육환경평가',            phase: 'review', duration: 8, deps: ['schematic'],
    desc: '교육환경보호구역 안 대규모 건축물 — 교육감 승인' },
  { id: 'permitdesign', name: '중간설계(허가도서 작성)', phase: 'design', duration: 6, deps: ['schematic'] },
  { id: 'permit',    name: '건축허가(관계기관 협의 포함)', phase: 'permit', duration: 6,
    deps: ['permitdesign', 'prior', 'devact', 'sanji', 'nongji', 'heritage', 'military', 'envsmall', 'disaster', 'eduenv', 'underground', 'firepbd', 'archreview', 'dupa'],
    desc: '소방 건축허가 동의, 에너지절약계획서 등 협의 포함' },
  { id: 'housingplan', name: '주택건설사업계획승인', phase: 'permit', duration: 10,
    deps: ['permitdesign', 'prior', 'devact', 'sanji', 'nongji', 'heritage', 'military', 'envsmall', 'disaster', 'eduenv', 'underground', 'firepbd', 'archreview', 'dupa'],
    desc: '주택법 제15조 — 대상이면 건축허가 대신 사업계획승인(건축허가 등 의제). 해당 시 건축허가 행위는 제외' },
  { id: 'detail',    name: '실시설계',                phase: 'design', duration: 14, deps: ['permit', 'housingplan'] },
  { id: 'structreview', name: '구조안전 심의',        phase: 'review', duration: 4, deps: ['detail'] },
  { id: 'excavreview',  name: '굴토 심의',            phase: 'review', duration: 4, deps: ['detail'] },
  { id: 'tender',    name: '시공사 선정·도급계약',    phase: 'build',  duration: 4, deps: ['detail'] },
  { id: 'demolition', name: '기존 건축물 해체(허가·신고·공사)', phase: 'permit', duration: 6, deps: ['permit', 'housingplan'],
    desc: '건축물관리법 제30조 — 해체허가 또는 해체신고, 석면 조사, 멸실신고' },
  { id: 'start',     name: '착공신고',                phase: 'permit', duration: 2, deps: ['detail', 'structreview', 'excavreview', 'tender', 'demolition'] },
  { id: 'sale',      name: '분양(분양신고·입주자모집)', phase: 'permit', duration: 4, deps: ['start'],
    desc: '건축물의 분양에 관한 법률 / 주택공급에 관한 규칙' },
  { id: 'construction', name: '공사',                 phase: 'build',  duration: 52, deps: ['start'] },
  { id: 'completion', name: '사용승인',               phase: 'permit', duration: 4, deps: ['construction'] },
  { id: 'registration', name: '건축물대장·보존등기·취득세', phase: 'permit', duration: 3, deps: ['completion'] },
  { id: 'maintenance', name: '유지관리·하자보수(준공 후)', phase: 'build', duration: 52, deps: ['registration'],
    desc: '하자담보책임, 정기점검, 소방·승강기 점검 — 기본은 일정에서 제외' },
];
AP.processById = (id) => AP.PROCESSES.find((p) => p.id === id);

/* 공사기간 개략 산정(주): 기본 12주 + 지하층당 6주 + 지상층당 3주 */
AP.estimateConstructionWeeks = (floorsAbove, floorsBelow) => {
  const a = Math.max(0, +floorsAbove || 0), b = Math.max(0, +floorsBelow || 0);
  if (!a && !b) return 52;
  return Math.round(12 + b * 6 + a * 3);
};
