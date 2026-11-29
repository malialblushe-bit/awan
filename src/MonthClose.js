/**
 * MonthClose.js — أعوان: تقارير إغلاق الشهر (قرار صاحب المشروع 29 نوفمبر 2026).
 *  تصدر آلياً بعد منتصف ليل آخر يوم في الشهر (الأرشفة الليلية) لكل متعهد تكييف ومكافحة ومياه ولكل فندق في عقده،
 *  وتُحفظ لقطة في جدول MonthCloses وتُستدعى من «سجل الإنجاز ← الكشوف». وإن غاب التقرير عن شهر منتهٍ يصدر عند أول استدعاء.
 *  - المكافحة: تقرير الإتمام بحالة نهائية (منجز · جزئي · غير منجز) والنسبة النهائية، وملخص المصائد. ثابتة لا تتغير.
 *  - التكييف: كشف الخدمات المنفذة للشهر (بتاريخ الإغلاق) والطلبات التي بقيت مفتوحة في نهايته. ثابت.
 *  - المياه: كشف الرحلات المعتمدة؛ ومطابقة رحلة من الشهر بعد إغلاقه تُضيفها إليه (يُعاد إصداره بعلامة).
 */
var MonthClose = (function () {
  var TZ = 'Asia/Riyadh', CHUNK = 40000, TYPES = ['ac', 'pc', 'wt'];
  function ms(d) { return Orders.ms(d); }
  function curMonth_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM'); }
  function bounds_(month) {
    var y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: month + '-01', to: month + '-' + (last < 10 ? '0' : '') + last,
      a: new Date(month + '-01T00:00:00+03:00').getTime(), b: new Date(month + '-' + (last < 10 ? '0' : '') + last + 'T23:59:59+03:00').getTime() };
  }
  function prevMonth_(month) { var y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 2; var d = new Date(Date.UTC(y, m, 1)); return d.toISOString().slice(0, 7); }
  function mon_(v) { if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM'); return String(v || '').replace(/^'/, '').slice(0, 7); }
  function rows_(type, con, hid, month) {
    return Db.all('MonthCloses', function (r) { return r.type === type && r.con_id === con && r.hotel_id === hid && mon_(r.month) === month; })
      .sort(function (x, y) { return Number(x.part) - Number(y.part); });
  }

  function read(type, con, hid, month) {
    var rs = rows_(type, con, hid, month); if (!rs.length) return null;
    var data; try { data = JSON.parse(rs.map(function (r) { return String(r.data || ''); }).join('')); } catch (e) { return null; }
    return { type: type, con_id: con, hotel_id: hid, month: month, issued: ms(rs[0].issued_at), updated: ms(rs[0].updated_at) || null, added: Number(rs[0].added) || 0, data: data };
  }

  function save_(type, con, hid, month, data, keep) {
    var prev = rows_(type, con, hid, month);
    prev.forEach(function (r) { Db.remove('MonthCloses', r.close_id); });
    var s = JSON.stringify(data), parts = [];
    for (var i = 0; i < s.length; i += CHUNK) parts.push(s.slice(i, i + CHUNK));
    if (!parts.length) parts.push('{}');
    var now = new Date();
    Db.insertMany('MonthCloses', parts.map(function (p, i) {
      return { type: type, con_id: con, hotel_id: hid, month: "'" + month, part: i, data: p, issued_at: keep ? keep.issued : now, updated_at: keep ? now : '', added: keep ? keep.added : 0 };
    }));
  }

  /** يبني لقطة الشهر لمتعهد في فندق */
  function build_(type, con, hid, month) {
    var B = bounds_(month);
    if (type === 'pc') {
      var c = Ops.completion([hid], con, hid, month), rD = c.sum.rooms[0], rT = c.sum.rooms[1], fD = c.sum.fac[0], fT = c.sum.fac[1], notDone = 0, part = 0;
      c.floors.forEach(function (f) {
        var zs = f.rooms.slice(); Object.keys(f.fac).forEach(function (t) { zs = zs.concat(f.fac[t]); });
        zs.forEach(function (z) { if (!z.done) notDone++; else if (z.done < z.req) part++; });
      });
      var t = null; try { t = Ops.trapReport([hid], con, hid, month).sum; } catch (e) { }
      c.final = { pct: rT + fT ? Math.round(100 * (rD + fD) / (rT + fT)) : null, done: rD + fD, total: rT + fT, notDone: notDone, part: part, traps: t };
      return c;
    }
    if (type === 'ac') {
      var st = statementCore_([hid], con, B.from, B.to);
      var R = Orders.refs();
      st.openAtEnd = Db.all('WorkOrders', function (o) {
        return o.hotel_id === hid && o.con_id === con && o.type === 'ac' && ms(o.created_at) <= B.b && !(ms(o.closed_at) && ms(o.closed_at) <= B.b) && o.decision !== 'stop';
      }).map(function (o) { var v = Orders.view(R, o, false); return { id: v.id, title: v.title, loc: v.loc, created: v.created, status: o.status }; });
      return st;
    }
    if (type === 'wt') {
      var w = Water.statement([hid], con, hid, B.from, B.to);
      w.pendingAtClose = Db.all('WaterLoads', function (v) { return v.hotel_id === hid && v.con_id === con && v.status === 'pending' && ms(v.at) >= B.a && ms(v.at) <= B.b; }).length;
      return w;
    }
    throw new Error('نوع غير مدعوم.');
  }

  /** العقود التي عملت في الشهر: [{type, con, hid}] */
  function targets_(month, onlyCon) {
    var B = bounds_(month), out = [], seen = {};
    Db.all('Contracts', function (c) { return TYPES.indexOf(c.type) !== -1 && (!onlyCon || c.con_id === onlyCon) && ms(c.start) <= B.b && ms(c.end) + 864e5 >= B.a; }).forEach(function (c) {
      Orders.csv(c.hotel_ids).forEach(function (h) { var k = c.type + '|' + c.con_id + '|' + h; if (!seen[k]) { seen[k] = 1; out.push({ type: c.type, con: c.con_id, hid: h }); } });
    });
    return out;
  }

  /** الإصدار الآلي لشهر منتهٍ (من الأرشفة الليلية): ما لم يصدر بعد */
  function issueAll(month) {
    month = month || prevMonth_(curMonth_());
    if (month >= curMonth_()) return 0;
    var n = 0;
    targets_(month).forEach(function (t) {
      if (read(t.type, t.con, t.hid, month)) return;
      try { save_(t.type, t.con, t.hid, month, build_(t.type, t.con, t.hid, month)); n++; } catch (e) { }
    });
    return n;
  }

  /** استدعاء تقرير شهر منتهٍ (ويصدر إن غاب) */
  function get(type, con, hid, month) {
    if (!/^\d{4}-\d{2}$/.test(String(month))) throw new Error('اختر الشهر.');
    if (month >= curMonth_()) throw new Error('يصدر تقرير إغلاق الشهر بعد نهاية الشهر.');
    var r = read(type, con, hid, month);
    if (!r) {
      if (!targets_(month, con).some(function (t) { return t.type === type && t.hid === hid; })) throw new Error('لا عقد لهذا المتعهد في هذا الفندق خلال الشهر.');
      Db.withLock(function () { if (!read(type, con, hid, month)) save_(type, con, hid, month, build_(type, con, hid, month)); });
      r = read(type, con, hid, month);
    }
    return r;
  }

  /** المياه: مطابقة رحلة من شهر مُغلق تُضيفها إلى تقريره (يُعاد بناؤه مع الإبقاء على تاريخ الإصدار) */
  function wtTouched(load) {
    if (!load) return;
    var month = Utilities.formatDate(new Date(load.at), TZ, 'yyyy-MM'), r = read('wt', load.con_id, load.hotel_id, month);
    if (!r) return;
    save_('wt', load.con_id, load.hotel_id, month, build_('wt', load.con_id, load.hotel_id, month), { issued: new Date(r.issued), added: (r.added || 0) + 1 });
  }

  /** الأشهر المتاحة (المصدرة) لمتعهد */
  function months(con) {
    var m = {};
    Db.all('MonthCloses', function (r) { return r.con_id === con && Number(r.part) === 0; }).forEach(function (r) { m[mon_(r.month)] = 1; });
    return Object.keys(m).sort().reverse();
  }

  return { get: get, read: read, issueAll: issueAll, wtTouched: wtTouched, months: months, prevMonth: prevMonth_ };
})();
