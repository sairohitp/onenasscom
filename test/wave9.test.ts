import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkUpload, servedType, sniffImage } from '../worker/filecheck';

const bytes = (...xs: number[]) => new Uint8Array(xs);
const text = (s: string) => new TextEncoder().encode(s);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 16);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50);

test('pictures are recognised by their bytes', () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(JPEG), 'image/jpeg');
  assert.equal(sniffImage(WEBP), 'image/webp');
  assert.equal(sniffImage(text('GIF89a....')), 'image/gif');
  assert.equal(sniffImage(text('<svg onload=alert(1)>')), null);
});

test('a real picture keeps its true type, whatever the browser claimed', () => {
  assert.deepEqual(checkUpload(PNG, 'image/jpeg', 'photo.jpg'), { type: 'image/png' });
  assert.deepEqual(checkUpload(JPEG, 'application/octet-stream', 'scan'), { type: 'image/jpeg' });
});

test('disguised and dangerous files are refused', () => {
  for (const [b, t, n] of [
    [PNG, 'image/jpeg', 'selfie.jpg.php'],
    [text('<html><script>alert(1)</script>'), 'image/png', 'photo.png'],
    [text('<svg onload=alert(1)>'), 'image/svg+xml', 'logo.svg'],
    [text('<b>x</b>'), 'text/html', 'notes.txt'],
    [text('MZ....'), 'application/x-msdownload', 'setup.exe'],
    [text('not a pdf'), 'application/pdf', 'deck.pdf'],
    [text('alert(1)'), 'text/javascript', 'a.js'],
  ] as [Uint8Array, string, string][]) assert.ok('error' in checkUpload(b, t, n), n);
  assert.ok('error' in checkUpload(new Uint8Array(0), 'application/pdf', 'empty.pdf'));
});

test('ordinary documents pass and text is stored as plain text', () => {
  assert.deepEqual(checkUpload(text('%PDF-1.7 ...'), 'application/pdf', 'deck.pdf'), { type: 'application/pdf' });
  assert.deepEqual(checkUpload(text('a,b\n1,2'), 'text/csv', 'list.csv'), { type: 'text/csv' });
  assert.deepEqual(checkUpload(text('notes'), 'text/markdown', 'notes.md'), { type: 'text/plain' });
  assert.deepEqual(checkUpload(text('PK..'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'book.xlsx'), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
});

test('downloads never carry a type a browser would run', () => {
  assert.equal(servedType('text/html'), 'application/octet-stream');
  assert.equal(servedType('image/svg+xml'), 'application/octet-stream');
  assert.equal(servedType('image/png'), 'image/png');
  assert.equal(servedType('application/pdf'), 'application/pdf');
});

test('event wall-clock times are shown as written, whatever the saved time zone', async () => {
  const { setZone, time, dateTime } = await import('../src/lib/format');
  for (const tz of ['Asia/Kolkata', 'America/New_York', 'Pacific/Auckland']) {
    setZone(tz);
    assert.equal(time('2026-12-30T18:37'), '18:37', tz);
    assert.equal(dateTime('2026-12-31T00:07'), '31 Dec 2026, 00:07', tz);
  }
  setZone('Asia/Kolkata');
  assert.equal(time(Date.UTC(2026, 11, 30, 13, 7)), '18:37');           // a timestamp moves into the zone
  assert.equal(time('2026-12-30T13:07:00Z'), '18:37');
  setZone();
});
