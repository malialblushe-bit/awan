/**
 * Lease.js — أعوان: عقود المحلات (قرار صاحب المشروع 16 ديسمبر 2026). نحن الطرف الأول (المؤجر).
 * المستأجر (Tenants) ← العقد (Leases) لفندق واحد ومرفق أو أكثر من نوع «محلات تجارية»، لكل مرفق نشاطه ←
 * رخص كل مرفق حسب نشاطه + الرخص العامة (LsLicenses) ← جدول الدفعات ← المراسلات مع المستأجر والداخلية (LsMsgs).
 * أخصائي العقود (cs) ومشرف النظام يديران كل شيء، ومدير الفندق ومدير التشغيل والمناوب والإدارة يطّلعون ويراسلون،
 * والمستأجر (tn) يدخل باسم مستخدم وكلمة مرور: عقده وجدول دفعاته بلا مبالغ ورخصه والطلبات.
 * لا يصل المستأجرَ شيء (بيانات الدخول ولا التنبيهات) قبل أن يرسل أخصائي العقود بيانات الدخول بعد المراجعة.
 */
var Lease = (function () {
  var SHOP = 'محلات تجارية', DAY = 864e5;
  var EDIT = ['admin', 'cs'], VIEW = ['admin', 'cs', 'gm', 'om', 'duty', 'management', 'engineer', 'fo'];
  var ENG = ['admin', 'engineer'], VIOL = ['admin', 'cs', 'gm', 'engineer'], RCAT = { ct: ['admin', 'cs'], tc: ['admin', 'engineer'], or: ['admin', 'fo', 'duty'] };
  var WARN_LIC = 30, WARN_END = 30, WARN_PAY = 7;

  function ms(v) { return Orders.ms(v); }
  function csv(v) { return Orders.csv(v); }
  function J(v, d) { if (v && typeof v === 'object') return v; try { return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function day_(t) { return rdate_(t == null ? new Date() : new Date(t), 'yyyy-MM-dd'); }
  function dayMs_(d) { return new Date(String(d).slice(0, 10) + 'T00:00:00+03:00').getTime(); }
  function dStr_(v) { if (!v) return ''; if (v instanceof Date) return day_(v); var s = String(v).replace(/^'/, '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
  function me_(s) { var u = Db.get('Users', s.id) || {}; return { id: s.id, name: u.name || s.id, role: s.role }; }
  function canEdit(s) { return EDIT.indexOf(s.role) !== -1; }
  function canView(s) { return VIEW.indexOf(s.role) !== -1; }
  function isShop(r) { return r && r.kind === 'facility' && Orders.truthy(r.lease); }

  /** فنادق المستخدم: الإدارة ومشرف النظام وأخصائي العقود بلا فنادق محددة = كل الفنادق (عدا المغاسل) */
  function scope(s) {
    var all = Db.all('Hotels', function (h) { return siteKind_(h) !== 'laundry' && String(h.active).toUpperCase() !== 'FALSE'; }).map(function (h) { return h.hotel_id; });
    var mine = csv((Db.get('Users', s.id) || {}).hotel_ids);
    if (s.role === 'admin' || s.role === 'management' || (s.role === 'cs' && !mine.length)) return all;
    return all.filter(function (h) { return mine.indexOf(h) !== -1; });
  }

  function leaseOf_(id) { var l = Db.get('Leases', id); if (!l) throw new Error('العقد غير موجود.'); return l; }
  function inScope_(s, l) { if (scope(s).indexOf(l.hotel_id) === -1) throw new Error('هذا العقد خارج فنادقك.'); }
  function active_(l) { return l.status !== 'ended'; }
  function log_(l, by, act, note) {
    var a = J(l.log, []); a.push({ at: Date.now(), by: by.name, role: by.role, act: act, note: note || '' });
    return JSON.stringify(a.slice(-200));
  }
  function defs_() { return Db.all('LsDefs').map(function (d) { return { id: d.def_id, kind: d.kind, ar: String(d.ar || ''), en: String(d.en || ''), issuer: String(d.issuer || ''), general: Orders.truthy(d.general), lics: csv(d.lics), cat: String(d.cat || ''), clause: String(d.clause || '').replace(/^'/, ''), active: String(d.active).toUpperCase() !== 'FALSE' }; }); }
  function tenantUser_(t) { return t && t.user_id ? Db.get('Users', t.user_id) : null; }
  function live_(t) { var u = tenantUser_(t); return !!(u && u.sent_at && String(u.active).toUpperCase() !== 'FALSE'); }

  // ───────── الإقلاع ─────────
  function packLease_(l, tn) {
    return { id: l.lease_id, tenant: l.tenant_id, hotel: l.hotel_id, units: J(l.units, []), start: dStr_(l.start), end: dStr_(l.end),
      value: tn ? undefined : (l.value === '' ? '' : Number(l.value) || 0), deposit: tn ? undefined : (l.deposit === '' ? '' : Number(l.deposit) || 0),
      sched: J(l.sched, []).map(function (p) { return tn ? { n: p.n, due: p.due, paid: p.paid || '' } : p; }),
      docs: tn ? J(l.docs, []).slice(-1).map(function (d) { return { v: d.v, id: d.id, at: d.at }; }) : J(l.docs, []),
      obl: J(l.obl, []), status: l.status || '', legacy: Orders.truthy(l.legacy), log: tn ? undefined : J(l.log, []), created: ms(l.created_at), endNote: l.end_note || '' };
  }
  function packLic_(x) { return { id: x.lic_id, lease: x.lease_id, room: x.room_id || '', def: x.def_id, number: String(x.number || ''), expiry: dStr_(x.expiry), file: x.file || '', status: x.status || 'ok', note: x.note || '', by: x.by_name || '', at: ms(x.at), okBy: x.ok_by || '' }; }
  function packMsg_(m) { return { id: m.msg_id, lease: m.lease_id, chan: m.chan, side: m.side, by: m.by_name || '', role: m.by_role || '', text: String(m.text || ''), files: csv(m.files), due: dStr_(m.due), seen: ms(m.seen_at), reply: m.reply_of || '', room: m.room_id || '', at: ms(m.at), done: ms(m.done_at) }; }

  function shops_(hids) {
    var fl = {}; Db.all('Floors').forEach(function (f) { fl[f.floor_id] = f; });
    return Db.all('Rooms', function (r) { return isShop(r) && hids.indexOf(r.hotel_id) !== -1; }).map(function (r) {
      var F = fl[r.floor_id] || {};
      return { id: r.room_id, hotel: r.hotel_id, name: String(r.number), ftype: String(r.ftype || ''), fl: r.floor_id, fname: String(F.name || ''), tw: String(F.tower || ''), floor: fl[r.floor_id] ? floorLabel_(fl[r.floor_id]) : '', sort: fl[r.floor_id] ? Number(fl[r.floor_id].sort) || 0 : 0, area: r.area === '' || r.area == null ? '' : Number(r.area) || 0 };
    }).sort(function (a, b) { return a.sort - b.sort || (a.name < b.name ? -1 : 1); });
  }

  function boot(s) {
    if (!canView(s)) throw new Error('لا تملك صلاحية هذا الإجراء.');
    var hids = scope(s), leases = Db.all('Leases', function (l) { return hids.indexOf(l.hotel_id) !== -1; }), ids = {};
    leases.forEach(function (l) { ids[l.lease_id] = 1; });
    var tids = {}; leases.forEach(function (l) { tids[l.tenant_id] = 1; });
    var tenants = Db.all('Tenants', function (t) { return canEdit(s) || tids[t.tenant_id]; }).map(function (t) {
      var u = tenantUser_(t);
      return { id: t.tenant_id, name: String(t.name || ''), cr: String(t.cr || ''), vat: String(t.vat || ''), contact: String(t.contact || ''), phone: String(t.phone || ''), email: String(t.email || ''),
        login: u ? String(u.username || '') : '', sent: u && u.sent_at ? ms(u.sent_at) : null, entered: u ? !Orders.truthy(u.must_change) : false };
    });
    return {
      can: { edit: canEdit(s) }, me: me_(s), today: day_(),
      hotels: hids.map(function (h) { return { id: h, name: (Db.get('Hotels', h) || {}).name || h }; }),
      shops: shops_(hids), defs: defs_(), tenants: tenants,
      leases: leases.map(function (l) { return packLease_(l); }),
      lics: Db.all('LsLicenses', function (x) { return ids[x.lease_id]; }).map(packLic_),
      msgs: Db.all('LsMsgs', function (m) { return ids[m.lease_id]; }).map(packMsg_),
      can2: { eng: ENG.indexOf(s.role) !== -1, viol: VIOL.indexOf(s.role) !== -1, cats: Object.keys(RCAT).filter(function (k) { return RCAT[k].indexOf(s.role) !== -1; }) },
      guide: guides_(), permits: Db.all('LsPermits', function (x) { return ids[x.lease_id]; }).map(packPermit_),
      reports: Db.all('LsReports', function (x) { return ids[x.lease_id]; }).map(packRep_),
      viols: Db.all('LsViols', function (x) { return ids[x.lease_id]; }).map(packViol_),
      rounds: Db.all('LsRounds', function (x) { return hids.indexOf(x.hotel_id) !== -1 && ms(x.at) >= Date.now() - 120 * DAY; }).map(packRound_),
      acks: Db.all('Tenants').reduce(function (o, t) { if (tids[t.tenant_id]) o[t.tenant_id] = J(t.guide_ack, {}); return o; }, {})
    };
  }
  function guides_() { return Db.all('LsGuide').map(function (g) { return { id: g.guide_id, v: Number(g.v) || 0, file: g.file, note: String(g.note || ''), by: g.by_name || '', at: ms(g.at) }; }).sort(function (a, b) { return a.v - b.v; }); }
  function packPermit_(x) { return { id: x.permit_id, lease: x.lease_id, room: x.room_id || '', title: String(x.title || ''), start: dStr_(x.start), end: dStr_(x.end), exName: String(x.ex_name || ''), exPhone: String(x.ex_phone || ''),
    acts: J(x.acts, []), mats: J(x.mats, []), files: csv(x.files), note: String(x.note || ''), terms: J(x.terms, []), tfree: String(x.tfree || ''), status: x.status, engNote: String(x.eng_note || ''), engBy: x.eng_by || '', engAt: ms(x.eng_at),
    acc: ms(x.acc_at), hand: ms(x.hand_at), closed: ms(x.close_at), log: J(x.log, []), at: ms(x.created_at) }; }
  function packRep_(x) { return { id: x.rep_id, lease: x.lease_id, kind: x.kind, items: J(x.items, []), note: String(x.note || ''), by: x.by_name || '', role: x.by_role || '', at: ms(x.at), ack: ms(x.ack_at) }; }
  function packViol_(x) { return { id: x.viol_id, lease: x.lease_id, room: x.room_id || '', type: String(x.type || ''), level: x.level || '', clause: String(x.clause || '').replace(/^'/, ''), note: String(x.note || ''), photos: csv(x.photos),
    status: x.status === 'sent' ? 'open' : x.status, src: x.src || '', by: x.by_name || '', role: x.by_role || '', byId: x.by_id || '', at: ms(x.at), sent: ms(x.sent_at), seen: ms(x.seen_at), closeNote: String(x.close_note || ''),
    impact: String(x.impact || ''), fix: String(x.fix || ''), due: dStr_(x.due), major: Orders.truthy(x.major), fixNote: String(x.fix_note || ''), fixPh: x.fix_ph || '', fixAt: ms(x.fix_at), verBy: x.ver_by || '', verAt: ms(x.ver_at), elog: J(x.elog, []) }; }
  function packRound_(x) { return { id: x.round_id, hotel: x.hotel_id, cat: x.cat, month: String(x.month || '').replace(/^'/, '').slice(0, 7), res: J(x.res, {}), by: x.by_name || '', role: x.by_role || '', at: ms(x.at) }; }

  function tnBoot(s) {
    var t = Db.find('Tenants', function (x) { return x.user_id === s.id; });
    if (!t) throw new Error('لا يوجد عقد مرتبط بحسابك.');
    var u = Db.get('Users', s.id) || {}, leases = Db.all('Leases', function (l) { return l.tenant_id === t.tenant_id; }), ids = {};
    leases.forEach(function (l) { ids[l.lease_id] = 1; });
    var hs = {}, rooms = {};
    leases.forEach(function (l) { hs[l.hotel_id] = (Db.get('Hotels', l.hotel_id) || {}).name || ''; });
    shops_(Object.keys(hs)).forEach(function (r) { rooms[r.id] = r; });
    return {
      tn: true, me: { name: u.name || t.name, role: 'tn', lang: u.lang || 'ar' }, today: day_(),
      tenant: { id: t.tenant_id, name: String(t.name || ''), contact: String(t.contact || ''), email: String(t.email || '') },
      hotels: Object.keys(hs).map(function (h) { return { id: h, name: hs[h] }; }), shops: Object.keys(rooms).map(function (k) { return rooms[k]; }),
      defs: defs_(), leases: leases.map(function (l) { return packLease_(l, true); }),
      lics: Db.all('LsLicenses', function (x) { return ids[x.lease_id] && x.status !== 'old'; }).map(packLic_),
      msgs: Db.all('LsMsgs', function (m) { return ids[m.lease_id] && m.chan === 'tn'; }).map(packMsg_),
      guide: guides_().slice(-1)[0] || null, ack: J(t.guide_ack, {}),
      permits: Db.all('LsPermits', function (x) { return ids[x.lease_id]; }).map(packPermit_),
      reports: Db.all('LsReports', function (x) { return ids[x.lease_id]; }).map(packRep_),
      viols: Db.all('LsViols', function (x) { return ids[x.lease_id] && x.status !== 'draft' && x.status !== 'void'; }).map(packViol_)
    };
  }

  // ───────── التحقق ─────────
  function vDate_(v, what) { var d = dStr_(v); if (!d) throw new Error('اكتب ' + what + '.'); return d; }
  function num_(v) { var n = Number(String(v == null ? '' : v).replace(/[٠-٩]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(c); }).replace(/,/g, '')); return isNaN(n) ? NaN : n; }

  /** المحلات المشغولة في عقد ساري آخر خلال الفترة */
  function busy_(units, start, end, exceptId) {
    var hit = [];
    Db.all('Leases', function (l) { return active_(l) && l.lease_id !== exceptId && dStr_(l.start) <= end && dStr_(l.end) >= start; }).forEach(function (l) {
      J(l.units, []).forEach(function (u) { if (units.indexOf(u.r) !== -1) hit.push(u.r); });
    });
    return hit;
  }

  // ───────── الإجراءات (الفريق) ─────────
  function act(s, action, d) {
    d = d || {};
    var by = me_(s), edit = canEdit(s);
    var need = function () { if (!edit) throw new Error('هذا الإجراء لأخصائي العقود.'); };
    if (X_[action]) return X_[action](s, by, d, need);

    if (action === 'def') {
      need();
      var ar = String(d.ar || '').trim(); if (!ar) throw new Error('اكتب الاسم.');
      if (['lic', 'act', 'hov', 'vio', 'rnd'].indexOf(d.kind) === -1) throw new Error('نوع غير معروف.');
      if (d.kind === 'rnd' && !RCAT[d.cat]) throw new Error('اختر فئة البند.');
      if (Db.find('LsDefs', function (x) { return x.kind === d.kind && String(x.ar).trim() === ar && x.def_id !== d.id; })) throw new Error('موجود من قبل: ' + ar);
      var rec = { kind: d.kind, ar: ar, en: String(d.en || '').trim(), issuer: d.kind === 'lic' ? String(d.issuer || '').trim() : '', general: d.kind === 'lic' && !!d.general,
        lics: d.kind === 'act' ? (d.lics || []).filter(function (x) { var y = Db.get('LsDefs', x); return y && y.kind === 'lic'; }).join(',') : '', active: d.active !== false,
        cat: d.kind === 'rnd' ? d.cat : '', clause: d.kind === 'rnd' || d.kind === 'vio' ? String(d.clause || '').trim() : '' };
      if (d.id) { if (!Db.get('LsDefs', d.id)) throw new Error('غير موجود.'); Db.update('LsDefs', d.id, rec); return { id: d.id }; }
      return { id: Db.insert('LsDefs', rec).def_id };
    }

    if (action === 'area') {
      need();
      var r = Db.get('Rooms', d.room); if (!isShop(r)) throw new Error('المرفق ليس من نوع «' + SHOP + '».');
      var a = d.area === '' || d.area == null ? '' : num_(d.area); if (a !== '' && (isNaN(a) || a < 0)) throw new Error('المساحة رقم بالمتر المربع.');
      Db.update('Rooms', d.room, { area: a }); return {};
    }

    if (action === 'lease') return saveLease_(s, by, d);

    if (action === 'tenant') {
      need();
      var t = Db.get('Tenants', d.id); if (!t) throw new Error('المستأجر غير موجود.');
      var em = d.email != null ? (emails_(d.email)[0] || '') : t.email;
      if (!String(d.name || t.name).trim()) throw new Error('اكتب اسم المنشأة.');
      Db.update('Tenants', d.id, { name: String(d.name || t.name).trim(), cr: String(d.cr || '').trim(), vat: String(d.vat || '').trim(), contact: String(d.contact || '').trim(), phone: String(d.phone || '').trim(), email: em });
      if (t.user_id && em && em !== t.email) { if (Auth.emailTaken(em, t.user_id)) throw new Error('البريد مسجل لمستخدم آخر.'); Db.update('Users', t.user_id, { email: em }); }
      return {};
    }

    var l = leaseOf_(d.lease || d.id); inScope_(s, l);

    if (action === 'doc') {
      need();
      if (!d.file) throw new Error('أرفق النسخة الموقعة.');
      var docs = J(l.docs, []);
      if (docs.length && !String(d.note || '').trim()) throw new Error('اكتب ما الذي تغيّر في النسخة المحدّثة.');
      docs.push({ v: docs.length + 1, id: d.file, at: Date.now(), by: by.name, note: String(d.note || '').trim() });
      Db.update('Leases', l.lease_id, { docs: JSON.stringify(docs), log: log_(l, by, 'doc', 'النسخة ' + docs.length + (d.note ? ': ' + d.note : '')) });
      return {};
    }

    if (action === 'lic') {
      need();
      var lr = licIn_(l, d);
      supersede_(l.lease_id, lr.room, lr.def);
      Db.insert('LsLicenses', { lease_id: l.lease_id, room_id: lr.room, def_id: lr.def, number: lr.number, expiry: lr.expiry, file: d.file || '', status: 'ok', by_name: by.name, by_role: by.role, at: new Date(), ok_by: by.name, ok_at: new Date() });
      Db.update('Leases', l.lease_id, { log: log_(l, by, 'lic', defName_(lr.def) + ' · ' + lr.expiry) });
      return {};
    }

    if (action === 'licReview') {
      need();
      var x = Db.get('LsLicenses', d.lic); if (!x || x.lease_id !== l.lease_id || x.status !== 'pending') throw new Error('الرخصة ليست بانتظار الاعتماد.');
      if (d.ok) { supersede_(l.lease_id, x.room_id || '', x.def_id); Db.update('LsLicenses', x.lic_id, { status: 'ok', ok_by: by.name, ok_at: new Date(), note: String(d.note || '').trim() }); }
      else {
        if (!String(d.note || '').trim()) throw new Error('اكتب سبب الرفض ليعرف المستأجر المطلوب.');
        Db.update('LsLicenses', x.lic_id, { status: 'rejected', ok_by: by.name, ok_at: new Date(), note: String(d.note).trim() });
      }
      Db.update('Leases', l.lease_id, { log: log_(l, by, d.ok ? 'licOk' : 'licNo', defName_(x.def_id) + (d.note ? ': ' + d.note : '')) });
      return { mail: { lease: l.lease_id, kind: d.ok ? 'licOk' : 'licNo', lic: x.lic_id, note: String(d.note || '') } };
    }

    if (action === 'pay' || action === 'unpay') {
      need();
      var sc = J(l.sched, []), p = sc.filter(function (q) { return Number(q.n) === Number(d.n); })[0];
      if (!p) throw new Error('الدفعة غير موجودة.');
      if (action === 'pay') {
        if (p.paid) throw new Error('الدفعة مسجلة مسددة من قبل.');
        var pd = vDate_(d.date, 'تاريخ السداد'); if (pd > day_()) throw new Error('تاريخ السداد لا يكون بعد اليوم.');
        p.paid = pd; p.ref = String(d.ref || '').trim(); p.pby = by.name; p.pat = Date.now();
      } else { if (!p.paid) throw new Error('الدفعة غير مسددة.'); if (!String(d.note || '').trim()) throw new Error('اكتب سبب إلغاء السداد.'); delete p.paid; delete p.ref; delete p.pby; delete p.pat; }
      Db.update('Leases', l.lease_id, { sched: JSON.stringify(sc), log: log_(l, by, action, 'الدفعة ' + p.n + (action === 'pay' ? ' · ' + p.paid + (p.ref ? ' · ' + p.ref : '') : ': ' + d.note)) });
      return {};
    }

    if (action === 'msg') {
      var chan = d.chan === 'in' ? 'in' : 'tn', text = String(d.text || '').trim();
      if (!text) throw new Error('اكتب نص الرسالة.');
      var due = d.due ? vDate_(d.due, 'موعد الرد') : '';
      var rm = d.room && J(l.units, []).some(function (x) { return x.r === d.room; }) ? d.room : '';
      var m = Db.insert('LsMsgs', { lease_id: l.lease_id, room_id: rm, chan: chan, side: 'us', by_id: by.id, by_name: by.name, by_role: by.role, text: text, files: (d.files || []).join(','), due: due, reply_of: d.reply || '', at: new Date() });
      return chan === 'tn' ? { mail: { lease: l.lease_id, kind: 'msg', msg: m.msg_id } } : {};
    }

    if (action === 'msgDone') {
      var mm = Db.get('LsMsgs', d.msg); if (!mm || mm.lease_id !== l.lease_id) throw new Error('الرسالة غير موجودة.');
      Db.update('LsMsgs', mm.msg_id, { done_at: new Date() }); return {};
    }

    if (action === 'end') {
      need();
      if (!active_(l)) throw new Error('العقد منتهٍ من قبل.');
      if (!String(d.note || '').trim()) throw new Error('اكتب سبب الإنهاء أو ملاحظته.');
      Db.update('Leases', l.lease_id, { status: 'ended', end_note: String(d.note).trim(), log: log_(l, by, 'end', d.note) });
      return {};
    }
    throw new Error('إجراء غير معروف.');
  }

  function defName_(id) { var x = Db.get('LsDefs', id); return x ? String(x.ar) : id; }
  /** الرخصة الجديدة تحل محل السارية للمرفق والنوع نفسيهما (تبقى في السجل «سابقة») */
  function supersede_(leaseId, room, def) {
    Db.all('LsLicenses', function (x) { return x.lease_id === leaseId && (x.room_id || '') === room && x.def_id === def && (x.status === 'ok' || x.status === 'pending'); })
      .forEach(function (x) { Db.update('LsLicenses', x.lic_id, { status: 'old' }); });
  }
  /** المطلوب من الرخص: لكل مرفق رخص نشاطه، وللعقد الرخص العامة (room = '') */
  function required(l) {
    var out = [], defs = {}; Db.all('LsDefs').forEach(function (x) { defs[x.def_id] = x; });
    Object.keys(defs).forEach(function (k) { var x = defs[k]; if (x.kind === 'lic' && Orders.truthy(x.general) && String(x.active).toUpperCase() !== 'FALSE') out.push({ room: '', def: k }); });
    J(l.units, []).forEach(function (u) { var a = defs[u.a]; if (!a) return; csv(a.lics).forEach(function (k) { if (defs[k] && !Orders.truthy(defs[k].general)) out.push({ room: u.r, def: k }); }); });
    return out;
  }
  function licIn_(l, d) {
    var room = d.room || '', def = Db.get('LsDefs', d.def);
    if (!def || def.kind !== 'lic') throw new Error('اختر نوع الرخصة.');
    if (room && !J(l.units, []).some(function (u) { return u.r === room; })) throw new Error('المحل ليس في هذا العقد.');
    var number = String(d.number || '').trim(); if (!number) throw new Error('اكتب رقم الرخصة.');
    return { room: room, def: def.def_id, number: number, expiry: vDate_(d.expiry, 'تاريخ انتهاء الرخصة') };
  }

  /** إنشاء العقد أو تعديله. تاريخ بداية سابق = عقد قائم: الدفعات قبل اليوم تُسجَّل مسددة إن اختير «سُددت حتى الدفعة n» */
  function saveLease_(s, by, d) {
    if (!canEdit(s)) throw new Error('هذا الإجراء لأخصائي العقود.');
    var old = d.id ? leaseOf_(d.id) : null;
    if (old) inScope_(s, old);
    var hid = old ? old.hotel_id : d.hotel; if (!Db.get('Hotels', hid) || scope(s).indexOf(hid) === -1) throw new Error('اختر الفندق.');
    var start = vDate_(d.start, 'تاريخ البداية'), end = vDate_(d.end, 'تاريخ النهاية');
    if (end <= start) throw new Error('تاريخ النهاية بعد تاريخ البداية.');
    var units = (d.units || []).map(function (u) { return { r: String(u.r || ''), a: String(u.a || '') }; }).filter(function (u) { return u.r; });
    if (!units.length) throw new Error('اختر محلاً واحداً على الأقل.');
    var seen = {};
    units.forEach(function (u) {
      var r = Db.get('Rooms', u.r);
      if (!isShop(r) || r.hotel_id !== hid) throw new Error('المحل غير موجود في الفندق أو ليس من نوع «' + SHOP + '».');
      if (seen[u.r]) throw new Error('المحل مكرر: ' + r.number); seen[u.r] = 1;
      var a = Db.get('LsDefs', u.a); if (!a || a.kind !== 'act') throw new Error('اختر نشاط المحل ' + r.number + '.');
    });
    var hit = busy_(units.map(function (u) { return u.r; }), start, end, old ? old.lease_id : '');
    if (hit.length) throw new Error('المحل في عقد ساري آخر خلال هذه الفترة: ' + hit.map(function (x) { return (Db.get('Rooms', x) || {}).number; }).join('، '));
    var value = num_(d.value); if (isNaN(value) || value <= 0) throw new Error('اكتب قيمة العقد.');
    var deposit = d.deposit === '' || d.deposit == null ? '' : num_(d.deposit); if (deposit !== '' && (isNaN(deposit) || deposit < 0)) throw new Error('مبلغ التأمين رقم.');
    // الدفعات: المسددة في العقد القائم لا تتغير
    var prev = old ? J(old.sched, []) : [], sched = (d.sched || []).map(function (p, i) {
      var due = vDate_(p.due, 'تاريخ استحقاق الدفعة ' + (i + 1)), amt = num_(p.amt);
      if (isNaN(amt) || amt <= 0) throw new Error('اكتب مبلغ الدفعة ' + (i + 1) + '.');
      return { n: i + 1, due: due, amt: amt };
    });
    if (!sched.length) throw new Error('أضف جدول الدفعات.');
    var sum = sched.reduce(function (a, p) { return a + p.amt; }, 0);
    if (Math.abs(sum - value) > 0.5) throw new Error('مجموع الدفعات (' + sum + ') لا يساوي قيمة العقد (' + value + ').');
    prev.forEach(function (p) { if (!p.paid) return; var q = sched[p.n - 1]; if (!q || q.due !== p.due || q.amt !== Number(p.amt)) throw new Error('الدفعة ' + p.n + ' مسجلة مسددة: لا يتغير تاريخها ولا مبلغها.'); q.paid = p.paid; q.ref = p.ref; q.pby = p.pby; q.pat = p.pat; });
    var legacy = start < day_();
    if (!old && legacy && Number(d.paidUpto) > 0) sched.forEach(function (p) { if (p.n <= Number(d.paidUpto)) { p.paid = p.due < day_() ? p.due : day_(); p.ref = ''; p.pby = by.name + ' (عند إدخال عقد قائم)'; p.pat = Date.now(); } });

    // المستأجر: قائم أو جديد (منشأة + حساب دخول بلا إرسال حتى المراجعة)
    var tid = d.tenant;
    if (!tid) {
      var tn = d.newTenant || {}, nm = String(tn.name || '').trim(); if (!nm) throw new Error('اكتب اسم المنشأة المستأجرة.');
      var em = emails_(tn.email)[0] || ''; if (!em) throw new Error('اكتب بريد ضابط الاتصال: إليه تُرسل بيانات الدخول والإشعارات.');
      if (!String(tn.contact || '').trim()) throw new Error('اكتب اسم ضابط الاتصال.');
      if (Db.find('Tenants', function (t) { return String(t.name).trim() === nm; })) throw new Error('المستأجر مسجل من قبل: اختره من القائمة.');
      var cu = Auth.createUser(String(tn.contact).trim(), 'tn', '', em, '');
      tid = Db.insert('Tenants', { name: nm, cr: String(tn.cr || '').trim(), vat: String(tn.vat || '').trim(), contact: String(tn.contact).trim(), phone: String(tn.phone || '').trim(), email: em, user_id: cu.user.user_id, active: true, created_at: new Date(), created_by: by.name }).tenant_id;
    } else if (!Db.get('Tenants', tid)) throw new Error('المستأجر غير موجود.');

    var rec = { tenant_id: tid, hotel_id: hid, units: JSON.stringify(units), start: start, end: end, value: value, deposit: deposit, sched: JSON.stringify(sched) };
    if (old) {
      var ch = [];
      if (dStr_(old.start) !== start || dStr_(old.end) !== end) ch.push('المدة ' + dStr_(old.start) + '–' + dStr_(old.end) + ' ← ' + start + '–' + end);
      if (Number(old.value) !== value) ch.push('القيمة ' + old.value + ' ← ' + value);
      if (old.units !== rec.units) ch.push('المحلات أو أنشطتها');
      if (old.sched !== rec.sched) ch.push('جدول الدفعات');
      if (ch.length && !String(d.reason || '').trim()) throw new Error('اكتب سبب التعديل.');
      rec.log = log_(old, by, 'edit', ch.join(' · ') + (d.reason ? ' — ' + d.reason : ''));
      Db.update('Leases', old.lease_id, rec);
      return { id: old.lease_id };
    }
    rec.status = ''; rec.legacy = legacy; rec.created_at = new Date(); rec.created_by = by.name;
    rec.docs = JSON.stringify(d.doc ? [{ v: 1, id: d.doc, at: Date.now(), by: by.name, note: '' }] : []);
    rec.log = JSON.stringify([{ at: Date.now(), by: by.name, role: by.role, act: 'create', note: legacy ? 'عقد قائم (بدأ ' + start + ')' : '' }]);
    var L = Db.insert('Leases', rec);
    (d.lics || []).forEach(function (x) { if (!x || !x.def || !x.number) return; var lr = licIn_(L, x); Db.insert('LsLicenses', { lease_id: L.lease_id, room_id: lr.room, def_id: lr.def, number: lr.number, expiry: lr.expiry, file: x.file || '', status: 'ok', by_name: by.name, by_role: by.role, at: new Date(), ok_by: by.name, ok_at: new Date() }); });
    return { id: L.lease_id };
  }

  // ───────── إجراءات المستأجر ─────────
  function tnAct(s, action, d) {
    d = d || {};
    var t = Db.find('Tenants', function (x) { return x.user_id === s.id; }); if (!t) throw new Error('لا يوجد عقد مرتبط بحسابك.');
    var u = Db.get('Users', s.id) || {}, by = { id: s.id, name: u.name || t.contact || t.name, role: 'tn' };
    if (action === 'guideAck') {
      var g = guides_().slice(-1)[0]; if (!g) throw new Error('لا دليل مرفوع.');
      var ak = J(t.guide_ack, {}); if (!ak[g.v]) { ak[g.v] = Date.now(); Db.update('Tenants', t.tenant_id, { guide_ack: JSON.stringify(ak) }); }
      return {};
    }
    var l = leaseOf_(d.lease); if (l.tenant_id !== t.tenant_id) throw new Error('هذا العقد ليس لك.');
    if (TX_[action]) return TX_[action](t, by, l, d);
    if (action === 'ack') {
      var m = Db.get('LsMsgs', d.msg); if (!m || m.lease_id !== l.lease_id || m.chan !== 'tn' || m.side !== 'us') throw new Error('الرسالة غير موجودة.');
      if (!m.seen_at) Db.update('LsMsgs', m.msg_id, { seen_at: new Date() });
      return {};
    }
    if (action === 'reply') {
      var text = String(d.text || '').trim(); if (!text && !(d.files || []).length) throw new Error('اكتب ردك أو أرفق ملفاً.');
      if (d.reply) { var q = Db.get('LsMsgs', d.reply); if (!q || q.lease_id !== l.lease_id || q.chan !== 'tn') throw new Error('الرسالة غير موجودة.'); if (!q.seen_at) Db.update('LsMsgs', q.msg_id, { seen_at: new Date() }); }
      var units = J(l.units, []), room = d.room || '';
      if (room && !units.some(function (x) { return x.r === room; })) throw new Error('المحل ليس في عقدك.');
      if (!room && !d.reply && units.length > 1) throw new Error('حدّد المحل الذي يخصه طلبك.');
      Db.insert('LsMsgs', { lease_id: l.lease_id, room_id: room, chan: 'tn', side: 'tn', by_id: by.id, by_name: by.name, by_role: 'tn', text: text, files: (d.files || []).join(','), reply_of: d.reply || '', at: new Date() });
      return {};
    }
    if (action === 'lic') {
      if (!d.file) throw new Error('أرفق صورة الرخصة أو ملفها.');
      var lr = licIn_(l, d);
      Db.all('LsLicenses', function (x) { return x.lease_id === l.lease_id && (x.room_id || '') === lr.room && x.def_id === lr.def && x.status === 'pending'; }).forEach(function (x) { Db.update('LsLicenses', x.lic_id, { status: 'old' }); });
      Db.insert('LsLicenses', { lease_id: l.lease_id, room_id: lr.room, def_id: lr.def, number: lr.number, expiry: lr.expiry, file: d.file, status: 'pending', by_name: by.name, by_role: 'tn', at: new Date() });
      Db.update('Leases', l.lease_id, { log: log_(l, by, 'licUp', defName_(lr.def) + ' · ' + lr.expiry) });
      return {};
    }
    throw new Error('إجراء غير معروف.');
  }

  // ───────── المرحلة الثالثة والرابعة: الدليل · الالتزامات · تصاريح العمل · المحاضر · المخالفات · الجولة ─────────
  function plog_(x, by, act, note) { var a = J(x.log, []); a.push({ at: Date.now(), by: by.name, role: by.role, act: act, note: note || '' }); return JSON.stringify(a.slice(-100)); }
  function roomIn_(l, room, must) {
    var u = J(l.units, []);
    if (room && !u.some(function (x) { return x.r === room; })) throw new Error('المحل ليس في هذا العقد.');
    if (!room && must && u.length > 1) throw new Error('حدّد المحل.');
    return room || (u.length === 1 ? u[0].r : '');
  }
  function addMonths_(d, n) { var p = d.split('-').map(Number), dt = new Date(Date.UTC(p[0], p[1] - 1 + n, p[2])); return dt.toISOString().slice(0, 10); }
  function permit_(id, l) { var p = Db.get('LsPermits', id); if (!p || (l && p.lease_id !== l.lease_id)) throw new Error('التصريح غير موجود.'); return p; }
  var TERMS_OK = 30;

  var X_ = {
    /** دليل المؤجر: إصدار جديد بملاحظة ما تغيّر (يُطلب إقرار المستأجرين به من جديد) */
    guide: function (s, by, d, need) {
      need(); if (!d.file) throw new Error('أرفق ملف الدليل.');
      var g = guides_(), v = g.length ? g[g.length - 1].v + 1 : 1;
      if (v > 1 && !String(d.note || '').trim()) throw new Error('اكتب ما الذي تغيّر في هذا الإصدار.');
      Db.insert('LsGuide', { v: v, file: d.file, note: String(d.note || '').trim(), by_name: by.name, at: new Date() });
      return { v: v };
    },
    /** التزامات الطرفين لعقد: القائمة كاملة (الخاص بالعقد فقط؛ العام في دليل المؤجر) */
    obls: function (s, by, d, need) {
      need(); var l = leaseOf_(d.lease); inScope_(s, l);
      var old = J(l.obl, []), out = (d.list || []).map(function (o, i) {
        var t = String(o.t || '').trim(); if (!t) throw new Error('اكتب نص الالتزام ' + (i + 1) + '.');
        var k = ['cont', 'due', 'once'].indexOf(o.k) !== -1 ? o.k : 'cont', due = k === 'cont' ? '' : vDate_(o.due, 'موعد الالتزام ' + (i + 1));
        var prev = old.filter(function (x) { return x.i === o.i; })[0] || {};
        return { i: o.i || ('o' + Date.now().toString(36) + i), p: o.p === 'us' ? 'us' : 'tn', c: String(o.c || '').trim(), t: t, k: k, due: due, every: k === 'due' ? Math.max(0, Math.min(60, Number(o.every) || 0)) : 0, done: prev.done && prev.due === due ? prev.done : '' };
      });
      Db.update('Leases', l.lease_id, { obl: JSON.stringify(out), log: log_(l, by, 'obl', out.length + ' التزاماً') });
      return {};
    },
    /** تم الالتزام: مرة واحدة يُغلق، والدوري ينتقل موعده بعدد أشهره */
    oblDone: function (s, by, d, need) {
      need(); var l = leaseOf_(d.lease); inScope_(s, l);
      var a = J(l.obl, []), o = a.filter(function (x) { return x.i === d.i; })[0]; if (!o) throw new Error('الالتزام غير موجود.');
      var note = o.t + (o.due ? ' · ' + o.due : '');
      if (o.k === 'due' && o.every) { o.due = addMonths_(o.due, o.every); o.done = ''; } else o.done = day_();
      Db.update('Leases', l.lease_id, { obl: JSON.stringify(a), log: log_(l, by, 'oblDone', note) });
      return {};
    },
    /** مراجعة تصريح العمل (المهندس): اعتماد بمعايير القبول والشروط · طلب تعديل · رفض */
    permitReview: function (s, by, d) {
      if (ENG.indexOf(s.role) === -1) throw new Error('مراجعة تصاريح العمل لمهندس الصيانة.');
      var p = permit_(d.id), l = leaseOf_(p.lease_id); inScope_(s, l);
      if (p.status !== 'req') throw new Error('التصريح ليس بانتظار المراجعة.');
      var note = String(d.note || '').trim(), rec = { eng_by: by.name, eng_at: new Date(), eng_note: note };
      if (d.res === 'ok') {
        var acts = J(p.acts, []); (d.crit || []).forEach(function (c, i) { if (acts[i]) acts[i].c = String(c || '').trim(); });
        if (acts.some(function (a) { return !a.c; })) throw new Error('اكتب معيار القبول لكل نشاط.');
        rec.acts = JSON.stringify(acts); rec.terms = JSON.stringify((d.terms || []).map(String)); rec.tfree = String(d.tfree || '').trim(); rec.status = 'ok';
      } else if (d.res === 'mod' || d.res === 'rej') { if (!note) throw new Error('اكتب ملاحظتك للمستأجر.'); rec.status = d.res; }
      else throw new Error('اختر القرار.');
      rec.log = plog_(p, by, d.res, note);
      Db.update('LsPermits', p.permit_id, rec);
      return { mail: { lease: l.lease_id, title: { ok: 'صدر تصريح العمل', mod: 'تصريح العمل يحتاج تعديلاً', rej: 'رُفض طلب تصريح العمل' }[d.res] + ': ' + p.title, lines: [note || 'افتح «التصاريح» في صفحتك للتفاصيل والشروط.'] } };
    },
    /** المعاينة بعد التسليم: مطابق يُغلق · ملاحظات تعيده للتنفيذ */
    permitInspect: function (s, by, d) {
      if (ENG.indexOf(s.role) === -1) throw new Error('المعاينة لمهندس الصيانة.');
      var p = permit_(d.id), l = leaseOf_(p.lease_id); inScope_(s, l);
      if (p.status !== 'hand') throw new Error('التصريح ليس بانتظار المعاينة.');
      var note = String(d.note || '').trim();
      if (!d.ok && !note) throw new Error('اكتب الملاحظات المطلوب تصحيحها.');
      Db.update('LsPermits', p.permit_id, d.ok ? { status: 'closed', close_at: new Date(), log: plog_(p, by, 'closed', note) } : { status: 'work', eng_note: note, log: plog_(p, by, 'notes', note) });
      return { mail: { lease: l.lease_id, title: (d.ok ? 'المعاينة مطابقة وأُغلق التصريح' : 'ملاحظات على الأعمال') + ': ' + p.title, lines: [note || ''] } };
    },
    /** محضر استلام أو تسليم أو حالة حالية */
    report: function (s, by, d, need) {
      need(); var l = leaseOf_(d.lease); inScope_(s, l);
      if (['in', 'out', 'now'].indexOf(d.kind) === -1) throw new Error('اختر نوع المحضر.');
      var items = (d.items || []).map(function (x) { return { d: x.d || '', n: String(x.n || '').trim(), s: ['ok', 'bad', 'na'].indexOf(x.s) !== -1 ? x.s : '', note: String(x.note || '').trim(), ph: x.ph || '' }; }).filter(function (x) { return x.n; });
      if (!items.length) throw new Error('أضف بنود المحضر.');
      if (items.some(function (x) { return !x.s; })) throw new Error('حدّد حالة كل بند.');
      if (items.some(function (x) { return x.s === 'bad' && !x.note; })) throw new Error('اكتب ملاحظة لكل بند فيه خلل.');
      var r = Db.insert('LsReports', { lease_id: l.lease_id, kind: d.kind, items: JSON.stringify(items), note: String(d.note || '').trim(), by_name: by.name, by_role: by.role, at: new Date() });
      Db.update('Leases', l.lease_id, { log: log_(l, by, 'report', { in: 'محضر استلام', out: 'محضر تسليم', now: 'محضر حالة' }[d.kind]) });
      return { id: r.rep_id, mail: { lease: l.lease_id, title: { in: 'محضر استلام المحل', out: 'محضر تسليم المحل', now: 'محضر حالة المحل' }[d.kind], lines: ['راجعه وأقرّ به من صفحتك.'] } };
    },
    /** إجراء تصحيحي (قرار صاحب المشروع 16 ديسمبر): الملاحظة والأثر والتصحيح المطلوب والمهلة، و«جوهري» يحتاج تحقق المُصدِر بعد تأكيد المستأجر.
     *  يصدره أخصائي العقود ومدير الفندق ومهندس الصيانة مباشرة؛ المكاتب الأمامية والمناوب من الجولة مسودةً يرسلها الأخصائي. */
    viol: function (s, by, d) {
      if (VIOL.indexOf(s.role) === -1) throw new Error('إصدار الإجراء التصحيحي لأخصائي العقود ومدير الفندق ومهندس الصيانة.');
      var l = leaseOf_(d.lease); inScope_(s, l);
      var f = caFields_(d), room = roomIn_(l, d.room || '', false);
      var v = Db.insert('LsViols', { lease_id: l.lease_id, room_id: room, type: String(d.type || '').trim(), level: '', clause: String(d.clause || '').trim(), note: f.note, impact: f.impact, fix: f.fix, due: f.due, major: f.major, photos: (d.photos || []).join(','),
        status: 'open', by_id: s.id, by_name: by.name, by_role: by.role, at: new Date(), sent_at: new Date(), elog: JSON.stringify([{ at: Date.now(), by: by.name, role: by.role, act: 'open', note: '' }]) });
      Db.update('Leases', l.lease_id, { log: log_(l, by, 'ca', (v.type || f.note).slice(0, 80)) });
      return { id: v.viol_id, mail: caMail_(l, v, 'open') };
    },
    /** مسودة الجولة: يرسلها أخصائي العقود إجراءً تصحيحياً (بالأثر والتصحيح والمهلة) أو «لا تُرسل» */
    violSend: function (s, by, d, need) {
      need(); var v = Db.get('LsViols', d.id); if (!v || v.status !== 'draft') throw new Error('المسودة غير موجودة.');
      var l = leaseOf_(v.lease_id); inScope_(s, l);
      if (d.drop) { Db.update('LsViols', v.viol_id, { status: 'void', close_note: String(d.note || 'لا تُرسل').trim() }); return {}; }
      var f = caFields_({ note: d.note || v.note, impact: d.impact, fix: d.fix, due: d.due, major: d.major });
      Db.update('LsViols', v.viol_id, { status: 'open', note: f.note, impact: f.impact, fix: f.fix, due: f.due, major: f.major, sent_at: new Date(), by_id: v.by_id || s.id, elog: elog_(v, by, 'open', 'أرسله ' + by.name) });
      return { mail: caMail_(l, Db.get('LsViols', v.viol_id), 'open') };
    },
    /** تحقق المُصدِر من الجوهري بعد تأكيد المستأجر: فعّال يُغلق، وغير فعّال يعيده للمستأجر */
    caVerify: function (s, by, d) {
      var v = ca_(s, d.id, 'issuer'), l = leaseOf_(v.lease_id); if (v.status !== 'verify') throw new Error('الإجراء ليس بانتظار التحقق.');
      if (d.ok) { Db.update('LsViols', v.viol_id, { status: 'closed', ver_by: by.name, ver_at: new Date(), close_note: String(d.note || 'فعّال').trim(), elog: elog_(v, by, 'ok', d.note) }); return {}; }
      var note = String(d.note || '').trim(); if (!note) throw new Error('اكتب ما الذي لم يُصحَّح.');
      Db.update('LsViols', v.viol_id, { status: 'open', fix_at: '', due: d.due ? vDate_(d.due, 'المهلة الجديدة') : v.due, elog: elog_(v, by, 'no', note) });
      return { mail: caMail_(l, Db.get('LsViols', v.viol_id), 'no', note) };
    },
    /** إعادة فتح ما أغلقه المستأجر بتأكيده (غير الجوهري) خلال 7 أيام إن لم يكن التصحيح فعلياً */
    caReopen: function (s, by, d) {
      var v = ca_(s, d.id, 'issuer'), l = leaseOf_(v.lease_id);
      if (v.status !== 'closed' || !v.fix_at || v.ver_at) throw new Error('يُعاد فتح ما أغلقه المستأجر بتأكيده فقط.');
      if (Date.now() - ms(v.fix_at) > 7 * DAY) throw new Error('مضت 7 أيام على تأكيد المستأجر.');
      var note = String(d.note || '').trim(); if (!note) throw new Error('اكتب سبب إعادة الفتح.');
      Db.update('LsViols', v.viol_id, { status: 'open', fix_at: '', due: d.due ? vDate_(d.due, 'المهلة الجديدة') : day_(Date.now() + 7 * DAY), elog: elog_(v, by, 'reopen', note) });
      return { mail: caMail_(l, Db.get('LsViols', v.viol_id), 'reopen', note) };
    },
    /** التصعيد: تنبيه ← إنذار أول ← إنذار ثانٍ؛ للمُصدِر مباشرة (ومنه المهندس)، ولأخصائي العقود ومدير الفندق، ويُسجَّل في سجل العقد فيطّلعون */
    caEsc: function (s, by, d) {
      var v = ca_(s, d.id, 'esc'), l = leaseOf_(v.lease_id); if (v.status !== 'open' && v.status !== 'verify') throw new Error('الإجراء ليس مفتوحاً.');
      var order = ['', 'warn', 'w1', 'w2'], lv = d.level; if (order.indexOf(lv) <= order.indexOf(v.level || '')) throw new Error('اختر درجة أعلى من الحالية.');
      var note = String(d.note || '').trim();
      Db.update('LsViols', v.viol_id, { level: lv, seen_at: '', status: 'open', due: d.due ? vDate_(d.due, 'المهلة الجديدة') : v.due, elog: elog_(v, by, 'esc', note, lv) });
      Db.update('Leases', l.lease_id, { log: log_(l, by, 'caEsc', LVL_[lv] + ': ' + (v.type || String(v.note || '').slice(0, 60))) });
      return { mail: caMail_(l, Db.get('LsViols', v.viol_id), 'esc', note) };
    },
    /** الجولة الدورية: نتائج بنود فئة المستخدم لكل محل مؤجر في الفندق؛ البند المخالف ← مسودة مخالفة لأخصائي العقود */
    round: function (s, by, d) {
      var cat = d.cat; if (!RCAT[cat] || RCAT[cat].indexOf(s.role) === -1) throw new Error('هذه الجولة ليست من فئتك.');
      var hid = d.hotel; if (scope(s).indexOf(hid) === -1) throw new Error('الفندق خارج نطاقك.');
      var items = {}; Db.all('LsDefs', function (x) { return x.kind === 'rnd' && x.cat === cat && String(x.active).toUpperCase() !== 'FALSE'; }).forEach(function (x) { items[x.def_id] = x; });
      var live = {}, today = day_(); Db.all('Leases', function (l) { return l.hotel_id === hid && active_(l) && dStr_(l.start) <= today && dStr_(l.end) >= today; }).forEach(function (l) { J(l.units, []).forEach(function (u) { live[u.r] = l; }); });
      var res = {}, n = 0, bad = [];
      Object.keys(d.res || {}).forEach(function (room) {
        if (!live[room]) return; res[room] = {};
        Object.keys(d.res[room] || {}).forEach(function (it) {
          var x = d.res[room][it] || {}; if (!items[it] || ['ok', 'bad', 'na'].indexOf(x.s) === -1) return;
          if (x.s === 'bad' && !String(x.n || '').trim() && !x.ph) throw new Error('اكتب ملاحظة أو أرفق صورة لكل بند مخالف.');
          res[room][it] = { s: x.s, n: String(x.n || '').trim(), ph: x.ph || '' }; n++;
          if (x.s === 'bad') bad.push({ room: room, it: it, x: res[room][it] });
        });
      });
      if (!n) throw new Error('لم تُسجَّل نتيجة أي بند.');
      var r = Db.insert('LsRounds', { hotel_id: hid, cat: cat, month: "'" + today.slice(0, 7), res: JSON.stringify(res), by_name: by.name, by_role: by.role, at: new Date() });
      if (bad.length) Db.insertMany('LsViols', bad.map(function (b) { var it = items[b.it]; return { lease_id: live[b.room].lease_id, room_id: b.room, type: String(it.ar), level: '', clause: String(it.clause || ''), note: b.x.n, photos: b.x.ph, status: 'draft', src: r.round_id, by_id: s.role === 'engineer' ? s.id : '', by_name: by.name, by_role: by.role, at: new Date() }; }));
      return { id: r.round_id, bad: bad.length };
    }
  };
  var LVL_ = { warn: 'تنبيه', w1: 'إنذار أول', w2: 'إنذار ثانٍ' };
  function caFields_(d) {
    var f = { note: String(d.note || '').trim(), impact: String(d.impact || '').trim(), fix: String(d.fix || '').trim(), major: !!d.major };
    if (!f.note) throw new Error('اكتب الملاحظة.'); if (!f.impact) throw new Error('اكتب الأثر.'); if (!f.fix) throw new Error('اكتب التصحيح المطلوب.');
    f.due = d.due ? vDate_(d.due, 'المهلة') : day_(Date.now() + 7 * DAY); if (f.due < day_()) throw new Error('المهلة اليوم أو بعده.');
    return f;
  }
  /** الإجراء ونطاقه: issuer = المُصدِر أو أخصائي العقود أو مشرف النظام؛ esc = ومعهم مدير الفندق */
  function ca_(s, id, who) {
    var v = Db.get('LsViols', id); if (!v || v.status === 'draft' || v.status === 'void') throw new Error('الإجراء غير موجود.');
    inScope_(s, leaseOf_(v.lease_id));
    var ok = v.by_id === s.id || ['admin', 'cs'].indexOf(s.role) !== -1 || (who === 'esc' && s.role === 'gm');
    if (!ok) throw new Error(who === 'esc' ? 'التصعيد لمُصدِر الإجراء وأخصائي العقود ومدير الفندق.' : 'هذا لمُصدِر الإجراء وأخصائي العقود.');
    return v;
  }
  function elog_(v, by, act, note, lv) { var a = J(v.elog, []); a.push({ at: Date.now(), by: by.name, role: by.role, act: act, lv: lv || '', note: String(note || '') }); return JSON.stringify(a.slice(-50)); }
  function caMail_(l, v, kind, note) {
    var room = v.room_id && Db.get('Rooms', v.room_id) ? Db.get('Rooms', v.room_id).number + ' · ' : '';
    var head = { open: 'إجراء تصحيحي مطلوب', no: 'التصحيح غير كافٍ', reopen: 'أُعيد فتح إجراء تصحيحي', esc: LVL_[v.level] || 'تصعيد', late: 'تجاوز مهلة إجراء تصحيحي' }[kind];
    var lines = [room + String(v.note || '')];
    if (v.impact) lines.push('الأثر: ' + v.impact); if (v.fix) lines.push('التصحيح المطلوب: ' + v.fix);
    if (note) lines.push(note); lines.push('المهلة: ' + dStr_(v.due)); if (v.clause) lines.push('الفقرة ' + String(v.clause).replace(/^'/, '') + ' من دليل المؤجر');
    lines.push('بعد التصحيح اضغط «تم التصحيح» من صفحتك وأرفق صورة.');
    return { lease: l.lease_id, title: head + ': ' + (v.type || String(v.note || '').slice(0, 50)), lines: lines };
  }

  var TX_ = {
    /** طلب تصريح عمل (أو إعادة تقديمه بعد «طلب تعديل») بنمط أمر عمل المشاريع */
    permit: function (t, by, l, d) {
      var room = roomIn_(l, d.room || '', true), title = String(d.title || '').trim(); if (!title) throw new Error('اكتب العمل المطلوب.');
      var start = vDate_(d.start, 'تاريخ البداية'), end = vDate_(d.end, 'تاريخ النهاية'); if (end < start) throw new Error('النهاية بعد البداية.');
      if (start < day_() && !d.id) throw new Error('البداية اليوم أو بعده.');
      var acts = (d.acts || []).map(function (a) { return { n: String(a.n || '').trim(), d: a.d ? vDate_(a.d, 'موعد النشاط') : '', c: '' }; }).filter(function (a) { return a.n; });
      if (!acts.length) throw new Error('أضف نشاطاً واحداً على الأقل.');
      if (acts.some(function (a) { return a.d && (a.d < start || a.d > end); })) throw new Error('موعد كل نشاط داخل مدة التصريح.');
      if (!String(d.exName || '').trim()) throw new Error('اكتب اسم المنفذ.');
      var rec = { lease_id: l.lease_id, room_id: room, title: title, start: start, end: end, ex_name: String(d.exName).trim(), ex_phone: String(d.exPhone || '').trim(), acts: JSON.stringify(acts),
        mats: JSON.stringify((d.mats || []).map(function (m) { return { m: String(m.m || '').trim(), q: String(m.q || '').trim() }; }).filter(function (m) { return m.m; })), note: String(d.note || '').trim(), status: 'req' };
      if (d.id) {
        var p = permit_(d.id, l); if (p.status !== 'mod') throw new Error('التصريح ليس بانتظار التعديل.');
        rec.files = csv(p.files).concat(d.files || []).slice(0, 8).join(','); rec.log = plog_(p, by, 'resub', '');
        Db.update('LsPermits', p.permit_id, rec); return { id: p.permit_id };
      }
      rec.files = (d.files || []).slice(0, 8).join(','); rec.created_at = new Date(); rec.log = JSON.stringify([{ at: Date.now(), by: by.name, role: 'tn', act: 'req', note: '' }]);
      return { id: Db.insert('LsPermits', rec).permit_id };
    },
    permitAccept: function (t, by, l, d) {
      var p = permit_(d.id, l); if (p.status !== 'ok') throw new Error('التصريح ليس بانتظار استلامك.');
      Db.update('LsPermits', p.permit_id, { status: 'work', acc_at: new Date(), log: plog_(p, by, 'accept', '') }); return {};
    },
    /** تقدم العمل: الأنشطة المنجزة بصورها */
    permitProg: function (t, by, l, d) {
      var p = permit_(d.id, l); if (p.status !== 'work') throw new Error('التصريح ليس قيد التنفيذ.');
      var acts = J(p.acts, []), a = acts[Number(d.i)]; if (!a) throw new Error('النشاط غير موجود.');
      if (!d.ph) throw new Error('أرفق صورة لما أُنجز.');
      a.done = day_(); a.at = Date.now(); a.ph = d.ph;
      Db.update('LsPermits', p.permit_id, { acts: JSON.stringify(acts), log: plog_(p, by, 'prog', a.n) }); return {};
    },
    permitHand: function (t, by, l, d) {
      var p = permit_(d.id, l); if (p.status !== 'work') throw new Error('التصريح ليس قيد التنفيذ.');
      if (J(p.acts, []).some(function (a) { return !a.done; })) throw new Error('علّم كل الأنشطة منجزة بصورها قبل التسليم.');
      Db.update('LsPermits', p.permit_id, { status: 'hand', hand_at: new Date(), log: plog_(p, by, 'hand', '') }); return {};
    },
    reportAck: function (t, by, l, d) {
      var r = Db.get('LsReports', d.id); if (!r || r.lease_id !== l.lease_id) throw new Error('المحضر غير موجود.');
      if (!r.ack_at) Db.update('LsReports', r.rep_id, { ack_at: new Date() }); return {};
    },
    /** «تم التصحيح» بصورة: يُغلق، والجوهري ينتظر تحقق المُصدِر */
    caFix: function (t, by, l, d) {
      var v = Db.get('LsViols', d.id); if (!v || v.lease_id !== l.lease_id || (v.status !== 'open' && v.status !== 'sent')) throw new Error('الإجراء غير مفتوح.');
      if (!d.ph) throw new Error('أرفق صورة بعد التصحيح.');
      var major = Orders.truthy(v.major);
      Db.update('LsViols', v.viol_id, { status: major ? 'verify' : 'closed', fix_note: String(d.note || '').trim(), fix_ph: d.ph, fix_at: new Date(), seen_at: v.seen_at || new Date(), close_note: major ? '' : 'أكّد المستأجر التصحيح', elog: elog_(v, by, 'fix', d.note) });
      return {};
    },
    violAck: function (t, by, l, d) {
      var v = Db.get('LsViols', d.id); if (!v || v.lease_id !== l.lease_id || v.status === 'draft') throw new Error('الإجراء غير موجود.');
      if (!v.seen_at) Db.update('LsViols', v.viol_id, { seen_at: new Date() }); return {};
    }
  };

  // ───────── البريد ─────────
  function hotelName_(l) { return (Db.get('Hotels', l.hotel_id) || {}).name || ''; }
  function shopNames_(l) { return J(l.units, []).map(function (u) { return String((Db.get('Rooms', u.r) || {}).number || ''); }).join('، '); }
  /** رسالة للمستأجر (بعد إرسال بيانات الدخول فقط) */
  function mailFor(job) {
    var l = Db.get('Leases', job.lease); if (!l) return null;
    var t = Db.get('Tenants', l.tenant_id); if (!t || !t.email || !live_(t)) return null;
    var head = t.name + ' · ' + hotelName_(l) + ' · ' + shopNames_(l), title = '', lines = [];
    if (job.kind === 'msg') { var m = Db.get('LsMsgs', job.msg); if (!m) return null; title = 'رسالة من ' + (m.by_name || 'إدارة الفندق'); lines = [String(m.text)]; if (m.due) lines.push('موعد الرد: ' + dStr_(m.due)); lines.push('سجّل اطلاعك وردّك من صفحتك في أعوان.'); }
    else if (job.kind === 'licOk' || job.kind === 'licNo') { var x = Db.get('LsLicenses', job.lic) || {}; title = job.kind === 'licOk' ? 'اعتُمدت الرخصة' : 'الرخصة تحتاج تصحيحاً'; lines = [defName_(x.def_id) + ' · رقم ' + x.number + ' · تنتهي ' + dStr_(x.expiry)]; if (job.note) lines.push(job.note); if (job.kind === 'licNo') lines.push('ارفعها من جديد من صفحتك: «رخصي».'); }
    else { title = job.title; lines = job.lines || []; }
    return { to: String(t.email).trim(), subject: 'أعوان · ' + title + ' · ' + hotelName_(l), html: Mail.note({ head: head, title: title, lines: lines, url: webUrl_(), cta: 'افتح صفحتك' }), text: head + '\n' + title + '\n' + lines.join('\n') + '\n' + webUrl_() };
  }
  /** يُرسل بعد فك القفل؛ الفشل لا يوقف الإجراء */
  function sendJobs(jobs) { (jobs || []).forEach(function (j) { try { var m = mailFor(j); if (m) Mail.send(m, '', '', null); } catch (e) { } }); }

  /** بيانات الدخول للمستأجر بعد مراجعة أخصائي العقود (كلمة مؤقتة جديدة صالحة 72 ساعة) */
  function credsMsg(s, tenantId) {
    if (!canEdit(s)) throw new Error('هذا الإجراء لأخصائي العقود.');
    var t = Db.get('Tenants', tenantId); if (!t) throw new Error('المستأجر غير موجود.');
    var u = tenantUser_(t); if (!u) throw new Error('لا حساب دخول لهذا المستأجر.');
    if (!t.email) throw new Error('لا بريد مسجل لضابط الاتصال.');
    var ls = Db.all('Leases', function (l) { return l.tenant_id === tenantId && active_(l); });
    if (!ls.length) throw new Error('لا عقد ساري لهذا المستأجر.');
    var pw = Auth.resetUser(u.user_id);
    Db.update('Users', u.user_id, { sent_at: new Date(), active: true });
    return Mail.creds('staff', { to: String(t.email).trim(), name: t.contact || t.name, role: 'tn', login: String(u.username).trim(), password: pw, url: webUrl_(), hotels: ls.map(hotelName_).filter(function (x, i, a) { return x && a.indexOf(x) === i; }) });
  }

  /** التنبيهات اليومية (الأرشفة الليلية): رخصة قبل انتهائها بـ30 يوماً وعند انتهائها، الدفعة قبل استحقاقها بـ7 أيام وعند تأخرها، والعقد قبل نهايته بـ30 يوماً */
  function daily() {
    var today = day_(), t0 = dayMs_(today), jobs = [];
    var dd = function (d) { return Math.round((dayMs_(d) - t0) / DAY); };
    Db.all('Leases', function (l) { return active_(l); }).forEach(function (l) {
      var t = Db.get('Tenants', l.tenant_id); if (!t || !live_(t)) return;
      var flags = J(l.mail, {}), changed = false, sc = J(l.sched, []);
      if (dStr_(l.end) < today) { Db.update('Leases', l.lease_id, { status: 'ended', end_note: 'انتهت المدة' }); return; }
      var de = dd(dStr_(l.end));
      if (de <= WARN_END && !flags.end) { flags.end = today; changed = true; jobs.push({ lease: l.lease_id, title: 'العقد ينتهي بعد ' + de + ' يوماً', lines: ['ينتهي العقد في ' + dStr_(l.end) + '.', 'للتجديد أو الاستفسار تواصل مع إدارة الفندق من صفحتك.'] }); }
      sc.forEach(function (p) {
        if (p.paid) return; var k = 'p' + p.n, n = dd(p.due);
        if (n < 0 && flags[k] !== 'o') { flags[k] = 'o'; changed = true; jobs.push({ lease: l.lease_id, title: 'الدفعة ' + p.n + ' متأخرة', lines: ['استحقت الدفعة ' + p.n + ' في ' + p.due + ' ولم يُسجَّل سدادها.'] }); }
        else if (n >= 0 && n <= WARN_PAY && !flags[k]) { flags[k] = 'w'; changed = true; jobs.push({ lease: l.lease_id, title: 'الدفعة ' + p.n + ' تستحق قريباً', lines: ['تستحق الدفعة ' + p.n + ' في ' + p.due + '.'] }); }
      });
      J(l.obl, []).forEach(function (o) {
        if (o.p !== 'tn' || o.k === 'cont' || o.done || !o.due) return; var k = 'o' + o.i + o.due, n = dd(o.due);
        if (n <= WARN_LIC && !flags[k]) { flags[k] = 1; changed = true; jobs.push({ lease: l.lease_id, title: (n < 0 ? 'فات موعد التزام' : 'التزام يحين موعده بعد ' + n + ' يوماً') + ': ' + o.t, lines: [(o.c ? 'البند ' + o.c + ' من العقد · ' : '') + 'الموعد ' + o.due] }); }
      });
      Db.all('LsViols', function (v) { return v.lease_id === l.lease_id && (v.status === 'open' || v.status === 'sent') && dStr_(v.due) && dStr_(v.due) < today; }).forEach(function (v) {
        var k = 'ca' + v.viol_id + dStr_(v.due); if (flags[k]) return; flags[k] = 1; changed = true; jobs.push(caMail_(l, v, 'late'));
      });
      if (changed) Db.update('Leases', l.lease_id, { mail: JSON.stringify(flags) });
      Db.all('LsLicenses', function (x) { return x.lease_id === l.lease_id && x.status === 'ok'; }).forEach(function (x) {
        var e = dStr_(x.expiry); if (!e) return; var n = dd(e), nm = defName_(x.def_id) + ((x.room_id && Db.get('Rooms', x.room_id)) ? ' · ' + Db.get('Rooms', x.room_id).number : '');
        if (n < 0 && !x.exp_mailed) { Db.update('LsLicenses', x.lic_id, { exp_mailed: new Date() }); jobs.push({ lease: l.lease_id, title: 'انتهت رخصة: ' + nm, lines: ['انتهت في ' + e + '.', 'ارفع الرخصة المجددة من صفحتك: «رخصي».'] }); }
        else if (n >= 0 && n <= WARN_LIC && !x.warned) { Db.update('LsLicenses', x.lic_id, { warned: new Date() }); jobs.push({ lease: l.lease_id, title: 'رخصة تنتهي بعد ' + n + ' يوماً: ' + nm, lines: ['تنتهي في ' + e + '.', 'ارفع الرخصة المجددة من صفحتك: «رخصي».'] }); }
      });
    });
    return jobs;
  }

  return { SHOP: SHOP, boot: boot, tnBoot: tnBoot, act: act, tnAct: tnAct, required: required, credsMsg: credsMsg, sendJobs: sendJobs, daily: daily, canEdit: canEdit, canView: canView };
})();

// ───────── واجهة الخادم ─────────
/** الملفات (النسخة الموقعة، الرخص، مرفقات الرسائل) تُحفظ في Drive قبل القفل */
function lsFiles_(d, prefix) {
  d = d || {};
  ['file', 'doc'].forEach(function (k) { if (d[k] && /^data:/.test(d[k])) d[k] = saveFiles_([d[k]], prefix, 1)[0]; });
  if (d.files && d.files.length) d.files = saveFiles_(d.files.filter(function (x) { return /^data:/.test(x); }), prefix, 3);
  (d.lics || []).forEach(function (x) { if (x && x.file && /^data:/.test(x.file)) x.file = saveFiles_([x.file], prefix + '-LIC', 1)[0]; });
  var one = function (v, p) { return v && /^data:/.test(v) ? (saveFiles_([v], p, 1)[0] || '') : v; };
  d.ph = one(d.ph, prefix + '-PH');
  if (d.photos && d.photos.length) d.photos = d.photos.map(function (v) { return one(v, prefix + '-PH'); }).filter(Boolean);
  (d.items || []).forEach(function (x) { if (x) x.ph = one(x.ph, prefix + '-REP'); });
  Object.keys(d.res || {}).forEach(function (r) { Object.keys(d.res[r] || {}).forEach(function (k) { var x = d.res[r][k]; if (x) x.ph = one(x.ph, prefix + '-RND'); }); });
  return d;
}
function apiLsBoot(token) { var s = Auth.need(token, ['admin', 'cs', 'gm', 'om', 'duty', 'management', 'engineer', 'fo']); ensureSchemaVersion_(); return Lease.boot(s); }
function apiLsAct(token, action, d) {
  var s = Auth.need(token, ['admin', 'cs', 'gm', 'om', 'duty', 'management', 'engineer', 'fo']);
  d = lsFiles_(d, 'LEASE');
  var out = act_(function () { return Lease.act(s, action, d); }, function () { return Lease.boot(s); });
  if (out.mail) { Lease.sendJobs([out.mail]); delete out.mail; }
  return out;
}
/** إرسال بيانات الدخول للمستأجر بعد المراجعة: البريد بعد فك القفل، وكلمة المرور لا تظهر إلا إن تعذّر الإرسال */
function apiLsCreds(token, tenantId) {
  var s = Auth.need(token, ['admin', 'cs']);
  var msg = Db.withLock(function () { return Lease.credsMsg(s, tenantId); });
  var out = {};
  try { Mail.send(msg, '', '', null); out.mailTo = msg.to; }
  catch (e) { out.mailErr = String(e && e.message || e); out.password = (msg.text.match(/كلمة مؤقتة: (\S+)/) || [])[1] || ''; }
  out.boot = Lease.boot(s);
  return out;
}
function apiTnAct(token, action, d) {
  var s = Auth.need(token, ['tn']);
  d = lsFiles_(d, 'TENANT');
  return act_(function () { return Lease.tnAct(s, action, d); }, function () { return Lease.tnBoot(s); });
}
