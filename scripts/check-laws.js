#!/usr/bin/env node
/* 법규 DB(js/data/rules.js)에 등록된 법령의 현행 시행일자를 국가법령정보센터에서 조회해
 * data/law-status.json 으로 저장한다. GitHub Actions(.github/workflows/law-check.yml)가 매일 실행.
 * 필요: 환경변수 LAW_OC (국가법령정보 공동활용 OC 값)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const OC = process.env.LAW_OC;
if (!OC) { console.log('LAW_OC 미설정 — 건너뜀'); process.exit(0); }

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/data/rules.js'), 'utf8'), ctx);
const rules = ctx.AP.RULES;
const queries = [...new Set(rules.map((r) => r.lawQuery))];

const norm = (s) => (s || '').replace(/\s/g, '');
const ymd = (s) => { const t = String(s || '').replace(/\D/g, ''); return t.length === 8 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : ''; };
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

async function search(target, q) {
  const url = `https://www.law.go.kr/DRF/lawSearch.do?${new URLSearchParams({ OC, target, type: 'JSON', query: q, display: '20' })}`;
  const r = await fetch(url);
  const text = await r.text();
  try { return JSON.parse(text); } catch (_) { throw new Error(`응답 오류(HTTP ${r.status}): ${text.slice(0, 120)}`); }
}

(async () => {
  const items = {};
  for (const q of queries) {
    try {
      const ordinance = rules.find((r) => r.lawQuery === q).ordinance;
      let hit;
      if (ordinance) {
        const d = await search('ordin', q);
        const list = arr(d.OrdinSearch && d.OrdinSearch.law);
        const l = list.find((x) => norm(x['자치법규명']) === norm(q)) || list[0];
        if (l) hit = { name: l['자치법규명'], efYd: ymd(l['시행일자']), promYd: ymd(l['공포일자']), link: l['자치법규상세링크'] ? `https://www.law.go.kr${l['자치법규상세링크']}` : '' };
      } else {
        const d = await search('law', q);
        const list = arr(d.LawSearch && d.LawSearch.law);
        const l = list.find((x) => norm(x['법령명한글']) === norm(q)) || list[0];
        if (l) hit = { name: l['법령명한글'], efYd: ymd(l['시행일자']), promYd: ymd(l['공포일자']), link: l['법령상세링크'] ? `https://www.law.go.kr${l['법령상세링크']}` : '' };
      }
      items[q] = hit || { error: '검색 결과 없음' };
      console.log(q, '→', hit ? hit.efYd : '없음');
    } catch (e) {
      items[q] = { error: e.message };
      console.log(q, '→ 오류', e.message);
    }
  }
  const file = path.join(ROOT, 'data/law-status.json');
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* 처음 */ }
  if (prev && JSON.stringify(prev.items) === JSON.stringify(items)) { console.log('변경 없음'); return; }
  fs.writeFileSync(file, JSON.stringify({ generatedAt: new Date().toISOString(), items }, null, 2) + '\n');
  console.log('law-status.json 갱신');
})();
