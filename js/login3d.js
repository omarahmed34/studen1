/* ============================================================
   js/login3d.js — الخلفية ثلاثية الأبعاد لشاشة تسجيل الدخول (v87)
   ------------------------------------------------------------
   مشهد Three.js محلي (js/vendor/three.min.js) فوق طبقة الـ CSS:
   مجسّمات هندسية عائمة + حواف متوهّجة + جزيئات مضيئة + عمق (fog)
   وإضاءة هادئة وظل ناعم على الأجهزة القوية، مع بارالاكس يتبع الماوس.

   قواعد السلامة على جهاز العرض (Intel HD 520 / رام 8GB مشتركة):
   • البادلر بيبدأ واطي وبيتظبط لوحده (low ↔ high)، ومفيهوش مسار بيقتل
     المشهد بسبب البطء: البطء بينزّل البادلة، وبعدين بيفصل الجزيئات
     والتحجيم (load shedding)، وبعدين بيقفل البادلر ويكمّل خفيف.
     الاختفاء الدائم سببه الوحيد فشل حقيقي (مفيش THREE / مفيش WebGL /
     الكانفس ضاع / الرندر بيرمي exceptions).
   • لو WebGL مش متاح، أو المُصيّر برمجي، أو التبويب مجمّد → رجوع تلقائي
     لطبقة الـ CSS من غير أي كسر في الشكل، مع إعادة محاولة ذاتية.
   • الكانفس بيبدأ opacity: 0 فلو مفيش فريمات أصلًا الشاشة زي ما هي.
   • المشهد بيتبني لما شاشة الدخول تظهر بس، وبيتحرّر بالكامل بعد الدخول
     الفعلّي عشان يسيب الرام وكارت الشاشة للوحة.
   • ولا سطر هنا بيلمس منطق الدخول أو الـ RBAC.

   أوضاع اختبار: ?no3d=1 يعطّل المشهد — ?3d=low|medium|high يثبّت البادلة
   (ويقفّل التدرّج التلقائي) — ?3dslow=25 يضيف 25ms وهمية لتكلفة الفريم
   (لإثبات إن التخفيف بيشتغل والمشهد ما بيموتش) — window.Login3D.snapshot()
   يرندر فريم ويقيس.
   ============================================================ */
