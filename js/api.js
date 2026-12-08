/* ============================================================
   UniMove AI — طبقة الربط بقاعدة البيانات (PHP + MySQL)
   bootstrap → يعبّي الجداول من الـ API • أي حفظ → POST ثم إعادة تحميل
   لو السيرفر مش شغال: الواجهة تشتغل على بياناتها الثابتة (وضع العرض)
   ============================================================ */
const API = (() => {
  const $  = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const ico = (id, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const EP = 'api/index.php?r=';
  const IS_GITHUB_PAGES = location.hostname.toLowerCase().endsWith('.github.io');
  const API_OFFLINE_MESSAGE = IS_GITHUB_PAGES
    ? 'GitHub Pages تعرض ملفات ثابتة ولا تشغّل PHP أو MySQL؛ استضف المشروع على خادم يدعم PHP/MySQL لعرض بيانات حية.'
    : 'الـ API مش بيرد — شغّل Apache + MySQL';
  const hasV = () => typeof Vals !== 'undefined';   // طبقة الفاليديشن (js/validate.js) — const مش بتتحط على window
  const AR_NUM = '١٢٣٤٥٦٧٨٩';
  const MON = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  let D = null, live = false, courseScheduleRequest = 0, pendingCourseScheduleDelete = null;
  const TOKEN_KEY = 'um-token';
  const token = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } };
  const setToken = t => { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch (e) {} };
  const authH = () => { const t = token(); return t ? { 'Authorization': 'Bearer ' + t, 'X-Auth-Token': t } : {}; };

  /* ---------- أدوات ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = n => (+n || 0).toLocaleString('en-US');
  const hm  = t => (t ? String(t).slice(0, 5) : '—');
  const localDate = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const busName = code => {
    const n = String(code == null ? '' : code).replace(/[^0-9]/g, '');
    return n ? n + '#' : '—';
  };
  const mins = t => { const p = hm(t).split(':'); return +p[0] * 60 + +p[1]; };
  const dayMonth = d => { if (!d || d === '0000-00-00') return '—'; const p = String(d).split(/[-T :]/); return (+p[2] || '') + ' ' + (MON[+p[1] - 1] || ''); };
  const clock = d => { const p = String(d || '').split(/[ T]/); return p[1] ? p[1].slice(0, 8) : '—'; };
  const badge = (cls, txt, dot) => `<span class="badge ${cls}">${dot ? '<span class="dot"></span>' : ''}${txt}</span>`;
  const LINKS = {
    edit: '<button class="tlink">تعديل</button>',
    disable: `<button class="tlink red" onclick="App.openModal('modal-disable')">تعطيل</button>`,
    enable: '<button class="tlink teal">تفعيل</button>',
    stop: '<button class="tlink gray">متوقفة</button>',
    log: '<button class="tlink gray">سجل</button>',
    profile: '<button class="tlink teal">ملف حضور</button>',
    route: '<button class="tlink teal">توجيه</button>',
    resend: '<button class="tlink">إعادة إرسال</button>',
    del: '<button class="tlink">حذف</button>',
    delRed: '<button class="tlink red">حذف</button>'
  };
  const links = arr => `<span class="link-cell">${arr.join('')}</span>`;

  /* ---------- حالات معروفة ---------- */
  const TRIP_BADGE = {
    OVER_CAPACITY_RISK: ['b-red', 'OVER_CAPACITY_RISK'], HIGH_OCCUPANCY: ['b-amber', 'HIGH_OCCUPANCY'],
    AT_CAPACITY_LIMIT: ['b-amber', 'AT_CAPACITY_LIMIT'], UNDER_UTILIZED: ['b-blue', 'UNDER_UTILIZED'],
    OPTIMAL_MATCH: ['b-green', 'OPTIMAL_MATCH'], RUNNING: ['b-teal', 'الجولة جارية'], SCHEDULED: ['b-gray', 'مجدولة']
  };
  const BUS_BADGE = { active: ['b-green', 'نشطة', 1], maintenance: ['b-amber', 'صيانة', 1], inactive: ['b-gray', 'غير نشطة', 1] };
  const B_BADGE = {
    UP: ['b-green', null], NOT_UP: ['b-gray', 'لم يصعد بعد'], MISSED: ['b-red', '✗ لم تصعد'],
    REDIRECTED: ['b-teal', 'تم التوجيه ✓'], WAITLIST: ['b-amber', 'منتظر رد السائق']
  };
  const tripBadge = s => { const b = TRIP_BADGE[s] || ['b-gray', s || '—']; return badge(b[0], `<span class="en">${esc(b[1])}</span>`); };

  /* ---------- الكروت العلوية (KPI) ---------- */
  function kpiVals(screen) { return $$(`#screen-${screen} .card.kpi .val`); }
  function kpiSub(screen, i, txt) { const el = $$(`#screen-${screen} .card.kpi .sub`)[i]; if (el) el.innerHTML = txt; }

  function renderKpis() {
    const k = D.kpis; if (!k) return;
    const ov = kpiVals('overview');
    if (ov[0]) ov[0].textContent = num(k.trips_today);
    if (ov[1]) ov[1].textContent = num(k.weekly_bookings);
    if (ov[3]) ov[3].innerHTML = `${k.buses_active}<small>/${k.buses_total}</small>`;
    if (ov[2] && k.occupancy != null) {
      ov[2].textContent = (+k.occupancy) + '%';
      kpiSub('overview', 2, `${k.occupancy_trips} رحلة عليها حجوزات — محسوب من القاعدة`);
    }
    $$('#screen-overview .dim').forEach(el => {
      if (/إجمالي الأسبوع/.test(el.textContent) && el.querySelector('b')) el.querySelector('b').textContent = num(k.weekly_bookings);
    });
    const sc = kpiVals('schedule');
    if (sc[0]) sc[0].textContent = num(k.trips_today);
    if (sc[3]) sc[3].textContent = num(k.riders_today);
    const at = kpiVals('attendance');
    if (at[1]) at[1].textContent = num(k.riders_today);
    if (at[0] && +k.day_booked) at[0].textContent = Math.round(+k.day_up / +k.day_booked * 100) + '%';
    if (at[3]) at[3].textContent = num(k.day_not_up);
    const dv = kpiVals('drivers');
    if (dv[0]) dv[0].textContent = num(k.drivers_total);
    if (dv[1]) dv[1].textContent = num((D.drivers || []).filter(d => d.bus_code || d.bus).length);
    if (dv[2]) dv[2].textContent = num(k.licenses_expiring);
    if (dv[3]) dv[3].textContent = num(k.drivers_invited);
    $$('#screen-drivers .card.kpi .lbl').forEach(el => {
      if (/سائق —/.test(el.textContent)) el.textContent = `سائق — ${k.drivers_active} نشطون • ${k.drivers_disabled} معطلون`;
    });
    const sv = kpiVals('students');
    if (sv[0]) sv[0].textContent = num(k.students_total);
    if (sv[1]) sv[1].textContent = num(k.students_booked);
    if (sv[2]) sv[2].textContent = num(k.students_invited);
    if (sv[3]) sv[3].textContent = num(k.students_disabled);
    $$('#screen-students .card.kpi .lbl').forEach(el => {
      if (/طالب مسجل/.test(el.textContent)) el.textContent = `طالب مسجل — ${num(k.students_active)} نشِط • بريد جامعي موثّق`;
    });
    const nc = $('#nav-stu-count');
    if (nc) nc.textContent = +k.students_total >= 1000 ? (k.students_total / 1000).toFixed(1) + 'K' : num(k.students_total);
  }

  /* ---------- الجداول ---------- */
  function renderFleet() {
    const tb = $('#fleet-tbl tbody'); if (!tb || !D.buses) return;
    tb.innerHTML = D.buses.map(b => {
      const st = BUS_BADGE[b.status] || ['b-gray', b.status];
      const act = b.status === 'active' ? [LINKS.edit, LINKS.disable]
        : b.status === 'maintenance' ? [LINKS.edit, LINKS.stop] : [LINKS.edit, LINKS.enable];
      return `<tr><td class="strong en">${esc(busName(b.code))}</td><td>${+b.capacity} مقعدًا</td>`
        + `<td class="en">${(+b.cost_per_km).toString().replace(/\.0$/, '')} ج/كم</td>`
        + `<td>${badge(st[0], st[1], st[2])}</td><td class="en">${dayMonth(b.last_maintenance)}</td>`
        + `<td>${links(act)}</td></tr>`;
    }).join('');
    const card = $('#fleet-tbl').closest('.card');
    const h = card && $('.badge', card); if (h) h.innerHTML = `${D.buses.length} حافلة — CRUD كاملة`;
  }

  function renderRoutes() {
    const tb = $('#routes-tbl tbody'); if (!tb || !D.routes) return;
    tb.innerHTML = D.routes.map(r => `<tr><td class="strong en">${esc(r.code)}</td><td>${esc(r.name)}</td>`
      + `<td class="en num">${r.distance_km == null ? '—' : +r.distance_km} كم</td>`
      + `<td class="en">${r.duration_min == null ? '—' : r.duration_min + ' د'}</td>`
      + `<td class="en">${r.price == null ? '—' : +r.price + ' ج'}</td>`
      + `<td class="num">${r.stops_count} محطات</td></tr>`).join('');
    const card = $('#routes-tbl').closest('.card'), h = card && $('.badge', card);
    if (h) h.textContent = `${D.routes.length} من ${D.kpis ? D.kpis.routes_total : D.routes.length} مكتملة`;
  }

  const mvBtns = () => '<span class="mv"><button onclick="App.moveStop(this,-1)" title="تقديم المحطة">▲</button>'
    + '<button onclick="App.moveStop(this,1)" title="تأخير المحطة">▼</button></span>';
  function renderStopsLine() {
    const line = $('#stops-line'); if (!line || !D.stops_line || !D.stops_line.length) return;
    const here = (D.trip_stops || []).find(s => s.status === 'HERE');
    line.innerHTML = D.stops_line.map((s, i) => {
      const isHere = here && here.stop_name.indexOf(s.name) === 0;
      return `<div class="stop-card${isHere ? ' here' : ''}"><span class="n">${AR_NUM[i] || i + 1}</span> <span class="nm">${esc(s.name)}</span> <span class="t">${+s.offset_min === 0 ? '0+ د' : 'د ' + (+s.offset_min) + '+'}</span>${mvBtns()}</div>`
        + (i < D.stops_line.length - 1 ? '<span class="stop-arrow">←</span>' : '');
    }).join('') + '<span class="stop-arrow">•</span><div class="stop-card stop-add" onclick="App.openModal(\'modal-stop\')">+ إضافة محطة</div>';
    $('#save-order')?.classList.remove('dirty');
  }

  /* حالة دعوة التفعيل — من users.invite_expires_at نفسه */
  function inviteLabel(u) {
    if (!u.invite_expires_at) return 'دعوة في الانتظار — دوس «إعادة إرسال»';
    const exp = new Date(String(u.invite_expires_at).replace(' ', 'T'));
    if (isNaN(exp.getTime())) return 'دعوة في الانتظار';
    return exp.getTime() > Date.now()
      ? `دعوة سارية حتى ${clock(u.invite_expires_at).slice(0, 5)}`
      : `دعوة منتهية (${dayMonth(u.invite_expires_at)} ${clock(u.invite_expires_at).slice(0, 5)})`;
  }

  function renderDrivers() {
    const tb = $('#drivers-tbl tbody'); if (!tb || !D.drivers) return;
    const here = (D.trip_stops || []).find(s => s.status === 'HERE');
    const statusRank = d => d.status === 'active' ? 0 : d.status === 'invited' ? 1 : 2;
    const drivers = [...D.drivers].sort((a, b) =>
      statusRank(a) - statusRank(b)
      || (!!(b.bus_code || b.bus)) - (!!(a.bus_code || a.bus))
      || (+(a.bus_code || a.bus || '9999') - +(b.bus_code || b.bus || '9999'))
      || a.name.localeCompare(b.name, 'ar'));
    tb.innerHTML = drivers.map(d => {
      const busCode = d.bus_code || d.bus;
      let b, cls = '';
      if (d.status === 'disabled') { b = badge('b-red', 'معطل — رخصة منتهية'); cls = ' class="row-danger"'; }
      else if (d.status === 'invited') b = badge('b-amber', inviteLabel(d));
      else {
        const attendance = busCode ? (D.attendance || []).find(a => String(a.bus) === String(busCode)) : null;
        if (busCode && attendance && attendance.status === 'RUNNING') {
          b = badge('b-teal', `منطلقة — ${esc(here ? here.stop_name : 'في الطريق')}`, 1);
        } else if (busCode && attendance && attendance.status === 'SCHEDULED') {
          b = badge('b-gray', 'في الجراج');
        } else if (busCode && attendance) {
          b = badge('b-green', 'نشط ✓');
        } else {
          b = badge('b-green', 'نشط ✓');
        }
      }
      const act = d.status === 'disabled' ? [LINKS.enable, LINKS.log] : [LINKS.edit, LINKS.disable];
      return `<tr${cls}><td class="strong">${esc(d.name)}</td><td class="en">${busCode ? esc(busName(busCode)) : '<span class="dim">—</span>'}</td>`
        + `<td>${b}</td><td>${links(act)}</td></tr>`;
    }).join('');
    const card = $('#drivers-tbl').closest('.card'), h = card && $('h3', card);
    if (h) h.textContent = `السائقون (${D.drivers.length})`;
  }

  /* ---------- شاشة الطلبة: القائمة الكاملة (بحث + فلترة + ترقيم من السيرفر) ----------
     STU = آخر رد من students_list؛ null = صفحة bootstrap الافتراضية (أول 25 طالب). */
  let STU = null;

  function stuRow(s) {
    const faculty = s.faculty ? esc(s.faculty) : '—';
    const year = s.academic_year ? esc(s.academic_year) : '';
    const college = year ? `${faculty} • ${year}` : faculty;
    let book = '<span class="dim">—</span>', b, act;
    if (s.acc_status === 'invited') { b = badge('b-amber', inviteLabel(s)); act = [LINKS.resend, LINKS.delRed]; }
    else if (s.acc_status === 'disabled') { b = badge('b-red', 'حساب معطل'); act = [LINKS.enable, LINKS.log, LINKS.del]; }
    else {
      const tripInfo = s.trip ? ` • الرحلة <span class="en">#${esc(s.trip)}</span>` : '';
      book = s.booking
        ? `<span class="en">${esc(s.booking)}</span> • المقعد <span class="en">${esc(s.seat || '—')}</span>${tripInfo}`
        : '<span class="dim">من غير حجز</span>';
      const open = (s.b_status === 'WAITLIST' || (s.b_status === 'MISSED' && /الباص فاتني|قائمة الانتظار/.test(s.note || '')));
      if (open) b = badge('b-amber', '«الباص فاتني» — منتظر السائق');
      else {
        const m = B_BADGE[s.b_status] || ['b-gray', s.b_status || 'بدون رحلة'];
        b = m[1] === null ? badge('b-green', `صعد ✓ ${hm(s.actual_pickup)}`) : badge(m[0], esc(m[1]));
      }
      act = open ? [LINKS.edit, LINKS.route, LINKS.del] : [LINKS.edit, LINKS.profile, LINKS.del];
    }
    return `<tr data-sid="${esc(s.id)}"><td class="strong">${esc(s.name)}</td>`
      + `<td class="en" dir="ltr">${esc(s.email || '—')}</td><td>${college}</td><td>${book}</td><td>${b}</td><td>${links(act)}</td></tr>`;
  }

  function renderStudents() {
    const tb = $('#stu-tbl tbody'); if (!tb || !(STU || D.students)) return;
    const list = STU ? STU.rows : D.students;
    tb.innerHTML = list.map(stuRow).join('') || '<tr><td colspan="6" class="dim" style="text-align:center;padding:22px">مفيش نتائج مطابقة للبحث — جرّب اسم أو بريد تاني</td></tr>';
    const total = (D.kpis && +D.kpis.students_total) || (STU ? STU.total : D.students.length);
    const per = (STU && STU.size) || 25;                     // 0 = كل الطلبة في صفحة واحدة → per=25 للعدّاد بس
    const meta = STU || { matched: total, page: 1, size: per };
    const span = STU && !STU.size ? Math.max(meta.matched, 1) : per;
    const page = meta.page || 1;
    const from = (page - 1) * span + 1, to = Math.min(page * span, meta.matched);
    const pages = Math.max(1, Math.ceil(meta.matched / (span || 1)));
    const card = $('#stu-tbl').closest('.card'), h = card && $('h3', card);
    if (h) h.textContent = `الطلبة (${num(total)})`;
    const shown = $('#stu-shown');
    const word = (STUQ || STUST || STUFAC || STUYEAR) ? 'مطابق' : 'طالب';
    if (shown) shown.innerHTML = meta.matched
      ? `معروض <b class="num">${from}–${to}</b> من <b class="num">${num(meta.matched)}</b> ${word} • إجمالي الطلبة <b class="num">${num(total)}</b>`
      : `مفيش نتائج مطابقة • إجمالي الطلبة <b class="num">${num(total)}</b>`;
    const pg = $('#stu-page');
    if (pg) pg.textContent = STU && !STU.size ? 'صفحة واحدة — كل النتائج' : `Page ${page} / ${pages}`;
    const prev = $('#stu-prev'), next = $('#stu-next');
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= pages;
  }

  /* حالة شريط الطلبة: كلمة البحث + الحالة + حجم الصفحة + الصفحة الحالية */
  let STUQ = '', STUST = '', STUFAC = '', STUYEAR = '', STUSZ = 25, STUPG = 1, stuTimer = null;
  async function stuFetch() {
    if (!live) return;
    const d = await get('students_list&q=' + encodeURIComponent(STUQ) + '&status=' + encodeURIComponent(STUST)
                      + '&faculty=' + encodeURIComponent(STUFAC) + '&academic_year=' + encodeURIComponent(STUYEAR)
                      + '&size=' + STUSZ + '&page=' + STUPG);
    if (!d) { App.toast('warn', 'قائمة الطلبة', 'الطلب مرجعش بيانات — اتأكد إن Apache + MySQL شغالين'); return; }
    STU = d; STUPG = d.page; STUSZ = d.size;
    renderStudents();
  }
  function stuAsk(resetPage) {
    if (resetPage) STUPG = 1;
    clearTimeout(stuTimer);
    stuTimer = setTimeout(stuFetch, resetPage ? 320 : 0);   // debounce للكتابة في مربع البحث
  }

  /* ---------- شاشة حسابات اللوحة — users.role IN (ADMIN, PLANNER, ANALYST) ----------
     القراءة herself للأدمن بس (?r=admins بيرجّع 403 لغير الأدمن) فالشاشة بتختفي
     من الشريط الجانبي لو الدور PLANNER / ANALYST. */
  let ADM = null, ADMQ = '', ADMROLE = '', ADMST = '', admTimer = null, ME = null, admEditId = 0;
  const ADM_ROLE_B = { ADMIN: 'b-purple', PLANNER: 'b-blue', ANALYST: 'b-teal' };
  const ADM_ST_B = { active: ['b-green', 'نشِط', 1], invited: ['b-amber', 'دعوة في الانتظار'], disabled: ['b-red', 'معطّل'] };
  const ADM_ROLE_LBL = { ADMIN: 'تحكم كامل', PLANNER: 'تشغيل وجداول', ANALYST: 'قراءة وتقارير' };

  function admRow(u) {
    const me = ME && +ME.id === +u.id;
    const st = ADM_ST_B[u.status] || ['b-gray', u.status || '—'];
    const last = u.last_login ? `${dayMonth(u.last_login)} ${clock(u.last_login).slice(0, 5)}` : 'لم يدخل بعد';
    const tries = +u.bad_tries ? `<span class="adm-warn"> • ${u.bad_tries} محاولة فاشلة</span>` : '';
    const canDel = !me;
    const acts = [`<button class="tlink" onclick="App.admEdit(this.closest('tr'))">تعديل</button>`,
      `<button class="tlink gray" onclick="App.accountLog(this.closest('tr'))">سجل</button>`];
    /* حسابك اللي انت داخل بيه: ولا تعطيل ولا حذف — السيرفر بيرفضهم أصلًا */
    if (!me && u.status !== 'invited')
      acts.push(u.status === 'disabled'
        ? `<button class="tlink teal" onclick="App.admToggle(this.closest('tr'))">تفعيل</button>`
        : `<button class="tlink red" onclick="App.admToggle(this.closest('tr'))">تعطيل</button>`);
    if (canDel) acts.push(`<button class="tlink red" onclick="App.admDelete(this.closest('tr'))">حذف</button>`);
    return `<tr data-aid="${esc(u.id)}" data-name="${esc(u.name)}" data-role="${esc(u.role)}" data-st="${esc(u.status)}" data-email="${esc(u.email || '')}"`
      + (me ? ' class="is-me"' : '') + `>`
      + `<td class="strong">${esc(u.name)}${me ? ' <span class="badge b-blue">انت</span>' : ''}`
      +   (+u.has_pass ? '' : ' <span class="badge b-amber">بلا كلمة مرور</span>') + `</td>`
      + `<td class="en" dir="ltr">${esc(u.email || '—')}</td>`
      + `<td><span class="badge ${ADM_ROLE_B[u.role] || 'b-gray'} en">${esc(u.role)}</span> `
      +   `<span class="dim" style="font-size:11.5px">${ADM_ROLE_LBL[u.role] || ''}</span></td>`
      + `<td>${badge(st[0], st[1], st[2])}</td>`
      + `<td class="dim">${esc(last)}${tries}</td>`
      + `<td class="en">${+u.sessions ? u.sessions + ' نشطة' : '—'}</td>`
      + `<td><span class="link-cell">${acts.join('')}</span></td></tr>`;
  }

  function renderAdmins() {
    const tb = $('#admins-tbl tbody'); if (!tb || !ADM) return;
    const rows = ADM.rows || [];
    tb.innerHTML = rows.map(admRow).join('')
      || `<tr><td colspan="7" class="dim" style="text-align:center;padding:18px">مفيش حساب مطابق للفلتر الحالي</td></tr>`;
    const s = ADM.stats || {};
    const v = kpiVals('admins');
    if (v[0]) v[0].textContent = num(s.admins_total || rows.length);
    if (v[1]) v[1].textContent = num(s.role_admin || 0);
    if (v[2]) v[2].textContent = num(ADM.sessions || 0);
    if (v[3]) v[3].textContent = num(s.no_pass || 0);
    const c = $('#adm-count');
    if (c) c.textContent = ADM.q || ADMROLE || ADMST
      ? `حسابات اللوحة (${rows.length}) — نتائج المطابقة من ${num(s.admins_total || 0)}`
      : `حسابات اللوحة (${num(s.admins_total || rows.length)})`;
    const kl = $$('#screen-admins .card.kpi .lbl');
    if (kl[0]) kl[0].textContent = `حساب يقدر يدخل اللوحة — ${s.role_admin || 0} ADMIN • ${s.role_planner || 0} PLANNER • ${s.role_analyst || 0} ANALYST`;
    if (kl[1]) kl[1].textContent = `أدمن — كل الصلاحيات (${num(s.admins_active || 0)} نشِط • ${num(s.admins_disabled || 0)} معطّل)`;
    const nb = $('#nav-adm-count'); if (nb) nb.textContent = num(s.admins_total || rows.length);
  }

  async function admFetch() {
    if (!live) return;
    if (ME && ME.role && ME.role !== 'ADMIN') { ADM = null; return; }   // الدور اتغير في نفس التبويب — بلا طلب مرفوض
    const d = await get('admins&q=' + encodeURIComponent(ADMQ) + '&role=' + encodeURIComponent(ADMROLE)
                      + '&status=' + encodeURIComponent(ADMST));
    if (!d) { App.toast('warn', 'حسابات اللوحة', 'القائمة بتتقرا من <span class="en">users</span> — الدور ده مش مسموح له أو القاعدة مقفولة'); return; }
    ADM = d;
    if (d.me) ME = ME || {};
    renderAdmins();
  }
  function admAsk() { clearTimeout(admTimer); admTimer = setTimeout(admFetch, ADMQ ? 320 : 0); }

  /* الدور بيتقرا من app_me — منه نعرف نظهر شاشة الحسابات ولا لأ */
  async function whoAmI() {
    if (!live) return;
    const d = await get('app_me');
    if (!d || !d.user) return;
    ME = d.user;
    App.setDashRole(ME.role, ME.name);
    if (ME.role === 'ADMIN') admFetch();
  }

  function renderUpcoming() {
    const tb = $('#upcoming-tbl tbody'); if (!tb || !D.upcoming) return;
    tb.innerHTML = D.upcoming.map(t => {
      const over = +t.demand > +t.capacity;
      return `<tr><td class="strong en">#${esc(t.code)}</td><td>${esc(t.route)}</td>`
        + `<td class="en">${hm(t.depart_time)} ص</td>`
        + `<td class="${over ? 'strong' : ''}"${over ? ' style="color:var(--ink-red)"' : ''}>${t.demand}</td>`
        + `<td class="en">${t.capacity == null ? '—' : t.capacity}</td><td class="en">${hm(t.eta)}</td>`
        + `<td>${tripBadge(t.status)}</td></tr>`;
    }).join('');
  }

  function renderTripStops() {
    const tb = $('#stops-tbl tbody'); if (!tb || !D.trip_stops || !D.trip_stops.length) return;
    tb.innerHTML = D.trip_stops.map((s, i) => {
      const delta = mins(s.live_time) - mins(s.planned_time);
      const late = delta >= 5;
      let liveCell = `<td class="en">${hm(s.live_time)}</td>`, stCell, trCls = '', nameExtra = '';
      if (s.status === 'DONE') stCell = badge('b-green', 'تم المرور ✓');
      else if (s.status === 'HERE') {
        trCls = ' class="row-here"'; nameExtra = ' ' + badge('b-teal', 'الحافلة هنا الآن');
        liveCell = `<td class="en strong">${hm(s.live_time)}</td>`; stCell = badge('b-teal', 'الصعود جاري');
      } else if (s.status === 'ML') {
        liveCell = `<td class="en"${late ? ' style="color:var(--ink-amber);font-weight:800"' : ''}>${hm(s.live_time)} <b>ETA ذكي${late ? ' +' + delta + ' د' : ''}</b></td>`;
        stCell = badge('b-blue', 'توقع ML');
      } else stCell = badge('b-gray', 'بانتظار');
      if (s.status === 'DONE' && late) liveCell = `<td class="en" style="color:var(--ink-amber);font-weight:800">${hm(s.live_time)} <b>+${delta} د</b></td>`;
      return `<tr${trCls}><td>${AR_NUM[i] || i + 1}. ${esc(s.stop_name)}${nameExtra}</td>`
        + `<td class="en">${hm(s.planned_time)}</td>${liveCell}<td>${stCell}</td></tr>`;
    }).join('');
    const here = D.trip_stops.find(s => s.status === 'HERE');
    const hd = $('#stops-tbl').closest('.card') && $('.badge', $('#stops-tbl').closest('.card'));
    if (hd && here) hd.innerHTML = `<span class="dot"></span>الحافلة الآن عند: ${esc(here.stop_name)}`;
  }

  function liveAt(stop) {
    const rows = D.trip_stops || [];
    const hit = rows.find(r => r.stop_name === stop) || rows.find(r => r.stop_name.indexOf(String(stop || '').slice(0, 6)) === 0);
    return hit ? hm(hit.live_time) : '—';
  }

  function pickBadge(p) {
    // MISSED وعليها طلب «الباص فاتني» مفتوح = في الانتظار (R15)، مش مجرد غياب
    if (p.status === 'MISSED' && /الباص فاتني|قائمة الانتظار/.test(p.note || '')) return badge('b-amber', '«الباص فاتني» — منتظر السائق');
    const m = B_BADGE[p.status] || ['b-gray', p.status];
    return badge(m[0], m[1] === null ? esc(p.status) : esc(m[1]));
  }

  function renderPickups() {
    const tb = $('#pickup-tbl tbody'); if (!tb || !D.pickups) return;
    tb.innerHTML = D.pickups.map(p => {
      let cls = '', up;
      if (p.status === 'UP') {
        up = badge('b-green', `✓ ${hm(p.actual_pickup)}`);
        if (/متأخرة/.test(p.note || '')) cls = ' class="row-late"';
      } else {
        up = pickBadge(p);
        if (p.status !== 'NOT_UP') cls = ' class="row-danger"';
      }
      return `<tr${cls}><td>${esc(p.name)}</td><td class="en strong">${esc(p.seat || '—')}</td><td>${esc(p.pickup_stop)}</td>`
        + `<td class="en">${hm(p.planned_pickup)}</td><td class="en">${liveAt(p.pickup_stop)}</td>`
        + `<td>${up}</td><td${/متأخرة|الموعد/.test(p.note || '') ? ' class="dim"' : ''}>${esc(p.note || '—')}</td></tr>`;
    }).join('');
    const head = $('#pickup-tbl').closest('.card') && $('.card-head', $('#pickup-tbl').closest('.card'));
    if (head) {
      const up = D.pickups.filter(p => p.status === 'UP').length;
      const h3 = $('h3', head), b = $('.badge', head);
      if (h3) h3.innerHTML = `موعد استلام كل طالب عند محطته — رحلة <span class="en">105#</span> • ${D.pickups.length} راكبًا`;
      if (b) b.innerHTML = `${up} / ${D.pickups.length} صعدوا`;
    }
  }

  function renderAttendance() {
    const tb = $('#att-tbl tbody'); if (!tb || !D.attendance) return;
    tb.innerHTML = D.attendance.map(a => {
      let st;
      if (a.status === 'RUNNING') st = badge('b-teal', 'تصعد الآن', 1);
      else if (a.status === 'SCHEDULED') st = badge('b-gray', 'لم تنطلق');
      else st = badge('b-green', 'انطلقت');
      return `<tr><td class="strong en">${esc(a.code)}#</td><td>${esc(a.route)}</td>`
        + `<td class="en">${a.bus ? esc(a.bus) + '#' : '—'}</td><td class="num">${a.booked}</td>`
        + `<td class="num" style="color:var(--ink-teal);font-weight:800">${a.up_cnt}</td>`
        + `<td class="num" style="color:var(--ink-amber);font-weight:800">${a.not_up}</td>`
        + `<td class="num">${a.pct}%</td><td>${st}</td></tr>`;
    }).join('');
  }

  function renderNotifications() {
    const box = $('#notif-card'); if (!box || !D.notifications) return;
    box.innerHTML = D.notifications.map(n => {
      const dot = n.is_read ? `<span class="badge b-gray" style="align-self:center">مقروء</span>`
        : `<span class="pulse-dot ${n.kind === 'danger' ? 'red' : n.kind === 'warn' ? 'amber' : ''}"></span>`;
      const code = ((n.title || '') + ' ' + (n.body || '')).match(/(\d{3,4})#/);
      const quick = (!n.is_read && n.kind !== 'info' && code)
        ? `<button class="btn btn-sm btn-ghost" onclick="App.broadcastFromNotif('${code[1]}')">${ico('um-send')} بث لركاب ${code[1]}#</button>` : '';
      const act = (!n.is_read && n.kind === 'danger' && /الباص فاتني/.test(n.title))
        ? `<div class="link-cell mt-8"><button class="btn btn-sm btn-primary" onclick="App.openModal('modal-missed')">رد وتوجيه</button>`
          + `<button class="btn btn-sm btn-ghost" onclick="API.ignore(${+n.id})">تجاهل</button>${quick}</div>`
        : (quick ? `<div class="link-cell mt-8">${quick}</div>` : '');
      return `<div class="alert-row">${dot}<div class="txt"><b>${esc(n.title)}</b><p>${esc(n.body || '')}</p>${act}</div></div>`;
    }).join('');
    const unread = D.notifications.filter(n => !n.is_read).length;
    const nb = $('#nav-notif-count'); if (nb) nb.textContent = unread;
  }

  /* ---------- الرسائل والبث ---------- */
  const CH_BADGE = { push: ['b-teal', 'Push'], sms: ['b-blue', 'SMS'], email: ['b-amber', 'Email'] };
  const MSG_ST   = { sent: ['b-green', 'اتبعتت'], queued: ['b-amber', 'في الطابور'], failed: ['b-red', 'فشلت'] };
  function renderMessages() {
    const tb = $('#msg-tbl tbody'); if (!tb || !D.messages) return;
    tb.innerHTML = D.messages.map(m => {
      const ch = CH_BADGE[m.channel] || ['b-gray', m.channel];
      const st = MSG_ST[m.status] || ['b-gray', m.status];
      const aud = m.audience === 'trip' ? `رحلة <span class="en">${esc(m.audience_ref || '')}#</span>`
        : m.audience === 'student' ? `<span class="en">${esc(m.audience_ref || '')}</span>`
        : m.audience === 'all_drivers' ? 'كل السائقين' : 'كل الطلبة';
      const reads = +m.read_count || 0;
      const readLine = reads
        ? `<small class="dim" style="display:block" title="عدد اللي علّموا الرسالة مقروءة من التطبيق">قرأ ${num(reads)} من ${num(m.recipients)}</small>`
        : `<small class="dim" style="display:block">مفيش قراءة لسه</small>`;
      const q = (m.title + ' ' + (m.body || '') + ' ' + (m.audience_ref || '')).toLowerCase();
      return `<tr data-mid="${+m.id}" data-ch="${esc(m.channel)}" data-q="${esc(q)}"><td class="strong">${esc(m.title)}</td>`
        + `<td><span class="badge ${ch[0]}">${ch[1]}</span></td><td>${aud}</td>`
        + `<td class="num">${num(m.recipients)}${readLine}</td><td><span class="badge ${st[0]}">${st[1]}</span></td>`
        + `<td class="en">${dayMonth(m.sent_at)} • ${clock(m.sent_at).slice(0, 5)}</td>`
        + `<td><span class="link-cell"><button class="tlink red">حذف</button></span></td></tr>`;
    }).join('');
    filterMsgs();
    const nb = $('#nav-msg-count'); if (nb) nb.textContent = D.messages.length;
    if (typeof App.msgAudience === 'function') App.msgAudience();   // حدّث «هتوصل لـ كام»
  }

  /* ---------- فلترة سجل الرسائل (بحث + قناة) ---------- */
  function filterMsgs() {
    const total = (D && D.messages) ? D.messages.length : 0;
    const q = (($('#msg-q') || {}).value || '').trim().toLowerCase();
    const ch = ($('#msg-ch-filter') || {}).value || '';
    let shown = 0;
    $$('#msg-tbl tbody tr').forEach(tr => {
      const ok = (!q || (tr.dataset.q || '').includes(q)) && (!ch || tr.dataset.ch === ch);
      tr.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });
    const c = $('#msg-count'), word = n => n === 1 ? 'رسالة' : n === 2 ? 'رسالتين' : n <= 10 ? 'رسائل' : 'رسالة';
    if (c) c.textContent = (q || ch) ? `${num(shown)} من ${num(total)} ${word(total)}` : `${num(total)} ${word(total)} في السجل`;
  }

  function renderAudit() {
    const box = $('#audit-card'); if (!box || !D.audit) return;
    const map = { SUCCESS: 'b-green', DENIED: 'b-red', AUTO: 'b-teal', MODIFY: 'b-amber' };
    const head = $('.card-head', box);
    box.innerHTML = (head ? head.outerHTML : '') + D.audit.map(a =>
      `<div class="feed-item"><div class="who"><b>${esc(a.action)}</b>`
      + `<span class="en">${clock(a.created_at)} • ${esc(a.actor)}${a.meta ? ' • ' + esc(a.meta) : ''}</span></div>`
      + `<span class="badge ${map[a.result] || 'b-gray'}">${esc(a.result)}</span></div>`).join('');
  }

  /* نتائج التدريب الحقيقية (ml_runs) بتاخد مكان أرقام الوثيقة أول ما توجد */
  const ML_NAME = {
    baseline: 'Linear Regression — المرجع', random_forest: 'Random Forest',
    xgboost: 'Gradient Boosting — XGBoost',
    direction_horizon_hgb: 'HistGradientBoosting — الاتجاه والأفق',
    Direction_Horizon_HGB: 'HistGradientBoosting — الاتجاه والأفق'
  };
  /* اسم النوتبوك الأصلي (الصفوف القديمة خزّنت اسم ملف الـ JSON) */
  const ML_NB = {
    baseline: 'University_Bus_Passenger_Prediction_Baseline_V2_Detailed.ipynb',
    random_forest: '01_random_forest_demand_forecasting.ipynb',
    xgboost: '02_xgboost_demand_forecasting.ipynb'
  };
  const nbOf = r => ML_NB[(r || {}).model] || (r || {}).notebook || '—';
  const f2 = v => (v == null || v === '') ? '—' : (+v).toFixed(2);
  const kpiLbl = (screen, i, txt) => { const el = $$(`#screen-${screen} .card.kpi .lbl`)[i]; if (el) el.innerHTML = txt; };

  function realRuns() { return (D.ml_runs || []).filter(r => r.mae != null); }

  function renderModels() {
    const tb = $('#models-tbl tbody'); if (!tb || !D.models) return;
    const runs = realRuns();

    if (!runs.length) {                                    // رجوع لأرقام الوثيقة
      const best = D.models.filter(m => m.mae != null).reduce((a, m) => (+m.mae < +a.mae ? m : a), D.models[0]);
      tb.innerHTML = D.models.map(m => {
        const chosen = /الإنتاج/.test(m.status || '');
        const cls = chosen ? 'b-green' : /جاهز/.test(m.status || '') ? 'b-teal' : /مرفوض/.test(m.status || '') ? 'b-red' : /أفضل/.test(m.status || '') ? 'b-blue' : 'b-gray';
        const style = chosen ? ' style="color:var(--ink-teal);font-weight:800"' : '';
        return `<tr${chosen ? ' class="row-here"' : ''}><td class="strong">${esc(m.name)}</td>`
          + `<td class="num"${style}>${m.mae == null ? '—' : (+m.mae).toFixed(1)}</td>`
          + `<td class="num"${style}>${m.rmse == null ? '—' : (+m.rmse).toFixed(1)}</td>`
          + `<td>${badge(cls, esc(m.status))}</td></tr>`;
      }).join('');
      if (best) { const k = kpiVals('analytics'); if (k[0]) k[0].innerHTML = `${(+best.mae).toFixed(1)} <small>دقيقة</small>`; }
      return;
    }

    const head = $('#models-tbl thead tr');
    if (head && head.children.length === 4) head.children[2].insertAdjacentHTML('afterend', '<th>R²</th>');
    const best = runs[0];
    tb.innerHTML = runs.map(r => {
      const chosen = r.model === best.model;
      const style = chosen ? ' style="color:var(--ink-teal);font-weight:800"' : '';
      return `<tr${chosen ? ' class="row-here"' : ''}><td class="strong"><span class="en">${esc(ML_NAME[r.model] || r.model)}</span>`
        + `<div class="dim en" style="font-size:11.5px;font-weight:600">${esc(nbOf(r))}</div></td>`
        + `<td class="num"${style}>${f2(r.mae)}</td><td class="num"${style}>${f2(r.rmse)}</td>`
        + `<td class="num">${r.r2 == null ? '—' : (+r.r2).toFixed(3)}</td>`
        + `<td>${chosen ? badge('b-green', 'الأدق فعليًا ✓') : badge('b-blue', 'مدرب ✓')}`
        + `<div class="dim" style="font-size:11.5px">مرجع ${f2(r.baseline_mae)} • داخل ±3 راكب ${r.within3_pct == null ? '—' : Math.round(+r.within3_pct) + '%'}</div></td></tr>`;
    }).join('');

    const k = kpiVals('analytics');
    if (k[0]) k[0].innerHTML = `${(+best.mae).toFixed(2)} <small>راكب</small>`;
    if (k[1]) k[1].innerHTML = `${(+best.rmse).toFixed(2)} <small>راكب</small>`;
    if (k[2] && best.r2 != null) k[2].innerHTML = `${Math.round(+best.r2 * 100)}<small>%</small>`;
    kpiLbl('analytics', 0, 'MAE — توقع عدد الركاب');
    kpiLbl('analytics', 1, 'RMSE — معاقبة الأخطاء الكبيرة');
    kpiLbl('analytics', 2, 'شرح التباين <span class="en">R²</span> للطلب');
    kpiSub('analytics', 0, `من <span class="en">${esc(nbOf(best))}</span> • ${num(best.rows_test)} رحلة اختبار`);
    kpiSub('analytics', 1, best.wape_pct == null ? 'المرجع الخطي — بلا WAPE محسوب'
      : `<span class="en">WAPE</span> ${(+best.wape_pct).toFixed(1)}% • CV <span class="en">TimeSeriesSplit</span> ${f2(best.cv_mae)}`);
    kpiSub('analytics', 2, `مدرَّب على ${num(best.rows_train)} رحلة — الوحدة ركاب مش دقايق`);
    const unit = $('#models-unit'); if (unit) unit.textContent = 'MAE بعدد الركاب';
    const src = $('#models-src'); if (src) src.innerHTML = `<span class="en">ml_runs</span> • ${runs.length} نموذج مدرَّب`;
    const rb = $('#ml-real-badge'); if (rb) rb.style.display = '';
    const note = $('#ml-import-note');
    if (note) note.innerHTML = `الأرقام دي حقيقية: اتحسبت فعليًا على <span class="en">${num(best.rows_raw)}</span> رحلة في `
      + `<span class="en">ml/synthetic_university_bus_trips_raw.csv</span> واتسجلت في <span class="en">ml_runs</span> — `
      + `الوحدة <b>راكب</b> (مش دقيقة). المرجع في نفس النوتبوك = <span class="en">booked_students</span>.`;
  }

  function renderMlReal() {
    const wrap = $('#ml-real'); if (!wrap) return;
    const runs = realRuns();
    if (!runs.length) { wrap.style.display = 'none'; return; }
    wrap.style.display = '';
    const best = runs[0];

    const routes = D.ml_best_routes || [];
    const rt = $('#ml-routes-tbl tbody');
    const rm = $('#ml-routes-model');
    if (rm) rm.textContent = esc((routes[0] && routes[0].model) || ML_NAME[best.model] || best.model);
    const refMae = routes.length ? routes.reduce((a, r) => (+r.mae < +a.mae ? r : a), routes[0]).mae : best.mae;
    if (rt) {
      rt.innerHTML = routes.length ? routes.map(r =>
        `<tr><td class="strong en">${esc(r.route)}</td><td class="num">${num(r.trips)}</td>`
        + `<td class="num" style="color:${+r.mae > +refMae * 1.5 ? 'var(--ink-red)' : 'var(--ink-teal)'};font-weight:800">${f2(r.mae)}</td>`
        + `<td class="num">${r.avg_predicted == null ? '—' : (+r.avg_predicted).toFixed(1)}</td>`
        + `<td class="num">${r.avg_actual == null ? '—' : (+r.avg_actual).toFixed(1)}</td>`
        + `<td class="num">${r.avg_capacity == null ? '—' : Math.round(+r.avg_capacity)}</td></tr>`
      ).join('')
        : `<tr class="empty-row"><td colspan="6"><div class="tbl-empty">${ico('um-box')}مفيش تفصيل للخطوط في آخر شغلة تدريب</div></td></tr>`;
    }

    const at = $('#ml-ran-at'); if (at) at.textContent = best.ran_at ? String(best.ran_at).slice(0, 16) : '—';
    const meta = $('#ml-run-meta');
    if (meta) {
      const kv = (k, v) => `<div style="display:flex;justify-content:space-between;gap:10px;font-size:12px">`
        + `<span class="dim">${k}</span><b class="en">${v}</b></div>`;
      const chips = obj => Object.entries(obj || {}).slice(0, 6)
        .map(([k, v]) => `<span class="badge b-dark en">${esc(k)}: ${typeof v === 'number' ? (+v).toFixed(v % 1 ? 3 : 0) : esc(String(v))}</span>`).join(' ');
      let params = {}, feats = {};
      try { params = JSON.parse(best.best_params || '{}'); } catch (e) { /* لا جديد */ }
      try { feats = JSON.parse(best.top_features || '{}'); } catch (e) { /* لا جديد */ }
      const per = s => { const p = String(s || '').split(' ← '); return p.length === 2 ? `${p[1]} → ${p[0]}` : (s || '—'); };
      meta.innerHTML =
        kv('صفوف خام', num(best.rows_raw)) + kv('تدريب / اختبار', `${num(best.rows_train)} / ${num(best.rows_test)}`)
        + kv('فترة التدريب', esc(per(best.train_period))) + kv('فترة الاختبار', esc(per(best.test_period)))
        + kv('MAE بعد CV', f2(best.cv_mae) + ' راكب') + kv('حجم الخطأ النسبي', best.wape_pct == null ? '—' : (+best.wape_pct).toFixed(2) + '%')
        + (Object.keys(params).length ? `<div class="dim mt-8" style="font-size:11.5px">أفضل هايبر باراميترز</div><div style="display:flex;flex-wrap:wrap;gap:5px">${chips(params)}</div>` : '')
        + (Object.keys(feats).length ? `<div class="dim mt-8" style="font-size:11.5px">أهم الـ features</div><div style="display:flex;flex-wrap:wrap;gap:5px">${chips(feats)}</div>` : '');
    }
  }

  function renderExperimentalBookingHorizon() {
    const panel = $('#ml-experimental-booking-horizon');
    const report = D && D.experimental_booking_horizon;
    if (!panel) return;
    if (!report || !Array.isArray(report.horizons)) { panel.style.display = 'none'; return; }
    panel.style.display = '';
    const body = $('#ml-experimental-horizons tbody');
    if (body) body.innerHTML = report.horizons.map(h =>
      `<tr><td class="strong en">${esc(h.name)}</td><td class="num">${f2(h.validation_rmse)}</td>`
      + `<td class="num">${f2(h.test_mae)}</td><td class="num">${f2(h.test_rmse)}</td>`
      + `<td class="num">${h.test_r2 == null ? '—' : (+h.test_r2).toFixed(3)}</td></tr>`
    ).join('');
    const overall = $('#ml-experimental-overall');
    if (overall) overall.textContent =
      `إجمالي الاختبار — MAE ${f2(report.overall.test_mae)} • RMSE ${f2(report.overall.test_rmse)} • R² ${(+report.overall.test_r2).toFixed(3)}`;
    const meta = $('#ml-experimental-meta');
    if (meta) meta.innerHTML =
      `<b class="en">${esc(report.label)}</b><br>`
      + `${num(report.dataset.trips)} رحلة • ${num(report.dataset.snapshots)} لقطة حجز • ${esc(report.dataset.routes)}<br>`
      + `اختبار زمني: <span class="en">${esc(report.dataset.test_period)}</span><br>`
      + `يتطلب <span class="en">scikit-learn ${esc(report.scikit_learn_version)}</span> لتحميل الأوزان<br>`
      + `المعيار: <span class="en">${esc(report.selection_rule)}</span>`;
  }

  async function loadProjectHgbExperiment() {
    const panel = $('#ml-project-hgb-experiment');
    if (!panel) return;
    panel.style.display = '';
    const status = $('#ml-project-hgb-status');
    try {
      const response = await fetch(
        'ml/experimental_booking_horizon/project_compatibility_report.json',
        { cache: 'no-store' }
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const report = await response.json();
      if (!report.metrics || !report.dataset || !report.method) {
        throw new Error('تقرير التجربة ناقص البيانات المطلوبة.');
      }

      const rows = [
        ['HGB — نفس ميزات نماذج المشروع', 'HGB_final_features'],
        ['XGBoost — مرجع المشروع', 'xgboost'],
        ['Random Forest — مرجع المشروع', 'random_forest'],
        ['HGB — قبل الرحلة بـ 24 ساعة', 'HGB_24h'],
        ['الحجوزات الحالية — 24 ساعة', 'Bookings_at_24h_baseline'],
        ['HGB — قبل الرحلة بـ 6 ساعات', 'HGB_6h'],
        ['الحجوزات الحالية — 6 ساعات', 'Bookings_at_6h_baseline']
      ];
      const body = $('#ml-project-hgb-table tbody');
      if (!body) throw new Error('جدول نتائج HGB غير موجود في الصفحة.');
      body.innerHTML = rows.map(([label, key]) => {
        const metric = report.metrics[key];
        if (!metric) throw new Error(`مقاييس ${key} غير موجودة في التقرير.`);
        const within3 = metric['Within_3_passengers_%'];
        const within3Text = within3 == null ? '—' : `${f2(within3)}%`;
        return `<tr><td class="strong">${esc(label)}</td>`
          + `<td class="num">${f2(metric.MAE)}</td><td class="num">${f2(metric.RMSE)}</td>`
          + `<td class="num">${metric.R2 == null ? '—' : (+metric.R2).toFixed(3)}</td>`
          + `<td class="num">${within3Text}</td></tr>`;
      }).join('');

      const dataset = report.dataset;
      const meta = $('#ml-project-hgb-meta');
      if (meta) {
        meta.innerHTML =
          `<div class="kv"><span>البيانات</span><b>اصطناعية — ${num(dataset.rows_raw)} رحلة خام</b></div>`
          + `<div class="kv"><span>تدريب / اختبار</span><b>${num(dataset.train_rows)} / ${num(dataset.test_rows)}</b></div>`
          + `<div class="kv"><span>فترة الاختبار</span><b class="en">${esc(dataset.test_period.join(' → '))}</b></div>`
          + `<div class="kv"><span>الأفق المتاح</span><b class="en">${esc(report.method.horizons_tested.join(' و '))}</b></div>`;
      }
      if (status) {
        status.textContent = `تم تحميل النتائج — تقسيم زمني موحّد مع RF وXGBoost.`;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (status) status.textContent = `تعذر تحميل نتائج تجربة HGB: ${message}`;
      console.error('Project HGB experiment report failed to load:', error);
    }
  }

  function renderDemand() {
    const el = $('#demand-bars'); if (!el) return;
    const map = { OVER_CAPACITY_RISK: ['b-red', 'OVER_CAPACITY_RISK'], AT_CAPACITY_LIMIT: ['b-amber', 'AT_CAPACITY_LIMIT'], UNDER_UTILIZED: ['b-blue', 'UNDER_UTILIZED'], OPTIMAL_MATCH: ['b-green', 'ضمن النطاق'] };
    const fromModel = (D.ml_forecast || []).length > 0;
    const rows = fromModel
      ? D.ml_forecast.map(f => ({ forecast: +f.predicted, capacity: +f.capacity, label: f.label,
                                  line: `${esc(f.route)} ${f.depart_time} — ${esc(f.model || 'النموذج')}` }))
      : (D.demand || []);
    if (!rows.length) return;
    const cap = Math.max(...rows.map(r => Math.max(+r.forecast, +r.capacity)), 55);
    el.innerHTML = rows.map(r => {
      const st = map[r.label] || ['b-gray', r.label], d = +r.forecast, c = +r.capacity;
      return `<div><div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">`
        + `<span class="badge ${st[0]} en">${st[1]}</span><span class="dim en">${d} / ${c}</span>`
        + `<b style="font-size:11.5px" class="dim en">${r.line}</b></div>`
        + `<div class="bar" style="height:10px"><i class="${d > c ? 'red' : d / c > .85 ? 'amber' : ''}" style="width:${Math.min(d / cap, 1) * 100}%"></i>`
        + `<span class="cap-mark" style="inset-inline-start:${(1 - c / cap) * 100}%"></span></div></div>`;
    }).join('');
    const foot = el.nextElementSibling;
    if (foot && fromModel) foot.innerHTML = `الشريط = <b class="en">D̂</b> من <span class="en">predict_new_trips()</span> في نوتبوك <span class="en">${esc(nbOf(D.ml_forecast[0]))}</span> • العلامة العمودية = سعة الحافلة.`;
    const ttl = $('#demand-title'), bg = $('#demand-badge');
    if (ttl) ttl.textContent = fromModel ? 'الطلب المتوقع مقابل سعة الحافلة — توقعات النموذج' : 'الطلب المتوقع مقابل سعة الحافلة — غدًا';
    if (bg && fromModel) { const over = rows.filter(r => +r.forecast > +r.capacity).length; bg.innerHTML = `${rows.length} رحلة • ${over ? `<b class="en">${over}</b> فوق السعة` : 'من غير عجز'}`; }
  }

  function renderWeekly() {
    if (!D.weekly) return;
    const max = Math.max(...D.weekly.map(w => +w.bookings));
    const peak = D.weekly.findIndex(w => +w.bookings === max);
    const el = $('#bookings-chart');
    if (el) el.innerHTML = D.weekly.map((w, i) =>
      `<div class="b"><span class="v num">${w.bookings}</span>`
      + `<div class="col${i === peak ? ' peak' : ''}" style="height:${Math.round(w.bookings / max * 100)}%"></div>`
      + `<span class="l">${esc(w.day_name)}</span></div>`).join('');
    const tot = D.weekly.reduce((s, w) => s + (+w.bookings), 0);
    const line = el && el.nextElementSibling;
    if (line && /إجمالي/.test(line.textContent))
      line.innerHTML = `<span>إجمالي الأسبوع: <b class="num">${num(tot)}</b> حجز</span>`
        + `<span>الذروة: ${esc(D.weekly[peak].day_name)} <b class="num">${D.weekly[peak].bookings}</b></span>`;
  }

  function renderAssignment() {
    const tb = $('#assign-tbl tbody'); if (!tb || !D.assignment) return;
    const clsOf = r => /UPGRADE/.test(r.recommendation) ? 'b-amber' : /DOWNGRADE/.test(r.recommendation) ? 'b-blue' : 'b-green';
    tb.innerHTML = D.assignment.map(a => {
      const over = +a.demand > +a.capacity;
      return `<tr><td class="strong en">#${esc(a.code)}</td><td>${esc(a.route)}</td>`
        + `<td class="en">${hm(a.depart_time)} ص</td>`
        + `<td class="num strong"${over ? ' style="color:var(--ink-red)"' : ''}>${a.demand}</td>`
        + `<td class="en">${a.bus ? esc(a.bus) + '#' : '—'}</td><td class="num">${a.capacity == null ? '—' : a.capacity}</td>`
        + `<td>${badge(clsOf(a.recommendation), `<span class="en">${esc(a.recommendation)}</span>`)}</td></tr>`;
    }).join('');
  }

  const RUN_RESULT = {
    OPTIMAL:           ['var(--ink-green)', '● OPTIMAL', 'لا مخالفات للقيود'],
    FEASIBLE_SHORTAGE: ['var(--ink-amber)', '● FEASIBLE', 'مفيش حافلة كافية لكل الرحلات'],
    CANDIDATE_READY:   ['var(--ink-blue)', '● EVALUATED', 'شغلة تقييم مرشح — مش تعيين أسطول'],
  };
  const money = v => (+v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* شريط حالة المحسّن + كروت شاشة OR-Tools — من optimization_runs نفسه */
  function renderRun() {
    const st = $('#run-status'); if (!st) return;
    const r = (D.runs || [])[0];
    const items = D.run_items || [];
    const btn = $('#plan-approve'), eng = $('#run-engine'), stats = $('#run-stats');
    if (!r) {
      st.textContent = '● NO RUN'; st.style.color = 'var(--text-3)';
      if ($('#run-status-note')) $('#run-status-note').textContent = 'مفيش شغلة محفوظة بعد';
      if ($('#run-cost')) $('#run-cost').textContent = '— ج';
      if ($('#run-unserved')) $('#run-unserved').textContent = '—';
      if (stats) stats.textContent = 'لسه مفيش شغلة محفوظة — دوس «تشغيل المحسّن الآن» علشان الخطة تتحسب من trips/buses وتتسجل في optimization_runs';
      if (btn) { btn.innerHTML = ico('um-check') + ' اعتماد الخطة وإرسالها للسائقين'; btn.disabled = false; btn.classList.remove('btn-ghost'); btn.classList.add('btn-navy'); }
      return;
    }
    const res = RUN_RESULT[r.result] || ['var(--text-3)', '● ' + r.result, ''];
    st.textContent = res[1]; st.style.color = res[0];
    if ($('#run-status-note')) $('#run-status-note').textContent = (r.note || res[2] || '').slice(0, 150);
    if (eng) eng.textContent = r.engine;
    if (r.result === 'CANDIDATE_READY') {
      if ($('#run-cost')) $('#run-cost').textContent = '— ج';
      if ($('#run-cost-note')) $('#run-cost-note').textContent = 'شغلة تقييم نموذج — مفيش إعادة تعيين أسطول';
      if ($('#run-unserved')) $('#run-unserved').textContent = '—';
    } else {
      const diff = +r.cost_before > 0 ? ((+r.cost_before - +r.cost_after) / +r.cost_before * 100) : 0;
      if ($('#run-cost')) $('#run-cost').textContent = money(r.cost_after) + ' ج';
      if ($('#run-cost-note')) $('#run-cost-note').innerHTML = `من <span class="en num">${money(r.cost_before)}</span> ج — `
        + `<b class="num" style="color:${diff >= 0 ? 'var(--ink-green)' : 'var(--ink-red)'}">${diff >= 0 ? '−' : '+'}${Math.abs(Math.round(diff))}%</b>`;
      const short = items.reduce((s, i) => s + (+i.shortage || 0), 0);
      const un = $('#run-unserved');
      if (un) { un.textContent = short; un.style.color = short ? 'var(--ink-red)' : 'var(--ink-green)'; }
    }
    if ($('#run-model')) $('#run-model').textContent = 'الموديل: ' + (r.model || '—');
    if ($('#run-date')) $('#run-date').textContent = dayMonth(r.run_at) + ' • ' + clock(r.run_at).slice(0, 5);
    if (stats) {
      const gap = (+r.gap_pct || 0).toFixed(1);
      stats.innerHTML = r.result === 'CANDIDATE_READY'
        ? `تقييم <b class="en">${esc(r.model)}</b> • ${esc(r.note || '')}`
        : `رحلة <b class="num">${r.trips}</b> • حافلة <b class="num">${r.buses_used}</b> • تعيينات متغيّرة <b class="num">${r.changes}</b> • عجز سعة <b class="num">${items.reduce((s, i) => s + (+i.shortage || 0), 0)}</b> راكب • <b class="en">Gap = ${gap}%</b> • آخر شغلة <b class="en">${clock(r.run_at).slice(0, 5)}</b>`;
    }
    if (btn) {
      const plan = (D.runs || []).find(x => x.result !== 'CANDIDATE_READY') || r;   // الاعتماد على آخر خطة فعلية، مش شغلة تقييم
      const done = !!plan.approved_at;
      btn.innerHTML = done ? `${ico('um-check')} معتمدة #${plan.id} — ${dayMonth(plan.approved_at)} ${clock(plan.approved_at).slice(0, 5)}` : ico('um-check') + ' اعتماد الخطة وإرسالها للسائقين';
      btn.disabled = done;
      btn.classList.toggle('btn-ghost', done); btn.classList.toggle('btn-navy', !done);
      btn.title = done ? 'اعتمدها ' + (plan.approved_by || '—') : 'بتسجّل الاعتماد في optimization_runs وبتبعت push لكل سائق نشط';
    }
  }

  /* أيام التشغيل (R14) — الحالة من جدول operating_days */
  function renderOperatingDays() {
    const strip = $('#days-strip'); if (!strip || !D.operating_days) return;
    $$('button', strip).forEach(b => {
      const d = D.operating_days.find(x => +x.day_ord === +b.dataset.day);
      if (d) b.classList.toggle('active', +d.operating === 1);
    });
    const on = D.operating_days.filter(d => +d.operating === 1).length;
    const off = D.operating_days.filter(d => +d.operating !== 1).map(d => d.day_name);
    const el = $('.day-count');
    if (el) el.textContent = `${on} أيام مفعّلة${off.length ? ' — ' + off.join('، ') + ' لا رحلات' : ''} (R14)`;
  }

  /* فحص صحة حي — زمن الاستجابة مقاس من السيرفر نفسه */
  async function checkHealth() {
    const row = $('#health-live'); if (!row) return null;
    const dot = $('.pulse-dot', row), badge = $('#health-badge'), txt = $('#health-txt');
    try {
      const res = await fetch(EP + 'ping', { cache: 'no-store' });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || 'HTTP ' + res.status);
      const d = j.data;
      if (dot) dot.className = 'pulse-dot';
      if (badge) { badge.className = 'badge b-green'; badge.textContent = 'يعمل ✓'; }
      if (txt) txt.innerHTML = `زمن استجابة <b class="num">${d.latency_ms}ms</b> مقاس الآن • <span class="en">${esc(d.db)}</span> • ${d.tables} جدول • <span class="en">PHP ${esc(d.php)}</span>`;
      return d;
    } catch (e) {
      if (dot) dot.className = 'pulse-dot gray';
      if (badge) {
        badge.className = 'badge ' + (IS_GITHUB_PAGES ? 'b-gray' : 'b-red');
        badge.textContent = IS_GITHUB_PAGES ? 'واجهة ثابتة' : 'مقفول';
      }
      if (txt) txt.textContent = API_OFFLINE_MESSAGE;
      return null;
    }
  }

  function renderPublished() {
    const b = $('#pub-banner'); if (!b || !D.kpis) return;
    const unp = +D.kpis.unpublished;
    b.className = 'badge ' + (unp ? 'b-amber' : 'b-teal');
    b.innerHTML = unp ? `<span class="dot"></span>${unp} رحلة لسه منشورةش — النشر إلزامي قبل 06:00`
      : `✓ تم نشر مواعيد اليوم <span class="en">06:00</span> • ${D.kpis.trips_today} رحلة`;
  }

  /* بوابة النشر (R11): بتقفل على قد المواعيد الناقصة فعليًا في trip_stops */
  const arStops = (n, one, two, few) => n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} محطة`;
  function renderPublish() {
    const btn = $('#pub-btn'); if (!btn) return;
    const rows = D.stop_status || [];
    const bad  = rows.filter(r => +r.missing > 0);
    btn.classList.toggle('disabled', bad.length > 0);
    const riders = +D.kpis.riders_today || +D.kpis.day_booked || 0;
    btn.textContent = bad.length ? 'نشر (معطل)' : `نشر وإشعار ${num(riders)} راكب`;
    const list = $('#pub-list'); if (!list) return;
    if (!rows.length) {
      list.innerHTML = `<div class="feed-item" style="border:none;padding:8px 0"><span style="color:var(--ink-amber)">•</span><div class="who"><b>مفيش رحلات عليها محطات مسجّلة</b><span>ضيف محطة من «إضافة محطة» الأول</span></div></div>`;
      return;
    }
    list.innerHTML = rows.map(r => {
      const miss = +r.missing, code = esc(r.code), dep = hm(r.depart_time);
      if (!miss) return `<div class="feed-item" style="border:none;padding:8px 0"><span style="color:var(--ink-green)">${ico('um-check')}</span><div class="who"><b>${code}# — ${dep} • ${arStops(+r.stops, 'محطة واحدة', 'محطتين', 'محطات كاملة')}</b></div></div>`;
      return `<div class="feed-item" style="border:none;padding:8px 0"><span style="color:var(--ink-red)">${ico('um-x')}</span><div class="who"><b style="color:var(--ink-red)">الرحلة ${code}# — ${dep}: ناقصة مواعيدها ${arStops(miss, 'محطة واحدة', 'محطتين', 'محطات')}</b><span>منعتعل لحد الإكمال (R11) — <button type="button" class="link-btn" onclick="App.fix318(event)">إكمال المواعيد ←</button></span></div></div>`;
    }).join('');
  }

  const RENDERERS = [renderKpis, renderFleet, renderRoutes, renderStopsLine, renderDrivers, renderStudents,
    renderUpcoming, renderTripStops, renderPickups, renderAttendance, renderNotifications, renderMessages, renderAudit,
    renderModels, renderMlReal, renderExperimentalBookingHorizon, renderDemand, renderWeekly, renderAssignment, renderPublished, renderPublish, renderRun, renderOperatingDays];

  function emptyStates() {
    TBODIES.forEach(sel => {
      const t = $(sel); if (!t || !t.tBodies[0]) return;
      const tb = t.tBodies[0];
      const none = !$$('tr:not(.empty-row)', tb).length;
      const has = $('.empty-row', tb);
      if (none && !has) {
        const cols = $$('th', t).length || 4;
        tb.insertAdjacentHTML('beforeend', `<tr class="empty-row"><td colspan="${cols}"><div class="tbl-empty">${ico('um-box')}مفيش سجلات في القاعدة للعرض ده — ضيف من الزرار فوق</div></td></tr>`);
      } else if (!none && has) has.remove();
    });
  }

  function render() { RENDERERS.forEach(fn => { try { fn(); } catch (e) { console.warn('hydrate', fn.name, e); } }); try { emptyStates(); } catch (e) { console.warn('empty', e); } }

  /* ---------- شارة الاتصال ---------- */
  function markDb(ok, msg) {
    let b = $('#db-badge');
    if (!b) {
      b = document.createElement('span'); b.id = 'db-badge';
      $('#sys-badge').insertAdjacentElement('afterend', b);
    }
    b.className = 'badge ' + (ok ? 'b-teal' : 'b-gray');
    b.title = msg || '';
    b.innerHTML = (ok ? '<span class="dot"></span>متصل بـ MySQL' : 'وضع العرض الثابت');
  }

  /* ---------- تلميع: عدّاد الكروت + وميض الصف المضاف ---------- */
  const TBODIES = ['#fleet-tbl', '#drivers-tbl', '#stu-tbl', '#routes-tbl', '#att-tbl', '#pickup-tbl', '#assign-tbl', '#models-tbl', '#ml-routes-tbl', '#upcoming-tbl', '#stops-tbl'];
  function tbodyCounts() {
    const o = {};
    TBODIES.forEach(s => { const t = $(s); if (t && t.tBodies[0]) o[s] = t.tBodies[0].rows.length; });
    return o;
  }
  function flashGrown(before) {
    Object.keys(before).forEach(sel => {
      const t = $(sel); if (!t || !t.tBodies[0]) return;
      const rows = $$('tr', t.tBodies[0]);
      for (let i = before[sel]; i < rows.length; i++) rows[i].classList.add('flash');
    });
  }
  function countUp() {
    if (document.hidden) return;                 // التبويب مخفي: الطلب مش بيتحدث — سيّب الرقم في حاله
    $$('.card.kpi .val').forEach(el => {
      if (el.firstElementChild) return;           // اللي جوه <small> بيتكتب مباشرة
      const raw = (el.textContent || '').trim();
      const m = raw.match(/^([\d][\d,.]*)(.*)$/s); if (!m) return;
      const target = parseFloat(m[1].replace(/,/g, '')); if (!isFinite(target)) return;
      const suffix = m[2] || '', dec = (m[1].split('.')[1] || '').length, dur = 520, t0 = performance.now();
      el.classList.add('counted');
      const step = now => {
        const p = Math.min(1, (now - t0) / dur), v = target * (1 - Math.pow(1 - p, 3));
        el.textContent = (dec ? v.toFixed(dec) : Math.round(v).toLocaleString('en-US')) + suffix;
        if (p < 1) requestAnimationFrame(step); else el.textContent = raw;
      };
      requestAnimationFrame(step);
    });
  }

  /* ---------- جدول المواد ---------- */
  function renderCourseSchedules(rows) {
    const header = $('#course-calendar-header');
    const daysContainer = $('#course-calendar-days');
    const status = $('#course-schedule-status');
    const note = $('#course-schedule-note');
    const count = $('#course-schedule-count');
    const calendar = $('#course-calendar');
    if (!header || !daysContainer || !status || !note || !count || !calendar) return;

    const weekDays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const parseMinutes = value => {
      const match = String(value || '').match(/^(\d{1,2}):(\d{2})/);
      return match ? (+match[1] * 60) + +match[2] : null;
    };
    const entries = rows.map(row => ({
      ...row,
      startMinute: parseMinutes(row.start_time),
      endMinute: parseMinutes(row.end_time)
    })).filter(row => weekDays.includes(row.day_of_week) && row.startMinute !== null && row.endMinute !== null);
    const earliest = entries.length ? Math.min(...entries.map(row => row.startMinute)) : 7 * 60;
    const latest = entries.length ? Math.max(...entries.map(row => row.endMinute)) : 19 * 60;
    const startMinute = Math.min(7 * 60, Math.floor(earliest / 60) * 60);
    const endMinute = Math.max(19 * 60, Math.ceil(latest / 60) * 60);
    const slotCount = Math.max(2, Math.ceil((endMinute - startMinute) / 30));
    calendar.style.setProperty('--course-slot-count', slotCount);
    count.textContent = num(entries.length) + ' محاضرة';

    header.innerHTML = `<div class="course-calendar-corner">اليوم / الوقت</div>
      <div class="course-time-track">${Array.from({ length: Math.ceil(slotCount / 2) }, (_, index) => {
        const hour = Math.floor(startMinute / 60) + index;
        const column = (index * 2) + 1;
        const span = Math.min(2, slotCount - index * 2);
        return `<span class="course-time-label" style="grid-column:${column}/span ${span}">${String(hour).padStart(2, '0')}:00</span>`;
      }).join('')}</div>`;

    const colors = ['green', 'amber', 'blue', 'teal'];
    daysContainer.innerHTML = weekDays.map((day, dayIndex) => {
      const dayEntries = entries.filter(row => row.day_of_week === day)
        .sort((a, b) => a.startMinute - b.startMinute);
      const cards = dayEntries.map((row, index) => {
        const startSlot = Math.max(0, Math.floor((row.startMinute - startMinute) / 30));
        const endSlot = Math.min(slotCount, Math.max(startSlot + 1, Math.ceil((row.endMinute - startMinute) / 30)));
        const color = colors[(dayIndex + index) % colors.length];
        const rowId = Number(row.id);
        const deleteButton = Number.isSafeInteger(rowId) && rowId > 0
          ? `<button class="course-event-delete" type="button" title="حذف المحاضرة" aria-label="حذف محاضرة ${esc(row.course_name)}" onclick="API.deleteCourseSchedule(${rowId}, this)"><svg class="ic" aria-hidden="true"><use href="#um-trash"/></svg></button>`
          : '';
        return `<article class="course-event course-event-${color}" style="grid-column:${startSlot + 1}/${endSlot + 1}">
          ${deleteButton}
          <strong class="course-event-name">${esc(row.course_name)}</strong>
          <span class="course-event-code">${esc(row.course_code)}</span>
          <span class="course-event-time en">${esc(hm(row.start_time))} – ${esc(hm(row.end_time))}</span>
          <span class="course-event-location">${esc(row.location || 'المكان غير محدد')}</span>
          <span class="course-event-room">${esc(row.classroom)}</span>
          <span class="course-event-instructor">${esc(row.instructor)}</span>
        </article>`;
      }).join('');
      return `<div class="course-day-row">
        <div class="course-day-label">${day}</div>
        <div class="course-day-track">${cards || '<span class="course-day-empty">لا توجد محاضرات</span>'}</div>
      </div>`;
    }).join('');

    if (!entries.length) {
      status.textContent = 'لم يتم العثور على محاضرات لهذا الأسبوع.';
      note.textContent = 'لا توجد مواد مسجلة لهذه الاختيارات؛ يمكن استيراد جدول الجامعة في قاعدة البيانات.';
      return;
    }
    const demoRows = rows.filter(row => Number(row.is_demo) === 1).length;
    note.textContent = demoRows === entries.length
      ? 'هذه بيانات تجريبية للتوضيح وليست جدولًا رسميًا. استبدلها ببيانات الجامعة المعتمدة.'
      : demoRows
        ? 'الجدول يحتوي على بيانات تجريبية وأخرى فعلية؛ راجع شارة كل سجل في قاعدة البيانات.'
        : 'تم تحميل الجدول من قاعدة البيانات.';
    status.textContent = 'تم تحميل ' + num(entries.length) + ' محاضرة خلال الأسبوع.';
  }

  async function loadCourseSchedule() {
    const daysContainer = $('#course-calendar-days');
    const status = $('#course-schedule-status');
    const note = $('#course-schedule-note');
    const count = $('#course-schedule-count');
    if (!daysContainer || !status || !note || !count) return;
    const requestId = ++courseScheduleRequest;

    if (!live) {
      status.textContent = 'اتصال قاعدة البيانات غير متاح؛ سجّل الدخول ثم أعد المحاولة.';
      note.textContent = 'تأكد من تشغيل Apache وMySQL واستيراد ملف SQL المرفق.';
      count.textContent = '—';
      daysContainer.innerHTML = '<div class="course-calendar-empty">لا يمكن تحميل الجدول دون اتصال بقاعدة البيانات.</div>';
      return;
    }

    const params = new URLSearchParams({
      faculty: $('#course-faculty').value,
      level: $('#course-level').value,
      semester: $('#course-semester').value,
      academic_year: $('#course-year').value
    });
    status.textContent = 'جارٍ تحميل الجدول…';
    daysContainer.innerHTML = '<div class="course-calendar-empty">جارٍ جلب الجدول الأسبوعي من قاعدة البيانات…</div>';

    try {
      const res = await fetch(EP + 'course_schedule&' + params.toString(), { cache: 'no-store', headers: authH() });
      const j = await res.json();
      if (requestId !== courseScheduleRequest) return;
      if (!res.ok || !j.ok) throw new Error(j.error || 'HTTP ' + res.status);
      if (!Array.isArray(j.data)) throw new Error('استجابة جدول المواد غير صالحة');
      renderCourseSchedules(j.data);
    } catch (e) {
      if (requestId !== courseScheduleRequest) return;
      console.error('Course schedule request failed:', e);
      status.textContent = 'تعذر تحميل الجدول.';
      note.textContent = 'تحقق من اتصال قاعدة البيانات واستيراد ملف SQL المرفق في قاعدة unimove.';
      count.textContent = '—';
      daysContainer.innerHTML = '<div class="course-calendar-empty">تعذر تحميل الجدول. راجع اتصال قاعدة البيانات وإعدادها.</div>';
    }
  }

  function bindCourseSchedule() {
    const filters = $('#course-filters');
    const sessions = $('#course-entry-sessions');
    const addSession = $('#course-entry-add-session');
    if (sessions && $('#course-entry-session-template')) {
      if (!sessions.children.length) addCourseSessionRow();
      sessions.addEventListener('click', event => {
        const remove = event.target.closest('.course-session-remove');
        if (!remove || remove.disabled) return;
        const row = remove.closest('.course-session-row');
        if (row) row.remove();
        updateCourseSessionRows();
      });
    }
    if (addSession) addSession.addEventListener('click', addCourseSessionRow);

    const entryFilters = [
      ['course-faculty', 'course-entry-faculty'],
      ['course-level', 'course-entry-level'],
      ['course-semester', 'course-entry-semester'],
      ['course-year', 'course-entry-year']
    ];
    const updateEntryScope = () => {
      const scope = $('#course-entry-scope');
      if (!scope) return;
      const values = entryFilters.map(([, entryId]) => {
        const select = $('#' + entryId);
        return select && select.selectedOptions[0] ? select.selectedOptions[0].textContent : '';
      });
      scope.innerHTML = values.slice(0, 3).map(esc).join(' • ') + ' • <bdi dir="ltr">' + esc(values[3]) + '</bdi>';
    };
    entryFilters.forEach(([filterId, entryId]) => {
      const filter = $('#' + filterId);
      const entry = $('#' + entryId);
      if (!filter || !entry) return;
      entry.innerHTML = filter.innerHTML;
      entry.value = filter.value;
      entry.addEventListener('change', updateEntryScope);
    });
    updateEntryScope();

    if (filters) {
      filters.addEventListener('change', () => {
        loadCourseSchedule();
      });
    }

    const form = $('#course-entry-form');
    if (form) form.addEventListener('submit', event => {
      event.preventDefault();
      addCourseSchedule();
    });

    const refresh = $('#course-refresh');
    if (refresh) refresh.addEventListener('click', loadCourseSchedule);
  }

  function syncCourseEntryFilters() {
    [
      ['course-faculty', 'course-entry-faculty'],
      ['course-level', 'course-entry-level'],
      ['course-semester', 'course-entry-semester'],
      ['course-year', 'course-entry-year']
    ].forEach(([filterId, entryId]) => {
      const filter = $('#' + filterId);
      const entry = $('#' + entryId);
      if (filter && entry) {
        entry.value = filter.value;
        entry.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }

  function updateCourseSessionRows() {
    const rows = $$('#course-entry-sessions .course-session-row');
    rows.forEach((row, index) => {
      row.querySelector('.course-session-title').textContent = 'الموعد ' + (index + 1);
      row.querySelector('.course-session-remove').disabled = rows.length === 1;
    });
  }

  function addCourseSessionRow() {
    const list = $('#course-entry-sessions');
    const template = $('#course-entry-session-template');
    if (!list || !template) return;
    list.appendChild(template.content.firstElementChild.cloneNode(true));
    updateCourseSessionRows();
  }

  function resetCourseSessionRows() {
    const list = $('#course-entry-sessions');
    if (!list) return;
    list.innerHTML = '';
    addCourseSessionRow();
  }

  function openCourseEntry() {
    syncCourseEntryFilters();
    const firstInput = $('#course-entry-name');
    App.go('course-add');
    if (firstInput) firstInput.focus();
  }

  function cancelCourseEntry() {
    const form = $('#course-entry-form');
    if (form) form.reset();
    resetCourseSessionRows();
    syncCourseEntryFilters();
    App.go('courses');
  }

  async function addCourseSchedule() {
    const form = $('#course-entry-form');
    const sessionRows = $$('#course-entry-sessions .course-session-row');
    if (!sessionRows.length) {
      App.toast('warn', 'لا توجد مواعيد', 'أضف موعدًا واحدًا على الأقل للمادة.');
      return;
    }
    if (!form || !form.checkValidity()) {
      if (form) form.reportValidity();
      return;
    }
    if (!live) {
      App.toast('warn', 'قاعدة البيانات مش متصلة', 'شغّل Apache وMySQL وسجّل الدخول قبل إضافة المحاضرة.');
      return;
    }

    const value = id => $('#' + id).value.trim();
    const saved = await post('add_course_schedule', {
      faculty: value('course-entry-faculty'),
      level: value('course-entry-level'),
      semester: value('course-entry-semester'),
      academic_year: value('course-entry-year'),
      course_code: value('course-entry-code'),
      course_name: value('course-entry-name'),
      instructor: value('course-entry-instructor'),
      sessions: sessionRows.map(row => ({
        day: row.querySelector('.course-session-day').value,
        start_time: row.querySelector('.course-session-start').value,
        end_time: row.querySelector('.course-session-end').value,
        classroom: row.querySelector('.course-session-room').value.trim(),
        location: row.querySelector('.course-session-location').value.trim()
      }))
    }, null, false);

    if (saved) {
      form.reset();
      resetCourseSessionRows();
      syncCourseEntryFilters();
      App.go('courses');
    }
  }

  function deleteCourseSchedule(id, source) {
    const scheduleId = Number(id);
    if (!Number.isSafeInteger(scheduleId) || scheduleId < 1) {
      App.toast('error', 'تعذر حذف المحاضرة', 'معرّف المحاضرة غير صالح.');
      return;
    }
    pendingCourseScheduleDelete = scheduleId;
    const name = source && source.closest('.course-event')
      ? source.closest('.course-event').querySelector('.course-event-name')
      : null;
    const nameElement = $('#course-delete-name');
    if (nameElement) nameElement.textContent = name ? name.textContent.trim() : 'هذه المحاضرة';
    App.openModal('modal-course-delete');
  }

  async function confirmDeleteCourseSchedule() {
    const scheduleId = pendingCourseScheduleDelete;
    pendingCourseScheduleDelete = null;
    App.closeModal('modal-course-delete');
    if (!scheduleId) return;
    if (!live) {
      App.toast('warn', 'قاعدة البيانات مش متصلة', 'شغّل Apache وMySQL وسجّل الدخول قبل حذف المحاضرة.');
      return;
    }
    return post('delete_course_schedule', { id: scheduleId }, null, false);
  }

  /* ---------- القراءة ---------- */
  async function load() {
    try {
      const res = await fetch(EP + 'bootstrap', { cache: 'no-store', headers: authH() });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || 'HTTP خطأ');
      const first = !D;
      D = j.data; live = true;
      render(); markDb(true, 'قاعدة البيانات: unimove — MySQL/MariaDB');
      if (STU) stuFetch();                    // في فلتر نشط — القائمة تتحدث من نفس الصفحة مش من bootstrap
      if (ADM) admFetch();                    // حسابات اللوحة بتتقرا من endpoint منفصل (RBAC)
      checkHealth();
      await loadCourseSchedule();
      if (first) setTimeout(countUp, 60);
    } catch (e) {
      live = false; markDb(false, IS_GITHUB_PAGES ? API_OFFLINE_MESSAGE : e.message);
      if (/توكن|401/.test(e.message)) { setToken(''); App.sessionExpired(); }   // الجلسة انتهت → صفحة الدخول (بآخر شاشة محفوظة)
      console.warn('UniMove API offline:', e.message);
      loadCourseSchedule();
    }
  }

  /* ---------- الكتابة ---------- */
  let denied = false;                          // السيرفر ردّ برفض (مش انقطاع اتصال)
  async function post(action, payload, box, quiet) {
    const isAuth = action === 'login';          // الدخول مش عملية حفظ — رسالته بتاعة app.js
    const isDel  = action === 'delete' || action === 'delete_admin' || action === 'delete_course_schedule';   // الحذف رسالة مختلفة
    denied = false;
    const before = (live && pendingBefore) ? pendingBefore : tbodyCounts();
    pendingBefore = null;
    try {
      const res = await fetch(EP + encodeURIComponent(action), {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authH() }, body: JSON.stringify(payload || {})
      });
      const j = await res.json();
      if (!j.ok) {
        denied = true;
        stash = [];                                                                  // رسالة النجاح مرفوضة
        if (j.errors && box && hasV()) Vals.paintErrors(box, j.errors);               // الغلط على الحقول المعلّمة
        if (live && !isAuth) await load();                                             // اشطب أي صف وهمي أضفناه
        const firstErr = j.errors && !box ? Object.keys(j.errors).map(k => j.errors[k])[0] : '';
        App.toast('error', isAuth ? 'الدخول مرفوض' : (isDel ? 'لم يُحذف من قاعدة البيانات' : 'لم يُحفظ في قاعدة البيانات'),
                  (j.error || 'خطأ ' + res.status) + (firstErr ? ' — ' + firstErr : ''));
        return null;
      }
      if (box && hasV()) Vals.clear(box);
      if (live && !isAuth) { await load(); flashGrown(before); }
      if (isAuth) return j.data;
      const zone = $('#toast-zone');
      if (quiet) { stash = []; return j.data; }
      if (stash.length && zone) { stash.forEach(n => zone.appendChild(n)); stash = []; }
      else if (isDel) App.toast('success', 'تم حذف المحاضرة ✓', 'اتحذفت من الجدول وسُجلت العملية في Audit Log.');
      else App.toast('success', 'اتحفظ في قاعدة البيانات ✓', `INSERT/UPDATE على <span class="en">unimove</span> • الحدث في Audit Log`);
      return j.data;
    } catch (e) {
      App.toast(
        'warn',
        IS_GITHUB_PAGES ? 'GitHub Pages لا تتصل بقاعدة البيانات' : 'قاعدة البيانات مش متصلة',
        IS_GITHUB_PAGES ? API_OFFLINE_MESSAGE : 'التغيير على الشاشة بس — شغّل Apache + MySQL واحمّل الصفحة'
      );
      return null;
    }
  }

  /* ---------- قراءة حقول النماذج (نفس ترتيب App.saveForm) ---------- */
  function fields(box) {
    const m = $('#' + box); if (!m) return { v: () => '', inp: () => null, sel: () => null };
    const ins = $$('input', m), sels = $$('select', m);
    return {
      inp: k => ins[k], sel: k => sels[k],
      v: el => (el && el.value ? el.value.trim() : ''),
      text: el => (el ? el.textContent.trim() : '')
    };
  }
  const cleanDigits = s => String(s || '').replace(/[^0-9]/g, '');
  const leadNum = s => { const m = String(s || '').match(/\d+/); return m ? m[0] : ''; };   // «44 مقعدًا — شبكة 6×8» → 44

  function syncWrite(box) {
    if (!box) return;
    const f = fields(box);
    switch (box) {
      case 'modal-bus': return post('add_bus', {
        code: f.v(f.inp(0)), plate: f.v(f.inp(1)),
        capacity: leadNum(f.v(f.sel(0))), cost_per_km: 8, driver: f.v(f.sel(1))
      }, box);
      case 'modal-route': return post('add_route', {
        code: f.v(f.inp(0)), start_time: f.v(f.inp(1)), price: cleanDigits(f.v(f.inp(2)))
      }, box);
      case 'modal-stop': return post('add_stop', { name: f.v(f.inp(0)), route: '105' }, box);
      case 'modal-driver': case 'inline-driver': return post('add_driver', {
        name: f.v(f.inp(0)), phone: f.v(f.inp(1)),
        license_no: f.v(f.inp(2)), license_expiry: f.v(f.inp(3)), bus: f.v(f.sel(0))
      }, box);
      case 'modal-student': case 'inline-student': return post('add_student', {
        name: f.v(f.inp(0)), email: f.v(f.inp(1)), phone: f.v(f.inp(2)),
        faculty: f.v(f.sel(0)), account_type: f.v(f.sel(2)) || f.v(f.sel(1))
      }, box);
      /* حسابات اللوحة: نفس صفحة النموذج بتضيف وبتعدّل — admEditId هو اللي بيفرق بينهم */
      case 'modal-admin': case 'inline-admin': {
        const p = { name: f.v(f.inp(0)), email: f.v(f.inp(1)), phone: f.v(f.inp(2)),
                    password: f.v(f.inp(3)), role: f.v(f.sel(0)), status: f.v(f.sel(1)) };
        const id = admEditId; admEditId = 0;
        const act = id ? 'edit_admin' : 'add_admin';
        if (id) p.id = id;
        return post(act, p, box, true).then(r => {
          if (App.admClose) App.admClose(); else App.admFormReset();
          if (r && ADM) admFetch();
          if (r) App.toast('success', id ? 'الحساب اتعدّل في القاعدة ✓' : 'الحساب اتسجّل في القاعدة ✓',
            id ? `UPDATE users لـ <span class="en">${esc(r.email)}</span> • الدور <b>${esc(r.role)}</b> • الحالة <b>${esc(r.status)}</b>${r.revoked ? ` • فصل ${r.revoked} جلسة من api_tokens` : ''}`
               : `INSERT users #${r.id} — <span class="en">${esc(r.email)}</span> • الدور <b>${esc(r.role)}</b> • ${r.has_pass ? 'كلمة مرور bcrypt' : 'بلا كلمة مرور — دعوة'} • الحدث في Audit Log`);
          return r;
        });
      }
      case 'modal-disable': {
        const h = $('#modal-disable h4'), t = h ? h.textContent : '';
        const name = h?.dataset?.name || (t.split(':')[1] || '').replace(/[⛔]/g, '').split('(')[0].trim();
        const entity = h?.dataset?.entity || (/حافلة|باص/.test(t) ? 'bus' : 'driver');
        return post('set_status', { entity, name, status: 'disabled', reason: 'رخصة منتهية' }, box);
      }
      case 'modal-publish': return post('publish', {}, box);
      case 'modal-missed': {
        const h = $('#modal-missed h4'), t = h ? h.textContent : '';
        const name = ((t.match(/طلب من\s+(.+?)\s+—/) || [])[1] || 'زياد مصطفى').trim();
        const pick = ($('input[name="mrep"]:checked', $('#modal-missed')) || {});
        const idx = $$('input[name="mrep"]', $('#modal-missed')).indexOf(pick);
        const mode = ['bus', 'next', 'call'][idx] || 'bus';
        const target = mode === 'bus' ? (((t.match(/(\d+)#/) || [])[1]) || '318') : '';
        return post('resolve_missed', { student: name, target_trip: target, mode }, box);
      }
      case 'modal-edit': {
        const t = editTarget; editTarget = null;
        const value = f.v(f.inp(1));
        if (live && t && t.spec) return post('edit', { entity: t.entity, key: t.key, value }, box);
        /* مش أسطول/سائقين: نسجّل الاقتراح بصراحة والسطر يرجع لقيمة القاعدة */
        stash = [];
        const name = f.v(f.inp(0));
        return post('log', { action: 'اقتراح تعديل: ' + name, meta: value + ' — التنفيذ من شاشة السجل المختصة', result: 'MODIFY' }, box, true)
          .then(r => { if (r) App.toast('info', 'اتسجل في Audit Log ✓', 'السطر يرجع لقيمة القاعدة — التعديل الفعلي بيتم من شاشة السجل المختصة (R14)'); return r; });
      }
      case 'modal-confirm': {
        if (live && delTarget) {
          const t = delTarget; delTarget = null;
          /* حسابات اللوحة ليها endpoint خاص — بيفصل الجلسات ويسافر الروابط قبل الحذف (R17) */
          if (t.entity === 'admin') {
            return post('delete_admin', { id: t.key }, null, true).then(r => { if (r) { App.toast('success', 'الحساب اتحذف ✓', `DELETE من users لـ <span class="en">${esc(t.name)}</span> — وتوكناته من api_tokens`); admFetch(); } emptyStates(); return r; });
          }
          return post('delete', t, null).then(r => { emptyStates(); return r; });
        }
        return post('log', {
          action: 'حذف سجل', meta: ($('#confirm-text b') || {}).textContent || '', result: 'MODIFY'
        }, box);
      }
    }
  }

  /* ---------- قراءة مفصّلة عند الطلب (كشف راكب / ملف حضور) ---------- */
  async function get(qs) {
    if (!live) return null;
    try { const r = await fetch(EP + qs, { cache: 'no-store', headers: authH() }); const j = await r.json(); return j.ok ? j.data : null; }
    catch (e) { return null; }
  }

  const ROSTER_BADGE = { UP: 'b-green', NOT_UP: 'b-amber', MISSED: 'b-red', REDIRECTED: 'b-teal', WAITLIST: 'b-amber' };
  function renderRoster(d) {
    const tb = $('#roster-tbl tbody'); if (!tb || !d) return;
    const g = p => (p.status === 'UP' ? 'up' : 'not');
    tb.innerHTML = d.riders.map(r => {
      const badgeTxt = r.status === 'UP' ? `صعد ✓ ${hm(r.actual_pickup)}`
        : (B_BADGE[r.status] || ['b-gray', r.status])[1] === null ? esc(r.status) : (B_BADGE[r.status] || ['b-amber', 'لم يصعد بعد'])[1];
      return `<tr data-st="${g(r)}"><td class="strong">${esc(r.name)}</td><td class="en">${esc(r.seat || '—')}</td>`
        + `<td class="en">${esc(r.id)}</td><td><span class="badge ${ROSTER_BADGE[r.status] || 'b-gray'}">${esc(badgeTxt)}</span></td></tr>`;
    }).join('');
    const t = d.trip;
    const ttl = $('#roster-title');
    if (ttl) ttl.innerHTML = `${ico('um-clipboard')} كشف الركاب — رحلة <span class="en">${esc(t.code)}#</span> • ${esc(t.route)}`;
    const pr = $('#roster-progress'); if (pr) pr.textContent = `صعد ${d.up} من ${d.total} — ${d.pct}%`;
    const bar = $('#roster-bar'); if (bar) bar.style.width = d.pct + '%';
    const chips = $$('#modal-roster .stat-strip .chip');
    if (chips.length >= 3) {
      chips[0].textContent = `الكل (${d.total})`; chips[1].textContent = `صعد (${d.up})`;
      chips[2].textContent = `لم يصعد (${d.total - d.up})`;
      chips.forEach(c => c.classList.remove('active')); chips[0].classList.add('active');
    }
    $$('#roster-tbl tbody tr').forEach(tr => tr.style.display = '');
  }

  function renderProfile(d, wanted) {
    if (!d || !d.student) return;
    const s = d.student, first = (d.trips || [])[0];
    const mp = $('#modal-profile'); if (mp) mp.dataset.email = s.email || '';
    $('#prof-name').textContent = 'ملف حضور — ' + s.name;
    $('#prof-avatar').textContent = (s.name || '؟').trim()[0];
    $('#prof-sub').textContent = first ? `${first.id} • مقعد ${first.seat} • ${first.trip}# • ${first.route}`
      : 'بدون حجز نشط النهارده' + (wanted ? ` (${wanted})` : '');
    $('#prof-pct').textContent = d.pct + '%';
    $('#prof-pct').style.color = d.pct >= 90 ? 'var(--ink-green)' : d.pct >= 75 ? 'var(--ink-amber)' : 'var(--ink-red)';
    $('#prof-trips').textContent = num(d.trips_total);
    $('#prof-miss').textContent = d.missed;
    /* عناوين الـ KPI بتتكتب على قد البيانات نفسها — ما نبالغش في رقم طالب جديد */
    const lbl = (sel, txt) => { const n = $(sel); if (n && txt) n.textContent = txt; };
    lbl('#prof-pct-lbl', d.trips_total >= 10 ? 'نسبة الحضور' : d.trips_total ? 'حضور الحجوزات المسجَّلة' : 'محجوزات بعد');
    lbl('#prof-trips-lbl', d.trips_total >= 10 ? 'رحلة هذا التيرم' : 'حجز مسجَّل');
    lbl('#prof-miss-lbl', d.missed ? 'غياب بدون إلغاء' : 'غياب بدون إلغاء');
    $('#prof-scans').textContent = (d.trips || []).slice(0, 3)
      .map(t => `${t.trip}# ${hm(t.actual_pickup || t.planned_pickup)} ${t.status === 'UP' ? '✓' : '✗'}`).join(' • ') || 'مفيش صعود النهارده';
    const st = $('#prof-state');
    if (st) { const up = (d.trips || []).some(t => t.status === 'UP'); st.className = 'badge ' + (up ? 'b-green' : 'b-amber'); st.textContent = up ? 'حاضر' : 'لم يصعد'; }
    $('#prof-plan').textContent = `${s.account_type || 'بدون اشتراك'} — ${s.faculty || 'الكلية غير مسجلة'}`;
    const ps = $('#prof-plan-state');
    if (ps) { ps.className = 'badge ' + (s.status === 'active' ? 'b-blue' : 'b-amber'); ps.textContent = s.status === 'active' ? 'نشِط' : 'دعوة في الانتظار'; }
  }

  /* ---------- تصدير CSV من البيانات الحية (مش نص ثابت) ---------- */
  const CSV_OF = {
    attendance: () => [['الرحلة', 'الخط', 'الحافلة', 'محجوز', 'صعد', 'لم يصعد', 'نسبة الحضور', 'الحالة'],
      ...(D.attendance || []).map(a => [a.code + '#', a.route, a.bus ? a.bus + '#' : '—', a.booked, a.up_cnt, a.not_up, a.pct + '%', a.status])],
    ortools: () => (D.run_items && D.run_items.length)
      ? [['الرحلة', 'الطلب D̂', 'الحافلة الحالية', 'الحافلة المقترحة', 'السعة', 'الإجراء', 'عجز راكب'],
        ...D.run_items.map(i => [i.trip_code + '#', i.demand, i.from_bus ? i.from_bus + '#' : '—',
          i.to_bus + '#', i.capacity, i.action, i.shortage])]
      : [['الرحلة', 'الخط', 'الانطلاق', 'الطلب المتوقع', 'الحافلة', 'السعة', 'التوصية'],
      ...(D.assignment || []).map(a => [a.code + '#', a.route, hm(a.depart_time), a.demand, a.bus ? a.bus + '#' : '—', a.capacity, a.recommendation])],
    audit: () => [['الوقت', 'الحادث', 'المستخدم', 'التفاصيل', 'النتيجة'],
      ...(D.audit || []).map(a => [String(a.created_at).slice(0, 19), a.action, a.actor, a.meta || '', a.result])],
    drivers: () => [['السائق', 'الموبايل', 'الحالة', 'الحافلة', 'الرخصة', 'انتهاء الرخصة'],
      ...(D.drivers || []).map(d => {
        const busCode = d.bus_code || d.bus;
        return [d.name, d.phone || '', d.status, busCode ? busName(busCode) : '', d.license_no || '', d.license_expiry || ''];
      })],
  };
  function downloadCsv(rows, name) {
    const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `UniMove-${name}-${localDate()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------- التعطيل: العنوان والسبب لازم يطلعوا من الصف اللي اتضغط ---------- */
  function disableTarget(row) {
    const h = $('#modal-disable h4'); if (!h || !row) return;
    const name = row.firstElementChild.textContent.trim().replace(/^#/, '');
    const entity = row.closest('#fleet-tbl') ? 'حافلة' : row.closest('#stu-tbl') ? 'طالب' : 'سائق';
    h.innerHTML = ico('um-alert') + ` تعطيل: ${esc(name)} (${entity})`;
    h.dataset.name = name; h.dataset.entity = entity === 'حافلة' ? 'bus' : 'driver';
  }

  /* ---------- تغليف الحفظ: فاليديشن أولًا، ثم الكتابة في القاعدة ---------- */
  let stash = [];                       // رسالة النجاح الأصلية — بتظهر بعد ما القاعدة توافق
  let pendingBefore = null;             // عدد الصفوف قبل الصف الوهمي — عشان الوميظ يلحق الجديد
  let delTarget = null;                 // السجل اللي دوسنا «حذف» عليه — بيتحوّل لـ DELETE حقيقي
  let editTarget = null;                // سطر «تعديل» — أسطول/سائقين بيتحوّل لـ UPDATE، الباقي Audit Log

  /* خلية نصية من صف جدول — معرّف على مستوى الموديول عشان syncWrite و hookWrites يستخدموه */
  const cell = (r, i) => (r && r.cells[i] ? r.cells[i].textContent.trim() : '');

  /* التعديل الحقيقي متاح لجدولين بس (نفس اللي الـ PHP بيقبله في act_edit) —
     لكل جدول: الكيان، مستخرج المفتاح من الصف، ونص الحقل والتلميح اللي بيتحط في المودال */
  const EDIT_OF = {
    'fleet-tbl':   { entity: 'bus',    key: r => cell(r, 0).replace(/[^0-9A-Za-z]/g, ''),
                     lbl1: 'رقم اللوحة',  lbl2: 'سعة المقاعد',
                     hint: 'المتاح: 28 أو 44 أو 50 مقعدًا — لو ركّاب رحلات النهارده أكتر من السعة الجديدة الحفظ هيرفض (R4)' },
    'drivers-tbl': { entity: 'driver', key: r => cell(r, 0),
                     lbl1: 'السائق',      lbl2: 'الحافلة المكلّف بيها',
                     hint: 'اكتب رقم الحافلة («415#» مثلًا) — أو «بدون» عشان يتساب للتعيين الآلي' },
  };

  function hookWrites() {
    const orig = App.saveForm.bind(App);
    App.saveForm = function (box) {
      if (hasV() && Vals.has(box) && !Vals.check(box)) return;   // الحفظ متوقف — الغلط على الحقول
      const zone = $('#toast-zone'), had = zone ? zone.children.length : 0;
      pendingBefore = tbodyCounts();
      orig(box);
      stash = [];
      if (live && zone) [...zone.children].slice(had).forEach(n => {
        if (n.classList.contains('t-success')) { stash.push(n); n.remove(); }   // لحد ما الـ POST يرد
      });
      try { syncWrite(box); } catch (e) { console.warn('write', e); }
    };
    /* زر «تفعيل» في الجداول — بيعمل UPDATE حقيقي */
    ['#fleet-tbl', '#drivers-tbl'].forEach(sel => {
      const t = $(sel); if (!t) return;
      t.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b || b.textContent.trim() !== 'تفعيل') return;
        const row = b.closest('tr'), name = row.firstElementChild.textContent.trim().replace(/^#/, '');
        post('set_status', { entity: sel === '#fleet-tbl' ? 'bus' : 'driver', name, status: 'active' });
      });
    });
    /* «تعليم الكل كمقروء» — بيعمل UPDATE فعلي عشان العدد ميترجعش بعد الريفلود */
    const mk = App.markRead.bind(App);
    App.markRead = function () { mk(); if (live) post('read', {}, null, true); };
    /* الدخول: كلام السر والبريد بيتفحصوا في القاعدة — التوكن هو مفتاح الشاشات */
    const ov = App.verifyOtp.bind(App);
    App.verifyOtp = async function () {
      const email = ($('#login-email') || {}).value || '';
      const pass = ($('#login-pass') || {}).value || '';
      if (hasV() && !Vals.check('login')) return;
      const okLogin = await post('login', { email, password: pass }, 'login');
      if (!okLogin && denied) return;   // الحساب مرفوض من السيرفر — بنرجّع للفورم عشان نصحّح الحقول
      if (okLogin && okLogin.token) {
        setToken(okLogin.token);
        ME = { role: okLogin.role, name: okLogin.name, email: okLogin.email };
        App.setDashRole(okLogin.role, okLogin.name);   // الأدوار من السيرفر — طبقة العرض تتبعها
        await load();
        await whoAmI();                  // id حقيقي من app_me — وشاشة الحسابات تفتح للأدمن بس
      }
      return ov();
    };
    /* «نسيت كلمة المرور؟» — طلب بيتسجل فعلًا في password_resets (مش توست على الفاضي) */
    const fg = App.forgot.bind(App);
    App.forgot = async function () {
      if (!live) return fg();
      const email = (($('#login-email') || {}).value || '').trim();
      if (!/@unimove-ai\.com$/i.test(email)) return fg();
      const d = await post('forgot', { email }, null, true);
      if (!d) return;
      App.toast('success', 'اتسجّل في password_resets ✓',
        `طلب #${d.request} لـ ${esc(d.name)} • OTP 6 أرقام (hash في القاعدة، مش نص صريح) صالح ${d.valid_min} دقايق عبر ${esc(d.via)} إلى `
        + `<span class="en">${esc(d.phone)}</span> — بوابة الإرسال مقفولة في بيئة الاختبار فالكود بيتولّد وبيتسجل في Audit Log من غير إرسال فعلي`);
    };
    /* الخروج: بيلغي التوكن من السيرفر والجهاز */
    const ol = App.logout.bind(App);
    App.logout = function () {
      const t = token();
      if (t) fetch(EP + 'logout', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authH() }, body: '{}' }).catch(() => {});
      setToken('');
      return ol();
    };
    /* «إكمال المواعيد» لرحلة 318 — بيعمل UPDATE فعلي على trip_stops */
    const fx = App.fix318.bind(App);
    App.fix318 = function (e) {
      const label = (e.target.closest('.feed-item') || {}).textContent || '';
      const trip = (label.match(/(\d+)#/) || [])[1] || '318';
      fx(e);
      post('complete_stops', { trip });
    };

    /* المحسّن (R6): الخطة بتتحسب من trips/buses وترقم في optimization_runs */
    const oSolve = App.runSolver.bind(App);
    App.runSolver = async function (btn, mode) {
      if (!live || !btn || typeof btn.innerHTML !== 'string') return oSolve(btn, mode);
      const old = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span class="spin"></span> ${mode === 'candidate' ? 'جارٍ تقييم demand_v2…' : 'جارٍ تشغيل CP-SAT…'}`;
      const d = await post('solver_run', { mode }, null, true);
      btn.disabled = false; btn.innerHTML = old;
      if (!d) return;
      if (mode === 'candidate') {
        App.toast('success', 'اكتمل التقييم ✓', `<b class="en">${esc(d.model)}</b> — MAE ${d.mae ?? '—'} مقابل ${d.baseline_mae ?? '—'} للإنتاج • اتسجّل «${d.ready ? 'جاهز للنشر' : 'مرفوض'}» في <span class="en">ml_models</span>`);
      } else {
        App.toast(d.shortage > 0 ? 'warn' : 'success', 'اكتمل التشغيل ✓',
          `${d.trips} رحلة • ${d.changes} تعيين اتغيّر • التكلفة <b class="en num">${money(d.cost_before)} ← ${money(d.cost_after)} ج</b> (${d.savings_pct}%) • `
          + (d.shortage > 0 ? `عجز ${d.shortage} راكب — <span class="en">FEASIBLE</span>` : 'من غير عجز — <span class="en">OPTIMAL</span>'));
      }
    };

    /* استيراد نتائج التدريب من ml/ — يقرأ metrics_*.json ويغذّي ml_runs */
    const oMl = App.mlImport.bind(App);
    App.mlImport = async function (btn) {
      if (!live || !btn) return oMl(btn);
      const old = btn.innerHTML;
      btn.disabled = true; btn.innerHTML = '<span class="spin"></span> جارٍ قراءة ml/…';
      const d = await post('ml_import', {}, null, true);
      btn.disabled = false; btn.innerHTML = old;
      if (!d) return;
      if (!d.imported || !d.imported.length) {
        App.toast('info', 'مفيش جديد', `كل نتائج <span class="en">ml/</span> مسجّلة بالفعل في <span class="en">ml_runs</span> (${d.skipped} ملف)`);
        return;
      }
      App.toast('success', 'اتاستوردت ✓',
        `<b class="en">${d.imported.map(esc).join(' • ')}</b> دخلت <span class="en">ml_runs</span>`
        + (d.notes && d.notes.length ? ` • ${d.notes.map(esc).join(' • ')}` : '')
        + ' — التحليلات بتعرض أرقام التدريب الحقيقية');
    };

    /* اعتماد الخطة — بيسجّل المعتمد والوقت ويبعت push للسواقين النشطتين في الإنبوكس */
    const oAppr = App.approvePlan.bind(App);
    App.approvePlan = async function (btn) {
      if (!live) return oAppr(btn);
      const d = await post('approve_plan', {}, null, true);
      if (!d) return;
      App.toast('success', 'الخطة اتعتمدت ✓', `شغلة #${d.run} • ${d.changes} تغيير • <b>${d.drivers}</b> سائق نشط استلموها في إنبوكس التطبيق — ومعتمدك في <span class="en">optimization_runs</span>`);
    };

    /* محاكاة مسح السائق (F2) — نفس جدول scans ونفس UPDATE الحجز لتطبيق الطالب */
    const oScan = App.simulateScan.bind(App);
    App.simulateScan = async function (btn) {
      if (!live) return oScan(btn);
      const id = ($('#ticket-book') || {}).textContent?.trim() || '';
      const old = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span> جارٍ المسح…'; }
      const box = $('#scan-result'); if (box) box.style.display = 'none';
      const d = await post('board_passenger', { booking: id }, null, true);
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
      if (!d) return;
      const ok = d.result === 'OK', col = ok ? 'var(--ink-green)' : 'var(--ink-amber)';
      if (box) {
        box.style.display = '';
        box.className = 'row-chip mt-8';
        box.style.cssText = `display:flex;background:${ok ? 'var(--green-soft)' : 'var(--amber-soft)'};border-color:transparent`;
        box.innerHTML = `<span style="color:${col};font-weight:800">${ok ? ico('um-check') : ico('um-clock')}</span>`
          + `<b style="flex:1;font-size:12px;color:${col}">${esc(d.student)} — مقعد ${esc(d.seat)} • صعود ${esc(d.time)}</b>`
          + `<span class="badge ${ok ? 'b-green' : 'b-amber'}">${ok ? 'حاضر' : 'مسح مكرر'}</span>`;
      }
      App.toast(ok ? 'success' : 'warn', d.message,
        `${esc(d.student)} • رحلة ${esc(d.trip)}# • ${esc(d.stop || '—')} • اتسجل في <span class="en">scans</span> وجدول الحضور (F2)`);
    };

    /* حفظ ترتيب محطات الخط (R13) — UPDATE فعلي على stops.ord و offset_min */
    const oOrder = App.saveStopOrder.bind(App);
    App.saveStopOrder = async function () {
      if (!live) return oOrder();
      const names = $$('#stops-line .stop-card:not(.stop-add) .nm').map(e => e.textContent.trim());
      const d = await post('reorder_stops', { route: '105', order: names }, null, true);
      if (!d) return;
      $('#save-order')?.classList.remove('dirty');
      App.toast('success', 'الترتيب اتحفظ ✓', `<span class="en">${esc(d.route)}</span> — ${d.stops.map(esc).join(' ← ')} • ${d.affected} حجز على الخط (R13)`);
    };

    /* شريط أيام التشغيل (R14) — الفتح والقفل بيتسجلوا في operating_days */
    const oSeg = App.seg.bind(App);
    App.seg = function (btn) {
      const day = btn && btn.dataset ? btn.dataset.day : '';
      const was = btn ? btn.classList.contains('active') : false;
      oSeg(btn);
      if (!live || !day) return;
      const now = btn.classList.contains('active');
      if (was === now) return;                                    // الجمعة مرفوضة قبل ما تلمس القاعدة
      post('set_operating_day', { day_ord: day, operating: now ? '1' : '0' }, null, true).then(d => {
        if (d) App.toast('success', 'اتحفظ في قاعدة البيانات ✓',
          `${d.active_days} يوم مفعّل • <b>${d.riders}</b> حجز متأثر بيوم «${esc(d.day)}» — اتسجل في <span class="en">audit_log</span>`);
        renderOperatingDays();
      });
    };

    /* زر التواصل في ملف الحضور — بريده الجامعي من القاعدة، مش من نص الكارت */
    const oMsgStu = App.msgToStudent.bind(App);
    App.msgToStudent = function (btn) {
      const email = (($('#modal-profile') || {}).dataset || {}).email || '';
      if (btn && email) btn.dataset.email = email;
      return oMsgStu(btn);
    };

    /* كشف الركاب / ملف الحضور / التذكرة: app.js بينادى الدوال الداخلية بتاعته مباشرة،
       فالأمانة نراقب فتح المودال نفسه — أي طريق فتحه هيتعبّى من القاعدة */
    let lastRow = null;
    document.addEventListener('click', e => { const tr = e.target.closest('tbody tr'); if (tr) lastRow = tr; }, true);

    /* «حذف» → DELETE حقيقي في القاعدة، بس للسجل النضيف (مفيش عليه حجوزات) */
    const DEL_OF = {
      'fleet-tbl':   ['bus',     r => cell(r, 0).replace(/[^0-9A-Za-z]/g, '')],
      'drivers-tbl': ['driver',  r => cell(r, 0)],
      'stu-tbl':     ['student', r => (r.dataset.sid || cell(r, 0))],
      'routes-tbl':  ['route',   r => cell(r, 0)],
      'upcoming-tbl':['trip',    r => cell(r, 0).replace(/[^0-9]/g, '')],
      'assign-tbl':  ['trip',    r => cell(r, 0).replace(/[^0-9]/g, '')],
      'stops-tbl':   ['stop',    r => cell(r, 1)],
      'msg-tbl':     ['message', r => r.dataset.mid || ''],
    };
    document.addEventListener('click', e => {
      const b = e.target.closest('button,.tlink'); if (!b || b.textContent.trim() !== 'حذف') return;
      const row = b.closest('tbody tr'); if (!row) return;
      const tbl = row.closest('table');   if (!tbl || !DEL_OF[tbl.id]) return;
      delTarget = { entity: DEL_OF[tbl.id][0], key: DEL_OF[tbl.id][1](row), name: cell(row, 0) };
    }, true);

    /* «تعديل» → UPDATE حقيقي لسعة الحافلة أو تعيين السائق — أي جدول تاني بيسجّل اقتراح في Audit Log */
    const swapEditLabels = spec => {
      const l1 = $('#edit-lbl-1'), l2 = $('#edit-lbl-2'), h = $('#edit-hint');
      if (l1) l1.textContent = spec ? spec.lbl1 : 'الاسم / البيان';
      if (l2) l2.textContent = spec ? spec.lbl2 : 'القيمة / الحالة';
      if (h)  h.textContent  = spec ? spec.hint
        : 'التعديل المباشر متاح لسعة الحافلة وتعيين السائق — باقي الجداول بيسجّل اقتراحك في Audit Log والسطر يرجع لقيمة القاعدة (R14).';
    };
    document.addEventListener('click', e => {
      const b = e.target.closest('button,.tlink'); if (!b || b.textContent.trim() !== 'تعديل') return;
      const row = b.closest('tbody tr'); if (!row) { editTarget = null; return; }
      const tbl = row.closest('table');
      const spec = tbl && EDIT_OF[tbl.id];
      editTarget = spec
        ? { entity: spec.entity, key: spec.key(row), spec }
        : { entity: null, key: '', spec: null };
      swapEditLabels(spec);               // قبل فتح المودال — المستخدم يشوف الحقول الصح مباشرة
    }, true);

    const onOpen = (id, fn) => {
      const el = $('#' + id); if (!el) return;
      const watch = () => { if (el.classList.contains('open')) { try { fn(); } catch (e) { console.warn(id, e); } } };
      new MutationObserver(watch).observe(el, { attributes: true, attributeFilter: ['class'] });
    };
    onOpen('modal-roster', async () => {
      const tbl = lastRow && lastRow.closest('table');
      const cell = (lastRow && lastRow.firstElementChild ? lastRow.firstElementChild.textContent : '') || '';
      const code = /#/.test(cell) ? cell.replace(/[^0-9]/g, '') : (tbl && tbl.id === 'att-tbl' ? '105' : '105');
      const d = await get('roster&trip=' + encodeURIComponent(code));
      if (d) renderRoster(d);
    });
    onOpen('modal-profile', async () => {
      const id = lastRow && lastRow.dataset ? lastRow.dataset.sid : '';
      const name = lastRow && lastRow.firstElementChild ? lastRow.firstElementChild.textContent.trim() : '';
      const d = await get('profile&student=' + encodeURIComponent(id || name));
      if (d) renderProfile(d, name);
    });
    onOpen('modal-ticket', () => {
      const s = ((D && D.students) || []).find(x => x.booking);
      if (!s) return;
      $('#ticket-book').textContent = s.booking;
      $('#ticket-name').textContent = `${s.name} — مقعد ${s.seat || '—'}`;
      const p = ((D && D.pickups) || []).find(x => x.name === s.name);
      const price = ((D && D.routes) || []).map(r => r.price).find(v => v != null);
      $('#ticket-meta').textContent = `حافلة ${s.trip}# • ${p ? p.pickup_stop : 'محطتك'} • ${price != null ? price + ' جنيه' : '35 جنيه'} • بوابة الصعود مفتوحة`;
    });

    /* تصدير CSV: من البيانات الحية، ومش من نص محطوط في الكود */
    const oe = App.exportCSV.bind(App);
    App.exportCSV = async function (name) {
      /* الطلبة: التصدير بياخد القائمة كلها بنفس الفلتر النشط — مش الصفحة دي بس */
      if (live && name === 'students') {
        const d = await get('students_list&q=' + encodeURIComponent(STUQ) + '&status=' + encodeURIComponent(STUST)
          + '&faculty=' + encodeURIComponent(STUFAC) + '&academic_year=' + encodeURIComponent(STUYEAR) + '&size=0&page=1');
        if (!d || !d.rows || !d.rows.length) { App.toast('warn', 'التصدير', 'مفيش صفوف مطابقة تتصدّر'); return; }
        const rows = [['الاسم', 'البريد الجامعي', 'الكلية', 'الفرقة', 'الموبايل', 'حالة الحساب', 'آخر حجز', 'المقعد', 'الرحلة', 'حالة الحجز'],
          ...d.rows.map(s => [s.name, s.email || '', s.faculty || '', s.academic_year || '', s.phone || '',
            s.acc_status, s.booking || '', s.seat || '', s.trip || '', s.b_status || ''])];
        downloadCsv(rows, 'students');
        App.toast('success', 'تم التصدير ✓', `${rows.length - 1} طالب من <span class="en">users.role = STUDENT</span>`
          + (STUQ || STUST || STUFAC || STUYEAR ? ' — بنفس الفلاتر النشطة' : ' — القائمة كاملة'));
        return;
      }
      /* حسابات اللوحة: من الرد الحي — بنفس الفلتر النشط */
      if (live && name === 'admins') {
        const d = ADM && !ADMQ && !ADMROLE && !ADMST ? ADM
          : await get('admins&q=' + encodeURIComponent(ADMQ) + '&role=' + encodeURIComponent(ADMROLE) + '&status=' + encodeURIComponent(ADMST));
        if (!d || !d.rows || !d.rows.length) { App.toast('warn', 'التصدير', 'مفيش حسابات مطابقة تتصدّر'); return; }
        const rows = [['المستخدم', 'البريد المؤسسي', 'الموبايل', 'الصلاحية', 'الحالة', 'كلمة مرور', 'آخر دخول', 'جلسات نشطة'],
          ...d.rows.map(u => [u.name, u.email || '', u.phone || '', u.role, u.status,
            +u.has_pass ? 'bcrypt' : 'بلا كلمة مرور', u.last_login || '', u.sessions || 0])];
        downloadCsv(rows, 'admins');
        App.toast('success', 'تم التصدير ✓', `${rows.length - 1} حساب من <span class="en">users.role IN (ADMIN, PLANNER, ANALYST)</span>`
          + (ADMQ || ADMROLE || ADMST ? ` — بنفس الفلتر النشط (${esc(ADMROLE || ADMST || ADMQ)})` : ' — القائمة كاملة'));
        return;
      }
      if (live && CSV_OF[name] && CSV_OF[name]().length > 1) {
        const rows = CSV_OF[name]();
        downloadCsv(rows, name);
        App.toast('success', 'تم التصدير ✓', `${rows.length - 1} سجل من <span class="en">unimove</span> — نفس أرقام الشاشة بالظبط`);
        return;
      }
      oe(name);
    };

    /* ---------- الرسائل: بث حقيقي + إنبوكس التطبيق من نفس القاعدة ---------- */
    const oAud = App.msgAudience.bind(App);
    App.msgAudience = function () {
      oAud();
      if (!live || !D) return;
      const aud = $('#msg-aud') ? $('#msg-aud').value : '', to = $('#msg-to');
      if (!to) return;
      if (aud === 'all_students') to.textContent = `هتوصل لـ ${num(D.kpis.students_total)} طالب`;
      else if (aud === 'all_drivers') to.textContent = `هتوصل لـ ${num(D.kpis.drivers_total)} سائق`;
      else if (aud === 'absent') to.textContent = `هتوصل لـ ${num(D.kpis.absent_students)} طالب عليهم غياب غير مُسوّى`;
      else if (aud === 'trip') {
        const code = $('#msg-trip') ? $('#msg-trip').value : '';
        if (!code) { to.textContent = 'اختار الرحلة الأول'; return; }
        const t = (D.attendance || []).find(x => String(x.code) === code);
        to.textContent = t ? `هتوصل لـ ${num(t.booked)} راكب على الرحلة ${code}#` : 'هتوصل لركاب الرحلة المختارة';
      } else {
        to.textContent = $('#msg-student') && $('#msg-student').value.trim()
          ? 'هتوصل لطالب واحد — على بريده وموبايله' : 'اكتب بريد الطالب الجامعي';
      }
    };

    /* عدد المستلمين الحقيقي — قبل أي بث */
    function audCount(aud) {
      if (!D) return 0;
      if (aud === 'all_students') return +D.kpis.students_total || 0;
      if (aud === 'all_drivers') return +D.kpis.drivers_total || 0;
      if (aud === 'absent') return +D.kpis.absent_students || 0;
      if (aud === 'student') return 1;
      const code = $('#msg-trip') ? $('#msg-trip').value : '';
      const t = (D.attendance || []).find(x => String(x.code) === code);
      return t ? +t.booked : 0;
    }
    function doSend(payload) {
      post('send_message', payload, 'msg-compose', true).then(d => {
        if (!d) return;
        $('#msg-title').value = ''; $('#msg-body').value = '';
        if (hasV()) Vals.clear('msg-compose');
        App.msgPreview();
        const chL = ({ push: 'Push', sms: 'SMS', email: 'Email' })[d.channel] || d.channel;
        App.toast('success', 'الرسالة اتبعتت ✓',
          `«${d.title}» وصلت لـ ${num(d.recipients)} مستلم عبر ${chL} — ظهرت في إنبوكس التطبيق`);
      });
    }

    let pendingSend = null;
    const oSend = App.sendMessage.bind(App);
    App.sendMessage = function () {
      if (!live) return oSend();
      if (hasV() && Vals.has('msg-compose') && !Vals.check('msg-compose')) return;
      const aud = $('#msg-aud').value;
      const payload = {
        channel: $('#msg-channel').value,
        audience: aud,
        audience_ref: aud === 'trip' ? ($('#msg-trip').value || '')
          : aud === 'student' ? ($('#msg-student').value.trim() || '') : '',
        title: $('#msg-title').value.trim(),
        body: $('#msg-body').value.trim()
      };
      const count = audCount(aud);
      if (count >= 20) {                            // بث جماعي = تأكيد صريح قبل الإرسال
        pendingSend = payload;
        const to = aud === 'all_students' ? 'كل الطلبة' : aud === 'all_drivers' ? 'كل السائقين'
          : aud === 'absent' ? 'طلبة الغياب'
          : aud === 'trip' ? `ركاب رحلة ${payload.audience_ref}#` : 'طالب محدد';
        $('#bc-ch').textContent = (CH_BADGE[payload.channel] || ['', payload.channel])[1];
        $('#bc-count').textContent = num(count) + ' مستلم';
        $('#bc-to').textContent = to;
        $('#bc-title').textContent = payload.title;
        App.openModal('modal-broadcast');
        return;
      }
      doSend(payload);
    };
    App.confirmBroadcast = function () {
      if (!pendingSend) return;
      const m = $('#modal-broadcast');
      if (!m || !m.classList.contains('open')) return;
      const p = pendingSend; pendingSend = null;
      App.closeModal('modal-broadcast');
      doSend(p);
    };

    /* عدّاد المستلمين الحي في شريط الإرسال — نفس أرقام القاعدة */
    const oAudience = App.msgAudience.bind(App);
    App.msgAudience = function () {
      oAudience();
      if (!live) return;
      const aud = $('#msg-aud')?.value || 'all_students';
      const to = $('#msg-to'); if (!to) return;
      if (aud === 'trip' && !($('#msg-trip')?.value)) { to.textContent = 'اختار الرحلة الأول — العدد هيتحدد تلقائيًا'; return; }
      if (aud === 'student' && !($('#msg-student')?.value.trim())) { to.textContent = 'اكتب بريد الطالب — هتوصل لطالب واحد'; return; }
      const count = audCount(aud);
      const label = aud === 'all_students' ? 'كل الطلبة' : aud === 'all_drivers' ? 'كل السائقين'
        : aud === 'absent' ? 'طلبة الغياب غير المسوّى'
        : aud === 'student' ? $('#msg-student').value.trim()
        : `ركاب رحلة ${$('#msg-trip').value}#`;
      to.textContent = `هتوصل لـ ${num(count)} مستلم — ${label}` + (count >= 20 ? ' • هيطلب تأكيد قبل الإرسال' : '');
    };

    $('#msg-q')?.addEventListener('input', filterMsgs);
    $('#msg-ch-filter')?.addEventListener('change', filterMsgs);

    const oInbox = App.testInbox.bind(App);
    App.testInbox = async function (kind) {
      if (!live) return oInbox(kind);
      const out = $('#inbox-out'); if (!out) return;
      const who = kind === 'driver' ? '0100 222 3311' : 'student.1@stu.asu.edu.eg';
      out.innerHTML = '<div class="dim">جارٍ القراءة من الـ API…</div>';
      const d = await get('inbox&user=' + encodeURIComponent(who));
      if (!d) { out.innerHTML = '<div class="dim">مش قادر أقرأ الإنبوكس — اتأكد إن Apache شغال.</div>'; return; }
      const ic = { push: 'um-bell', sms: 'um-send', email: 'um-mail' };
      out.innerHTML = `<div class="feed-item" style="border:none;padding:0 0 8px"><span>${ico('um-phone')}</span>`
        + `<div class="who"><b>${esc(d.user)} — ${d.role === 'DRIVER' ? 'سائق' : 'طالب'}</b>`
        + `<span class="en">${esc(d.email || who)} • ${d.count} رسالة • نفس اللي على الموبايل</span></div></div>`
        + (d.messages.length
            ? d.messages.map(m => `<div class="feed-item"><span>${ico(ic[m.channel] || 'um-bell')}</span>`
                + `<div class="who"><b>${esc(m.title)}</b><span>${esc(m.body)}</span>`
                + `<span class="en">${dayMonth(m.sent_at)} • ${clock(m.sent_at).slice(0, 5)}</span></div>`
                + `<span class="badge ${m.is_read ? 'b-gray' : 'b-green'}">${m.is_read ? 'مقروءة ✓' : 'وصلت'}</span></div>`).join('')
            : '<div class="dim">مفيش رسائل لسه — ابعت بث من فوق وشوفه هنا.</div>');
    };

    /* «إعادة إرسال» و«سجل» — أرقام حقيقية من users.invite_expires_at و login_attempts + audit_log */
    const oResend = App.resendInvite.bind(App), oLog = App.accountLog.bind(App);
    App.resendInvite = async function (row) {
      if (!live || !row) return oResend(row);
      const who = row.dataset.sid || row.firstElementChild.textContent.trim();
      const d = await post('resend_invite', { user: who }, null, true);
      if (!d) return;
      App.toast('success', 'الدعوة اتجدّدت ✓', `<span class="en">UPDATE users SET invite_expires_at</span> • `
        + `${esc(d.name)} — OTP جديد صالح 10 دقايق عبر ${esc(d.via)} إلى <span class="en">${esc(d.phone)}</span> `
        + `(حتى ${clock(d.expires_at).slice(0, 5)}) • بوابة الإرسال مقفولة في بيئة الاختبار، فالطلب اتسجل في Audit Log من غير إرسال فعلي`);
    };
    App.accountLog = async function (row) {
      if (!live || !row) return oLog(row);
      const who = row.dataset.sid || row.dataset.email || row.firstElementChild.textContent.trim();
      const d = await get('account_log&user=' + encodeURIComponent(who));
      if (!d) { App.toast('warn', 'سجل الحساب', 'العدّادات بتتقرا من <span class="en">login_attempts</span> + <span class="en">audit_log</span> — القراءة مرجعتش بيانات'); return; }
      const a = d.attempts, ev = d.events || [];
      const name = d.account ? d.account.name : who;
      const line = a.total
        ? `دخول ناجح <b class="num">${a.ok}</b> • فاشلة <b class="num">${a.bad}</b> • آخر محاولة <span class="en">${dayMonth(a.last)} ${clock(a.last).slice(0, 5)}</span>`
        : 'مفيش محاولات دخول مسجّلة بالحساب ده في <span class="en">login_attempts</span>';
      const last = ev.length ? ` • الأحدث: ${esc(ev[0].action)} (${dayMonth(ev[0].created_at)})` : '';
      App.toast(a.total || ev.length ? 'info' : 'warn', 'سجل الحساب — ' + esc(name),
        line + last + ` • ${ev.length} من <span class="num">${d.audit_total}</span> حدث في Audit Log`);
    };

    /* ---------- شريط شاشة الطلبة: بحث + فلترة + حجم صفحة + ترقيم من السيرفر ---------- */
    const oStuS = App.stuSearch.bind(App), oStuF = App.stuStatus.bind(App),
          oStuC = App.stuFaculty.bind(App), oStuY = App.stuYear.bind(App),
          oStuZ = App.stuSize.bind(App), oStuP = App.stuPage.bind(App);
    App.stuSearch = function (v) { if (!live) return oStuS(v); STUQ = v || ''; stuAsk(true); };
    App.stuStatus = function (v) { if (!live) return oStuF(v); STUST = v || ''; stuAsk(true); };
    App.stuFaculty = function (v) { if (!live) return oStuC(v); STUFAC = v || ''; stuAsk(true); };
    App.stuYear = function (v) { if (!live) return oStuY(v); STUYEAR = v || ''; stuAsk(true); };
    App.stuSize   = function (v) { if (!live) return oStuZ(v); STUSZ = +(v || 25); STUPG = 1; stuFetch(); };
    App.stuPage   = function (d) {
      if (!live) return oStuP(d);
      const np = Math.max(1, STUPG + d);
      if (STU && np > STU.pages) return;
      STUPG = np; stuFetch();
    };

    /* ---------- شريط شاشة حسابات اللوحة + الكتابة على users (للأدمن بس) ---------- */
    const oAdmS = App.admSearch.bind(App), oAdmR = App.admRole.bind(App), oAdmT = App.admStatus.bind(App),
          oAdmN = App.admNew.bind(App), oAdmE = App.admEdit.bind(App), oAdmC = App.admFormReset.bind(App),
          oAdmU = App.admToggle.bind(App), oAdmD = App.admDelete.bind(App), oAdmF = App.admRefresh.bind(App),
          oAdmX = App.admClose.bind(App);
    App.admSearch  = function (v) { if (!live) return oAdmS(v); ADMQ = v || ''; admAsk(); };
    App.admRole    = function (v) { if (!live) return oAdmR(v); ADMROLE = v || ''; admFetch(); };
    App.admStatus  = function (v) { if (!live) return oAdmT(v); ADMST = v || ''; admFetch(); };
    App.admRefresh = function () {
      if (!live) return oAdmF();
      admFetch();
      App.toast('info', 'القائمة اتقريت ✓', '<span class="en">users + api_tokens + login_attempts</span> — من غير ما تعيد تحميل الصفحة');
    };
    App.admNew       = function () { admEditId = 0; return oAdmN(); };
    App.admFormReset = function () { admEditId = 0; return oAdmC(); };
    App.admClose     = function () { admEditId = 0; return oAdmX(); };
    App.admEdit = function (row) {
      if (!live) return oAdmE(row);
      admEditId = +((row && row.dataset.aid) || 0);
      oAdmE(row);
      const inp = $$('input', $('#modal-admin'))[3]; if (inp) inp.value = '';
    };
    /* «تعطيل/تفعيل» — UPDATE على users.status وفصل الجلسات من api_tokens */
    App.admToggle = async function (row) {
      if (!live || !row) return oAdmU(row);
      const id = +((row && row.dataset.aid) || 0); if (!id) return oAdmU(row);
      const to = (row.dataset.st || 'active') === 'disabled' ? 'active' : 'disabled';
      const d = await post('edit_admin', { id, status: to }, 'modal-admin', true);
      if (!d) return;
      admEditId = 0;
      App.toast('success', to === 'disabled' ? 'الحساب اتعطل ✓' : 'الحساب اتفعّل ✓',
        `UPDATE users SET status='<span class="en">${to}</span>' لـ ${esc(d.name)} — ${d.revoked ? `وفصل ${d.revoked} جلسة من <span class="en">api_tokens</span>` : 'جلساته سليمة'} • موثّق في Audit Log (R17)`);
      admFetch();
    };
    /* «حذف» — مودال التأكيد، وبعدين delete_admin (بيفصل التوكنات ويسافر الروابط الأول) */
    App.admDelete = function (row) {
      if (!live || !row) return oAdmD(row);
      const id = +((row && row.dataset.aid) || 0); if (!id) return oAdmD(row);
      delTarget = { entity: 'admin', key: id, name: cell(row, 0).replace(/\s*انت\s*$/, '').trim() };
      const txt = $('#confirm-text');
      if (txt) txt.innerHTML = `هل أنت متأكد من حذف حساب اللوحة <b>${esc(delTarget.name)}</b>؟`;
      App.openModal('modal-confirm');
    };

    /* زر «تعطيل»/«متوقفة» — السياق من الصف الحقيقي (حسابات اللوحة ليها App.admToggle) */
    document.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const txt = b.textContent.trim();
      const row = b.closest('tbody tr'); if (!row) return;
      if (row.closest('#admins-tbl')) return;
      if (txt === 'تعطيل') disableTarget(row);
      if (txt === 'متوقفة') {
        const name = row.firstElementChild.textContent.trim().replace(/^#/, '');
        post('set_status', { entity: 'bus', name, status: 'inactive', reason: 'توقيف من الأدمن' });
      }
    });
  }

  /* ---------- تحديث حي (إشعارات + رسائل) كل 45 ثانية ---------- */
  let pollTimer = null;
  async function pollLive() {
    if (!live || !token()) return;
    try {
      const r = await fetch(EP + 'notifications', { cache: 'no-store', headers: authH() });
      const j = await r.json();
      if (!j.ok || !D) return;
      const changed = JSON.stringify(j.data) !== JSON.stringify(D.notifications);
      D.notifications = j.data;
      if (changed) renderNotifications();
      const onMsg = $('#screen-messages') && $('#screen-messages').classList.contains('active');
      if (onMsg) {
        const rm = await fetch(EP + 'messages', { cache: 'no-store', headers: authH() });
        const jm = await rm.json();
        if (jm.ok) { D.messages = jm.data; renderMessages(); }
      }
    } catch (e) {}
  }
  function setupPoll() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
    if ((localStorage.getItem('um-autorefresh') || '1') === '0') return;
    pollTimer = setInterval(pollLive, 45000);
  }

  /* ---------- إقلاع ---------- */
  function init() {
    hookWrites();
    bindCourseSchedule();
    loadProjectHgbExperiment();
    if (token()) { load().then(whoAmI); }   // الدخول بيفتح الشاشات — والدور يحدد ظهور شاشة الحسابات
    checkHealth();                       // فحص عام — حتى لو المستخدم لسه ما دخلش
    setupPoll();
    const ar = $('#set-autorefresh');
    if (ar) ar.checked = (localStorage.getItem('um-autorefresh') || '1') !== '0';
  }
  document.addEventListener('DOMContentLoaded', init);

  return { load, post, refresh: load, courseSchedule: loadCourseSchedule, addCourseSchedule, openCourseEntry, cancelCourseEntry, deleteCourseSchedule, confirmDeleteCourseSchedule, isLive: () => live, data: () => D, poll: setupPoll,
    ep: EP, auth: authH, getToken: token,
    ignore: id => {
      App.toast('info', 'تم التجاهل', 'الطلب اتقفل بدون إجراء — اتسجل في Audit Log ✓');
      if (live) post('log', { action: 'تجاهل طلب «الباص فاتني» (إشعار ' + id + ')', meta: 'اتقفل بدون إجراء', result: 'MODIFY' }, null, true);
    } };
})();
