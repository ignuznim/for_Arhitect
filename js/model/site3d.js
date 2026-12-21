/* 대지 3D 모형 — 화면 (three.js)
 * 좌표: x = 동(m), y = 북(m), z = 표고(m). 원점은 대상지 중심.
 * 원본 데이터(DXF·브이월드)는 이 브라우저의 IndexedDB에, 화면 설정은 프로젝트(p.model)에 저장한다.
 */
import * as THREE from '../lib/three.module.min.js';
import { OrbitControls } from '../lib/OrbitControls.js';
import { OBJExporter } from '../lib/OBJExporter.js';
import { OBJLoader } from '../lib/OBJLoader.js';
import { GLTFLoader } from '../lib/GLTFLoader.js';

const M3 = AP.M3;
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 1) => (n == null || !isFinite(n) ? '-' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d }));
const hhmm = (t) => { const mm = Math.round(t * 60); return `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`; };

let S = null;
const DEM_HALF = 720;            // 공개 표고는 최대 모형 범위(반경 600m)+여유만큼 한 번에 받는다
const VW_PAGE = 'https://www.vworld.kr/dtmk/dtmk_ntads_s001.do';
// 표고 색상(저 → 고): 채도를 낮춘 지형 색
const RAMP = [[0, '#b7c4ad'], [0.35, '#d5d3b3'], [0.7, '#d8c3a2'], [1, '#ad9881']];
const siteLL = (p) => (p.site.lon && p.site.lat ? [+p.site.lon, +p.site.lat] : null);
const distM = (a, b) => Math.hypot((a[0] - b[0]) * 111320 * Math.cos(a[1] * Math.PI / 180), (a[1] - b[1]) * 110540);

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
  if (m.tint == null) m.tint = true;
  m.plan = Object.assign({ on: true, mode: 'auto', setback: 1, fh: +(p.plan && p.plan.floorHeight) || 3.3, floors: 5, w: 20, d: 15, rot: 0, dx: 0, dy: 0, sun: true, hideIn: true }, m.plan);
  m.shade = Object.assign({ on: false, target: 'plan', range: '9-15' }, m.shade);
  m.design = Object.assign({ unit: 'auto', up: 'auto', dx: 0, dy: 0, rot: 0, dz: 0 }, m.design);
  m.render = Object.assign({ style: 'normal', res: 2 }, m.render);
  m.views = m.views || [];
  m.fold = m.fold || {};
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
  const designRoot = new THREE.Group();
  designRoot.name = 'design';
  scene.add(designRoot);
  S = { renderer, scene, camera, controls, hemi, sun, model, designRoot, edgeMat: new THREE.LineBasicMaterial({ color: '#33373c' }), groups: {}, pick: [], raw: null, data: null, terr: null, pid: null, msg: '', busy: false, tried: new Set(), viewKind: '3d' };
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
  settings(p);
  root.innerHTML = `<aside class="m3-panel"></aside>
    <div class="m3-stage">
      <div class="m3-bar"></div>
      <div class="m3-view"><div class="m3-north" title="북쪽">N</div><div class="m3-legend" hidden></div><div class="m3-info" hidden></div><div class="m3-empty" hidden></div></div>
      <div class="m3-time">
        <button class="small m3-play" data-m3a="play" title="하루 동안 해 움직임 재생">▶</button>
        <div class="m3-slider"><input type="range" min="5" max="20" step="0.1666667" data-m3="time" aria-label="시각">
          <div class="m3-ticks">${[6, 9, 12, 15, 18].map((h) => `<span style="left:${(h - 5) / 15 * 100}%">${h}</span>`).join('')}</div></div>
        <span class="m3-sun"></span>
      </div>
      <div class="m3-status"></div>
    </div>`;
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
    const files = [...e.dataTransfer.files].filter((f) => /\.(dxf|dwg|zip)$/i.test(f.name));
    if (files.length) openDXF(files); else { S.msg = 'DXF·DWG·ZIP 파일만 넣을 수 있습니다.'; panel(); }
  });
  if (S.pid !== p.id) {
    S.pid = p.id; S.raw = null; S.data = null; S.stats = null; S.msg = ''; S.warn = ''; S.sel = null;
    panel();
    try { S.raw = normalize(await M3.load(p.id), p.model); } catch (e) { S.raw = null; }
    if (S.p !== p) return;
    rebuild(true);
  } else { rebuild(false); resize(); }
  checkSite();
}

/* 대상지 위치가 바뀌었으면 새로 불러오고, 표고 지형이 없으면 기본으로 만든다 */
async function checkSite() {
  const p = S.p;
  let cur = siteLL(p);
  if (!cur && S.raw && S.raw.addr != null && p.site.address && S.raw.addr !== p.site.address && AP.VWorld.key()) {
    try { cur = await M3.sitePoint(p); } catch (e) { cur = null; }
    if (S.p !== p) return;
  }
  if (S.raw && S.raw.lonlat && cur) {
    const d = distM(S.raw.lonlat, cur);
    if (d > 30) return relocate(cur, d);
  }
  const tried = S.tried.has(p.id);
  S.tried.add(p.id);
  if (!S.raw || !S.raw.dem || (!tried && AP.VWorld.key() && !S.raw.vw)) autoLoad({ silent: true });
}

async function relocate(ll, d) {
  const raw = S.raw;
  let note = `대상지가 바뀌어(약 ${fmt(d, 0)}m 이동) 새 위치로 다시 불러왔습니다.`;
  if (raw.dxf && raw.dxf.length && d > 500) { raw.dxf = []; note += ' 이전 수치지형도는 범위를 벗어나 지웠습니다.'; }
  raw.lonlat = ll; raw.dem = null; raw.vw = null;
  S.sel = null; S.warn = '';
  const box = S.root && S.root.querySelector('.m3-info'); if (box) box.hidden = true;
  await autoLoad({ force: true, ll, note });
}

async function reload() {
  const p = S.p;
  let cur = siteLL(p);
  if (!cur) { try { cur = await M3.sitePoint(p); } catch (e) { cur = null; } }
  if (S.raw && S.raw.lonlat && cur && distM(S.raw.lonlat, cur) > 30) return relocate(cur, distM(S.raw.lonlat, cur));
  autoLoad({ force: true, ll: cur });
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
/* 같은 페이지의 다른 모듈(다이어그램·교통)이 고친 내용을 덮지 않도록, 저장된 프로젝트에 이 모듈 몫(model, 필요하면 plan)만 얹어 저장 */
function saveP(withPlan) {
  const cur = AP.Store.getProject(S.p.id);
  if (!cur) return AP.Store.saveProject(S.p);
  cur.model = S.p.model; if (withPlan) cur.plan = S.p.plan;
  AP.Store.saveProject(cur);
}
function persist() { clearTimeout(saveT); saveT = setTimeout(() => saveP(), 500); }

/* ── 모형 만들기 ───────────────────────────────── */
function clear() {
  S.model.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material && o.material !== S.edgeMat) o.material.dispose();
    if (o.userData.orig && o.userData.orig !== o.material) o.userData.orig.dispose();
  });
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
    if (m.tint) {
      const col = new Float32Array(pos.length), span = T.zMax - T.zMin || 1, c = new THREE.Color();
      for (let i = 0; i < pos.length; i += 3) { ramp((T.positions[i + 2] - T.zMin) / span, c); col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
  } else geo = new THREE.PlaneGeometry(2 * R, 2 * R);
  const tinted = !T.flat && m.tint;
  const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial(tinted ? { vertexColors: true, side: THREE.DoubleSide } : { color: M3.catById('terrain').color, side: THREE.DoubleSide }));
  terrain.receiveShadow = true;
  group('terrain').add(terrain);
  S.terrMesh = terrain;

  if (S.data) {
    const D = S.data;
    const inside = (x, y) => Math.abs(x) <= R && Math.abs(y) <= R;
    // 등고선
    const cpos = [];
    if (D.terrainSrc === 'dem' && !T.flat) {
      // 공개 표고: 높이 격자에서 등고선 생성. 5단마다 계곡선(진하게)
      const ci = +m.cint || 5, g = M3.contoursFromGrid(T, ci), major = [], lv = new Set();
      for (let i = 0; i < g.length; i += 6) {
        const L = g[i + 2], arr = Math.abs(L / (ci * 5) - Math.round(L / (ci * 5))) < 1e-6 ? major : cpos;
        arr.push(g[i], g[i + 1], Z(L) + 0.05 * e, g[i + 3], g[i + 4], Z(L) + 0.05 * e);
        lv.add(L);
      }
      lines('contour', major, '#76634a');
      S.cCount = lv.size;   // 등고선 단 수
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
    // 대상지 경계: 대지 구성 경계(여러 필지 합침·계획 대지경계)가 있으면 그것을, 없으면 지적의 대상 필지
    S.site = siteRing(D);
    const own = S.site && S.site.src;
    for (const pc of D.parcels) drape(pc.ring, true, pc.site && !own ? 0.6 : 0.2, pc.site && !own ? site : pp);
    lines('parcel', pp);
    if (site.length) lines('site', site);
    if (S.site && (S.site.virtual || own)) { const vr = []; drape(S.site.ring, true, 0.6, vr); lines('site', vr); }
    // 건물
    buildings('building', D.buildings);
    buildings('vbuilding', D.vbuildings);
    planMass();
    S.shadeRes = null;
    if (m.shade.on) shade();
    S.ana = analyze();
  } else { S.site = null; S.mass = null; S.shadeRes = null; S.ana = null; }
  if (!S.data || !S.site || S.site.virtual) {
    // 대상지 표시(필지 경계가 없을 때): 원점 표식
    const ring = []; for (let i = 0; i <= 32; i++) ring.push([6 * Math.cos(i / 16 * Math.PI), 6 * Math.sin(i / 16 * Math.PI)]);
    const out = []; drape(ring, false, 0.6, out); lines('site', out);
  }

  // 대상지 표고·경사(원점 기준)
  if (!T.flat) {
    const h = (x, y) => T.height(x, y), d = 10;
    S.stats = { z: h(0, 0), zMin: T.zMin, zMax: T.zMax, slope: Math.hypot(h(d, 0) - h(-d, 0), h(0, d) - h(0, -d)) / (2 * d) * 100 };
  } else S.stats = null;

  setupSun();
  ensureDesign();
  visibility();
  applyStyle();
  applyDrape();
  if (resetView || !S.viewSet) view(S.viewKind || '3d');
  panel();
  empty();
  draw();
}

