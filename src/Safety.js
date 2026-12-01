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
      .map(function (u) { return { id: u.unit_id, sys: u.sys, name: String(u.name), floors: csv_(u.floors), tier: Number(u.tier) || SYS[u.sys].tier }; });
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
  function meta() { return { order: ORDER, sys: ORDER.map(function (k) { return { k: k, ar: SYS[k].ar, en: SYS[k].en, tier: SYS[k].tier, n: ITEMS[k].length }; }), items: ITEMS, sev: SEV }; }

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

  return { ORDER: ORDER, SYS: SYS, SEV: SEV, ITEMS: ITEMS, TIERS: TIERS, isSys: isSys, sysName: sysName, units: units, servesFloor: servesFloor, tierOf: tierOf,
    tierWeights: tierWeights, respTarget: respTarget, pmPlan: pmPlan, meta: meta, saveUnit: saveUnit, copyPerFloor: copyPerFloor };
})();
