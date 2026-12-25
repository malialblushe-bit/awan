/**
 * tests/run.js — فحص كود أعوان على محاكاة لخدمات Google (بدون إنترنت أو حساب).
 * التشغيل: node tests/run.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ───────── محاكاة خدمات Google ─────────
let idSeq = 0;
const newId = (p) => p + '_' + (++idSeq);
const files = {};      // id → Spreadsheet
const folders = {};    // id → Folder
const log = [];
const lockStat = { held: false, lockedReads: 0 }; // قراءات الورقة أثناء حمل القفل

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr: nr || 1, nc: nc || 1 }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = [];
      for (let j = 0; j < this.nc; j++) {
        const v = (this.sh.grid[this.r - 1 + i] || [])[this.c - 1 + j];
        row.push(v === undefined ? '' : v);
      }
      out.push(row);
    }
    return out;
  }
  setValues(v) {
    if (v.length !== this.nr || v[0].length !== this.nc) throw new Error(`setValues size mismatch: range ${this.nr}x${this.nc}, data ${v.length}x${v[0].length}`);
    v.forEach((row, i) => row.forEach((x, j) => {
      const R = this.r - 1 + i;
      this.sh.grid[R] = this.sh.grid[R] || [];
      this.sh.grid[R][this.c - 1 + j] = (typeof x === 'string' && x.charAt(0) === "'") ? x.slice(1) : x;
    }));
    this.sh.ss.writes++;
    return this;
  }
  setValue(x) { return this.setValues([[x]]); }
  clearContent() { return this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(''))); }
  getRow() { return this.r; }
  createTextFinder(text) {
    const self = this, t = String(text);
    const f = { matchEntireCell: () => f, findNext: () => {
      self.sh.ss.reads++;
      for (let i = 0; i < self.nr; i++) for (let j = 0; j < self.nc; j++) {
        const v = (self.sh.grid[self.r - 1 + i] || [])[self.c - 1 + j];
        if (v !== undefined && String(v) === t) return new Range(self.sh, self.r + i, self.c + j, 1, 1);
      }
      return null;
    } };
    return f;
  }
  setNotes() { return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setFontColor() { return this; }
}

class Sheet {
  constructor(ss, name) { this.ss = ss; this.name = name; this.grid = []; }
  getName() { return this.name; }
  getLastRow() {
    for (let i = this.grid.length - 1; i >= 0; i--) if ((this.grid[i] || []).some(v => v !== '' && v !== undefined)) return i + 1;
    return 0;
  }
  getMaxRows() { return Math.max(1000, this.grid.length); }
  getMaxColumns() { return Math.max(26, this.getLastColumn()); }
  getLastColumn() {
    let m = 0;
    this.grid.forEach(r => (r || []).forEach((v, j) => { if (v !== '' && v !== undefined) m = Math.max(m, j + 1); }));
    return m;
  }
  getRange(r, c, nr, nc) {
    if (r < 1 || c < 1 || nr === 0 || nc === 0) throw new Error(`bad range ${r},${c},${nr},${nc}`);
    this.ss.reads++; if (lockStat.held) lockStat.lockedReads++;
    return new Range(this, r, c, nr, nc);
  }
  setFrozenRows() {} setRightToLeft() {} setTabColor() {}
  deleteRow(r) { this.grid.splice(r - 1, 1); }
  getProtections() { return this.prot ? [this.prot] : []; }
  protect() { const p = { setDescription: () => p, setWarningOnly: () => p }; this.prot = p; return p; }
}

class Spreadsheet {
  constructor(name) { this.id = newId('ss'); this.name = name; this.sheets = [new Sheet(this, 'Sheet1')]; this.reads = 0; this.writes = 0; files[this.id] = this; }
  getId() { return this.id; }
  getName() { return this.name; }
  getSheets() { return this.sheets; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(this, n); this.sheets.push(s); return s; }
  deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
  setSpreadsheetTimeZone() {}
}

class Folder {
  constructor(name) { this.id = newId('fd'); this.name = name; this.children = []; folders[this.id] = this; }
  getId() { return this.id; }
  createFolder(n) { const f = new Folder(n); this.children.push(f); return f; }
  createFile(blob) { const id = newId('file'); this.children.push({ name: blob.name, id }); return { getId: () => id, setSharing: () => {} }; }
  getFiles() { const m = this.children.filter(f => f.kind === 'file' && !f.trashed); let i = 0; return { hasNext: () => i < m.length, next: () => m[i++] }; }
  getUrl() { return 'https://drive/f/' + this.id; }
  isTrashed() { return false; }
  getFoldersByName(n) { const m = this.children.filter(f => f.name === n); let i = 0; return { hasNext: () => i < m.length, next: () => m[i++] }; }
}

const rootFolder = new Folder('root');
const projectFolder = rootFolder.createFolder('Project');
const masterSs = new Spreadsheet('أعوان — البيانات');
const props = {};
const sentMail = [];
const triggers = [], tgCalls = [], tgReply = { getMe: () => ({ ok: true, result: { username: 'AwanBot' } }), getUpdates: () => ({ ok: true, result: tgQueue.splice(0) }) }, tgQueue = [];
const cache = {};

const ctx = {
  console, JSON, Math, Date, Object, Array, String, Number, Error, RegExp,
  Logger: { log: (m) => log.push(String(m)) },
  SpreadsheetApp: {
    getActiveSpreadsheet: () => masterSs,
    openById: (id) => { if (!files[id]) throw new Error('no file ' + id); return files[id]; },
    create: (n) => new Spreadsheet(n),
    getUi: () => { throw new Error('no ui'); },
    ProtectionType: { SHEET: 'SHEET' }
  },
  DriveApp: {
    getStorageUsed: () => 3.2e9, getStorageLimit: () => 15e9,
    createFolder: (n) => rootFolder.createFolder(n),
    getFileById: (id) => ({ makeCopy: (n, fd) => { const c = { kind: 'file', name: n, trashed: false, t: (globalThis.__bkT = (globalThis.__bkT || 0) + 1), getName: () => n, getUrl: () => 'https://drive/x', getDateCreated: () => new Date(c.t), setTrashed: (v) => { c.trashed = v; } }; if (fd) fd.children.push(c); return c; }, setTrashed: () => {}, getParents: () => { let d = false; return { hasNext: () => !d, next: () => { d = true; return projectFolder; } }; }, moveTo: () => {} }),
    getFolderById: (id) => { if (!folders[id]) throw new Error('no folder ' + id); return folders[id]; },
    getRootFolder: () => rootFolder,
    Access: { ANYONE_WITH_LINK: 'A' }, Permission: { VIEW: 'V' }
  },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, getProperties: () => Object.assign({}, props), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, getAll: ks => { const o = {}; ks.forEach(k => { if (cache[k] != null) o[k] = cache[k]; }); return o; }, put: (k, v) => { cache[k] = v; }, putAll: m => { Object.assign(cache, m); }, remove: k => { delete cache[k]; } }) },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (a, d) => Array.from(require('crypto').createHash('sha256').update(String(d), 'utf8').digest()),
    base64Encode: (b) => Buffer.from(b.map(x => x & 255)).toString('base64'),
    getUuid: () => require('crypto').randomUUID(),
    base64Decode: (b) => Array.from(Buffer.from(b, 'base64')),
    newBlob: (bytes, mime, name) => ({ bytes, mime, name, getBytes: () => typeof bytes === 'string' ? Array.from(Buffer.from(bytes, 'utf8')) : bytes }),
    base64EncodeWebSafe: (b) => Buffer.from(b.map(x => x & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    formatDate: (d, tz, fmt) => {
      const x = new Date(new Date(d).getTime() + 3 * 3600e3).toISOString();
      if (fmt === 'yyyy-MM-dd') return x.slice(0, 10);
      if (fmt === 'yyyy-MM') return x.slice(0, 7);
      if (fmt === 'yyyy-MM-dd HH:mm') return x.slice(0, 10) + ' ' + x.slice(11, 16);
      return x;
    }
  },
  Gmail: { Users: { Messages: { send: (m) => {
    const txt = Buffer.from(m.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const head = txt.split('\r\n\r\n')[0], H = {};
    head.split('\r\n').forEach(l => { const i = l.indexOf(': '); H[l.slice(0, i).toLowerCase()] = l.slice(i + 2).replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8')); });
    const parts = txt.split(/--awan[0-9a-f]+/).filter(x => /Content-Type: text\/html/.test(x));
    const html = parts.length ? Buffer.from(parts[0].split('\r\n\r\n')[1].replace(/\s/g, ''), 'base64').toString('utf8') : '';
    sentMail.push({ to: { to: H.to, cc: H.cc, replyTo: H['reply-to'], subject: H.subject, from: (H.from.match(/<([^>]+)>/) || [])[1], html }, gmail: true });
    return { id: 'm' + sentMail.length };
  } } } },
  GmailApp: { getAliases: () => ['maint@nawazi.sa'], sendEmail: (to, subj, body, o) => { sentMail.push({ to: Object.assign({ to: to, subject: subj }, o), gmail: true }); } },
  MailApp: { sendEmail: (to, subj, body) => { sentMail.push({ to, subj, body }); } },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'nawazimai@gmail.com' }) },
  LockService: { getScriptLock: () => ({ tryLock: () => { lockStat.held = true; return true; }, releaseLock: () => { lockStat.held = false; } }) },
  ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }), getProjectTriggers: () => triggers, deleteTrigger: () => {}, newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => { triggers.push({ getHandlerFunction: () => fn }); } }), everyHours: () => ({ create: () => { triggers.push({ getHandlerFunction: () => fn }); } }), everyDays: () => ({ atHour: () => ({ create: () => { triggers.push({ getHandlerFunction: () => fn }); } }) }), onMonthDay: () => ({ atHour: () => ({ create: () => {} }) }) }) }) },
  UrlFetchApp: { getRequest: () => ({}), fetch: (url, o) => { const m = url.split('/').pop(), p = JSON.parse(o.payload || '{}'); tgCalls.push({ m, p }); const r = tgReply[m] ? tgReply[m](p) : { ok: true, result: { message_id: 500 + tgCalls.length } }; return { getContentText: () => JSON.stringify(r) }; } }
};
vm.createContext(ctx);

const src = path.join(__dirname, '..', 'src');
fs.readdirSync(src).filter(f => f.endsWith('.js')).sort().forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(src, f), 'utf8'), ctx, { filename: f });
});
const run = (code) => vm.runInContext(code, ctx);
// الفحوص القديمة كُتبت قبل زر «تسجيل الوصول»: نسجّل الوصول آلياً قبل التسليم من الباركود (يُعطَّل في فحص الزر نفسه)
run(`var AUTO_ARRIVE = true, apiConAct_ = apiConAct;
apiConAct = function (token, action, woId, d) {
  if (AUTO_ARRIVE && (action === 'submit' || action === 'new')) { var s = Auth.session(token); if (s && !s.web) apiConAct_(token, 'arrive', null, woId ? { ids: [woId] } : { ids: [] }); }
  return apiConAct_(token, action, woId, d);
};`);

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + '\n      ' + e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || "") + ` expected ${JSON.stringify(b)} got ${JSON.stringify(a)} @` + (new Error().stack.split("\n")[2] || "").trim()); }

console.log('أعوان — الفحص');

t('الإعداد ينشئ كل الجداول ويحذف الورقة الافتراضية', () => {
  run('setupAwan()'); run("Db.insert('Settings', { key: 'measure_from', value: '2000-01-01', note: 'test' })");
  const names = masterSs.getSheets().map(s => s.name);
  run('SCHEMA').forEach(tb => { if (!names.includes(tb.name)) throw new Error('ناقص: ' + tb.name); });
  if (names.includes('Sheet1')) throw new Error('الورقة الافتراضية باقية');
  eq(props.DATA_ID, masterSs.id);
});

t('البذور: الإعدادات والعتبات والقوائم', () => {
  eq(run("Db.all('Thresholds').length"), 20);
  eq(run("Db.all('Lists').length"), run('SEED_LISTS.length'));
  eq(run("Db.all('Lists')[0].item_id"), 'LST-00001');
  if (!run("Db.setting('photos_folder_id')")) throw new Error('مجلد الصور لم يُنشأ');
});

t('الإعداد آمن للتكرار ولا يكرر البذور', () => {
  run('Db.reset(); setupAwan()');
  run('Db.reset()');
  eq(run("Db.all('Thresholds').length"), 20);
  eq(run("Db.all('Lists').length"), run('SEED_LISTS.length'));
});

t('الإدخال والتحديث يحفظان النص الرقمي كما كُتب', () => {
  run("Db.reset(); Db.insert('Hotels', { code: 'WARIF', name: 'فندق وارف', city: 'مكة المكرمة', active: true })");
  run("Db.insert('Rooms', { hotel_id: 'HTL-00001', number: '0712', ac_units: 'AC-712-A' })");
  run('Db.reset()');
  eq(run("Db.get('Rooms', 'RM-00001').number"), '0712');
  run("Db.update('Hotels', 'HTL-00001', { city: 'مكة' })");
  run('Db.reset()');
  eq(run("Db.get('Hotels', 'HTL-00001').city"), 'مكة');
});

t('المزامنة تضيف عموداً ناقصاً دون مسح البيانات', () => {
  const sh = masterSs.getSheetByName('Elevators');
  sh.grid[0] = sh.grid[0].slice(0, 3);
  run('Db.reset(); syncSchema()');
  eq(sh.grid[0][3], 'active');
});


// ───────── المرحلة الأولى: الدورة كاملة ─────────
const J = (x) => JSON.parse(JSON.stringify(x));
const throws = (code, part) => { try { run(code); } catch (e) { if (part && !e.message.includes(part)) throw new Error('رسالة غير متوقعة: ' + e.message); return; } throw new Error('كان يجب أن يفشل'); };
let adminTok, engTok, acPin, elPin, acTok, elTok, engPw;
const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const nextYear = (Number(today.slice(0, 4)) + 1) + today.slice(4);
const yesterday = new Date(Date.now() + 3 * 3600e3 - 864e5).toISOString().slice(0, 10);

t('المشرف: إنشاء حساب ثم تغيير كلمة المرور المؤقتة', () => {
  const r = run("Auth.createUser('م. محمد', 'admin', 'Admin', 'a@x.com', '')");
  const login = run(`apiStaffLogin('admin', '${r.password}')`);
  eq(login.must, true);
  throws(`apiAdmBoot('${login.token}') && apiEngBoot('${login.token}')`, 'غيّر كلمة المرور');
  throws(`apiChangePassword('${login.token}', 'abc')`, '8 أحرف');
  run(`apiChangePassword('${login.token}', 'Awan2026x')`);
  adminTok = run("apiStaffLogin('admin', 'Awan2026x')").token;
  eq(run("Db.setting('schema_version')"), run('SCHEMA_VERSION'));
});

t('البدروم: أدوار B1 وB2 بنطاقات قصيرة ← B101… وB201… بلا تكرار', () => {
  const hid = run(`apiAdmSaveHotel('${adminTok}', { code: 'bsmt', name: 'فندق البدروم', city: 'مكة' })`).id;
  run(`apiAdmSaveFloors('${adminTok}', '${hid}', [{ name: 'B1', from: 1, to: 7, ac: 1 }, { name: 'B2', from: 1, to: 8, ac: 1 }])`);
  const rn = JSON.stringify(run(`Db.all('Rooms', function (r) { return r.hotel_id === '${hid}'; })`));
  eq(rn.indexOf('B107') !== -1 && rn.indexOf('B208') !== -1, true);
});

t('المشرف: أدوار بنطاقات مختلفة دفعة واحدة، وأدوار خدمية بمرافقها، وبطاقات المصاعد', () => {
  throws(`apiAdmSaveHotel('${adminTok}', { code: 'وارف', name: 'x' })`, 'بالإنجليزية');
  const hid = run(`apiAdmSaveHotel('${adminTok}', { code: 'warif2', name: 'فندق وارف', city: 'مكة' })`).id;
  global.HID = hid;
  run(`apiAdmAddServiceFloor('${adminTok}', '${hid}', 'الاستقبال', [{ name: 'اللوبي', ac: 3 }, { name: 'المكاتب', ac: 1 }])`);
  let b = run(`apiAdmSaveFloors('${adminTok}', '${hid}', [{ name: 'الدور 7', from: 701, to: 714, ac: 2 }, { name: 'الدور 8', from: 801, to: 820, ac: 1 }])`).boot;
  throws(`apiAdmSaveFloors('${adminTok}', '${hid}', [{ name: 'الدور 9', from: 901, to: 905, ac: 1 }, { name: 'الدور 10', from: 905, to: 910, ac: 1 }])`, 'مكررة');
  throws(`apiAdmSaveFloors('${adminTok}', '${hid}', [{ name: 'الدور 9', from: 801, to: 803, ac: 1 }])`, 'دور آخر');
  run(`apiAdmSaveFloors('${adminTok}', '${hid}', [{ name: 'الدور 7', from: 701, to: 716, ac: 2 }])`);
  const f7 = run(`apiAdmBoot('${adminTok}')`).hotels.find(h => h.id === hid).floors.find(f => f.name === 'الدور 7');
  eq(f7.rooms, 16); eq(f7.from, '701'); eq(f7.to, '716'); eq(f7.acPer, 2);
  run(`apiAdmAddFacility('${adminTok}', '${hid}', '${f7.id}', 'الممر', 2)`);
  throws(`apiAdmAddFacility('${adminTok}', '${hid}', '${f7.id}', 'الممر', 1)`, 'موجود');
  b = run(`apiAdmBoot('${adminTok}')`).hotels.find(h => h.id === hid);
  const lobby = b.floors.find(f => f.name === 'الاستقبال');
  eq(lobby.kind, 'service'); eq(lobby.facilities.length, 2); eq(lobby.facilities[0].units.join(), 'اللوبي 1,اللوبي 2,اللوبي 3');
  eq(b.floors.find(f => f.name === 'الدور 8').rooms, 20);
  eq(b.totals.rooms, 36);
  run(`apiAdmMoveFloor('${adminTok}', '${b.floors[2].id}', -1)`);
  eq(run(`apiAdmBoot('${adminTok}')`).hotels.find(h => h.id === hid).floors[1].name, 'الدور 8');
  run(`apiAdmSaveElevator('${adminTok}', '${hid}', { name: 'مصعد النزلاء 1', kind: 'نزلاء', brand: 'Schindler', capacity_kg: 1000, persons: 13, stops: 18 })`);
  run(`apiAdmSaveElevator('${adminTok}', '${hid}', { name: 'مصعد الخدمة', kind: 'خدمة' })`);
  throws(`apiAdmSaveElevator('${adminTok}', '${hid}', { name: 'مصعد الخدمة' })`, 'يوجد');
  const e = run(`apiAdmBoot('${adminTok}')`).hotels.find(h => h.id === hid).elevatorCards[0];
  eq(e.brand, 'Schindler'); eq(e.persons, '13');
  run(`apiAdmSaveElevator('${adminTok}', '${hid}', { id: '${e.id}', name: 'مصعد النزلاء 1', brand: 'KONE', stops: 18 })`);
  eq(run(`Db.get('Elevators', '${e.id}').brand`), 'KONE');
  const tmp = run(`apiAdmAddServiceFloor('${adminTok}', '${hid}', 'دور مؤقت', [{ name: 'مخزن', ac: 0 }])`).id;
  run(`apiAdmRemoveFloor('${adminTok}', '${tmp}')`);
  eq(run(`Db.all('Floors', f => f.floor_id === '${tmp}').length`), 0);
  eq(run(`Db.all('Rooms', r => r.floor_id === '${tmp}').length`), 0);
});

t('الأبراج: نفس الدور في ثلاثة أبراج بنطاقات مختلفة', () => {
  const nid = run(`apiAdmSaveHotel('${adminTok}', { code: 'NAWAZI', name: 'أبراج نوازي' })`).id;
  const rows = [];
  for (let f = 3; f <= 5; f++) [['البرج الأول', 1, 13], ['البرج الثاني', 14, 33], ['البرج الثالث', 34, 44]].forEach(([tw, a, b]) => rows.push({ tower: tw, name: 'الدور ' + f, from: f * 100 + a, to: f * 100 + b, ac: 1 }));
  run(`apiAdmSaveFloors('${adminTok}', '${nid}', ${JSON.stringify(rows)})`);
  const h = run(`apiAdmBoot('${adminTok}')`).hotels.find(x => x.id === nid);
  eq(h.towers.length, 3); eq(h.floors.length, 9); eq(h.totals.rooms, 132);
  const f = h.floors.find(x => x.tower === 'البرج الثاني' && x.name === 'الدور 4');
  eq(f.from, '414'); eq(f.to, '433');
  throws(`apiAdmSaveFloors('${adminTok}', '${nid}', [{ tower: 'البرج الأول', name: 'الدور 6', from: 520, to: 522, ac: 1 }])`, 'برج آخر');
  run(`apiAdmSaveHotel('${adminTok}', { id: '${nid}', code: 'NAWAZI', name: 'أبراج نوازي', city: 'مكة' })`);
  eq(run(`apiAdmBoot('${adminTok}')`).hotels.find(x => x.id === nid).towers.length, 3);
  throws(`apiAdmSaveHotel('${adminTok}', { id: '${nid}', code: 'NAWAZI', name: 'أبراج نوازي', towers: 'البرج الأول, البرج الثاني' })`, 'عليه أدوار');
  const fl = run(`floorsOf_('${nid}')`).find(x => x.tower === 'البرج الثالث' && x.name === 'الدور 5');
  eq(fl.label, 'البرج الثالث · الدور 5');
  global.NID = nid; global.NFL = fl.id;
});

t('المشرف: عقدان، والرقم السري يظهر مرة واحدة وفريد', () => {
  acPin = run(`apiAdmSaveContract('${adminTok}', { name: 'مؤسسة التبريد', type: 'ac', hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}', resp_normal: 30, resp_urgent: 15 })`).pin;
  elPin = run(`apiAdmSaveContract('${adminTok}', { name: 'شركة المصاعد', type: 'el', hotel_ids: ['${HID}'], elevator_ids: ['مصعد النزلاء 1'], start: '${yesterday}', end: '${nextYear}', resp_normal: 45, resp_urgent: 15, pm_per_month: 1 })`).pin;
  // لا متعهد مكرر: الاسم نفسه والنوع نفسه يُربط بالموجود بلا رقم جديد، والهمزة لا تفرّق
  { const n0 = run(`Db.all('Contractors').length`);
    const rr = run(`apiAdmSaveContract('${adminTok}', { name: ' مؤسسه  التبريد ', type: 'ac', hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}', resp_normal: 30, resp_urgent: 15 })`);
    eq(rr.pin, null); eq(rr.linked, 'مؤسسة التبريد'); eq(run(`Db.all('Contractors').length`), n0, 'لم يُنشأ متعهد جديد');
    const cs = run(`Db.all('Contracts').filter(function(c){return Db.get('Contractors', c.con_id).name==='مؤسسة التبريد'}).map(function(c){return c.contract_id})`);
    eq(cs.length, 2, 'عقدان للمتعهد نفسه'); run(`Db.remove('Contracts', '${cs[1]}')`); }
  if (!/^\d{6}$/.test(acPin) || acPin === elPin) throw new Error('رقم سري غير صالح');
  const b = run(`apiAdmBoot('${adminTok}')`);
  eq(b.contractors.length, 2);
  eq(b.contractors[0].contracts[0].left > 300, true);
  if (JSON.stringify(b).includes(acPin)) throw new Error('الرقم السري ظاهر في البيانات');
});

t('المشرف: مهندس للفندق بكلمة مرور مؤقتة', () => {
  engPw = run(`apiAdmAddUser('${adminTok}', { name: 'م. أحمد', role: 'engineer', username: 'eng.ahmed', hotel_ids: ['${HID}'] })`).password;
  const l = run(`apiStaffLogin('eng.ahmed', '${engPw}')`);
  run(`apiChangePassword('${l.token}', 'Eng12345a')`);
  engTok = run("apiStaffLogin('eng.ahmed', 'Eng12345a')").token;
});

t('الغرف بحرف: A301–A305 و B-01–B-03، ورقم بحرف صغير يُطابَق', () => {
  const nid = run(`apiAdmSaveHotel('${adminTok}', { code: 'LETTERS', name: 'فندق الحروف' })`).id;
  run(`apiAdmSaveFloors('${adminTok}', '${nid}', [{ tower: 'A', name: 'الدور 3', from: 'A301', to: 'a305', ac: 1 }, { name: 'الدور 0', from: 'B-01', to: 'B-03', ac: 2 }])`);
  const h = run(`apiAdmBoot('${adminTok}')`).hotels.find(x => x.id === nid);
  eq(h.totals.rooms, 8);
  const f3 = h.floors.find(x => x.name === 'الدور 3');
  eq(f3.from, 'A301'); eq(f3.to, 'A305');
  eq(run(`Db.all('Rooms', r => r.hotel_id === '${nid}' && r.kind === 'room').map(r => r.number).sort().join(',')`), 'A301,A302,A303,A304,A305,B-01,B-02,B-03');
  throws(`apiAdmSaveFloors('${adminTok}', '${nid}', [{ name: 'الدور 4', from: 'A401', to: 'B405', ac: 1 }])`, 'نطاق الغرف');
  throws(`apiAdmSaveFloors('${adminTok}', '${nid}', [{ name: 'الدور 9', from: 'A303', to: 'A303', ac: 1 }])`, 'دور آخر');
  eq(run(`Orders.normRoom(' a 302 ')`), 'A302'); eq(run(`Orders.normRoom('اللوبي')`), 'اللوبي');
});

t('فريق العمل: باركود الطلبات يفتح النموذج بلا دخول', () => {
  const b = run("apiReqBoot('warif2')");
  eq(b.hotel.name, 'فندق وارف'); eq(b.has.ac, true); eq(b.elevators.length, 2);
  if (!b.syms.el.some(x => x.ar === 'توقف بين الأدوار')) throw new Error('قائمة الأعراض ناقصة');
  throws("apiReqBoot('NOPE')", 'الباركود');
});

t('فريق العمل: طلب تكييف يُسند للمتعهد حسب العقد مع الصورة', () => {
  const floor = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  const r = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${floor}', room: '712', symptom: 'لا يبرد', name: 'أحمد', photos: ['data:image/jpeg;base64,AAAA'] })`);
  eq(r.con, 'مؤسسة التبريد'); eq(r.resp, 30);
  global.AC1 = r.id;
  eq(run(`Db.get('WorkOrders', '${r.id}').status`), 'assigned');
  eq(run(`Db.get('WorkOrders', '${r.id}').photos`).length > 0, true);
  throws(`apiReqSubmit('WARIF2', { type: 'ac', symptom: 'لا يبرد', name: '' })`, 'اسمك');
});

t('فريق العمل: احتجاز في المصعد = فوري ويبدأ عدّاد التوقف', () => {
  const r = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد النزلاء 1', symptom: 'توقف بين الأدوار', trapped: 'yes', name: 'خالد' })`);
  eq(r.resp, 0); global.EL1 = r.id;
  const o = run(`Db.get('WorkOrders', '${r.id}')`);
  eq(o.priority, 'urgent'); eq(!!o.down_from, true);
});

t('المتعهد: الرقم السري الخاطئ يُرفض، والصحيح يدخل، والوصول بزر «تسجيل الوصول»', () => {
  throws("apiConLogin('WARIF2', '000000')", 'غير صحيح');
  const r = run(`apiConLogin('WARIF2', '${acPin}')`);
  acTok = r.token;
  eq(r.boot.me.type, 'ac'); eq(r.boot.jobs.length, 1);
  eq(r.boot.jobs[0].units.join(), 'AC-712-A,AC-712-B');
  eq(r.boot.jobs[0].loc, 'الدور 7 · غرفة 712');
  eq(!!run(`Db.get('WorkOrders', '${AC1}').arrived_at`), false, 'الدخول لا يسجّل الوصول');
  eq(r.boot.visit, null);
  run(`apiConAct_('${acTok}', 'arrive', null, {})`);
  eq(!!run(`Db.get('WorkOrders', '${AC1}').arrived_at`), true);
  eq(run("Db.all('Arrivals').length"), 1);
  if (r.boot.lists.cause.length < 3) throw new Error('القوائم لم تصل');
});

t('المتعهد: تشخيص كمبروسر بلا صورة يُرفض، وبالصورة يصل للمهندس "قيد المراجعة"', () => {
  throws(`apiConAct('${acTok}', 'submit', '${AC1}', { outcome: 'comp', equip: 'AC-712-A' })`, 'قراءة التيار');
  const r = run(`apiConAct('${acTok}', 'submit', '${AC1}', { outcome: 'comp', equip: 'AC-712-A', cause: ['تآكل طبيعي'], quote: '2400', photos: ['data:image/jpeg;base64,AAAA'] })`);
  eq(r.result.status, 'decision');
  eq(r.boot.jobs[0].status, 'review', 'المتعهد يرى قيد المراجعة');
  eq(r.boot.jobs[0].quote, '', 'السعر لا يُعاد للمتعهد');
});

t('المهندس: قرار "المتعهد يوفّر" ← بانتظار السداد، ولا يظهر السداد للمتعهد', () => {
  const b = run(`apiEngBoot('${engTok}')`);
  const o = b.orders.find(x => x.id === AC1);
  eq(o.status, 'decision'); eq(o.quote, '2400');
  // عملية استبدال رُفعت بلا عرض: لا اعتماد قبل أن يُدخل المهندس السعر
  run(`Db.update('WorkOrders', '${AC1}', { quote: '' })`);
  throws(`apiEngAct('${engTok}', '${AC1}', 'decide', { decision: 'con' })`, 'سعر العرض');
  run(`apiEngAct('${engTok}', '${AC1}', 'cquote', { amount: '2,400' })`);
  eq(Number(run(`Db.get('WorkOrders', '${AC1}').quote`)), 2400);
  run(`apiEngAct('${engTok}', '${AC1}', 'decide', { decision: 'con' })`);
  eq(run(`apiConBoot('${acTok}')`).jobs[0].status, 'review');
  throws(`apiConAct('${acTok}', 'submit', '${AC1}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix' })`, 'ليست بانتظار تقريرك');
  run(`apiEngAct('${engTok}', '${AC1}', 'paid', { receipt: 'R-55' })`);
  const j = run(`apiConBoot('${acTok}')`).jobs[0];
  eq(j.status, 'in_progress'); if (!j.note.includes('وفّر القطعة')) throw new Error('رسالة الاعتماد ناقصة');
  eq(j.paid, null, 'وقت السداد مخفي');
});

t('المتعهد: الإصلاح بعد الاعتماد، والمتابعة تفتح عملية جديدة، والبند الجديد ينتظر الاعتماد', () => {
  throws(`apiConAct('${acTok}', 'submit', '${AC1}', { outcome: 'comp', quote: '2400', photos: ['data:image/jpeg;base64,AA'] })`, 'معتمدة للتركيب');
  const r = run(`apiConAct('${acTok}', 'submit', '${AC1}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-712-A', sym: 'لا يبرد', part: 'الكمبروسر', cause: ['تآكل طبيعي'], parts: ['كمبروسر جديد'], follow: 'نعم', followNote: 'تنظيف خط التصريف', custom: [{ list: 'parts', ar: 'كمبروسر جديد' }] })`);
  eq(r.result.status, 'matching');
  if (!r.result.msg.includes('متابعة')) throw new Error('لم تُفتح المتابعة');
  // تركيب الكمبروسر المعتمد: «استبدال كمبروسر» ثابت في الخدمة المقدمة ولو لم يُرسل
  const rep = run(`(function (r) { r = typeof r === 'string' ? JSON.parse(r) : r; return r[r.length - 1]; })(Db.get('WorkOrders', '${AC1}').report)`);
  eq(rep.action[0], 'استبدال كمبروسر'); eq(rep.equip, 'AC-712-A');
  // الاستبدال الرئيسي: كمبروسر أو وحدة خارجية (الافتراضي كمبروسر للعمليات القديمة)
  eq(run(`replKind_('تغيير وحدة خارجية')`), 'unit'); eq(run(`replKind_('')`), 'comp'); eq(run(`REPL_.unit`), 'تغيير وحدة خارجية');
  eq(r.boot.jobs.length, 2);
  eq(run("Db.all('Lists', l => l.status === 'pending').length"), 1);
  eq(run(`Db.get('WorkOrders', '${AC1}').visits`), 2);
});

t('المهندس: إعادة الفتح بسبب، ثم الإغلاق بعد المطابقة مع الرضا ← الأرشيف', () => {
  throws(`apiEngAct('${engTok}', '${AC1}', 'reopen', {})`, 'سبب');
  run(`apiEngAct('${engTok}', '${AC1}', 'reopen', { reason: 'صور غير واضحة' })`);
  const j = run(`apiConBoot('${acTok}')`).jobs.find(x => x.id === AC1);
  eq(j.reject_reason, 'صور غير واضحة');
  run(`apiConAct('${acTok}', 'submit', '${AC1}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-712-A', photos: ['data:image/jpeg;base64,AA'] })`);
  throws(`apiEngAct('${engTok}', '${AC1}', 'close', {})`, 'رضاك');
  run(`apiEngAct('${engTok}', '${AC1}', 'close', { sat: 'good' })`);
  const b = run(`apiConBoot('${acTok}')`);
  eq(b.archive.length, 1); eq(b.archive[0].id, AC1);
  eq(run(`Db.get('WorkOrders', '${AC1}').reopens`), 1);
});

t('المصاعد: الإنقاذ ثم "يعمل الآن" يغلق عدّاد التوقف، وقرار فريقنا يعلّق حتى وصول القطعة', () => {
  elTok = run(`apiConLogin('WARIF2', '${elPin}')`).token;
  run(`apiConAct('${elTok}', 'rescue', '${EL1}', {})`);
  eq(!!run(`Db.get('WorkOrders', '${EL1}').rescued_at`), true);
  throws(`apiConAct('${elTok}', 'submit', '${EL1}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix' })`, 'يعمل الآن');
  throws(`apiConAct('${elTok}', 'submit', '${EL1}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'diag', part: 'قفل باب الدور', working: 'نعم' })`, 'القطعة الموصى');
  run(`apiConAct('${elTok}', 'submit', '${EL1}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'diag', part: 'قفل باب الدور', rec: ['قفل باب الدور'], working: 'نعم', quote: '900' })`);
  eq(!!run(`Db.get('WorkOrders', '${EL1}').down_to`), true);
  eq(run(`Db.get('WorkOrders', '${EL1}').status`), 'quote'); eq(String(run(`Db.get('WorkOrders', '${EL1}').quote`)), '');
  eq(run(`apiConBoot('${elTok}')`).jobs.find(x => x.id === EL1).status, 'review');
  throws(`apiEngAct('${engTok}', '${EL1}', 'decide', { decision: 'own' })`, 'عرض السعر أولاً');
  throws(`apiEngRfq('${engTok}', '${EL1}', true)`, 'لا يوجد بريد');
  const elc = run(`Db.find('Contractors', c => c.type === 'el').con_id`);
  run(`apiAdmSaveConInfo('${adminTok}', '${elc}', { emails: 'sales@lift.sa, ops@lift.sa' })`);
  throws(`apiEngRfq('${engTok}', '${EL1}', true)`, 'أضف بريدك');
  const eu = run(`Db.find('Users', u => u.username === 'eng.ahmed').user_id`);
  throws(`apiAdmSaveUserEmail('${adminTok}', '${eu}', 'x@y')`, 'غير صحيح');
  run(`apiAdmSaveUserEmail('${adminTok}', '${eu}', 'eng@warf.sa')`);
  const pv = run(`apiEngRfq('${engTok}', '${EL1}', true)`); eq(pv.to, 'sales@lift.sa,ops@lift.sa'); if (!pv.html.includes('نوازي للفندقة') || pv.html.includes('قفل باب الدور') || !pv.html.includes('Nawazi')) throw new Error('محتوى البريد');
  const n0 = sentMail.length; run(`apiEngRfq('${engTok}', '${EL1}')`); eq(sentMail.length, n0 + 1); eq(sentMail[n0].to.replyTo, 'eng@warf.sa, nawazimai@gmail.com'); // الأبوية: الرد للمهندس وGmail معاً
  eq(Number(run(`Db.get('WorkOrders', '${EL1}').rfq_count`)), 1);
  throws(`apiEngAct('${engTok}', '${EL1}', 'quote', { amount: '' })`, 'مبلغ');
  run(`apiEngAct('${engTok}', '${EL1}', 'quote', { amount: '1,850', no: 'Q-77' })`);
  eq(run(`Db.get('WorkOrders', '${EL1}').status`), 'decision'); eq(Number(run(`Db.get('WorkOrders', '${EL1}').quote`)), 1850);
  run(`apiEngAct('${engTok}', '${EL1}', 'decide', { decision: 'own' })`);
  eq(run(`Db.get('WorkOrders', '${EL1}').status`), 'parts');
  run(`apiEngAct('${engTok}', '${EL1}', 'part', {})`);
  const j = run(`apiConBoot('${elTok}')`).jobs.find(x => x.id === EL1);
  if (!j.note.includes('وصلت القطعة')) throw new Error('رسالة القطعة ناقصة');
});

t('المهندس: فحص مغاير برسالة، ورفض بسبب من القائمة', () => {
  run(`apiConAct('${elTok}', 'new', null, { att: ['data:image/jpeg;base64,AAAA'], outcome: 'diag', equip: 'مصعد الخدمة', sym: 'صوت أو اهتزاز', rec: ['بكرة باب'], working: 'نعم' })`);
  const o = run(`apiEngBoot('${engTok}')`).orders.find(x => x.status === 'quote');
  throws(`apiEngAct('${engTok}', '${o.id}', 'decide', { decision: 'recheck' })`, 'ملاحظتك');
  run(`apiEngAct('${engTok}', '${o.id}', 'decide', { decision: 'recheck', note: 'افحص الحبال' })`);
  run(`apiConAct('${elTok}', 'submit', '${o.id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'diag', rec: ['بكرة باب'], working: 'نعم' })`);
  run(`apiEngAct('${engTok}', '${o.id}', 'decide', { decision: 'reject', reason: 'سبب غير مقنع' })`);
  eq(run(`Db.get('WorkOrders', '${o.id}').status`), 'rejected');
});

t('الصلاحيات: المتعهد لا يصل لدوال المهندس، والمهندس لا يصل لدوال المشرف', () => {
  throws(`apiEngBoot('${acTok}')`, 'صلاحية');
  throws(`apiAdmBoot('${engTok}')`, 'صلاحية');
  throws("apiConBoot('bad')", 'الجلسة');
});

t('طلب على مرفق: يظهر بلا "غرفة" ووحداته من مرفق ذلك الدور', () => {
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الاستقبال');
  eq(fl.facilities.join(), 'اللوبي,المكاتب');
  const r = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl.id}', room: 'اللوبي', symptom: 'لا يبرد', name: 'سارة' })`);
  const tok = run(`apiConLogin('WARIF2', '${acPin}')`).token;
  const j = run(`apiConBoot('${tok}')`).jobs.find(x => x.id === r.id);
  eq(j.loc, 'الاستقبال · اللوبي'); eq(j.units.join(), 'اللوبي 1,اللوبي 2,اللوبي 3');
  throws(`apiAdmRemoveFacility('${adminTok}', '${run(`Db.find('Rooms', x => x.number === 'اللوبي').room_id`)}')`, 'طلبات');
});

t('المهندس: طلب جديد يُسند حسب العقد', () => {
  const r = run(`apiEngCreate('${engTok}', { hotel_id: '${HID}', type: 'el', equip: 'مصعد الخدمة', symptom: 'الباب لا يُغلق' })`);
  eq(r.boot.orders.find(x => x.id === r.id).con, 'شركة المصاعد');
});

t('دخول المتعهد من الويب: كل الفنادق، بلا تسجيل وصول، ولا إجراءات ميدانية', () => {
  const before = run(`Db.all('Arrivals').length`);
  throws(`apiConWebLogin('000000')`, 'غير صحيح');
  const r = run(`apiConWebLogin('${acPin}')`);
  eq(r.boot.web, true); eq(r.boot.hotel.name, 'كل الفنادق'); eq(r.boot.me.name, 'مؤسسة التبريد');
  eq(run(`Db.all('Arrivals').length`), before);
  throws(`apiConAct('${r.token}', 'new', null, { outcome: 'report', title: 'x' })`, 'من الفندق فقط');
  const floor = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  const w = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${floor}', room: '705', symptom: 'لا يبرد', name: 'سالم' })`).id;
  const cid = run(`Db.get('WorkOrders','${w}').con_id`), hid2 = run(`Db.get('WorkOrders','${w}').hotel_id`);
  // بلا زيارة اليوم: يُطلب الوصول من الباركود
  const keep = run(`Db.all('Arrivals', function (a) { return a.con_id === '${cid}' && a.hotel_id === '${hid2}'; }).map(function (a) { Db.update('Arrivals', a.arrival_id, { at: new Date(Date.now() - 3 * 864e5) }); return a.arrival_id; })`);
  throws(`apiConAct('${r.token}', 'submit', '${w}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'ok' })`, 'سجّل وصولك أولاً');
  eq(run(`apiConBoot('${r.token}')`).jobs.find(j => j.id === w).vis, false);
  // سجّل وصوله اليوم من الباركود: يُرسل التقرير من الويب ويُحسب وصوله تلقائياً
  run(`Db.insert('Arrivals', { hotel_id: '${hid2}', con_id: '${cid}', at: new Date() })`);
  eq(run(`apiConBoot('${r.token}')`).jobs.find(j => j.id === w).vis, true);
  throws(`apiConAct('${r.token}', 'submit', '${w}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'ok' })`, 'فحصته');
  // زر المغادرة: ينهي الزيارة فيُطلب وصول جديد
  const bt = run(`apiConLogin('WARIF2', '${acPin}')`).token;
  const lv = run(`apiConAct('${bt}', 'leave', null, {})`); eq(lv.boot.visit.out, true);
  throws(`apiConAct('${bt}', 'leave', null, {})`, 'من قبل');
  const w2 = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${floor}', room: '706', symptom: 'لا يبرد', name: 'سالم' })`).id;
  throws(`apiConAct('${r.token}', 'submit', '${w2}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'ok' })`, 'مغادرتك');
  throws(`apiConAct('${r.token}', 'leave', null, {})`, 'من الفندق');
  const ar = run(`apiConAct('${bt}', 'arrive', null, { ids: [] })`); eq(ar.boot.visit.out, false);
  // من الباركود: العملية الجديدة في فندق الباركود ولو أُرسل فندق آخر (بلاغ 9 نوفمبر: «سجّل وصولك» لأن الفندق المختار غير فندق الوصول)
  const other = run(`Db.all('Hotels').filter(function (h) { return h.hotel_id !== '${hid2}'; })[0].hotel_id`);
  const nr = run(`apiConAct('${bt}', 'new', null, { outcome: 'ok', hotel_id: '${other}', floor_id: '${floor}', room: '707', equip: 'وحدة 1', checked: ['الضاغط'] })`);
  eq(run(`Db.get('WorkOrders','${nr.result.id}').hotel_id`), hid2);
});

t('الرقم السري: 5 محاولات خاطئة تقفل مؤقتاً', () => {
  for (let i = 0; i < 5; i++) { try { run("apiConLogin('WARIF2', '111111')"); } catch (e) {} }
  throws(`apiConLogin('WARIF2', '${acPin}')`, 'انتظر');
});

// ───────── المرحلة الثانية: البنود واللوحات والعتبات واللغة ─────────
t('الأداء: يُحسب مسبقاً في KpiSummary بعد الإغلاق (الجاهزية والموثوقية والرضا والاستجابة)', () => {
  const con = run(`Db.find('Contractors', c => c.name === 'مؤسسة التبريد').con_id`);
  const m = run('Kpi.month(new Date())');
  const row = run(`Kpi.rows(r => r.con_id === '${con}' && r.hotel_id === '${HID}', 6)`).find(r => r.month === m);
  if (!row) throw new Error('لا يوجد ملخص');
  const d = row.d;
  eq(d.closed, 1); eq(d.readyN, 1); eq(d.readyOk, 0);       // أُعيد فتحها فلا تُحسب جاهزة
  eq(d.satN, 1); eq(d.satSum, 100);
  if (!(d.infoN >= 1) || d.infoOk !== 0) throw new Error('الموثوقية: ' + JSON.stringify(d));
  if (!(d.respN >= 1)) throw new Error('الاستجابة لم تُحسب');
  eq(d.parts['الكمبروسر'], 1);
  // العمليات في الفترة بنوعها (تمكين الأداء): المرفوع والمغلق والمفتوح
  if (!(d.kr && d.kr.req >= 1 && d.kc && d.kc.req >= 1 && typeof d.open === 'number' && typeof d.stopped === 'number')) throw new Error('kr/kc: ' + JSON.stringify({ kr: d.kr, kc: d.kc, open: d.open }));
  const el = run(`Kpi.rows(r => r.hotel_id === '${HID}', 6)`).filter(r => r.con !== con);
  eq(el.reduce((a, r) => a + r.d.trapped, 0), 1);
  eq(el.reduce((a, r) => a + r.d.rescueN, 0), 1);
});

t('الأداء: المهندس يرى فنادقه، والمتعهد يرى أرقامه فقط', () => {
  const e = run(`apiKpiBoot('${engTok}')`);
  if (e.rows.length < 2) throw new Error('صفوف المهندس ناقصة');
  eq(e.thresholds.ac.resp.weight, 30); eq(e.subs.el.resp.indexOf('rescue') !== -1, true); eq(e.kpis.wa.join(','), 'resp,ready,sat,info');
  if (!e.rows.some(r => r.d && r.d.respN && r.d.respOk <= r.d.respN)) throw new Error('الالتزام بزمن الاستجابة');
  const c = run(`apiKpiBoot('${acTok}')`);
  const con = run(`Db.find('Contractors', c => c.name === 'مؤسسة التبريد').con_id`);
  eq(c.rows.every(r => r.con === con), true);
  eq(c.cons.length, 1);
});

t('القياس: أربعة مؤشرات ثابتة لكل العقود (من 100 × وزنها)، مقاييس فرعية حسب النوع، والتصنيف من عتبات العقد', () => {
  const ok = { resp: { weight: 40 }, ready: { weight: 30 }, sat: { weight: 15 }, info: { weight: 15 } };
  throws(`apiAdmSaveThresholds('${adminTok}', 'pc', ${JSON.stringify({ ...ok, sat: { weight: 10 } })})`, '100');
  run(`apiAdmSaveThresholds('${adminTok}', 'pc', ${JSON.stringify(ok)})`);
  eq(run(`apiAdmBoot('${adminTok}')`).thresholds.pc.resp.weight, 40);
  eq(run(`Db.all('Thresholds').length`), 20);
  // الاستجابة في التكييف = متوسط الالتزام بزمن الاستجابة والإصلاح ضمن الزمن
  const sc = run(`Kpi.score('ac', { resp: 80, repair: 60, ready: 100, info: 90, sat: 50 }, { resp: 10, repair: 10, ready: 10, info: 10, sat: 2 }, { resp: { weight: 30 }, ready: { weight: 30 }, sat: { weight: 20 }, info: { weight: 20 } })`);
  eq(sc.P.resp.v, 70); eq(sc.used.indexOf('sat'), -1);
  eq(sc.score, Math.round(10 * (70 * 30 + 100 * 30 + 90 * 20) / 80) / 10);
  // النفايات: الجاهزية = النظافة والغسل، والرضا من الإشراف الشهري (معفى من الحد الأدنى)
  const sw = run(`Kpi.score('wa', { pickup: 90, clean: 80, wash: 100, rating: 50, visitsOk: 100 }, { pickup: 10, clean: 10, wash: 10, rating: 1, visitsOk: 10 }, { resp: { weight: 30 }, ready: { weight: 30 }, sat: { weight: 20 }, info: { weight: 20 } })`);
  eq(sw.P.ready.v, 90); eq(sw.used.indexOf('sat') !== -1, true);
  eq(run(`Kpi.cls(91, {})`), 'ex'); eq(run(`Kpi.cls(85, {})`), 'good'); eq(run(`Kpi.cls(72, {})`), 'ok'); eq(run(`Kpi.cls(60, {})`), 'low');
  run(`apiAdmSaveThresholds('${adminTok}', 'pc', ${JSON.stringify({ resp: { weight: 30 }, ready: { weight: 30 }, sat: { weight: 20 }, info: { weight: 20 } })})`);
  // معايير القياس في العقد: أزمنة الخدمة والعتبات التنازلية، والاستجابة تُقاس بنسبة الالتزام بزمن العقد
  const cid = run(`Db.all('Contracts').find(c => c.type === 'ac').contract_id`);
  throws(`apiAdmSaveSla('${adminTok}', '${cid}', { cls_ex: 80, cls_good: 85, cls_ok: 70 })`, 'تنازلية');
  run(`apiAdmSaveSla('${adminTok}', '${cid}', { sla_repair: 240, cls_ex: 92, cls_good: 82, cls_ok: 72 })`);
  eq(run(`Db.get('Contracts', '${cid}').sla_repair`), 240);
  
});

t('اعتماد البنود: إعادة صياغة مع الإنجليزية، ودمج، ورفض', () => {
  const a = run(`apiAdmBoot('${adminTok}')`);
  const p = a.lists.find(l => l.status === 'pending' && l.ar === 'كمبروسر جديد');
  if (!p) throw new Error('البند المعلّق غير موجود');
  throws(`apiAdmListAct('${adminTok}', '${p.id}', 'approve', { ar: 'كمبروسر' })`, 'الإنجليزية');
  run(`apiAdmListAct('${adminTok}', '${p.id}', 'approve', { ar: 'كمبروسر', en: 'Compressor' })`);
  const l = run(`Db.get('Lists', '${p.id}')`);
  eq(l.status, 'active'); eq(l.ar, 'كمبروسر'); eq(l.orig, 'كمبروسر جديد');
  eq(run(`listsFor_('ac').parts.some(x => x.ar === 'كمبروسر' && x.en === 'Compressor')`), true);
  // دمج: بند معلّق يُدمج في بند قائم
  const m = run(`Db.insert('Lists', { type: 'ac', list: 'cause', ar: 'وسخ', status: 'pending', created_by: 'x', sort: 999 }).item_id`);
  const into = run(`Db.find('Lists', x => x.ar === 'اتساخ' && x.type === 'ac').item_id`);
  throws(`apiAdmListAct('${adminTok}', '${m}', 'merge', { into: '${run(`Db.find('Lists', x => x.ar === 'المروحة').item_id`)}' })`, 'نفس القائمة');
  run(`apiAdmListAct('${adminTok}', '${m}', 'merge', { into: '${into}' })`);
  eq(run(`Db.get('Lists', '${m}').status`), 'merged');
  const r = run(`Db.insert('Lists', { type: 'ac', list: 'sym', ar: 'كلام فارغ', status: 'pending', created_by: 'x', sort: 999 }).item_id`);
  run(`apiAdmListAct('${adminTok}', '${r}', 'reject', {})`);
  eq(run(`Db.get('Lists', '${r}').status`), 'rejected');
  eq(run(`apiAdmBoot('${adminTok}')`).pending, 0);
  // بند معتمد: إضافة وتعديل الترجمة
  run(`apiAdmListSave('${adminTok}', { type: 'el', list: 'parts', ar: 'كفرات باب', en: 'Door shoes' })`);
  eq(run(`listsFor_('el').parts.some(x => x.en === 'Door shoes')`), true);
});

t('اللغة: كل مستخدم يختار لغة واجهته، والترجمات تصل مع الإقلاع', () => {
  eq(run(`apiSetLang('${engTok}', 'en')`), 'en');
  const b = run(`apiEngBoot('${engTok}')`);
  eq(b.me.lang, 'en');
  if (!b.i18n.some(p => p[0] === 'لا يبرد' && p[1] === 'Not cooling')) throw new Error('الترجمات ناقصة');
  run(`apiSetLang('${acTok}', 'en')`);
  eq(run(`apiConBoot('${acTok}')`).me.lang, 'en');
  eq(run("apiReqBoot('warif2')").i18n.length > 10, true);
});

t('الملاحظة والعطل والإجراء: قائمة الإجراء تُضاف للملف القائم، والتقرير يحفظ الإجراء، والمهندس يرفع طلباً بملاحظة حرة وصورة', () => {
  run(`Db.all('Lists').filter(l => l.list === 'action').forEach(l => Db.remove('Lists', l.item_id))`);
  eq(run(`listsFor_('ac').action.length`), 0);
  eq(run('seedMissingLists_()') > 0, true);
  eq(run('seedMissingLists_()'), 0);
  eq(run(`listsFor_('ac').action.some(x => x.ar === 'تعبئة فريون 60%' && x.en === 'Freon refill 60%')`), true);
  const b = run(`apiEngBoot('${engTok}')`);
  eq(b.syms.ac.includes('لا يبرد'), true);
  const h = b.hotels.find(x => x.id === HID);
  eq(h.cons.ac.name, 'مؤسسة التبريد'); eq(h.cons.ac.resp, 30);
  eq(h.floors.find(f => f.name === 'الدور 7').rooms.includes('712'), true);
  const fl = h.floors.find(f => f.name === 'الدور 7').id;
  const r = run(`apiEngCreate('${engTok}', { hotel_id: '${HID}', type: 'ac', floor_id: '${fl}', room: '703', symptom: 'صوت طقطقة من الوحدة', photos: ['data:image/jpeg;base64,AAAA'] })`);
  const o = run(`Db.get('WorkOrders', '${r.id}')`);
  eq(o.symptom, 'صوت طقطقة من الوحدة'); eq(!!o.photos, true);
  throws(`apiEngCreate('${engTok}', { hotel_id: '${HID}', type: 'ac', symptom: 'x' })`, 'الدور');
  run(`apiConAct('${acTok}', 'submit', '${r.id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-703-A', sym: 'صوت مرتفع', part: 'المروحة', cause: ['اتساخ'], action: ['تعبئة فريون 60%'], gas: 'R22', pb: '٠', pa: '٤٢', follow: 'لا' })`);
  const rep = run(`apiEngBoot('${engTok}')`).orders.find(x => x.id === r.id).reports.slice(-1)[0];
  eq(rep.action.join(), 'تعبئة فريون 60%');
  // النسبة من الضغط (الأرقام العربية تُقرأ): R22 من ٠ إلى ٤٢ = 60%
  eq(rep.pa, '42'); eq(Number(rep.fraw), 60);
  // الخدمات مسعّرة وتُجمع في الكشف الشهري بعد الإغلاق، والإجراءات العامة القديمة أُوقفت
  const ctr = run(`Db.find('Contracts', c => c.type === 'ac').contract_id`);
  throws(`apiAdmSaveContractPrices('${adminTok}', '${ctr}', { 'تعبئة فريون 60%': 'abc' })`, 'السعر');
  run(`apiAdmSaveContractPrices('${adminTok}', '${ctr}', { 'تعبئة فريون 60%': '120', 'استبدال كمبروسر': '2400', 'تغيير ريموت': '' })`);
  eq(JSON.stringify(run(`pricesOf_(Db.get('Contracts', '${ctr}'))`)), JSON.stringify({ 'تعبئة فريون 60%': 120, 'استبدال كمبروسر': 2400 }));
  eq(run(`apiEngBoot('${engTok}')`).hotels.find(x => x.id === HID).cons.ac.prices['استبدال كمبروسر'], 2400);
  // خدمات التكييف قائمة خاصة بكل عقد: تُنسخ عند الترقية، وتُحفظ مع الأسعار، وتصل للفني
  run(`apiAdmSaveContractPrices('${adminTok}', '${ctr}', pricesOf_(Db.get('Contracts', '${ctr}')), [{ ar: 'تغيير ريموت', en: 'Remote' }, { ar: 'خدمة خاصة بالعقد', en: '' }], 'ملحق العقد 1')`);
  eq(run(`svcOf_(Db.get('Contracts', '${ctr}')).map(x => x.ar).join()`), 'تغيير ريموت,خدمة خاصة بالعقد', 'خدمات العقد');
  // الخدمة بلا سعر = غير مشمولة فلا تظهر للفني، وتظهر متى سُعّرت (بلاغ 29 نوفمبر)
  eq(run(`apiConBoot('${acTok}')`).hotels.find(x => x.id === HID).cons.ac.services.some(x => x.ar === 'خدمة خاصة بالعقد'), false, 'بلا سعر لا تظهر');
  run(`apiAdmSaveContractPrices('${adminTok}', '${ctr}', Object.assign(pricesOf_(Db.get('Contracts', '${ctr}')), { 'خدمة خاصة بالعقد': 40, 'تغيير ريموت': 30 }), svcOf_(Db.get('Contracts', '${ctr}')), 'ملحق العقد 2', '2020-01-01')`);
  eq(run(`apiConBoot('${acTok}')`).hotels.find(x => x.id === HID).cons.ac.services.some(x => x.ar === 'خدمة خاصة بالعقد'), true, 'الفني يرى خدمات عقده');
  run(`Db.insert('Lists', { type: 'ac', list: 'action', ar: 'تعبئة غاز', en: 'x', status: 'active', created_by: 'system', sort: 1 })`);
  run('seedMissingLists_()');
  eq(run(`Db.find('Lists', l => l.ar === 'تعبئة غاز').status`), 'rejected');
  run(`apiEngAct('${engTok}', '${r.id}', 'close', { sat: 'good' })`);
  const k = run(`apiKpiBoot('${engTok}')`);
  const con = run(`Db.find('Contractors', c => c.name === 'مؤسسة التبريد').con_id`);
  eq(k.prices[con + '|تعبئة فريون 60%'], 120);
  const row = k.rows.find(x => x.con === con && x.hotel === HID && x.month === k.month);
  eq(row.d.acts['تعبئة فريون 60%'], 1);
});

t('الصيانة الدورية للمصاعد: زيارة واحدة لكل مصاعد العقد، والبند O أو المتوقف يفتح متابعة، و«لا ينطبق» يُتذكَّر', () => {
  const b = run(`apiConBoot('${elTok}')`);
  const h = b.hotels.find(x => x.id === HID);
  eq(h.mine.join(), 'مصعد النزلاء 1');
  const ok = 'x'.repeat(38), withO = 'x'.repeat(4) + 'o' + 'x'.repeat(3) + 'nnn' + 'x'.repeat(27);
  throws(`apiConAct('${elTok}', 'new', null, { att: ['data:image/jpeg;base64,AAAA'], outcome: 'pm', units: ['مصعد النزلاء 1'], 'g|مصعد النزلاء 1': 'xx' })`, 'ناقصة');
  throws(`apiConAct('${elTok}', 'new', null, { att: ['data:image/jpeg;base64,AAAA'], outcome: 'pm', units: ['مصعد النزلاء 1'], 'g|مصعد النزلاء 1': '${ok}' })`, 'يعمل الآن');
  const r = run(`apiConAct('${elTok}', 'new', null, { att: ['data:image/jpeg;base64,AAAA'], outcome: 'pm', units: ['مصعد النزلاء 1', 'مصعد الخدمة'], techs: 'أبوبكر، حسام', 'g|مصعد النزلاء 1': '${withO}', 'w|مصعد النزلاء 1': 'نعم', 'g|مصعد الخدمة': '${ok}', 'w|مصعد الخدمة': 'لا', replaced: '', toreplace: 'فرامل P8' })`);
  const id = r.result.id, o = run(`Db.get('WorkOrders', '${id}')`);
  eq(o.kind, 'periodic'); eq(o.status, 'matching'); eq(o.symptom, 'صيانة دورية');
  const fol = run(`Db.all('WorkOrders', x => x.follow_of === '${id}')`);
  eq(fol.length, 2);
  const stop = fol.find(x => x.equip === 'مصعد الخدمة');
  eq(stop.symptom, 'متوقف'); eq(!!stop.down_from, true);
  if (!fol.find(x => x.equip === 'مصعد النزلاء 1').description.includes('5')) throw new Error('البند 5 لم يُذكر');
  eq(run(`apiConBoot('${elTok}')`).pmLast['مصعد النزلاء 1'], 'x'.repeat(8) + 'nnn' + 'x'.repeat(27));
  run(`apiEngAct('${engTok}', '${id}', 'close', { sat: 'good' })`);
  const con = run(`Db.find('Contractors', c => c.name === 'شركة المصاعد').con_id`);
  const row = run(`Kpi.rows(r => r.con_id === '${con}' && r.hotel_id === '${HID}', 6)`).find(x => x.month === run('Kpi.month(new Date())'));
  eq(row.d.pm, 1);
  eq(run(`apiKpiBoot('${engTok}')`).pmTarget[con + '|' + HID] >= 0, true);
});

t('المتعهد: أكثر من بريد، والكشف الشهري يجمع الخدمات بأسعارها من العمليات المغلقة', () => {
  const con = run(`Db.find('Contractors', c => c.name === 'مؤسسة التبريد').con_id`);
  throws(`apiAdmSaveConInfo('${adminTok}', '${con}', { emails: 'a@x.com, خطأ' })`, 'البريد غير صحيح');
  run(`apiAdmSaveConInfo('${adminTok}', '${con}', { phone: '0500000000', emails: 'Ops@Cool.sa, billing@cool.sa ops@cool.sa' })`);
  eq(run(`apiAdmBoot('${adminTok}')`).contractors.find(c => c.id === con).emails.join(), 'ops@cool.sa,billing@cool.sa');
  throws(`apiStatement('${engTok}', '${con}', 'all', '2026-10-20', '2026-10-01')`, 'الفترة');
  const empty = run(`apiStatement('${engTok}', '${con}', 'all', '2020-01-01', '2020-01-31')`);
  eq(empty.orders.length, 0); eq(empty.total, 0);
  const st = run(`apiStatement('${engTok}', '${con}', 'all', Kpi.month(new Date()))`);
  eq(st.from.slice(8), '01');
  const l = st.lines.find(x => x.svc === 'تعبئة فريون 60%');
  eq(l.qty, 1); eq(l.price, 120); eq(l.total, 120);
  eq(st.total >= 120, true); eq(st.orders.length >= 1, true); eq(st.con.emails.length, 2);
  // الكمبروسر يُسعَّر بعرض السعر المقدم على العملية (2400) لا بسعر العقد
  const cl = st.lines.find(x => x.svc === 'استبدال كمبروسر');
  eq(!!cl && cl.price === 2400 && cl.total === 2400, true, 'الكمبروسر بعرض السعر');
  // الإملاء يُوحَّد، والاسم القديم يُربط بخدمة العقد فيُسعَّر (بلاغ 29 نوفمبر: خدمات صفرية)
  eq(run(`svcNorm_('تعبىة فريون 80 ٪')`), run(`svcNorm_('تعبئة فريون 80%')`));
  const wo = st.orders.find(o => o.acts.indexOf('تعبئة فريون 60%') !== -1).id;
  run(`(function(){var o=Db.get('WorkOrders','${wo}');var r=o.report;if(typeof r==='string')r=JSON.parse(r);(Array.isArray(r)?r:[r]).forEach(function(x){if(x&&x.action&&x.action.length)x.action=x.action.concat(['ريموت قديم'])});Db.update('WorkOrders','${wo}',{report:JSON.stringify(r)})})()`);
  const st2 = run(`apiStatement('${engTok}', '${con}', 'all', Kpi.month(new Date()))`);
  eq(st2.lines.find(x => x.svc === 'ريموت قديم').price, null); if (!st2.choices.includes('تعبئة فريون 60%')) throw new Error('choices');
  throws(`apiEngSvcAlias('${acTok}', 'ريموت قديم', 'خدمة خاصة بالعقد')`, '');
  run(`apiEngSvcAlias('${engTok}', 'ريموت قديم', 'خدمة خاصة بالعقد')`);
  const st3 = run(`apiStatement('${engTok}', '${con}', 'all', Kpi.month(new Date()))`);
  eq(st3.lines.find(x => x.svc === 'ريموت قديم'), undefined); eq(st3.lines.find(x => x.svc === 'خدمة خاصة بالعقد').price, 40); eq(st3.missing, 0);
  // الاستبدال المسدد قبل الإصلاح خارج إجمالي الكشف (يُعرض للعلم)
  const cwo = st3.orders.find(o => o.acts.indexOf('استبدال كمبروسر') !== -1).id;
  run(`Db.update('WorkOrders', '${cwo}', { paid_at: new Date(), pay_pending: false, receipt: 'R-1' })`);
  const st4 = run(`apiStatement('${engTok}', '${con}', 'all', Kpi.month(new Date()))`);
  eq(st4.paidTotal, 2400); eq(st4.total, st4.lines.filter(l => !l.paid).reduce((a, l) => a + (l.total || 0), 0)); eq(st4.lines.find(x => x.svc === 'استبدال كمبروسر').paid, true);
  const co = st4.orders.find(o => o.id === cwo); eq(co.paid[co.acts.indexOf('استبدال كمبروسر')], true); eq(co.receipt, 'R-1');
  run(`Db.update('WorkOrders', '${cwo}', { pay_pending: true })`); const st5 = run(`apiStatement('${engTok}', '${con}', 'all', Kpi.month(new Date()))`); eq(st5.paidTotal, 0, 'الإصلاح قبل السداد يبقى مستحقاً'); eq(st5.total, st4.total + 2400);
  // الدمج في خدمة عقد ليست بنداً عاماً: يُنشأ بندها ويُدمج فيه
  const pid = run(`Db.insert('Lists', { type: 'ac', list: 'action', ar: 'خدمه خاصه بالعقد!', en: '', status: 'pending', created_by: 'x', sort: 999 }).item_id`);
  run(`apiAdmListAct('${adminTok}', '${pid}', 'merge', { into: 'svc:خدمة خاصة بالعقد' })`);
  const into = run(`Db.get('Lists', '${pid}').merged_into`); eq(run(`Db.get('Lists', '${into}').ar`), 'خدمة خاصة بالعقد'); eq(run(`Db.get('Lists', '${into}').status`), 'active');
  throws(`apiStatement('${acTok}', '${con}', 'all', '2026-10-01', '2026-10-31')`, 'صلاحية');
});

t('التكييف: إصلاح مباشر بمبادرة المتعهد بالخدمة المقدمة، والدخول يزامن الهيكل والقوائم', () => {
  run(`Db.update('Settings', 'schema_version', { value: 1 })`);
  run(`Db.all('Lists').filter(l => l.list === 'action' && l.type === 'ac').forEach(l => Db.remove('Lists', l.item_id))`);
  const b = run(`apiConBoot('${acTok}')`);
  eq(b.lists.action.some(x => x.ar === 'تغيير ريموت'), true);
  eq(String(run(`Db.setting('schema_version')`)), String(run('SCHEMA_VERSION')));
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  const r = run(`apiConAct('${acTok}', 'new', null, { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', hotel_id: '${HID}', floor_id: '${fl}', room: '707', sym: 'لا يبرد', part: 'المروحة', cause: ['اتساخ'], action: ['تغيير ريموت'], follow: 'لا' })`);
  const o = run(`Db.get('WorkOrders', '${r.result.id}')`);
  eq(o.kind, 'corrective'); eq(o.status, 'matching'); eq(o.room, '707');
});

t('الإجراء التصحيحي: من المطابقة يعود للمتعهد ويُغلق «فعّالاً» بالإغلاق، والمستقل يرد عليه المتعهد ويتحقق المهندس', () => {
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  const id = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '709', symptom: 'لا يبرد', name: 'سالم' })`).id;
  run(`apiConAct('${acTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-709-A', sym: 'لا يبرد', part: 'المروحة', cause: ['اتساخ'], action: ['تغيير ريموت'], follow: 'لا' })`);
  throws(`apiEngAct('${engTok}', '${id}', 'ca', {})`, 'سبب');
  run(`apiEngAct('${engTok}', '${id}', 'ca', { reason: 'صور غير واضحة', required: 'أرفق صورة الوحدة بعد العمل' })`);
  let ca = run(`Db.find('CorrectiveActions', c => c.wo_id === '${id}')`);
  eq(ca.status, 'open'); eq(run(`Db.get('WorkOrders', '${id}').status`), 'in_progress');
  const cb = run(`apiConBoot('${acTok}')`).cas; if (!cb.some(c => c.wo_id === id && c.required.includes('صورة'))) throw new Error(JSON.stringify(cb));
  run(`apiConAct('${acTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-709-A', action: ['تغيير ريموت'], follow: 'لا', note: 'أرفقت الصورة', photos: ['data:image/jpeg;base64,AA'] })`);
  eq(run(`Db.get('CorrectiveActions', '${ca.ca_id}').status`), 'responded');
  run(`apiEngAct('${engTok}', '${id}', 'close', { sat: 'ok' })`);
  ca = run(`Db.get('CorrectiveActions', '${ca.ca_id}')`); eq(ca.status, 'closed'); eq(ca.effective, 'نعم');
  // مستقل
  const con = run(`Db.find('Contractors', c => c.name === 'مؤسسة التبريد').con_id`);
  throws(`apiEngCA('${engTok}', { con_id: '${con}', hotel_id: '${HID}', reason: 'تأخر متكرر' })`, 'المطلوب');
  const r = run(`apiEngCA('${engTok}', { con_id: '${con}', hotel_id: '${HID}', reason: 'تأخر متكرر', required: 'خطة لتقليل زمن الوصول', due: '2026-12-01' })`);
  throws(`apiEngCAAct('${engTok}', '${r.id}', 'close')`, 'بانتظار رد');
  throws(`apiConCA('${acTok}', '${r.id}', '')`, 'اكتب');
  run(`apiConCA('${acTok}', '${r.id}', 'فني ثانٍ في الدوام المسائي', [])`);
  throws(`apiEngCAAct('${engTok}', '${r.id}', 'return', '')`, 'سبب الإعادة');
  run(`apiEngCAAct('${engTok}', '${r.id}', 'return', 'أرفق جدول الدوام')`);
  eq(run(`Db.get('CorrectiveActions', '${r.id}').status`), 'open'); eq(run(`Db.get('CorrectiveActions', '${r.id}').rounds`), 1);
  run(`apiConCA('${acTok}', '${r.id}', 'أرفقنا الجدول', [])`);
  run(`apiEngCAAct('${engTok}', '${r.id}', 'close', 'تم')`);
  eq(run(`apiEngBoot('${engTok}')`).cas.find(c => c.id === r.id).effective, 'نعم');
});

t('مدير الفندق: يطّلع على عمليات فندقه وأدائه فقط، ولا إجراء سوى ملاحظة تصل لمهندس الصيانة', () => {
  const pw = run(`apiAdmAddUser('${adminTok}', { name: 'مدير وارف', role: 'gm', username: 'gm.warif', hotel_ids: ['${HID}'] })`).password;
  run(`Auth.changePassword(apiStaffLogin('gm.warif', '${pw}').token, 'Gm2026xxx')`);
  const tok = run(`apiStaffLogin('gm.warif', 'Gm2026xxx')`).token;
  const b = run(`apiEngBoot('${tok}')`);
  eq(b.me.role, 'gm'); eq(b.hotels.length, 1); eq(b.hotels[0].id, HID);
  { const uid = run(`Db.find('Users', function (u) { return u.username === 'gm.warif'; }).user_id`);
    run(`apiAdmEditUser('${adminTok}', '${uid}', { role: 'fo', hotel_ids: ['${HID}'] })`);
    eq(run(`apiEngBoot(apiStaffLogin('gm.warif', 'Gm2026xxx').token)`).me.role, 'fo', 'تعديل الدور يسري ويبقى الدخول');
    throws(`apiAdmEditUser('${adminTok}', '${uid}', { role: 'sup', hotel_ids: ['${HID}'] })`, 'الإشراف');
    throws(`apiAdmEditUser('${adminTok}', '${uid}', { role: 'fo', hotel_ids: [] })`, 'فندقاً');
    eq(JSON.parse(run(`Db.get('Users', '${uid}').edit_log`)).length, 1, 'سجل التعديل');
    run(`apiAdmEditUser('${adminTok}', '${uid}', { role: 'gm', hotel_ids: ['${HID}'] })`); }
  eq(b.orders.every(o => o.hotel_id === HID), true);
  eq(run(`apiKpiBoot('${tok}')`).rows.every(r => r.hotel === HID), true);
  const any = b.orders[0].id;
  throws(`apiEngAct('${tok}', '${any}', 'close', { sat: 'good' })`, 'صلاحية');
  // مدير الفندق يرفع طلب صيانة من صفحته (قرار 5 ديسمبر): كطلب الباركود بلا أولوية
  throws(`apiEngCreate('${tok}', { hotel_id: '${HID}', type: 'ac', symptom: 'x' })`, 'الدور');
  { const fl0 = run(`Db.all('Floors', f => f.hotel_id === '${HID}')[0].floor_id`);
    const gid = run(`apiEngCreate('${tok}', { hotel_id: '${HID}', type: 'ac', floor_id: '${fl0}', room: 'GM-TEST-77', symptom: 'لا يبرد', priority: 'urgent' })`).id;
    const go = run(`Db.get('WorkOrders', '${gid}')`); eq(go.source, 'requester'); eq(go.priority, 'normal');
    run(`Orders.engAct({ id: 'x', role: 'admin' }, '${gid}', 'stop', { note: 'طلب تجريبي' })`); }
  throws(`apiNote('${tok}', { wo_id: '${any}', text: '' })`, 'اكتب');
  run(`apiNote('${tok}', { wo_id: '${any}', text: 'النزيل في الغرفة يشتكي، الرجاء الإسراع' })`);
  run(`apiNote('${tok}', { hotel_id: '${HID}', service: 'wa', text: 'رائحة عند منطقة النفايات' })`);
  const mine = run(`apiEngBoot('${tok}')`).notes;
  eq(mine.length, 2); eq(mine.find(n => n.service === 'wa').to, 'sup');
  const eng = run(`apiEngBoot('${engTok}')`).notes;
  eq(eng.length, 1); eq(eng[0].wo_id, any);
  run(`apiNoteSeen('${engTok}', '${eng[0].id}')`);
  eq(!!run(`apiEngBoot('${tok}')`).notes.find(n => n.wo_id === any).seen, true);
  throws(`apiAdmAddUser('${adminTok}', { name: 'x', role: 'boss', username: 'xx.boss', hotel_ids: [] })`, 'دور');
});

t('التسهيلات: تنبيه الرافع بطلب مفتوح لنفس الموقع، واقتراح الجزء والسبب، وضغط الفريون، والمطابقة الجماعية', () => {
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  const a = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '711', symptom: 'لا يبرد', name: 'سالم' })`).id;
  const b = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '713', symptom: 'لا يبرد', name: 'سالم' })`).id;
  const op = run(`apiReqBoot('WARIF2')`).open;
  if (!op.some(o => o.id === a && o.room === '711' && o.floor_id === fl)) throw new Error(JSON.stringify(op));
  run(`apiConAct('${acTok}', 'submit', '${a}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-711-A', sym: 'لا يبرد', part: 'المروحة', cause: ['اتساخ'], action: ['تعبئة فريون 60%'], gas: 'R22', pb: '٠', pa: '٤٢', gas: 'R410A', pb: '50', pa: '128', follow: 'لا' })`);
  run(`apiConAct('${acTok}', 'submit', '${b}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-713-A', sym: 'لا يبرد', part: 'المروحة', cause: ['اتساخ'], action: ['تغيير ريموت'], follow: 'لا' })`);
  const rep = run(`Db.get('WorkOrders', '${a}').report`); const r0 = (typeof rep === 'string' ? JSON.parse(rep) : rep).slice(-1)[0];
  eq(r0.gas, 'R410A'); eq(String(r0.pa), '128');
  const sg = run(`apiConBoot('${acTok}')`).sugg['لا يبرد']; eq(sg.part[0], 'المروحة'); eq(sg.cause[0], 'اتساخ');
  throws(`apiEngBulkClose('${acTok}', ['${a}'], 'good')`, 'صلاحية');
  const r = run(`apiEngBulkClose('${engTok}', ['${a}', '${b}'], 'good')`);
  eq(r.n, 2); eq(run(`Db.get('WorkOrders', '${a}').status`), 'closed'); eq(run(`Db.get('WorkOrders', '${b}').sat`), 'good');
  eq(run(`apiReqBoot('WARIF2')`).open.some(o => o.id === a), false);
});

let waPin, pcPin, mgrTok, supTok;
t('الإشراف: مدير الإشراف بكلمة مرور من فريق التشغيل، والمشرف الميداني بلا كلمة مرور يختار رقمه أول مرة ويُرفض المحجوز', () => {
  const pw0 = run(`apiAdmAddUser('${adminTok}', { name: 'مدير الإشراف', role: 'supmgr', username: 'sup.mgr', hotel_ids: ['${HID}'] })`).password;
  if (!pw0) throw new Error('مدير الإشراف بلا كلمة مؤقتة');
  run(`apiAdmAddUser('${adminTok}', { name: 'علي المشرف', role: 'sup', username: 'sup.ali', hotel_ids: ['${HID}'] })`);
  throws(`apiSupSetPin('sup.mgr', '135792')`, 'فريق التشغيل');
  const l = run(`apiStaffLogin('sup.mgr', '${pw0}')`); eq(l.role, 'supmgr'); eq(l.must, true);
  run(`apiChangePassword('${l.token}', 'Supmgr#2026x')`);
  mgrTok = run(`apiStaffLogin('sup.mgr', 'Supmgr#2026x')`).token;
  eq(run(`apiEngBoot('${mgrTok}')`).supmgr, true);
  eq(run(`apiSupBoot('${mgrTok}')`).me.role, 'supmgr');
  throws(`apiSupSetPin('sup.ali', '111111')`, 'أصعب');
  throws(`apiSupSetPin('nobody', '135792')`, 'غير معرّف');
  throws(`apiSupSetPin('sup.ali', '${acPin}')`, 'محجوز');
  supTok = run(`apiSupSetPin('sup.ali', '246813')`).token;
  throws(`apiSupSetPin('sup.ali', '135792')`, 'محدد من قبل');
  const r = run(`apiPinWebLogin('246813')`); eq(r.kind, 'sup'); eq(r.boot.me.role, 'sup');
  eq(run(`apiPinWebLogin('${acPin}')`).kind, 'con');
  const us = run(`apiAdmBoot('${adminTok}')`).users;
  eq(us.find(x => x.username === 'sup.ali').pinSet, true); eq(us.find(x => x.username === 'sup.mgr').pinSet, null);
  const mid = us.find(x => x.username === 'sup.mgr').id;
  throws(`apiAdmEditUser('${adminTok}', '${mid}', { role: 'sup' })`, 'نوع الدخول');
});

t('النفايات: باركود منطقة النفايات بتحقق الموقع، للمتعهد أو المشرف، والأسئلة الأربعة والتقييم', () => {
  throws(`apiAdmSaveContract('${adminTok}', { name: 'شركة النظافة', type: 'wa', hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}' })`, 'الرفع');
  waPin = run(`apiAdmSaveContract('${adminTok}', { name: 'شركة النظافة', type: 'wa', hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}', wa_per_week: 3 })`).pin;
  throws(`apiAdmSaveHotelOps('${adminTok}', '${HID}', { geo: 'هنا' })`, 'الإحداثيات');
  run(`apiAdmSaveHotelOps('${adminTok}', '${HID}', { geo: 'https://www.google.com/maps/place/x/@21.4225,39.8262,17z', geo_radius: 150, wa_carts: 6 })`);
  const b = run(`apiWaBoot('WARIF2')`); eq(b.hotel.carts, 6); eq(b.hotel.geo, true); eq(b.perWeek, 3);
  run(`CacheService.getScriptCache().remove('F_con_${HID}')`);
  const near = { lat: 21.4230, lng: 39.8265, acc: 20 }, far = { lat: 21.4425, lng: 39.8262, acc: 20 };
  throws(`apiWaLogin('WARIF2', '${waPin}', null)`, 'الموقع مطلوب');
  throws(`apiWaLogin('WARIF2', '${waPin}', ${JSON.stringify(far)})`, 'خارج');
  throws(`apiWaLogin('WARIF2', '${acPin}', ${JSON.stringify(near)})`, 'النفايات');
  const w = run(`apiWaLogin('WARIF2', '${waPin}', ${JSON.stringify(near)})`); eq(w.role, 'contractor');
  throws(`apiWaSubmit('${w.token}', 'WARIF2', { truck: 'نعم', removed: 'لا', washed: 'نعم', rating: 4 }, ${JSON.stringify(near)})`, 'العربات');
  throws(`apiWaSubmit('${w.token}', 'WARIF2', { truck: 'نعم', removed: 'نعم', washed: 'نعم' }, ${JSON.stringify(near)})`, 'قيّم');
  throws(`apiWaSubmit('${w.token}', 'WARIF2', { truck: 'نعم', removed: 'نعم', washed: 'نعم', rating: 4 }, ${JSON.stringify(far)})`, 'خارج');
  run(`apiWaSubmit('${w.token}', 'WARIF2', { truck: 'نعم', removed: 'نعم', washed: 'نعم', rating: 4 }, ${JSON.stringify(near)})`);
  const s = run(`apiWaLogin('WARIF2', '246813', ${JSON.stringify(near)})`); eq(s.role, 'sup');
  const r = run(`apiWaSubmit('${s.token}', 'WARIF2', { truck: 'لا', left_carts: 5, rating: 2, note: 'لم تحضر' }, ${JSON.stringify(near)})`);
  const v = run(`Db.get('WasteVisits', '${r.id}')`); eq(v.removed, 'لا'); eq(v.by_name, 'علي المشرف');
  const sb = run(`apiSupBoot('${mgrTok}')`); eq(sb.waste.length, 2); eq(sb.hotels[0].wa.perWeek, 3);
  { const td = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10), wcon = run(`Db.all('Contractors').find(c => c.type === 'wa').con_id`);
    const ws = run(`apiOpsStatement('${mgrTok}', '${wcon}', 'all', '${td}', '${td}')`); eq(ws.rows.length, 2); eq(ws.con.type, 'wa'); eq(typeof ws.X.expected, 'number');
    throws(`apiOpsStatement('${engTok}', '${wcon}', 'all', '${td}', '${td}')`, ''); }
  // ملاحظة مدير الفندق للإشراف تصل لمدير الإشراف
  eq(sb.notes.some(n => n.service === 'wa'), true);
  run(`apiNoteSeen('${mgrTok}', '${sb.notes.find(n => n.service === 'wa').id}')`);
  throws(`apiNoteSeen('${supTok}', '${sb.notes[0].id}')`, 'صلاحية');
});

t('المكافحة: دورية لكل نوع مرفق، بلاغ المشرف، معالجة المتعهد تُنجز البلاغ، والمصائد', () => {
  pcPin = run(`apiAdmSaveContract('${adminTok}', { name: 'مكافحة الخليج', type: 'pc', hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}' })`).pin;
  const fl = run(`floorsOf_('${HID}')`);
  const svc = fl.find(f => f.kind === 'service') || fl[0];
  throws(`apiSupAddZone('${supTok}', '${HID}', '${svc.id}', 'المطبخ الرئيسي', 'المطبخ')`, 'صلاحية');
  run(`apiSupAddZone('${mgrTok}', '${HID}', '${svc.id}', 'المطبخ الرئيسي', 'المطبخ')`);
  throws(`apiPestSchedule('${mgrTok}', '${HID}', { 'المطبخ': 'x' })`, 'الدورية');
  run(`apiPestSchedule('${mgrTok}', '${HID}', { 'غرف النزلاء': 30, 'المطبخ': 7 })`);
  let st = run(`apiSupBoot('${mgrTok}')`).pest.hotels[HID].floors;
  const zones = [].concat(...st.map(f => f.zones));
  const kitchen = zones.find(z => z.name === 'المطبخ الرئيسي'), room = zones.find(z => z.name === '712');
  eq(kitchen.ftype, 'المطبخ'); eq(kitchen.every, 7); eq(kitchen.overdue, true); eq(room.ftype, 'غرف النزلاء');
  throws(`apiPestFlag('${supTok}', { hotel_id: '${HID}', zone: '${room.id}', kind: 'infest' })`, 'الآفة');
  run(`apiPestFlag('${supTok}', { hotel_id: '${HID}', zone: '${room.id}', kind: 'ready' })`);
  run(`apiPestFlag('${supTok}', { hotel_id: '${HID}', zone: '${kitchen.id}', kind: 'infest', pests: ['صراصير'], note: 'تحت المغسلة' })`);
  const ct = run(`apiConLogin('WARIF2', '${pcPin}', ${JSON.stringify({ lat: 21.4230, lng: 39.8265, acc: 20 })})`).token;
  const cb = run(`apiConBoot('${ct}')`); eq(cb.me.type, 'pc'); eq(cb.pest.flags.filter(f => f.status === 'open').length, 2);
  throws(`apiPestLog('${ct}', { hotel_id: '${HID}', zones: ['${room.id}'], kind: 'spray', finding: 'none' })`, 'المادة');
  const r = run(`apiPestLog('${ct}', { hotel_id: '${HID}', zones: ['${room.id}', '${kitchen.id}'], kind: 'spray', pests: ['صراصير'], material: 'جل', finding: 'light' })`);
  eq(r.result.flags, 2);
  st = run(`apiSupBoot('${mgrTok}')`).pest;
  const k2 = [].concat(...st.hotels[HID].floors.map(f => f.zones)).find(z => z.id === kitchen.id);
  eq(k2.overdue, false); eq(k2.flags.length, 0); eq(st.flags.filter(f => f.status === 'done').length, 2);
  const tp = run(`apiPestTrap('${ct}', 'place', { hotel_id: '${HID}', zone: '${kitchen.id}', kind: 'محطة طعوم قوارض', every_days: 7 })`).result;
  eq(tp.label, 'T-01');
  run(`apiPestTrap('${ct}', 'check', { trap_id: '${tp.id}', result: 'نظيفة' })`);
  eq(run(`apiConBoot('${ct}')`).pest.hotels[HID].traps[0].result, 'نظيفة');
  run(`apiPestTrap('${ct}', 'remove', { trap_id: '${tp.id}' })`);
  eq(run(`apiConBoot('${ct}')`).pest.hotels[HID].traps.length, 0);
  // مصيدة في كل منطقة محددة دفعة واحدة، بترقيم متتابع
  const zs2 = [].concat(...st.hotels[HID].floors.map(f => f.zones)).slice(0, 3).map(z => z.id);
  const tp2 = run(`apiPestTrap('${ct}', 'place', { hotel_id: '${HID}', zones: ${JSON.stringify(zs2)}, kind: 'محطة طعوم قوارض', every_days: 14 })`).result;
  eq(tp2.labels.join(','), 'T-02,T-03,T-04');
  // دورية فحص المصائد من مدير الإشراف: 1–3 أيام، والافتراضي 3، وتطبَّق على كل مصائد الفندق
  eq(run(`apiConBoot('${ct}')`).pest.hotels[HID].traps[0].every, 3);
  throws(`apiPestSchedule('${mgrTok}', '${HID}', { __traps: 5 })`, 'المصائد');
  run(`apiPestSchedule('${mgrTok}', '${HID}', { __traps: 2 })`);
  const cb2 = run(`apiConBoot('${ct}')`).pest.hotels[HID]; eq(cb2.trapEvery, 2); eq(cb2.traps[0].every, 2);
  eq(run(`apiSupBoot('${mgrTok}')`).pest.hotels[HID].schedule.__traps, undefined);
  const tr2 = run(`apiConBoot('${ct}')`).pest.hotels[HID].traps; eq(tr2.length, 3); eq(tr2.map(t => t.zone).sort().join(), zs2.slice().sort().join());
  tr2.forEach(t => run(`apiPestTrap('${ct}', 'remove', { trap_id: '${t.id}' })`));
  // تقرير إتمام المكافحة وتقرير المصائد الشهريان (للإشراف والمتعهد)
  const pcCid = run(`Auth.session('${ct}').id`), mon = run(`Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM')`);
  const cr = run(`apiPcCompletion('${mgrTok}', '${pcCid}', '${HID}', '${mon}')`);
  if (!cr.floors.length) throw new Error('completion: no floors'); eq(cr.head.hotelId, HID);
  const allZ = [].concat(...cr.floors.map(f => f.rooms.concat(...Object.values(f.fac))));
  if (!allZ.every(z => z.req >= 1 && z.done <= z.req)) throw new Error('completion: req/done');
  eq(cr.sum.rooms[1], [].concat(...cr.floors.map(f => f.rooms)).length);
  // حالات غرف النزلاء الأربع ومؤشراتها الثلاثة (قرار 29 نوفمبر)
  const gz = [].concat(...cr.floors.map(f => f.rooms)), G = cr.sum.g;
  if (!gz.every(z => ['ok', 'late', 'no', 'rep'].includes(z.st))) throw new Error('completion: guest state');
  eq(G.tot, gz.length); eq(G.ok + G.late + G.no + G.rep, G.tot); eq(G.cov, gz.filter(z => z.cnt > 0).length);
  if (!(G.clean <= G.cov && G.on <= G.tot && G.cyc >= 1)) throw new Error('completion: measures');
  if (gz.some(z => z.cnt > 0 && (z.st === 'late' || z.st === 'no'))) throw new Error('completion: sprayed room marked not done');
  eq(cr.sum.rooms[0], G.ok + G.rep);
  if (!cr.floors.every(f => typeof f.svc === 'boolean')) throw new Error('completion: floor svc');
  const tset = new Set(cr.head.resTypes.concat(cr.head.svcTypes)); if (!cr.head.types.every(t => tset.has(t))) throw new Error('completion: types split');
  cr.floors.forEach(f => Object.keys(f.fac).forEach(t => { if (!(f.svc ? cr.head.svcTypes : cr.head.resTypes).includes(t)) throw new Error('completion: type in wrong part'); }));
  const trp = run(`apiPcTrapReport('${ct}', '${pcCid}', '${HID}', '${mon}')`);
  eq(trp.head.every, 2); if (trp.rows.length < 3) throw new Error('trap report rows ' + trp.rows.length);
  throws(`apiPcCompletion('${acTok}', '${pcCid}', '${HID}', '${mon}')`, 'مصرح');
  // متعهد التكييف لا يسجّل مكافحة
  throws(`apiPestLog('${acTok}', { hotel_id: '${HID}', zones: ['${room.id}'], kind: 'inspect', finding: 'none' })`, 'المكافحة');
  // متعهد المكافحة يسجّل من الويب أيضاً (بلا باركود)
  const wt = run(`apiPinWebLogin('${pcPin}')`).token;
  // قائد فريق المكافحة: رقم خاص بصلاحيات الشركة، ومعالجته موسومة باسمه
  const pcc = run(`Db.all('Contracts').find(c => c.type === 'pc').contract_id`);
  const lpc = run(`apiAdmLeadPin('${adminTok}', '${pcc}', 'أبو فهد')`).pin;
  const LP = run(`apiPinWebLogin('${lpc}')`); eq(LP.kind, 'con'); eq(!!LP.boot.claims, true);
  run(`apiPestLog('${LP.token}', { hotel_id: '${HID}', zones: ['${room.id}'], kind: 'inspect', finding: 'none' })`);
  eq(run(`Db.all('PestLogs').slice(-1)[0].by_name`), 'أبو فهد (قائد الفريق)');
  eq(run(`apiPestLog('${wt}', { hotel_id: '${HID}', zones: ['${room.id}', '${kitchen.id}'], kind: 'inspect', finding: 'none' })`).result.flags >= 0, true);
  // منع التكرار: المنطقة نفسها بالنوع نفسه في اليوم نفسه لا تُسجَّل، ويُسجَّل غيرها، وبلاغ إصابة بعد الرش يسمح برشة ثانية
  const z3 = zones.find(z => z.name === '711' || (z.id !== room.id && z.id !== kitchen.id && !z.fac));
  const d1 = run(`apiPestLog('${ct}', { hotel_id: '${HID}', zones: ['${room.id}', '${z3.id}'], kind: 'spray', pests: ['صراصير'], material: 'جل', finding: 'none' })`).result;
  eq(d1.saved, 1); eq(d1.dups.length, 1); eq(d1.dups[0].n, room.name);
  throws(`apiPestLog('${ct}', { hotel_id: '${HID}', zones: ['${room.id}', '${z3.id}'], kind: 'spray', pests: ['صراصير'], material: 'جل', finding: 'none' })`, 'رُشّت اليوم');
  run(`var t0=Date.now();while(Date.now()<t0+3){} apiPestFlag('${supTok}', { hotel_id: '${HID}', zone: '${z3.id}', kind: 'infest', pests: ['صراصير'] })`);
  eq(run(`apiPestLog('${ct}', { hotel_id: '${HID}', zones: ['${z3.id}'], kind: 'spray', pests: ['صراصير'], material: 'جل', finding: 'light' })`).result.saved, 1);
  // التكرار السابق يُوسم بالترقية (dupScan) فلا يُحسب، ولا يُحذف
  run(`Db.insert('PestLogs', { hotel_id: '${HID}', con_id: Db.all('PestLogs').slice(-1)[0].con_id, zones: '${room.id}', kind: 'spray', material: 'جل', finding: 'none', at: new Date() })`);
  const sc = run(`Ops.dupScan('${HID}')`), lid = run(`Db.all('PestLogs').slice(-1)[0].log_id`);
  eq((sc[lid] || []).join(), room.id);
});

t('التقييم الدوري: يصدره المختص لفترة يختارها، ويُحفظ بدرجته وقراره ويظهر في التقارير', () => {
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10), from = yesterday.slice(0, 8) + '01';
  const wa = run(`Db.find('Contractors', c => c.type === 'wa').con_id`), ac = run(`Db.find('Contractors', c => c.type === 'ac').con_id`);
  throws(`apiEvalPreview('${engTok}', '${wa}', '${from}', '${today}')`, 'صلاحية');
  throws(`apiEvalPreview('${mgrTok}', '${ac}', '${from}', '${today}')`, 'صلاحية');
  const p = run(`apiEvalPreview('${mgrTok}', '${wa}', '${from}', '${today}')`);
  eq(p.X.visits, 2); eq(p.X.noTruck, 1); eq(p.V.wash, 100); eq(p.V.clean, 60);
  throws(`apiEvalIssue('${mgrTok}', '${wa}', '${from}', '${today}', 'ممتاز', '')`, 'القرار');
  run(`apiEvalIssue('${mgrTok}', '${wa}', '${from}', '${today}', 'مستمر مع خطة تحسين', 'تأخر الشاحنة مرة')`);
  const ev = run(`apiSupBoot('${mgrTok}')`).evals; eq(ev.length, 1); eq(ev[0].from, from); eq(ev[0].decision, 'مستمر مع خطة تحسين');
  const pa = run(`apiEvalPreview('${engTok}', '${ac}', '${from}', '${today}')`); if (pa.V.resp == null && pa.X.orders === 0) throw new Error('no ac data');
  run(`apiEvalIssue('${engTok}', '${ac}', '${from}', '${today}', 'مستمر', '')`);
  eq(run(`apiEngBoot('${engTok}')`).evals.length, 1);
  eq(run(`apiConBoot('${acTok}')`).evals.length, 1);
  const pc = run(`Db.find('Contractors', c => c.type === 'pc').con_id`);
  const pp = run(`apiEvalPreview('${mgrTok}', '${pc}', '${from}', '${today}')`); eq(pp.X.flags, 3); eq(pp.X.open, 0);
});

t('سليم: يسجّل المتعهد ما فحصه، ويُحسب داخلياً في موثوقية البلاغات لا على المتعهد', () => {
  run(`(function () { var d; while ((d = Orders.dupOpen(Orders.hotelByCode('WARIF2').hotel_id, 'el', '', '', 'مصعد النزلاء 1'))) Db.update('WorkOrders', d.wo_id, { status: 'rejected', decision: 'stop', reject_reason: 'أُوقف: تنظيف الاختبار' }); })()`);
  const id = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد النزلاء 1', symptom: 'صوت أو اهتزاز', name: 'نورة' })`).id;
  throws(`apiConAct('${elTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'ok', working: 'نعم' })`, 'ما فحصته');
  run(`apiConAct('${elTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'ok', working: 'نعم', checked: ['الماكينة', 'الحبال'], note: 'لا صوت عند التشغيل' })`);
  run(`apiEngAct('${engTok}', '${id}', 'close', { sat: 'good' })`);
  const rows = run(`Kpi.rows(function(){return true}, 2)`).filter(r => r.hotel === HID);
  const ok = rows.reduce((a, r) => a + (r.d.okN || 0), 0), rep = rows.reduce((a, r) => a + (r.d.repN || 0), 0);
  if (!(ok >= 1 && rep >= ok)) throw new Error('okN ' + ok + ' repN ' + rep);
  if (!rows.some(r => r.d.okBy && r.d.okBy['نورة'])) throw new Error('okBy');
});

t('المصاعد بعد العرض: بانتظار الاعتماد والسداد، والإصلاح قبل السداد ثم تسجيل السداد بعد الإغلاق، وإشعار إدارتهم بالبريد', () => {
  const id = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد النزلاء 1', symptom: 'الباب لا يُغلق', name: 'نورة' })`).id;
  run(`apiConAct('${elTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'diag', part: 'حساس الباب', rec: ['حساس باب'], working: 'نعم' })`);
  run(`apiEngRfq('${engTok}', '${id}')`);
  run(`apiEngAct('${engTok}', '${id}', 'quote', { amount: 1200, no: 'Q-90' })`);
  run(`apiEngAct('${engTok}', '${id}', 'decide', { decision: 'con' })`);
  eq(run(`Db.get('WorkOrders', '${id}').status`), 'pay');
  const n0 = sentMail.length;
  const r = run(`apiEngAct('${engTok}', '${id}', 'prepay', { date: '2026-10-25' })`);
  eq(r.mailed, 'sales@lift.sa,ops@lift.sa'); eq(sentMail.length, n0 + 1); if (!sentMail[n0].to.subject.includes('قبل السداد')) throw new Error('subject');
  const o = run(`Db.get('WorkOrders', '${id}')`); eq(o.status, 'in_progress'); eq(o.pay_pending, true);
  const j = run(`apiConBoot('${elTok}')`).jobs.find(x => x.id === id); if (!j.note.includes('قبل السداد')) throw new Error(j.note);
  eq(run(`apiEngBoot('${engTok}')`).orders.find(x => x.id === id).pay_pending, true);
  run(`apiConAct('${elTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', part: 'حساس الباب', cause: ['تآكل طبيعي'], working: 'نعم', follow: 'لا' })`);
  run(`apiEngAct('${engTok}', '${id}', 'close', { sat: 'good' })`);
  run(`apiEngAct('${engTok}', '${id}', 'paid', { receipt: 'R-5' })`);
  const o2 = run(`Db.get('WorkOrders', '${id}')`); eq(o2.status, 'closed'); eq(o2.pay_pending, false); eq(!!o2.paid_at, true);
  if (!sentMail[sentMail.length - 1].to.subject.includes('إشعار سداد')) throw new Error('paid mail');
  throws(`apiEngAct('${engTok}', '${id}', 'paid', {})`, 'ليست بانتظار السداد');
});

t('تيليجرام: طلب التكييف يُنشر في مجموعة الفندق، وأول من يضغط «أستلمه» يستلمه، والتنبيه عند عدم الاستلام', () => {
  throws(`apiAdmTgCode('${adminTok}', '${HID}')`, 'البوت');
  throws(`apiAdmTgSetup('${adminTok}', 'abc')`, 'غير صحيح');
  eq(run(`apiAdmTgSetup('${adminTok}', '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ')`).bot, 'AwanBot');
  eq(triggers.filter(t => t.getHandlerFunction() === 'tgPoll').length, 1);
  const code = run(`apiAdmTgCode('${adminTok}', '${HID}')`).code;
  tgQueue.push({ update_id: 1, message: { chat: { id: -100777 }, text: '/link ' + code } });
  run(`tgPoll()`);
  eq(String(run(`Db.get('Hotels', '${HID}').tg_chat`)), '-100777');
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  const n0 = tgCalls.length;
  const id = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '714', symptom: 'لا يبرد', name: 'سالم' })`).id;
  const sent = tgCalls.slice(n0).find(c => c.m === 'sendMessage');
  eq(sent.p.chat_id, '-100777'); if (!sent.p.text.includes(id) || !sent.p.text.includes('بانتظار الاستلام')) throw new Error(sent.p.text);
  eq(sent.p.reply_markup.inline_keyboard[0][0].callback_data, 'c|' + id);
  tgQueue.push({ update_id: 2, callback_query: { id: 'q1', data: 'c|' + id, from: { id: 9, first_name: 'أحمد', last_name: 'علي' } } });
  tgQueue.push({ update_id: 3, callback_query: { id: 'q2', data: 'c|' + id, from: { id: 10, first_name: 'خالد' } } });
  run(`tgPoll()`);
  const o = run(`Db.get('WorkOrders', '${id}')`); eq(o.claimed_by, 'أحمد علي');
  const late = tgCalls.filter(c => c.m === 'answerCallbackQuery' && c.p.callback_query_id === 'q2')[0]; if (!late.p.text.includes('أحمد علي')) throw new Error('second claim');
  const ed = tgCalls.filter(c => c.m === 'editMessageText').slice(-1)[0]; if (!ed.p.text.includes('استلمه أحمد علي') || ed.p.reply_markup.inline_keyboard.length) throw new Error(ed.p.text);
  eq(run(`apiEngBoot('${engTok}')`).orders.find(x => x.id === id).claimed_by, 'أحمد علي');
  // تنبيه لطلب لم يُستلم
  const id2 = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '713', symptom: 'لا يبرد', name: 'سالم' })`).id;
  run(`(function(){var P=PropertiesService.getScriptProperties(),p=JSON.parse(P.getProperty('TG_PEND'));p.forEach(function(x){x.due=0});P.setProperty('TG_PEND',JSON.stringify(p))})()`);
  eq(run(`JSON.parse(PropertiesService.getScriptProperties().getProperty('TG_PEND')).length`), 1);
  const n1 = tgCalls.length; run(`tgPoll()`); run(`tgPoll()`);
  eq(tgCalls.slice(n1).filter(c => c.m === 'sendMessage' && c.p.text.includes('لم يُستلم')).length, 1);
  // الحالة تتحدّث مع الإجراءات
  run(`apiConAct('${acTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-714-A', sym: 'لا يبرد', part: 'المروحة', cause: ['اتساخ'], action: ['تغيير ريموت'], follow: 'لا' })`);
  { const e = tgCalls.filter(c => c.m === 'editMessageText').slice(-1)[0]; if (!e.p.text.includes('مطابقة')) throw new Error('refresh ' + e.p.text + ' ' + run(`Db.get('WorkOrders', '${id}').status`)); }
  // المصاعد لا تُنشر
  const n2 = tgCalls.length; run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد النزلاء 1', symptom: 'متوقف', name: 'سالم' })`);
  eq(tgCalls.slice(n2).filter(c => c.m === 'sendMessage').length, 0);
});

t('تيليجرام: المجموعة المرقّاة يُصحَّح رقمها تلقائياً، وسبب الفشل يظهر لمشرف النظام، ونشر ما لم يصل', () => {
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  // الإرسال يفشل (البوت خارج المجموعة): يُسجَّل السبب، والطلب يبقى غير منشور
  tgReply.sendMessage = () => ({ ok: false, description: 'Forbidden: bot was kicked from the supergroup chat' });
  run(`(function () { var d; while ((d = Orders.dupOpen(Orders.hotelByCode('WARIF2').hotel_id, 'ac', '${fl}', '712', ''))) Db.update('WorkOrders', d.wo_id, { status: 'rejected', decision: 'stop', reject_reason: 'أُوقف: تنظيف الاختبار' }); })()`);
  const id = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '712', symptom: 'لا يبرد', name: 'سالم' })`).id;
  const ho = run(`apiAdmBoot('${adminTok}')`).hotels.find(h => h.id === HID);
  if (!ho.tgErr || !ho.tgErr.desc.includes('kicked')) throw new Error('err ' + JSON.stringify(ho.tgErr));
  const tr = run(`apiAdmTgTest('${adminTok}', '${HID}')`); eq(tr.ok, false); if (!(tr.missing >= 1)) throw new Error('missing');
  // رُقّيت المجموعة: الرد يحمل الرقم الجديد فيُحدَّث ويُعاد الإرسال
  tgReply.sendMessage = (p) => String(p.chat_id) === '-100777' ? { ok: false, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -100999 } } : { ok: true, result: { message_id: 901 } };
  const rp = run(`apiAdmTgRepost('${adminTok}', '${HID}')`); if (!(rp.n >= 1) || rp.left) throw new Error(JSON.stringify(rp));
  eq(String(run(`Db.get('Hotels', '${HID}').tg_chat`)), '-100999'); eq(String(run(`Db.get('WorkOrders', '${id}').tg_msg`)), '901');
  eq(run(`apiAdmBoot('${adminTok}')`).hotels.find(h => h.id === HID).tgErr, null);
  // رسالة الترقية في التحديثات تُحدّث الرقم كذلك
  tgQueue.push({ update_id: 50, message: { chat: { id: -100999 }, migrate_to_chat_id: -100555 } }); run('tgPoll()');
  eq(String(run(`Db.get('Hotels', '${HID}').tg_chat`)), '-100555');
  delete tgReply.sendMessage;
});

t('البريد الرسمي عنواناً بديلاً، وزمن الاستلام، ولا معلومات مالية لدى المتعهد', () => {
  throws(`apiAdmMailFrom('${adminTok}', 'x@')`, 'غير صحيح');
  const t0 = sentMail.length;
  eq(run(`apiAdmMailFrom('${adminTok}', 'Maint@Nawazi.sa')`).from, 'maint@nawazi.sa');
  eq(sentMail[t0].to.to, 'maint@nawazi.sa'); if (!sentMail[t0].to.subject.includes('تجريبية')) throw new Error('test mail');
  const id = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد النزلاء 1', symptom: 'صوت أو اهتزاز', name: 'نورة' })`).id;
  run(`apiConAct('${elTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'diag', rec: ['بكرة باب'], working: 'نعم' })`);
  const n0 = sentMail.length; run(`apiEngRfq('${engTok}', '${id}')`);
  eq(sentMail[n0].gmail, true); eq(sentMail[n0].to.from, 'eng@warf.sa'); // من مهندس صيانة الفندق لا العام
  run(`apiAdmMailFrom('${adminTok}', '')`);
  const k = run(`apiKpiBoot('${acTok}')`); eq(Object.keys(k.prices).length, 0);
  eq(k.rows.some(r => r.d && (r.d.spend !== undefined || r.d.acts !== undefined)), false);
  const ks = run(`apiKpiBoot('${engTok}')`); if (!Object.keys(ks.prices).length) throw new Error('staff prices');
  const cl = ks.rows.reduce((a, r) => a + ((r.d && r.d.clN) || 0), 0); if (cl < 1) throw new Error('claim kpi');
});

t('شاحنات المياه: باركود بالرقم السري والموقع إلزامي، الأحجام من العقد، مطابقة مدير الفندق أو المناوب، والكشف للمعتمد', () => {
  const NID = run(`Db.all('Hotels').find(h => h.code === 'NAWAZI').hotel_id`);
  throws(`apiAdmSaveContract('${adminTok}', { name: 'مياه زمزم', type: 'wt', hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}', prices: {} })`, 'حجم');
  const wtPin = run(`apiAdmSaveContract('${adminTok}', { name: 'مياه زمزم', type: 'wt', hotel_ids: ['${HID}', '${NID}'], start: '${yesterday}', end: '${nextYear}', prices: { '19 م³': '350', '32': 520, 'x': 5 } })`).pin;
  const conId = run(`Db.all('Contractors').find(c => c.type === 'wt').con_id`);
  eq(run(`apiWtBoot('WARIF2')`).sizes.join(','), '19,32');
  run(`CacheService.getScriptCache().remove('F_con_${HID}')`); run(`CacheService.getScriptCache().remove('F_con_${NID}')`);
  const near = { lat: 21.4230, lng: 39.8265, acc: 20 }, far = { lat: 21.4425, lng: 39.8262, acc: 20 };
  throws(`apiWtLogin('NAWAZI', '${wtPin}', ${JSON.stringify(near)})`, 'لم يُحدَّد موقع');
  throws(`apiWtLogin('WARIF2', '${wtPin}', null)`, 'الموقع مطلوب');
  throws(`apiWtLogin('WARIF2', '${acPin}', ${JSON.stringify(near)})`, 'المياه');
  const tk = run(`apiWtLogin('WARIF2', '${wtPin}', ${JSON.stringify(near)})`).token;
  throws(`apiWtSubmit('${tk}', 'WARIF2', { driver: '', size: 19 }, ${JSON.stringify(near)})`, 'السائق');
  throws(`apiWtSubmit('${tk}', 'WARIF2', { driver: 'سالم', size: 10 }, ${JSON.stringify(near)})`, 'حجم');
  throws(`apiWtSubmit('${tk}', 'WARIF2', { driver: 'سالم', size: 19 }, ${JSON.stringify(far)})`, 'خارج');
  const a = run(`apiWtSubmit('${tk}', 'WARIF2', { driver: 'سالم', size: 19, receipt: 'A1', photos: ['data:image/jpeg;base64,AAAA'] }, ${JSON.stringify(near)})`);
  eq(a.dup, null);
  throws(`apiWtSubmit('${tk}', 'WARIF2', { driver: 'سالم', size: 19, receipt: 'A1' }, ${JSON.stringify(near)})`, 'مسجّل');
  const b = run(`apiWtSubmit('${tk}', 'WARIF2', { driver: 'فهد', size: 32, receipt: 'A2' }, ${JSON.stringify(near)})`);
  eq(b.dup, 0);
  const cb = run(`apiPinWebLogin('${wtPin}')`).boot;
  eq(cb.water.length, 2); eq(cb.water.some(x => 'price' in x), false);
  const gm = run(`apiStaffLogin('gm.warif', 'Gm2026xxx')`).token;
  const gb = run(`apiEngBoot('${gm}')`).water;
  eq(gb.canMatch, true); eq(gb.loads.length, 2); eq(gb.loads.find(x => x.id === b.id).dup, true);
  eq(run(`apiEngBoot('${engTok}')`).water.canMatch, false);
  throws(`apiWtMatch('${engTok}', ['${a.id}'], true)`, 'صلاحية');
  throws(`apiWtMatch('${gm}', ['${b.id}'], false, '')`, 'سبب');
  run(`apiWtMatch('${gm}', ['${a.id}'], true)`);
  run(`apiWtMatch('${gm}', ['${b.id}'], false, 'نقلة مكررة')`);
  eq(run(`Db.get('WaterLoads', '${b.id}').status`), 'rejected');
  // المدير المناوب
  const pw = run(`apiAdmAddUser('${adminTok}', { name: 'المناوب', role: 'duty', username: 'duty.warif', hotel_ids: ['${HID}'] })`).password;
  run(`Auth.changePassword(apiStaffLogin('duty.warif', '${pw}').token, 'Duty2026xx')`);
  const du = run(`apiStaffLogin('duty.warif', 'Duty2026xx')`).token;
  const tk2 = run(`apiWtLogin('WARIF2', '${wtPin}', ${JSON.stringify(near)})`).token;
  const c = run(`apiWtSubmit('${tk2}', 'WARIF2', { driver: 'سالم', size: 19, receipt: 'A2' }, ${JSON.stringify(near)})`);
  eq(run(`apiWtMatch('${du}', ['${c.id}'], true)`).n, 1);
  throws(`apiEngAct('${du}', '${run(`Db.all('WorkOrders')[0].wo_id`)}', 'close', {})`, 'صلاحية');
  // مشرف المكاتب الأمامية: صلاحيات المناوب نفسها
  const fpw = run(`apiAdmAddUser('${adminTok}', { name: 'مشرف المكاتب', role: 'fo', username: 'fo.warif', hotel_ids: ['${HID}'] })`).password;
  run(`Auth.changePassword(apiStaffLogin('fo.warif', '${fpw}').token, 'Front2026xx')`);
  const fo = run(`apiStaffLogin('fo.warif', 'Front2026xx')`).token;
  eq(run(`apiEngBoot('${fo}')`).water.canMatch, true);
  const wb = run(`apiEngBoot('${fo}')`).water; eq(wb.m3, 1, 'معيار التحويل 1 طن = 1 م³'); eq(typeof wb.ser, 'object', 'سلسلة الاستهلاك');
  throws(`apiEngAct('${fo}', '${run(`Db.all('WorkOrders')[0].wo_id`)}', 'close', {})`, 'صلاحية');
  run(`apiSvcBoot('${fo}')`);
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const st = run(`apiWtStatement('${gm}', '${conId}', 'all', '${today}', '${today}')`);
  eq(st.count, 2); eq(st.vol, 38); eq(st.total, 700); eq(st.rejected, 1); eq(st.pending, 0); eq(st.lines[0].size, 19);
  throws(`apiWtStatement('${cb.me ? 'x' : ''}', '${conId}', 'all', '${today}', '${today}')`, '');
  // تسعيرة المواسم: التفاصيل بالسعر الأساسي، والزيادة سطر مستقل في الإجمالي
  const wcid = run(`Db.all('Contracts').find(c => c.type === 'wt').contract_id`);
  throws(`apiAdmSaveSeason('${adminTok}', '${wcid}', [{ name: 'رمضان', from: '${today}', to: '${today}', add: {} }])`, 'زيادة');
  run(`apiAdmSaveSeason('${adminTok}', '${wcid}', [{ name: 'رمضان', from: '${today}', to: '${today}', add: { '19': 30 } }])`);
  const ss = run(`apiWtStatement('${gm}', '${conId}', 'all', '${today}', '${today}')`);
  eq(ss.base, 700); eq(ss.seasonTotal, 60); eq(ss.total, 760); eq(ss.season[0].qty, 2); eq(ss.rows[0].price, 350); eq(ss.rows[0].season, 'رمضان');
});

t('البحث بالفهرس: الوصول لعملية بمعرّفها يقرأ صفاً واحداً، والأرشفة الليلية تبقي الجدول النشط صغيراً دون فقد شيء', () => {
  const any = run(`Db.all('WorkOrders')[3].wo_id`);
  run(`Db.reset()`);
  const ss = run(`Db.ss()`); const r0 = ss.reads;
  const o = run(`Db.get('WorkOrders', '${any}')`); eq(o.wo_id, any);
  if (ss.reads - r0 > 4) throw new Error('reads ' + (ss.reads - r0));
  run(`Db.update('WorkOrders', '${any}', { description: 'تحديث بالفهرس' })`);
  run(`Db.reset()`); eq(run(`Db.all('WorkOrders').find(x => x.wo_id === '${any}').description`), 'تحديث بالفهرس');
  eq(run(`Db.get('WorkOrders', 'AWN-99999')`), null);
  // أرشفة: عملية مغلقة قديمة
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  const id = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '701', symptom: 'لا يبرد', name: 'قديم' })`).id;
  run(`Db.update('WorkOrders', '${id}', { status: 'closed', closed_at: new Date(Date.now() - 90 * 864e5), created_at: new Date(Date.now() - 95 * 864e5) })`);
  const before = run(`Db.all('WorkOrders').length`);
  const n = run(`archiveAwan()`); if (n < 1) throw new Error('archived ' + n);
  run(`Db.reset()`);
  eq(run(`Db.all('WorkOrders').length`), before - n);
  eq(run(`Db.get('WorkOrders', '${id}')`), null); eq(run(`Db.get('WorkOrdersArchive', '${id}').requester`), 'قديم');
  const f = run(`apiEngFind('${engTok}', '${id.toLowerCase()}')`); eq(f.id, id); eq(f.archived, true);
  throws(`apiEngFind('${engTok}', 'AWN-99999')`, 'لا توجد');
  eq(run(`archiveAwan()`), 0);
  // الدورات ما زالت تعمل بعد الأرشفة
  const id2 = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${fl}', room: '702', symptom: 'لا يبرد', name: 'جديد' })`).id;
  run(`apiConAct('${acTok}', 'submit', '${id2}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-702-A', sym: 'لا يبرد', part: 'المروحة', cause: ['اتساخ'], action: ['تغيير ريموت'], follow: 'لا' })`);
  run(`apiEngAct('${engTok}', '${id2}', 'close', { sat: 'good' })`);
  eq(run(`Db.get('WorkOrders', '${id2}').status`), 'closed');
  run(`apiAdmKpiRebuild('${adminTok}')`);
});

t('الخدمات المساندة: الفريق يطّلع على النفايات والمكافحة، ومشرف النظام يرفض زيارة لم تحدث فلا تُحسب', () => {
  const b = run(`apiSvcBoot('${adminTok}')`);
  eq(b.canReject, true); if (!b.waste.length) throw new Error('no visits'); eq(typeof b.pest.logs, 'object');
  const gm = run(`apiStaffLogin('gm.warif', 'Gm2026xxx')`).token;
  eq(run(`apiSvcBoot('${gm}')`).canReject, false);
  throws(`apiSvcBoot('${engTok}')`, 'صلاحية');
  const id = b.waste[0].id;
  throws(`apiWaReject('${gm}', '${id}', 'x')`, 'صلاحية');
  throws(`apiWaReject('${adminTok}', '${id}', '')`, 'سبب');
  const r = run(`apiWaReject('${adminTok}', '${id}', 'لم تحضر الشاحنة فعلياً')`);
  const v = r.boot.waste.find(x => x.id === id); eq(v.status, 'rejected'); eq(v.reason, 'لم تحضر الشاحنة فعلياً');
});

t('بلاغ المكافحة: من باركود الطلبات للجميع، ومن مدير الفندق ومشرف النظام، ويظهر للمتعهد والإشراف', () => {
  const b = run(`apiReqBoot('WARIF2')`); eq(b.has.pc, true); if (!b.pests.length) throw new Error('pests');
  const fl = run(`floorsOf_('${HID}')`).find(f => f.name === 'الدور 7').id;
  throws(`apiReqPest('WARIF2', { floor_id: '${fl}', room: '799', pests: ['صراصير'], name: 'سعاد' })`, 'من القائمة');
  throws(`apiReqPest('WARIF2', { floor_id: '${fl}', room: '705', pests: [], name: 'سعاد' })`, 'الآفة');
  throws(`apiReqPest('WARIF2', { floor_id: '${fl}', room: '705', pests: ['صراصير'], name: '' })`, 'اسمك');
  run(`apiReqPest('WARIF2', { floor_id: '${fl}', room: '705', pests: ['صراصير'], name: 'سعاد', note: 'في الحمام' })`);
  run(`Db.reset()`); const all = run(`Db.all('PestFlags')`); const sb = run(`supBoot_(Auth.session('${supTok}'))`).pest.flags.find(f => f.zoneName === '705' && f.status === 'open'); if (!sb) throw new Error(JSON.stringify(all.slice(-2)));
  eq(sb.src, 'req'); eq(sb.by, 'سعاد');
  const gm = run(`apiStaffLogin('gm.warif', 'Gm2026xxx')`).token;
  const z = run(`Db.find('Rooms', r => r.hotel_id === '${HID}' && String(r.number) === '706').room_id`);
  eq(run(`apiSvcBoot('${gm}')`).canFlag, true);
  throws(`apiSvcPestFlag('${engTok}', { hotel_id: '${HID}', zone: '${z}', pests: ['نمل'] })`, 'صلاحية');
  const r = run(`apiSvcPestFlag('${gm}', { hotel_id: '${HID}', zone: '${z}', pests: ['نمل'] })`);
  const f2 = r.boot.pest.flags.find(f => f.zone === z && f.status === 'open'); eq(f2.src, 'staff'); eq(f2.kind, 'infest');
  // الإتاحة للرش من الفريق: بلا آفة، وتظهر «متاحة» لا «إصابة»
  const z2 = run(`Db.find('Rooms', r => r.hotel_id === '${HID}' && String(r.number) === '707').room_id`);
  const r2 = run(`apiSvcPestFlag('${gm}', { hotel_id: '${HID}', zone: '${z2}', kind: 'ready', pests: ['نمل'] })`);
  const f3 = r2.boot.pest.flags.find(f => f.zone === z2 && f.status === 'open'); eq(f3.kind, 'ready'); eq(f3.pests.length, 0);
});

t('الممرات: لكل دور غرف ممر تلقائي يظهر في خريطة المكافحة بنوع الممرات، والأدوار بأبراجها', () => {
  const st = run(`Ops.pestState('${HID}')`);
  const f7 = st.find(f => /الدور 7/.test(f.label)); const c = f7.zones.find(z => z.name === 'ممر الدور 7');
  if (!c) throw new Error('no corridor'); eq(c.fac, true); eq(c.ftype, 'الممرات'); eq(typeof f7.tower, 'string');
  const n = run(`Db.all('Rooms', r => r.floor_id === '${f7.id}' && /^ممر/.test(String(r.number))).length`); eq(n, 1);
  run(`ensureCorridors_('${HID}')`); eq(run(`Db.all('Rooms', r => r.floor_id === '${f7.id}' && /^ممر/.test(String(r.number))).length`), 1);
});

t('غرف النزلاء: مرات في الشهر عند الإتاحة، لا تأخر قبل الإتاحة، وبلاغ الإتاحة يدخل التقييم', () => {
  run(`Ops.saveSchedule(Auth.session('${adminTok}'), '${HID}', { 'غرف النزلاء': { pm: 2 }, 'الممرات': 7 })`);
  const st = run(`Ops.pestState('${HID}')`); const z = st.find(f => /الدور 7/.test(f.label)).zones.find(x => x.name === '710');
  eq(z.quota, 2); eq(z.every, 0); eq(z.overdue, false); eq(z.monthN, 0);
  const c = st.find(f => /الدور 7/.test(f.label)).zones.find(x => x.name === 'ممر الدور 7'); eq(c.every, 7); eq(c.quota, 0);
  throws(`Ops.saveSchedule(Auth.session('${adminTok}'), '${HID}', { 'غرف النزلاء': { pm: 40 } })`, 'الشهر');
  eq(run(`Db.find('PestSchedule', r => r.key === '${HID}|غرف النزلاء').per_month`), 2);
});

t('ترقية الهيكل من إصدار سابق لا تعطل فتح الواجهة (المهندس والإدارة ومدير الفندق)', () => {
  run(`Db.update('Settings', 'schema_version', { value: 19 }); Db.reset()`);
  run(`apiEngBoot('${adminTok}')`); run(`apiAdmBoot('${adminTok}')`);
  eq(String(run(`Db.setting('schema_version')`)), String(run(`SCHEMA_VERSION`)));
  const gm = run(`apiStaffLogin('gm.warif', 'Gm2026xxx')`).token; run(`apiEngBoot('${gm}')`); run(`apiSvcBoot('${gm}')`); run(`apiKpiBoot('${gm}')`);
  run(`apiEngBoot('${engTok}')`); run(`apiKpiBoot('${adminTok}')`);
});

t('تواصل: تذكرة المتعهد ← إفادة المالك ← رد الإدارة بالإجراء ← تقييم المتعهد، والمياه لمدير الفندق، وتقييم المؤسسة الشهري', () => {
  throws(`apiConTicket('${acTok}', { type: 'complaint', topic: 'الطلبات والإسناد', text: '' })`, 'التفاصيل');
  const id = run(`apiConTicket('${acTok}', { type: 'complaint', topic: 'الطلبات والإسناد', text: 'الطلبات تصل بلا رقم غرفة أحياناً', hotel_id: '${HID}' })`).id;
  const eb = run(`apiEngBoot('${engTok}')`).tickets.find(t => t.id === id); eq(eb.owner, 'engineer'); eq(eb.status, 'new');
  run(`apiTicketAct('${engTok}', '${id}', 'note', { note: 'صحيح، نوجّه الاستقبال' })`);
  throws(`apiTicketAct('${engTok}', '${id}', 'close', { reply: 'x', action: 'y', accepted: 'مقبولة' })`, 'للإدارة');
  throws(`apiTicketAct('${adminTok}', '${id}', 'close', { reply: 'نعتذر', accepted: 'مقبولة' })`, 'الإجراء');
  throws(`apiTicketAct('${adminTok}', '${id}', 'close', { reply: 'نعتذر', action: 'تدريب الاستقبال' })`, 'مقبولة');
  run(`apiTicketAct('${adminTok}', '${id}', 'close', { reply: 'نعتذر', action: 'تدريب الاستقبال', accepted: 'مقبولة' })`);
  eq(run(`apiConTicketRate('${acTok}', '${id}', 'غير راضٍ', 'تكرر')`).r, 'reopened');
  run(`apiTicketAct('${adminTok}', '${id}', 'close', { reply: 'أُضيف حقل إلزامي', action: 'تعديل النموذج', accepted: 'مقبولة' })`);
  eq(run(`apiConTicketRate('${acTok}', '${id}', 'راضٍ', '')`).r, 'rated');
  const gm = run(`apiStaffLogin('gm.warif', 'Gm2026xxx')`).token;
  eq(run(`apiEngBoot('${gm}')`).tickets.some(t => t.id === id), true);
  // تقييم المؤسسة للشهر السابق
  const acCon = run(`Db.find('Contractors', c => c.type === 'ac').con_id`);
  run(`Db.all('Contracts').filter(c => c.con_id === '${acCon}').forEach(c => Db.update('Contracts', c.contract_id, { start: new Date(Date.now() - 70 * 864e5) }))`);
  const p = run(`conBoot_(Auth.session('${acTok}')).org`); if (!p.hotels.some(h => h.id === HID)) throw new Error('no pending');
  throws(`apiConOrgEval('${acTok}', '${HID}', { clarity: 5 }, '')`, 'كل البنود');
  run(`apiConOrgEval('${acTok}', '${HID}', { clarity: 4, speed: 5, access: 3, team: 5, commit: 4, comm: 5, system: 4 }, 'تعاون ممتاز', 'م. سالم')`);
  eq(run(`conBoot_(Auth.session('${acTok}')).org`).hotels.some(h => h.id === HID), false);
  const og = run(`apiEngBoot('${adminTok}')`).org, ai = og.crit.findIndex(c => c[0] === 'access');
  const o = og.recs.find(r => r.h === HID); eq(o.s[ai], 3); eq(/^\d{4}-\d{2}$/.test(o.m), true);
  if (!og.exp.some(x => x[1] === HID && x[0] === o.m)) throw new Error('expected list for response rate');
  if (!og.cons[o.c] || !og.cons[o.c].t) throw new Error('contractor type for category pivot');
  eq(run(`apiEngBoot('${engTok}')`).org !== null, true); // الجميع يرى
});

t('قائد فريق المصاعد: الفني ينهي ويرسل للقائد، والقائد برقمه الخاص يستكمل التقرير والمرفق إلزامي', () => {
  const ctr = run(`Db.all('Contracts').filter(c => c.type === 'el').pop().contract_id`);
  throws(`apiAdmLeadPin('${adminTok}', '${ctr}', '')`, 'اسم');
  const lp = run(`apiAdmLeadPin('${adminTok}', '${ctr}', 'م. عدنان')`).pin;
  eq(run(`Auth.pinTaken('${lp}')`), true);
  run(`CacheService.getScriptCache().remove('F_con_${HID}')`);
  const tk = run(`apiConLogin('WARIF2', '${elPin}')`).token;
  run(`(function () { var d; while ((d = Orders.dupOpen(Orders.hotelByCode('WARIF2').hotel_id, 'el', '', '', 'مصعد النزلاء 1'))) Db.update('WorkOrders', d.wo_id, { status: 'rejected', decision: 'stop', reject_reason: 'أُوقف: تنظيف الاختبار' }); })()`);
  const id = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد النزلاء 1', symptom: 'الباب لا يُغلق', name: 'خالد' })`).id;
  throws(`apiConAct('${tk}', 'submit', '${id}', { outcome: 'lead' })`, 'يعمل');
  eq(run(`apiConAct('${tk}', 'submit', '${id}', { outcome: 'lead', working: 'نعم', note: 'ضبط القفل' })`).result.status, 'lead');
  eq(run(`Db.get('WorkOrders', '${id}').status`), 'lead');
  const L = run(`apiPinWebLogin('${lp}')`); eq(L.kind, 'con'); eq(L.boot.me.lead, 'م. عدنان');
  eq(L.boot.jobs.some(j => j.id === id && j.status === 'lead'), true);
  eq(!!L.boot.claims, true); // القائد بصلاحية الشركة نفسها (المطالبات)
  throws(`apiConAct('${L.token}', 'submit', '${id}', { outcome: 'lead', working: 'نعم' })`, 'الفني');
  throws(`apiConAct('${L.token}', 'submit', '${id}', { outcome: 'fix', sym: 'الباب لا يُغلق', part: 'حساس الباب', cause: ['تآكل طبيعي'], action: ['ضبط'], working: 'نعم', follow: 'لا' })`, 'التقرير الفني');
  run(`apiConAct('${L.token}', 'submit', '${id}', { att: ['data:application/pdf;base64,JVBERi0='], outcome: 'fix', sym: 'الباب لا يُغلق', part: 'حساس الباب', cause: ['تآكل طبيعي'], action: ['ضبط'], working: 'نعم', follow: 'لا' })`);
  const o = run(`Db.get('WorkOrders', '${id}')`); eq(o.status, 'matching'); if (!o.att) throw new Error('no att');
  const rep = JSON.parse(o.report).pop(); eq(rep.by, 'م. عدنان (قائد الفريق)');
  // رقم الشركة لا يعمل من الويب بعد تعيين القائد (للباركود فقط)
  throws(`apiPinWebLogin('${elPin}')`, 'قائد الفريق');
  // التقرير الفني من الويب: الملف إلزامي؛ تقرير حالة ← المطابقة؛ تشخيص مع عرض السعر ← قرار المهندس مباشرة
  const pdf = ['data:application/pdf;base64,JVBERi0='];
  throws(`apiConAct('${L.token}', 'tech', null, { hotel_id: '${HID}', kind: 'report', equip: 'مصعد النزلاء 1', title: 'المبينات' })`, 'كليشة');
  const r1 = run(`apiConAct('${L.token}', 'tech', null, { hotel_id: '${HID}', kind: 'report', equip: 'مصعد النزلاء 1، مصعد الخدمة', title: 'المبينات', att: ${JSON.stringify(pdf)} })`).result;
  eq(run(`Db.get('WorkOrders', '${r1.id}').status`), 'matching');
  throws(`apiConAct('${L.token}', 'tech', null, { hotel_id: '${HID}', kind: 'diag', equip: 'مصعد النزلاء 1', title: 'المبينات', rec: ['شاشة'], working: 'نعم', att: ${JSON.stringify(pdf)} })`, 'مبلغ');
  const r2 = run(`apiConAct('${L.token}', 'tech', null, { hotel_id: '${HID}', kind: 'diag', equip: 'مصعد النزلاء 1', title: 'المبينات', rec: ['شاشة'], working: 'نعم', amount: '4,500', no: 'Q-7', att: ${JSON.stringify(pdf)} })`).result;
  const d2 = run(`Db.get('WorkOrders', '${r2.id}')`); eq(d2.status, 'decision'); eq(Number(d2.quote), 4500); eq(d2.quote_no, 'Q-7');
  // الصيانة الدورية من المكتب برقم القائد (قرار 3 ديسمبر): بلا تسجيل وصول، والبنود والتقرير الموقّع إلزامية كالموقع
  const g38 = 'x'.repeat(38);
  const day = (n) => run(`Utilities.formatDate(new Date(Date.now() + (${n}) * 864e5), 'Asia/Riyadh', 'yyyy-MM-dd')`);
  throws(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '${day(0)}', outcome: 'pm', units: ['مصعد النزلاء 1'], 'g|مصعد النزلاء 1': 'xx', 'w|مصعد النزلاء 1': 'نعم', att: ${JSON.stringify(pdf)} })`, 'ناقصة');
  throws(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '${day(0)}', outcome: 'pm', units: ['مصعد النزلاء 1'], 'g|مصعد النزلاء 1': '${g38}', 'w|مصعد النزلاء 1': 'نعم' })`, 'التقرير الفني');
  const PMB = `outcome: 'pm', units: ['مصعد النزلاء 1'], 'g|مصعد النزلاء 1': '${g38}', 'w|مصعد النزلاء 1': 'نعم', att: ${JSON.stringify(pdf)}`;
  // تاريخ التنفيذ إلزامي من المكتب، لا بعد اليوم ولا قبل بداية العقد
  throws(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', ${PMB} })`, 'تاريخ تنفيذ');
  throws(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '${day(1)}', ${PMB} })`, 'بعد اليوم');
  throws(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '2000-01-01', ${PMB} })`, 'بداية العقد');
  const pmw = run(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '${day(0)}', ${PMB} })`).result;
  const pmo = run(`Db.get('WorkOrders', '${pmw.id}')`); eq(pmo.kind, 'periodic'); eq(pmo.status, 'matching'); eq(pmo.hotel_id, HID);
  eq(!!JSON.parse(pmo.report).pop().sent, false); // اليوم: وقت الإرسال نفسه
  // تاريخ سابق: الزيارة بتاريخها، ووقت الإرسال محفوظ للمهندس، والسجل يذكره
  run(`Db.update('Contracts', '${ctr}', { start: new Date(Date.now() - 30 * 864e5) })`);
  const pmb = run(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '${day(-3)}', ${PMB} })`).result;
  const ob = run(`Db.get('WorkOrders', '${pmb.id}')`), rb = JSON.parse(ob.report).pop();
  eq(run(`Utilities.formatDate(new Date(${rb.at}), 'Asia/Riyadh', 'yyyy-MM-dd')`), day(-3));
  eq(run(`Utilities.formatDate(new Date(Db.get('WorkOrders', '${pmb.id}').created_at), 'Asia/Riyadh', 'yyyy-MM-dd')`), day(-3));
  if (!(rb.sent > rb.at)) throw new Error('sent time');
  eq(run(`Db.all('WOLog', l => l.wo_id === '${pmb.id}' && l.action === 'done_on').length`), 1);
  // من الويب: الدورية وحدها للقائد، وبقية العمليات الجديدة من الفندق
  throws(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', outcome: 'fix', equip: 'مصعد النزلاء 1', working: 'نعم' })`, 'من الفندق فقط');
  const acw = run(`apiPinWebLogin('${acPin}')`).token;
  throws(`apiConAct('${acw}', 'new', null, { hotel_id: '${HID}', outcome: 'pm', units: ['x'] })`, 'من الفندق فقط');

  // القطع المستبدلة ضمن الصيانة لكل مصعد بعددها، والمكرر يُدمج، وتدخل سجل القطع (قرار 3 ديسمبر)
  run(`Db.update('Contracts', '${ctr}', { start: new Date(Date.now() - 60 * 864e5) })`);
  const dm = Number(day(0).slice(8)), pday = day(-dm), pmon = pday.slice(0, 7), U1 = 'مصعد النزلاء 1';
  const gO = 'o' + 'x'.repeat(37);
  throws(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '${pday}', outcome: 'pm', units: ['${U1}'], 'g|${U1}': '${gO}', 'w|${U1}': 'نعم', 'pp|${U1}': [{ p: 'حبال', n: 21 }], att: ${JSON.stringify(pdf)} })`, 'من 1 إلى 20');
  const pmp = run(`apiConAct('${L.token}', 'new', null, { hotel_id: '${HID}', done_on: '${pday}', outcome: 'pm', units: ['${U1}'], 'g|${U1}': '${gO}', 'w|${U1}': 'نعم', 'pp|${U1}': [{ p: 'حبال', n: 2 }, { p: 'حبال', n: 1 }, { p: 'زيت', n: 1 }, { p: '' }], replaced: 'لمبة ضمن طلب آخر', att: ${JSON.stringify(pdf)} })`).result;
  const rpp = JSON.parse(run(`Db.get('WorkOrders', '${pmp.id}').report`)).pop();
  eq(rpp.pparts[U1].length, 2); eq(rpp.pparts[U1][0].p, 'حبال'); eq(rpp.pparts[U1][0].n, 3);
  const rec = run(`apiRecElev('${engTok}', '${HID}', '${pmon}-01', '${pday}')`);
  const rpart = rec.parts.filter(x => x.id === '${pmp.id}'.replace('${pmp.id}', pmp.id));
  eq(rpart.length, 1); eq(rpart[0].by, 'صيانة دورية'); eq(rpart[0].part, 'حبال × 3، زيت');
  // المهندس يعدّل العدد عند المطابقة بملاحظة إلزامية تُسجَّل
  throws(`apiEngAct('${engTok}', '${pmp.id}', 'ppqty', { u: '${U1}', p: 'حبال', n: 1 })`, 'ملاحظة');
  throws(`apiEngAct('${engTok}', '${pmp.id}', 'ppqty', { u: '${U1}', p: 'غير موجودة', n: 1, note: 'x' })`, 'ليست في التقرير');
  run(`apiEngAct('${engTok}', '${pmp.id}', 'ppqty', { u: '${U1}', p: 'حبال', n: 1, note: 'حبل واحد فقط' })`);
  eq(JSON.parse(run(`Db.get('WorkOrders', '${pmp.id}').report`)).pop().pparts[U1][0].n, 1);
  eq(run(`Db.all('WOLog', l => l.wo_id === '${pmp.id}' && l.action === 'ppqty').length`), 1);
  // فتح متابعة من بطاقة مصعد: على ذلك المصعد وحده
  throws(`apiEngAct('${engTok}', '${pmp.id}', 'follow', { note: 'x', unit: 'مصعد غريب' })`, 'ليس في هذه العملية');
  const fl = run(`apiEngAct('${engTok}', '${pmp.id}', 'follow', { note: 'بنود تحتاج صيانة: 1', unit: '${U1}' })`);
  eq(run(`Db.get('WorkOrders', '${fl.created}').equip`), U1);
  // تقرير إغلاق الشهر للمصاعد: حيّ قبل 7 أيام من نهاية الشهر ثم مغلق؛ والمهندس يفتح ويغلق بملاحظة، والإصدار السابق محفوظ
  const elCon = run(`Db.find('Contractors', c => c.name === 'شركة المصاعد').con_id`);
  throws(`apiMonthClose('${L.token}', 'el', '${elCon}', '${HID}', '${pmon}')`, 'غير مصرح');
  let mc = run(`apiMonthClose('${engTok}', 'el', '${elCon}', '${HID}', '${pmon}')`);
  eq(mc.state, dm > 7 ? 'closed' : 'live');
  eq(mc.data.cov.done >= 1, true); eq(mc.data.parts.pm.some(x => x.p === 'حبال'), true); eq(mc.data.rep.length >= 0, true);
  eq(mc.data.els.find(x => x.name === U1).rd < 100, true); eq(mc.data.files.length >= 1, true);
  throws(`apiMonthCloseAct('${engTok}', '${elCon}', '${HID}', '${pmon}', 'close', '')`, 'ملاحظة');
  if (mc.state === 'live') mc = run(`apiMonthCloseAct('${engTok}', '${elCon}', '${HID}', '${pmon}', 'close', 'اكتملت المراجعة')`);
  eq(mc.state, 'closed');
  throws(`apiMonthCloseAct('${engTok}', '${elCon}', '${HID}', '${pmon}', 'close', 'x')`, 'افتحه');
  mc = run(`apiMonthCloseAct('${engTok}', '${elCon}', '${HID}', '${pmon}', 'open', 'وصل تقرير متأخر')`); eq(mc.state, 'open');
  mc = run(`apiMonthCloseAct('${engTok}', '${elCon}', '${HID}', '${pmon}', 'close', 'أُعيد الإصدار')`); eq(mc.state, 'closed'); eq(mc.data.meta.vers.length, 1);
  mc = run(`apiMonthCloseAct('${engTok}', '${elCon}', '${HID}', '${pmon}', 'note', 'التغطية كاملة')`); eq(mc.data.meta.note, 'التغطية كاملة');
  eq(mc.data.meta.log.length >= 3, true);
  throws(`apiMonthClose('${engTok}', 'el', '${elCon}', '${HID}', run('Kpi.month(new Date())'))`.replace("run('Kpi.month(new Date())')", "'" + run('Kpi.month(new Date())') + "'"), 'بعد نهاية الشهر');
});

t('المكافحة والنفايات: رفض معالجة لم تحدث، ورضا الإشراف الشهري، والتقرير الشهري للمتعهد، تدخل في المؤشرات الأربعة', () => {
  ['pc', 'wa'].forEach(t => { const c = run(`Db.all('Contracts').find(c => c.type === '${t}').contract_id`); run(`Db.update('Contracts', '${c}', { start: new Date(Date.now() - 90 * 864e5) })`); });
  const pcCon = run(`Db.all('Contractors').find(c => c.type === 'pc').con_id`);
  const lg = run(`Db.all('PestLogs').find(l => l.con_id === '${pcCon}')`);
  throws(`apiPcReject('${mgrTok}', '${lg.log_id}', '')`, 'سبب');
  run(`apiPcReject('${mgrTok}', '${lg.log_id}', 'لم تحدث')`);
  eq(run(`Db.get('PestLogs', '${lg.log_id}').status`), 'rejected');
  const due = run(`apiSupBoot('${mgrTok}')`).rates; if (!due.due.some(x => x.con === pcCon)) throw new Error('rate due');
  throws(`apiSupRate('${mgrTok}', '${pcCon}', '${HID}', 70)`, 'راضٍ');
  run(`apiSupRate('${mgrTok}', '${pcCon}', '${HID}', 100, 'جيد')`);
  eq(run(`apiSupBoot('${mgrTok}')`).rates.due.some(x => x.con === pcCon && x.hotel === '${HID}'), false);
  const pt = run(`apiPinWebLogin('${pcPin}')`), rd = pt.boot.pcReports; if (!rd.due.length) throw new Error('report due');
  throws(`apiConPcReport('${pt.token}', '${HID}', [])`, 'أرفق');
  run(`apiConPcReport('${pt.token}', '${HID}', ['data:application/pdf;base64,AAAA'], 'سالم')`);
  const m = run(`Ops.metrics(Db.get('Contractors', '${pcCon}'), ['${HID}'], '${run("Ops.ratesDue([]).month")}-01', Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd'))`);
  eq(m.V.rating, 100); eq(m.V.reports, 100); if (!(m.V.logsOk < 100)) throw new Error('logsOk'); eq(Object.keys(m.P).join(','), 'resp,ready,sat,info');
});

t('المكافحة: رفض جزئي لمناطق من معالجة جماعية يعيد بلاغاتها، وسجل المصائد بالاستبدال، وتصنيف المرافق من الإدارة', () => {
  const pt = run(`apiPinWebLogin('${pcPin}')`).token;
  const zs = run(`Db.all('Rooms').filter(r => r.hotel_id === '${HID}').slice(0, 3).map(r => r.room_id)`);
  run(`apiPestFlag('${mgrTok}', { hotel_id: '${HID}', zones: ${JSON.stringify(zs)}, kind: 'ready' })`);
  const lr = run(`apiPestLog('${pt}', { hotel_id: '${HID}', zones: ${JSON.stringify(zs)}, kind: 'spray', pests: ['صراصير'], material: 'جل', finding: 'none' })`).result;
  eq(lr.flags, 3);
  run(`apiPcReject('${mgrTok}', '${lr.id}', 'لم تُرش', ['${zs[0]}'])`);
  const L = run(`Db.get('PestLogs', '${lr.id}')`); eq(L.status, ''); eq(L.rej_zones, zs[0]);
  eq(run(`Db.all('PestFlags').filter(f => f.zone === '${zs[0]}' && f.status === 'open').length`), 1);
  eq(run(`Db.all('PestFlags').filter(f => f.zone === '${zs[1]}' && f.status === 'open').length`), 0);
  const sb = run(`apiSupBoot('${mgrTok}')`); const view = sb.pest.logs.find(l => l.id === lr.id); if (!view) throw new Error('logs ' + sb.pest.logs.length + ' ' + JSON.stringify(lr)); eq(view.rejZones.join(), zs[0]);
  run(`apiPcReject('${mgrTok}', '${lr.id}', 'ولا هذه', ['${zs[1]}', '${zs[2]}'])`);
  eq(run(`Db.get('PestLogs', '${lr.id}').status`), 'rejected');
  // المصائد: وضع ثم استبدال ثم رفع، والسجل يحفظ الأحداث
  const tp = run(`apiPestTrap('${pt}', 'place', { hotel_id: '${HID}', zone: '${zs[0]}', kind: 'مصيدة لاصقة', every_days: 7 })`).result;
  run(`apiPestTrap('${pt}', 'replace', { trap_id: '${tp.id}' })`);
  run(`apiPestTrap('${pt}', 'remove', { trap_id: '${tp.id}' })`);
  const tl = run(`apiConBoot('${pt}')`).pest.hotels[HID].trapLog.find(t => t.id === tp.id);
  eq(tl.status, 'removed'); eq(tl.events.map(e => e.text).join('|'), 'رفع المصيدة|استبدال|وضع المصيدة');
  // تصنيف المرفق عند تعريفه في الإدارة
  const fl = run(`floorsOf_('${HID}')[0].id`);
  run(`apiAdmAddFacility('${adminTok}', '${HID}', '${fl}', 'المطبخ التجريبي', 0, 'المطابخ')`);
  const fr = run(`Db.all('Rooms').find(r => String(r.number) === 'المطبخ التجريبي')`); eq(fr.ftype, 'المطابخ');
  run(`apiAdmFacilityType('${adminTok}', '${fr.room_id}', 'المخازن')`); eq(run(`Db.get('Rooms', '${fr.room_id}').ftype`), 'المخازن');
});

t('المكافحة: إجراء تصحيحي على المعالجة (يُنقص الجاهزية)، مواد متعددة وبند جديد للاعتماد، إلغاء متعدد، انتهاء الإتاحة يومياً، وبداية القياس', () => {
  const pt = run(`apiPinWebLogin('${pcPin}')`).token;
  const zs = run(`Db.all('Rooms').filter(r => r.hotel_id === '${HID}').slice(3, 6).map(r => r.room_id)`);
  const lr = run(`apiPestLog('${pt}', { hotel_id: '${HID}', zones: ${JSON.stringify(zs)}, kind: 'spray', pests: ['هاموش النخيل'], material: ['جل', 'طعوم'], finding: 'none' })`).result;
  eq(run(`Db.get('PestLogs', '${lr.id}').material`), 'جل,طعوم');
  eq(run(`Db.all('Lists').filter(l => l.ar === 'هاموش النخيل' && l.status === 'pending').length`), 1);
  run(`apiPcCA('${mgrTok}', '${lr.id}', { reason: 'رش ناقص', required: 'إعادة الرش', zones: ['${zs[0]}'] })`);
  throws(`apiPcCA('${mgrTok}', '${lr.id}', { reason: 'x', required: 'y' })`, 'مفتوح');
  const cb = run(`apiConBoot('${pt}')`); const ca = cb.cas.find(c => c.log_id === lr.id);
  if (!ca) throw new Error('المتعهد لا يرى الإجراء');
  run(`apiConCA('${pt}', '${ca.id}', 'أعدنا الرش', [])`);
  run(`apiSupCAVerify('${mgrTok}', '${ca.id}', 'close', '')`); eq(run(`Db.get('CorrectiveActions', '${ca.id}').effective`), 'نعم');
  const td = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const pc = run(`Db.all('Contractors').find(c => c.type === 'pc')`);
  const M = run(`Ops.metrics(Db.get('Contractors', '${pc.con_id}'), ['${HID}'], '2020-01-01', '${td}')`);
  if (!(M.V.caok < 100)) throw new Error('الجاهزية لا تحسب الإجراء ' + M.V.caok);
  // إلغاء متعدد وانتهاء الإتاحة
  run(`apiPestFlag('${mgrTok}', { hotel_id: '${HID}', zones: ${JSON.stringify(zs)}, kind: 'ready' })`);
  eq(run(`apiPestFlagCancelMany('${mgrTok}', '${HID}', ${JSON.stringify(zs.slice(0, 2))}, '')`).n, 2);
  run(`Db.all('PestFlags').filter(f => f.zone === '${zs[2]}' && f.status === 'open').forEach(f => Db.update('PestFlags', f.flag_id, { created_at: new Date(Date.now() - 2 * 864e5) }))`);
  run('Ops.expireReady()'); eq(run(`Db.all('PestFlags').filter(f => f.zone === '${zs[2]}' && f.status === 'expired').length`), 1);
  // بداية القياس: ما قبلها لا يُحسب
  run(`apiAdmMeasureFrom('${adminTok}', '2099-01-01')`);
  eq(run(`Ops.metrics(Db.get('Contractors', '${pc.con_id}'), ['${HID}'], '2020-01-01', '${td}')`).V.caok, null);
  run(`apiAdmMeasureFrom('${adminTok}', '2000-01-01')`);
});

t('المكافحة: القائد يعرّف فنييه، الفني يرسل حالة لقائده، والتقرير الفني (ملف إلزامي) يصل لمدير الإشراف', () => {
  const ctr = run(`Db.all('Contracts').find(c => c.type === 'pc')`);
  if (!ctr.lead_name) run(`apiAdmLeadPin('${adminTok}', '${ctr.contract_id}', 'أبو فهد')`);
  const lp = run(`Auth.setLeadPin('${ctr.contract_id}')`);
  const lt = run(`apiPinWebLogin('${lp}')`).token, pt = run(`apiPinWebLogin('${pcPin}')`).token;
  throws(`apiConTeam('${pt}', ['س'])`, 'لقائد');
  eq(run(`apiConTeam('${lt}', ['سالم', 'ماجد', 'سالم'])`).boot.pcTeam.names.join(), 'سالم,ماجد');
  throws(`apiConPestMsg('${pt}', { kind: 'case', hotel_id: '${HID}', ctype: 'نقص مواد أو معدات', note: 'x' })`, 'اسمك');
  const id = run(`apiConPestMsg('${pt}', { kind: 'case', hotel_id: '${HID}', by: 'سالم', ctype: 'فتحات ومنافذ للآفات', note: 'فتحة خلف الثلاجة' })`).id;
  const lb = run(`apiConBoot('${lt}')`); eq(lb.pcTeam.msgs.filter(m => m.kind === 'case' && m.status === 'open').length, 1);
  run(`apiConPestMsgDone('${lt}', '${id}', 'أبلغنا الصيانة')`); eq(run(`Db.get('PestMsgs', '${id}').status`), 'done');
  throws(`apiConPestMsg('${lt}', { kind: 'tech', hotel_id: '${HID}', title: 'تقرير' })`, 'أرفق');
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4').toString('base64');
  const tid = run(`apiConPestMsg('${lt}', { kind: 'tech', hotel_id: '${HID}', title: 'فتحات المطبخ', att: ['${pdf}'] })`).id;
  const sb = run(`apiSupBoot('${mgrTok}')`); eq(sb.pestTech.filter(m => m.id === tid).length, 1);
  run(`apiSupPestTechSeen('${mgrTok}', '${tid}', 'شكراً')`); eq(run(`Db.get('PestMsgs', '${tid}').status`), 'done');
});

t('المطالبات والسداد: طريقة السداد في العقد، المتعهد يرفع المطالبة ولا يرى السداد، مالك الخدمة يعتمد، والمالية تسدد', () => {
  const wc = run(`Db.all('Contracts').find(c => c.type === 'wa').contract_id`);
  const td = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  throws(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'sched', value: 1200, days: 30, plan: [{ due: '${td}', amount: 500 }] })`, 'مجموع');
  run(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'sched', value: 1200, days: 30, plan: [{ due: '${td}', amount: 600 }, { due: '2099-01-01', amount: 600 }] })`);
  const cb = run(`apiPinWebLogin('${waPin}')`), ct = cb.token;
  eq(cb.boot.claims.open.length, 2); eq('expected' in cb.boot.claims.open[0], false);
  throws(`apiConClaim('${ct}', { contract_id: '${wc}', item: 'i1', amount: 600, invoice: 'INV-1' })`, 'أرفق');
  run(`apiConClaim('${ct}', { contract_id: '${wc}', item: 'i1', amount: 600, invoice: 'INV-1', att: ['data:application/pdf;base64,AAAA'] })`);
  throws(`apiConClaim('${ct}', { contract_id: '${wc}', item: 'i1', amount: 600, invoice: 'INV-2', att: ['data:application/pdf;base64,AAAA'] })`, 'البند');
  const cl = run(`conBoot_(Auth.session('${ct}')).claims`); eq(cl.list[0].status, 'submitted'); eq(cl.open.length, 1);
  const b0 = run(`apiPayBoot('${mgrTok}')`); const r1 = b0.rows.find(r => r.key === 'i1'); eq(r1.st, 'submitted'); eq(r1.claim.amount, 600);
  throws(`apiClaimDecide('${engTok}', '${r1.claim.id}', true)`, 'مالك');
  const pw = run(`apiAdmAddUser('${adminTok}', { name: 'المالية', role: 'fin', username: 'fin.one', hotel_ids: [] })`).password;
  run(`Auth.changePassword(apiStaffLogin('fin.one', '${pw}').token, 'Fin2026xxx')`);
  const fin = run(`apiStaffLogin('fin.one', 'Fin2026xxx')`).token;
  eq(run(`apiEngBoot('${fin}')`).fin, true);
  throws(`apiStatement('${fin}', 'x', 'all', '${td}', '${td}')`, '');
  throws(`apiFinPay('${fin}', '${r1.claim.id}', { date: '${td}', ref: 'TR1' })`, 'اعتماد');
  run(`apiClaimDecide('${mgrTok}', '${r1.claim.id}', true)`);
  throws(`apiFinPay('${mgrTok}', '${r1.claim.id}', { date: '${td}', ref: 'TR1' })`, '');
  const b1 = run(`apiFinPay('${fin}', '${r1.claim.id}', { date: '${td}', ref: 'TR1' })`);
  eq(b1.rows.find(r => r.key === 'i1').st, 'paid'); eq(b1.rows.find(r => r.key === 'i1').delay, 0);
  const cl2 = run(`conBoot_(Auth.session('${ct}')).claims.list[0]`); eq(cl2.status, 'closed'); eq('paid' in cl2 || 'ref' in cl2, false);
  // حسب الكشف: المتوقع من كشف المياه
  const wtc = run(`Db.all('Contracts').find(c => c.type === 'wt').contract_id`);
  run(`apiAdmSavePay('${adminTok}', '${wtc}', { mode: 'stmt', days: 15 })`);
  if (!run(`Pay.items(Db.get('Contracts', '${wtc}'))`).length) throw new Error('stmt months');
});

t('الواجهة: كل كتل السكربت في ملفات html سليمة الصياغة (خطأ واحد يعطل الصفحة كلها)', () => {
  fs.readdirSync(src).filter(f => f.endsWith('.html')).forEach(f => {
    const html = fs.readFileSync(path.join(src, f), 'utf8').replace(/<\?!=[\s\S]*?\?>/g, '0');
    const re = /<script[^>]*>([\s\S]*?)<\/script>/g; let m, i = 0;
    while ((m = re.exec(html))) { i++; try { new vm.Script(m[1]); } catch (e) { throw new Error(f + ' كتلة ' + i + ': ' + e.message); } }
  });
});

t('فتح متابعة من التقرير: المهندس يفتح عملية باسم المتعهد نفسه مرتبطة بالأصل، دون تغيير حالته', () => {
  const o = run(`Db.all('WorkOrders').find(x => x.type === 'el' && x.con_id && x.status === 'closed') || Db.all('WorkOrders').find(x => x.type === 'el' && x.con_id)`);
  throws(`apiEngAct('${engTok}', '${o.wo_id}', 'follow', { note: '' })`, 'يحتاج معالجة');
  const r = run(`apiEngAct('${engTok}', '${o.wo_id}', 'follow', { note: 'المبينات في الأدوار 3 و4 لا تعمل' })`);
  if (!r.created) throw new Error('no follow');
  const f = run(`Db.get('WorkOrders', '${r.created}')`);
  eq(f.follow_of, o.wo_id); eq(f.con_id, o.con_id); eq(f.equip, o.equip); eq(f.source, 'engineer');
  eq(run(`Db.get('WorkOrders', '${o.wo_id}').status`), o.status);
});

t('إيقاف الطلب: مالك الخدمة يوقف طلباً غير صحيح بتعليق إلزامي، ولا يُحسب على المتعهد', () => {
  const id = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد اختبار الإيقاف', symptom: 'صوت غريب', name: 'تجربة' })`).id;
  throws(`apiEngAct('${engTok}', '${id}', 'stop', { note: ' ' })`, 'تعليقاً');
  run(`apiEngAct('${engTok}', '${id}', 'stop', { note: 'طلب غير صحيح: لا يوجد صوت' })`);
  const o = run(`Db.get('WorkOrders', '${id}')`);
  eq(o.status, 'rejected'); eq(o.decision, 'stop'); eq(o.reject_reason, 'أُوقف: طلب غير صحيح: لا يوجد صوت');
  throws(`apiEngAct('${engTok}', '${id}', 'stop', { note: 'x' })`, 'مغلقة');
  run(`apiEngAct('${engTok}', '${id}', 'unstop', {})`);
  const u = run(`Db.get('WorkOrders', '${id}')`); eq(u.status, 'assigned'); eq(u.decision, ''); eq(u.reject_reason, '');
  // الإعادة لآخر مرحلة: طلب بانتظار القرار يعود بانتظار القرار
  const q = run(`Db.all('WorkOrders').find(x => ['decision', 'quote', 'in_progress', 'matching'].indexOf(x.status) !== -1)`);
  const st0 = q.status;
  run(`apiEngAct('${engTok}', '${q.wo_id}', 'stop', { note: 'مكرر' })`);
  run(`apiEngAct('${engTok}', '${q.wo_id}', 'unstop', {})`);
  eq(run(`Db.get('WorkOrders', '${q.wo_id}').status`), st0);
  throws(`apiEngAct('${engTok}', '${id}', 'unstop', {})`, 'ليس موقوفاً');
});

t('الجدولة تسري من شهر: الأشهر الماضية بقيمها، والتعديل المستقبلي لا يمس الشهر الحالي، ومشرف النظام يعدّل', () => {
  const cur = run(`Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM')`);
  const prev = run(`(function (m) { var y = +m.slice(0, 4), n = +m.slice(5, 7) - 1; if (n < 1) { n = 12; y--; } return y + '-' + (n < 10 ? '0' : '') + n; })('${cur}')`);
  const next = run(`(function (m) { var y = +m.slice(0, 4), n = +m.slice(5, 7) + 1; if (n > 12) { n = 1; y++; } return y + '-' + (n < 10 ? '0' : '') + n; })('${cur}')`);
  run(`apiPestSchedule('${adminTok}', '${HID}', { 'غرف النزلاء': { pm: 2 } }, '${cur}')`);
  run(`Db.update('PestSchedule', '${HID}|غرف النزلاء', { from: '${prev}', hist: '[]' })`);   // كأن قيمة 2 سرت من الشهر الماضي
  run(`apiPestSchedule('${adminTok}', '${HID}', { 'غرف النزلاء': { pm: 1 } }, '${cur}')`);
  eq(run(`Ops.quotas('${HID}')['غرف النزلاء']`), 1, 'الحالي 1');
  eq(run(`Ops.quotas('${HID}', '${prev}')['غرف النزلاء']`), 2, 'الشهر الماضي بقيمته');
  run(`apiPestSchedule('${adminTok}', '${HID}', { 'غرف النزلاء': { pm: 3 } }, '${next}')`);
  eq(run(`Ops.quotas('${HID}')['غرف النزلاء']`), 1, 'التعديل القادم لا يمس الشهر الحالي');
  eq(run(`Ops.quotas('${HID}', '${next}')['غرف النزلاء']`), 3);
  eq(run(`Ops.quotas('${HID}', '${prev}')['غرف النزلاء']`), 2);
  throws(`apiPestSchedule('${adminTok}', '${HID}', { 'غرف النزلاء': { pm: 1 } }, '${prev}')`, 'الأشهر الماضية');
  run(`apiPestSchedule('${adminTok}', '${HID}', { 'غرف النزلاء': { pm: 1 } }, '${cur}')`);   // إلغاء المجدول: يعود 1 من الآن
  eq(run(`Ops.quotas('${HID}', '${next}')['غرف النزلاء']`), 1, 'المجدول استُبدل');
  eq(run(`Ops.quotas('${HID}', '${prev}')['غرف النزلاء']`), 2);
});

t('لا طلب مكرر: الطلب على مصعد أو موقع له طلب مفتوح يُضاف إليه التوصيف ولا يُنشأ جديد، والاحتجاز يرفعه طارئاً؛ وسجلات المصاعد', () => {
  const H = run(`Orders.hotelByCode('WARIF2').hotel_id`);
  run(`(function () { var d; while ((d = Orders.dupOpen('${H}', 'el', '', '', 'مصعد التكرار'))) Db.update('WorkOrders', d.wo_id, { status: 'closed', closed_at: new Date() }); })()`);
  const a = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد التكرار', symptom: 'صوت مرتفع', name: 'أحمد' })`);
  const b = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد التكرار', symptom: 'الباب لا يُغلق', name: 'سارة', trapped: 'yes' })`);
  eq(b.id, a.id, 'لا طلب جديد'); eq(!!b.dup, true);
  const o = run(`Db.get('WorkOrders', '${a.id}')`); eq(String(o.description).indexOf('سارة') !== -1, true, 'التوصيف أُضيف');
  eq(run(`Orders.truthy(Db.get('WorkOrders', '${a.id}').trapped)`), true, 'الاحتجاز يرفعه طارئاً');
  const c = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد التكرار', symptom: 'صوت مرتفع', name: 'أحمد' })`); eq(c.id, a.id);
  eq(String(run(`Db.get('WorkOrders', '${a.id}').description`)).split('➕').length - 1, 1, 'التوصيف المكرر لا يُضاف مرتين');
  // التكرار بالنص نفسه يُسجَّل تذكيراً، والعدد يظهر في العرض (قرار 29 نوفمبر)
  eq(String(run(`Db.get('WorkOrders', '${a.id}').description`)).split('🔔 تذكير').length - 1, 1, 'التذكير مسجّل');
  eq(c.dup.reminder, 2, 'عدد التكرارات');
  eq(run(`Orders.view(Orders.refs(), Db.get('WorkOrders', '${a.id}'), false).rem`), 2);
  // غرفة النزلاء تُطابق برقمها ولو اختير دور آخر
  const gr = run(`(function () { var fl = {}; Db.all('Floors', function (f) { return f.hotel_id === '${H}'; }).forEach(function (f) { fl[f.floor_id] = f; }); var c = {}; var rs = Db.all('Rooms', function (r) { return r.hotel_id === '${H}' && !isFacility_(r, fl[r.floor_id]); }); rs.forEach(function (r) { c[r.number] = (c[r.number] || 0) + 1; }); var r = rs.filter(function (x) { return c[x.number] === 1; })[0]; var other = Object.keys(fl).filter(function (k) { return k !== r.floor_id; })[0]; return { room: String(r.number), floor: r.floor_id, other: other }; })()`);
  run(`(function () { var d; while ((d = Orders.dupOpen('${H}', 'ac', '${gr.floor}', '${gr.room}', ''))) Db.update('WorkOrders', d.wo_id, { status: 'closed', closed_at: new Date() }); })()`);
  const g1 = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${gr.floor}', room: '${gr.room}', symptom: 'لا يبرد', name: 'أحمد' })`);
  const g2 = run(`apiReqSubmit('WARIF2', { type: 'ac', floor_id: '${gr.other}', room: '${gr.room}', symptom: 'لا يبرد', name: 'سارة' })`);
  eq(g2.id, g1.id, 'الغرفة نفسها برقمها');
  run(`Db.update('WorkOrders', '${g1.id}', { status: 'closed', closed_at: new Date() })`);
  const r = run(`apiRecElev('${engTok}', '${H}', '${yesterday}', '${nextYear}')`);
  if (!Array.isArray(r.elevators) || !r.elevators.length) throw new Error('elevators');
  if (!Array.isArray(r.parts)) throw new Error('parts');
  throws(`apiRecElev('${engTok}', '${H}', '${nextYear}', '${yesterday}')`, 'الفترة');
});

t('تقرير إغلاق الشهر للمكافحة: لقطة تُحفظ وتُستدعى بحالة نهائية ونسبة، وما لم يكتمل أولوية رش في الشهر الجديد', () => {
  const prev = run(`MonthClose.prevMonth(Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM'))`);
  run(`Db.all('Contracts', function (c) { return ['ac','pc','wt'].indexOf(c.type) !== -1; }).forEach(function (c) { Db.update('Contracts', c.contract_id, { start: new Date(Date.now() - 70 * 864e5) }); })`);
  const pcCon = run(`Db.find('Contractors', function (c) { return c.type === 'pc'; }).con_id`);
  const acCon = run(`Db.find('Contractors', function (c) { return c.type === 'ac'; }).con_id`);
  throws(`apiMonthClose('${adminTok}', 'pc', '${pcCon}', '${HID}', Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM'))`, 'بعد نهاية الشهر');
  const p1 = run(`apiMonthClose('${adminTok}', 'pc', '${pcCon}', '${HID}', '${prev}')`);
  if (!p1.data.final || !('notDone' in p1.data.final)) throw new Error('final');
  const p2 = run(`apiMonthClose('${adminTok}', 'pc', '${pcCon}', '${HID}', '${prev}')`); eq(p2.issued, p1.issued, 'يُستدعى المحفوظ ولا يُعاد');
  // أولوية الرش: ما لم يكتمل في إغلاق الشهر السابق يُوسم على الخريطة حتى يُرش هذا الشهر
  if (p1.data.final.notDone + p1.data.final.part > 0 && run(`(Orders.activeContract('${HID}', 'pc') || {}).con_id`) === pcCon) {
    const nc = run(`Ops.pestState('${HID}').reduce(function (n, f) { return n + f.zones.filter(function (z) { return z.carry; }).length; }, 0)`);
    if (!(nc > 0)) throw new Error('carry');
  }
  throws(`apiMonthClose('${adminTok}', 'ac', '${acCon}', '${HID}', '${prev}')`, 'للمكافحة والمصاعد');
  const nIss = run(`MonthClose.issueAll('${prev}')`); if (typeof nIss !== 'number') throw new Error('issueAll');
  const ctk = run(`apiConLogin('WARIF2', '${pcPin}')`).token;
  eq(!!run(`apiMonthClose('${ctk}', 'pc', '${pcCon}', '${HID}', '${prev}')`).data, true, 'متعهد المكافحة يستدعي تقريره');
});

t('تسجيل الوصول بزر: مرة للزيارة، يبقى بعد إغلاق الصفحة، لعمليات مختارة أو للكل، وآخر طلب يُتم = المغادرة، والدورية تشترطه', () => {
  run('AUTO_ARRIVE = false');
  try {
    run(`Db.all('Arrivals').forEach(function(a){ Db.update('Arrivals', a.arrival_id, { at: new Date(Date.now() - 3 * 864e5) }); })`);
    const n0 = run("Db.all('Arrivals').length");
    run(`(function () { var d; while ((d = Orders.dupOpen(Orders.hotelByCode('WARIF2').hotel_id, 'el', '', '', 'مصعد النزلاء 1'))) Db.update('WorkOrders', d.wo_id, { status: 'rejected', decision: 'stop', reject_reason: 'أُوقف: تنظيف الاختبار' }); })()`);
    const a = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد النزلاء 1', symptom: 'الباب لا يُغلق', name: 'خالد' })`).id;
    const b = run(`apiReqSubmit('WARIF2', { type: 'el', equip: 'مصعد الخدمة', symptom: 'صوت مرتفع', name: 'خالد' })`).id;
    const tk = run(`apiConLogin('WARIF2', '${elPin}')`).token;
    eq(run(`Db.get('WorkOrders', '${a}').arrived_at`) ? 1 : 0, 0, 'لا وصول آلي');
    throws(`apiConAct('${tk}', 'submit', '${a}', { outcome: 'visit', working: 'نعم' })`, 'سجّل وصولك');
    throws(`apiConAct('${tk}', 'new', null, { outcome: 'pm', units: [] })`, 'سجّل وصولك');
    const r = run(`apiConAct('${tk}', 'arrive', null, { ids: ['${a}'] })`);
    eq(r.result.ids.join(), a); if (!r.boot.visit || !r.boot.visit.at) throw new Error('visit');
    eq(!!run(`Db.get('WorkOrders', '${b}').arrived_at`), false, 'غير المختارة');
    eq(run("Db.all('Arrivals').length"), n0 + 1);
    // إعادة فتح الصفحة: الوصول باقٍ، وتسجيل عملية أخرى لا ينشئ زيارة جديدة
    const tk2 = run(`apiConLogin('WARIF2', '${elPin}')`);
    eq(!!tk2.boot.visit, true);
    eq(run("Db.all('Arrivals').length"), n0 + 1, 'مرة واحدة للزيارة');
    // عملية لم يُضغط لها الوصول والزيارة مسجّلة اليوم: يُحسب وصوله تلقائياً عند الإتمام (بلاغ 7 نوفمبر)
    run(`apiConAct('${tk2.token}', 'submit', '${a}', { outcome: 'visit', working: 'نعم', note: 'زيارة' })`);
    const left1 = run(`Orders.visitToday(Db.get('WorkOrders','${a}').con_id, '${HID}').left`); if (!left1) throw new Error('left');
    run(`apiConAct('${tk2.token}', 'submit', '${b}', { outcome: 'visit', working: 'نعم', note: 'زيارة' })`);
    const left2 = run(`Orders.visitToday(Db.get('WorkOrders','${a}').con_id, '${HID}').left`); if (!(left2 >= left1)) throw new Error('left2');
  } finally { run('AUTO_ARRIVE = true'); }
});

t('تكرار الدور الخدمي: نسخ بأسماء مراجَعة ومرافقها وأنواعها، بعد الأصل مباشرة، ويرفض الاسم الموجود أو المكرر', () => {
  const svc = run(`Db.all('Floors').find(f => f.hotel_id === '${HID}' && f.kind === 'service')`);
  run(`apiAdmAddFacility('${adminTok}', '${HID}', '${svc.floor_id}', 'غرفة الكهرباء', 0, 'غرف الخدمات')`);
  throws(`apiAdmCopyFloor('${adminTok}', '${svc.floor_id}', { names: ['${svc.name}'], facs: [] })`, 'يوجد دور');
  throws(`apiAdmCopyFloor('${adminTok}', '${svc.floor_id}', { names: ['خدمي أ', 'خدمي أ'], facs: [] })`, 'مكرر');
  const r = run(`apiAdmCopyFloor('${adminTok}', '${svc.floor_id}', { names: ['خدمي 2', 'خدمي 3'], facs: [{ name: 'غرفة الكهرباء', ac: 0, ftype: 'غرف الخدمات' }, { name: 'مخزن جديد', ac: 1, ftype: '' }] })`);
  eq(r.floors, 2); eq(r.facilities, 4);
  const fl = run(`Db.all('Floors').filter(f => f.hotel_id === '${HID}').sort((a, b) => a.sort - b.sort).map(f => f.name)`);
  const at = fl.indexOf(svc.name); eq(fl[at + 1], 'خدمي 2'); eq(fl[at + 2], 'خدمي 3');
  const f2 = run("Db.all('Floors').find(f => f.name === 'خدمي 2').floor_id");
  eq(run(`Db.all('Rooms').filter(r => r.floor_id === '${f2}').map(r => r.number + ':' + (r.ftype || '')).sort().join('|')`), 'غرفة الكهرباء:غرف الخدمات|مخزن جديد:');
});

t('السرعة: الجداول المرجعية من الذاكرة المؤقتة وتتجدد بكل كتابة، والإجراءات المتكررة ترد رداً خفيفاً', () => {
  run('Db.reset()'); const h0 = run(`Db.get('Hotels', '${HID}').name`);
  run('Db.reset()'); eq(run(`Db.get('Hotels', '${HID}').name`), h0);           // من الذاكرة المؤقتة
  run(`Db.update('Hotels', '${HID}', { city: 'مكة المكرمة' })`);
  run('Db.reset()'); eq(run(`Db.get('Hotels', '${HID}').city`), 'مكة المكرمة');   // الكتابة جددت الإصدار
  // التاريخ يعود تاريخاً من الذاكرة المؤقتة
  run('Db.reset()'); eq(run(`Db.all('Contracts')[0].start instanceof Date`), true);
  // الإجراء المتكرر: رد خفيف بلا التقييمات والتذاكر، والدخول كامل
  const tk = run(`apiConLogin('WARIF2', '${acPin}')`); if (!('evals' in tk.boot)) throw new Error('login lite');
  const r = run(`apiConAct('${tk.token}', 'arrive', null, { ids: [] })`); eq(r.boot.__lite, true); eq('evals' in r.boot, false);
});

t('سجل البطء: كل دالة api ملفوفة بالقياس، والعملية البطيئة تُسجَّل بانتظار القفل والقراءات، وتظهر في الجرد', () => {
  eq(!!run('apiEngBoot.__perf'), true);
  run('PERF_SLOW_MS = 0'); run('Db.reset()'); run(`apiEngBoot('${engTok}')`); run('PERF_SLOW_MS = 4000');
  const log = JSON.parse(run(`PropertiesService.getScriptProperties().getProperty('PERF_LOG')`));
  const x = log[log.length - 1]; eq(x.fn, 'apiEngBoot'); if (typeof x.reads !== 'number' || typeof x.wait !== 'number') throw new Error('fields');
  eq(run(`apiAdmLaunchInventory('${adminTok}')`).perf[0].fn, 'apiEngBoot');
});

t('حالة المعدة وجدول الزيارات (5 ديسمبر): إيقاف تشغيلي يمنع البلاغ، والإعادة للعمل تغلق عدّاد التوقف، والإغلاق يغلقه، والمواعيد من المهندس والمتعهد', () => {
  const E2 = 'مصعد الخدمة', day = (n) => new Date(Date.now() + 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
  throws(`apiEngUnitStop('${engTok}', '${HID}', 'el', ['${E2}'], 'op', '', '', '')`, 'سبب');
  throws(`apiEngUnitStop('${engTok}', '${HID}', 'el', ['مصعد غريب'], 'op', 'مناسبة أو فعالية', '', '')`, 'غير موجود');
  run(`apiEngUnitStop('${engTok}', '${HID}', 'el', ['${E2}'], 'op', 'مناسبة أو فعالية', 'حفل', '${day(2)}')`);
  const hb = run(`apiEngBoot('${engTok}')`).hotels.find(h => h.id === HID);
  eq(hb.ust.some(x => x.u === E2 && x.st === 'op'), true);
  eq(run(`apiReqBoot('WARIF2')`).ust.some(x => x.u === E2), true);
  throws(`apiReqSubmit('WARIF2', { type: 'el', equip: '${E2}', symptom: 'الباب لا يُغلق', name: 'سالم' })`, 'موقوف تشغيلياً');
  throws(`apiEngCreate('${engTok}', { hotel_id: '${HID}', type: 'el', equip: '${E2}', symptom: 'الباب لا يُغلق' })`, 'لا يُقبل بلاغ');
  throws(`apiEngUnitRun('${engTok}', '${HID}', 'el', '${E2}', '')`, 'ملاحظة');
  run(`apiEngUnitRun('${engTok}', '${HID}', 'el', '${E2}', 'انتهى الحفل')`);
  eq(run(`Db.all('UnitStops', r => r.unit === '${E2}' && !r.to_at).length`), 0);
  throws(`apiEngUnitRun('${engTok}', '${HID}', 'el', '${E2}', 'x')`, 'يعمل أصلاً');
  run(`Db.all('WorkOrders', o => o.type === 'el' && String(o.equip).split('، ').indexOf('${E2}') !== -1 && Orders.OPEN.indexOf(o.status) !== -1).forEach(o => Orders.engAct({ id: 'x', role: 'admin' }, o.wo_id, 'stop', { note: 'تنظيف الفحص' }))`);
  // متوقف لعطل ولم يُغلقه المتعهد: المهندس يعيده للعمل فيُغلق عدّاد التوقف ويبقى الطلب مفتوحاً
  const id1 = run(`apiEngCreate('${engTok}', { hotel_id: '${HID}', type: 'el', equip: '${E2}', symptom: 'متوقف' })`).id;
  eq(!!run(`Db.get('WorkOrders', '${id1}').down_from`), true);
  run(`apiEngUnitRun('${engTok}', '${HID}', 'el', '${E2}', 'عاد فعلياً بعد زيارة الفني')`);
  const o1 = run(`Db.get('WorkOrders', '${id1}')`); eq(!!o1.down_to, true); eq(o1.status === 'closed', false);
  eq(run(`Db.all('WOLog', l => l.wo_id === '${id1}' && l.action === 'run').length`), 1);
  run(`apiEngAct('${engTok}', '${id1}', 'stop', { note: 'تجربة' })`);
  // الإيقاف أو الإغلاق يغلق عدّاد التوقف المفتوح
  const id2 = run(`apiEngCreate('${engTok}', { hotel_id: '${HID}', type: 'el', equip: '${E2}', symptom: 'متوقف' })`).id;
  run(`apiEngAct('${engTok}', '${id2}', 'stop', { note: 'تجربة' })`);
  eq(!!run(`Db.get('WorkOrders', '${id2}').down_to`), true);
  // تحت الصيانة الدورية: من المتعهد، وينتهي بتقريرها
  const ct = run(`apiConLogin('WARIF2', '${elPin}')`).token;
  run(`apiConAct('${ct}', 'pmstop', null, { units: ['${E2}'] })`);
  throws(`apiReqSubmit('WARIF2', { type: 'el', equip: '${E2}', symptom: 'الباب لا يُغلق', name: 'سالم' })`, 'تحت الصيانة الدورية');
  run(`Stops.pmDone('${HID}', 'el', ['${E2}'], 'شركة المصاعد')`);
  eq(run(`Db.all('UnitStops', r => r.unit === '${E2}' && !r.to_at).length`), 0);
  // جدول الزيارات: المهندس والمتعهد
  throws(`apiEngPlan('${engTok}', '${HID}', 'el', { day: '${day(-2)}' })`, 'اليوم أو بعده');
  run(`apiEngPlan('${engTok}', '${HID}', 'el', { day: '${day(5)}', time: 'صباحاً', units: ['${E2}'] })`);
  run(`apiConAct('${ct}', 'plan', null, { day: '${day(9)}', units: [] })`);
  const pl = run(`apiEngBoot('${engTok}')`).hotels.find(h => h.id === HID).plans.filter(p => p.type === 'el');
  eq(pl.length >= 2, true); eq(pl[0].day <= pl[1].day, true);
  run(`apiEngPlan('${engTok}', '${HID}', 'el', { id: '${pl[0].id}', cancel: 1 })`);
  eq(run(`apiEngBoot('${engTok}')`).hotels.find(h => h.id === HID).plans.some(p => p.id === '${pl[0].id}'.replace('${pl[0].id}', pl[0].id)), false);
  eq(run(`apiConLogin('WARIF2', '${elPin}')`).boot.hotels.find(h => h.id === HID).plans.length >= 1, true);
  // جدول الشهر: صف لكل مصعد بتاريخه ووقته (أداة وقت)، يحل محل مواعيد الشهر القادمة
  const M0 = day(0).slice(0, 7);
  throws(`apiEngPlanMonth('${engTok}', '${HID}', 'el', '${M0}', [{ u: 'ZZZ', day: '${day(0)}' }])`, 'ليس ضمن');
  throws(`apiEngPlanMonth('${engTok}', '${HID}', 'el', '${M0}', [{ u: '${E2}', day: '${day(0)}', time: '25:00' }])`, 'الوقت');
  run(`apiEngPlanMonth('${engTok}', '${HID}', 'el', '${M0}', [{ u: '${E2}', day: '${day(0)}', time: '09:30' }])`);
  const pm0 = run(`apiEngBoot('${engTok}')`).hotels.find(h => h.id === HID).plans.filter(p => p.type === 'el' && p.day.slice(0, 7) === M0 && p.day >= day(0));
  eq(pm0.length, 1); eq(pm0[0].time, '09:30'); eq(pm0[0].units.join(), E2);
  run(`apiConAct('${ct}', 'planm', null, { month: '${M0}', rows: [] })`);
  // لوحة الخدمات الفنية: المرفوع والمغلق في الشهر
  const om = run(`apiOpsMonth('${engTok}', '${day(0).slice(0, 7)}')`);
  eq(Array.isArray(om.rows), true); eq(om.rows.some(r => r.t === 'el'), true);
});

t('الذاكرة المؤقتة: مفتاح ثابت لكل جدول والإصدار في القيمة، فلا تتراكم نسخ قديمة ولا تُقرأ نسخة بإصدار سابق', () => {
  run(`Db.reset(); Db.all('Floors')`);
  const meta1 = run(`CacheService.getScriptCache().get('R:Floors')`);
  eq(/^\d+\|\d+$/.test(String(meta1)), true);
  // كتابة على الجدول: النسخة تُستبدل بالمفتاح نفسه، ولا يبقى مفتاح بإصدار في اسمه
  const fid = run(`Db.all('Floors')[0].floor_id`);
  run(`Db.update('Floors', '${fid}', { name: Db.get('Floors', '${fid}').name }); Db.flush(); Db.reset(); Db.all('Floors')`);
  const meta2 = run(`CacheService.getScriptCache().get('R:Floors')`);
  eq(meta2 !== meta1, true);
  eq(run(`CacheService.getScriptCache().get('R:Floors:' + ${JSON.stringify(String(meta1).split('|')[0])})`), null);
  // جزء بإصدار آخر لا يُقبل: يُقرأ الجدول من الملف
  run(`(function(){var c=CacheService.getScriptCache(),m=String(c.get('R:Floors')),v=m.split('|')[0];c.put('R:Floors:0','999|'+String(c.get('R:Floors:0')).slice(v.length+1));})()`);
  run(`Db.reset(); Perf.reads = 0; Db.all('Floors')`);
  eq(run(`Perf.reads`), 1);
  run(`Db.reset(); Perf.reads = 0; Db.all('Floors')`);
  eq(run(`Perf.reads`), 0);
});

t('القفل للكتابة فقط: الدخول بلا قفل، والإقلاع يُبنى بعد فك القفل برد خفيف وبلا إعادة قراءة ما قُرئ', () => {
  const ss = run(`Db.ss()`);
  // الدخول بالرقم: لا قراءة واحدة تحت القفل
  run(`Db.reset()`); let l0 = lockStat.lockedReads;
  const lg = run(`apiPinWebLogin('246813')`); eq(lg.kind, 'sup'); if (!lg.boot.me) throw new Error('boot');
  eq(lockStat.lockedReads - l0, 0, 'login reads under lock');
  // بلاغ إشراف: الكتابة تحت القفل، والإقلاع بعده (أغلب القراءات خارج القفل)، والرد خفيف
  const zone = run(`Db.all('Rooms').find(r => r.hotel_id === '${HID}').room_id`);
  run(`Db.reset()`); l0 = lockStat.lockedReads; const r0 = ss.reads;
  const f = run(`apiPestFlag('${supTok}', { hotel_id: '${HID}', zone: '${zone}', kind: 'ready' })`);
  const locked = lockStat.lockedReads - l0, total = ss.reads - r0;
  if (!f.boot || !f.boot.__lite) throw new Error('lite boot');
  // مع الذاكرة المؤقتة لكل الجداول تقل القراءات كلها: تحت القفل قراءات الكتابة وحدها
  if (!(locked <= 2 || locked < total / 2)) throw new Error('boot under lock: ' + locked + '/' + total);
  if (lockStat.held) throw new Error('lock not released');
  // ما كُتب ظاهر في الإقلاع دون Db.reset()
  if (!f.boot.pest || !JSON.stringify(f.boot.pest).includes(zone)) throw new Error('written flag missing from boot');
});

t('المغسلة: موقع لشاحنات المياه فقط، و«إضافة موقع» عقد جديد لنفس المتعهد بأسعاره', () => {
  const lid = run(`apiAdmSaveHotel('${adminTok}', { code: 'LNDRY', name: 'المغسلة المركزية', kind: 'laundry' })`).id;
  const ab = run(`apiAdmBoot('${adminTok}')`); eq(ab.hotels.find(h => h.id === lid).kind, 'laundry');
  const wc = ab.contractors.find(c => c.type === 'wt'); if (!wc) throw new Error('no wt contractor');
  throws(`apiAdmSaveContract('${adminTok}', { con_id: '${wc.id}', type: 'ac', hotel_ids: ['${lid}'], start: '${yesterday}', end: '${nextYear}' })`, 'المغسلة');
  const n0 = wc.contracts.length;
  run(`apiAdmSaveContract('${adminTok}', { con_id: '${wc.id}', type: 'wt', hotel_ids: ['${lid}'], start: '${yesterday}', end: '${nextYear}', prices: { '20': 400 } })`);
  const wc2 = run(`apiAdmBoot('${adminTok}')`).contractors.find(c => c.id === wc.id);
  eq(wc2.contracts.length, n0 + 1); eq(wc2.contracts[wc2.contracts.length - 1].hids.join(','), lid);
  eq(Object.keys(wc2.contracts[wc2.contracts.length - 1].prices).join(','), '20');
  // فندق بأدوار لا يتحول إلى مغسلة
  const fh = run(`Db.all('Floors')[0].hotel_id`);
  throws(`apiAdmSaveHotel('${adminTok}', { id: '${fh}', code: Db.get('Hotels','${fh}').code, name: 'x', kind: 'laundry' })`, 'مغسلة');
  // الإشراف لا يرى المغسلة
  const sb = run(`supBoot_({ role: 'admin', id: 'x' })`); if (sb.hotels.some(h => h.id === lid)) throw new Error('laundry in supervision');
});

t('الدخول بالبريد وإرسال بيانات الدخول: كلمة مؤقتة 72 ساعة بالبريد، والجماعي لمن لم يدخل، والمتعهد يصله رقمه', () => {
  const n0 = sentMail.length;
  const r = run(`apiAdmAddUser('${adminTok}', { name: 'م. سالم', role: 'gm', username: '', email: 'Salem@Warf.sa', hotel_ids: [] })`);
  eq(r.password, undefined); eq(r.mailTo, 'salem@warf.sa'); eq(sentMail.length, n0 + 1);
  const m = sentMail[n0].to; eq(m.to, 'salem@warf.sa'); eq(m.cc || '', ''); // بلا نسخة لحساب الصيانة
  const pw = (m.html.match(/font-family:Consolas,Menlo,monospace">([A-Za-z]{5}\d{4})</) || [])[1]; if (!pw) throw new Error('no password in mail');
  const lg = run(`apiStaffLogin('SALEM@warf.sa', '${pw}')`); eq(lg.must, true);
  throws(`apiAdmAddUser('${adminTok}', { name: 'آخر', role: 'gm', email: 'salem@warf.sa', hotel_ids: [] })`, 'مستخدم');
  // انتهاء الصلاحية بعد 72 ساعة
  run(`Db.update('Users', Db.find('Users', u => u.email === 'salem@warf.sa').user_id, { temp_until: new Date(Date.now() - 1000) })`);
  throws(`apiStaffLogin('salem@warf.sa', '${pw}')`, '72');
  // الجماعي: يشمل من لم يدخل (ومشرف بلا رقم)، ولا يمس من غيّر كلمته
  run(`apiAdmAddUser('${adminTok}', { name: 'مشرف بريد', role: 'sup', email: 'sup.mail@warf.sa', hotel_ids: [] })`);
  const before = sentMail.length;
  const b = run(`apiAdmSendCreds('${adminTok}', 'pending')`);
  if (b.sent.indexOf('م. سالم') === -1 || b.sent.indexOf('مشرف بريد') === -1) throw new Error('bulk missing ' + JSON.stringify(b));
  eq(sentMail.length, before + b.sent.length);
  const pw2 = (sentMail.slice(before).find(x => x.to.to === 'salem@warf.sa').to.html.match(/monospace">([A-Za-z]{5}\d{4})</) || [])[1];
  const tk = run(`apiStaffLogin('salem@warf.sa', '${pw2}')`).token; run(`apiChangePassword('${tk}', 'Salem2026x')`);
  eq(run(`apiAdmSendCreds('${adminTok}', 'pending')`).sent.indexOf('م. سالم'), -1);
  // المشرف يختار رقمه بالبريد
  run(`apiSupSetPin('sup.mail@warf.sa', '739104')`);
  // المتعهد: رقم جديد يُرسل لبريده المسجل
  const con = run(`Db.find('Contractors', c => c.type === 'ac')`);
  run(`Db.update('Contractors', '${con.con_id}', { emails: 'ops@cool.sa' })`);
  const c0 = sentMail.length; const rp = run(`apiAdmResetPin('${adminTok}', '${con.con_id}')`);
  eq(rp.mailTo, 'ops@cool.sa'); eq(sentMail.length, c0 + 1); if (sentMail[c0].to.html.indexOf(rp.pin) === -1) throw new Error('pin not in mail');
  acPin = rp.pin;
});

t('تهيئة الإطلاق المخصّصة: بالفئة والمتعهد والفندق والجداول، والمعاينة قبل المسح، ولا يُمس ما خارج النطاق', () => {
  const wo0 = run("Db.all('WorkOrders').length"), wt0 = run("Db.all('WaterLoads').length");
  const p1 = run(`apiAdmLaunchPlan('${adminTok}', { types: ['wt'] })`);
  eq(p1.scoped, true); eq(p1.tables.find(x => x.table === 'WaterLoads').n, wt0); eq(p1.tables.find(x => x.table === 'WorkOrders').n, 0);
  throws(`apiAdmLaunchReset('${adminTok}', 'إطلاق', { tables: [] })`, 'جدولاً');
  // جدول المياه مستثنى من المسح: لا شيء يُمسح
  const p2 = run(`apiAdmLaunchPlan('${adminTok}', { types: ['wt'], tables: ['WorkOrders'] })`); eq(p2.total, 0);
  const r = run(`apiAdmLaunchReset('${adminTok}', 'إطلاق', { types: ['wt'] })`);
  eq(run("Db.all('WaterLoads').length"), 0); eq(run("Db.all('WorkOrders').length"), wo0, 'أوامر العمل لا تُمس');
  // متعهد واحد: عملياته فقط، وسجلها، ومؤشراته
  const ac = run("Db.all('Contractors').find(c => c.type === 'ac').con_id"), acN = run(`Db.all('WorkOrders').filter(o => o.con_id === '${ac}').length`);
  const p3 = run(`apiAdmLaunchPlan('${adminTok}', { cons: ['${ac}'], tables: ['WorkOrders','WOLog'] })`);
  eq(p3.tables.find(x => x.table === 'WorkOrders').n, acN); if (!p3.tables.find(x => x.table === 'KpiSummary').on) throw new Error('kpi follows');
  run(`apiAdmLaunchReset('${adminTok}', 'إطلاق', { cons: ['${ac}'], tables: ['WorkOrders','WOLog'] })`);
  eq(run(`Db.all('WorkOrders').filter(o => o.con_id === '${ac}').length`), 0); eq(run("Db.all('WorkOrders').length"), wo0 - acN);
  // فندق غير موجود: لا شيء
  eq(run(`apiAdmLaunchPlan('${adminTok}', { hotels: ['NOPE'] })`).total, 0);
});

t('تعديل العقد: الشروط تتغير في العقد نفسه بلا عقد جديد، والتواريخ والرفع الأسبوعي يُتحقق منها', () => {
  run(`apiAdmSaveContract('${adminTok}', { name: 'نفايات للتعديل', type: 'wa', wa_per_week: 14, hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}' })`);
  const cid = run(`Db.all('Contracts').filter(function(c){return (Db.get('Contractors', c.con_id)||{}).name==='نفايات للتعديل'})[0].contract_id`);
  const n0 = run(`Db.all('Contracts').length`);
  throws(`apiAdmEditContract('${adminTok}', '${cid}', { start: '${nextYear}', end: '${yesterday}', alert_days: 30, wa_per_week: 7 })`, 'البداية والنهاية');
  throws(`apiAdmEditContract('${adminTok}', '${cid}', { start: '${yesterday}', end: '${nextYear}', alert_days: 30, wa_per_week: 0 })`, 'الرفع');
  throws(`apiAdmEditContract('${adminTok}', '${cid}', { start: '${yesterday}', end: '${nextYear}', alert_days: 45, wa_per_week: 7 })`, 'سبب التعديل');
  run(`apiAdmEditContract('${adminTok}', '${cid}', { start: '${yesterday}', end: '${nextYear}', alert_days: 45, wa_per_week: 7, reason: 'تصحيح إدخال' })`);
  const lg = run(`apiAdmContractLog('${adminTok}')`).filter(x => x.cid === cid);
  eq(lg[0].kind, 'terms'); eq(lg[0].before.wa_per_week, '14'); eq(lg[0].after.wa_per_week, '7'); eq(lg[0].reason, 'تصحيح إدخال');
  eq(lg.some(x => x.kind === 'new'), true, 'الإنشاء مسجّل');
  const c = run(`Db.get('Contracts', '${cid}')`);
  eq(Number(c.wa_per_week), 7); eq(Number(c.alert_days), 45); eq(run(`Db.all('Contracts').length`), n0, 'لم يُنشأ عقد جديد');
});

t('الذاكرة المؤقتة لكل الجداول: القراءة التالية بلا ملف، والتعديل اليدوي في الملف لا يُمسح عند الكتابة من نسخة قديمة', () => {
  run(`Db.reset()`); run(`Db.all('Tickets')`); run(`Db.flush()`);
  const ss = run(`Db.ss()`); run(`Db.reset()`); const r0 = ss.reads; run(`Db.all('Tickets')`);
  eq(ss.reads - r0, 0, 'من الذاكرة المؤقتة');
  // تعديل يدوي في الملف (بلا إصدار جديد) ثم كتابة من نسخة الذاكرة القديمة: يبقى التعديل اليدوي
  run(`Db.reset()`); const rows = run(`Db.all('Contracts')`); const c = rows[rows.length - 1];
  const head = run(`Db.ss().getSheetByName('Contracts').getRange(1, 1, 1, Db.ss().getSheetByName('Contracts').getLastColumn()).getValues()[0]`);
  run(`Db.ss().getSheetByName('Contracts').getRange(${rows.length + 1}, ${head.indexOf('alert_days') + 1}, 1, 1).setValues([[99]])`);
  run(`Db.reset()`); eq(run(`Db.all('Contracts').length`), rows.length);
  run(`Db.update('Contracts', '${c.contract_id}', { pay_days: 21 })`);
  const live = run(`Db.ss().getSheetByName('Contracts').getRange(${rows.length + 1}, 1, 1, ${head.length}).getValues()[0]`);
  eq(Number(live[head.indexOf('alert_days')]), 99, 'التعديل اليدوي باقٍ'); eq(Number(live[head.indexOf('pay_days')]), 21);
});

t('التغيير المالي بفترة سريان: الأسعار والمبلغ الشهري لا يغيّران ما قبله، ولا قبل آخر مطالبة معتمدة، وإشعار المتعهد اختياري يُسجَّل', () => {
  const ctr = run(`Db.all('Contracts').filter(function(c){return c.type==='ac' && (Db.get('Contractors', c.con_id)||{}).name==='مؤسسة التبريد'})[0].contract_id`);
  const P0 = run(`pricesOf_(Db.get('Contracts', '${ctr}'))`); const old = P0['تعبئة فريون 60%'];
  const P1 = JSON.stringify(Object.assign({}, P0, { 'تعبئة فريون 60%': '150' }));
  throws(`apiAdmSaveContractPrices('${adminTok}', '${ctr}', ${P1}, null, 'ملحق 2')`, 'تسري');
  const r = run(`apiAdmSaveContractPrices('${adminTok}', '${ctr}', ${P1}, null, 'ملحق 2', '2027-03-01')`);
  if (!r.logId) throw new Error('logId');
  eq(Number(run(`pricesAt_(Db.get('Contracts', '${ctr}'), '2027-02-28')['تعبئة فريون 60%']`)), Number(old), 'قبل السريان بالسعر القديم');
  eq(Number(run(`pricesAt_(Db.get('Contracts', '${ctr}'), '2027-03-01')['تعبئة فريون 60%']`)), 150, 'بعد السريان بالجديد');
  // مطالبة معتمدة حتى نهاية أبريل: لا يسري تغيير قبل مايو
  const cl = run(`Db.insert('Claims', { contract_id: '${ctr}', con_id: Db.get('Contracts', '${ctr}').con_id, type: 'ac', item: '2027-04', status: 'approved', amount: 1 }).claim_id`);
  const P2 = JSON.stringify(Object.assign({}, P0, { 'تعبئة فريون 60%': '170' }));
  throws(`apiAdmSaveContractPrices('${adminTok}', '${ctr}', ${P2}, null, 'ملحق 3', '2027-04-15')`, 'مطالبة معتمدة');
  run(`Db.remove('Claims', '${cl}')`);
  // المبلغ الشهري الثابت: الجديد من شهر سريانه، والسابق لما قبله
  run(`apiAdmSaveContract('${adminTok}', { name: 'نفايات شهرية', type: 'wa', wa_per_week: 3, hotel_ids: ['${HID}'], start: '2026-01-01', end: '2027-12-31' })`);
  const wc = run(`Db.all('Contracts').filter(function(c){return (Db.get('Contractors', c.con_id)||{}).name==='نفايات شهرية'})[0].contract_id`);
  run(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'monthly', days: 30, plan: { amount: 1000 } })`);
  throws(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'monthly', days: 30, plan: { amount: 1200 }, reason: 'ملحق' })`, 'الشهر');
  const pr = run(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'monthly', days: 30, plan: { amount: 1200 }, reason: 'ملحق', eff: '2026-06' })`);
  eq(run(`Pay.amountAt(Pay.planOf(Db.get('Contracts', '${wc}')), '2026-05')`), 1000); eq(run(`Pay.amountAt(Pay.planOf(Db.get('Contracts', '${wc}')), '2026-06')`), 1200);
  // الإشعار: يحتاج بريد المتعهد، ويُسجَّل مرة واحدة
  throws(`apiAdmNotifyChange('${adminTok}', '${pr.logId}')`, 'بريد');
  run(`apiAdmSaveConInfo('${adminTok}', Db.get('Contracts', '${wc}').con_id, { emails: 'waste@example.com' })`);
  eq(run(`apiAdmNotifyChange('${adminTok}', '${pr.logId}')`).notified, true);
  throws(`apiAdmNotifyChange('${adminTok}', '${pr.logId}')`, 'سابقاً');
  const lg = run(`apiAdmContractLog('${adminTok}')`).find(x => x.id === pr.logId); if (!lg.notified) throw new Error('notified not logged');
  // الدفعات المرحلية: المطالَب بها مقفلة، وغيرها يُعدَّل مبلغاً وتاريخاً
  run(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'sched', value: 2000, days: 30, plan: [{ due: '2026-03-01', amount: 1000 }, { due: '2026-09-01', amount: 1000 }], reason: 'تغيير الطريقة' })`);
  const c2 = run(`Db.insert('Claims', { contract_id: '${wc}', con_id: Db.get('Contracts', '${wc}').con_id, type: 'wa', item: 'i1', status: 'submitted', amount: 1000 }).claim_id`);
  throws(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'sched', value: 2000, days: 30, plan: [{ due: '2026-04-01', amount: 1000 }, { due: '2026-09-01', amount: 1000 }], reason: 'x' })`, 'مطالَب بها');
  run(`apiAdmSavePay('${adminTok}', '${wc}', { mode: 'sched', value: 2000, days: 30, plan: [{ due: '2026-03-01', amount: 1000 }, { due: '2026-10-15', amount: 1000 }], reason: 'تأجيل الدفعة الثانية' })`);
  run(`Db.remove('Claims', '${c2}')`);
});

t('أمر عمل مشروع: منفذ جديد برقم لمدة المشروع، زيارة تقدم ثم تسليم بصور ومطابقة، ولا يدخل في الأداء، ويتوقف دخوله بانتهاء المدة', () => {
  const today = run(`Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd')`);
  throws(`apiEngProject('${engTok}', { hotel_id: '${HID}', title: 'بلاط', name: 'مؤسسة البلاط', start: '${today}', end: '${nextYear}' })`, 'قيمة');
  const ACTS = "{ pk: { 'التشطيب': 'لا فراغات تحت البلاط عند الطرق، وفواصل منتظمة 3 مم' }, a: [{ p: 'الإزالة', n: 'إزالة البلاط القديم', c: 'السطح نظيف خالٍ من البقايا' }, { p: 'التشطيب', n: 'تركيب البلاط الجديد' }, { p: 'التشطيب', n: 'الترويب والتنظيف' }] }";
  throws(`apiEngProject('${engTok}', { hotel_id: '${HID}', title: 'بلاط', name: 'مؤسسة البلاط', start: '${yesterday}', end: '${nextYear}', amount: 100, acts: { a: [{ n: 'إزالة' }] } })`, 'معيار');
  const r = run(`apiEngProject('${engTok}', { hotel_id: '${HID}', supply: 'mix', terms: ['تنظيف الموقع يومياً', 'العمل من 9 ص إلى 5 م'], mats: [{ n: 'بلاط بورسلين', s: '60×60 رمادي', q: '120 م²', by: 'con' }, { n: 'روبة', s: 'إيبوكسي', q: '15 كجم', by: 'own' }, { n: '' }], tools: [{ n: 'سقالة', by: 'own' }], title: 'تجديد بلاط ممر الدور 5', name: 'مؤسسة البلاط الحديث', start: '${yesterday}', end: '${nextYear}', amount: '18,500', description: 'إزالة وتركيب', acts: ${ACTS} })`);
  eq(JSON.parse(run(`Db.get('WorkOrders', '${r.id}').acts`)).a.length, 3);
  if (!r.pin || !r.id) throw new Error('pin/id');
  const o = run(`Db.get('WorkOrders', '${r.id}')`); eq(o.type, 'pj'); eq(Number(o.quote), 18500); eq(o.status, 'assigned');
  eq(o.issued_title, 'مهندس الصيانة', 'المُصدِر بوظيفة الدور حين لا مسمى'); eq(o.requester, o.issued_by, 'بلا طالب = المُصدِر'); eq(o.req_title, 'مهندس الصيانة');
  const rq = run(`apiEngProject('${engTok}', { hotel_id: '${HID}', supply: 'con', title: 'دهان', name: 'مؤسسة الدهانات', start: '${yesterday}', end: '${nextYear}', amount: 900, req_name: 'سالم', req_title: 'مدير الفندق', acts: ${ACTS} })`);
  run(`apiEngAct('${engTok}', '${rq.id}', 'paccept', {})`); eq(String(run(`Db.get('WorkOrders', '${rq.id}').accepted_by`)).indexOf('ورقياً'), 0, 'الاستلام الورقي');
  const o2 = run(`Db.get('WorkOrders', '${rq.id}')`); eq(o2.requester, 'سالم'); eq(o2.req_title, 'مدير الفندق');
  const pv = run(`apiEngBoot('${engTok}')`).orders.find(x => x.id === rq.id); eq(pv.pj.from, yesterday, 'المدة من عقد المشروع'); eq(pv.pj.req_title, 'مدير الفندق');
  // المنفذ يدخل بالباركود ويسجّل وصوله، ثم زيارة تقدم وتسليم
  const tk = run(`apiConLogin('WARIF2', '${r.pin}')`).token;
  const jb = run(`apiConBoot('${tk}')`).jobs.find(j => j.id === r.id); if (!jb) throw new Error('job visible'); eq(jb.quote, '', 'القيمة لا تظهر للمنفذ');
  eq(jb.acts && jb.acts.a.length, 3, 'المنفذ يرى النطاق ومعايير القبول');
  run(`apiConAct('${tk}', 'arrive', null, { ids: ['${r.id}'] })`);
  throws(`apiConAct('${tk}', 'submit', '${r.id}', { outcome: 'visit', done: ['1. x'], photos: ['data:image/jpeg;base64,AAAA'] })`, 'استلم أمر العمل');
  { const pv = run(`apiEngBoot('${engTok}')`).orders.find(x => x.id === r.id).pj; eq(pv.needAcc, true); eq(pv.mats.length, 2, 'المواد بلا الصف الفارغ'); eq(pv.mats[1].by, 'own'); eq(pv.tools[0].n, 'سقالة'); eq(pv.terms.length, 2); }
  run(`apiConAct('${tk}', 'paccept', '${r.id}', {})`);
  throws(`apiConAct('${tk}', 'paccept', '${r.id}', {})`, 'من قبل');
  eq(!!run(`Db.get('WorkOrders', '${r.id}').accepted_at`), true, 'استلام المنفذ');
  throws(`apiConAct('${tk}', 'submit', '${r.id}', { outcome: 'visit', done: ['1. x'] })`, 'صورة');
  run(`apiConAct('${tk}', 'submit', '${r.id}', { outcome: 'visit', done: ['1. x', '3. y'], photos: ['data:image/jpeg;base64,AAAA'] })`);
  { const ac = JSON.parse(run(`Db.get('WorkOrders', '${r.id}').acts`)); eq(!!ac.a[0].done && !ac.a[1].done && !!ac.a[2].done, true, 'الأنشطة المنجزة تُعلَّم');
    const rp = JSON.parse(run(`Db.get('WorkOrders', '${r.id}').report`)); eq(rp[rp.length - 1].pct, '67%', 'النسبة من الأنشطة بالتساوي'); }
  throws(`apiEngProject('${engTok}', { hotel_id: '${HID}', title: 'وزن', name: 'مؤسسة الأوزان', start: '${yesterday}', end: '${nextYear}', amount: 100, acts: { a: [{ n: 'أ', c: 'ب', w: 3 }, { n: 'ج', c: 'د' }] } })`, 'وزن كل نشاط');
  eq(run(`Db.get('WorkOrders', '${r.id}').status`), 'in_progress');
  throws(`apiConAct('${tk}', 'submit', '${r.id}', { outcome: 'fix' })`, 'صور التسليم');
  run(`apiConAct('${tk}', 'submit', '${r.id}', { outcome: 'fix', photos: ['data:image/jpeg;base64,AAAA'], note: 'سُلّم' })`);
  eq(run(`Db.get('WorkOrders', '${r.id}').status`), 'matching');
  run(`apiEngAct('${engTok}', '${r.id}', 'close', { sat: 'good' })`); eq(run(`Db.get('WorkOrders', '${r.id}').status`), 'closed');
  eq(run(`Db.all('KpiSummary').some(function(k){return k.con_id===Db.get('WorkOrders', '${r.id}').con_id})`), false, 'لا يدخل في الأداء');
  // بانتهاء مدة المشروع يتوقف الدخول
  run(`Db.update('Contracts', Db.get('WorkOrders', '${r.id}').equip, { end: new Date(Date.now() - 2 * 864e5), start: new Date(Date.now() - 30 * 864e5) })`);
  throws(`apiConLogin('WARIF2', '${r.pin}')`, 'عقد ساري');
  // المنفذ نفسه لمشروع آخر: يُربط بسجله، بلا رقم جديد
  const r2 = run(`apiEngProject('${engTok}', { hotel_id: '${HID}', supply: 'con', title: 'بلاط الدور 6', name: 'مؤسسه البلاط الحديث', start: '${today}', end: '${nextYear}', amount: 9000, acts: { a: [{ n: 'تركيب', c: 'مستوٍ' }] } })`);
  eq(r2.pin, null); eq(run(`Db.get('WorkOrders', '${r2.id}').con_id`), run(`Db.get('WorkOrders', '${r.id}').con_id`));
});

t('إظهار الموديولات: مفعّل · تجريبي لأشخاص · مخفي، والمتعهد لا يرى المخفي ولا التجريبي', () => {
  throws(`apiAdmModules('${engTok}')`, '');
  eq(run(`apiAdmModules('${adminTok}')`).cfg.pay, undefined);
  eq(run(`apiEngBoot('${engTok}')`).mods.pay, true, 'الافتراضي مفعّل');
  const eid = run(`Auth.session('${engTok}').id`);
  const r = run(`apiAdmSaveModules('${adminTok}', { pay: { st: 'hidden' }, prj: { st: 'pilot', users: ['${eid}', 'nobody'] }, tk: { st: 'bogus' } })`);
  eq(r.cfg.pay.st, 'hidden'); eq(r.cfg.prj.users.join(), eid); eq(r.cfg.tk.st, 'on');
  const em = run(`apiEngBoot('${engTok}')`).mods; eq(em.pay, false); eq(em.prj, true); eq(em.tk, true);
  const am = run(`apiEngBoot('${adminTok}')`).mods; eq(am.pay, true); eq(am.prj, true);
  const ct = run(`apiConWebLogin('${acPin}')`).token, cb = run(`apiConBoot('${ct}')`);
  eq(cb.mods.pay, false); eq(cb.mods.prj, false); eq(cb.claims, null);
  run(`apiAdmSaveModules('${adminTok}', { tk: { st: 'hidden' } })`);
  eq(run(`apiConBoot('${ct}')`).tickets.length, 0); eq(run(`apiEngBoot('${engTok}')`).tickets.length, 0);
  run(`apiAdmSaveModules('${adminTok}', {})`); eq(run(`apiEngBoot('${engTok}')`).mods.pay, true);
});

t('السلامة: الأنظمة والوحدات بأدوار متعددة، بلاغ بالتصنيف ومنع التكرار ورفعه حرجاً، دورة المتعهد بصورة الاستقرار، وحضور الاختبار للإغلاق، والفحص الدوري لكل نظام، والجاهزية الموزونة', () => {
  const sfPin = run(`apiAdmSaveContract('${adminTok}', { name: 'شركة الحماية', type: 'sf', hotel_ids: ['${HID}'], start: '${yesterday}', end: '${nextYear}' })`).pin;
  const ctr = run(`Db.find('Contracts', function (c) { return c.type === 'sf'; })`);
  run(`apiAdmSaveSla('${adminTok}', '${ctr.contract_id}', { resp_cr: 30, resp_md: 120, resp_mn: 1440, sf_pm: { al: 1, pu: 1, ge: 1, eg: 1, ff: 1 }, sf_tiers: { 1: 60, 2: 25, 3: 15 } })`);
  const fl = run(`Db.all('Floors', function (f) { return f.hotel_id === '${HID}'; })`);
  throws(`apiAdmSafetyUnit('${adminTok}', '${HID}', { sys: 'xx', name: 'س' })`, 'النظام');
  run(`apiAdmSafetyUnit('${adminTok}', '${HID}', { sys: 'al', name: 'لوحة الإنذار الرئيسية' })`);
  run(`apiAdmSafetyUnit('${adminTok}', '${HID}', { sys: 'al', name: 'زون 1', floors: ['${fl[0].floor_id}'] })`);
  throws(`apiAdmSafetyUnit('${adminTok}', '${HID}', { sys: 'al', name: 'زون 1' })`, 'بهذا الاسم');
  eq(run(`apiAdmSafetyUnit('${adminTok}', '${HID}', { copy: 1, sys: 'eg', name: 'كشافات الطوارئ', floors: ['${fl[0].floor_id}', '${fl[1].floor_id}'] })`).n, 2);
  const U = run(`Safety.units('${HID}')`); eq(U.length, 4); eq(U[0].tier, 1);
  const rb = run(`apiReqBoot('WARIF2')`); eq(rb.has.sf, true); eq(rb.sfu.length, 4); eq(rb.sf.order.length, 5);
  throws(`apiReqSubmit('WARIF2', { type: 'sf', name: 'سالم', floor_id: '${fl[0].floor_id}', description: 'دخان', sev: 'cr' })`, 'النظام');
  const r1 = run(`apiReqSubmit('WARIF2', { type: 'sf', sys: 'al', sev: 'md', equip: 'زون 1', name: 'سالم', floor_id: '${fl[0].floor_id}', description: 'الكاشف يصفّر' })`);
  eq(r1.resp, 120);
  // بلاغ حرج على الوحدة نفسها: لا طلب جديد، ويرتفع السابق حرجاً
  const r2 = run(`apiReqSubmit('WARIF2', { type: 'sf', sys: 'al', sev: 'cr', equip: 'زون 1', name: 'خالد', floor_id: '${fl[0].floor_id}', description: 'إنذار مستمر' })`);
  eq(r2.dup.id, r1.id); eq(r2.dup.sev, 'cr');
  let o = run(`Db.get('WorkOrders', '${r1.id}')`); eq(o.sev, 'cr'); eq(o.priority, 'urgent'); eq(!!o.down_from, true);
  eq(run(`Orders.view(Orders.refs(), Db.get('WorkOrders', '${r1.id}'), false)`).resp, 30);
  // المهندس يعدّل التصنيف بسبب
  throws(`apiEngAct('${engTok}', '${r1.id}', 'sev', { sev: 'md' })`, 'سبب');
  run(`apiEngAct('${engTok}', '${r1.id}', 'sev', { sev: 'md', note: 'إنذار من زون واحد' })`); eq(run(`Db.get('WorkOrders', '${r1.id}').sev`), 'md');
  // المتعهد
  const sfTok = run(`apiConLogin('WARIF2', '${sfPin}')`).token;
  const cb = run(`apiConBoot('${sfTok}')`); eq(cb.sf.items.ge.length > 10, true); eq(cb.hotels[0].sfu.length, 4); eq(cb.hotels[0].sfpm.al, 1);
  throws(`apiConAct('${sfTok}', 'submit', '${r1.id}', { outcome: 'fix', working: 'نعم' })`, 'التقرير الفني');
  throws(`apiConAct('${sfTok}', 'submit', '${r1.id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix' })`, 'النظام يعمل');
  throws(`apiConAct('${sfTok}', 'submit', '${r1.id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', working: 'نعم' })`, 'الاستقرار');
  run(`apiConAct('${sfTok}', 'submit', '${r1.id}', { att: ['data:image/jpeg;base64,AAAA'], photos: ['data:image/jpeg;base64,AA'], outcome: 'fix', working: 'نعم', action: ['تنظيف'] })`);
  o = run(`Db.get('WorkOrders', '${r1.id}')`); eq(o.status, 'matching'); eq(!!o.down_to, true);
  throws(`apiEngAct('${engTok}', '${r1.id}', 'close', { sat: 'good' })`, 'حضرتُ');
  throws(`apiEngBulkClose('${engTok}', ['${r1.id}'], 'good')`, 'حضرتُ');
  run(`apiEngAct('${engTok}', '${r1.id}', 'close', { sat: 'good', witness: true })`);
  o = run(`Db.get('WorkOrders', '${r1.id}')`); eq(o.status, 'closed'); eq(!!o.witness_by, true);
  // البسيط يُغلق بلا حضور
  const r3 = run(`apiEngCreate('${engTok}', { hotel_id: '${HID}', type: 'sf', sys: 'eg', sev: 'mn', floor_id: '${fl[1].floor_id}', symptom: 'لافتة خروج مائلة' })`);
  run(`apiConAct('${sfTok}', 'submit', '${r3.id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', working: 'نعم' })`);
  run(`apiEngAct('${engTok}', '${r3.id}', 'close', { sat: 'ok' })`); eq(run(`Db.get('WorkOrders', '${r3.id}').status`), 'closed');
  // الفحص الدوري: نظامان، والبند O أو المتوقف يفتح متابعة بالنظام
  const n8 = 'x'.repeat(8), n11 = 'xxxo' + 'x'.repeat(7);
  throws(`apiConAct('${sfTok}', 'new', null, { outcome: 'pm', units: ['al'], 'g|al': 'xxx', 'w|al': 'نعم', att: ['data:image/jpeg;base64,AAAA'] })`, 'ناقصة');
  const pm = run(`apiConAct('${sfTok}', 'new', null, { outcome: 'pm', units: ['al', 'pu'], 'g|al': '${n8}', 'w|al': 'نعم', 'g|pu': '${n11}', 'w|pu': 'نعم', att: ['data:image/jpeg;base64,AAAA'] })`);
  const fu = run(`Db.all('WorkOrders', function (x) { return x.type === 'sf' && x.follow_of && x.sys === 'pu'; })`); eq(fu.length, 1); eq(fu[0].sev, 'md');
  // الأداء: الزيارة الدورية تُعدّ بعدد الأنظمة، والجاهزية موزونة
  run(`Kpi.rebuild()`);
  const conId = run(`Db.find('Contractors', function (c) { return c.type === 'sf'; }).con_id`);
  const ks = run(`Db.all('KpiSummary', function (r) { return String(r.key).indexOf('` + conId + `') === 0; })`);
  const dd = ks.map(r => typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
  eq(dd.reduce((a, x) => a + (x.pm || 0), 0), 2); eq(dd.reduce((a, x) => a + (x.readyW || 0), 0), 75);
  // التقرير الفني من الويب بنظام
  const web = run(`apiConWebLogin('${sfPin}')`);
  if (web && web.token) { const tr = run(`apiConAct('${web.token}', 'tech', null, { hotel_id: '${HID}', sys: 'ge', title: 'تقرير المولد', att: ['data:application/pdf;base64,AAAA'] })`); if (!tr) throw new Error('tech'); }
});

t('السلامة: تهيئة النظام بالقوالب: الوحدات المولّدة والبدائل، بنود الفحص حسب التكوين، المتابعة على الوحدة المرتبطة، والمسح الأولي للمتعهد', () => {
  const F = run(`Db.all('Floors', function (f) { return f.hotel_id === '${HID}'; }).sort(sortFloors_)`);
  const tws = [...new Set(F.map(f => String(f.tower || '')).filter(Boolean))], keys = tws.length ? tws : [''];
  const stairs = {}; keys.forEach(k => { stairs[k] = [{ n: 'A', roof: 1 }, { n: 'B' }]; });
  const cfg = { eg: { stairs, exits: null, press: 0, lt: 2, ltf: { [F[0].floor_id]: 3 }, mag: [{ floor: F[0].floor_id, place: 'باب المطعم' }] },
    ff: { spr: 1, hose: 0, ext: 1, avs: 1, fdc: 1, local: [{ kind: 'wet', floor: F[0].floor_id, place: 'مطبخ المطعم', cyl: 2, mode: 'both' }, { kind: 'co2', floor: '', place: 'غرفة المولد', cyl: 4, mode: 'manual' }] },
    pu: { jockey: 1, elec: 1, diesel: 0, tank: 1, test: null }, ge: { gens: 1, ats: 1, fuel: 1, feeds: ['pump'] },
    al: { main: 1, sub: 0, dact: 1, zones: 'floor', links: ['el', 'hvac'] } };
  throws(`apiAdmSafetyCfg('${engTok}', '${HID}', {})`, '');
  const st = run(`apiAdmSafetyCfg('${adminTok}', '${HID}', ${JSON.stringify(cfg)})`); if (!(st.added > 20)) throw new Error('added ' + st.added);
  let U = run(`Safety.units('${HID}')`);
  const doors = U.filter(u => /^باب الحريق/.test(u.name)); if (!doors.length || doors.some(u => !/^eg-f-/.test(u.grp))) throw new Error('doors');
  const g0 = doors.filter(u => u.grp === doors[0].grp); eq(g0.length, 2);   // درجان يخدمان الدور: بديلان
  eq(U.filter(u => /^باب السطح/.test(u.name)).length, keys.length);
  eq(U.filter(u => /^كشافات الطوارئ \(2\) · ممر /.test(u.name) && u.crit === 'weak').length, F.length - 1);   // الممر بعدده، والدور المختلف بعدده
  eq(U.some(u => u.name === 'كشافات الطوارئ (3) · ممر ' + run(`floorLabel_(Db.get('Floors', '${F[0].floor_id}'))`)), true);
  eq(U.filter(u => /^صمام التحكم والرشاشات/.test(u.name)).length, F.length); eq(U.filter(u => /^صناديق الخراطيم/.test(u.name)).length, 0);
  eq(U.filter(u => /^الطفايات \(2\) · ممر /.test(u.name)).length, F.length);   // الطفايات بعدد الممر (افتراضي 2)
  eq(U.some(u => u.name === 'لوحة التحكم والإطلاق · غرفة المولد'), true); eq(U.some(u => u.name === 'لوحة التحكم والإطلاق · مطبخ المطعم'), true);   // كل نظام موضعي تتولد معه لوحته
  const wet = U.find(u => u.name === 'إطفاء كيميائي رطب · مطبخ المطعم'); eq(wet.tier, 2); eq(wet.floors[0], F[0].floor_id);
  eq(U.filter(u => u.grp === 'pu-main').length, 2);   // المضخة الكهربائية ولوحتها: بديل واحد بلا ديزل
  const gen = U.find(u => u.name === 'المولد');
  // البنود حسب التكوين
  const it = run(`Safety.items('${HID}')`);
  eq(it.pu.some(x => /الديزل/.test(x.t)), false); eq(it.pu.some(x => /صمام الاختبار/.test(x.t)), false);
  eq(it.ff.some(x => /صناديق الخراطيم/.test(x.t)), false); eq(it.ff.filter(x => /مطبخ المطعم/.test(x.t)).length, 4); eq(it.ff.filter(x => /غرفة المولد/.test(x.t)).length, 3);   // ومعها لوحة الإطلاق الخاصة
  eq(it.al.length, 8 + 2 + 1 + 2); eq(it.al[10].fx.sys, 'eg'); eq(it.al.some(x => /إشارة «لوحة التحكم والإطلاق · غرفة المولد»/.test(x.t)), true);
  eq(run(`Safety.asks('${HID}')`).map(q => q.k).sort().join(','), 'eg.exits,pu.test');
  eq(U.filter(u => /^لافتات الخروج \(2\) · /.test(u.name)).length, F.length); eq(U.filter(u => /^كشافات الطوارئ · سلم/.test(u.name)).length, keys.length * 2);   // اللافتات بعدد السلالم في كل دور
  eq(run(`Safety.hotelMeta('${HID}')`).ge2pu, true);
  // المتعهد: البنود وأسئلة المسح في الإقلاع، والفحص بطول بنود الفندق
  const conId = run(`Db.find('Contractors', function (c) { return c.type === 'sf'; }).con_id`);
  const pin = run(`apiAdmResetPin('${adminTok}', '${conId}')`).pin, tok = run(`apiConLogin('WARIF2', '${pin}')`).token;
  const cb = run(`apiConBoot('${tok}')`), ho = cb.hotels.find(h => h.id === HID); eq(ho.sfit.pu.length, 9); eq(ho.sfask.length, 2);
  throws(`apiConAct('${tok}', 'new', null, { outcome: 'pm', units: ['al'], 'g|al': '${'x'.repeat(8)}', 'w|al': 'نعم', att: ['data:image/jpeg;base64,AAAA'] })`, 'ناقصة');
  run(`apiConAct('${tok}', 'new', null, { outcome: 'pm', units: ['al'], 'g|al': '${'x'.repeat(10)}oxx', 'w|al': 'نعم', att: ['data:image/jpeg;base64,AAAA'] })`);
  const mf = run(`Db.all('WorkOrders', function (x) { return x.type === 'sf' && x.follow_of && x.equip === 'الباب المغناطيسي · باب المطعم'; })`);
  eq(mf.length, 1); eq(mf[0].sys, 'eg'); eq(mf[0].sev, 'cr'); eq(!!mf[0].down_from, true);
  eq(run(`Db.all('WorkOrders', function (x) { return x.type === 'sf' && x.follow_of === '${mf[0].follow_of}' && x.sys === 'al'; })`).length, 0);   // لا متابعة على الإنذار نفسه
  // المسح الأولي: المتعهد يؤكد «لا أعلم» فتتولد الوحدات
  throws(`apiConAct('${tok}', 'sfcfg', null, { ans: {} })`, 'بند');
  const sv = run(`apiConAct('${tok}', 'sfcfg', null, { ans: { 'eg.exits': '2', 'pu.test': '0' }, by: 'فهد' })`); if (!/2 بنود/.test(sv.result.msg)) throw new Error(sv.result.msg);
  eq(run(`Safety.asks('${HID}')`).length, 0); eq(run(`Safety.cfg('${HID}').conf['eg.exits'].con`), 1);
  U = run(`Safety.units('${HID}')`); eq(U.filter(u => u.grp === 'eg-exit').length, 2);
  eq(U.find(u => u.name === 'المولد').id, gen.id);   // إعادة التوليد تحفظ المعرّف
  // ديزل لاحقاً: بديل ثانٍ للمضخات، وتعطيل ما خرج من التكوين
  const fac = run(`Db.find('Rooms', function (r) { return r.hotel_id === '${HID}' && r.kind === 'facility'; })`); run(`Db.update('Rooms', '${fac.room_id}', { ftype: 'نقاط التجمع' })`);
  const c2 = run(`Safety.cfg('${HID}')`); c2.pu.diesel = 1; c2.ff.local = c2.ff.local.slice(0, 1);
  const st2 = run(`apiAdmSafetyCfg('${adminTok}', '${HID}', ${JSON.stringify(c2)})`);
  eq(st2.added, 4); eq(st2.removed, 2);   // نظام CO2 ولوحته
  U = run(`Safety.units('${HID}')`); eq(U.filter(u => u.grp === 'pu-main').length, 5); eq(U.some(u => /غرفة المولد/.test(u.name)), false);
  eq(run(`Safety.hotelMeta('${HID}')`).ge2pu, false);
  eq(U.some(u => u.name === 'نقطة التجمع · ' + fac.number), true);   // نقاط التجمع من المرافق
  // الوحدات اليدوية لا تمسها التهيئة
  eq(U.some(u => u.name === 'زون 1' && !u.auto), true);
  // الإطفاء: أدوار بلا رشاشات، والخراطيم بعدد السلالم، وعدد مختلف لدور، وطفاية لكل غرفة فنية ومطبخ
  const tr = run(`Db.find('Rooms', function (r) { return r.hotel_id === '${HID}' && r.kind === 'facility' && r.ftype !== 'نقاط التجمع'; })`); run(`Db.update('Rooms', '${tr.room_id}', { ftype: 'الغرف الفنية' })`);
  const ffc = run(`Safety.cfg('${HID}')`).ff; ffc.hose = 1; ffc.nospr = [F[0].floor_id]; ffc.exf = { [F[1].floor_id]: 4 };
  run(`apiAdmSafetyCfg('${adminTok}', '${HID}', ${JSON.stringify({ ff: ffc })}, 'ff')`);
  U = run(`Safety.units('${HID}')`);
  eq(U.filter(u => /^صمام التحكم والرشاشات/.test(u.name)).length, F.length - 1);
  eq(U.filter(u => /^صناديق الخراطيم \(2\) · /.test(u.name)).length, F.length);
  eq(U.some(u => /^الطفايات \(4\) · ممر /.test(u.name)), true); eq(U.some(u => u.name === 'طفاية · ' + tr.number), true);
  // الإنذار: لوحة لكل برج بأدواره
  if (tws.length > 1) {
    const alc = run(`Safety.cfg('${HID}')`).al; alc.mainTw = {}; tws.forEach(t => { alc.mainTw[t] = 1; }); alc.mainTw[tws[1]] = null;
    run(`apiAdmSafetyCfg('${adminTok}', '${HID}', ${JSON.stringify({ al: alc })}, 'al')`);
    U = run(`Safety.units('${HID}')`); const p0 = U.filter(u => /^لوحة الإنذار · /.test(u.name));
    eq(p0.length, tws.length - 1); eq(p0[0].floors.length > 0, true);
    eq(run(`Safety.asks('${HID}')`).some(q => q.k === 'al.mainTw.' + tws[1]), true);
  }
  // فندق بأبراج: لوحة إنذار لكل برج بأدواره، والمشتركة للبرج المختار
  const AF = run(`Db.all('Floors')`), byH = {}; AF.forEach(f => { if (f.tower) (byH[f.hotel_id] = byH[f.hotel_id] || new Set()).add(String(f.tower)); });
  const TH = Object.keys(byH).find(k => byH[k].size > 1);
  if (TH) {
    const T3 = [...byH[TH]], mt = {}; T3.forEach(t => { mt[t] = 1; });
    run(`apiAdmSafetyCfg('${adminTok}', '${TH}', ${JSON.stringify({ al: { main: null, sub: 0, dact: 1, zones: 'floor', links: [], mainTw: mt, shared: T3[1] } })}, 'al')`);
    const PU = run(`Safety.units('${TH}')`).filter(u => /^لوحة الإنذار · /.test(u.name)); eq(PU.length, T3.length);
    const fl2 = AF.filter(f => f.hotel_id === TH && (String(f.tower) === T3[1] || !f.tower)).length;
    eq(PU.find(u => u.name.indexOf(T3[1]) !== -1).floors.length, fl2); eq(run(`Safety.cfg('${TH}')`).al.main, T3.length);
  }
  // ضبط وحدات التكييف (قرار صاحب المشروع 3 ديسمبر): التفعيل يوحّد الأسماء، والرافع يختار من وحدات الموقع، والفني لا يكتب اسماً من عنده
  const fr = run(`Db.find('Rooms', function (r) { return r.hotel_id === '${HID}' && r.kind === 'facility' && r.ac_units; })`);
  run(`Db.update('Rooms', '${fr.room_id}', { ac_units: 'مكان الأكل,x,y' })`);
  const w0 = run(`Orders.create({ hotel_id: '${HID}', type: 'ac', kind: 'corrective', source: 'engineer', floor_id: '${fr.floor_id}', room: '${fr.number}', equip: 'x', symptom: 'لا يبرد' }, 't').order.wo_id`);
  const acr = run(`apiAdmAcCode('${adminTok}', '${HID}', true)`); eq(acr.fixed >= 1, true);
  eq(run(`Db.get('WorkOrders', '${w0}').equip`), 'AC2-' + fr.number); run(`Db.update('WorkOrders', '${w0}', { status: 'closed' })`);   // المفتوح يأخذ الرمز الجديد
  const fu = run(`Orders.csv(Db.get('Rooms', '${fr.room_id}').ac_units)`); eq(fu.join('|'), ['AC1-' + fr.number, 'AC2-' + fr.number, 'AC3-' + fr.number].join('|'));
  eq(run(`floorsOf_('${HID}')`).find(f => f.id === fr.floor_id).u[fr.number].join('|'), fu.join('|'));
  eq(run(`acPick_('${HID}', { floor_id: '${fr.floor_id}', room: '${fr.number}', equip: '${fu[1]}' })`), fu[1]);
  eq(run(`acPick_('${HID}', { floor_id: '${fr.floor_id}', room: '${fr.number}', equip: 'مكان الأكل' })`), '');
  run(`apiAdmAcCode('${adminTok}', '${HID}', false)`); eq(run(`acCoded_('${HID}')`), false);
  run(`apiAdmAcUnits('${adminTok}', '${fr.room_id}', 2)`); eq(run(`Db.get('Rooms', '${fr.room_id}').ac_units`), 'AC1-' + fr.number + ',AC2-' + fr.number);
  const gr = run(`Db.find('Rooms', function (r) { return r.hotel_id === '${HID}' && r.kind !== 'facility'; })`);
  run(`apiAdmAcUnits('${adminTok}', '${gr.floor_id}', 2, true)`); eq(run(`Db.get('Rooms', '${gr.room_id}').ac_units`), 'AC-' + gr.number + '-A,AC-' + gr.number + '-B');
  throws(`apiAdmAcUnits('${adminTok}', '${fr.room_id}', 13)`, 'من 0 إلى 12');
  // التكرار بالوحدة: وحدة أخرى طلب جديد، والوحدة نفسها أو بلا وحدة يُضاف للسابق، والسابق بلا وحدة يأخذ الوحدة
  const wA = run(`Orders.create({ hotel_id: '${HID}', type: 'ac', kind: 'corrective', source: 'engineer', floor_id: '${fr.floor_id}', room: '${fr.number}', equip: 'AC1-${fr.number}', symptom: 'لا يبرد' }, 't').order.wo_id`);
  eq(run(`Orders.dupOpen('${HID}', 'ac', '${fr.floor_id}', '${fr.number}', 'AC2-${fr.number}')`), null);
  eq(run(`Orders.dupOpen('${HID}', 'ac', '${fr.floor_id}', '${fr.number}', 'AC1-${fr.number}')`).wo_id, wA);
  eq(run(`Orders.dupOpen('${HID}', 'ac', '${fr.floor_id}', '${fr.number}', '')`).wo_id, wA);
  run(`Db.update('WorkOrders', '${wA}', { equip: '' })`);
  const dA = run(`Orders.dupOpen('${HID}', 'ac', '${fr.floor_id}', '${fr.number}', 'AC2-${fr.number}')`); eq(dA.wo_id, wA);
  run(`Orders.addToDup(Db.get('WorkOrders', '${wA}'), 'x', 'لا يبرد', '', false, [], '', 'AC2-${fr.number}')`); eq(run(`Db.get('WorkOrders', '${wA}').equip`), 'AC2-' + fr.number);
  run(`Db.update('WorkOrders', '${wA}', { status: 'closed' })`);
  // إعادة لتصحيح النتيجة: «تم الإصلاح» والعطل كمبروسر ← يعود للمتعهد بنتيجة الاستبدال، والتقرير الخاطئ يُلغى من الكشف، ويُحسب في الموثوقية
  const wB = run(`Orders.create({ hotel_id: '${HID}', type: 'ac', kind: 'corrective', source: 'engineer', floor_id: '${fr.floor_id}', room: '${fr.number}', equip: 'AC3-${fr.number}', symptom: 'لا يبرد' }, 't').order.wo_id`);
  run(`Db.update('WorkOrders', '${wB}', { status: 'matching', con_id: Orders.activeContract('${HID}', 'ac') ? Orders.activeContract('${HID}', 'ac').con_id : 'x', report: JSON.stringify([{ outcome: 'fix', action: ['كمبروسر خربان'] }]) })`);
  throws(`apiEngAct('${adminTok}', '${wB}', 'fixto', { outcome: 'fix' })`, 'النتيجة الصحيحة');
  run(`apiEngAct('${adminTok}', '${wB}', 'fixto', { outcome: 'comp', note: 'الكمبروسر' })`);
  const oB = run(`Db.get('WorkOrders', '${wB}')`); eq(oB.status, 'in_progress'); eq(oB.fixto, 'comp'); eq(Number(oB.reopens), 1);
  eq(JSON.parse(oB.report)[0].void, 1); eq(/تصحيح النتيجة/.test(oB.reject_reason), true);
  run(`Db.update('WorkOrders', '${wB}', { status: 'closed' })`);
  // اعتماد نظام واحد: لا يمس غيره
  const egN = U.filter(u => u.sys === 'eg').length;
  const st3 = run(`apiAdmSafetyCfg('${adminTok}', '${HID}', { ge: { gens: 2, ats: 1, fuel: 1, feeds: [] } }, 'ge')`);
  U = run(`Safety.units('${HID}')`); eq(U.filter(u => u.sys === 'eg').length, egN); eq(U.filter(u => u.grp === 'ge').length >= 2, true);
  eq(st3.n > 0, true); eq(run(`Safety.cfg('${HID}')`).pu.diesel, 1);
  throws(`apiAdmSafetyCfg('${adminTok}', '${HID}', {}, 'xx')`, 'نظام غير معروف');
});

t('التكييف: خدمة بعرض سعر يضيفها مشرف النظام: تظهر في الاستبدال لا في الخدمات، وتُثبَّت عند التركيب، وتُسعَّر بالعرض في الكشف', () => {
  const s1 = run(`Auth.need('${acTok}', ['contractor'])`), fl1 = run(`Db.find('Floors', function (f) { return f.hotel_id === '${s1.hotel_id}'; })`), a1 = { hotel_id: s1.hotel_id, floor_id: fl1.floor_id }, cid = run(`Db.find('Contracts', function (c) { return c.type === 'ac' && Orders.csv(c.hotel_ids).indexOf('${a1.hotel_id}') !== -1; }).contract_id`);
  const sv = run(`svcOf_(Db.get('Contracts', '${cid}'))`).concat([{ ar: 'تغيير دينمو خارجي', en: 'Outdoor fan motor', q: 1 }]);
  const pr = run(`pricesOf_(Db.get('Contracts', '${cid}'))`); pr['تغيير دينمو خارجي'] = 99;
  run(`apiAdmSaveContractPrices('${adminTok}', '${cid}', ${JSON.stringify(pr)}, ${JSON.stringify(sv)}, 'خدمة بعرض سعر', '')`);
  eq(run(`quoteSvcs_(Db.get('Contracts', '${cid}'))`).join(), 'تغيير دينمو خارجي');
  eq(run(`pricesOf_(Db.get('Contracts', '${cid}'))`)['تغيير دينمو خارجي'], undefined);   // لا سعر لخدمة العرض
  const ho = run(`apiConBoot('${acTok}')`).hotels.find(h => h.id === a1.hotel_id);
  eq(ho.cons.ac.services.find(x => x.ar === 'تغيير دينمو خارجي').q, 1);
  const id = run(`Orders.create({ hotel_id: '${a1.hotel_id}', type: 'ac', floor_id: '${a1.floor_id}', room: 'م-اختبار', symptom: 'المروحة الخارجية لا تدور' }, 'اختبار').order.wo_id`);
  run(`Db.update('WorkOrders', '${id}', { arrived_at: new Date() })`);
  throws(`apiConAct('${acTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', action: ['تغيير دينمو خارجي'] })`, '');
  run(`apiConAct('${acTok}', 'submit', '${id}', { outcome: 'comp', rep: 'تغيير دينمو خارجي', equip: 'AC-X', cause: ['تآكل طبيعي'], quote: '350', photos: ['data:image/jpeg;base64,AAAA'] })`);
  const rp = () => { const r = run(`Db.get('WorkOrders', '${id}').report`); const L = typeof r === 'string' ? JSON.parse(r) : r; return L[L.length - 1]; };
  eq(rp().rep, 'تغيير دينمو خارجي');
  run(`apiEngAct('${engTok}', '${id}', 'decide', { decision: 'con' })`);
  run(`apiEngAct('${engTok}', '${id}', 'prepay', {})`);
  run(`apiConAct('${acTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-X', sym: 'لا تدور', part: 'المروحة', cause: ['تآكل طبيعي'] })`);
  eq(rp().action[0], 'تغيير دينمو خارجي');   // تُثبَّت في الخدمة المقدمة عند التركيب
  run(`apiEngAct('${engTok}', '${id}', 'close', { sat: 'good' })`);
  const con = run(`Db.get('WorkOrders', '${id}').con_id`), today = run(`Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd')`);
  const st = run(`apiStatement('${engTok}', '${con}', 'all', '${today}', '${today}')`);
  const ln = st.lines.find(l => l.svc === 'تغيير دينمو خارجي'); eq(ln.price, 350); eq(ln.grp, 'rep');
});

t('التكييف: عدد الخدمة المتكررة في الوحدة (1–3): الفني يحدده، والمهندس يعدّله، والكشف يسعّره بالعدد', () => {
  const s1 = run(`Auth.need('${acTok}', ['contractor'])`), fl1 = run(`Db.find('Floors', function (f) { return f.hotel_id === '${s1.hotel_id}'; })`), cid = run(`Db.find('Contracts', function (c) { return c.type === 'ac' && Orders.csv(c.hotel_ids).indexOf('${s1.hotel_id}') !== -1; }).contract_id`);
  const sv0 = run(`svcOf_(Db.get('Contracts', '${cid}'))`).filter(x => !x.q).map(x => x.ar);
  const pr = run(`pricesOf_(Db.get('Contracts', '${cid}'))`), ks = Object.keys(pr).filter(k => Number(pr[k]) > 0 && !/فريون|كمبروسر|خارجية/.test(k) && sv0.indexOf(k) !== -1);
  const R1 = ks[0], N1 = ks[1];
  const sv = run(`svcOf_(Db.get('Contracts', '${cid}'))`).map(x => x.ar === R1 ? Object.assign({}, x, { r: 1 }) : x);
  run(`apiAdmSaveContractPrices('${adminTok}', '${cid}', ${JSON.stringify(pr)}, ${JSON.stringify(sv)}, 'تتكرر', '')`);
  eq(run(`repSvcs_(Db.get('Contracts', '${cid}'))`).join(), R1);
  eq(run(`apiConBoot('${acTok}')`).hotels.find(h => h.id === s1.hotel_id).cons.ac.services.find(x => x.ar === R1).r, 1);
  const id = run(`Orders.create({ hotel_id: '${s1.hotel_id}', type: 'ac', floor_id: '${fl1.floor_id}', room: 'م-عدد', symptom: 'لا يبرد' }, 'اختبار').order.wo_id`);
  run(`Db.update('WorkOrders', '${id}', { arrived_at: new Date() })`);
  const q = {}; q[R1] = 5; q[N1] = 2;
  run(`apiConAct('${acTok}', 'submit', '${id}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: 'AC-Q', sym: 'لا يبرد', part: 'المروحة', cause: ['تآكل طبيعي'], action: ${JSON.stringify([R1, N1])}, qty: ${JSON.stringify(q)} })`);
  const rp = () => { const r = run(`Db.get('WorkOrders', '${id}').report`); const L = typeof r === 'string' ? JSON.parse(r) : r; return L[L.length - 1]; };
  eq(JSON.stringify(rp().qty), JSON.stringify({ [R1]: 3 }));   // الحد 3، وغير المتكررة لا عدد لها
  throws(`apiEngAct('${engTok}', '${id}', 'qty', { svc: '${N1}', n: 2 })`, 'لا تتكرر');
  throws(`apiEngAct('${engTok}', '${id}', 'qty', { svc: '${R1}', n: 4 })`, 'من 1 إلى 3');
  run(`apiEngAct('${engTok}', '${id}', 'qty', { svc: '${R1}', n: 2 })`); eq(rp().qty[R1], 2);
  run(`apiEngAct('${engTok}', '${id}', 'close', { sat: 'good' })`);
  const con = run(`Db.get('WorkOrders', '${id}').con_id`), today = run(`Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd')`);
  const st = run(`apiStatement('${engTok}', '${con}', 'all', '${today}', '${today}')`);
  const o = st.orders.find(x => x.id === '${id}'.replace('${id}', id));
  // الطلب المرفوع بوحدة محددة في فندق مضبوط: لا يختار الفني وحدة أخرى
  const rm = run(`Db.find('Rooms', function (r) { return r.hotel_id === '${s1.hotel_id}' && Orders.csv(r.ac_units).length > 1; })`);
  if (rm) {
    run(`apiAdmAcCode('${adminTok}', '${s1.hotel_id}', true)`); const uu = run(`Orders.csv(Db.get('Rooms', '${rm.room_id}').ac_units)`);
    const iL = run(`Orders.create({ hotel_id: '${s1.hotel_id}', type: 'ac', floor_id: '${rm.floor_id}', room: '${rm.number}', equip: '${uu[0]}', symptom: 'لا يبرد' }, 'اختبار').order.wo_id`);
    run(`Db.update('WorkOrders', '${iL}', { arrived_at: new Date() })`);
    throws(`apiConAct('${acTok}', 'submit', '${iL}', { att: ['data:image/jpeg;base64,AAAA'], outcome: 'fix', equip: '${uu[1]}', sym: 'لا يبرد', part: 'المروحة', cause: ['تآكل طبيعي'], action: ${JSON.stringify([R1])} })`, 'لوحدة محددة');
    run(`Db.update('WorkOrders', '${iL}', { status: 'closed' })`); run(`apiAdmAcCode('${adminTok}', '${s1.hotel_id}', false)`);
  } eq(o.acts[0], R1 + ' × 2'); eq(o.prices[0], Number(pr[R1]) * 2);
  eq(o.amount, Number(pr[R1]) * 2 + Number(pr[N1]));
});

t('خدمات المرافق: إجمالي الشهر للنفايات (الرفع مقابل العقد وأسابيعه) والمكافحة (غرف النزلاء والمرافق والمصائد)، ونطاق الفنادق', () => {
  const m = run(`Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM')`), hid = run(`Db.all('WasteVisits')[0].hotel_id`);
  const wa = run(`apiSvcMonth('${adminTok}', 'wa', '${hid}', '${m}')`);
  eq(wa.kind, 'wa'); eq(typeof wa.rem, 'number'); eq(Array.isArray(wa.weeks) && wa.weeks.length >= 1, true); eq(wa.weeks.some(w => w.cur), true);
  const ph = run(`(Db.find('Contracts', function (c) { return c.type === 'pc'; }) || {}).hotel_ids`).split(',')[0];
  const pc = run(`apiSvcMonth('${adminTok}', 'pc', '${ph}', '${m}')`);
  if (!pc.none) { eq(pc.rooms.length, 2); eq(pc.fac.length, 2); eq(typeof pc.traps.due, 'number'); eq(Array.isArray(pc.types), true); }
  throws(`apiSvcMonth('${adminTok}', 'wa', '${hid}', 'x')`, 'الشهر');
  throws(`apiSvcMonth('${engTok}', 'wa', '${hid}', '${m}')`, 'صلاحية');
});

t('كشف المطابقة الفنية: المؤشرات الرئيسة والمعلومات الفنية بلا أسعار، واختيار الفندق', () => {
  const s1 = run(`Auth.need('${acTok}', ['contractor'])`), con = run(`Db.get('Contractors', '${s1.id}')`) || run(`Db.find('Contractors', function (c) { return c.type === 'ac'; })`);
  const today = run(`Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd')`);
  const r = run(`apiTechMatch('${engTok}', '${con.con_id}', 'all', '${today.slice(0, 8)}01', '${today}')`);
  eq(r.con.type, 'ac'); eq(typeof r.t.total, 'number'); eq(r.t.closed >= 1, true); eq(Array.isArray(r.hlist), true);
  eq(JSON.stringify(r).indexOf('"price"'), -1);
  throws(`apiTechMatch('${engTok}', '${con.con_id}', 'all', '2026-12-05', '2026-12-01')`, 'الفترة');
});

t('عقود المحلات: الأنشطة والرخص، العقد بمحلين، النسخ الموقعة، الدفعات بلا مبالغ للمستأجر، الرخصة من المستأجر، المراسلات وإقرار الاطلاع، والتنبيهات بعد الإرسال فقط', () => {
  const fl = run(`floorsOf_('${HID}')[0].id`);
  run(`apiAdmAddFacility('${adminTok}', '${HID}', '${fl}', 'محل 1', 0, 'محلات تجارية')`);
  run(`apiAdmAddFacility('${adminTok}', '${HID}', '${fl}', 'محل 2', 0, 'محلات تجارية')`);
  const sh = run(`Db.all('Rooms').filter(r => r.ftype === 'محلات تجارية').map(r => r.room_id)`);
  const pw = run(`apiAdmAddUser('${adminTok}', { name: 'أخصائي العقود', role: 'cs', username: 'cs.one', email: 'cs@warf.sa' })`).password || run(`Auth.resetUser(Db.find('Users', u => u.username === 'cs.one').user_id)`);
  run(`Auth.changePassword(apiStaffLogin('cs.one', '${pw}').token, 'Cs2026xxxx')`);
  const cs = run(`apiStaffLogin('cs.one', 'Cs2026xxxx')`).token;
  const b0 = run(`apiEngBoot('${cs}')`); eq(b0.cs, true); eq(b0.ls.can.edit, true);
  run(`apiLsAct('${cs}', 'area', { room: '${sh[0]}', area: '٤٢' })`); eq(run(`Db.get('Rooms', '${sh[0]}').area`), 42);
  const lg = run(`apiLsAct('${cs}', 'def', { kind: 'lic', ar: 'السجل التجاري', general: true })`).id;
  const lb = run(`apiLsAct('${cs}', 'def', { kind: 'lic', ar: 'رخصة البلدية', issuer: 'الأمانة' })`).id;
  const act = run(`apiLsAct('${cs}', 'def', { kind: 'act', ar: 'مقهى', lics: ['${lb}'] })`).id;
  const act2 = run(`apiLsAct('${cs}', 'def', { kind: 'act', ar: 'تخزين', lics: [] })`).id;
  const T0 = run(`rdate_(new Date(Date.now() - 200 * 864e5), 'yyyy-MM-dd')`), T1 = run(`rdate_(new Date(Date.now() + 165 * 864e5), 'yyyy-MM-dd')`), D2 = run(`rdate_(new Date(Date.now() + 3 * 864e5), 'yyyy-MM-dd')`);
  const base = { hotel: HID, units: [{ r: sh[0], a: act }, { r: sh[1], a: act2 }], start: T0, end: T1, value: 20000, deposit: 2000,
    sched: [{ due: T0, amt: 10000 }, { due: D2, amt: 10000 }], newTenant: { name: 'قهوة الركن', contact: 'أحمد سالم', email: 'tn@cafe.sa', username: '' } };
  throws(`apiLsAct('${cs}', 'lease', ${JSON.stringify(Object.assign({}, base, { value: 30000 }))})`, 'لا يساوي');
  const id = run(`apiLsAct('${cs}', 'lease', ${JSON.stringify(Object.assign({}, base, { paidUpto: 1, doc: 'data:application/pdf;base64,AAAA', lics: [{ def: lg, number: '4030', expiry: D2 }] }))})`).id;
  const L = run(`Db.get('Leases', '${id}')`); eq(run(`Orders.truthy(Db.get('Leases', '${id}').legacy)`), true, 'تاريخ سابق = عقد قائم');
  eq(JSON.parse(L.sched)[0].paid ? 1 : 0, 1, 'سُددت حتى الدفعة 1'); eq(JSON.parse(L.docs).length, 1);
  throws(`apiLsAct('${cs}', 'lease', ${JSON.stringify(Object.assign({}, base, { newTenant: { name: 'آخر', contact: 'س', email: 'x@y.sa' } }))})`, 'عقد ساري آخر');
  throws(`apiLsAct('${cs}', 'doc', { lease: '${id}', file: 'data:application/pdf;base64,AAAA' })`, 'ما الذي تغيّر');
  run(`apiLsAct('${cs}', 'doc', { lease: '${id}', file: 'data:application/pdf;base64,AAAA', note: 'ملحق ساعات العمل' })`);
  eq(JSON.parse(run(`Db.get('Leases', '${id}').docs`)).length, 2, 'النسخة السابقة باقية');
  // لا بريد ولا دخول قبل الإرسال
  const n0 = sentMail.length;
  run(`Db.withLock(function () { return Lease.daily(); })`); eq(sentMail.length, n0, 'لا تنبيه قبل إرسال بيانات الدخول');
  const cr = run(`apiLsCreds('${cs}', '${L.tenant_id}')`); eq(cr.mailTo, 'tn@cafe.sa');
  const tpw = (sentMail[sentMail.length - 1].to.html.match(/letter-spacing:3px[^>]*>([^<]+)</) || [])[1];
  run(`Auth.changePassword(apiStaffLogin('tn@cafe.sa', '${tpw}').token, 'Cafe2026xx')`);
  const tn = run(`apiStaffLogin('tn@cafe.sa', 'Cafe2026xx')`).token;
  const tb = run(`apiEngBoot('${tn}')`); eq(tb.tn, true);
  eq(tb.leases[0].value, undefined, 'لا قيمة للمستأجر'); eq(tb.leases[0].sched[1].amt, undefined, 'لا مبلغ للدفعة'); eq(tb.leases[0].sched[1].due, D2);
  // الرخصة من المستأجر تنتظر الاعتماد
  run(`apiTnAct('${tn}', 'lic', { lease: '${id}', room: '${sh[0]}', def: '${lb}', number: 'B-77', expiry: '${T1}', file: 'data:image/jpeg;base64,AAAA' })`);
  const lic = run(`Db.find('LsLicenses', x => x.number === 'B-77')`); eq(lic.status, 'pending');
  run(`apiLsAct('${cs}', 'licReview', { lease: '${id}', lic: '${lic.lic_id}', ok: true })`); eq(run(`Db.get('LsLicenses', '${lic.lic_id}').status`), 'ok');
  // المراسلات: المحل إلزامي لذي المحلين، وإقرار الاطلاع
  throws(`apiTnAct('${tn}', 'reply', { lease: '${id}', text: 'استفسار' })`, 'حدّد المحل');
  run(`apiTnAct('${tn}', 'reply', { lease: '${id}', room: '${sh[1]}', text: 'استفسار عن المستودع' })`);
  const nm = sentMail.length;
  run(`apiLsAct('${cs}', 'msg', { lease: '${id}', chan: 'tn', text: 'جدّد الرخصة', due: '${D2}' })`); eq(sentMail.length, nm + 1, 'بريد للمستأجر');
  const m = run(`Db.find('LsMsgs', x => x.text === 'جدّد الرخصة')`);
  run(`apiTnAct('${tn}', 'ack', { lease: '${id}', msg: '${m.msg_id}' })`); eq(!!run(`Db.get('LsMsgs', '${m.msg_id}').seen_at`), true);
  // مدير الفندق: يطّلع ويرسل ولا يعدّل
  const gm = run(`apiStaffLogin('gm.warif', 'Gm2026xxx')`).token;
  run(`apiLsAct('${gm}', 'msg', { lease: '${id}', chan: 'in', text: 'المحل يغلق مبكراً' })`);
  throws(`apiLsAct('${gm}', 'pay', { lease: '${id}', n: 2, date: '${run(`rdate_(new Date(), 'yyyy-MM-dd')`)}' })`, 'لأخصائي العقود');
  run(`apiLsAct('${cs}', 'pay', { lease: '${id}', n: 2, date: '${run(`rdate_(new Date(), 'yyyy-MM-dd')`)}', ref: 'حوالة 7' })`);
  eq(run(`apiEngBoot('${tn}')`).leases[0].sched[1].paid !== '', true, 'المستأجر يرى «مسددة»');
  // التنبيه اليومي بعد الإرسال: الرخصة العامة تنتهي بعد 3 أيام
  const n1 = sentMail.length; run(`Lease.sendJobs(Db.withLock(function () { return Lease.daily(); }))`); eq(sentMail.length > n1, true, 'تنبيه الرخصة');
  eq(run(`Db.all('Users').filter(u => u.role === 'tn').length`) >= 1, true);
  eq(run(`apiAdmBoot('${adminTok}')`).users.some(u => u.role === 'tn'), false, 'المستأجر لا يظهر في مستخدمي الإدارة');
});

t('عقود المحلات (2): دليل المؤجر والإقرار، الالتزامات، تصريح العمل بدورته، المحضر، المخالفة، والجولة تنشئ مسودة مخالفة', () => {
  const cs = run(`apiStaffLogin('cs.one', 'Cs2026xxxx')`).token, tn = run(`apiStaffLogin('tn@cafe.sa', 'Cafe2026xx')`).token;
  const L = run(`Db.all('Leases')[0]`), sh = JSON.parse(L.units).map(u => u.r);
  const D5 = run(`rdate_(new Date(Date.now() + 5 * 864e5), 'yyyy-MM-dd')`), D9 = run(`rdate_(new Date(Date.now() + 9 * 864e5), 'yyyy-MM-dd')`), T = run(`rdate_(new Date(), 'yyyy-MM-dd')`);
  // الدليل والإقرار
  run(`apiLsAct('${cs}', 'guide', { file: 'data:application/pdf;base64,AAAA' })`);
  throws(`apiLsAct('${cs}', 'guide', { file: 'data:application/pdf;base64,AAAA' })`, 'ما الذي تغيّر');
  eq(run(`apiEngBoot('${tn}')`).guide.v, 1); run(`apiTnAct('${tn}', 'guideAck', {})`); eq(!!run(`apiEngBoot('${tn}')`).ack[1], true, 'أقرّ بالإصدار 1');
  // الالتزامات: الدوري ينتقل موعده
  run(`apiLsAct('${cs}', 'obls', { lease: '${L.lease_id}', list: [{ p: 'tn', c: '7', t: 'تجديد بوليصة التأمين', k: 'due', due: '${D5}', every: 12 }, { p: 'us', t: 'تشغيل التكييف المركزي', k: 'cont' }] })`);
  const ob = JSON.parse(run(`Db.get('Leases', '${L.lease_id}').obl`)); eq(ob.length, 2);
  run(`apiLsAct('${cs}', 'oblDone', { lease: '${L.lease_id}', i: '${ob[0].i}' })`);
  eq(JSON.parse(run(`Db.get('Leases', '${L.lease_id}').obl`))[0].due > '${D5}', true, 'الموعد التالي بعد سنة');
  // تصريح العمل: المحل إلزامي لذي المحلين، ثم المراجعة والاستلام والتقدم والتسليم والمعاينة
  const base = { lease: L.lease_id, title: 'تجديد الواجهة', start: T, end: D9, exName: 'مؤسسة الإتقان', acts: [{ n: 'فك اللافتة', d: D5 }, { n: 'تركيب الواجهة' }] };
  throws(`apiTnAct('${tn}', 'permit', ${JSON.stringify(base)})`, 'حدّد المحل');
  const pid = run(`apiTnAct('${tn}', 'permit', ${JSON.stringify(Object.assign({ room: sh[0], files: ['data:application/pdf;base64,AAAA'] }, base))})`).id;
  const eng = run(`apiStaffLogin('eng.ahmed', 'Eng12345a')`).token;
  throws(`apiLsAct('${eng}', 'permitReview', { id: '${pid}', res: 'ok', crit: ['بلا أثر'] })`, 'معيار القبول لكل نشاط');
  run(`apiLsAct('${eng}', 'permitReview', { id: '${pid}', res: 'ok', crit: ['بلا أثر على الجدار', 'مادة مقاومة للحريق'], terms: ['عزل المنطقة'] })`);
  run(`apiTnAct('${tn}', 'permitAccept', { lease: '${L.lease_id}', id: '${pid}' })`);
  throws(`apiTnAct('${tn}', 'permitHand', { lease: '${L.lease_id}', id: '${pid}' })`, 'كل الأنشطة');
  [0, 1].forEach(i => run(`apiTnAct('${tn}', 'permitProg', { lease: '${L.lease_id}', id: '${pid}', i: ${i}, ph: 'data:image/jpeg;base64,AAAA' })`));
  run(`apiTnAct('${tn}', 'permitHand', { lease: '${L.lease_id}', id: '${pid}' })`);
  run(`apiLsAct('${eng}', 'permitInspect', { id: '${pid}', ok: false, note: 'تنظيف بقايا الغراء' })`); eq(run(`Db.get('LsPermits', '${pid}').status`), 'work');
  run(`apiTnAct('${tn}', 'permitHand', { lease: '${L.lease_id}', id: '${pid}' })`);
  run(`apiLsAct('${eng}', 'permitInspect', { id: '${pid}', ok: true })`); eq(run(`Db.get('LsPermits', '${pid}').status`), 'closed');
  // المحضر والإقرار
  const rid = run(`apiLsAct('${cs}', 'report', { lease: '${L.lease_id}', kind: 'now', items: [{ n: 'الأرضيات', s: 'ok' }, { n: 'الإضاءة', s: 'bad', note: 'لمبتان لا تعملان' }] })`).id;
  run(`apiTnAct('${tn}', 'reportAck', { lease: '${L.lease_id}', id: '${rid}' })`); eq(!!run(`Db.get('LsReports', '${rid}').ack_at`), true);
  // الجولة التنظيمية من المناوب: البند المخالف مسودة لا تصل المستأجر حتى يرسلها الأخصائي
  const it = run(`apiLsAct('${cs}', 'def', { kind: 'rnd', cat: 'or', ar: 'الالتزام بأوقات العمل', clause: '4.2' })`).id;
  const dpw = run(`apiAdmAddUser('${adminTok}', { name: 'المناوب', role: 'duty', username: 'duty.one', hotel_ids: ['${L.hotel_id}'] })`).password;
  run(`Auth.changePassword(apiStaffLogin('duty.one', '${dpw}').token, 'Duty2026xx')`); const du = run(`apiStaffLogin('duty.one', 'Duty2026xx')`).token;
  throws(`apiLsAct('${du}', 'round', { cat: 'tc', hotel: '${L.hotel_id}', res: {} })`, 'ليست من فئتك');
  eq(run(`apiLsAct('${du}', 'round', { cat: 'or', hotel: '${L.hotel_id}', res: { '${sh[0]}': { '${it}': { s: 'bad', n: 'أُغلق 10 مساءً' } } } })`).bad, 1);
  const dv = run(`Db.find('LsViols', v => v.status === 'draft')`); eq(String(dv.clause), '4.2');
  eq(run(`apiEngBoot('${tn}')`).viols.length, 0, 'المسودة لا تصل المستأجر');
  throws(`apiLsAct('${cs}', 'violSend', { id: '${dv.viol_id}' })`, 'الأثر');
  run(`apiLsAct('${cs}', 'violSend', { id: '${dv.viol_id}', impact: 'إزعاج النزلاء', fix: 'الإغلاق 11 مساءً' })`);
  const tv = run(`apiEngBoot('${tn}')`).viols; eq(tv.length, 1); eq(tv[0].status, 'open'); eq(tv[0].level, '');
  // الإجراء العادي: المستأجر يغلقه بتأكيده وصورة، والمُصدِر يعيد فتحه خلال 7 أيام
  throws(`apiTnAct('${tn}', 'caFix', { lease: '${L.lease_id}', id: '${dv.viol_id}' })`, 'صورة');
  run(`apiTnAct('${tn}', 'caFix', { lease: '${L.lease_id}', id: '${dv.viol_id}', ph: 'data:image/jpeg;base64,AAAA', note: 'عُدّل الدوام' })`);
  eq(run(`Db.get('LsViols', '${dv.viol_id}').status`), 'closed');
  throws(`apiLsAct('${du}', 'caReopen', { id: '${dv.viol_id}', note: 'x' })`, 'مُصدِر الإجراء');
  run(`apiLsAct('${cs}', 'caReopen', { id: '${dv.viol_id}', note: 'ما زال يغلق متأخراً' })`); eq(run(`Db.get('LsViols', '${dv.viol_id}').status`), 'open');
  // المهندس يصدر إجراءً جوهرياً مباشرة: تأكيد المستأجر ← بانتظار تحققه؛ ويصعّده بنفسه
  throws(`apiLsAct('${du}', 'viol', { lease: '${L.lease_id}', note: 'x', impact: 'y', fix: 'z' })`, 'لأخصائي العقود ومدير الفندق ومهندس الصيانة');
  const cv = run(`apiLsAct('${eng}', 'viol', { lease: '${L.lease_id}', room: '${sh[0]}', type: 'تمديد كهربائي', note: 'تمديد مكشوف خلف الكاونتر', impact: 'خطر حريق', fix: 'تمديد داخل مواسير معتمدة', major: true })`).id;
  eq(run(`apiEngBoot('${tn}')`).viols.length, 2);
  run(`apiLsAct('${eng}', 'caEsc', { id: '${cv}', level: 'warn', note: 'خطر قائم' })`); eq(run(`Db.get('LsViols', '${cv}').level`), 'warn');
  throws(`apiLsAct('${eng}', 'caEsc', { id: '${cv}', level: 'warn' })`, 'أعلى');
  eq(run(`Db.get('Leases', '${L.lease_id}').log`).indexOf('caEsc') !== -1, true, 'التصعيد في سجل العقد');
  run(`apiTnAct('${tn}', 'violAck', { lease: '${L.lease_id}', id: '${cv}' })`);
  run(`apiTnAct('${tn}', 'caFix', { lease: '${L.lease_id}', id: '${cv}', ph: 'data:image/jpeg;base64,AAAA' })`); eq(run(`Db.get('LsViols', '${cv}').status`), 'verify');
  throws(`apiLsAct('${eng}', 'caVerify', { id: '${cv}', ok: false })`, 'لم يُصحَّح');
  run(`apiLsAct('${eng}', 'caVerify', { id: '${cv}', ok: false, note: 'مواسير غير معتمدة' })`); eq(run(`Db.get('LsViols', '${cv}').status`), 'open');
  run(`apiTnAct('${tn}', 'caFix', { lease: '${L.lease_id}', id: '${cv}', ph: 'data:image/jpeg;base64,AAAA' })`);
  run(`apiLsAct('${eng}', 'caVerify', { id: '${cv}', ok: true })`); eq(run(`Db.get('LsViols', '${cv}').status`), 'closed');
  // المرفق القابل للتأجير: علامة على أي مرفق، ولا تُلغى وهو في عقد ساري
  throws(`apiAdmFacilityLease('${adminTok}', '${sh[0]}', false)`, 'عقد ساري');
});

t('السرعة: rdate_ بتوقيت الرياض، وتدفئة الذاكرة المؤقتة ومشغّلها', () => {
  eq(run("rdate_('2026-12-11T21:30:00Z', 'yyyy-MM-dd')"), '2026-12-12'); eq(run("rdate_('2026-12-31T22:59:00Z', 'yyyy-MM')"), '2027-01');
  eq(run("rdate_(new Date('2026-03-05T06:07:00Z'), 'dd/MM HH:mm')"), '05/03 09:07'); eq(run("rdate_('2026-03-05T06:07:00Z', 'yyyy-MM-dd HH:mm')"), '2026-03-05 09:07');
  eq(run('Db.reset(); Db.warm() >= 0'), true, 'التدفئة');
  eq(run("ensureTriggers_(); ScriptApp.getProjectTriggers().some(function (x) { return x.getHandlerFunction() === 'warmAwan'; })"), true, 'مشغّل التدفئة');
});

t('الموثوقية: نسخة احتياطية يومية تبقى آخر 14، وسجل الأخطاء يميّز خطأ النظام ويُنبّه عند تكرره', () => {
  const b1 = run(`Launch.backup()`); eq(b1.ok, true); eq(b1.kept, 1);
  eq(run(`Launch.backup()`).at, b1.at);                         // مرة في اليوم
  for (let i = 0; i < 16; i++) run(`apiAdmBackupNow('${adminTok}')`);
  const b2 = run(`Launch.backup(true)`); eq(b2.kept, 14);
  const fid = props.BK_FOLDER; eq(folders[fid].children.filter(f => f.kind === 'file' && !f.trashed).length, 14);
  throws(`apiAdmBackupNow('${engTok}')`, '');
  eq(run(`apiAdmLaunchInventory('${adminTok}')`).bk.ok, true);
  // سجل الأخطاء
  delete props.ERR_LOG; delete props.ERR_ALERT; const m0 = sentMail.length;
  throws(`apiAdmBackupNow('${engTok}')`, '');                   // رفض متوقع = رسالة للمستخدم
  let L = JSON.parse(props.ERR_LOG); eq(L.length, 1); eq(L[0].kind, 'usr'); eq(L[0].fn, 'apiAdmBackupNow'); eq(L[0].role, 'engineer');
  run(`this.apiZzBoom = function (t) { return null.x; }`);       // خطأ نظام (دالة اختبار ملفوفة يدوياً)
  run(`(function (g) { var f = g.apiZzBoom; g.apiZzBoom = function () { try { return f.apply(this, arguments); } catch (e) { errLog_('apiZzBoom', e, arguments); throw e; } }; })(this)`);
  for (let i = 0; i < 3; i++) throws(`apiZzBoom('${adminTok}')`, '');
  L = JSON.parse(props.ERR_LOG); eq(L.filter(x => x.kind === 'sys').length, 3);
  eq(sentMail.length, m0 + 1);                                  // تنبيه واحد عند الثالثة
  throws(`apiZzBoom('${adminTok}')`, ''); eq(sentMail.length, m0 + 1);   // لا يتكرر في اليوم نفسه
  const inv = run(`apiAdmLaunchInventory('${adminTok}')`); eq(inv.errs[0].fn, 'apiZzBoom'); if (!inv.errs.some(x => x.kind === 'usr' && x.who)) throw new Error('who');
  // حد الخاصية 9 كيلوبايت
  const big = []; for (let i = 0; i < 200; i++) big.push({ msg: 'رسالة طويلة '.repeat(10) });
  if (run(`propFit_(${JSON.stringify(big)})`).length > 8500) throw new Error('fit');
});

t('تهيئة الإطلاق: الجرد، ولا مسح بلا كلمة «إطلاق»، والمسح يفرغ التشغيلي فقط ويصفّر الترقيم (آخر فحص)', () => {
  const cap = run(`apiAdmLaunchInventory('${adminTok}')`).cap; eq(cap.drive.pct, 21.3); eq(cap.cells.limit, 10000000); if (!(cap.cells.used > 0)) throw new Error('cells');
  throws(`apiAdmLaunchInventory('${engTok}')`, '');
  const inv = run(`apiAdmLaunchInventory('${adminTok}')`);
  const wo = inv.tables.find(x => x.table === 'WorkOrders'); eq(wo.kind, 'clear'); if (!wo.rows) throw new Error('wo rows');
  eq(inv.tables.find(x => x.table === 'Hotels').kind, 'keep');
  const hotels0 = inv.tables.find(x => x.table === 'Hotels').rows, ctr0 = inv.tables.find(x => x.table === 'Contracts').rows;
  throws(`apiAdmLaunchReset('${adminTok}', 'نعم')`, 'إطلاق');
  const r = run(`apiAdmLaunchReset('${adminTok}', 'إطلاق')`);
  if (!r.backup.includes('نسخة قبل الإطلاق')) throw new Error('backup');
  eq(r.inv.clearCount, 0); eq(r.inv.tables.find(x => x.table === 'Hotels').rows, hotels0); eq(r.inv.tables.find(x => x.table === 'Contracts').rows, ctr0);
  const id = run(`apiReqSubmit('WARIF2', { type: 'ac', loc: Db.all('Rooms').find(r => r.hotel_id === '${HID}').room_id, symptom: 'لا يبرد', name: 'نورة' })`).id;
  if (!/-00001$/.test(id)) throw new Error('seq not reset: ' + id);
});

console.log(`\n${pass} نجح · ${fail} فشل`);
process.exit(fail ? 1 : 0);