function empty() {
  const el = S.root && S.root.querySelector('.m3-empty');
  if (!el) return;
  el.hidden = !!S.data;
  if (S.data) return;
  const ll = (S.raw && S.raw.lonlat) || siteLL(S.p);
  el.innerHTML = S.busy ? '<b>지형과 주변 건물을 불러오는 중…</b>'
    : !ll && !S.p.site.address ? '<b>대상지 위치가 없습니다</b><p>01 대지 정보에서 주소를 조회하면 표고로 지형을 자동으로 만듭니다.</p><button class="small" data-tab-go="site">01 대지 정보로 이동</button>'
    : !ll ? '<b>대상지 위치를 찾지 못했습니다</b><p>01 대지 정보에서 주소를 조회(Enter)해 목록에서 고르세요.</p><button class="small" data-tab-go="site">01 대지 정보로 이동</button>'
    : '<b>지형을 아직 만들지 못했습니다</b><p>네트워크 연결을 확인한 뒤 다시 불러오세요.</p><button class="small" data-m3a="reload">다시 불러오기</button>';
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

function lines(cat, pos, color) {
  if (!pos.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  group(cat).add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: color || M3.catById(cat).color })));
}

function ramp(t, c) {
  t = Math.min(1, Math.max(0, t));
  for (let i = 1; i < RAMP.length; i++) {
    if (t <= RAMP[i][0]) {
      const [t0, a] = RAMP[i - 1], [t1, b] = RAMP[i];
      return c.set(a).lerp(new THREE.Color(b), (t - t0) / (t1 - t0));
    }
  }
  return c.set(RAMP[RAMP.length - 1][1]);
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
    if (!(info.height > 0) || onSiteHidden(b)) continue;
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

/* 대상지 안 기존 건물(철거 예정)은 계획 매스를 볼 때 숨김 */
function onSiteHidden(b) {
  const pl = S.p.model.plan;
  if (!pl.on || !pl.hideIn || !S.site || S.site.virtual) return false;
  return AP.Plan.inside(M3.centroid(b.ring), S.site.ring);
}

function siteRing(D) {
  // 대지 구성(여러 필지 합친 경계 또는 계획 대지경계)
  if (AP.SiteGeo && S.raw && S.raw.lonlat) {
    const L = AP.SiteGeo.localRing(S.p, S.p.model.crs, M3.center(S.raw, S.p.model.crs));
    if (L) return { ring: AP.Plan.ccw(L.ring), virtual: false, src: L.src };
  }
  const pc = D && D.parcels.find((x) => x.site);
  if (pc) return { ring: AP.Plan.ccw(pc.ring), virtual: false };
  const a = AP.num(S.p.site.siteArea);
  if (a > 0) { const w = Math.sqrt(a); return { ring: AP.Plan.rect(w, w), virtual: true }; }
  return null;
}

/* 직육면체 [x0,x1,y0,y1] z0~z1 의 삼각형 12개 */
function boxTris(pos, [x0, x1, y0, y1], z0, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  for (const t of f) for (const i of t) pos.push(v[i][0], v[i][1], v[i][2]);
}

/* ── 계획 매스 · 일조 사선 ────────────────────── */
function planMass() {
  const m = S.p.model, pl = m.plan;
  S.mass = null;
  if (!S.site) return;
  const rv = AP.Review.run(S.p), d = rv.density || {}, h = rv.height || {};
  const sl = pl.sun && h.applies ? h.sunlight : null;
  const parcel = S.site.ring, auto = pl.mode === 'auto';
  let fp = auto ? AP.Plan.inset(parcel, Math.max(0, +pl.setback || 0)) : AP.Plan.rect(+pl.w || 10, +pl.d || 10, +pl.dx || 0, +pl.dy || 0, +pl.rot || 0);
  if (auto && d.maxBuildingArea) fp = AP.Plan.scaleTo(fp, d.maxBuildingArea);
  const fh = Math.max(2, +pl.fh || 3.3);
  const run = () => AP.Plan.mass({ parcel, footprint: fp, fh, sunlight: sl, hLimit: h.limit, maxGfa: auto ? d.maxGfaAbove : null, floors: auto ? 99 : Math.max(1, Math.round(+pl.floors || 1)) });
  let res = run();
  /* 격자 근사로 건축면적이 한도를 넘으면 발자국을 줄여 다시 맞춘다 */
  for (let i = 0; auto && d.maxBuildingArea && res.ba > d.maxBuildingArea && i < 6; i++) {
    fp = AP.Plan.scaleTo(fp, AP.Plan.area(fp) * Math.min(0.995, d.maxBuildingArea / res.ba));
    res = run();
  }
  let base = Infinity;
  for (const [x, y] of fp) base = Math.min(base, S.g(x, y));
  if (!isFinite(base)) base = 0;
  S.mass = Object.assign(res, { fp, base, fh, sl, d, hLimit: h.limit, auto, siteArea: AP.num(S.p.site.siteArea) || AP.Plan.area(parcel), outside: fp.some((q) => !AP.Plan.inside(q, parcel)) });
  if (pl.on && res.floors.length) {
    ['#f5f5f2', '#e4e6e2'].forEach((color, t) => {
      const pos = [];
      for (const f of res.floors) if ((f.k - 1) % 2 === t) for (const b of f.boxes) boxTris(pos, b, base + f.z0, base + f.top - 0.12);
      if (!pos.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color }));
      mesh.castShadow = true; mesh.receiveShadow = true;
      group('plan').add(mesh);
    });
    // 바닥 윤곽(계획 배치선)
    const ol = []; const fr = fp.concat([fp[0]]);
    for (let i = 1; i < fr.length; i++) ol.push(fr[i - 1][0], fr[i - 1][1], base + 0.1, fr[i][0], fr[i][1], base + 0.1);
    lines('plan', ol, '#1f4e79');
  }
  if (sl || h.limit) {
    const e = AP.Plan.envelope(parcel, sl, h.limit, Math.max(0.5, Math.sqrt(AP.Plan.area(parcel)) / 60));
    if (e.index.length) {
      const pos = e.positions.slice(); for (let i = 2; i < pos.length; i += 3) pos[i] += base;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(e.index); g.computeVertexNormals();
      group('envelope').add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: '#2f5f8f', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })));
      S.mass.envelope = true;
    }
  }
}

/* ── 일영 분석: 동지 09~15시 그늘 시간 ─────────── */
const SHADE = [[1, '#cdd6e4'], [2, '#9fb1cd'], [3, '#6c86b0'], [4, '#3a5585']];
function shade() {
  const m = S.p.model, R = m.radius, [lon, lat] = lonlat(), D = S.data;
  const prisms = [];
  if (S.mass && m.plan.on) for (const f of S.mass.floors) for (const [x0, x1, y0, y1] of f.boxes) prisms.push({ ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], h: f.top });
  const others = [...D.buildings, ...D.vbuildings].filter((b) => !onSiteHidden(b));
  if (m.shade.target === 'all') for (const b of others) prisms.push({ ring: b.ring, h: bInfo(b).height });
  const [from, to] = m.shade.range.split('-').map(Number);
  const cell = Math.max(1, 2 * R / 220);
  const date = `${(m.date || AP.today()).slice(0, 4)}-12-22`;
  const sh = AP.Plan.shadowHours({ prisms, R, cell, date, lat, lon, from, to });
  const pos = [], col = [], c = new THREE.Color(), area = [0, 0, 0, 0];
  const H = (i, j) => sh.hours[j * sh.nx + i];
  for (let j = 0; j < sh.nx; j++) for (let i = 0; i < sh.nx; i++) {
    const v = H(i, j);
    if (v < 1) continue;
    const k = v >= 4 ? 3 : v >= 3 ? 2 : v >= 2 ? 1 : 0;
    const x0 = i * cell - R, y0 = j * cell - R, x1 = x0 + cell, y1 = y0 + cell;
    if (!(S.site && AP.Plan.inside([x0 + cell / 2, y0 + cell / 2], S.site.ring))) area[k] += cell * cell;
    c.set(SHADE[k][1]);
    const q = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x, y, S.g(x, y) + 0.35]);
    for (const t of [0, 1, 2, 0, 2, 3]) { pos.push(...q[t]); col.push(c.r, c.g, c.b); }
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    group('shade').add(new THREE.Mesh(g, mat));
  }
  // 주변 건물 중 무게중심이 2시간·4시간 이상 그늘인 동 수
  let n2 = 0, n4 = 0;
  for (const b of others) {
    if (S.site && AP.Plan.inside(M3.centroid(b.ring), S.site.ring)) continue;
    const [x, y] = M3.centroid(b.ring), i = Math.floor((x + R) / cell), j = Math.floor((y + R) / cell);
    if (i < 0 || j < 0 || i >= sh.nx || j >= sh.nx) continue;
    const v = H(i, j); if (v >= 2) n2++; if (v >= 4) n4++;
  }
  S.shadeRes = { area, n2, n4, from, to, date, samples: sh.samples, target: m.shade.target };
}

