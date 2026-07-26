const { db, getAllSettings } = require('./db');
const { isBusinessHours, monthKeyFor } = require('./businessHours');
const { sendText } = require('./whatsapp');

const OPT_OUT_WORDS = ['ايقاف', 'إيقاف', 'الغاء', 'إلغاء الاشتراك', 'stop', 'unsubscribe'];

const getContact = db.prepare('SELECT * FROM contacts WHERE wa_id = ?');
const insertContact = db.prepare(`
  INSERT INTO contacts (wa_id, name, first_contact_at, month_key, last_message_at)
  VALUES (?, ?, ?, ?, ?)
`);
const touchContact = db.prepare(
  'UPDATE contacts SET last_message_at = ?, name = COALESCE(?, name) WHERE id = ?'
);
const setOptOut = db.prepare('UPDATE contacts SET opted_out = 1 WHERE id = ?');
const lastAutoReply = db.prepare(`
  SELECT sent_at FROM auto_replies
  WHERE contact_id = ? AND reply_type = 'afterhours'
  ORDER BY sent_at DESC LIMIT 1
`);
const logAutoReply = db.prepare(
  'INSERT INTO auto_replies (contact_id, reply_type, sent_at, wamid) VALUES (?, ?, ?, ?)'
);

// معالجة رسالة واردة واحدة من الويب هوك:
// 1) تسجيل الرقم الجديد في قائمة الشهر الحالي  2) الرد التلقائي المناسب
async function handleIncomingMessage(message, profileName) {
  const waId = message.from;
  const now = new Date();
  const nowIso = now.toISOString();
  const settings = getAllSettings();

  let contact = getContact.get(waId);
  const isNew = !contact;

  if (isNew) {
    const monthKey = monthKeyFor(now, settings.timezone);
    const info = insertContact.run(waId, profileName || null, nowIso, monthKey, nowIso);
    contact = { id: info.lastInsertRowid, wa_id: waId, opted_out: 0 };
    console.log(`[contact] رقم جديد ${waId} أُضيف إلى قائمة شهر ${monthKey}`);
  } else {
    touchContact.run(nowIso, profileName || null, contact.id);
  }

  // طلب إيقاف الرسائل التسويقية
  const text = (message.text?.body || '').trim().toLowerCase();
  if (text && OPT_OUT_WORDS.some((w) => text === w || text.includes(w))) {
    setOptOut.run(contact.id);
    console.log(`[contact] ${waId} طلب إيقاف الرسائل (opted out)`);
  }

  const inHours = isBusinessHours(now, settings);

  let replyType = null;
  if (isNew) {
    // عميل جديد: ترحيب داخل الدوام، أو رسالة خارج الدوام
    replyType = inHours ? 'welcome' : 'afterhours';
  } else if (!inHours) {
    // عميل حالي خارج الدوام: رد مرة واحدة فقط كل فترة (حتى لا نزعجه بالتكرار)
    const throttleMs = parseFloat(settings.afterhours_throttle_hours) * 3600 * 1000;
    const last = lastAutoReply.get(contact.id);
    if (!last || now - new Date(last.sent_at) >= throttleMs) replyType = 'afterhours';
  }
  // عميل حالي داخل الدوام: لا رد تلقائي - فريق خدمة العملاء يتولى المحادثة

  if (!replyType) return { isNew, replied: null };

  const body = replyType === 'welcome' ? settings.welcome_message : settings.afterhours_message;
  try {
    const wamid = await sendText(waId, body);
    logAutoReply.run(contact.id, replyType, nowIso, wamid);
    console.log(`[auto-reply] ${replyType} → ${waId}`);
  } catch (err) {
    console.error(`[auto-reply] فشل الإرسال إلى ${waId}: ${err.message}`);
  }
  return { isNew, replied: replyType };
}

module.exports = { handleIncomingMessage };
