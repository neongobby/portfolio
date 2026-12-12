// Moteur d'animation « vue éclatée pilotée par le scroll », indépendant du contenu.
// Usage : mountAnatomy(rootEl, { steps, ui, model: () => import('./model.js'), onCta })
//   steps : voir parts.fr.js (intro, pièces, outro) ; model : module exposant buildModel().
// Three.js est résolu par l'import map de la page (« three » et « three/addons/ »).
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const smoother = x => x * x * x * (x * (x * 6 - 15) + 10);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DWELL = 0.2; // part du scroll où une étape reste immobile avant/après la transition

export async function mountAnatomy(root, { steps, ui, model, onCta }) {
  const S = steps.length, P = S - 2;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.classList.add('an');
  let T = null, mod = null, RoomEnvironment = null;
  try {
    T = await import('three');
    RoomEnvironment = (await import('three/addons/environments/RoomEnvironment.js')).RoomEnvironment;
    mod = await model();
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('webgl');
  } catch (e) { T = null; }

  if (!T || reduce) return mountStatic(root, { steps, ui, T, mod, RoomEnvironment, onCta, reduce, S, P });

  // ---------- DOM ----------
  root.innerHTML = `<div class="an-pin"><canvas class="an-cv" role="img" aria-label="${esc(ui.label)}"></canvas>
    <svg class="an-ln" aria-hidden="true"><line/><circle class="an-ring" r="9"/><circle class="an-dot" r="4"/></svg>
    <div class="an-tip" aria-hidden="true"></div>
    <article class="an-card"><div class="an-in" aria-live="polite"></div></article>
    <nav class="an-nav"><button class="an-b an-prev" type="button" aria-label="${esc(ui.prev)}">‹</button>
      <ol class="an-dots">${steps.map((s, i) => `<li><button type="button" class="an-dot-b" data-i="${i}" aria-label="${esc(ui.step)} ${i + 1} ${esc(ui.of)} ${S} : ${esc(s.title)}" title="${esc(s.title)}"></button></li>`).join('')}</ol>
      <button class="an-b an-next" type="button" aria-label="${esc(ui.next)}">›</button></nav>
    <div class="an-hint">${esc(ui.hint)}</div></div>`;
  const $ = s => root.querySelector(s);
  const pin = $('.an-pin'), cv = $('.an-cv'), card = $('.an-card'), inner = $('.an-in'), tip = $('.an-tip');
  const ln = $('.an-ln line'), dot = $('.an-dot'), ring = $('.an-ring'), svg = $('.an-ln');
  const dots = [...root.querySelectorAll('.an-dot-b')], hint = $('.an-hint');

  // ---------- Scène ----------
  const renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .1, 80);
  const pm = new T.PMREMGenerator(renderer), envRT = pm.fromScene(new RoomEnvironment(), .04);
  scene.environment = envRT.texture; scene.environmentIntensity = .55;
  const key = new T.DirectionalLight(0xfff1dc, 2.6); key.position.set(6, 9, 8);
  const rim = new T.DirectionalLight(0x8052ff, 2.4); rim.position.set(-8, 5, -7);
  const fill = new T.DirectionalLight(0xffb829, .5); fill.position.set(0, -3, 6);
  scene.add(key, rim, fill);
  const M = mod.buildModel(); scene.add(M.root);
  const list = steps.map(s => M.parts[s.id] || null);

  // ---------- Pose du modèle et de la caméra pour une progression t (0..S-1) ----------
  const tmp = new T.Vector3(), tgt = new T.Vector3(), tgt2 = new T.Vector3(), mo = { x: 0, y: 0 };
  let hoverId = null, aspectMul = 1, desktop = true;
  function setOp(mats, op) {
    for (const m of mats) {
      const o = op * m.userData.mul, tr = o < .995;
      m.opacity = o; if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = !tr; m.needsUpdate = true; }
    }
  }
  function stepTarget(k, out) {
    const p = list[k];
    if (!p) return out.copy(M.center);
    return out.copy(p.center).add(p.group.position);
  }
  function pose(t) {
    const asm = sm(P + .05, P + .85, t), intro = 1 - sm(0, .7, t);
    for (let j = 1; j <= P; j++) {
      const p = list[j], sep = sm(j - .95, j - .15, t) * (1 - asm);
      p.group.position.copy(p.explode).multiplyScalar(sep);
      const hi = 1 - sm(0, .85, Math.abs(t - j)), vis = Math.max(hi, intro, asm);
      p.update?.(hi);
      setOp(p.mats, Math.max(lerp(.08, 1, vis), hoverId === steps[j].id ? .65 : 0));
    }
    setOp(M.frame.mats, lerp(.32, 1, Math.max(intro, asm)));
    // caméra : interpolation entre les cadrages des deux étapes voisines
    const k = Math.min(Math.floor(t), S - 2), f = t - k, a = steps[k].view, b = steps[k + 1].view;
    stepTarget(k, tgt); stepTarget(k + 1, tgt2); tgt.lerp(tgt2, f);
    const az = lerp(a.az, b.az, f) + mo.x * .26, el = clamp(lerp(a.el, b.el, f) + mo.y * .09, .04, 1.2);
    const dist = lerp(a.dist, b.dist, f) * aspectMul;
    cam.position.set(tgt.x + dist * Math.sin(az) * Math.cos(el), tgt.y + dist * Math.sin(el), tgt.z + dist * Math.cos(az) * Math.cos(el));
    cam.lookAt(tgt);
  }

  // ---------- Carte de texte (contenu changé au milieu de la transition) ----------
  let shown = -1;
  function setCard(i) {
    const s = steps[i], n = s.kind === 'part' ? `<div class="an-n">${i} / ${P}</div>` : '';
    inner.innerHTML = `${n}<h3 class="an-t">${esc(s.title)}</h3><p class="an-p">${esc(s.text)}</p>` +
      (s.stat ? `<div class="an-s"><b>${esc(s.stat.value)}</b><span>${esc(s.stat.label)}</span></div>` : '') +
      (s.note ? `<p class="an-note">${esc(s.note)}</p>` : '') +
      (s.cta ? `<button type="button" class="an-cta">${esc(s.cta.label)}</button>` : '');
    card.classList.toggle('an-big', s.kind !== 'part');
    inner.querySelector('.an-cta')?.addEventListener('click', () => onCta ? onCta(s) : document.querySelector(s.cta.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    dots.forEach((d, j) => { d.classList.toggle('on', j === i); d.setAttribute('aria-current', j === i ? 'step' : 'false'); });
    shown = i;
  }

  // ---------- Scroll lissé ----------
  let cur = 0, tt = 0, last = 0, raf = 0, visible = false, dirty = true, W = 0, H = 0, stickyTop = 12;
  const pinH = () => pin.offsetHeight;
  function layout() {
    W = pin.clientWidth; H = pin.clientHeight;
    const cw = cv.clientWidth, ch = cv.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(cw, ch, false);
    cam.aspect = cw / ch; desktop = matchMedia('(min-width:901px)').matches;
    aspectMul = clamp(1.7 / cam.aspect, 1, 2.2);
    if (desktop) cam.setViewOffset(cw, ch, -cw * .12, 0, cw, ch); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    root.style.height = (pinH() + (S - 1) * Math.max(innerHeight * .72, 480)) + 'px';
    stickyTop = parseFloat(getComputedStyle(pin).top) || 0; dirty = true;
  }
  function targetT() {
    const total = root.offsetHeight - pinH(), p = total > 0 ? clamp((stickyTop - root.getBoundingClientRect().top) / total, 0, 1) : 0;
    const u = p * (S - 1), k = Math.min(Math.floor(u), S - 2), f = u - k;
    return k + smoother(clamp((f - DWELL) / (1 - 2 * DWELL), 0, 1));
  }
  function goTo(i) {
    i = clamp(i, 0, S - 1);
    const total = root.offsetHeight - pinH(), top = scrollY + root.getBoundingClientRect().top - stickyTop + total * (i / (S - 1));
    scrollTo({ top: top + 1, behavior: 'smooth' });
  }
  dots.forEach(d => d.addEventListener('click', () => goTo(+d.dataset.i)));
  $('.an-prev').addEventListener('click', () => goTo(Math.round(cur) - 1));
  $('.an-next').addEventListener('click', () => goTo(Math.round(cur) + 1));

  // ---------- Souris / tactile ----------
  const ptr = { x: 0, y: 0, in: false, moved: false, down: false, x0: 0 }, ray = new T.Raycaster(), ndc = new T.Vector2();
  const fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
  let mt = { x: 0, y: 0 };
  pin.addEventListener('pointermove', e => {
    const r = pin.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; ptr.in = true; ptr.moved = true;
    if (e.pointerType === 'mouse') { mt.x = (ptr.x / r.width - .5) * 2; mt.y = (ptr.y / r.height - .5) * 2; }
    else if (ptr.down) mt.x = clamp((ptr.x - ptr.x0) / (r.width * .5), -1, 1);
  }, { passive: true });
  pin.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { ptr.down = true; ptr.x0 = e.clientX - pin.getBoundingClientRect().left; } });
  const up = () => { ptr.down = false; if (!fine) mt.x = 0; };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  pin.addEventListener('pointerleave', () => { ptr.in = false; mt.x = mt.y = 0; hoverId = null; tip.style.opacity = 0; dirty = true; });

  function pick() {
    if (!fine || !ptr.in) return;
    const cw = cv.clientWidth, ch = cv.clientHeight;
    ndc.set(ptr.x / cw * 2 - 1, -(ptr.y / ch) * 2 + 1); ray.setFromCamera(ndc, cam);
    const hit = ray.intersectObjects(M.meshes, false)[0], id = hit && hit.object.userData.part !== 'frame' ? hit.object.userData.part : null;
    if (id !== hoverId) { hoverId = id; dirty = true; }
    const s = steps.find(x => x.id === hoverId);
    tip.textContent = s ? s.title : ''; tip.style.opacity = s ? 1 : 0;
    tip.style.transform = `translate(${ptr.x + 14}px,${ptr.y + 14}px)`;
  }

  // ---------- Étiquette reliée à la pièce ----------
  function placeLine(i, o) {
    const p = list[i];
    if (!p) { svg.style.opacity = 0; return; }
    tmp.copy(p.anchor).add(p.group.position).project(cam);
    const cw = cv.clientWidth, ch = cv.clientHeight, x = (tmp.x * .5 + .5) * cw, y = (-tmp.y * .5 + .5) * ch;
    const cr = card.getBoundingClientRect(), pr = pin.getBoundingClientRect();
    dot.setAttribute('cx', x); dot.setAttribute('cy', y); ring.setAttribute('cx', x); ring.setAttribute('cy', y);
    ln.setAttribute('x1', cr.right - pr.left); ln.setAttribute('y1', cr.top - pr.top + cr.height / 2); ln.setAttribute('x2', x); ln.setAttribute('y2', y);
    svg.style.opacity = o * (x > 0 && x < cw && y > 0 && y < ch ? 1 : 0);
  }

  function render() {
    pose(cur);
    const i = Math.round(cur), d = Math.abs(cur - i), o = 1 - sm(.04, .3, d);
    if (i !== shown) setCard(i);
    inner.style.opacity = o; inner.style.transform = `translateY(${(1 - o) * 14}px)`;
    hint.style.opacity = 1 - sm(.02, .25, cur);
    renderer.render(scene, cam);
    placeLine(i, steps[i].kind === 'part' ? o : 0);
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
    tt = targetT();
    const nx = lerp(cur, tt, 1 - Math.exp(-dt * 5.5)), ch = Math.abs(nx - cur) > 1e-5 || Math.abs(tt - nx) > 1e-4;
    cur = Math.abs(tt - nx) < 1e-3 ? tt : nx;
    const mx = lerp(mo.x, mt.x, 1 - Math.exp(-dt * 4)), my = lerp(mo.y, mt.y, 1 - Math.exp(-dt * 4));
    const mch = Math.abs(mx - mo.x) + Math.abs(my - mo.y) > 1e-4; mo.x = mx; mo.y = my;
    if (ptr.moved) { pick(); ptr.moved = false; }
    if (ch || mch || dirty) { dirty = false; render(); }
  }
  const start = () => { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; visible ? (dirty = true, start()) : stop(); }, { rootMargin: '150px' });
  io.observe(root);
  const onVis = () => (document.hidden ? stop() : start()); document.addEventListener('visibilitychange', onVis);
  const ro = new ResizeObserver(layout); ro.observe(pin); addEventListener('resize', layout);

  layout(); cur = tt = targetT(); setCard(Math.round(cur)); render();
  return {
    goTo,
    destroy() {
      stop(); io.disconnect(); ro.disconnect(); removeEventListener('resize', layout); document.removeEventListener('visibilitychange', onVis);
      removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      M.dispose(); envRT.dispose(); pm.dispose(); renderer.dispose(); renderer.forceContextLoss(); root.innerHTML = ''; root.style.height = '';
    },
  };
}

