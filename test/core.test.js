import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseRetryAfter,
  parseRetryAfterSeconds,
  parseRetryAfterDate,
  RetryAfterKind,
} from '../src/index.js';

// A fixed clock so that HTTP-date and delta-seconds conversions are
// deterministic. 2024-01-01T00:00:00Z.
const FIXED_NOW = () => new Date('2024-01-01T00:00:00Z');

// ---------------------------------------------------------------------------
// parseRetryAfter
// ---------------------------------------------------------------------------

test('parses a plain delta-seconds value', () => {
  const result = parseRetryAfter('120');
  assert.deepEqual(result, {
    kind: RetryAfterKind.DELAY_SECONDS,
    seconds: 120,
    raw: '120',
  });
});

test('parses zero delta-seconds', () => {
  const result = parseRetryAfter('0');
  assert.equal(result.kind, RetryAfterKind.DELAY_SECONDS);
  assert.equal(result.seconds, 0);
});

test('trims surrounding whitespace before parsing', () => {
  const result = parseRetryAfter('  30\t');
  assert.equal(result.kind, RetryAfterKind.DELAY_SECONDS);
  assert.equal(result.seconds, 30);
  assert.equal(result.raw, '30');
});

test('parses an IMF-fixdate HTTP-date', () => {
  const result = parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT');
  assert.equal(result.kind, RetryAfterKind.HTTP_DATE);
  assert.equal(result.date.toISOString(), '2015-10-21T07:28:00.000Z');
});

test('parses an RFC 850 HTTP-date', () => {
  const result = parseRetryAfter('Sunday, 06-Nov-94 08:49:37 GMT');
  assert.equal(result.kind, RetryAfterKind.HTTP_DATE);
  assert.equal(result.date.toISOString(), '1994-11-06T08:49:37.000Z');
});

test('parses an asctime HTTP-date', () => {
  const result = parseRetryAfter('Sun Nov  6 08:49:37 1994');
  assert.equal(result.kind, RetryAfterKind.HTTP_DATE);
  assert.equal(result.date.toISOString(), '1994-11-06T08:49:37.000Z');
});

test('rejects a fractional delta-seconds value', () => {
  assert.equal(parseRetryAfter('1.5'), null);
});

test('rejects a negative delta-seconds value', () => {
  assert.equal(parseRetryAfter('-5'), null);
});

test('rejects a signed delta-seconds value', () => {
  assert.equal(parseRetryAfter('+5'), null);
});

test('rejects a delta-seconds value that overflows safe integer range', () => {
  assert.equal(parseRetryAfter('999999999999999999999999'), null);
});

test('rejects a free-form date string', () => {
  assert.equal(parseRetryAfter('tomorrow'), null);
});

test('rejects an empty or whitespace-only value', () => {
  assert.equal(parseRetryAfter(''), null);
  assert.equal(parseRetryAfter('   '), null);
});

test('rejects null and undefined', () => {
  assert.equal(parseRetryAfter(null), null);
  assert.equal(parseRetryAfter(undefined), null);
});

test('rejects a non-string input', () => {
  assert.equal(parseRetryAfter(120), null);
});

// ---------------------------------------------------------------------------
// parseRetryAfterSeconds
// ---------------------------------------------------------------------------

test('returns delta-seconds unchanged', () => {
  assert.equal(parseRetryAfterSeconds('45', FIXED_NOW), 45);
});

test('converts a future HTTP-date to a positive delay', () => {
  // 2024-01-01T00:00:10Z is 10 seconds after FIXED_NOW.
  assert.equal(
    parseRetryAfterSeconds('Mon, 01 Jan 2024 00:00:10 GMT', FIXED_NOW),
    10,
  );
});

test('rounds a partially elapsed second up', () => {
  // 1500 ms in the future -> ceil(1.5) === 2.
  assert.equal(
    parseRetryAfterSeconds('Mon, 01 Jan 2024 00:00:01 GMT', () =>
      new Date('2024-01-01T00:00:00.500Z'),
    ),
    1,
  );
  assert.equal(
    parseRetryAfterSeconds('Mon, 01 Jan 2024 00:00:02 GMT', () =>
      new Date('2024-01-01T00:00:00.500Z'),
    ),
    2,
  );
});

test('clamps a past HTTP-date to zero', () => {
  assert.equal(
    parseRetryAfterSeconds('Mon, 01 Jan 2024 00:00:00 GMT', FIXED_NOW),
    0,
  );
  assert.equal(
    parseRetryAfterSeconds('Mon, 01 Jan 2020 00:00:00 GMT', FIXED_NOW),
    0,
  );
});

test('returns null from parseRetryAfterSeconds for malformed input', () => {
  assert.equal(parseRetryAfterSeconds('soon', FIXED_NOW), null);
});

// ---------------------------------------------------------------------------
// parseRetryAfterDate
// ---------------------------------------------------------------------------

test('returns an HTTP-date unchanged', () => {
  const date = parseRetryAfterDate('Wed, 21 Oct 2015 07:28:00 GMT', FIXED_NOW);
  assert.equal(date.toISOString(), '2015-10-21T07:28:00.000Z');
});

test('resolves delta-seconds against the supplied clock', () => {
  const date = parseRetryAfterDate('90', FIXED_NOW);
  assert.equal(date.toISOString(), '2024-01-01T00:01:30.000Z');
});

test('returns null from parseRetryAfterDate for malformed input', () => {
  assert.equal(parseRetryAfterDate('later', FIXED_NOW), null);
});
