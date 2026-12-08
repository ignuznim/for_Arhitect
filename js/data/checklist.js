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
    /* ════ 초안 확장 (검토·수정 필요) ════ */

    /* ── 중간설계 (추가) ── */
    { id: 'doc.coord', stage: 'permitdesign', title: '협력 분야(구조·설비·전기·소방·조경) 도면 조정 회의' },
    { id: 'doc.sewer', stage: 'permitdesign', title: '오수·우수 배수 계획(정화조·오수량 산정)', basis: '하수도법 제34조', when: () => C },
    { id: 'doc.landscape', stage: 'permitdesign', title: '조경 설계도서', when: (c) => (c.r.siteArea >= 200 ? R : null) },

    /* ── 건축허가 (추가) ── */
    { id: 'pmt.precheck', stage: 'permit', title: '접수 전 담당 부서 사전 검토(쟁점·보완 예상 사항)', when: () => C },
    { id: 'pmt.agency', stage: 'permit', title: '건축허가 업무 대행(현장조사) 일정 확인', when: () => C },

    /* ── 실시설계 (추가) ── */
    { id: 'det.detail', stage: 'detail', title: '상세도(방수·단열·창호·외장) 작성' },
    { id: 'det.finish', stage: 'detail', title: '마감 재료 선정·샘플 승인' },
    { id: 'det.energy', stage: 'detail', title: '에너지절약계획서 이행 확인(단열·창호 성능)', when: (c) => (c.r.cls.energy ? R : null) },
    { id: 'det.green', stage: 'detail', title: '녹색건축·에너지효율등급 예비인증', verify: true, when: (c) => (sc(c).gfaTotal >= 1000 || housing(c) ? C : null) },
    { id: 'det.telecom', stage: 'detail', title: '정보통신 설계(구내통신·방송공동수신)', when: () => C },
    { id: 'det.check', stage: 'detail', title: '설계도서 최종 검토·도서 간 정합성' },

    /* ── 구조안전 심의 (추가) ── */
    { id: 'str.target', stage: 'structreview', title: '심의 대상·관할(지자체 건축위원회 구조 분과) 확인' },
    { id: 'str.check', stage: 'structreview', title: '구조계산서 제3자 검토(필요 시)', when: () => C },

    /* ── 굴토 심의 (추가) ── */
    { id: 'exc.soil', stage: 'excavreview', title: '지반조사 결과·지하수위 반영' },
    { id: 'exc.monitor', stage: 'excavreview', title: '계측 관리 계획(경사계·지하수위계·균열계)' },

    /* ── 사전 법규검토·대지분석 (추가) ── */
    { id: 'pre.contract', stage: 'predesign', title: '설계 계약·업무 범위 확정', basis: '건축사법 제19조의3', detail: '설계·감리 범위, 협력 용역(구조·설비·조경·인테리어), 대가, 성과품, 일정' },
    { id: 'pre.brief', stage: 'predesign', title: '건축주 요구사항 정리(프로그램·예산·일정)' },
    { id: 'pre.visit', stage: 'predesign', title: '현장 답사', detail: '주변 건물 높이·용도, 일조·조망, 소음, 지형·옹벽, 수목, 진입 동선' },
    { id: 'pre.infra', stage: 'predesign', title: '기반시설 현황(상하수도·가스·전기·통신 인입 가능 여부)' },
    { id: 'pre.sewerzone', stage: 'predesign', title: '하수처리구역 여부(개인하수처리시설 필요 여부)', basis: '하수도법 제34조', when: () => C },
    { id: 'pre.hazard', stage: 'predesign', title: '재해 위험 확인(침수흔적·급경사지·자연재해위험지구)', when: () => C },
    { id: 'pre.price', stage: 'predesign', title: '공시지가·주변 시세(사업성 기초 자료)', when: () => C },

    /* ── 계획설계 (추가) ── */
    { id: 'des.alts', stage: 'schematic', title: '배치·매스 대안 비교(2~3안)' },
    { id: 'des.basement', stage: 'schematic', title: '지하층 계획(지하층 정의·용적률 산입 제외 확인)', basis: '건축법 제2조 제1항 제5호', when: (c) => (sc(c).floorsBelow > 0 ? R : null) },
    { id: 'des.daylight', stage: 'schematic', title: '공동주택 채광·인동간격', basis: '건축법 시행령 제86조 제3항', when: (c) => (housing(c) ? R : null) },
    { id: 'des.housingstd', stage: 'schematic', title: '주택건설기준 등에 관한 규정 적용(부대·복리시설)', basis: '주택건설기준 등에 관한 규정', verify: true, when: (c) => (housing(c) && c.units >= 30 ? R : null) },
    { id: 'des.neighbor', stage: 'schematic', title: '인접 대지 영향(일조·조망·사생활) 검토', when: () => C },
    { id: 'des.waste', stage: 'schematic', title: '생활폐기물 보관시설·반출 동선', when: () => C },
    { id: 'des.cost', stage: 'schematic', title: '개략 공사비 산정·예산 확인' },
    { id: 'des.consult', stage: 'schematic', title: '인허가 부서 사전 협의(쟁점 사항)', when: () => C },

    /* ── 지구단위계획 (추가) ── */
    { id: 'dupa.incentive', stage: 'dupa', title: '용적률 인센티브(공공기여·공개공지 등) 산정', when: () => C },
    { id: 'dupa.reflect', stage: 'dupa', title: '결정 내용(건축선·높이·용도·색채) 설계 반영' },

    /* ── 건축심의 (추가) ── */
    { id: 'arch.advice', stage: 'archreview', title: '심의 전 사전 자문·컨설팅(지자체 운영 시)', when: () => C },
    { id: 'arch.reflect', stage: 'archreview', title: '조치 결과 허가도서 반영 확인' },

    /* ── 교통영향평가 (추가) ── */
    { id: 'trf.target', stage: 'traffic', title: '평가 대상·규모 확인(도시교통정비 촉진법 시행령 별표1)', basis: '도시교통정비 촉진법 제34조', verify: true },
    { id: 'trf.consult', stage: 'traffic', title: '도로관리청·경찰서 협의(진출입구·교차로)' },

    /* ── 경관심의 (추가) ── */
    { id: 'lsc.docs', stage: 'landscape', title: '경관 계획서·심의도서 작성' },

    /* ── 지하안전평가 (추가) ── */
    { id: 'ug.target', stage: 'underground', title: '평가 구분 확인(굴착 10m 이상 소규모, 20m 이상 지하안전평가)', basis: '지하안전관리에 관한 특별법 제14조, 제23조', verify: true },

    /* ── 소방 성능위주설계 (추가) ── */
    { id: 'pbd.docs', stage: 'firepbd', title: '성능위주설계 신고서·설계도서 작성' },
    { id: 'pbd.reflect', stage: 'firepbd', title: '건축허가 동의 시 평가 결과 반영 확인' },

    /* ── 개발행위 (추가) ── */
    { id: 'devact.infra', stage: 'devact', title: '기반시설(진입도로·상하수도) 설치 계획', basis: '국토계획법 제58조' },
    { id: 'devact.slope', stage: 'devact', title: '절·성토, 옹벽·사면 안정, 배수 계획' },
    { id: 'devact.bond', stage: 'devact', title: '이행보증금 예치', basis: '국토계획법 제60조', when: () => C },
    { id: 'devact.done', stage: 'devact', title: '개발행위 준공검사', basis: '국토계획법 제62조' },

    /* ── 산지전용 (추가) ── */
    { id: 'sanji.survey', stage: 'sanji', title: '산지 경사도·입목축적·표고 조사', basis: '산지관리법 시행령 별표4', verify: true },
    { id: 'sanji.fee', stage: 'sanji', title: '대체산림자원조성비 납부', basis: '산지관리법 제19조' },
    { id: 'sanji.recover', stage: 'sanji', title: '복구비 예치·복구 설계', basis: '산지관리법 제38조' },

    /* ── 농지전용 (추가) ── */
    { id: 'nongji.zone', stage: 'nongji', title: '농업진흥지역 행위 제한 확인', basis: '농지법 제32조' },
    { id: 'nongji.fee', stage: 'nongji', title: '농지보전부담금 납부', basis: '농지법 제38조' },

    /* ── 국가유산 (추가) ── */
    { id: 'heritage.relic', stage: 'heritage', title: '매장유산 지표조사·입회조사', when: () => C },
    { id: 'heritage.committee', stage: 'heritage', title: '문화유산위원회 심의', when: () => C },

    /* ── 군사시설 (추가) ── */
    { id: 'military.zone', stage: 'military', title: '보호구역 구분(통제·제한)·위임고도 확인', basis: '군사기지 및 군사시설 보호법 제13조' },
    { id: 'military.agency', stage: 'military', title: '관할 부대 협의 의견 확인' },

    /* ── 소규모 환경영향평가 (추가) ── */
    { id: 'envsmall.survey', stage: 'envsmall', title: '현황 조사(대기·수질·소음·생태)' },
    { id: 'envsmall.measures', stage: 'envsmall', title: '저감 방안 설계 반영' },

    /* ── 소규모 재해영향평가 ── */
    { id: 'dis.target', stage: 'disaster', title: '평가 대상 여부 확인', basis: '자연재해대책법 제4조, 시행령 별표1', verify: true },
    { id: 'dis.agency', stage: 'disaster', title: '평가 대행자 선정' },
    { id: 'dis.report', stage: 'disaster', title: '평가서 작성(우수유출 저감·사면 안정)' },
    { id: 'dis.consult', stage: 'disaster', title: '협의·심의' },
    { id: 'dis.result', stage: 'disaster', title: '협의 결과 설계 반영' },

    /* ── 교육환경평가 ── */
    { id: 'edu.target', stage: 'eduenv', title: '평가 대상 확인(교육환경보호구역 안 21층 이상 또는 연면적 10만㎡ 이상)', basis: '교육환경 보호에 관한 법률 제6조', verify: true },
    { id: 'edu.report', stage: 'eduenv', title: '평가서 작성(일조·소음·통학 안전)' },
    { id: 'edu.submit', stage: 'eduenv', title: '교육감 승인 신청·심의' },
    { id: 'edu.result', stage: 'eduenv', title: '승인 조건 설계 반영' },

    /* ── 주택건설사업계획승인 ── */
    { id: 'hsp.target', stage: 'housingplan', title: '사업계획승인 대상 확정(30세대·50세대 기준)', basis: '주택법 제15조, 시행령 제27조', verify: true },
    { id: 'hsp.std', stage: 'housingplan', title: '주택건설기준 규정 적용 확인(부대·복리시설, 소음, 배치)' },
    { id: 'hsp.docs', stage: 'housingplan', title: '사업계획승인 신청서·도서 작성', basis: '주택법 시행규칙 제12조', verify: true },
    { id: 'hsp.integrated', stage: 'housingplan', title: '통합심의(건축·경관·교통 등) 여부', basis: '주택법 제18조', when: () => C },
    { id: 'hsp.deemed', stage: 'housingplan', title: '의제 인허가(건축허가 등) 목록 확인', basis: '주택법 제19조' },
    { id: 'hsp.condition', stage: 'housingplan', title: '승인 조건 이행 계획' },
    { id: 'hsp.start', stage: 'housingplan', title: '공사 착수 기한 관리(승인 후 5년 이내)', basis: '주택법 제16조', verify: true },

    /* ── 시공사 선정·도급계약 ── */
    { id: 'tnd.method', stage: 'tender', title: '발주 방식 결정(일괄·분리 발주, CM)' },
    { id: 'tnd.docs', stage: 'tender', title: '입찰 도서 준비(도면·시방서·내역서·현장설명서)' },
    { id: 'tnd.qna', stage: 'tender', title: '현장설명·질의응답' },
    { id: 'tnd.eval', stage: 'tender', title: '견적 비교·VE 검토·시공사 선정' },
    { id: 'tnd.license', stage: 'tender', title: '시공자 자격 확인(건설업 등록 대상 공사)', basis: '건축법 제41조, 건설산업기본법 제41조', verify: true },
    { id: 'st.contract', stage: 'tender', title: '공사 도급계약(공기·지체상금·하자담보·보증)' },

    /* ── 기존 건축물 해체 ── */
    { id: 'dem.asbestos', stage: 'demolition', title: '석면 조사·석면 해체 신고', basis: '석면안전관리법 제24조, 산업안전보건법 제119조', verify: true },
    { id: 'dem.plan', stage: 'demolition', title: '해체계획서 작성·검토', basis: '건축물관리법 제30조' },
    { id: 'dem.permit', stage: 'demolition', title: '해체허가 신청 또는 해체신고', basis: '건축물관리법 제30조', detail: '규모·높이·주변 여건에 따라 허가 또는 신고' },
    { id: 'dem.supervisor', stage: 'demolition', title: '해체공사 감리자 지정(허가 대상)', basis: '건축물관리법 제31조' },
    { id: 'dem.utility', stage: 'demolition', title: '전기·가스·수도 차단, 인접 건축물 사전 조사' },
    { id: 'dem.waste', stage: 'demolition', title: '건설폐기물 처리 계획·배출 신고', basis: '건설폐기물의 재활용촉진에 관한 법률' },
    { id: 'dem.lost', stage: 'demolition', title: '멸실신고(해체 후 30일 이내)', basis: '건축물관리법 제34조' },

    /* ── 착공신고 (추가) ── */
    { id: 'st.firestart', stage: 'start', title: '소방시설공사 착공신고', basis: '소방시설공사업법 제13조' },
    { id: 'st.temp', stage: 'start', title: '공사용 가설건축물(현장사무소) 축조신고', basis: '건축법 제20조', when: () => C },
    { id: 'st.roaduse', stage: 'start', title: '공사용 도로점용 허가', basis: '도로법 제61조', when: () => C },
    { id: 'st.dust', stage: 'start', title: '비산먼지 발생사업 신고·특정공사 사전신고(소음·진동)', basis: '대기환경보전법 제43조, 소음·진동관리법 제22조', verify: true },
    { id: 'st.waste', stage: 'start', title: '건설폐기물 처리 계획 신고', basis: '건설폐기물의 재활용촉진에 관한 법률', verify: true },
    { id: 'st.quality', stage: 'start', title: '품질관리계획·품질시험계획', basis: '건설기술 진흥법 제55조', verify: true, when: () => C },
    { id: 'st.neighbor', stage: 'start', title: '인접 건축물 사전 조사·주민 안내' },
    { id: 'st.insurance', stage: 'start', title: '공사보험·보증서(계약·선급·하자) 확인' },

    /* ── 공사 (추가) ── */
    { id: 'con.meeting', stage: 'construction', title: '정기 공정회의·회의록(협의·기록 탭에 기록)' },
    { id: 'con.shop', stage: 'construction', title: '시공상세도 검토·승인' },
    { id: 'con.material', stage: 'construction', title: '주요 자재 승인(창호·단열·마감재 시험성적서)' },
    { id: 'con.firecheck', stage: 'construction', title: '내화구조·방화구획·마감재료 시공 확인(성적서 보관)', basis: '건축법 제52조의4', verify: true },
    { id: 'con.inspect', stage: 'construction', title: '공정별 감리 확인(기초·골조·방수·단열)', basis: '건축법 시행령 제19조', verify: true },
    { id: 'con.monitor', stage: 'construction', title: '흙막이 계측 관리', when: (c) => (sc(c).depth >= 10 ? R : null) },
    { id: 'con.ugsurvey', stage: 'construction', title: '착공 후 지하안전조사', basis: '지하안전관리에 관한 특별법 제18조', when: (c) => (c.proc('underground') ? R : null) },
    { id: 'con.mep', stage: 'construction', title: '설비·전기 시험(수압·절연·시운전)' },
    { id: 'con.landscape', stage: 'construction', title: '조경 시공·식재', when: (c) => (c.r.siteArea >= 200 ? R : null) },
    { id: 'con.asbuilt', stage: 'construction', title: '공사 중 변경 사항 정리(사용승인 전 일괄 신고 대상 확인)', basis: '건축법 제16조 제2항' },

    /* ── 사용승인 (추가) ── */
    { id: 'cmp.conditions', stage: 'completion', title: '허가·심의·협의 조건 이행 확인' },
    { id: 'cmp.elev', stage: 'completion', title: '승강기 완성검사', basis: '승강기 안전관리법 제28조', when: (c) => (sc(c).floorsAbove >= 6 ? R : C) },
    { id: 'cmp.firedone', stage: 'completion', title: '소방시설 완공검사', basis: '소방시설공사업법 제14조' },
    { id: 'cmp.disabled', stage: 'completion', title: '장애인 편의시설 설치 확인', when: (c) => (c.r.planUses.some((u) => PUBLIC_USES.includes(u.code)) ? R : null) },
    { id: 'cmp.green', stage: 'completion', title: '녹색건축·에너지효율등급·제로에너지 본인증(의무 대상)', verify: true, when: (c) => (sc(c).gfaTotal >= 1000 || housing(c) ? C : null) },
    { id: 'cmp.infra', stage: 'completion', title: '기부채납·도로·하수 시설 준공', when: () => C },
    { id: 'cmp.inspector', stage: 'completion', title: '사용승인 현장조사·검사(업무대행 건축사)', basis: '건축법 제27조' },
    { id: 'cmp.address', stage: 'completion', title: '도로명주소(건물번호) 부여 신청', basis: '도로명주소법 제11조', verify: true },

    /* ── 건축물대장·보존등기·취득세 ── */
    { id: 'cmp.ledger', stage: 'registration', title: '건축물대장 생성 확인(표제부·전유부)' },
    { id: 'reg.tax', stage: 'registration', title: '취득세 신고·납부(사용승인일부터 60일 이내)', basis: '지방세법 제20조', verify: true },
    { id: 'reg.register', stage: 'registration', title: '소유권 보존등기' },
    { id: 'reg.collective', stage: 'registration', title: '집합건축물 구분 등기·대지권 등기', when: (c) => (housing(c) || c.p.plan.forSale ? C : null) },
    { id: 'reg.handover', stage: 'registration', title: '준공도서·유지관리 자료 인계(건축주·관리주체)' },

    /* ── 분양 ── */
    { id: 'sale.target', stage: 'sale', title: '분양신고 대상 확인(분양 바닥면적 3천㎡ 이상, 오피스텔 30실 이상 등)', basis: '건축물의 분양에 관한 법률 제3조', verify: true, when: (c) => (housing(c) && c.units >= 30 ? null : R) },
    { id: 'sale.trust', stage: 'sale', title: '신탁계약 또는 분양보증', basis: '건축물의 분양에 관한 법률 제4조', when: (c) => (housing(c) && c.units >= 30 ? null : R) },
    { id: 'sale.report', stage: 'sale', title: '분양신고(착공신고 후)', basis: '건축물의 분양에 관한 법률 제5조', when: (c) => (housing(c) && c.units >= 30 ? null : R) },
    { id: 'sale.housing', stage: 'sale', title: '입주자모집공고 승인·분양보증', basis: '주택법 제54조, 주택공급에 관한 규칙', verify: true, when: (c) => (housing(c) && c.units >= 30 ? R : null) },
    { id: 'sale.ad', stage: 'sale', title: '분양 광고 표시 사항·견본주택 설치 신고', when: () => C },
    { id: 'sale.contract', stage: 'sale', title: '분양계약서·설계변경 시 수분양자 동의 관리' },

    /* ── 유지관리·하자보수 ── */
    { id: 'mnt.warranty', stage: 'maintenance', title: '하자담보책임기간·하자보수보증 관리', basis: '건설산업기본법 제28조 / 공동주택관리법 제36조', verify: true },
    { id: 'mnt.inspection', stage: 'maintenance', title: '건축물 정기점검(다중이용·연면적 3천㎡ 이상 등)', basis: '건축물관리법 제13조', verify: true, when: (c) => (c.r.cls.multiuse || sc(c).gfaTotal >= 3000 ? R : C) },
    { id: 'mnt.fire', stage: 'maintenance', title: '소방시설 자체점검', basis: '소방시설 설치 및 관리에 관한 법률 제22조' },
    { id: 'mnt.elev', stage: 'maintenance', title: '승강기 정기검사·자체점검', basis: '승강기 안전관리법', when: (c) => (sc(c).floorsAbove >= 6 ? R : C) },
    { id: 'mnt.manual', stage: 'maintenance', title: '건축물관리계획 수립·관리', basis: '건축물관리법 제11조', verify: true, when: () => C },
    { id: 'mnt.oneyear', stage: 'maintenance', title: '준공 1년 점검·하자 접수 정리' },
  ];
  AP.CHECK_ITEMS = items;
})();

/* 이전 버전(분류별) 사용자 추가 항목을 단계로 옮길 때 */
AP.LEGACY_CAT_STAGE = { doc: 'permitdesign', review: 'archreview', consult: 'permit', design: 'schematic', fee: 'permit', after: 'start' };
