const { createClient } = require('@supabase/supabase-js');
const config = require('./config');

if (!config.supabase.url || !config.supabase.key) {
  console.warn('⚠️  SUPABASE_URL / SUPABASE_KEY غير مضبوطة - عمليات التخزين ستفشل حتى ضبطها');
}

const supabase = createClient(
  config.supabase.url || 'https://placeholder.supabase.co',
  config.supabase.key || 'placeholder',
  { auth: { persistSession: false, autoRefreshToken: false } }
);

// يرمي خطأ واضحاً بدل تمرير error بصمت
function must({ data, error }) {
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data;
}

const DEFAULT_SETTINGS = {
  welcome_message: 'مرحباً بك في شركة هلا كير 🌿 كيف يمكنني مساعدتك؟',
  afterhours_message:
    'شكراً لك على تواصلك مع Hala Health. سيتم التواصل معكم قريباً.\n\nمواعيد الدوام: من ٩ صباحاً حتى ٨ مساءً، من السبت إلى الخميس.',
  timezone: 'Asia/Riyadh',
  work_days: 'Sat,Sun,Mon,Tue,Wed,Thu',
  work_start_hour: '9',
  work_end_hour: '20',
  afterhours_throttle_hours: '12',
};

async function getAllSettings() {
  const rows = must(await supabase.from('wa_settings').select('key, value'));
  const out = { ...DEFAULT_SETTINGS };
  for (const row of rows) out[row.key] = row.value;
  return out;
}

async function setSetting(key, value) {
  must(await supabase.from('wa_settings').upsert({ key, value: String(value) }));
}

module.exports = { supabase, must, getAllSettings, setSetting, DEFAULT_SETTINGS };
