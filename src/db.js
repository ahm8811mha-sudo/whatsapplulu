const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('./config');

const dbDir = path.dirname(path.resolve(config.dbPath));
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id TEXT NOT NULL UNIQUE,          -- رقم الواتساب بالصيغة الدولية بدون +
  name TEXT,                            -- اسم الملف الشخصي كما يظهر في واتساب
  first_contact_at TEXT NOT NULL,       -- تاريخ أول تواصل (ISO)
  month_key TEXT NOT NULL,              -- شهر أول تواصل بتوقيت الشركة، مثل 2026-07
  last_message_at TEXT,
  opted_out INTEGER NOT NULL DEFAULT 0  -- 1 = طلب إيقاف الرسائل
);
CREATE INDEX IF NOT EXISTS idx_contacts_month ON contacts(month_key);

CREATE TABLE IF NOT EXISTS auto_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  reply_type TEXT NOT NULL,             -- welcome | afterhours
  sent_at TEXT NOT NULL,
  wamid TEXT
);
CREATE INDEX IF NOT EXISTS idx_auto_replies_contact ON auto_replies(contact_id, sent_at);

CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month_key TEXT NOT NULL,              -- قائمة الشهر المستهدفة
  mode TEXT NOT NULL,                   -- text | template
  body TEXT,                            -- نص الرسالة (لوضع text)
  template_name TEXT,                   -- اسم القالب المعتمد (لوضع template)
  template_lang TEXT,                   -- لغة القالب مثل ar
  status TEXT NOT NULL DEFAULT 'pending', -- pending | running | done | stopped
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  status TEXT NOT NULL DEFAULT 'pending', -- pending | sent | delivered | read | failed
  wamid TEXT,                             -- معرف الرسالة من واتساب لتتبع حالة التسليم
  error TEXT,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_recipients_campaign ON campaign_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_recipients_wamid ON campaign_recipients(wamid);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

const DEFAULT_SETTINGS = {
  // نص الترحيب داخل أوقات الدوام
  welcome_message: 'مرحباً بكم في شركة هلا كير، كيف يمكنني مساعدتك؟',
  // نص الرد خارج أوقات الدوام
  afterhours_message:
    'شكراً لك على تواصلك مع Hala Health. وسيتم التواصل معكم قريباً. مواعيد الدوام من 9 صباحاً حتى 8 مساءً من السبت إلى الخميس.',
  timezone: 'Asia/Riyadh',
  // أيام العمل (اختصارات إنجليزية مفصولة بفواصل) - الجمعة إجازة
  work_days: 'Sat,Sun,Mon,Tue,Wed,Thu',
  work_start_hour: '9',
  work_end_hour: '20',
  // لا يتكرر رد "خارج الدوام" لنفس العميل قبل مرور هذه الساعات
  afterhours_throttle_hours: '12',
};

const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
  insertSetting.run(key, value);
}

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : DEFAULT_SETTINGS[key];
}

function getAllSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const row of rows) out[row.key] = row.value;
  return out;
}

function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value));
}

module.exports = { db, getSetting, getAllSettings, setSetting, DEFAULT_SETTINGS };