// ---------- Mode statique : reduced-motion ou WebGL indisponible ----------
function mountStatic(root, { steps, ui, T, mod, RoomEnvironment, onCta, reduce, S, P }) {
  root.classList.add('an-static');
  let imgs = [];
  if (T && mod) { // images fixes rendues une fois, sans boucle d'animation
    try { imgs = stills(T, mod, RoomEnvironment, steps, P); } catch (e) { imgs = []; }
  }
  const icon = s => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${s.icon}"/></svg>`;
  const media = (s, i) => imgs[i] ? `<img src="${imgs[i]}" alt="${esc(s.title)}" loading="lazy" width="640" height="400">` : `<div class="an-ico">${icon(s)}</div>`;
  const head = steps[0], tail = steps[S - 1];
  root.innerHTML = `<div class="an-sbox">${T ? '' : `<p class="an-fb">${esc(ui.noWebgl)}</p>`}
    <header><h3>${esc(head.title)}</h3><p>${esc(head.text)}</p></header>
    <ol class="an-list">${steps.slice(1, -1).map((s, k) => `<li>${media(s, k + 1)}<div><div class="an-n">${k + 1} / ${P}</div><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p>${s.stat ? `<div class="an-s"><b>${esc(s.stat.value)}</b><span>${esc(s.stat.label)}</span></div>` : ''}${s.note ? `<p class="an-note">${esc(s.note)}</p>` : ''}</div></li>`).join('')}</ol>
    <footer><h3>${esc(tail.title)}</h3><p>${esc(tail.text)}</p><button type="button" class="an-cta">${esc(tail.cta.label)}</button></footer></div>`;
  root.querySelector('.an-cta').addEventListener('click', () => onCta ? onCta(tail) : document.querySelector(tail.cta.target)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }));
  return { destroy() { root.innerHTML = ''; } };
}

