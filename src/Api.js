/**
 * Api.js — أعوان: مدخل تطبيق الويب ودوال الواجهة.
 * الباركودان روابط لنفس التطبيق:
 *   ?h=<رمز الفندق>&m=req  → نموذج رفع الطلب (فريق العمل، بلا دخول)
 *   ?h=<رمز الفندق>&m=con  → دخول المتعهد بالرقم السري (ويُسجَّل وقت الوصول)
 *   بلا معاملات          → دخول المشرف والمهندس والإدارة
 * كل دالة تعيد ما تحتاجه الشاشة في رد واحد (مبدأ أقل الطلبات).
 */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var t = HtmlService.createTemplateFromFile('App');
  t.boot = JSON.stringify({ hotel: String(p.h || '').toUpperCase(), mode: String(p.m || ''), elev: String(p.e || '').slice(0, 60) });
  return t.evaluate()
    .setTitle('أعوان')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ───────── أدوات ─────────
function webUrl_() {
  if (typeof WEB_URL !== 'undefined' && WEB_URL) return WEB_URL;
  try { return ScriptApp.getService().getUrl(); } catch (e) { return ''; }
}

function listsFor_(type) {
  var out = { sym: [], part: [], cause: [], action: [], parts: [], leave: [], reject: [], pest: [], material: [], ftype: [] };
  Db.all('Lists', function (l) { return l.status === 'active' && (l.type === type || l.type === 'all'); })
    .sort(function (a, b) { return Number(a.sort) - Number(b.sort); })
    .forEach(function (l) { if (out[l.list]) out[l.list].push({ ar: l.ar, en: l.en }); });
  return out;
}

/** أزواج [عربي، إنجليزي] للبنود المعتمدة: تترجم بها الواجهة الاختيارات */
function i18nPairs_() {
  var seen = {}, out = [];
  Db.all('Lists', function (l) { return l.status === 'active' && l.en; }).forEach(function (l) {
    if (!seen[l.ar]) { seen[l.ar] = true; out.push([String(l.ar), String(l.en)]); }
  });
  return out;
}

function isFacility_(r, floor) { return r.kind === 'facility' || (!r.kind && !!floor && floor.kind !== 'rooms'); }

function sortFloors_(a, b) { return Number(a.sort) - Number(b.sort); }

/** نوع الموقع: فندق ('') أو مغسلة ('laundry': شاحنات المياه فقط) */
function siteKind_(h) { return h && h.kind === 'laundry' ? 'laundry' : ''; }

function towersOf_(h) { return Orders.csv(h && h.towers).map(function (t) { return t.replace(/\s+/g, ' '); }); }
function towerName_(t) { t = String(t || ''); return /^\d+$/.test(t) ? 'برج ' + t : t; }
function floorLabel_(f) { return (f.tower ? towerName_(f.tower) + ' · ' : '') + f.name; }

/** الأدوار مع مرافقها (للنماذج): {id, name, kind, facilities:[أسماء]} */
/** وحدات التكييف مضبوطة في الفندق (قرار صاحب المشروع 3 ديسمبر): الرافع يختار الوحدة اختيارياً، والفني من القائمة فقط */
function acCoded_(hotelId) { var h = Db.get('Hotels', hotelId); return !!h && String(h.ac_code) !== '' && String(h.ac_code) !== '0' && String(h.ac_code).toUpperCase() !== 'FALSE'; }
/** الرموز القياسية لوحدات الموقع: الغرفة AC-رقمها-A/B…، والمرفق AC1-اسمه، AC2-اسمه… (قرار صاحب المشروع 3 ديسمبر) */
function acCanon_(r, n) { var out = [], nm = String(r.number); if (r.kind !== 'facility') return acUnits_('AC-' + nm, n); for (var k = 1; k <= n; k++) out.push('AC' + k + '-' + nm); return out; }
/** توحيد وحدات فندق مضبوط بالرموز، والطلبات المفتوحة على الاسم القديم تأخذ رمزه (بالترتيب نفسه) */
function acRecode_(hotelId) {
  var fixed = 0, mp = [];
  Db.all('Rooms', function (r) { return r.hotel_id === hotelId; }).forEach(function (r) {
    var cur = Orders.csv(r.ac_units), can = acCanon_(r, cur.length);
    if (cur.join(',') === can.join(',')) return;
    Db.update('Rooms', r.room_id, { ac_units: can.join(',') }); fixed++;
    mp.push({ f: r.floor_id, n: String(r.number), m: cur.reduce(function (a, x, i) { a[x] = can[i]; return a; }, {}) });
  });
  if (mp.length) Db.all('WorkOrders', function (o) { return o.hotel_id === hotelId && o.type === 'ac' && o.equip && ['closed', 'rejected'].indexOf(o.status) === -1; }).forEach(function (o) {
    var hit = mp.filter(function (x) { return x.f === o.floor_id && x.n === String(o.room) && x.m[o.equip]; })[0];
    if (hit) Db.update('WorkOrders', o.wo_id, { equip: hit.m[o.equip] });
  });
  return fixed;
}
/** وحدات موقع بعينه (للتحقق من اختيار الوحدة) */
function roomUnits_(hotelId, floorId, room) {
  var nr = function (x) { return String(x || '').replace(/[\s-]/g, '').toUpperCase(); };
  var r = Db.find('Rooms', function (x) { return x.hotel_id === hotelId && x.floor_id === floorId && nr(x.number) === nr(room); });
  return r ? Orders.csv(r.ac_units) : [];
}

/** وحدة التكييف المختارة عند الرفع: اختيارية، وتُقبل من وحدات الموقع فقط في الفندق المضبوط */
function acPick_(hotelId, d) {
  var e = String(d.equip || '').trim();
  if (!e || !acCoded_(hotelId)) return acCoded_(hotelId) ? '' : e;
  return roomUnits_(hotelId, d.floor_id, d.room).indexOf(e) !== -1 ? e : '';
}

/** الإدارة: ضبط وحدات التكييف في الفندق (تشغيل/إيقاف)، والتشغيل يوحّد أسماء الوحدات بالرموز القياسية بعددها */
function apiAdmAcCode(token, hotelId, on) {
  return adm_(token, function () {
    var h = Db.get('Hotels', hotelId);
    if (!h) throw new Error('الفندق غير موجود.');
    Db.update('Hotels', hotelId, { ac_code: on ? 1 : '' });
    return { fixed: on ? acRecode_(hotelId) : 0 };
  });
}

function floorsOf_(hotelId) {
  var rooms = Db.all('Rooms', function (r) { return r.hotel_id === hotelId; }), coded = acCoded_(hotelId);
  return Db.all('Floors', function (f) { return f.hotel_id === hotelId; }).sort(sortFloors_).map(function (f) {
    var u = null;
    if (coded) rooms.forEach(function (r) { if (r.floor_id !== f.floor_id) return; var us = Orders.csv(r.ac_units); if (us.length > 1) (u = u || {})[String(r.number)] = us; });
    return { u: u || undefined,
      id: f.floor_id, name: f.name, tower: String(f.tower || ''), label: floorLabel_(f), kind: f.kind === 'rooms' ? 'rooms' : 'service',
      facilities: rooms.filter(function (r) { return r.floor_id === f.floor_id && isFacility_(r, f); }).map(function (r) { return String(r.number); }),
      rooms: rooms.filter(function (r) { return r.floor_id === f.floor_id && !isFacility_(r, f); }).map(function (r) { return String(r.number); })
    };
  });
}

/** رقم غرفة قد يبدأ بحرف: A101 أو B-12 أو 0101 → {pre, num, width} */
function roomParts_(v) {
  var m = String(v == null ? '' : v).trim().replace(/\s+/g, '').toUpperCase().match(/^([A-Z]{0,3}-?)(\d{1,6})$/);
  return m ? { pre: m[1], num: parseInt(m[2], 10), width: m[2].length } : null;
}
function roomName_(p, n) { var d = String(n); while (d.length < p.width) d = '0' + d; return p.pre + d; }

/** تخطيط الفندق الكامل لشاشة المشرف */
function hotelLayout_(hotelId) {
  var rooms = Db.all('Rooms', function (r) { return r.hotel_id === hotelId; });
  return Db.all('Floors', function (f) { return f.hotel_id === hotelId; }).sort(sortFloors_).map(function (f) {
    var rs = rooms.filter(function (r) { return r.floor_id === f.floor_id; });
    var rr = rs.filter(function (r) { return !isFacility_(r, f); });
    var nums = rr.map(function (r) { var p = roomParts_(r.number); return p ? { n: p.num, s: String(r.number) } : null; }).filter(Boolean).sort(function (a, b) { return a.n - b.n; });
    return {
      id: f.floor_id, name: f.name, tower: String(f.tower || ''), kind: f.kind === 'rooms' ? 'rooms' : 'service',
      rooms: rr.length, from: nums.length ? nums[0].s : null, to: nums.length ? nums[nums.length - 1].s : null,
      acPer: rr.length ? Orders.csv(rr[0].ac_units).length : 0,
      ac: rr.reduce(function (a, r) { return a + Orders.csv(r.ac_units).length; }, 0),
      facilities: rs.filter(function (r) { return isFacility_(r, f); }).map(function (r) { return { id: r.room_id, name: String(r.number), units: Orders.csv(r.ac_units), ftype: r.ftype || '', lease: Orders.truthy(r.lease) }; })
    };
  });
}

var ELEV_FIELDS = ['tower', 'kind', 'brand', 'capacity_kg', 'persons', 'stops', 'floors_served', 'install_year', 'serial', 'notes'];

function elevatorCards_(hotelId) {
  return Db.all('Elevators', function (e) { return e.hotel_id === hotelId && String(e.active).toUpperCase() !== 'FALSE'; }).map(function (e) {
    var o = { id: e.elev_id, name: e.name };
    ELEV_FIELDS.forEach(function (k) { o[k] = e[k] === undefined || e[k] === null ? '' : String(e[k]); });
    return o;
  });
}

function elevatorsOf_(hotelId) {
  return Db.all('Elevators', function (e) { return e.hotel_id === hotelId && String(e.active).toUpperCase() !== 'FALSE'; })
    .map(function (e) { return e.name; });
}

/** مرفقات التقارير: صورة أو PDF (حتى 3) في مجلد الصور، وتعيد معرّفات Drive */
// حفظ المرفقات في Drive (مراجعة سجل البطء 5 ديسمبر: «المعالجة» 3–9 ث كانت Drive): مشاركة كل ملف وحده كانت تأخذ ثانية أو أكثر،
// فصارت المشاركة بالرابط على المجلد مرة واحدة والملفات ترثها (PH_SHARED)، وإن رفض الحساب مشاركة المجلد تبقى لكل ملف كما كانت.
// وزمن Drive يُحسب في «اتصالات خارجية» بسجل البطء.
function photoFolder_() {
  var id = Db.setting('photos_folder_id'), folder = DriveApp.getFolderById(id), P = PropertiesService.getScriptProperties(), shared = P.getProperty('PH_SHARED') === String(id);
  if (!shared) { try { folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); P.setProperty('PH_SHARED', String(id)); shared = true; } catch (e) { shared = false; } }
  return { folder: folder, shared: shared };
}
function putFiles_(list, prefix, max, re) {
  if (!list || !list.length) return [];
  var t0 = Date.now();
  try {
    var F = photoFolder_();
    return list.slice(0, max).map(function (dataUrl, i) {
      var m = String(dataUrl).match(re);
      if (!m) throw new Error(re === IMG_RE_ ? 'صيغة الصورة غير مقبولة.' : 'صيغة المرفق غير مقبولة: صورة أو PDF.');
      var ext = m[1] === 'application/pdf' ? '.pdf' : '.jpg';
      var f = F.folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], prefix + '-' + Date.now() + '-' + i + ext));
      if (!F.shared) { try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* قد يمنعها الحساب */ } }
      return f.getId();
    });
  } finally { if (typeof Perf !== 'undefined') { Perf.net = (Perf.net || 0) + 1; Perf.netMs = (Perf.netMs || 0) + (Date.now() - t0); } }
}
var IMG_RE_ = /^data:(image\/\w+);base64,(.+)$/, FILE_RE_ = /^data:(image\/[\w.+-]+|application\/pdf);base64,(.+)$/;
function saveFiles_(list, prefix, max) { return putFiles_(list, prefix, max || 3, FILE_RE_); }
function savePhotos_(list, prefix) { return putFiles_(list, prefix, 6, IMG_RE_); }

function ensureSchemaVersion_() {
  if (String(Db.setting('schema_version')) === String(SCHEMA_VERSION)) return;
  // الترقية مرة واحدة تحت القفل، حتى لا يتزامن فتح الصفحات ومشغّل تيليجرام بعد النشر
  Db.withLock(function () {
    Db.reset();
    if (String(Db.setting('schema_version')) === String(SCHEMA_VERSION)) return;
    upgradeSchema_();
  });
}
function upgradeSchema_() {
  // علاج البطء (2 ديسمبر): الترقية لا تُبطل كل الذاكرة المؤقتة، بل الجداول التي تغيّرت أعمدتها فقط
  // (والكتابات بعدها عبر Db تجدد إصدار جداولها تلقائياً)، ولا تقرأ عناوين الجداول المحفوظة في الذاكرة
  var rep = ensureTables_(Db.ss(), true);
  Db.bumpTables(rep.changed);
  Db.reset();
  seedMissingLists_();
  Db.all('Hotels').forEach(function (h) { ensureCorridors_(h.hotel_id); });
  // v54: رمز وحدات المرافق صار AC1-المرفق (كان «المرفق 1»): يُعاد توحيد الفنادق المضبوطة
  if (Number(Db.setting('schema_version')) < 54) Db.all('Hotels').forEach(function (h) { if (acCoded_(h.hotel_id)) acRecode_(h.hotel_id); });
  // v47: مدير الإشراف يدخل بكلمة مرور من «فريق التشغيل»: رقمه القديم يُلغى ويصير «لم يدخل بعد» حتى تُرسل له بيانات الدخول
  if (Number(Db.setting('schema_version')) < 47) {
    Db.all('Users', function (u) { return u.role === 'supmgr' && !u.temp_until; }).forEach(function (u) { Db.update('Users', u.user_id, { secret_hash: '', salt: '', must_change: true }); });
  }
  // v60: المرافق المؤجرة بعلامة «قابل للتأجير» (المحلات التجارية تأخذها)، والمخالفات صارت إجراءات تصحيحية (sent ← open)
  if (Number(Db.setting('schema_version')) < 60) {
    Db.all('Rooms', function (r) { return r.kind === 'facility' && String(r.ftype || '') === 'محلات تجارية' && !Orders.truthy(r.lease); }).forEach(function (r) { Db.update('Rooms', r.room_id, { lease: true }); });
    Db.all('LsViols', function (v) { return v.status === 'sent'; }).forEach(function (v) { Db.update('LsViols', v.viol_id, { status: 'open' }); });
  }
  // v57: وسم التكرار السابق في معالجات المكافحة (المنطقة نفسها بالنوع نفسه في اليوم نفسه) فلا يُحسب، ولا يُحذف شيء
  if (Number(Db.setting('schema_version')) < 57) {
    try { Db.all('Hotels').forEach(function (h) { var o = Ops.dupScan(h.hotel_id); Object.keys(o).forEach(function (id) { if (id !== '__pend') Db.update('PestLogs', id, { dup_zones: o[id].join(',') }); }); }); } catch (e) { }
  }
  // v56: العمليات في الفترة بنوعها في ملخص المؤشرات (kr/kc/open/stopped): إعادة الحساب
  if (Number(Db.setting('schema_version')) < 56) { try { Kpi.rebuild(); } catch (e) { } }
  // v37: خدمات التكييف صارت لكل عقد (كانت قائمة عامة واحدة): تُنسخ القائمة الحالية لكل عقد تكييف بلا خدمات
  if (Number(Db.setting('schema_version')) < 37) {
    var seedSv = svcSeed_();
    Db.all('Contracts').forEach(function (c) { if (c.type === 'ac' && !svcOf_(c).length) Db.update('Contracts', c.contract_id, { services: seedSv }); });
  }
  // v32: بداية القياس الفعلي (تهيئة الإطلاق)، وإعادة حساب الملخص دونها
  if (Number(Db.setting('schema_version')) < 32) {
    if (!Db.find('Settings', function (r) { return r.key === 'measure_from'; })) Db.insert('Settings', { key: 'measure_from', value: Kpi.LIVE_DEFAULT, note: 'بداية القياس الفعلي: لا يُحسب ما قبله في الأداء والتقييم' });
    try { Kpi.rebuild(); } catch (e) { }
  }
  // v26: المؤشر يُقاس من 100 ويُضرب في وزنه؛ أوزان التشكيلة الجديدة لكل نوع، وإعادة حساب الملخص
  // v27: المؤشرات الأربعة الثابتة لكل العقود بأوزانها، وإعادة حساب الملخص
  if (Number(Db.setting('schema_version')) < 27) {
    Db.rewrite('Thresholds', SEED_THRESHOLDS.map(function (r) { return { type: r[0], kpi: r[1], full: 0, half: 0, weight: r[4] }; }));
    try { Kpi.rebuild(); } catch (e) { }
  }
  var row = Db.find('Settings', function (r) { return r.key === 'schema_version'; });
  if (row) Db.update('Settings', 'schema_version', { value: SCHEMA_VERSION });
  else Db.insert('Settings', { key: 'schema_version', value: SCHEMA_VERSION, note: 'إصدار هيكل الجداول' });
}

// ───────── فريق العمل: رفع الطلب ─────────
function apiReqBoot(code) {
  ensureSchemaVersion_();
  var h = Orders.hotelByCode(code);
  return {
    hotel: { code: h.code, name: h.name, towers: towersOf_(h), brand: h.brand || 'nawazi' },
    floors: floorsOf_(h.hotel_id),
    elevators: elevatorsOf_(h.hotel_id), ust: Stops.open(h.hotel_id),
    has: { ac: !!Orders.activeContract(h.hotel_id, 'ac'), el: !!Orders.activeContract(h.hotel_id, 'el'), pc: !!Orders.activeContract(h.hotel_id, 'pc'), sf: !!Orders.activeContract(h.hotel_id, 'sf') },
    pests: listsFor_('pc').pest,
    syms: { ac: listsFor_('ac').sym, el: listsFor_('el').sym, sf: listsFor_('sf').sym },
    sfu: Safety.units(h.hotel_id), sf: Safety.meta(),
    // الطلبات المفتوحة (موقعها فقط) لتنبيه الرافع إن كان نفس الموقع مرفوعاً
    open: Db.all('WorkOrders', function (o) { return o.hotel_id === h.hotel_id && Orders.OPEN.indexOf(o.status) !== -1; }).map(function (o) {
      return { id: o.wo_id, type: o.type, floor_id: o.floor_id, room: String(o.room || ''), equip: o.equip || '', sym: o.symptom || '', sys: o.sys || '' };
    }),
    i18n: i18nPairs_()
  };
}

/** باركود الطلبات: بلاغ مكافحة يظهر مباشرة على خريطة المتعهد والإشراف */
function apiReqPest(code, d) {
  return Db.withLock(function () {
    d = d || {};
    var h = Orders.hotelByCode(code);
    d.photos = savePhotos_(d.photos, 'PF');
    return Ops.reqFlag(h, d);
  });
}
/** مشرف النظام ومدير الفندق والمناوب: «طلب مكافحة» من الخدمات المساندة */
function apiSvcPestFlag(token, d) {
  var s = Auth.need(token, ['admin', 'gm', 'duty', 'fo']);
  d = d || {}; if (d.kind !== 'ready') d.kind = 'infest'; d.photos = savePhotos_(d.photos, 'PF');
  return act_(function () { var n = Ops.flag(s, d); return { n: n }; }, function () { return supBoot_(s); });
}

function apiReqSubmit(code, d) {
  return Db.withLock(function () {
    var h = Orders.hotelByCode(code);
    if (['ac', 'el', 'sf'].indexOf(d.type) === -1) throw new Error('اختر نوع المشكلة.');
    if (!String(d.name || '').trim()) throw new Error('اكتب اسمك.');
    if (d.type === 'sf' && !Safety.isSys(d.sys)) throw new Error('اختر النظام.');
    if (d.type === 'sf' && !Safety.SEV[d.sev]) throw new Error('اختر الوضع.');
    if (d.type === 'sf' && !d.floor_id) throw new Error('اختر الدور أو المكان.');
    if (!d.symptom && !String(d.description || '').trim()) throw new Error('اختر المشكلة أو اكتب وصفها.');
    if (d.type === 'ac') d.equip = acPick_(h.hotel_id, d);
    var photos = savePhotos_(d.photos, 'REQ');
    // لا طلب مكرر (قرار صاحب المشروع 26 نوفمبر): طلب مفتوح على المصعد نفسه أو الموقع نفسه ← يُضاف التوصيف إليه ولا يُنشأ جديد
    Stops.guard(h.hotel_id, d.type, d.equip);
    var dup = Orders.dupOpen(h.hotel_id, d.type, d.floor_id, d.room, d.equip, d.sys);
    if (dup) { var dr = Orders.addToDup(dup, String(d.name).trim(), d.symptom, d.description, d.trapped === 'yes', photos, d.sev, d.equip); Kpi.touch([dup.wo_id]); Tg.refresh([dup.wo_id]); if (dr.dup.sev === 'cr') Tg.post(dup.wo_id); return dr; }
    var r = Orders.create({
      hotel_id: h.hotel_id, type: d.type, kind: 'corrective', source: 'requester', sys: d.sys, sev: d.sev,
      floor_id: d.floor_id, room: d.room, equip: d.equip, symptom: d.symptom, trapped: d.trapped === 'yes',
      requester: String(d.name).trim(), description: d.description, photos: photos
    }, String(d.name).trim());
    var con = r.order.con_id ? Db.get('Contractors', r.order.con_id) : null;
    Kpi.touch([r.order.wo_id]);
    Tg.post(r.order.wo_id);
    return {
      id: r.order.wo_id,
      con: con ? con.name : '',
      resp: r.contract ? (r.order.trapped ? 0 : d.type === 'sf' ? (Safety.respTarget(r.contract, r.order.sev) || null) : Number(r.order.priority === 'urgent' ? r.contract.resp_urgent : r.contract.resp_normal)) : null
    };
  });
}

// ───────── المتعهد ─────────
// الدخول بلا قفل: لا يكتب في ملف البيانات (الجلسة ومحاولات الخطأ في CacheService)، والترقية تأخذ قفلها بنفسها
function apiConLogin(code, pin, geo) {
  ensureSchemaVersion_();
  var h = Orders.hotelByCode(code);
  var r = Auth.conLogin(h, pin);
  if (!Orders.activeContract(h.hotel_id, r.con.type, r.con.con_id)) {
    Auth.logout(r.token);
    throw new Error('لا يوجد عقد ساري لك في ' + h.name + '. راجع مهندس الصيانة.');
  }
  if (Orders.truthy(h.geo_con)) { try { Ops.geoCheck(h, geo); } catch (e) { Auth.logout(r.token); throw e; } }
  return { token: r.token, boot: conBoot_(Auth.session(r.token)) };
}

