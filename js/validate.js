/* ============================================================
   UniMove AI — طبقة التحقق من الحقول (Validation)
   نفس قواعد السيرفر (api/index.php) بالظبط: الغلط يبان تحت
   الحقل قبل ما الطلب يتبعت — والسيرفر بيرفض تاني بـ 422.
   ============================================================ */
const Vals = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const ico = (id, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const ICO = { ok: ico('um-check') + ' ', x: ico('um-x') + ' ', warn: ico('um-alert') + ' ' };  const dg = s => String(s || '').replace(/[^0-9]/g, '');
  const lead = s => { const m = String(s || '').match(/\d+/); return m ? +m[0] : NaN; };   // «44 مقعدًا — شبكة 6×8» → 44
  const money = s => parseFloat(String(s || '').replace(/[^0-9.]/g, '')) || 0;
  const words = s => String(s || '').trim().split(/\s+/u).filter(Boolean).length;
  const EG = /^01[0125]\d{8}$/;
  const EN_MESSAGES = {
    'اكتب الاسم الرباعي — 3 أسماء على الأقل': 'Enter the full name (at least 3 words).',
    'اكتب الاسم الثنائي أو الرباعي': 'Enter at least a first and last name.',
    'الاسم ما ينفعش يكون فيه أرقام': 'Names cannot contain numbers.',
    'موبايل مصري صحيح: 010 / 011 / 012 / 015 — 11 رقم': 'Enter a valid 11-digit Egyptian mobile number.',
    'بريد مش جامعي — لازم ينتهي بـ .edu.eg': 'Use a valid university email ending in .edu.eg.',
    'صيغة الرخصة: حرفين ثم شرطة ثم 6 - 9 أرقام': 'Use 1–3 Latin letters followed by 6–9 digits.',
    'الميعاد بصيغة 24 ساعة — مثال 07:30': 'Enter the time in 24-hour format, for example 07:30.',
    'رقم الحافلة مطلوب': 'Bus number is required.',
    'الرقم بالأرقام بس — من 2 لـ 4 خانات': 'Use 2–4 digits for the bus number.',
    'رقم الحافلة يبدأ من 101 فوق': 'Bus numbers must be 101 or higher.',
    'رقم غير مستخدم — السيرفر بيتأكد': 'This number is available; the server will confirm it.',
    'اللوحة مطلوبة': 'License plate is required.',
    'اللوحة قصيرة — اكتبها كاملة': 'Enter the complete license plate.',
    'اللوحة مسجلة': 'License plate is registered.',
    'السعة لازم تكون 28 أو 44 أو 50 — مطابقة لشبكة المقاعد': 'Capacity must be 28, 44, or 50 to match the seat layout.',
    'السعة مطابقة شبكة المقاعد': 'Capacity matches the seat layout.',
    'كود الخط مطلوب': 'Route code is required.',
    'الصيغة: RT-XXXX-UNI (لاتيني، بدون مسافات)': 'Use RT-XXXX-UNI format with Latin letters and no spaces.',
    'صيغة الكود صحيحة': 'Route code format is valid.',
    'ميعاد داخل اليوم': 'Enter a time within the day.',
    'التسعيرة مطلوبة': 'Fare is required.',
    'التسعيرة بين 1 و 200 جنيه': 'Fare must be between EGP 1 and EGP 200.',
    'تسعيرة في المسموح': 'Fare is within the allowed range.',
    'اسم المحطة مطلوب': 'Stop name is required.',
    'اسم المحطة قصير — 3 حروف على الأقل': 'Stop name must be at least 3 characters.',
    'المحطة جاهزة للإضافة': 'Stop is ready to be added.',
    'اسم السائق مطلوب': 'Driver name is required.',
    'اسم كامل': 'Enter a complete name.',
    'رقم الهاتف مطلوب — عليه بيانات التفعيل SMS': 'Phone number is required for SMS activation.',
    'رقم صالح لـ SMS': 'Phone number can receive SMS.',
    'رقم الرخصة مطلوب': 'License number is required.',
    'صيغة الرخصة صحيحة': 'License number format is valid.',
    'تاريخ انتهاء الرخصة مطلوب': 'License expiry date is required.',
    'التاريخ مقروء؟ — صيغة MM/YYYY أو YYYY-MM-DD': 'Use MM/YYYY or YYYY-MM-DD for the expiry date.',
    'الرخصة منتهية — الرفض تلقائي (R16)': 'The license has expired and cannot be accepted.',
    'الرخصة بتنتهي في أقل من 6 شهور — مطلوبة سارية': 'The license must remain valid for at least 6 months.',
    'سارية — أكتر من 6 شهور': 'License remains valid for more than 6 months.',
    'حافلة موجودة في الأسطول': 'Select a bus in the fleet.',
    'الحافلة لازم تكون من الأسطول': 'Select a bus that belongs to the fleet.',
    'اسم الطالب مطلوب': 'Student name is required.',
    'البريد الجامعي مطلوب — عليه OTP': 'University email is required for OTP verification.',
    'نطاق معتمد — السيرفر بيتأكد من التكرار': 'Email domain is accepted; the server will check for duplicates.',
    'رقم الهاتف مطلوب': 'Phone number is required.',
    'رقم صالح': 'Phone number is valid.',
    'اسم المستخدم مطلوب': 'User name is required.',
    'البريد المؤسسي مطلوب — عليه الدخول للوحة': 'An organization email is required to access the dashboard.',
    'نطاق مؤسسي — السيرفر بيتأكد من التكرار': 'Organization email domain is accepted; the server will check for duplicates.',
    'حساب مؤسسي فقط — @unimove-ai.com': 'Use an @unimove-ai.com organization account.',
    'كلمة المرور 8 أحرف على الأقل — أو سيّبها فاضية تتبعت كدعوة': 'Use at least 8 characters, or leave it blank to send an invitation.',
    'طول كافي — بتتخزن bcrypt': 'Password length is valid.',
    'الصلاحية: ADMIN / PLANNER / ANALYST بس': 'Choose ADMIN, PLANNER, or ANALYST.',
    'الحالة: نشِط / دعوة في الانتظار / معطّل': 'Choose Active, Invited, or Disabled.',
    'حالة معروفة': 'Status is valid.',
    'RBAC': 'Role is valid.',
    'اكتب الاسم أو البيان المعدَّل': 'Enter the field name or updated information.',
    'القيمة الجديدة مطلوبة': 'The new value is required.',
    'تم التحقق': 'Validated.',
    'عنوان الرسالة مطلوب': 'Message title is required.',
    'العنوان قصير — 3 حروف على الأقل': 'Title must be at least 3 characters.',
    'عنوان جاهز للبث': 'Title is ready to send.',
    'نص الرسالة مطلوب': 'Message body is required.',
    'النص قصير — اكتب 5 حروف على الأقل': 'Message must be at least 5 characters.',
    'نص جاهز': 'Message is ready to send.',
    'اختار الرحلة اللي هيوصلها البث': 'Select the trip that should receive the message.',
    'البريد الجامعي للطالب — مثال student.1@stu.asu.edu.eg': 'Enter the student’s university email, for example student.1@stu.asu.edu.eg.',
    'البريد مطلوب': 'Email is required.',
    'كلمة المرور مطلوبة': 'Password is required.',
    'كلمة المرور أقل من 8 أحرف': 'Password must be at least 8 characters.',
    'علّق الاختيارين واكتب «تعطيل» للتأكيد': 'Check both boxes and type “تعطيل” to confirm.',
    'التأكيد جاهز': 'Confirmation is ready.',
    'لسه محتاج تعليق الاختيارين فوق': 'Check both boxes above to continue.',
    'التأكيد ناقص': 'Confirmation is incomplete.',
    'التعطيل خطوة خطرة — لازم الاختيارين + كلمة التأكيد (R16)': 'For safety, check both boxes and enter the confirmation word.',
    'النشر متعطل': 'Publishing is blocked.',
    'في رحلة ناقصة مواعيد محطاتها — اكملها الأول (R11)': 'Complete the missing stop times before publishing.',
    'النموذج فيه': 'The form contains invalid fields.',
    'البيانات مرفوضة — صحح المعلّم بالأحمر قبل الحفظ': 'Correct the fields marked in red before saving.',
    'نوع الشيت مطلوب': 'Choose the student group before uploading the sheet.',
    'اختار ملف الشيت': 'Choose an Excel or CSV file first.',
    'تعذرت معاينة الشيت': 'Could not preview the spreadsheet.',
    'المعاينة غير موجودة': 'Upload and review the spreadsheet before saving.',
    'لم يتم حفظ الشيت': 'The spreadsheet was not saved.',
    'تعذر تحديث البريد': 'Could not update the email address.',
    'العنوان ناقص': 'Message title is missing.',
    'النص ناقص': 'Message body is missing.',
    'البريد ناقص': 'Email address is missing.',
    'اكتب بريدك المؤسسي (@unimove-ai.com) الأول — الطلب بيتسجل عليه': 'Enter your @unimove-ai.com email first.',
    'قاعدة البيانات مش متصلة': 'Database is not connected.',
    'لا توجد مواعيد': 'No class sessions were added.',
    'الدخول مرفوض': 'Login was rejected.',
    'لم يُحذف من قاعدة البيانات': 'The record could not be deleted.',
    'لم يُحفظ في قاعدة البيانات': 'The record could not be saved.',
    'رفض السيرفر': 'Server rejected the request.',
    'تعذر حذف المحاضرة': 'Could not delete the class session.',
    'بريد مش جامعي': 'Invalid university email.',
    'اختر كلية صحيحة': 'Choose a valid faculty.',
    'اختر فرقة دراسية صحيحة': 'Choose a valid study level.',
    'اختر فصلًا دراسيًا صحيحًا': 'Choose a valid semester.',
    'السنة الجامعية يجب أن تكون مثل 2026-2027': 'Enter the academic year as YYYY-YYYY, for example 2026-2027.',
    'أضف موعدًا واحدًا على الأقل للمادة': 'Add at least one class session.',
    'بيانات الموعد غير صحيحة': 'Enter valid class session details.',
    'وقت البداية غير صحيح': 'Enter a valid start time.',
    'وقت النهاية غير صحيح': 'Enter a valid end time.',
    'وقت نهاية المحاضرة يجب أن يكون بعد وقت بدايتها': 'End time must be after start time.',
    'القاعة مطلوبة': 'Classroom is required.',
    'المبنى أو المكان مطلوب': 'Building or location is required.',
    'معرّف المحاضرة غير صحيح': 'Class session ID is invalid.',
    'بيانات الدخول غير صحيحة': 'The login details are invalid.',
    'كلمة المرور غير صحيحة': 'Password is incorrect.',
    'البريد الجامعي أو رقم الموبايل مطلوب': 'University email or mobile number is required.',
    'الصيغة المطلوبة: RT-XXXX-UNI (لاتيني، بدون مسافات)': 'Use RT-XXXX-UNI format with Latin letters and no spaces.',
    'الاسم مطلوب': 'Name is required.',
    'الرخصة بتنتهي في أقل من 6 شهور — مطلوبة واحدة سارية': 'The license must remain valid for at least 6 months.',
    'بريد مش جامعي — لازم ينتهي بـ .edu.eg أو @delta.com': 'Use a valid university email or an address ending in @delta.com.',
    'الرقم الجامعي مطلوب': 'Student ID is required.',
    'الاسم لازم يكون كلمتين على الأقل وبدون أرقام': 'Name must contain at least two words and no numbers.',
    'البريد لازم يكون بالصيغة name_name@delta.com': 'Use the format name_name@delta.com.',
    'التعطيل لازم له سبب — بيتسجل في Audit Log (R16)': 'A reason is required to disable this account.',
    'كود غير صالح — لازم يبدأ بـ UM ويتكوّن من 5 أجزاء': 'Invalid code. It must start with UM and contain 5 parts.',
    'السعة مطلوبة': 'Capacity is required.',
    'الاسم/الرقم مطلوب': 'Name or ID is required.',
    'معرّف الرسالة مطلوب': 'Message ID is required.',
    'رقم الحجز مطلوب': 'Booking number is required.',
    'الترتيب لازم يغطي كل محطات الخط': 'The order must include every stop on the route.',
    'اليوم لازم بين السبت والجمعة': 'Choose a day from Saturday through Friday.',
    'مطلوب user (id أو اسم أو بريد أو رقم)': 'Provide a user ID, name, email, or phone number.',
    'في بيانات ناقصة — صحح الحقول المعلّمة': 'Some information is missing. Correct the highlighted fields.'
  };

  const htmlSafe = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  function englishFor(text) {
    if (EN_MESSAGES[text]) return EN_MESSAGES[text];
    const count = text.match(/^النموذج فيه (\d+) حقل$/);
    if (count) return `The form has ${count[1]} invalid field${count[1] === '1' ? '' : 's'}.`;
    return null;
  }
  function dual(message, fallback) {
    const source = String(message == null ? '' : message);
    const icon = source.match(/^(<svg\b[\s\S]*?<\/svg>\s*)/i);
    const prefix = icon ? icon[1] : '';
    const text = source.slice(prefix.length).trim();
    const english = englishFor(text) || fallback;
    if (!english) return source;
    const translated = /<[^>]+>/.test(text)
      ? `${text}<span class="validation-secondary en" dir="ltr">${htmlSafe(english)}</span>`
      : `<span class="validation-primary" dir="rtl">${htmlSafe(text)}</span><span class="validation-secondary en" dir="ltr">${htmlSafe(english)}</span>`;
    return `${prefix}<span class="validation-copy">${translated}</span>`;
  }

  /* تاريخ الرخصة: MM/YYYY أو MM / YYYY أو YYYY-MM-DD → milliseconds */
  const licTs = v => {
    const s = String(v || '').trim(); if (!s) return null;
    const m = s.match(/^(\d{1,2})\s*[\/\-]\s*(\d{4})$/);
    if (m) return new Date(+m[2], +m[1] - 1, 1).getTime();
    const t = Date.parse(s);
    return isNaN(t) ? null : t;
  };
  const plus6 = () => { const d = new Date(); d.setMonth(d.getMonth() + 6); return d.getTime(); };

  /* ---------- قواعد جاهزة ---------- */
  const R = {
    name3: [v => words(v) >= 3, 'اكتب الاسم الرباعي — 3 أسماء على الأقل'],
    name2: [v => words(v) >= 2, 'اكتب الاسم الثنائي أو الرباعي'],
    noDigits: [v => !/\d/.test(v), 'الاسم ما ينفعش يكون فيه أرقام'],
    phone: [v => EG.test(dg(v)), 'موبايل مصري صحيح: 010 / 011 / 012 / 015 — 11 رقم'],
    email: [v => /^[a-z0-9._-]+@[a-z0-9.-]+\.(edu\.eg|unimove-ai\.com)$/i.test(String(v).trim()), 'بريد مش جامعي — لازم ينتهي بـ .edu.eg'],
    license: [v => /^[A-Za-z]{1,3}-?\d{6,9}$/.test(String(v).trim()), 'صيغة الرخصة: حرفين ثم شرطة ثم 6 - 9 أرقام'],
    time: [v => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v).trim()), 'الميعاد بصيغة 24 ساعة — مثال 07:30'],
  };
  const req = m => [v => String(v).trim() !== '', m];

  /* ---------- الحقول: (input|select) بالترتيب نفس النموذج ---------- */
  const BOXES = {
    'modal-bus': { label: 'بيانات الحافلة', fields: [
      { t: 'i', k: 0, key: 'code', rules: [req('رقم الحافلة مطلوب'), [v => /^\d{2,4}$/.test(dg(v)), 'الرقم بالأرقام بس — من 2 لـ 4 خانات'],
        [v => +dg(v) > 100, 'رقم الحافلة يبدأ من 101 فوق']], ok: 'رقم غير مستخدم — السيرفر بيتأكد' },
      { t: 'i', k: 1, key: 'plate', rules: [req('اللوحة مطلوبة'), [v => v.trim().length >= 4, 'اللوحة قصيرة — اكتبها كاملة']], ok: 'اللوحة مسجلة' },
      { t: 's', k: 0, key: 'capacity', rules: [[v => [28, 44, 50].includes(lead(v)), 'السعة لازم تكون 28 أو 44 أو 50 — مطابقة لشبكة المقاعد']], ok: 'السعة مطابقة شبكة المقاعد' },
    ] },

    'modal-route': { label: 'بيانات الخط', fields: [
      { t: 'i', k: 0, key: 'code', rules: [req('كود الخط مطلوب'),
        [v => /^RT-[A-Z0-9]{2,6}-[A-Z0-9]{2,6}$/.test(v.trim().toUpperCase()), 'الصيغة: RT-XXXX-UNI (لاتيني، بدون مسافات)']],
        ok: 'صيغة الكود صحيحة' },
      { t: 'i', k: 1, key: 'start_time', opt: 1, rules: [R.time], ok: 'ميعاد داخل اليوم' },
      { t: 'i', k: 2, key: 'price', rules: [req('التسعيرة مطلوبة'),
        [v => money(v) >= 1 && money(v) <= 200, 'التسعيرة بين 1 و 200 جنيه']], ok: 'تسعيرة في المسموح' },
    ] },

    'modal-stop': { label: 'بيانات المحطة', fields: [
      { t: 'i', k: 0, key: 'name', rules: [req('اسم المحطة مطلوب'), [v => v.trim().length >= 3, 'اسم المحطة قصير — 3 حروف على الأقل']],
        ok: 'المحطة جاهزة للإضافة' },
    ] },

    'modal-driver': { label: 'بيانات السائق', fields: [
      { t: 'i', k: 0, key: 'name', rules: [req('اسم السائق مطلوب'), R.name3, R.noDigits], ok: 'اسم كامل' },
      { t: 'i', k: 1, key: 'phone', rules: [req('رقم الهاتف مطلوب — عليه بيانات التفعيل SMS'), R.phone], ok: 'رقم صالح لـ SMS' },
      { t: 'i', k: 2, key: 'license_no', rules: [req('رقم الرخصة مطلوب'), R.license], ok: 'صيغة الرخصة صحيحة' },
      { t: 'i', k: 3, key: 'license_expiry', rules: [req('تاريخ انتهاء الرخصة مطلوب'),
        [v => licTs(v) !== null, 'التاريخ مقروء؟ — صيغة MM/YYYY أو YYYY-MM-DD'],
        [v => licTs(v) > Date.now(), 'الرخصة منتهية — الرفض تلقائي (R16)'],
        [v => licTs(v) >= plus6(), 'الرخصة بتنتهي في أقل من 6 شهور — مطلوبة سارية']],
        ok: 'سارية — أكتر من 6 شهور' },
      { t: 's', k: 0, key: 'bus', rules: [[v => isNaN(lead(v)) || lead(v) >= 100, 'الحافلة لازم تكون من الأسطول']], ok: 'حافلة موجودة في الأسطول' },
    ] },

    'inline-driver': { same: 'modal-driver' },

    'modal-student': { label: 'بيانات الطالب', fields: [
      { t: 'i', k: 0, key: 'name', rules: [req('اسم الطالب مطلوب'), R.name2, R.noDigits], ok: 'اسم كامل' },
      { t: 'i', k: 1, key: 'email', rules: [req('البريد الجامعي مطلوب — عليه OTP'), R.email], ok: 'نطاق معتمد — السيرفر بيتأكد من التكرار' },
      { t: 'i', k: 2, key: 'phone', rules: [req('رقم الهاتف مطلوب'), R.phone], ok: 'رقم صالح' },
    ] },

    'inline-student': { same: 'modal-student' },

    /* حسابات اللوحة — نفس قواعد act_add_admin / act_edit_admin في السيرفر */
    'modal-admin': { label: 'بيانات حساب اللوحة', fields: [
      { t: 'i', k: 0, key: 'name', rules: [req('اسم المستخدم مطلوب'), R.name2, R.noDigits], ok: 'اسم كامل' },
      { t: 'i', k: 1, key: 'email', rules: [req('البريد المؤسسي مطلوب — عليه الدخول للوحة'),
        [v => /^[^@\s]+@unimove-ai\.com$/i.test(String(v).trim()), 'حساب مؤسسي فقط — @unimove-ai.com']],
        ok: 'نطاق مؤسسي — السيرفر بيتأكد من التكرار' },
      { t: 'i', k: 2, key: 'phone', opt: 1, rules: [R.phone], ok: 'رقم صالح' },
      { t: 'i', k: 3, key: 'password', opt: 1,
        rules: [[v => String(v).length >= 8, 'كلمة المرور 8 أحرف على الأقل — أو سيّبها فاضية تتبعت كدعوة']],
        ok: 'طول كافي — بتتخزن bcrypt' },
      { t: 's', k: 0, key: 'role', rules: [[v => ['ADMIN', 'PLANNER', 'ANALYST'].includes(String(v).trim().toUpperCase()),
        'الصلاحية: ADMIN / PLANNER / ANALYST بس']], ok: 'RBAC' },
      { t: 's', k: 1, key: 'status', rules: [[v => ['active', 'invited', 'disabled'].includes(String(v).trim()),
        'الحالة: نشِط / دعوة في الانتظار / معطّل']], ok: 'حالة معروفة' },
    ] },

    'inline-admin': { same: 'modal-admin' },

    'modal-edit': { label: 'التعديل', fields: [
      { t: 'i', k: 0, key: 'key', rules: [req('اكتب الاسم أو البيان المعدَّل')], ok: 'تم التحقق' },
      { t: 'i', k: 1, key: 'value', rules: [req('القيمة الجديدة مطلوبة')], ok: 'تم التحقق' },
    ] },

    /* شاشة الرسائل — نفس مفاتيح السيرفر في send_message */
    'msg-compose': { label: 'الرسالة', fields: [
      { sel: '#msg-title', key: 'title', rules: [req('عنوان الرسالة مطلوب'),
        [v => v.trim().length >= 3, 'العنوان قصير — 3 حروف على الأقل']], ok: 'عنوان جاهز للبث' },
      { sel: '#msg-body', key: 'body', rules: [req('نص الرسالة مطلوب'),
        [v => v.trim().length >= 5, 'النص قصير — اكتب 5 حروف على الأقل']], ok: 'نص جاهز' },
      { sel: '#msg-trip', key: 'audience_ref', opt: 1,
        rules: [[v => $('#msg-aud')?.value !== 'trip' || /\d{2,4}/.test(v), 'اختار الرحلة اللي هيوصلها البث']] },
      { sel: '#msg-student', key: 'student', opt: 1,
        rules: [[v => $('#msg-aud')?.value !== 'student' || /^[a-z0-9._-]+@[a-z0-9.-]+\.edu\.eg$/i.test(v.trim()),
                 'البريد الجامعي للطالب — مثال student.1@stu.asu.edu.eg']] },
    ] },

    'login': { label: 'دخول', fields: [
      { sel: '#login-email', key: 'email', rules: [req('البريد مطلوب'),
        [v => /^[^@\s]+@unimove-ai\.com$/i.test(String(v).trim()), 'حساب مؤسسي فقط — @unimove-ai.com']], ok: 'تم التحقق' },
      { sel: '#login-pass', key: 'password', rules: [req('كلمة المرور مطلوبة'), [v => v.length >= 8, 'كلمة المرور أقل من 8 أحرف']], ok: 'تم التحقق' },
    ] },
  };

  /* ---------- أدوات الرسم على الحقل ---------- */
  const el = (box, f) => f.sel ? $(f.sel) : $$(f.t === 's' ? 'select' : 'input', $('#' + box))[f.k];
  const value = (box, f) => { const e = el(box, f); return e ? String(e.value || '') : ''; };

  function paint(box, f, msg, cls) {
    const e = el(box, f); if (!e) return;
    const fld = e.closest('.field'); if (!fld) return;
    fld.classList.remove('ok', 'err', 'warn');
    let h = $$('.hint', fld).pop();
    if (!h) { h = document.createElement('span'); h.className = 'hint'; h.setAttribute('role', 'status'); fld.appendChild(h); }
    if (msg === null) {                       // رجّع الحالة الأصلية
      const wasOk = h.dataset.orig !== undefined;
      fld.classList.remove('err', 'warn');
      if (!wasOk) { h.remove(); }
      return;
    }
    fld.classList.add(cls);
    h.classList.remove('ok', 'err', 'warn'); h.classList.add(cls);
    if (h.dataset.orig === undefined) h.dataset.orig = h.innerHTML;
    h.innerHTML = dual(msg, cls === 'ok'
      ? 'Value accepted.'
      : 'Please correct this field and try again.');
    const s = $('.suffix', fld);
    if (s && !s.id) s.className = 'suffix' + (cls === 'ok' ? ' ok' : cls === 'err' ? ' err' : ' warn');
  }

  function testOne(box, f) {
    const v = value(box, f);
    if (f.opt && !v.trim()) return null;
    for (const [fn, msg] of f.rules) { if (!fn(v)) return msg; }
    return null;
  }

  function fieldCheck(box, f, quiet) {
    const bad = testOne(box, f);
    if (bad) { paint(box, f, ICO.x + bad, 'err'); return false; }
    if (!quiet) paint(box, f, f.ok ? ICO.ok + f.ok : null, value(box, f).trim() ? 'ok' : null);
    if (!value(box, f).trim() && f.opt) paint(box, f, null, null);
    return true;
  }

  const fieldsOf = id => {
    const b = BOXES[id]; if (!b) return null;
    return b.same ? fieldsOf(b.same) : b.fields;
  };

  /* ---------- فحص النموذج كامل ---------- */
  function check(box) {
    const fs = fieldsOf(box);
    if (!fs) return true;
    let first = null, bad = 0;
    fs.forEach(f => {
      const ok = testOne(box, f) === null;
      paint(box, f, ok ? (value(box, f).trim() ? ICO.ok + (f.ok || 'تم التحقق') : null) : ICO.x + testOne(box, f), ok ? 'ok' : 'err');
      if (!ok) { bad++; if (!first) first = el(box, f); }
    });
    if (bad) {
      if (first) { first.focus({ preventScroll: false }); first.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      App.toast('error', `النموذج فيه ${bad} حقل`, 'البيانات مرفوضة — صحح المعلّم بالأحمر قبل الحفظ');
      return false;
    }
    return gate(box);
  }

  /* بوابات خاصة مش حقول */
  function gate(box) {
    if (box === 'modal-disable') {
      const ok = $('#dis-1')?.checked && $('#dis-2')?.checked && $('#dis-word')?.value.trim() === 'تعطيل';
      if (!ok) {
        paint(box, { sel: '#dis-word' }, ICO.x + 'علّق الاختيارين واكتب «تعطيل» للتأكيد', 'err');
        App.toast('error', 'التأكيد ناقص', 'التعطيل خطوة خطرة — لازم الاختيارين + كلمة التأكيد (R16)');
        return false;
      }
    }
    if (box === 'modal-publish' && $('#pub-btn')?.classList.contains('disabled')) {
      App.toast('error', 'النشر متعطل', 'في رحلة ناقصة مواعيد محطاتها — اكملها الأول (R11)');
      return false;
    }
    return true;
  }

  /* ---------- أخطاء السيرفر (422) على الحقول ---------- */
  function paintErrors(box, errors) {
    const fs = fieldsOf(box) || [];
    Object.keys(errors || {}).forEach(key => {
      const f = fs.find(x => x.key === key);
      if (f) paint(box, f, ICO.x + errors[key], 'err');
      else App.toast('error', 'رفض السيرفر', `${key}: ${errors[key]}`);
    });
  }

  function clear(box) {
    (fieldsOf(box) || []).forEach(f => {
      const e = el(box, f); const fld = e && e.closest('.field');
      if (!fld) return;
      const h = $$('.hint', fld).pop();
      if (h && h.dataset.orig !== undefined) { h.innerHTML = h.dataset.orig; delete h.dataset.orig; }
      fld.classList.remove('err', 'warn');
    });
  }

  /* ---------- التحقق الحي ---------- */
  function boxOf(node) {
    const m = node.closest ? node.closest('.modal-back') : null;
    if (m && BOXES[m.id]) return m.id;
    if (node.closest && node.closest('#msg-compose')) return 'msg-compose';
    if (node.closest && node.closest('#login-view')) return 'login';
    return null;
  }
  function live(type, capture) {
    document.addEventListener(type, e => {
      const t = e.target; if (!t || !t.matches || !t.matches('input, select, textarea')) return;
      const box = boxOf(t); if (!box) return;
      const f = (fieldsOf(box) || []).find(x => el(box, x) === t);
      if (!f) return;
      if (!t.value.trim()) { paint(box, f, null, null); return; }
      fieldCheck(box, f, false);
    }, !!capture);
  }
  live('input'); live('change'); live('blur', true);

  /* كلمة التأكيد في مودال التعطيل */
  document.addEventListener('input', e => {
    if (e.target.id === 'dis-word') {
      const f = { sel: '#dis-word' };
      if (e.target.value.trim() && e.target.value.trim() !== 'تعطيل') paint('modal-disable', f, ICO.x + 'اكتب «تعطيل» بالظبط', 'err');
      else if ($('#dis-1')?.checked && $('#dis-2')?.checked) paint('modal-disable', f, ICO.ok + 'التأكيد جاهز', 'ok');
      else paint('modal-disable', f, ICO.warn + 'لسه محتاج تعليق الاختيارين فوق', 'warn');
    }
  });

  window.UniMoveValidation = { dual };
  return { check, paintErrors, clear, has: id => !!fieldsOf(id), boxes: Object.keys(BOXES) };
})();
