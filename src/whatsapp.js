const config = require('./config');

const BASE_URL = 'https://graph.facebook.com';

async function callApi(payload) {
  const { token, phoneNumberId, apiVersion } = config.whatsapp;
  if (!token || !phoneNumberId) {
    throw new Error('WHATSAPP_TOKEN أو WHATSAPP_PHONE_NUMBER_ID غير مضبوطة في ملف .env');
  }
  const url = `${BASE_URL}/${apiVersion}/${phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.error ? `${data.error.code} - ${data.error.message}` : `HTTP ${res.status}`;
    const err = new Error(`WhatsApp API error: ${detail}`);
    err.apiError = data.error;
    throw err;
  }
  return data;
}

// رسالة نصية عادية - تصل فقط إذا راسلنا العميل خلال آخر 24 ساعة (نافذة خدمة العملاء)
async function sendText(to, body) {
  const data = await callApi({ to, type: 'text', text: { preview_url: false, body } });
  return data.messages?.[0]?.id || null;
}

// رسالة قالب معتمد من Meta - الطريقة الرسمية للإرسال الجماعي خارج نافذة الـ 24 ساعة
async function sendTemplate(to, name, languageCode, components) {
  const template = { name, language: { code: languageCode } };
  if (components && components.length) template.components = components;
  const data = await callApi({ to, type: 'template', template });
  return data.messages?.[0]?.id || null;
}

module.exports = { sendText, sendTemplate };
