/* ============================================================
   UniMove AI — منطق الواجهة الكامل (routing + theme + CRUD حي)
   ============================================================ */
const App = (() => {
  const $  = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  /* ---------- الأيقونات: كل أيقونات اللوحة من sprite واحد (um-*) ----------
     الحجم لون الخط (font-size) فالأيقونة دايمًا على مقاس الكلام اللي جنبها،
     واللون currentColor فأي كلاس (.ic-blue / .badge b-green) بيلوّنها. */
  const I_PAGE = {
    overview: 'um-grid', schedule: 'um-calendar', courses: 'um-calendar', 'course-add': 'um-plus', attendance: 'um-check-square', buses: 'um-bus',
    drivers: 'um-wheel', students: 'um-cap', admins: 'um-shield', analytics: 'um-brain', fleet: 'um-route', notifications: 'um-bell', messages: 'um-chat'
  };
  const I_FORM = {
    'modal-bus': 'um-bus', 'modal-route': 'um-route', 'modal-stop': 'um-pin', 'modal-driver': 'um-wheel',
    'modal-student': 'um-cap', 'modal-admin': 'um-shield', 'modal-disable': 'um-alert',
    'modal-publish': 'um-send', 'modal-missed': 'um-bell'
  };
  const ico = (id, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
  /* أيقونة عنوان الصفحة في التوب بار — بنغيّر href بتاع الـ <use> نفسها */
  function setPageIcon(id) {
    const u = $('#page-ic'); if (!u || !id) return;
    if (u.getAttribute('href') === '#' + id) return;
    u.setAttribute('href', '#' + id);
    const pill = $('.pt-ic');
    if (pill) { pill.classList.remove('ic-anim'); void pill.offsetWidth; pill.classList.add('ic-anim'); }
  }
  let pending = null;      // الصف المستهدف بالعمليات (تعديل/حذف/تعطيل/توجيه)
  let ticketTimer = null;  // عداد التجديد في التذكرة

  /* ---------- الثيم ---------- */
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const mode = localStorage.getItem('um-theme') || 'light';
    const dark = mode === 'dark' || (mode === 'system' && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';   // سكريبت الـ head بيحطها قبل أول رسمة
    document.body.dataset.theme = dark ? 'dark' : 'light';
    /* أيقونة الثيم: قمر بالنهار / شمس بالليل — في الزرارين (اللوحة + الدخول) */
    const id = dark ? 'um-sun' : 'um-moon';
    const u = $('#theme-ic'); if (u) u.setAttribute('href', '#' + id);
    $$('#theme-toggle-login').forEach(b => { b.innerHTML = ico(id); });
    const tb = $('#theme-toggle'); if (tb && !$('#theme-ic')) tb.innerHTML = ico(id);
  }
  function setTheme(mode) {
    localStorage.setItem('um-theme', mode);
    applyTheme();
    toast('info', 'تم تبديل المظهر', mode === 'dark' ? 'الوضع الليلي فعّال ' + ico('um-moon') : mode === 'system' ? 'الثيم بيتبع إعدادات النظام' : 'الوضع النهاري فعّال ' + ico('um-sun'));
  }
  mq.addEventListener?.('change', () => { if ((localStorage.getItem('um-theme') || 'light') === 'system') applyTheme(); });

  /* ---------- التنقل: كل صفحة/فورم برابط خاص ---------- */
  const TITLES = {
    overview: 'نظرة عامة على التشغيل', schedule: 'الجدول اليومي والمحطات',
    courses: 'جدول المواد الدراسية', 'course-add': 'إضافة محاضرة للجدول',
    attendance: 'الحضور والغياب', buses: 'إدارة الحافلات والخطوط',
    drivers: 'إدارة السائقين', students: 'إدارة الطلبة', admins: 'الأدمن والصلاحيات — حسابات اللوحة', analytics: 'تحليلات الذكاء الاصطناعي',
    fleet: 'تحسين توزيع الأسطول — Google OR-Tools', notifications: 'الإشعارات ومركز العمليات',
    messages: 'الرسائل والبث — قلب الربط بتطبيق الموبايل'
  };
  // النماذج الثمانية = صفحات مستقلة (مش popups) — زي أي داشبورد عادية
  const FORM_PAGES = {
    'modal-bus':     { t: 'إضافة حافلة جديدة', back: 'buses' },
    'modal-route':   { t: 'إضافة خط جديد', back: 'buses' },
    'modal-stop':    { t: 'إضافة محطة على خط 105#', back: 'buses' },
    'modal-driver':  { t: 'إضافة سائق جديد — تفعيل SMS', back: 'drivers' },
    'modal-student': { t: 'إضافة طالب جديد — تحقق البريد الجامعي', back: 'students' },
    'modal-admin':   { t: 'حساب لوحة جديد — الأدمن بس', back: 'admins', dynamic: true },
    'modal-disable': { t: 'تعطيل حساب — تأكيد بخطوتين', back: 'drivers', dynamic: true },
    'modal-publish': { t: 'نشر مواعيد الغد — مراجعة قبل النشر', back: 'schedule' },
    'modal-missed':  { t: 'رد السائق على «الباص فاتني»', back: 'notifications' }
  };
  const CANCEL_RESET = new Set([
    'modal-bus', 'modal-route', 'modal-stop', 'modal-driver',
    'modal-student', 'modal-import-students', 'modal-admin'
  ]);
  let prevRoute = 'overview';

  /* ---------- الجلسة: الريفرش يكمّل من نفس الشاشة بدون صفحة دخول ----------
     التوكن في sessionStorage (بيفضل موجود مع الريفريش وبيتمسح لما التبويب يقفل)،
     وبنخزّن معاه آخر شاشة + الدور المختار فنرجّعهم بنفس الترتيب. */
  const ROUTE_KEY = 'um-route', ROLE_KEY = 'um-role';
  const ssGet = k => { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const ssSet = (k, v) => { try { v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k); } catch (e) {} };
  const remember = id => { if (TITLES[id] || FORM_PAGES[id]) ssSet(ROUTE_KEY, id); };

  /* ---------- الأدوار: كل كارت في صفحة الدخول = حساب حقيقي في جدول users ----------
     ADMIN    مدير التشغيل — كل الصلاحيات
     PLANNER  مخطط الرحلات — الجدولة والنشر والتحسين والبث (بلا إدارة حسابات)
     ANALYST  محلل AI      — قراءة + تقرير PDF + تصدير فقط
     القواعد دي نسخة من $WRITE_ROLES في api/index.php — السيرفر هو اللي بيرفض فعلًا (403)،
     والواجهة هنا بس تشيل الأزرار اللي مرفوضة عشان المستخدم ميوصلش لرسالة خطأ. */
  const ROLE_META = {
    ADMIN:   { label: 'مدير التشغيل', sub: 'صلاحيات كاملة', email: 'a.mahmoud@unimove-ai.com',
               note: '<b>مدير التشغيل</b> — كل العمليات مفتوحة: الجدولة، النشر، الحذف، وإضافة/تعديل حسابات اللوحة والسائقين والطلبة.' },
    PLANNER: { label: 'مخطط الرحلات', sub: 'جدولة ونشر', email: 'planner@unimove-ai.com',
               note: '<b>مخطط الرحلات</b> — يعدّل الحافلات والخطوط والمحطات، ينشر مواعيد الغد، يشغّل المحسّن ويوافق على الخطة، ويبثّ للركاب. <span class="en">إدارة الحسابات (أدمن/سائق/طالب/تعطيل) للأدمن بس.</span>' },
    ANALYST: { label: 'محلل AI', sub: 'قراءة فقط', email: 'analyst@unimove-ai.com',
               note: '<b>محلل AI</b> — كل الشاشات تُقرأ من القاعدة، ومعاه تقرير <span class="en">PDF</span> والتصدير <span class="en">XLSX/CSV</span>. أي زرار كتابة اتشيل من الواجهة والسيرفر بيرفضه بـ <span class="en">403</span>.' },
  };
  /* المودالات/النماذج: A = للأدمن بس • W = لأي دور فيه كتابة */
  const M_ADMIN = ['modal-admin', 'modal-driver', 'modal-student', 'modal-disable', 'modal-import-students'];
  const M_WRITE = ['modal-bus', 'modal-route', 'modal-stop', 'modal-publish', 'modal-missed',
                   'modal-edit', 'modal-confirm', 'modal-course-delete', 'modal-broadcast', 'modal-318'];
  const F_ADMIN = ['admNew', 'admEdit', 'admToggle', 'admDelete', 'resendInvite', 'saveAdmin',
                   'importStudentsExcel', 'regenerateStudentEmails'];
  const F_WRITE = ['saveForm', 'runSolver', 'approvePlan', 'mlImport', 'simulateScan', 'moveStop',
                   'saveStopOrder', 'sendMessage', 'confirmBroadcast', 'broadcastFromNotif',
                   'msgToAbsent', 'msgToStudent', 'fix318', 'completeStops', 'ignore', 'addCourseSchedule',
                   'openCourseEntry', 'deleteCourseSchedule', 'confirmDeleteCourseSchedule'];
  const normRole = c => {
    const up = String(c || '').toUpperCase();
    return ROLE_META[up] ? up : (Object.keys(ROLE_META).find(k => ROLE_META[k].label === c) || '');
  };
  /* هل الدور الحالي مسموح له بالمستوى ده؟ (A = إدارة حسابات • W = أي كتابة) */
  const locked = lv => {
    const role = document.body.dataset.role;
    if (!lv || !role || role === 'ADMIN') return false;
    return role === 'ANALYST' ? true : lv === 'A';
  };

  /* أزرار الصفوف اللي بتتوصّل بالمستمع (من غير onclick) — نفس التصنيف بالنص */
  const T_WRITE = { 'تعديل': 'W', 'حذف': 'W', 'توجيه': 'W', 'تجاهل': 'W' };
  const T_ADMIN = { 'تعطيل': 'A', 'تفعيل': 'A', 'إعادة إرسال': 'A' };

  /* تصنيف الزرار: بيعمل إيه؟ — من الـ onclick نفسه (نفس منطق $WRITE_ROLES في api/index.php) */
  function levelOf(el) {
    const oc = (el.getAttribute('onclick') || '') + ' ' + (el.getAttribute('onsubmit') || '');
    if (!oc.trim()) {
      const t = el.textContent.trim();
      if (el.closest('tbody tr, .alert-row, .link-cell')) {
        if (t === 'حذف' && el.closest('#stu-tbl, #drivers-tbl')) return 'A';   // حذف سائق/طالب = للأدمن بس (?r=delete)
        return T_ADMIN[t] || T_WRITE[t] || '';
      }
      return '';
    }
    if (/closeModal/.test(oc)) return '';                       // إلغاء/رجوع = مش عملية كتابة
    const m = oc.match(/(?:openModal|saveForm)\(\s*['"]#?(modal-[a-z0-9-]+)/i);
    if (m) return M_ADMIN.includes(m[1]) ? 'A' : M_WRITE.includes(m[1]) ? 'W' : /saveForm/i.test(oc) ? 'W' : '';
    if (/API\.ignore\(/.test(oc)) return 'W';
    if (F_ADMIN.some(f => oc.includes(f + '('))) return 'A';
    if (F_WRITE.some(f => oc.includes(f + '('))) return 'W';
    return '';
  }
  /* وسم الأزرار — بيتكرّر تلقائيًا بعد أي رندر جديد (المشاهد تحت) */
  const W_SEL = '[onclick], tbody button, .alert-row button';
  function tagWrites() {
    $$(W_SEL).forEach(el => {
      const lv = levelOf(el);
      if (lv) el.dataset.lock = lv; else delete el.dataset.lock;
    });
  }
  let tagTimer = null;
  document.addEventListener('DOMContentLoaded', () => {
    const root = $('#app-view'); if (!root) return;
    new MutationObserver(() => { clearTimeout(tagTimer); tagTimer = setTimeout(tagWrites, 140); })
      .observe(root, { childList: true, subtree: true });
  });

  /* الحارس الأخير: زرار كتابة اتولّد قبل الوسم أو فتح نموذج من الرايت مباشرة — الواجهة ترفض زي السيرفر */
  document.addEventListener('click', e => {
    const el = e.target.closest(W_SEL);
    if (!el || !locked(levelOf(el))) return;
    e.preventDefault(); e.stopPropagation();
    deniedClick();
  }, true);
  function deniedClick() {
    const code = document.body.dataset.role, meta = ROLE_META[code] || {};
    toast('warn', 'الدور «' + (meta.label || '') + '» مش بيسمح بالعملية دي',
          code === 'ANALYST'
            ? 'الدور ده قراءة وتصدير بس — أي <span class="en">INSERT/UPDATE/DELETE</span> في <span class="en">users / trips / bookings</span> بيرفضه السيرفر بـ <span class="en">403</span>'
            : 'الجدولة والنشر مسموحين، لكن إدارة حسابات اللوحة والسائقين والطلبة والتعطيل للحسابات <span class="en">ADMIN</span> بس');
  }

  /* فتح نموذج كتابة بالرغم من ده (لينك مباشر في الـ URL) = مرفوض */
  function formAllowed(id) {
    if (!FORM_PAGES[id]) return true;
    return !locked(M_ADMIN.includes(id) ? 'A' : 'W');
  }

  /* النقطة العامة اللي api.js بيفتح بيها الجلسة: بعد الدخول ومن app_me بعد الريفرش */
  function setDashRole(code, name) { applyRole(normRole(code), name); }
  function applyRole(code, name) {
    const meta = ROLE_META[code];
    document.body.dataset.role = code || '';
    const chip = $('#role-chip');
    if (chip) {
      chip.hidden = !meta;
      chip.innerHTML = meta
        ? ico(code === 'ANALYST' ? 'um-eye' : 'um-key') + ' ' + String(meta.label).replace(/[<>&]/g, '') + (code === 'ANALYST' ? ' • قراءة فقط' : '')
        : '';
      chip.classList.toggle('ro', code === 'ANALYST');
      chip.title = meta ? meta.note.replace(/<[^>]+>/g, '') : '';
    }
    const sr = $('#side-role');
    if (sr && meta) sr.textContent = meta.label + (code === 'ANALYST' ? ' — قراءة فقط' : '') + ' — شركة النقل المتحد';
    const who = $('.sidebar-user b');
    if (who && name) who.textContent = name;
    const av = $('.sidebar-user .avatar');
    if (av && name) av.textContent = initials(name);
    const nav = $('#nav-admins');
    if (nav) nav.style.display = code === 'ADMIN' ? '' : 'none';
    if (code && code !== 'ADMIN' && (location.hash.slice(1) === 'admins' || prevRoute === 'admins')) route('overview');
    tagWrites();
  }
  const initials = n => (String(n || '').replace(/[ً-ْـ]/g, '').match(/\p{L}+/gu) || []).slice(0, 2).map(w => w[0]).join('');

  /* اختيار الكارت = اختيار الحساب اللي هيدخّل البيانات بتاعته في الفورم */
  function pickRole(code) {
    const meta = ROLE_META[code]; if (!meta) return;
    $$('#role-cards .role-card').forEach(c => c.classList.toggle('active', c.dataset.code === code));
    ssSet(ROLE_KEY, code);
    const note = $('#role-note'); if (note) note.innerHTML = meta.note;
    const em = $('#login-email');
    if (em) { em.value = meta.email; em.dispatchEvent(new Event('input')); }
  }

  function enterApp(target, push) {
    document.documentElement.classList.remove('um-boot');   // سكريبت الـ head بيخفي اللوجن لحد هنا
    $('#login-view').style.display = 'none';
    $('#app-view').hidden = false;
    const to = (target && (TITLES[target] || FORM_PAGES[target])) ? target : 'overview';
    route(to, !!push);
  }
  /* التوكن اترفض أو انتهت صلاحيته → صفحة الدخول، مع الإبقاء على آخر شاشة عشان يرجع عليها بعد الدخول */
  function sessionExpired() {
    logout();
    toast('warn', 'انتهت الجلسة', 'التوكن مبقاش مقبول — ادخل تاني وهترجع لنفس الشاشة اللي كنت عليها');
  }

  /* الريفرش لازم يلحق المستخدم: آخر شاشة + الدور المختار بيتخزنوا في الجلسة */
  function route(id, push = true) {
    if (id === 'admins' && document.body.dataset.role && document.body.dataset.role !== 'ADMIN') {
      toast('warn', 'شاشة للأدمن بس', 'حسابات اللوحة وصلاحياتها <span class="en">(users + api_tokens)</span> بتتقرا بـ <span class="en">?r=admins</span> لدور ADMIN بس — غير كده السيرفر بيرفض بـ <span class="en">403</span>');
      return route('overview', false);
    }
    if (FORM_PAGES[id] && !formAllowed(id)) {            // نموذج كتابة من دور مش مسموح له — حتى من الـ URL
      const to = TITLES[prevRoute] ? prevRoute : 'overview';
      toast('warn', 'النموذج ده مش من صلاحياتك',
            (ROLE_META[document.body.dataset.role] || {}).label + ' — ' + (document.body.dataset.role === 'ANALYST'
              ? 'الدور قراءة وتصدير بس، مفيش أي تعديل على قاعدة البيانات'
              : 'إدارة حسابات اللوحة والسائقين والطلبة للأدمن بس') + ' — رجعناك لـ«' + (TITLES[to] || to) + '»');
      return route(to, false);
    }
    remember(id);
    if (FORM_PAGES[id]) return openFormPage(id, push);
    $$('.modal-back').forEach(m => m.classList.remove('as-page', 'open'));
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + id));
    $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.nav === (id === 'course-add' ? 'courses' : id)));
    $('#page-title').textContent = TITLES[id] || id;
    setPageIcon(I_PAGE[id] || 'um-grid');
    $('#ortools-foot')?.classList.toggle('show', id === 'fleet');
    if (push) history.pushState({ r: id }, '', '#' + id);
    prevRoute = id;
    window.scrollTo(0, 0);
  }
  function openFormPage(id, push = true) {
    const p = FORM_PAGES[id], m = $('#' + id);
    if (!m) return;
    remember(id);
    $$('.screen').forEach(s => s.classList.remove('active'));
    $$('.modal-back').forEach(x => x.classList.remove('as-page', 'open'));
    m.classList.add('as-page', 'open');
    if (!$('.page-bar', m)) m.insertAdjacentHTML('afterbegin',
      `<div class="page-bar"><button class="btn btn-ghost btn-sm" onclick="App.back()">${ico('um-right')} رجوع</button><b>${p.t}</b><span class="dim">UniMove AI — لوحة التحكم</span></div>`);
    $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.nav === (p.dynamic && TITLES[prevRoute] ? prevRoute : p.back)));
    $('#page-title').textContent = p.t;
    setPageIcon(I_FORM[id] || 'um-plus');
    if (push) history.pushState({ r: id }, '', '#' + id);
    window.scrollTo(0, 0);
  }
  function back() { history.length > 1 ? history.back() : route(prevRoute); }
  window.addEventListener('popstate', () => {
    const h = location.hash.slice(1);
    if (TITLES[h] || FORM_PAGES[h]) route(h, false);
  });
  function go(id) { route(id); }

  /* ---------- الدخول ---------- */
  function doLogin() {
    const email = $('#login-email').value.trim();
    if (!/@unimove-ai\.com$/.test(email)) { $('#login-email').dispatchEvent(new Event('input')); toast('error', 'رفض الدخول', 'الدخول للوحات التحكم بالحسابات المؤسسية فقط'); return; }
    const btn = $('#login-btn');
    btn.innerHTML = '<span class="spin"></span> جارٍ التحقق…';
    setTimeout(() => { btn.textContent = 'دخول آمن ←'; App.verifyOtp(); }, 800);
  }
  function verifyOtp() {
    /* وضع الديمو (قاعدة مش شغالة): الدور من الكارت المختار نفسه — نفس الـ gating */
    const code = normRole($('#role-cards .role-card.active')?.dataset.code || ssGet(ROLE_KEY) || 'ADMIN');
    if (!document.body.dataset.role) applyRole(code, $('.sidebar-user b')?.textContent || '');
    enterApp(sessionTarget(), true);
    const meta = ROLE_META[code] || ROLE_META.ADMIN;
    toast('success', 'أهلًا بيك يا ' + (meta.label),
          'تم تسجيل الدخول — الجلسة 30 دقيقة • الدور: <span class="en">' + code + '</span> (' + meta.sub + ')');
  }
  /* أولوية الرجوع: الرايت في الـ URL ← آخر شاشة في الجلسة ← النظرة العامة */
  function sessionTarget() {
    const h = location.hash.slice(1), saved = ssGet(ROUTE_KEY);
    return (h && (TITLES[h] || FORM_PAGES[h]) ? h : '') || (saved && (TITLES[saved] || FORM_PAGES[saved]) ? saved : '') || 'overview';
  }
  function logout() {
    document.documentElement.classList.remove('um-boot');   // اللوجن لازم يرجع ظاهر
    $('#app-view').hidden = true;
    $('#login-view').style.display = '';
    document.body.dataset.role = '';                       // الصلاحيات بتترجع مع الدخول الجديد من app_me
    ssSet(ROLE_KEY, '');
    $$('.modal-back').forEach(m => m.classList.remove('as-page', 'open'));
    history.replaceState(null, '', location.pathname);
    toast('info', 'تم تسجيل الخروج', 'الجلسة اتقفلت — الحدث اتسجل في Audit Log');
  }
  function forgot() {
    const email = $('#login-email').value.trim();
    if (!/@unimove-ai\.com$/.test(email)) {
      $('#login-email')?.dispatchEvent(new Event('input'));
      toast('error', 'البريد ناقص', 'اكتب بريدك المؤسسي (@unimove-ai.com) الأول — الطلب بيتسجل عليه'); return;
    }
    toast('info', 'نسيت كلمة المرور؟', 'بنتأكد من البريد في جدول <span class="en">users</span> — «' + email.replace(/[<>&]/g, '') + '»…');
  }

  /* ---------- مودالات + توستات ---------- */
  function openModal(id) {
    if (FORM_PAGES[id]) { route(id); return; }   // النماذج الثمانية = صفحات
    if (locked(M_ADMIN.includes(id) ? 'A' : M_WRITE.includes(id) ? 'W' : '')) { deniedClick(); return; }
    $('#' + id)?.classList.add('open');
  }
  function closeModal(id) {
    const m = $('#' + id); if (!m) return;
    const wasPage = m.classList.contains('as-page');
    m.classList.remove('open', 'as-page');
    if (CANCEL_RESET.has(id)) {
      $$('input', m).forEach(input => {
        input.checked = input.defaultChecked;
        input.value = input.type === 'file' ? '' : input.defaultValue;
      });
      $$('select', m).forEach(select => {
        const selected = [...select.options].find(option => option.defaultSelected);
        select.value = selected ? selected.value : (select.options[0]?.value || '');
        select.disabled = false;
      });
      if (id === 'modal-import-students') {
        const result = $('#imp-stu-result', m);
        if (result) { result.innerHTML = ''; result.style.display = 'none'; }
        const importButton = $('#imp-stu-btn', m);
        if (importButton) {
          importButton.dataset.stage = 'preview';
          importButton.textContent = 'رفع ومعاينة الشيت';
          importButton.disabled = false;
        }
      }
    }
    if (wasPage) route(prevRoute in TITLES ? prevRoute : 'overview');
  }
  function submitModal(id, title, msg) { closeModal(id); toast('success', title, msg); }
  const T_IC = { success: 'um-check', warn: 'um-alert', error: 'um-x', info: 'um-info' };
  let lastToast = '', lastToastAt = 0;
  function toast(kind, title, msg) {
    const messages = window.UniMoveValidation;
    if (messages && (kind === 'error' || kind === 'warn')) {
      title = messages.dual(title, kind === 'error' ? 'Action rejected' : 'Notice');
      msg = messages.dual(msg, kind === 'error'
        ? 'Please review the highlighted information and try again.'
        : 'Please review the details before continuing.');
    }
    /* نفس الرسالة مرتين ورا بعض = دويقة (الحراسات بتنادي route أكتر من مرة) — نتجاهل الثانية */
    const key = kind + '|' + title + '|' + (msg || ''), now = Date.now();
    if (key === lastToast && now - lastToastAt < 1600) return;
    lastToast = key; lastToastAt = now;
    const t = document.createElement('div');
    t.className = 'toast t-' + kind;
    t.innerHTML = `<span class="toast-ic">${ico(T_IC[kind] || 'um-info')}</span><div style="flex:1"><b>${title}</b>${msg ? `<p>${msg}</p>` : ''}</div><button class="x">${ico('um-x')}</button>`;
    t.querySelector('.x').onclick = () => dismiss(t);
    $('#toast-zone').appendChild(t);
    setTimeout(() => dismiss(t), 5200);
  }
  function dismiss(t) { t.classList.add('out'); setTimeout(() => t.remove(), 320); }
  function bumpNotif() { const el = $('#nav-notif-count'); el.textContent = (+el.textContent || 0) + 1; }

  /* ---------- عمليات شاملة ---------- */
  function optimize(btn, loadingMsg, doneMsg) {
    if (!btn || typeof btn.innerHTML !== 'string') { toast('info', 'التشغيل من الزرار', 'دوس على زرار «تشغيل المحسّن» أو «تقييم المرشح» علشان دورة الـ Solver الكاملة تشتغل قدامك'); return; }
    const old = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${loadingMsg}`;
    setTimeout(() => { btn.disabled = false; btn.innerHTML = old; toast('success', 'اكتمل التشغيل ✓', doneMsg); }, 2200);
  }
  const CSV_DATA = {
    attendance: [['الرحلة', 'الخط', 'محجوز', 'صعد', 'لم يصعد', 'نسبة الحضور'], ['105#', 'مدينة نصر - الجامعة', 22, 18, 4, '82%'], ['201#', 'التجمع - الجامعة', 24, 21, 3, '88%'], ['202#', 'المعادي - الجامعة', 40, 38, 2, '95%'], ['204#', 'مدينة نصر - الجامعة', 45, 42, 3, '94%'], ['318#', 'الدقي - الجامعة', 25, 22, 3, '88%']],
    ortools: [['الرحلة', 'الخط', 'الانطلاق', 'الطلب المتوقع', 'الحافلة', 'السعة', 'التوصية'], ['#201', 'مدينة نصر - الجامعة', '07:30', 46, '105#', 28, 'OPTIMAL_MATCH'], ['#202', 'المعادي - الجامعة', '07:30', 38, '318#', 44, 'OPTIMAL_MATCH'], ['#205', 'التجمع - الجامعة', '07:00', 52, '415#', 50, 'UPGRADE_TO_50_SEAT_BUS'], ['#203', 'الدقي - الجامعة', '08:00', 19, '122#', 28, 'DOWNGRADE_TO_28_SEAT'], ['#204', 'مدينة نصر - الجامعة', '10:30', 24, '204#', 28, 'OPTIMAL_MATCH']],
    audit: [['الوقت', 'الحادث', 'المستخدم', 'IP', 'النتيجة'], ['06:00:12', 'نشر مواعيد الغد', 'a.mahmoud@unimove-ai.com', '10.0.4.21', 'SUCCESS'], ['07:18:44', 'توجيه طلب فاتني', 'النظام', '-', 'AUTO'], ['07:31:02', 'محاولة دخول فاشلة x3', 'm.khaled@unimove-ai.com', '10.0.7.88', 'DENIED']]
  };
  function exportCSV(name) {
    if (!CSV_DATA[name]) {                       // شاشات مش مجهزة في CSV_DATA: صدّر الجدول الظاهر كما هو
      const tbl = { students: 'stu-tbl', drivers: 'drivers-tbl' }[name];
      if (tbl && $('#' + tbl)) { exportTableCSV(tbl, name); return; }
    }
    const rows = CSV_DATA[name] || [];
    const csv = '\uFEFF' + rows.map(r => r.join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const dd = new Date(), pad = n => String(n).padStart(2, '0');
    a.download = `UniMove-${name}-${dd.getFullYear()}-${pad(dd.getMonth() + 1)}-${pad(dd.getDate())}.csv`; a.click();
    toast('success', 'تم التصدير ✓', `ملف ${name}.csv اتنزّل — البيانات موحدة مع العرض`);
  }
  function exportTableCSV(tblId, name) {
    const rows = $$('tr', $(`#${tblId}`)).map(tr => $$('th,td', tr).map(c => `"${c.textContent.trim().replace(/"/g, '""')}"`).join(','));
    const csv = '\uFEFF' + rows.join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name + '.csv'; a.click();
    toast('success', 'تم التصدير ✓', `${name}.csv — ${rows.length - 1} سجل`);
  }
  function search(q) {
    q = q.trim();
    $$('.tbl tbody tr').forEach(tr => { if (q) tr.style.display = tr.textContent.includes(q) ? '' : 'none'; else tr.style.display = ''; });
  }
  function searchJump(q) {
    const row = $$('.screen .tbl tbody tr').find(tr => tr.textContent.includes(q));
    if (!row) { toast('warn', 'لا نتائج', `مفيش سجل بيحتوي «${q}» — جرّب رقم رحلة أو اسم`); return; }
    go(row.closest('.screen').id.replace('screen-', ''));
    row.style.outline = '2px solid var(--primary)';
    row.scrollIntoView({ block: 'center' });
    setTimeout(() => row.style.outline = '', 2500);
  }

  /* ---------- الحفظ من النماذج (CRUD حقيقي على الجداول) ---------- */
  function saveForm(id) {
    const box = id;                                   // الحاوية الفعلية (Inline أو مودال)
    if (id === 'inline-driver') id = 'modal-driver';  // نفس منطق الحفظ على النموذج المضمّن
    if (id === 'inline-student') id = 'modal-student';
    if (id === 'inline-admin') id = 'modal-admin';
    const m = $('#' + box);
    const inp = k => $$('input', m)[k];
    const sel = k => $$('select', m)[k];
    const val = el => el ? el.value.trim() : '';
    const actions = `<span class="link-cell"><button class="tlink">تعديل</button><button class="tlink red" onclick="App.openModal('modal-disable')">تعطيل</button></span>`;

    if (id === 'modal-bus') {
      const no = val(inp(0)) || '106#', plate = val(inp(1)) || '—', cap = (val(sel(0)) || '28 مقعدًا').split(' ')[0], drv = val(sel(1)) || 'غير معيّن';
      $('#fleet-tbl tbody').insertAdjacentHTML('beforeend',
        `<tr><td class="strong en">${no}</td><td>${cap} مقعدًا</td><td class="en">— ج/كم</td><td><span class="badge b-green"><span class="dot"></span>نشطة</span></td><td>اليوم</td><td>${actions.replace('تعطيل', 'تعيين ' + drv.split(' ').slice(0, 2).join(' '))}</td></tr>`);
      submitModal(id, 'تم إضافة الحافلة ✓', `${no} (لوحة ${plate}) دخلت الأسطول — السعة ${cap} متطابقة مع شبكة المقاعد`);
    }
    else if (id === 'modal-route') {
      const code = val(inp(0)) || 'RT-NEW-UNI', time = val(inp(1)) || '07:30', price = val(inp(2)) || '35';
      $('#routes-tbl tbody').insertAdjacentHTML('beforeend',
        `<tr><td class="strong en">${code}</td><td>خط جديد — الجامعة</td><td class="en num">— كم</td><td class="en">—</td><td class="en">${price.replace(/[^\d.]/g, '') || 35} ج</td><td class="num">3 محطات</td></tr>`);
      submitModal(id, 'تم إنشاء الخط ✓', `${code} — أول انطلاق ${time} • دخل دورة OR-Tools من بكرة`);
    }
    else if (id === 'modal-stop') {
      const name = val(inp(0)) || 'محطة جديدة';
      const line = $('#stops-line'); const n = $$('.stop-card:not(.stop-add)', line).length + 1;
      $('.stop-add', line).insertAdjacentHTML('beforebegin',
        `<span class="stop-arrow">←</span><div class="stop-card"><span class="n">${'١٢٣٤٥٦٧٨٩'[Math.min(n - 1, 8)] || n}</span> ${name} <span class="t">د ${n * 7}+</span></div>`);
      submitModal(id, 'تم إضافة المحطة ✓', `«${name}» في الترتيب ${n} — أُعيد حساب مواعيد الوصول واطلع إشعارات لطلبة المحطات اللي بعدها (R13)`);
    }
    else if (id === 'modal-driver') {
      const name = val(inp(0)) || 'سائق جديد', bus = (val(sel(0)) || '—').split(' ')[0];
      $('#drivers-tbl tbody').insertAdjacentHTML('beforeend',
        `<tr><td class="strong">${name}</td><td class="en">${bus}</td><td><span class="badge b-amber">دعوة SMS في الانتظار</span></td><td><span class="link-cell"><button class="tlink">تعديل</button><button class="tlink red" onclick="App.openModal('modal-disable')">تعطيل</button></span></td></tr>`);
      submitModal(id, 'تم إنشاء حساب السائق ✓', `كلمة مرور مؤقتة اتبعتت SMS لـ ${name} — أول دخول يفرض تغييرها (R16)`);
    }
    else if (id === 'modal-student') {
      const name = val(inp(0)) || 'طالب جديد', email = val(inp(1)) || '';
      if (email && !/^[^@\s]+@[^@]*\.edu\.eg$/i.test(email)) { toast('error', 'بريد مش جامعي', 'لازم بريد جامعي صحيح (@*.asu.edu.eg) — الحقل مرفوض'); return; }
      $('#stu-tbl tbody').insertAdjacentHTML('beforeend',
        `<tr><td class="strong">${name}</td><td class="en" dir="ltr">${email || '—'}</td><td class="dim">—</td><td><span class="badge b-amber">دعوة تفعيل في الانتظار</span></td><td><span class="link-cell"><button class="tlink">إعادة إرسال</button><button class="tlink red">حذف</button></span></td></tr>`);
      submitModal(id, 'تمت دعوة الطالب ✓', `OTP من 6 أرقام على ${email || 'البريد الجامعي'} — صلاحية 10 دقايق`);
    }
    else if (id === 'modal-admin') { admSaveLocal('modal-admin'); }
    else if (id === 'modal-disable') {
      if ($('#dis-btn').classList.contains('disabled')) { toast('warn', 'التأكيد ناقص', 'علّق الاختيارين واكتب «تعطيل» في الحقل'); return; }
      if (pending?.row) {
        const b = $('.badge', pending.row); if (b) { b.className = 'badge b-red'; b.innerHTML = '<span class="dot"></span>معطل — رخصة منتهية'; }
        const act = $('.link-cell', pending.row);
        if (act) act.innerHTML = '<span class="link-cell"><button class="tlink teal">تفعيل</button><button class="tlink gray">سجل</button></span>';
        pending.row.classList.add('row-danger');
      }
      $('#dis-1').checked = $('#dis-2').checked = false; $('#dis-word').value = ''; $('#dis-btn').classList.add('disabled');
      submitModal(id, 'تم التعطيل ✓', 'رحلاته اتحوّلت لتعيين يدوي + إشعار للحجزين — موثّق في Audit Log (R16)');
      bumpNotif();
    }
    else if (id === 'modal-publish') {
      if ($('#pub-btn').classList.contains('disabled')) { toast('warn', 'النشر متعطل', 'أكمل مواعيد الرحلة 318# الأول (R11)'); return; }
      const banner = $('#pub-banner');
      banner.className = 'badge b-teal'; banner.innerHTML = '<span class="dot"></span>✓ تم نشر مواعيد الغد — <span class="en">06:00</span> • 14 رحلة';
      submitModal(id, 'تم النشر ✓', '412 طالب استلموا push بموعد محطتهم — «نزلنا مواعيد النهارده»');
      bumpNotif();
    }
    else if (id === 'modal-missed') {
      const t = pending?.row;
      if (t) {
        if (t.tagName === 'TR') {
          const b = $('.badge', t); if (b) { b.className = 'badge b-teal'; b.textContent = 'تم التوجيه ✓ 318# (07:45)'; }
          const note = t.lastElementChild; if (note) note.textContent = 'التذكرة اتجددت BOOK-7860 • push وصل للطالب';
          t.classList.remove('row-danger');
        } else {
          const b = $('.badge', t); if (b) { b.className = 'badge b-teal'; b.textContent = 'تم التوجيه ✓'; }
          $$('.btn', t).forEach(x => x.remove());
        }
      }
      submitModal(id, 'تم التوجيه ✓', 'وصله: «اتظبطت — الحافلة 318# هتوصلك محطتك 07:45 — تذاكرك اتجددت»');
    }
    else if (id === 'modal-edit') {
      if (pending?.row) {
        const cells = $$('td', pending.row);
        const name = val(inp(0)), v = val(inp(1));
        if (cells[0] && name) cells[0].textContent = name;
        if (cells[1] && v) cells[1].textContent = v;
      }
      submitModal(id, 'تم الحفظ ✓', 'التعديل اتطبق على الجدول الحي — اتسجل في Audit Log مع سببه (R14)');
    }
    else if (id === 'modal-confirm') {
      if (pending?.row) { const nm = pending.row.firstElementChild?.textContent.trim(); pending.row.remove(); toast('success', 'تم الحذف', `السجل «${nm}» اتشال من الجدول — موثّق في Audit Log`); }
      closeModal(id);
    }
    else submitModal(id, 'تم الحفظ ✓', 'البيانات اتسحبت');
    pending = null;
  }

  function readStudentImportPreview() {
    return $$('#imp-stu-preview-body tr').map(row => {
      const get = key => $('[data-field="' + key + '"]', row)?.value.trim() || '';
      return {
        source_line: row.dataset.line || '',
        name: get('name'),
        university_id: get('university_id'),
        email: get('email'),
        phone: get('phone'),
        governorate: get('governorate'),
        faculty: get('faculty'),
        academic_year: get('academic_year')
      };
    });
  }

  function renderStudentImportPreview(students) {
    const result = $('#imp-stu-result'), button = $('#imp-stu-btn');
    const safe = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
    const rows = students.map(student => {
      const conflict = student.email_conflict
        ? '<span class="badge b-amber">بريد مكرر — عدّل الاسم</span>'
        : '';
      const duplicate = student.duplicate_id
        ? `<span class="badge b-amber">${student.already_exists ? 'مسجل بالفعل' : 'مكرر في الشيت'} — سيتم تخطيه</span>`
        : '';
      const issue = student.issue ? `<span class="badge b-red">${safe(student.issue)}</span>` : '';
      const input = (field, value, dir) => `<input class="input${dir ? ' en' : ''}" data-field="${field}" value="${safe(value)}"${dir ? ' dir="ltr"' : ''}>`;
      return `<tr data-line="${safe(student.source_line)}">`
        + `<td class="en">${safe(student.source_line || '—')}</td>`
        + `<td>${input('name', student.name)}</td>`
        + `<td>${input('university_id', student.university_id, true)}</td>`
        + `<td>${input('email', student.email, true)}${conflict}</td>`
        + `<td>${input('phone', student.phone, true)}</td>`
        + `<td>${input('faculty', student.faculty)}</td>`
        + `<td>${input('academic_year', student.academic_year)}</td>`
        + `<td>${input('governorate', student.governorate)}</td>`
        + `<td>${duplicate}${issue}${!duplicate && !issue && !conflict ? '<span class="badge b-green">جاهز</span>' : ''}${conflict}</td>`
        + `</tr>`;
    }).join('');
    result.innerHTML = `<p class="dim">تكرار الاسم مسموح. البريد فقط يجب أن يكون فريدًا؛ إذا تكرر سيُنشأ بريد بديل تلقائيًا. الطلبة المسجلون أو الأرقام المكررة سيتم تخطيهم. الاسم والرقم الجامعي والمحافظة مطلوبة. يمكنك تعديل البريد يدويًا، ويجب أن ينتهي بـ <span class="en">@delta.com</span>.</p>`
      + '<div style="margin:8px 0"><button type="button" class="btn btn-sm btn-ghost" onclick="App.regenerateStudentEmails()">تحديث البريد من الأسماء</button></div>'
      + '<div class="tbl-wrap" style="max-height:46vh"><table class="tbl" style="min-width:1100px"><thead><tr>'
      + '<th>السطر</th><th>اسم الطالب</th><th>الرقم الجامعي</th><th>البريد المقترح</th><th>الهاتف</th><th>الكلية</th><th>السنة</th><th>المحافظة</th><th>المراجعة</th>'
      + '</tr></thead><tbody id="imp-stu-preview-body">' + rows + '</tbody></table></div>'
      + `<p class="dim">عدد الطلبة: <b>${students.length}</b> • كلمة المرور الأولية لكل طالب هي رقمه الجامعي.</p>`;
    result.style.display = '';
    $('#imp-stu-gender').disabled = true;
    button.dataset.stage = 'save';
    button.textContent = 'حفظ الطلبة في قاعدة البيانات';
  }

  async function importStudentsRequest(payload, formData) {
    if (location.protocol === 'file:') {
      throw new Error('افتح اللوحة من http://localhost/studen1/index.html بعد تشغيل Apache في XAMPP، ولا تفتح index.html مباشرة من الملفات.');
    }
    if (location.hostname.toLowerCase().endsWith('.github.io')) {
      throw new Error('أنت تستخدم نسخة GitHub Pages الثابتة، وهي لا تشغّل PHP لرفع الشيت. للمعاينة والحفظ افتح http://localhost/studen1/ على جهاز عليه XAMPP، أو استخدم استضافة تدعم PHP وMySQL.');
    }
    const options = { method: 'POST', headers: API.auth() };
    if (formData) options.body = payload;
    else {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }
    const response = await fetch(API.ep + 'import_students', options);
    const contentType = response.headers.get('Content-Type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new Error(`واجهة PHP لم تُرجع JSON (HTTP ${response.status}, ${contentType || 'نوع محتوى غير معروف'}). افتح اللوحة من عنوان استضافة PHP، مثل http://localhost/studen1/ على XAMPP.`);
    }
    let json;
    try {
      json = await response.json();
    } catch (error) {
      throw new Error('تعذر قراءة رد السيرفر. تأكد من تشغيل Apache وPHP ثم أعد المحاولة.');
    }
    if (!response.ok || !json.ok) {
      const details = json.errors ? Object.values(json.errors).join(' • ') : '';
      throw new Error((json.error || 'فشل استيراد الطلبة') + (details ? ' — ' + details : ''));
    }
    return json.data;
  }

  async function importStudentsExcel() {
    const button = $('#imp-stu-btn'), stage = button?.dataset.stage || 'preview';
    const gender = $('#imp-stu-gender')?.value || '';
    const oldText = button?.textContent || '';
    if (!gender) { toast('error', 'نوع الشيت مطلوب', 'اختار طالبات أو طلاب قبل رفع الملف'); $('#imp-stu-gender')?.focus(); return; }
    if (stage === 'preview') {
      const file = $('#imp-stu-file')?.files?.[0];
      if (!file) { toast('error', 'اختار ملف الشيت', 'ارفع ملف Excel أو CSV الأول'); $('#imp-stu-file')?.focus(); return; }
      const form = new FormData();
      form.append('file', file);
      form.append('gender', gender);
      form.append('stage', 'preview');
      form.append('default_faculty', $('#imp-stu-faculty')?.value || '');
      form.append('default_academic_year', $('#imp-stu-year')?.value || '');
      if (button) { button.disabled = true; button.textContent = 'جارٍ قراءة الشيت…'; }
      try {
        const data = await importStudentsRequest(form, true);
        renderStudentImportPreview(data.students || []);
        toast('success', 'المعاينة جاهزة', `${(data.students || []).length} طالب — راجع الأسماء والبريد قبل الحفظ`);
      } catch (error) {
        toast('error', 'تعذرت معاينة الشيت', error.message);
      } finally {
        if (button) button.disabled = false;
      }
      return;
    }

    const students = readStudentImportPreview();
    if (!students.length) { toast('error', 'المعاينة غير موجودة', 'ارفع الشيت وراجع البيانات قبل الحفظ'); return; }
    if (button) { button.disabled = true; button.textContent = 'جارٍ حفظ الطلبة…'; }
    try {
      const data = await importStudentsRequest({ stage: 'save', gender, students }, false);
      if (API.isLive()) await API.load();
      closeModal('modal-import-students');
      const skipped = Number(data.skipped) || 0;
      const adjustedEmails = Number(data.adjusted_emails) || 0;
      toast('success', 'تم استيراد الطلبة', `تم حفظ ${data.added} طالب/طالبة${adjustedEmails ? ` • تعديل ${adjustedEmails} بريد مكرر تلقائيًا` : ''}${skipped ? ` • تخطي ${skipped} مسجل/مكرر` : ''} • النوع: ${gender === 'female' ? 'بنات' : 'أولاد'}`);
    } catch (error) {
      toast('error', 'لم يتم حفظ الشيت', error.message);
    } finally {
      if (button && button.isConnected) { button.disabled = false; button.textContent = oldText || 'حفظ الطلبة في قاعدة البيانات'; }
    }
  }

  async function regenerateStudentEmails() {
    const students = readStudentImportPreview();
    if (!students.length) { toast('error', 'المعاينة غير موجودة', 'ارفع الشيت أولًا'); return; }
    const button = $('#imp-stu-btn');
    if (button) button.disabled = true;
    try {
      const data = await importStudentsRequest({
        stage: 'preview_names',
        gender: $('#imp-stu-gender')?.value || '',
        students
      }, false);
      renderStudentImportPreview(data.students || []);
    } catch (error) {
      toast('error', 'تعذر تحديث البريد', error.message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function downloadStuTemplate() {
    try {
      const response = await fetch(API.ep + 'student_template', { headers: API.auth() });
      if (!response.ok) {
        const json = await response.json();
        throw new Error(json.error || 'تعذر تنزيل نموذج Excel');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'student-import-template.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast('error', 'تعذر تنزيل النموذج', error.message);
    }
  }

  function fix318(e) {
    e.stopPropagation();
    const item = e.target.closest('.feed-item');
    if (item) {
      item.innerHTML = `<span style="color:var(--ink-green)">${ico('um-check')}</span><div class="who"><b>318# — 07:45 • 5 محطات كاملة</b></div>`;
      $('#pub-btn').classList.remove('disabled');
      toast('success', 'اكتملت المواعيد', '318# بقى كامل — زرار «نشر وإشعار 412 راكب» اتفعّل ✓');
    }
  }

  /* ---------- الرسائل والبث (نسخة الديمو — النسخة الحية في api.js) ---------- */
  const CH_LBL = { push: 'Push', sms: 'SMS', email: 'Email' };
  const CH_IC  = { push: 'um-bell', sms: 'um-send', email: 'um-mail' };

  function msgAudience() {
    const aud = $('#msg-aud')?.value;
    const tw = $('#msg-trip-wrap'), sw = $('#msg-student-wrap');
    if (tw) tw.style.display = aud === 'trip' ? '' : 'none';
    if (sw) sw.style.display = aud === 'student' ? '' : 'none';
    const to = $('#msg-to');
    if (!to) return;
    to.textContent = aud === 'trip' ? 'هتوصل لركاب الرحلة المختارة'
      : aud === 'all_drivers' ? 'هتوصل لـ 12 سائق'
      : aud === 'student' ? 'هتوصل لطالب واحد'
      : aud === 'absent' ? 'هتوصل لطلبة الغياب — نفس اللي عليهم حجوزات لم يصعدوا فيها'
      : 'هتوصل لـ 0 طالب';
  }

  function msgPreview() {
    const ch = $('#msg-channel')?.value || 'push';
    const t = $('#msg-title')?.value.trim() || 'عنوان الإشعار';
    const b = $('#msg-body')?.value.trim() || 'نص الرسالة هيظهر هنا زي ما الطالب هيشوفها بالظبط.';
    if ($('#pv-title')) $('#pv-title').innerHTML = ico(CH_IC[ch] || 'um-bell') + ' ' + t.replace(/[<>&]/g, '');
    if ($('#pv-body')) $('#pv-body').textContent = b;
    if ($('#pv-ch')) $('#pv-ch').textContent = CH_LBL[ch] || ch;
    if ($('#pv-time')) $('#pv-time').textContent = 'الآن';
  }

  function sendMessage() {
    const t = $('#msg-title')?.value.trim() || '', b = $('#msg-body')?.value.trim() || '';
    if (t.length < 3) { toast('error', 'العنوان ناقص', 'اكتب عنوان الرسالة الأول — 3 حروف على الأقل'); $('#msg-title')?.focus(); return; }
    if (b.length < 5) { toast('error', 'النص ناقص', 'اكتب نص الرسالة — 5 حروف على الأقل'); $('#msg-body')?.focus(); return; }
    const ch = CH_LBL[$('#msg-channel')?.value] || 'Push';
    const aud = $('#msg-aud')?.value;
    const n = aud === 'trip' ? 'ركاب الرحلة' : aud === 'all_drivers' ? '12 سائق' : aud === 'student' ? 'طالب واحد' : aud === 'absent' ? 'طلبة الغياب' : '0 طالب';
    $('#msg-title').value = ''; $('#msg-body').value = ''; msgPreview();
    toast('success', 'الرسالة اتبعتت ✓', `هتوصل لـ ${n} عبر ${ch} — ظهرت في إنبوكس التطبيق`);
  }

  function testInbox(kind) {
    const out = $('#inbox-out'); if (!out) return;
    out.innerHTML = '<div class="dim">جارٍ فتح إنبوكس التطبيق…</div>';
    setTimeout(() => {
      const drv = kind === 'driver';
      out.innerHTML =
        `<div class="feed-item" style="border:none;padding:0 0 8px"><span>${ico('um-phone')}</span><div class="who"><b>${drv ? 'صابر عبد الظاهر — سائق' : 'طالب — student.1@stu.asu.edu.eg'}</b><span>رسايل الإنبوكس من نفس القاعدة</span></div></div>`
        + `<div class="feed-item"><span>${ico('um-bell')}</span><div class="who"><b>${ico('um-send')} مواعيد اليوم جاهزة — 06:00</b><span>14 رحلة • موعد محطتك اتحدد — افتح التطبيق وشوف محطتك ووقت الاستلام.</span></div><span class="badge b-green">وصلت</span></div>`
        + `<div class="feed-item"><span>${ico('um-send')}</span><div class="who"><b>${drv ? ico('um-clock') + ' تذكير: تجديد الرخص' : ico('um-bus') + ' تأخير 3 دقايق — 105#'}</b><span>${drv ? 'محمد جابر وحسن مبارك — الرخصة منتهية.' : 'الحافلة عند الحي السابع — موعد الاستلام الجديد 07:08.'}</span></div><span class="badge b-green">وصلت</span></div>`;
    }, 300);
  }

  /* ---------- قوالب الرسائل الجاهزة ---------- */
  function msgTemplate(kind) {
    const T = {
      delay:    { ch: 'push', aud: 'trip', trip: '105', title: '🚌 تأخير 3 دقايق — 105#', body: 'الحافلة عند الحي السابع — موعد الاستلام الجديد 07:08. التذكرة سارية زي ما هي.' },
      cancel:   { ch: 'push', aud: 'all_students', title: '⚠️ إلغاء رحلة — تحديث فوري', body: 'رحلة من رحلات اليوم اتأجلت لأسباب تشغيلية — هيوصلك إشعار بالموعد البديل خلال دقايق.' },
      reminder: { ch: 'push', aud: 'trip', trip: '318', title: '⏰ تذكير: كن عند المحطة قبل 5 دقايق', body: 'رحلتك 07:45 — الحافلة مش بتستنى أكتر من دقيقتين. تذكرتك في تطبيقك.' },
      licenses: { ch: 'sms', aud: 'all_drivers', title: '⏰ تذكير: تجديد الرخص', body: 'السواقين اللي رخصتهم منتهية — التجديد مطلوب قبل التعيين في خطة الغد. إدارة النقل.' }
    }[kind];
    if (!T) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('msg-channel', T.ch); set('msg-aud', T.aud);
    if (T.trip) set('msg-trip', T.trip);
    set('msg-title', T.title); set('msg-body', T.body);
    App.msgAudience(); msgPreview();
    toast('info', 'القالب اتظبط', 'عدّل النص براحتك — راجع الجمهور والقناة قبل الإرسال');
  }

  /* ---------- بث سريع من إشعار ---------- */
  function broadcastFromNotif(trip) {
    go('messages');
    setTimeout(() => {
      const aud = $('#msg-aud'); if (!aud) return;
      aud.value = 'trip';
      const tr = $('#msg-trip'), v = String(trip);
      if (tr) {
        if (![...tr.options].some(o => o.value === v)) {
          const o = document.createElement('option'); o.value = v; o.textContent = v + '# — من الإشعار'; tr.appendChild(o);
        }
        tr.value = v;
      }
      App.msgAudience();
      if ($('#msg-title')) $('#msg-title').value = '🚌 تحديث رحلة ' + trip + '#';
      msgPreview();
      $('#msg-body')?.focus();
      toast('info', 'البث اتظبط على ' + trip + '#', 'اكتب نص الرسالة وابعت — راجع القناة والجمهور');
    }, 150);
  }

  /* ---------- طباعة التقرير / PDF ---------- */
  function printReport() {
    /* بقى بينيب وثيقة #print-doc من js/dl.js — مش طباعة الشاشة كما هي */
    if (typeof DL !== 'undefined') { DL.report(); return; }
    const title = ($('#page-title')?.textContent || 'تقرير التشغيل اليومي').trim();
    if ($('#ph-title')) $('#ph-title').textContent = title;
    if ($('#ph-date')) $('#ph-date').textContent = ($('#today-date')?.textContent || '') + ' • UniMove AI';
    document.body.classList.add('printing');
    setTimeout(() => { try { window.print(); } finally { document.body.classList.remove('printing'); } }, 80);
  }

  /* ---------- إعدادات فعلية: تحديث حي + عنوان API ---------- */
  function toggleAutoRefresh(on) {
    try { localStorage.setItem('um-autorefresh', on ? '1' : '0'); } catch (e) {}
    if (typeof API !== 'undefined' && typeof API.poll === 'function') API.poll();
    toast(on ? 'success' : 'info', on ? 'التحديث الحي شغال' : 'التحديث الحي اتوقف',
      on ? 'الإشعارات والرسائل هتتحدث تلقائيًا كل 45 ثانية' : 'مش هيسحب بيانات تلقائي — تقدر تحدّث بنفسك');
  }
  async function copyApi() {
    const el = $('#api-base'); if (!el) return;
    const val = el.value;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(val);
      } else {
        el.removeAttribute('readonly'); el.select(); document.execCommand('copy'); el.setAttribute('readonly', '');
      }
      toast('success', 'العنوان اتنسخ ✓', 'الصقه في إعدادات تطبيق الموبايل — بدّل localhost بـ IP اللابتوب لو على الشبكة');
    } catch (e) {
      el.select(); toast('info', 'انسخ العنوان يدويًا', val);
    }
  }

  /* ---------- كشف الركاب + ملف الحضور ---------- */
  function openRoster(tr) {
    const no = tr?.firstElementChild?.textContent.trim() || '105#';
    $('#roster-title').innerHTML = ico('um-clipboard') + ' كشف الركاب — رحلة ' + no.replace(/[<>&]/g, '');
    openModal('modal-roster');
  }
  function rosterFilter(chip, st) {
    $$('.chip', chip.parentElement).forEach(c => c.classList.remove('active')); chip.classList.add('active');
    $$('#roster-tbl tbody tr').forEach(tr => tr.style.display = (st === 'all' || tr.dataset.st === st) ? '' : 'none');
  }
  function openProfile(tr) {
    const name = tr?.firstElementChild?.textContent.trim() || 'عمر علي حسن';
    $('#prof-name').textContent = 'ملف حضور — ' + name;
    $('#prof-avatar').textContent = name[0];
    openModal('modal-profile');
  }

  /* ---------- تذكرة QR حية ---------- */
  function drawQr(seed) {
    const cv = $('#qr-canvas'); if (!cv) return;
    const ctx = cv.getContext('2d'), N = 25, s = cv.width / N;
    let x = seed | 0;
    const rnd = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#0b1f3a';
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (rnd() > .52) ctx.fillRect(c * s, r * s, s, s);
    [[0, 0], [0, N - 7], [N - 7, 0]].forEach(([r, c]) => {
      ctx.fillStyle = '#fff'; ctx.fillRect(c * s, r * s, 7 * s, 7 * s);
      ctx.fillStyle = '#0b1f3a'; ctx.fillRect(c * s, r * s, 7 * s, s); ctx.fillRect(c * s, (r + 6) * s, 7 * s, s);
      ctx.fillRect(c * s, r * s, s, 7 * s); ctx.fillRect((c + 6) * s, r * s, s, 7 * s);
      ctx.fillRect((c + 2) * s, (r + 2) * s, 3 * s, 3 * s);
    });
  }
  function openTicket() {
    openModal('modal-ticket');
    let t = 30; let seed = Date.now();
    drawQr(seed);
    clearInterval(ticketTimer);
    ticketTimer = setInterval(() => {
      if (!$('#modal-ticket').classList.contains('open')) { clearInterval(ticketTimer); return; }
      t--;
      const el = $('#qr-count'); el.textContent = t;
      el.classList.toggle('warn', t < 10);
      if (t <= 0) { t = 30; seed = Date.now(); drawQr(seed); el.textContent = 30; }
    }, 1000);
  }

  /* ---------- الإشعارات ---------- */
  function markRead() { $('#nav-notif-count').textContent = '0'; toast('info', 'الإشعارات', 'تم تعليم الكل كمقروء ✓'); }

  /* ---------- الأعمدة والرسوم ---------- */
  function bars(el, data, peakIdx) {
    if (!el) return;
    const max = Math.max(...data.map(d => d.v));
    el.innerHTML = data.map((d, i) =>
      `<div class="b"><span class="v num">${d.v}</span><div class="col ${i === peakIdx ? 'peak' : ''}" style="height:${Math.round(d.v / max * 100)}%"></div><span class="l">${d.l}</span></div>`).join('');
  }
  const SCAN = {
    'اليوم': [{ l: '06:30', v: 4 }, { l: '06:45', v: 18 }, { l: '07:00', v: 47 }, { l: '07:15', v: 62 }, { l: '07:30', v: 88 }, { l: '07:45', v: 12 }, { l: '08:00', v: 3 }],
    'الأسبوع': [{ l: 'سبت', v: 410 }, { l: 'أحد', v: 465 }, { l: 'اثنين', v: 488 }, { l: 'ثلاثاء', v: 501 }, { l: 'أربعاء', v: 476 }, { l: 'خميس', v: 519 }, { l: 'جمعة', v: 0 }],
    'الشهر': [{ l: 'أسبوع 1', v: 2980 }, { l: 'أسبوع 2', v: 3240 }, { l: 'أسبوع 3', v: 3105 }, { l: 'أسبوع 4', v: 3380 }]
  };
  function seg(btn) {
    /* شريط أيام الخط: اختيار متعدد — الجمعة مرفوضة (R14) */
    const daysRow = btn.closest('#screen-schedule') && btn.parentElement && btn.parentElement.tagName === 'DIV'
      && btn.parentElement.querySelectorAll('button').length >= 6;
    if (daysRow) {
      const label = btn.textContent.trim();
      if (label === 'الجمعة') { toast('warn', 'الجمعة لا رحلات', 'الجدول ما ينشرش الجمعة — يوم التشغيل مقفول في العقد (R14)'); return; }
      btn.classList.toggle('active');
      const on = $$('button.active', btn.parentElement).map(b => b.textContent.trim());
      $('.day-count', btn.parentElement.parentElement)?.replaceChildren(document.createTextNode(`${on.length} أيام مفعّلة — الجمعة لا رحلات (R14)`));
      toast('info', 'أيام الخط', `«${label}» ${btn.classList.contains('active') ? 'اتشغّل — تنبيه لـ 3 حجزين متأثرين' : 'اتقفل — رحلاته المجدولة محتاجة إعادة تعيين'}`);
      return;
    }
    $$('button', btn.parentElement).forEach(b => b.classList.remove('active')); btn.classList.add('active');
    const label = btn.textContent.trim();
    if (btn.closest('#screen-attendance') && SCAN[label]) {
      bars($('#scan-chart'), SCAN[label], label === 'اليوم' ? 4 : label === 'الأسبوع' ? 5 : 3);
      toast('info', 'فلاتر الفترة', `نشاط المسح اتبدّل لـ «${label}» — التصدير هيتبع نفس الفترة`);
    }
    if (btn.closest('#screen-schedule')) {
      toast('info', 'فلتر الرحلات', `العرض اتبدّل لـ «${label}»`);
    }
  }
  function heat() {
    const days = ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];
    const hours = ['6 ص', '7 ص', '7:30', '8 ص', '9 ص', '12 م', '2 م', '4 م'];
    const pat = [
      [2, 4, 5, 4, 2, 1, 1, 2], [3, 4, 4, 3, 2, 1, 2, 3], [3, 4, 4, 3, 2, 1, 2, 3],
      [3, 4, 5, 3, 2, 1, 2, 3], [3, 4, 4, 3, 2, 1, 2, 3], [4, 5, 5, 4, 3, 2, 2, 4], [0, 0, 0, 0, 0, 0, 0, 0]];
    let html = '<div class="hl"></div>' + hours.map(h => `<div class="hl">${h}</div>`).join('');
    days.forEach((d, r) => { html += `<div class="hl">${d}</div>` + pat[r].map(v => `<div class="c" data-l="${v}"></div>`).join(''); });
    $('#heat-grid').innerHTML = html;
  }
  function demandBars() {
    const rows = [
      { line: 'مدينة نصر 07:30 — RT-NASR-UNI', d: 46, cap: 28, st: ['b-red', 'OVER_CAPACITY_RISK'] },
      { line: 'التجمع 07:00 — RT-TG-UNI', d: 52, cap: 50, st: ['b-amber', 'AT_CAPACITY_LIMIT'] },
      { line: 'المعادي 07:30 — RT-MAAD-UNI', d: 38, cap: 44, st: ['b-green', 'ضمن النطاق'] },
      { line: 'الدقي 08:00 — RT-DOKKI-UNI', d: 19, cap: 50, st: ['b-blue', 'UNDER_UTILIZED'] },
      { line: 'مدينة نصر 10:30 — RT-NASR-UNI', d: 24, cap: 28, st: ['b-green', 'ضمن النطاق'] }];
    $('#demand-bars').innerHTML = rows.map(r => `
      <div>
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
          <span class="badge ${r.st[0]} en">${r.st[1]}</span>
          <span class="dim en">${r.d} / ${r.cap}</span>
          <b style="font-size:11.5px" class="dim en">${r.line}</b>
        </div>
        <div class="bar" style="height:10px">
          <i class="${r.d > r.cap ? 'red' : r.d / r.cap > .85 ? 'amber' : ''}" style="width:${Math.min(r.d / 55, 1) * 100}%"></i>
          <span class="cap-mark" style="inset-inline-start:${(1 - r.cap / 55) * 100}%"></span>
        </div>
      </div>`).join('');
  }
  const SCAN_POOL = [
    ['نورهان سامي', 'A2', '201#'], ['كريم الدين', 'B4', '204#'], ['هبة الله', 'C1', '318#'],
    ['ياسين أحمد', 'A5', '105#'], ['ملك حسام', 'D3', '202#'], ['زياد وليد', 'B1', '415#']];
  function liveScan() {
    const feed = $('#scan-feed');
    if (!feed || !$('#screen-attendance').classList.contains('active')) return;
    const [name, seat, trip] = SCAN_POOL[Math.floor(Math.random() * SCAN_POOL.length)];
    const div = document.createElement('div');
    div.className = 'feed-item';
    div.innerHTML = `<div class="avatar blue">${name[0]}</div><div class="who"><b>${name}</b><span class="en">رحلة ${trip} • مقعد ${seat} • الآن</span></div><span class="badge b-green">صعد ✓</span>`;
    feed.prepend(div);
    while (feed.children.length > 5) feed.lastElementChild.remove();
  }

  /* ---------- التفويض: كل أزرار الجداول اللي مفيهاش onclick ---------- */
  function delegate() {
    document.addEventListener('click', e => {
      const btn = e.target.closest('button');
      /* صفوف → كشف ركاب */
      const tr = e.target.closest('tbody tr');
      if (!btn && tr && (tr.closest('#att-tbl') || tr.closest('#pickup-tbl'))) { openRoster(tr); return; }
      if (!btn) return;
      const txt = btn.textContent.trim();
      const row = btn.closest('tbody tr') || btn.closest('.alert-row');

      if (btn.getAttribute('onclick')) {           // زرار مربوط بالفعل — بس خدّم سياق الصف
        if (txt === 'تعطيل' && row) pending = { row };
        if (txt === 'رد وتوجيه' && row) pending = { row };
        return;
      }
      /* أزرار بدون ربط — نوصّلها */
      if (txt === 'تعديل' && row) {
        pending = { row };
        const cells = $$('td', row);
        const table = row.closest('table');
        const rawBus = cells[1]?.textContent.trim() || '';
        const normalizedBus = table?.id === 'drivers-tbl' && /^\d+$/.test(rawBus)
          ? rawBus + '#'
          : rawBus;
        $('#edit-name').value = cells[0]?.textContent.trim() || '';
        $('#edit-val').value = normalizedBus;
        openModal('modal-edit'); return;
      }
      if (txt === 'حذف' && row) {
        pending = { row };
        $('#confirm-text').innerHTML = `سيتم حذف: <b>${row.firstElementChild?.textContent.trim()}</b> — من جدول «${row.closest('.card')?.querySelector('h3')?.textContent.trim() || ''}»`;
        openModal('modal-confirm'); return;
      }
      if (txt === 'ملف حضور' && row) { openProfile(row); return; }
      if (txt === 'توجيه' && row) { pending = { row }; openModal('modal-missed'); return; }
      if (txt === 'إعادة إرسال') { App.resendInvite(row); return; }
      if (txt === 'سجل') { App.accountLog(row); return; }
      if (txt === 'تفعيل' && row) {
        const b = $('.badge', row); if (b) { b.className = 'badge b-green'; b.innerHTML = '<span class="dot"></span>نشط ✓'; }
        $('.link-cell', row).innerHTML = `<span class="link-cell"><button class="tlink">تعديل</button><button class="tlink red" onclick="App.openModal('modal-disable')">تعطيل</button></span>`;
        row.classList.remove('row-danger');
        toast('success', 'تم التفعيل ✓', 'الحساب رجع للخدمة — يقدر يتعيين في OR-Tools من الدورة الجاية'); return;
      }
      if (txt === 'تجاهل' && row) { row.style.opacity = '.55'; $$('button', row).forEach(x => x.disabled = true); toast('info', 'تم التجاهل', 'الطلب اتقفل بدون إجراء — موثّق في Audit Log'); return; }
      if (txt === 'تصدير CSV' && row?.closest) { exportTableCSV(btn.closest('.card').querySelector('table').id || 'tbl', 'unimove-table'); return; }
      /* شريحة اختيار في تنبيهات */
      if (btn.classList.contains('chip') && btn.closest('#modal-missed')) {
        $$(`input[name="mrep"]`, btn.closest('#modal-missed')); return;
      }
    });
  }

  /* ---------- المحسّن (R6) — النسخة المتصلة بالقاعدة في js/api.js ---------- */
  function runSolver(btn, mode) {
    if (!btn || typeof btn.innerHTML !== 'string') { toast('info', 'التشغيل من الزرار', 'دوس على «تشغيل المحسّن» أو «تقييم المرشح» علشان دورة الـ Solver تشتغل قدامك'); return; }
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spin"></span> ${mode === 'candidate' ? 'جارٍ إعادة تقييم demand_v2…' : 'جارٍ تشغيل CP-SAT Solver…'}`;
    setTimeout(() => {
      btn.disabled = false; btn.innerHTML = old;
      toast('warn', 'قاعدة البيانات مش متصلة', 'الخطة بتتحسب من <span class="en">trips/buses</span> وبتتسجل في <span class="en">optimization_runs</span> — شغّل Apache + MySQL');
    }, 2000);
  }
  function approvePlan(btn) {
    if (!btn) return;
    toast('warn', 'قاعدة البيانات مش متصلة', 'الاعتماد بيتسجّل في <span class="en">optimization_runs.approved_by</span وبيتبعت للسواقين في الإنبوكس — من <span class="en">unimove</span>');
  }

  /* ---------- استيراد نتائج التدريب من ml/ ---------- */
  function mlImport(btn) {
    if (!btn) return;
    toast('warn', 'قاعدة البيانات مش متصلة',
      'النتائج بتتقري من <span class="en">ml/metrics_*.json</span> وبتتسجل في <span class="en">ml_runs</span> — شغّل Apache + MySQL الأول');
  }

  /* ---------- محاكاة صعود السائق (F2) ---------- */
  function simulateScan(btn) {
    const id = $('#ticket-book')?.textContent.trim() || '';
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span> جارٍ المسح…'; }
    setTimeout(() => {
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
      toast('warn', 'قاعدة البيانات مش متصلة', `الحجز ${id} بيتسجّل في جدول <span class="en">scans</span> وحالة الحجز بتتحوّل لـ <span class="en">UP</span>`);
    }, 1200);
  }

  /* ---------- ترتيب محطات الخط (R13) ---------- */
  function swapStopName(a, b) {
    const na = $('.nm', a), nb = $('.nm', b); if (!na || !nb) return;
    const t = na.textContent; na.textContent = nb.textContent; nb.textContent = t;
    const here = a.classList.contains('here');
    a.classList.toggle('here', b.classList.contains('here'));
    b.classList.toggle('here', here);
  }
  function moveStop(btn, dir) {
    const line = $('#stops-line'); if (!line) return;
    const cards = $$('.stop-card:not(.stop-add)', line);
    const card = btn.closest('.stop-card'), i = cards.indexOf(card), j = i + dir;
    if (j < 0 || j >= cards.length) { toast('info', 'حدّ الترتيب', dir < 0 ? 'دي أول محطة في الخط — ما يتقدّش أكتر' : 'دي آخر محطة (الوصول) — ما تتأخّرش أكتر'); return; }
    swapStopName(card, cards[j]);
    $('#save-order')?.classList.add('dirty');
    toast('info', 'الترتيب اتغيّر على الشاشة', 'دوس «حفظ الترتيب» علشان <span class="en">stops.ord</span> و<span class="en">offset_min</span> يتحدثوا في القاعدة');
  }
  function saveStopOrder() {
    const names = $$('#stops-line .stop-card:not(.stop-add) .nm').map(e => e.textContent.trim());
    if (!names.length) { toast('warn', 'مفيش محطات', 'الخط ده لسه معرّفش محطاته — ضيف محطة الأول'); return; }
    toast('warn', 'قاعدة البيانات مش متصلة', 'الترتيب بيتحفظ بـ <span class="en">UPDATE</span> على جدول <span class="en">stops</span>: ' + names.join(' ← '));
  }

  /* ---------- التواصل مع الطلبة (R7) — بيجهّز شاشة الرسائل برسالة حقيقية ---------- */
  function msgToAbsent() {
    go('messages');
    setTimeout(() => {
      const aud = $('#msg-aud'); if (!aud) return;
      aud.value = 'absent';
      if ($('#msg-channel')) $('#msg-channel').value = 'email';
      if ($('#msg-title')) $('#msg-title').value = '📋 متابعة الغياب — بريدك الجامعي';
      if ($('#msg-body')) $('#msg-body').value = 'لاحظنا غيابك على رحلات الأخيرة — محتاجين نعرف السبب ونظبط لك محطة بديلة. الرد من صفحة الرسائل في التطبيق.';
      App.msgAudience(); msgPreview(); $('#msg-body')?.focus();
      toast('info', 'رسالة متابعة الغياب', 'راجع الجمهور والقناة — الإرسال بيتسجّل في جدول <span class="en">messages</span>');
    }, 150);
  }
  function msgToStudent(btn) {
    const name = $('#prof-name')?.textContent.replace('ملف حضور — ', '').trim() || '';
    go('messages');
    setTimeout(() => {
      const aud = $('#msg-aud'); if (!aud) return;
      aud.value = 'student';
      if ($('#msg-student')) $('#msg-student').value = (btn && btn.dataset && btn.dataset.email) || name;
      if ($('#msg-channel')) $('#msg-channel').value = 'email';
      if ($('#msg-title')) $('#msg-title').value = '📋 متابعة حضورك على الخط';
      App.msgAudience(); msgPreview(); $('#msg-body')?.focus();
      toast('info', 'رسالة لـ ' + name, 'اكتب البريد الجامعي بالظبط لو مش مكتوب — الرسالة هتوصل طالب واحد');
    }, 150);
  }

  /* ---------- دعوة التفعيل وسجل الحساب — النسخة الحيّة بتتغيّر من js/api.js ---------- */
  function resendInvite(row) {
    const who = row?.firstElementChild?.textContent.trim() || 'الحساب';
    toast('warn', 'الدعوة مش متوصلّة بالـ API', `الصلاحية بتتحسب من <span class="en">users.invite_expires_at</span> — شغّل Apache/MySQL علشان «${esc2(who)}» يتسجل له طلب جديد`);
  }
  function accountLog(row) {
    const who = row?.firstElementChild?.textContent.trim() || 'الحساب';
    toast('warn', 'السجل مش متوصل بالـ API', `العدّادات بتتقرا من <span class="en">login_attempts</span> و <span class="en">audit_log</span> — متوفرش رقم جاهز لـ «${esc2(who)}»`);
  }
  const esc2 = s => String(s).replace(/[<>&]/g, '');

  /* ---------- شاشة الطلبة: وضع العرض الثابت ----------
     البحث والفلترة بيشتغلوا local على أسطر النموذج، والترقيم محتاج قاعدة البيانات.
     لما الـ API يكون شغال api.js بيمسّص الدوال دي وبتقرأ القائمة الكاملة من السيرفر. */
  let stuQ = '', stuSt = '', stuFacultyF = '', stuYearF = '';
  function stuLocalApply() {
    const rows = $$('#stu-tbl tbody tr'), kw = stuQ.trim().toLowerCase();
    let shown = 0;
    rows.forEach(r => {
      const txt = r.textContent.toLowerCase();
      const facultyYear = (r.cells[2] || {}).textContent || '';
      const booking = (r.cells[3] || {}).textContent || '';
      const bd = (r.cells[4] || {}).textContent || '';
      let ok = !kw || txt.indexOf(kw) > -1;
      if (ok && stuFacultyF) ok = facultyYear.split('•')[0].trim() === stuFacultyF;
      if (ok && stuYearF) ok = facultyYear.indexOf(stuYearF) > -1;
      if (ok && stuSt === 'invited') ok = /دعوة/.test(bd);
      else if (ok && stuSt === 'disabled') ok = /معطل/.test(bd);
      else if (ok && stuSt === 'active') ok = /صعد|نشط/.test(bd);
      else if (ok && stuSt === 'booked') ok = booking.toLowerCase().indexOf('book-') > -1;
      else if (ok && stuSt === 'unbooked') ok = booking.toLowerCase().indexOf('book-') === -1;
      r.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });
    const sh = $('#stu-shown');
    if (sh) sh.textContent = shown ? `معروض ${shown} من ${rows.length} سطر نموذج`
                                    : '0 طالب في ملف users.sql — GitHub Pages لا يتصل بقاعدة MySQL';
    const pg = $('#stu-page'); if (pg) pg.textContent = 'Page 1 / 1';
  }
  function stuSearch(v) { stuQ = v || ''; stuLocalApply(); }
  function stuStatus(v) { stuSt = v || ''; stuLocalApply(); }
  function stuFaculty(v) { stuFacultyF = v || ''; stuLocalApply(); }
  function stuYear(v) { stuYearF = v || ''; stuLocalApply(); }
  function stuSize() { toast('warn', 'الترقيم من القاعدة', 'عدد الصفوف في الصفحة بيتطبق لما الـ API يكون شغال — دلوقتي الشاشة على أسطر العرض الثابتة'); }
  function stuPage() { toast('warn', 'الصفحة الجاية من القاعدة', 'شغّل Apache + MySQL — أسطر العرض الثابتة ما فيهاش غير نموذج'); }

  /* ---------- شاشة حسابات اللوحة: وضع العرض الثابت ----------
     القائمة الحقيقية بتتقرا من api.js (?r=admins) — هنا البحث والفلترة بيشتغلوا
     على أسطر النموذج، والحفظ بيعدّل الجدول محليًا من غير ما يلمس القاعدة. */
  let admQ = '', admRoleF = '', admStF = '', admEditRow = null;
  const admStTxt = st => (st === 'invited' ? 'دعوة' : st === 'disabled' ? 'معطل' : 'نشِط');
  const badgeOf = (cls, txt, dot) => `<span class="badge ${cls}">${dot ? '<span class="dot"></span>' : ''}${txt}</span>`;
  function admLocalApply() {
    const rows = $$('#admins-tbl tbody tr'), kw = admQ.trim().toLowerCase();
    let shown = 0;
    rows.forEach(r => {
      let ok = !kw || r.textContent.toLowerCase().indexOf(kw) > -1;
      if (ok && admRoleF) ok = r.dataset.role === admRoleF;
      if (ok && admStF) ok = (r.dataset.st || '') === admStF;
      r.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });
    const c = $('#adm-count');
    if (c) c.textContent = `حسابات اللوحة (${shown})` + (shown !== rows.length ? ` من ${rows.length}` : '');
    if (!shown) toast('warn', 'مفيش مطابقة', `لا يوجد حساب بيناسب «${esc2(admQ || admStTxt(admStF))}» في أسطر العرض`);
  }
  function admSearch(v) { admQ = v || ''; admLocalApply(); }
  function admRole(v) { admRoleF = v || ''; admLocalApply(); }
  function admStatus(v) { admStF = v || ''; admLocalApply(); }
  function admRefresh() { toast('info', 'تحديث القائمة', 'أسطر العرض ثابتة من غير الـ API — شغّل Apache + MySQL تتفرّع من <span class="en">users</span>'); }
  /* النموذج بقى صفحة مستقلة (#modal-admin) — مش مضمّن في شاشة الحسابات */
  function admForm(mode, row) {
    const box = $('#modal-admin'); if (!box) return;
    const inp = k => $$('input', box)[k], sel = k => $$('select', box)[k];
    const nm = (row && (row.dataset.name || (row.cells[0] || {}).textContent) || '').trim();
    box.classList.toggle('editing', mode === 'edit');
    $('#adm-form-title').textContent = mode === 'edit' ? 'تعديل حساب لوحة — ' + nm : 'إضافة حساب لوحة جديد — الأدمن بس';
    $('#adm-save').textContent = mode === 'edit' ? 'حفظ التعديل' : 'حفظ الحساب';
    $('#adm-cancel').style.display = mode === 'edit' ? '' : 'none';
    const disOpt = $('#adm-opt-disabled'); if (disOpt) disOpt.style.display = mode === 'edit' ? '' : 'none';
    if (mode === 'edit' && row) {
      inp(0).value = nm;
      inp(1).value = (row.dataset.email || (row.cells[1] || {}).textContent || '').trim();
      inp(2).value = ''; inp(3).value = '';
      const roleTxt = ((row.cells[2] || {}).textContent || '').toUpperCase().replace(/[^A-Z]/g, '');
      sel(0).value = ['ADMIN', 'PLANNER', 'ANALYST'].includes(roleTxt) ? roleTxt : 'PLANNER';
      sel(1).value = row.dataset.st || 'active';
      admEditRow = row;
    } else {
      [0, 1, 2, 3].forEach(i => { if (inp(i)) inp(i).value = ''; });
      sel(0).value = 'PLANNER'; sel(1).value = 'active';
      admEditRow = null;
    }
  }
  /* يفتح الصفحة دي مرة واحدة بس — لو مفتوحة كفاية إن الحقول تتملى */
  function admPage() {
    const box = $('#modal-admin'); if (!box || box.classList.contains('open')) return;
    openModal('modal-admin');
    const i = $('input', box); if (i) setTimeout(() => i.focus(), 60);
  }
  function admNew() { admForm('new'); admPage(); }
  function admEdit(row) { admForm('edit', row); admPage(); }
  function admFormReset() { admForm('new'); }
  function admClose() { admForm('new'); closeModal('modal-admin'); }
  function admToggle(row) {
    if (!row) return;
    toast('warn', 'التفعيل يحتاج الـ API', `حالة «${esc2((row.cells[0] || {}).textContent || '')}» بتتعدل بـ <span class="en">UPDATE users</span> — شغّل Apache + MySQL`);
  }
  function admDelete(row) {
    if (!row) return;
    toast('warn', 'الحذف يحتاج الـ API', `حذف حساب لوحة بيمسح جلساته من <span class="en">api_tokens</span> الأول — شغّل Apache + MySQL`);
  }
  function admSaveLocal(box) {
    const inp = k => $$('input', $('#' + box))[k], sel = k => $$('select', $('#' + box))[k];
    const v = el => el ? el.value.trim() : '';
    const name = v(inp(0)) || 'مستخدم جديد', email = v(inp(1));
    if (!/@unimove-ai\.com$/i.test(email)) { toast('error', 'بريد مش مؤسسي', 'حسابات اللوحة بس بـ <span class="en">@unimove-ai.com</span> — الحقل مرفوض'); return; }
    const role = (v(sel(0)) || 'PLANNER').toUpperCase(), st = v(sel(1)) || 'active';
    const RB = { ADMIN: 'b-purple', PLANNER: 'b-blue', ANALYST: 'b-teal' }[role] || 'b-blue';
    const SB = st === 'active' ? badgeOf('b-green', 'نشِط', 1) : st === 'invited' ? badgeOf('b-amber', 'دعوة في الانتظار') : badgeOf('b-red', 'معطّل');
    const html = `<td class="strong">${esc2(name)}</td><td class="en" dir="ltr">${esc2(email)}</td>`
      + `<td><span class="badge ${RB} en">${role}</span></td><td>${SB}</td><td class="dim">—</td><td class="dim">—</td>`
      + `<td><span class="link-cell"><button class="tlink" onclick="App.admEdit(this.closest('tr'))">تعديل</button>`
      + `<button class="tlink red" onclick="App.admToggle(this.closest('tr'))">${st === 'disabled' ? 'تفعيل' : 'تعطيل'}</button>`
      + `<button class="tlink red" onclick="App.admDelete(this.closest('tr'))">حذف</button></span></td>`;
    if (admEditRow) { admEditRow.dataset.role = role; admEditRow.dataset.st = st; admEditRow.innerHTML = html; admEditRow = null; }
    else $('#admins-tbl tbody')?.insertAdjacentHTML('beforeend', `<tr data-role="${role}" data-st="${st}">${html}</tr>`);
    const c = $('#adm-count'); if (c) c.textContent = `حسابات اللوحة (${$$('#admins-tbl tbody tr').length})`;
    toast('info', 'اتضاف للعرض', `${esc2(name)} — الدور <span class="en">${role}</span> • والكتابة الفعلية في <span class="en">users</span> من الـ API`);
  }

  /* ---------- إقلاع ---------- */
  function init() {
    applyTheme();
    bars($('#bookings-chart'), [
      { l: 'سبت', v: 142 }, { l: 'أحد', v: 165 }, { l: 'اثنين', v: 188 }, { l: 'ثلاثاء', v: 201 },
      { l: 'أربعاء', v: 176 }, { l: 'خميس', v: 219 }, { l: 'جمعة', v: 193 }], 5);
    bars($('#scan-chart'), SCAN['اليوم'], 4);
    heat(); demandBars(); delegate();

    $('#login-form').addEventListener('submit', e => { e.preventDefault(); doLogin(); });
    $('#login-email').addEventListener('input', e => {
      const ok = /@unimove-ai\.com$/.test(e.target.value.trim());
      $('#f-email').className = 'field ' + (ok ? 'ok' : 'err');
      $('#email-hint').className = 'hint ' + (ok ? 'ok' : 'err');
      $('#email-hint').innerHTML = ok
        ? ico('um-check') + ' نطاق مؤسسي معتمد — <span class="en">@unimove-ai.com</span>'
        : ico('um-info') + ' الدخول للحسابات المؤسسية فقط <span class="en">(@unimove-ai.com)</span>';
      const s = $('#f-email .suffix'); s.className = 'suffix' + (ok ? ' ok' : ''); s.innerHTML = ico(ok ? 'um-check' : 'um-info');
    });
    $('#eye').onclick = () => {
      const p = $('#login-pass'); const show = p.type === 'password';
      p.type = show ? 'text' : 'password';
      const e = $('#eye');
      if (e) {
        e.innerHTML = ico(show ? 'um-eye-off' : 'um-eye');
        e.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
        e.setAttribute('title', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      }
    };
    $$('#role-cards .role-card').forEach(c => c.onclick = () => pickRole(c.dataset.code));
    $('#login-email').addEventListener('input', e => {     // لو كتب بنفسه بريد حساب معروف، الكارت يتظلل
      const code = Object.keys(ROLE_META).find(k => ROLE_META[k].email === e.target.value.trim().toLowerCase());
      if (code) $$('#role-cards .role-card').forEach(c => c.classList.toggle('active', c.dataset.code === code));
    });
    pickRole(normRole(ssGet(ROLE_KEY)) || 'ADMIN');
    $$('.nav-item').forEach(n => n.onclick = () => go(n.dataset.nav));
    $$('.modal-back').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m && !m.classList.contains('as-page')) closeModal(m.id); }));
    $$('#theme-toggle, #theme-toggle-login').forEach(b => b.onclick = () => setTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark'));
    const gs = $('#global-search');
    gs.addEventListener('input', e => search(e.target.value));
    gs.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) searchJump(e.target.value.trim()); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.modal-back.open').forEach(m => closeModal(m.id)); });
    const disChk = () => {
      const ok = $('#dis-1').checked && $('#dis-2').checked && $('#dis-word').value.trim() === 'تعطيل';
      $('#dis-btn').classList.toggle('disabled', !ok);
    };
    ['#dis-1', '#dis-2', '#dis-word'].forEach(s => $(s)?.addEventListener('input', disChk));
    const d = new Date();
    $('#today-date').textContent = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][d.getDay()] + ' ' + d.getDate() + ' ' + ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][d.getMonth()] + ' ' + d.getFullYear();
    /* الريفرش: في توكن في الجلسة؟ كمّل من نفس الشاشة — غير كده صفحة الدخول */
    const h = location.hash.slice(1), target = sessionTarget();
    tagWrites();                                    // وسّم أزرار الكتابة الثابتة مرة على الإقلاع
    if (ssGet('um-token') || (h && (TITLES[h] || FORM_PAGES[h]))) {
      const savedRole = normRole(ssGet(ROLE_KEY));
      if (savedRole) applyRole(savedRole, $('.sidebar-user b')?.textContent || '');  // الصلاحيات فورًا، وapp_me بيأكّدها
      prevRoute = FORM_PAGES[target] ? (FORM_PAGES[target].back in TITLES ? FORM_PAGES[target].back : 'overview') : target;
      enterApp(target, false);
      history.replaceState({ r: target }, '', '#' + target);
      if (ssGet('um-token')) toast('info', 'الجلسة لسه فتوحة', 'رجّعناك على «' + esc2(TITLES[target] || (FORM_PAGES[target] || {}).t || target) + '» من غير ما تعيد الدخول');
    }
    setInterval(liveScan, 9000);
    // مزامنة لو المستخدم غيّر الـ hash بنفسه من شريط العنوان
    window.addEventListener('hashchange', () => {
      const h = location.hash.slice(1);
      if ((TITLES[h] || FORM_PAGES[h]) && !$('#app-view').hidden) route(h, false);
    });
  }
  document.addEventListener('DOMContentLoaded', init);
  return { go, back, setTheme, openModal, closeModal, submitModal, toast, optimize, runSolver, approvePlan, mlImport, simulateScan, moveStop, saveStopOrder, msgToAbsent, msgToStudent, exportCSV, verifyOtp, logout, sessionExpired, forgot, seg, markRead, saveForm, importStudentsExcel, regenerateStudentEmails, downloadStuTemplate, fix318, rosterFilter, openTicket, openRoster, openProfile, sendMessage, msgAudience, msgPreview, msgTemplate, broadcastFromNotif, printReport, TITLES, toggleAutoRefresh, copyApi, testInbox, resendInvite, accountLog, stuSearch, stuStatus, stuFaculty, stuYear, stuSize, stuPage,
    admSearch, admRole, admStatus, admRefresh, admNew, admEdit, admFormReset, admClose, admToggle, admDelete, setDashRole,
    pickRole, applyRole, tagWrites, ROLE_META, role: () => document.body.dataset.role || '', };
})();
