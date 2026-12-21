/* 주거 공급 촉진 사업(용적률 완화 제도) 예비 검토
 *  대지 조건(지역·용도지역·면적·역/간선도로 거리·노후도 등)으로 제도별 요건을 대조하고,
 *  해당 용도지역에서 받을 수 있는 용도지역 변경·용적률·공공기여 기준을 보여 준다.
 *  수치는 아래 '기준' 문서에서 옮긴 것이며, 제도가 자주 바뀌므로 원문 확인을 전제로 한다.
 */
window.AP = window.AP || {};

AP.Housing = (() => {
  const F = AP.Fig, esc = F.esc, fmt = F.fmt;
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
  let ctx = null;
  const S = { busy: '', err: '' };

  const CENTERS = ['도심', '광역중심', '지역중심', '지구중심', '비중심지'];
  const ZN = (c) => (AP.zoneByCode(c) || {}).name || c;
  // 공시지가 평균이 서울 평균 60% 이하인 자치구(역세권 활성화사업 공공기여 완화 대상, 2026.5 시행 보도 기준)
  const LOWPRICE = ['은평구', '서대문구', '중랑구', '성북구', '강북구', '도봉구', '노원구', '동대문구', '강서구', '구로구', '금천구'];

  /* ── 입력 ── */
  function H(p) {
    p.housing = p.housing || {};
    return p.housing;
  }
  // 대지의 주된 용도지역(가장 넓은 부분)과 면적
  function base(p) {
    const s = p.site;
    const zones = (s.zones || []).filter((z) => AP.zoneByCode(z.zone));
    const zone = zones.length ? zones.slice().sort((a, b) => num(b.area) - num(a.area))[0].zone : s.zone;
    return { zone, zones: zones.map((z) => z.zone), area: num(s.siteArea), seoul: s.region === 'seoul', sigungu: s.sigungu || '' };
  }

  /* ── 요건 판정 도우미: ok true/false/null(자료 없음) ── */
  const R = (label, rule, value, ok, note = '') => ({ label, rule, value, ok, note });
  const has = (v) => v != null && v !== '';
  function status(reqs) {
    if (reqs.some((r) => r.ok === false)) return 'no';
    if (reqs.some((r) => r.ok == null)) return 'check';
    return 'ok';
  }

  /* ── 제도 정의 ── */
  const PROGRAMS = [
    {
      id: 'yeoksegwon', name: '역세권 활성화사업', region: 'seoul',
      basis: '국토계획법 제51조제1항제8호의2 · 서울특별시 역세권 활성화사업 운영 및 지원에 관한 조례 · 역세권 활성화사업 운영기준(2026.04.30. 개정)',
      link: ['서울시 운영기준', 'https://news.seoul.go.kr/citybuild/archives/521155'],
      summary: '역세권 가로구역을 복합개발하면서 용도지역을 올리고, 늘어난 용적률의 50%(부지 환산)를 공공임대주택·생활서비스시설 등으로 공공기여.',
      check(p, b, h) {
        const near = ['도심', '광역중심', '지역중심'].includes(h.center) || !!h.transfer;
        const lim = h.center || h.transfer ? (near ? 350 : 250) : null;
        const d = num(h.stationDist);
        const zoneOk = ['R2G', 'R3G', 'RQ', 'CN', 'CG'].includes(b.zone);
        const inStation = d != null && lim != null ? d <= lim : d != null && d <= 250 ? true : d != null && d > 350 ? false : null;
        const viaStrip = !!(h.stripCommercial || p.site.stripCommercial);
        return [
          R('용도지역', '제2종(7층 포함)·제3종일반주거, 준주거, 근린·일반상업', ZN(b.zone), zoneOk),
          R('입지', `역 승강장 경계 ${lim ? lim + 'm' : '250m(지구중심·비중심지) / 350m(도심·광역·지역중심 또는 환승역)'} 이내 가로구역, 또는 노선형 상업지역을 포함한 간선도로변`,
            d != null ? `역까지 ${fmt(d, 0)}m${viaStrip ? ' · 노선형 상업지역 포함' : ''}` : viaStrip ? '노선형 상업지역 포함' : '', viaStrip ? true : inStation,
            '가로구역의 1/2 이상이 범위에 걸쳐야 함(1/2 미만은 간선가로 접함 등 위원회 인정)'),
          R('면적', '1,500㎡ 이상 10,000㎡ 이하 (사전협상 대상 5,000㎡ 이상 협상지는 제외)', b.area ? `${fmt(b.area)}㎡` : '', b.area ? b.area >= 1500 && b.area <= 10000 : null,
            '면적 밖이어도 지원 자문단 인정 시 가능(도시정비형 재개발 30,000㎡ 이하)'),
          R('도로', '2면 이상 폭 4m 이상 도로에 접하고 그중 1면은 폭 8m 이상', h.road8 === 'y' ? '충족' : h.road8 === 'n' ? '미충족' : '', h.road8 === 'y' ? true : h.road8 === 'n' ? false : null),
          R('제외 지역', '정비구역·정비예정구역(도시정비형 재개발 예정구역 예외), 재정비촉진지구, 소규모주택정비 조합설립 지역, 특성관리지구, 도시계획시설', h.redev === 'y' ? '해당' : h.redev === 'n' ? '해당 없음' : '', h.redev === 'y' ? false : h.redev === 'n' ? true : null),
          R('노후도', '사업 방식별 기준(지구단위계획: 도시계획조례 시행규칙 별표1, 정비사업: 정비조례)', has(h.old20) ? `20년 이상 ${fmt(num(h.old20), 0)}%` : '', null),
        ];
      },
      benefit(p, b, h) {
        const ROWS = [
          ['R2G', 'R3G', 200, 250, '10%'], ['R2G', 'RQ', 200, 400, '25%'], ['R3G', 'RQ', 250, 400, '19%'],
          ['R2G', 'CN', 200, '600 (서울도심 500)', '33%'], ['R3G', 'CN', 250, '600 (서울도심 500)', '29%'], ['RQ', 'CN', 400, '600 (서울도심 500)', '17%'],
          ['R2G', 'CG', 200, '800 (서울도심 600)', '38%'], ['R3G', 'CG', 250, '800 (서울도심 600)', '34%'], ['RQ', 'CG', 400, '800 (서울도심 600)', '25%'], ['CN', 'CG', 600, '800 (서울도심 600)', '13%'],
          ['R3G', 'CC', 250, '1,000 (서울도심 800)', '38%'], ['RQ', 'CC', 400, '1,000 (서울도심 800)', '30%'], ['CN', 'CC', 600, '1,000 (서울도심 800)', '20%'], ['CG', 'CC', 800, '1,000 (서울도심 800)', '10%'],
        ].filter((r) => r[0] === b.zone);
        const MAX = { 도심: '일반상업 (역 인접부·간선가로 연접부는 심의로 중심상업)', 광역중심: '일반상업 (역 인접부·간선가로 연접부는 심의로 중심상업)', 지역중심: '일반상업', 지구중심: '근린상업 (역 인접부·간선가로 연접부는 심의로 일반상업)', 비중심지: b.zone === 'RQ' ? '근린상업 (심의로 일반상업)' : '준주거 (심의로 일반상업 — 2면 도로(20m·6m) 접하고 연면적 30% 이상 복합용도 시)' };
        const low = LOWPRICE.includes(b.sigungu);
        return {
          lines: [
            `최대 용도지역 변경(역세권): ${h.center ? `${h.center} — ${MAX[h.center]}` : '중심지 체계를 고르면 표시'}`,
            '단계: 심의로 최대 2단계, 당위성 인정 시 3단계, 역 인접부·간선가로 연접부 + 복합용도(용적률 50% 이상 업무·관광숙박) 시 4단계까지',
            `공공기여: 증가용적률(상한−기준)의 50%를 부지면적으로 환산. 관광숙박·노인복지주택 30% 이상 도입 시 40%, 50% 이상 시 30%로 완화${low ? ` · <b>${esc(b.sigungu)}</b>는 공시지가 낮은 자치구로 공공기여율 최대 20% 감면 대상` : ''}`,
            '공공기여 중 공공임대주택 30% 이상 권장(토지 기부채납, 건축물 표준건축비 매입)',
          ],
          table: ROWS.length ? { head: ['변경 후 용도지역', '기준(허용)용적률', '상한용적률', '공공기여율(부지 환산 예시)'], rows: ROWS.map((r) => [ZN(r[1]), `${r[2]}%`, `${r[3]}%`, r[4]]) } : null,
        };
      },
    },
    {
      id: 'jangjeon', name: '역세권 장기전세주택', region: 'seoul',
      basis: '서울특별시 역세권 장기전세주택 건립 운영기준(서울시 주택실, 게시본) · 국토계획법 · 도시정비법',
      link: ['서울시 운영기준', 'https://news.seoul.go.kr/citybuild/archives/1673'],
      summary: '역세권에서 용도지역·용적률을 올려 받고, 늘어난 용적률로 짓는 주택의 50%를 시가 표준건축비로 매입(부속토지 기부채납)해 장기전세주택으로 공급.',
      check(p, b, h) {
        const d = num(h.stationDist), x = num(h.arterialCross);
        const zoneOk = ['R2G', 'R3G', 'RQ', 'IQ'].includes(b.zone) ? true : ['R1E', 'R2E', 'R1G'].includes(b.zone) ? false : false;
        const loc = d != null && d <= 500 ? true : x != null && x <= 200 ? true : d != null && d > 500 && (x == null || x > 200) ? (x == null ? null : false) : null;
        return [
          R('용도지역', '제2종(7층 포함)·제3종일반주거, 준주거, 준공업(공장비율 10% 미만) — 전용주거·제1종일반주거 제외', ZN(b.zone), zoneOk),
          R('입지', '1차 역세권 승강장 350m 이내 / 2차 350~500m / 간선도로(폭 20m 이상) 교차지 경계 200m 이내', [d != null ? `역 ${fmt(d, 0)}m${d <= 350 ? '(1차)' : d <= 500 ? '(2차)' : ''}` : '', x != null ? `간선도로 교차지 ${fmt(x, 0)}m` : ''].filter(Boolean).join(' · '), loc,
            '사업대상지 전체가 한 범위 안에 들어야 함. 간선도로 교차지역은 구역 둘레의 1/8 이상이 20m 이상 간선도로에 접해야 함'),
          R('면적', '3,000㎡(특별계획구역 2,400㎡) 이상 20,000㎡ 이하(위원회 인정 시 30,000㎡)', b.area ? `${fmt(b.area)}㎡` : '', b.area ? b.area >= 2400 && b.area <= 30000 ? (b.area >= 3000 && b.area <= 20000 ? true : null) : false : null),
          R('세대수', '계획 100세대 이상(공공주택 포함)', has(h.households) ? `${fmt(num(h.households), 0)}세대` : '', has(h.households) ? num(h.households) >= 100 : null),
          R('노후도', '지구단위계획: 사용검사 후 20년 이상 건축물 1/2 이상 / 정비계획: 30년 이상 60% 이상', has(h.old20) ? `20년 이상 ${fmt(num(h.old20), 0)}%` : '', has(h.old20) ? num(h.old20) >= 50 : null),
        ];
      },
      benefit(p, b, h) {
        const d = num(h.stationDist), first = d != null ? d <= 350 : true;
        const rows = [];
        if (b.zone === 'R2G') { rows.push(['1차 역세권', '제3종일반주거', '200%', '300%'], ['1차 역세권', '준주거', '200%', '500%(비중심지)~700%(중심지)*'], ['2차 역세권', '제3종일반주거', '200%', '300%']); }
        if (b.zone === 'R3G') { rows.push(['1차 역세권', '준주거', '250%', '500%(비중심지)~700%(중심지)*'], ['2차 역세권', '제3종일반주거(유지)', '250%', '300%']); }
        if (b.zone === 'RQ') { rows.push(['1차 역세권', '준주거(유지)', '400%', '500%~700%*'], ['2차 역세권', '준주거(유지)', '400%', '500%']); }
        if (b.zone === 'IQ') rows.push(['역세권', '준공업(유지)', '250%', '400%']);
        return {
          lines: [
            `용도지역 변경: 1차 역세권·간선도로 교차지는 준주거까지, 2차 역세권은 현행 유지 원칙(심의로 제2종(7층)→제3종)${d != null ? ` — 이 대지는 ${first ? '1차' : '2차'} 역세권` : ''}`,
            '* 승강장 250m 이내(지역중심 이상 환승역은 350m)에서 필수요건(간선도로변 또는 역사 인접부)과 활성화 항목을 갖추면 심의로 최대 700%',
            '기준용적률 완화(상한 이내): 전용 60㎡ 이하 소형주택을 용적률의 20% 이상 추가 공급 시 +20%p, 지가 보정값(1.0~2.0) 적용 시 최대 +10%p',
            '공급: 늘어난 용적률로 짓는 주택의 50%를 장기전세주택으로(시가 표준건축비로 매입, 부속토지 기부채납)',
            '1차 역세권 준주거는 채광 이격거리·인동간격을 용적률에 따라 1.2~2배까지 완화 가능',
          ],
          table: rows.length ? { head: ['범위', '변경 후 용도지역', '기준용적률(지구단위)', '상한용적률'], rows } : null,
        };
      },
    },
    {
      id: 'ansim', name: '안심주택(청년·신혼부부·어르신 · 구 역세권 청년주택)', region: 'seoul',
      basis: '서울특별시 안심주택 공급 지원에 관한 조례 · 서울특별시 안심주택 건립 및 운영기준(2026.08.03. 2차 개정) · 민간임대주택에 관한 특별법 · 공공주택 특별법',
      link: ['서울시 운영기준', 'https://news.seoul.go.kr/citybuild/archives/526639'],
      summary: '대중교통 중심지역에서 용도지역 상향·용적률 완화를 받아 공공임대 + 공공지원민간임대 주택을 공급. 역세권 범위를 500m로 넓히는 조례 개정이 추진 중(2026.11 보도) — 시행 여부 확인.',
      check(p, b, h) {
        const d = num(h.stationDist), a = num(h.arterialDist);
        const loc = (d != null && d <= 250) || (a != null && a <= 50) || h.medical === 'y' ? true
          : (d != null && d <= 350) ? null : (d != null || a != null) ? false : null;
        const low = ['R1E', 'R2E', 'GP', 'GS', 'MP', 'MS', 'MPL', 'AG', 'NC'].includes(b.zone);
        return [
          R('입지', '역세권: 승강장 250m 이내(심의로 350m) / 간선도로변: 역세권 밖 폭 20m 이상 주·보조간선도로 경계 50m 이내(도시고속도로 제외) / 의료시설 중심지역: 종합병원·시립병원·보건소 부지 350m 이내',
            [d != null ? `역 ${fmt(d, 0)}m` : '', a != null ? `간선도로 ${fmt(a, 0)}m` : '', h.medical === 'y' ? '의료시설 350m 이내' : ''].filter(Boolean).join(' · '), loc, '대지 면적의 50% 이상이 범위 안(미만이면 추가 공공기여로 심의 인정 가능)'),
          R('면적', '1,000㎡ 이상 (어르신 100% 공급 시 자연녹지·제1종일반주거는 5,000㎡ 이상)', b.area ? `${fmt(b.area)}㎡` : '', b.area ? b.area >= 1000 : null),
          R('용도지역', '주거·준주거·상업·준공업 (자연녹지·제1종은 어르신 100% 공급 시에만)', ZN(b.zone), low ? false : ['GN', 'R1G'].includes(b.zone) ? null : true),
          R('제외', '서울도심 율곡로·사직로 북측, 퇴계로 남측 / 학교 출입문 50m 이내', h.school50 === 'y' ? '학교 출입문 50m 이내' : h.school50 === 'n' ? '해당 없음' : '', h.school50 === 'y' ? false : h.school50 === 'n' ? true : null),
        ];
      },
      benefit(p, b) {
        const CH = [
          ['GN', '제2종일반주거(어르신안심주택)', '200%', '250%'], ['R1G', '제2종일반주거(어르신안심주택)', '200%', '250%'],
          ['R2G', '제3종일반주거', '250%', '300%'], ['R2G', '준주거', '400%', '500%'], ['R3G', '준주거', '400%', '500%'],
          ['R2G', '근린상업', '540%', '900%'], ['R3G', '근린상업', '540%', '900%'], ['RQ', '근린상업', '540%', '900%'],
          ['R3G', '일반상업', '680%', '1,300%'], ['RQ', '일반상업', '680~700%', '1,300%'], ['CN', '일반상업', '700%', '1,300%'],
        ].filter((r) => r[0] === b.zone);
        const KEEP = { RQ: ['준주거(유지)', '500% (서울도심 400%)', '575%(임대 10년)·600%(20년)', '6% (도심 4%)'], IQ: ['준공업(유지)', '400%', '400%', '10%·15%(공장비율 10% 이상)'], CN: ['근린상업(유지)', '600~800%', '900%', '8~12%'], CG: ['일반상업(유지)', '800~1,000% (서울도심 600%)', '1,300%', '10~14%'], R3G: ['제3종(서울형 공유주택)', '300%', '345%·360%', '3%'] }[b.zone];
        return {
          lines: [
            '용도지역 변경은 인접 용도지역·접도 조건(운영기준 4-3-1 세부 기준)에 따라 위원회 심의로 결정',
            '기본용적률 확보에 대한 공공기여율은 현재·변경 용도지역별 10~30%(운영기준 5-1 표). 2차 개정 시행일(2026.08.03.)부터 3년간 공공기여 완화: 10% 이상이면 5%p, 10% 미만이면 1/2',
            '상한용적률을 받으면 기본용적률에서 늘어난 용적률의 50%를 공공임대주택 등으로 제공(민간임대주택법 제21조의2)',
            '주거·비주거 비율: 준주거 주거 85% 이상, 상업 80% 이상 + 비주거 10% 이상(가로변 비주거 의무)',
          ],
          table: (CH.length || KEEP) ? { head: ['변경 후 용도지역', '기본용적률', '상한용적률', '비고'], rows: [...CH.map((r) => [r[1], r[2], r[3], '용도지역 변경']), ...(KEEP ? [[KEEP[0], KEEP[1], KEEP[2], `공공기여 ${KEEP[3]}`]] : [])] } : null,
        };
      },
    },
    {
      id: 'dosim', name: '도심 공공주택 복합사업', region: 'all',
      basis: '공공주택 특별법(도심 공공주택 복합사업) · 같은 법 시행령(2026.4 개정, 용적률 특례 3년 한시 — 보도 기준)',
      link: ['국가법령정보센터 공공주택 특별법', 'https://www.law.go.kr/법령/공공주택특별법'],
      summary: 'LH·SH 등 공공이 시행하는 고밀 복합개발. 역세권·준공업·저층주거지 유형별로 용적률 특례.',
      check(p, b, h) {
        const d = num(h.stationDist);
        const ind = b.zone === 'IQ';
        const t = ind ? '주거산업융합지구(준공업)' : d != null && d <= 350 ? '주거상업고밀지구(역세권)' : '주택공급활성화지구(저층주거지)';
        const need = t.startsWith('주택공급') ? 10000 : 5000;
        return [
          R('유형', '역세권(승강장 350m) · 준공업 · 저층주거지', t, true),
          R('면적', '역세권·준공업 5,000㎡ 이상 / 저층주거지 10,000㎡ 이상', b.area ? `${fmt(b.area)}㎡` : '', b.area ? b.area >= need : null, '여러 필지를 합친 사업 구역 기준'),
          ...(t.startsWith('주택공급') ? [R('노후도', '20년 이상 경과 건축물 60% 이상', has(h.old20) ? `${fmt(num(h.old20), 0)}%` : '', has(h.old20) ? num(h.old20) >= 60 : null)] : []),
          R('시행', '공공(LH·SH·지방공사) 시행, 주민 제안·후보지 선정 절차', '', null),
        ];
      },
      benefit(p, b) {
        const lw = (AP.Law.value(p, 'zoning.law') || {})[b.zone];
        return {
          lines: [
            `용적률: 역세권·저층주거지의 주거지역은 법적상한 용적률의 최대 1.4배(종전 1.2배, 2026.4 시행령 개정·3년 한시)${lw ? ` — ${esc(ZN(b.zone))} 시행령 상한 ${lw.farMax}% × 1.4 = ${fmt(lw.farMax * 1.4, 0)}%` : ''}`,
            '공원·녹지 의무 확보 기준 사업 면적 10만㎡ 이상으로 완화(보도 기준)',
            '세부 기준은 국토교통부 지침·공모 공고로 확인',
          ],
        };
      },
    },
    {
      id: 'small', name: '소규모주택정비사업(가로주택·소규모재건축·소규모재개발)', region: 'all',
      basis: '빈집 및 소규모주택 정비에 관한 특례법 · 같은 법 시행령 · 시·도 조례',
      link: ['국가법령정보센터 소규모주택정비법', 'https://www.law.go.kr/법령/빈집및소규모주택정비에관한특례법'],
      summary: '가로구역·소규모 단지 단위 정비. 연면적 20% 이상을 공공임대·공공지원민간임대로 지으면 법적상한 용적률까지 완화.',
      check(p, b, h) {
        const d = num(h.stationDist);
        return [
          R('가로주택정비', '가로구역 안 1만㎡ 미만(조례 1.3만㎡, 공공참여·공공임대 10% 이상 시 2만㎡), 노후·불량 60% 이상, 기존 단독 10호·공동 20세대 이상', b.area ? `${fmt(b.area)}㎡` : '', b.area ? (b.area < 20000 ? null : false) : null),
          R('소규모재건축', '주택단지 1만㎡ 미만, 기존 200세대 미만, 노후·불량 기준 충족', b.area ? `${fmt(b.area)}㎡` : '', b.area ? (b.area < 10000 ? null : false) : null),
          R('소규모재개발', '역 승강장 350m 이내 또는 준공업지역, 5,000㎡ 미만, 노후·불량 기준 충족', [b.area ? `${fmt(b.area)}㎡` : '', d != null ? `역 ${fmt(d, 0)}m` : ''].filter(Boolean).join(' · '),
            b.area && b.area >= 5000 ? false : (d != null && d <= 350) || b.zone === 'IQ' ? null : d != null ? false : null),
        ];
      },
      benefit(p, b) {
        const lw = (AP.Law.value(p, 'zoning.law') || {})[b.zone];
        return {
          lines: [
            `연면적의 20% 이상을 공공임대주택 또는 공공지원민간임대주택으로 건설하면 심의로 국토계획법·조례의 상한(법적상한)까지 용적률 완화${lw ? ` — ${esc(ZN(b.zone))} 시행령 상한 ${lw.farMax}%` : ''}`,
            '소규모재개발은 용도지역 상향(예: 제2종→제3종·준주거) 가능, 정비기반시설·공동이용시설 설치 시 조례로 추가 완화, 높이·건폐율 건축 특례',
            '서울은 소규모주택정비 관리지역(모아타운)에서 추가 완화 — 자치구 관리계획 확인',
          ],
        };
      },
    },
    {
      id: 'rental', name: '공공임대주택 건설 용적률 완화', region: 'all',
      basis: '국토계획법 시행령 제85조제3항(2023 개정) · 도시계획조례',
      link: ['국가법령정보센터 국토계획법 시행령', 'https://www.law.go.kr/법령/국토의계획및이용에관한법률시행령'],
      summary: '공공임대주택(임대의무기간 무관, 매입약정 5년 이상 포함)을 건설하면 용도지역별 최대한도의 120% 이내에서 조례로 용적률 완화.',
      check(p, b) {
        const lw = (AP.Law.value(p, 'zoning.law') || {})[b.zone];
        return [R('대상', '주거·상업·공업지역 등에서 공공임대주택을 건설하는 경우(일부 호만 임대여도 가능 — 법제처 해석)', ZN(b.zone), lw ? null : false, '조례에 완화 규정이 있어야 적용')];
      },
      benefit(p, b) {
        const lw = (AP.Law.value(p, 'zoning.law') || {})[b.zone];
        return { lines: [lw ? `${esc(ZN(b.zone))}: 시행령 상한 ${lw.farMax}% × 120% = <b>${fmt(lw.farMax * 1.2, 0)}%</b> 이내(조례로 정한 범위)` : '용도지역을 먼저 정하세요.', '완화로 늘어난 용적률의 일정 비율을 공공임대주택으로 공급(조례·지침 확인)'] };
      },
    },
  ];

  const ST = { ok: ['요건 충족(예비)', 'ok'], check: ['확인 필요', 'chk'], no: ['요건 미충족', 'no'] };

  /* ── 주변 역·간선도로 거리(OpenStreetMap) ── */
  async function autoDist(p) {
    const s = p.site;
    if (s.lon == null || s.lat == null) throw new Error('대지 위치가 없습니다. 주소를 먼저 조회하세요.');
    const lon = +s.lon, lat = +s.lat;
    const q = `[out:json][timeout:40];
(
  way(around:700,${lat},${lon})[railway=platform];
  way(around:700,${lat},${lon})[public_transport=platform][subway=yes];
  node(around:900,${lat},${lon})[railway~"^(station|halt)$"];
  node(around:900,${lat},${lon})[public_transport=station];
  way(around:150,${lat},${lon})[highway~"^(trunk|primary|secondary)$"];
);
out geom tags;`;
    const res = await AP.SiteInfo.overpass(q);
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    const P = (o) => [(o.lon - lon) * kx, (o.lat - lat) * ky];
    // 대지 경계가 있으면 경계까지, 없으면 대지 중심까지
    const ring = (() => {
      const pl = (s.parcels || []).filter((x) => x.ring && x.include !== false).flatMap((x) => x.ring);
      return pl.length ? pl.map(([lo, la]) => [(lo - lon) * kx, (la - lat) * ky]) : [[0, 0]];
    })();
    const segD = (a, b2, c) => { const dx = b2[0] - a[0], dy = b2[1] - a[1]; const L = dx * dx + dy * dy; let t = L ? ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(a[0] + t * dx - c[0], a[1] + t * dy - c[1]); };
    const distTo = (pts) => {
      let m = Infinity;
      for (const c of ring) { if (pts.length === 1) m = Math.min(m, Math.hypot(pts[0][0] - c[0], pts[0][1] - c[1])); else for (let i = 1; i < pts.length; i++) m = Math.min(m, segD(pts[i - 1], pts[i], c)); }
      return m;
    };
    let plat = null, stat = null, road = null;
    for (const e of res.elements || []) {
      const t = e.tags || {};
      if (e.type === 'way' && e.geometry && /^(trunk|primary|secondary)$/.test(t.highway || '')) {
        const d = distTo(e.geometry.map(P)); if (!road || d < road.d) road = { d, name: t.name || t.ref || t.highway };
      } else if (e.type === 'way' && e.geometry) {
        const d = distTo(e.geometry.map(P)); if (!plat || d < plat.d) plat = { d, name: t.name || '' };
      } else if (e.type === 'node') {
        const d = distTo([P(e)]); if (!stat || d < stat.d) stat = { d, name: t.name || '' };
      }
    }
    return { plat, stat, road };
  }

  /* ── 화면 ── */
  const sel = (k, v, opts) => `<select data-hs="${k}">${opts.map(([val, lab]) => `<option value="${val}" ${String(v ?? '') === val ? 'selected' : ''}>${lab}</option>`).join('')}</select>`;
  const yn = (k, v) => sel(k, v, [['', '미확인'], ['y', '예'], ['n', '아니오']]);
  const inp = (k, v, ph = '', unit = '') => `<span class="hs-in"><input data-hs="${k}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" type="number" step="any">${unit ? `<i>${unit}</i>` : ''}</span>`;

  function card(p, title) {
    const h = H(p), b = base(p);
    const progs = PROGRAMS.filter((g) => g.region === 'all' || (g.region === 'seoul' && b.seoul));
    const res = progs.map((g) => { const reqs = g.check(p, b, h); return { g, reqs, st: status(reqs), ben: g.benefit(p, b, h) }; });
    const auto = h.auto ? `<span class="small muted">자동: ${[h.auto.plat ? `승강장 ${esc(h.auto.plat.name || '')} ${fmt(h.auto.plat.d, 0)}m` : h.auto.stat ? `역 중심 ${esc(h.auto.stat.name || '')} ${fmt(h.auto.stat.d, 0)}m` : '역 없음', h.auto.road ? `간선도로(OSM 주·보조간선) ${esc(h.auto.road.name || '')} ${fmt(h.auto.road.d, 0)}m` : ''].filter(Boolean).join(' · ')} — OpenStreetMap 기준 추정, 승강장 경계·도로 폭은 확인 필요</span>` : '';
    const cnt = (k) => res.filter((x) => x.st === k).length;
    const body = `
      <p class="small muted">대지 조건으로 제도별 요건을 대조합니다. 주된 용도지역 <b>${esc(ZN(b.zone) || '-')}</b>${b.zones.length > 1 ? ` (용도지역 ${b.zones.length}개 — 가장 넓은 부분 기준)` : ''} · 대지면적 ${b.area ? fmt(b.area) + '㎡' : '-'}${b.seoul ? '' : ' · 서울시 제도(역세권 활성화·장기전세·안심주택)는 서울 대지에서만 표시'}.</p>
      <div class="hs-grid">
        <label>역 승강장 경계까지 ${inp('stationDist', h.stationDist, '예: 230', 'm')}</label>
        <label>중심지 체계 ${sel('center', h.center, [['', '선택'], ...CENTERS.map((c) => [c, c])])}</label>
        <label>환승역 ${sel('transfer', h.transfer ? 'y' : '', [['', '아니오/미확인'], ['y', '예(2개 노선 이상)']])}</label>
        <label>간선도로(폭 20m 이상) 경계까지 ${inp('arterialDist', h.arterialDist, '', 'm')}</label>
        <label>간선도로 교차지 경계까지 ${inp('arterialCross', h.arterialCross, '', 'm')}</label>
        <label>노선형(띠 모양) 상업지역 포함 ${sel('stripCommercial', h.stripCommercial ? 'y' : '', [['', '아니오/미확인'], ['y', '예']])}</label>
        <label>2면 4m 이상 + 1면 8m 이상 도로 ${yn('road8', h.road8)}</label>
        <label>정비구역·재정비촉진지구 등 ${yn('redev', h.redev)}</label>
        <label>학교 출입문 50m 이내 ${yn('school50', h.school50)}</label>
        <label>의료시설 중심지역(350m) ${yn('medical', h.medical)}</label>
        <label>20년 이상 건축물 비율 ${inp('old20', h.old20, '', '%')}</label>
        <label>계획 세대수 ${inp('households', h.households, '', '세대')}</label>
      </div>
      <div class="dupa-links"><button data-hs-act="auto" ${S.busy ? 'disabled' : ''}>${S.busy ? '찾는 중…' : '역·간선도로 거리 자동 찾기'}</button> ${auto}</div>
      ${S.err ? `<p class="small sg-warn">${esc(S.err)}</p>` : ''}
      ${res.map(({ g, reqs, st, ben }) => `<details class="hs-prog" data-fold="hs-${g.id}" ${AP.foldOpen(`hs-${g.id}`, st !== 'no') ? 'open' : ''}>
        <summary><b>${esc(g.name)}</b> <span class="hs-st ${ST[st][1]}">${ST[st][0]}</span> <span class="small muted">${esc(g.summary)}</span></summary>
        <table class="tbl small"><thead><tr><th>요건</th><th>기준</th><th>이 대지</th><th>판정</th></tr></thead><tbody>
          ${reqs.map((r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.rule)}${r.note ? `<div class="muted">${esc(r.note)}</div>` : ''}</td><td>${esc(r.value || '-')}</td><td class="hs-st ${r.ok === true ? 'ok' : r.ok === false ? 'no' : 'chk'}">${r.ok === true ? '충족' : r.ok === false ? '미충족' : '확인'}</td></tr>`).join('')}
        </tbody></table>
        ${ben.table ? `<table class="tbl small"><thead><tr>${ben.table.head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${ben.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
        <ul class="small">${ben.lines.map((l) => `<li>${l}</li>`).join('')}</ul>
        <p class="small muted">근거: ${esc(g.basis)} · <a href="${esc(g.link[1])}" target="_blank" rel="noopener">${esc(g.link[0])}</a></p>
      </details>`).join('')}
      <p class="small muted">예비 검토입니다. 제도는 수시로 바뀌므로(특히 서울시 운영기준) 사업 추진 전 원문과 담당 부서 사전검토로 확인하세요. 역 거리는 승강장 경계 기준이며, 자동 찾기는 OpenStreetMap 승강장(없으면 역 위치) 기준 추정입니다.</p>`;
    return AP.fold('rv-housing', `${title || '주거 공급 촉진 사업 검토'} <span class="muted small">용적률 완화 제도 · 예비 검토</span>`, body, {
      cls: 'housing', note: `${res.length}개 제도 · ${[cnt('ok') && `<span class="hs-st ok">충족 ${cnt('ok')}</span>`, cnt('check') && `<span class="hs-st chk">확인 필요 ${cnt('check')}</span>`, cnt('no') && `미충족 ${cnt('no')}`].filter(Boolean).join(' ')}` });
  }

  /* ── 동작 ── */
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!ctx || !t.dataset || !t.dataset.hs) return;
    const p = ctx.current(); if (!p) return;
    const h = H(p), k = t.dataset.hs;
    h[k] = ['transfer', 'stripCommercial'].includes(k) ? t.value === 'y' : t.value;
    ctx.save(p); ctx.render();
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-hs-act]');
    if (!b || !ctx) return;
    const p = ctx.current(); if (!p) return;
    const h = H(p);
    if (b.dataset.hsAct === 'auto') {
      S.busy = 'auto'; S.err = ''; ctx.render();
      try {
        const a = await autoDist(p);
        h.auto = { plat: a.plat, stat: a.stat, road: a.road, at: new Date().toISOString() };
        const st = a.plat || a.stat;
        if (st && st.d < 2000) h.stationDist = String(Math.round(st.d));
        if (a.road) h.arterialDist = String(Math.round(a.road.d));
        if (!st) S.err = '반경 700~900m 안에서 역·승강장을 찾지 못했습니다.';
      } catch (err) { S.err = err.message; }
      S.busy = '';
      ctx.save(p); ctx.render();
    }
  });

  function bind(c) { ctx = c; }
  return { card, bind, PROGRAMS, base, status };
})();
