require('dotenv').config();

const config = {
  port: parseInt(process.env.PORT || '3000', 10),

  whatsapp: {
    token: process.env.WHATSAPP_TOKEN || '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    verifyToken: process.env.WEBHOOK_VERIFY_TOKEN || '',
    appSecret: process.env.WHATSAPP_APP_SECRET || '',
  },

  admin: {
    user: process.env.ADMIN_USER || 'admin',
    password: process.env.ADMIN_PASSWORD || '',
  },

  supabase: {
    url: process.env.SUPABASE_URL || '',
    // مفتاح الخدمة السري (sb_secret_... أو service_role) - يبقى في الخادم فقط
    key: process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  },

  sendRatePerMin: Math.max(1, parseInt(process.env.SEND_RATE_PER_MIN || '30', 10)),
  // عدد الرسائل التي تُرسل في كل دفعة معالجة (مناسب لمهلة دوال Vercel)
  campaignBatchSize: Math.max(1, parseInt(process.env.CAMPAIGN_BATCH_SIZE || '10', 10)),
};

module.exports = config;