function apiConWebLogin(pin) {
  ensureSchemaVersion_();
  var r = Auth.conWebLogin(pin);
  return { token: r.token, boot: conBoot_(Auth.session(r.token)) };
}
/** (ج) ردّ خفيف: الإجراءات المتكررة (تُعلن BOOT_LITE_) لا تعيد التقييمات والتذاكر وتقييم المؤسسة، فتدمجها الواجهة مع ما عندها */
var BOOT_LITE_ = false;
var LITE_NOW_ = false;
function bootLite_() { return LITE_NOW_ || (BOOT_LITE_ && Db.locked()); }
/**
 * الكتابة تحت القفل، ثم بناء الإقلاع بعد فكّه: القراءة لا تحتاج قفلاً، فلا ينتظر بقية المستخدمين
 * قراءات هذا المستخدم. بلا Db.reset(): ذاكرة Db متسقة بعد الكتابة (norm_)، فلا يُعاد قراءة ما قُرئ.
 * lite: الرد الخفيف (ج) كما كان داخل القفل (BOOT_LITE_ عند الإجراءات المتكررة).
 */
function act_(write, boot) {
  var out = Db.withLock(write) || {};
  if (boot) {
    var prev = LITE_NOW_; LITE_NOW_ = !!BOOT_LITE_;
    try { out.boot = boot(); } finally { LITE_NOW_ = prev; }
  }
  return out;
}
function conBoot_(s) { var b = conBoot_raw(s); if (bootLite_()) { Object.keys(b).forEach(function (k) { if (b[k] === undefined) delete b[k]; }); b.__lite = true; } return b; }
function conBoot_raw(s) {
  var LT = bootLite_();
  var con = Db.get('Contractors', s.id);
  var R = Orders.refs();
  var since = Date.now() - 60 * 864e5;
  var mine = Db.all('WorkOrders', function (o) { return o.con_id === s.id; });
  var jobs = [], archive = [];
  mine.forEach(function (o) {
    if (Orders.OPEN.indexOf(o.status) !== -1) {
      var jv = Orders.view(R, o, true);
      // زيارة اليوم في فندق العملية (للويب: يُرسل التقرير إن سُجّل الوصول من الباركود)
      if (!o.arrived_at) { var vt = Orders.visitToday(s.id, o.hotel_id); jv.vis = !!(vt && !vt.out); }
      jobs.push(jv);
    }
    else if ((Orders.ms(o.closed_at) || 0) >= since) archive.push(Orders.view(R, o, true));
  });
  jobs.sort(function (a, b) { return (b.trapped - a.trapped) || (a.created - b.created); });
  archive.sort(function (a, b) { return b.closed - a.closed; });

  // أرقام سريعة من نفس البيانات المقروءة
  var today = rdate_(new Date(), 'yyyy-MM-dd');
  var month = today.slice(0, 7);
  var doneToday = mine.filter(function (o) { return o.submitted_at && rdate_(new Date(o.submitted_at), 'yyyy-MM-dd') === today; }).length;
  var resp = mine.filter(function (o) { return o.arrived_at && o.assigned_at && rdate_(new Date(o.assigned_at), 'yyyy-MM') === month; })
    .map(function (o) { return Math.max(0, (Orders.ms(o.arrived_at) - Orders.ms(o.assigned_at)) / 60000); });
  var hotels = {};
  R.contracts.filter(function (c) { return c.con_id === s.id; }).forEach(function (c) {
    Orders.csv(c.hotel_ids).forEach(function (hid) {
      var h = R.hotels[hid];
      if (h) {
        var all = elevatorsOf_(hid), inC = Orders.csv(c.elevator_ids).filter(function (e) { return all.indexOf(e) !== -1; });
        hotels[hid] = { id: hid, name: h.name, brand: h.brand || 'nawazi', acCode: acCoded_(hid), resp: Number(c.resp_normal) || null, floors: floorsOf_(hid), elevators: all, mine: inC.length ? inC : all, pm: Number(c.pm_per_month) || 0, sfpm: c.type === 'sf' ? Safety.pmPlan(c) : undefined };
        // خدمات التكييف في عقده (قائمة خاصة بالعقد)
        if (c.type === 'ac') { var cp = pricesOf_(c), pk = {}, anyP = false; Object.keys(cp).forEach(function (k) { if (cp[k] !== '' && cp[k] != null && !isNaN(Number(cp[k]))) { pk[svcNorm_(k)] = 1; anyP = true; } });
          // الخدمة بلا سعر في العقد = غير مشمولة، فلا تظهر للفني (بلاغ 29 نوفمبر)
          hotels[hid].cons = { ac: { services: svcOf_(c).filter(function (x) { return !anyP || pk[svcNorm_(x.ar)] || x.q || x.ar === REPL_.comp || x.ar === REPL_.unit; }) } }; }
        // السلامة: وحدات الفندق وخطة الفحص الدوري لكل نظام
        if (c.type === 'sf') { var sfm = Safety.hotelMeta(hid); hotels[hid].sfu = Safety.units(hid); hotels[hid].sfpm = Safety.pmPlan(c); hotels[hid].sfit = sfm.items; hotels[hid].sfask = sfm.asks; }
        // جدول الزيارات الدورية وحالة المعدات (المصاعد والسلامة)
        if (c.type === 'el' || c.type === 'sf') { hotels[hid].plans = Plans.list(hid, c.type).filter(function (p) { return p.con === s.id; }); hotels[hid].ust = Stops.open(hid).filter(function (x) { return x.k === c.type; }); }
      }
    });
  });
  // «لا ينطبق» من آخر زيارة دورية لكل مصعد، لتُعبّأ تلقائياً
  var pmLast = {};
  mine.filter(function (o) { return o.kind === 'periodic' && o.report; }).sort(function (a, b) { return Orders.ms(a.created_at) - Orders.ms(b.created_at); }).forEach(function (o) {
    var reps = o.report; if (typeof reps === 'string') { try { reps = JSON.parse(reps); } catch (e) { reps = []; } }
    (Array.isArray(reps) ? reps : [reps]).forEach(function (r) { if (r && r.grid) Object.keys(r.grid).forEach(function (u) { pmLast[u] = String(r.grid[u]).replace(/[^n]/g, 'x'); }); });
  });
  // اقتراح الجزء والسبب حسب الملاحظة، من تاريخ نفس نوع الخدمة (الجدول مقروء أصلاً)
  var sg = {};
  Db.all('WorkOrders', function (o) { return o.type === con.type && o.report; }).forEach(function (o) {
    var reps = o.report; if (typeof reps === 'string') { try { reps = JSON.parse(reps); } catch (e) { reps = []; } }
    (Array.isArray(reps) ? reps : [reps]).forEach(function (r) {
      if (!r || !r.sym || ['fix', 'diag'].indexOf(r.outcome) === -1) return;
      var x = sg[r.sym] = sg[r.sym] || { part: {}, cause: {} };
      if (r.part) x.part[r.part] = (x.part[r.part] || 0) + 1;
      (r.cause || []).forEach(function (c) { x.cause[c] = (x.cause[c] || 0) + 1; });
    });
  });
  var top3 = function (o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, 3); };
  var sugg = {};
  Object.keys(sg).forEach(function (k) { sugg[k] = { part: top3(sg[k].part), cause: top3(sg[k].cause) }; });
  var here = R.hotels[s.hotel_id] || {};
  return {
    visit: s.web ? null : Orders.visitToday(s.id, s.hotel_id),
    pmLast: pmLast,
    sugg: sugg,
    pest: con.type === 'pc' ? Ops.pestBoot(Object.keys(hotels)) : null,
    waste: con.type === 'wa' ? Ops.waVisits(Object.keys(hotels), Date.now() - 35 * 864e5) : null,
    water: con.type === 'wt' ? Water.conList(con.con_id) : null,
    mods: modsFor_(s),
    tickets: !modsFor_(s).tk ? [] : LT ? undefined : Tickets.forCon(con.con_id), org: !modsFor_(s).tk ? { hotels: [] } : LT ? undefined : Tickets.pendingOrg(con.con_id), tk: { types: Tickets.TYPES, topics: Tickets.TOPICS },
    claims: s.web && modsFor_(s).pay ? { list: Pay.conList(con.con_id), open: Pay.claimable(con.con_id) } : null,
    pcReports: con.type === 'pc' ? Ops.reportsDue(con.con_id) : null,
    pcTeam: con.type === 'pc' ? { names: Ops.team(con.con_id), hasLead: !!String((Db.find('Contracts', function (c) { return c.con_id === con.con_id && c.type === 'pc'; }) || {}).lead_name || '').trim(), types: Ops.CASE_TYPES,
      msgs: Ops.pestMsgs(function (m) { return m.con_id === con.con_id; }) } : null,
    evals: LT ? undefined : Ops.evalList(function (e) { return e.con_id === s.id; }),
    cas: Quality.list(R, function (c) { return c.con_id === s.id; }),
    me: { id: con.con_id, name: con.name, type: con.type, lang: con.lang || 'ar', lead: s.lead_name || '' },
    hotel: { id: s.hotel_id, name: here.name || (s.web ? 'كل الفنادق' : ''), brand: s.web ? '' : (here.brand || 'nawazi') },
    web: !!s.web,
    hotels: Object.keys(hotels).map(function (k) { return hotels[k]; }),
    jobs: jobs, archive: archive.slice(0, 50),
    stats: {
      open: jobs.filter(function (j) { return ['assigned', 'in_progress', 'parts'].indexOf(j.status) !== -1; }).length,
      waiting: jobs.filter(function (j) { return j.status === 'review' || j.status === 'matching'; }).length,
      today: doneToday,
      resp: resp.length ? Math.round(resp.reduce(function (a, b) { return a + b; }, 0) / resp.length) : null,
      respN: resp.length,
      target: (hotels[s.hotel_id] || {}).resp || null
    },
    lists: listsFor_(con.type),
    sf: con.type === 'sf' ? Safety.meta() : undefined,
    i18n: i18nPairs_()
  };
}

function apiConBoot(token) { var s = Auth.need(token, ['contractor']); ensureSchemaVersion_(); return conBoot_(s); }

/** action: submit | new | rescue */
function apiConAct(token, action, woId, d) { BOOT_LITE_ = true;
  var s = Auth.need(token, ['contractor']);
  d = d || {};
  if (s.web) {
    // قائد فريق المصاعد يرفع الصيانة الدورية من مكتبه (قرار صاحب المشروع 3 ديسمبر)
    var leadPm = action === 'new' && d.outcome === 'pm' && !!s.lead && (Db.get('Contractors', s.id) || {}).type === 'el';
    if (!leadPm && action !== 'submit' && action !== 'tech' && action !== 'paccept' && action !== 'pmod' && action !== 'sfcfg' && action !== 'plan' && action !== 'planm') throw new Error('هذا الإجراء من الفندق فقط: امسح باركود أعوان.');
  }
  // حفظ الملفات في Drive قبل القفل
  d.photos = savePhotos_(d.photos, woId || 'NEW');
  d.att = saveFiles_(d.att, 'RPT-' + (woId || 'NEW'));
  return act_(function () {
    var res = { msg: '' };
    if (action === 'leave') {
      if (s.web) throw new Error('تسجيل المغادرة من باركود أعوان في الفندق.');
      var lt = Orders.leave(s.id, s.hotel_id);
      return { result: { left: lt.getTime(), msg: 'سُجّلت مغادرتك' } };
    }
    if (action === 'arrive') {
      if (s.web) throw new Error('تسجيل الوصول من باركود أعوان في الفندق.');
      var arr = Orders.arrive(s.id, s.hotel_id, Array.isArray(d.ids) ? d.ids : null);
      Kpi.touch(arr); Tg.refresh(arr);
      return { result: { ids: arr, msg: 'سُجّل وصولك' } };
    }
    if (action === 'sfcfg') {
      // المسح الأولي: المتعهد يؤكد ما كان «لا أعلم» في تهيئة أنظمة السلامة
      var conS = Db.get('Contractors', s.id), hidS = s.web ? d.hotel_id : s.hotel_id;
      if (!conS || conS.type !== 'sf' || !Orders.activeContract(hidS, 'sf', s.id)) throw new Error('لا يوجد عقد سلامة ساري لك في هذا الفندق.');
      var rS = Safety.answer(hidS, d.ans || {}, (d.by ? String(d.by).trim() + ' · ' : '') + conS.name);
      return { result: { msg: 'سُجّل التأكيد (' + rS.n + ' بنود)، وتصل للمهندس' } };
    }
    if (action === 'plan') {
      // جدول الزيارات الدورية: المتعهد (القائد أو رقم الشركة) يرفع موعد زيارته
      var conL = Db.get('Contractors', s.id) || {}, hidL = s.web ? d.hotel_id : s.hotel_id;
      Plans.save(hidL, conL.type, d, (s.lead_name ? s.lead_name + ' · ' : '') + (conL.name || ''), s.id);
      return { result: { msg: d.cancel ? 'أُلغي الموعد' : 'سُجّل موعد الزيارة، ويظهر للمهندس ومدير الفندق' } };
    }
    if (action === 'planm') {
      var conM = Db.get('Contractors', s.id) || {}, hidM = s.web ? d.hotel_id : s.hotel_id;
      var nM = Plans.saveMonth(hidM, conM.type, d.month, d.rows, (s.lead_name ? s.lead_name + ' · ' : '') + (conM.name || ''), s.id);
      return { result: { msg: nM ? 'حُفظ جدول الشهر، ويظهر للمهندس ومدير الفندق' : 'حُفظ الجدول بلا مواعيد' } };
    }
    if (action === 'pmstop') {
      // المتعهد يبدأ الصيانة الدورية من الفندق: المصاعد المختارة (أو أنظمة السلامة) «تحت الصيانة الدورية» حتى يُرسل تقريرها
      if (s.web) throw new Error('بدء الصيانة الدورية من باركود أعوان في الفندق.');
      var conP = Db.get('Contractors', s.id) || {}, kP = conP.type;
      if ((kP !== 'el' && kP !== 'sf') || !Orders.activeContract(s.hotel_id, kP, s.id)) throw new Error('لا يوجد عقد مصاعد أو سلامة ساري لك في هذا الفندق.');
      var uP = (d.units || []).map(String);
      if (kP === 'sf') uP = Db.all('SafetyUnits', function (u) { return u.hotel_id === s.hotel_id && String(u.active).toUpperCase() !== 'FALSE' && uP.indexOf(u.sys) !== -1; }).map(function (u) { return String(u.name); });
      var nP = Stops.stop(s.hotel_id, kP, uP, 'pm', 'صيانة دورية', d.note || '', '', (s.lead_name || conP.name || 'المتعهد'));
      return { result: { msg: 'بدأت الصيانة الدورية (' + nP + ')، وتنتهي بإرسال تقريرها' } };
    }
    if (action === 'paccept') { Orders.pjAccept(s, woId, false); return { result: { msg: 'سُجّل استلامك لأمر العمل' } }; }
    if (action === 'pmod') { Orders.pjModReq(s, woId, d.note); return { result: { msg: 'أُرسل طلب التعديل للمهندس' } }; }
    if (action === 'submit') res = Orders.conSubmit(s, woId, d);
    else if (action === 'new') res = Orders.conNew(s, d);
    else if (action === 'tech') res = Orders.techReport(s, d);
    else if (action === 'rescue') { if (!s.web) Orders.arrive(s.id, s.hotel_id, [woId]); Orders.rescue(s, woId); }
    else throw new Error('إجراء غير معروف.');
    Kpi.touch([woId || res.id]);
    if (woId) Tg.refresh([woId]);
   
    return { result: res };
  }, function () { return conBoot_(s); });
}

// ───────── الموظفون ─────────
function apiStaffLogin(username, password) {
  return Db.withLock(function () {
    ensureSchemaVersion_();
    var r = Auth.staffLogin(username, password);
    return { token: r.token, must: r.must, role: r.user.role, name: r.user.name };
  });
}

function apiChangePassword(token, pw) { return Auth.changePassword(token, pw); }
function apiLogout(token) { Auth.logout(token); return true; }

/** أدوار المتابعة (اطلاع فقط + ملاحظة): الإدارة لكل الفنادق، ومدير الفندق ومدير التشغيل لفنادقهم */
var STAFF_ROLES = ['admin', 'engineer', 'management', 'gm', 'om', 'duty', 'fo'];
var VIEW_ROLES = ['management', 'gm', 'om', 'duty', 'fo'];
function scopeHotels_(s, R) {
  if (s.role === 'admin' || s.role === 'management') return Object.keys(R.hotels);
  return Orders.csv((Db.get('Users', s.id) || {}).hotel_ids);
}

function engBoot_(s) { var b = engBoot_raw(s); if (bootLite_()) { Object.keys(b).forEach(function (k) { if (b[k] === undefined) delete b[k]; }); b.__lite = true; } return b; }
function engBoot_raw(s) {
  var LT = bootLite_();
  if (s.must) throw new Error('غيّر كلمة المرور المؤقتة أولاً.');
  var me = Db.get('Users', s.id);
  var R = Orders.refs();
  var myHotels = scopeHotels_(s, R);
  var since = Date.now() - 30 * 864e5;
  var orders = Db.all('WorkOrders', function (o) {
    if (myHotels.indexOf(o.hotel_id) === -1) return false;
    return Orders.OPEN.indexOf(o.status) !== -1 || (Orders.ms(o.closed_at) || 0) >= since;
  }).map(function (o) { return Orders.view(R, o, false); });
  orders.sort(function (a, b) { return (b.trapped - a.trapped) || (b.created - a.created); });
  var today = rdate_(new Date(), 'yyyy-MM-dd');
  var dayOf = function (t) { return t ? rdate_(new Date(t), 'yyyy-MM-dd') : ''; };
  return {
    me: { name: me.name, role: s.role, lang: me.lang || 'ar', email: me.email || '' },
    mods: modsFor_(s),
    pjCons: LT || (s.role !== 'admin' && s.role !== 'engineer') ? undefined : Object.keys(R.cons).map(function (k) { var c = R.cons[k]; return { id: c.con_id, name: c.name, type: c.type }; }),
    hotels: myHotels.map(function (id) {
      var h = R.hotels[id] || {};
      var cons = {};
      ['ac', 'el', 'sf'].forEach(function (t) {
        var c = Orders.activeContract(id, t);
        if (c) cons[t] = { cid: c.con_id, name: (R.cons[c.con_id] || {}).name || '', resp: Number(c.resp_normal) || null, urgent: Number(c.resp_urgent) || null, prices: pricesOf_(c), services: t === 'ac' ? svcOf_(c) : [], pm: t === 'el' ? (Number(c.pm_per_month) || 0) : 0,
          sev: t === 'sf' ? { cr: Safety.respTarget(c, 'cr'), md: Safety.respTarget(c, 'md'), mn: Safety.respTarget(c, 'mn') } : undefined, sfpm: t === 'sf' ? Safety.pmPlan(c) : undefined };
      });
      return { id: id, name: h.name, brand: h.brand || 'nawazi', kind: siteKind_(h), floors: floorsOf_(id), elevators: elevatorsOf_(id), sfu: cons.sf ? Safety.units(id) : [], sfx: cons.sf ? { ge2pu: Safety.hotelMeta(id).ge2pu } : undefined, cons: cons, ust: Stops.open(id), plans: Plans.list(id) };
    }),
    orders: orders,
    cons: Object.keys(R.cons).map(function (k) { var c = R.cons[k]; return { id: c.con_id, name: c.name, type: c.type }; }),
    reasons: listsFor_('ac').reject.map(function (x) { return x.ar; }),
    syms: { ac: listsFor_('ac').sym.map(function (x) { return x.ar; }), el: listsFor_('el').sym.map(function (x) { return x.ar; }), sf: listsFor_('sf').sym.map(function (x) { return x.ar; }) },
    sf: Safety.meta(),
    cas: Quality.list(R, function (c) { return myHotels.indexOf(c.hotel_id) !== -1; }),
    notes: notesFor_(s, myHotels, 'maint'),
    water: Water.staffBoot(s, myHotels),
    tickets: !modsFor_(s).tk ? [] : LT ? undefined : Tickets.visibleTo(s, myHotels),
    org: LT ? undefined : Tickets.orgResults(myHotels),
    evals: LT ? undefined : Ops.evalList(function (e) { var hs = Orders.csv(e.hotel_ids); return (VIEW_ROLES.indexOf(s.role) !== -1 || s.role === 'admin' || ['ac', 'el', 'sf'].indexOf(e.type) !== -1) && hs.some(function (h) { return myHotels.indexOf(h) !== -1; }); }),
    stats: {
      decidedToday: orders.filter(function (o) { return dayOf(o.decided) === today; }).length,
      closedToday: orders.filter(function (o) { return o.status === 'closed' && dayOf(o.closed) === today; }).length
    },
    i18n: i18nPairs_()
  };
}

function apiEngBoot(token) {
  var s0 = Auth.session(token); if (s0 && s0.role === 'supmgr') return { supmgr: true };   // مدير الإشراف دخل من فريق التشغيل: الواجهة تنتقل لصفحة الإشراف
  var s = Auth.need(token, STAFF_ROLES.concat(['fin', 'cs', 'tn'])); ensureSchemaVersion_();
  if (s.role === 'cs' || s.role === 'tn') { var uc = Db.get('Users', s.id) || {}; if (s.must) throw new Error('غيّر كلمة المرور المؤقتة أولاً.'); return s.role === 'tn' ? Lease.tnBoot(s) : { me: { name: uc.name || '', role: 'cs', lang: uc.lang || 'ar' }, cs: true, hotels: [], ls: Lease.boot(s) }; }
  if (s.role === 'fin') { var u = Db.get('Users', s.id) || {}; return { me: { name: u.name || '', role: 'fin', lang: u.lang || 'ar' }, fin: true, hotels: [] }; }
  return engBoot_(s);
}

