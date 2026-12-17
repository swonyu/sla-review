import assert from 'node:assert/strict';
import test from 'node:test';
import { arabicTickets } from '../../src/client/locale.js';

test('Arabic ticket counts keep the noun and adjective together across hundred boundaries', () => {
  assert.equal(arabicTickets(0), 'عدد التذاكر 0');
  assert.equal(arabicTickets(1, 'مشمولة'), 'تذكرة مشمولة واحدة');
  assert.equal(arabicTickets(2, 'مغلقة'), 'تذكرتان مغلقتان');
  assert.equal(arabicTickets(2, 'مشمولة', 'oblique'), 'تذكرتين مشمولتين');
  assert.equal(arabicTickets(2, 'ملغاة', 'oblique'), 'تذكرتين ملغاتين');
  for (const n of [3, 8, 9, 10, 103, 110, 203, 910]) {
    assert.equal(arabicTickets(n, 'مشمولة'), `${n} تذاكر مشمولة`);
  }
  for (const n of [11, 99, 100, 101, 102, 111, 128, 200, 999, 1000]) {
    assert.equal(arabicTickets(n, 'مغلقة'), `${n} تذكرة مغلقة`);
  }
});
