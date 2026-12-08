/* 단계별 체크리스트 엔진: 법규 검토 결과 + 일정 → 단계(일정 행위)별 체크 항목 */
window.AP = window.AP || {};

AP.Checklist = {
  state(p) {
    p.checklist = p.checklist || {};
    p.checklist.items = p.checklist.items || {};
    p.checklist.custom = (p.checklist.custom || []).map((x) => (x.stage ? x : Object.assign({}, x, { stage: AP.LEGACY_CAT_STAGE[x.cat] || 'permit' })));
    return p.checklist;
  },

  build(p, r, sched) {
    const st = this.state(p);
    const uses = p.plan.uses || [];
    const c = {
      r, p,
      proc: (id) => { const s = (r.processes.find((x) => x.id === id) || {}).status; return s === 'na' ? undefined : s; },
      area: (codes) => uses.filter((u) => codes.includes(u.use)).reduce((a, u) => a + (AP.num(u.area) || 0), 0),
      flag: (id) => p.site.flags.includes(id),
      units: AP.num(p.plan.units) || 0,
    };
    const today = AP.today();

    // 단계 = 일정에 포함된 행위(사용자 추가 행위 포함)
    const stages = sched.all.map((t) => {
      const inSched = sched.tasks.find((x) => x.id === t.id);
      return {
        id: t.id, name: t.name, phase: t.phase, status: t.status, reason: t.reason,
        included: !!inSched,
        start: inSched ? AP.Schedule.addWeeks(sched.start, inSched.es) : '',
        end: inSched ? AP.Schedule.addWeeks(sched.start, inSched.ef) : '',
        es: inSched ? inSched.es : Infinity,
        items: [],
      };
    }).sort((a, b) => a.es - b.es);
    const byId = Object.fromEntries(stages.map((s) => [s.id, s]));

    const defs = AP.CHECK_ITEMS.map((it) => {
      let judge = 'required';
      if (it.when) { try { judge = it.when(c); } catch (e) { judge = 'check'; } }
      return Object.assign({}, it, { judge, detail: typeof it.detail === 'function' ? (() => { try { return it.detail(c); } catch (e) { return ''; } })() : it.detail || '' });
    });
    for (const cu of st.custom) defs.push({ id: cu.id, stage: cu.stage, title: cu.title, basis: '사용자 추가', judge: 'custom', custom: true });

    for (const d of defs) {
      const stage = byId[d.stage];
      if (!stage) continue;
      const s = st.items[d.id] || {};
      let autoDue = stage.end;
      if (d.id === 'pmt.validity' && autoDue) { const x = new Date(autoDue + 'T00:00:00'); x.setFullYear(x.getFullYear() + 2); autoDue = x.toISOString().slice(0, 10); }
      stage.items.push(Object.assign({}, d, {
        status: s.status || (d.judge ? 'todo' : 'skip'),
        owner: s.owner || '', memo: s.memo || '', due: s.due || '', autoDue,
      }));
    }

    for (const s of stages) {
      const act = s.items.filter((i) => i.judge && i.status !== 'skip');
      s.total = act.length;
      s.done = act.filter((i) => i.status === 'done').length;
      s.overdue = act.filter((i) => i.status !== 'done' && (i.due || i.autoDue) && (i.due || i.autoDue) < today).length;
      s.current = s.included && s.start <= today && today <= s.end;
    }
    const act = stages.filter((s) => s.included).flatMap((s) => s.items.filter((i) => i.judge && i.status !== 'skip'));
    const summary = {
      total: act.length,
      done: act.filter((i) => i.status === 'done').length,
      doing: act.filter((i) => i.status === 'doing').length,
      overdue: act.filter((i) => i.status !== 'done' && (i.due || i.autoDue) && (i.due || i.autoDue) < today).length,
      stages: stages.filter((s) => s.included).length,
      stagesDone: stages.filter((s) => s.included && s.total && s.done === s.total).length,
    };
    return { stages, summary };
  },

  toCSV(list) {
    const st = Object.fromEntries(AP.CHECK_STATUS.map((s) => [s.id, s.name]));
    const judge = { required: '필요', check: '검토 필요', custom: '추가' };
    const rows = [['단계', '단계 기간', '항목', '판정', '상태', '담당', '기한', '근거', '내용', '메모']];
    for (const s of list.stages.filter((x) => x.included))
      for (const i of s.items.filter((x) => x.judge))
        rows.push([s.name, `${s.start} ~ ${s.end}`, i.title, judge[i.judge] || '', st[i.status], i.owner, i.due || i.autoDue, i.basis || '', i.detail || '', i.memo]);
    return '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  },
};
