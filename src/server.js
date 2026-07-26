// تشغيل محلي أو على خادم دائم (Docker/VPS/Railway).
// على Vercel تُستخدم api/index.js بدلاً من هذا الملف.
const app = require('./app');
const config = require('./config');

app.listen(config.port, () => {
  console.log(`✅ نظام هلا كير يعمل على المنفذ ${config.port}`);
  console.log(`   لوحة التحكم: http://localhost:${config.port}`);
  console.log(`   رابط الويب هوك: https://<نطاقك>/webhook`);
});
