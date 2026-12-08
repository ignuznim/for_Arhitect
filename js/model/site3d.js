/* 대지 3D 모형 — 화면 (three.js)
 * 좌표: x = 동(m), y = 북(m), z = 표고(m). 원점은 대상지 중심.
 * 원본 데이터(DXF·브이월드)는 이 브라우저의 IndexedDB에, 화면 설정은 프로젝트(p.model)에 저장한다.
 */
import * as THREE from '../lib/three.module.min.js';
import { OrbitControls } from '../lib/OrbitControls.js';
import { OBJExporter } from '../lib/OBJExporter.js';

const M3 = AP.M3;
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 1) => (n == null || !isFinite(n) ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d }));
const hhmm = (t) => { const mm = Math.round(t * 60); return `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`; };

let S = null;
const DEM_HALF = 720;            // 공개 표고는 최대 모형 범위(반경 600m)+여유만큼 한 번에 받는다
const VW_PAGE = 'https://www.vworld.kr/dtmk/dtmk_ntads_s001.do';

function settings(p) {
  p.model = p.model || {};
  const m = p.model;
  m.crs = m.crs || '5186';
  m.radius = m.radius || 250;
  m.layers = m.layers || {};
  m.layerMap = m.layerMap || {};
  m.uses = m.uses || {};
  m.bOver = m.bOver || {};
  if (m.defFloors == null) m.defFloors = 2;
  m.date = m.date || AP.today();
  if (m.time == null) m.time = 12;
  if (m.shadow == null) m.shadow = true;
  if (m.useColor == null) m.useColor = true;
  m.exag = m.exag || 1;
  m.terrainSrc = m.terrainSrc || 'auto';
  m.cint = m.cint || 5;
  for (const c of M3.CATS) if (m.layers[c.id] == null) m.layers[c.id] = c.on;
  for (const u of M3.USES) m.uses[u.id] = Object.assign({ on: true, fh: u.fh }, m.uses[u.id]);
  return m;
}

/* ── 초기화 ───────────────────────────────────── */
function init() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eceef0');
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 50000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.maxPolarAngle = Math.PI * 0.495;
  const hemi = new THREE.HemisphereLight('#ffffff', '#cfc9bb', 1.1);
  hemi.position.set(0, 0, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fffaf0', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.4;
  scene.add(sun, sun.target);
  const model = new THREE.Group();
  scene.add(model);
  S = { renderer, scene, camera, controls, hemi, sun, model, groups: {}, pick: [], raw: null, data: null, terr: null, pid: null, msg: '', busy: false };
  controls.addEventListener('change', draw);
  renderer.domElement.addEventListener('pointerdown', (e) => { S.down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', onPick);
}

function draw() {
  if (!S || !S.root) return;
  S.renderer.render(S.scene, S.camera);
  // 방위표: 화면에서 북쪽(+y)이 가리키는 방향
  const t = S.controls.target;
  const a = new THREE.Vector3(t.x, t.y, t.z).project(S.camera), b = new THREE.Vector3(t.x, t.y + 10, t.z).project(S.camera);
  const ang = Math.atan2(b.x - a.x, (b.y - a.y) * (S.camera.aspect ? 1 / S.camera.aspect : 1));
  const n = S.root.querySelector('.m3-north');
  if (n) n.style.transform = `rotate(${ang}rad)`;
}

/* ── 마운트 ───────────────────────────────────── */
export async function mount(root, p, ui) {
  if (!S) init();
  S.root = root; S.ui = ui; S.p = p;
  const m = settings(p);
  root.innerHTML = `<aside class="m3-panel"></aside>
    <div class="m3-view"><div class="m3-north" title="북쪽">N</div><div class="m3-info" hidden></div><div class="m3-empty" hidden></div></div>`;
  root.querySelector('.m3-view').prepend(S.renderer.domElement);
  if (S.ro) S.ro.disconnect();
  S.ro = new ResizeObserver(resize);
  S.ro.observe(root.querySelector('.m3-view'));
  root.addEventListener('change', onChange);
  root.addEventListener('input', onInput);
  root.addEventListener('click', onClick);
  const view = root.querySelector('.m3-view');
  root.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); view.classList.add('m3-drop'); } });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) view.classList.remove('m3-drop'); });
  root.addEventListener('drop', (e) => {
    e.preventDefault(); view.classList.remove('m3-drop');
    const files = [...e.dataTransfer.files].filter((f) => /\.(dxf|zip)$/i.test(f.name));
    if (files.length) openDXF(files); else { S.msg = 'DXF 또는 ZIP 파일만 넣을 수 있습니다.'; panel(); }
  });
  if (S.pid !== p.id) {
    S.pid = p.id; S.raw = null; S.msg = ''; S.warn = '';
    panel();
    try { S.raw = normalize(await M3.load(p.id), m); } catch (e) { S.raw = null; }
    if (S.p !== p) return;
    rebuild(true);
    if (!S.raw || (!S.raw.dem && !(S.raw.dxf || []).length)) autoLoad(true);
  } else { panel(); resize(); }
}