/* ── 대지 분석 요약 ───────────────────────────── */
const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
function analyze() {
  const T = S.terr, D = S.data, a = {};
  if (!T.flat) {
    const h = (x, y) => T.height(x, y), r = 15;
    const gx = (h(r, 0) - h(-r, 0)) / (2 * r), gy = (h(0, r) - h(0, -r)) / (2 * r);
    a.slope = Math.hypot(gx, gy) * 100;
    const az = (Math.atan2(-gx, -gy) * 180 / Math.PI + 360) % 360;
    a.aspect = a.slope < 2 ? '평탄' : `${DIRS[Math.round(az / 45) % 8]}향 경사`;
    if (S.site) {
      const [x0, y0, x1, y1] = AP.Plan.bbox(S.site.ring), st = Math.max(0.5, (x1 - x0) / 30);
      let lo = Infinity, hi = -Infinity;
      for (let y = y0; y <= y1; y += st) for (let x = x0; x <= x1; x += st) if (AP.Plan.inside([x, y], S.site.ring)) { const z = h(x, y); if (z < lo) lo = z; if (z > hi) hi = z; }
      if (isFinite(lo)) { a.zLo = lo; a.zHi = hi; }
    }
  }
  if (S.site) { a.parcelArea = AP.Plan.area(S.site.ring); a.virtual = S.site.virtual; }
  const near = [...D.buildings, ...D.vbuildings].filter((b) => { const c = M3.centroid(b.ring); return Math.hypot(c[0], c[1]) <= 100 && !(S.site && AP.Plan.inside(c, S.site.ring)); });
  if (near.length) {
    const fl = near.map((b) => bInfo(b).floors), uses = {};
    for (const b of near) { const u = bInfo(b).use; uses[u] = (uses[u] || 0) + 1; }
    a.near = { n: near.length, avg: fl.reduce((s, x) => s + x, 0) / fl.length, max: Math.max(...fl),
      uses: Object.entries(uses).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([u, n]) => `${(M3.USES.find((x) => x.id === u) || {}).name || u} ${n}`) };
  }
  return a;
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
  S.designRoot.visible = !!m.layers.design && !!S.designObj;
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
    if (m.time > 18) { stopPlay(); m.time = 18; persist(); }
    setupSun(); sunText(); draw();
  }, 120);
  sunText();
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
  S.viewSet = true; S.viewKind = kind;
  const bar = S.root && S.root.querySelector('.m3-bar');
  if (bar) bar.querySelectorAll('[data-m3a=view]').forEach((b) => b.classList.toggle('on', b.dataset.v === kind));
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
        docs.push(...inner.map((d) => ({ ...d, from: f.name })));
      } else docs.push({ name: f.name, data: buf });
    }
    const raw = S.raw || {};
    raw.dxf = raw.dxf || [];
    let site = raw.lonlat || null;
    if (!site) { try { site = await M3.sitePoint(p); } catch (e) { site = null; } }
    for (const f of docs) {
      if (AP.DXF.isDWG(f.name, f.data)) { S.msg = `${f.name} DWG 변환 중…`; panel(); }
      const parsed = AP.DXF.parse(await AP.DXF.readFile(f.name, f.data));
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
        if (raw.addr == null) raw.addr = p.site.address || '';
      }
      // 저장 용량을 줄이려고 대상지 반경 1.5km 밖 요소는 버림
      const [cx, cy] = M3.center(raw, m.crs), K = 1500;
      parsed.ents = parsed.ents.filter((e) => { for (let i = 0; i < e.p.length; i += 3) if (Math.abs(e.p[i] - cx) < K && Math.abs(e.p[i + 1] - cy) < K) return true; return false; });
      if (!parsed.ents.length) { S.warn = `${f.name}: 대상지 1.5km 안에 요소가 없어 건너뛰었습니다.`; continue; }
      const layers = {}; for (const e of parsed.ents) layers[e.l] = (layers[e.l] || 0) + 1;
      // 이 도면이 덮는 1:5,000 도엽(범위 모서리를 20m 안쪽으로 줄여 경계에 걸친 이웃 도엽은 빼고 계산)
      const sheets = new Set();
      try {
        const a = AP.Proj.inverse(x0 + 20, y0 + 20, m.crs), b = AP.Proj.inverse(x1 - 20, y1 - 20, m.crs);
        if (b[0] > a[0] && b[1] > a[1] && b[0] - a[0] < 0.2 && b[1] - a[1] < 0.2) {
          for (let lat = a[1]; lat <= b[1] + 1e-9; lat += 0.0125) for (let lon = a[0]; lon <= b[0] + 1e-9; lon += 0.0125) sheets.add(M3.sheet5000(Math.min(lon, b[0]), Math.min(lat, b[1])));
          for (const [lo, la] of [[a[0], a[1]], [a[0], b[1]], [b[0], a[1]], [b[0], b[1]]]) sheets.add(M3.sheet5000(lo, la));
        }
      } catch (e) { /* 좌표 변환 실패: 이름으로만 대조 */ }
      raw.dxf = raw.dxf.filter((d) => d.name !== f.name);
      raw.dxf.push({ name: f.name, from: f.from || '', sheets: [...sheets], layers, ents: parsed.ents });
    }
    raw.crs = m.crs;
    S.raw = raw;
    await M3.store(p.id, raw);
    saveP();
    S.msg = `수치지형도 ${docs.length}개를 불러왔습니다.`;
    S.busy = false;
    rebuild(true);
  } catch (err) { S.msg = '불러오기 실패: ' + err.message; }
  S.busy = false; panel();
}

/* 공개 표고 + 브이월드(인증키가 있을 때). force면 있는 자료도 다시 받는다 */
async function autoLoad(o = {}) {
  const p = S.p;
  if (S.busy) return;
  let ll = o.ll || (S.raw && S.raw.lonlat) || siteLL(p);
  if (!ll) { try { ll = await M3.sitePoint(p); } catch (e) { ll = null; } }
  if (S.p !== p) return;
  if (!ll) { if (!o.silent) S.msg = '대상지 위치를 알 수 없습니다. 01 대지 정보에서 주소를 조회하세요.'; panel(); empty(); return; }
  const raw = S.raw || {};
  raw.lonlat = ll; raw.addr = p.site.address || '';
  const needDem = o.force || !raw.dem, needVw = !!AP.VWorld.key() && (o.force || !raw.vw);
  S.raw = raw;
  if (!needDem && !needVw) { if (o.note) S.msg = o.note; rebuild(true); return; }
  S.busy = true; S.msg = '공개 표고로 지형을 만드는 중…'; panel(); empty();
  const notes = [];
  if (needDem) {
    try { raw.dem = await M3.fetchDEM(ll, DEM_HALF); notes.push(`표고점 ${fmt(raw.dem.pts.length / 3, 0)}개`); }
    catch (err) { notes.push('지형 실패: ' + err.message); }
  }
  if (needVw) {
    S.msg = '브이월드에서 주변 건물·지적을 불러오는 중…'; panel();
    try {
      raw.vw = await M3.fetchVWorld(ll, Math.max(p.model.radius, 300) + 100, p.site.pnus && p.site.pnus.length ? p.site.pnus : p.site.pnu);
      notes.push(`건물 ${raw.vw.buildings.length}동 · 필지 ${raw.vw.parcels.length}개`);
    } catch (err) { notes.push('브이월드 실패: ' + err.message); }
  } else if (!AP.VWorld.key()) notes.push('브이월드 인증키가 없어 주변 건물은 건너뜀(프로젝트 · 설정)');
  S.busy = false;
  if (S.p !== p) return;
  try { await M3.store(p.id, raw); } catch (e) { /* 저장 실패는 화면 표시에 영향 없음 */ }
  S.msg = (o.note ? o.note + ' ' : '') + notes.join(' · ');
  rebuild(true);
}

async function loadVWorld() {
  const p = S.p, m = p.model;
  if (!AP.VWorld.key()) { S.msg = '브이월드 인증키가 없습니다(프로젝트 · 설정).'; return panel(); }
  S.busy = true; S.msg = '브이월드에서 주변 건물·지적을 불러오는 중…'; panel();
  try {
    let ll = S.raw && S.raw.lonlat;
    if (!ll) ll = await M3.sitePoint(p);
    if (!ll) throw new Error('대상지 위치를 알 수 없습니다. 1번 탭에서 주소를 조회하세요.');
    const vw = await M3.fetchVWorld(ll, Math.max(m.radius, 300) + 100, p.site.pnus && p.site.pnus.length ? p.site.pnus : p.site.pnu);
    const raw = S.raw || {};
    raw.lonlat = raw.lonlat || ll;
    if (raw.addr == null) raw.addr = p.site.address || '';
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

/* ── 설계 모델(OBJ·glTF) ───────────────────────── */
async function openDesign(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['obj', 'glb', 'gltf'].includes(ext)) { S.msg = 'OBJ, GLB, glTF 파일만 열 수 있습니다.'; return panel(); }
  if (!S.raw) { S.msg = '먼저 지형을 불러오세요.'; return panel(); }
  S.raw.design = { name: file.name, type: ext, data: await file.arrayBuffer(), at: new Date().toISOString() };
  const m = S.p.model;
  Object.assign(m.design, { unit: 'auto', up: 'auto', dx: 0, dy: 0, rot: 0, dz: 0 });
  m.layers.design = true;
  if (m.plan.on) { m.plan.on = false; m.layers.plan = false; }
  try { await M3.store(S.p.id, S.raw); } catch (e) { S.warn = '모델이 커서 이 브라우저에 저장하지 못했습니다(화면에는 보임).'; }
  S.msg = `설계 모델 ${file.name}을(를) 불러왔습니다. 계획 매스는 숨겼습니다.`;
  persist();
  rebuild();
}

async function ensureDesign() {
  const ds = S.raw && S.raw.design;
  if (!ds) {
    if (S.designObj) disposeObj(S.designObj);
    S.designObj = null; S.designKey = null; placeDesign(); return;
  }
  if (S.designKey === ds) { placeDesign(); return; }
  S.designKey = ds;
  let obj = null;
  try {
    if (ds.type === 'obj') {
      obj = new OBJLoader().parse(new TextDecoder().decode(ds.data));
      obj.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshLambertMaterial({ color: '#f2f2ef', side: THREE.DoubleSide }); });
    } else {
      const data = ds.type === 'gltf' ? new TextDecoder().decode(ds.data) : ds.data;
      obj = (await new GLTFLoader().parseAsync(data, '')).scene;
    }
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  } catch (err) { S.msg = '설계 모델을 읽지 못했습니다: ' + err.message; obj = null; }
  if (S.designKey !== ds) { if (obj) disposeObj(obj); return; }
  if (S.designObj) disposeObj(S.designObj);
  S.designObj = obj;
  placeDesign(); visibility(); applyStyle(); panel(); draw();
}
function disposeObj(o) { o.traverse((x) => { if (x.geometry) x.geometry.dispose(); if (x.material && x.material !== S.edgeMat) [].concat(x.material).forEach((mm) => mm.dispose()); }); }

