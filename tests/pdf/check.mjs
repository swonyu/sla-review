import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../../dist/server/app.js';

// Ignore layout whitespace and bidi controls. Never reorder glyphs or words.
const compact = (text) => text.normalize('NFKC').replace(/[\s\p{Bidi_Control}]/gu, '');
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' });
const julyRates = ['90%', '88.9%', '90.0%'];
const riyadhWindow = '2026-06-30T21:00:00.000Z AND closedAt < 2026-07-31T21:00:00.000Z';
const cases = {
  '2026-04': {
    ar: [
      'أبريل 2026',
      'عدد التذاكر المشمولة صفر',
      'بلغ عدد تذاكر الشهر 8 وكلها ملغاة',
      'فتعذر حساب النسبة وتحديد ما إذا تحقق المستهدف',
      'تستثني اتفاقية الخدمة كل تذكرة ملغاة',
    ],
    en: [
      'April 2026',
      'No eligible tickets',
      'All 8 tickets were cancelled',
      'no rate or target decision',
    ],
    month: { ar: 'أبريل', en: 'Apr' },
    dates: [
      [1, '00:00'],
      [4, '18:00'],
      [8, '12:00'],
      [12, '06:00'],
      [16, '00:00'],
      [19, '18:00'],
      [23, '12:00'],
      [27, '06:00'],
    ],
    ids: Array.from({ length: 8 }, (_, i) => `T-2604-00${i + 1}`),
    rates: [],
  },
  '2026-05': {
    ar: ['مايو 2026', 'لم يتحقق المستهدف', '30 من 36', 'النقص 3'],
    en: ['May 2026', '90% target missed', '30 of 36 eligible', '3 short'],
    month: { ar: 'مايو', en: 'May' },
    dates: [
      [23, '12:00'],
      [18, '06:00'],
      [13, '00:00'],
    ],
    ids: ['T-2605-031', 'T-2605-024', 'T-2605-017'],
    rates: ['75.0%', '83.3%', '90%'],
  },
  '2026-06': {
    ar: ['يونيو 2026', 'تحقق المستهدف', '85 من 92'],
    en: ['June 2026', '90% target met', '85 of 92 eligible', '61 min', '4 Jun 07:00'],
    month: { ar: 'يونيو', en: 'Jun' },
    dates: [
      [2, '12:00'],
      [18, '09:00'],
      [4, '07:00'],
    ],
    ids: ['T-2606-006', 'T-2606-059', 'T-2606-012'],
    rates: ['85.0%', '92.4%', '90%'],
  },
  after: {
    ar: ['تذكرة واحدة مفقودة'],
    en: ['One ticket missing'],
    fields: ['8/9 (88.9%)', `closedAt > ${riyadhWindow}`],
    ids: ['T-2607-001'],
    rates: [...julyRates, '88.9%'],
  },
  utc: {
    ar: ['تعذر حساب النسبة'],
    en: ['No valid rate'],
    fields: ['closedAt >= 2026-07-01T00:00:00.000Z AND closedAt < 2026-08-01T00:00:00.000Z'],
    ids: ['T-2607-001', 'T-2607-001', 'T-2608-001'],
    rates: julyRates,
  },
  riyadh: {
    ar: ['تطابقت جميع التذاكر'],
    en: ['All 11 tickets match'],
    fields: ['9/10 (90.0%)', `closedAt >= ${riyadhWindow}`],
    ids: ['T-2607-001'],
    rates: [...julyRates, '90.0%'],
  },
};