/* 이전 형식 데이터 정리: 경위도 원점 보장, 투영좌표로 저장된 브이월드 자료는 버림 */
function normalize(raw, m) {
  if (!raw) return null;
  if (!raw.lonlat && raw.center) raw.lonlat = AP.Proj.inverse(raw.center[0], raw.center[1], raw.crs || m.crs);
  if (raw.vw && raw.vw.buildings && raw.vw.buildings.length && Math.abs(raw.vw.buildings[0].ring[0][0]) > 180) raw.vw = null;
  delete raw.center;
  return raw.lonlat ? raw : null;
}

export function unmount() {
  if (!S) return;
  stopPlay();
  if (S.ro) S.ro.disconnect();
  S.root = null;
}

function resize() {
  if (!S.root) return;
  const v = S.root.querySelector('.m3-view');
  const w = v.clientWidth, h = v.clientHeight;
  if (!w || !h) return;
  S.renderer.setSize(w, h, false);
  S.renderer.domElement.style.width = w + 'px';
  S.renderer.domElement.style.height = h + 'px';
  S.camera.aspect = w / h;
  S.camera.updateProjectionMatrix();
  draw();
}

let saveT;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => AP.Store.saveProject(S.p), 500); }

/* ── 모형 만들기 ───────────────────────────────── */
function clear() {
  S.model.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  S.model.clear();
  S.groups = {}; S.pick = [];
}

function group(id) {
  if (!S.groups[id]) { S.groups[id] = new THREE.Group(); S.groups[id].name = id; S.model.add(S.groups[id]); }
  return S.groups[id];
}

function rebuild(resetView) {
  const p = S.p, m = settings(p);
  clear();
  S.shadowState = null;
  const R = m.radius;
  const raw = S.raw;
  const has = raw && raw.lonlat && ((raw.dxf && raw.dxf.length) || raw.vw || raw.dem);
  S.c0 = has ? M3.center(raw, m.crs) : [0, 0];
  S.data = has ? M3.prepare(raw, m) : null;
  S.terr = S.data ? M3.terrain(S.data, R) : { flat: true, zMin: 0, zMax: 0, height: () => 0 };
  const T = S.terr, e = m.exag;
  S.base = T.flat ? 0 : T.zMin;
  const Z = (z) => (z - S.base) * e;
  S.g = (x, y) => (T.flat ? 0 : Z(T.height(x, y)));

  // 지형면
  let geo;
  if (!T.flat) {
    geo = new THREE.BufferGeometry();
    const pos = T.positions.slice();
    for (let i = 2; i < pos.length; i += 3) pos[i] = Z(pos[i]);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(T.index);
    geo.computeVertexNormals();
  } else geo = new THREE.PlaneGeometry(2 * R, 2 * R);
  const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: M3.catById('terrain').color, side: THREE.DoubleSide }));
  terrain.receiveShadow = true;
  group('terrain').add(terrain);

  if (S.data) {
    const D = S.data;
    const inside = (x, y) => Math.abs(x) <= R && Math.abs(y) <= R;
    // 등고선
    const cpos = [];
    if (D.terrainSrc === 'dem' && !T.flat) {
      // 공개 표고: 높이 격자에서 등고선 생성
      const g = M3.contoursFromGrid(T, +m.cint || 5);
      for (let i = 0; i < g.length; i += 3) cpos.push(g[i], g[i + 1], Z(g[i + 2]) + 0.05 * e);
      const lv = new Set(); for (let i = 2; i < g.length; i += 6) lv.add(g[i]); S.cCount = lv.size;   // 등고선 단 수
    } else {
      for (const c of D.contours) for (let i = 1; i < c.length; i++) {
        const a = c[i - 1], b = c[i];
        if (!inside(a[0], a[1]) || !inside(b[0], b[1])) continue;
        cpos.push(a[0], a[1], Z(a[2]) + 0.05, b[0], b[1], Z(b[2]) + 0.05);
      }
      S.cCount = D.contours.length;
    }
    lines('contour', cpos);
    // 표고점
    if (D.spots.length) {
      const sp = []; for (const s of D.spots) if (inside(s[0], s[1])) sp.push(s[0], s[1], Z(s[2]) + 0.3);
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
      group('spot').add(new THREE.Points(g2, new THREE.PointsMaterial({ color: M3.catById('spot').color, size: 4, sizeAttenuation: false })));
    }
    // 선형 요소(도로·하천·시설 등): 지형에 얹기
    for (const [cat, list] of Object.entries(D.lines)) {
      if (!list.length || cat === 'contour' || cat === 'spot') continue;
      const out = [];
      for (const l of list) drape(l.pts, l.closed, 0.3, out);
      lines(cat, out);
    }
    // 지적 · 대상지
    const pp = [], site = [];
    for (const pc of D.parcels) drape(pc.ring, true, pc.site ? 0.6 : 0.2, pc.site ? site : pp);
    lines('parcel', pp);
    if (site.length) lines('site', site, 2);
    // 건물
    buildings('building', D.buildings);
    buildings('vbuilding', D.vbuildings);
  }
  if (!S.data || !S.data.parcels.some((x) => x.site)) {
    // 대상지 표시(필지 경계가 없을 때): 원점 표식
    const ring = []; for (let i = 0; i <= 32; i++) ring.push([6 * Math.cos(i / 16 * Math.PI), 6 * Math.sin(i / 16 * Math.PI)]);
    const out = []; drape(ring, false, 0.6, out); lines('site', out);
  }

  setupSun();
  visibility();
  if (resetView || !S.viewSet) view('3d');
  panel();
  const empty = S.root && S.root.querySelector('.m3-empty');
  if (empty) {
    empty.hidden = !!S.data;
    empty.innerHTML = S.busy ? '<b>지형과 주변 건물을 불러오는 중…</b>'
      : '<b>모형 데이터가 없습니다</b><br>1번 탭에서 주소를 조회한 뒤 [지형·주변 건물 자동 불러오기]를 누르거나,<br>수치지형도 DXF·ZIP 파일을 이 화면에 끌어다 놓으세요.';
  }
  draw();
}