/* 단위·위쪽 축을 맞추고, 바닥 중심을 원점(+이동)에 놓는다 */
function placeDesign() {
  const root = S.designRoot, obj = S.designObj, m = S.p.model, ds = m.design;
  root.clear();
  S.designInfo = null;
  if (!obj) { root.visible = false; return; }
  const type = S.raw.design.type;
  const inner = new THREE.Group();
  inner.add(obj);
  obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0); obj.scale.set(1, 1, 1);
  obj.updateMatrixWorld(true);
  const e0 = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
  const up = ds.up !== 'auto' ? ds.up : type !== 'obj' ? 'y' : e0.y < e0.z ? 'y' : 'z';
  const ext = Math.max(e0.x, e0.y, e0.z);
  // 자동 단위: 건물 크기(약 40m)에 가장 가까워지는 단위
  const unit = ds.unit !== 'auto' ? ds.unit : [['m', 1], ['cm', 0.01], ['mm', 0.001]].reduce((best, u) => (Math.abs(Math.log10(ext * u[1] / 40)) < Math.abs(Math.log10(ext * best[1] / 40)) ? u : best))[0];
  if (up === 'y') obj.rotation.x = Math.PI / 2;
  obj.scale.setScalar({ m: 1, cm: 0.01, mm: 0.001 }[unit]);
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj), c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
  obj.position.set(-c.x, -c.y, -b.min.z);
  const dx = +ds.dx || 0, dy = +ds.dy || 0;
  inner.rotation.z = (+ds.rot || 0) * Math.PI / 180;
  inner.position.set(dx, dy, (S.g ? S.g(dx, dy) : 0) + (+ds.dz || 0));
  root.add(inner);
  root.visible = !!m.layers.design;
  S.designInfo = { up, unit, size: [size.x, size.y, size.z] };
}

/* ── 렌더링 스타일 · 고해상도 · 장면 ───────────── */
const STYLES = [['normal', '기본'], ['white', '화이트'], ['line', '선']];
function groupName(o) {
  for (let x = o; x; x = x.parent) { if (x.parent === S.model) return x.name.split(':')[0]; if (x === S.designRoot) return 'design'; }
  return '';
}
function applyStyle() {
  const st = S.p.model.render.style, white = st !== 'normal';
  S.scene.background.set(white ? '#ffffff' : '#eceef0');
  const meshes = [];
  for (const root of [S.model, S.designRoot]) root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const gname = groupName(o);
    if (!o.userData.orig) o.userData.orig = o.material;
    if (o.userData.edges) { o.remove(o.userData.edges); o.userData.edges.geometry.dispose(); o.userData.edges = null; }
    if (!white || gname === 'shade' || gname === 'envelope') {
      if (o.material !== o.userData.orig) { o.material.dispose(); o.material = o.userData.orig; }
      continue;
    }
    if (o.material === o.userData.orig) o.material = new THREE.MeshLambertMaterial({ color: gname === 'terrain' ? '#efefec' : '#fbfbf9', side: THREE.DoubleSide });
    if (st === 'line' && gname !== 'terrain') {
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 25), S.edgeMat);
      o.add(e); o.userData.edges = e;
    }
  }
}
/* 해상도 배율로 다시 그려 이미지로(가로 최대 8,000px) */
function snapshot(scale) {
  const r = S.renderer, pr = r.getPixelRatio(), size = r.getSize(new THREE.Vector2());
  const k = Math.max(1, Math.min(scale || 1, 8000 / size.x));
  r.setPixelRatio(k); r.setSize(size.x, size.y, false); draw();
  const url = r.domElement.toDataURL('image/png');
  r.setPixelRatio(pr); r.setSize(size.x, size.y, false); draw();
  return url;
}
function goView(v) {
  if (!v) return;
  const m = S.p.model;
  m.date = v.date; m.time = v.time;
  if (v.style && v.style !== m.render.style) { m.render.style = v.style; applyStyle(); }
  S.viewKind = v.kind || '3d';
  S.camera.position.set(...v.pos); S.controls.target.set(...v.target); S.controls.update();
  setupSun(); bar(); panel(); draw(); persist();
}
async function exportViews() {
  const m = S.p.model;
  for (const v of m.views) {
    goView(v);
    await new Promise((r) => setTimeout(r, 250));
    download(`${S.p.name}_${v.name}.png`, snapshot(m.render.res));
    await new Promise((r) => setTimeout(r, 400));
  }
}

/* ── 배치도 DXF: 실좌표(m), 등고선 표고, 건물 두께 = 높이 ── */
function exportDXF() {
  const m = S.p.model, D = S.data, T = S.terr, R = m.radius;
  if (!D) return;
  const [cx, cy] = S.c0, P2 = (q) => [q[0] + cx, q[1] + cy];
  const inside = (pts) => pts.some((q) => Math.abs(q[0]) <= R && Math.abs(q[1]) <= R);
  const zReal = (x, y) => (T.flat ? 0 : T.height(x, y));
  const layers = [['C-TOPO-MINR', 8], ['C-TOPO-MAJR', 33], ['C-TOPO-SPOT', 7], ['C-PROP', 8], ['A-SITE', 1], ['A-SITE-PCL', 8], ['A-BLDG-EXST', 9], ['A-BLDG-TEXT', 7],
    ['A-PLAN-FTPT', 5], ['A-PLAN-MASS', 4], ['C-ROAD', 9], ['C-WATR', 5], ['C-FCLT', 8], ['C-VEGE', 3], ['C-BNDY', 6], ['C-MISC', 8]].map(([name, color]) => ({ name, color }));
  const ents = [];
  // 등고선
  if (D.terrainSrc === 'dem' && !T.flat) {
    const ci = +m.cint || 5, g = M3.contoursFromGrid(T, ci), byL = new Map();
    for (let i = 0; i < g.length; i += 6) { const L = g[i + 2]; if (!byL.has(L)) byL.set(L, []); byL.get(L).push([g[i], g[i + 1], g[i + 3], g[i + 4]]); }
    for (const [L, segs] of byL) {
      const major = Math.abs(L / (ci * 5) - Math.round(L / (ci * 5))) < 1e-6;
      for (const pl of AP.DXF.chain(segs)) ents.push({ t: 'poly', l: major ? 'C-TOPO-MAJR' : 'C-TOPO-MINR', pts: pl.map(P2), elev: L, closed: false });
    }
  } else {
    for (const c of D.contours) if (inside(c)) ents.push({ t: 'poly', l: 'C-TOPO-MINR', pts: c.map(P2), elev: c[0][2] || 0 });
    for (const sp of D.spots) if (inside([sp])) ents.push({ t: 'text', l: 'C-TOPO-SPOT', x: sp[0] + cx, y: sp[1] + cy, h: 1, s: sp[2].toFixed(2) });
  }
  const LMAP = { road: 'C-ROAD', water: 'C-WATR', facility: 'C-FCLT', veg: 'C-VEGE', boundary: 'C-BNDY', other: 'C-MISC' };
  for (const [cat, list] of Object.entries(D.lines)) if (LMAP[cat]) for (const l of list) if (inside(l.pts)) ents.push({ t: 'poly', l: LMAP[cat], pts: l.pts.map(P2), closed: !!l.closed });
  const own = S.site && S.site.src;
  for (const pc of D.parcels) if (pc.site || inside(pc.ring)) ents.push({ t: 'poly', l: pc.site && !own ? 'A-SITE' : pc.site ? 'A-SITE-PCL' : 'C-PROP', pts: pc.ring.map(P2), closed: true });
  if (S.site && (S.site.virtual || own)) ents.push({ t: 'poly', l: 'A-SITE', pts: S.site.ring.map(P2), closed: true });
  for (const b of [...D.buildings, ...D.vbuildings]) {
    if (!inside(b.ring) || onSiteHidden(b)) continue;
    const i = bInfo(b);
    let base = Infinity; for (const [x, y] of b.ring) base = Math.min(base, zReal(x, y));
    ents.push({ t: 'poly', l: 'A-BLDG-EXST', pts: b.ring.map(P2), closed: true, elev: base, thick: i.height });
    const c = M3.centroid(b.ring);
    ents.push({ t: 'text', l: 'A-BLDG-TEXT', x: c[0] + cx, y: c[1] + cy, z: base, h: 2, s: `${i.floors}F` });
  }
  if (S.mass && m.plan.on && S.mass.floors.length) {
    let base = Infinity; for (const [x, y] of S.mass.fp) base = Math.min(base, zReal(x, y));
    ents.push({ t: 'poly', l: 'A-PLAN-FTPT', pts: S.mass.fp.map(P2), closed: true, elev: base });
    for (const f of S.mass.floors) for (const [x0, x1, y0, y1] of f.boxes)
      ents.push({ t: 'poly', l: 'A-PLAN-MASS', pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(P2), closed: true, elev: base + f.z0, thick: S.mass.fh });
  }
  download(`${S.p.name}_배치도_${m.crs}.dxf`, AP.DXF.write(layers, ents), 'application/dxf');
  S.msg = `배치도 DXF를 저장했습니다(${AP.Proj.CRS[m.crs].name}, 요소 ${fmt(ents.length, 0)}개).`; panel();
}

