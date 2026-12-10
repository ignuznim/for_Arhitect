/* 수치지형도 DXF 읽기 (필요한 요소만)
 * 읽는 요소: LWPOLYLINE, POLYLINE(+VERTEX), LINE, POINT, INSERT(위치만), TEXT, MTEXT
 * 결과: { layers: {이름: 개수}, ents: [{ l: 레이어, t: 'L'|'P'|'T', c: 닫힘, p: [x,y,z,...], s: 문자 }] }
 */
window.AP = window.AP || {};

AP.DXF = {
  /* 수치지형도 DXF는 대개 CP949(ANSI_949) 인코딩 */
  decode(buf) {
    const head = new TextDecoder('latin1').decode(buf.slice(0, 65536));
    // AutoCAD 2007(AC1021) 이후 DXF는 $DWGCODEPAGE와 상관없이 UTF-8
    const ver = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*AC(\d{4})/.exec(head);
    if (ver && +ver[1] >= 1021) return new TextDecoder('utf-8').decode(buf);
    if (/ANSI_949|ANSI_1361/i.test(head)) { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('euc-kr').decode(buf); } }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('euc-kr').decode(buf); }
  },

  /* DWG → DXF: LibreDWG(WebAssembly, GPL-3.0)를 처음 쓸 때만 불러옴.
   * js/lib/libredwg/ 에 libredwg-web.js·libredwg-web.wasm 을 두면 그것을 먼저 씀 */
  DWG_SRC: ['js/lib/libredwg/', 'https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.9.11/wasm/', 'https://unpkg.com/@mlightcad/libredwg-web@0.9.11/wasm/'],
  isDWG(name, buf) {
    const h = new Uint8Array(buf.slice ? buf.slice(0, 6) : buf).subarray(0, 6);
    return /\.dwg$/i.test(name || '') || String.fromCharCode(...h).startsWith('AC10');
  },
  dwgModule() {
    if (this._dwg) return this._dwg;
    this._dwg = (async () => {
      for (const b of this.DWG_SRC) {
        const base = new URL(b, location.href).href;
        try {
          const m = await import(base + 'libredwg-web.js');
          return await m.default({ locateFile: (f) => base + f, print: () => {}, printErr: () => {} });
        } catch (e) { /* 다음 경로 */ }
      }
      throw new Error('LibreDWG 변환기를 받지 못함(인터넷 필요)');
    })();
    this._dwg.catch(() => { this._dwg = null; });
    return this._dwg;
  },
  /* ① 같이 배포하는 acad-ts(MIT, js/lib/acad-dwg.min.js) ② 실패하면 LibreDWG */
  acad() {
    if (!this._acad) { this._acad = import(new URL('js/lib/acad-dwg.min.js', location.href).href); this._acad.catch(() => { this._acad = null; }); }
    return this._acad;
  },
  async dwgToDXF(buf) {
    const errs = [];
    try {
      const m = await this.acad();
      const doc = m.DwgReader.readFromStream(buf instanceof ArrayBuffer ? buf.slice(0) : new Uint8Array(buf).slice().buffer, () => {});
      let s = '';
      new m.DxfWriter({ write(v) { s += v; } }, doc).write();
      if (/\nENTITIES\r?\n/.test(s)) return s;
      errs.push('도면 요소 없음');
    } catch (e) { errs.push(e && e.message ? e.message.slice(0, 80) : String(e)); }
    try { return await this.libredwg(buf); } catch (e) { errs.push(e.message); }
    throw new Error(`DWG를 읽지 못했습니다(${errs.join(' / ')}). CAD에서 DXF(2013 이하 권장)로 저장해 올려 주세요.`);
  },
  async libredwg(buf) {
    const m = await this.dwgModule();
    const fin = 'in.dwg', fout = 'out.dxf';
    let out = null, err = -1;
    try {
      m.FS.writeFile(fin, new Uint8Array(buf));
      try { err = m.dwg_write_dxf(fin, fout); } catch (e) { err = -1; }
      // 128 미만은 LibreDWG의 경고 수준 오류 — 결과가 있으면 씀
      if (m.FS.analyzePath(fout, false).exists) out = m.FS.readFile(fout);
    } finally {
      for (const f of [fin, fout]) { try { if (m.FS.analyzePath(f, false).exists) m.FS.unlink(f); } catch (e) { /* 무시 */ } }
    }
    if (!out || out.length < 64 || err >= 128 || err < 0) throw new Error(`LibreDWG 오류 ${err}`);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(out); } catch (e) { text = this.decode(out.buffer); }
    return text;
  },
  /* 파일 → DXF 문자열 (DXF·DWG 공통) */
  async readFile(name, buf) {
    const text = this.isDWG(name, buf) ? await this.dwgToDXF(buf) : this.decode(buf);
    return text.replace(/\\U\+([0-9A-Fa-f]{4})/g, (s, h) => String.fromCharCode(parseInt(h, 16)));
  },

  parse(text) {
    const lines = text.split(/\r?\n/);
    const n = lines.length;
    const layers = {};
    const ents = [];
    const blocks = {};
    let sec = null, seen = false, blk = null;
    let cur = null, poly = null, vtx = null;
    const add = (e) => {
      if (!e || !e.p.length) return;
      if (sec === 'ENTITIES') { layers[e.l] = (layers[e.l] || 0) + 1; ents.push(e); }
      else if (sec === 'BLOCKS' && blk) blk.ents.push(e);
    };
    const finish = () => {
      if (!cur) return;
      const c = cur; cur = null;
      switch (c.type) {
        case 'SECTION': sec = c.name || null; if (sec === 'ENTITIES') seen = true; break;
        case 'ENDSEC': sec = null; break;
        case 'BLOCK': blk = { name: c.name, base: [c.x, c.y], ents: [] }; break;
        case 'ENDBLK': if (blk && blk.name) blocks[blk.name] = blk; blk = null; break;
        case 'LWPOLYLINE': {
          const p = [];
          for (const v of c.v) p.push(v[0], v[1], c.elev);
          add({ l: c.layer, t: 'L', c: !!(c.flags & 1), p });
          break;
        }
        case 'POLYLINE': poly = { layer: c.layer, flags: c.flags, elev: c.z || 0, is3d: !!(c.flags & 8), p: [] }; break;
        case 'VERTEX':
          if (poly && !(c.flags & 16)) poly.p.push(c.x, c.y, poly.is3d ? c.z : poly.elev);
          break;
        case 'SEQEND':
          if (poly) { add({ l: poly.layer, t: 'L', c: !!(poly.flags & 1), p: poly.p }); poly = null; }
          break;
        case 'LINE': add({ l: c.layer, t: 'L', c: false, p: [c.x, c.y, c.z, c.x2, c.y2, c.z2] }); break;
        case 'POINT': add({ l: c.layer, t: 'P', c: false, p: [c.x, c.y, c.z] }); break;
        case 'INSERT': add({ l: c.layer, t: 'P', c: false, p: [c.x, c.y, c.z], name: c.name, rot: c.rot, sx: c.sx, sy: c.sy }); break;
        case 'TEXT': add({ l: c.layer, t: 'T', c: false, p: [c.x, c.y, c.z], s: c.text, h: c.h, rot: c.rot }); break;
        case 'MTEXT': add({ l: c.layer, t: 'T', c: false, p: [c.x, c.y, c.z], s: AP.DXF.mtext(c.text), h: c.h, rot: c.rot || (c.x2 || c.y2 ? Math.atan2(c.y2, c.x2) * 180 / Math.PI : 0) }); break;
        default: break;
      }
    };

    for (let i = 0; i < n - 1; i += 2) {
      const code = +lines[i];
      const val = lines[i + 1];
      if (code === 0) {
        finish();
        const type = val.trim();
        if (type === 'EOF') break;
        cur = { type, layer: '0', name: '', x: 0, y: 0, z: 0, x2: 0, y2: 0, z2: 0, elev: 0, flags: 0, v: [], text: '', h: 0, rot: 0, sx: 1, sy: 1 };
        continue;
      }
      if (!cur) continue;
      switch (code) {
        case 8: cur.layer = val.trim(); break;
        case 2: if (!cur.name) cur.name = val.trim(); break;
        case 10:
          if (cur.type === 'LWPOLYLINE') { vtx = [+val, 0]; cur.v.push(vtx); } else cur.x = +val;
          break;
        case 20:
          if (cur.type === 'LWPOLYLINE') { if (vtx) vtx[1] = +val; } else cur.y = +val;
          break;
        case 30: cur.z = +val; break;
        case 11: cur.x2 = +val; break;
        case 21: cur.y2 = +val; break;
        case 31: cur.z2 = +val; break;
        case 38: cur.elev = +val; break;
        case 40: cur.h = +val; break;
        case 41: cur.sx = +val || 1; break;
        case 42: cur.sy = +val || 1; break;
        case 50: cur.rot = +val || 0; break;
        case 70: cur.flags = +val; break;
        case 1: cur.text = cur.type === 'MTEXT' ? cur.text + val : val.trim(); break;
        case 3: if (cur.type === 'MTEXT') cur.text += val; break;
        default: break;
      }
    }
    finish();
    if (!seen) throw new Error('DXF에서 ENTITIES 구역을 찾지 못했습니다.');
    return { layers, ents, blocks };
  },
  /* MTEXT 서식 코드 걷어내기 */
  mtext(s) {
    return String(s || '').replace(/\\[PpNn]/g, ' ').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/\\[LlOoKk]/g, '').replace(/[{}]/g, '').trim();
  },

  /* 방위표 찾기: 북쪽 방향(도면 좌표, 라디안)
   * ① 블록 안에 'N'·'북' 문자가 있는 INSERT → 블록 도형 중심 → 문자 방향을 삽입 회전·축척으로 변환
   * ② 이름이 방위표처럼 보이는 블록(NORTH, 방위 …) → 블록의 +Y
   * ③ 낱개 'N' 문자 → 주변 선의 중심 → 문자 방향(선이 없으면 문자 회전) */
  NTEXT: /^(N|NORTH|북|진북|정북|N\.?)$/i,
  NBLOCK: /north|방위|진북|정북|방향표|true[-_ ]?n|nor[-_ ]?arr|^n[-_ ]?(arr|mark|sym)/i,
  north(dx) {
    const ctr = (es) => { let x = 0, y = 0, k = 0; for (const e of es) if (e.t === 'L') for (let i = 0; i < e.p.length; i += 3) { x += e.p[i]; y += e.p[i + 1]; k++; } return k ? [x / k, y / k, k] : null; };
    const tpos = (t) => { const h = t.h || 0, a = (t.rot || 0) * Math.PI / 180; return [t.p[0] + Math.cos(a) * 0.35 * h - Math.sin(a) * 0.5 * h, t.p[1] + Math.sin(a) * 0.35 * h + Math.cos(a) * 0.5 * h]; };
    const out = [];
    for (const e of dx.ents) {
      if (e.t !== 'P' || !e.name) continue;
      const b = dx.blocks && dx.blocks[e.name];
      let v = null, how = '';
      const nt = b && b.ents.find((q) => q.t === 'T' && this.NTEXT.test((q.s || '').trim()));
      if (nt) {
        const c = ctr(b.ents), tp = tpos(nt);
        v = c ? [tp[0] - c[0], tp[1] - c[1]] : [0, 1];
        // 방위표 블록은 대개 위(+Y)가 북쪽으로 그려짐 — 10° 안이면 +Y로 봄
        if (Math.abs(Math.atan2(v[0], v[1])) < 10 * Math.PI / 180) v = [0, 1];
        how = `방위표 블록 '${e.name}'`;
      }
      else if (this.NBLOCK.test(e.name)) { v = [0, 1]; how = `방위표 블록 '${e.name}'`; }
      if (!v || (!v[0] && !v[1])) continue;
      const a = (e.rot || 0) * Math.PI / 180, x = v[0] * (e.sx || 1), y = v[1] * (e.sy || 1);
      out.push({ ang: Math.atan2(Math.sin(a) * x + Math.cos(a) * y, Math.cos(a) * x - Math.sin(a) * y), how, at: [e.p[0], e.p[1]], w: nt ? 3 : 2 });
    }
    if (!out.length) {
      const lineEnts = dx.ents.filter((e) => e.t === 'L');
      for (const t of dx.ents) {
        if (t.t !== 'T' || !this.NTEXT.test((t.s || '').trim())) continue;
        const tp = tpos(t), R = Math.max(t.h || 0, 1e-9) * 8;
        const near = t.h ? lineEnts.filter((e) => { for (let i = 0; i < e.p.length; i += 3) if (Math.hypot(e.p[i] - tp[0], e.p[i + 1] - tp[1]) > R) return false; return true; }) : [];
        const c = near.length ? ctr(near) : null;
        if (c && Math.hypot(tp[0] - c[0], tp[1] - c[1]) > (t.h || 0) * 0.3) out.push({ ang: Math.atan2(tp[1] - c[1], tp[0] - c[0]), how: `'${t.s}' 문자와 화살표`, at: tp, w: 1 });
        else out.push({ ang: ((t.rot || 0) + 90) * Math.PI / 180, how: `'${t.s}' 문자 방향`, at: tp, w: 0 });
      }
    }
    out.sort((a, b) => b.w - a.w);
    return out[0] || null;
  },

  /* DXF 쓰기(R12 ASCII). 레이어 이름·문자는 영문/숫자만(한글 인코딩 문제 방지)
   * layers: [{ name, color(ACI) }]
   * ents: { t: 'poly', l, pts: [[x,y,z?]], closed, elev, thick, d3 } | { t: 'text', l, x, y, z, h, s } */
  write(layers, ents) {
    const o = [];
    const g = (c, v) => o.push(String(c), typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(4)) : String(v));
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 6); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'TABLES');
    g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1); g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0); g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length);
    for (const L of layers) { g(0, 'LAYER'); g(2, L.name); g(70, 0); g(62, L.color || 7); g(6, 'CONTINUOUS'); }
    g(0, 'ENDTAB'); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    for (const e of ents) {
      if (e.t === 'text') {
        g(0, 'TEXT'); g(8, e.l); g(10, e.x); g(20, e.y); g(30, e.z || 0); g(40, e.h || 1); g(1, e.s);
        continue;
      }
      if (!e.pts || e.pts.length < 2) continue;
      g(0, 'POLYLINE'); g(8, e.l); g(66, 1); g(10, 0); g(20, 0); g(30, e.d3 ? 0 : e.elev || 0);
      if (e.thick) g(39, e.thick);
      g(70, (e.closed ? 1 : 0) | (e.d3 ? 8 : 0));
      for (const q of e.pts) { g(0, 'VERTEX'); g(8, e.l); g(10, q[0]); g(20, q[1]); g(30, e.d3 ? q[2] || 0 : e.elev || 0); if (e.d3) g(70, 32); }
      g(0, 'SEQEND'); g(8, e.l);
    }
    g(0, 'ENDSEC'); g(0, 'EOF');
    return o.join('\r\n') + '\r\n';
  },

  /* 따로 떨어진 선분들을 끝점끼리 이어 폴리라인으로 */
  chain(segs, tol = 1e-3) {
    const key = (x, y) => `${Math.round(x / tol)},${Math.round(y / tol)}`;
    const ends = new Map(), used = new Uint8Array(segs.length);
    segs.forEach((s, i) => { for (const k of [key(s[0], s[1]), key(s[2], s[3])]) { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); } });
    const out = [];
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const line = [[segs[i][0], segs[i][1]], [segs[i][2], segs[i][3]]];
      for (const dir of [1, 0]) {
        for (;;) {
          const end = dir ? line[line.length - 1] : line[0];
          const nx = (ends.get(key(end[0], end[1])) || []).find((j) => !used[j]);
          if (nx == null) break;
          used[nx] = 1;
          const s = segs[nx], a = key(s[0], s[1]) === key(end[0], end[1]) ? [s[2], s[3]] : [s[0], s[1]];
          if (dir) line.push(a); else line.unshift(a);
        }
      }
      out.push(line);
    }
    return out;
  },
};
