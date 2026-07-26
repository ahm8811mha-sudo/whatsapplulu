const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const { handleIncomingMessage } = require('../autoReply');
const { updateDeliveryStatus } = require('../campaigns');

const router = express.Router();

// تحقق Meta عند ربط الويب هوك لأول مرة
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === config.whatsapp.verifyToken) {
    console.log('[webhook] تم التحقق من الويب هوك بنجاح');
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// التحقق من توقيع الطلب (يتطلب ضبط WHATSAPP_APP_SECRET)
function verifySignature(req) {
  const secret = config.whatsapp.appSecret;
  if (!secret) return true; // غير مفعل
  const signature = req.headers['x-hub-signature-256'];
  if (!signature || !req.rawBody) return false;
  const expected =
    'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch {
    return false;
  }
}

// استقبال الرسائل وإشعارات حالة التسليم
router.post('/', (req, res) => {
  if (!verifySignature(req)) {
    console.warn('[webhook] توقيع غير صحيح - تم تجاهل الطلب');
    return res.sendStatus(403);
  }
  // نرد 200 فوراً كما توصي Meta ثم نعالج في الخلفية
  res.sendStatus(200);

  const entries = req.body?.entry || [];
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      const value = change.value || {};

      const profileName = value.contacts?.[0]?.profile?.name;
      for (const message of value.messages || []) {
        handleIncomingMessage(message, profileName).catch((err) =>
          console.error('[webhook] خطأ في معالجة الرسالة:', err)
        );
      }

      for (const status of value.statuses || []) {
        if (status.id && status.status) updateDeliveryStatus(status.id, status.status);
      }
    }
  }
});

module.exports = router;
