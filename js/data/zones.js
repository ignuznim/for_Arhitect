/* 용도지역 · 지역지구구역 · 건축물 용도 기초 데이터
 * 수치는 법규 DB(rules.js)에서 버전별로 관리하고, 여기에는 분류 정보만 둔다. */
window.AP = window.AP || {};

AP.ZONES = [
  { code: 'R1E', name: '제1종전용주거지역', group: '주거', residential: true },
  { code: 'R2E', name: '제2종전용주거지역', group: '주거', residential: true },
  { code: 'R1G', name: '제1종일반주거지역', group: '주거', residential: true },
  { code: 'R2G', name: '제2종일반주거지역', group: '주거', residential: true },
  { code: 'R3G', name: '제3종일반주거지역', group: '주거', residential: true },
  { code: 'RQ',  name: '준주거지역',       group: '주거', residential: false },
  { code: 'CC',  name: '중심상업지역',     group: '상업' },
  { code: 'CG',  name: '일반상업지역',     group: '상업' },
  { code: 'CN',  name: '근린상업지역',     group: '상업' },
  { code: 'CD',  name: '유통상업지역',     group: '상업' },
  { code: 'IE',  name: '전용공업지역',     group: '공업' },
  { code: 'IG',  name: '일반공업지역',     group: '공업' },
  { code: 'IQ',  name: '준공업지역',       group: '공업' },
  { code: 'GP',  name: '보전녹지지역',     group: '녹지' },
  { code: 'GS',  name: '생산녹지지역',     group: '녹지' },
  { code: 'GN',  name: '자연녹지지역',     group: '녹지' },
  { code: 'MP',  name: '보전관리지역',     group: '관리' },
  { code: 'MS',  name: '생산관리지역',     group: '관리' },
  { code: 'MPL', name: '계획관리지역',     group: '관리' },
  { code: 'AG',  name: '농림지역',         group: '농림' },
  { code: 'NC',  name: '자연환경보전지역', group: '자연환경보전' },
];
AP.zoneByCode = (c) => AP.ZONES.find((z) => z.code === c);

/* 건축물 용도 (건축법 시행령 별표1 기준 주요 용도로 단순화) */
AP.USES = [
  { code: 'det',   name: '단독주택' },
  { code: 'mh',    name: '공동주택(연립·다세대)' },
  { code: 'apt',   name: '공동주택(아파트)' },
  { code: 'n1',    name: '제1종 근린생활시설' },
  { code: 'n2',    name: '제2종 근린생활시설' },
  { code: 'cul',   name: '문화 및 집회시설' },
  { code: 'rel',   name: '종교시설' },
  { code: 'sale',  name: '판매시설' },
  { code: 'med',   name: '의료시설' },
  { code: 'edu',   name: '교육연구시설' },
  { code: 'wel',   name: '노유자시설' },
  { code: 'sport', name: '운동시설' },
  { code: 'off',   name: '업무시설' },
  { code: 'hotel', name: '숙박시설' },
  { code: 'ent',   name: '위락시설' },
  { code: 'fac',   name: '공장' },
  { code: 'wh',    name: '창고시설' },
  { code: 'car',   name: '자동차 관련 시설' },
  { code: 'comm',  name: '방송통신시설' },
];
AP.useByCode = (c) => AP.USES.find((u) => u.code === c);
AP.isHousing = (c) => c === 'det' || c === 'mh' || c === 'apt';

/* 다중이용 · 준다중이용 건축물 판정용 (건축법 시행령 제2조 제17호, 제17호의2 — 단순화) */
AP.MULTIUSE_USES = ['cul', 'rel', 'sale', 'med', 'hotel'];
AP.SEMI_MULTIUSE_USES = ['cul', 'rel', 'sale', 'med', 'hotel', 'edu', 'wel', 'sport', 'ent'];

/* 지역·지구·구역 등 (토지이용계획 확인 항목). keywords는 토지이용계획 조회 결과 문자열 매칭용 */
AP.FLAGS = [
  { id: 'dupa',      name: '지구단위계획구역',          keywords: ['지구단위계획'],
    note: '지구단위계획 결정도서의 건폐율·용적률·높이·용도·건축선 등이 우선 적용됨. 결정도서 확인 필수.' },
  { id: 'altitude',  name: '고도지구',                  keywords: ['고도지구'],
    note: '도시관리계획으로 정한 최고높이 이하로 제한.' },
  { id: 'landscape', name: '경관지구',                  keywords: ['경관지구'],
    note: '조례에 따른 건폐율·높이·규모·형태 제한 및 경관심의 대상 여부 확인.' },
  { id: 'fireproof', name: '방화지구',                  keywords: ['방화지구'],
    note: '주요구조부 및 외벽 내화구조 의무(건축법 제51조).' },
  { id: 'heritage',  name: '역사문화환경 보존지역 등(국가유산)', short: '역사문화환경 보존지역', keywords: ['역사문화환경', '문화재', '국가유산', '현상변경', '보호구역(국가'],
    note: '국가유산 현상변경 허가 또는 검토 필요. 허용기준(구역별 높이 등) 확인.' },
  { id: 'military',  name: '군사기지·군사시설 보호구역 / 비행안전구역', short: '군사시설 보호·비행안전구역', keywords: ['군사기지', '군사시설', '비행안전', '통제보호', '제한보호', '대공방어'],
    note: '관할 부대 협의 필요(높이·용도 제한 가능).' },
  { id: 'edu',       name: '교육환경보호구역',          keywords: ['교육환경보호', '상대보호구역', '절대보호구역', '상대정화', '절대정화'],
    note: '교육환경법상 금지행위·시설(위락, 일부 숙박 등) 제한.' },
  { id: 'gb',        name: '개발제한구역',              keywords: ['개발제한구역'],
    note: '개발제한구역법에 따른 행위허가 대상만 가능. 일반 건축 사실상 제한.' },
  { id: 'redevelop', name: '정비구역',                  keywords: ['정비구역', '재정비촉진'],
    note: '정비계획 및 사업 시행 여부에 따라 개별 건축 제한 가능.' },
  { id: 'road',      name: '도시계획시설(도로) 저촉·접함', keywords: ['대로', '중로', '소로'],
    note: '도시계획도로 저촉 부분은 건축 불가·대지면적 산정 제외 가능. 저촉/접함 여부 확인.' },
  { id: 'forest',    name: '산지(보전·준보전산지)',      keywords: ['보전산지', '준보전산지', '임업용산지', '공익용산지'],
    note: '산지전용허가(산지관리법) 필요.' },
  { id: 'farm',      name: '농업진흥지역 / 농지',        keywords: ['농업진흥구역', '농업보호구역'],
    note: '농지전용허가(농지법) 필요. 농업진흥구역은 허용 행위 제한.' },
  { id: 'river',     name: '하천구역·소하천 등',         keywords: ['하천구역', '소하천', '홍수관리구역'],
    note: '하천 점용·협의 필요 여부 확인.' },
  { id: 'livestock', name: '가축사육제한구역',          keywords: ['가축사육제한'],
    note: '축사 등 일부 용도 제한(일반 건축물 영향 적음).' },
  { id: 'aviation',  name: '공항시설 보호구역·장애물제한표면', short: '공항 보호구역·장애물제한', keywords: ['장애물제한', '공항시설'],
    note: '공항 장애물제한표면에 따른 높이 제한.' },
];
AP.flagById = (id) => AP.FLAGS.find((f) => f.id === id);