function designBody() {
  const m = S.p.model, ds = m.design, raw = S.raw, I = S.designInfo;
  const row = (label, ctl) => `<label class="m3-f"><span>${label}</span>${ctl}</label>`;
  const num = (k, step, unit) => `<span class="m3-u"><input type="number" step="${step}" data-m3="ds" data-k="${k}" value="${esc(ds[k])}">${unit ? `<em>${unit}</em>` : ''}</span>`;
  const sel = (k, opts) => `<select data-m3="ds" data-k="${k}">${opts.map(([v, n]) => `<option value="${v}" ${ds[k] === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  const file = `<label class="btn small">${raw && raw.design ? '다른 모델' : '설계 모델 열기 (OBJ·GLB)'}<input type="file" accept=".obj,.glb,.gltf" data-m3="design-file" hidden></label>`;
  if (!raw || !raw.design) return `<p class="m3-note">스케치업·라이노 등에서 OBJ 또는 glTF(GLB)로 내보낸 건물 모델을 대지 위에 얹어 그림자·렌더링을 확인합니다.</p><div class="m3-btns">${file}</div>`;
  return `<table class="m3-kv"><tbody><tr><th>파일</th><td>${esc(raw.design.name)}</td></tr>
      ${I ? `<tr><th>크기</th><td>${fmt(I.size[0])} × ${fmt(I.size[1])} m, 높이 ${fmt(I.size[2])} m</td></tr>` : '<tr><th>상태</th><td class="muted">읽는 중…</td></tr>'}</tbody></table>
    ${row('단위', sel('unit', [['auto', `자동${I && ds.unit === 'auto' ? ` (${I.unit})` : ''}`], ['m', 'm'], ['cm', 'cm'], ['mm', 'mm']]))}
    ${row('위쪽 축', sel('up', [['auto', `자동${I && ds.up === 'auto' ? ` (${I.up.toUpperCase()})` : ''}`], ['z', 'Z (라이노·캐드)'], ['y', 'Y (스케치업 OBJ·glTF)']]))}
    ${row('이동 동·북', `<span class="m3-pair">${num('dx', 0.5, 'm')}${num('dy', 0.5, 'm')}</span>`)}
    ${row('회전 · 높이', `<span class="m3-pair">${num('rot', 1, '°')}${num('dz', 0.1, 'm')}</span>`)}
    <div class="m3-btns">${file}<button class="small ghost danger" data-m3a="design-remove">빼기</button></div>
    <p class="m3-note">모델 바닥 중심을 대상지 중심에 놓습니다. 높이는 그 자리 지형 기준 조정값입니다.</p>`;
}

function renderBody() {
  const m = S.p.model, r = m.render;
  return `<label class="m3-f"><span>스타일</span><select data-m3="rd" data-k="style">${STYLES.map(([v, n]) => `<option value="${v}" ${r.style === v ? 'selected' : ''}>${n}${v === 'white' ? ' (흰 모형)' : v === 'line' ? ' (흰 모형 + 윤곽선)' : ''}</option>`).join('')}</select></label>
    <label class="m3-f"><span>이미지 해상도</span><select data-m3="rd" data-k="res">${[[1, '화면 그대로'], [2, '2배'], [4, '4배 (인쇄용)']].map(([v, n]) => `<option value="${v}" ${+r.res === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="m3-btns"><button class="small" data-m3a="png">이미지 저장</button><button class="small" data-m3a="view-save">현재 화면을 장면으로 저장</button></div>
    ${m.views.length ? `<table class="m3-views"><tbody>${m.views.map((v) => `<tr><td><button class="link" data-m3a="view-go" data-id="${v.id}">${esc(v.name)}</button></td>
      <td class="muted">${esc(v.date.slice(5))} ${hhmm(v.time)}</td><td><button class="x" data-m3a="view-del" data-id="${v.id}" title="삭제">×</button></td></tr>`).join('')}</tbody></table>
      <div class="m3-btns"><button class="small" data-m3a="view-all">모든 장면 이미지로 저장</button></div>` : '<p class="m3-note">카메라 위치·날짜·시각·스타일을 장면으로 저장해 같은 구도로 다시 볼 수 있습니다.</p>'}`;
}

/* ── 패널 · 도구 막대 · 상태 표시줄 ───────────── */
function sunText() {
  if (!S.root) return;
  const m = S.p.model, s = S.sunPos;
  const el = S.root.querySelector('.m3-sun');
  if (el && s) el.innerHTML = `<b>${hhmm(m.time)}</b><span>고도 ${fmt(s.altitude)}°</span><span>방위 ${fmt(s.azimuth)}°</span>${s.altitude <= 0 ? '<span class="badge na">일몰</span>' : ''}`;
  const r = S.root.querySelector('[data-m3=time]');
  if (r && document.activeElement !== r) r.value = m.time;
  const b = S.root.querySelector('.m3-play');
  if (b) { b.textContent = playT ? '❚❚' : '▶'; b.classList.toggle('on', !!playT); }
}

function bar() {
  const el = S.root && S.root.querySelector('.m3-bar');
  if (!el) return;
  const m = S.p.model;
  el.innerHTML = `
    <div class="m3-seg">${[['3d', '투시'], ['top', '평면']].map(([v, n]) => `<button class="small ${S.viewKind === v ? 'on' : ''}" data-m3a="view" data-v="${v}">${n}</button>`).join('')}</div>
    <div class="m3-seg" title="렌더링 스타일">${STYLES.map(([v, n]) => `<button class="small ${m.render.style === v ? 'on' : ''}" data-m3a="style" data-v="${v}">${n}</button>`).join('')}</div>
    <i class="m3-sep"></i>
    <label class="m3-tog"><input type="checkbox" data-m3="shadow" ${m.shadow ? 'checked' : ''}>그림자</label>
    <label class="m3-tog"><input type="checkbox" data-m3="tint" ${m.tint ? 'checked' : ''}>표고 색상</label>
    <label class="m3-tog"><input type="checkbox" data-m3="useColor" ${m.useColor ? 'checked' : ''}>용도 색</label>
    <i class="m3-sep"></i>
    <label class="m3-tog">높이 과장<select data-m3="exag">${[1, 1.5, 2, 3].map((x) => `<option value="${x}" ${+m.exag === x ? 'selected' : ''}>×${x}</option>`).join('')}</select></label>
    <span class="m3-grow"></span>
    <button class="small" data-m3a="png" title="현재 화면을 이미지로 저장(해상도 ${m.render.res}배)">PNG</button>
    <button class="small" data-m3a="obj" ${S.data ? '' : 'disabled'} title="보이는 레이어를 OBJ로 저장(라이노·스케치업)">OBJ</button>
    <button class="small" data-m3a="dxf" ${S.data ? '' : 'disabled'} title="배치도 바탕 DXF(실좌표·등고선 표고·건물 높이)">DXF</button>`;
}

function status() {
  const el = S.root && S.root.querySelector('.m3-status');
  if (!el) return;
  const m = S.p.model, ll = S.raw && S.raw.lonlat, st = S.stats, D = S.data;
  const src = D ? { dxf: '수치지형도', dem: '공개 표고(개략)', none: '평지' }[D.terrainSrc] : '-';
  el.innerHTML = [
    `<span>${esc(AP.Proj.CRS[m.crs].name.split(' ')[0])}</span>`,
    ll ? `<span>원점 ${ll[1].toFixed(5)}, ${ll[0].toFixed(5)}</span>` : '<span>원점 미정</span>',
    st ? `<span>대상지 표고 <b>${fmt(st.z)} m</b></span><span>경사 ${fmt(st.slope)}%</span><span>범위 ${fmt(st.zMin)}–${fmt(st.zMax)} m</span>` : '',
    `<span>지형 ${src}</span>`,
    S.busy ? '<span class="m3-busy">불러오는 중…</span>' : '',
  ].join('');
  const lg = S.root.querySelector('.m3-legend');
  if (lg) {
    const elev = !!(st && m.tint && m.layers.terrain && m.render.style === 'normal'), sh = !!(S.shadeRes && m.layers.shade);
    lg.hidden = !elev && !sh;
    lg.innerHTML = sh ? `<div class="m3-lg-h">동지 그늘 시간</div><div class="m3-lg-sh">${SHADE.map(([h, c], k) => `<span><i style="background:${c}"></i>${k === 3 ? `${h}시간 이상` : `${h}–${h + 1}시간`}</span>`).join('')}</div>` : '';
    if (elev) {
      const pos = (1 - (st.z - st.zMin) / ((st.zMax - st.zMin) || 1)) * 100;
      lg.innerHTML += `<div class="m3-lg-h">표고 m</div><div class="m3-lg-b"><div class="m3-ramp" style="background:linear-gradient(to top,${RAMP.map(([t, c]) => `${c} ${t * 100}%`).join(',')})"></div>
        <div class="m3-lg-l">${pos > 14 ? `<span style="top:0">${fmt(st.zMax, 0)}</span>` : ''}${pos < 86 ? `<span style="top:100%">${fmt(st.zMin, 0)}</span>` : ''}<span class="m3-lg-site" style="top:${pos}%">대상지 ${fmt(st.z, 0)}</span></div></div>`;
    }
  }
}

function anaBody() {
  const a = S.ana;
  if (!a) return '<p class="m3-note">지형을 불러오면 대지 표고·경사·주변 현황을 정리합니다.</p>';
  const tr = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  return `<table class="m3-kv"><tbody>
    ${a.parcelArea ? tr(S.site.src === 'plan' ? '계획 대지 면적' : S.site.src ? `대지 면적(${AP.SiteGeo.active(S.p).length}필지)` : '필지 면적', `${fmt(a.parcelArea)} ㎡${a.virtual ? ' <span class="badge na">가상 대지</span>' : ''}${!a.virtual && AP.num(S.p.site.siteArea) ? ` <span class="muted">(입력 ${fmt(AP.num(S.p.site.siteArea))})</span>` : ''}`) : ''}
    ${a.zLo != null ? tr('대지 표고', `${fmt(a.zLo)} – ${fmt(a.zHi)} m <span class="muted">(고저차 ${fmt(a.zHi - a.zLo)} m)</span>`) : ''}
    ${a.slope != null ? tr('경사', `${fmt(a.slope)}% · ${a.aspect}`) : ''}
    ${a.near ? tr('주변 100m', `${a.near.n}동 · 평균 ${fmt(a.near.avg)}층 · 최고 ${a.near.max}층`) + tr('주변 용도', esc(a.near.uses.join(' · '))) : tr('주변 100m', '<span class="muted">건물 정보 없음</span>')}
  </tbody></table>
  ${a.virtual ? '<p class="m3-note">브이월드 필지 경계가 없어 대지면적으로 만든 정사각형을 씁니다.</p>' : ''}`;
}

function planBody() {
  const m = S.p.model, pl = m.plan, M = S.mass;
  if (!S.site) return '<p class="m3-note">대상지 필지 경계(브이월드)나 대지면적(01 대지 정보)이 있어야 매스를 만들 수 있습니다.</p>';
  const row = (label, ctl) => `<label class="m3-f"><span>${label}</span>${ctl}</label>`;
  const num = (k, v, step = 0.1, unit = '') => `<span class="m3-u"><input type="number" step="${step}" data-m3="pl" data-k="${k}" value="${esc(v)}">${unit ? `<em>${unit}</em>` : ''}</span>`;
  const chk = (k, label, dis) => `<label class="m3-tog"><input type="checkbox" data-m3="pl" data-k="${k}" ${pl[k] ? 'checked' : ''} ${dis ? 'disabled' : ''}>${label}</label>`;
  let res = '';
  if (M) {
    const d = M.d, sa = M.siteArea;
    const bcr = sa ? M.ba / sa * 100 : null, far = sa ? M.gfa / sa * 100 : null;
    const judge = (ok) => (ok == null ? '<span class="badge na">-</span>' : ok ? '<span class="badge ok">적합</span>' : '<span class="badge req">초과</span>');
    const tol = 0.5;
    res = `<table class="m3-res"><thead><tr><th></th><th>계획</th><th>허용</th><th></th></tr></thead><tbody>
      <tr><th>건축면적</th><td>${fmt(M.ba)}㎡<small>${fmt(bcr)}%</small></td><td>${d.maxBuildingArea ? `${fmt(d.maxBuildingArea)}㎡<small>${fmt(d.bcr)}%</small>` : '-'}</td><td>${judge(d.maxBuildingArea ? M.ba <= d.maxBuildingArea + tol : null)}</td></tr>
      <tr><th>지상 연면적</th><td>${fmt(M.gfa)}㎡<small>${fmt(far)}%</small></td><td>${d.maxGfaAbove ? `${fmt(d.maxGfaAbove)}㎡<small>${fmt(d.far)}%</small>` : '-'}</td><td>${judge(d.maxGfaAbove ? M.gfa <= d.maxGfaAbove + tol : null)}</td></tr>
      <tr><th>높이</th><td>${fmt(M.height)}m<small>지상 ${M.floors.length}층</small></td><td>${M.hLimit ? `${fmt(M.hLimit)}m` : '-'}</td><td>${judge(M.hLimit ? M.height <= M.hLimit + 1e-6 : null)}</td></tr>
      <tr><th>정북 일조</th><td colspan="2">${M.sl ? (M.clipped ? '사선에 맞춰 상층을 계단형으로 줄임' : '사선 안에 있음') : '적용 안 함'}</td><td>${M.sl ? '<span class="badge ok">반영</span>' : '<span class="badge na">-</span>'}</td></tr>
    </tbody></table>
    ${M.outside ? '<p class="m3-warn">매스 바닥이 대지 경계를 벗어납니다.</p>' : ''}
    ${!d.maxGfaAbove && M.auto ? '<p class="m3-warn">용도지역·대지면적이 없어 용적률 한도를 모릅니다. 01 대지 정보을 채우면 최대 규모로 쌓습니다.</p>' : ''}`;
  }
  const applies = AP.zoneByCode(S.p.site.zone) && AP.zoneByCode(S.p.site.zone).residential;
  return `
    ${row('방식', `<select data-m3="pl" data-k="mode"><option value="auto" ${pl.mode === 'auto' ? 'selected' : ''}>최대 규모 (법정 한도까지)</option><option value="rect" ${pl.mode === 'rect' ? 'selected' : ''}>직접 입력 (직사각형)</option></select>`)}
    ${pl.mode === 'auto' ? row('대지 경계 이격', num('setback', pl.setback, 0.1, 'm'))
      : row('가로 × 세로', `<span class="m3-pair">${num('w', pl.w, 0.5)}${num('d', pl.d, 0.5)}</span>`) + row('회전 · 층수', `<span class="m3-pair">${num('rot', pl.rot, 1, '°')}${num('floors', pl.floors, 1, '층')}</span>`) + row('중심 이동 동·북', `<span class="m3-pair">${num('dx', pl.dx, 0.5)}${num('dy', pl.dy, 0.5)}</span>`)}
    ${row('층고', num('fh', pl.fh, 0.1, 'm'))}
    <div class="m3-togs">${chk('on', '매스 표시')}${chk('sun', applies ? '정북 일조 사선 적용' : '정북 일조 (주거지역 아님)', !applies)}${chk('hideIn', '대지 안 기존 건물 숨김')}</div>
    ${res}
    <div class="m3-btns"><button class="small" data-m3a="layer-on" data-id="envelope">${m.layers.envelope ? '허용 범위 숨기기' : '허용 범위(사선·높이) 보기'}</button>
      ${M && M.floors.length ? '<button class="small" data-m3a="pl-apply" title="층수·연면적·높이·층고를 02 법규 검토의 계획 규모에 넣습니다">법규 검토에 반영</button>' : ''}</div>
    <p class="m3-note">격자 0.5m 단위 개략 계산입니다. 대지안의 공지·도로사선·주차·코어 등은 따로 검토하세요.</p>`;
}

function shadeBody() {
  const m = S.p.model, sh = m.shade, r = S.shadeRes;
  const sel = (k, opts) => `<select data-m3="sh" data-k="${k}">${opts.map(([v, n]) => `<option value="${v}" ${sh[k] === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  return `<label class="m3-f"><span>그림자 대상</span>${sel('target', [['plan', '계획 매스만'], ['all', '계획 매스 + 주변 건물']])}</label>
    <label class="m3-f"><span>시간대</span>${sel('range', [['9-15', '09–15시 (연속 일조 기준)'], ['8-16', '08–16시 (총 일조 기준)']])}</label>
    <div class="m3-btns"><button class="small ${sh.on ? '' : 'primary'}" data-m3a="sh-run">${sh.on ? '다시 계산' : '동지 일영 분석'}</button>${sh.on ? '<button class="small ghost" data-m3a="sh-off">끄기</button>' : ''}</div>
    ${r ? `<table class="m3-kv"><tbody>
      <tr><th>대지 밖 그늘</th><td>${SHADE.map(([h], k) => `${k === 3 ? `${h}시간+` : `${h}–${h + 1}h`} ${fmt(r.area[k], 0)}㎡`).join('<br>')}</td></tr>
      <tr><th>주변 건물</th><td>2시간 이상 ${r.n2}동 · 4시간 이상 ${r.n4}동</td></tr></tbody></table>` : ''}
    <p class="m3-note">${(m.date || AP.today()).slice(0, 4)}년 동지 기준, 30분 간격. 지형은 평지로 보고 건물을 각기둥으로 계산한 참고값입니다(일조 분쟁 검토는 전문 분석으로 확인).</p>`;
}

function panel() {
  const el = S.root && S.root.querySelector('.m3-panel');
  if (!el) return;
  bar(); status(); sunText();
  const p = S.p, m = p.model, raw = S.raw, D = S.data;
  const count = {
    terrain: S.terr && !S.terr.flat ? S.terr.points : 0, contour: D ? S.cCount || 0 : 0, spot: D ? D.spots.length : 0,
    building: D ? D.buildings.length : 0, vbuilding: D ? D.vbuildings.length : 0,
    plan: S.mass && S.p.model.plan.on ? S.mass.floors.length : 0, envelope: S.mass && S.mass.envelope ? 1 : 0, shade: S.shadeRes ? 1 : 0, design: S.designObj ? 1 : 0, parcel: D ? D.parcels.length : 0, site: D && D.parcels.some((x) => x.site) ? 1 : 0,
  };
  if (D) for (const [k, v] of Object.entries(D.lines)) if (v.length) count[k] = (count[k] || 0) + v.length;
  const useCount = {};
  let bTotal = 0;
  if (D) for (const b of [...D.buildings, ...D.vbuildings]) { b.key = b.key || bKey(b.ring); const u = bInfo(b).use; useCount[u] = (useCount[u] || 0) + 1; bTotal++; }
  const dxfLayers = {};
  for (const f of (raw && raw.dxf) || []) for (const [l, n] of Object.entries(f.layers)) dxfLayers[l] = (dxfLayers[l] || 0) + n;
  const shownCats = M3.CATS.filter((c) => c.id !== 'ignore' && (c.id === 'terrain' || c.id === 'site' || count[c.id]));
  const presets = [['동지', '12-22'], ['춘분', '03-20'], ['하지', '06-21'], ['추분', '09-23']];
  const yr = (m.date || AP.today()).slice(0, 4);
  const ll = (raw && raw.lonlat) || siteLL(p);
  const key = !!AP.VWorld.key();

  const sec = (id, title, meta, body) => `<details class="m3-sec" data-sec="${id}" ${(m.fold[id] ?? (S.ui && S.ui.embed && id === 'site')) ? '' : 'open'}>
    <summary><span>${title}</span><em>${meta || ''}</em></summary><div class="m3-sec-b">${body}</div></details>`;
  const row = (label, ctl) => `<label class="m3-f"><span>${label}</span>${ctl}</label>`;
  const sel = (k, opts, v) => `<select data-m3="${k}">${opts.map(([x, n]) => `<option value="${x}" ${String(v) === String(x) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  const badge = (cls, t) => `<span class="badge ${cls}">${t}</span>`;
  const tsrc = D && D.terrainSrc;
  const srcRows = [
    ['지형', tsrc === 'dxf' ? badge('ok', '수치지형도') : tsrc === 'dem' ? badge('ok', '공개 표고') : badge('na', '없음'),
      tsrc === 'dem' && raw && raw.dem ? `약 30m 격자 · ${fmt(raw.dem.pts.length / 3, 0)}점` : tsrc === 'dxf' ? `등고선 ${fmt(D.contours.length, 0)}개` : ''],
    ['주변 건물', raw && raw.vw ? badge('ok', '브이월드') : key ? badge('na', '없음') : badge('chk', '인증키 없음'),
      raw && raw.vw ? `${fmt(raw.vw.buildings.length, 0)}동 · ${raw.vw.at.slice(0, 10)}` : key ? '' : '프로젝트 · 설정에서 입력'],
    ['지적', raw && raw.vw ? badge('ok', '브이월드') : badge('na', '없음'), raw && raw.vw ? `${fmt(raw.vw.parcels.length, 0)}필지` : ''],
    ['수치지형도', raw && raw.dxf && raw.dxf.length ? badge('ok', `${raw.dxf.length}개`) : badge('na', '없음'),
      raw && raw.dxf && raw.dxf.length ? raw.dxf.map((f) => esc(f.name)).join(', ') : '정밀 작업 때 추가'],
  ];

  el.innerHTML = [
    sec('site', '대상지 · 데이터', S.busy ? '<span class="m3-busy">불러오는 중</span>' : '', `
      <div class="m3-addr"><b>${esc(p.site.address || '주소 미입력')}</b>
        <span>${ll ? `${ll[1].toFixed(5)}°N  ${ll[0].toFixed(5)}°E` : '위치 미확인 — 01 대지 정보에서 주소 조회'}</span></div>
      <table class="m3-src"><tbody>${srcRows.map(([a, b, c]) => `<tr><th>${a}</th><td>${b}</td><td>${c}</td></tr>`).join('')}</tbody></table>
      ${S.msg ? `<p class="m3-msg">${esc(S.msg)}</p>` : ''}
      ${S.warn ? `<p class="m3-warn">${esc(S.warn)}</p>` : ''}
      ${D && D.warnings.length ? D.warnings.map((w) => `<p class="m3-warn">${esc(w)}</p>`).join('') : ''}
      <div class="m3-btns">
        <button class="small" data-m3a="reload" ${S.busy ? 'disabled' : ''} title="01 대지 정보의 현재 주소 위치로 지형·주변 건물을 다시 받습니다">현재 주소로 다시 불러오기</button>
        ${raw ? '<button class="small ghost danger" data-m3a="clear">지우기</button>' : ''}
      </div>`),
    S.ui && S.ui.embed ? '' : sec('ana', '대지 분석', '', anaBody()),
    sec('plan', '계획 매스', S.mass && S.mass.floors.length ? `지상 ${S.mass.floors.length}층 · ${fmt(S.mass.gfa, 0)}㎡` : '', planBody()),
    sec('shade', '일영 분석 (동지)', S.shadeRes ? `${S.shadeRes.from}–${S.shadeRes.to}시` : '', shadeBody()),
    sec('design', '설계 모델', raw && raw.design ? esc(raw.design.name) : '', designBody()),
    sec('render', '렌더링 · 장면', m.views.length ? `장면 ${m.views.length}` : '', renderBody()),
    sec('set', '모형 설정', '', `
      ${row('모형 범위', sel('radius', [150, 250, 400, 600].map((r) => [r, `반경 ${r} m · ${r * 2} m 사방`]), m.radius))}
      ${row('지형 기준', sel('terrainSrc', [['auto', '자동 (수치지형도 우선)'], ['dem', '공개 표고'], ['dxf', '수치지형도']], m.terrainSrc))}
      ${row('등고선 간격', sel('cint', [1, 2, 5, 10].map((x) => [x, `${x} m (계곡선 ${x * 5} m)`]), m.cint))}
      ${row('좌표계', sel('crs', Object.entries(AP.Proj.CRS).map(([k, v]) => [k, v.name]), m.crs))}`),
    sec('layers', '레이어', `${shownCats.filter((c) => m.layers[c.id]).length}/${shownCats.length}`, `
      <div class="m3-list">${shownCats.map((c) => `<label class="m3-row"><input type="checkbox" data-m3="layer" data-id="${c.id}" ${m.layers[c.id] ? 'checked' : ''}>
        <i class="sw" style="background:${c.color}"></i><span>${c.name}</span><em>${count[c.id] ? fmt(count[c.id], 0) : ''}</em></label>`).join('')}</div>
      ${Object.keys(dxfLayers).length ? `<details class="m3-layermap"><summary>DXF 레이어 분류 (${Object.keys(dxfLayers).length})</summary>
        <table class="tbl small"><tbody>${Object.entries(dxfLayers).sort().map(([l, n]) => `<tr><td>${esc(l)}</td><td class="num">${n}</td>
          <td><select data-m3="lmap" data-id="${esc(l)}">${M3.CATS.filter((c) => !['terrain', 'vbuilding', 'parcel', 'site', 'plan', 'envelope', 'shade', 'design'].includes(c.id)).map((c) => `<option value="${c.id}" ${(m.layerMap[l] || M3.classify(l)) === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></details>` : ''}`),
    sec('uses', '건물 용도', bTotal ? `${fmt(bTotal, 0)}동` : '', `
      ${!bTotal ? '<p class="m3-note">주변 건물이 없습니다. 브이월드 인증키를 넣거나 수치지형도를 추가하세요.</p>' : ''}
      <div class="m3-uses" ${bTotal ? '' : 'hidden'}>
        <div class="m3-row m3-head"><span></span><span>용도</span><span>동</span><span>층고 m</span></div>
        ${M3.USES.filter((u) => useCount[u.id] || !D).map((u) => `<div class="m3-row"><input type="checkbox" data-m3="use-on" data-id="${u.id}" ${m.uses[u.id].on ? 'checked' : ''}>
          <span><i class="sw" style="background:${m.useColor ? u.color : '#d3d5d8'}"></i>${u.name}</span><em>${useCount[u.id] || ''}</em>
          <input type="number" min="1" max="20" step="0.1" data-m3="use-fh" data-id="${u.id}" value="${m.uses[u.id].fh}"></div>`).join('')}
      </div>
      ${row('층수 없는 건물', `<input type="number" min="1" step="1" data-m3="defFloors" value="${m.defFloors}">`)}
      <p class="m3-note">높이 = 층수 × 용도별 층고. 모형에서 건물을 누르면 층수·용도를 고칠 수 있습니다.</p>`),
    sec('sun', '일조 · 그림자', esc(m.date), `
      ${row('날짜', `<input type="date" data-m3="date" value="${esc(m.date)}">`)}
      <div class="m3-seg m3-seg-full">${presets.map(([n, d]) => `<button class="small ${m.date.slice(5) === d ? 'on' : ''}" data-m3a="date" data-d="${yr}-${d}">${n}</button>`).join('')}</div>
      <p class="m3-note">시각은 모형 아래 막대에서 조절합니다.</p>`),
    sec('dxf', '정밀 지형 · 수치지형도', raw && raw.dxf && raw.dxf.length ? `${raw.dxf.length}개` : '선택', `
      ${ll ? (() => {
        // 필요한 1:5,000 도엽과 이미 넣은 파일 대조(파일·ZIP 안 이름에 도엽번호가 들어 있으면 들어온 것으로 봄)
        const codes = M3.sheetsFor(ll, +m.radius), names = ((raw && raw.dxf) || []).map((f) => f.name + ' ' + (f.from || '')).join(' ');
        const have = (c) => names.includes(c) || names.includes(c.slice(0, 5) + '_' + c.slice(5)) || names.includes(c.slice(0, 5) + '-' + c.slice(5));
        const miss = codes.filter((c) => !have(c));
        return `<div class="m3-f m3-f-top"><span>필요한 도엽 1:5,000</span><div class="m3-sheets">${codes.map((c) => `<code class="${have(c) ? 'on' : ''}" data-m3a="copy" data-v="${c}" title="${have(c) ? '들어옴' : '아직 없음'} — 눌러서 복사">${c}${have(c) ? ' ✓' : ''}</code>`).join('')}</div></div>
        <p class="m3-note">${raw && raw.dxf && raw.dxf.length ? (miss.length ? `${codes.length}장 중 ${codes.length - miss.length}장 들어옴 · 빠진 도엽 ${miss.join(', ')}` : `필요한 ${codes.length}장이 모두 들어왔습니다.`) : `모형 범위(반경 ${m.radius}m)를 덮는 ${codes.length}장입니다.`} 번호 체계는 국토지리정보원 1:5,000 도엽(1:50,000 도엽을 10×10으로 나눈 1′30″ 칸)입니다.</p>
        <div class="m3-btns"><button class="small" data-m3a="copy" data-v="${(miss.length ? miss : codes).join(', ')}">${miss.length && raw && raw.dxf && raw.dxf.length ? '빠진 번호 복사' : '번호 모두 복사'}</button></div>`;
      })() : '<p class="m3-note">주소를 조회하면 도엽번호를 알려드립니다.</p>'}
      <ol class="m3-steps">
        <li><a href="${VW_PAGE}" target="_blank" rel="noopener">수치지형도 내려받기 ↗</a> — 로그인 후 위 도엽번호로 검색해 1:5,000(또는 1:1,000) DXF를 받습니다.</li>
        <li>받은 ZIP을 풀지 말고 그대로 모형 화면에 끌어다 놓습니다. 여러 장·넓은 범위 ZIP도 되고, 대상지 1.5km 밖 도엽은 저절로 건너뜁니다.</li>
        <li>위 번호에 ✓가 붙으면 맞는 도엽이 들어온 것입니다. 등고선·표고점이 공개 표고보다 우선 쓰입니다.</li>
      </ol>
      <label class="btn small ${S.busy ? 'disabled' : ''}">파일 선택 (DXF·DWG·ZIP)<input type="file" accept=".dxf,.dwg,.zip" multiple data-m3="dxf" hidden></label>`),
    '<p class="m3-credit">표고 AWS Terrain Tiles (SRTM 등 공개 자료) · 건물·지적 브이월드</p>',
  ].join('');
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
    case 'design-file': if (t.files.length) openDesign(t.files[0]); return;
    case 'ds': m.design[t.dataset.k] = t.type === 'number' ? +t.value : t.value; placeDesign(); applyStyle(); panel(); draw(); break;
    case 'rd': m.render[t.dataset.k] = t.type === 'number' || t.dataset.k === 'res' ? +t.value : t.value; applyStyle(); bar(); panel(); draw(); break;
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
    case 'tint': m.tint = t.checked; rebuild(); break;
    case 'pl': case 'sh': {
      const o = k === 'pl' ? m.plan : m.shade, f = t.dataset.k;
      o[f] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? +t.value : t.value;
      if (k === 'pl' && f === 'on') m.layers.plan = t.checked;
      rebuild(); break;
    }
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
  const m = S.p.model;
  const sm = e.target.closest('.m3-sec > summary');
  if (sm) { const d = sm.parentElement; setTimeout(() => { m.fold[d.dataset.sec] = !d.open; persist(); }); return; }
  const b = e.target.closest('[data-m3a]');
  if (!b) return;
  switch (b.dataset.m3a) {
    case 'vworld': loadVWorld(); break;
    case 'reload': reload(); break;
    case 'layer-on': m.layers[b.dataset.id] = !m.layers[b.dataset.id]; visibility(); panel(); draw(); persist(); break;
    case 'sh-run': m.shade.on = true; m.layers.shade = true; rebuild(); persist(); break;
    case 'sh-off': m.shade.on = false; rebuild(); persist(); break;
    case 'pl-apply': {
      const M = S.mass; if (!M) break;
      const pp = S.p.plan;
      pp.floorsAbove = M.floors.length; pp.buildingArea = Math.round(M.ba * 100) / 100; pp.gfaAbove = Math.round(M.gfa * 100) / 100; pp.height = Math.round(M.height * 10) / 10; pp.floorHeight = M.fh;
      saveP(true);
      S.msg = `계획 규모를 반영했습니다: 지상 ${M.floors.length}층 · 지상 연면적 ${fmt(M.gfa)}㎡ · 높이 ${fmt(M.height)}m`; panel(); break;
    }
    case 'copy':
      if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.v).catch(() => {});
      S.msg = `도엽번호 ${b.dataset.v} 복사`; panel(); break;
    case 'clear':
      if (!confirm('이 프로젝트의 3D 모형 데이터(수치지형도·브이월드)를 지울까요? 화면 설정은 남습니다.')) return;
      M3.remove(S.p.id); S.raw = null; S.msg = '모형 데이터를 지웠습니다. [현재 주소로 다시 불러오기]로 다시 만들 수 있습니다.'; S.warn = ''; rebuild(true); break;
    case 'date': m.date = b.dataset.d; setupSun(); panel(); draw(); persist(); break;
    case 'play': play(); break;
    case 'view': view(b.dataset.v); break;
    case 'png': download(`${S.p.name}_대지모형_${m.date}_${hhmm(m.time).replace(':', '')}.png`, snapshot(m.render.res)); break;
    case 'dxf': exportDXF(); break;
    case 'style': m.render.style = b.dataset.v; applyStyle(); bar(); panel(); draw(); persist(); break;
    case 'view-save': {
      const name = prompt('장면 이름', `장면 ${m.views.length + 1}`);
      if (name == null) break;
      const c = S.camera.position, t = S.controls.target;
      m.views.push({ id: AP.uid(), name: name || `장면 ${m.views.length + 1}`, pos: [c.x, c.y, c.z], target: [t.x, t.y, t.z], date: m.date, time: m.time, style: m.render.style, kind: S.viewKind });
      panel(); persist(); break;
    }
    case 'view-go': goView(m.views.find((v) => v.id === b.dataset.id)); break;
    case 'view-del': m.views = m.views.filter((v) => v.id !== b.dataset.id); panel(); persist(); break;
    case 'view-all': exportViews(); break;
    case 'design-remove':
      if (!confirm('설계 모델을 뺄까요?')) return;
      delete S.raw.design; M3.store(S.p.id, S.raw); ensureDesign(); panel(); draw(); break;
    case 'obj': exportOBJ(); break;
    case 'info-close': S.root.querySelector('.m3-info').hidden = true; S.sel = null; break;
    case 'b-reset': delete m.bOver[S.sel.key]; rebuild(); infoBox(); persist(); break;
    default: break;
  }
}

/* ── 대지 분석 드레이프: 다이어그램(평면 지도) 그림을 지형면에 입힌다 ──
 *  spec = { canvas, E(그림 반폭 m), origin5186([x,y] 다이어그램 원점) } 또는 null
 *  다이어그램 좌표 = 이 모형 좌표 + (모형 원점 − 다이어그램 원점), 둘 다 EPSG:5186 미터로 맞춘다. */
function setDrape(spec) { if (!S) return; S.drapeSpec = spec; applyDrape(); draw(); }
function applyDrape() {
  if (S.drapeMesh) { S.drapeMesh.parent && S.drapeMesh.parent.remove(S.drapeMesh); S.drapeMesh.geometry.dispose(); if (S.drapeMesh.material.map) S.drapeMesh.material.map.dispose(); S.drapeMesh.material.dispose(); S.drapeMesh = null; }
  const sp = S.drapeSpec, tm = S.terrMesh;
  if (!sp || !sp.canvas || !tm || !S.p) return;
  const crs = S.p.model.crs || '5186';
  let c0 = S.c0 || [0, 0];
  if (crs !== '5186') { const ll = AP.Proj.inverse(c0[0], c0[1], crs); c0 = AP.Proj.forward(ll[0], ll[1], '5186'); }
  const ox = c0[0] - sp.origin5186[0], oy = c0[1] - sp.origin5186[1], E = sp.E;
  const src = tm.geometry.index ? tm.geometry : null;
  const pos0 = tm.geometry.attributes.position;
  const pos = new Float32Array(pos0.count * 3), uv = new Float32Array(pos0.count * 2), ok = new Uint8Array(pos0.count);
  for (let i = 0; i < pos0.count; i++) {
    const x = pos0.getX(i), y = pos0.getY(i), z = pos0.getZ(i);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z + 0.25;
    const u = (x + ox + E) / (2 * E), v = (y + oy + E) / (2 * E);
    uv[i * 2] = u; uv[i * 2 + 1] = v; ok[i] = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? 1 : 0;
  }
  const idx = [];
  const tri = (a, b, c) => { if (ok[a] && ok[b] && ok[c]) idx.push(a, b, c); };
  if (src) { const I = src.index; for (let i = 0; i < I.count; i += 3) tri(I.getX(i), I.getX(i + 1), I.getX(i + 2)); }
  else for (let i = 0; i < pos0.count; i += 3) tri(i, i + 1, i + 2);
  if (!idx.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (tm.geometry.attributes.normal) geo.setAttribute('normal', tm.geometry.attributes.normal.clone());
  geo.setIndex(idx);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const tex = new THREE.CanvasTexture(sp.canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, opacity: sp.opacity ?? 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  S.drapeMesh = new THREE.Mesh(geo, mat);
  S.drapeMesh.receiveShadow = true;
  S.drapeMesh.renderOrder = 1;
  S.model.add(S.drapeMesh);
}
/* 다른 화면(다이어그램)에서 p.model을 고친 뒤 다시 그리기 */
function sync(p) { if (!S || !S.root) return; S.p = p; settings(p); rebuild(false); }

AP.Site3D = { setDrape, sync, mount, unmount, reload: () => reload(), busy: () => !!(S && S.busy) };
