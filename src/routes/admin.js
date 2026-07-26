const express = require('express');
const { supabase, must, getAllSettings, setSetting } = require('../db');
const {
  createCampaign,
  processBatch,
  campaignProgress,
  listCampaigns,
} = require('../campaigns');
const { sendText } = require('../whatsapp');

const router = express.Router();

// يلف الدوال غير المتزامنة ويعيد أخطاءها كاستجابة JSON
const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error('[admin]', err.message);
    if (!res.headersSent) res.status(500).json({ error: err.message });
  });

async function countWhere(table, filters = {}) {
  let q = supabase.from(table).select('id', { count: 'exact', head: true });
  for (const [k, v] of Object.entries(filters)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`Supabase: ${error.message}`);
  return count || 0;
}

// ===== نظرة عامة =====
router.get('/stats', wrap(async (req, res) => {
  const [total, optedOut, autoReplies, months] = await Promise.all([
    countWhere('wa_contacts'),
    countWhere('wa_contacts', { opted_out: true }),
    countWhere('wa_auto_replies'),
    supabase.from('wa_monthly_counts_v').select('*').order('month_key', { ascending: false }),
  ]);
  res.json({ total, optedOut, autoReplies, months: must(months).map((m) => ({ month_key: m.month_key, n: m.n })) });
}));

// ===== القوائم الشهرية =====
router.get('/months', wrap(async (req, res) => {
  const months = must(
    await supabase.from('wa_monthly_counts_v').select('*').order('month_key', { ascending: false })
  );
  res.json(months.map((m) => ({ month_key: m.month_key, count: m.n })));
}));

router.get('/contacts', wrap(async (req, res) => {
  const { month } = req.query;
  let q = supabase.from('wa_contacts').select('*');
  if (month) q = q.eq('month_key', month).order('first_contact_at');
  else q = q.order('first_contact_at', { ascending: false }).limit(500);
  res.json(must(await q));
}));

// تصدير قائمة شهر كملف CSV
router.get('/contacts.csv', wrap(async (req, res) => {
  const { month } = req.query;
  if (!month) return res.status(400).json({ error: 'حدد الشهر بالصيغة YYYY-MM' });
  const rows = must(
    await supabase.from('wa_contacts').select('*').eq('month_key', month).order('first_contact_at')
  );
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
}));

// ===== الحملات الجماعية =====
router.post('/campaigns', wrap(async (req, res) => {
  const { month, mode, body, template_name, template_lang } = req.body || {};
  if (!month) return res.status(400).json({ error: 'حدد قائمة الشهر' });
  if (mode === 'text' && !body) return res.status(400).json({ error: 'اكتب نص الرسالة' });
  if (mode === 'template' && !template_name)
    return res.status(400).json({ error: 'حدد اسم القالب المعتمد' });

  try {
    const { id, total } = await createCampaign({
      monthKey: month,
      mode: mode === 'template' ? 'template' : 'text',
      body,
      templateName: template_name,
      templateLang: template_lang || 'ar',
    });
    res.json({ id, total });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}));

// معالجة دفعة من الحملة - لوحة التحكم تستدعيها بشكل متكرر حتى الاكتمال
router.post('/campaigns/:id/process', wrap(async (req, res) => {
  const progress = await processBatch(Number(req.params.id));
  if (!progress) return res.status(404).json({ error: 'الحملة غير موجودة' });
  res.json(progress);
}));

router.get('/campaigns', wrap(async (req, res) => {
  res.json(await listCampaigns());
}));

router.get('/campaigns/:id', wrap(async (req, res) => {
  const progress = await campaignProgress(Number(req.params.id));
  if (!progress) return res.status(404).json({ error: 'الحملة غير موجودة' });
  res.json(progress);
}));

// إيقاف حملة قيد التشغيل
router.post('/campaigns/:id/stop', wrap(async (req, res) => {
  await supabase
    .from('wa_campaigns')
    .update({ status: 'stopped' })
    .eq('id', Number(req.params.id))
    .in('status', ['pending', 'running']);
  res.json({ ok: true });
}));

// استئناف حملة متوقفة (يرسل للمتبقين فقط)
router.post('/campaigns/:id/resume', wrap(async (req, res) => {
  await supabase
    .from('wa_campaigns')
    .update({ status: 'running' })
    .eq('id', Number(req.params.id))
    .eq('status', 'stopped');
  res.json({ ok: true });
}));

// ===== الإعدادات =====
router.get('/settings', wrap(async (req, res) => res.json(await getAllSettings())));

router.put('/settings', wrap(async (req, res) => {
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
    if (req.body[key] !== undefined) await setSetting(key, req.body[key]);
  }
  res.json(await getAllSettings());
}));

// رسالة تجريبية للتأكد من صحة الربط مع Meta
router.post('/test-message', wrap(async (req, res) => {
  const { to, body } = req.body || {};
  if (!to) return res.status(400).json({ error: 'حدد الرقم بالصيغة الدولية مثل 9665xxxxxxxx' });
  try {
    const wamid = await sendText(to, body || 'رسالة تجريبية من نظام هلا كير ✅');
    res.json({ ok: true, wamid });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}));

module.exports = router;
