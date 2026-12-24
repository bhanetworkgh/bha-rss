import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config, missingSettings } from '../src/config.js';
import { enrichYoutube } from '../src/enrich.js';
import { collectLinkedin } from '../src/collectors.js';
import { nextRun, youtubeQuiet, pass } from '../src/scheduler.js';
import { db } from '../src/db.js';

const yt = { kind: 'youtube', every_hours: 24 };
const at = (s) => Date.parse(s);

test('with Apify off, no call is made, no warning is raised, and the video keeps its description', async (t) => {
  const calls = t.mock.method(globalThis, 'fetch', async () => { throw new Error('no call expected'); });
  assert.equal(config.apifyOn, false);
  const items = [{ guid: 'yt:video:abcdefghijk', content: 'the description' }];
  assert.deepEqual(await enrichYoutube(items, new Set()), []);
  assert.equal(items[0].content, 'the description');
  assert.match(items[0].meta.transcript_note, /switched off/);
  assert.deepEqual(await collectLinkedin({ url: 'https://www.linkedin.com/in/x', cursor: { a: 1 } }), { items: [], cursor: { a: 1 } });
  assert.equal(calls.mock.callCount(), 0);
  assert.ok(!missingSettings().includes('APIFY_TOKEN'));
});

test('the YouTube window is 05:00 up to, not including, 08:00 UTC', () => {
  const q = (h) => youtubeQuiet(new Date(`2026-12-24T${h}Z`));
  assert.deepEqual(['04:59:59', '05:00:00', '07:59:59', '08:00:00'].map(q), [false, true, true, false]);
});

test('a channel whose next read falls in the window is moved to the hour after it, others are not', () => {
  const now = at('2026-12-24T06:30:00Z');
  assert.equal(nextRun(yt, now, () => 0), '2026-12-25T08:00:00.000Z');
  assert.equal(nextRun(yt, now, () => 0.5), '2026-12-25T08:30:00.000Z');
  assert.equal(nextRun({ kind: 'rss', every_hours: 24 }, now, () => 0), '2026-12-25T06:30:00.000Z');
  assert.equal(nextRun({ ...yt, every_hours: 12 }, at('2026-12-24T18:31:00Z'), () => 0), '2026-12-25T08:00:00.000Z');
  assert.equal(nextRun(yt, at('2026-12-24T21:00:00Z'), () => 0), '2026-12-25T21:00:00.000Z');
});

test('a pass inside the window leaves YouTube out, however it became due', async (t) => {
  const asked = [];
  t.mock.method(db, 'update', async () => []);
  t.mock.method(db, 'select', async (_table, q) => { asked.push(q); return []; });
  t.mock.timers.enable({ apis: ['Date'], now: at('2026-12-25T06:00:00Z') });
  await pass();
  t.mock.timers.setTime(at('2026-12-25T08:00:00Z'));
  await pass();
  assert.equal(asked[0].kind, 'neq.youtube');
  assert.equal(asked[1].kind, undefined);
});
