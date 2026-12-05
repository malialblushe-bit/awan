/**
 * MonthClose.js — أعوان: تقارير إغلاق الشهر (قرار صاحب المشروع 29 نوفمبر 2026).
 *  للمكافحة فقط (قرار صاحب المشروع: لضبط الانتقال للشهر الجديد). تصدر آلياً بعد منتصف ليل آخر يوم في الشهر (الأرشفة الليلية) لكل متعهد مكافحة ولكل فندق في عقده،
 *  وتُحفظ لقطة في جدول MonthCloses وتُستدعى من «سجل الإنجاز ← الكشوف». وإن غاب التقرير عن شهر منتهٍ يصدر عند أول استدعاء.
 *  - المكافحة: تقرير الإتمام بحالة نهائية (منجز · جزئي · غير منجز) والنسبة النهائية، وملخص المصائد. ثابتة لا تتغير.
 *  - المصاعد (قرار صاحب المشروع 3 ديسمبر): يُغلق آلياً بعد 7 أيام من نهاية الشهر (فالصيانة المتأخرة تُنسب بتاريخ تنفيذها)،
 *    وقبلها يُعرض حياً. للمهندس الفتح والإغلاق وملاحظته في أي وقت، بملاحظة إلزامية تُسجَّل (meta.log)، وإعادة الإصدار تحفظ النسخ السابقة (meta.vers).
 */
