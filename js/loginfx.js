/* ============================================================
   js/loginfx.js — طبقة الحركة الهادية لشاشة تسجيل الدخول (v78)
   مش بيلمس منطق الدخول خالص: بس بيعيد تشغيل الظهور المتدرّج،
   بيعدّ أرقام الهيرو لأعلى (وبينتهي على نفس نص الوثيقة بالحرف)،
   وبيضيف لمعة صغيرة على ملاحظة الدور وزرار الثيمين.
   ============================================================ */
(function () {
  'use strict';

  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = s => document.querySelector(s);
  const visible = el => el && getComputedStyle(el).display !== 'none';

  /* ---------- العدّاد التصاعدي: بيبدأ من صفر وبيقف على النص الأصلي ---------- */
  const easeOut = t => 1 - Math.pow(1 - t, 3);

  function countUp(el) {
    const target = parseFloat(el.dataset.lxCount || 'NaN');
    if (!isFinite(target)) return;
    const original = el.dataset.lxFinal || el.textContent;   // نص الوثيقة — هو اللي هنرجعله في الآخر
    const suffix = el.dataset.lxSuffix || '';
    const fmt = v => (el.dataset.lxGroup === '1' ? Math.round(v).toLocaleString('en-US') : String(Math.round(v))) + suffix;
    const dur = 1150 + Math.min(600, target / 2);
    const finish = () => { el.textContent = original; el.classList.remove('lx-counting'); };
    let t0 = 0, done = false;
    const step = now => {
      if (done) return;
      if (!t0) t0 = now;
      el.classList.add('lx-counting');
      const p = Math.min(1, (now - t0) / dur);
      el.textContent = fmt(target * easeOut(p));
      if (p >= 1) { done = true; finish(); }
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(() => { if (!done) { done = true; finish(); } }, dur + 700);   // أمان: لو rAF متقفّل
  }

  /* ---------- تشغيل الدخول المتدرّج + العدّادات ---------- */
  function play() {
    const view = $('#login-view');
    if (!view || !visible(view)) return;
    view.classList.remove('lx-play');
    void view.offsetWidth;                            // إعادة ضبط الأنيميشن
    view.classList.add('lx-play');
    if (reduce()) { restore(); return; }
    view.querySelectorAll('[data-lx-count]').forEach(countUp);
    // حارس: التبويب في الخلفية أو جهاز مش بيرندر فريمات = الأنيميشن بيقف على opacity 0
    setTimeout(() => {
      if (!visible(view)) return;
      const stuck = [...view.querySelectorAll('.lx-i')].some(e => parseFloat(getComputedStyle(e).opacity) < .05);
      if (stuck) view.classList.remove('lx-play');
    }, 1800);
  }
  function restore() {
    document.querySelectorAll('[data-lx-count]').forEach(el => {
      el.classList.remove('lx-counting');
      if (el.dataset.lxFinal) el.textContent = el.dataset.lxFinal;
    });
  }
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-lx-count]').forEach(el => { el.dataset.lxFinal = el.textContent; });
    play();
  });

  /* ---------- لما شاشة الدخول ترجع بعد logout — الأنيميشن يبدأ من أوله ---------- */
  function watch() {
    const view = $('#login-view');
    if (!view) return;
    let was = visible(view);
    new MutationObserver(() => {
      const now = visible(view);
      if (now && !was) play();
      was = now;
    }).observe(view, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
  }

  /* ---------- ملاحظة الدور تتحرك لما الدور يتغير ---------- */
  function noteFx() {
    const note = $('#role-note');
    if (!note) return;
    const pop = () => {
      note.classList.remove('lx-note-in');
      void note.offsetWidth;
      note.classList.add('lx-note-in');
      clearTimeout(note._lx);
      note._lx = setTimeout(() => note.classList.remove('lx-note-in'), 700);   // أمان لو animationend مجاش
    };
    new MutationObserver(pop).observe(note, { childList: true, characterData: true, subtree: true });
    note.addEventListener('animationend', () => note.classList.remove('lx-note-in'));
  }

  /* ---------- زرار الثيمين بيلف لمّة واحدة ---------- */
  function themeFx() {
    const btn = $('#theme-toggle-login');
    if (!btn) return;
    btn.addEventListener('click', () => {
      btn.classList.add('lx-spin');
      setTimeout(() => btn.classList.remove('lx-spin'), 600);
    });
  }

  /* ---------- مؤشر الأدوار المنزلق (segmented control) ---------- */
  function segFx() {
    const wrap = $('#role-cards'), seg = $('#role-cards .lx-seg');
    if (!wrap || !seg) return;
    const place = () => {
      const act = wrap.querySelector('.role-card.active');
      if (!act || !act.offsetWidth) return;                 // layout لسه مجاش — سيب الافتراضي
      seg.style.setProperty('--seg-x', act.offsetLeft + 'px');
      seg.style.setProperty('--seg-w', act.offsetWidth + 'px');
    };
    place();
    new MutationObserver(place).observe(wrap, { attributes: true, attributeFilter: ['class'], subtree: true });
    addEventListener('resize', place);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);   // الخط بيجي بعد التحميل
    setTimeout(place, 1200);
  }

  document.addEventListener('DOMContentLoaded', () => { watch(); noteFx(); themeFx(); segFx(); });

  window.LoginFx = { play, reduce };
})();
