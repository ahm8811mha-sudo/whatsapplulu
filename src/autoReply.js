const { supabase, must, getAllSettings } = require('./db');
const { isBusinessHours, monthKeyFor } = require('./businessHours');
const { sendText } = require('./whatsapp');

const OPT_OUT_WORDS = ['ايقاف', 'إيقاف', 'الغاء', 'إلغاء الاشتراك', 'stop', 'unsubscribe'];

// معالجة رسالة واردة واحدة من الويب هوك:
// 1) تسجيل الرقم الجديد في قائمة الشهر الحالي  2) الرد التلقائي المناسب
async function handleIncomingMessage(message, profileName) {
  const waId = message.from;
  if (!waId) return { isNew: false, replied: null };

  const now = new Date();
  const nowIso = now.toISOString();
  const settings = await getAllSettings();
  const monthKey = monthKeyFor(now, settings.timezone);

  // upsert مع تجاهل المكرر: إن أُدرج صف فالرقم جديد، وإلا فهو عميل حالي
  const inserted = must(
    await supabase
      .from('wa_contacts')
      .upsert(
        {
          wa_id: waId,
          name: profileName || null,
          first_contact_at: nowIso,
          month_key: monthKey,
          last_message_at: nowIso,
        },
        { onConflict: 'wa_id', ignoreDuplicates: true }
      )
      .select()
  );

  let contact;
  let isNew = false;
  if (inserted.length > 0) {
    contact = inserted[0];
    isNew = true;
    console.log(`[contact] رقم جديد ${waId} أُضيف إلى قائمة شهر ${monthKey}`);
  } else {
    contact = must(await supabase.from('wa_contacts').select('*').eq('wa_id', waId).single());
    const patch = { last_message_at: nowIso };
    if (profileName) patch.name = profileName;
    must(await supabase.from('wa_contacts').update(patch).eq('id', contact.id).select());
  }

  // طلب إيقاف الرسائل التسويقية
  const text = (message.text?.body || '').trim().toLowerCase();
  if (text && OPT_OUT_WORDS.some((w) => text === w || text.includes(w))) {
    must(await supabase.from('wa_contacts').update({ opted_out: true }).eq('id', contact.id).select());
    console.log(`[contact] ${waId} طلب إيقاف الرسائل (opted out)`);
  }

  const inHours = isBusinessHours(now, settings);

  let replyType = null;
  if (isNew) {
    // عميل جديد: ترحيب داخل الدوام، أو رسالة خارج الدوام
    replyType = inHours ? 'welcome' : 'afterhours';
  } else if (!inHours) {
    // عميل حالي خارج الدوام: رد واحد فقط كل فترة حتى لا نزعجه بالتكرار
    const throttleMs = parseFloat(settings.afterhours_throttle_hours) * 3600 * 1000;
    const last = must(
      await supabase
        .from('wa_auto_replies')
        .select('sent_at')
        .eq('contact_id', contact.id)
        .eq('reply_type', 'afterhours')
        .order('sent_at', { ascending: false })
        .limit(1)
    );
    if (last.length === 0 || now - new Date(last[0].sent_at) >= throttleMs) replyType = 'afterhours';
  }
  // عميل حالي داخل الدوام: لا رد تلقائي - فريق خدمة العملاء يتولى المحادثة

  if (!replyType) return { isNew, replied: null };

  const body = replyType === 'welcome' ? settings.welcome_message : settings.afterhours_message;
  try {
    const wamid = await sendText(waId, body);
    must(
      await supabase
        .from('wa_auto_replies')
        .insert({ contact_id: contact.id, reply_type: replyType, sent_at: nowIso, wamid })
        .select()
    );
    console.log(`[auto-reply] ${replyType} → ${waId}`);
  } catch (err) {
    console.error(`[auto-reply] فشل الإرسال إلى ${waId}: ${err.message}`);
  }
  return { isNew, replied: replyType };
}

module.exports = { handleIncomingMessage };
