/**
 * Tg.js — أعوان: مجموعة تيليجرام لكل فندق لطلبات التكييف، ومجموعة ثانية لبلاغات السلامة الحرجة وحدها (tg_sf).
 *  - كل طلب تكييف يُنشر في مجموعة الفندق بزر «أستلمه»؛ أول من يضغط يستلمه ويظهر اسمه للجميع وفي أعوان.
 *  - الرسالة تتحدّث مع الحالة (وصل، أُرسل للمطابقة، أُغلق). وتنبيه في المجموعة إن لم يُستلم خلال tg_remind_min.
 *  - الاستقبال بالسحب كل دقيقة (tgPoll بمشغّل زمني)؛ مفتاح البوت في خصائص السكربت لا في الجداول.
 * أي خطأ في تيليجرام لا يمنع العمل في أعوان.
 */
var Tg = (function () {
  var TZ = 'Asia/Riyadh';
  function props_() { return PropertiesService.getScriptProperties(); }
  function token_() { return props_().getProperty('TG_TOKEN') || ''; }
  function on() { return !!token_(); }

  function api_(method, payload) {
    var t = token_();
    if (!t) return null;
    var n0 = Date.now();
    var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + t + '/' + method, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(payload || {}), muteHttpExceptions: true
    });
    if (typeof Perf !== 'undefined') { Perf.net++; Perf.netMs += Date.now() - n0; }
    var j = {};
    try { j = JSON.parse(res.getContentText()); } catch (e) { j = { ok: false }; }
    return j;
  }

  function esc_(s) { return String(s == null ? '' : s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function hm_(d) { return d ? Utilities.formatDate(new Date(d), TZ, 'HH:mm') : ''; }

  /** نص الرسالة بحالتها الحالية */
  function text_(o) {
    var R = Orders.refs(), v = Orders.view(R, o, false);
    var st;
    if (o.status === 'closed') st = '✔️ أُغلق ' + hm_(o.closed_at);
    else if (o.status === 'rejected') st = '✖️ مرفوض';
    else if (o.status === 'matching') st = '📋 أُرسل للمطابقة ' + hm_(o.submitted_at);
    else if (['decision', 'quote', 'pay', 'parts'].indexOf(o.status) !== -1) st = '⏸ بانتظار قرار المهندس';
    else if (o.arrived_at) st = '🛠 في الموقع منذ ' + hm_(o.arrived_at) + (o.claimed_by ? ' · ' + esc_(o.claimed_by) : '');
    else if (o.claimed_by) st = '✅ استلمه ' + esc_(o.claimed_by) + ' · ' + hm_(o.claimed_at);
    else st = '⏳ بانتظار الاستلام</b>\n<i>اضغط «أستلمه» مرة واحدة، ويظهر اسمك هنا خلال دقيقة.</i><b>';
    var resp = v.resp != null ? (v.resp === 0 ? 'فوري' : v.resp + ' د') : '';
    return (o.type === 'sf' ? '🚨 <b>بلاغ سلامة حرج</b>' : '🔔 <b>طلب تكييف</b>') + ' · <code>' + o.wo_id + '</code>\n' +
      '📍 ' + esc_(v.loc) + '\n' +
      '📝 ' + esc_(v.title) + (o.description && o.description !== v.title ? ' · ' + esc_(o.description) : '') + '\n' +
      (v.rem ? '🔔 <b>تذكير ×' + v.rem + '</b>: رُفع على هذا الموقع مرة أخرى\n' : '') +
      '👤 ' + esc_(o.requester || 'المهندس') + ' · ' + hm_(o.created_at) + (resp ? ' · الاستجابة خلال ' + resp : '') + (v.con ? '\n🏢 ' + esc_(v.con) : '') + '\n\n' +
      '<b>' + st + '</b>';
  }

  function keyboard_(o) {
    if (o.claimed_by || Orders.OPEN.indexOf(o.status) === -1) return { inline_keyboard: [] };
    return { inline_keyboard: [[{ text: '✋ أستلمه', callback_data: 'c|' + o.wo_id }]] };
  }

  // آخر خطأ إرسال لكل فندق (في الخصائص، بلا قراءة جداول) ليظهر لمشرف النظام
  function errs_() { try { return JSON.parse(props_().getProperty('TG_ERR') || '{}'); } catch (e) { return {}; } }
  function setErr_(hid, desc) { var m = errs_(); if (desc) m[hid] = { at: Date.now(), desc: String(desc).slice(0, 200) }; else delete m[hid]; props_().setProperty('TG_ERR', JSON.stringify(m)); }
  function lastErr(hid) { return errs_()[hid] || null; }
  /** إرسال لمجموعة الفندق: إن رُقّيت المجموعة إلى «مجموعة خارقة» تغيّر رقمها، فيُحدَّث ويُعاد الإرسال */
  function fld_(type) { return type === 'sf' ? 'tg_sf' : 'tg_chat'; }
  /** هل يُنشر الطلب؟ التكييف كله، والسلامة الحرج وحده */
  function posts_(o) { return o && (o.type === 'ac' || (o.type === 'sf' && o.sev === 'cr')); }
  function send_(h, method, payload, f) {
    f = f || 'tg_chat';
    payload.chat_id = String(h[f]);
    var r = api_(method, payload);
    var nid = r && !r.ok && r.parameters && r.parameters.migrate_to_chat_id;
    if (nid) { var up = {}; up[f] = String(nid); Db.update('Hotels', h.hotel_id, up); h[f] = String(nid); payload.chat_id = String(nid); r = api_(method, payload); }
    if (method === 'sendMessage') setErr_(h.hotel_id, r && r.ok ? '' : ((r && r.description) || 'لا رد من تيليجرام'));
    return r;
  }

  /** ينشر طلب التكييف الجديد في مجموعة فندقه */
  function post(woId) { Db.afterLock(function () { post_(woId); }); return true; }
  function post_(woId) {
    try {
      if (!on()) return false;
      var o = Db.get('WorkOrders', woId);
      if (!posts_(o) || o.tg_msg) return false;
      var h = Db.get('Hotels', o.hotel_id), F = fld_(o.type);
      if (!h || !h[F]) return false;
      var r = send_(h, 'sendMessage', { text: text_(o), parse_mode: 'HTML', reply_markup: keyboard_(o) }, F);
      if (r && r.ok) {
        Db.update('WorkOrders', woId, { tg_msg: r.result.message_id });
        // قائمة صغيرة في الخصائص لما ينتظر الاستلام، حتى لا يُقرأ جدول العمليات كل دقيقة
        var min = Number(Db.setting('tg_remind_min')) || 10, pd = pend_();
        pd.push({ id: woId, chat: String(h[F]), msg: r.result.message_id, due: Date.now() + min * 60000, min: min });
        savePend_(pd);
        return true;
      }
    } catch (e) { try { setErr_(String((Db.get('WorkOrders', woId) || {}).hotel_id || ''), 'خطأ داخلي: ' + e.message); } catch (e2) { } }
    return false;
  }

  function pend_() { try { return JSON.parse(props_().getProperty('TG_PEND') || '[]'); } catch (e) { return []; } }
  function savePend_(a) { props_().setProperty('TG_PEND', JSON.stringify(a.slice(-200))); }
  function unpend_(id) { var a = pend_(), b = a.filter(function (x) { return x.id !== id; }); if (b.length !== a.length) savePend_(b); }
  /** هل يوجد طلب تجاوز مدة الاستلام؟ (بلا قراءة جداول) */
  function due() { var now = Date.now(); return pend_().some(function (x) { return x.due <= now; }); }

  /** يحدّث رسالة الطلب بحالته */
  function refresh(woIds) { if (!on()) return 0; Db.afterLock(function () { refresh_(woIds); }); return (woIds || []).length; }
  function refresh_(woIds) {
    if (!on()) return 0;
    var n = 0;
    (woIds || []).forEach(function (id) {
      try {
        var o = Db.get('WorkOrders', id);
        if (!o || !o.tg_msg) return;
        var h = Db.get('Hotels', o.hotel_id), F = fld_(o.type);
        if (!h || !h[F]) return;
        send_(h, 'editMessageText', { message_id: Number(o.tg_msg), text: text_(o), parse_mode: 'HTML', reply_markup: keyboard_(o) }, F);
        n++;
      } catch (e) { /* تجاهل */ }
    });
    return n;
  }

  function name_(u) { return [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'فني'; }

  function claim_(cb) {
    var id = String(cb.data || '').split('|')[1];
    var o = Db.get('WorkOrders', id);
    if (!o) return api_('answerCallbackQuery', { callback_query_id: cb.id, text: 'الطلب غير موجود.' });
    if (o.claimed_by) return api_('answerCallbackQuery', { callback_query_id: cb.id, text: 'استلمه ' + o.claimed_by + ' قبلك.', show_alert: true });
    if (Orders.OPEN.indexOf(o.status) === -1) return api_('answerCallbackQuery', { callback_query_id: cb.id, text: 'الطلب منتهٍ.' });
    Db.update('WorkOrders', id, { claimed_by: name_(cb.from), claimed_at: new Date(), tg_uid: String(cb.from.id) });
    unpend_(id);
    api_('answerCallbackQuery', { callback_query_id: cb.id, text: 'الطلب باسمك. امسح باركود أعوان عند الوصول.' });
    refresh([id]);
  }

  function link_(msg) {
    var m = String(msg.text || '').match(/^\/link(?:@\w+)?\s+([A-Z0-9-]{4,20})/i);
    if (!m) return;
    var code = m[1].toUpperCase();
    var h = Db.find('Hotels', function (x) { return String(x.tg_code || '').toUpperCase() === code; });
    var hs = h ? null : Db.find('Hotels', function (x) { return String(x.tg_sf_code || '').toUpperCase() === code; });
    if (!h && !hs) { api_('sendMessage', { chat_id: msg.chat.id, text: 'رمز الربط غير صحيح.' }); return; }
    if (hs) {
      Db.update('Hotels', hs.hotel_id, { tg_sf: String(msg.chat.id), tg_sf_code: '' });
      api_('sendMessage', { chat_id: msg.chat.id, text: '✅ رُبطت المجموعة بـ ' + hs.name + ' لبلاغات السلامة الحرجة. يستلمها الفني بزر «أستلمه».' });
      return;
    }
    Db.update('Hotels', h.hotel_id, { tg_chat: String(msg.chat.id), tg_code: '' });
    api_('sendMessage', { chat_id: msg.chat.id, text: '✅ رُبطت المجموعة بـ ' + h.name + '. ستصل هنا طلبات التكييف، ويستلمها الفني بزر «أستلمه».' });
  }

  /** تنبيه واحد في المجموعة لطلب لم يُستلم خلال المدة (يقرأ الطلب المستحق فقط) */
  function remind_() {
    var now = Date.now(), keep = [];
    pend_().forEach(function (x) {
      if (x.due > now) { keep.push(x); return; }
      var o = Db.get('WorkOrders', x.id);
      if (!o || o.claimed_by || o.status !== 'assigned') return;
      api_('sendMessage', { chat_id: x.chat, text: '⏰ الطلب ' + x.id + ' لم يُستلم منذ ' + x.min + ' دقائق.', reply_to_message_id: Number(x.msg) });
      Db.update('WorkOrders', x.id, { tg_reminded: true });
    });
    savePend_(keep);
  }

  /** سحب التحديثات من تيليجرام (بلا قراءة جداول) */
  function fetch() {
    if (!on()) return [];
    var off = Number(props_().getProperty('TG_OFFSET') || 0);
    var r = api_('getUpdates', { offset: off, timeout: 0, allowed_updates: ['message', 'callback_query'] });
    return (r && r.ok) ? r.result : [];
  }

  /** معالجة الاستلامات وروابط المجموعات، ثم التنبيهات المستحقة */
  function poll(ups) {
    if (!on()) return 0;
    if (!ups) ups = fetch();
    var p = props_(), off = Number(p.getProperty('TG_OFFSET') || 0);
    ups.forEach(function (u) {
      off = Math.max(off, u.update_id + 1);
      try {
        if (u.callback_query && /^c\|/.test(u.callback_query.data || '')) claim_(u.callback_query);
        else if (u.message && u.message.migrate_to_chat_id) {
          var old = String(u.message.chat.id), hm = Db.find('Hotels', function (x) { return String(x.tg_chat) === old; });
          if (hm) Db.update('Hotels', hm.hotel_id, { tg_chat: String(u.message.migrate_to_chat_id) });
          var hs2 = Db.find('Hotels', function (x) { return String(x.tg_sf) === old; });
          if (hs2) Db.update('Hotels', hs2.hotel_id, { tg_sf: String(u.message.migrate_to_chat_id) });
        }
        else if (u.message && u.message.text) link_(u.message);
      } catch (e) { /* تجاهل التحديث المعطوب */ }
    });
    if (ups.length) p.setProperty('TG_OFFSET', String(off));
    if (due()) remind_();
    return ups.length;
  }

  /** مشرف النظام: حفظ مفتاح البوت والتحقق منه وتشغيل السحب كل دقيقة */
  function setup(tok) {
    tok = String(tok || '').trim();
    if (!/^\d+:[\w-]{20,}$/.test(tok)) throw new Error('مفتاح البوت غير صحيح. انسخه كما أرسله BotFather.');
    props_().setProperty('TG_TOKEN', tok);
    var me = api_('getMe', {});
    if (!me || !me.ok) { props_().deleteProperty ? props_().deleteProperty('TG_TOKEN') : props_().setProperty('TG_TOKEN', ''); throw new Error('لم يقبل تيليجرام المفتاح. تأكد منه.'); }
    api_('deleteWebhook', {});
    props_().setProperty('TG_BOT', me.result.username || '');
    var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction && t.getHandlerFunction() === 'tgPoll'; });
    if (!has) ScriptApp.newTrigger('tgPoll').timeBased().everyMinutes(1).create();
    return me.result.username;
  }

  function bot() { return props_().getProperty('TG_BOT') || ''; }

  /** رمز ربط جديد لمجموعة الفندق */
  function newCode(hotelId, sf) {
    var c = (sf ? 'S' : 'A') + Utilities.getUuid().replace(/\D/g, '').slice(0, 6);
    Db.update('Hotels', hotelId, sf ? { tg_sf_code: c } : { tg_code: c });
    return c;
  }

  /** مشرف النظام: رسالة تجريبية للمجموعة، ويعيد سبب الفشل كما أرسله تيليجرام */
  function test(hotelId, sf) {
    if (!on()) throw new Error('البوت غير مربوط.');
    var F = sf ? 'tg_sf' : 'tg_chat';
    var h = Db.get('Hotels', hotelId); if (!h || !h[F]) throw new Error('المجموعة غير مرتبطة.');
    var r = send_(h, 'sendMessage', { text: '🧪 رسالة تجريبية من أعوان: هذه المجموعة مرتبطة بـ ' + h.name + (sf ? ' (بلاغات السلامة الحرجة)' : '') + '.' }, F);
    return r && r.ok ? { ok: true } : { ok: false, err: (r && r.description) || 'لا رد من تيليجرام' };
  }
  /** نشر طلبات التكييف المفتوحة لهذا الفندق التي لم تصل للمجموعة */
  function missing(hotelId) { return Db.all('WorkOrders', function (o) { return o.hotel_id === hotelId && o.type === 'ac' && !o.tg_msg && Orders.OPEN.indexOf(o.status) !== -1; }); }
  function repost(hotelId) { var n = 0; missing(hotelId).forEach(function (o) { if (post_(o.wo_id)) n++; }); return n; }

  return { on: on, post: post, refresh: refresh, poll: poll, fetch: fetch, due: due, setup: setup, bot: bot, newCode: newCode, text: text_, test: test, missing: missing, repost: repost, lastErr: lastErr };
})();

/** المشغّل الزمني (كل دقيقة) */
function tgPoll() {
  // أغلب الدقائق لا جديد فيها: لا قفل ولا قراءة جداول، فيبقى زمن التشغيل اليومي قليلاً
  try {
    if (!Tg.on()) return 0;
    var ups = Tg.fetch();
    if (!ups.length && !Tg.due()) return 0;
    return Db.withLock(function () { return Tg.poll(ups); });
  } catch (e) { return 0; }
}
