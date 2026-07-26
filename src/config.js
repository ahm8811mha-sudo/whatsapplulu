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

  dbPath: process.env.DB_PATH || './data/whatsapplulu.db',

  sendRatePerMin: Math.max(1, parseInt(process.env.SEND_RATE_PER_MIN || '30', 10)),
};

module.exports = config;
