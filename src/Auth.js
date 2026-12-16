/**
 * Auth.js — أعوان: الدخول والجلسات.
 *  - المتعهد: رقم سري 6 أرقام فقط (فريد بين المتعهدين)، بعد مسح باركود أعوان للفندق.
 *  - المشرف والمهندس والإدارة: اسم دخول + كلمة مرور (مؤقتة أول مرة ثم يغيّرها).
 *  - الأسرار مشفّرة بملح، والجلسات في CacheService (6 ساعات تتجدد مع النشاط).
 */

var Auth = (function () {
  var ROUNDS = 150;
  var SESSION_SEC = 6 * 60 * 60;
  var MAX_FAILS = 5;

  function cache_() { return CacheService.getScriptCache(); }

  function hash(secret, salt) {
    var d = salt + ':' + secret;
    for (var i = 0; i < ROUNDS; i++) {
      d = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, d, Utilities.Charset.UTF_8));
    }
    return d;
  }

  function salt_() { return Utilities.getUuid().replace(/-/g, ''); }

  function digits_(n) {
    var s = '';
    while (s.length < n) s += Utilities.getUuid().replace(/\D/g, '');
    return s.slice(0, n);
  }

  function tempPassword_() {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
    var u = Utilities.getUuid().replace(/-/g, '');
    var out = '';
    for (var i = 0; i < 5; i++) out += chars.charAt(parseInt(u.substr(i * 2, 2), 16) % chars.length);
    return out + digits_(4);
  }

  function weakPin_(p) {
    return /^(\d)\1{5}$/.test(p) || '0123456789'.indexOf(p) !== -1 || '9876543210'.indexOf(p) !== -1;
  }

  function validPassword(p) {
    p = String(p || '');
    if (p.length < 8) return 'كلمة المرور 8 أحرف على الأقل.';
    if (!/[A-Za-z؀-ۿ]/.test(p) || !/\d/.test(p)) return 'كلمة المرور يجب أن تجمع حروفاً وأرقاماً.';
    return null;
  }

  // ───────── محاولات خاطئة ─────────
  function guard_(key) {
    var n = Number(cache_().get('F_' + key) || 0);
    if (n >= MAX_FAILS) throw new Error('محاولات خاطئة كثيرة. انتظر 10 دقائق ثم حاول.');
  }
  function fail_(key) {
    var n = Number(cache_().get('F_' + key) || 0) + 1;
    cache_().put('F_' + key, String(n), 600);
  }
  function clear_(key) { cache_().remove('F_' + key); }

  // ───────── الجلسات ─────────
  function newSession_(data) {
    var tok = Utilities.getUuid().replace(/-/g, '') + digits_(6);
    cache_().put('S_' + tok, JSON.stringify(data), SESSION_SEC);
    return tok;
  }

  function session(token) {
    if (!token) throw new Error('انتهت الجلسة. ادخل مرة أخرى.');
    var v = cache_().get('S_' + token);
    if (!v) throw new Error('انتهت الجلسة. ادخل مرة أخرى.');
    cache_().put('S_' + token, v, SESSION_SEC);
    return JSON.parse(v);
  }

  /** roles: مصفوفة الأدوار المسموحة (contractor, admin, engineer, management) */
  function need(token, roles) {
    var s = session(token);
    if (roles && roles.indexOf(s.role) === -1) throw new Error('لا تملك صلاحية هذا الإجراء.');
    return s;
  }

  function logout(token) { if (token) cache_().remove('S_' + token); }

  // ───────── المتعهد ─────────
  /** دخول إدارة المتعهد من صفحة الويب: بلا فندق ولا تسجيل وصول */
  function conWebLogin(pin) {
    pin = String(pin || '').trim();
    guard_('con_web');
    var con = null;
    if (/^\d{6}$/.test(pin)) {
      con = Db.find('Contractors', function (c) {
        return c.active !== false && String(c.active).toUpperCase() !== 'FALSE' && c.pin_hash && hash(pin, c.salt) === c.pin_hash;
      });
    }
    if (!con) { fail_('con_web'); throw new Error('الرقم السري غير صحيح.'); }
    clear_('con_web');
    return { token: newSession_({ role: 'contractor', id: con.con_id, hotel_id: '', web: true }), con: con };
  }

  function conLogin(hotel, pin) {
    pin = String(pin || '').trim();
    guard_('con_' + hotel.hotel_id);
    var con = null;
    if (/^\d{6}$/.test(pin)) {
      con = Db.find('Contractors', function (c) {
        return c.active !== false && String(c.active).toUpperCase() !== 'FALSE' && c.pin_hash && hash(pin, c.salt) === c.pin_hash;
      });
    }
    if (!con) { fail_('con_' + hotel.hotel_id); throw new Error('الرقم السري غير صحيح.'); }
    clear_('con_' + hotel.hotel_id);
    return { token: newSession_({ role: 'contractor', id: con.con_id, hotel_id: hotel.hotel_id }), con: con };
  }

  /** يولّد رقماً سرياً فريداً للمتعهد ويحفظه، ويعيده مرة واحدة */
  function setPin(conId) {
    var others = Db.all('Contractors', function (c) { return c.con_id !== conId && c.pin_hash; });
    var pin;
    for (var tries = 0; tries < 20; tries++) {
      pin = digits_(6);
      if (pin.charAt(0) === '0' || weakPin_(pin)) continue;
      var clash = others.some(function (c) { return hash(pin, c.salt) === c.pin_hash; }) || supTaken_(pin, '') || !!leadOf_(pin);
      if (!clash) break;
    }
    var s = salt_();
    Db.update('Contractors', conId, { pin_hash: hash(pin, s), salt: s });
    return pin;
  }

  // ───────── الإشراف: مدير الإشراف والمشرف الميداني ─────────
  var SUP_ROLES = ['supmgr', 'sup'];
  function isSup(role) { return SUP_ROLES.indexOf(role) !== -1; }
  /** الدخول بالرقم السري: المشرف الميداني فقط. مدير الإشراف يدخل من «فريق التشغيل» بكلمة مرور (قرار صاحب المشروع 30 نوفمبر) */
  function pinRole(role) { return role === 'sup'; }
  function pinSet_(u) { return !!u.secret_hash && !(u.must_change === true || String(u.must_change).toUpperCase() === 'TRUE'); }
  function supTaken_(pin, exceptId) {
    return Db.all('Users', function (u) { return pinRole(u.role) && u.user_id !== exceptId && pinSet_(u); })
      .some(function (u) { return hash(pin, u.salt) === u.secret_hash; });
  }
  /** الرقم السري محجوز لمتعهد أو مشرف آخر؟ (الرقم وحده يعرّف صاحبه، فلا يتكرر) */
  function leadOf_(pin) {
    return Db.find('Contracts', function (c) { return !!c.lead_pin_hash && hash(pin, c.lead_salt) === c.lead_pin_hash; });
  }
  function pinTaken(pin, exceptUserId) {
    return supTaken_(pin, exceptUserId || '') || !!leadOf_(pin) || Db.all('Contractors', function (c) { return !!c.pin_hash; }).some(function (c) { return hash(pin, c.salt) === c.pin_hash; });
  }
  /** رقم سري خاص بقائد فريق المتعهد (من العقد)، فريد بين الجميع */
  function setLeadPin(contractId) {
    var pin;
    for (var tries = 0; tries < 20; tries++) { pin = digits_(6); if (pin.charAt(0) === '0' || weakPin_(pin)) continue; if (!pinTaken(pin, '')) break; }
    var s = salt_();
    Db.update('Contracts', contractId, { lead_pin_hash: hash(pin, s), lead_salt: s });
    return pin;
  }

  /** أول دخول (أو بعد إعادة التعيين): اسم الدخول المعرّف + رقم يختاره بنفسه */
  function supSetPin(username, pin) {
    var u = String(username || '').trim().toLowerCase();
    pin = String(pin || '').trim();
    guard_('sps_' + u);
    var user = byLogin_(u, function (r) { return isSup(r.role); });
    if (!user || String(user.active).toUpperCase() === 'FALSE') { fail_('sps_' + u); throw new Error('اسم الدخول غير معرّف للإشراف. راجع مشرف النظام.'); }
    if (!pinRole(user.role)) throw new Error('مدير الإشراف يدخل من «فريق التشغيل» باسم الدخول وكلمة المرور المرسلة إلى بريده.');
    if (pinSet_(user)) throw new Error('رقمك السري محدد من قبل. ادخل به، أو اطلب من مشرف النظام إعادة تعيينه إن نسيته.');
    if (!/^\d{6}$/.test(pin)) throw new Error('الرقم السري 6 أرقام.');
    if (weakPin_(pin)) throw new Error('اختر رقماً أصعب: لا تكرار ولا تسلسل.');
    if (pinTaken(pin, user.user_id)) throw new Error('هذا الرقم محجوز، اختر رقماً آخر.');
    var st = salt_();
    Db.update('Users', user.user_id, { secret_hash: hash(pin, st), salt: st, must_change: false });
    clear_('sps_' + u);
    return { token: newSession_({ role: user.role, id: user.user_id }), user: user };
  }

  function supLogin(pin) {
    pin = String(pin || '').trim();
    var user = null;
    if (/^\d{6}$/.test(pin)) {
      user = Db.find('Users', function (u) { return pinRole(u.role) && String(u.active).toUpperCase() !== 'FALSE' && pinSet_(u) && hash(pin, u.salt) === u.secret_hash; });
    }
    if (!user) return null;
    return { token: newSession_({ role: user.role, id: user.user_id }), user: user };
  }

  /** دخول بالرقم السري من صفحة الويب: متعهد أو إشراف */
  function pinWebLogin(pin) {
    guard_('pin_web');
    pin = String(pin || '').trim();
    var s = supLogin(pin);
    if (s) { clear_('pin_web'); return { kind: 'sup', token: s.token, user: s.user }; }
    var L = /^\d{6}$/.test(pin) ? leadOf_(pin) : null;
    if (L) {
      var lc = Db.get('Contractors', L.con_id);
      if (lc && lc.active !== false && String(lc.active).toUpperCase() !== 'FALSE') {
        clear_('pin_web');
        return { kind: 'con', token: newSession_({ role: 'contractor', id: L.con_id, hotel_id: '', web: true, lead: L.contract_id, lead_name: L.lead_name || '' }), con: lc };
      }
    }
    var c;
    try { c = conWebLogin(pin); }
    catch (e) { fail_('pin_web'); throw new Error('الرقم السري غير صحيح.'); }
    clear_('pin_web');
    // المصاعد: إن عُيّن قائد فريق فهو ممثل الشركة على الويب، ورقم الشركة للباركود في الفندق فقط (المكافحة مستثناة)
    if ((c.con.type === 'el' || c.con.type === 'sf') && Db.find('Contracts', function (x) { return x.con_id === c.con.con_id && x.type === c.con.type && !!x.lead_pin_hash; })) {
      logout(c.token);
      throw new Error('رقم الشركة للدخول من باركود أعوان في الفندق. من الويب ادخل برقم قائد الفريق.');
    }
    return { kind: 'con', token: c.token, con: c.con };
  }

  // ───────── الموظفون ─────────
  var TEMP_HOURS = 72;
  function tempUntil_() { return new Date(Date.now() + TEMP_HOURS * 36e5); }
  /** اسم الدخول أو البريد (لا فرق بين الأحرف الكبيرة والصغيرة) */
  function byLogin_(u, filter) {
    u = String(u || '').trim().toLowerCase();
    if (!u) return null;
    return Db.find('Users', function (r) { return (String(r.username).toLowerCase() === u || String(r.email || '').trim().toLowerCase() === u) && (!filter || filter(r)); });
  }
  function emailTaken(email, exceptId) {
    var e = String(email || '').trim().toLowerCase();
    if (!e) return false;
    return !!Db.find('Users', function (r) { return r.user_id !== exceptId && (String(r.email || '').trim().toLowerCase() === e || String(r.username).toLowerCase() === e); });
  }
  function staffLogin(username, password) {
    var u = String(username || '').trim().toLowerCase();
    if (!u || !password) throw new Error('اكتب اسم الدخول وكلمة المرور.');
    guard_('usr_' + u);
    var user = byLogin_(u);
    if (!user || String(user.active).toUpperCase() === 'FALSE' || hash(String(password), user.salt) !== user.secret_hash) {
      fail_('usr_' + u);
      throw new Error('اسم الدخول أو كلمة المرور غير صحيح.');
    }
    clear_('usr_' + u);
    var must = user.must_change === true || String(user.must_change).toUpperCase() === 'TRUE';
    // كلمة المرور المؤقتة صالحة 72 ساعة من إصدارها
    var tu = user.temp_until ? new Date(user.temp_until).getTime() : 0;
    if (must && tu && tu < Date.now()) throw new Error('انتهت صلاحية كلمة المرور المؤقتة (72 ساعة). اطلب من مشرف النظام إرسالها من جديد.');
    return { token: newSession_({ role: user.role, id: user.user_id, must: must }), user: user, must: must };
  }

  function changePassword(token, newPw) {
    var s = session(token);
    if (s.role === 'contractor') throw new Error('غير متاح.');
    var err = validPassword(newPw);
    if (err) throw new Error(err);
    var st = salt_();
    Db.update('Users', s.id, { secret_hash: hash(String(newPw), st), salt: st, must_change: false, temp_until: '' });
    s.must = false;
    cache_().put('S_' + token, JSON.stringify(s), SESSION_SEC);
    return true;
  }

  /** ينشئ مستخدماً ويعيد كلمة مرور مؤقتة تظهر مرة واحدة */
  function createUser(name, role, username, email, hotelIds) {
    var u = String(username || '').trim().toLowerCase();
    email = String(email || '').trim().toLowerCase();
    if (!u) u = email; // البريد نفسه اسماً للدخول
    if (!u) throw new Error('اكتب البريد أو اسم الدخول.');
    if (!/^[a-z0-9._-]{3,30}$/.test(u) && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(u)) throw new Error('اسم الدخول بالإنجليزية بلا مسافات (3 أحرف على الأقل) مثل eng.ahmed، أو بريد.');
    if (Db.find('Users', function (r) { return String(r.username).toLowerCase() === u || String(r.email || '').trim().toLowerCase() === u; })) throw new Error('اسم الدخول مستخدم من قبل.');
    if (emailTaken(email, '')) throw new Error('البريد مسجل لمستخدم آخر.');
    if (['admin', 'engineer', 'management', 'gm', 'om', 'duty', 'fo', 'supmgr', 'sup', 'fin', 'cs', 'tn'].indexOf(role) === -1) throw new Error('دور غير معروف.');
    if (pinRole(role)) {
      // المشرف الميداني بلا كلمة مرور: يختار رقمه السري عند أول دخول
      return { user: Db.insert('Users', { name: String(name || '').trim(), role: role, username: u, email: email || '', hotel_ids: hotelIds || '',
        secret_hash: '', salt: '', must_change: true, failed: 0, lang: 'ar', active: true }), password: null };
    }
    var pw = tempPassword_(), st = salt_();
    var rec = Db.insert('Users', {
      name: String(name || '').trim(), role: role, username: u, email: email || '', hotel_ids: hotelIds || '',
      secret_hash: hash(pw, st), salt: st, must_change: true, failed: 0, lang: 'ar', active: true, temp_until: tempUntil_()
    });
    return { user: rec, password: pw };
  }

  function resetUser(userId) {
    var usr = Db.get('Users', userId);
    if (usr && pinRole(usr.role)) { Db.update('Users', userId, { secret_hash: '', salt: '', must_change: true }); return null; }
    var pw = tempPassword_(), st = salt_();
    Db.update('Users', userId, { secret_hash: hash(pw, st), salt: st, must_change: true, temp_until: tempUntil_() });
    return pw;
  }

  return {
    hash: hash, validPassword: validPassword, session: session, need: need, logout: logout,
    conLogin: conLogin, conWebLogin: conWebLogin, setPin: setPin, setLeadPin: setLeadPin, staffLogin: staffLogin, changePassword: changePassword,
    createUser: createUser, resetUser: resetUser, emailTaken: emailTaken, pinSet: pinSet_,
    isSup: isSup, pinRole: pinRole, pinTaken: pinTaken, supSetPin: supSetPin, supLogin: supLogin, pinWebLogin: pinWebLogin
  };
})();