(function () {
  'use strict';

  var VIEW_ID = 'login-view', CANVAS_ID = 'lx-3d';
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- بادلات الجودة (التدرّج التكيفي) ---------- */
  /* البادلات بتغيّر «تكلفة» الرسم بس (الدقة/الفريمات/الغبار الناعم/الظلال) —
     تكوين المشهد نفسه (عدد ومكان المجسّمات) ثابت في COMPOSE ومش بيتغير أبدًا،
     عشان مفيش حاجة تختفي أو تنط من مكانها لما الجودة تتظبط. */
  var PRESETS = {
    low:    { dpr: 1.0,  dust: 520,  cap: 30, aa: false, seg: 1, shadows: false, glass: false },
    medium: { dpr: 1.25, dust: 760,  cap: 48, aa: true,  seg: 2, shadows: false, glass: false },
    high:   { dpr: 1.6,  dust: 1100, cap: 60, aa: true,  seg: 3, shadows: true,  glass: true }
  };
  var ORDER = ['low', 'medium', 'high'];
  var COMPOSE = { solids: 12, shards: 13, dustMax: 1100, bokeh: 34 };

  /* ---------- التخفيف داخل البادلة (load shedding) ----------
     أول ما الجهاز يعيا بننزّل البادلة، ولو وصلنا لـ low بنفضل نخفف نفس
     البادلة (دقة أقل + فريمات أقل + غبار ناعم أقل) — من غير ما نشيل أي عنصر ظاهر. */
  var LOAD = [1, .68, .42];
  var LITE_CLASS = 'lx-q-lite';      // علامة تشخيص بس — مالهاش أي تأثير بصري في CSS

  /* مولّد عشوائي ثابت البذرة: أي إعادة بناء (ثيم/استرجاع context) بترجّع نفس
     التكوين بالظبط بدل ما المجسّمات تتبعثر في أماكن جديدة. */
  var SEED = (Math.random() * 4294967296) >>> 0, _rs = SEED;
  function rng() {
    _rs = (_rs + 0x6D2B79F5) >>> 0;
    var t = _rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* ---------- لوحة ألوان البراند ---------- */
  var PAL = [0x52b899, 0x38a9a0, 0x16806b, 0xb4f0d2, 0xd49a37, 0x7bd1b2];
  var FOG = { light: 0xf3f6f1, dark: 0x101b17 };

  var reduceMotion = function () {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };
  var isVisible = function (el) {
    return !!el && el.hidden !== true && getComputedStyle(el).display !== 'none';
  };
  var themeName = function () {
    return (document.body && document.body.getAttribute('data-theme')) === 'dark' ? 'dark' : 'light';
  };
  var rand = function (a, b) { return a + rng() * (b - a); };
  var pick = function (a) { return a[(rng() * a.length) | 0]; };

  /* ---------- الحالة ---------- */
  var S = {
    view: null, canvas: null, renderer: null, scene: null, camera: null,
    layers: null, objects: [], dust: null, bokeh: null, lights: null, glow: null,
    started: false, running: false, dead: false, disposed: false, stalled: false, stallTries: 0, tearing: false, raf: 0,
    ctxLost: false, forceStart: null, ignoreSoftware: false,
    baseIdx: 0, hiddenAt: 0, recalTries: 0, reviveTries: 0,
    tier: 'low', p: PRESETS.low, loadIdx: 0, ceilIdx: 2, software: false, manual: null, maxIdx: 2,
    ladderOff: false, warmUntil: 0, cooldownUntil: 0, err: 0, wd: 0, wdTicks: 0, wdLast: 0, slowMs: 0,
    last: 0, acc: 0, t0: 0, winStart: 0, frames: 0, rendered: 0, workSum: 0, lowStreak: 0, goodStreak: 0, demoted: false,
    alpha: 0, px: 0, py: 0, tx: 0, ty: 0, drift: 0, lastMove: 0
  };

  var params = new URLSearchParams(location.search);
  if (params.get('no3d')) return;
  var forced = (params.get('3d') || '').toLowerCase();
  if (PRESETS[forced]) S.manual = forced;
  var startAt = (params.get('3dstart') || '').toLowerCase();   // يبدأ من بادلة عالية مع التدرّج مفتوح (اختبار)
  if (PRESETS[startAt]) S.forceStart = startAt;
  var slow = parseFloat(params.get('3dslow') || '');
  if (isFinite(slow) && slow > 0) S.slowMs = Math.min(120, slow);   // حقن بطء للاختبار بس
  if (params.get('3dnosw')) S.ignoreSoftware = true;                // تجاهل كشف المُصيّر البرمجي (اختبار السلم)

  /* ============================================================
     أنسجة ناعمة (نقطة + توهّج) — تتولّد مرة واحدة بـ canvas2d
     ============================================================ */
  var _dot = null, _glow = null;
  function dotTexture() {
    if (_dot) return _dot;
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(.35, 'rgba(255,255,255,.6)');
    r.addColorStop(.72, 'rgba(255,255,255,.13)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    _dot = new THREE.CanvasTexture(c);
    return _dot;
  }
  function glowTexture() {
    if (_glow) return _glow;
    var c = document.createElement('canvas'); c.width = 256; c.height = 128;
    var g = c.getContext('2d'), r = g.createRadialGradient(128, 64, 4, 128, 64, 124);
    r.addColorStop(0, 'rgba(82,184,153,.55)');
    r.addColorStop(.45, 'rgba(212,154,55,.17)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 256, 128);
    _glow = new THREE.CanvasTexture(c);
    return _glow;
  }

  /* ============================================================
     هندسة المجسّمات
     ============================================================ */
  function geometryFor(i, seg) {
    var T = THREE;
    switch (i % 8) {
      case 0: return new T.IcosahedronGeometry(1, seg);
      case 1: return new T.OctahedronGeometry(1.05, seg > 2 ? 1 : 0);
      case 2: return new T.DodecahedronGeometry(.95, 0);
      case 3: return new T.TetrahedronGeometry(1.15, seg > 1 ? 1 : 0);
      case 4: return new T.TorusGeometry(.85, .26, 8 + seg * 2, 18 + seg * 7);
      case 5: return new T.TorusKnotGeometry(.6, .18, 40 + seg * 14, 6 + seg);
      case 6: return new T.BoxGeometry(1.15, 1.15, 1.15);
      default: return new T.ConeGeometry(.8, 1.55, 4 + seg * 2);
    }
  }

  /* موضع بعيد عن قلب الشاشة (الكارت والعنوان) — الخلفية غنية مش مشتتة */
  function freeSpot(z) {
    var x = rand(-11.5, 11.5), y = rand(-6.2, 5.4);
    if (Math.abs(x) < 4.2 && Math.abs(y) < 2.9) {
      x += (x >= 0 ? 1 : -1) * rand(4.6, 6.4);
      y += (y >= 0 ? 1 : -1) * rand(.6, 2.2);
    }
    return { x: x, y: y, z: z };
  }

  function makeSolid(far, seg, th) {
    var T = THREE;
    var g = geometryFor((rng() * 8) | 0, seg);
    var col = new T.Color(pick(PAL));
    var m = new T.MeshStandardMaterial({
      color: col,
      emissive: col.clone().multiplyScalar(th === 'dark' ? .16 : .1),
      metalness: .34, roughness: .21, flatShading: true,
      transparent: true, opacity: far ? .3 : .58, depthWrite: true
    });
    var mesh = new T.Mesh(g, m);
    mesh.castShadow = !!S.p.shadows;
    return mesh;
  }

  function makeShards(th) {
    var T = THREE;
    var g = geometryFor((rng() * 4) | 0, 0);              // polyhedra بس — حافها نظيف
    var eg = new T.EdgesGeometry(g, 20);
    g.dispose();
    var lm = new T.LineBasicMaterial({
      color: new T.Color(pick(PAL)), transparent: true,
      opacity: th === 'dark' ? .5 : .36,
      blending: T.AdditiveBlending, depthWrite: false
    });
    return new T.LineSegments(eg, lm);
  }

  function makePoints(count, size, opacity, th) {
    var T = THREE, pos = new Float32Array(count * 3), col = new Float32Array(count * 3), c = new T.Color(), i;
    for (i = 0; i < count; i++) {
      pos[i * 3] = rand(-30, 30);
      pos[i * 3 + 1] = rand(-10, 8);
      pos[i * 3 + 2] = rand(-24, 4);
      c.set(pick(PAL));
      c.lerp(new T.Color(0xffffff), th === 'dark' ? .32 : .12);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    var pts = new T.Points(g, new T.PointsMaterial({
      size: size, map: dotTexture(), transparent: true, opacity: opacity, vertexColors: true,
      depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true, fog: false
    }));
    pts.userData.vel = rand(.12, .3);
    pts.userData.sway = rand(.05, .14);
    return pts;
  }

  /* ============================================================
     البادلة الفعّالة = أساس البادلة × معامل التخفيف الحالي
     ============================================================ */
  function effPreset() {
    var base = PRESETS[S.tier] || PRESETS.low, k = LOAD[S.loadIdx] || 1, p = {}, key;
    for (key in base) p[key] = base[key];
    if (k !== 1) {
      p.dust = Math.max(260, Math.round(base.dust * k));   // الغبار الناعم بس — مش المجسّمات
      p.dpr = +Math.max(.8, base.dpr * (.6 + .4 * k)).toFixed(2);
      p.cap = Math.min(base.cap, Math.max(24, Math.round(base.cap * (.85 + .15 * k))));
      p.shadows = false;            // أثقل حاجة على كارت ضعيف
      p.glass = false;              // blur حقيقي مينفعش مع البطء
    }
    return p;
  }

  /* ============================================================
     بناء المشهد — بيحصل مرة في البداية (ومع الثيم/الاسترجاع بنفس البذرة)
     ============================================================ */
  function build() {
    var T = THREE, p = S.p, th = themeName(), i, seg = S.seg || p.seg;
    _rs = SEED;                                   // نفس التكوين في كل بناء

    S.scene = new T.Scene();
    S.scene.fog = new T.FogExp2(th === 'dark' ? FOG.dark : FOG.light, .033);
    S.camera = new T.PerspectiveCamera(52, 16 / 9, .1, 90);
    S.camera.position.set(0, .5, 15);

    S.layers = { far: new T.Group(), mid: new T.Group(), near: new T.Group() };
    S.scene.add(S.layers.far, S.layers.mid, S.layers.near);
    S.objects = [];

    /* المجسّمات المصمتة */
    for (i = 0; i < COMPOSE.solids; i++) {
      var z = rand(-15, 2.5), sp = freeSpot(z);
      var grp = z < -8 ? S.layers.far : (z < -2.5 ? S.layers.mid : S.layers.near);
      var mesh = makeSolid(z < -8, seg, th);
      mesh.position.set(sp.x, sp.y, z);
      mesh.scale.setScalar(rand(.55, 1.5) * (z < -8 ? 1.6 : 1));
      mesh.rotation.set(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28));
      grp.add(mesh);
      S.objects.push({ o: mesh, home: mesh.position.clone(), rx: rand(-.16, .16), ry: rand(-.2, .2),
        amp: rand(.18, .6), spd: rand(.14, .38), ph: rand(0, 6.28) });
    }

    /* الهياكل الخطية المتوهّجة */
    for (i = 0; i < COMPOSE.shards; i++) {
      var z2 = rand(-13, 3), sp2 = freeSpot(z2);
      var g2 = z2 < -7 ? S.layers.far : (z2 < -2 ? S.layers.mid : S.layers.near);
      var sh = makeShards(th);
      sh.position.set(sp2.x, sp2.y, z2);
      sh.scale.setScalar(rand(.8, 2.4));
      sh.rotation.set(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28));
      g2.add(sh);
      S.objects.push({ o: sh, home: sh.position.clone(), rx: rand(-.22, .22), ry: rand(-.3, .3),
        amp: rand(.2, .7), spd: rand(.1, .3), ph: rand(0, 6.28) });
    }

    /* الجزيئات: غبار بعيد (بافر كامل + drawRange متدرّج) + بوكيه قريب ثابت */
    S.dust = makePoints(COMPOSE.dustMax, .085, .5, th);
    S.dustShown = Math.min(COMPOSE.dustMax, p.dust);
    S.dust.geometry.setDrawRange(0, S.dustShown);
    S.layers.mid.add(S.dust);
    S.bokeh = makePoints(COMPOSE.bokeh, .5, .26, th);
    S.layers.near.add(S.bokeh);

    /* توهّج أرضي — يعطي إحساس الأرض والعمق */
    S.glow = new T.Mesh(
      new T.PlaneGeometry(48, 21),
      new T.MeshBasicMaterial({ map: glowTexture(), transparent: true,
        opacity: th === 'dark' ? .5 : .34, blending: T.AdditiveBlending, depthWrite: false, fog: false })
    );
    S.glow.rotation.x = -Math.PI / 2;
    S.glow.position.set(0, -7.2, -6);
    S.scene.add(S.glow);

    /* الإضاءة: سماوية + اتجاهية + نقطتان ملونتان تدوران */
    S.lights = {};
    S.lights.hemi = new T.HemisphereLight(0xd7f0e2, th === 'dark' ? 0x0c1712 : 0x405e4e, th === 'dark' ? .78 : .6);
    S.lights.dir = new T.DirectionalLight(0xffffff, th === 'dark' ? 1 : .82);
    S.lights.dir.position.set(6, 10, 8);
    S.lights.p1 = new T.PointLight(0x52b899, th === 'dark' ? 1.1 : .8, 42);
    S.lights.p1.position.set(-8, -2, 6);
    S.lights.p2 = new T.PointLight(0xd49a37, th === 'dark' ? .8 : .55, 46);
    S.lights.p2.position.set(8, 5, -3);
    S.scene.add(S.lights.hemi, S.lights.dir, S.lights.p1, S.lights.p2);

    /* ظل ناعم — الأرضية والإعدادات موجودة دايماً، والتشغيل/الإطفاء من
       applyShadows() من غير إعادة بناء (مفيش مجسّم بيتشال). */
    S.lights.dir.shadow.mapSize.set(1024, 1024);
    var sc = S.lights.dir.shadow.camera;
    sc.near = 1; sc.far = 48; sc.left = -20; sc.right = 20; sc.top = 14; sc.bottom = -14;
    S.lights.dir.shadow.bias = -.0012;
    S.lights.dir.shadow.radius = 3;
    S.floor = new T.Mesh(new T.PlaneGeometry(64, 36), new T.ShadowMaterial({ opacity: .26 }));
    S.floor.rotation.x = -Math.PI / 2;
    S.floor.position.y = -7.05;
    S.floor.receiveShadow = true;
    S.scene.add(S.floor);
    S.shadowOn = null;
    applyShadows();
  }

  function applyShadows() {
    if (!S.scene || !S.lights) return;
    var on = !!(S.p.shadows && !S.software && S.renderer);
    if (S.shadowOn === on) return;
    S.shadowOn = on;
    if (S.renderer) {
      S.renderer.shadowMap.enabled = on;
      if (on) { try { S.renderer.shadowMap.type = THREE.PCFSoftShadowMap; } catch (e) {} }
    }
    S.lights.dir.castShadow = on;
    if (S.floor) S.floor.visible = on;
    S.scene.traverse(function (obj) {
      if (obj.isMesh && obj !== S.floor && obj !== S.glow) obj.castShadow = on;
      if (obj.material) obj.material.needsUpdate = true;   // الشيدر يتعمله compile بالظل/من غيره
    });
  }

  /* ============================================================
     الـ RENDERER + كشف قدرات الجهاز
     ============================================================ */
  function pickStartTier() {
    if (S.manual) return S.manual;
    if (reduceMotion()) return 'low';
    var cores = navigator.hardwareConcurrency || 4;
    var mem = navigator.deviceMemory || 4;
    var w = Math.max(window.innerWidth, 1024);
    /* سقف الترقية_auto: المعادن القليلة ما تجربش البادلة العالية (الظلال) —
       كفاية إنها تترقى لـ medium لو عندها فسحة. */
    S.maxIdx = (cores >= 8 && mem >= 8) ? 2 : (cores >= 6 ? 1 : 1);
    if (cores >= 8 && mem >= 8 && w >= 1500) return 'high';
    if (cores >= 6 && w >= 1200) return 'medium';
    return 'low';
  }

  function initRenderer() {
    var T = THREE;
    try {
      S.renderer = new T.WebGLRenderer({ canvas: S.canvas, alpha: true, antialias: S.p.aa,
        powerPreference: 'high-performance', stencil: false });
    } catch (e) { return false; }
    var gl = S.renderer && S.renderer.getContext();
    if (!gl) { S.renderer = null; return false; }

    /* المُصيّر البرمجي (SwiftShader / llvmpipe) = بادلة منخفضة بدون ظلال */
    try {
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      var name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      S.software = !S.ignoreSoftware && /swiftshader|llvmpipe|software|basic render|warp/i.test(name);
    } catch (e2) { S.software = false; }

    S.renderer.setClearColor(0x000000, 0);
    try { S.renderer.outputEncoding = T.sRGBEncoding; } catch (e3) {}
    if (!S.software) {
      try { S.renderer.toneMapping = T.ACESFilmicToneMapping; S.renderer.toneMappingExposure = 1.05; } catch (e4) {}
    }
    S.renderer.shadowMap.enabled = !!(S.p.shadows && !S.software);
    if (S.renderer.shadowMap.enabled) { try { S.renderer.shadowMap.type = T.PCFSoftShadowMap; } catch (e5) {} }
    S.canvas.addEventListener('webglcontextlost', function (e) {
      if (S.tearing) return;                       // ده إحنا اللي بقصدّه وقت التحرير
      e.preventDefault();
      ctxLost();
    });
    S.canvas.addEventListener('webglcontextrestored', function () {
      if (S.tearing || !S.ctxLost) return;
      S.ctxLost = false;
      setTimeout(function () { if (!S.dead) { hardDispose(); start(); } }, 120);   // كانفس جديد بـ context سليم
    });
    return true;
  }

  /* كارت الشاشة (تعريف Intel قديم) ممكن يسرق الـ context وهو شغال:
     مفيش داعي للموت الدائم — بنربط طبقة الـ CSS ونستنىRestore. */
  function ctxLost() {
    if (S.ctxLost) return;
    S.ctxLost = true;
    pause();
    if (S.canvas) S.canvas.style.opacity = '0';
    if (S.view) { S.view.classList.remove('lx-3d-on', 'lx-glass'); S.view.classList.add('lx-3d-off'); }
  }

  function sizeRenderer() {
    if (!S.renderer || !S.view) return;
    var w = S.view.clientWidth || window.innerWidth || 1;
    var h = S.view.clientHeight || window.innerHeight || 1;
    var dprCap = S.software ? 1 : S.p.dpr;
    S.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    S.renderer.setSize(w, h, false);
    if (S.camera) { S.camera.aspect = w / h; S.camera.updateProjectionMatrix(); }
  }

  /* ============================================================
     الحركة
     ============================================================ */
  function step(dt, t) {
    var L = S.layers, o, i;

    /* الماوس = بارالاكس؛ ولو ساكنة 4 ثوانٍ شغّل انجرافًا تلقائيًا ناعمًا */
    if ((performance.now() - S.lastMove) > 4200) {
      S.drift += dt * .22;
      S.tx = Math.sin(S.drift) * .55;
      S.ty = Math.cos(S.drift * .72) * .38;
    }
    var k = 1 - Math.exp(-dt * 2.6);
    S.px += (S.tx - S.px) * k;
    S.py += (S.ty - S.py) * k;

    S.camera.position.x = S.px * 1.45;
    S.camera.position.y = .5 + S.py * .8;
    S.camera.lookAt(S.px * .35, S.py * .25, -4);

    L.far.position.set(S.px * .5, S.py * .3, 0);
    L.mid.position.set(S.px * 1.1, S.py * .7, 0);
    L.near.position.set(S.px * 2.05, S.py * 1.2, 0);
    L.far.rotation.y = -S.px * .02;
    L.mid.rotation.y = -S.px * .012;

    for (i = 0; i < S.objects.length; i++) {
      o = S.objects[i];
      o.o.rotation.x += o.rx * dt;
      o.o.rotation.y += o.ry * dt;
      o.o.position.y = o.home.y + Math.sin(t * o.spd * 6.283 + o.ph) * o.amp;
      o.o.position.x = o.home.x + Math.cos(t * o.spd * 4.1 + o.ph) * o.amp * .35;
    }

    driftPoints(S.dust, dt, t, .55);
    driftPoints(S.bokeh, dt, t, .25);

    /* تغيير كمية الغبار الناعم بيحصل بالتدريج (~180 نقطة/ث) — مفيش قفزة */
    if (S.dust && S.p) {
      var tgt = Math.min(COMPOSE.dustMax, S.p.dust), d = tgt - S.dustShown;
      if (d) {
        var mv = Math.max(1, Math.round(dt * 180));
        S.dustShown += Math.abs(d) <= mv ? d : (d > 0 ? mv : -mv);
        S.dust.geometry.setDrawRange(0, S.dustShown);
      }
    }

    if (S.lights) {
      S.lights.p1.position.x = Math.sin(t * .18) * 9;
      S.lights.p1.position.z = Math.cos(t * .18) * 7 + 2;
      S.lights.p2.position.x = Math.cos(t * .13) * 9.5;
      S.lights.p2.position.y = 4 + Math.sin(t * .21) * 2.2;
      if (S.glow) S.glow.material.opacity = (themeName() === 'dark' ? .5 : .34) * (.82 + .18 * Math.sin(t * .35));
    }
  }

  function driftPoints(pts, dt, t, amt) {
    if (!pts) return;
    var a = pts.geometry.getAttribute('position');
    if (!a) return;
    var arr = a.array, n = Math.min(arr.length / 3, pts.geometry.drawRange.count), v = pts.userData.vel * dt, sw = pts.userData.sway;
    for (var i = 0; i < n; i++) {
      arr[i * 3 + 1] += v;
      if (arr[i * 3 + 1] > 8.4) arr[i * 3 + 1] = -10;
      arr[i * 3] += Math.sin(t * sw + i) * .0009;
    }
    a.needsUpdate = true;
    pts.rotation.y += dt * .012 * amt;
  }

  function loop(now) {
    if (!S.running) { S.raf = 0; return; }
    if (S.ctxLost) { pause(); S.raf = 0; return; }                  // الكارت سحب الـ context — مستنيينRestore
    if (!S.renderer || !S.scene) { pause(); S.raf = 0; return; }   // اتحرّر بين الفريمات
    S.raf = requestAnimationFrame(loop);
    var dt = (now - S.last) / 1000;
    if (!isFinite(dt) || dt <= 0) dt = 1 / 60;
    S.acc += dt;
    var minStep = 1 / S.p.cap;
    if (S.acc < minStep) return;
    var used = Math.min(.12, S.acc);
    S.acc = 0; S.last = now;

    step(used, (now - S.t0) / 1000);

    /* الشفافية بتتقدم على ساعة الوقت الحقيقي مش على عدد الفريمات —
       غير كده جهاز بيرندر فريم كل ثانية هيفضل الكانفس شبه مخفي دقايق. */
    if (S.alpha < 1) {
      S.alpha = Math.min(1, S.alpha + Math.min(.5, dt) * 2.2);
      S.canvas.style.opacity = S.alpha.toFixed(3);
    }
    var w0 = performance.now();
    try {
      S.renderer.render(S.scene, S.camera);
      S.err = 0;
    } catch (e) {                                  // عثرة واحدة مش نهاية المشهد
      if (++S.err >= 3) { bailOut(true); return; }
      return;
    }
    S.workSum += (performance.now() - w0) + S.slowMs;  // تكلفة الفريم الفعلية (+ الحقن التجريبي)
    S.rendered++;
    measure(now);
  }

  /* ---------- مقياس الفريمات + تكلفة الرندر → تدرّج الجودة
     البعدين بيتقاسوا مع بعض عشان السقف الاختياري (30fps في low) ما يمنعش الترقية.
     مفيش هنا أي مسار بيطلّي المشهد: البطء = نزّل بادلة ← خفّف الحمل ← اقفل
     البادلر وكمّل أخف نسخة. ----------------------------------------------------
     مهم: التبويب المخفي بيقيّم setTimeout/freamاته بـ ~1fps من كروم نفسه،
     فلو كنا نصدق الفيمتس كنا بننزّل الجودة لمجرد إن المستخدم سيب التبويب —
     بنقيس تكلفة الرندر الحقيقية (ms) وبنتجاهل النافذة المخفية/المقطوعة. */
  function measure(now) {
    if (S.manual || S.ladderOff) return;
    if (!S.winStart) { S.winStart = now; S.frames = 0; S.workSum = 0; return; }
    if (now < S.warmUntil) { S.winStart = now; S.frames = 0; S.workSum = 0; return; }
    S.frames++;
    var el = now - S.winStart;
    if (el < 1400) return;
    var fps = S.frames / (el / 1000);
    var gap = el / Math.max(1, S.frames);
    var ms = S.workSum / Math.max(1, S.frames);
    S.frames = 0; S.winStart = now; S.workSum = 0;
    /* التبويب في الخلفية بييجيه ~1 فريم/ثانية من كروم نفسه — معدل الفريمات
       وقتها مش دليل على ضعف الجهاز، فبنحكم على تكلفة الرندر الحقيقية (ms) بس. */
    var throttled = gap > 130;
    var heavy = ms > 21 || (!throttled && fps < Math.min(23, S.p.cap * .78));
    var light = !throttled && ms < 9 && fps > S.p.cap * .86;
    var need = S.demoted ? 2 : 3;                // أول قرار انتظار أطول (الصفحة لسه بتستقر)
    if (heavy) { S.lowStreak++; S.goodStreak = 0; if (S.lowStreak >= need) shedLoad(); }
    else if (light) { S.goodStreak++; S.lowStreak = 0; if (S.goodStreak >= 3 && now > S.cooldownUntil) promote(); }
    else { S.lowStreak = 0; S.goodStreak = 0; }
  }
  function shedLoad() {
    S.lowStreak = 0;
    var i = ORDER.indexOf(S.tier);
    if (i > 0) {                                    // انزل بادلة واحدة
      S.ceilIdx = i - 1; S.loadIdx = 0; S.demoted = true;
      S.cooldownUntil = performance.now() + 12000;  // مفيش رجوع سريع قبل ما الجهاز يستقر
      setTier(ORDER[S.ceilIdx]); return;
    }
    if (S.loadIdx < LOAD.length - 1) {              // إحنا في low: خفّف نفس البادلة
      S.loadIdx++; S.demoted = true;
      S.cooldownUntil = performance.now() + 9000;
      retune(); return;
    }
    S.ladderOff = true;                             // أخف نسخة: كمّل شغال أحسن ما يختفي
  }
  function promote() {
    S.goodStreak = 0;
    var i = ORDER.indexOf(S.tier);
    var top = Math.min(S.maxIdx, ORDER.length - 1, S.ceilIdx);
    if (i < top) { S.loadIdx = 0; setTier(ORDER[i + 1]); }
    else if (i === S.ceilIdx && S.loadIdx > 0) { S.loadIdx--; retune(); }   // رجّع شوية حمل مع التحسّن
  }
  function setTier(name) {
    if (!PRESETS[name]) return;
    S.tier = name;
    retune();
  }
  /* تغيير الجودة «في مكانها»: دقة + فريمات + غبار + ظلال — نفس المجسّمات
     في نفس الأماكن، فالمستخدم مش هيشوف حاجة بتختفي أو بتتبدل. */
  function retune() {
    S.p = effPreset();
    if (!S.started || !S.renderer || !S.scene) { paintTierClasses(); return; }
    sizeRenderer();
    applyShadows();
    paintTierClasses();
    S.warmUntil = performance.now() + 1500;         // أول فريمات بعد التغيير غالية شوية
    S.winStart = 0; S.frames = 0; S.workSum = 0; S.lowStreak = 0;
    try { S.renderer.render(S.scene, S.camera); } catch (e) {}   // فريم فوري = مفيش وميض بعد resize
  }
  /* إعادة بناء كاملة — للثيم بس (ألوان الضباب/الإضاءة) وبنفس البذرة = نفس التكوين */
  function rebuild() {
    if (!S.renderer) { paintTierClasses(); return; }
    S.p = effPreset();
    disposeScene();
    build();
    sizeRenderer();
    paintTierClasses();
    S.warmUntil = performance.now() + 1500;
    S.winStart = 0; S.frames = 0; S.workSum = 0; S.lowStreak = 0;
    try { S.renderer.render(S.scene, S.camera); } catch (e) {}
  }
  function paintTierClasses() {
    if (!S.view) return;
    S.view.classList.remove('lx-q-low', 'lx-q-medium', 'lx-q-high', 'lx-glass', LITE_CLASS, 'lx-bg-dim');
    S.view.classList.add('lx-q-' + S.tier);
    if (S.loadIdx > 0) S.view.classList.add(LITE_CLASS);
    /* الطبقات CSS التقيلة بتتخفي بالتدريج على البادلة الواطية/المخففة */
    if (S.tier === 'low' || S.loadIdx > 0) S.view.classList.add('lx-bg-dim');
    if (S.p.glass && !S.software && !reduceMotion()) S.view.classList.add('lx-glass');
  }

  function disposeScene() {
    if (!S.scene) return;
    S.scene.traverse(function (obj) {
      if (obj.geometry && obj.geometry.dispose) obj.geometry.dispose();
      if (obj.material && obj.material.dispose) obj.material.dispose();
    });
    S.scene = null; S.camera = null; S.objects = [];
    S.dust = null; S.bokeh = null; S.lights = null; S.glow = null; S.floor = null; S.shadowOn = null;
  }

  /* ============================================================
     تشغيل / إيقاف / تحرير
     ============================================================ */
  function renderOnce() {
    if (!S.started || !S.renderer || S.ctxLost) return;
    step(0, 0);
    S.alpha = 1;
    if (S.canvas) S.canvas.style.opacity = '1';
    try { S.renderer.render(S.scene, S.camera); } catch (e) { if (++S.err >= 3) bailOut(true); }
  }

  function start() {
    if (S.started || S.dead) return;
    S.view = S.view || $(VIEW_ID);
    S.canvas = S.canvas || $(CANVAS_ID);
    if (!S.view || !S.canvas) return;
    if (typeof THREE === 'undefined') { bailOut(true); return; }
    if (!isVisible(S.view)) return;

    S.tier = S.manual || S.forceStart || pickStartTier();
    S.loadIdx = 0;                                        // بناء جديد = حمل كامل البادلة
    S.ladderOff = false; S.demoted = false; S.lowStreak = 0; S.goodStreak = 0;
    S.p = effPreset();
    if (!initRenderer()) { bailOut(true); return; }
    if (S.software && S.tier !== 'low') { S.tier = 'low'; S.loadIdx = 0; S.p = effPreset(); }
    S.baseIdx = ORDER.indexOf(S.tier);
    S.ceilIdx = S.baseIdx;
    if (!S.seg) S.seg = S.p.seg;                          // تفاصيل الهندسة ثابتة طول الجلسة

    build();
    sizeRenderer();
    paintTierClasses();
    S.started = true; S.disposed = false; S.ladderOff = false; S.err = 0; S.ctxLost = false;
    S.canvas.style.opacity = '0'; S.alpha = 0;
    S.view.classList.remove('lx-3d-off');
    S.view.classList.add('lx-3d-on');

    if (reduceMotion()) { renderOnce(); return; }
    S.t0 = performance.now(); S.last = S.t0; S.winStart = 0; S.frames = 0; S.acc = 0; S.rendered = 0;
    S.warmUntil = S.t0 + 1800;                        // أدي المشهد نفسّه يشتوي قبل أي حكم
    resume();
    watchdog();
  }

  /* حارس التجمّد: بيشوف هل الفريمات جاية فعلًا. لو لأ (تبويب مجمّد/
     مُصيّر مرفوض) بينزل لطبقة الـ CSS كـ «فشل مؤقت» ويحاول تاني لوحده. */
  function watchdog() {
    clearInterval(S.wd);
    S.wdTicks = 0; S.wdLast = S.rendered;
    S.wd = setInterval(function () {
      if (S.dead || !S.started) { clearInterval(S.wd); return; }
      if (S.ctxLost || S.rendered > 20) { clearInterval(S.wd); S.stallTries = 0; return; }   // مستنيينRestore / المشهد تمام
      if (S.rendered === S.wdLast && isVisible(S.view) && !document.hidden) {
        if (++S.wdTicks >= 2) { clearInterval(S.wd); bailOut(false); }
      } else S.wdTicks = 0;
      S.wdLast = S.rendered;
    }, 2200);
  }

  function resume() {
    if (!S.started || S.running || S.ctxLost || reduceMotion() || !isVisible(S.view)) return;
    S.running = true;
    S.last = performance.now(); S.t0 = S.last; S.acc = 0; S.winStart = 0; S.frames = 0;
    S.warmUntil = S.last + 1200;                      // أول فريم بعد وقفة بيبقى غالي
    S.lowStreak = 0;
    S.raf = requestAnimationFrame(loop);
  }
  function pause() {
    S.running = false;
    if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
  }

  /* تحرير كامل يفرّج الرام وكارت الشاشة */
  function hardDispose() {
    pause();
    clearInterval(S.wd); S.wd = 0;
    S.tearing = true;
    if (typeof THREE !== 'undefined' && THREE.Cache && THREE.Cache.clear) THREE.Cache.clear();
    disposeScene();
    if (S.renderer) {
      try {
        var gl = S.renderer.getContext && S.renderer.getContext();
        var lose = gl && gl.getExtension('WEBGL_lose_context');
        S.renderer.dispose();
        if (lose) lose.loseContext();
      } catch (e) {}
    }
    S.renderer = null; S.started = false; S.disposed = true;
    /* كانفس جديد بالكامل: بيفلتنا موضوع إن الـ context القديم ميّت أو صفاته مختلفة */
    if (S.canvas && S.canvas.parentNode) {
      var fresh = S.canvas.cloneNode(false);
      fresh.style.opacity = '0';
      S.canvas.parentNode.replaceChild(fresh, S.canvas);
    }
    S.canvas = null;
    setTimeout(function () { S.tearing = false; }, 120);   // حدث lost بيوصل متأخر شوية
  }

  /* فشل المشهد: رجوع نظيف لطبقة الـ CSS مع إبقاء عناصر Aurora التقليدية.
     permanent=false → فشل مؤقت (مفيش فريمات دلوقتي) وبنحاول تاني لوحده
     لما التبويب يبان أو شاشة الدخول ترجع أو بعد شوية.
     permanent=true  → فشل حقيقي بس: مفيش THREE / مفيش WebGL / الكانفس ضاع. */
  function bailOut(permanent) {
    clearInterval(S.wd); S.wd = 0;
    S.view = S.view || $(VIEW_ID);
    if (permanent === false) {
      if (S.stallTries >= 2) { bailOut(true); return; }
      S.stalled = true; S.stallTries++;
    } else S.dead = true;
    hardDispose();
    if (S.view) {
      S.view.classList.remove('lx-3d-on', 'lx-glass', 'lx-q-low', 'lx-q-medium', 'lx-q-high', LITE_CLASS, 'lx-bg-dim');
      S.view.classList.add('lx-3d-off');
    }
    if (!S.dead) setTimeout(maybeRetry, 3500);       // محاولة ذاتية من غير ما المستخدم يعمل حاجة
  }

  /* إعادة المحاولة بعد فشل مؤقت */
  function maybeRetry() {
    if (!S.stalled || S.dead) return;
    S.stalled = false;
    S.view = S.view || $(VIEW_ID);
    if (S.view && isVisible(S.view)) start();
  }

  /* ============================================================
     الأحداث
     ============================================================ */
  function bindPointer() {
    var onMove = function (e) {
      var w = window.innerWidth || 1, h = window.innerHeight || 1;
      S.tx = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1));
      S.ty = Math.max(-1, Math.min(1, (e.clientY / h) * 2 - 1));
      S.lastMove = performance.now();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('touchmove', function (e) {
      if (e.touches && e.touches[0]) onMove(e.touches[0]);
    }, { passive: true });
    window.addEventListener('blur', function () { S.lastMove = 0; });
  }

  function bindResize() {
    var timer = 0;
    var on = function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (!S.renderer) return;
        sizeRenderer();
        if (reduceMotion()) renderOnce();
      }, 150);
    };
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    if (window.ResizeObserver && S.view) { try { new ResizeObserver(on).observe(S.view); } catch (e) {} }
  }

  /* المستخدم سيب التبويب → كروم بيخنق الفريمات → يكون نزّل الجودة غلط.
     أول ما يرجع (بعد 3 ث على الأقل في الخلفية) نرجّع بادلة البداية وندي
     الجهاز فرصة حقيقية قبل أي حكم جديد. */
  function recalibrate() {
    if (S.manual || S.recalTries >= 2 || !S.started) return;
    if (!(performance.now() - S.hiddenAt > 3000)) return;
    var degraded = S.tier !== ORDER[S.baseIdx] || S.loadIdx > 0 || S.ladderOff;
    if (!degraded) return;
    S.recalTries++;
    S.tier = ORDER[S.baseIdx]; S.ceilIdx = S.baseIdx; S.loadIdx = 0;
    S.ladderOff = false; S.demoted = false; S.lowStreak = 0; S.goodStreak = 0;
    setTier(S.tier);
  }

  /* حتى بعد فشل دائم: لو شاشة الدخول رجعت (logout) نديها فرصة جديدة —
     أحسن من إن الخلفية تفضل مطفية باقي الجلسة. محدود بمرتين عشان ما يدورش. */
  function revive() {
    if (!S.dead || S.reviveTries >= 2) return;
    S.reviveTries++;
    S.dead = false; S.stallTries = 0; S.stalled = false; S.disposed = false; S.ctxLost = false;
    S.view = S.view || $(VIEW_ID);
    if (S.view && isVisible(S.view)) start();
  }

  function bindVisibility() {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { S.hiddenAt = performance.now(); pause(); }
      else if (S.view && isVisible(S.view)) {
        maybeRetry();
        if (S.disposed && !S.dead) start();
        else if (S.dead) revive();
        else { recalibrate(); resume(); }
      }
    });

    /* ظهور/اختفاء شاشة الدخول (login → لوحة → logout) */
    var was = isVisible(S.view);
    new MutationObserver(function () {
      var now = isVisible(S.view);
      if (now && !was) {
        if (S.dead) { revive(); was = now; return; }
        maybeRetry();
        if (!S.started || S.disposed) start(); else resume();   // لسه ما اتبنتش (إقلاع والوجن مخفي) = ابنها دلوقتي
        if (reduceMotion()) renderOnce();
      } else if (!now && was) pause();
      was = now;
    }).observe(S.view, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });

    /* بعد الدخول الناجح بدقائق: لو لسه شغال والشاشة مختفية → حرّر (ضمان) */
    var btn = $('login-btn');
    if (btn) btn.addEventListener('click', function () {
      setTimeout(function () {
        if (S.started && !isVisible($(VIEW_ID))) hardDispose();
      }, 1800);
    });

    /* تبديل الثيمين: أعد بناء ألوان الضباب والإضاءة */
    new MutationObserver(function () {
      if (S.started) { rebuild(); if (reduceMotion()) renderOnce(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
  }

  function boot() {
    S.view = $(VIEW_ID);
    S.canvas = $(CANVAS_ID);
    if (!S.view || !S.canvas) return;                    // مفيش كانفس = مفيش مشهد
    bindPointer();
    bindResize();
    bindVisibility();
    start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.Login3D = {
    start: function () { S.dead = false; S.disposed = false; S.stallTries = 0; S.stalled = false; start(); },
    stop: pause,
    dispose: hardDispose,
    setTier: setTier,
    info: function () {
      var r = S.renderer;
      return { tier: S.tier, software: S.software, started: S.started, running: S.running,
        dead: S.dead, disposed: S.disposed, stalled: S.stalled, manual: S.manual,
        baseIdx: S.baseIdx, recalTries: S.recalTries, hiddenAt: S.hiddenAt ? 1 : 0,
        loadIdx: S.loadIdx, lite: S.loadIdx > 0, ladderOff: S.ladderOff, ceilIdx: S.ceilIdx, ctxLost: S.ctxLost,
        slowMs: S.slowMs,
        objects: S.objects.length, dust: S.dust ? S.dust.geometry.getAttribute('position').count : 0,
        dustShown: S.dustShown || 0, seed: SEED, shadows: !!S.shadowOn,
        layout: S.objects.slice(0, 4).map(function (o) { return [+o.home.x.toFixed(2), +o.home.y.toFixed(2)]; }),
        tearing: S.tearing, rendered: S.rendered, err: S.err,
        rendererGone: !S.canvas || !r || (r.getContext ? !r.getContext() : true),
        dpr: r ? r.getPixelRatio() : 0,
        calls: r && r.info ? r.info.render.calls : 0,
        tris: r && r.info ? r.info.render.triangles : 0,
        parallax: [+S.px.toFixed(3), +S.py.toFixed(3)],
        target: [+S.tx.toFixed(3), +S.ty.toFixed(3)],
        cam: S.camera ? [+S.camera.position.x.toFixed(3), +S.camera.position.y.toFixed(3)] : null };
    },
    /* تشخيص: فريم متزامن + قياس فعلي للبكسلات الملوّنة (لأن اللقطات متعطّلة أحيانًا).
       sig = بصمة 4×4 للإضاءة — بتتغير من فريم للتاني = الحركة شغالة. */
    snapshot: function () {
      if (!S.started) { S.dead = false; S.disposed = false; S.stalled = false; start(); }
      renderOnce();
      var cv = S.canvas, out = { ok: false, w: 0, h: 0, ink: 0, alpha: 0, sig: [] };
      try {
        var w = cv.width, h = cv.height, c2 = document.createElement('canvas');
        c2.width = w; c2.height = h;
        var g = c2.getContext('2d');
        g.drawImage(cv, 0, 0);
        var d = g.getImageData(0, 0, w, h).data, lit = 0, sum = 0, n = d.length / 4, grid = [];
        var i, x, y, cell;
        for (i = 0; i < 16; i++) grid[i] = 0;
        for (y = 0; y < h; y++) {
          for (x = 0; x < w; x++) {
            var p = (y * w + x) * 4;
            if (d[p + 3] > 8) { lit++; sum += d[p + 3]; }
            cell = ((y * 4 / h) | 0) * 4 + ((x * 4 / w) | 0);
            grid[cell] += d[p] + d[p + 1] + d[p + 2];
          }
        }
        out = { ok: true, w: w, h: h, ink: +(lit / n * 100).toFixed(2), alpha: +(sum / n).toFixed(1),
          sig: grid.map(function (v) { return Math.round(v / 1000); }) };
      } catch (e) { out.err = String(e && e.message || e); }
      out.info = window.Login3D.info();
      return out;
    }
  };
})();
