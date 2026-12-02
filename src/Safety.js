/**
 * Safety.js — أعوان: متعهد السلامة ومكافحة الحريق (قرار صاحب المشروع 1 ديسمبر 2026).
 *  الهرمية: الفندق ← النظام (5 ثابتة) ← الوحدة، والموقع صفة للوحدة (الأدوار التي تخدمها؛ فارغ = كل المبنى).
 *  البلاغ بتصنيف: cr حرج · md متوسط · mn بسيط، وأزمنته من العقد (resp_cr/resp_md/resp_mn).
 *  الفحص الدوري بقوائم الدليل الإرشادي لكل نظام، وزياراته في الشهر لكل نظام من العقد (sf_pm).
 *  مستوى الأهمية للجاهزية: النظام (أو الوحدة إن حُدد لها) 1 · 2 · 3، وأوزانها من العقد (sf_tiers).
 */
var Safety = (function () {
  var ORDER = ['al', 'pu', 'ge', 'eg', 'ff'];
  var SYS = {
    al: { ar: 'الإنذار', en: 'Fire alarm', tier: 1 },
    pu: { ar: 'المضخات', en: 'Fire pumps', tier: 1 },
    ge: { ar: 'المولدات', en: 'Generators', tier: 2 },
    eg: { ar: 'سبل الهروب', en: 'Means of egress', tier: 3 },
    ff: { ar: 'الإطفاء', en: 'Fire suppression', tier: 3 }
  };
  var SEV = { cr: 'حرج', md: 'متوسط', mn: 'بسيط' };
  var TIERS = { 1: 60, 2: 25, 3: 15 };
  /** بنود الفحص الدوري (الدليل الإرشادي لعقود السلامة + رأي الخبير للإطفاء وربط الدفاع المدني) */
  var ITEMS = {
    al: ['تنظيف أجهزة الكشف', 'فحص التوصيلات والبطاريات', 'فحص قراءة اللوحة الإلكترونية', 'خلو لوحة الإنذار من الأخطاء', 'فحص مراوح السحب ميكانيكياً وكهربائياً',
      'اختبار نقاط الكسر اليدوية', 'اختبار الإنذار الصوتي والضوئي', 'جهاز الإرسال الآلي للدفاع المدني وخط الربط'],
    pu: ['ضغط النظام على لوحة التحكم', 'خلو خطوط المياه من الترسبات', 'مستوى المياه في الخزان الرئيسي', 'بطاريات محركات الديزل', 'مستويات الوقود والزيت',
      'سلامة صمامات التحكم وخلوها من الانسداد', 'مؤشرات لوحة التشغيل (كهرباء / ديزل)', 'مراجعة شاملة لمكونات النظام', 'تشغيل المضخة يدوياً',
      'خلو التشغيل من الأصوات والاهتزازات غير الطبيعية', 'تشغيل المضخة تحت ضغط فعلي'],
    ge: ['مستوى الزيت', 'مستوى سائل التبريد', 'مستوى الوقود وكفاءة المضخة', 'نظام الوقود بلا ترسبات أو تلوث', 'الخراطيم والوصلات', 'خراطيم التبريد ومضخة الماء',
      'أنابيب العادم بلا انسداد', 'نظافة مرشحات الهواء', 'الوصلات الكهربائية بلا تآكل أو ارتخاء', 'قاطع الدائرة مغلق ويعمل', 'تنظيف أطراف البطارية',
      'تغيير الزيت واستبدال الفلاتر (حسب الجدول)', 'فحص الفلاتر واستبدالها عند اللزوم', 'تزييت الأجزاء المتحركة', 'فحص المبرد (الراديتر)', 'تنظيف أجزاء المولد',
      'مفتاح التحويل التلقائي (ATS)', 'جهد البطارية', 'أداء البطارية تحت التشغيل', 'جودة سائل التبريد', 'مروحة التبريد', 'اختبار مقاومة العزل (Megger)', 'اختبار جاهزية المولد للطوارئ'],
    eg: ['مفصلات الأبواب والأقفال والمقابض', 'تنظيف الأجزاء المتحركة والمزالج', 'تشحيم الأجزاء المتحركة', 'محاذاة الأبواب والإطارات', 'لافتات الإخلاء والخروج سليمة',
      'الأسهم واتجاهها', 'كشافات الطوارئ وبطارياتها وتوصيلاتها', 'لوحات الطوارئ الإرشادية ونقاط التجمع', 'إضاءة لافتات الخروج بزر الاختبار',
      'تفعيل كشافات الطوارئ بزر الاختبار', 'الإضاءة عند انقطاع التيار', 'العمر التشغيلي لإضاءة الطوارئ', 'معدات الطوارئ ومغاليق الأبواب والأقفال'],
    ff: ['ضغط الشبكة عند صمامات التحكم', 'صمامات التحكم مفتوحة ومؤمّنة ومفاتيح المراقبة', 'مجموعات صمامات الإنذار ومفاتيح التدفق', 'رؤوس الرشاشات سليمة وبلا عوائق (45 سم)',
      'صناديق الخراطيم: الوصول والخرطوم والقاذف', 'وصلات الدفاع المدني الخارجية والأغطية', 'الطفايات في أماكنها والختم والضغط', 'صلاحية الطفايات وتواريخ التعبئة والاختبار',
      'إطفاء المطابخ: الأسطوانة والفوهات ووصلات الانصهار', 'ربط إطفاء المطبخ بفصل الغاز والكهرباء والإنذار', 'رؤوس رشاشات احتياطية ومفتاحها', 'المواسير والحوامل بلا تآكل أو ارتخاء']
  };

  function csv_(v) { return String(v || '').split(',').map(function (x) { return x.trim(); }).filter(String); }
  function parse_(v, def) { if (v && typeof v === 'object') return v; try { return JSON.parse(v || ''); } catch (e) { return def; } }
  function isSys(k) { return !!SYS[k]; }
  function sysName(k) { return SYS[k] ? SYS[k].ar : ''; }

  /** وحدات فندق: [{id, sys, name, floors:[...], tier}] بترتيب النظام ثم الترتيب */
  function units(hotelId) {
    return Db.all('SafetyUnits', function (u) { return u.hotel_id === hotelId && String(u.active).toUpperCase() !== 'FALSE'; })
      .sort(function (a, b) { return ORDER.indexOf(a.sys) - ORDER.indexOf(b.sys) || (Number(a.sort) || 0) - (Number(b.sort) || 0) || String(a.name).localeCompare(String(b.name), 'ar', { numeric: true }); })
      .map(function (u) { return { id: u.unit_id, sys: u.sys, name: String(u.name), floors: csv_(u.floors), tier: Number(u.tier) || SYS[u.sys].tier, auto: u.auto ? 1 : 0, grp: String(u.grp || ''), alt: String(u.alt || ''), crit: u.crit === 'weak' ? 'weak' : 'down' }; });
  }
  /** الوحدات التي تخدم دوراً (والتي تخدم كل المبنى) */
  function servesFloor(u, floorId) { return !u.floors.length || !floorId || u.floors.indexOf(floorId) !== -1; }

  /** مستوى أهمية العملية: الوحدة إن عُرفت وإلا النظام */
  function tierOf(o, U) {
    var nm = String(o.equip || '').split('، ')[0], u = (U || []).filter(function (x) { return x.name === nm && x.sys === o.sys; })[0];
    return u ? u.tier : (SYS[o.sys] ? SYS[o.sys].tier : 3);
  }
  function tierWeights(c) {
    var t = parse_(c && c.sf_tiers, null) || {}, o = {};
    [1, 2, 3].forEach(function (k) { var v = t[k]; o[k] = v === '' || v == null || isNaN(Number(v)) ? TIERS[k] : Number(v); });
    return o;
  }
  /** زمن الاستجابة المستهدف بالتصنيف من العقد (0 = غير محدد) */
  function respTarget(c, sev) { return Number((c || {})['resp_' + (sev || 'md')]) || 0; }
  /** زيارات الفحص الدوري في الشهر لكل نظام */
  function pmPlan(c) { var p = parse_(c && c.sf_pm, null) || {}, o = {}; ORDER.forEach(function (k) { o[k] = Number(p[k]) || 0; }); return o; }

  /** ما يحتاجه الإقلاع: الأنظمة وبنودها */
  function meta() { return { order: ORDER, sys: ORDER.map(function (k) { return { k: k, ar: SYS[k].ar, en: SYS[k].en, tier: SYS[k].tier, n: ITEMS[k].length }; }), items: ITEMS, sev: SEV, fields: FIELDS, local: LOCAL, links: LINKS, feeds: FEEDS, modes: MODES }; }

  /** حفظ وحدة (إضافة/تعديل/حذف) من الإدارة */
  function saveUnit(hotelId, d) {
    d = d || {};
    if (d.del) { var x = Db.get('SafetyUnits', d.id); if (!x || x.hotel_id !== hotelId) throw new Error('الوحدة غير موجودة.'); Db.update('SafetyUnits', d.id, { active: false }); return d.id; }
    if (!isSys(d.sys)) throw new Error('اختر النظام.');
    var name = String(d.name || '').trim(); if (!name) throw new Error('اكتب اسم الوحدة.');
    var dup = Db.find('SafetyUnits', function (u) { return u.hotel_id === hotelId && u.sys === d.sys && String(u.active).toUpperCase() !== 'FALSE' && String(u.name).trim() === name && u.unit_id !== d.id; });
    if (dup) throw new Error('يوجد وحدة بهذا الاسم في النظام نفسه.');
    var fl = (d.floors || []).filter(String), tier = Number(d.tier) || '';
    if (tier && [1, 2, 3].indexOf(tier) === -1) throw new Error('مستوى الأهمية 1 أو 2 أو 3.');
    var rec = { hotel_id: hotelId, sys: d.sys, name: name, floors: fl.join(','), tier: tier, notes: String(d.notes || '').trim(), active: true };
    if (d.id) { var old = Db.get('SafetyUnits', d.id); if (!old || old.hotel_id !== hotelId) throw new Error('الوحدة غير موجودة.'); Db.update('SafetyUnits', d.id, rec); return d.id; }
    var mx = 0; Db.all('SafetyUnits', function (u) { return u.hotel_id === hotelId && u.sys === d.sys; }).forEach(function (u) { mx = Math.max(mx, Number(u.sort) || 0); });
    rec.sort = mx + 1;
    return Db.insert('SafetyUnits', rec).unit_id;
  }
  /** «تكرار لكل دور»: وحدة لكل دور مختار باسم «الاسم · الدور» */
  function copyPerFloor(hotelId, d) {
    if (!isSys(d.sys)) throw new Error('اختر النظام.');
    var base = String(d.name || '').trim(); if (!base) throw new Error('اكتب اسم الوحدة.');
    var fls = (d.floors || []).filter(String); if (!fls.length) throw new Error('اختر الأدوار.');
    var F = {}; Db.all('Floors', function (f) { return f.hotel_id === hotelId; }).forEach(function (f) { F[f.floor_id] = f; });
    var n = 0;
    fls.forEach(function (fid) {
      var f = F[fid]; if (!f) return;
      var nm = base + ' · ' + (f.tower ? 'برج ' + f.tower + ' · ' : '') + f.name;
      if (Db.find('SafetyUnits', function (u) { return u.hotel_id === hotelId && u.sys === d.sys && String(u.active).toUpperCase() !== 'FALSE' && String(u.name).trim() === nm; })) return;
      saveUnit(hotelId, { sys: d.sys, name: nm, floors: [fid], tier: d.tier }); n++;
    });
    return n;
  }

  // ═════════ «تهيئة النظام» بقوالب (قرار صاحب المشروع 2 ديسمبر): المهندس يُدخل أعداداً قليلة، والنظام يولّد الوحدات ويحسب البدائل ═════════
  // القيمة: عدد (0 = غير موجود) · 1/0 لنعم/لا · null = لا أعلم (يؤكده المتعهد في «المسح الأولي»)
  var FIELDS = [
    ['eg', 'exits', 'أبواب الخروج إلى الشارع (المخارج النهائية)', 'n'], ['eg', 'press', 'مراوح ضغط السلالم', 'yn'],
    ['ff', 'spr', 'الرشاشات (صمام تحكم لكل دور)', 'yn'], ['ff', 'hose', 'صناديق الخراطيم في كل دور', 'yn'], ['ff', 'ext', 'الطفايات في كل دور', 'yn'],
    ['ff', 'avs', 'محطات صمام الإنذار', 'n'], ['ff', 'fdc', 'وصلات الدفاع المدني الخارجية', 'n'],
    ['pu', 'jockey', 'مضخة الجوكي', 'n'], ['pu', 'elec', 'المضخة الكهربائية الرئيسية', 'n'], ['pu', 'diesel', 'مضخة الديزل الاحتياطية', 'n'],
    ['pu', 'tank', 'خزان مياه الحريق', 'n'], ['pu', 'test', 'صمام الاختبار ومقياس التدفق', 'yn'],
    ['ge', 'gens', 'المولدات', 'n'], ['ge', 'ats', 'مفاتيح التحويل التلقائي ATS', 'n'], ['ge', 'fuel', 'خزان وقود رئيسي للمولدات', 'yn'],
    ['al', 'main', 'لوحة الإنذار الرئيسية', 'n'], ['al', 'sub', 'اللوحات الفرعية أو المكررة (Repeater)', 'n'], ['al', 'dact', 'جهاز الإرسال الآلي للدفاع المدني', 'yn']
  ];
  var LOCAL = { wet: 'كيميائي رطب', co2: 'CO2', fm200: 'FM200', novec: 'Novec', powder: 'بودرة', other: 'أخرى' };
  var LINKS = { el: 'إرجاع المصاعد للأرضي', hvac: 'إيقاف التكييف المركزي والتهوية', smoke: 'تشغيل مراوح سحب الدخان', press: 'تشغيل مراوح ضغط السلالم', gas: 'فصل غاز المطابخ' };
  var FEEDS = { pump: 'مضخة الحريق الكهربائية', el: 'المصاعد', emerg: 'إضاءة الطوارئ والإنذار' };
  var MODES = { auto: 'آلي', manual: 'يدوي', both: 'آلي ويدوي' };

  function cfg(hotelId) { var h = Db.get('Hotels', hotelId); return parse_(h && h.sf_cfg, null) || {}; }
  function has_(v) { return v !== null && v !== undefined && v !== '' && Number(v) > 0; }
  function cnt_(v) { return has_(v) ? Math.min(50, Math.floor(Number(v))) : 0; }
  function no_(v) { return v !== null && v !== undefined && v !== '' && Number(v) === 0; }   // غير موجود صراحةً (لا «لا أعلم»)
  function floors_(hotelId) { return Db.all('Floors', function (f) { return f.hotel_id === hotelId; }).sort(sortFloors_); }
  function nth_(base, i, n) { return n > 1 ? base + ' ' + (i + 1) : base; }
  function twKeys_(F) { var k = []; F.forEach(function (f) { var t = String(f.tower || ''); if (t && k.indexOf(t) === -1) k.push(t); }); return k.length ? k : ['']; }
  /** أدوار الدرج: أدوار برجه والمشتركة بترتيب الهيكل، من دور إلى دور */
  function stairFloors_(F, tw, st) {
    var L = F.filter(function (f) { return !tw || String(f.tower || '') === tw || !String(f.tower || ''); });
    var a = st.from ? L.map(function (f) { return f.floor_id; }).indexOf(st.from) : 0, b = st.to ? L.map(function (f) { return f.floor_id; }).indexOf(st.to) : L.length - 1;
    if (a < 0) a = 0; if (b < 0) b = L.length - 1; if (a > b) { var x = a; a = b; b = x; }
    return L.slice(a, b + 1);
  }

  /** عدد السلالم التي تخدم كل دور: {floor_id: n} */
  function stairsPer_(F, eg) {
    var nS = {}, multi = twKeys_(F).length > 1;
    Object.keys((eg || {}).stairs || {}).forEach(function (tw) { (eg.stairs[tw] || []).forEach(function (st) { stairFloors_(F, multi ? tw : '', st).forEach(function (f) { nS[f.floor_id] = (nS[f.floor_id] || 0) + 1; }); }); });
    return nS;
  }
  var PANEL_ = { co2: 1, fm200: 1, novec: 1 };   // أنظمة موضعية لها لوحة تحكم وإطلاق خاصة افتراضياً
  function hasPanel_(l) { return l.panel === null || l.panel === undefined || l.panel === '' ? !!PANEL_[l.kind] : !!Number(l.panel); }
  function panelName_(l) { return 'لوحة التحكم والإطلاق · ' + String(l.place || '').trim(); }
  var EXT_TYPES_ = ['الغرف الفنية', 'المطبخ'];   // مرافق تتولد لها طفاية تلقائياً

  /** الوحدات المولّدة من التهيئة: [{auto, sys, name, floors, tier, grp, alt, crit}] */
  function build(hotelId, c) {
    c = c || cfg(hotelId);
    var F = floors_(hotelId), out = [], seen = {};
    function add(sys, key, name, floors, o) { o = o || {}; if (seen[key]) return; seen[key] = 1; out.push({ auto: key, sys: sys, name: name, floors: (floors || []).filter(String), tier: o.tier || '', grp: o.grp || '', alt: o.alt || '', crit: o.crit === 'weak' ? 'weak' : 'down' }); }
    var eg = c.eg, ff = c.ff, pu = c.pu, ge = c.ge, al = c.al, i, n;
    if (eg) {
      var multi = twKeys_(F).length > 1, nS = {}, lt0 = has_(eg.lt) ? cnt_(eg.lt) : 2, ltf = eg.ltf || {};
      Object.keys(eg.stairs || {}).forEach(function (tw) {
        (eg.stairs[tw] || []).forEach(function (st, si) {
          var sn = String(st.n || String.fromCharCode(65 + si)).trim(), lbl = 'سلم ' + sn + (multi && tw ? ' · ' + towerName_(tw) : ''), alt = tw + '|' + sn, SF = stairFloors_(F, multi ? tw : '', st);
          SF.forEach(function (f) { add('eg', 'eg:st:' + alt + ':' + f.floor_id, 'باب الحريق · ' + lbl + ' · ' + f.name, [f.floor_id], { grp: 'eg-f-' + f.floor_id, alt: alt }); });
          SF.forEach(function (f) { nS[f.floor_id] = (nS[f.floor_id] || 0) + 1; });
          add('eg', 'eg:stl:' + alt, 'كشافات الطوارئ · ' + lbl, SF.map(function (f) { return f.floor_id; }), { crit: 'weak' });
          if (Number(st.roof) === 1) add('eg', 'eg:roof:' + alt, 'باب السطح · ' + lbl, [], { crit: 'weak' });
        });
      });
      (eg.mag || []).forEach(function (m) { var pl = String(m.place || '').trim(); if (pl) add('eg', 'eg:mag:' + (m.floor || '') + ':' + pl, 'الباب المغناطيسي · ' + pl, m.floor ? [m.floor] : []); });
      n = cnt_(eg.exits); for (i = 0; i < n; i++) add('eg', 'eg:exit:' + i, nth_('المخرج النهائي', i, n), [], { grp: 'eg-exit', alt: 'x' + i });
      // لكل دور: كشافات الممر بعددها (افتراضي 2، ويختلف لدور)، ولافتات الخروج بعدد السلالم التي تخدمه؛ النقص والعطل يظهران في الفحص الدوري
      F.forEach(function (f) {
        var nl = has_(ltf[f.floor_id]) ? cnt_(ltf[f.floor_id]) : lt0, ns = nS[f.floor_id] || 0;
        if (nl) add('eg', 'eg:lt:' + f.floor_id, 'كشافات الطوارئ (' + nl + ') · ممر ' + floorLabel_(f), [f.floor_id], { crit: 'weak' });
        if (ns) add('eg', 'eg:sg:' + f.floor_id, 'لافتات الخروج (' + ns + ') · ' + floorLabel_(f), [f.floor_id], { crit: 'weak' });
      });
      if (has_(eg.press)) add('eg', 'eg:press', 'مراوح ضغط السلالم', [], { crit: 'weak' });
      // نقاط التجمع تُعرَّف مرافقَ في هيكل الفندق (نوع «نقاط التجمع»)
      var FI = {}; F.forEach(function (f) { FI[f.floor_id] = f; });
      Db.all('Rooms', function (r) { return r.hotel_id === hotelId && FI[r.floor_id] && String(r.ftype || '') === 'نقاط التجمع'; }).forEach(function (r) { add('eg', 'eg:asm:' + r.room_id, 'نقطة التجمع · ' + r.number, [r.floor_id], { crit: 'weak' }); });
    }
    if (ff) {
      var sPer = stairsPer_(F, eg), noSpr = ff.nospr || [], hsf = ff.hsf || {}, exf = ff.exf || {}, ex0 = has_(ff.ex) ? cnt_(ff.ex) : 2;
      F.forEach(function (f) {
        if (has_(ff.spr) && noSpr.indexOf(f.floor_id) === -1) add('ff', 'ff:cv:' + f.floor_id, 'صمام التحكم والرشاشات · ' + floorLabel_(f), [f.floor_id]);
        // الخراطيم بعدد السلالم التي تخدم الدور (الصندوق عند السلم)، والطفايات بعدد الممر؛ ولكل دور عدده إن اختلف
        var nh = has_(hsf[f.floor_id]) ? cnt_(hsf[f.floor_id]) : (sPer[f.floor_id] || 1), ne = has_(exf[f.floor_id]) ? cnt_(exf[f.floor_id]) : ex0;
        if (has_(ff.hose) && nh) add('ff', 'ff:hs:' + f.floor_id, 'صناديق الخراطيم (' + nh + ') · ' + floorLabel_(f), [f.floor_id], { crit: 'weak' });
        if (has_(ff.ext) && ne) add('ff', 'ff:ex:' + f.floor_id, 'الطفايات (' + ne + ') · ممر ' + floorLabel_(f), [f.floor_id], { crit: 'weak' });
      });
      if (has_(ff.ext)) {
        var FX = {}; F.forEach(function (f) { FX[f.floor_id] = f; });
        Db.all('Rooms', function (r) { return r.hotel_id === hotelId && FX[r.floor_id] && EXT_TYPES_.indexOf(String(r.ftype || '')) !== -1; }).forEach(function (r) { add('ff', 'ff:exr:' + r.room_id, 'طفاية · ' + r.number, [r.floor_id], { crit: 'weak' }); });
      }
      n = cnt_(ff.avs); for (i = 0; i < n; i++) add('ff', 'ff:avs:' + i, nth_('محطة صمام الإنذار', i, n), []);
      n = cnt_(ff.fdc); for (i = 0; i < n; i++) add('ff', 'ff:fdc:' + i, nth_('وصلة الدفاع المدني', i, n), [], { crit: 'weak' });
      (ff.local || []).forEach(function (l) { var pl = String(l.place || '').trim(); if (!pl || !LOCAL[l.kind]) return; var lk = l.kind + ':' + (l.floor || '') + ':' + pl, tr = l.kind === 'wet' ? 2 : '';
        add('ff', 'ff:loc:' + lk, localName_(l), l.floor ? [l.floor] : [], { tier: tr });
        if (hasPanel_(l)) add('ff', 'ff:lp:' + lk, panelName_(l), l.floor ? [l.floor] : [], { tier: tr }); });
    }
    if (pu) {
      n = cnt_(pu.jockey); for (i = 0; i < n; i++) add('pu', 'pu:jk:' + i, nth_('مضخة الجوكي', i, n), [], { crit: 'weak' });
      n = cnt_(pu.elec); for (i = 0; i < n; i++) { add('pu', 'pu:el:' + i, nth_('المضخة الكهربائية', i, n), [], { grp: 'pu-main', alt: 'e' + i }); add('pu', 'pu:elc:' + i, nth_('لوحة تحكم المضخة الكهربائية', i, n), [], { grp: 'pu-main', alt: 'e' + i }); }
      n = cnt_(pu.diesel); for (i = 0; i < n; i++) { add('pu', 'pu:ds:' + i, nth_('مضخة الديزل', i, n), [], { grp: 'pu-main', alt: 'd' + i }); add('pu', 'pu:dsc:' + i, nth_('لوحة تحكم مضخة الديزل', i, n), [], { grp: 'pu-main', alt: 'd' + i }); add('pu', 'pu:dsf:' + i, nth_('خزان وقود مضخة الديزل', i, n), [], { grp: 'pu-main', alt: 'd' + i }); }
      n = cnt_(pu.tank); for (i = 0; i < n; i++) add('pu', 'pu:tk:' + i, nth_('خزان مياه الحريق', i, n), [], { grp: 'pu-tank', alt: 't' + i });
    }
    if (ge) {
      n = cnt_(ge.gens); for (i = 0; i < n; i++) { add('ge', 'ge:g:' + i, nth_('المولد', i, n), [], { grp: 'ge', alt: 'g' + i }); add('ge', 'ge:b:' + i, nth_('بطاريات وشاحن المولد', i, n), [], { grp: 'ge', alt: 'g' + i }); }
      n = cnt_(ge.ats); for (i = 0; i < n; i++) add('ge', 'ge:ats:' + i, nth_('مفتاح التحويل التلقائي ATS', i, n), [], {});
      if (has_(ge.fuel)) add('ge', 'ge:fuel', 'خزان وقود المولدات', []);
    }
    if (al) {
      var TW = twKeys_(F);
      if (TW.length > 1 && al.mainTw) {
        // لوحة لكل برج تخدم أدواره، والأدوار المشتركة للوحة البرج المختار (al.shared، الافتراضي الأول)
        var sh = TW.indexOf(al.shared) !== -1 ? al.shared : TW[0];
        TW.forEach(function (tw) { var m = has_(al.mainTw[tw]) ? cnt_(al.mainTw[tw]) : 0, fl = F.filter(function (f) { var t = String(f.tower || ''); return t === tw || (!t && tw === sh); }).map(function (f) { return f.floor_id; });
          for (i = 0; i < m; i++) add('al', 'al:main:' + tw + ':' + i, nth_('لوحة الإنذار', i, m) + ' · ' + towerName_(tw), fl); });
      } else { n = cnt_(al.main); for (i = 0; i < n; i++) add('al', 'al:main:' + i, nth_('لوحة الإنذار الرئيسية', i, n), []); }
      n = cnt_(al.sub); for (i = 0; i < n; i++) add('al', 'al:sub:' + i, nth_('اللوحة الفرعية', i, n), [], { crit: 'weak' });
      if (has_(al.dact)) add('al', 'al:dact', 'جهاز الإرسال للدفاع المدني', []);
      if (al.zones === 'floor') F.forEach(function (f) { add('al', 'al:z:' + f.floor_id, 'زون الإنذار · ' + floorLabel_(f), [f.floor_id]); });
      else if (Array.isArray(al.zones)) al.zones.forEach(function (z, zi) { var zn = String(z.n || '').trim(); if (zn) add('al', 'al:zc:' + zn, 'زون ' + zn, (z.floors || []).filter(String)); });
    }
    return out;
  }
  function localName_(l) { return 'إطفاء ' + LOCAL[l.kind] + ' · ' + String(l.place || '').trim(); }

  /** بنود الفحص الدوري لكل نظام حسب تكوين الفندق: [{t, fx}] (fx: المتابعة تُفتح على نظام ووحدة أخرى) */
  function items(hotelId, c) {
    c = c || cfg(hotelId);
    var o = {}, drop = {
      pu: function (t) { return no_((c.pu || {}).diesel) && /الديزل|الوقود والزيت/.test(t); },
      ge: function (t) { return no_((c.ge || {}).ats) && /ATS/.test(t); },
      al: function (t) { return no_((c.al || {}).dact) && /الإرسال الآلي/.test(t); },
      ff: function (t) { var f = c.ff || {};
        return (c.ff && /المطابخ|المطبخ/.test(t)) || (no_(f.spr) && /الرشاشات/.test(t)) || (no_(f.hose) && /الخراطيم/.test(t)) ||
          (no_(f.ext) && /الطفايات/.test(t)) || (no_(f.fdc) && /وصلات الدفاع المدني/.test(t)) || (no_(f.avs) && /صمامات الإنذار/.test(t)); }
    };
    ORDER.forEach(function (k) { o[k] = ITEMS[k].filter(function (t) { return !(drop[k] && drop[k](t)); }).map(function (t) { return { t: t }; }); });
    if (c.pu && has_(c.pu.test)) o.pu.push({ t: 'صمام الاختبار ومقياس التدفق' });
    if (c.eg && has_(c.eg.press)) o.eg.push({ t: 'مراوح ضغط السلالم تعمل وتُشغَّل بالإنذار' });
    if (c.al) {
      (c.al.links || []).forEach(function (k) { if (LINKS[k]) o.al.push({ t: 'رابط الإنذار: ' + LINKS[k] }); });
      ((c.eg || {}).mag || []).forEach(function (m) { var pl = String(m.place || '').trim(); if (pl) o.al.push({ t: 'فتح الباب المغناطيسي «' + pl + '» عند الإنذار', fx: { sys: 'eg', equip: 'الباب المغناطيسي · ' + pl, sev: 'cr' } }); });
    }
    ((c.ff || {}).local || []).forEach(function (l) {
      if (!String(l.place || '').trim() || !LOCAL[l.kind]) return; var nm = localName_(l), fx = { sys: 'ff', equip: nm, sev: 'md' };
      o.ff.push({ t: nm + ': الأسطوانات والضغط والفوهات', fx: fx });
      if (l.kind === 'wet') o.ff.push({ t: nm + ': وصلات الانصهار والتشغيل اليدوي وفصل الغاز', fx: fx }, { t: nm + ': نظافة الشفاط والمجاري من الدهون', fx: fx });
      else if (l.kind === 'co2') o.ff.push({ t: nm + ': الوضع آلي غير معزول، وزر الإيقاف ولافتات التحذير', fx: { sys: 'ff', equip: nm, sev: 'cr' } });
      else o.ff.push({ t: nm + ': الكواشف والتشغيل وإحكام الغرفة', fx: fx });
      if (hasPanel_(l)) { var pn = panelName_(l);
        o.ff.push({ t: pn + ': خالية من الأعطال، وزر الإيقاف (Abort) والإطلاق اليدوي', fx: { sys: 'ff', equip: pn, sev: 'cr' } });
        if (o.al && c.al) o.al.push({ t: 'إشارة «' + pn + '» تصل لوحة الإنذار' }); }
    });
    return o;
  }

  /** أسئلة «لا أعلم» للمسح الأولي للمتعهد: [{k: 'pu.diesel', l, t}] */
  function asks(hotelId, c) {
    c = c || cfg(hotelId); var q = [];
    var mt = c.al && c.al.mainTw;
    FIELDS.forEach(function (f) { var s = c[f[0]]; if (mt && f[0] === 'al' && f[1] === 'main') return; if (s && (s[f[1]] === null || s[f[1]] === undefined || s[f[1]] === '')) q.push({ k: f[0] + '.' + f[1], sys: f[0], l: f[2], t: f[3] }); });
    if (mt) Object.keys(mt).forEach(function (tw) { if (!has_(mt[tw])) q.push({ k: 'al.mainTw.' + tw, sys: 'al', l: 'لوحات الإنذار الرئيسية · ' + towerName_(tw), t: 'n' }); });
    if (c.al && c.al.zones === null) q.push({ k: 'al.zones', sys: 'al', l: 'زونات الإنذار: زون لكل دور؟', t: 'yn' });
    return q;
  }

  /** تنظيف التهيئة الواردة من الإدارة */
  function clean_(hotelId, d) {
    var F = floors_(hotelId), ids = F.map(function (f) { return f.floor_id; }), out = {}, tws = twKeys_(F);
    function v(x, t) { if (x === null || x === undefined || x === '' || x === 'u') return null; var n = Number(x); if (isNaN(n) || n < 0) throw new Error('القيم أعداد من 0 فما فوق.'); return t === 'yn' ? (n ? 1 : 0) : Math.min(50, Math.floor(n)); }
    function fl(x) { return ids.indexOf(x) !== -1 ? x : ''; }
    ORDER.forEach(function (k) { if (d[k]) out[k] = {}; });
    FIELDS.forEach(function (f) { if (out[f[0]]) out[f[0]][f[1]] = v(d[f[0]][f[1]], f[3]); });
    if (out.eg) {
      out.eg.stairs = {};
      tws.forEach(function (tw) { var L = ((d.eg.stairs || {})[tw] || []).slice(0, 12); out.eg.stairs[tw] = L.map(function (st, i) { return { n: String(st.n || String.fromCharCode(65 + i)).trim().slice(0, 12), from: fl(st.from), to: fl(st.to), roof: Number(st.roof) ? 1 : 0 }; }); });
      out.eg.lt = v(d.eg.lt, 'n'); if (out.eg.lt === null) out.eg.lt = 2;
      out.eg.ltf = {}; Object.keys(d.eg.ltf || {}).forEach(function (k) { var x = v(d.eg.ltf[k], 'n'); if (fl(k) && x !== null && x !== out.eg.lt) out.eg.ltf[k] = x; });
      out.eg.mag = (d.eg.mag || []).slice(0, 60).map(function (m) { return { floor: fl(m.floor), place: String(m.place || '').trim().slice(0, 60) }; }).filter(function (m) { return m.place; });
    }
    function perFl(o, def) { var r = {}; Object.keys(o || {}).forEach(function (k) { var x = v(o[k], 'n'); if (fl(k) && x !== null && x !== def) r[k] = x; }); return r; }
    if (out.ff) {
      out.ff.local = (d.ff.local || []).slice(0, 40).map(function (l) { var k = LOCAL[l.kind] ? l.kind : 'other', pn = l.panel === null || l.panel === undefined || l.panel === '' ? (PANEL_[k] ? 1 : 0) : (Number(l.panel) ? 1 : 0); return { kind: k, floor: fl(l.floor), place: String(l.place || '').trim().slice(0, 60), cyl: v(l.cyl, 'n'), mode: MODES[l.mode] ? l.mode : 'both', panel: pn }; }).filter(function (l) { return l.place; });
      out.ff.nospr = (d.ff.nospr || []).map(fl).filter(String);
      out.ff.hsf = perFl(d.ff.hsf, undefined);
      out.ff.ex = v(d.ff.ex, 'n'); if (out.ff.ex === null) out.ff.ex = 2;
      out.ff.exf = perFl(d.ff.exf, out.ff.ex);
    }
    if (out.al) {
      var z = d.al.zones;
      out.al.zones = z === 'floor' || z === 'none' ? z : Array.isArray(z) ? z.slice(0, 80).map(function (x) { return { n: String(x.n || '').trim().slice(0, 30), floors: (x.floors || []).map(fl).filter(String) }; }).filter(function (x) { return x.n; }) : null;
      out.al.links = (d.al.links || []).filter(function (k) { return LINKS[k]; });
      if (tws.length > 1 && d.al.mainTw) {
        out.al.mainTw = {}; var sum = 0, unk = false;
        tws.forEach(function (tw) { var x = v(d.al.mainTw[tw], 'n'); out.al.mainTw[tw] = x; if (x === null) unk = true; else sum += x; });
        out.al.main = unk ? null : sum; out.al.shared = tws.indexOf(d.al.shared) !== -1 ? d.al.shared : tws[0];
      }
    }
    if (out.ge) out.ge.feeds = (d.ge.feeds || []).filter(function (k) { return FEEDS[k]; });
    return out;
  }

  /** حفظ التهيئة وتوليد الوحدات: الوحدة نفسها تبقى بمعرّفها، والجديدة تُضاف، وما لم يعد في التكوين يُعطَّل. كتابتان فقط. */
  function applyCfg(hotelId, d, by) {
    var c = clean_(hotelId, d || {}), prev = cfg(hotelId);
    c.conf = prev.conf || {};
    if (by && by.survey) Object.keys(by.survey).forEach(function (k) { c.conf[k] = { by: by.name, at: Date.now() }; });
    Db.update('Hotels', hotelId, { sf_cfg: JSON.stringify(c) });
    return regen_(hotelId, c);
  }
  function regen_(hotelId, c) {
    var gen = build(hotelId, c), byKey = {}, all = Db.all('SafetyUnits'), keep = [], add = [], stats = { added: 0, kept: 0, removed: 0 }, mx = {};
    gen.forEach(function (g, i) { g.sort = i + 1; byKey[g.auto] = g; });
    all.forEach(function (u) {
      var r = {}; Object.keys(u).forEach(function (k) { r[k] = u[k]; });
      if (u.hotel_id === hotelId && u.auto) {
        var g = byKey[u.auto];
        if (g) { delete byKey[u.auto]; r.sys = g.sys; r.name = g.name; r.floors = g.floors.join(','); r.grp = g.grp; r.alt = g.alt; r.crit = g.crit; r.sort = g.sort; if (String(r.active).toUpperCase() === 'FALSE') r.active = true; if (!r.tier || g.tier) r.tier = g.tier; stats.kept++; }
        else if (String(u.active).toUpperCase() !== 'FALSE') { r.active = false; stats.removed++; }
      }
      keep.push(r);
    });
    Object.keys(byKey).forEach(function (k) { var g = byKey[k]; add.push({ hotel_id: hotelId, sys: g.sys, name: g.name, floors: g.floors.join(','), tier: g.tier, active: true, notes: '', sort: g.sort, auto: g.auto, grp: g.grp, alt: g.alt, crit: g.crit }); });
    stats.added = add.length;
    if (add.length) Db.insertMany('SafetyUnits', add);
    if (stats.kept || stats.removed) Db.rewrite('SafetyUnits', keep.concat(add));
    return stats;
  }
  /** المسح الأولي: إجابات المتعهد على «لا أعلم» */
  function answer(hotelId, ans, byName) {
    var c = cfg(hotelId); if (!Object.keys(c).length) throw new Error('لم تُهيأ أنظمة السلامة لهذا الفندق بعد.');
    var q = asks(hotelId, c), done = {};
    q.forEach(function (x) {
      if (!(x.k in (ans || {}))) return; var a = ans[x.k]; if (a === null || a === '' || a === undefined) return;
      var p = x.k.split('.');
      if (x.k === 'al.zones') c.al.zones = Number(a) ? 'floor' : 'none';
      else { var n = Number(a); if (isNaN(n) || n < 0) throw new Error('أدخل عدداً صحيحاً (0 = غير موجود).'); var vv = x.t === 'yn' ? (n ? 1 : 0) : Math.min(50, Math.floor(n)); if (p.length === 3) c[p[0]][p[1]][p[2]] = vv; else c[p[0]][p[1]] = vv; }
      done[x.k] = 1;
    });
    if (!Object.keys(done).length) throw new Error('أجب عن بند واحد على الأقل.');
    c.conf = c.conf || {}; Object.keys(done).forEach(function (k) { c.conf[k] = { by: byName, at: Date.now(), con: 1 }; });
    Db.update('Hotels', hotelId, { sf_cfg: JSON.stringify(c) });
    return { n: Object.keys(done).length, units: regen_(hotelId, c) };
  }
  /** ما يحتاجه الإقلاع عن الفندق: البنود والتكوين وأسئلة المسح والترابط (المولد يغذي مضخة وحيدة بلا ديزل) */
  function hotelMeta(hotelId) {
    var c = cfg(hotelId), it = items(hotelId, c), o = {};
    ORDER.forEach(function (k) { o[k] = it[k].map(function (x) { return x.t; }); });
    var ge2pu = !!(c.ge && (c.ge.feeds || []).indexOf('pump') !== -1 && has_((c.pu || {}).elec) && !has_((c.pu || {}).diesel));
    return { items: o, cfg: c, asks: asks(hotelId, c), ge2pu: ge2pu, set: !!Object.keys(c).filter(function (k) { return k !== 'conf'; }).length };
  }

  return { ORDER: ORDER, SYS: SYS, SEV: SEV, ITEMS: ITEMS, TIERS: TIERS, isSys: isSys, sysName: sysName, units: units, servesFloor: servesFloor, tierOf: tierOf,
    tierWeights: tierWeights, respTarget: respTarget, pmPlan: pmPlan, meta: meta, saveUnit: saveUnit, copyPerFloor: copyPerFloor,
    FIELDS: FIELDS, LOCAL: LOCAL, LINKS: LINKS, FEEDS: FEEDS, MODES: MODES, cfg: cfg, build: build, items: items, asks: asks, applyCfg: applyCfg, answer: answer, hotelMeta: hotelMeta };
})();
