const { db } = require('./db');
const config = require('./config');
const { sendText, sendTemplate } = require('./whatsapp');

const insertCampaign = db.prepare(`
  INSERT INTO campaigns (month_key, mode, body, template_name, template_lang, status, created_at)
  VALUES (?, ?, ?, ?, ?, 'pending', ?)
`);
const insertRecipient = db.prepare(
  'INSERT INTO campaign_recipients (campaign_id, contact_id) VALUES (?, ?)'
);
const monthContacts = db.prepare(
  'SELECT id FROM contacts WHERE month_key = ? AND opted_out = 0 ORDER BY first_contact_at'
);
const pendingRecipients = db.prepare(`
  SELECT r.id, r.contact_id, c.wa_id
  FROM campaign_recipients r JOIN contacts c ON c.id = r.contact_id
  WHERE r.campaign_id = ? AND r.status = 'pending'
  ORDER BY r.id
`);
const markRecipient = db.prepare(
  'UPDATE campaign_recipients SET status = ?, wamid = ?, error = ?, sent_at = ? WHERE id = ?'
);
const setCampaignStatus = db.prepare('UPDATE campaigns SET status = ? WHERE id = ?');
const finishCampaign = db.prepare(
  "UPDATE campaigns SET status = 'done', finished_at = ? WHERE id = ?"
);
const getCampaign = db.prepare('SELECT * FROM campaigns WHERE id = ?');

// حالة التشغيل داخل الذاكرة (حملة واحدة تعمل في كل لحظة)
const running = new Set();

function createCampaign({ monthKey, mode, body, templateName, templateLang }) {
  const contacts = monthContacts.all(monthKey);
  if (contacts.length === 0) {
    throw new Error(`لا يوجد عملاء في قائمة الشهر ${monthKey}`);
  }
  const info = insertCampaign.run(
    monthKey,
    mode,
    body || null,
    templateName || null,
    templateLang || null,
    new Date().toISOString()
  );
  const campaignId = info.lastInsertRowid;
  const addAll = db.transaction(() => {
    for (const c of contacts) insertRecipient.run(campaignId, c.id);
  });
  addAll();
  return { id: campaignId, total: contacts.length };
}

// تشغيل الحملة: إرسال متسلسل بمعدل محدود حتى لا نتجاوز حدود منصة واتساب
async function runCampaign(campaignId) {
  if (running.has(campaignId)) return;
  const campaign = getCampaign.get(campaignId);
  if (!campaign || campaign.status === 'done') return;

  running.add(campaignId);
  setCampaignStatus.run('running', campaignId);
  const delayMs = Math.ceil(60000 / config.sendRatePerMin);

  try {
    const recipients = pendingRecipients.all(campaignId);
    console.log(`[campaign ${campaignId}] بدء الإرسال إلى ${recipients.length} عميل`);

    for (const r of recipients) {
      // إذا أُوقفت الحملة من لوحة التحكم نتوقف عن الإرسال
      const current = getCampaign.get(campaignId);
      if (current.status === 'stopped') {
        console.log(`[campaign ${campaignId}] أُوقفت الحملة يدوياً`);
        return;
      }
      try {
        let wamid;
        if (campaign.mode === 'template') {
          wamid = await sendTemplate(r.wa_id, campaign.template_name, campaign.template_lang);
        } else {
          wamid = await sendText(r.wa_id, campaign.body);
        }
        markRecipient.run('sent', wamid, null, new Date().toISOString(), r.id);
      } catch (err) {
        markRecipient.run('failed', null, err.message, new Date().toISOString(), r.id);
        console.error(`[campaign ${campaignId}] فشل الإرسال إلى ${r.wa_id}: ${err.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    finishCampaign.run(new Date().toISOString(), campaignId);
    console.log(`[campaign ${campaignId}] اكتمل الإرسال`);
  } finally {
    running.delete(campaignId);
  }
}

function campaignProgress(campaignId) {
  const campaign = getCampaign.get(campaignId);
  if (!campaign) return null;
  const counts = db
    .prepare(
      `SELECT status, COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? GROUP BY status`
    )
    .all(campaignId);
  const byStatus = { pending: 0, sent: 0, delivered: 0, read: 0, failed: 0 };
  let total = 0;
  for (const row of counts) {
    byStatus[row.status] = row.n;
    total += row.n;
  }
  return { ...campaign, total, ...byStatus };
}

// تحديث حالة التسليم/القراءة القادمة من الويب هوك حسب معرف الرسالة
const updateByWamid = db.prepare('UPDATE campaign_recipients SET status = ? WHERE wamid = ?');
function updateDeliveryStatus(wamid, status) {
  // لا نرجع من "read" إلى "delivered" إذا وصلت الإشعارات بترتيب معكوس
  if (status === 'delivered') {
    db.prepare(
      "UPDATE campaign_recipients SET status = 'delivered' WHERE wamid = ? AND status = 'sent'"
    ).run(wamid);
  } else if (status === 'read' || status === 'failed') {
    updateByWamid.run(status, wamid);
  }
}

module.exports = { createCampaign, runCampaign, campaignProgress, updateDeliveryStatus };