function apiEngAct(token, woId, action, d) { BOOT_LITE_ = true;
  var s = Auth.need(token, ['admin', 'engineer']);
  if (action === 'pdoc' || action === 'pedit') { d = d || {}; d.docs = pjDocFiles_(d.docs, 'PRJDOC-' + woId); }
  if (action === 'pedit') return act_(function () {
    var r = Orders.projEdit(s, woId, d);
    if (r.c && r.before) ctrLog_(token, r.c, 'terms', r.before, r.after, 'تعديل أمر العمل ' + woId + ' قبل الاستلام' + (r.req ? ': ' + r.req : ''), { noReason: true });
    return {};
  }, function () { return engBoot_(s); });
  return act_(function () {
    d = d || {};
    var to = Orders.engAct(s, woId, action, d);
    Kpi.touch(d.created ? [woId, d.created] : [woId]);
    if (action === 'assign') Tg.post(woId); else Tg.refresh([woId]);
    if (d.created) Tg.post(d.created);
    var mailed = '';
    if (action === 'paid' || action === 'prepay') {
      // إشعار إدارة المتعهد بالبريد (لا يمنع الإجراء إن تعذّر)
      try {
        var o = Db.get('WorkOrders', woId), me = Db.get('Users', s.id) || {};
        var m = Mail.notice(action, o, me, action === 'paid' ? (d || {}).receipt : (d || {}).date);
        if (m) { Mail.send(m, me.email, o.hotel_id, me); mailed = m.to; } else mailed = 'none';
      } catch (e) { mailed = 'fail'; }
    }
    return { to: to, mailed: mailed, created: d.created || '' };
  }, function () { return engBoot_(s); });
}

/** مطابقة جماعية: إغلاق عدة عمليات بتقييم واحد */
/** حالة المعدة (قرار صاحب المشروع 5 ديسمبر): المهندس ومشرف النظام يوقفان المصعد أو وحدة السلامة (تشغيلياً أو للصيانة الدورية) ويعيدانه للعمل، بسجل */
function apiEngUnitStop(token, hotelId, kind, units, st, reason, note, until) {
  var s = Auth.need(token, ['admin', 'engineer']);
  if (scopeHotels_(s, Orders.refs()).indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
  var me = Db.get('Users', s.id) || {};
  return act_(function () { var n = Stops.stop(hotelId, kind, units, st, reason, note, until, me.name || s.id); return { n: n }; }, function () { return engBoot_(s); });
}
/** لوحة الخدمات الفنية (قرار صاحب المشروع 5 ديسمبر): المرفوع والمغلق في الشهر لكل فندق وخدمة (العدد فقط، يُقرأ عند فتح اللوحة) */
function apiOpsMonth(token, month) {
  var s = Auth.need(token, STAFF_ROLES), my = scopeHotels_(s, Orders.refs());
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('اختر الشهر.');
  var a = new Date(month + '-01T00:00:00+03:00').getTime(), nx = new Date(a + 32 * 864e5), b = new Date(rdate_(nx, 'yyyy-MM') + '-01T00:00:00+03:00').getTime();
  var pick = function (o) { return my.indexOf(o.hotel_id) !== -1 && ['ac', 'el', 'sf'].indexOf(o.type) !== -1 && o.kind !== 'periodic' && o.kind !== 'report'; };
  var L = Db.all('WorkOrders', pick); if (a < Date.now() - 60 * 864e5) L = L.concat(Db.all('WorkOrdersArchive', pick));
  var R = {}, k = function (o) { var x = o.hotel_id + '|' + o.type; return R[x] = R[x] || { h: o.hotel_id, t: o.type, r: 0, c: 0, x: 0 }; };
  L.forEach(function (o) {
    var c = Orders.ms(o.created_at), z = Orders.ms(o.closed_at);
    if (c >= a && c < b) { if (o.decision === 'stop') k(o).x++; else k(o).r++; }
    if (o.status === 'closed' && z >= a && z < b) k(o).c++;
  });
  return { month: month, rows: Object.keys(R).map(function (x) { return R[x]; }) };
}

/** جدول الزيارات الدورية: المهندس ومشرف النظام يضيفان ويعدّلان ويلغيان */
function apiEngPlan(token, hotelId, type, d) {
  var s = Auth.need(token, ['admin', 'engineer']);
  if (scopeHotels_(s, Orders.refs()).indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
  var me = Db.get('Users', s.id) || {};
  return act_(function () { return { id: Plans.save(hotelId, type, d || {}, (me.name || s.id) + ' · مهندس الصيانة', '') }; }, function () { return engBoot_(s); });
}
/** جدول الشهر للمهندس ومشرف النظام (قرار صاحب المشروع 12 ديسمبر) */
function apiEngPlanMonth(token, hotelId, type, month, rows) {
  var s = Auth.need(token, ['admin', 'engineer']);
  if (scopeHotels_(s, Orders.refs()).indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
  var me = Db.get('Users', s.id) || {};
  return act_(function () { return { n: Plans.saveMonth(hotelId, type, month, rows || [], (me.name || s.id) + ' · ' + (s.role === 'admin' ? 'مشرف النظام' : 'مهندس الصيانة'), '') }; }, function () { return engBoot_(s); });
}
function apiEngUnitRun(token, hotelId, kind, unit, note) {
  var s = Auth.need(token, ['admin', 'engineer']);
  if (scopeHotels_(s, Orders.refs()).indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
  var me = Db.get('Users', s.id) || {};
  return act_(function () {
    var ids = Db.all('WorkOrders', function (o) { return o.hotel_id === hotelId && o.type === kind && o.down_from && !o.down_to; }).map(function (o) { return o.wo_id; });
    var n = Stops.run(hotelId, kind, String(unit), note, me.name || s.id);
    if (ids.length) Kpi.touch(ids);
    return { n: n };
  }, function () { return engBoot_(s); });
}

function apiEngBulkClose(token, ids, sat) {
  var s = Auth.need(token, ['admin', 'engineer']);
  return act_(function () {
    if (!(ids || []).length) throw new Error('حدّد العمليات.');
    var n = 0;
    ids.forEach(function (id) { Orders.engAct(s, id, 'close', { sat: sat }); n++; });
    Kpi.touch(ids);
    Tg.refresh(ids);
    return { n: n };
  }, function () { return engBoot_(s); });
}

/** طلب عرض سعر بالبريد بهوية نوازي، بعد مراجعة المهندس للتشخيص. preview=true للمعاينة فقط */
function apiEngRfq(token, woId, preview) {
  var s = Auth.need(token, ['admin', 'engineer']);
  var me = Db.get('Users', s.id) || {};
  var o = Db.get('WorkOrders', woId);
  if (!o) throw new Error('العملية غير موجودة.');
  if (o.status !== 'quote') throw new Error('العملية ليست بانتظار عرض سعر.');
  var m = Mail.rfq(o, me);
  if (preview) return { from: Mail.fromOf(o.hotel_id, me), to: m.to, cc: m.cc, subject: m.subject, html: m.html };
  var from = Mail.send(m, me.email, o.hotel_id, me); // البريد قبل القفل
  return act_(function () {
    Orders.engAct(s, woId, 'rfq', {});
    return { to: m.to, from: from };
  }, function () { return engBoot_(s); });
}

/** فتح عملية برقمها، من النشط أو الأرشيف */
function apiEngFind(token, woId) {
  var s = Auth.need(token, STAFF_ROLES);
  var id = String(woId || '').trim().toUpperCase();
  var o = Db.get('WorkOrders', id) || Db.get('WorkOrdersArchive', id);
  if (!o) throw new Error('لا توجد عملية بهذا الرقم.');
  if (scopeHotels_(s, Orders.refs()).indexOf(o.hotel_id) === -1) throw new Error('العملية ليست ضمن فنادقك.');
  var v = Orders.view(Orders.refs(), o, false);
  v.archived = !Db.get('WorkOrders', id);
  return v;
}

/** أمر عمل مشروع: المهندس (للأعمال الفنية) ومشرف النظام */
/** المستندات المرجعية لأمر عمل المشروع: تُحفظ في Drive قبل القفل (حتى 8 ملفات) */
function pjDocFiles_(docs, prefix) {
  docs = (docs || []).filter(function (x) { return x && x.data; }).slice(0, 8);
  if (!docs.length) return [];
  var ids = saveFiles_(docs.map(function (x) { return x.data; }), prefix, 8);
  return docs.map(function (x, i) { return { f: ids[i], n: x.n, t: x.t, v: x.v }; });
}

function apiEngProject(token, d) {
  var s = Auth.need(token, ['admin', 'engineer']);
  d = d || {};
  var photos = d.photos && d.photos.length ? savePhotos_(d.photos, 'PRJ') : [];
  d.docs = pjDocFiles_(d.docs, 'PRJDOC');
  var out = null;
  var res = act_(function () {
    out = Orders.projCreate(s, Object.assign({}, d, { photos: photos }));
    var c = Db.get('Contracts', out.contract_id);
    ctrLog_(token, c, 'new', {}, { type: 'pj', hotel_ids: d.hotel_id, start: d.start, end: d.end, value: String(d.amount) }, 'أمر عمل مشروع ' + out.id, { noReason: true, always: true });
    return out;
  }, function () { return engBoot_(s); });
  if (out && out.pin) { try { Object.assign(res, conMail_(out.con_id, { pin: out.pin })); } catch (e) { } }
  return res;
}

function apiEngCreate(token, d) {
  var s = Auth.need(token, ['admin', 'engineer', 'gm', 'om', 'duty']);
  d.photos = savePhotos_(d.photos, 'ENG');
  return act_(function () {
    if (d.type === 'ac') d.equip = acPick_(d.hotel_id, d);
    Stops.guard(d.hotel_id, d.type, d.equip);
    if (d.type === 'ac' || d.type === 'el' || d.type === 'sf') {
      var dup = Orders.dupOpen(d.hotel_id, d.type, d.floor_id, d.room, d.equip, d.sys);
      if (dup) { var me = Db.get('Users', s.id) || {}; var dr = Orders.addToDup(dup, me.name || s.id, d.symptom, d.description, d.trapped === 'yes', d.photos || [], d.sev, d.equip); Kpi.touch([dup.wo_id]); Tg.refresh([dup.wo_id]); if (dr.dup.sev === 'cr') Tg.post(dup.wo_id); return { id: dup.wo_id, dup: dr.dup }; }
    }
    var id = Orders.engCreate(s, d);
    Kpi.touch([id]);
    Tg.post(id);
    return { id: id };
  }, function () { return engBoot_(s); });
}

// ───────── ملاحظات الإدارة ومدير الفندق ومدير التشغيل ─────────
/** المهندس يرى ملاحظات الصيانة (تكييف، مصاعد، سلامة) لفنادقه؛ والمرسل يرى ما أرسله وهل اطُّلع عليه */
function notesFor_(s, hotels, to) {
  var since = Date.now() - 30 * 864e5, R = Orders.refs();
  return Db.all('Notes', function (n) {
    if (hotels.indexOf(n.hotel_id) === -1) return false;
    var mine = VIEW_ROLES.indexOf(s.role) !== -1 ? n.by_id === s.id : n.to === (to || 'maint');
    return mine && (!n.seen_at || (Orders.ms(n.created_at) || 0) >= since);
  }).map(function (n) {
    return { id: n.note_id, hotel_id: n.hotel_id, hotel: (R.hotels[n.hotel_id] || {}).name || '', service: n.service, to: n.to, wo_id: n.wo_id || '', text: n.text,
      by: n.by_name, role: n.by_role, created: Orders.ms(n.created_at), seen: Orders.ms(n.seen_at), seen_by: n.seen_by || '' };
  }).sort(function (a, b) { return b.created - a.created; });
}

/** d: {wo_id?} أو {hotel_id, service} + text. التكييف والمصاعد والسلامة ← مهندس الصيانة؛ النفايات والآفات ← الإشراف */
function apiNote(token, d) {
  var s = Auth.need(token, VIEW_ROLES);
  return act_(function () {
    var me = Db.get('Users', s.id), R = Orders.refs(), scope = scopeHotels_(s, R);
    var text = String(d.text || '').trim();
    if (!text) throw new Error('اكتب الملاحظة.');
    var hotelId = d.hotel_id, service = d.service, woId = '';
    if (d.wo_id) { var o = Db.get('WorkOrders', d.wo_id); if (!o) throw new Error('العملية غير موجودة.'); hotelId = o.hotel_id; service = o.type; woId = o.wo_id; }
    if (scope.indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
    if (['ac', 'el', 'sf', 'wa', 'pc'].indexOf(service) === -1) throw new Error('اختر الخدمة.');
    Db.insert('Notes', { hotel_id: hotelId, service: service, to: (service === 'wa' || service === 'pc') ? 'sup' : 'maint', wo_id: woId, text: text,
      by_id: s.id, by_name: me ? me.name : '', by_role: s.role, created_at: new Date() });
    return {};
  }, function () { return engBoot_(s); });
}

function apiNoteSeen(token, noteId) {
  var s = Auth.need(token, ['admin', 'engineer', 'supmgr']);
  return act_(function () {
    var n = Db.get('Notes', noteId), me = Db.get('Users', s.id);
    if (!n) throw new Error('الملاحظة غير موجودة.');
    if (s.role === 'supmgr' && (n.to !== 'sup' || Ops.supHotels(s).indexOf(n.hotel_id) === -1)) throw new Error('لا تملك صلاحية هذا الإجراء.');
    if (!n.seen_at) Db.update('Notes', noteId, { seen_at: new Date(), seen_by: me ? me.name : '' });
    return {};
  }, function () { return s.role === 'supmgr' ? supBoot_(s) : engBoot_(s); });
}

// ───────── الإجراء التصحيحي ─────────
function apiEngCA(token, d) {
  var s = Auth.need(token, ['admin', 'engineer']);
  return act_(function () { var c = Quality.create(s, d || {}); return { id: c.ca_id }; }, function () { return engBoot_(s); });
}
/** action: close (فعّال) · return (غير فعّال، يُعاد للمتعهد) */
function apiEngCAAct(token, caId, action, note) {
  var s = Auth.need(token, ['admin', 'engineer']);
  return act_(function () { Quality.verify(s, caId, action, note); return {}; }, function () { return engBoot_(s); });
}
function apiConCA(token, caId, text, photos) {
  var s = Auth.need(token, ['contractor']);
  var ph = savePhotos_(photos, caId);
  return act_(function () { Quality.respond(s, caId, text, ph); return {}; }, function () { return conBoot_(s); });
}

// ───────── لوحات الأداء (تقرأ من KpiSummary فقط) ─────────
/** للمهندس والإدارة والمشرف: فنادقهم · وللمتعهد: أرقامه فقط */
function apiKpiBoot(token) {
  var s = Auth.need(token, STAFF_ROLES.concat(['contractor']));
  var R = Orders.refs(), rows, hotels;
  if (s.role === 'contractor') {
    // لا معلومات مالية لدى المتعهد: لا أسعار ولا قيم قطع
    rows = Kpi.rows(function (r) { return r.con_id === s.id; }, 6).map(function (r) { if (r.d) { delete r.d.spend; delete r.d.spendN; delete r.d.acts; } return r; });
  } else {
    hotels = scopeHotels_(s, R);
    rows = Kpi.rows(function (r) { return hotels.indexOf(r.hotel_id) !== -1; }, 6);
  }
  var cons = {}, hs = {};
  rows.forEach(function (r) {
    var c = R.cons[r.con]; if (c) cons[r.con] = { id: c.con_id, name: c.name, type: c.type };
    var h = R.hotels[r.hotel]; if (h) hs[r.hotel] = { id: h.hotel_id, name: h.name, brand: h.brand || 'nawazi' };
  });
  return {
    rows: rows, thresholds: Kpi.thresholds(), kpis: Kpi.KPIS, subs: Kpi.SUBS, minN: Kpi.MIN_N,
    cls: (function () { var o = {}; Object.keys(cons).forEach(function (k) { o[k] = Kpi.clsOf(k); }); return o; })(),
    cons: Object.keys(cons).map(function (k) { return cons[k]; }),
    hotels: Object.keys(hs).map(function (k) { return hs[k]; }),
    month: Kpi.month(new Date()), window: Number(Db.setting('repeat_window_days')) || 30,
    prices: s.role === 'contractor' ? {} : (function () { var p = {}; R.contracts.slice().sort(function (a, b) { return Orders.ms(a.created_at) - Orders.ms(b.created_at); }).forEach(function (c) { var m = pricesOf_(c); Object.keys(m).forEach(function (k) { p[c.con_id + '|' + k] = Number(m[k]); }); }); return p; })(),
    pmTarget: (function () { var t = {}; R.contracts.forEach(function (c) { var pv = c.type === 'sf' ? Object.keys(Safety.pmPlan(c)).reduce(function (a, k) { return a + Safety.pmPlan(c)[k]; }, 0) : Number(c.pm_per_month); if (pv > 0) Orders.csv(c.hotel_ids).forEach(function (h) { t[c.con_id + '|' + h] = pv; }); }); return t; })()
  };
}

/** كشف الخدمات المنفذة للطباعة: خدمات العمليات المغلقة بعد المطابقة لمتعهد خلال فترة يختارها المستخدم */
/** سجلات المعدات (المصاعد): ملخص وخط زمني وقطع مستبدلة لفندق وفترة — للفريق، يُقرأ عند الطلب فقط */
function apiRecElev(token, hotelId, from, to) {
  var s = Auth.need(token, STAFF_ROLES);
  return Records.elevators(scopeHotels_(s, Orders.refs()), hotelId, from, to, false);
}

/** تقرير إغلاق الشهر: يُستدعى المحفوظ (ويصدر إن غاب عن شهر منتهٍ). المتعهد يرى تقرير المكافحة فقط (لا مبالغ) */
function apiMonthClose(token, type, conId, hotelId, month) {
  var s = Auth.need(token, STAFF_ROLES.concat(['supmgr', 'contractor']));
  if (type !== 'pc' && type !== 'el') throw new Error('تقرير إغلاق الشهر للمكافحة والمصاعد.');
  if (type === 'el' && (s.role === 'contractor' || s.role === 'supmgr')) throw new Error('غير مصرح.');
  var con = Db.get('Contractors', conId); if (!con || con.type !== type) throw new Error('المتعهد غير موجود.');
  var scope;
  if (s.role === 'contractor') { if (s.id !== conId) throw new Error('غير مصرح.'); scope = pcScope_(s, conId); }
  else if (s.role === 'supmgr') scope = Ops.supHotels(s);
  else scope = scopeHotels_(s, Orders.refs());
  var mine = {}; Db.all('Contracts', function (c) { return c.con_id === conId; }).forEach(function (c) { Orders.csv(c.hotel_ids).forEach(function (h) { mine[h] = 1; }); });
  var hs = scope.filter(function (h) { return mine[h]; }); if (!hs.length) throw new Error('لا فنادق لهذا المتعهد ضمن نطاقك.');
  if (!hotelId || hs.indexOf(hotelId) === -1) hotelId = hs[0];
  var r = MonthClose.get(type, conId, hotelId, month);
  r.hotels = hs.map(function (h) { return { id: h, name: (Db.get('Hotels', h) || {}).name || h }; });
  r.hotel = (Db.get('Hotels', hotelId) || {}).name || '';
  r.con = con.name || '';
  return r;
}

/** تقرير إغلاق الشهر للمصاعد: المهندس (ومشرف النظام) يفتح ويغلق ويضيف ملاحظته في أي وقت، بملاحظة إلزامية تُسجَّل */
function apiMonthCloseAct(token, conId, hotelId, month, a, note) {
  var s = Auth.need(token, ['admin', 'engineer']), R = Orders.refs();
  var con = Db.get('Contractors', conId); if (!con || con.type !== 'el') throw new Error('المتعهد غير موجود.');
  if (scopeHotels_(s, R).indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
  if (!/^\d{4}-\d{2}$/.test(String(month))) throw new Error('اختر الشهر.');
  var me = Db.get('Users', s.id) || {}, by = (me.name || s.id) + ' · ' + ({ admin: 'مشرف النظام', engineer: 'مهندس الصيانة' }[s.role] || '');
  Db.withLock(function () { MonthClose.elAct(conId, hotelId, month, a, note, by); });
  return apiMonthClose(token, 'el', conId, hotelId, month);
}

/**
 * كشف المطابقة الفنية (قرار صاحب المشروع 3 ديسمبر): وثيقة مستقلة عن الكشف المالي، صفحة واحدة بلا أسعار:
 * المؤشرات الرئيسة (من القياس نفسه، مع الفترة السابقة المساوية للمقارنة) والمعلومات الفنية الرئيسة. التفاصيل مرجعها اللوحات.
 */
function apiTechMatch(token, conId, hotelId, from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(to)) || to < from) throw new Error('حدّد الفترة: من تاريخ إلى تاريخ.');
  var s = Auth.need(token, STAFF_ROLES), R = Orders.refs(), con = R.cons[conId];
  if (!con || ['ac', 'el', 'sf'].indexOf(con.type) === -1) throw new Error('المتعهد غير موجود.');
  var ch = {}; R.contracts.forEach(function (c) { if (c.con_id === conId) Orders.csv(c.hotel_ids).forEach(function (h) { ch[h] = 1; }); });
  var scope = scopeHotels_(s, R).filter(function (h) { return ch[h]; });
  var hlist = scope.map(function (h) { return { id: h, name: (R.hotels[h] || {}).name || h }; });
  if (hotelId && hotelId !== 'all') scope = scope.filter(function (h) { return h === hotelId; });
  if (!scope.length) throw new Error('لا فنادق لهذا المتعهد ضمن نطاقك.');
  var day = function (t) { return t ? rdate_(new Date(t), 'yyyy-MM-dd') : ''; };
  var m = Ops.metrics(con, scope, from, to);
  // الفترة السابقة المساوية
  var a0 = new Date(from + 'T12:00:00Z').getTime(), n = Math.round((new Date(to + 'T12:00:00Z').getTime() - a0) / 864e5) + 1;
  var pTo = new Date(a0 - 864e5).toISOString().slice(0, 10), pFrom = new Date(a0 - n * 864e5).toISOString().slice(0, 10), pm = null;
  try { pm = Ops.metrics(con, scope, pFrom, pTo); } catch (e) { pm = null; }
  // العمليات المغلقة بعد المطابقة في الفترة (بتاريخ الإغلاق)، بلا الموقوفة
  var inSt = function (o) { var d = day(o.closed_at); return o.con_id === conId && o.status === 'closed' && scope.indexOf(o.hotel_id) !== -1 && d >= from && d <= to; };
  var archFrom = day(new Date(Date.now() - ARCHIVE_DAYS * 864e5));
  var all = Db.all('WorkOrders', function (o) { return o.con_id === conId && scope.indexOf(o.hotel_id) !== -1; });
  var L = all.filter(inSt).concat(from < archFrom ? Db.all('WorkOrdersArchive', inSt) : []);
  // إجمالي العمليات المرفوعة في الفترة (بلا الموقوفة والدورية)، ومعدل إعادة العمل في الفترة السابقة للمقارنة
  var raised = function (f0, t0) { return all.filter(function (o) { var d = day(o.created_at); return d >= f0 && d <= t0 && o.decision !== 'stop' && o.kind !== 'periodic'; }).length; };
  var prevL = all.filter(function (o) { var d = day(o.closed_at); return o.status === 'closed' && o.kind !== 'periodic' && d >= pFrom && d <= pTo; });
  var prevRw = prevL.length ? Math.round(1000 * prevL.filter(function (o) { return Number(o.reopens) > 0; }).length / prevL.length) / 10 : null;
  var reps = function (o) { var r = o.report; if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { r = []; } } return (Array.isArray(r) ? r : (r ? [r] : [])).filter(function (x) { return x && !x.void; }); };
  var top = function (obj, k) { return Object.keys(obj).sort(function (x, y) { return obj[y] - obj[x]; }).slice(0, k || 3).map(function (x) { return { n: x, c: obj[x] }; }); };
  var parts = {}, causes = {}, repl = 0, reop = 0, freon = {}, sev = { cr: 0, md: 0, mn: 0 }, trapped = 0, downH = 0, pmN = 0, corr = 0;
  var key = function (o) { return o.hotel_id + '|' + o.floor_id + '|' + o.room + '|' + (o.type === 'el' ? o.equip : (o.equip || '')); };
  var label = function (o) { var v = Orders.view(R, o, false); return (o.type === 'ac' && o.equip ? o.equip + ' · ' : '') + v.loc + (scope.length > 1 ? ' · ' + v.hotel : ''); };
  var rep = {}, a = new Date(from + 'T00:00:00+03:00').getTime(), b = new Date(to + 'T23:59:59+03:00').getTime();
  // أسماء الخدمات موحّدة كالكشف المالي (الربط والدمج، ثم اسم العقد)، فتتطابق الأعداد بين الكشفين
  var rsv = svcResolver_(), cn = {}; R.contracts.forEach(function (c) { if (c.con_id === conId) Object.keys(pricesOf_(c)).concat(svcOf_(c).map(function (x) { return x.ar; })).forEach(function (k) { cn[svcNorm_(k)] = k; }); });
  var sname = function (x) { var a = rsv(x); return cn[svcNorm_(a)] || a; };
  var ops = [], svc = {}, OCN = { fix: 'إصلاح', ok: 'سليم', comp: 'استبدال رئيسي', diag: 'يحتاج قطعة', report: 'تقرير فني', visit: 'زيارة', lead: 'تقرير القائد' };
  L.forEach(function (o) {
    if (o.kind === 'periodic') { pmN++; return; }
    corr++;
    if (Number(o.reopens) > 0) reop++;
    var rs = reps(o), last = null; rs.forEach(function (r) { if (r.part || (r.cause && r.cause.length)) last = r; });
    if (last) { if (last.part) parts[last.part] = (parts[last.part] || 0) + 1; (last.cause || []).forEach(function (c) { causes[c] = (causes[c] || 0) + 1; }); }
    // كشف العمليات بلا أسعار: الخدمات من آخر تقرير فيه إجراء (بعددها)، والنتيجة من آخر تقرير
    var la = null; rs.forEach(function (r) { if (r.action && r.action.length) la = r; });
    var acts = la ? la.action.map(function (x) { var q = qtyOf_(la, x), nm = sname(x); svc[nm] = (svc[nm] || 0) + q; return q > 1 ? nm + ' × ' + q : nm; }) : [];
    var lr = rs[rs.length - 1] || {}, vw = Orders.view(R, o, false);
    ops.push({ id: o.wo_id, d: Orders.ms(o.closed_at), loc: (o.type === 'ac' && o.equip ? o.equip + ' · ' : '') + vw.loc, hotel: vw.hotel, part: (last && last.part) || '', acts: acts, oc: OCN[lr.outcome] || '', rw: Number(o.reopens) > 0 });
    if (rs.some(function (r) { return r.outcome === 'comp'; }) || ((o.decision === 'con' || o.decision === 'own') && rs.some(function (r) { return r.outcome === 'fix'; }))) repl++;
    if (o.type === 'sf' && sev[o.sev] != null) sev[o.sev]++;
    if (Orders.truthy(o.trapped)) trapped++;
    if (o.type === 'ac' && rs.some(function (r) { return (r.action || []).some(function (x) { return /^تعبئة فريون/.test(x); }); })) (freon[key(o)] = freon[key(o)] || []).push(Orders.ms(o.closed_at));
    // تكرار عطل الموقع (الوحدة) خلال 30 يوماً قبله
    var ct = Orders.ms(o.created_at), k = key(o);
    if (all.some(function (x) { return x.wo_id !== o.wo_id && x.kind !== 'periodic' && x.decision !== 'stop' && key(x) === k && Orders.ms(x.created_at) < ct && ct - Orders.ms(x.created_at) <= 30 * 864e5; })) { var lb = label(o); rep[lb] = (rep[lb] || 0) + 1; }
  });
  // التوقف (المصاعد والسلامة): ساعات التوقف داخل الفترة لكل العمليات لا المغلقة فقط
  if (con.type !== 'ac') all.forEach(function (o) { var f = Orders.ms(o.down_from); if (!f) return; var t = Orders.ms(o.down_to) || Date.now(); var x0 = Math.max(f, a), x1 = Math.min(t, b); if (x1 > x0) downH += (x1 - x0) / 36e5; });
  var leaks = Object.keys(freon).filter(function (k) { var t = freon[k].sort(); for (var i = 1; i < t.length; i++) if (t[i] - t[i - 1] <= 30 * 864e5) return true; return false; }).length;
  // تسوية الأرقام (بلاغ 21 ديسمبر: «32 مرفوعة و25 مطابَقة… أين الباقي؟»): مصير كل مرفوعة في الفترة، وما دخل المطابَقة من قبلها
  var rc = { open: {}, rej: [], after: [], done: 0, before: [] };
  all.forEach(function (o) {
    var d = day(o.created_at); if (!(d >= from && d <= to) || o.decision === 'stop' || o.kind === 'periodic') return;
    if (o.status === 'closed') { var cd = day(o.closed_at); if (cd > to) rc.after.push(o.wo_id); else rc.done++; }
    else if (o.status === 'rejected') rc.rej.push(o.wo_id);
    else (rc.open[o.status] = rc.open[o.status] || []).push(o.wo_id);
  });
  L.forEach(function (o) { if (o.kind !== 'periodic' && day(o.created_at) < from) rc.before.push(o.wo_id); });
  return {
    rc: rc,
    con: { id: conId, name: con.name, type: con.type }, from: from, to: to, prev: { from: pFrom, to: pTo, score: pm ? pm.score : null, P: pm ? pm.P : null },
    hlist: hlist, hotels: scope.map(function (h) { return (R.hotels[h] || {}).name || h; }),
    m: { score: m.score, cls: m.cls, small: m.small, used: m.used, P: m.P, V: m.V, N: m.N, bands: m.bands, th: m.th, X: m.X },
    t: { ops: ops.sort(function (x, y) { return x.d - y.d; }), svc: top(svc, 99), total: raised(from, to), rw: corr ? Math.round(1000 * reop / corr) / 10 : null, prevRw: prevRw, closed: corr, pm: pmN, reop: reop, parts: top(parts), causes: top(causes), repeat: Object.keys(rep).length, repTop: top(rep), repl: repl, leaks: leaks, sev: sev, trapped: trapped, downH: Math.round(downH), ca: m.X.ca || 0, caOpen: m.X.caOpen || 0 }
  };
}

function apiStatement(token, conId, hotelId, from, to) {
  // الفترة بتاريخ الإغلاق (المطابقة): من–إلى شاملة؛ أو شهر كامل إن جاء «YYYY-MM» وحده
  if (/^\d{4}-\d{2}$/.test(String(from)) && !to) {
    var y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)), last = new Date(y, m, 0).getDate();
    to = from + '-' + (last < 10 ? '0' : '') + last; from = from + '-01';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(to)) || to < from) throw new Error('حدّد الفترة: من تاريخ إلى تاريخ.');
  var s = Auth.need(token, STAFF_ROLES);
  var R = Orders.refs();
  var scope = scopeHotels_(s, R);
  // فنادق عقود المتعهد ضمن نطاق المستخدم (لاختيار فندق واحد في الكشف، بلاغ 3 ديسمبر: ظهر الكشف لكل الفنادق بلا اختيار)
  var ch = {}; R.contracts.forEach(function (c) { if (c.con_id === conId) Orders.csv(c.hotel_ids).forEach(function (h) { ch[h] = 1; }); });
  scope = scope.filter(function (h) { return ch[h]; });
  var hlist = scope.map(function (h) { return { id: h, name: (R.hotels[h] || {}).name || h }; });
  if (hotelId && hotelId !== 'all') scope = scope.filter(function (h) { return h === hotelId; });
  var out = statementCore_(scope, conId, from, to); out.hlist = hlist; return out;
}