function drape(pts, closed, lift, out) {
  const R = S.p.model.radius;
  const seq = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1], b = seq[i];
    if ((Math.abs(a[0]) > R || Math.abs(a[1]) > R) && (Math.abs(b[0]) > R || Math.abs(b[1]) > R)) continue;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.ceil(d / 3));
    for (let j = 0; j < k; j++) {
      const x0 = a[0] + (b[0] - a[0]) * j / k, y0 = a[1] + (b[1] - a[1]) * j / k;
      const x1 = a[0] + (b[0] - a[0]) * (j + 1) / k, y1 = a[1] + (b[1] - a[1]) * (j + 1) / k;
      if (Math.abs(x0) > R || Math.abs(y0) > R || Math.abs(x1) > R || Math.abs(y1) > R) continue;
      out.push(x0, y0, S.g(x0, y0) + lift, x1, y1, S.g(x1, y1) + lift);
    }
  }
  return out;
}

function lines(cat, pos) {
  if (!pos.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  group(cat).add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: M3.catById(cat).color })));
}

const bKey = (ring) => { const c = M3.centroid(ring); return `${Math.round(c[0] + S.c0[0])},${Math.round(c[1] + S.c0[1])}`; };

function bInfo(b) {
  const m = S.p.model;
  const ov = m.bOver[b.key] || {};
  const use = ov.use || b.use || 'none';
  const floors = ov.floors ?? b.floors ?? m.defFloors;
  const fh = m.uses[use] ? +m.uses[use].fh || 3.3 : 3.3;
  return { use, floors, fh, height: floors * fh, known: b.floors != null, over: ov.floors != null || !!ov.use };
}

function buildings(cat, list) {
  if (!list || !list.length) return;
  const byUse = {};
  for (const b of list) {
    b.key = b.key || bKey(b.ring);
    const info = bInfo(b);
    if (!(info.height > 0)) continue;
    let ring = b.ring.slice();
    if (ring.length > 3 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
    if (ring.length < 3) continue;
    const v = ring.map(([x, y]) => new THREE.Vector2(x, y));
    if (THREE.ShapeUtils.isClockWise(v)) v.reverse();
    let base = Infinity;
    for (const [x, y] of ring) base = Math.min(base, S.g(x, y));
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(v), { depth: info.height, bevelEnabled: false });
    geo.translate(0, 0, base);
    (byUse[info.use] = byUse[info.use] || []).push({ geo, b, info });
  }
  for (const [use, items] of Object.entries(byUse)) {
    const merged = merge(items);
    const uc = (M3.USES.find((u) => u.id === use) || M3.USES[M3.USES.length - 1]).color;
    const mesh = new THREE.Mesh(merged.geo, new THREE.MeshLambertMaterial({ color: S.p.model.useColor ? uc : '#d3d5d8' }));
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData = { cat, use, ranges: merged.ranges };
    const g = group(cat + ':' + use);
    g.userData = { cat, use };
    g.add(mesh);
    S.pick.push(mesh);
  }
}