function stills(T, mod, RoomEnvironment, steps, P) {
  const cv = document.createElement('canvas'), r = new T.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
  r.setSize(640, 400, false); r.setPixelRatio(1); r.setClearColor(0x050409, 1); r.toneMapping = T.ACESFilmicToneMapping;
  const sc = new T.Scene(), cam = new T.PerspectiveCamera(30, 1.6, .1, 80), pm = new T.PMREMGenerator(r), env = pm.fromScene(new RoomEnvironment(), .04);
  sc.environment = env.texture; sc.environmentIntensity = .55;
  const k = new T.DirectionalLight(0xfff1dc, 2.6); k.position.set(6, 9, 8); const rim = new T.DirectionalLight(0x8052ff, 2.4); rim.position.set(-8, 5, -7);
  sc.add(k, rim); const M = mod.buildModel(); sc.add(M.root);
  const out = [];
  steps.forEach((s, i) => {
    for (const id in M.parts) {
      const p = M.parts[id], j = steps.findIndex(x => x.id === id), cur = j === i, asm = s.kind !== 'part';
      p.group.position.copy(!asm && j <= i ? p.explode : new T.Vector3()); p.update?.(cur ? 1 : 0);
      p.mats.forEach(m => { const o = cur || asm ? 1 : .12; m.opacity = o * m.userData.mul; m.transparent = m.opacity < .995; m.depthWrite = !m.transparent; });
    }
    const p = M.parts[s.id], tgt = p ? p.center.clone().add(p.group.position) : M.center, v = s.view;
    cam.position.set(tgt.x + v.dist * 1.1 * Math.sin(v.az) * Math.cos(v.el), tgt.y + v.dist * 1.1 * Math.sin(v.el), tgt.z + v.dist * 1.1 * Math.cos(v.az) * Math.cos(v.el));
    cam.lookAt(tgt); r.render(sc, cam); out.push(cv.toDataURL('image/jpeg', .82));
  });
  M.dispose(); env.dispose(); pm.dispose(); r.dispose(); r.forceContextLoss();
  return out;
}