/** كشف الخدمات المنفذة لنطاق فنادق (يستخدمه الكشف والمطالبات) */
/** مطابقة أسماء خدمات التكييف (بلاغ 29 نوفمبر: خدمات صفرية في الكشف): التقارير القديمة تحفظ الاسم نصاً، فيُوحَّد الإملاء
 *  (الهمزات والياء والتاء ٪ والأرقام والمسافات)، ثم الدمج المعتمد في القوائم، ثم «ربط» المهندس (Settings.svc_alias) */
function svcNorm_(x) {
  return String(x || '').replace(/[\u0640\u064B-\u0652]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه')
    .replace(/٪/g, '%').replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }).replace(/[\s·\-_]+/g, '').toLowerCase();
}
function svcAlias_() { var v = Db.setting('svc_alias'); try { var o = v ? JSON.parse(String(v)) : {}; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function svcResolver_() {
  var al = svcAlias_(), byId = {}, mg = {};
  Db.all('Lists', function (l) { return l.list === 'action'; }).forEach(function (l) { byId[l.item_id] = l; });
  Object.keys(byId).forEach(function (k) { var l = byId[k]; if (l.status === 'merged' && byId[l.merged_into]) mg[svcNorm_(l.ar)] = byId[l.merged_into].ar; });
  return function (a) { var n = svcNorm_(a); return al[n] || mg[n] || a; };
}
function statementCore_(scope, conId, from, to) {
  var dayOf = function (t) { return t ? rdate_(new Date(t), 'yyyy-MM-dd') : ''; };
  var R = Orders.refs();
  var con = R.cons[conId];
  if (!con) throw new Error('المتعهد غير موجود.');
  var en = {};
  Db.all('Lists', function (l) { return l.list === 'action'; }).forEach(function (l) { en[l.ar] = l.en || ''; });
  // السعر من عقد المتعهد لذلك الفندق (يُكتب في صفحة التعاقد)
  var cprice = function (o) {
    var best = null;
    R.contracts.forEach(function (c) {
      if (c.con_id !== o.con_id || c.type !== o.type || Orders.csv(c.hotel_ids).indexOf(o.hotel_id) === -1) return;
      var t = Orders.ms(o.created_at), st = Orders.ms(c.start) || 0, en2 = (Orders.ms(c.end) || 9e15) + 864e5;
      var fits = t >= st && t <= en2;
      if (!best || (fits && !best.fits) || (fits === best.fits && Orders.ms(c.created_at) > Orders.ms(best.c.created_at))) best = { c: c, fits: fits };
    });
    return best ? pricesAt_(best.c, dayOf(o.closed_at)) : {};
  };
  var lines = {}, orders = [], rsv = svcResolver_(), pnorm = function (pr) { var m = {}; Object.keys(pr || {}).forEach(function (k) { m[svcNorm_(k)] = { k: k, v: pr[k] }; }); return m; }, choices = {};
  var qset = {}; R.contracts.forEach(function (c) { if (c.con_id === conId && c.type === 'ac') quoteSvcs_(c).forEach(function (k) { qset[k] = 1; }); });
  R.contracts.forEach(function (c) { if (c.con_id === conId && c.type === 'ac') Object.keys(pricesOf_(c)).forEach(function (k) { var v = pricesOf_(c)[k]; if (v !== '' && v != null && !isNaN(Number(v))) choices[k] = 1; }); });
  var inSt = function (o) { var d = dayOf(o.closed_at); return o.con_id === conId && o.status === 'closed' && o.kind !== 'periodic' && scope.indexOf(o.hotel_id) !== -1 && d >= from && d <= to; };
  var archFrom = dayOf(new Date(Date.now() - ARCHIVE_DAYS * 864e5));
  Db.all('WorkOrders', inSt).concat(from < archFrom ? Db.all('WorkOrdersArchive', inSt) : [])
    .sort(function (a, b) { return Orders.ms(a.closed_at) - Orders.ms(b.closed_at); })
    .forEach(function (o) {
      var reps = o.report; if (typeof reps === 'string') { try { reps = JSON.parse(reps); } catch (e) { reps = []; } }
      var acts = null, lr = null; (Array.isArray(reps) ? reps : [reps]).forEach(function (r) { if (r && !r.void && r.action && r.action.length) { acts = r.action; lr = r; } });
      if (!acts) return;
      // الاستبدال المسدد قبل الإصلاح (تاريخ سداد بلا «إصلاح قبل السداد») لا يُطالب به في الكشف (قرار 29 نوفمبر)
      var amount = 0, pn = pnorm(cprice(o)), shown = [], prs = [], pds = [], oPaid = !!Orders.ms(o.paid_at) && !Orders.truthy(o.pay_pending);
      acts.forEach(function (a0) {
        // الكمبروسر يُسعَّر بعرض السعر المقدم على العملية نفسها، وباقي الخدمات بسعر العقد (بالاسم الموحَّد)
        var a = rsv(a0), hit = pn[svcNorm_(a)], n = qtyOf_(lr, a0); if (hit) a = hit.k;
        var pv = hit && hit.v !== '' && hit.v != null && !isNaN(Number(hit.v)) ? Number(hit.v) : null;
        var isRep = a === REPL_.comp || a === REPL_.unit || !!qset[a] || !!qset[a0], paid = isRep && oPaid;
        var pr = isRep ? (o.quote !== '' && o.quote != null && !isNaN(Number(o.quote)) ? Number(o.quote) : null) : pv, key = a + '|' + (pr == null ? '' : pr) + (paid ? '|p' : '');
        shown.push(n > 1 ? a + ' × ' + n : a); prs.push(pr == null ? null : pr * n); pds.push(paid);
        var L = lines[key] || (lines[key] = { svc: a, en: en[a] || '', qty: 0, price: pr, paid: paid, grp: paid ? 'paid' : isRep ? 'rep' : (/غسيل/.test(a) ? 'wash' : 'fix') });
        L.qty += n; if (pr != null && !paid) amount += pr * n;
      });
      var v = Orders.view(R, o, false);
      orders.push({ id: o.wo_id, hotel: v.hotel, loc: v.loc, closed: v.closed, acts: shown, prices: prs, paid: pds, paidAt: oPaid ? Orders.ms(o.paid_at) : null, receipt: oPaid ? String(o.receipt || '') : '', amount: amount });
    });
  var list = Object.keys(lines).map(function (k) { var L = lines[k]; L.total = L.price == null ? null : Math.round(L.price * L.qty * 100) / 100; return L; })
    .sort(function (a, b) { return b.qty - a.qty; });
  return {
    con: { name: con.name, type: con.type, emails: Orders.csv(con.emails) }, from: from, to: to,
    hotels: scope.map(function (h) { return (R.hotels[h] || {}).name || h; }),
    lines: list, orders: orders,
    total: Math.round(list.reduce(function (a, L) { return a + (L.paid ? 0 : (L.total || 0)); }, 0) * 100) / 100,
    paidTotal: Math.round(list.reduce(function (a, L) { return a + (L.paid ? (L.total || 0) : 0); }, 0) * 100) / 100,
    missing: list.filter(function (L) { return L.price == null; }).length,
    choices: Object.keys(choices).sort()
  };
}
/** «ربط» اسم خدمة قديم أو بلا سعر بخدمة مسعّرة في العقد (المهندس ومشرف النظام)؛ to فارغ = فك الربط */
function apiEngSvcAlias(token, from, to) {
  Auth.need(token, ['admin', 'engineer']);
  var k = svcNorm_(from); if (!k) throw new Error('اختر الخدمة.');
  return Db.withLock(function () {
    var al = svcAlias_(); if (to && String(to).trim()) al[k] = String(to).trim(); else delete al[k];
    var v = JSON.stringify(al), r = Db.find('Settings', function (x) { return x.key === 'svc_alias'; });
    if (r) Db.update('Settings', 'svc_alias', { value: v }); else Db.insert('Settings', { key: 'svc_alias', value: v, note: 'ربط أسماء خدمات التكييف القديمة بخدمات العقد' });
    return { ok: true };
  });
}

/** لغة الواجهة لكل مستخدم: ar · en */
function apiSetLang(token, lang) {
  var s = Auth.need(token, STAFF_ROLES.concat(['contractor']));
  lang = lang === 'en' ? 'en' : 'ar';
  return Db.withLock(function () {
    if (s.role === 'contractor') Db.update('Contractors', s.id, { lang: lang });
    else Db.update('Users', s.id, { lang: lang });
    return lang;
  });
}

// ───────── مشرف النظام ─────────
/** part = 'con': بعد إجراءات العقود والمتعهدين يعود قسم المتعهدين وحده (رد خفيف)، والواجهة تدمجه بما عندها */
function admBoot_(part) {
  var R = Orders.refs();
  var today = rdate_(new Date(), 'yyyy-MM-dd');
  return {
    __part: part || '',
    webUrl: webUrl_(),
    hotels: part ? undefined : Object.keys(R.hotels).map(function (k) {
      var h = R.hotels[k];
      var layout = hotelLayout_(h.hotel_id);
      var elevs = elevatorCards_(h.hotel_id);
      return {
        id: h.hotel_id, code: h.code, name: h.name, city: h.city || '', towers: towersOf_(h), brand: h.brand || 'nawazi', kind: siteKind_(h),
        lat: h.lat === '' || h.lat == null ? '' : Number(h.lat), lng: h.lng === '' || h.lng == null ? '' : Number(h.lng),
        geo_radius: Number(h.geo_radius) || '', geo_con: Orders.truthy(h.geo_con), wa_carts: Number(h.wa_carts) || '',
        tg: !!h.tg_chat, tg_code: h.tg_code || '', tgErr: h.tg_chat ? Tg.lastErr(h.hotel_id) : null, wt: !!Orders.activeContract(h.hotel_id, 'wt'),
        tgSf: !!h.tg_sf, tg_sf_code: h.tg_sf_code || '', acCode: acCoded_(h.hotel_id), sfu: Safety.units(h.hotel_id), sfc: Safety.cfg(h.hotel_id),
        floors: layout, elevatorCards: elevs, elevators: elevs.map(function (e) { return e.name; }),
        totals: {
          floors: layout.length,
          rooms: layout.reduce(function (a, f) { return a + f.rooms; }, 0),
          facilities: layout.reduce(function (a, f) { return a + f.facilities.length; }, 0),
          ac: layout.reduce(function (a, f) { return a + f.ac + f.facilities.reduce(function (b, x) { return b + x.units.length; }, 0); }, 0)
        }
      };
    }),
    contractors: Object.keys(R.cons).map(function (k) {
      var c = R.cons[k];
      return {
        id: c.con_id, name: c.name, type: c.type, phone: String(c.phone || ''), contact: c.contact || '', emails: Orders.csv(c.emails), hasPin: !!c.pin_hash,
        contracts: R.contracts.filter(function (x) { return x.con_id === c.con_id; }).map(function (x) {
          var s = x.start ? rdate_(new Date(x.start), 'yyyy-MM-dd') : '';
          var e = x.end ? rdate_(new Date(x.end), 'yyyy-MM-dd') : '';
          var left = e ? Math.round((new Date(e).getTime() - new Date(today).getTime()) / 864e5) : null;
          return {
            id: x.contract_id, hids: Orders.csv(x.hotel_ids), hotels: Orders.csv(x.hotel_ids).map(function (id) { return (R.hotels[id] || {}).name || id; }),
            elevators: Orders.csv(x.elevator_ids), start: s, end: e, left: left, alert: Number(x.alert_days) || 60,
            resp_normal: x.resp_normal, resp_urgent: x.resp_urgent, pm: x.pm_per_month, type: x.type, prices: pricesOf_(x), services: svcOf_(x), wa_per_week: Number(x.wa_per_week) || 0,
            lead: x.lead_name || '', leadPin: !!x.lead_pin_hash, season: Water.seasonOf(x), pfrom: x.prices_from ? (x.prices_from instanceof Date ? rdate_(x.prices_from, 'yyyy-MM-dd') : String(x.prices_from).slice(0, 10)) : '',
            mf: x.measure_from ? (x.measure_from instanceof Date ? rdate_(x.measure_from, 'yyyy-MM-dd') : String(x.measure_from).slice(0, 10)) : '',
            sla: { resp_normal: x.resp_normal, resp_urgent: x.resp_urgent, sla_repair: x.sla_repair, sla_rescue: x.sla_rescue, sla_pest: x.sla_pest, cls_ex: x.cls_ex, cls_good: x.cls_good, cls_ok: x.cls_ok,
              resp_cr: x.resp_cr, resp_md: x.resp_md, resp_mn: x.resp_mn, sf_pm: x.type === 'sf' ? Safety.pmPlan(x) : undefined, sf_tiers: x.type === 'sf' ? Safety.tierWeights(x) : undefined },
            pay: { value: Number(x.value) || 0, mode: x.pay_mode || '', days: x.pay_days === '' || x.pay_days == null ? 30 : Number(x.pay_days), plan: Pay.planOf(x) }
          };
        })
      };
    }),
    users: part ? undefined : Db.all('Users', function (u) { return u.role !== 'tn'; }).map(function (u) {
      return { id: u.user_id, name: u.name, role: u.role, title: u.title || '', edits: (function () { try { return JSON.parse(u.edit_log || '[]').length; } catch (e) { return 0; } })(), username: u.username, email: u.email || '', hotels: Orders.csv(u.hotel_ids), active: String(u.active).toUpperCase() !== 'FALSE',
        pinSet: Auth.pinRole(u.role) ? (!!u.secret_hash && !Orders.truthy(u.must_change)) : null,
        pending: credPending_(u), sentAt: u.sent_at ? new Date(u.sent_at).getTime() : null };
    }),
    pending: Db.all('Lists', function (l) { return l.status === 'pending'; }).length,
    lists: part ? undefined : Db.all('Lists', function (l) { return l.status === 'active' || l.status === 'pending'; })
      .sort(function (a, b) { return Number(a.sort) - Number(b.sort); })
      .map(function (l) { return { id: l.item_id, type: l.type, list: l.list, ar: String(l.ar), en: String(l.en || ''), price: l.price === '' || l.price == null ? '' : Number(l.price), status: l.status, by: l.created_by || '' }; }),
    thresholds: part ? undefined : Kpi.thresholds(),
    sf: Safety.meta(),
    tgBot: Tg.bot(),
    mailFrom: String(Db.setting('mail_from') || '')
  };
}

function apiAdmBoot(token) { Auth.need(token, ['admin']); return admBoot_(); }

function adm_(token, fn, part) {
  Auth.need(token, ['admin']);
  ensureSchemaVersion_();
  try { ensureTriggers_(); } catch (e) { /* يُنشأ عند تشغيل authorizeAwan */ }
  return act_(function () { return fn() || {}; }, function () { return admBoot_(part); });
}

function apiAdmSaveHotel(token, d) {
  return adm_(token, function () {
    var code = String(d.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,12}$/.test(code)) throw new Error('رمز الفندق بالإنجليزية والأرقام فقط، مثل WARIF.');
    if (!String(d.name || '').trim()) throw new Error('اكتب اسم الفندق.');
    var dup = Db.find('Hotels', function (h) { return String(h.code).toUpperCase() === code && h.hotel_id !== d.id; });
    if (dup) throw new Error('رمز الفندق مستخدم.');
    var towers = String(d.towers || '').split(/[,،\n]+/).map(function (t) { return t.trim(); }).filter(String);
    if (d.id && d.towers === undefined) towers = towersOf_(Db.get('Hotels', d.id));
    if (d.id) {
      var used = {};
      Db.all('Floors', function (f) { return f.hotel_id === d.id && f.tower; }).forEach(function (f) { used[f.tower] = true; });
      Object.keys(used).forEach(function (t) { if (towers.indexOf(t) === -1) throw new Error('البرج «' + t + '» عليه أدوار، لا يمكن حذفه أو تغيير اسمه.'); });
      var up = { code: code, name: d.name.trim(), city: d.city || '', towers: towers.join(',') };
      if (d.brand !== undefined) up.brand = d.brand === 'warf' ? 'warf' : 'nawazi';
      if (d.kind !== undefined) {
        var kd = d.kind === 'laundry' ? 'laundry' : '';
        if (kd === 'laundry' && Db.find('Floors', function (f) { return f.hotel_id === d.id; })) throw new Error('للموقع أدوار مسجلة: لا يتحول إلى مغسلة.');
        if (kd === 'laundry' && Db.find('Contracts', function (c) { return c.type !== 'wt' && Orders.csv(c.hotel_ids).indexOf(d.id) !== -1; })) throw new Error('على الموقع عقود غير شاحنات المياه: لا يتحول إلى مغسلة.');
        up.kind = kd;
      }
      Db.update('Hotels', d.id, up);
      return { id: d.id };
    }
    var h = Db.insert('Hotels', { code: code, name: d.name.trim(), city: d.city || '', towers: d.kind === 'laundry' ? '' : towers.join(','), brand: d.brand === 'warf' ? 'warf' : 'nawazi', kind: d.kind === 'laundry' ? 'laundry' : '', active: true, created_at: new Date() });
    return { id: h.hotel_id };
  });
}

function nextSort_(hotelId) {
  var max = 0;
  Db.all('Floors', function (f) { return f.hotel_id === hotelId; }).forEach(function (f) { max = Math.max(max, Number(f.sort) || 0); });
  return max + 1;
}

function acUnits_(label, n) {
  var out = [];
  for (var k = 0; k < n; k++) out.push(label + '-' + String.fromCharCode(65 + k));
  return out;
}

/**
 * أدوار الغرف دفعة واحدة، ولكل دور نطاقه وعدد وحداته.
 * rows: [{name, from, to, ac}] — الدور الموجود بنفس الاسم تُضاف له الغرف الناقصة فقط.
 */
function apiAdmSaveFloors(token, hotelId, rows) {
  return adm_(token, function () {
    if (!rows || !rows.length) throw new Error('أضف دوراً واحداً على الأقل.');
    var hotel = Db.get('Hotels', hotelId), towers = towersOf_(hotel);
    var clean = rows.map(function (r, i) {
      var name = String(r.name || '').trim(), a = roomParts_(r.from), b = roomParts_(r.to);
      var ac = Math.max(0, Math.min(4, parseInt(r.ac, 10) || 0)), tower = String(r.tower || '').trim();
      if (!name) throw new Error('السطر ' + (i + 1) + ': اكتب اسم الدور.');
      if (tower && towers.indexOf(tower) === -1) towers.push(tower);
      if (!a || !b || a.pre !== b.pre || !(b.num >= a.num) || b.num - a.num > 199) throw new Error('السطر ' + (i + 1) + ' (' + name + '): نطاق الغرف غير صحيح. اكتب مثل 101 إلى 120، أو A101 إلى A120.');
      var nums = [], code = name.replace(/\s+/g, '').toUpperCase();
      // دور برمز مثل B1 أو B2 (البدروم) ونطاق قصير بلا حرف ← الغرف B101… وB201… فلا تتكرر بين الأدوار
      if (/^[A-Z]{1,3}\d{1,2}$/.test(code) && !a.pre && b.num < 100 && a.width <= 2) { a = { pre: code, num: a.num, width: 2 }; }
      for (var n = a.num; n <= b.num; n++) nums.push(roomName_(a, n));
      return { name: name, tower: tower, nums: nums, ac: ac };
    });
    if (towers.join(',') !== towersOf_(hotel).join(',')) Db.update('Hotels', hotelId, { towers: towers.join(',') });
    var seen = {};
    clean.forEach(function (r) { r.nums.forEach(function (n) { if (seen[n]) throw new Error('الغرفة ' + n + ' مكررة في أكثر من سطر.'); seen[n] = r.name; }); });
    var floorsById = {};
    Db.all('Floors', function (f) { return f.hotel_id === hotelId; }).forEach(function (f) { floorsById[f.floor_id] = f; });
    var existing = {};
    Db.all('Rooms', function (r) { return r.hotel_id === hotelId && !isFacility_(r, floorsById[r.floor_id]); }).forEach(function (r) { existing[String(r.number).toUpperCase()] = r.floor_id; });
    var sort = nextSort_(hotelId), recs = [], newFloors = 0;
    clean.forEach(function (r) {
      var floor = Db.find('Floors', function (f) { return f.hotel_id === hotelId && f.name === r.name && String(f.tower || '') === r.tower; });
      if (!floor) { floor = Db.insert('Floors', { hotel_id: hotelId, name: r.name, tower: r.tower, kind: 'rooms', sort: sort++ }); newFloors++; }
      r.nums.forEach(function (n) {
        if (existing[n]) {
          if (existing[n] !== floor.floor_id) throw new Error('الغرفة ' + n + ' موجودة في دور آخر أو برج آخر.');
          return;
        }
        recs.push({ hotel_id: hotelId, floor_id: floor.floor_id, number: n, ac_units: acUnits_('AC-' + n, r.ac).join(','), kind: 'room' });
      });
    });
    Db.insertMany('Rooms', recs);
    ensureCorridors_(hotelId);
    return { added: recs.length, floors: newFloors };
  });
}

/** لكل دور غرف ممر تلقائي («ممر الدور 11») بنوع «الممرات»، ليظهر في خريطة المكافحة وطلبات التكييف */
function ensureCorridors_(hotelId) {
  var floors = Db.all('Floors', function (f) { return f.hotel_id === hotelId && f.kind === 'rooms'; });
  if (!floors.length) return 0;
  var has = {};
  Db.all('Rooms', function (r) { return r.hotel_id === hotelId && r.kind === 'facility' && /^ممر/.test(String(r.number)); }).forEach(function (r) { has[r.floor_id] = true; });
  var recs = floors.filter(function (f) { return !has[f.floor_id]; }).map(function (f) {
    return { hotel_id: hotelId, floor_id: f.floor_id, number: 'ممر ' + f.name, ac_units: '', kind: 'facility', ftype: 'الممرات' };
  });
  if (recs.length) Db.insertMany('Rooms', recs);
  return recs.length;
}

/** دور خدمي (الاستقبال، الميزانين، المطعم، المواقف…) ومرافقه */
function apiAdmAddServiceFloor(token, hotelId, name, facilities, tower) {
  return adm_(token, function () {
    name = String(name || '').trim(); tower = String(tower || '').trim();
    if (!name) throw new Error('اكتب اسم الدور.');
    if (Db.find('Floors', function (f) { return f.hotel_id === hotelId && f.name === name && String(f.tower || '') === tower; })) throw new Error('يوجد دور بهذا الاسم' + (tower ? ' في ' + tower : '') + '.');
    var f = Db.insert('Floors', { hotel_id: hotelId, name: name, tower: tower, kind: 'service', sort: nextSort_(hotelId) });
    addFacilities_(hotelId, f.floor_id, facilities || []);
    return { id: f.floor_id };
  });
}

/** تكرار دور خدمي: نسخ بأسماء جديدة (تُراجع قبل الاعتماد) ومرافقه بأنواعها ووحداتها، وما يُضاف لها؛ تأتي بعد الدور الأصل مباشرة */
function apiAdmCopyFloor(token, floorId, d) {
  return adm_(token, function () {
    var src = Db.get('Floors', floorId);
    if (!src) throw new Error('الدور غير موجود.');
    d = d || {};
    var tower = String(src.tower || ''), names = (d.names || []).map(function (n) { return String(n || '').trim(); });
    if (!names.length) throw new Error('حدّد عدد النسخ.');
    if (names.length > 30) throw new Error('30 نسخة على الأكثر في المرة الواحدة.');
    var all = Db.all('Floors', function (f) { return f.hotel_id === src.hotel_id; }).sort(sortFloors_);
    var taken = {}; all.forEach(function (f) { if (String(f.tower || '') === tower) taken[f.name] = true; });
    var seen = {};
    names.forEach(function (n, i) {
      if (!n) throw new Error('النسخة ' + (i + 1) + ': اكتب اسم الدور.');
      if (taken[n]) throw new Error('يوجد دور باسم «' + n + '»' + (tower ? ' في ' + towerName_(tower) : '') + '.');
      if (seen[n]) throw new Error('الاسم «' + n + '» مكرر في النسخ.');
      seen[n] = true;
    });
    // المرافق: قائمة واحدة لكل النسخ، أو قائمة لكل نسخة (d.facs[i])
    var per = Array.isArray(d.facs) && Array.isArray(d.facs[0]);
    var lists = names.map(function (n, i) {
      var fs = {}, l = ((per ? d.facs[i] : d.facs) || []).filter(function (x) { return x && String(x.name || '').trim(); });
      l.forEach(function (x) { var m = String(x.name).trim(); if (fs[m]) throw new Error('«' + n + '»: المرفق «' + m + '» مكرر.'); fs[m] = true; });
      return l;
    });
    // الترتيب: النسخ بعد الأصل مباشرة
    all.forEach(function (x, i) { if (Number(x.sort) !== i + 1) Db.update('Floors', x.floor_id, { sort: i + 1 }); x.sort = i + 1; });
    var at = all.map(function (x) { return x.floor_id; }).indexOf(src.floor_id) + 1, k = names.length;
    all.slice(at).forEach(function (x) { Db.update('Floors', x.floor_id, { sort: Number(x.sort) + k }); });
    var made = 0, fac = 0;
    names.forEach(function (n, i) {
      var f = Db.insert('Floors', { hotel_id: src.hotel_id, name: n, tower: tower, kind: 'service', sort: at + i + 1 });
      fac += addFacilities_(src.hotel_id, f.floor_id, lists[i]); made++;
    });
    return { floors: made, facilities: fac };
  });
}

function addFacilities_(hotelId, floorId, list) {
  var names = {};
  Db.all('Rooms', function (r) { return r.floor_id === floorId; }).forEach(function (r) { names[String(r.number)] = true; });
  var recs = [];
  list.forEach(function (x) {
    var n = String(x.name || '').trim(), ac = Math.max(0, Math.min(12, parseInt(x.ac, 10) || 0));
    if (!n) return;
    if (names[n]) throw new Error('المرفق «' + n + '» موجود في هذا الدور.');
    names[n] = true;
    var units = [];
    for (var k = 1; k <= ac; k++) units.push(ac === 1 ? n : n + ' ' + k);
    recs.push({ hotel_id: hotelId, floor_id: floorId, number: n, ac_units: units.join(','), kind: 'facility', ftype: String(x.ftype || '').trim(), lease: String(x.ftype || '').trim() === 'محلات تجارية' });
  });
  Db.insertMany('Rooms', recs);
  return recs.length;
}

/** مرفق في أي دور (غرف أو خدمي): الممر، غرفة الكهرباء، المطعم… */
function apiAdmAddFacility(token, hotelId, floorId, name, ac, ftype) {
  return adm_(token, function () {
    if (!String(name || '').trim()) throw new Error('اكتب اسم المرفق.');
    addFacilities_(hotelId, floorId, [{ name: name, ac: ac, ftype: ftype }]);
    return {};
  });
}

/** نوع المرفق (يحدد دورية الرش في المكافحة) يُعرَّف مع المرفق في الإدارة */
function apiAdmFacilityType(token, roomId, ftype) {
  return adm_(token, function () {
    var r = Db.get('Rooms', roomId);
    if (!r) throw new Error('المرفق غير موجود.');
    var up = { ftype: String(ftype || '').trim() }; if (up.ftype === 'محلات تجارية') up.lease = true;
    Db.update('Rooms', roomId, up);
    return {};
  });
}

/** المرفق قابل للتأجير (المحلات التجارية وصالات الطعام؛ قرار صاحب المشروع 16 ديسمبر): يظهر في المرافق المؤجرة وعقودها */
function apiAdmFacilityLease(token, roomId, on) {
  return adm_(token, function () {
    var r = Db.get('Rooms', roomId);
    if (!r || r.kind !== 'facility') throw new Error('المرفق غير موجود.');
    if (!on && Db.find('Leases', function (l) { return l.status !== 'ended' && String(l.units || '').indexOf('"' + roomId + '"') !== -1; })) throw new Error('المرفق في عقد ساري: لا يُلغى تأجيره قبل انتهاء العقد.');
    Db.update('Rooms', roomId, { lease: !!on });
    return {};
  });
}

/** عدد وحدات التكييف لمرفق قائم، أو لكل غرف النزلاء في دور (قرار صاحب المشروع 3 ديسمبر)؛ الأسماء بالرمز القياسي، والسابق من الطلبات والكشوف لا يُمس */
function apiAdmAcUnits(token, id, n, floorWide) {
  return adm_(token, function () {
    n = parseInt(n, 10); if (isNaN(n) || n < 0 || n > 12) throw new Error('عدد الوحدات من 0 إلى 12.');
    var list = floorWide ? Db.all('Rooms', function (r) { return r.floor_id === id && r.kind !== 'facility'; }) : [Db.get('Rooms', id)].filter(Boolean);
    if (!list.length) throw new Error(floorWide ? 'لا غرف في هذا الدور.' : 'المرفق غير موجود.');
    var ch = 0; list.forEach(function (r) { var v = acCanon_(r, n).join(','); if (String(r.ac_units || '') !== v) { Db.update('Rooms', r.room_id, { ac_units: v }); ch++; } });
    return { changed: ch };
  });
}

function usedLocation_(floorId, roomName) {
  return !!Db.find('WorkOrders', function (o) { return o.floor_id === floorId && (roomName === undefined || String(o.room) === String(roomName)); });
}

function apiAdmRemoveFacility(token, roomId) {
  return adm_(token, function () {
    var r = Db.get('Rooms', roomId);
    if (!r) throw new Error('المرفق غير موجود.');
    if (usedLocation_(r.floor_id, r.number)) throw new Error('لا يمكن حذفه: عليه طلبات مسجلة.');
    Db.remove('Rooms', roomId);
    return {};
  });
}

function apiAdmRemoveFloor(token, floorId) {
  return adm_(token, function () {
    if (usedLocation_(floorId)) throw new Error('لا يمكن حذف الدور: عليه طلبات مسجلة.');
    Db.all('Rooms', function (r) { return r.floor_id === floorId; }).forEach(function (r) { Db.remove('Rooms', r.room_id); });
    Db.remove('Floors', floorId);
    return {};
  });
}

/** تحريك الدور أعلى أو أسفل في الترتيب (dir: -1 أو 1) */
function apiAdmMoveFloor(token, floorId, dir) {
  return adm_(token, function () {
    var f = Db.get('Floors', floorId);
    var list = Db.all('Floors', function (x) { return x.hotel_id === f.hotel_id; }).sort(sortFloors_);
    list.forEach(function (x, i) { if (Number(x.sort) !== i + 1) Db.update('Floors', x.floor_id, { sort: i + 1 }); });
    var i = list.indexOf(f), j = i + (dir < 0 ? -1 : 1);
    if (j < 0 || j >= list.length) return {};
    Db.update('Floors', list[j].floor_id, { sort: i + 1 });
    Db.update('Floors', f.floor_id, { sort: j + 1 });
    return {};
  });
}

/** نقل دور إلى موضع بعينه (السحب في الإدارة ← الأدوار والمرافق) */
function apiAdmPlaceFloor(token, floorId, to) {
  return adm_(token, function () {
    var f = Db.get('Floors', floorId);
    if (!f) throw new Error('الدور غير موجود.');
    var list = Db.all('Floors', function (x) { return x.hotel_id === f.hotel_id; }).sort(sortFloors_);
    var i = list.indexOf(f); to = Math.max(0, Math.min(list.length - 1, parseInt(to, 10) || 0));
    if (i < 0 || i === to) return {};
    list.splice(i, 1); list.splice(to, 0, f);
    var pos = {}; list.forEach(function (x, k) { pos[x.floor_id] = k + 1; });
    // كتابة واحدة لكل الأدوار المتغيرة (بدل قراءة وكتابة لكل دور)
    Db.updateWhere('Floors', function (x) { return pos[x.floor_id] && Number(x.sort) !== pos[x.floor_id]; }, function (x) { return { sort: pos[x.floor_id] }; });
    return {};
  });
}

function apiAdmRenameFloor(token, floorId, name) {
  return adm_(token, function () {
    name = String(name || '').trim();
    var f = Db.get('Floors', floorId);
    if (!name) throw new Error('اكتب اسم الدور.');
    if (Db.find('Floors', function (x) { return x.hotel_id === f.hotel_id && x.name === name && String(x.tower || '') === String(f.tower || '') && x.floor_id !== floorId; })) throw new Error('يوجد دور بهذا الاسم.');
    Db.update('Floors', floorId, { name: name });
    return {};
  });
}

/** بطاقة المصعد: إضافة أو تعديل */
function apiAdmSaveElevator(token, hotelId, d) {
  return adm_(token, function () {
    var name = String(d.name || '').trim();
    if (!name) throw new Error('اكتب اسم المصعد.');
    if (Db.find('Elevators', function (e) { return e.hotel_id === hotelId && e.name === name && e.elev_id !== d.id && String(e.active).toUpperCase() !== 'FALSE'; })) throw new Error('يوجد مصعد بهذا الاسم.');
    var rec = { name: name };
    ELEV_FIELDS.forEach(function (k) { rec[k] = d[k] === undefined ? '' : String(d[k]).trim(); });
    if (d.id) {
      var old = Db.get('Elevators', d.id);
      if (old.name !== name && Db.find('WorkOrders', function (o) { return o.hotel_id === hotelId && o.equip === old.name; })) throw new Error('لا يمكن تغيير الاسم: عليه طلبات مسجلة. عدّل البيانات الأخرى فقط.');
      Db.update('Elevators', d.id, rec);
    } else {
      rec.hotel_id = hotelId; rec.active = true;
      Db.insert('Elevators', rec);
    }
    return {};
  });
}

/** d: con_id? name type phone contact hotel_ids[] elevator_ids[] start end alert_days resp_normal resp_urgent pm_per_month */
/** أسعار خدمات العقد: {الخدمة: ريال}، والخانة الفارغة تُترك */
/** خدمات التكييف في العقد: [{ar, en}]، قائمة خاصة بكل عقد */
function svcOf_(contract) {
  var s = contract && contract.services;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch (e) { s = []; } }
  return (Array.isArray(s) ? s : []).filter(function (x) { return x && String(x.ar || '').trim(); });
}
function svcClean_(list) {
  var seen = {}, out = [];
  (Array.isArray(list) ? list : []).forEach(function (x) {
    var ar = String((x && x.ar) || '').trim();
    if (!ar || seen[ar]) return;
    seen[ar] = true;
    var o = { ar: ar, en: String((x && x.en) || '').trim() }; if (x && x.q) o.q = 1;   // q: خدمة بعرض سعر (لا سعر في العقد)
    if (x && x.r && !x.q) o.r = 1;   // r: تتكرر في الوحدة (الفني يحدد عددها 1–3، قرار صاحب المشروع 3 ديسمبر)
    out.push(o);
  });
  return out;
}
/** خدمات التكييف بعرض سعر في العقد (يضيفها مشرف النظام في «الأسعار»): تُسجَّل كاستبدال رئيسي وتُسعَّر بالعرض */
function quoteSvcs_(c) { return svcOf_(c).filter(function (x) { return x.q; }).map(function (x) { return String(x.ar); }); }
/** خدمات التكييف التي تتكرر في الوحدة (مثل دينمو داخلي مزدوج): لها عدد 1–3 في التقرير (report.qty) */
function repSvcs_(c) { return svcOf_(c).filter(function (x) { return x.r; }).map(function (x) { return String(x.ar); }); }
var QTY_MAX_ = 3;
/** عدد الخدمة في التقرير: 1 افتراضياً، والمسجّل للخدمة المتكررة فقط بين 1 و3 */
function qtyOf_(r, a) { var n = Math.floor(Number(((r && r.qty) || {})[a]) || 1); return n < 1 ? 1 : n > QTY_MAX_ ? QTY_MAX_ : n; }
/** القائمة الأولية لعقد التكييف الجديد: الخدمات النشطة المعرّفة */
function svcSeed_() {
  return listsFor_('ac').action.map(function (x) { return { ar: x.ar, en: x.en || '' }; });
}
function cleanPrices_(obj) {
  var out = {};
  Object.keys(obj || {}).forEach(function (k) { var v = price_(obj[k]); if (v !== '') out[String(k).trim()] = v; });
  return out;
}
/** الأسعار السابقة للعقد (التغيير المالي يسري من تاريخ، والسابق يبقى لما قبله) */
function priceHist_(c) { var h = c && c.price_hist; if (typeof h === 'string') { try { h = JSON.parse(h || '[]'); } catch (e) { h = []; } } return Array.isArray(h) ? h : []; }
/** الأسعار السارية في يوم (yyyy-MM-dd): الحالية، أو من سجل الأسعار لما قبل سريانها */
function pricesAt_(c, day) {
  if (!day) return pricesOf_(c);
  var h = priceHist_(c).slice().sort(function (a, b) { return a.until < b.until ? -1 : 1; });
  for (var i = 0; i < h.length; i++) if (day <= h[i].until) return h[i].prices || {};
  return pricesOf_(c);
}
function dayAdd_(d, n) { var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function pricesOf_(contract) {
  var p = contract && contract.prices;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { p = {}; } }
  return p || {};
}

