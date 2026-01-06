export function parseRange(inputRaw) {
  const input = inputRaw.trim().toLowerCase();

  // since-me
  if (input === 'since-me' || input === 'since me' || input === 'since-i-last-posted') {
    return { ok: true, value: { type: 'since_me', key: 'since_me' } };
  }

  // "30 messages" / "30 msg"
  const msgMatch = input.match(/^(\d+)\s*(messages|message|msg|m)\s*$/);
  if (msgMatch) {
    const n = parseInt(msgMatch[1], 10);
    if (Number.isNaN(n) || n < 1) return { ok: false, error: 'Message count must be a positive number.' };
    return { ok: true, value: { type: 'last_n', n, key: `last_n:${n}` } };
  }

  // time: 2h / 90m / 1d
  const timeMatch = input.match(/^(\d+)\s*(m|h|d)\s*$/);
  if (timeMatch) {
    const n = parseInt(timeMatch[1], 10);
    const unit = timeMatch[2];
    const ms = unit === 'm' ? n * 60_000 : unit === 'h' ? n * 3_600_000 : n * 86_400_000;
    if (ms <= 0) return { ok: false, error: 'Time range must be > 0.' };
    return { ok: true, value: { type: 'since_time', ms, key: `since_time:${ms}` } };
  }

  return { ok: false, error: `Unrecognized range: "${inputRaw}"` };
}
