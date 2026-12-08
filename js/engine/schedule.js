/* 일정 엔진: 필요 행위 + 사용자 조정(기간·지연·포함 여부·추가 행위) → 주 단위 일정, 주공정(critical path) */
window.AP = window.AP || {};

AP.Schedule = {
  build(project, review) {
    const ov = project.schedule.overrides || {};
    const byId = {};
    for (const pr of AP.PROCESSES) {
      const ev = review.processes.find((x) => x.id === pr.id) || { status: 'na' };
      const o = ov[pr.id] || {};
      const defDur = ev.duration ?? pr.duration;
      byId[pr.id] = {
        id: pr.id, name: pr.name, phase: pr.phase, desc: pr.desc || '',
        status: ev.status, reason: ev.reason || '',
        include: o.include ?? ev.status === 'required',
        defaultDuration: defDur,
        duration: Math.max(0, o.duration ?? defDur),
        lag: o.lag ?? 0,
        deps: pr.deps.slice(),
        custom: false,
      };
    }
    for (const c of project.schedule.custom || []) {
      byId[c.id] = {
        id: c.id, name: c.name || '추가 행위', phase: 'custom', desc: '',
        status: 'custom', reason: '사용자 추가', include: c.include !== false,
        defaultDuration: c.duration, duration: Math.max(0, +c.duration || 0), lag: +c.lag || 0,
        deps: (c.deps || []).slice(), custom: true, succ: (c.succ || []).slice(),
      };
    }
    // 사용자 추가 행위의 후행 연결
    for (const t of Object.values(byId)) if (t.custom) for (const sid of t.succ) if (byId[sid] && !byId[sid].deps.includes(t.id)) byId[sid].deps.push(t.id);

    // 제외된 선행 행위는 건너뛰고 그 선행으로 연결
    const effDeps = (id, seen = new Set()) => {
      const out = new Set();
      for (const d of byId[id].deps) {
        if (!byId[d] || seen.has(d)) continue;
        seen.add(d);
        if (byId[d].include) out.add(d); else effDeps(d, seen).forEach((x) => out.add(x));
      }
      return [...out];
    };
    const tasks = Object.values(byId).filter((t) => t.include);
    tasks.forEach((t) => { t.eff = effDeps(t.id); });

    // 전진 계산
    const memo = {}, visiting = new Set();
    const es = (t) => {
      if (memo[t.id] != null) return memo[t.id];
      if (visiting.has(t.id)) return 0; // 순환 방지
      visiting.add(t.id);
      let start = 0;
      for (const d of t.eff) start = Math.max(start, es(byId[d]) + byId[d].duration);
      visiting.delete(t.id);
      return (memo[t.id] = start + t.lag);
    };
    tasks.forEach((t) => { t.es = es(t); t.ef = t.es + t.duration; });
    const end = tasks.reduce((a, t) => Math.max(a, t.ef), 0);

    // 후진 계산
    const succs = {};
    tasks.forEach((t) => t.eff.forEach((d) => (succs[d] = succs[d] || []).push(t)));
    const lfMemo = {};
    const lf = (t) => {
      if (lfMemo[t.id] != null) return lfMemo[t.id];
      const ss = succs[t.id] || [];
      let v = end;
      for (const s of ss) v = Math.min(v, lf(s) - s.duration - s.lag);
      return (lfMemo[t.id] = v);
    };
    tasks.forEach((t) => { t.lf = lf(t); t.slack = t.lf - t.ef; t.critical = t.slack === 0 && t.duration > 0; });

    const order = AP.PROCESSES.map((p) => p.id);
    tasks.sort((a, b) => a.es - b.es || (order.indexOf(a.id) + 1 || 999) - (order.indexOf(b.id) + 1 || 999));
    const all = Object.values(byId);
    return { tasks, all, totalWeeks: end, start: project.schedule.startDate || AP.today() };
  },

  addWeeks(dateStr, weeks) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + Math.round(weeks * 7));
    return d.toISOString().slice(0, 10);
  },

  toCSV(sched) {
    const rows = [['행위', '구분', '시작', '종료', '기간(주)', '주공정', '근거']];
    for (const t of sched.tasks) rows.push([
      t.name, (AP.PHASES[t.phase] || {}).name, this.addWeeks(sched.start, t.es), this.addWeeks(sched.start, t.ef),
      t.duration, t.critical ? 'Y' : '', t.reason,
    ]);
    return '﻿' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  },
};