/** أسعار عقد قائم (عقد التكييف) */
function apiAdmSaveContractPrices(token, contractId, prices, services, reason, eff) {
  return adm_(token, function () {
    var c = Db.get('Contracts', contractId);
    if (!c) throw new Error('العقد غير موجود.');
    if (c.type === 'wt') { prices = wtPrices_(prices); if (!Object.keys(prices).length) throw new Error('اكتب حجم رحلة واحد على الأقل بسعره.'); }
    var patch = { prices: cleanPrices_(prices) };
    if (c.type === 'ac' && services) { patch.services = svcClean_(services); if (!patch.services.length) throw new Error('اكتب خدمة واحدة على الأقل.');
      patch.services.forEach(function (x) { if (x.q) delete patch.prices[x.ar]; }); }
    var bf = { prices: pricesOf_(c) }, af = { prices: parseJ_(patch.prices) };
    if (patch.services) { bf.services = svcOf_(c).map(function (x) { return x.ar; }); af.services = parseJ_(patch.services).map ? parseJ_(patch.services).map(function (x) { return x.ar; }) : []; }
    // تغيير الأسعار القائمة يسري من تاريخ يحدده المستخدم، والسابقة تُحفظ لما قبله (لا قبل آخر مطالبة معتمدة)
    var sk = function (o) { var r = {}; Object.keys(o || {}).sort().forEach(function (k) { r[k] = String(o[k]); }); return JSON.stringify(r); };
    var effOpt = '';
    if (Object.keys(bf.prices).length && sk(bf.prices) !== sk(af.prices)) {
      eff = String(eff || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(eff)) throw new Error('حدّد التاريخ الذي تسري منه الأسعار الجديدة.');
      var lk = Pay.lockDay(contractId);
      if (lk && eff <= lk) throw new Error('توجد مطالبة معتمدة حتى ' + lk + '، فلا تسري الأسعار الجديدة قبل ' + dayAdd_(lk, 1) + '.');
      var from = c.prices_from ? lv_(c.prices_from) : '';
      var hist = priceHist_(c).filter(function (h) { return h.until < eff; });
      if (!from || from < eff) hist.push({ until: dayAdd_(eff, -1), prices: bf.prices });
      patch.price_hist = JSON.stringify(hist); patch.prices_from = eff; effOpt = eff;
    }
    var logId = ctrLog_(token, c, 'prices', bf, af, reason, { eff: effOpt });
    Db.update('Contracts', contractId, patch);
    return { logId: logId || '' };
  }, 'con');
}

