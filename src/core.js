// Core parsing logic for the HTTP `Retry-After` header.
//
// RFC 9110 section 10.2.3 defines the header as either:
//   Retry-After = HTTP-date / delay-seconds
//   delay-seconds = 1*DIGIT
//
// The two forms are mutually exclusive and the delta-seconds form is a
// non-negative integer. This module deliberately does NOT try to guess a unit
// or accept fractional seconds: a value like "1.5" is not a valid header, and
// silently rounding it would hide a producer bug.

/**
 * Discriminator for the two supported header forms.
 *
 * Exposed as a frozen object instead of a TypeScript enum so that the value
 * survives JSON round-trips and is usable from plain JavaScript without a
 * build step.
 * @readonly
 * @enum {string}
 */
export const RetryAfterKind = Object.freeze({
  DELAY_SECONDS: 'delay-seconds',
  HTTP_DATE: 'http-date',
});

const DELAY_SECONDS_PATTERN = /^[0-9]+$/;

// `Date.parse` is specified to accept the HTTP-date formats (IMF-fixdate,
// RFC 850, asctime) but in practice it is lenient and will also accept
// arbitrary date strings. We therefore validate the shape ourselves before
// handing anything to `Date.parse`, so that garbage like "tomorrow" is
// rejected rather than silently coerced.
const IMF_FIXDATE = /^[A-Za-z]{3}, [0-9]{2} [A-Za-z]{3} [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/;
const RFC850_DATE = /^[A-Za-z]+, [0-9]{2}-[A-Za-z]{3}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/;
const ASCTIME_DATE = /^[A-Za-z]{3} [A-Za-z]{3} {1,2}[0-9]{1,2} [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4}$/;

/**
 * @typedef {Object} RetryAfterDelay
 * @property {'delay-seconds'} kind
 * @property {number} seconds Non-negative integer number of seconds to wait.
 * @property {string} raw The original header value, unmodified.
 */

/**
 * @typedef {Object} RetryAfterDate
 * @property {'http-date'} kind
 * @property {Date} date Absolute instant the client should retry at.
 * @property {string} raw The original header value, unmodified.
 */

/**
 * @typedef {RetryAfterDelay | RetryAfterDate} RetryAfter
 */

function isHttpDateShape(value) {
  if (IMF_FIXDATE.test(value)) return true;
  if (RFC850_DATE.test(value)) return true;
  if (ASCTIME_DATE.test(value)) return true;
  return false;
}

/**
 * Parse a `Retry-After` header value into a discriminated result.
 *
 * Returns `null` for anything that is not a well-formed header. Callers that
 * need the original text back (for logging or for forwarding) can read `raw`
 * off the result, so we never lose the input.
 *
 * @param {string | null | undefined} value Header value, trimmed by the caller.
 * @returns {RetryAfter | null}
 */
export function parseRetryAfter(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;

  // Header values are defined as OWS-trimmed by the HTTP parser, but callers
  // frequently have a raw line, so trim here rather than requiring it.
  const raw = value.trim();
  if (raw.length === 0) return null;

  if (DELAY_SECONDS_PATTERN.test(raw)) {
    const seconds = Number.parseInt(raw, 10);
    // `Number.parseInt` on a long run of digits can exceed MAX_SAFE_INTEGER.
    // A header that large is nonsense; treat it as malformed rather than
    // returning an imprecise number.
    if (!Number.isSafeInteger(seconds)) return null;
    return { kind: RetryAfterKind.DELAY_SECONDS, seconds, raw };
  }

  if (isHttpDateShape(raw)) {
    const millis = Date.parse(raw);
    if (Number.isNaN(millis)) return null;
    return { kind: RetryAfterKind.HTTP_DATE, date: new Date(millis), raw };
  }

  return null;
}

/**
 * Convenience wrapper: return the delay in seconds, or `null` if the header
 * cannot be interpreted as a delay.
 *
 * HTTP-date values are converted to a delay relative to `now`. The clock is a
 * parameter so tests can inject a fixed instant; production callers pass
 * `() => new Date()` (the default).
 *
 * A date in the past yields `0`, not a negative number, because the header
 * means "retry at or after this instant" and a negative wait is meaningless.
 *
 * @param {string | null | undefined} value Header value.
 * @param {() => Date} [now] Clock used to resolve HTTP-date values.
 * @returns {number | null}
 */
export function parseRetryAfterSeconds(value, now = () => new Date()) {
  const parsed = parseRetryAfter(value);
  if (parsed === null) return null;
  if (parsed.kind === RetryAfterKind.DELAY_SECONDS) return parsed.seconds;

  const nowMs = now().getTime();
  const targetMs = parsed.date.getTime();
  const deltaMs = targetMs - nowMs;
  if (deltaMs <= 0) return 0;
  // Round up so that a caller sleeping `seconds` never wakes fractionally
  // before the server said it could retry.
  return Math.ceil(deltaMs / 1000);
}

/**
 * Convenience wrapper: return the absolute `Date` the client should retry at,
 * or `null` if the header cannot be interpreted as a date.
 *
 * Delta-seconds values are resolved against `now`. The clock is a parameter
 * for the same reason as above.
 *
 * @param {string | null | undefined} value Header value.
 * @param {() => Date} [now] Clock used to resolve delta-seconds values.
 * @returns {Date | null}
 */
export function parseRetryAfterDate(value, now = () => new Date()) {
  const parsed = parseRetryAfter(value);
  if (parsed === null) return null;
  if (parsed.kind === RetryAfterKind.HTTP_DATE) return parsed.date;

  const nowMs = now().getTime();
  return new Date(nowMs + parsed.seconds * 1000);
}
