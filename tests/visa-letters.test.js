import test from 'node:test';
import assert from 'node:assert/strict';

test('visa letter normalisation and dates', async () => {
  const { normalizeVisaLetter, formatShortDate, formatLongDate, visaLetterErrors, normalizeVisaLetterSettings } = await import('../src/app/visa-letters.js');
  const letter = normalizeVisaLetter({ gender: 'M', firstName: ' Laban Kipkorir ', lastName: 'Chepkwoni', passportNumber: 'ak123', issuedOn: '2026-11-30' });
  assert.equal(letter.firstName, 'Laban Kipkorir');
  assert.equal(letter.passportNumber, 'AK123');
  assert.equal(letter.withHotel, true);
  assert.deepEqual(visaLetterErrors(normalizeVisaLetter({ firstName: 'A' })), ['lastName']);
  assert.equal(formatShortDate('2027-01-17'), '17/01/2027');
  assert.equal(formatLongDate('2027-01-17'), 'January 17, 2027');
  assert.equal(normalizeVisaLetterSettings({}, { meetingDate: '2027-01-17' }).meetingDate, '2027-01-17');
  assert.equal(normalizeVisaLetterSettings({ meetingDate: '2027-01-24' }, { meetingDate: '2027-01-17' }).meetingDate, '2027-01-24');
});

test('letter html: pronoun, escaped name, optional lines', async () => {
  const { buildVisaLettersHtml, normalizeVisaLetterSettings } = await import('../src/app/visa-letters.js');
  const settings = normalizeVisaLetterSettings({ meetingDate: '2027-01-17' });
  const assets = { meetingLogo: 'm.png', flaLogo: 'f.png', signature: 's.png' };
  const html = buildVisaLettersHtml([
    { gender: 'F', firstName: 'Yenenesh Shimket', lastName: 'Ademas<b>', nationality: 'Ethiopian' },
    { gender: 'M', firstName: 'Laban', lastName: 'Chepkwoni', withHotel: false },
  ], settings, assets);
  assert.match(html, /Mrs YENENESH SHIMKET ADEMAS&LT;B&GT;|Mrs YENENESH SHIMKET ADEMAS&lt;B&gt;/);
  assert.match(html, /She is invited/);
  assert.match(html, /He is invited/);
  assert.match(html, /CMCM Luxembourg Indoor Meeting 2027/);
  assert.match(html, /January 17, 2027/);
  assert.equal((html.match(/class="letter"/g) || []).length, 2);
  assert.equal((html.match(/will be accommodated/g) || []).length, 1);
  assert.match(html, /Nationality: <strong>Ethiopian/);
});