/** معايير القياس للعقد: أزمنة الخدمة وعتبات التصنيف */
/** السلامة: وحدات أنظمة الفندق (إضافة · تعديل · حذف · تكرار لكل دور) */
function apiAdmSafetyUnit(token, hotelId, d) {
  return adm_(token, function () {
    if (!Db.get('Hotels', hotelId)) throw new Error('الفندق غير موجود.');
    d = d || {};
    if (d.copy) return { n: Safety.copyPerFloor(hotelId, d) };
    return { id: Safety.saveUnit(hotelId, d) };
  });
}
/** السلامة: «تهيئة النظام» بالقوالب — حفظ التكوين وتوليد الوحدات */
/** اعتماد التهيئة: نظاماً نظاماً (sys) فيُدمج مع المعتمد من غيره، أو كلها */
function apiAdmSafetyCfg(token, hotelId, d, sys) {
  return adm_(token, function () {
    var h = Db.get('Hotels', hotelId);
    if (!h) throw new Error('الفندق غير موجود.');
    if (siteKind_(h) === 'laundry') throw new Error('المغسلة بلا أنظمة سلامة.');
    d = d || {};
    if (sys) {
      if (Safety.ORDER.indexOf(sys) === -1) throw new Error('نظام غير معروف.');
      var m = Safety.cfg(hotelId); delete m.conf; m[sys] = d[sys] || {}; d = m;
    }
    var r = Safety.applyCfg(hotelId, d);
    if (sys) r.n = Db.all('SafetyUnits', function (u) { return u.hotel_id === hotelId && u.sys === sys && u.auto && String(u.active).toUpperCase() !== 'FALSE'; }).length;
    return r;
  });
}

function apiAdmSaveSla(token, contractId, d) {
  return adm_(token, function () {
    var c = Db.get('Contracts', contractId);
    if (!c) throw new Error('العقد غير موجود.');
    d = d || {};
    var num = function (v, lo, hi, msg) { if (v === undefined) return undefined; if (v === '' || v == null) return ''; var n = Number(v); if (isNaN(n) || n < lo || n > hi) throw new Error(msg); return n; };
    var p = {
      resp_normal: num(d.resp_normal, 1, 10080, 'زمن الاستجابة العادي بالدقائق.'), resp_urgent: num(d.resp_urgent, 1, 10080, 'زمن الاستجابة الطارئ بالدقائق.'),
      sla_repair: num(d.sla_repair, 1, 10080, 'زمن الإصلاح بالدقائق.'), sla_rescue: num(d.sla_rescue, 1, 600, 'زمن الإنقاذ بالدقائق.'),
      sla_pest: num(d.sla_pest, 1, 720, 'زمن المعالجة بالساعات.'),
      cls_ex: num(d.cls_ex, 1, 100, 'عتبة ممتاز من 1 إلى 100.'), cls_good: num(d.cls_good, 1, 100, 'عتبة جيد من 1 إلى 100.'), cls_ok: num(d.cls_ok, 1, 100, 'عتبة مقبول من 1 إلى 100.')
    };
    // السلامة: الاستجابة بالتصنيف، والفحص الدوري لكل نظام، وأوزان مستويات الأهمية داخل الجاهزية (تُعرَّف لكل عقد)
    if (c.type === 'sf') {
      p.resp_cr = num(d.resp_cr, 1, 10080, 'زمن الاستجابة للحرج بالدقائق.'); p.resp_md = num(d.resp_md, 1, 10080, 'زمن الاستجابة للمتوسط بالدقائق.'); p.resp_mn = num(d.resp_mn, 1, 20160, 'زمن الاستجابة للبسيط بالدقائق.');
      if (d.sf_pm) { var pmO = {}; Safety.ORDER.forEach(function (k) { var v = num((d.sf_pm || {})[k], 0, 31, 'زيارات الفحص في الشهر من 0 إلى 31.'); pmO[k] = v === '' || v === undefined ? 0 : v; }); p.sf_pm = JSON.stringify(pmO); }
      if (d.sf_tiers) { var tO = {}; [1, 2, 3].forEach(function (k) { var v = num((d.sf_tiers || {})[k], 0, 100, 'وزن المستوى من 0 إلى 100.'); tO[k] = v === '' || v === undefined ? Safety.TIERS[k] : v; }); if (!(tO[1] + tO[2] + tO[3] > 0)) throw new Error('أوزان المستويات كلها صفر.'); p.sf_tiers = JSON.stringify(tO); }
    } else { delete p.resp_cr; }
    Object.keys(p).forEach(function (k) { if (p[k] === undefined) delete p[k]; });
    var ex = p.cls_ex || Number(c.cls_ex) || 90, gd = p.cls_good || Number(c.cls_good) || 80, ok = p.cls_ok || Number(c.cls_ok) || 70;
    if (!(ex > gd && gd > ok)) throw new Error('العتبات تنازلية: ممتاز > جيد > مقبول.');
    if (c.type === 'wa' || c.type === 'pc' || c.type === 'wt' || c.type === 'sf') { delete p.resp_normal; delete p.resp_urgent; }
    var bf = {}; Object.keys(p).forEach(function (k) { bf[k] = c[k]; });
    ctrLog_(token, c, 'sla', bf, p, d.reason);
    Db.update('Contracts', contractId, p);
    return {};
  }, 'con');
}

/** المياه: تسعيرة المواسم للعقد — فترات بزيادة لكل حجم تُضاف في إجمالي الكشف */
function apiAdmSaveSeason(token, contractId, list, reason) {
  return adm_(token, function () {
    var c = Db.get('Contracts', contractId);
    if (!c || c.type !== 'wt') throw new Error('تسعيرة المواسم لعقود شاحنات المياه.');
    var sizes = Object.keys(pricesOf_(c));
    var out = (list || []).filter(function (x) { return x && (x.name || x.from || x.to); }).map(function (x, i) {
      var name = String(x.name || '').trim(), from = String(x.from || ''), to = String(x.to || '');
      if (!name) throw new Error('الموسم ' + (i + 1) + ': اكتب اسمه.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) throw new Error('«' + name + '»: حدّد الفترة من تاريخ إلى تاريخ.');
      var add = {};
      sizes.forEach(function (k) { var v = x.add && x.add[k]; if (v !== '' && v != null && Number(v) > 0) add[k] = Math.round(Number(v) * 100) / 100; });
      if (!Object.keys(add).length) throw new Error('«' + name + '»: اكتب زيادة الموسم لحجم واحد على الأقل.');
      return { name: name, from: from, to: to, add: add };
    });
    out.sort(function (a, b) { return a.from < b.from ? -1 : 1; });
    for (var i = 1; i < out.length; i++) if (out[i].from <= out[i - 1].to) throw new Error('فترتا «' + out[i - 1].name + '» و«' + out[i].name + '» متداخلتان.');
    var logId = ctrLog_(token, c, 'season', { season: Water.seasonOf(c) }, { season: out }, reason);
    Db.update('Contracts', contractId, { season: JSON.stringify(out) });
    return { season: out, logId: logId || '' };
  }, 'con');
}

/** عدة عناوين بريد مفصولة بفاصلة أو سطر أو مسافة */
function emails_(v) {
  var list = String(v || '').split(/[\s,،;]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(String);
  list.forEach(function (e) { if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e)) throw new Error('البريد غير صحيح: ' + e); });
  return list.filter(function (e, i) { return list.indexOf(e) === i; });
}

/** بيانات تواصل المتعهد: الجوال وجهة الاتصال والبريد */
function apiAdmSaveConInfo(token, conId, d) {
  return adm_(token, function () {
    if (!Db.get('Contractors', conId)) throw new Error('المتعهد غير موجود.');
    Db.update('Contractors', conId, { phone: String(d.phone || '').trim(), contact: String(d.contact || '').trim(), emails: emails_(d.emails).join(',') });
    return {};
  }, 'con');
}

function apiAdmSaveContract(token, d) {
  return adm_(token, function () {
    if (['ac', 'el', 'sf', 'wa', 'pc', 'wt'].indexOf(d.type) === -1) throw new Error('اختر نوع المتعهد.');
    if (d.type === 'wt' && !Object.keys(wtPrices_(d.prices)).length) throw new Error('اكتب حجم رحلة واحد على الأقل بسعره.');
    if (d.type === 'wt') d.prices = wtPrices_(d.prices);
    if (d.type === 'wa' && !(Number(d.wa_per_week) > 0)) throw new Error('اكتب عدد مرات الرفع في الأسبوع.');
    if (!d.hotel_ids || !d.hotel_ids.length) throw new Error('اختر فندقاً واحداً على الأقل.');
    if (d.type !== 'wt' && d.hotel_ids.some(function (id) { return siteKind_(Db.get('Hotels', id)) === 'laundry'; })) throw new Error('المغسلة لخدمة شاحنات المياه فقط.');
    if (!d.start || !d.end || d.end < d.start) throw new Error('حدّد تاريخ البداية والنهاية.');
    var pin = null, conId = d.con_id, linked = '';
    // لا متعهد مكرر: الاسم نفسه (بعد توحيد الكتابة) والنوع نفسه ← العقد يُربط بالمتعهد الموجود ورقمه السري
    if (!conId && String(d.name || '').trim()) {
      var nk = conNameKey_(d.name);
      var ex = Db.all('Contractors', function (c) { return c.type === d.type && conNameKey_(c.name) === nk; })[0];
      if (ex) { conId = ex.con_id; linked = ex.name; }
    }
    if (!conId) {
      if (!String(d.name || '').trim()) throw new Error('اكتب اسم المتعهد.');
      var c = Db.insert('Contractors', { name: d.name.trim(), type: d.type, phone: d.phone || '', contact: d.contact || '', emails: emails_(d.emails).join(','), failed: 0, lang: 'ar', active: true });
      conId = c.con_id;
      pin = Auth.setPin(conId);
    }
    var leadNm = (d.type === 'el' || d.type === 'pc' || d.type === 'sf') ? String(d.lead_name || '').trim() : '';
    var ctr = Db.insert('Contracts', {
      con_id: conId, type: d.type, hotel_ids: d.hotel_ids.join(','), elevator_ids: (d.elevator_ids || []).join(','),
      start: new Date(d.start + 'T00:00:00'), end: new Date(d.end + 'T00:00:00'), alert_days: Number(d.alert_days) || 60,
      resp_normal: Number(d.resp_normal) || 30, resp_urgent: Number(d.resp_urgent) || 15, pm_per_month: Number(d.pm_per_month) || 0,
      prev_contract_id: d.prev_contract_id || '', created_at: new Date(), prices: cleanPrices_(d.prices), services: d.type === 'ac' ? (svcClean_(d.services).length ? svcClean_(d.services) : svcSeed_()) : '', wa_per_week: Number(d.wa_per_week) || '',
      lead_name: (d.type === 'el' || d.type === 'pc' || d.type === 'sf') ? String(d.lead_name || '').trim() : '',
      measure_from: /^\d{4}-\d{2}-\d{2}$/.test(String(d.measure_from || '')) ? d.measure_from : ''
    });
    ctrLog_(token, ctr, 'new', {}, { type: d.type, hotel_ids: d.hotel_ids.join(','), start: d.start, end: d.end, prev_contract_id: d.prev_contract_id || '' }, d.prev_contract_id ? 'تجديد' : '', { noReason: true, always: true });
    var leadPin = leadNm ? Auth.setLeadPin(ctr.contract_id) : null;
    var out = { pin: pin, leadPin: leadPin, linked: linked };
    if (pin || leadPin) Object.assign(out, conMail_(conId, { pin: pin, leadPin: leadPin, leadName: leadNm }));
    return out;
  }, 'con');
}

/** مفتاح اسم المتعهد للمقارنة: بلا مسافات زائدة، والهمزات والتاء المربوطة والألف المقصورة موحّدة */
function conNameKey_(n) {
  return String(n || '').trim().replace(/\s+/g, ' ').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
}

/** سجل تعديلات العقود (ISO 9001: 7.5.3 ضبط التغييرات و8.5.6): من عدّل ومتى، والقيم قبل ← بعد، والسبب.
 *  يُستدعى قبل الكتابة: يرفض بلا سبب إن غيّر قيمة قائمة، ولا يسجّل شيئاً إن لم يتغير شيء. */
