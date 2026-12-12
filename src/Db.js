/**
 * Db.js — أعوان: طبقة الوصول للبيانات (ملف بيانات واحد).
 * كل الموديولات تمر من هنا فقط، فيُستبدل هذا الملف وحده إن انتقلنا لقاعدة بيانات أخرى.
 *   Db.all(table, filterFn?)  Db.find(table, pred)  Db.get(table, id)
 *   Db.insert(table, rec)  Db.insertMany(table, recs)  Db.update(table, id, patch)
 *   Db.withLock(fn)  Db.setting(key)
 * تقليل الطلبات: كل جدول يُقرأ بعملية واحدة ويُحفظ للتنفيذ الحالي، والكتابة الجماعية بعملية واحدة.
 */

/** تنسيق التاريخ بتوقيت الرياض (UTC+3 ثابت بلا توقيت صيفي) بحساب مباشر: Utilities.formatDate استدعاء لخدمة Google بطيء
 *  داخل الحلقات (مراجعة سجل البطء 12 ديسمبر: معالجة 40 ث في تسجيل المعالجة). الأنماط غير المعروفة تذهب لـ Utilities. */
function rdate_(d, pat) {
  var t = d instanceof Date ? d.getTime() : new Date(d).getTime();
  if (isNaN(t)) return Utilities.formatDate(new Date(d), 'Asia/Riyadh', pat);
  var s = new Date(t + 108e5).toISOString();
  switch (pat) {
    case 'yyyy-MM-dd': return s.slice(0, 10);
    case 'yyyy-MM': return s.slice(0, 7);
    case 'yyyy-MM-dd HH:mm': return s.slice(0, 10) + ' ' + s.slice(11, 16);
    case 'dd/MM HH:mm': return s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16);
    case 'HH:mm': return s.slice(11, 16);
  }
  return Utilities.formatDate(new Date(t), 'Asia/Riyadh', pat);
}

