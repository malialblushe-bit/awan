/**
 * Schema.js — أعوان: المصدر الوحيد لتعريف الجداول.
 * ملف بيانات واحد. أي تعديل على الجداول هنا ثم "مزامنة الهيكل" من قائمة أعوان.
 * كل عمود: [الاسم، الوصف].
 */

var SCHEMA_VERSION = 60;

/** رابط تطبيق الويب الثابت (يُملأ بعد أول نشر) */
var WEB_URL = 'https://script.google.com/macros/s/AKfycby6A1m7aPlKq-uEogP5nm42tBLkohPMWvv7dJjunFZ7kIuvGQWExF-ylflk0JsN7YCtZA/exec';

var SCHEMA = [
  { name: 'Settings', cols: [['key', 'المفتاح'], ['value', 'القيمة'], ['note', 'الوصف']] },

  { name: 'Hotels', cols: [
    ['hotel_id', 'المعرّف'], ['code', 'رمز الفندق (يظهر في الباركود)'], ['name', 'الاسم'], ['city', 'المدينة'],
    ['towers', 'الأبراج (مفصولة بفاصلة، فارغ إن لم توجد)'],
    ['engineer_ids', 'المهندسون (معرّفات مفصولة بفاصلة)'], ['active', 'نشط'], ['created_at', 'تاريخ الإنشاء'],
    ['lat', 'خط العرض (لتحقق الموقع)'], ['lng', 'خط الطول'], ['geo_radius', 'نطاق الموقع بالمتر'],
    ['geo_con', 'تحقق الموقع عند وصول المتعهد'], ['wa_carts', 'سعة منطقة النفايات (عربات)'],
    ['brand', 'هوية صفحات الفندق: nawazi = كحلي وبيج · warf = زيتي وبيج'],
    ['tg_chat', 'مجموعة تيليجرام لطلبات التكييف'], ['tg_code', 'رمز ربط المجموعة (مؤقت)'], ['tg_sf', 'مجموعة تيليجرام لبلاغات السلامة الحرجة'], ['tg_sf_code', 'رمز ربط مجموعة السلامة (مؤقت)'], ['ac_code', 'وحدات التكييف مضبوطة: الاختيار من القائمة فقط (1)'],
    ['kind', 'نوع الموقع: فارغ = فندق · laundry = مغسلة (شاحنات المياه فقط، بلا أدوار ولا غرف)'],
    ['sf_cfg', 'تهيئة أنظمة السلامة (JSON): مكوّنات كل نظام وأعدادها، فارغ = لا أعلم']] },

  { name: 'Floors', cols: [
    ['floor_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['name', 'اسم الدور أو المنطقة'],
    ['kind', 'rooms = دور غرف · service = دور خدمي'], ['sort', 'الترتيب'], ['tower', 'البرج (فارغ = مشترك)']] },

  { name: 'Rooms', cols: [
    ['room_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['floor_id', 'الدور'], ['number', 'رقم الغرفة أو اسم المرفق'],
    ['ac_units', 'وحدات التكييف (مفصولة بفاصلة)'], ['kind', 'room = غرفة · facility = مرفق'],
    ['ftype', 'نوع المرفق (لدورية المكافحة؛ الغرف: غرف النزلاء)'], ['area', 'المساحة م² (للمحلات التجارية)'], ['lease', 'قابل للتأجير (المحلات وصالات الطعام)']] },

  { name: 'Elevators', cols: [
    ['elev_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['name', 'الاسم'], ['active', 'نشط'],
    ['kind', 'نزلاء · خدمة · طوارئ · بضائع'], ['brand', 'الشركة المصنّعة'], ['capacity_kg', 'الحمولة (كجم)'],
    ['persons', 'عدد الأشخاص'], ['stops', 'عدد الوقفات'], ['floors_served', 'الأدوار المخدومة'],
    ['install_year', 'سنة التركيب'], ['serial', 'الرقم التسلسلي'], ['notes', 'ملاحظات'], ['tower', 'البرج']] },

  // السلامة (قرار صاحب المشروع 1 ديسمبر): الفندق ← النظام ← الوحدة، والموقع صفة للوحدة (أدوار متعددة)
  { name: 'SafetyUnits', cols: [
    ['unit_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['sys', 'النظام: al الإنذار · pu المضخات · ge المولدات · eg سبل الهروب · ff الإطفاء'],
    ['name', 'اسم الوحدة'], ['floors', 'الأدوار التي تخدمها (معرّفات مفصولة بفاصلة؛ فارغ = كل المبنى)'],
    ['tier', 'مستوى الأهمية 1–3 (فارغ = مستوى النظام)'], ['active', 'نشط'], ['notes', 'ملاحظات'], ['sort', 'الترتيب'],
    ['auto', 'مفتاح التوليد من «تهيئة النظام» (فارغ = وحدة أُضيفت يدوياً)'], ['grp', 'مجموعة البدائل: تتعطل حين تتعطل كل بدائلها'], ['alt', 'البديل داخل المجموعة'], ['crit', 'down = تعطّلها يعطّل النظام · weak = يضعفه']] },

  { name: 'Users', cols: [
    ['user_id', 'المعرّف'], ['name', 'الاسم'], ['role', 'admin · engineer · management · gm (مدير الفندق) · om (مدير التشغيل) · duty (المدير المناوب) · fo (مشرف المكاتب الأمامية) · supmgr (مدير الإشراف) · sup (مشرف ميداني)'],
    ['username', 'اسم الدخول'], ['email', 'البريد'], ['hotel_ids', 'الفنادق'],
    ['secret_hash', 'السر مشفّراً'], ['salt', 'الملح'], ['must_change', 'يغيّر السر عند الدخول'],
    ['failed', 'محاولات خاطئة'], ['locked_until', 'مقفل حتى'], ['lang', 'ar · en'], ['active', 'نشط'],
    ['temp_until', 'صلاحية كلمة المرور المؤقتة (72 ساعة)'], ['sent_at', 'آخر إرسال لبيانات الدخول بالبريد'], ['title', 'المسمى الوظيفي (اختياري؛ فارغ = وظيفة الدور) يظهر على أوامر العمل المطبوعة'], ['edit_log', 'سجل تعديل الدور والفنادق (JSON: [{at, by, before, after}])']] },

  { name: 'Contractors', cols: [
    ['con_id', 'المعرّف'], ['name', 'الاسم'], ['type', 'ac = تكييف · el = مصاعد · sf = سلامة · wa = نفايات · pc = مكافحة الآفات'],
    ['phone', 'الجوال'], ['contact', 'جهة الاتصال'], ['emails', 'البريد (أكثر من عنوان مفصولة بفاصلة)'],
    ['pin_hash', 'الرقم السري مشفّراً'], ['salt', 'الملح'],
    ['failed', 'محاولات خاطئة'], ['locked_until', 'مقفل حتى'], ['lang', 'ar · en'], ['active', 'نشط'],
    ['pin_sent_at', 'آخر إرسال للرقم السري بالبريد']] },

  { name: 'Contracts', cols: [
    ['contract_id', 'المعرّف'], ['con_id', 'المتعهد'], ['type', 'النوع'], ['hotel_ids', 'الفنادق'],
    ['elevator_ids', 'المصاعد المشمولة'], ['start', 'البداية'], ['end', 'النهاية'],
    ['alert_days', 'التنبيه قبل (يوم)'], ['resp_normal', 'الاستجابة: عادي (دقيقة)'],
    ['resp_urgent', 'الاستجابة: طارئ (دقيقة)'], ['pm_per_month', 'زيارات دورية في الشهر'],
    ['prev_contract_id', 'العقد السابق (عند التجديد)'], ['created_at', 'تاريخ الإنشاء'],
    ['prices', 'أسعار الخدمات في هذا العقد (JSON: الخدمة ← الريال)'], ['prices_from', 'الأسعار الحالية تسري من'], ['price_hist', 'الأسعار السابقة (JSON: [{until, prices}])'], ['services', 'خدمات التكييف في هذا العقد (JSON: [{ar,en}])'], ['wa_per_week', 'النفايات: مرات الرفع في الأسبوع'],
    ['lead_name', 'قائد الفريق (المصاعد): يستكمل التقرير'], ['lead_pin_hash', 'رقمه السري (مشفّر)'], ['lead_salt', 'الملح'],
    ['team', 'فنيو المتعهد (JSON: أسماء) يعرّفهم قائد الفريق'], ['season', 'المياه: تسعيرة المواسم (JSON: [{name, from, to, add: {الحجم: زيادة الريال}}])'],
    ['resp_cr', 'السلامة: الاستجابة للحرج (دقيقة)'], ['resp_md', 'السلامة: الاستجابة للمتوسط (دقيقة)'], ['resp_mn', 'السلامة: الاستجابة للبسيط (دقيقة)'], ['sf_pm', 'السلامة: زيارات الفحص الدوري في الشهر لكل نظام (JSON)'], ['sf_tiers', 'السلامة: أوزان مستويات الأهمية داخل الجاهزية (JSON {1,2,3})'],
    ['sla_repair', 'زمن الإصلاح المستهدف (دقيقة عمل فعلي)'], ['sla_rescue', 'المصاعد: زمن الإنقاذ (دقيقة)'], ['sla_pest', 'المكافحة: من بلاغ الإصابة إلى المعالجة (ساعة)'],
    ['cls_ex', 'تصنيف: ممتاز من'], ['cls_good', 'تصنيف: جيد من'], ['cls_ok', 'تصنيف: مقبول من'],
    ['value', 'قيمة العقد (ريال)'], ['pay_mode', 'طريقة السداد: sched · monthly · stmt'], ['pay_days', 'مهلة السداد (يوم)'], ['pay_plan', 'جدول الدفعات (JSON)'], ['measure_from', 'بداية القياس (فارغ = بداية العقد أو التشغيل الفعلي أيهما أحدث)']] },

  { name: 'Lists', cols: [
    ['item_id', 'المعرّف'], ['type', 'ac · el · all'],
    ['list', 'sym = الملاحظة · part = الجزء · cause = السبب · action = الخدمة المقدمة · parts = قطع · leave = سبب المغادرة · reject = سبب الرفض · pest = الآفة · ftype = نوع المرفق · material = مادة المكافحة'],
    ['ar', 'العربية'], ['en', 'English'], ['status', 'active · pending · merged · rejected'],
    ['merged_into', 'دُمج في'], ['created_by', 'أضافه'], ['sort', 'الترتيب'], ['orig', 'النص الأصلي قبل إعادة الصياغة'], ['price', 'السعر بالريال (لخدمات الإجراء)']] },

  { name: 'Thresholds', cols: [
    ['type', 'نوع المتعهد'], ['kpi', 'resp · ready · info · sat'],
    ['full', 'حد كامل النقاط'], ['half', 'حد نصف النقاط'], ['weight', 'الوزن ٪']] },

  { name: 'WorkOrders', cols: [
    ['wo_id', 'رقم العملية'], ['hotel_id', 'الفندق'], ['type', 'ac · el · sf · pj'], ['sys', 'السلامة: النظام'], ['sev', 'السلامة: التصنيف cr حرج · md متوسط · mn بسيط'], ['witness_by', 'حضر اختبار التشغيل'], ['witness_at', 'وقت حضور الاختبار'],
    ['kind', 'corrective · periodic · diag · report'], ['source', 'requester · engineer · contractor'],
    ['con_id', 'المتعهد'], ['status', 'الحالة'], ['priority', 'normal · high · urgent'],
    ['floor_id', 'الدور'], ['room', 'الغرفة أو المكان'], ['equip', 'المعدة أو المصعد'],
    ['symptom', 'العَرَض'], ['trapped', 'احتجاز'], ['requester', 'رافع الطلب'], ['description', 'الوصف'],
    ['photos', 'الصور (معرّفات Drive)'], ['report', 'التقرير (JSON)'],
    ['quote', 'عرض السعر'], ['decision', 'القرار'], ['decision_note', 'ملاحظة القرار'], ['stop_prev', 'ما قبل الإيقاف'], ['fixto', 'النتيجة الصحيحة عند الإعادة لتصحيح النتيجة'],
    ['reject_reason', 'سبب الرفض أو إعادة الفتح'], ['receipt', 'رقم الإيصال'], ['sat', 'رضا المهندس'],
    ['follow_of', 'متابعة للعملية'], ['visits', 'عدد الزيارات'], ['work_minutes', 'دقائق العمل الفعلي'],
    ['work_from', 'بداية العمل الجاري'], ['reopens', 'مرات إعادة الفتح'],
    ['created_at', 'وقت الرفع'], ['assigned_at', 'وقت الإسناد'], ['arrived_at', 'وقت الوصول'],
    ['rescued_at', 'وقت الإنقاذ'], ['submitted_at', 'وقت التسليم'], ['decided_at', 'وقت القرار'],
    ['paid_at', 'وقت السداد'], ['part_arrived_at', 'وقت وصول القطعة'], ['closed_at', 'وقت الإغلاق'], ['matched_by', 'طابقها'], ['matched_role', 'دوره'],
    ['down_from', 'بداية التوقف'], ['down_to', 'نهاية التوقف'],
    ['rfq_at', 'آخر طلب عرض سعر بالبريد'], ['rfq_count', 'مرات طلب العرض'], ['quote_no', 'رقم عرض السعر'], ['quote_at', 'وقت وصول العرض'],
    ['pay_pending', 'أُذن بالإصلاح قبل السداد والسداد معلّق'], ['repair_date', 'موعد الإصلاح المتفق عليه'],
    ['tg_msg', 'رسالة تيليجرام'], ['claimed_by', 'استلمه (الفني)'], ['claimed_at', 'وقت الاستلام'], ['tg_uid', 'معرّف الفني في تيليجرام'], ['tg_reminded', 'نُبّه لعدم الاستلام'],
    ['att', 'التقارير الفنية للمتعهد (ملفات Drive)'], ['lead_at', 'وقت إنهاء الفني وإرساله لقائد الفريق'],
     ['acts', 'أمر عمل المشروع: النطاق نشاطاً نشاطاً (JSON: {pk: {الحزمة: معيارها}, a: [{p, n, c, d}]})'],
     ['req_title', 'وظيفة طالب أمر العمل'], ['terms', 'شروط العمل في الفندق (JSON: قائمة نصوص)'], ['supply', 'توريد المواد: con المنفذ · own نحن · mix مشترك'], ['mats', 'المواد (JSON: [{n, s, q, by}])'], ['tools', 'الأدوات والمعدات (JSON: [{n, by}])'], ['docs', 'المستندات المرجعية (JSON: [{f, n, t, v, at}])'], ['accepted_at', 'استلام المنفذ لأمر العمل'], ['accepted_by', 'من استلم (المنفذ أو «ورقياً» باسم المهندس)'], ['mod', 'طلب تعديل قبل الاستلام (JSON: {req, at, reply, rat})'], ['issued_by', 'مُصدِر أمر العمل'], ['issued_title', 'وظيفة مُصدِر أمر العمل']] },

  { name: 'WOLog', cols: [
    ['log_id', 'المعرّف'], ['wo_id', 'العملية'], ['at', 'الوقت'], ['actor', 'الفاعل'],
    ['action', 'الإجراء'], ['from', 'من حالة'], ['to', 'إلى حالة'], ['note', 'ملاحظة']] },

  { name: 'Arrivals', cols: [
    ['arrival_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['con_id', 'المتعهد'], ['at', 'وقت الوصول'], ['left_at', 'وقت المغادرة (آخر طلب أُتم أو زر المغادرة)'], ['out', 'مغادرة بالزر (1)']] },

  { name: 'CorrectiveActions', cols: [
    ['ca_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['con_id', 'المتعهد'], ['wo_id', 'العملية (فارغ = إجراء مستقل)'],
    ['reason', 'السبب'], ['required', 'المطلوب من المتعهد'], ['due', 'الموعد'], ['status', 'open · responded · closed'],
    ['response', 'رد المتعهد'], ['photos', 'صور الرد'], ['by', 'أصدره'], ['created_at', 'وقت الإصدار'], ['responded_at', 'وقت الرد'],
    ['closed_at', 'وقت الإغلاق'], ['effective', 'فعّال؟ نعم · لا'], ['verify_note', 'ملاحظة التحقق'], ['rounds', 'مرات الإعادة'], ['log_id', 'معالجة المكافحة (إجراء على معالجة)']] },

  { name: 'Notes', cols: [
    ['note_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['service', 'ac · el · sf · wa · pc'], ['to', 'maint = مهندس الصيانة · sup = الإشراف'],
    ['wo_id', 'العملية (اختياري)'], ['text', 'الملاحظة'], ['by_id', 'المرسل'], ['by_name', 'اسم المرسل'], ['by_role', 'دوره'],
    ['created_at', 'وقت الإرسال'], ['seen_at', 'وقت الاطلاع'], ['seen_by', 'اطلع عليها']] },

  { name: 'WasteVisits', cols: [
    ['visit_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['con_id', 'متعهد النفايات'], ['by_id', 'سجّلها'], ['by_name', 'الاسم'], ['by_role', 'contractor · sup · supmgr'],
    ['at', 'الوقت (من الخادم)'], ['truck', 'حضرت الشاحنة؟ نعم · لا'], ['removed', 'رُحّلت النفايات؟ نعم · لا'], ['left_carts', 'العربات المتبقية'],
    ['washed', 'نُظّف وغُسل المكان؟ نعم · لا'], ['rating', 'مستوى النظافة من 5'], ['note', 'ملاحظة'], ['photos', 'الصور'],
    ['lat', 'خط العرض'], ['lng', 'خط الطول'], ['acc', 'دقة الموقع (م)'], ['dist', 'البعد عن الفندق (م)'],
    ['status', 'فارغ = معتمدة · rejected = مرفوضة (لم تحدث فعلاً)'], ['rej_by', 'رفضها'], ['rej_at', 'وقت الرفض'], ['rej_reason', 'سبب الرفض']] },

  { name: 'WaterLoads', cols: [
    ['load_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['con_id', 'متعهد المياه'], ['at', 'وقت التفريغ (من الخادم)'], ['driver', 'السائق'],
    ['size', 'الحجم (طن)'], ['receipt_no', 'رقم السند'], ['photos', 'صورة السند'], ['note', 'ملاحظة'],
    ['status', 'pending · approved · rejected'], ['dup', 'مكرر محتمل (رحلة خلال 20 دقيقة)'], ['match_by', 'طابقها'], ['match_role', 'دوره'],
    ['match_at', 'وقت المطابقة'], ['reason', 'سبب الرفض'], ['lat', 'خط العرض'], ['lng', 'خط الطول'], ['acc', 'دقة الموقع (م)'], ['dist', 'البعد عن الفندق (م)']] },

  { name: 'Tickets', cols: [
    ['ticket_id', 'المعرّف'], ['con_id', 'المتعهد'], ['hotel_id', 'الفندق (اختياري)'], ['type', 'suggest = اقتراح · opinion = رأي · complaint = شكوى'],
    ['topic', 'الموضوع'], ['wo_id', 'العملية (اختياري)'], ['text', 'النص'], ['photos', 'المرفقات'], ['by_name', 'رفعها'], ['created_at', 'وقت الرفع'],
    ['owner', 'المالك: engineer · supmgr · gm'], ['resp_due', 'موعد الإفادة (يوم عمل)'], ['close_due', 'موعد الإغلاق (يوما عمل)'],
    ['status', 'new · noted · closed · reopened'], ['owner_note', 'إفادة المالك'], ['owner_by', 'من أفاد'], ['owner_at', 'وقت الإفادة'],
    ['reply', 'الرد'], ['action', 'الخدمة المقدمة'], ['accepted', 'الشكوى: مقبولة · غير مقبولة'], ['closed_by', 'أغلقها'], ['closed_role', 'دوره'], ['closed_at', 'وقت الإغلاق'],
    ['sat', 'رضا المتعهد عن الرد: راضٍ · غير راضٍ'], ['sat_note', 'ملاحظته'], ['sat_at', 'وقت التقييم'], ['reopened', 'أُعيدت مرة']] },

  { name: 'Claims', cols: [
    ['claim_id', 'المعرّف'], ['contract_id', 'العقد'], ['con_id', 'المتعهد'], ['type', 'النوع'], ['item', 'البند (iN أو yyyy-MM)'], ['label', 'وصف البند'],
    ['due', 'الاستحقاق'], ['amount', 'مبلغ المطالبة'], ['expected', 'المتوقع (الجدول أو الكشف)'], ['invoice_no', 'رقم الفاتورة'], ['att', 'مرفق الفاتورة'],
    ['note', 'ملاحظة'], ['by_name', 'رفعها'], ['created_at', 'وقت الرفع'], ['status', 'submitted · approved · rejected · paid'], ['reason', 'سبب الرفض'],
    ['ok_by', 'اعتمدها'], ['ok_role', 'دوره'], ['ok_at', 'وقت الاعتماد'], ['paid_at', 'تاريخ السداد'], ['paid_ref', 'رقم الحوالة/الشيك'], ['paid_note', 'ملاحظة السداد'], ['paid_by', 'سجّله']] },

  { name: 'OrgEvals', cols: [
    ['oe_id', 'المعرّف'], ['con_id', 'المتعهد'], ['hotel_id', 'الفندق'], ['month', 'الشهر المقيَّم yyyy-MM'], ['scores', 'الدرجات (JSON: البند ← 1..5)'],
    ['note', 'ملاحظة'], ['by_name', 'قيّمها'], ['at', 'الوقت']] },

  { name: 'PestLogs', cols: [
    ['log_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['con_id', 'المتعهد'], ['zones', 'المناطق (معرّفات الغرف والمرافق)'],
    ['kind', 'spray = رش · inspect = فحص · trap = فحص مصيدة'], ['pests', 'الآفات المستهدفة'], ['material', 'المادة'],
    ['finding', 'none · light · medium · heavy'], ['trap_id', 'المصيدة'], ['note', 'ملاحظة'], ['photos', 'الصور'], ['by_name', 'الفني'],
    ['at', 'الوقت'], ['flags_closed', 'البلاغات المنجزة بها'],
    ['status', 'rejected = مرفوضة (لم تحدث فعلاً)'], ['rej_by', 'رفضها'], ['rej_at', 'وقت الرفض'], ['rej_reason', 'سبب الرفض'], ['rej_zones', 'المناطق المرفوضة (رفض جزئي)'], ['dup_zones', 'مناطق مكررة (عولجت في اليوم نفسه قبلها) لا تُحسب']] },

  { name: 'SupRatings', cols: [
    ['rating_id', 'المعرّف'], ['con_id', 'المتعهد'], ['hotel_id', 'الفندق'], ['month', 'الشهر yyyy-MM'], ['score', 'الرضا: 100 راضٍ · 50 مقبول · 0 غير راضٍ'],
    ['note', 'ملاحظة'], ['by_name', 'قيّمه'], ['at', 'الوقت']] },

  { name: 'PestMsgs', cols: [
    ['msg_id', 'المعرّف'], ['kind', 'case = حالة من الفني لقائد الفريق · tech = تقرير فني لمالك الخدمة'], ['hotel_id', 'الفندق'], ['con_id', 'المتعهد'],
    ['zones', 'المناطق'], ['ctype', 'نوع الحالة'], ['title', 'العنوان'], ['note', 'الملاحظة'], ['att', 'المرفقات'], ['by_name', 'المرسل'], ['created_at', 'الوقت'],
    ['status', 'open · done'], ['done_by', 'تعامل معها'], ['done_at', 'وقت التعامل'], ['reply', 'الرد']] },

  { name: 'ContractLog', cols: [
    ['log_id', 'المعرّف'], ['contract_id', 'العقد'], ['con_id', 'المتعهد'], ['kind', 'new إنشاء · terms الشروط · prices الأسعار · sla معايير القياس · pay السداد · season المواسم · lead القائد · delete حذف'],
    ['before', 'قبل (JSON)'], ['after', 'بعد (JSON)'], ['eff_from', 'يسري من'], ['reason', 'سبب التعديل'],
    ['by', 'المستخدم'], ['by_name', 'الاسم'], ['by_role', 'الوظيفة'], ['at', 'الوقت'], ['notified_at', 'أُشعر المتعهد'], ['notified_by', 'أشعره']] },
  { name: 'MonthCloses', cols: [
    ['close_id', 'المعرّف'], ['type', 'ac · pc · wt'], ['con_id', 'المتعهد'], ['hotel_id', 'الفندق'], ['month', 'الشهر (YYYY-MM)'], ['part', 'الجزء (للتقرير الكبير)'],
    ['data', 'لقطة التقرير (JSON مجزأ)'], ['issued_at', 'صدر'], ['updated_at', 'أُعيد (المياه: مطابقة بعد الإغلاق)'], ['added', 'رحلات أُضيفت بعد الإغلاق']] },

  // حالة المعدة (قرار صاحب المشروع 5 ديسمبر): إيقاف تشغيلي أو للصيانة الدورية للمصعد ووحدة السلامة، والسطر المفتوح = الحالة الآن، والكل سجل
  { name: 'UnitStops', cols: [
    ['stop_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['kind', 'el = مصعد · sf = وحدة سلامة'], ['unit', 'اسم المصعد أو الوحدة'],
    ['st', 'op = إيقاف تشغيلي · pm = صيانة دورية'], ['reason', 'السبب'], ['note', 'ملاحظة'], ['until_exp', 'موعد العودة المتوقع'],
    ['from_at', 'بدأ'], ['by', 'أوقفه'], ['to_at', 'عاد للعمل'], ['to_by', 'أعاده'], ['to_note', 'ملاحظة الإعادة']] },

  // جدول الزيارات الدورية (قرار صاحب المشروع 5 ديسمبر): يرفعه قائد فريق المتعهد أو مهندس الصيانة
  { name: 'PmPlans', cols: [
    ['plan_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['type', 'el · sf'], ['con_id', 'المتعهد'], ['day', 'التاريخ yyyy-MM-dd'],
    ['time', 'الوقت التقريبي'], ['units', 'المصاعد أو الأنظمة (مفصولة بـ «، »؛ فارغ = الكل)'], ['note', 'ملاحظة'],
    ['by', 'سجّله'], ['at', 'وقت التسجيل'], ['status', 'فارغ = قائم · cancelled']] },

  // عقود المحلات (قرار صاحب المشروع 16 ديسمبر): نحن المؤجر. Lease.js
  { name: 'Tenants', cols: [
    ['tenant_id', 'المعرّف'], ['name', 'المنشأة المستأجرة'], ['cr', 'السجل التجاري'], ['vat', 'الرقم الضريبي'], ['contact', 'ضابط الاتصال'],
    ['phone', 'جواله'], ['email', 'بريده (الدخول والإشعارات)'], ['user_id', 'حساب الدخول (Users، الدور tn)'], ['guide_ack', 'إقراره بدليل المؤجر JSON {الإصدار: الوقت}'], ['active', 'نشط'], ['created_at', 'أُنشئ'], ['created_by', 'أنشأه']] },
  { name: 'Leases', cols: [
    ['lease_id', 'المعرّف'], ['tenant_id', 'المستأجر'], ['hotel_id', 'الفندق'], ['units', 'المحلات JSON [{r: المرفق, a: النشاط}]'],
    ['start', 'البداية'], ['end', 'النهاية'], ['value', 'قيمة العقد (ريال)'], ['deposit', 'التأمين'],
    ['sched', 'جدول الدفعات JSON [{n, due, amt, paid, ref, pby, pat}]'], ['docs', 'النسخ الموقعة JSON [{v, id, at, by, note}] والأحدث المعتمدة'],
    ['status', 'فارغ = ساري · ended = منتهٍ'], ['end_note', 'ملاحظة الإنهاء'], ['legacy', 'عقد قائم (بدأ قبل إدخاله)'], ['mail', 'التنبيهات المرسلة JSON'],
    ['obl', 'التزامات الطرفين JSON [{i, p: us/tn, c: البند, t: النص, k: cont/due/once, due, every: أشهر, done}]'], ['log', 'السجل JSON'], ['created_at', 'أُنشئ'], ['created_by', 'أنشأه']] },
  { name: 'LsDefs', cols: [
    ['def_id', 'المعرّف'], ['kind', 'lic رخصة · act نشاط · hov بند المحضر · vio نوع مخالفة · rnd بند الجولة'], ['cat', 'فئة بند الجولة: ct تعاقدية · tc فنية · or تنظيمية'], ['clause', 'رقم الفقرة في دليل المؤجر'], ['ar', 'الاسم'], ['en', 'English'], ['issuer', 'الجهة المصدرة (الرخصة)'],
    ['general', 'رخصة عامة لكل نشاط'], ['lics', 'رخص النشاط المطلوبة (معرّفات)'], ['active', 'نشط']] },
  { name: 'LsLicenses', cols: [
    ['lic_id', 'المعرّف'], ['lease_id', 'العقد'], ['room_id', 'المحل (فارغ = رخصة عامة للعقد)'], ['def_id', 'نوع الرخصة'], ['number', 'رقمها'], ['expiry', 'تنتهي'],
    ['file', 'الملف'], ['status', 'ok = معتمدة · pending = رفعها المستأجر · rejected · old = سابقة'], ['note', 'ملاحظة'], ['by_name', 'رفعها'], ['by_role', 'دوره'], ['at', 'الوقت'],
    ['ok_by', 'اعتمدها'], ['ok_at', 'وقت الاعتماد'], ['warned', 'أُرسل تنبيه قرب الانتهاء'], ['exp_mailed', 'أُرسل تنبيه الانتهاء']] },
  { name: 'LsMsgs', cols: [
    ['msg_id', 'المعرّف'], ['lease_id', 'العقد'], ['room_id', 'المحل (من المستأجر ذي المحلات المتعددة)'], ['chan', 'tn = مع المستأجر · in = داخلي'], ['side', 'us = منا · tn = من المستأجر'], ['by_id', 'المرسل'], ['by_name', 'اسمه'], ['by_role', 'دوره'],
    ['text', 'النص'], ['files', 'المرفقات'], ['due', 'موعد الرد'], ['seen_at', 'اطّلع المستأجر'], ['reply_of', 'رد على'], ['at', 'الوقت'], ['done_at', 'أُغلقت (الداخلية)']] },
  { name: 'LsGuide', cols: [['guide_id', 'المعرّف'], ['v', 'الإصدار'], ['file', 'الملف'], ['note', 'ما تغيّر'], ['by_name', 'رفعه'], ['at', 'الوقت']] },
  { name: 'LsPermits', cols: [
    ['permit_id', 'المعرّف'], ['lease_id', 'العقد'], ['room_id', 'المحل'], ['title', 'العمل'], ['start', 'من'], ['end', 'إلى'], ['ex_name', 'المنفذ'], ['ex_phone', 'جواله'],
    ['acts', 'الأنشطة JSON [{n, d, c: معيار القبول, done, at, ph}]'], ['mats', 'المواد والمعدات JSON [{m, q}]'], ['files', 'المستندات'], ['note', 'ملاحظة المستأجر'],
    ['terms', 'شروط العمل JSON'], ['tfree', 'شرط آخر'], ['status', 'req · mod · rej · ok · work · hand · closed'], ['eng_note', 'ملاحظة المهندس'], ['eng_by', 'المهندس'], ['eng_at', 'وقت المراجعة'],
    ['acc_at', 'استلمه المستأجر'], ['hand_at', 'سلّمه'], ['close_at', 'أُغلق'], ['log', 'السجل JSON'], ['created_at', 'أُنشئ']] },
  { name: 'LsReports', cols: [
    ['rep_id', 'المعرّف'], ['lease_id', 'العقد'], ['kind', 'in استلام · out تسليم · now حالة حالية'], ['items', 'البنود JSON [{d, n, s: ok/bad/na, note, ph}]'], ['note', 'ملاحظة'],
    ['by_name', 'أعدّه'], ['by_role', 'دوره'], ['at', 'الوقت'], ['ack_at', 'أقرّ المستأجر']] },
  // الإجراءات التصحيحية للمرافق المؤجرة (كانت «المخالفات»؛ قرار صاحب المشروع 16 ديسمبر): الدرجة عند التصعيد فقط
  { name: 'LsViols', cols: [
    ['viol_id', 'المعرّف'], ['lease_id', 'العقد'], ['room_id', 'المرفق'], ['type', 'النوع'], ['level', 'التصعيد: فارغ · warn تنبيه · w1 إنذار أول · w2 إنذار ثانٍ'], ['clause', 'الفقرة'], ['note', 'الملاحظة'],
    ['photos', 'الصور'], ['status', 'draft مسودة من الجولة · open · verify بانتظار التحقق (الجوهري) · closed · void'], ['src', 'الجولة'], ['by_name', 'أصدره'], ['by_role', 'دوره'], ['at', 'الوقت'], ['sent_at', 'أُرسل'], ['seen_at', 'اطّلع المستأجر'], ['close_note', 'الإغلاق'],
    ['by_id', 'المُصدِر (مستخدم)'], ['impact', 'الأثر'], ['fix', 'التصحيح المطلوب'], ['due', 'المهلة'], ['major', 'جوهري'], ['fix_note', 'تأكيد المستأجر'], ['fix_ph', 'صورة التصحيح'], ['fix_at', 'وقت التأكيد'],
    ['ver_by', 'تحقق'], ['ver_at', 'وقت التحقق'], ['elog', 'السجل JSON [{at, by, role, act, lv, note}]']] },
  { name: 'LsRounds', cols: [
    ['round_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['cat', 'ct · tc · or'], ['month', 'الشهر'], ['res', 'النتائج JSON {المحل: {البند: {s, n, ph}}}'], ['by_name', 'أجراها'], ['by_role', 'دوره'], ['at', 'الوقت']] },

  { name: 'PcReports', cols: [
    ['report_id', 'المعرّف'], ['con_id', 'المتعهد'], ['hotel_id', 'الفندق'], ['month', 'الشهر yyyy-MM'], ['att', 'ملف التقرير'], ['by_name', 'رفعه'], ['at', 'الوقت']] },

  { name: 'PestFlags', cols: [
    ['flag_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['zone', 'المنطقة (غرفة أو مرفق)'], ['kind', 'ready = متاحة للرش · infest = بلاغ إصابة'],
    ['pests', 'الآفة'], ['note', 'ملاحظة'], ['photos', 'الصور'], ['by_id', 'المبلّغ'], ['by_name', 'اسمه'], ['created_at', 'وقت البلاغ'],
    ['status', 'open · done · cancelled'], ['done_at', 'وقت الإنجاز'], ['done_log', 'سجل المعالجة'],
    ['source', 'sup = الإشراف · req = باركود الطلبات · staff = مدير الفندق أو مشرف النظام']] },

  { name: 'Traps', cols: [
    ['trap_id', 'المعرّف'], ['hotel_id', 'الفندق'], ['zone', 'المنطقة'], ['label', 'رقم المصيدة'], ['kind', 'النوع'],
    ['placed_at', 'موعد الوضع'], ['every_days', 'الفحص كل (يوم)'], ['last_check', 'آخر فحص'], ['last_result', 'آخر نتيجة'],
    ['removed_at', 'موعد الرفع'], ['status', 'active · removed'], ['by_name', 'وضعها']] },

  { name: 'PestSchedule', cols: [
    ['key', 'الفندق|نوع المرفق'], ['hotel_id', 'الفندق'], ['ftype', 'نوع المرفق'], ['every_days', 'الرش كل (يوم)'],
    ['per_month', 'مرات في الشهر عند الإتاحة (غرف النزلاء): الرش عند «متاحة للرش» والتعثر بنهاية الشهر'],
    ['from', 'تسري القيمة الحالية من شهر (yyyy-MM)'], ['hist', 'القيم السابقة [{until: آخر شهر سرت فيه, every_days, per_month, by, at}]']] },

  { name: 'Evaluations', cols: [
    ['eval_id', 'المعرّف'], ['con_id', 'المتعهد'], ['type', 'النوع'], ['hotel_ids', 'الفنادق'], ['from', 'من'], ['to', 'إلى'],
    ['data', 'المؤشرات (JSON)'], ['score', 'الدرجة'], ['decision', 'القرار'], ['note', 'الملاحظة'], ['by', 'أصدره'], ['by_role', 'دوره'], ['created_at', 'وقت الإصدار']] },

  { name: 'KpiSummary', cols: [
    ['key', 'المتعهد|الفندق|الشهر'], ['con_id', 'المتعهد'], ['hotel_id', 'الفندق'], ['month', 'الشهر'],
    ['data', 'الأرقام (JSON)'], ['updated_at', 'آخر تحديث']] }
];

// أرشيف العمليات: نفس أعمدة WorkOrders. تنتقل إليه ليلاً العمليات المغلقة منذ أكثر من ARCHIVE_DAYS، فيبقى الجدول النشط صغيراً
var ARCHIVE_DAYS = 60;
SCHEMA.push({ name: 'WorkOrdersArchive', cols: tableDef('WorkOrders').cols.slice() });

/** الحالات الثماني (كما يراها المهندس). المتعهد يرى decision و pay معاً "قيد المراجعة" */
var STATUS = {
  assigned: 'مُسند',
  in_progress: 'قيد التنفيذ',
  quote: 'بانتظار عرض السعر',
  lead: 'بانتظار تقرير قائد الفريق',
  decision: 'بانتظار قرار المهندس',
  pay: 'بانتظار الاعتماد والسداد',
  parts: 'معلّق بانتظار قطعة',
  matching: 'بانتظار المطابقة',
  closed: 'مغلق',
  rejected: 'مرفوض'
};

var ID_PREFIX = {
  Hotels: 'HTL', Floors: 'FLR', Rooms: 'RM', Elevators: 'ELV', SafetyUnits: 'SFU', Users: 'USR', Contractors: 'CON',
  Contracts: 'CTR', Lists: 'LST', WorkOrders: 'AWN', WOLog: 'LOG', Arrivals: 'ARV', CorrectiveActions: 'CA', Notes: 'NT',
  WasteVisits: 'WV', WaterLoads: 'WL', PestLogs: 'PL', PestFlags: 'PF', Traps: 'TR', Evaluations: 'EV', Tickets: 'TK', OrgEvals: 'OE', Claims: 'CLM', SupRatings: 'SR', PcReports: 'PR', PestMsgs: 'PM', ContractLog: 'CL', UnitStops: 'US', PmPlans: 'PP', MonthCloses: 'MC', Tenants: 'TN', Leases: 'LS', LsDefs: 'LD', LsLicenses: 'LL', LsMsgs: 'LM', LsGuide: 'LG', LsPermits: 'PW', LsReports: 'HR', LsViols: 'VL', LsRounds: 'RD'
};

function tableDef(name) {
  for (var i = 0; i < SCHEMA.length; i++) if (SCHEMA[i].name === name) return SCHEMA[i];
  throw new Error('جدول غير معرّف: ' + name);
}

var SEED_SETTINGS = [
  ['timezone', 'Asia/Riyadh', 'المنطقة الزمنية'],
  ['repeat_window_days', 30, 'نافذة العطل المتكرر (يوم)'],
  ['chronic_count', 2, 'المعدة مزمنة بعد هذا العدد من الأعطال خلال 90 يوماً'],
  ['session_hours', 6, 'مدة الجلسة (ساعات)'],
  ['photos_folder_id', '', 'مجلد الصور في Drive (يُنشأ تلقائياً)'],
  ['geo_radius', 150, 'نطاق تحقق الموقع الافتراضي (متر)'],
  ['tg_remind_min', 10, 'تيليجرام: التنبيه إن لم يُستلم طلب التكييف خلال (دقيقة)']
];

/** [type, kpi, full, half, weight] — الاستجابة بالدقائق (الأقل أفضل)، والبقية نسب (الأعلى أفضل) */
/** المؤشرات الأربعة الثابتة لكل العقود (الاستجابة · الجاهزية · الرضا · موثوقية المعلومات)، وأوزانها لكل نوع */
var SEED_THRESHOLDS = ['ac', 'el', 'sf', 'wa', 'pc'].reduce(function (a, t) {
  return a.concat([[t, 'resp', 0, 0, 30], [t, 'ready', 0, 0, 30], [t, 'sat', 0, 0, 20], [t, 'info', 0, 0, 20]]);
}, []);

/** [type, list, ar, en] */
var SEED_LISTS = [
  ['ac', 'sym', 'لا يبرد', 'Not cooling'], ['ac', 'sym', 'تسريب ماء', 'Water leak'], ['ac', 'sym', 'صوت مرتفع', 'Loud noise'],
  ['ac', 'sym', 'لا يعمل', 'Not working'], ['ac', 'sym', 'رائحة غير طبيعية', 'Unusual smell'],
  ['ac', 'part', 'المروحة', 'Fan'], ['ac', 'part', 'الكباستر', 'Capacitor'], ['ac', 'part', 'خط التصريف', 'Drain line'],
  ['ac', 'part', 'الفلتر', 'Filter'], ['ac', 'part', 'الثرموستات', 'Thermostat'], ['ac', 'part', 'لوحة التحكم', 'Control board'],
  ['ac', 'part', 'الكمبروسر', 'Compressor'],
  ['ac', 'cause', 'اتساخ', 'Dirt'], ['ac', 'cause', 'انسداد', 'Blockage'], ['ac', 'cause', 'تآكل طبيعي', 'Normal wear'],
  ['ac', 'cause', 'سوء استخدام', 'Misuse'], ['ac', 'cause', 'مشكلة كهرباء', 'Electrical issue'], ['ac', 'cause', 'تركيب سابق', 'Previous installation'],
  ['ac', 'parts', 'جلدة', 'Gasket'], ['ac', 'parts', 'كباستر', 'Capacitor'], ['ac', 'parts', 'مروحة', 'Fan'],
  ['ac', 'parts', 'فلتر', 'Filter'], ['ac', 'parts', 'ريموت', 'Remote'],

  // خدمات متعهد التكييف (لكل خدمة سعرها، وتُجمع في الكشف الشهري)
  ['ac', 'action', 'تغيير جلبة دينمو داخلي', 'Indoor motor bushing replaced'], ['ac', 'action', 'تغيير بلور مروحة داخلي', 'Indoor fan blower replaced'],
  ['ac', 'action', 'تصليح صوت مكيف داخلي', 'Indoor unit noise repaired'], ['ac', 'action', 'تصليح صوت مكيف خارجي', 'Outdoor unit noise repaired'],
  ['ac', 'action', 'تركيب قريل', 'Grille replaced or serviced'], ['ac', 'action', 'تغيير ريموت', 'Remote replaced'], ['ac', 'action', 'تغيير مكان الريموت', 'Remote relocated'],
  ['ac', 'action', 'تغيير مبيلة كبير', 'Large capacitor replaced'], ['ac', 'action', 'تغيير مبيلة صغير', 'Small capacitor replaced'],
  ['ac', 'action', 'تصليح أسلاك محروقة', 'Burnt wiring repaired'], ['ac', 'action', 'إخراج زيت محروق', 'Burnt oil purged'],
  ['ac', 'action', 'تصليح تنسيم (لحام مواسير النحاس)', 'Copper pipe brazing'], ['ac', 'action', 'تصليح تسريب مويا داخلي', 'Indoor water leak repaired'],
  ['ac', 'action', 'تعبئة فريون 50%', 'Freon refill 50%'], ['ac', 'action', 'تعبئة فريون 60%', 'Freon refill 60%'], ['ac', 'action', 'تعبئة فريون 70%', 'Freon refill 70%'],
  ['ac', 'action', 'تعبئة فريون 80%', 'Freon refill 80%'], ['ac', 'action', 'تعبئة فريون 90%', 'Freon refill 90%'], ['ac', 'action', 'تعبئة فريون 100%', 'Freon refill 100%'],

  ['el', 'sym', 'متوقف', 'Stopped'], ['el', 'sym', 'توقف بين الأدوار', 'Stuck between floors'], ['el', 'sym', 'الباب لا يُغلق', 'Door not closing'],
  ['el', 'sym', 'صوت أو اهتزاز', 'Noise or vibration'], ['el', 'sym', 'الأزرار لا تستجيب', 'Buttons not responding'],
  ['el', 'part', 'قفل باب الدور', 'Landing door lock'], ['el', 'part', 'حساس الباب', 'Door sensor'], ['el', 'part', 'لوحة التحكم', 'Controller'],
  ['el', 'part', 'الماكينة', 'Machine'], ['el', 'part', 'الحبال', 'Ropes'], ['el', 'part', 'الأزرار', 'Buttons'],
  ['el', 'cause', 'تآكل طبيعي', 'Normal wear'], ['el', 'cause', 'ارتفاع الحرارة', 'Overheating'], ['el', 'cause', 'سوء استخدام', 'Misuse'],
  ['el', 'cause', 'مشكلة كهرباء', 'Electrical issue'], ['el', 'cause', 'ضبط غير صحيح', 'Incorrect adjustment'], ['el', 'cause', 'عوامل خارجية', 'External factors'],
  ['el', 'parts', 'حساس باب', 'Door sensor'], ['el', 'parts', 'زر استدعاء', 'Call button'], ['el', 'parts', 'لمبة كابينة', 'Car light'], ['el', 'parts', 'بكرة باب', 'Door roller'],
  ['el', 'action', 'ضبط', 'Adjusted'], ['el', 'action', 'تنظيف', 'Cleaning'], ['el', 'action', 'تشحيم', 'Lubricated'],
  ['el', 'action', 'استبدال قطعة', 'Part replaced'], ['el', 'action', 'إصلاح توصيلات كهربائية', 'Wiring repaired'], ['el', 'action', 'إعادة تشغيل', 'Restarted'],
  ['el', 'leave', 'بانتظار قطعة', 'Waiting for a part'], ['el', 'leave', 'يحتاج فريقاً إضافياً', 'Needs extra crew'], ['el', 'leave', 'انتهى وقت العمل', 'End of shift'],

  ['pc', 'pest', 'صراصير', 'Cockroaches'], ['pc', 'pest', 'نمل', 'Ants'], ['pc', 'pest', 'فئران وقوارض', 'Rodents'], ['pc', 'pest', 'بق الفراش', 'Bed bugs'],
  ['pc', 'pest', 'ذباب', 'Flies'], ['pc', 'pest', 'بعوض', 'Mosquitoes'], ['pc', 'pest', 'عناكب', 'Spiders'], ['pc', 'pest', 'نمل أبيض', 'Termites'], ['pc', 'pest', 'هاموش', 'Gnats'],
  ['pc', 'material', 'جل', 'Gel'], ['pc', 'material', 'رش سائل', 'Liquid spray'], ['pc', 'material', 'طعوم', 'Baits'], ['pc', 'material', 'بودرة', 'Dust'], ['pc', 'material', 'تبخير', 'Fumigation'],
  ['pc', 'ftype', 'غرف النزلاء', 'Guest rooms'], ['pc', 'ftype', 'الممرات', 'Corridors'], ['pc', 'ftype', 'المطبخ', 'Kitchen'], ['pc', 'ftype', 'المطعم', 'Restaurant'],
  ['pc', 'ftype', 'المخازن', 'Stores'], ['pc', 'ftype', 'مرمى النفايات', 'Waste area'], ['pc', 'ftype', 'الساحات الخارجية', 'Outdoor yards'],
  ['pc', 'ftype', 'دورات المياه العامة', 'Public restrooms'], ['pc', 'ftype', 'مرافق الموظفين', 'Staff areas'], ['pc', 'ftype', 'المكاتب', 'Offices'], ['pc', 'ftype', 'نقاط التجمع', 'Assembly points'], ['pc', 'ftype', 'الغرف الفنية', 'Technical rooms'], ['pc', 'ftype', 'المصليات', 'Prayer rooms'], ['pc', 'ftype', 'محلات تجارية', 'Retail shops'],

  // السلامة: الأعطال والقطع والإجراءات (قرار صاحب المشروع 1 ديسمبر)
  ['sf', 'sym', 'إنذار كاذب مستمر', 'Persistent false alarm'], ['sf', 'sym', 'عطل في لوحة الإنذار', 'Fire alarm panel fault'], ['sf', 'sym', 'كاشف لا يعمل', 'Detector not working'],
  ['sf', 'sym', 'المضخة لا تعمل', 'Pump not working'], ['sf', 'sym', 'انخفاض ضغط الشبكة', 'Low network pressure'], ['sf', 'sym', 'تسرب مياه من الشبكة', 'Water leak'],
  ['sf', 'sym', 'المولد لا يعمل', 'Generator not working'], ['sf', 'sym', 'كشاف طوارئ لا يعمل', 'Emergency light not working'], ['sf', 'sym', 'لافتة خروج لا تعمل', 'Exit sign not working'],
  ['sf', 'sym', 'باب طوارئ لا يُغلق', 'Fire door not closing'], ['sf', 'sym', 'طفاية ناقصة أو منتهية', 'Extinguisher missing or expired'],
  ['sf', 'part', 'كاشف دخان', 'Smoke detector'], ['sf', 'part', 'كاشف حرارة', 'Heat detector'], ['sf', 'part', 'بطارية لوحة الإنذار', 'Panel battery'], ['sf', 'part', 'لوحة الإنذار', 'Alarm panel'],
  ['sf', 'part', 'مفتاح ضغط', 'Pressure switch'], ['sf', 'part', 'صمام', 'Valve'], ['sf', 'part', 'بطارية المولد', 'Generator battery'], ['sf', 'part', 'مفتاح التحويل التلقائي', 'ATS'],
  ['sf', 'part', 'كشاف طوارئ', 'Emergency light'], ['sf', 'part', 'لافتة خروج', 'Exit sign'], ['sf', 'part', 'ذراع غلق الباب', 'Door closer'], ['sf', 'part', 'رأس رشاش', 'Sprinkler head'],
  ['sf', 'cause', 'تآكل طبيعي', 'Normal wear'], ['sf', 'cause', 'مشكلة كهرباء', 'Electrical issue'], ['sf', 'cause', 'غبار أو أتربة', 'Dust'], ['sf', 'cause', 'سوء استخدام', 'Misuse'], ['sf', 'cause', 'عوامل خارجية', 'External factors'],
  ['sf', 'parts', 'زيت', 'Oil'], ['sf', 'parts', 'فلتر', 'Filter'], ['sf', 'parts', 'سائل تبريد', 'Coolant'], ['sf', 'parts', 'لمبة', 'Lamp'], ['sf', 'parts', 'فيوز', 'Fuse'],
  ['sf', 'action', 'تنظيف', 'Cleaning'], ['sf', 'action', 'ضبط', 'Adjusted'], ['sf', 'action', 'استبدال قطعة', 'Part replaced'], ['sf', 'action', 'إصلاح توصيلات كهربائية', 'Wiring repaired'],
  ['sf', 'action', 'إعادة ضبط اللوحة', 'Panel reset'], ['sf', 'action', 'اختبار تشغيل', 'Operational test'], ['sf', 'action', 'إعادة تعبئة', 'Refilled'],
  ['sf', 'leave', 'بانتظار قطعة', 'Waiting for a part'], ['sf', 'leave', 'يحتاج فريقاً إضافياً', 'Needs extra crew'], ['sf', 'leave', 'انتهى وقت العمل', 'End of shift'],
  ['all', 'reject', 'صور غير واضحة', 'Unclear photos'], ['all', 'reject', 'تقرير ناقص', 'Incomplete report'],
  ['all', 'reject', 'رقم معدة خاطئ', 'Wrong equipment number'], ['all', 'reject', 'العمل غير مطابق', 'Work does not match'],
  ['all', 'reject', 'سبب غير مقنع', 'Unconvincing cause']
];
