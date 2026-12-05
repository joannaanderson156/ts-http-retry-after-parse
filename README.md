# ts-http-retry-after-parse

Parses the HTTP `Retry-After` header into either a delay in seconds or a concrete `Date`, covering both the delta-seconds and HTTP-date forms defined by RFC 9110.

```js
import {
  parseRetryAfter,
  parseRetryAfterSeconds,
  parseRetryAfterDate,
  RetryAfterKind,
} from 'ts-http-retry-after-parse';

const header = 'Wed, 21 Oct 2015 07:28:00 GMT';
const parsed = parseRetryAfter(header);

if (parsed !== null && parsed.kind === RetryAfterKind.HTTP_DATE) {
  console.log(parsed.date); // Date object
}

// Seconds until retry, resolved against a clock you control.
const seconds = parseRetryAfterSeconds(header, () => new Date());

// Absolute instant to retry at, resolving delta-seconds against the clock.
const at = parseRetryAfterDate('120', () => new Date());
```

## Why this exists

`Retry-After` is two grammars wearing one header name. A server may send `120`, meaning "wait two minutes", or `Wed, 21 Oct 2015 07:28:00 GMT`, meaning "retry at this instant". Anything that only handles one form will silently misbehave on the other, and the failure is easy to miss because both are valid strings.

This library parses both forms into a discriminated result so the caller can branch on `kind` rather than sniffing the string. The trade-off is strictness: an invalid value returns `null` instead of a best-effort guess. A fractional value like `1.5` is rejected rather than rounded, and a free-form date like `tomorrow` is rejected rather than handed to `Date.parse`, which would happily coerce it. If your producer emits a slightly off-spec value, you will see `null` and can decide what to do; you will not get a plausible-looking wrong number.

## The awkward edge

The two convenience wrappers need a clock, because an HTTP-date is an absolute instant and a delta-seconds value is relative. Both take an optional `now` function that defaults to `() => new Date()`. Pass a fake clock in tests. When converting a date to seconds, a timestamp in the past clamps to `0`, and a partially elapsed second rounds up, so a caller that sleeps `seconds` never wakes before the server said it could retry.

## API

- `parseRetryAfter(value)` — returns `{ kind, seconds, raw }`, `{ kind, date, raw }`, or `null`.
- `parseRetryAfterSeconds(value, now?)` — returns a non-negative integer, or `null`.
- `parseRetryAfterDate(value, now?)` — returns a `Date`, or `null`.
- `RetryAfterKind` — `{ DELAY_SECONDS: 'delay-seconds', HTTP_DATE: 'http-date' }`.
