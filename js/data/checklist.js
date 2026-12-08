/* 단계별 업무 체크리스트
 *
 * 단계(stage) = 일정표의 행위(AP.PROCESSES의 id). 일정에 포함된 단계만 체크리스트가 열린다.
 * 항목: { id, stage, title, basis, detail, verify, when(c) }
 *   when(c) → 'required'(필요) | 'check'(검토 필요) | null(해당 없음). 생략하면 항상 'required'.
 *   c = { r: 법규검토 결과, p: 프로젝트, proc(id), area(codes), flag(id), units }
 *   verify: 기준이 개략값 — 원문 확인 권장
 *
 * 단계별 항목은 이 파일에 계속 추가해 나간다. 화면에서 프로젝트별 항목을 직접 추가할 수도 있다.
 */
window.AP = window.AP || {};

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

  const items = [
    /* ── 사전 법규검토·대지분석 ── */
    { id: 'pre.landuse', stage: 'predesign', title: '토지이용계획확인서 발급·검토', basis: '토지이용규제 기본법 제10조' },
    { id: 'pre.records', stage: 'predesign', title: '지적도·토지대장·등기·건축물대장 확인', detail: '지목, 면적, 소유관계, 기존 건축물·위반건축물 여부' },
    { id: 'pre.survey', stage: 'predesign', title: '현황측량·경계측량', detail: '대지 경계, 고저차, 인접 도로 너비, 지장물' },
    { id: 'pre.road', stage: 'predesign', title: '접도 조건·건축선 확인', basis: '건축법 제44조, 제46조', detail: '도로 지정 여부(현황도로), 건축선 후퇴, 가각전제' },
    { id: 'pre.dupa', stage: 'predesign', title: '지구단위계획 결정도서 확인', basis: '국토계획법 제52조', detail: '획지·건축선·용도·높이·인센티브', when: (c) => (c.flag('dupa') ? R : null) },
    { id: 'pre.upper', stage: 'predesign', title: '상위계획·도시관리계획 확인(도시계획시설 저촉 등)', when: (c) => (c.flag('road') || c.flag('redevelop') ? R : C) },
    { id: 'pre.housing', stage: 'predesign', title: '주택건설사업계획승인 대상 여부', basis: '주택법 제15조', verify: true,
      detail: '공동주택 30세대(일부 50세대) 이상이면 건축허가가 아닌 사업계획승인 절차', when: (c) => (housing(c) ? (c.units >= 30 ? R : C) : null) },
    { id: 'pre.edu', stage: 'predesign', title: '교육환경보호구역 금지행위·시설 검토', basis: '교육환경 보호에 관한 법률 제9조', when: (c) => (c.flag('edu') ? R : null) },
    { id: 'pre.relic', stage: 'predesign', title: '매장유산 지표조사 대상 여부', basis: '매장유산 보호 및 조사에 관한 법률 제6조', verify: true,
      detail: '사업면적 3만㎡ 이상 의무, 그 미만도 유존지역이면 협의', when: (c) => (c.r.siteArea >= 30000 ? R : c.flag('heritage') ? C : null) },
    { id: 'pre.existing', stage: 'predesign', title: '기존 건축물 현황 조사(해체 필요 여부·석면)', when: () => C },
    { id: 'pre.report', stage: 'predesign', title: '법규 검토 보고서 작성·건축주 보고' },

    /* ── 계획설계 ── */
    { id: 'des.area', stage: 'schematic', title: '면적표(건폐율·용적률) 산정', detail: (c) => `적용 건폐율 ${c.r.density.bcr}% / 용적률 ${c.r.density.far}%` },
    { id: 'des.uses', stage: 'schematic', title: '용도 적합성 확인(용도지역 안 건축제한)', basis: '국토계획법 시행령 별표2~22' },
    { id: 'des.setback', stage: 'schematic', title: '건축선·대지 안의 공지', basis: '건축법 제46조, 제58조 / 건축조례' },
    { id: 'des.sunlight', stage: 'schematic', title: '정북방향 일조 사선', basis: '건축법 시행령 제86조', when: (c) => (c.r.height.applies ? R : null) },
    { id: 'des.height', stage: 'schematic', title: '높이 제한(고도지구·가로구역·비행안전구역)', basis: '건축법 제60조 / 도시관리계획',
      when: (c) => (c.r.height.limit != null || c.flag('altitude') || c.flag('aviation') || c.flag('military') ? R : C) },
    { id: 'des.stair', stage: 'schematic', title: '직통계단·피난계단·특별피난계단 계획', basis: '건축법 시행령 제34조, 제35조',
      detail: (c) => (sc(c).floorsAbove >= 11 || sc(c).floorsBelow >= 3 ? '11층 이상 또는 지하 3층 이하 → 특별피난계단' : sc(c).floorsAbove >= 5 || sc(c).floorsBelow >= 2 ? '5층 이상 또는 지하 2층 이하 → 피난계단' : '직통계단 보행거리 확인') },
    { id: 'des.elev', stage: 'schematic', title: '승용 승강기 계획', basis: '건축법 제64조', detail: '6층 이상 + 연면적 2천㎡ 이상',
      when: (c) => (sc(c).floorsAbove >= 6 && sc(c).gfaTotal >= 2000 ? R : null) },
    { id: 'des.emerelev', stage: 'schematic', title: '비상용 승강기 계획', basis: '건축법 제64조 제2항', detail: '높이 31m 초과', when: (c) => (sc(c).height > 31 ? R : null) },
    { id: 'des.refuge', stage: 'schematic', title: '피난안전구역(준초고층·초고층)', basis: '건축법 시행령 제34조', when: (c) => (sc(c).floorsAbove >= 30 || sc(c).height >= 120 ? R : null) },
    { id: 'des.openspace', stage: 'schematic', title: '공개공지 확보', basis: '건축법 제43조, 시행령 제27조의2',
      detail: '일반주거·준주거·상업·준공업지역의 문화집회·종교·판매·업무·숙박 등 바닥면적 5천㎡ 이상',
      when: (c) => (c.r.zone && ['R1G', 'R2G', 'R3G', 'RQ', 'CC', 'CG', 'CN', 'CD', 'IQ'].includes(c.r.zone.code) && c.area(['cul', 'rel', 'sale', 'off', 'hotel']) >= 5000 ? R : null) },
    { id: 'des.parking', stage: 'schematic', title: '주차 계획(대수·진출입·경사로·주차구획)', basis: '주차장법 제19조, 시행규칙 제6조',
      detail: (c) => (c.r.parking.items.length ? `법정 ${c.r.parking.total}대 이상` : '계획 용도 입력 시 산정') },
    { id: 'des.landscape', stage: 'schematic', title: '조경 계획', basis: '건축법 제42조 / 건축조례',
      detail: (c) => (c.r.landscape.area ? `대지면적의 ${c.r.landscape.ratio}% = ${c.r.landscape.area}㎡ 이상` : c.r.landscape.basis), when: (c) => (c.r.siteArea >= 200 ? R : null) },
    { id: 'des.multiuse', stage: 'schematic', title: '다중이용 건축물 구조·피난·방화 강화 기준', basis: '건축법 시행령 제2조 제17호 등', when: (c) => (c.r.cls.multiuse ? R : c.r.cls.semi ? C : null) },
    { id: 'des.crime', stage: 'schematic', title: '범죄예방 건축기준', basis: '건축법 제53조의2', verify: true,
      when: (c) => (c.r.planUses.some((u) => ['apt', 'mh', 'n1', 'n2', 'off', 'hotel', 'edu', 'wel'].includes(u.code)) ? C : null) },
    { id: 'des.disabled', stage: 'schematic', title: '장애인 등 편의시설 계획', basis: '장애인·노인·임산부 등의 편의증진 보장에 관한 법률 제7조',
      when: (c) => (c.r.planUses.some((u) => PUBLIC_USES.includes(u.code)) ? R : C) },
    { id: 'des.soil', stage: 'schematic', title: '지반조사(토질·기초)', basis: '건축물의 구조기준 등에 관한 규칙',
      when: (c) => (sc(c).depth >= 10 ? R : sc(c).floorsBelow > 0 || sc(c).floorsAbove >= 6 ? C : null) },
    { id: 'des.client', stage: 'schematic', title: '계획안 건축주 확정(사업성·면적 검토)' },

    /* ── 지구단위계획 결정(변경) ── */
    { id: 'dupa.proposal', stage: 'dupa', title: '입안 제안서·변경 도서 작성', basis: '국토계획법 제26조' },
    { id: 'dupa.consult', stage: 'dupa', title: '관계부서 사전 협의' },
    { id: 'dupa.public', stage: 'dupa', title: '주민 열람·공고(14일 이상)', basis: '국토계획법 제28조' },
    { id: 'dupa.committee', stage: 'dupa', title: '도시·건축공동위원회 심의', basis: '국토계획법 제30조' },
    { id: 'dupa.notice', stage: 'dupa', title: '결정 고시·지형도면 고시 확인' },

    /* ── 건축위원회 심의 ── */
    { id: 'arch.target', stage: 'archreview', title: '심의 대상·관할 위원회(시·구) 확인', detail: (c) => c.proc('archreview') === 'required' ? (c.r.processes.find((x) => x.id === 'archreview') || {}).reason : '' },
    { id: 'arch.schedule', stage: 'archreview', title: '심의 개최 일정·접수 마감일 확인' },
    { id: 'arch.preconsult', stage: 'archreview', title: '관계부서 사전 협의 의견 수렴(교통·경관·소방 등)' },
    { id: 'arch.docs', stage: 'archreview', title: '심의 신청서·심의도서 작성', detail: '설계개요, 배치·평면·입면·단면도, 조감도·투시도, 조경·외부공간, 주변 현황' },
    { id: 'arch.integrated', stage: 'archreview', title: '통합심의(교통·경관 등) 여부 결정', when: (c) => (c.proc('traffic') || c.proc('landscape') ? C : null) },
    { id: 'arch.present', stage: 'archreview', title: '심의 발표 자료 준비·발표' },
    { id: 'arch.result', stage: 'archreview', title: '심의 의결서 수령·조치계획서 제출' },

    /* ── 교통영향평가 ── */
    { id: 'trf.order', stage: 'traffic', title: '교통영향평가 대행자 선정·용역 계약' },
    { id: 'trf.survey', stage: 'traffic', title: '교통량 조사·현황 분석' },
    { id: 'trf.plan', stage: 'traffic', title: '진출입·주차·보행 동선 계획 반영' },
    { id: 'trf.submit', stage: 'traffic', title: '평가서 제출·교통영향평가 심의' },
    { id: 'trf.result', stage: 'traffic', title: '심의 결과 개선대책 반영·이행계획' },

    /* ── 경관심의 ── */
    { id: 'lsc.target', stage: 'landscape', title: '경관심의 대상 여부·관할 확인(경관조례)', basis: '경관법 제28조' },
    { id: 'lsc.sim', stage: 'landscape', title: '경관 시뮬레이션·조망 분석' },
    { id: 'lsc.design', stage: 'landscape', title: '색채·재료·야간경관 계획' },
    { id: 'lsc.result', stage: 'landscape', title: '심의 결과 반영' },

    /* ── 지하안전평가 ── */
    { id: 'ug.agency', stage: 'underground', title: '지하안전평가 전문기관 선정', basis: '지하안전관리에 관한 특별법' },
    { id: 'ug.soil', stage: 'underground', title: '지반조사·주변 지하시설물 조사' },
    { id: 'ug.report', stage: 'underground', title: '평가서 작성·승인기관 협의 요청' },
    { id: 'ug.result', stage: 'underground', title: '협의 결과 설계 반영' },
    { id: 'ug.after', stage: 'underground', title: '착공 후 지하안전조사 계획', when: (c) => (sc(c).depth >= 20 ? R : null) },

    /* ── 소방 성능위주설계 ── */
    { id: 'pbd.target', stage: 'firepbd', title: '성능위주설계 대상·소방서 사전 협의' },
    { id: 'pbd.sim', stage: 'firepbd', title: '화재·피난 시뮬레이션' },
    { id: 'pbd.submit', stage: 'firepbd', title: '성능위주설계 신고·평가단 심의' },
    { id: 'pbd.result', stage: 'firepbd', title: '평가 결과 설계 반영' },

    /* ── 개발행위 · 산지 · 농지 · 국가유산 · 군 · 환경 (공통 흐름) ── */
    ...['devact', 'sanji', 'nongji', 'heritage', 'military', 'envsmall'].flatMap((st) => [
      { id: `${st}.docs`, stage: st, title: '신청서·관련 도서 작성' },
      { id: `${st}.submit`, stage: st, title: '접수·협의 요청' },
      { id: `${st}.result`, stage: st, title: '결과(허가·협의 의견) 반영' },
    ]),
    { id: 'devact.committee', stage: 'devact', title: '도시계획위원회 심의 대상 여부', basis: '국토계획법 제59조', when: () => C },
    { id: 'heritage.criteria', stage: 'heritage', title: '현상변경 허용기준(구역별 높이·형태) 확인' },
    { id: 'envsmall.agency', stage: 'envsmall', title: '평가 대행자 선정', basis: '환경영향평가법' },

    /* ── 중간설계(허가도서) ── */
    { id: 'doc.drawings', stage: 'permitdesign', title: '기본설계도서(건축계획서·배치도·평면도·입면도·단면도)', basis: '건축법 시행규칙 별표2' },
    { id: 'doc.struct', stage: 'permitdesign', title: '구조도·구조계산서 / 구조안전 확인서', basis: '건축법 제48조, 시행령 제32조', verify: true,
      detail: '2층 이상, 연면적 200㎡ 이상, 높이 13m 이상 등', when: (c) => (sc(c).floorsAbove >= 2 || sc(c).gfaTotal >= 200 || sc(c).height >= 13 ? R : C) },
    { id: 'doc.seismic', stage: 'permitdesign', title: '내진설계·내진능력 공개', basis: '건축법 제48조의3', verify: true, when: (c) => (sc(c).floorsAbove >= 2 || sc(c).gfaTotal >= 200 ? R : null) },
    { id: 'doc.structeng', stage: 'permitdesign', title: '건축구조기술사 협력(서명·날인)', basis: '건축법 시행령 제91조의3', when: (c) => (c.r.cls.structEngineer ? R : null) },
    { id: 'doc.mep', stage: 'permitdesign', title: '건축설비(기계·전기) 기술사 협력', basis: '건축법 시행령 제91조의3', verify: true, when: (c) => (sc(c).gfaTotal >= 10000 ? R : null) },
    { id: 'doc.fire', stage: 'permitdesign', title: '소방설비도·소방시설 설계', basis: '건축법 시행규칙 별표2', when: (c) => (sc(c).gfaTotal >= 400 ? R : C) },
    { id: 'doc.energy', stage: 'permitdesign', title: '에너지절약계획서', basis: '녹색건축물 조성 지원법 제14조', when: (c) => (c.r.cls.energy ? R : null) },
    { id: 'doc.green', stage: 'permitdesign', title: '녹색건축·에너지효율등급·제로에너지건축물 인증 의무 여부', basis: '녹색건축물 조성 지원법', verify: true,
      when: (c) => (sc(c).gfaTotal >= 1000 || housing(c) ? C : null) },
    { id: 'doc.firecomp', stage: 'permitdesign', title: '방화구획', basis: '건축법 시행령 제46조', when: (c) => (sc(c).gfaTotal > 1000 ? R : null) },
    { id: 'doc.finish', stage: 'permitdesign', title: '내부·외벽 마감재료(난연 성능)', basis: '건축법 제52조, 시행령 제61조' },
    { id: 'doc.rain', stage: 'permitdesign', title: '빗물이용시설·우수유출 저감시설', basis: '물의 재이용 촉진 및 지원에 관한 법률 / 자연재해대책법', verify: true,
      when: (c) => ((c.r.density.maxBuildingArea || 0) >= 1000 || sc(c).gfaTotal >= 10000 ? C : null) },
    { id: 'doc.review', stage: 'permitdesign', title: '심의·평가 조치사항 도서 반영 확인', when: (c) => (['archreview', 'traffic', 'landscape', 'underground', 'firepbd'].some((x) => c.proc(x) === R) ? R : null) },

    /* ── 건축허가 ── */
    { id: 'pmt.app', stage: 'permit', title: '건축허가 신청서(세움터 전자 접수)', basis: '건축법 제11조, 시행규칙 제6조' },
    { id: 'pmt.owner', stage: 'permit', title: '대지 소유권·사용권 증명', basis: '건축법 시행규칙 제6조', detail: '토지 등기사항증명서, 토지사용승낙서, 공유자 동의' },
    { id: 'pmt.firedong', stage: 'permit', title: '소방 건축허가 동의', basis: '소방시설 설치 및 관리에 관한 법률 제6조', detail: '연면적 400㎡ 이상 등', when: (c) => (sc(c).gfaTotal >= 400 ? R : C) },
    { id: 'pmt.disabled', stage: 'permit', title: '장애인 편의시설 설치 적합성 확인', when: (c) => (c.r.planUses.some((u) => PUBLIC_USES.includes(u.code)) ? R : null) },
    { id: 'pmt.sewer', stage: 'permit', title: '하수도 협의(배수설비·개인하수처리시설)', basis: '하수도법 제27조, 제34조', when: () => C },
    { id: 'pmt.water', stage: 'permit', title: '상수도 급수 협의', when: () => C },
    { id: 'pmt.road', stage: 'permit', title: '도로 점용·연결 허가 협의', basis: '도로법 제52조, 제61조', when: () => C },
    { id: 'pmt.deemed', stage: 'permit', title: '의제 처리 인허가 목록 확인(개발행위·산지·농지 등)', basis: '건축법 제11조 제5항',
      when: (c) => (['devact', 'sanji', 'nongji'].some((x) => c.proc(x)) ? R : null) },
    { id: 'pmt.supplement', stage: 'permit', title: '부서별 보완 요청 대응', detail: '5. 협의·기록 탭에 보완 요청을 기록하면 미결 건수가 표시됩니다' },
    { id: 'pmt.fee', stage: 'permit', title: '등록면허세 납부·국민주택채권 매입', basis: '지방세법 / 주택도시기금법' },
    { id: 'pmt.issue', stage: 'permit', title: '허가서 수령·허가 조건 확인' },
    { id: 'pmt.validity', stage: 'permit', title: '착공 기한 관리(허가일부터 2년, 공장 3년)', basis: '건축법 제11조 제7항' },

    /* ── 실시설계 ── */
    { id: 'det.conditions', stage: 'detail', title: '허가 조건·협의 조건 설계 반영' },
    { id: 'det.struct', stage: 'detail', title: '구조 상세 설계·구조 도면' },
    { id: 'det.mep', stage: 'detail', title: '기계·전기·소방·통신 설계 조정' },
    { id: 'det.power', stage: 'detail', title: '전기 공급 협의(수전 용량·변전실·한전)', when: (c) => (sc(c).gfaTotal >= 3000 ? C : null) },
    { id: 'det.gas', stage: 'detail', title: '도시가스 공급 협의', when: (c) => (sc(c).gfaTotal >= 1000 ? C : null) },
    { id: 'det.spec', stage: 'detail', title: '시방서·내역서(물량 산출)' },
    { id: 'det.change', stage: 'detail', title: '허가 변경(설계변경) 필요 여부 검토', basis: '건축법 제16조', when: () => C },

    /* ── 구조안전 심의 / 굴토 심의 ── */
    { id: 'str.docs', stage: 'structreview', title: '구조 심의도서(구조계산서·구조도) 제출' },
    { id: 'str.result', stage: 'structreview', title: '심의 결과 반영' },
    { id: 'exc.docs', stage: 'excavreview', title: '흙막이·굴토 계획서 및 계측 계획' },
    { id: 'exc.adjacent', stage: 'excavreview', title: '인접 건축물·지하시설물 영향 검토' },
    { id: 'exc.result', stage: 'excavreview', title: '심의 결과 반영' },

    /* ── 착공신고 ── */
    { id: 'st.supervisor', stage: 'start', title: '공사감리자 지정·감리계약', basis: '건축법 제25조' },
    { id: 'st.contract', stage: 'start', title: '공사 도급계약' },
    { id: 'st.safety', stage: 'start', title: '안전관리계획서', basis: '건설기술 진흥법 제62조, 시행령 제98조', verify: true,
      detail: '10층 이상, 지하 10m 이상 굴착 등', when: (c) => (sc(c).floorsAbove >= 10 || sc(c).depth >= 10 ? R : null) },
    { id: 'st.hazard', stage: 'start', title: '유해위험방지계획서', basis: '산업안전보건법 제42조', verify: true,
      detail: '높이 31m 이상, 연면적 3만㎡ 이상, 굴착 10m 이상 등', when: (c) => (sc(c).height >= 31 || sc(c).gfaTotal >= 30000 || sc(c).depth >= 10 ? R : null) },
    { id: 'st.demolish', stage: 'start', title: '기존 건축물 해체 허가·신고 / 석면 조사', basis: '건축물관리법 제30조, 석면안전관리법', when: () => C },
    { id: 'st.telecom', stage: 'start', title: '정보통신 착공 전 설계도 확인', basis: '정보통신공사업법', verify: true, when: (c) => (sc(c).floorsAbove >= 6 || sc(c).gfaTotal >= 5000 ? C : null) },
    { id: 'st.fees', stage: 'start', title: '원인자부담금(상·하수도) 납부', basis: '하수도법 제61조, 수도법 제71조', when: () => C },
    { id: 'st.widefee', stage: 'start', title: '광역교통시설부담금', basis: '대도시권 광역교통 관리에 관한 특별법', verify: true, when: (c) => (housing(c) && c.units >= 20 ? C : null) },
    { id: 'st.report', stage: 'start', title: '착공신고서 제출(세움터)', basis: '건축법 제21조' },

    /* ── 공사 ── */
    { id: 'con.supervise', stage: 'construction', title: '감리 중간보고서(공정별)', basis: '건축법 제25조' },
    { id: 'con.change', stage: 'construction', title: '설계변경·경미한 변경 처리', basis: '건축법 제16조', when: () => C },
    { id: 'con.art', stage: 'construction', title: '건축물 미술작품 설치 심의·설치', basis: '문화예술진흥법 제9조', verify: true, when: (c) => (sc(c).gfaTotal >= 10000 ? R : null) },

    /* ── 사용승인 ── */
    { id: 'cmp.inspections', stage: 'completion', title: '관계기관 준공검사(소방 완공검사, 승강기, 전기·통신 사용전검사)' },
    { id: 'cmp.supervision', stage: 'completion', title: '감리완료보고서·공사완료도서' },
    { id: 'cmp.apply', stage: 'completion', title: '사용승인 신청(세움터)', basis: '건축법 제22조' },
    { id: 'cmp.ledger', stage: 'completion', title: '건축물대장 생성·보존등기' },
    { id: 'cmp.school', stage: 'completion', title: '학교용지부담금', basis: '학교용지 확보 등에 관한 특례법', verify: true, when: (c) => (housing(c) && c.units >= 100 ? C : null) },
    { id: 'cmp.devcharge', stage: 'completion', title: '개발부담금', basis: '개발이익 환수에 관한 법률', verify: true,
      when: (c) => (c.r.zone && ['녹지', '관리', '농림', '자연환경보전'].includes(c.r.zone.group) && c.r.siteArea >= 1650 ? C : null) },
    { id: 'cmp.trafficcharge', stage: 'completion', title: '교통유발부담금 대상 여부(사용승인 후 매년)', basis: '도시교통정비 촉진법 제36조', verify: true,
      when: (c) => (sc(c).gfaTotal >= 1000 && !(c.p.plan.uses || []).every((u) => AP.isHousing(u.use)) ? C : null) },

    /* ── 사전결정 ── */
    { id: 'pri.need', stage: 'prior', title: '사전결정 신청 필요성 검토(사업 리스크·토지 매입 전 확인 등)', basis: '건축법 제10조' },
    { id: 'pri.docs', stage: 'prior', title: '사전결정 신청서·간략 설계도서 작성', basis: '건축법 시행규칙 제4조' },
    { id: 'pri.deemed', stage: 'prior', title: '함께 의제받을 인허가(개발행위·산지·농지·하천점용) 결정', basis: '건축법 제10조 제6항', when: (c) => (['devact', 'sanji', 'nongji'].some((x) => c.proc(x)) ? R : C) },
    { id: 'pri.result', stage: 'prior', title: '사전결정 통지 수령·조건 확인' },
    { id: 'pri.deadline', stage: 'prior', title: '통지일부터 2년 이내 건축허가 신청(기한 관리)', basis: '건축법 제10조 제9항' },

    /* ── 도서별 세부 확인 (중간설계) ── */
    { id: 'drw.site', stage: 'permitdesign', title: '배치도 표기 확인', detail: '대지경계·건축선·인접대지 이격거리, 도로 너비·접도 길이, 주차구획·진출입, 조경·공개공지 위치, 정북 일조선, 지반 레벨' },
    { id: 'drw.area', stage: 'permitdesign', title: '면적표 확인', detail: '층별·용도별 바닥면적, 건축면적, 용적률 산정 연면적(지하·주차·피난안전구역 제외분), 건폐율·용적률 계산' },
    { id: 'drw.plan', stage: 'permitdesign', title: '평면도 표기 확인', detail: '실명·실면적, 방화구획선, 직통·피난계단 보행거리, 장애인 편의시설, 승강기, 주차 동선' },
    { id: 'drw.section', stage: 'permitdesign', title: '입면도·단면도 표기 확인', detail: '건축물 높이·층고·반자높이, 일조 사선, 지표면 산정, 외벽 마감재료(난연 등급), 지하 굴착 깊이' },
    { id: 'drw.consistency', stage: 'permitdesign', title: '도서 간 정합성(면적·높이·층수·주차대수)', detail: '설계개요·면적표·도면·구조·소방·에너지 도서의 수치 일치' },

    /* ── 심의도서 세부 (건축심의) ── */
    { id: 'drw.review', stage: 'archreview', title: '심의도서 구성 확인', detail: '설계개요, 대지 현황·주변 분석, 배치·평면·입면·단면, 조감도·투시도, 외부공간·조경, 교통·피난 동선, 관련 법규 검토표' },
    { id: 'arch.prev', stage: 'archreview', title: '이전 심의·지적사항 이행 여부(재심의 시)', when: () => C },
  ];
  AP.CHECK_ITEMS = items;
})();

/* 이전 버전(분류별) 사용자 추가 항목을 단계로 옮길 때 */
AP.LEGACY_CAT_STAGE = { doc: 'permitdesign', review: 'archreview', consult: 'permit', design: 'schematic', fee: 'permit', after: 'start' };
