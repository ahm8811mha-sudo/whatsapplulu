const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('./config');

// قراءة ثابتة المسار حتى يضمّن مجمّع Vercel ملف اللوحة داخل حزمة الدالة
const dashboardHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

const webhookRouter = require('./routes/webhook');
const adminRouter = require('./routes/admin');

const app = express();

// نحتفظ بالنص الخام للتحقق من توقيع Meta
app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);

// الويب هوك عام (تصل إليه Meta) - محمي بالتوقيع وكلمة التحقق
app.use('/webhook', webhookRouter);

// حماية لوحة التحكم بمستخدم وكلمة مرور (Basic Auth)
function adminAuth(req, res, next) {
  if (!config.admin.password) {
    return res
      .status(503)
      .send('لأمان النظام: اضبط ADMIN_PASSWORD في متغيرات البيئة قبل استخدام لوحة التحكم');
  }
  const header = req.headers.authorization || '';
  const [type, encoded] = header.split(' ');
  if (type === 'Basic' && encoded) {
    const [user, pass] = Buffer.from(encoded, 'base64').toString('utf8').split(':');
    if (user === config.admin.user && pass === config.admin.password) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Hala Care Admin"');
  return res.status(401).send('يتطلب تسجيل الدخول');
}

app.use('/api', adminAuth, adminRouter);
app.get('/', adminAuth, (req, res) => res.type('html').send(dashboardHtml));
app.use('/', adminAuth, express.static(path.join(__dirname, '..', 'public')));

module.exports = app;