function lv_(v) {
  if (v instanceof Date) return rdate_(v, 'yyyy-MM-dd');
  if (v == null) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
function ctrLog_(token, c, kind, before, after, reason, opt) {
  opt = opt || {};
  var b = {}, a = {}, keys = Object.keys(after || {});
  keys.forEach(function (k) {
    var x = lv_(before[k]), y = lv_(after[k]);
    if (x === y || ((x === '' || x === '{}' || x === '[]') && (y === '' || y === '{}' || y === '[]'))) return;
    b[k] = x; a[k] = y;
  });
  if (!Object.keys(a).length && !opt.always) return false;
  reason = String(reason || '').trim();
  var changesOld = Object.keys(b).some(function (k) { return b[k] !== '' && b[k] !== '{}' && b[k] !== '[]'; });
  if (!reason && changesOld && !opt.noReason) throw new Error('اكتب سبب التعديل.');
  var s = Auth.need(token), u = Db.get('Users', s.id) || {};
  return Db.insert('ContractLog', { contract_id: c.contract_id, con_id: c.con_id, kind: kind, before: JSON.stringify(b), after: JSON.stringify(a), eff_from: opt.eff || '',
    reason: reason, by: s.id || '', by_name: u.name || s.name || '', by_role: s.role || '', at: new Date(), notified_at: '', notified_by: '' }).log_id;
}

/** بنود إشعار المتعهد من سطر السجل: [البند، قبل، بعد] — الأسعار والدفعات بنداً بنداً */
function notifyRows_(kind, b, a) {
  var rows = [], J = function (v) { return typeof v === 'string' && /^[\[{]/.test(v) ? parseJ_(v) : v; };
  var L = { prices: 'السعر', pay_mode: 'طريقة السداد', value: 'قيمة العقد', pay_days: 'مهلة السداد (يوم)', season: 'المواسم' };
  var MODE = { sched: 'مبلغ مقطوع بدفعات مرحلية', monthly: 'مبلغ مقطوع شهري', stmt: 'أسعار الوحدات' };
  Object.keys(Object.assign({}, b, a)).forEach(function (k) {
    var x = J(b[k]), y = J(a[k]);
    if (k === 'prices') { var ks = Object.keys(Object.assign({}, x || {}, y || {})); ks.forEach(function (s) { var p = (x || {})[s], q = (y || {})[s]; if (String(p == null ? '' : p) !== String(q == null ? '' : q)) rows.push([s, p == null || p === '' ? '' : p + ' ريال', q == null || q === '' ? '' : q + ' ريال']); }); return; }
    if (k === 'pay_plan') {
      if ((x && x.amount) || (y && y.amount)) { rows.push(['المبلغ الشهري', x && x.amount ? x.amount + ' ريال' : '', y && y.amount ? y.amount + ' ريال' : '']); return; }
      var n = Math.max((x || []).length, (y || []).length);
      for (var i = 0; i < n; i++) { var o = (x || [])[i], w = (y || [])[i], f = function (p) { return p ? p.due + ' · ' + p.amount + ' ريال' : ''; }; if (f(o) !== f(w)) rows.push(['الدفعة ' + (i + 1), f(o), f(w)]); }
      return;
    }
    if (k === 'season') { var g = function (v) { return (v || []).map(function (s) { return s.name + ' ' + s.from + '–' + s.to; }).join('، '); }; rows.push(['المواسم', g(x), g(y)]); return; }
    if (k === 'pay_mode') { rows.push([L[k], MODE[x] || x || '', MODE[y] || y || '']); return; }
    rows.push([L[k] || k, x == null ? '' : String(x), y == null ? '' : String(y)]);
  });
  return rows;
}

/** إشعار المتعهد بتعديل مالي (اختياري، بعد الحفظ): البريد قبل القفل، ثم يُسجَّل من أرسله ومتى */
function apiAdmNotifyChange(token, logId) {
  var s = Auth.need(token, ['admin']);
  var r = Db.get('ContractLog', logId);
  if (!r) throw new Error('السجل غير موجود.');
  if (['prices', 'pay', 'season'].indexOf(r.kind) === -1) throw new Error('الإشعار للتعديلات المالية فقط.');
  if (r.notified_at) throw new Error('أُرسل إشعار هذا التعديل سابقاً.');
  var c = Db.get('Contracts', r.contract_id) || {}, con = Db.get('Contractors', r.con_id) || {}, to = emails_(con.emails);
  if (!to.length) throw new Error('لا يوجد بريد مسجل لهذا المتعهد. أضفه من «بيانات التواصل» ثم أرسل.');
  var R = Orders.refs(), hs = Orders.csv(c.hotel_ids), me = Db.get('Users', s.id) || {};
  var m = Mail.change({ to: to.join(','), con: con.name, title: { prices: 'الأسعار', pay: 'طريقة السداد والدفعات', season: 'تسعيرة المواسم' }[r.kind],
    hotels: hs.map(function (h) { return (R.hotels[h] || {}).name || h; }).join('، '), rows: notifyRows_(r.kind, parseJ_(r.before), parseJ_(r.after)), eff: lv_(r.eff_from) });
  Mail.send(m, '', hs[0], me);
  return adm_(token, function () { Db.update('ContractLog', logId, { notified_at: new Date(), notified_by: me.name || '' }); return { notified: true, to: to.join('، ') }; }, 'con');
}

/** سجل تعديلات العقود للإدارة (يُقرأ عند فتح التبويب فقط) */
function apiAdmContractLog(token) {
  Auth.need(token, ['admin', 'management']);
  var R = Orders.refs();
  return Db.all('ContractLog').map(function (r) {
    var c = Db.get('Contracts', r.contract_id) || {}, con = R.cons[r.con_id] || Db.get('Contractors', r.con_id) || {};
    return { id: r.log_id, cid: r.contract_id, con: con.name || r.con_id, type: c.type || con.type || '', hotels: Orders.csv(c.hotel_ids).map(function (h) { return (R.hotels[h] || {}).name || h; }),
      kind: r.kind, before: parseJ_(r.before), after: parseJ_(r.after), eff: lv_(r.eff_from), reason: r.reason || '', by: r.by_name || '', role: r.by_role || '',
      at: r.at ? new Date(r.at).getTime() : 0, notified: r.notified_at ? new Date(r.notified_at).getTime() : null, notifiedBy: r.notified_by || '', mail: emails_(con.emails || '').length > 0 };
  }).sort(function (x, y) { return y.at - x.at; });
}
function parseJ_(v) { if (v && typeof v === 'object') return v; try { return JSON.parse(v || '{}'); } catch (e) { return {}; } }

/** تعديل شروط عقد قائم بدل إنشاء عقد جديد: المدة والتنبيه وبداية القياس، والرفع الأسبوعي (نفايات) والصيانة الشهرية (مصاعد) */
function apiAdmEditContract(token, contractId, d) {
  return adm_(token, function () {
    var c = Db.get('Contracts', contractId);
    if (!c) throw new Error('العقد غير موجود.');
    d = d || {};
    var day = /^\d{4}-\d{2}-\d{2}$/;
    if (!day.test(String(d.start || '')) || !day.test(String(d.end || '')) || d.end < d.start) throw new Error('حدّد تاريخ البداية والنهاية.');
    if (d.measure_from && !day.test(String(d.measure_from))) throw new Error('تاريخ بداية القياس غير صحيح.');
    var al = Number(d.alert_days);
    if (!(al >= 1 && al <= 365)) throw new Error('التنبيه قبل الانتهاء من 1 إلى 365 يوماً.');
    var p = { start: new Date(d.start + 'T00:00:00'), end: new Date(d.end + 'T00:00:00'), alert_days: al, measure_from: d.measure_from || '' };
    if (c.type === 'wa') { var w = Number(d.wa_per_week); if (!(w > 0)) throw new Error('اكتب عدد مرات الرفع الأسبوعي.'); p.wa_per_week = w; }
    if (c.type === 'el') { var pm = Number(d.pm_per_month); if (isNaN(pm) || pm < 0) throw new Error('عدد زيارات الصيانة الشهرية غير صحيح.'); p.pm_per_month = pm; }
    var bf = {}; Object.keys(p).forEach(function (k) { bf[k] = c[k]; });
    if (!ctrLog_(token, c, 'terms', bf, p, d.reason)) return {};
    Db.update('Contracts', contractId, p);
    if (['ac', 'el', 'sf'].indexOf(c.type) !== -1) { try { Kpi.rebuild(); } catch (e) { } }
    return {};
  }, 'con');
}


/** قائد فريق المصاعد أو المكافحة: الاسم ورقم سري جديد يظهر مرة واحدة */
function apiAdmLeadPin(token, contractId, name) {
  return adm_(token, function () {
    var c = Db.get('Contracts', contractId);
    if (!c || (c.type !== 'el' && c.type !== 'pc' && c.type !== 'sf')) throw new Error('قائد الفريق لعقود المصاعد والسلامة والمكافحة.');
    name = String(name || c.lead_name || '').trim();
    if (!name) throw new Error('اكتب اسم قائد الفريق.');
    ctrLog_(token, c, 'lead', { lead_name: c.lead_name || '' }, { lead_name: name }, '', { noReason: true });
    Db.update('Contracts', contractId, { lead_name: name });
    var lp = Auth.setLeadPin(contractId);
    return Object.assign({ pin: lp, name: name }, conMail_(c.con_id, { leadPin: lp, leadName: name }));
  }, 'con');
}

function apiAdmResetPin(token, conId) {
  return adm_(token, function () { var p = Auth.setPin(conId); return Object.assign({ pin: p }, conMail_(conId, { pin: p })); }, 'con');
}

/** يرسل أرقام المتعهد لبريده المسجل (إدارة المتعهد)، والرقم يظهر لمشرف النظام كذلك */
function conMail_(conId, p) {
  var c = Db.get('Contractors', conId) || {}, to = emails_(c.emails);
  if (!to.length) return {};
  try {
    Mail.send(Mail.creds('con', { to: to.join(','), name: c.name, pin: p.pin, leadPin: p.leadPin, leadName: p.leadName, url: webUrl_() }), '', '', null);
    Db.update('Contractors', conId, { pin_sent_at: new Date() });
    return { mailTo: to.join('، ') };
  } catch (e) { return { mailErr: String(e && e.message || e) }; }
}

/** رسالة بيانات الدخول لمستخدم: الموظف بكلمة مؤقتة جديدة، والإشراف بخطوات اختيار رقمه */
function userCredMsg_(u, pw) {
  var sup = Auth.pinRole(u.role);
  var ids = Orders.csv(u.hotel_ids), hs = ids.map(function (h) { return (Db.get('Hotels', h) || {}).name || ''; }).filter(String);
  var ld = ids.length > 0 && ids.every(function (h) { return siteKind_(Db.get('Hotels', h)) === 'laundry'; });
  return Mail.creds(sup ? 'sup' : 'staff', { to: String(u.email).trim(), name: u.name, role: u.role, laundry: ld, login: String(u.email || u.username).trim(), password: pw, url: webUrl_(), hotels: hs });
}

/** إرسال بيانات الدخول بالبريد: ids قائمة، أو 'pending' لكل من له بريد ولم يدخل بعد. البريد يُرسل بعد فك القفل */
function apiAdmSendCreds(token, ids) {
  Auth.need(token, ['admin']);
  ensureSchemaVersion_();
  var jobs = Db.withLock(function () {
    var us = ids === 'pending' ? Db.all('Users', function (u) { return credPending_(u); }) : (ids || []).map(function (id) { return Db.get('Users', id); }).filter(Boolean);
    return us.map(function (u) {
      if (!String(u.email || '').trim()) return { id: u.user_id, name: u.name, err: 'لا بريد مسجل.' };
      if (String(u.active).toUpperCase() === 'FALSE') return { id: u.user_id, name: u.name, err: 'الحساب موقوف.' };
      if (Auth.pinRole(u.role)) {
        if (Auth.pinSet(u)) return { id: u.user_id, name: u.name, err: 'اختار رقمه السري من قبل. لإعادة التعيين استخدم «إعادة تعيين الرقم السري».' };
        return { id: u.user_id, name: u.name, msg: userCredMsg_(u, '') };
      }
      return { id: u.user_id, name: u.name, msg: userCredMsg_(u, Auth.resetUser(u.user_id)) };
    });
  });
  var sent = [], failed = [];
  jobs.forEach(function (j) {
    if (j.err) return failed.push({ name: j.name, err: j.err });
    try { Mail.send(j.msg, '', '', null); sent.push(j); } catch (e) { failed.push({ name: j.name, err: String(e && e.message || e) }); }
  });
  return act_(function () {
    var t = new Date(); sent.forEach(function (j) { Db.update('Users', j.id, { sent_at: t }); });
    return { sent: sent.map(function (j) { return j.name; }), failed: failed };
  }, function () { return admBoot_(); });
}
/** لم يدخل بعد: له بريد، نشط، والموظف لم يغيّر كلمته المؤقتة، والمشرف لم يختر رقمه */
function credPending_(u) {
  if (u.role === 'tn' || !String(u.email || '').trim() || String(u.active).toUpperCase() === 'FALSE') return false;
  return Auth.pinRole(u.role) ? !Auth.pinSet(u) : Orders.truthy(u.must_change);
}

function apiAdmAddUser(token, d) {
  return adm_(token, function () {
    if (!String(d.name || '').trim()) throw new Error('اكتب الاسم.');
    if (d.role === 'tn') throw new Error('حساب المستأجر يُنشأ مع عقد المحل.');
    var r = Auth.createUser(d.name, d.role, d.username, emails_(d.email)[0] || '', (d.hotel_ids || []).join(','));
    if (String(d.title || '').trim()) { Db.update('Users', r.user.user_id, { title: String(d.title).trim() }); r.user.title = String(d.title).trim(); }
    if (!r.user.email) return { password: r.password, sup: !r.password };
    // له بريد: تُرسل بيانات الدخول له، ولا تظهر كلمة المرور على الشاشة إلا إن تعذّر الإرسال
    try { Mail.send(userCredMsg_(r.user, r.password), '', '', null); Db.update('Users', r.user.user_id, { sent_at: new Date() }); return { mailTo: r.user.email, sup: !r.password }; }
    catch (e) { return { password: r.password, sup: !r.password, mailErr: String(e && e.message || e) }; }
  });
}

function apiAdmSaveUserEmail(token, userId, email) {
  return adm_(token, function () {
    if (!Db.get('Users', userId)) throw new Error('المستخدم غير موجود.');
    var e = emails_(email);
    if (e.length > 1) throw new Error('بريد واحد للمستخدم.');
    if (Auth.emailTaken(e[0], userId)) throw new Error('البريد مسجل لمستخدم آخر.');
    Db.update('Users', userId, { email: e[0] || '' });
    return {};
  });
}

/** المسمى الوظيفي للمستخدم (يظهر على أوامر العمل المطبوعة)؛ فارغ = وظيفة الدور */
function apiAdmSaveUserTitle(token, userId, title) {
  return adm_(token, function () {
    if (!Db.get('Users', userId)) throw new Error('المستخدم غير موجود.');
    Db.update('Users', userId, { title: String(title || '').trim() });
    return {};
  });
}

/** تعديل دور المستخدم وفنادقه (قرار صاحب المشروع 24 نوفمبر: لم يكن له زر، فالحساب الناقص لا يُصحَّح إلا من الملف).
 *  الدور يتغير داخل عائلته فقط: الفريق بكلمة مرور ↔ الفريق، والإشراف بالرقم ↔ الإشراف، حتى لا تنكسر طريقة دخوله. ويُسجَّل كل تعديل في edit_log. */
function apiAdmEditUser(token, userId, d) {
  return adm_(token, function () {
    var u = Db.get('Users', userId); if (!u) throw new Error('المستخدم غير موجود.');
    d = d || {};
    var role = d.role || u.role, hs = (d.hotel_ids || []).filter(function (h) { return Db.get('Hotels', h); });
    if (['admin', 'engineer', 'management', 'gm', 'om', 'duty', 'fo', 'supmgr', 'sup', 'fin', 'cs'].indexOf(role) === -1) throw new Error('دور غير معروف.');
    if (Auth.isSup(role) !== Auth.isSup(u.role)) throw new Error('لا يتحول حساب الإشراف إلى حساب الفريق أو العكس: أنشئ حساباً جديداً.');
    if (Auth.pinRole(role) !== Auth.pinRole(u.role)) throw new Error('لا يتغير نوع الدخول بالتعديل (المشرف الميداني برقم، ومدير الإشراف بكلمة مرور): أنشئ حساباً جديداً.');
    if (!hs.length && ['admin', 'management', 'fin'].indexOf(role) === -1) throw new Error('اختر فندقاً واحداً على الأقل.');
    var s = Auth.need(token), me = Db.get('Users', s.id) || {};
    if (u.user_id === s.id && role !== u.role) throw new Error('لا تغيّر دورك أنت.');
    var before = { role: u.role, hotels: String(u.hotel_ids || '') }, after = { role: role, hotels: hs.join(',') };
    if (before.role === after.role && before.hotels === after.hotels) return {};
    var log = []; try { log = JSON.parse(u.edit_log || '[]'); } catch (e) { }
    log.push({ at: Date.now(), by: me.name || s.id, before: before, after: after }); log = log.slice(-20);
    Db.update('Users', userId, { role: role, hotel_ids: after.hotels, edit_log: JSON.stringify(log) });
    return {};
  });
}

function apiAdmResetUser(token, userId) {
  return adm_(token, function () { return { password: Auth.resetUser(userId) }; });
}

/** إعدادات الفندق للإشراف: الموقع ونطاقه، وتحقق وصول المتعهد، وسعة منطقة النفايات */
function apiAdmSaveHotelOps(token, hotelId, d) {
  return adm_(token, function () {
    if (!Db.get('Hotels', hotelId)) throw new Error('الفندق غير موجود.');
    var g = Ops.parseGeo(d.geo), r = String(d.geo_radius || '').trim(), c = String(d.wa_carts || '').trim();
    if (r !== '' && !(Number(r) >= 30 && Number(r) <= 2000)) throw new Error('نطاق الموقع بين 30 و2000 متر.');
    if (c !== '' && !(Number(c) >= 0 && Number(c) <= 500)) throw new Error('سعة منطقة النفايات عدد عربات صحيح.');
    Db.update('Hotels', hotelId, { lat: g.lat, lng: g.lng, geo_radius: r === '' ? '' : Number(r), geo_con: !!d.geo_con && g.lat !== '', wa_carts: c === '' ? '' : Number(c) });
    return {};
  });
}

/** تيليجرام: مفتاح البوت (يُحفظ في خصائص السكربت) ورمز ربط مجموعة الفندق */
function apiAdmTgSetup(token, botToken) { return adm_(token, function () { return { bot: Tg.setup(botToken) }; }); }
function apiAdmTgCode(token, hotelId, sf) {
  return adm_(token, function () {
    if (!Tg.on()) throw new Error('اربط البوت أولاً بمفتاحه.');
    if (!Db.get('Hotels', hotelId)) throw new Error('الفندق غير موجود.');
    return { code: Tg.newCode(hotelId, !!sf) };
  });
}
function apiAdmMailFrom(token, addr) { return adm_(token, function () { return { from: Mail.setFrom(addr) }; }); }
function apiAdmTgTest(token, hotelId, sf) { return adm_(token, function () { var r = Tg.test(hotelId, !!sf); r.missing = sf ? 0 : Tg.missing(hotelId).length; return r; }); }
function apiAdmTgRepost(token, hotelId) { return adm_(token, function () { var n = Tg.repost(hotelId); return { n: n, left: Tg.missing(hotelId).length, err: (Tg.lastErr(hotelId) || {}).desc || '' }; }); }
function apiAdmTgUnlink(token, hotelId, sf) { return adm_(token, function () { Db.update('Hotels', hotelId, sf ? { tg_sf: '', tg_sf_code: '' } : { tg_chat: '', tg_code: '' }); return {}; }); }

// ───────── اعتماد البنود ─────────
var LIST_KEYS = ['sym', 'part', 'cause', 'action', 'parts', 'leave', 'reject', 'pest', 'material', 'ftype'];

/** action: approve {ar, en} · merge {into} · reject */
function apiAdmListAct(token, id, action, d) {
  return adm_(token, function () {
    d = d || {};
    var l = Db.get('Lists', id);
    if (!l || l.status !== 'pending') throw new Error('البند غير موجود أو اعتُمد من قبل.');
    if (action === 'approve') {
      var ar = String(d.ar || '').trim(), en = String(d.en || '').trim();
      if (!ar) throw new Error('اكتب صياغة البند بالعربية.');
      if (!en) throw new Error('اكتب الترجمة الإنجليزية.');
      if (Db.find('Lists', function (x) { return x.item_id !== id && x.status === 'active' && x.list === l.list && (x.type === l.type || x.type === 'all') && x.ar === ar; })) throw new Error('يوجد بند معتمد بنفس الصياغة: ادمجه فيه بدلاً من ذلك.');
      var max = 0;
      Db.all('Lists', function (x) { return x.list === l.list && x.status === 'active'; }).forEach(function (x) { max = Math.max(max, Number(x.sort) || 0); });
      Db.update('Lists', id, { ar: ar, en: en, status: 'active', orig: ar !== String(l.ar) ? l.ar : '', sort: max + 1 });
    } else if (action === 'merge') {
      // الدمج في خدمة من خدمات عقود التكييف ليست بنداً عاماً بعد (بلاغ 29 نوفمبر: بند ناقص من قائمة الدمج): يُنشأ بندها ثم يُدمج فيه
      if (String(d.into || '').indexOf('svc:') === 0) {
        var nm = String(d.into).slice(4).trim(), nk = svcNorm_(nm), enN = '';
        if (!nm) throw new Error('اختر البند الذي تدمجه فيه.');
        Orders.refs().contracts.forEach(function (c) { if (c.type === 'ac') svcOf_(c).forEach(function (x) { if (svcNorm_(x.ar) === nk && x.en) enN = x.en; }); });
        var ex = Db.find('Lists', function (x) { return x.status === 'active' && x.list === l.list && (x.type === l.type || x.type === 'all') && svcNorm_(x.ar) === nk; });
        if (!ex) { var mx = 0; Db.all('Lists', function (x) { return x.list === l.list && x.status === 'active'; }).forEach(function (x) { mx = Math.max(mx, Number(x.sort) || 0); });
          d.into = Db.insert('Lists', { type: l.type, list: l.list, ar: nm, en: enN, status: 'active', created_by: 'system', sort: mx + 1 }).item_id; }
        else d.into = ex.item_id;
      }
      var into = Db.get('Lists', d.into);
      if (!into || into.status !== 'active' || into.list !== l.list) throw new Error('اختر البند الذي تدمجه فيه من نفس القائمة.');
      Db.update('Lists', id, { status: 'merged', merged_into: into.item_id });
    } else if (action === 'reject') {
      Db.update('Lists', id, { status: 'rejected' });
    } else throw new Error('إجراء غير معروف.');
    Kpi.rebuild();
    return {};
  });
}

function price_(v) {
  if (v === '' || v == null) return '';
  var t = String(v).trim(), n = Number(t);
  if (!/^\d+(\.\d+)?$/.test(t) || isNaN(n)) throw new Error('السعر رقم بالريال.');
  return n;
}

/** بند معتمد: إضافة أو تعديل الصياغة والترجمة. d: {id?, type, list, ar, en} */
function apiAdmListSave(token, d) {
  return adm_(token, function () {
    var ar = String(d.ar || '').trim(), en = String(d.en || '').trim();
    if (!ar) throw new Error('اكتب البند بالعربية.');
    if (d.id) {
      var l = Db.get('Lists', d.id);
      if (!l) throw new Error('البند غير موجود.');
      var patch = { ar: ar, en: en, orig: ar !== String(l.ar) ? (l.orig || l.ar) : (l.orig || '') };
      if (d.price !== undefined) patch.price = price_(d.price);
      Db.update('Lists', d.id, patch);
      return {};
    }
    if (['ac', 'el', 'sf', 'pc', 'all'].indexOf(d.type) === -1 || LIST_KEYS.indexOf(d.list) === -1) throw new Error('اختر القائمة.');
    var max = 0;
    Db.all('Lists', function (x) { return x.list === d.list; }).forEach(function (x) { max = Math.max(max, Number(x.sort) || 0); });
    Db.insert('Lists', { type: d.type, list: d.list, ar: ar, en: en, price: price_(d.price), status: 'active', created_by: 'admin', sort: max + 1 });
    return {};
  });
}

// ───────── العتبات ─────────
/** rows: {resp:{full,half,weight}, ready:{…}, info:{…}, sat:{…}} لنوع متعهد واحد */
function apiAdmSaveThresholds(token, type, rows) {
  return adm_(token, function () {
    var KPIS = Kpi.KPIS;
    if (!KPIS[type]) throw new Error('اختر نوع المتعهد.');
    var kpis = KPIS[type], sum = 0;
    kpis.forEach(function (k) {
      var w = Number((rows[k] || {}).weight);
      if (isNaN(w) || w < 0) throw new Error('اكتب وزناً صحيحاً لكل مؤشر.');
      sum += w;
    });
    if (Math.round(sum) !== 100) throw new Error('مجموع الأوزان ' + sum + '، والمطلوب 100.');
    kpis.forEach(function (k) {
      var r = rows[k], patch = { full: 0, half: 0, weight: Number(r.weight) };
      if (!Db.updateWhere('Thresholds', function (t) { return t.type === type && t.kpi === k; }, patch)) {
        patch.type = type; patch.kpi = k; Db.insert('Thresholds', patch);
      }
    });
    return {};
  });
}

function apiAdmKpiRebuild(token) {
  return adm_(token, function () { return { n: Kpi.rebuild() }; });
}

// ───────── من قائمة أعوان في ملف البيانات ─────────
function createAdminPrompt() {
  var ui = SpreadsheetApp.getUi();
  if (Db.find('Users', function (u) { return u.role === 'admin'; })) {
    var again = ui.alert('يوجد مشرف بالفعل. إنشاء مشرف إضافي؟', ui.ButtonSet.YES_NO);
    if (again !== ui.Button.YES) return;
  }
  var name = ui.prompt('اسم المشرف', 'مثال: م. محمد البلوشي', ui.ButtonSet.OK_CANCEL);
  if (name.getSelectedButton() !== ui.Button.OK) return;
  var user = ui.prompt('اسم الدخول (بالإنجليزية)', 'مثال: admin', ui.ButtonSet.OK_CANCEL);
  if (user.getSelectedButton() !== ui.Button.OK) return;
  var r = Auth.createUser(name.getResponseText(), 'admin', user.getResponseText(), Session.getEffectiveUser().getEmail(), '');
  ui.alert('تم إنشاء حساب المشرف',
    'اسم الدخول: ' + r.user.username + '\nكلمة المرور المؤقتة: ' + r.password +
    '\n\nتظهر مرة واحدة فقط. ستُطلب منك كلمة مرور جديدة عند أول دخول.\nرابط النظام: ' + webUrl_(), ui.ButtonSet.OK);
}

// ───────── الإشراف: مدير الإشراف والمشرف الميداني ─────────
var SUP_ROLES_ = ['supmgr', 'sup'];

function supBoot_(s) { var b = supBoot_raw(s); if (bootLite_()) { Object.keys(b).forEach(function (k) { if (b[k] === undefined) delete b[k]; }); b.__lite = true; } return b; }
function supBoot_raw(s) {
  var LT = bootLite_();
  var me = Db.get('Users', s.id) || {};
  var R = Orders.refs(), hs = Ops.supHotels(s).filter(function (id) { return siteKind_(R.hotels[id]) !== 'laundry'; }); // المغسلة لا نفايات ولا مكافحة
  var conOf = function (h, t) { var c = Orders.activeContract(h, t); return c ? { id: c.con_id, name: (R.cons[c.con_id] || {}).name || '', perWeek: Number(c.wa_per_week) || 0, start: Orders.ms(c.start) || 0 } : null; };
  var L = listsFor_('pc');
  var cons = [];
  Object.keys(R.cons).forEach(function (k) {
    var c = R.cons[k];
    if (c.type !== 'wa' && c.type !== 'pc') return;
    var on = R.contracts.some(function (x) { return x.con_id === c.con_id && Orders.csv(x.hotel_ids).some(function (h) { return hs.indexOf(h) !== -1; }); });
    if (on) cons.push({ id: c.con_id, name: c.name, type: c.type });
  });
  return {
    me: { name: me.name, role: s.role, lang: me.lang || 'ar' },
    hotels: hs.map(function (id) {
      var h = R.hotels[id] || {};
      return { id: id, name: h.name, code: h.code, brand: h.brand || 'nawazi', carts: Number(h.wa_carts) || 0, geo: Ops.hasGeo(h), wa: conOf(id, 'wa'), pc: conOf(id, 'pc'),
        floors: Db.all('Floors', function (f) { return f.hotel_id === id; }).sort(sortFloors_).map(function (f) { return { id: f.floor_id, label: floorLabel_(f) }; }) };
    }),
    pest: Ops.pestBoot(hs),
    waste: Ops.waVisits(hs, Date.now() - 35 * 864e5),
    notes: s.role === 'supmgr' ? notesFor_(s, hs, 'sup') : [],
    canReject: ['supmgr', 'admin'].indexOf(s.role) !== -1,
    cas: Quality.list(R, function (c) { return c.log_id && hs.indexOf(c.hotel_id) !== -1; }),
    pestTech: Ops.pestMsgs(function (m) { return m.kind === 'tech' && hs.indexOf(m.hotel_id) !== -1; }),
    mods: modsFor_(s),
    tickets: !modsFor_(s).tk ? [] : LT ? undefined : (s.role === 'supmgr' ? Tickets.visibleTo(s, hs) : []),
    org: LT ? undefined : (s.role === 'supmgr' ? Tickets.orgResults(hs) : null),
    rates: ['supmgr', 'admin'].indexOf(s.role) !== -1 ? Ops.ratesDue(hs) : null,
    canFlag: ['admin', 'gm', 'duty', 'fo'].indexOf(s.role) !== -1,
    cons: cons,
    evals: LT ? undefined : Ops.evalList(function (e) { return (e.type === 'wa' || e.type === 'pc') && Orders.csv(e.hotel_ids).some(function (h) { return hs.indexOf(h) !== -1; }); }),
    lists: { pest: L.pest, material: L.material, ftype: L.ftype },
    webUrl: webUrl_(),
    i18n: i18nPairs_()
  };
}

function apiSupBoot(token) { var s = Auth.need(token, SUP_ROLES_); ensureSchemaVersion_(); return supBoot_(s); }
/** «الخدمات المساندة» للفريق: النفايات والمكافحة اطلاعاً (ورفض الزيارات لمشرف النظام) — تُقرأ عند فتح التبويب فقط */
var SVC_ROLES_ = ['admin', 'gm', 'om', 'duty', 'fo', 'management'];
function apiSvcBoot(token) { var s = Auth.need(token, SVC_ROLES_); return supBoot_(s); }
/** كشف المكافحة أو النفايات (للاطلاع والطباعة) */
function apiOpsStatement(token, conId, hotelId, from, to) {
  var s = Auth.need(token, SVC_ROLES_.concat(['supmgr']));
  return Ops.statement(Ops.supHotels(s), conId, hotelId, from, to);
}
/** تقرير إتمام المكافحة وتقرير المصائد الشهريان (للاطلاع والطباعة، بلا كتابة) */
function apiPcCompletion(token, conId, hotelId, month) {
  var s = Auth.need(token, SVC_ROLES_.concat(['supmgr', 'contractor']));
  return Ops.completion(pcScope_(s, conId), conId, hotelId, month);
}
function apiPcTrapReport(token, conId, hotelId, month) {
  var s = Auth.need(token, SVC_ROLES_.concat(['supmgr', 'contractor']));
  return Ops.trapReport(pcScope_(s, conId), conId, hotelId, month);
}
/** إجمالي الشهر لخدمات المرافق (قرار صاحب المشروع 5 ديسمبر): النفايات والمكافحة بنمط لوحة الخدمات الفنية، لفندق وشهر، ويُقرأ عند فتح الخدمة */
function apiSvcMonth(token, kind, hotelId, month) {
  var s = Auth.need(token, SVC_ROLES_.concat(['supmgr', 'sup']));
  if (Ops.supHotels(s).indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('اختر الشهر.');
  var TZ = 'Asia/Riyadh', DAY = 864e5, y = Number(month.slice(0, 4)), mo = Number(month.slice(5, 7)), mDays = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  var a = new Date(month + '-01T00:00:00+03:00').getTime(), b = Math.min(Date.now(), a + mDays * DAY - 1);
  if (kind === 'wa') {
    var c = Orders.activeContract(hotelId, 'wa'), per = c ? Number(c.wa_per_week) || 0 : 0, cs = c ? Orders.ms(c.start) || 0 : 0;
    var V = Db.all('WasteVisits', function (v) { var t = Orders.ms(v.at); return v.hotel_id === hotelId && t >= a && t <= b; });
    var ok = V.filter(function (v) { return v.status !== 'rejected'; }), rem = ok.filter(function (v) { return v.truck === 'نعم' && v.removed === 'نعم'; });
    var rated = ok.filter(function (v) { return Number(v.rating) > 0; }), came = ok.filter(function (v) { return v.truck === 'نعم'; });
    var a0 = Math.max(a, cs), exp = per && b > a0 ? Math.round(per * (b - a0) / (7 * DAY)) : 0;
    // الأسابيع داخل الشهر (تبدأ الأحد)
    var wk = [], d0 = new Date(a + 3 * 36e5), st = a - ((d0.getUTCDay()) * DAY);
    for (var w = st; w <= b; w += 7 * DAY) { var w0 = Math.max(w, a), w1 = Math.min(w + 7 * DAY - 1, b);
      wk.push({ a: w0, n: rem.filter(function (v) { var t = Orders.ms(v.at); return t >= w0 && t <= w1; }).length, req: per ? Math.max(1, Math.round(per * (w1 - Math.max(w0, cs) + 1) / (7 * DAY))) : 0, cur: Date.now() >= w0 && Date.now() <= w1 + 1 }); }
    return { kind: 'wa', month: month, per: per, exp: exp, rem: rem.length, visits: ok.length, noTruck: ok.filter(function (v) { return v.truck === 'لا'; }).length, rejected: V.length - ok.length,
      avg: rated.length ? Math.round(10 * rated.reduce(function (x, v) { return x + Number(v.rating); }, 0) / rated.length) / 10 : null, rated: rated.length,
      wash: came.length ? Math.round(100 * came.filter(function (v) { return v.washed === 'نعم'; }).length / came.length) : null, came: came.length, weeks: wk };
  }
  if (kind === 'pc') {
    var pc = Orders.activeContract(hotelId, 'pc');
    if (!pc) return { kind: 'pc', month: month, none: true };
    var C = Ops.completion([hotelId], pc.con_id, hotelId, month), TR = Ops.trapReport([hotelId], pc.con_id, hotelId, month);
    // لكل نوع منطقة: المكتمل من المستحق
    var ty = {}; C.floors.forEach(function (f) {
      if (f.rooms.length) { var g = ty['غرف النزلاء'] = ty['غرف النزلاء'] || [0, 0]; f.rooms.forEach(function (z) { g[1]++; if (z.done >= z.req) g[0]++; }); }
      Object.keys(f.fac).forEach(function (t) { var q = ty[t] = ty[t] || [0, 0]; f.fac[t].forEach(function (z) { q[1]++; if (z.done >= z.req) q[0]++; }); });
    });
    // غرف النزلاء = المرشوشة فعلاً في الشهر (لا «ضمن الدورة» من رشة الشهر السابق)
    var rm = [0, 0]; C.floors.forEach(function (f) { f.rooms.forEach(function (z) { rm[1]++; if (z.done >= z.req) rm[0]++; }); });
    return { kind: 'pc', month: month, con: pc.con_id, rooms: rm, fac: C.sum.fac, flags: C.sum.flags, slaH: C.sum.slaH, g: C.sum.g,
      traps: { due: TR.sum.due, done: TR.sum.done, finds: TR.sum.finds, active: TR.sum.active }, types: Object.keys(ty).map(function (k) { return { t: k, d: ty[k][0], n: ty[k][1] }; }) };
  }
  throw new Error('نوع غير معروف.');
}
function pcScope_(s, conId) {
  if (s.role === 'contractor') { if (s.id !== conId) throw new Error('غير مصرح.'); return Db.all('Contracts', function (c) { return c.con_id === conId; }).reduce(function (a, c) { return a.concat(Orders.csv(c.hotel_ids)); }, []); }
  return Ops.supHotels(s);
}
function apiPcReject(token, id, reason, zones) {
  var s = Auth.need(token, ['supmgr', 'admin']);
  return act_(function () { Ops.pcReject(s, id, reason, zones); return {}; }, function () { return supBoot_(s); });
}
function apiSupRate(token, conId, hotelId, score, note) {
  var s = Auth.need(token, ['supmgr', 'admin']);
  return act_(function () { Ops.rate(s, conId, hotelId, score, note); return {}; }, function () { return supBoot_(s); });
}
function apiConPestMsg(token, d) {
  var s = Auth.need(token, ['contractor']); d = d || {};
  d.att = d.kind === 'tech' ? saveFiles_(d.att, 'PT') : savePhotos_(d.att, 'PC');
  return act_(function () { var id = Ops.pestMsg(s, d); return { id: id }; }, function () { return conBoot_(s); });
}
function apiConPestMsgDone(token, id, reply) {
  var s = Auth.need(token, ['contractor']);
  return act_(function () { Ops.pestMsgDone(s, id, reply, false); return {}; }, function () { return conBoot_(s); });
}
function apiConTeam(token, names) {
  var s = Auth.need(token, ['contractor']);
  return act_(function () { Ops.setTeam(s, names); return {}; }, function () { return conBoot_(s); });
}
function apiSupPestTechSeen(token, id, note) { return sup_(token, ['supmgr', 'admin'], function (s) { Ops.pestMsgDone(s, id, note, true); }); }
function apiConPcReport(token, hotelId, att, by) {
  var s = Auth.need(token, ['contractor']);
  var f = saveFiles_(att, 'PR');
  return act_(function () { Ops.pcReport(s.id, hotelId, f, by); return {}; }, function () { return conBoot_(s); });
}
function apiWaReject(token, id, reason) {
  var s = Auth.need(token, ['supmgr', 'admin']);
  return act_(function () { Ops.waReject(s, id, reason); return {}; }, function () { return supBoot_(s); });
}

/** صفحة الويب: الرقم السري لمتعهد أو مشرف */
function apiPinWebLogin(pin) {
  // بلا قفل: الدخول لا يكتب في ملف البيانات (الجلسة ومحاولات الخطأ في CacheService)، والترقية تأخذ قفلها بنفسها
  ensureSchemaVersion_();
  var r = Auth.pinWebLogin(pin);
  if (r.kind === 'sup') return { kind: 'sup', token: r.token, boot: supBoot_(Auth.session(r.token)) };
  return { kind: 'con', token: r.token, boot: conBoot_(Auth.session(r.token)) };
}

/** أول دخول للمشرف: اسم الدخول + رقم يختاره (يُرفض المحجوز) */
function apiSupSetPin(username, pin) {
  ensureSchemaVersion_();
  var r = Db.withLock(function () { return Auth.supSetPin(username, pin); });
  return { token: r.token, boot: supBoot_(Auth.session(r.token)) };
}

function sup_(token, roles, fn) {
  BOOT_LITE_ = true;
  var s = Auth.need(token, roles || SUP_ROLES_);
  return act_(function () { return fn(s) || {}; }, function () { return supBoot_(s); });
}

function apiPestFlag(token, d) {
  d = d || {}; d.photos = savePhotos_(d.photos, 'PF');
  return sup_(token, null, function (s) { return { n: Ops.flag(s, d) }; });
}
/** بداية القياس الفعلي لكل المتعهدين (تهيئة الإطلاق): يُعاد حساب الملخص */
/** إظهار الموديولات (قرار صاحب المشروع 29 نوفمبر): مفعّل للجميع · تجريبي (مشرف النظام + أشخاص بالاسم) · مخفي (مشرف النظام فقط). عرض فقط، والبيانات لا تُمس */
var MODS_ = { prj: 'المشاريع', perf: 'تمكين الأداء', tk: 'تجربة الأعوان', pay: 'الوفاء بالمستحقات', reports: 'سجل الإنجاز' };
function modsCfg_() { var v = Db.setting('modules'); try { var o = v ? JSON.parse(String(v)) : {}; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function modsFor_(s) {
  var c = modsCfg_(), out = {};
  Object.keys(MODS_).forEach(function (k) {
    var m = c[k] || {}, st = m.st || 'on';
    out[k] = st === 'on' || (s.role !== 'contractor' && (s.role === 'admin' || (st === 'pilot' && (m.users || []).indexOf(s.id) !== -1)));
  });
  return out;
}
function apiAdmModules(token) { Auth.need(token, ['admin']); return { mods: MODS_, cfg: modsCfg_() }; }
function apiAdmSaveModules(token, cfg) {
  Auth.need(token, ['admin']);
  var clean = {};
  Object.keys(MODS_).forEach(function (k) {
    var m = (cfg || {})[k] || {}, st = ['on', 'pilot', 'hidden'].indexOf(m.st) !== -1 ? m.st : 'on';
    clean[k] = { st: st, users: st === 'pilot' ? (m.users || []).map(String).filter(function (u) { return Db.get('Users', u); }) : [] };
  });
  return Db.withLock(function () {
    var v = JSON.stringify(clean), r = Db.find('Settings', function (x) { return x.key === 'modules'; });
    if (r) Db.update('Settings', 'modules', { value: v }); else Db.insert('Settings', { key: 'modules', value: v, note: 'إظهار الموديولات: on مفعّل · pilot تجريبي · hidden مخفي' });
    return { mods: MODS_, cfg: clean };
  });
}
function apiAdmMeasureFrom(token, day) {
  var s = Auth.need(token, ['admin']);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) throw new Error('اختر التاريخ.');
  return Db.withLock(function () {
    var r = Db.find('Settings', function (x) { return x.key === 'measure_from'; });
    if (r) Db.update('Settings', 'measure_from', { value: day }); else Db.insert('Settings', { key: 'measure_from', value: day, note: 'بداية القياس الفعلي' });
    Db.reset(); try { Kpi.rebuild(); } catch (e) { }
    return { measureFrom: day };
  });
}
function apiPestFlagCancelMany(token, hotelId, zones, kind) { return sup_(token, null, function (s) { return { n: Ops.cancelMany(s, hotelId, zones, kind) }; }); }
function apiPcCA(token, logId, d) { return sup_(token, ['supmgr', 'admin'], function (s) { Ops.pcCA(s, logId, d || {}); }); }
function apiSupCAVerify(token, caId, action, note) { return sup_(token, ['supmgr', 'admin'], function (s) { Quality.verify(s, caId, action, note); }); }
function apiPestFlagCancel(token, flagId) { return sup_(token, null, function (s) { Ops.cancelFlag(s, flagId); }); }
function apiPestSchedule(token, hotelId, rows, from) { return sup_(token, ['supmgr', 'admin', 'gm'], function (s) { Ops.saveSchedule(s, hotelId, rows, from); }); }
function apiPestZoneType(token, hotelId, zoneIds, ftype) { return sup_(token, ['supmgr'], function (s) { Ops.setZoneType(s, hotelId, zoneIds, ftype); }); }
function apiSupAddZone(token, hotelId, floorId, name, ftype) {
  return sup_(token, ['supmgr'], function (s) {
    if (Ops.supHotels(s).indexOf(hotelId) === -1) throw new Error('الفندق ليس ضمن فنادقك.');
    var f = Db.get('Floors', floorId);
    if (!f || f.hotel_id !== hotelId) throw new Error('اختر الدور أو المنطقة.');
    if (!String(name || '').trim()) throw new Error('اكتب اسم المرفق.');
    addFacilities_(hotelId, floorId, [{ name: name, ac: 0 }]);
    var r = Db.find('Rooms', function (x) { return x.floor_id === floorId && String(x.number) === String(name).trim(); });
    if (r && ftype) Db.update('Rooms', r.room_id, { ftype: String(ftype).trim() });
  });
}

// ───────── المتعهد: المكافحة ─────────
function apiPestLog(token, d) { BOOT_LITE_ = true;
  var s = Auth.need(token, ['contractor']);
  d = d || {}; d.photos = savePhotos_(d.photos, 'PL');
  return act_(function () { var r = Ops.log(s, d); return { result: r }; }, function () { return conBoot_(s); });
}
function apiPestTrap(token, action, d) { BOOT_LITE_ = true;
  var s = Auth.need(token, ['contractor']);
  return act_(function () { var r = Ops.trap(s, action, d || {}); return { result: r }; }, function () { return conBoot_(s); });
}

// ───────── النفايات: باركود منطقة النفايات ─────────
function apiWaBoot(code) {
  ensureSchemaVersion_();
  return Ops.waBoot(Orders.hotelByCode(code));
}
function apiWaLogin(code, pin, geo) {
  return Db.withLock(function () {
    ensureSchemaVersion_();
    var w = Ops.waLogin(code, pin, geo);
    return { token: w.token, name: w.name, role: w.role, boot: Ops.waBoot(Orders.hotelByCode(code)) };
  });
}
function apiWaSubmit(token, code, d, geo) {
  var s = Auth.session(token);
  d = d || {};
  d.photos = savePhotos_(d.photos, 'WA');
  return act_(function () {
    var r = Ops.waSubmit(s, code, d, geo);
    return { id: r.id };
  }, function () { return Ops.waBoot(Orders.hotelByCode(code)); });
}

// ───────── التقييم الدوري ─────────
var EVAL_ROLES_ = ['admin', 'engineer', 'supmgr'];
function apiEvalPreview(token, conId, from, to) { var s = Auth.need(token, EVAL_ROLES_); return Ops.evalPreview(s, conId, from, to); }
function apiEvalIssue(token, conId, from, to, decision, note) {
  var s = Auth.need(token, EVAL_ROLES_);
  return act_(function () {
    var r = Ops.evalIssue(s, conId, from, to, decision, note);
    return { id: r.id };
  }, function () { return s.role === 'supmgr' ? supBoot_(s) : engBoot_(s); });
}

// ───────── شاحنات المياه ─────────
/** أسعار شاحنات المياه: مفتاح الحجم رقم بالمتر المكعب */
function wtPrices_(p) {
  var out = {};
  Object.keys(p || {}).forEach(function (k) {
    var sz = Number(String(k).replace(/[^\d.]/g, '')), v = price_(p[k]);
    if (!(sz > 0)) return;
    if (v === '') return;
    out[String(sz)] = v;
  });
  return out;
}
function apiWtBoot(code) { ensureSchemaVersion_(); return Water.boot(Orders.hotelByCode(code)); }
function apiWtLogin(code, pin, geo) {
  return Db.withLock(function () {
    ensureSchemaVersion_();
    var w = Water.login(code, pin, geo);
    return { token: w.token, name: w.name, boot: Water.boot(Orders.hotelByCode(code)) };
  });
}
function apiWtSubmit(token, code, d, geo) {
  var s = Auth.session(token);
  d = d || {};
  d.photos = savePhotos_(d.photos, 'WT');
  return act_(function () {
    var r = Water.submit(s, code, d, geo);
    return { id: r.id, dup: r.dup };
  }, function () { return Water.boot(Orders.hotelByCode(code)); });
}
function apiWtMatch(token, ids, ok, reason) {
  var s = Auth.need(token, Water.MATCH_ROLES);
  return act_(function () {
    var n = Water.match(s, ids, !!ok, reason, scopeHotels_(s, Orders.refs()));
    return { n: n };
  }, function () { return engBoot_(s); });
}
function apiWtStatement(token, conId, hotelId, from, to) {
  var s = Auth.need(token, STAFF_ROLES);
  return Water.statement(scopeHotels_(s, Orders.refs()), conId, hotelId, from, to);
}

// ───────── «تواصل»: تذاكر المتعهدين وتقييمهم لمؤسستنا ─────────
// ───────── المطالبات والسداد ─────────
var PAY_ROLES_ = ['fin', 'admin', 'management', 'engineer', 'gm', 'supmgr'];
function payScope_(s) { return s.role === 'supmgr' ? Ops.supHotels(s) : scopeHotels_(s, Orders.refs()); }
/** تاريخ العقود: سجل أداء متعهد خلال مدة عقد بعينه (الدرجة الكلية، وكل شهر، والتقييمات الصادرة) — للاطلاع، يُقرأ عند الطلب فقط */
function apiAdmConHistory(token, contractId) {
  var s = Auth.need(token, ['admin', 'management']);
  var c = Db.get('Contracts', contractId);
  if (!c) throw new Error('العقد غير موجود.');
  var con = Db.get('Contractors', c.con_id);
  var day = function (v) { return v ? rdate_(new Date(v), 'yyyy-MM-dd') : ''; };
  var today = day(new Date()), from = day(c.start) || day(c.created_at) || today, to = day(c.end) || today;
  if (to > today) to = today;
  var hotels = Orders.csv(c.hotel_ids), out = { con: { id: con.con_id, name: con.name, type: con.type }, from: from, to: day(c.end) || '', months: [], total: null, evals: [], orders: 0 };
  if (from > today) return out;
  var m = Ops.metrics(con, hotels, from, to);
  out.total = { score: m.score, cls: m.cls, small: m.small, P: m.P };
  // كل شهر داخل المدة (آخر 24 شهراً على الأكثر)
  var y = Number(from.slice(0, 4)), mo = Number(from.slice(5, 7)), list = [];
  while (true) {
    var ms0 = y + '-' + ('0' + mo).slice(-2), a = ms0 + '-01', last = new Date(y, mo, 0).getDate(), b = ms0 + '-' + last;
    if (a > to) break;
    list.push([ms0, a < from ? from : a, b > to ? to : b]);
    mo++; if (mo > 12) { mo = 1; y++; }
  }
  list.slice(-24).forEach(function (x) { var r = Ops.metrics(con, hotels, x[1], x[2]); out.months.push({ month: x[0], score: r.score, cls: r.cls, small: r.small }); });
  var a0 = Orders.ms(from), b0 = Orders.ms(to) + 864e5;
  out.orders = Db.all('WorkOrders', function (o) { var t = Orders.ms(o.created_at); return o.con_id === con.con_id && hotels.indexOf(o.hotel_id) !== -1 && t >= a0 && t < b0; }).length;
  out.evals = Ops.evalList(function (e) { return e.con_id === con.con_id; }).filter(function (e) { return !(e.to < from || e.from > to); }).map(function (e) { return { id: e.id, from: e.from, to: e.to, score: e.score, decision: e.decision, by: e.by, created: e.created }; });
  return out;
}

function apiAdmSavePay(token, contractId, d) {
  return adm_(token, function () {
    var c = Db.get('Contracts', contractId);
    if (!c) throw new Error('العقد غير موجود.');
    if (c.pay_mode && !String((d || {}).reason || '').trim()) throw new Error('اكتب سبب التعديل.');
    var pick = function (x) { return { pay_mode: x.pay_mode, value: x.value, pay_days: x.pay_days, pay_plan: parseJ_(x.pay_plan) }; };
    var bf = pick(c), r = Pay.setup(contractId, d), c2 = Db.get('Contracts', contractId), p2 = parseJ_(c2.pay_plan);
    var logId = ctrLog_(token, c, 'pay', bf, pick(c2), (d || {}).reason, { noReason: !c.pay_mode, eff: p2 && p2.from && p2.from === d.eff ? d.eff : '' });
    return Object.assign({}, r, { logId: logId || '' });
  }, 'con');
}
function apiConClaim(token, d) {
  var s = Auth.need(token, ['contractor']);
  if (!s.web) throw new Error('المطالبات من صفحة المتعهد على الويب.');
  d = d || {}; d.att = saveFiles_(d.att, 'CLM');
  return act_(function () { var id = Pay.submit(s.id, d); return { id: id }; }, function () { return conBoot_(s); });
}
function apiPayBoot(token) { var s = Auth.need(token, PAY_ROLES_); return Pay.board(s, payScope_(s)); }
function apiClaimDecide(token, id, ok, reason) {
  var s = Auth.need(token, ['admin', 'engineer', 'gm', 'supmgr']);
  return Db.withLock(function () { Pay.decide(s, payScope_(s), id, ok, reason); Db.reset(); return Pay.board(s, payScope_(s)); });
}
function apiFinPay(token, id, d) {
  var s = Auth.need(token, ['fin', 'admin']);
  return Db.withLock(function () { Pay.pay(s, id, d); Db.reset(); return Pay.board(s, payScope_(s)); });
}

function apiConTicket(token, d) {
  var s = Auth.need(token, ['contractor']);
  d = d || {}; d.photos = savePhotos_(d.photos, 'TK');
  return act_(function () { var id = Tickets.create(s.id, d, d.by); return { id: id }; }, function () { return conBoot_(s); });
}
function apiConTicketRate(token, id, sat, note) {
  var s = Auth.need(token, ['contractor']);
  return act_(function () { var r = Tickets.rate(s.id, id, sat, note); return { r: r }; }, function () { return conBoot_(s); });
}
function apiConOrgEval(token, hotelId, scores, note, by) {
  var s = Auth.need(token, ['contractor']);
  return act_(function () { Tickets.orgSubmit(s.id, hotelId, scores, note, by); return {}; }, function () { return conBoot_(s); });
}
function apiTicketAct(token, id, action, d) {
  var s = Auth.need(token, STAFF_ROLES.concat(['supmgr']));
  return act_(function () {
    var hs = s.role === 'supmgr' ? Ops.supHotels(s) : scopeHotels_(s, Orders.refs());
    Tickets.act(s, id, action, d || {}, hs);
    return {};
  }, function () { return s.role === 'supmgr' ? supBoot_(s) : engBoot_(s); });
}