function checkText({ file, lang, key }, reader, raw) {
  const message = reader + ' ' + file;
  const text = compact(raw);
  const sample = cases[key];
  const fields = [...sample[lang]];
  const plain = raw.replace(/\p{Bidi_Control}/gu, '');
  assert.deepEqual(raw.match(/\bT-\d{4}-\d{3}\b/g), sample.ids, message);
  assert.deepEqual((raw.match(/\d+(?:\.\d+)?%/g) ?? []).sort(), sample.rates.toSorted(), message);
  assert.equal(raw.match(/%/g)?.length ?? 0, sample.rates.length, message);
  if (sample.dates) {
    fields.push(`sla-review-${key}.json`);
    if (lang === 'ar') {
      fields.push('حل التذاكر ضمن المهلة', 'وقت إقفال التذكرة (الرياض)', 'ملف أدلة الشهر الكامل');
    }
    // The two readers group the table columns differently. Keep each column in row order.
    const dates = plain.match(/\b\d{1,2}\s*\p{L}+\s*\d{2}:\d{2}\b/gu) ?? [];
    const expected = sample.dates.map(([day, time]) => `${day}${sample.month[lang]}${time}`);
    assert.deepEqual(dates.map(compact), expected, message);
    if (key === '2026-04') {
      assert(!text.includes('%') && !text.includes(compact('توجد تذاكر مشمولة')), message);
    }
    if (key === '2026-06') assert(!text.includes(compact('لم يتحقق المستهدف')), message);
  } else {
    // The two local times may share a line or wrap in either direction.
    const times = plain.match(/\b\d{1,2}\s*\p{L}+\s*·\s*\d{2}:\d{2}\s*\p{L}+/gu) ?? [];
    const expected =
      lang === 'ar'
        ? ['30 يونيو · 21:00 UTC', '1 يوليو · 00:00 الرياض']
        : ['30 Jun · 21:00 UTC', '1 Jul · 00:00 Riyadh'];
    assert.deepEqual(times.map(compact).sort(), expected.map(compact).sort(), message);
    fields.push(lang === 'ar' ? 'يوليو 2026' : 'July 2026', ...sample.fields);
    if (lang === 'ar') {
      fields.push(
        'لم يتحقق',
        'أوقف نشر ملف التصدير الناقص',
        'يتعذر تحديد سبب النقص من الملفين وحدهما',
      );
    }
    assert.equal(text.match(/closedAt/g)?.length, 2, message);
  }
  for (const field of fields) {
    assert(text.includes(compact(field)), `${message} missing ${field}\n${raw}`);
  }
}

async function print(browser, dir, mode, docs) {
  const app = await createApp({ staticDir: resolve('dist', mode) });
  try {
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const base = 'http://127.0.0.1:' + app.server.address().port;
    for (const lang of ['ar', 'en']) {
      const page = await browser.newPage({
        locale: lang === 'ar' ? 'ar-SA' : 'en-GB',
        viewport: { width: 320, height: 800 },
      });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('requestfailed', (request) => errors.push(request.url()));
      await page.route('**/*', (route) => {
        const request = route.request();
        const local = request.url().startsWith(base + '/');
        return local && (mode !== 'demo' || request.method() === 'GET')
          ? route.continue()
          : route.abort();
      });
      await page.goto(base);
      if (mode === 'demo') await page.locator('#theme').click();
      for (const key of Object.keys(cases)) {
        if (key.startsWith('2026')) {
          await page.locator('#period').selectOption(key);
          await page.locator(`.brief-title time[datetime="${key}"]`).waitFor({ state: 'attached' });
        } else {
          if (key === 'after') {
            await page.goto(base + '/verify.html#incident');
            await page.locator('#inspect-july').waitFor();
            await page.evaluate(() => document.fonts.ready);
            await page.context().setOffline(true);
          }
          await page.locator(`input[value="${key}"]`).check();
        }
        for (const format of ['A4', 'Letter']) {
          const file = join(dir, `${mode}-${lang}-${key}-${format}.pdf`);
          await page.pdf({ path: file, format, tagged: true });
          const info = run('pdfinfo', file);
          assert.match(info, /Pages:\s+1\b/, file);
          assert.match(info, /Tagged:\s+yes/, file);
          const fonts = run('pdffonts', file);
          if (lang === 'ar') assert.match(fonts, /Alexandria/, file);
          assert.match(fonts, /SpaceGrotesk/, file);
          checkText({ file, lang, key }, 'Poppler', run('pdftotext', '-layout', file, '-'));
          docs.push({ file, lang, key });
        }
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await app.close();
  }
}

const dir = await mkdtemp(join(tmpdir(), 'sla-pdf-'));
const browser = await chromium.launch();
try {
  const docs = [];
  for (const mode of ['client', 'demo']) await print(browser, dir, mode, docs);
  console.log(`Poppler checked ${docs.length} tagged Arabic and English PDFs`);
  if (process.platform === 'darwin') {
    const texts = JSON.parse(run('swift', 'tests/pdf/read.swift', ...docs.map(({ file }) => file)));
    docs.forEach((doc, i) => checkText(doc, 'PDFKit', texts[i]));
    console.log(`PDFKit checked the same ${docs.length} PDFs`);
  }
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
