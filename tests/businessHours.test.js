const { test } = require('node:test');
const assert = require('node:assert');
const { isBusinessHours, monthKeyFor } = require('../src/businessHours');

const settings = {
  timezone: 'Asia/Riyadh',
  work_days: 'Sat,Sun,Mon,Tue,Wed,Thu',
  work_start_hour: '9',
  work_end_hour: '20',
};

// الرياض = UTC+3 دائماً

test('داخل الدوام: الأحد 10 صباحاً بتوقيت الرياض', () => {
  // 2026-07-26 هو يوم أحد؛ 10:00 الرياض = 07:00 UTC
  const date = new Date('2026-07-26T07:00:00Z');
  assert.equal(isBusinessHours(date, settings), true);
});

test('خارج الدوام: الأحد 9 مساءً بتوقيت الرياض', () => {
  // 21:00 الرياض = 18:00 UTC
  const date = new Date('2026-07-26T18:00:00Z');
  assert.equal(isBusinessHours(date, settings), false);
});

test('خارج الدوام: قبل 9 صباحاً', () => {
  // 08:59 الرياض = 05:59 UTC
  const date = new Date('2026-07-26T05:59:00Z');
  assert.equal(isBusinessHours(date, settings), false);
});

test('حد الدوام: 9:00 صباحاً بالضبط داخل الدوام و8:00 مساءً بالضبط خارجه', () => {
  assert.equal(isBusinessHours(new Date('2026-07-26T06:00:00Z'), settings), true); // 09:00
  assert.equal(isBusinessHours(new Date('2026-07-26T17:00:00Z'), settings), false); // 20:00
});

test('الجمعة إجازة حتى في وقت الدوام', () => {
  // 2026-07-24 جمعة؛ 12:00 الرياض = 09:00 UTC
  const date = new Date('2026-07-24T09:00:00Z');
  assert.equal(isBusinessHours(date, settings), false);
});

test('السبت يوم عمل', () => {
  // 2026-07-25 سبت؛ 12:00 الرياض = 09:00 UTC
  const date = new Date('2026-07-25T09:00:00Z');
  assert.equal(isBusinessHours(date, settings), true);
});

test('مفتاح الشهر يُحسب بتوقيت الرياض لا UTC', () => {
  // 23:30 UTC في 31 يوليو = 02:30 في 1 أغسطس بتوقيت الرياض
  const date = new Date('2026-07-31T23:30:00Z');
  assert.equal(monthKeyFor(date, 'Asia/Riyadh'), '2026-08');
  // منتصف الشهر عادي
  assert.equal(monthKeyFor(new Date('2026-07-15T12:00:00Z'), 'Asia/Riyadh'), '2026-07');
});