var Db = (function () {
  var memo = {};
  var ssCache = null;
  // البحث بالفهرس: الجداول الكبيرة يُوصل لسجلها بالمعرّف مباشرة (TextFinder داخل الجدول)
  // فيُقرأ صف واحد بدل الجدول كاملاً، ما لم يكن الجدول محمّلاً أصلاً في هذا التنفيذ.
  var INDEXED = { WorkOrders: true, WorkOrdersArchive: true };
  var rowMemo = {}, heads = {};

  // تشخيص البطء: يجمع زمن كل نوع (فتح الملف، الذاكرة المؤقتة، الكتابة، الخصائص) في Perf
  function pm_(k, t0) { if (typeof Perf !== 'undefined') Perf[k] = (Perf[k] || 0) + (Date.now() - t0); }
  function ss() {
    if (ssCache) return ssCache;
    var t0 = Date.now(), id = PropertiesService.getScriptProperties().getProperty('DATA_ID');
    if (id) { ssCache = SpreadsheetApp.openById(id); pm_('openMs', t0); return ssCache; }
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (!active) throw new Error('ملف البيانات غير معرّف. شغّل "إعداد أعوان" من قائمة أعوان أولاً.');
    return (ssCache = active);
  }

  function sheet_(table) {
    var sh = ss().getSheetByName(table);
    if (!sh) throw new Error('الورقة غير موجودة: ' + table + '. شغّل مزامنة الهيكل.');
    return sh;
  }

  // ── (أ) الجداول المرجعية في ذاكرة Google المؤقتة: تتغير نادراً وتُقرأ في كل عملية.
  // لكل جدول رقم إصدار في خصائص السكربت (RV_<الجدول>) يتجدد مع كل كتابة، فلا تُقرأ نسخة قديمة أبداً.
  var REF = { Settings: 1, Hotels: 1, Floors: 1, Rooms: 1, Elevators: 1, SafetyUnits: 1, Contractors: 1, Contracts: 1, Lists: 1, Users: 1, Thresholds: 1, PestSchedule: 1 };
  var CACHE_TTL = 21600, CHUNK = 40000, MAX_CHUNKS = 60, vers = null;
  // (د) كل الجداول في الذاكرة المؤقتة بالآلية نفسها (قرار 20 نوفمبر، علاج البطء): عدا الأرشيف والسجل (كبيران ونادراً ما يُقرآن).
  // مفتاح الإيقاف: خاصية CACHE_ALL = 0 تعيدها للجداول المرجعية وحدها.
  var NOCACHE = { WorkOrdersArchive: 1, WOLog: 1 }, touched = {}, dirty = {};
  function cached_(table) { if (REF[table]) return true; if (NOCACHE[table]) return false; ver_(table); return vers.CACHE_ALL !== '0'; }
  function cache_() { try { return CacheService.getScriptCache(); } catch (e) { return null; } }
  function ver_(table) {
    if (!vers) { var t0 = Date.now(); try { vers = PropertiesService.getScriptProperties().getProperties() || {}; } catch (e) { vers = {}; } pm_('propMs', t0); }
    return vers['RV_' + table] || '0';
  }
  function bump_(table) {
    if (!cached_(table)) return;
    dirty[table] = 1;
    var v = String(Date.now()) + Math.floor(Math.random() * 1000);
    var t0 = Date.now(); try { PropertiesService.getScriptProperties().setProperty('RV_' + table, v); } catch (e) { } pm_('propMs', t0);
    if (vers) vers['RV_' + table] = v;
  }
  /** يجدد إصدار كل الجداول المرجعية (بعد تعديل يدوي في ملف البيانات أو مزامنة الهيكل) */
  /** عناوين الجدول من الذاكرة المؤقتة إن وُجدت (لفحص الترقية بلا قراءة الملف) */
  function cachedHead(table) { if (memo[table]) return memo[table].head; if (!cached_(table)) return null; var cv = cacheGet_(table); return cv ? cv[0].map(String) : null; }
  function bumpTables(list) { (list || []).forEach(function (t) { bump_(t); }); dirty = {}; }
  function refreshRef() { SCHEMA.forEach(function (t) { bump_(t.name); }); dirty = {}; }
  function enc_(values) { return JSON.stringify(values, function (k, v) { var raw = this[k]; return raw instanceof Date ? { $d: raw.getTime() } : v; }); }
  function dec_(str) { return JSON.parse(str, function (k, v) { return v && typeof v === 'object' && v.$d != null && Object.keys(v).length === 1 ? new Date(v.$d) : v; }); }
  // مفاتيح ثابتة لكل جدول والإصدار داخل القيمة (مراجعة سجل البطء 5 ديسمبر): كان الإصدار في اسم المفتاح، فكل كتابة تترك نسخة قديمة
  // تبقى 6 ساعات، فتمتلئ الذاكرة المؤقتة بنسخ الجداول كثيرة الكتابة وتُطرد الجداول المرجعية (الأدوار والقوائم والإعدادات) فتُقرأ من الملف.
  // الآن الكتابة تستبدل النسخة نفسها، وكل جزء يحمل إصداره فلا يُخلط جزء من نسختين.
  function unpack_(t, meta, got) {
    var v = ver_(t), mm = String(meta || ''), k = mm.indexOf('|');
    if (k < 0 || mm.slice(0, k) !== v) return null;
    var n = Number(mm.slice(k + 1)) || 0, str = '', pre = v + '|';
    if (!n) return null;
    for (var i = 0; i < n; i++) { var x = got['R:' + t + ':' + i]; if (x == null || x.slice(0, pre.length) !== pre) return null; str += x.slice(pre.length); }
    return dec_(str);
  }
  function chunkKeys_(t, meta) { var mm = String(meta || ''), k = mm.indexOf('|'), n = k < 0 ? 0 : Number(mm.slice(k + 1)) || 0, ks = []; for (var i = 0; i < n; i++) ks.push('R:' + t + ':' + i); return ks; }
  function cacheGet_(table) {
    var c = cache_(); if (!c) return null;
    var t0 = Date.now();
    try {
      var meta = c.get('R:' + table), ks = chunkKeys_(table, meta);
      if (!ks.length) return null;
      return unpack_(table, meta, c.getAll(ks));
    } catch (e) { return null; } finally { pm_('cacheMs', t0); }
  }
  function cachePut_(table, values) {
    var c = cache_(); if (!c) return;
    var t0 = Date.now();
    try {
      var v = ver_(table), str = enc_(values), m = {}, n = Math.ceil(str.length / CHUNK) || 1;
      if (n > MAX_CHUNKS) return; // جدول أكبر من المعقول للذاكرة المؤقتة: يُقرأ من الملف
      for (var i = 0; i < n; i++) m['R:' + table + ':' + i] = v + '|' + str.slice(i * CHUNK, (i + 1) * CHUNK);
      m['R:' + table] = v + '|' + n;
      c.putAll(m, CACHE_TTL);
    } catch (e) { } finally { pm_('cacheMs', t0); }
  }

  function load_(table, noCache) {
    if (memo[table]) return memo[table];
    touched[table] = 1;
    if (cached_(table) && !noCache) {
      var cv = cacheGet_(table);
      if (cv) {
        var ch = cv[0].map(String);
        memo[table] = { head: ch, rows: cv.slice(1).map(function (v) { return toObj_(ch, v); }), fromCache: true };
        if (typeof Perf !== 'undefined') Perf.cached = (Perf.cached || 0) + 1;
        return memo[table];
      }
    }
    var t0 = Date.now(), sh = sheet_(table);
    var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
    var values = lastRow ? sh.getRange(1, 1, lastRow, Math.max(lastCol, 1)).getValues() : [[]];
    if (typeof Perf !== 'undefined') { var dt = Date.now() - t0; Perf.reads++; Perf.readMs += dt; Perf.tables[table] = (Perf.tables[table] || 0) + dt; }
    var head = values[0].map(String);
    if (cached_(table)) cachePut_(table, values);
    var rows = values.slice(1).map(function (v) { return toObj_(head, v); });
    memo[table] = { head: head, rows: rows };
    return memo[table];
  }

  /** الحذف وإعادة الكتابة بمواضع الصفوف: لا تُبنى على نسخة الذاكرة المؤقتة (قد يكون الملف عُدّل يدوياً)، بل على الملف نفسه */
  function fresh_(table) { if (memo[table] && memo[table].fromCache) { delete memo[table]; rowMemo[table] = {}; } return load_(table, true); }

  /** قراءة دفعة واحدة من الذاكرة المؤقتة لعدة جداول (ثلاث عمليات بدل عملية أو أكثر لكل جدول) */
  function prefetch(tables) {
    var c = cache_(); if (!c || !tables || !tables.length) return 0;
    var t0 = Date.now();
    try {
      var need = tables.filter(function (t) { return !memo[t] && cached_(t) && tableDef(t); });
      if (!need.length) return 0;
      var bases = need.map(function (t) { return 'R:' + t; }), meta = c.getAll(bases), keys = [], plan = [];
      need.forEach(function (t, i) { var ks = chunkKeys_(t, meta[bases[i]]); if (!ks.length) return; plan.push({ t: t, m: meta[bases[i]] }); keys = keys.concat(ks); });
      if (!keys.length) return 0;
      var got = c.getAll(keys), n = 0;
      plan.forEach(function (p) {
        var cv = unpack_(p.t, p.m, got); if (!cv) return;
        var ch = cv[0].map(String);
        memo[p.t] = { head: ch, rows: cv.slice(1).map(function (v) { return toObj_(ch, v); }), fromCache: true }; touched[p.t] = 1; n++;
        if (typeof Perf !== 'undefined') Perf.cached = (Perf.cached || 0) + 1;
      });
      return n;
    } catch (e) { return 0; } finally { pm_('cacheMs', t0); }
  }

  /** بعد الكتابة: نسخة الجدول المحدّثة إلى الذاكرة المؤقتة بالإصدار الجديد (فلا يقرأ الطلب التالي الملف) */
  function flush() {
    Object.keys(dirty).forEach(function (t) {
      var m = memo[t]; if (!m || !m.rows) return;
      cachePut_(t, [m.head].concat(m.rows.map(function (r) { return m.head.map(function (k) { return r[k] === undefined ? '' : r[k]; }); })));
    });
    dirty = {};
  }
  function touchedList() { return Object.keys(touched); }
  /** تدفئة الذاكرة المؤقتة (مشغّل كل 4 ساعات، مراجعة سجل البطء 12 ديسمبر): مدتها القصوى 6 ساعات، فكان أول طلب بعد خمول الليل
   *  يقرأ 17 جدولاً من الملف (11–12 ث). يعيد حفظ نسخة كل جدول من الذاكرة نفسها فتتجدد مدتها، ويقرأ من الملف ما انتهى فقط. */
  function warm() {
    var n = 0;
    SCHEMA.forEach(function (t) {
      if (!cached_(t.name)) return;
      try { var cv = cacheGet_(t.name); if (cv) cachePut_(t.name, cv); else { load_(t.name); n++; } } catch (e) { }
    });
    return n;
  }

  function toObj_(head, v) {
    var o = {};
    for (var i = 0; i < head.length; i++) if (head[i]) o[head[i]] = v[i];
    return o;
  }

  function toRow_(head, o) {
    return head.map(function (k) {
      var v = o[k];
      if (v === undefined || v === null) return '';
      if (typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v);
      // نص من أرقام (جوال، رقم غرفة يبدأ بصفر) يُحفظ كنص كما كُتب
      if (typeof v === 'string' && /^[+0-9][0-9 ]*$/.test(v)) return "'" + v;
      return v;
    });
  }

  /** القيمة في الذاكرة كما تعود من الجدول بعد الكتابة (الكائن نصاً JSON، والفارغ نصاً فارغاً) */
  function norm_(v) { if (v === undefined || v === null) return ''; if (typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v); return v; }
  function keyOf_(table) { return tableDef(table).cols[0][0]; }

  function head_(table) {
    if (memo[table]) return memo[table].head;
    if (!heads[table]) { var sh = sheet_(table); heads[table] = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String); }
    return heads[table];
  }

  /** موضع السجل بمعرّفه: {r: رقم الصف في الورقة، rec} — يقرأ عمود المعرّف داخل Sheets ثم الصف وحده */
  function locate_(table, id) {
    var rm = rowMemo[table] || (rowMemo[table] = {});
    if (rm[id]) return rm[id];
    var sh = sheet_(table), last = sh.getLastRow();
    if (last < 2 || id == null || id === '') return null;
    var cell = sh.getRange(2, 1, last - 1, 1).createTextFinder(String(id)).matchEntireCell(true).findNext();
    if (!cell) return null;
    var r = cell.getRow(), head = head_(table);
    var rec = toObj_(head, sh.getRange(r, 1, 1, head.length).getValues()[0]);
    if (rec[keyOf_(table)] !== id) return null;
    return (rm[id] = { r: r, rec: rec });
  }

  function all(table, filterFn) {
    var rows = load_(table).rows;
    return filterFn ? rows.filter(filterFn) : rows.slice();
  }

  function find(table, pred) {
    var rows = load_(table).rows;
    for (var i = 0; i < rows.length; i++) if (pred(rows[i])) return rows[i];
    return null;
  }

  function get(table, id) {
    if (INDEXED[table] && !memo[table]) { var x = locate_(table, id); return x ? x.rec : null; }
    var k = keyOf_(table);
    return find(table, function (r) { return r[k] === id; });
  }

  /** يحجز n معرّفات متتالية بعملية قراءة/كتابة واحدة على الإعدادات */
  function nextIds_(table, n) {
    var props = PropertiesService.getScriptProperties();
    var key = 'SEQ_' + table;
    var cur = Number(props.getProperty(key) || 0);
    props.setProperty(key, String(cur + n));
    var out = [];
    for (var i = 1; i <= n; i++) out.push(ID_PREFIX[table] + '-' + ('00000' + (cur + i)).slice(-5));
    return out;
  }

  function insertMany(table, recs) {
    if (!recs.length) return [];
    // الإضافة لا تحتاج قراءة الجدول: الترويسة فقط
    var t = memo[table] || { head: head_(table), rows: null }, sh = sheet_(table), k = keyOf_(table);
    var ids = recs.some(function (r) { return !r[k]; }) ? nextIds_(table, recs.length) : [];
    recs.forEach(function (r, i) { if (!r[k]) r[k] = ids[i]; });
    var rows = recs.map(function (r) { return toRow_(t.head, r); });
    var tw0 = Date.now(); sh.getRange(sh.getLastRow() + 1, 1, rows.length, t.head.length).setValues(rows); pm_('writeMs', tw0);
    bump_(table);
    if (t.rows) recs.forEach(function (r) { t.rows.push(toObj_(t.head, toRow_(t.head, r).map(function (v) { return (typeof v === 'string' && v.charAt(0) === "'") ? v.slice(1) : v; }))); });
    return recs;
  }

  function insert(table, rec) { return insertMany(table, [rec])[0]; }

  function update(table, id, patch) {
    if (INDEXED[table] && !memo[table]) {
      var x = locate_(table, id);
      if (!x) throw new Error('سجل غير موجود: ' + table + ' ' + id);
      Object.keys(patch).forEach(function (f) { x.rec[f] = norm_(patch[f]); });
      var hd = head_(table);
      var tw0 = Date.now(); sheet_(table).getRange(x.r, 1, 1, hd.length).setValues([toRow_(hd, x.rec)]); pm_('writeMs', tw0);
      bump_(table);
      return x.rec;
    }
    var t = load_(table), k = keyOf_(table);
    var idx = -1;
    for (var i = 0; i < t.rows.length; i++) if (t.rows[i][k] === id) { idx = i; break; }
    if (idx < 0) throw new Error('سجل غير موجود: ' + table + ' ' + id);
    var rec = t.rows[idx], sh = sheet_(table);
    if (t.fromCache) {
      // نسخة الذاكرة المؤقتة قد تسبق تعديلاً يدوياً في الملف: الصف يُقرأ من الملف نفسه ويُطبَّق عليه التعديل وحده
      var live = toObj_(t.head, sh.getRange(idx + 2, 1, 1, t.head.length).getValues()[0]);
      if (live[k] !== id) { t = fresh_(table); idx = -1; for (var q = 0; q < t.rows.length; q++) if (t.rows[q][k] === id) { idx = q; break; } if (idx < 0) throw new Error('سجل غير موجود: ' + table + ' ' + id); rec = t.rows[idx]; }
      else { Object.keys(live).forEach(function (f) { rec[f] = live[f]; }); }
    }
    Object.keys(patch).forEach(function (f) { rec[f] = norm_(patch[f]); });
    var tw0 = Date.now(); sh.getRange(idx + 2, 1, 1, t.head.length).setValues([toRow_(t.head, rec)]); pm_('writeMs', tw0);
    bump_(table);
    return rec;
  }

  /** يعدّل كل السجلات المطابقة (لجداول بلا معرّف فريد مثل العتبات) */
  function updateWhere(table, pred, patch) {
    var t = fresh_(table), sh = sheet_(table), hit = [];
    t.rows.forEach(function (rec, i) {
      var p = typeof patch === 'function' ? (pred(rec) ? patch(rec) : null) : (pred(rec) ? patch : null);
      if (!p) return;
      Object.keys(p).forEach(function (f) { rec[f] = norm_(p[f]); });
      hit.push(i);
    });
    if (!hit.length) return 0;
    var tw0 = Date.now();
    // صف أو صفان: كتابة لكل صف؛ أكثر: كتابة واحدة من أول صف معدّل إلى آخره (بدل عملية لكل صف)
    if (hit.length <= 2) hit.forEach(function (i) { sh.getRange(i + 2, 1, 1, t.head.length).setValues([toRow_(t.head, t.rows[i])]); });
    else { var a = hit[0], b = hit[hit.length - 1]; sh.getRange(a + 2, 1, b - a + 1, t.head.length).setValues(t.rows.slice(a, b + 1).map(function (r) { return toRow_(t.head, r); })); }
    pm_('writeMs', tw0);
    rowMemo[table] = {}; bump_(table);
    return hit.length;
  }

  /** يحذف سجلاً بمعرّفه (للتصحيح في الإعداد فقط) */
  function remove(table, id) {
    var t = fresh_(table), k = keyOf_(table);
    for (var i = 0; i < t.rows.length; i++) {
      if (t.rows[i][k] === id) { sheet_(table).deleteRow(i + 2); t.rows.splice(i, 1); rowMemo[table] = {}; bump_(table); return true; }
    }
    return false;
  }

  var lockDepth = 0;
  /** قفل واحد للكتابة؛ متداخل بأمان داخل نفس التنفيذ */
  var afterQ = [];
  /** ينفّذ fn بعد فك القفل الحالي (أو فوراً إن لم يكن قفل) */
  function afterLock(fn) { if (lockDepth > 0) afterQ.push(fn); else fn(); }
  function withLock(fn) {
    if (lockDepth > 0) return fn();
    var lock = LockService.getScriptLock(), w0 = Date.now();
    if (!lock.tryLock(20000)) throw new Error('النظام مشغول لحظياً، حاول مرة أخرى.');
    if (typeof Perf !== 'undefined') Perf.wait += Date.now() - w0;
    lockDepth++;
    try { return fn(); } finally {
      lockDepth--; lock.releaseLock();
      // الاتصالات الخارجية (تيليجرام) بعد فك القفل، حتى لا ينتظر بقية المستخدمين ردّ تيليجرام
      var q = afterQ; afterQ = []; q.forEach(function (cb) { try { cb(); } catch (e) { } });
    }
  }

  function setting(key) {
    var r = find('Settings', function (x) { return x.key === key; });
    return r ? r.value : '';
  }

  function reset() { memo = {}; ssCache = null; rowMemo = {}; heads = {}; vers = null; touched = {}; dirty = {}; }

  /** يستبدل كل صفوف الجدول بعملية كتابة واحدة (للأرشفة) */
  function rewrite(table, rows) {
    var t = fresh_(table), sh = sheet_(table), last = sh.getLastRow();
    var tw0 = Date.now();
    if (last > 1) sh.getRange(2, 1, last - 1, t.head.length).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, t.head.length).setValues(rows.map(function (r) { return toRow_(t.head, r); }));
    pm_('writeMs', tw0);
    t.rows = rows.map(function (r) { return toObj_(t.head, toRow_(t.head, r).map(function (v) { return (typeof v === 'string' && v.charAt(0) === "'") ? v.slice(1) : v; })); });
    rowMemo[table] = {};
    bump_(table);
  }

  return { ss: ss, all: all, find: find, get: get, insert: insert, insertMany: insertMany, update: update, updateWhere: updateWhere, remove: remove, rewrite: rewrite, withLock: withLock, afterLock: afterLock, setting: setting, reset: reset, refreshRef: refreshRef, cachedHead: cachedHead, bumpTables: bumpTables, prefetch: prefetch, flush: flush, touchedList: touchedList, warm: warm, locked: function () { return lockDepth > 0; } };
})();