var MonthClose = (function () {
  var TZ = 'Asia/Riyadh', CHUNK = 40000, TYPES = ['pc', 'el'], DAY = 864e5, EL_GRACE = 7;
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

  function reps_(v) { if (typeof v === 'string') { try { v = JSON.parse(v || '[]'); } catch (e) { v = []; } } return Array.isArray(v) ? v : (v ? [v] : []); }

  /** المصاعد: تغطية الصيانة الدورية وجاهزية كل مصعد والبنود المتكررة والأعطال والقطع والتقارير الموقّعة */
  function elBuild_(con, hid, month) {
    var B = bounds_(month), now = Date.now(), inR = function (t) { return t && t >= B.a && t <= B.b; };
    var names = Db.all('Elevators', function (e) { return e.hotel_id === hid; }).map(function (e) { return String(e.name); });
    var pick = function (o) { return o.hotel_id === hid && o.type === 'el' && o.con_id === con && o.decision !== 'stop'; };
    var list = Db.all('WorkOrders', pick).concat(B.a < now - 60 * DAY ? Db.all('WorkOrdersArchive', pick) : []);
    var E = {}; names.forEach(function (n) { E[n] = { name: n, visits: [] }; });
    var pmIds = {}, ppm = [], preq = [], files = [], faults = 0, trapped = 0, downMs = 0, F = [];
    list.forEach(function (o) {
      var reps = reps_(o.report);
      if (o.kind === 'periodic') {
        var at0 = 0;
        reps.forEach(function (r) {
          var at = ms(r && r.at); if (!r || r.outcome !== 'pm' || !inR(at)) return; at0 = at;
          (r.units || []).forEach(function (u) {
            var g = String((r.grid || {})[u] || ''), ok = 0, na = 0, bad = [];
            g.split('').forEach(function (c, i) { if (c === 'o') bad.push(i); else if (c === 'n') na++; else ok++; });
            if (!E[u]) E[u] = { name: u, visits: [] };
            E[u].visits.push({ at: at, id: o.wo_id, tot: g.length, ok: ok, na: na, bad: bad, wk: (r.working || {})[u] || '', st: o.status });
            ((r.pparts || {})[u] || []).forEach(function (x) { ppm.push({ at: at, el: u, p: x.p, n: Number(x.n) || 1, id: o.wo_id }); });
          });
        });
        if (at0) { pmIds[o.wo_id] = 1; files.push({ id: o.wo_id, at: at0, att: Orders.csv(o.att), st: o.status }); }
        return;
      }
      var c = ms(o.created_at), units = String(o.equip || '').split('، ').filter(String);
      if (inR(c) && o.kind !== 'report') { faults++; if (Orders.truthy(o.trapped)) trapped++; }
      var df = ms(o.down_from), dt = ms(o.down_to) || (df ? Math.min(now, B.b) : 0);
      if (df) { var a = Math.max(df, B.a), b = Math.min(dt, B.b); if (b > a) downMs += b - a; }
      if (o.decision === 'con' || o.decision === 'own') {
        var fx = reps.filter(function (r) { return r && r.outcome === 'fix'; }).pop(), fat = fx ? ms(fx.at) : ms(o.closed_at);
        if (inR(fat)) { var ps = Records.partsOf(reps); if (ps.length) preq.push({ at: fat, el: units.join('، ') || String(o.equip || ''), p: ps.join('، '), by: o.decision === 'con' ? 'المتعهد' : 'فريقنا', id: o.wo_id }); }
      }
      F.push(o);
    });
    var fol = F.filter(function (o) { return pmIds[o.follow_of]; }).map(function (o) {
      return { id: o.wo_id, el: String(o.equip || ''), st: o.status, sym: o.symptom || '', desc: String(o.description || '').slice(0, 200), of: o.follow_of };
    });
    var els = Object.keys(E).map(function (n) {
      var x = E[n]; x.visits.sort(function (a, b) { return a.at - b.at; });
      var l = x.visits[x.visits.length - 1], den = l ? l.tot - l.na : 0;
      x.rd = l && den ? Math.round(100 * l.ok / den) : null; x.wk = l ? l.wk : ''; x.bad = l ? l.bad : []; x.tot = l ? l.tot : 0; x.ok = l ? l.ok : 0; x.na = l ? l.na : 0;
      return x;
    });
    var done = els.filter(function (x) { return x.visits.length; }), sOk = 0, sDen = 0;
    done.forEach(function (x) { sOk += x.ok; sDen += x.tot - x.na; });
    var rep = {}; done.forEach(function (x) { x.bad.forEach(function (i) { (rep[i] = rep[i] || []).push(x.name); }); });
    var repL = Object.keys(rep).filter(function (i) { return rep[i].length > 1; }).map(function (i) { return { i: Number(i), els: rep[i] }; }).sort(function (a, b) { return b.els.length - a.els.length || a.i - b.i; });
    var ctr = Orders.activeContract(hid, 'el');
    // التوقف المخطط (الصيانة الدورية) والتشغيلي من حالة المعدة: لا يُحسب على المتعهد
    var SH = Stops.hours(hid, 'el', B.a, B.b), stopH = { pm: 0, op: 0 };
    els.forEach(function (x) { var h = SH[x.name] || { pm: 0, op: 0 }; x.pmH = Math.round(h.pm * 10) / 10; x.opH = Math.round(h.op * 10) / 10; stopH.pm += h.pm; stopH.op += h.op; });
    stopH.pm = Math.round(stopH.pm * 10) / 10; stopH.op = Math.round(stopH.op * 10) / 10;
    // جدول الزيارات مقابل التنفيذ: أقرب زيارة من اليوم السابق للموعد فصاعداً شملت أحد مصاعده
    var vis = []; els.forEach(function (x) { x.visits.forEach(function (v) { vis.push({ at: v.at, u: x.name, day: Utilities.formatDate(new Date(v.at), TZ, 'yyyy-MM-dd') }); }); });
    var plans = Plans.inMonth(hid, 'el', month).map(function (p) {
      var p0 = Utilities.formatDate(new Date(new Date(p.day + 'T12:00:00+03:00').getTime() - DAY), TZ, 'yyyy-MM-dd');
      var hit = vis.filter(function (v) { return v.day >= p0 && (!p.units.length || p.units.indexOf(v.u) !== -1); }).sort(function (a, b) { return a.at - b.at; })[0];
      var late = hit ? Math.round((new Date(hit.day + 'T12:00:00+03:00') - new Date(p.day + 'T12:00:00+03:00')) / DAY) : null;
      return { day: p.day, time: p.time, units: p.units, by: p.by, done: hit ? hit.day : '', late: late };
    });
    return { kind: 'el', stopH: stopH, plans: plans, month: month, from: B.from, to: B.to, els: els,
      cov: { done: done.length, total: els.length, missing: els.filter(function (x) { return !x.visits.length; }).map(function (x) { return x.name; }) },
      pmExp: ctr ? Number(ctr.pm_per_month) || 0 : 0, visits: files.length, rd: sDen ? Math.round(100 * sOk / sDen) : null,
      stopped: done.filter(function (x) { return x.wk === 'لا'; }).map(function (x) { return x.name; }),
      rep: repL, fol: fol, faults: faults, trapped: trapped, downH: Math.round(downMs / 36e5 * 10) / 10,
      parts: { pm: ppm.sort(function (a, b) { return a.at - b.at; }), req: preq.sort(function (a, b) { return a.at - b.at; }) },
      files: files.sort(function (a, b) { return a.at - b.at; }), built: now };
  }

  /** يبني لقطة الشهر لمتعهد في فندق */
  function build_(type, con, hid, month) {
    if (type === 'el') return elBuild_(con, hid, month);
    if (type === 'pc') {
      var c = Ops.completion([hid], con, hid, month), rD = c.sum.rooms[0], rT = c.sum.rooms[1], fD = c.sum.fac[0], fT = c.sum.fac[1], notDone = 0, part = 0;
      c.floors.forEach(function (f) {
        var zs = f.rooms.slice(); Object.keys(f.fac).forEach(function (t) { zs = zs.concat(f.fac[t]); });
        zs.forEach(function (z) { if (z.st) { if (z.st === 'late' || z.st === 'no') notDone++; } else if (!z.done) notDone++; else if (z.done < z.req) part++; });
      });
      var t = null; try { t = Ops.trapReport([hid], con, hid, month).sum; } catch (e) { }
      c.final = { pct: rT + fT ? Math.round(100 * (rD + fD) / (rT + fT)) : null, done: rD + fD, total: rT + fT, notDone: notDone, part: part, traps: t, g: c.sum.g };
      return c;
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

  /** موعد الإغلاق الآلي: المكافحة بعد نهاية الشهر، والمصاعد بعد 7 أيام منها */
  function dueAt_(type, month) { return bounds_(month).b + 1000 + (type === 'el' ? EL_GRACE * DAY : 0); }
  function elMeta_(by, a, note) { return { open: false, note: '', vers: [], log: [{ at: Date.now(), by: by, a: a, note: note || '' }] }; }

  /** الإصدار الآلي لشهر منتهٍ (من الأرشفة الليلية): ما لم يصدر بعد */
  function issueAll(month) {
    var cur = curMonth_(), p1 = prevMonth_(cur), ms0 = month ? [month] : [p1, prevMonth_(p1)];
    var n = 0;
    ms0.forEach(function (m) {
      if (m >= cur) return;
      targets_(m).forEach(function (t) {
        if (Date.now() < dueAt_(t.type, m)) return;
        if (read(t.type, t.con, t.hid, m)) return;
        try { var d = build_(t.type, t.con, t.hid, m); if (t.type === 'el') d.meta = elMeta_('نظام أعوان', 'auto'); save_(t.type, t.con, t.hid, m, d); n++; } catch (e) { }
      });
    });
    return n;
  }

  /** المصاعد: فتح · إغلاق (إعادة إصدار تحفظ السابقة) · ملاحظة المهندس؛ كلها بملاحظة إلزامية تُسجَّل */
  function elAct(con, hid, month, a, note, by) {
    note = String(note || '').trim(); if (!note) throw new Error('اكتب ملاحظة: تُسجَّل مع الإجراء.');
    if (month >= curMonth_()) throw new Error('يصدر تقرير إغلاق الشهر بعد نهاية الشهر.');
    var r = read('el', con, hid, month), m = r && r.data.meta ? r.data.meta : null, e = { at: Date.now(), by: by, a: a, note: note };
    if (a === 'close') {
      if (r && m && !m.open) throw new Error('التقرير مغلق. افتحه أولاً.');
      var d = elBuild_(con, hid, month);
      if (r) { var old = r.data; delete old.meta; m.vers = (m.vers || []).concat([{ at: r.updated || r.issued, data: old }]).slice(-5); m.log = (m.log || []).concat([e]); m.open = false; d.meta = m; }
      else { d.meta = elMeta_(by, 'close', note); }
      save_('el', con, hid, month, d, r ? { issued: r.issued, added: r.added } : null);
    } else if (a === 'open') {
      if (!r || !m || m.open) throw new Error('التقرير ليس مغلقاً.');
      m.open = true; m.log = (m.log || []).concat([e]); r.data.meta = m;
      save_('el', con, hid, month, r.data, { issued: r.issued, added: r.added });
    } else if (a === 'note') {
      if (!r || !m) throw new Error('أغلق التقرير أولاً، ثم أضف الملاحظة.');
      m.note = note; m.log = (m.log || []).concat([{ at: e.at, by: by, a: 'note', note: note }]); r.data.meta = m;
      save_('el', con, hid, month, r.data, { issued: r.issued, added: r.added });
    } else throw new Error('إجراء غير معروف.');
    return true;
  }

  /** استدعاء تقرير شهر منتهٍ (ويصدر إن غاب) */
  function get(type, con, hid, month) {
    if (!/^\d{4}-\d{2}$/.test(String(month))) throw new Error('اختر الشهر.');
    if (month >= curMonth_()) throw new Error('يصدر تقرير إغلاق الشهر بعد نهاية الشهر.');
    var r = read(type, con, hid, month);
    if (type === 'el') {
      if (r && r.data.meta && !r.data.meta.open) { r.state = 'closed'; return r; }
      if (!targets_(month, con).some(function (t) { return t.type === type && t.hid === hid; })) throw new Error('لا عقد لهذا المتعهد في هذا الفندق خلال الشهر.');
      // مفتوح للمهندس أو قبل موعد الإغلاق الآلي: يُعرض حياً
      if (r || Date.now() < dueAt_('el', month)) {
        var live = elBuild_(con, hid, month); live.meta = r ? r.data.meta : { open: false, note: '', vers: [], log: [] };
        return { type: type, con_id: con, hotel_id: hid, month: month, issued: r ? r.issued : null, updated: r ? r.updated : null, state: r ? 'open' : 'live', due: dueAt_('el', month), data: live };
      }
      Db.withLock(function () { if (!read(type, con, hid, month)) { var d = elBuild_(con, hid, month); d.meta = elMeta_('نظام أعوان', 'auto'); save_(type, con, hid, month, d); } });
      r = read(type, con, hid, month); r.state = 'closed'; return r;
    }
    if (!r) {
      if (!targets_(month, con).some(function (t) { return t.type === type && t.hid === hid; })) throw new Error('لا عقد لهذا المتعهد في هذا الفندق خلال الشهر.');
      Db.withLock(function () { if (!read(type, con, hid, month)) save_(type, con, hid, month, build_(type, con, hid, month)); });
      r = read(type, con, hid, month);
    }
    return r;
  }

  /** الأشهر المتاحة (المصدرة) لمتعهد */
  function months(con) {
    var m = {};
    Db.all('MonthCloses', function (r) { return r.con_id === con && Number(r.part) === 0; }).forEach(function (r) { m[mon_(r.month)] = 1; });
    return Object.keys(m).sort().reverse();
  }

  return { get: get, read: read, issueAll: issueAll, months: months, prevMonth: prevMonth_, elAct: elAct };
})();
