/* 수치지형도 DXF 읽기 (필요한 요소만)
 * 읽는 요소: LWPOLYLINE, POLYLINE(+VERTEX), LINE, POINT, INSERT(위치만), TEXT, MTEXT
 * 결과: { layers: {이름: 개수}, ents: [{ l: 레이어, t: 'L'|'P'|'T', c: 닫힘, p: [x,y,z,...], s: 문자 }] }
 */
window.AP = window.AP || {};

AP.DXF = {
  /* 수치지형도 DXF는 대개 CP949(ANSI_949) 인코딩 */
  decode(buf) {
    const head = new TextDecoder('latin1').decode(buf.slice(0, 65536));
    if (/ANSI_949|ANSI_1361/i.test(head)) return new TextDecoder('euc-kr').decode(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('euc-kr').decode(buf); }
  },

  parse(text) {
    const lines = text.split(/\r?\n/);
    const n = lines.length;
    let i = 0;
    // ENTITIES 구역 찾기
    for (; i < n - 1; i += 2) {
      if (lines[i].trim() === '2' && lines[i + 1].trim() === 'ENTITIES') { i += 2; break; }
    }
    if (i >= n - 1) throw new Error('DXF에서 ENTITIES 구역을 찾지 못했습니다.');

    const layers = {};
    const ents = [];
    let cur = null, poly = null, vtx = null;
    const add = (e) => {
      if (!e || !e.p.length) return;
      layers[e.l] = (layers[e.l] || 0) + 1;
      ents.push(e);
    };
    const finish = () => {
      if (!cur) return;
      const c = cur; cur = null;
      switch (c.type) {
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
        case 'POINT': case 'INSERT': add({ l: c.layer, t: 'P', c: false, p: [c.x, c.y, c.z] }); break;
        case 'TEXT': case 'MTEXT': add({ l: c.layer, t: 'T', c: false, p: [c.x, c.y, c.z], s: c.text }); break;
        default: break;
      }
    };

    for (; i < n - 1; i += 2) {
      const code = +lines[i];
      const val = lines[i + 1];
      if (code === 0) {
        finish();
        const type = val.trim();
        if (type === 'ENDSEC') break;
        cur = { type, layer: '0', x: 0, y: 0, z: 0, x2: 0, y2: 0, z2: 0, elev: 0, flags: 0, v: [], text: '' };
        continue;
      }
      if (!cur) continue;
      switch (code) {
        case 8: cur.layer = val.trim(); break;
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
        case 70: cur.flags = +val; break;
        case 1: cur.text = val.trim(); break;
        default: break;
      }
    }
    finish();
    return { layers, ents };
  },
};