function merge(items) {
  let n = 0;
  const geos = items.map((it) => { const g = it.geo.index ? it.geo.toNonIndexed() : it.geo; n += g.attributes.position.count; return g; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const ranges = [];
  let o = 0;
  geos.forEach((g, i) => {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    ranges.push([o, o + g.attributes.position.count, items[i].b]);
    o += g.attributes.position.count;
    g.dispose(); items[i].geo.dispose();
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return { geo, ranges };
}

function visibility() {
  const m = S.p.model;
  for (const [id, g] of Object.entries(S.groups)) {
    const [cat, use] = id.split(':');
    g.visible = !!m.layers[cat] && (!use || !!(m.uses[use] && m.uses[use].on));
  }
}

/* ── 해 · 그림자 ───────────────────────────────── */
function lonlat() {
  if (S.raw && S.raw.lonlat) return S.raw.lonlat;
  if (S.p.site.lon && S.p.site.lat) return [+S.p.site.lon, +S.p.site.lat];
  return [126.978, 37.5665];
}

function setupSun() {
  const m = S.p.model, R = m.radius;
  const [lon, lat] = lonlat();
  const s = M3.sun(m.date, m.time, lat, lon);
  S.sunPos = s;
  const alt = s.altitude * Math.PI / 180, az = s.azimuth * Math.PI / 180;
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(alt), Math.cos(az) * Math.cos(alt), Math.sin(alt));
  const zc = S.terr && !S.terr.flat ? (S.terr.zMax - S.terr.zMin) * m.exag / 2 : 0;
  S.sun.target.position.set(0, 0, zc);
  S.sun.position.copy(dir.multiplyScalar(R * 3)).add(S.sun.target.position);
  const up = s.altitude > 0;
  S.sun.intensity = up ? 2.4 * Math.min(1, 0.35 + Math.sin(alt) * 1.6) : 0;
  S.hemi.intensity = up ? 1.0 : 0.7;
  const sh = !!m.shadow && up;
  S.renderer.shadowMap.enabled = !!m.shadow;
  S.sun.castShadow = sh;
  const c = S.sun.shadow.camera;
  c.left = -R * 1.25; c.right = R * 1.25; c.top = R * 1.25; c.bottom = -R * 1.25;
  c.near = R * 0.5; c.far = R * 6;
  c.updateProjectionMatrix();
  if (S.shadowState !== sh) { S.shadowState = sh; S.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
}

let playT = null;
function stopPlay() { if (playT) { clearInterval(playT); playT = null; } }
function play() {
  if (playT) return stopPlay();
  const m = S.p.model;
  if (m.time >= 18) m.time = 7;
  playT = setInterval(() => {
    m.time = Math.round((m.time + 1 / 6) * 6) / 6;
    if (m.time > 18) { stopPlay(); m.time = 18; persist(); panel(); }
    setupSun(); sunText(); draw();
    const r = S.root && S.root.querySelector('[data-m3=time]'); if (r) r.value = m.time;
  }, 120);
  panel();
}

/* ── 보기 ─────────────────────────────────────── */
function view(kind) {
  const R = S.p.model.radius;
  const zc = S.terr && !S.terr.flat ? (S.terr.zMax - S.terr.zMin) * S.p.model.exag / 2 : 0;
  S.controls.target.set(0, 0, zc);
  if (kind === 'top') S.camera.position.set(0, -0.01, zc + R * 3.2);
  else S.camera.position.set(-R * 1.1, -R * 1.6, zc + R * 1.25);
  S.camera.near = Math.max(0.5, R / 200); S.camera.far = R * 40; S.camera.updateProjectionMatrix();
  S.controls.update();
  S.viewSet = true;
  draw();
}

/* ── 선택(건물 정보) ───────────────────────────── */
function onPick(e) {
  if (!S.down || Math.hypot(e.clientX - S.down[0], e.clientY - S.down[1]) > 4) return;
  const rect = S.renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const rc = new THREE.Raycaster();
  rc.setFromCamera(ndc, S.camera);
  const hit = rc.intersectObjects(S.pick.filter((o) => o.parent.visible), false)[0];
  const box = S.root.querySelector('.m3-info');
  if (!hit) { box.hidden = true; S.sel = null; return; }
  const v = hit.face.a;
  const r = hit.object.userData.ranges.find((x) => v >= x[0] && v < x[1]);
  if (!r) return;
  S.sel = r[2];
  infoBox();
}

function infoBox() {
  const box = S.root && S.root.querySelector('.m3-info');
  if (!box || !S.sel) return;
  const b = S.sel, i = bInfo(b);
  box.hidden = false;
  box.innerHTML = `<div class="m3-info-h"><b>${esc(b.name || '건물')}</b><button class="x" data-m3a="info-close" title="닫기">×</button></div>
    <table class="kv"><tr><th>출처</th><td>${b.src === 'vw' ? '브이월드' : '수치지형도'}</td></tr>
    <tr><th>용도</th><td><select data-m3="b-use">${M3.USES.map((u) => `<option value="${u.id}" ${i.use === u.id ? 'selected' : ''}>${u.name}</option>`).join('')}</select></td></tr>
    <tr><th>지상 층수</th><td><input type="number" min="0" step="1" data-m3="b-floors" value="${i.floors}"> ${i.known || i.over ? '' : '<span class="muted small">기본값</span>'}</td></tr>
    <tr><th>높이</th><td class="num">${fmt(i.height)} m <span class="muted small">(층고 ${fmt(i.fh, 2)}m)</span></td></tr></table>
    ${i.over ? '<button class="small" data-m3a="b-reset">원래 값으로</button>' : ''}`;
}

/* ── 데이터 불러오기 ───────────────────────────── */
async function openDXF(files) {
  const p = S.p, m = p.model;
  S.busy = true; S.msg = '수치지형도 읽는 중…'; S.warn = ''; panel();
  try {
    // ZIP(브이월드 내려받기 파일)은 안의 DXF를 꺼냄
    const docs = [];
    for (const f of files) {
      const buf = await f.arrayBuffer();
      if (/\.zip$/i.test(f.name)) {
        const inner = await M3.unzip(buf);
        if (!inner.length) throw new Error(`${f.name}: ZIP 안에 DXF가 없습니다.`);
        docs.push(...inner);
      } else docs.push({ name: f.name, data: buf });
    }
    const raw = S.raw || {};
    raw.dxf = raw.dxf || [];
    let site = raw.lonlat || null;
    if (!site) { try { site = await M3.sitePoint(p); } catch (e) { site = null; } }
    for (const f of docs) {
      const parsed = AP.DXF.parse(AP.DXF.decode(f.data));
      if (!parsed.ents.length) throw new Error(`${f.name}: 읽을 수 있는 요소가 없습니다.`);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const e of parsed.ents) for (let i = 0; i < e.p.length; i += 3) { const x = e.p[i], y = e.p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (!raw.dxf.length) {
        // 첫 도면: 대상지가 도면 안에 들어오는 좌표계 찾기
        let hit = false;
        if (site) {
          const order = [m.crs, ...Object.keys(AP.Proj.CRS).filter((c) => c !== m.crs)];
          for (const c of order) {
            const [x, y] = AP.Proj.forward(site[0], site[1], c);
            if (x >= x0 - 200 && x <= x1 + 200 && y >= y0 - 200 && y <= y1 + 200) { m.crs = c; hit = true; break; }
          }
          if (!hit) S.warn = `${f.name}: 대상지가 이 도면 범위 밖입니다. 도엽번호와 좌표계를 확인하세요.`;
        } else {
          m.crs = AP.Proj.guess((x0 + x1) / 2, (y0 + y1) / 2);
          site = AP.Proj.inverse((x0 + x1) / 2, (y0 + y1) / 2, m.crs);
        }
        raw.lonlat = raw.lonlat || site;
      }
      // 저장 용량을 줄이려고 대상지 반경 1.5km 밖 요소는 버림
      const [cx, cy] = M3.center(raw, m.crs), K = 1500;
      parsed.ents = parsed.ents.filter((e) => { for (let i = 0; i < e.p.length; i += 3) if (Math.abs(e.p[i] - cx) < K && Math.abs(e.p[i + 1] - cy) < K) return true; return false; });
      if (!parsed.ents.length) { S.warn = `${f.name}: 대상지 1.5km 안에 요소가 없어 건너뛰었습니다.`; continue; }
      const layers = {}; for (const e of parsed.ents) layers[e.l] = (layers[e.l] || 0) + 1;
      raw.dxf = raw.dxf.filter((d) => d.name !== f.name);
      raw.dxf.push({ name: f.name, layers, ents: parsed.ents });
    }
    raw.crs = m.crs;
    S.raw = raw;
    await M3.store(p.id, raw);
    AP.Store.saveProject(p);
    S.msg = `수치지형도 ${docs.length}개를 불러왔습니다.`;
    S.busy = false;
    rebuild(true);
  } catch (err) { S.msg = '불러오기 실패: ' + err.message; }
  S.busy = false; panel();
}

/* 공개 표고 + 브이월드(인증키가 있을 때)를 한 번에 */
async function autoLoad(silent) {
  const p = S.p;
  if (S.busy) return;
  let ll = S.raw && S.raw.lonlat;
  if (!ll) { try { ll = await M3.sitePoint(p); } catch (e) { ll = null; } }
  if (!ll) { if (!silent) { S.msg = '대상지 위치를 알 수 없습니다. 1번 탭에서 주소를 조회하세요.'; panel(); } return; }
  if (S.p !== p) return;
  S.busy = true; S.msg = '공개 표고로 지형을 만드는 중…'; panel(); rebuildEmpty();
  const raw = S.raw || {};
  raw.lonlat = raw.lonlat || ll;
  const notes = [];
  try {
    raw.dem = await M3.fetchDEM(raw.lonlat, DEM_HALF);
    notes.push(`지형 표고점 ${fmt(raw.dem.pts.length / 3, 0)}개`);
  } catch (err) { notes.push('지형 실패: ' + err.message); }
  if (AP.VWorld.key()) {
    S.msg = '브이월드에서 주변 건물·지적을 불러오는 중…'; panel();
    try {
      raw.vw = await M3.fetchVWorld(raw.lonlat, Math.max(p.model.radius, 300) + 100, p.site.pnu);
      notes.push(`건물 ${raw.vw.buildings.length}동 · 필지 ${raw.vw.parcels.length}개`);
    } catch (err) { notes.push('브이월드 실패: ' + err.message); }
  } else notes.push('브이월드 인증키가 없어 주변 건물은 건너뜀(설정 탭)');
  if (S.p !== p) { S.busy = false; return; }
  S.raw = raw;
  try { await M3.store(p.id, raw); } catch (e) { /* 저장 실패는 화면 표시에 영향 없음 */ }
  S.msg = '불러옴: ' + notes.join(' · ');
  S.busy = false;
  rebuild(true);
}
function rebuildEmpty() { const el = S.root && S.root.querySelector('.m3-empty'); if (el && !S.data) { el.hidden = false; el.innerHTML = '<b>지형과 주변 건물을 불러오는 중…</b>'; } }

async function loadVWorld() {
  const p = S.p, m = p.model;
  if (!AP.VWorld.key()) { S.msg = '브이월드 인증키가 없습니다(설정 탭).'; return panel(); }
  S.busy = true; S.msg = '브이월드에서 주변 건물·지적을 불러오는 중…'; panel();
  try {
    let ll = S.raw && S.raw.lonlat;
    if (!ll) ll = await M3.sitePoint(p);
    if (!ll) throw new Error('대상지 위치를 알 수 없습니다. 1번 탭에서 주소를 조회하세요.');
    const vw = await M3.fetchVWorld(ll, Math.max(m.radius, 300) + 100, p.site.pnu);
    const raw = S.raw || {};
    raw.lonlat = raw.lonlat || ll;
    raw.vw = vw;
    S.raw = raw;
    await M3.store(p.id, raw);
    S.msg = `브이월드 건물 ${vw.buildings.length}동 · 필지 ${vw.parcels.length}개를 불러왔습니다.`;
    rebuild(!S.data);
  } catch (err) { S.msg = '브이월드 불러오기 실패: ' + err.message; }
  S.busy = false; panel();
}

function download(name, data, type) {
  const a = document.createElement('a');
  a.href = typeof data === 'string' && data.startsWith('data:') ? data : URL.createObjectURL(new Blob([data], { type }));
  a.download = name.replace(/[\\/:*?"<>|]/g, '_');
  document.body.appendChild(a); a.click(); a.remove();
  if (a.href.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function exportOBJ() {
  const tmp = new THREE.Group();
  S.model.updateMatrixWorld(true);
  S.model.traverseVisible((o) => {
    if (!(o.isMesh || o.isLine || o.isPoints)) return;
    const c = o.clone();
    c.matrixAutoUpdate = false; c.matrix.copy(o.matrixWorld); c.matrixWorld.copy(o.matrixWorld);
    c.name = (o.parent && o.parent.name) || o.name;
    tmp.add(c);
  });
  const m = S.p.model, [cx, cy] = S.c0 || [0, 0];
  const head = `# ARCH-REVIEW 대지 3D 모형\n# 단위 m, Z축 위쪽\n# 원점 = ${AP.Proj.CRS[m.crs].name} X ${cx.toFixed(3)} Y ${cy.toFixed(3)}, 표고 ${fmt(S.base, 2)} m\n# 지형 높이 과장 ${m.exag}배\n`;
  download(`${S.p.name}_대지모형.obj`, head + new OBJExporter().parse(tmp), 'text/plain');
}

/* ── 패널 ─────────────────────────────────────── */
function sunText() {
  const el = S.root && S.root.querySelector('.m3-sun');
  const s = S.sunPos;
  if (el && s) el.innerHTML = `<b>${hhmm(S.p.model.time)}</b> · 고도 ${fmt(s.altitude)}° · 방위 ${fmt(s.azimuth)}°${s.altitude <= 0 ? ' <span class="badge na">일몰</span>' : ''}`;
}

function panel() {
  const el = S.root && S.root.querySelector('.m3-panel');
  if (!el) return;
  const m = S.p.model, raw = S.raw, D = S.data;
  const count = {
    terrain: S.terr && !S.terr.flat ? S.terr.points : 0, contour: D ? S.cCount || 0 : 0, spot: D ? D.spots.length : 0,
    building: D ? D.buildings.length : 0, vbuilding: D ? D.vbuildings.length : 0, parcel: D ? D.parcels.length : 0, site: D && D.parcels.some((x) => x.site) ? 1 : 0,
  };
  if (D) for (const [k, v] of Object.entries(D.lines)) if (v.length) count[k] = (count[k] || 0) + v.length;
  const useCount = {};
  if (D) for (const b of [...D.buildings, ...D.vbuildings]) { b.key = b.key || bKey(b.ring); const u = bInfo(b).use; useCount[u] = (useCount[u] || 0) + 1; }
  const dxfLayers = {};
  for (const f of (raw && raw.dxf) || []) for (const [l, n] of Object.entries(f.layers)) dxfLayers[l] = (dxfLayers[l] || 0) + n;
  const shownCats = M3.CATS.filter((c) => c.id !== 'ignore' && (c.id === 'terrain' || c.id === 'site' || count[c.id]));
  const presets = [['동지', '12-22'], ['춘분', '03-20'], ['하지', '06-21'], ['추분', '09-23']];
  const yr = (m.date || AP.today()).slice(0, 4);
  const ll = (raw && raw.lonlat) || (S.p.site.lon && S.p.site.lat ? [+S.p.site.lon, +S.p.site.lat] : null);

  el.innerHTML = `
    <section>
      <h3>데이터</h3>
      <div class="m3-btns">
        <button class="primary" data-m3a="auto" ${S.busy ? 'disabled' : ''}>지형·주변 건물 자동 불러오기</button>
      </div>
      <div class="m3-grid2">
        <label class="fld"><span>모형 범위</span><select data-m3="radius">${[150, 250, 400, 600].map((r) => `<option value="${r}" ${+m.radius === r ? 'selected' : ''}>반경 ${r}m (${r * 2}m 사방)</option>`).join('')}</select></label>
        <label class="fld"><span>지형 기준</span><select data-m3="terrainSrc">${[['auto', '자동(수치지형도 우선)'], ['dem', '공개 표고'], ['dxf', '수치지형도']].map(([k, n]) => `<option value="${k}" ${m.terrainSrc === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="fld"><span>등고선 간격(공개 표고)</span><select data-m3="cint">${[1, 2, 5, 10].map((x) => `<option value="${x}" ${+m.cint === x ? 'selected' : ''}>${x} m</option>`).join('')}</select></label>
        <label class="fld"><span>좌표계(수치지형도)</span><select data-m3="crs">${Object.entries(AP.Proj.CRS).map(([k, v]) => `<option value="${k}" ${m.crs === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
      </div>
      <table class="tbl small m3-src"><tbody>
        <tr><th>지형</th><td>${D && D.terrainSrc === 'dxf' ? '수치지형도 등고선' : D && D.terrainSrc === 'dem' ? '공개 표고(약 30m 격자, 개략)' : '<span class="muted">없음</span>'}</td></tr>
        <tr><th>주변 건물</th><td>${raw && raw.vw ? `브이월드 ${raw.vw.at.slice(0, 10)}` : '<span class="muted">없음</span>'} <button class="ghost small" data-m3a="vworld" ${S.busy ? 'disabled' : ''}>다시</button></td></tr>
        <tr><th>수치지형도</th><td>${raw && raw.dxf && raw.dxf.length ? raw.dxf.map((f) => esc(f.name)).join(', ') : '<span class="muted">없음</span>'}</td></tr>
      </tbody></table>
      ${S.msg ? `<p class="small m3-msg">${esc(S.msg)}</p>` : ''}
      ${S.warn ? `<p class="small m3-warn">${esc(S.warn)}</p>` : ''}
      ${D && D.warnings.length ? D.warnings.map((w) => `<p class="small m3-warn">${esc(w)}</p>`).join('') : ''}
      ${raw ? '<button class="ghost small danger" data-m3a="clear">모형 데이터 지우기</button>' : ''}
    </section>

    <section>
      <h3>정밀 지형 · 수치지형도</h3>
      ${ll ? `<p class="small">대상지 도엽번호(1:5,000) <span class="muted">— 참고용, 내려받기 화면에서 확인</span></p>
      <div class="m3-sheets">${M3.sheetsFor(ll, +m.radius).map((c) => `<code data-m3a="copy" data-v="${c}" title="눌러서 복사">${c}</code>`).join('')}</div>` : '<p class="small muted">주소를 조회하면 도엽번호를 알려드립니다.</p>'}
      <ol class="small m3-steps">
        <li><a href="${VW_PAGE}" target="_blank" rel="noopener">브이월드 수치지형도 내려받기</a>에서 로그인 후 위 도엽의 <b>1:5,000 수치지형도(DXF)</b>를 신청·내려받기</li>
        <li>받은 ZIP 또는 DXF를 오른쪽 모형 화면에 끌어다 놓기</li>
      </ol>
      <label class="btn small ${S.busy ? 'disabled' : ''}">파일 선택(DXF·ZIP)<input type="file" accept=".dxf,.zip" multiple data-m3="dxf" hidden></label>
    </section>

    <section>
      <h3>레이어</h3>
      <div class="m3-list">${shownCats.map((c) => `<label class="m3-row"><input type="checkbox" data-m3="layer" data-id="${c.id}" ${m.layers[c.id] ? 'checked' : ''}>
        <i class="sw" style="background:${c.color}"></i><span>${c.name}</span><em>${count[c.id] ? fmt(count[c.id], 0) : ''}</em></label>`).join('')}</div>
      ${Object.keys(dxfLayers).length ? `<details class="m3-layermap"><summary>DXF 레이어 분류 (${Object.keys(dxfLayers).length})</summary>
        <table class="tbl small"><tbody>${Object.entries(dxfLayers).sort().map(([l, n]) => `<tr><td>${esc(l)}</td><td class="num">${n}</td>
          <td><select data-m3="lmap" data-id="${esc(l)}">${M3.CATS.filter((c) => !['terrain', 'vbuilding', 'parcel', 'site'].includes(c.id)).map((c) => `<option value="${c.id}" ${(m.layerMap[l] || M3.classify(l)) === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></details>` : ''}
    </section>

    <section>
      <h3>건물 용도</h3>
      <div class="m3-uses">
        <div class="m3-row m3-head"><span></span><span>용도</span><span>동</span><span>층고(m)</span></div>
        ${M3.USES.filter((u) => useCount[u.id] || !D).map((u) => `<div class="m3-row"><input type="checkbox" data-m3="use-on" data-id="${u.id}" ${m.uses[u.id].on ? 'checked' : ''}>
          <span><i class="sw" style="background:${m.useColor ? u.color : '#d3d5d8'}"></i>${u.name}</span><em>${useCount[u.id] || ''}</em>
          <input type="number" min="1" max="20" step="0.1" data-m3="use-fh" data-id="${u.id}" value="${m.uses[u.id].fh}"></div>`).join('')}
      </div>
      <div class="m3-grid2 mt">
        <label class="fld"><span>층수 정보 없는 건물</span><input type="number" min="1" step="1" data-m3="defFloors" value="${m.defFloors}"><em>층</em></label>
        <label class="chk m3-chk"><input type="checkbox" data-m3="useColor" ${m.useColor ? 'checked' : ''}> 용도별 색 구분</label>
      </div>
      <p class="small muted">높이 = 층수 × 용도별 층고. 건물을 누르면 개별 층수·용도를 고칠 수 있습니다.</p>
    </section>

    <section>
      <h3>일조 · 그림자</h3>
      <div class="m3-grid2">
        <label class="fld"><span>날짜</span><input type="date" data-m3="date" value="${esc(m.date)}"></label>
        <label class="chk m3-chk"><input type="checkbox" data-m3="shadow" ${m.shadow ? 'checked' : ''}> 그림자</label>
      </div>
      <div class="m3-btns">${presets.map(([n, d]) => `<button class="small ${m.date.slice(5) === d ? 'on' : ''}" data-m3a="date" data-d="${yr}-${d}">${n}</button>`).join('')}</div>
      <label class="fld mt"><span>시각</span><input type="range" min="5" max="20" step="0.1666667" data-m3="time" value="${m.time}"></label>
      <div class="m3-sunrow"><span class="m3-sun"></span><button class="small" data-m3a="play">${playT ? '정지' : '재생 ▶'}</button></div>
    </section>

    <section>
      <h3>보기 · 내보내기</h3>
      <div class="m3-btns">
        <button class="small" data-m3a="view" data-v="3d">투시</button>
        <button class="small" data-m3a="view" data-v="top">평면</button>
        <label class="fld m3-inline"><span>지형 높이 과장</span><select data-m3="exag">${[1, 1.5, 2, 3].map((x) => `<option value="${x}" ${+m.exag === x ? 'selected' : ''}>${x}배</option>`).join('')}</select></label>
      </div>
      <div class="m3-btns">
        <button data-m3a="png">이미지(PNG)</button>
        <button data-m3a="obj" ${S.data ? '' : 'disabled'}>OBJ 내보내기</button>
      </div>
      <p class="small muted">OBJ는 보이는 레이어만 m 단위·Z축 위쪽으로 저장합니다(라이노·스케치업에서 열기).</p>
    </section>
    <p class="small muted m3-credit">표고: AWS Terrain Tiles(SRTM 등 공개 자료) · 건물·지적: 브이월드</p>`;
  sunText();
}

/* ── 이벤트 ───────────────────────────────────── */
function onInput(e) {
  const t = e.target;
  if (t.dataset.m3 === 'time') {
    S.p.model.time = Math.round(+t.value * 6) / 6;
    setupSun(); sunText(); draw(); persist();
  }
}

function onChange(e) {
  const t = e.target, k = t.dataset.m3;
  if (!k) return;
  e.stopPropagation();
  const m = S.p.model;
  switch (k) {
    case 'dxf': if (t.files.length) openDXF([...t.files]); return;
    case 'layer': m.layers[t.dataset.id] = t.checked; visibility(); draw(); break;
    case 'use-on': m.uses[t.dataset.id].on = t.checked; visibility(); draw(); break;
    case 'use-fh': m.uses[t.dataset.id].fh = Math.max(1, +t.value || 3); rebuild(); break;
    case 'defFloors': m.defFloors = Math.max(1, Math.round(+t.value || 1)); rebuild(); break;
    case 'useColor': m.useColor = t.checked; rebuild(); break;
    case 'lmap': m.layerMap[t.dataset.id] = t.value; rebuild(); break;
    case 'radius':
      m.radius = +t.value; rebuild(true);
      if (S.raw && S.raw.vw && S.raw.vw.radius < m.radius + 50 && AP.VWorld.key()) loadVWorld();
      break;
    case 'terrainSrc': m.terrainSrc = t.value; rebuild(true); break;
    case 'cint': m.cint = +t.value; rebuild(); break;
    case 'exag': m.exag = +t.value; rebuild(true); break;
    case 'crs':
      m.crs = t.value; rebuild(true); break;
    case 'date': if (t.value) { m.date = t.value; setupSun(); panel(); draw(); } break;
    case 'shadow': m.shadow = t.checked; setupSun(); draw(); break;
    case 'b-floors': case 'b-use': {
      const o = (m.bOver[S.sel.key] = m.bOver[S.sel.key] || {});
      if (k === 'b-floors') o.floors = Math.max(0, Math.round(+t.value || 0)); else o.use = t.value;
      rebuild(); infoBox(); break;
    }
    default: return;
  }
  persist();
}

function onClick(e) {
  const b = e.target.closest('[data-m3a]');
  if (!b) return;
  const m = S.p.model;
  switch (b.dataset.m3a) {
    case 'vworld': loadVWorld(); break;
    case 'auto': autoLoad(false); break;
    case 'copy':
      if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.v).catch(() => {});
      S.msg = `도엽번호 ${b.dataset.v} 복사`; panel(); break;
    case 'clear':
      if (!confirm('이 프로젝트의 3D 모형 데이터(수치지형도·브이월드)를 지울까요? 화면 설정은 남습니다.')) return;
      M3.remove(S.p.id); S.raw = null; S.msg = ''; S.warn = ''; rebuild(true); break;
    case 'date': m.date = b.dataset.d; setupSun(); panel(); draw(); persist(); break;
    case 'play': play(); break;
    case 'view': view(b.dataset.v); break;
    case 'png': draw(); download(`${S.p.name}_대지모형_${m.date}_${hhmm(m.time).replace(':', '')}.png`, S.renderer.domElement.toDataURL('image/png')); break;
    case 'obj': exportOBJ(); break;
    case 'info-close': S.root.querySelector('.m3-info').hidden = true; S.sel = null; break;
    case 'b-reset': delete m.bOver[S.sel.key]; rebuild(); infoBox(); persist(); break;
    default: break;
  }
}

AP.Site3D = { mount, unmount };