/* 용도지역별 건축 가능 용도(개략 매트릭스)
 * O: 허용 / C: 조례 또는 조건부 허용(세부 용도·규모 제한) / X: 불허
 * 순서는 AP.USES 순서와 같다. 국토계획법 시행령 별표2~22를 용도 대분류로 요약한 것으로,
 * 세부 용도(단란주점·안마시술소·관람장 등)·규모 조건은 반영되지 않았다. */
AP.USE_MATRIX = {
  R1E: 'OCXOCCCXXCCCXXXXXCX',
  R2E: 'OOOOCCCXXCCCCXXXXCX',
  R1G: 'OOXOCCCCCOOCCXXCCCC',
  R2G: 'OOOOCCOCCOOCCXXCCCC',
  R3G: 'OOOOCCOCCOOCCXXCCCC',
  RQ:  'OOOOOOOOOOOOOCXCOOO',
  CC:  'CCCOOOOOOOOOOOOCCCO',
  CG:  'OOCOOOOOOOOOOCCCOOO',
  CN:  'OOCOOOOOOOOOCCCCCCO',
  CD:  'XXXOOOCOCCCCCCCXOOC',
  IE:  'XXXOCCXXXCXCCXXOOOO',
  IG:  'CCXOOCCCCCCCCXXOOOO',
  IQ:  'OOOOOOOCOOOOOCCOOOO',
  GP:  'CXXCXCCXCOCXXXXXCCC',
  GS:  'OCXOCCCCCOOCXXXCOCC',
  GN:  'OCXOOOOCOOOOCCXCOCO',
  MP:  'OXXCCCCXCCCXXXXXCXC',
  MS:  'OCXOCCCCCCCCXXXCOCC',
  MPL: 'OOXOOCOCOOOOCCXCOOO',
  AG:  'OXXCCCCCXCCCXXXCOCC',
  NC:  'CXXCXCCXXCCXXXXXCXC',
};
AP.useStatus = (zone, useCode) => {
  const row = AP.USE_MATRIX[zone];
  const i = AP.USES.findIndex((u) => u.code === useCode);
  return row && i >= 0 ? row[i] : '?';
};

/* 주소 문자열에서 광역 지자체 판별 */
AP.REGIONS = [
  { id: 'seoul', name: '서울특별시', keys: ['서울'], metro: true, special: true },
  { id: 'busan', name: '부산광역시', keys: ['부산'], metro: true },
  { id: 'daegu', name: '대구광역시', keys: ['대구'], metro: true },
  { id: 'incheon', name: '인천광역시', keys: ['인천'], metro: true },
  { id: 'gwangju', name: '광주광역시', keys: ['광주광역', '광주 ', '광주시 '], metro: true },
  { id: 'daejeon', name: '대전광역시', keys: ['대전'], metro: true },
  { id: 'ulsan', name: '울산광역시', keys: ['울산'], metro: true },
  { id: 'sejong', name: '세종특별자치시', keys: ['세종'], metro: true },
  { id: 'gyeonggi', name: '경기도', keys: ['경기'] },
  { id: 'gangwon', name: '강원특별자치도', keys: ['강원'] },
  { id: 'chungbuk', name: '충청북도', keys: ['충북', '충청북'] },
  { id: 'chungnam', name: '충청남도', keys: ['충남', '충청남'] },
  { id: 'jeonbuk', name: '전북특별자치도', keys: ['전북', '전라북'] },
  { id: 'jeonnam', name: '전라남도', keys: ['전남', '전라남'] },
  { id: 'gyeongbuk', name: '경상북도', keys: ['경북', '경상북'] },
  { id: 'gyeongnam', name: '경상남도', keys: ['경남', '경상남'] },
  { id: 'jeju', name: '제주특별자치도', keys: ['제주'] },
];
AP.detectRegion = (addr) => {
  const s = (addr || '').trim();
  for (const r of AP.REGIONS) if (r.keys.some((k) => s.startsWith(k))) return r.id;
  return '';
};
AP.regionById = (id) => AP.REGIONS.find((r) => r.id === id);
