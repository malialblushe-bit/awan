/**
 * Zperf.js — أعوان: قياس زمن كل عملية في الخادم (تشخيص البطء).
 * يُحمَّل آخر الملفات (ترتيب أبجدي)، فيلف كل دالة api* ليقيس: الزمن الكلي، وانتظار القفل،
 * وقراءات الجداول وزمنها، والاتصالات الخارجية. يُسجَّل ما زاد على PERF_SLOW_MS فقط في خاصية
 * PERF_LOG (آخر 40)، ويظهر لمشرف النظام في «تهيئة الإطلاق ← سجل البطء». لا يغيّر أي سلوك.
 */
var PERF_SLOW_MS = 4000;
var Perf = { t0: 0, wait: 0, reads: 0, readMs: 0, net: 0, netMs: 0, tables: {} };
function perfReset_() { if (typeof BOOT_LITE_ !== 'undefined') BOOT_LITE_ = false; Perf.t0 = Date.now(); Perf.wait = 0; Perf.reads = 0; Perf.readMs = 0; Perf.net = 0; Perf.netMs = 0; Perf.tables = {}; Perf.cached = 0; Perf.openMs = 0; Perf.cacheMs = 0; Perf.writeMs = 0; Perf.propMs = 0; }
function perfLog_(fn, ms) {
  try {
    var P = PropertiesService.getScriptProperties(), a = [];
    try { a = JSON.parse(P.getProperty('PERF_LOG') || '[]'); } catch (e) { a = []; }
    var top = Object.keys(Perf.tables).sort(function (x, y) { return Perf.tables[y] - Perf.tables[x]; }).slice(0, 4)
      .map(function (k) { return k + ' ' + Perf.tables[k]; }).join(' · ');
    a.push({ fn: fn, at: Date.now(), ms: ms, wait: Perf.wait, reads: Perf.reads, cached: Perf.cached || 0, readMs: Perf.readMs, net: Perf.net, netMs: Perf.netMs, openMs: Perf.openMs || 0, cacheMs: Perf.cacheMs || 0, writeMs: Perf.writeMs || 0, propMs: Perf.propMs || 0, top: top });
    P.setProperty('PERF_LOG', propFit_(a.slice(-40)));
  } catch (e) { /* القياس لا يعطل العمل */ }
}
// حجم قيمة الخاصية في Apps Script حدّه 9 كيلوبايت: يُحذف الأقدم حتى تتسع (العربي بايتان للحرف)
function propFit_(a, max) { var s = JSON.stringify(a); while (a.length > 1 && s.replace(/[^\x00-\x7f]/g, 'xx').length > (max || 8500)) { a.shift(); s = JSON.stringify(a); } return s; }

// ───────── سجل الأخطاء (المرحلة 1 ب من خطة الموثوقية، 26 ديسمبر) ─────────
// كل خطأ في دالة api* يُسجَّل في خاصية ERR_LOG (الأحدث أولاً عند العرض): الدالة والوقت والنص وصاحب الجلسة.
// نوعان: «رسالة للمستخدم» (رفض متوقع بنص عربي: رقم خاطئ، حقل ناقص) و«خطأ نظام» (خطأ برمجي أو خدمة Google).
// خطأ النظام إن تكرر 3 مرات خلال 24 ساعة بالنص نفسه يُنبَّه به مشرفو النظام بالبريد، مرة في اليوم لكل خطأ.
var ERR_KEEP = 40;
function errKind_(e) {
  var m = String(e && e.message || e || '');
  if (e && e.name && e.name !== 'Error') return 'sys';                       // TypeError · ReferenceError · RangeError…
  if (/Exception|Service|timed out|Timeout|quota|too many|Internal error|is not defined|of undefined|of null|is not a function/i.test(m)) return 'sys';
  return /[\u0600-\u06FF]/.test(m) ? 'usr' : 'sys';
}
function errLog_(fn, e, args) {
  try {
    var P = PropertiesService.getScriptProperties(), a = [], uid = '', role = '';
    try { a = JSON.parse(P.getProperty('ERR_LOG') || '[]'); } catch (x) { a = []; }
    try { var t = args && args[0]; if (typeof t === 'string' && t.length >= 30) { var v = CacheService.getScriptCache().get('S_' + t); if (v) { var ss = JSON.parse(v); uid = ss.id || ''; role = ss.role || ''; } } } catch (x) { }
    var kind = errKind_(e), msg = String(e && e.message || e || '').slice(0, 220);
    var rec = { fn: fn, at: Date.now(), kind: kind, msg: msg, uid: uid, role: role };
    if (kind === 'sys') rec.st = String(e && e.stack || '').split('\n').slice(1, 4).join(' | ').slice(0, 240);
    a.push(rec);
    a = a.slice(-ERR_KEEP);
    P.setProperty('ERR_LOG', propFit_(a));
    if (kind === 'sys') errAlert_(P, fn, msg, a);
  } catch (x) { /* السجل لا يعطل العمل */ }
}
function errAlert_(P, fn, msg, a) {
  var since = Date.now() - 864e5, n = a.filter(function (x) { return x.kind === 'sys' && x.fn === fn && x.msg === msg && x.at > since; }).length;
  if (n < 3) return;
  var m = {}; try { m = JSON.parse(P.getProperty('ERR_ALERT') || '{}'); } catch (x) { m = {}; }
  var sig = fn + '|' + msg.slice(0, 80);
  if (m[sig] && m[sig] > since) return;
  Object.keys(m).forEach(function (k) { if (m[k] < since) delete m[k]; });
  try {
    var to = Db.all('Users', function (u) { return u.role === 'admin' && u.email; }).map(function (u) { return u.email; }).join(',');
    if (!to) return;
    var txt = 'تكرر خطأ في أعوان ' + n + ' مرات خلال 24 ساعة: ' + fn + ' — ' + msg + '. التفاصيل في الإدارة ← تهيئة الإطلاق ← سجل الأخطاء.';
    Mail.send({ to: to, subject: 'أعوان · خطأ متكرر', text: txt, html: '<div dir="rtl" style="font-family:Tahoma,Arial;font-size:15px">' + txt + '</div>' }, '');
    m[sig] = Date.now(); P.setProperty('ERR_ALERT', JSON.stringify(m));
  } catch (x) { }
}

(function (g) {
  Object.keys(g).forEach(function (k) {
    if (!/^api[A-Z]/.test(k) || typeof g[k] !== 'function' || g[k].__perf) return;
    var f = g[k];
    var w = function () {
      perfReset_();
      // علاج البطء (20 نوفمبر): الجداول التي احتاجتها هذه الدالة آخر مرة تُقرأ من الذاكرة المؤقتة دفعة واحدة قبل التنفيذ،
      // وبعده تُحفظ نسخ الجداول المعدّلة بالإصدار الجديد، فلا يقرأ الطلب التالي الملف
      var tl = null, C = null;
      try { C = CacheService.getScriptCache(); tl = JSON.parse(C.get('TL:' + k) || 'null'); if (tl && tl.length) Db.prefetch(tl); } catch (e) { tl = null; }
      try { return f.apply(this, arguments); }
      catch (e) { errLog_(k, e, arguments); throw e; }
      finally {
        try { Db.flush(); } catch (e) { }
        try { var now = Db.touchedList().sort(); if (C && now.length && JSON.stringify(now) !== JSON.stringify(tl)) C.put('TL:' + k, JSON.stringify(now), 21600); } catch (e) { }
        var ms = Date.now() - Perf.t0; if (ms >= PERF_SLOW_MS) perfLog_(k, ms);
      }
    };
    w.__perf = true;
    g[k] = w;
  });
})(this);
