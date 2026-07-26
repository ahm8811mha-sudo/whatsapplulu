// تحديد ما إذا كان الوقت الحالي داخل أوقات الدوام الرسمي بتوقيت الشركة.

function getZonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(date);

  const out = {};
  for (const p of parts) out[p.type] = p.value;
  // hour يعود "24" عند منتصف الليل مع hour12:false في بعض إصدارات ICU
  const hour = parseInt(out.hour, 10) % 24;
  return { weekday: out.weekday, hour, year: out.year, month: out.month, day: out.day };
}

function isBusinessHours(date, settings) {
  const { weekday, hour } = getZonedParts(date, settings.timezone);
  const workDays = settings.work_days.split(',').map((d) => d.trim());
  const start = parseInt(settings.work_start_hour, 10);
  const end = parseInt(settings.work_end_hour, 10);
  return workDays.includes(weekday) && hour >= start && hour < end;
}

// مفتاح الشهر (YYYY-MM) بتوقيت الشركة - يحدد في أي قائمة شهرية يُسجل العميل الجديد
function monthKeyFor(date, timeZone) {
  const { year, month } = getZonedParts(date, timeZone);
  return `${year}-${month}`;
}

module.exports = { isBusinessHours, monthKeyFor, getZonedParts };
