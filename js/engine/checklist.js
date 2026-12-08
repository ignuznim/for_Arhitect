/* 건축허가 체크리스트 엔진: 법규 검토 결과 + 일정 → 프로젝트별 체크 항목 */
window.AP = window.AP || {};

AP.Checklist = {
  state(p) {
    p.checklist = p.checklist || {};
    p.checklist.items = p.checklist.items || {};
    p.checklist.custom = p.checklist.custom || [];
    return p.checklist;
  },

  build(p, r, sched) {
    const st = this.state(p);
    const uses = p.plan.uses || [];
    const c = {
      r, p,
      proc: (id) => (r.processes.find((x) => x.id === id) || {}).status,
      area: (codes) => uses.filter((u) => codes.includes(u.use)).reduce((a, u) => a + (AP.num(u.area) || 0), 0),
      flag: (id) => p.site.flags.includes(id),
      units: AP.num(p.plan.units) || 0,
    };
    const taskDate = (taskId, at) => {
      const t = sched.tasks.find((x) => x.id === taskId);
      return t ? AP.Schedule.addWeeks(sched.start, at === 'end' ? t.ef : t.es) : '';
    };

    const defs = [];
    // 심의·평가 결과 반영 항목은 인허가 판정에서 생성
    for (const pr of AP.PROCESSES.filter((x) => x.phase === 'review')) {
      const ev = r.processes.find((x) => x.id === pr.id);
      if (!ev || ev.status === 'na') continue;
      defs.push({ id: 'rev.' + pr.id, cat: 'review', title: `${pr.name} — 결과(의결·협의) 반영 및 조치계획`, basis: ev.reason,
        task: pr.id, at: 'end', judge: ev.status });
    }
    for (const it of AP.CHECK_ITEMS) {
      let judge = null;
      try { judge = it.when(c); } catch (e) { judge = 'check'; }
      defs.push(Object.assign({}, it, { judge, detail: typeof it.detail === 'function' ? it.detail(c) : it.detail || '' }));
    }
    for (const cu of st.custom) defs.push({ id: cu.id, cat: cu.cat, title: cu.title, basis: '사용자 추가', judge: 'custom', custom: true });

    const items = defs.map((d) => {
      const s = st.items[d.id] || {};
      let auto = d.task ? taskDate(d.task, d.at) : '';
      if (d.id === 'aft.validity' && auto) { const x = new Date(auto + 'T00:00:00'); x.setFullYear(x.getFullYear() + 2); auto = x.toISOString().slice(0, 10); }
      return Object.assign({}, d, {
        status: s.status || (d.judge ? 'todo' : 'skip'),
        owner: s.owner || '', memo: s.memo || '',
        due: s.due || '', autoDue: auto,
      });
    });
    const active = items.filter((i) => i.judge && i.status !== 'skip');
    const summary = {
      total: active.length,
      done: active.filter((i) => i.status === 'done').length,
      doing: active.filter((i) => i.status === 'doing').length,
      required: active.filter((i) => i.judge === 'required').length,
      requiredDone: active.filter((i) => i.judge === 'required' && i.status === 'done').length,
      overdue: active.filter((i) => i.status !== 'done' && (i.due || i.autoDue) && (i.due || i.autoDue) < AP.today()).length,
    };
    return { items, summary };
  },

  toCSV(list) {
    const st = Object.fromEntries(AP.CHECK_STATUS.map((s) => [s.id, s.name]));
    const cat = Object.fromEntries(AP.CHECK_CATS.map((s) => [s.id, s.name]));
    const judge = { required: '필요', check: '검토 필요', custom: '추가' };
    const rows = [['구분', '항목', '판정', '상태', '담당', '기한', '근거', '내용', '메모']];
    for (const i of list.items.filter((x) => x.judge)) rows.push([cat[i.cat], i.title, judge[i.judge] || '', st[i.status], i.owner, i.due || i.autoDue, i.basis, i.detail || '', i.memo]);
    return '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  },
};
