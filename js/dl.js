/* ============================================================
   UniMove AI — التنزيل الحقيقي: تقرير PDF (صفحة A4 للطباعة) + إكسل/CSV من القاعدة
   كل شاشة ليها شريط أزرار فوق: 🖨 تقرير PDF • 📊 إكسل • ⬇ CSV
   ============================================================ */
const DL = (() => {
  const $  = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const ico = (id, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const live = () => typeof API !== 'undefined' && API.isLive && API.isLive();

  /* الشاشات اللي وراها جداول في القاعدة — زرار الإكسل بيشتغل عليها بس */
  const SHEETS = {
    overview: 'رحلات اليوم وحجوزات الأسبوع', schedule: 'جدول المحطات والخطوط والرحلات',
    attendance: 'الحضور الفعلي ومواعيد الصعود', buses: 'الأسطول والخطوط',
    drivers: 'بيانات السائقين والرخص', students: 'قائمة الطلبة كاملة (1,240)',
    admins: 'حسابات اللوحة وسجل التدقيق', analytics: 'مقاييس النماذج وتوقعات الطلب',
    fleet: 'تعيين الحافلات وخطة الحلّال', notifications: 'الإشعارات والرسائل',
    messages: 'سجل الرسائل وحالة القراءة'
  };
  const PAGINATED = { students: 'الجدول منوّه — التقرير بيطبع الصفحة الظاهرة، والقائمة الكاملة (1,240 طالب) في ملف الإكسل.' };

  const current = () => ($('#app-view .screen.active') || {}).id ? $('#app-view .screen.active').id.replace('screen-', '') : 'overview';
  const pad = n => String(n).padStart(2, '0');
  const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  /* ---------- 1) شريط الأزرار في كل شاشة ---------- */
  function bars() {
    $$('section.screen').forEach(sec => {
      if (sec.querySelector('.dl-bar')) return;
      const name = sec.id.replace('screen-', '');
      const has = !!SHEETS[name];
      const bar = document.createElement('div');
      bar.className = 'dl-bar';
      bar.innerHTML =
        '<span class="dl-lbl">تنزيل:</span>' +
        `<button class="btn pdf" onclick="DL.report('${name}')">${ico('um-print')} تقرير PDF</button>` +
        (has
          ? `<button class="btn btn-ghost" onclick="DL.file('${name}','xlsx')" title="${esc(SHEETS[name])}">${ico('um-chart')} إكسل (.xlsx)</button>` +
            `<button class="btn btn-ghost" onclick="DL.file('${name}','csv')" title="نفس الجدول بصيغة CSV">${ico('um-download')} CSV</button>` +
            `<span class="note">${esc(SHEETS[name])} — من قاعدة البيانات</span>`
          : '<span class="note">دي شاشة عرض — متوفر تقرير PDF بس</span>');
      const head = sec.querySelector('.split-head');
      if (head) head.insertAdjacentElement('afterend', bar); else sec.prepend(bar);
    });
  }

  /* ---------- 2) تنزيل إكسل / CSV من الـ API ---------- */
  async function file(name, fmt) {
    name = name || current(); fmt = fmt || 'xlsx';
    if (!SHEETS[name]) { App.toast('warn', 'مفيش جدول للشاشة دي', 'الشاشة دي عرض بس — اتقرير PDF المتاح ليها'); return; }
    if (!live()) return offlineFile(name, fmt);

    const bar = $(`#screen-${name} .dl-bar`); if (bar) bar.classList.add('busy');
    try {
      const res = await fetch(API.ep + 'export&screen=' + encodeURIComponent(name) + '&fmt=' + fmt,
                              { headers: API.auth(), credentials: 'same-origin' });
      if (!res.ok) {
        let msg = 'خطأ ' + res.status;
        try { msg = (await res.json()).error || msg; } catch (e) {}
        App.toast('error', 'التصدير مرفوض', msg); return;
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const fn = (cd.match(/filename="?([^";]+)"?/) || [])[1] || `UniMove-${name}-${stamp()}.${fmt}`;
      saveBlob(blob, fn);
      App.toast('success', 'الملف اتنزّل ✓',
        `<span class="en">${esc(fn)}</span> • ${esc(res.headers.get('X-Sheets') || '1')} ${fmt === 'csv' ? 'جدول' : 'ورقة'} · ${esc(res.headers.get('X-Rows') || '0')} سجل من <span class="en">unimove</span> • اتسجل في Audit Log`);
    } catch (e) {
      App.toast('error', 'التنزيل مشكلش', String((e && e.message) || e));
    } finally { if (bar) bar.classList.remove('busy'); }
  }

  function saveBlob(blob, fn) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fn; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 5000);
  }

  function zipStore(files) {
    const encoder = new TextEncoder();
    const bytes = [];
    const central = [];
    const crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc32 = data => {
      let crc = 0xffffffff;
      for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
      return (crc ^ 0xffffffff) >>> 0;
    };
    const put16 = (target, value) => { target.push(value & 0xff, (value >>> 8) & 0xff); };
    const put32 = (target, value) => {
      target.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
    };

    files.forEach(file => {
      const name = encoder.encode(file.name), data = encoder.encode(file.content);
      const crc = crc32(data), offset = bytes.length;
      put32(bytes, 0x04034b50); put16(bytes, 20); put16(bytes, 0x0800); put16(bytes, 0);
      put16(bytes, 0); put16(bytes, 0x21); put32(bytes, crc);
      put32(bytes, data.length); put32(bytes, data.length); put16(bytes, name.length); put16(bytes, 0);
      for (const byte of name) bytes.push(byte);
      for (const byte of data) bytes.push(byte);

      put32(central, 0x02014b50); put16(central, 20); put16(central, 20);
      put16(central, 0x0800); put16(central, 0); put16(central, 0); put16(central, 0x21);
      put32(central, crc); put32(central, data.length); put32(central, data.length);
      put16(central, name.length); put16(central, 0); put16(central, 0);
      put16(central, 0); put16(central, 0); put32(central, 0); put32(central, offset); central.push(...name);
    });

    const centralOffset = bytes.length;
    bytes.push(...central);
    put32(bytes, 0x06054b50); put16(bytes, 0); put16(bytes, 0);
    put16(bytes, files.length); put16(bytes, files.length);
    put32(bytes, central.length); put32(bytes, centralOffset); put16(bytes, 0);
    return new Uint8Array(bytes);
  }

  function xlsxFromTables(sheets) {
    const escXml = value => String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    const column = index => {
      let name = '';
      for (index++; index; index = Math.floor((index - 1) / 26)) name = String.fromCharCode(65 + (index - 1) % 26) + name;
      return name;
    };
    const safeName = (name, index) => {
      const clean = String(name || `بيانات ${index + 1}`).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31);
      return clean || `بيانات ${index + 1}`;
    };
    const entries = [];
    const sheetTags = [];
    const relationships = [];
    const overrides = [];
    sheets.forEach((sheet, index) => {
      const id = index + 1, sheetName = safeName(sheet.name, index);
      const rows = sheet.rows.map((row, rowIndex) => {
        const cells = row.map((value, colIndex) => {
          const ref = column(colIndex) + (rowIndex + 1);
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escXml(value)}</t></is></c>`;
        }).join('');
        return `<row r="${rowIndex + 1}">${cells}</row>`;
      }).join('');
      entries.push({
        name: `xl/worksheets/sheet${id}.xml`,
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><sheetData>${rows}</sheetData></worksheet>`
      });
      sheetTags.push(`<sheet name="${escXml(sheetName)}" sheetId="${id}" r:id="rId${id}"/>`);
      relationships.push(`<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${id}.xml"/>`);
      overrides.push(`<Override PartName="/xl/worksheets/sheet${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    });
    entries.unshift(
      { name: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides.join('')}</Types>` },
      { name: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetTags.join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships.join('')}</Relationships>` }
    );
    return zipStore(entries);
  }

  /* وضع العرض (السيرفر واقف): نبني Excel أو CSV من الجداول الظاهرة على الشاشة */
  function offlineFile(name, fmt) {
    const sec = $('#screen-' + name); if (!sec) return;
    const q = s => $$('th,td', s).map(c => '"' + c.textContent.trim().replace(/"/g, '""') + '"').join(',');
    const chunks = [], sheets = [];
    $$('.card', sec).forEach(card => {
      const tbl = $('table', card); if (!tbl) return;
      const h = ($('.card-head h3', card) || {}).textContent || '';
      const rows = $$('tr', tbl).map(tr => $$('th,td', tr).map(cell => cell.textContent.trim()));
      if (rows.length) sheets.push({ name: h.trim() || `بيانات ${sheets.length + 1}`, rows });
      if (chunks.length) chunks.push('');
      chunks.push('"""' + h.trim().replace(/"/g, '""') + '"""');
      $$('tr', tbl).forEach(tr => { const line = q(tr); if (line.replace(/[",]/g, '')) chunks.push(line); });
    });
    if (!chunks.length) { App.toast('warn', 'مفيش جدول على الشاشة', 'شغّل Apache + MySQL عشان التصدير الكامل من القاعدة'); return; }
    if (fmt === 'xlsx') {
      const workbook = xlsxFromTables(sheets);
      saveBlob(new Blob([workbook], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        `UniMove-${name}-${stamp()}-عرض.xlsx`);
      App.toast('warn', 'اتنزّل ملف Excel من العرض', `${sheets.length} ورقة من البيانات الظاهرة فقط — شغّل السيرفر لتصدير القائمة الكاملة من قاعدة البيانات`);
      return;
    }
    const csv = '\uFEFF' + chunks.join('\n') + '\n';
    saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `UniMove-${name}-${stamp()}-عرض.csv`);
    App.toast('warn', 'اتنزّل من الشاشة (مش من القاعدة)', `${chunks.length} سطر — شغّل السيرفر للتصدير الكامل`);
  }

  /* ---------- 3) التقرير القابل للطباعة (PDF) ---------- */
  function cleanClone(card) {
    const body = card.cloneNode(true);
    const head = $('.card-head', body); if (head) head.remove();
    $$('button', body).forEach(n => n.remove());
    $$('.tlink, .link-cell, .seg, .switch, .dot', body).forEach(n => n.remove());
    $$('input, select, textarea', body).forEach(el => {
      const txt = (el.tagName === 'SELECT' ? (el.selectedOptions[0] || {}).textContent
                 : (el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? '✓' : '✗')
                 : el.value) || '';
      el.replaceWith(document.createTextNode(String(txt).trim()));
    });
    $$('[onclick]', body).forEach(el => el.removeAttribute('onclick'));
    $$('table', body).forEach(pruneCols);
    return body;
  }

  /* عمود فاضي بالكامل → يتشال من الطباعة (رأس الجدول ما بيحسبش كـ محتوى) */
  function pruneCols(tbl) {
    const rows = $$('tr', tbl); if (!rows.length) return;
    const body = $$('tbody tr', tbl);
    const n = $$('th,td', rows[0]).length;
    const dead = [];
    for (let c = 0; c < n; c++) {
      let any = false;
      (body.length ? body : rows.slice(1)).forEach(tr => { const cell = $$('th,td', tr)[c]; if (cell && cell.textContent.trim()) any = true; });
      if (!any) dead.push(c);
    }
    if (!dead.length) return;
    rows.forEach(tr => {
      const cells = $$('th,td', tr);
      dead.slice().reverse().forEach(c => { if (cells[c]) cells[c].remove(); });
    });
  }

  function build(name) {
    const sec = $('#screen-' + name); if (!sec) return '';
    const title = (App.TITLES && App.TITLES[name]) || ($('#page-title') || {}).textContent || 'تقرير UniMove';
    const onScreen = ($('#today-date') || {}).textContent || '';
    const who  = (($('.sidebar-user b') || {}).textContent || 'لوحة UniMove AI').trim();
    const role = (($('#side-role') || {}).textContent || '').trim();
    const src  = live() ? 'قاعدة بيانات unimove على MariaDB — عبر PHP API'
                        : 'وضع العرض: السيرفر مش شغال — الأرقام الظاهرة على الشاشة';

    const parts = [];
    const kpis = $$('.card.kpi', sec).map(k => {
      const v = (($('.val', k) || {}).textContent || '').trim();
      const l = (($('.lbl', k) || {}).textContent || '').trim();
      const s = (($('.sub', k) || {}).textContent || '').trim();
      if (!v) return '';
      return `<div class="k"><div class="val">${esc(v)}</div><span class="lbl">${esc(l)}</span>${s ? `<span class="lbl en">${esc(s)}</span>` : ''}</div>`;
    }).join('');
    if (kpis) parts.push(`<div class="pd-kpi">${kpis}</div>`);

    $$('.card', sec).forEach(card => {
      if (card.classList.contains('kpi')) return;
      const h = (($('.card-head h3', card) || {}).textContent || '').trim();
      const badges = $$('.card-head .badge', card).map(b => b.textContent.trim()).filter(Boolean).join(' • ');
      const body = cleanClone(card);
      const rows = $$('tbody tr', body).length;
      const hasVisual = $$('svg, img, canvas, .bars, .heat, #demand-bars, #live-map, .alert-row, .feed-item, .kv, .row-chip', body).length;
      if (!body.textContent.trim() && !hasVisual) return;
      parts.push('<section class="pd-block' + (rows > 14 ? ' long' : '') + '">' +
        (h ? `<h2 class="pd-h2">${esc(h)}${badges ? ` <span class="pd-badge">— ${esc(badges)}</span>` : ''}</h2>` : '') +
        `<div class="pd-body${hasVisual && !rows ? ' pd-chart' : ''}">${body.innerHTML}</div></section>`);
    });

    if (PAGINATED[name]) parts.push(`<p class="pd-plain">${ico('um-info')} ${esc(PAGINATED[name])}</p>`);

    return `<div class="paper">
      <div class="pd-head">
        <div class="pd-brand">${ico('um-bus')} UniMove AI — شركة النقل المتحد · تشغيل حافلات الجامعة</div>
        <h1 class="pd-title">تقرير ${esc(title.trim())}</h1>
        <div class="pd-sub">${esc(SHEETS[name] ? SHEETS[name] + ' — ' : '')}تقرير تشغيلي مُهيّأ للطباعة على A4</div>
        <div class="pd-meta">
          <span>تاريخ التشغيل: <b>${esc(onScreen.trim())}</b></span>
          <span>أُصدر في: <b>${esc(new Date().toLocaleString('ar-EG', { dateStyle: 'long', timeStyle: 'short' }))}</b></span>
          <span>عن: <b>${esc(who)}</b>${role ? ` (${esc(role)})` : ''}</span>
          <span>مصدر البيانات: <b>${esc(src)}</b></span>
        </div>
      </div>
      ${parts.join('\n')}
      <div class="pd-foot"><span>UniMove AI — تقرير آلي من اللوحة</span><span>كل تنزيل أو طبقة بيانات بتتسجّل في سجل التدقيق (Audit Log)</span></div>
    </div>`;
  }

  function report(name) {
    name = name || current();
    const box = $('#print-doc'); if (!box) { App.toast('error', 'ميّز الطباعة مش موجود', 'عنصر #print-doc ناقص في الصفحة'); return; }
    const html = build(name);
    if (!html) { App.toast('warn', 'الشاشة مش جاهزة', 'افتح الشاشة الأول عشان يتبني التقرير'); return; }
    box.innerHTML = html;
    document.body.classList.add('doc-ready');
    App.toast('info', 'التقرير جاهز ✓', 'اختار <span class="en">Save as PDF</span> من نافذة الطباعة — صفحة A4 عربية كاملة');
    setTimeout(() => {
      try { window.print(); }
      catch (e) { App.toast('warn', 'نافذة الطباعة مش متاحة', String((e && e.message) || e) + ' — التقرير متبني في الصفحة'); }
      finally { document.body.classList.remove('doc-ready'); }
    }, 260);
  }

  /* معاينة التقرير على الشاشة بدون طباعة (للاختبار والمراجعة) */
  function preview(name) {
    const box = $('#print-doc'); if (!box) return;
    box.innerHTML = build(name || current());
    box.classList.add('preview');
    box.onclick = e => { if (e.target === box || e.target.closest('.pd-close')) { box.classList.remove('preview'); box.innerHTML = ''; } };
    box.insertAdjacentHTML('afterbegin', '<button class="btn btn-primary pd-close" style="position:fixed;top:14px;left:14px;z-index:2">' + ico('um-x') + 'إغلاق المعاينة</button>');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bars); else bars();

  return { report, file, preview, build, bars, sheets: SHEETS, current };
})();
