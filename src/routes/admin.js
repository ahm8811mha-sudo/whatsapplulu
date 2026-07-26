const express = require('express');
const { db, getAllSettings, setSetting } = require('../db');
const { createCampaign, runCampaign, campaignProgress } = require('../campaigns');
const { sendText } = require('../whatsapp');

const router = express.Router();

// ===== نظرة عامة =====
router.get('/stats', (req, res) => {
  const total = db.prepare('SELECT COUNT(*) AS n FROM contacts').get().n;
  const optedOut = db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE opted_out = 1').get().n;
  const months = db
    .prepare(
      'SELECT month_key, COUNT(*) AS n FROM contacts GROUP BY month_key ORDER BY month_key DESC'
    )
    .all();
  const autoReplies = db.prepare('SELECT COUNT(*) AS n FROM auto_replies').get().n;
  res.json({ total, optedOut, months, autoReplies });
});

// ===== القوائم الشهرية =====
router.get('/months', (req, res) => {
  const months = db
    .prepare(
      'SELECT month_key, COUNT(*) AS count FROM contacts GROUP BY month_key ORDER BY month_key DESC'
    )
    .all();
  res.json(months);
});

router.get('/contacts', (req, res) => {
  const { month } = req.query;
  let rows;
  if (month) {
    rows = db
      .prepare('SELECT * FROM contacts WHERE month_key = ? ORDER BY first_contact_at')
      .all(month);
  } else {
    rows = db.prepare('SELECT * FROM contacts ORDER BY first_contact_at DESC LIMIT 500').all();
  }
  res.json(rows);
});

// تصدير قائمة شهر كملف CSV
router.get('/contacts.csv', (req, res) => {
  const { month } = req.query;
  if (!month) return res.status(400).json({ error: 'حدد الشهر بالصيغة YYYY-MM' });
  const rows = db
    .prepare('SELECT * FROM contacts WHERE month_key = ? ORDER BY first_contact_at')
    .all(month);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['رقم الواتساب,الاسم,تاريخ أول تواصل,موقف الرسائل'];
  for (const r of rows) {
    lines.push(
      [esc(r.wa_id), esc(r.name), esc(r.first_contact_at), esc(r.opted_out ? 'موقوفة' : 'مفعلة')].join(',')
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="customers-${month}.csv"`);
  // BOM حتى تفتح الأحرف العربية بشكل صحيح في Excel
  res.send('﻿' + lines.join('\r\n'));
});

// ===== الحملات الجماعية =====
router.post('/campaigns', (req, res) => {
  const { month, mode, body, template_name, template_lang } = req.body || {};
  if (!month) return res.status(400).json({ error: 'حدد قائمة الشهر' });
  if (mode === 'text' && !body) return res.status(400).json({ error: 'اكتب نص الرسالة' });
  if (mode === 'template' && !template_name)
    return res.status(400).json({ error: 'حدد اسم القالب المعتمد' });

  try {
    const { id, total } = createCampaign({
      monthKey: month,
      mode: mode === 'template' ? 'template' : 'text',
      body,
      templateName: template_name,
      templateLang: template_lang || 'ar',
    });
    // الإرسال يعمل في الخلفية ولوحة التحكم تتابع التقدم
    runCampaign(id).catch((err) => console.error(`[campaign ${id}]`, err));
    res.json({ id, total });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/campaigns', (req, res) => {
  const rows = db.prepare('SELECT id FROM campaigns ORDER BY id DESC LIMIT 50').all();
  res.json(rows.map((r) => campaignProgress(r.id)));
});

router.get('/campaigns/:id', (req, res) => {
  const progress = campaignProgress(Number(req.params.id));
  if (!progress) return res.status(404).json({ error: 'الحملة غير موجودة' });
  res.json(progress);
});

// إيقاف حملة قيد التشغيل
router.post('/campaigns/:id/stop', (req, res) => {
  db.prepare("UPDATE campaigns SET status = 'stopped' WHERE id = ? AND status = 'running'").run(
    Number(req.params.id)
  );
  res.json({ ok: true });
});

// استئناف حملة متوقفة (يرسل للمتبقين فقط)
router.post('/campaigns/:id/resume', (req, res) => {
  const id = Number(req.params.id);
  db.prepare("UPDATE campaigns SET status = 'pending' WHERE id = ? AND status = 'stopped'").run(id);
  runCampaign(id).catch((err) => console.error(`[campaign ${id}]`, err));
  res.json({ ok: true });
});

// ===== الإعدادات =====
router.get('/settings', (req, res) => res.json(getAllSettings()));

router.put('/settings', (req, res) => {
  const allowed = [
    'welcome_message',
    'afterhours_message',
    'timezone',
    'work_days',
    'work_start_hour',
    'work_end_hour',
    'afterhours_throttle_hours',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) setSetting(key, req.body[key]);
  }
  res.json(getAllSettings());
});

// رسالة تجريبية للتأكد من صحة الربط مع Meta
router.post('/test-message', async (req, res) => {
  const { to, body } = req.body || {};
  if (!to) return res.status(400).json({ error: 'حدد الرقم بالصيغة الدولية مثل 9665xxxxxxxx' });
  try {
    const wamid = await sendText(to, body || 'رسالة تجريبية من نظام هلا كير ✅');
    res.json({ ok: true, wamid });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
