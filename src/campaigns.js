const { supabase, must } = require('./db');
const config = require('./config');
const { sendText, sendTemplate } = require('./whatsapp');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function createCampaign({ monthKey, mode, body, templateName, templateLang }) {
  const contacts = must(
    await supabase
      .from('wa_contacts')
      .select('id, wa_id')
      .eq('month_key', monthKey)
      .eq('opted_out', false)
      .order('first_contact_at')
  );
  if (contacts.length === 0) throw new Error(`لا يوجد عملاء في قائمة الشهر ${monthKey}`);

  const rows = must(
    await supabase
      .from('wa_campaigns')
      .insert({
        month_key: monthKey,
        mode,
        body: body || null,
        template_name: templateName || null,
        template_lang: templateLang || null,
      })
      .select()
  );
  const campaign = rows[0];

  must(
    await supabase
      .from('wa_campaign_recipients')
      .insert(
        contacts.map((c) => ({ campaign_id: campaign.id, contact_id: c.id, wa_id: c.wa_id }))
      )
      .select('id')
  );
  return { id: campaign.id, total: contacts.length };
}

// معالجة دفعة واحدة من الحملة (مصممة لتنتهي خلال مهلة دوال Vercel القصيرة).
// لوحة التحكم تستدعيها بشكل متكرر حتى تكتمل الحملة.
async function processBatch(campaignId, batchSize = config.campaignBatchSize) {
  const campaign = must(
    await supabase.from('wa_campaigns').select('*').eq('id', campaignId).single()
  );
  if (campaign.status === 'done' || campaign.status === 'stopped') {
    return campaignProgress(campaignId);
  }
  if (campaign.status === 'pending') {
    must(
      await supabase.from('wa_campaigns').update({ status: 'running' }).eq('id', campaignId).select()
    );
  }

  const batch = must(
    await supabase
      .from('wa_campaign_recipients')
      .select('id, wa_id')
      .eq('campaign_id', campaignId)
      .eq('status', 'pending')
      .order('id')
      .limit(batchSize)
  );

  const gapMs = Math.ceil(60000 / config.sendRatePerMin);
  for (const r of batch) {
    try {
      let wamid;
      if (campaign.mode === 'template') {
        wamid = await sendTemplate(r.wa_id, campaign.template_name, campaign.template_lang);
      } else {
        wamid = await sendText(r.wa_id, campaign.body);
      }
      must(
        await supabase
          .from('wa_campaign_recipients')
          .update({ status: 'sent', wamid, sent_at: new Date().toISOString() })
          .eq('id', r.id)
          .select('id')
      );
    } catch (err) {
      must(
        await supabase
          .from('wa_campaign_recipients')
          .update({ status: 'failed', error: err.message, sent_at: new Date().toISOString() })
          .eq('id', r.id)
          .select('id')
      );
      console.error(`[campaign ${campaignId}] فشل الإرسال إلى ${r.wa_id}: ${err.message}`);
    }
    await sleep(gapMs);
  }

  const { count, error } = await supabase
    .from('wa_campaign_recipients')
    .select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaignId)
    .eq('status', 'pending');
  if (error) throw new Error(`Supabase: ${error.message}`);

  if (count === 0) {
    must(
      await supabase
        .from('wa_campaigns')
        .update({ status: 'done', finished_at: new Date().toISOString() })
        .eq('id', campaignId)
        .neq('status', 'stopped')
        .select()
    );
    console.log(`[campaign ${campaignId}] اكتمل الإرسال`);
  }
  return campaignProgress(campaignId);
}

function mergeProgress(campaign, progressRows) {
  const byStatus = { pending: 0, sent: 0, delivered: 0, read: 0, failed: 0 };
  let total = 0;
  for (const row of progressRows) {
    if (row.campaign_id !== campaign.id) continue;
    byStatus[row.status] = row.n;
    total += row.n;
  }
  return { ...campaign, total, ...byStatus };
}

async function campaignProgress(campaignId) {
  const { data: campaign, error } = await supabase
    .from('wa_campaigns')
    .select('*')
    .eq('id', campaignId)
    .maybeSingle();
  if (error) throw new Error(`Supabase: ${error.message}`);
  if (!campaign) return null;
  const rows = must(
    await supabase.from('wa_campaign_progress_v').select('*').eq('campaign_id', campaignId)
  );
  return mergeProgress(campaign, rows);
}

async function listCampaigns(limit = 50) {
  const campaigns = must(
    await supabase.from('wa_campaigns').select('*').order('id', { ascending: false }).limit(limit)
  );
  if (campaigns.length === 0) return [];
  const rows = must(
    await supabase
      .from('wa_campaign_progress_v')
      .select('*')
      .in('campaign_id', campaigns.map((c) => c.id))
  );
  return campaigns.map((c) => mergeProgress(c, rows));
}

// تحديث حالة التسليم/القراءة القادمة من الويب هوك حسب معرف الرسالة
async function updateDeliveryStatus(wamid, status) {
  // لا نرجع للخلف إذا وصلت الإشعارات بترتيب معكوس
  if (status === 'delivered') {
    await supabase
      .from('wa_campaign_recipients')
      .update({ status: 'delivered' })
      .eq('wamid', wamid)
      .eq('status', 'sent');
  } else if (status === 'read') {
    await supabase
      .from('wa_campaign_recipients')
      .update({ status: 'read' })
      .eq('wamid', wamid)
      .in('status', ['sent', 'delivered']);
  } else if (status === 'failed') {
    await supabase.from('wa_campaign_recipients').update({ status: 'failed' }).eq('wamid', wamid);
  }
}

module.exports = { createCampaign, processBatch, campaignProgress, listCampaigns, updateDeliveryStatus };
