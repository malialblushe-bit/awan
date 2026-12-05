/**
 * Plans.js — أعوان: جدول الزيارات الدورية (قرار صاحب المشروع 5 ديسمبر 2026).
 *  قائد فريق المتعهد (أو رقم الشركة) يرفع موعد زيارته للمصاعد أو أنظمة السلامة، ومهندس الصيانة ومشرف النظام يضيفان ويعدّلان ويلغيان.
 *  يظهر «الصيانة الدورية القادمة» في اللوحة وحالة المبنى، ويُقارن بالتنفيذ في تقرير إغلاق الشهر للمصاعد.
 */
var Plans = (function () {
  var TZ = 'Asia/Riyadh', DAY = 864e5;
  function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
  function view_(p) {
    var d = p.day instanceof Date ? Utilities.formatDate(p.day, TZ, 'yyyy-MM-dd') : String(p.day || '').slice(0, 10);
    return { id: p.plan_id, type: p.type, con: p.con_id, day: d, time: String(p.time || ''), units: String(p.units || '').split('، ').filter(String), note: p.note || '', by: p.by || '', at: Orders.ms(p.at) };
  }
  /** القائمة في فندق: من 40 يوماً مضت فصاعداً (غير الملغاة) */
  function list(hotelId, type) {
    var from = Utilities.formatDate(new Date(Date.now() - 40 * DAY), TZ, 'yyyy-MM-dd');
    return Db.all('PmPlans', function (p) { return p.hotel_id === hotelId && p.status !== 'cancelled' && (!type || p.type === type); }).map(view_)
      .filter(function (p) { return p.day >= from; }).sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });
  }
  function inMonth(hotelId, type, month) {
    return Db.all('PmPlans', function (p) { return p.hotel_id === hotelId && p.type === type && p.status !== 'cancelled'; }).map(view_).filter(function (p) { return p.day.slice(0, 7) === month; })
      .sort(function (a, b) { return a.day < b.day ? -1 : 1; });
  }
  /** إضافة أو تعديل (id) أو إلغاء (cancel) */
  function save(hotelId, type, d, by, conId) {
    if (type !== 'el' && type !== 'sf') throw new Error('الجدول للمصاعد والسلامة.');
    var ctr = Orders.activeContract(hotelId, type, conId || undefined);
    if (!ctr) throw new Error('لا يوجد عقد ساري لهذا الفندق.');
    if (d.id) {
      var p = Db.get('PmPlans', d.id);
      if (!p || p.hotel_id !== hotelId || p.type !== type) throw new Error('الموعد غير موجود.');
      if (conId && p.con_id !== conId) throw new Error('هذا الموعد ليس لك.');
      if (d.cancel) { Db.update('PmPlans', d.id, { status: 'cancelled', note: (p.note ? p.note + ' · ' : '') + 'أُلغي: ' + by }); return d.id; }
    }
    var day = String(d.day || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('حدّد تاريخ الزيارة.');
    if (day < today_()) throw new Error('موعد الزيارة اليوم أو بعده.');
    var units = (d.units || []).map(String).filter(String);
    var rec = { day: day, time: String(d.time || '').slice(0, 20), units: units.join('، '), note: String(d.note || '').slice(0, 200), by: by, at: new Date() };
    if (d.id) { Db.update('PmPlans', d.id, rec); return d.id; }
    rec.hotel_id = hotelId; rec.type = type; rec.con_id = ctr.con_id; rec.status = '';
    Db.insert('PmPlans', rec);
    return rec.plan_id;
  }
  return { list: list, inMonth: inMonth, save: save };
})();
