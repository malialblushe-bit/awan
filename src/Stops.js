/**
 * Stops.js — أعوان: حالة المعدة (قرار صاحب المشروع 5 ديسمبر 2026).
 *  المصعد ووحدة السلامة: يعمل · متوقف لعطل (من الطلب كما كان) · تحت الصيانة الدورية · موقوف تشغيلياً.
 *  الإيقاف والإعادة للمهندس ومشرف النظام بسبب وملاحظة، والصيانة الدورية يبدؤها المتعهد أيضاً وتنتهي بتقريرها.
 *  «إعادة للعمل» تغلق عدّاد توقف الطلب المفتوح على المعدة بوقت المهندس (الطلب يبقى مفتوحاً لتقرير المتعهد).
 *  لا يُقبل بلاغ على معدة موقوفة تشغيلياً أو تحت الصيانة الدورية. كل سطر في UnitStops سجل لا يُحذف.
 */
var Stops = (function () {
  var ST = { op: 'موقوف تشغيلياً', pm: 'تحت الصيانة الدورية' };
  var OPEN_ = ['assigned', 'in_progress', 'quote', 'lead', 'decision', 'pay', 'parts', 'matching'];
  function ms(v) { return Orders.ms(v); }
  function split_(v) { return String(v || '').split('، ').map(function (x) { return x.trim(); }).filter(String); }
  function view_(r) {
    return { id: r.stop_id, k: r.kind, u: r.unit, st: r.st, reason: r.reason || '', note: r.note || '', until: r.until_exp || '', from: ms(r.from_at), by: r.by || '', to: ms(r.to_at) || null, toBy: r.to_by || '', toNote: r.to_note || '' };
  }

  /** الموقوف الآن في فندق (أو كل الفنادق المعطاة) */
  function open(hotelIds) {
    var hs = Array.isArray(hotelIds) ? hotelIds : [hotelIds];
    return Db.all('UnitStops', function (r) { return hs.indexOf(r.hotel_id) !== -1 && !r.to_at; }).map(function (r) { var v = view_(r); v.hotel = r.hotel_id; return v; });
  }
  /** السجل لفترة (للخط الزمني وتقرير إغلاق الشهر) */
  function between(hotelId, kind, t0, t1) {
    return Db.all('UnitStops', function (r) { if (r.hotel_id !== hotelId || r.kind !== kind) return false; var a = ms(r.from_at), b = ms(r.to_at) || Date.now(); return a <= t1 && b >= t0; }).map(view_);
  }
  function current_(hotelId, kind, unit) {
    return Db.find('UnitStops', function (r) { return r.hotel_id === hotelId && r.kind === kind && r.unit === unit && !r.to_at; });
  }

  /** البلاغ على معدة موقوفة لا يُقبل */
  function guard(hotelId, type, equip) {
    if (type !== 'el' && type !== 'sf') return;
    split_(equip).forEach(function (u) {
      var r = current_(hotelId, type, u); if (!r) return;
      var since = Utilities.formatDate(new Date(ms(r.from_at)), 'Asia/Riyadh', 'dd/MM HH:mm');
      throw new Error(u + ' ' + ST[r.st] + ' منذ ' + since + (r.reason ? ' (' + r.reason + ')' : '') + '، ولا يُقبل بلاغ عليه الآن. يعود بعد ' + (r.st === 'pm' ? 'إتمام الصيانة الدورية' : 'إعادته للعمل') + '.');
    });
  }

  function units_(hotelId, kind) {
    if (kind === 'el') return Db.all('Elevators', function (e) { return e.hotel_id === hotelId && String(e.active).toUpperCase() !== 'FALSE'; }).map(function (e) { return String(e.name); });
    return Db.all('SafetyUnits', function (u) { return u.hotel_id === hotelId && String(u.active).toUpperCase() !== 'FALSE'; }).map(function (u) { return String(u.name); });
  }

  /** إيقاف: op (المهندس ومشرف النظام) أو pm (والمتعهد) */
  function stop(hotelId, kind, units, st, reason, note, until, by) {
    if (kind !== 'el' && kind !== 'sf') throw new Error('نوع غير معروف.');
    if (!ST[st]) throw new Error('اختر نوع الإيقاف.');
    units = (Array.isArray(units) ? units : split_(units)).map(String).filter(String);
    if (!units.length) throw new Error(kind === 'el' ? 'اختر المصعد.' : 'اختر الوحدة.');
    var all = units_(hotelId, kind);
    units.forEach(function (u) { if (all.indexOf(u) === -1) throw new Error((kind === 'el' ? 'المصعد' : 'الوحدة') + ' غير موجود: ' + u); });
    if (st === 'op' && !String(reason || '').trim()) throw new Error('اختر سبب الإيقاف.');
    var t = new Date(), rows = [];
    units.forEach(function (u) {
      if (current_(hotelId, kind, u)) return; // موقوف أصلاً
      rows.push({ hotel_id: hotelId, kind: kind, unit: u, st: st, reason: String(reason || '').slice(0, 80), note: String(note || '').slice(0, 300), until_exp: String(until || '').slice(0, 10), from_at: t, by: by });
    });
    if (!rows.length) throw new Error('موقوف من قبل.');
    Db.insertMany('UnitStops', rows);
    return rows.length;
  }

  /** إعادة للعمل: تُغلق السطر المفتوح، وعدّاد توقف الطلب المفتوح على المعدة (بلا تغيير حالة الطلب) */
  function run(hotelId, kind, unit, note, by, auto) {
    if (!auto && !String(note || '').trim()) throw new Error('اكتب ملاحظة الإعادة للعمل.');
    var t = new Date(), n = 0, r = current_(hotelId, kind, unit);
    if (r) { Db.update('UnitStops', r.stop_id, { to_at: t, to_by: by, to_note: String(note || '').slice(0, 300) }); n++; }
    if (!auto) {
      Db.all('WorkOrders', function (o) {
        return o.hotel_id === hotelId && o.type === kind && OPEN_.indexOf(o.status) !== -1 && o.down_from && !o.down_to && split_(o.equip).indexOf(unit) !== -1;
      }).forEach(function (o) {
        Db.update('WorkOrders', o.wo_id, { down_to: t });
        Orders.logAct(o.wo_id, by, 'run', o.status, o.status, unit + ' · أعاده للعمل' + (note ? ': ' + note : ''));
        n++;
      });
      if (!n) throw new Error(unit + ' يعمل أصلاً.');
    }
    return n;
  }

  /** بعد تقرير الصيانة الدورية: تنتهي حالة «تحت الصيانة الدورية» لكل وحدة شملها التقرير */
  function pmDone(hotelId, kind, units, by) {
    (units || []).forEach(function (u) { var r = current_(hotelId, kind, u); if (r && r.st === 'pm') Db.update('UnitStops', r.stop_id, { to_at: new Date(), to_by: by, to_note: 'أُتمت الصيانة الدورية' }); });
  }

  /** ساعات التوقف المخطط والتشغيلي لكل وحدة داخل فترة */
  function hours(hotelId, kind, t0, t1) {
    var out = {};
    between(hotelId, kind, t0, t1).forEach(function (x) {
      var a = Math.max(x.from, t0), b = Math.min(x.to || Date.now(), t1); if (b <= a) return;
      var o = out[x.u] = out[x.u] || { pm: 0, op: 0 }; o[x.st] += (b - a) / 36e5;
    });
    return out;
  }

  return { ST: ST, open: open, between: between, guard: guard, stop: stop, run: run, pmDone: pmDone, hours: hours };
})();
