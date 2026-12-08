/* 협의·기록·비용
 *  - 기록: 보완 요청, 심의·협의 의견, 회의, 통화·방문, 결정사항 (단계·협의처와 연결, 조치 기한·결과 관리)
 *  - 협의처: 기관·부서 담당자 연락처
 *  - 비용: 인허가 부담금·수수료·용역비의 예상/확정 금액과 납부 관리
 * 금액 단가는 지자체·시점마다 달라 자동 계산하지 않고, 필요한 항목만 불러와 금액은 직접 입력한다.
 */
window.AP = window.AP || {};

AP.Records = {
  TYPES: [
    { id: 'supp', name: '보완 요청', action: true },
    { id: 'opinion', name: '심의·협의 의견', action: true },
    { id: 'meeting', name: '회의', action: false },
    { id: 'call', name: '통화·방문', action: false },
    { id: 'decision', name: '결정사항', action: false },
    { id: 'other', name: '기타', action: false },
  ],
  COST_STATUS: [
    { id: 'plan', name: '예상' },
    { id: 'fixed', name: '고지·확정' },
    { id: 'paid', name: '납부·지급' },
  ],
  /* 비용 항목 후보: stage가 일정에 있고, item(체크리스트 항목)이 해당될 때만 불러온다 */
  COST_PRESETS: [
    { key: 'survey', name: '현황·경계측량', stage: 'predesign', kind: '용역' },
    { key: 'soil', name: '지반조사', stage: 'schematic', kind: '용역', item: 'des.soil' },
    { key: 'trafficsvc', name: '교통영향평가 용역', stage: 'traffic', kind: '용역' },
    { key: 'landscapesvc', name: '경관 시뮬레이션 용역', stage: 'landscape', kind: '용역' },
    { key: 'ugsvc', name: '지하안전평가 용역', stage: 'underground', kind: '용역' },
    { key: 'pbdsvc', name: '성능위주설계 용역', stage: 'firepbd', kind: '용역' },
    { key: 'envsvc', name: '소규모 환경영향평가 용역', stage: 'envsmall', kind: '용역' },
    { key: 'dupasvc', name: '지구단위계획 변경 용역', stage: 'dupa', kind: '용역' },
    { key: 'disastersvc', name: '재해영향평가 용역', stage: 'disaster', kind: '용역' },
    { key: 'edusvc', name: '교육환경평가 용역', stage: 'eduenv', kind: '용역' },
    { key: 'demolish', name: '해체공사·석면 조사', stage: 'demolition', kind: '공사·용역' },
    { key: 'devcost', name: '개발행위허가 관련 비용(복구비 예치 등)', stage: 'devact', kind: '부담금' },
    { key: 'sanjifee', name: '대체산림자원조성비', stage: 'sanji', kind: '부담금' },
    { key: 'nongjifee', name: '농지보전부담금', stage: 'nongji', kind: '부담금' },
    { key: 'license', name: '등록면허세·국민주택채권', stage: 'permit', kind: '세금·채권', item: 'pmt.fee' },
    { key: 'supervision', name: '공사감리비', stage: 'start', kind: '용역', item: 'st.supervisor' },
    { key: 'utilfee', name: '상·하수도 원인자부담금', stage: 'start', kind: '부담금', item: 'st.fees' },
    { key: 'widefee', name: '광역교통시설부담금', stage: 'start', kind: '부담금', item: 'st.widefee' },
    { key: 'art', name: '건축물 미술작품 설치비', stage: 'construction', kind: '기타', item: 'con.art' },
    { key: 'acqtax', name: '취득세·보존등기 비용', stage: 'registration', kind: '세금·채권' },
    { key: 'saleguar', name: '분양보증·신탁 수수료', stage: 'sale', kind: '기타' },
    { key: 'school', name: '학교용지부담금', stage: 'completion', kind: '부담금', item: 'cmp.school' },
    { key: 'devcharge', name: '개발부담금', stage: 'completion', kind: '부담금', item: 'cmp.devcharge' },
  ],

  state(p) {
    p.records = p.records || {};
    p.records.entries = p.records.entries || [];
    p.records.contacts = p.records.contacts || [];
    p.records.costs = p.records.costs || [];
    return p.records;
  },
  typeName(id) { return (this.TYPES.find((t) => t.id === id) || {}).name || ''; },

  /* 조치가 필요한데 끝나지 않은 기록 */
  open(p, stage) {
    return this.state(p).entries.filter((e) => e.status !== 'done' && ((this.TYPES.find((t) => t.id === e.type) || {}).action || e.due) && (!stage || e.stage === stage));
  },
  overdue(p) { const t = AP.today(); return this.open(p).filter((e) => e.due && e.due < t); },

  costTotals(p) {
    const n = (v) => AP.num(v) || 0;
    const cs = this.state(p).costs;
    return {
      plan: cs.reduce((a, c) => a + n(c.plan), 0),
      fixed: cs.reduce((a, c) => a + (n(c.fixed) || n(c.plan)), 0),
      paid: cs.filter((c) => c.status === 'paid').reduce((a, c) => a + (n(c.fixed) || n(c.plan)), 0),
    };
  },

  /* 일정·체크리스트 기준으로 해당하는 비용 항목 중 아직 없는 것 */
  costCandidates(p, ck) {
    const have = new Set(this.state(p).costs.map((c) => c.key).filter(Boolean));
    const inc = new Set(ck.stages.filter((s) => s.included).map((s) => s.id));
    const judge = Object.fromEntries(ck.stages.flatMap((s) => s.items).map((i) => [i.id, i.judge]));
    return this.COST_PRESETS.filter((c) => !have.has(c.key) && inc.has(c.stage) && (!c.item || judge[c.item]));
  },
};
