/* ============================================================
   js/polish.js — طبقة «الرونة» الداخلية (v87)
   ------------------------------------------------------------
   ثلاث حاجات بس، كلها تجميلية ومفيش منها أي كتابة على القاعدة:
   1) شريط تقدم علوي بيتعمل لأي طلب شبكة بطيء (> 220ms) — بما فيهم
      التنزيلات في dl.js والـ polling — مع ظهور/اختفاء ناعم.
   2) عند فتح أي شاشة: ظهور متدرّج لعناصرها + عد أرقام الـ KPI من صفر
      لأعلى + ملء الأشرطة من الصفر (وبرجّع النص/العرض الأصلي بالحرف).
   3) نفس_effect بيتمت إعادة تشغيله لما محتوى الشاشة يتحدّث من السيرفر.
   بيحترم prefers-reduced-motion، وبيعرف يشتغل حتى لو المتصفح في الخلفية.
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduce = function () {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };

  /* ============================================================
     1) شريط التقدم فوق أي طلب شبكة
     ============================================================ */
  var inflight = 0, showTimer = 0, hideTimer = 0, shownAt = 0;
  function barUp() {
    if ($('body').classList.contains('is-fetching')) return;
    $('body').classList.add('is-fetching'); shownAt = Date.now();
  }
  function barDown() {
    if (inflight > 0) return;
    var alive = shownAt ? Date.now() - shownAt : 0;
    clearTimeout(showTimer); showTimer = 0;
    if (!alive) { $('body').classList.remove('is-fetching'); return; }
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { $('body').classList.remove('is-fetching'); shownAt = 0; },
      Math.max(0, 240 - alive));            // minimum visible time = مفيش رمشة
  }
  var nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function') {
    window.fetch = function () {
      inflight++;
      clearTimeout(showTimer);
      showTimer = setTimeout(barUp, 220);   // الطلبات السريعة متبينش عليها حاجة
      var p = nativeFetch.apply(window, arguments);
      return p.then(function (r) { inflight--; barDown(); return r; },
        function (e) { inflight--; barDown(); throw e; });
    };
  }

  /* ============================================================
     2) عدّاد أرقام الـ KPI — بيرجع للنص الأصلي بالحرف في الآخر
     ============================================================ */
  function countNode(node, dur) {
    var raw = node.nodeValue, m = /^([0-9][0-9,\.]*)/.exec(raw);
    if (!m) return false;
    var numTxt = m[1], tail = raw.slice(numTxt.length);
    var target = parseFloat(numTxt.replace(/,/g, ''));
    if (!isFinite(target) || target === 0) return false;
    var grouped = numTxt.indexOf(',') > -1, dec = (numTxt.split('.')[1] || '').length;
    var fmt = function (v) {
      var s = dec ? v.toFixed(dec) : String(Math.round(v));
      return (grouped ? Number(s).toLocaleString('en-US') : s) + tail;
    };
    var t0 = 0;
    var step = function (now) {
      if (!t0) t0 = now;
      var p = Math.min(1, (now - t0) / dur);
      node.nodeValue = fmt(target * (1 - Math.pow(1 - p, 3)));
      if (p >= 1) node.nodeValue = raw;
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(function () { node.nodeValue = raw; }, dur + 600);   // أمان لو rAF ميت
    return true;
  }
  function tickKpis(scope) {
    if (reduce()) return;
    $$('.kpi .val', scope).forEach(function (el) {
      if (el.children.length && el.firstChild && el.firstChild.nodeType === 3) countNode(el.firstChild, 620);
      else if (el.firstChild && el.firstChild.nodeType === 3 && el.children.length === 0) countNode(el.firstChild, 620);
    });
  }
  function fillBars(scope) {
    if (reduce()) return;
    $$('.bar > i, .bars .col', scope).forEach(function (el) {
      var w = el.style.width, h = el.style.height;
      if (!w && !h) return;
      if (w) el.style.width = '0%';
      if (h) el.style.height = '0%';
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { el.style.width = w; el.style.height = h; });
      });
      setTimeout(function () { el.style.width = w; el.style.height = h; }, 400);  // أمان
    });
  }
  function enter(screen) {
    if (!screen || reduce()) return;
    screen.classList.remove('um-enter');
    void screen.offsetWidth;                       // إعادة تشغيل الأنيميشن
    screen.classList.add('um-enter');
    clearTimeout(screen._umEnter);
    screen._umEnter = setTimeout(function () { screen.classList.remove('um-enter'); }, 1100);
    tickKpis(screen);
    fillBars(screen);
  }

  /* ============================================================
     3) الرصد: فتح شاشة / تحديث محتواها من السيرفر
     ============================================================ */
  function activeScreen() { return $('.screen.active'); }

  function watchScreens() {
    $$('.screen').forEach(function (sc) {
      sc._was = sc.classList.contains('active');          // الحالة الأولى عند الإقلاع
      new MutationObserver(function () {
        var on = sc.classList.contains('active');
        if (on && !sc._was) enter(sc);                    // بس عند فتح الشاشة، مش كل تعديل كلاس
        sc._was = on;
      }).observe(sc, { attributes: true, attributeFilter: ['class'] });
    });
    /* أي تحديث محتوى (رندر بعد حفظ/تصفية/ترقيم) → أرقام وأشرطة بس */
    var host = $('.main-col') || $('#app-view');
    if (!host) return;
    var deb = 0;
    new MutationObserver(function () {
      clearTimeout(deb);
      deb = setTimeout(function () {
        var sc = activeScreen();
        if (!sc || reduce()) return;
        tickKpis(sc); fillBars(sc);
      }, 420);
    }).observe(host, { childList: true, subtree: true });
  }

  function boot() {
    watchScreens();
    var sc = activeScreen();
    if (sc) enter(sc);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.Polish = {
    info: function () { return { fetching: inflight, bar: $('body').classList.contains('is-fetching'), reduced: reduce() }; },
    enter: function (id) { var sc = id ? $('#screen-' + id) : activeScreen(); enter(sc || activeScreen()); return !!sc; }
  };
})();
