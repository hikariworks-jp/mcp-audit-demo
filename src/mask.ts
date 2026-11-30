const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Japanese-style phone numbers such as 000-0000-0000 or 03-1234-5678.
const PHONE = /(?<![0-9])0\d{1,4}-\d{1,4}-\d{3,4}(?![0-9])/g;

/** buyer-c@example.com -> b***@example.com */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** 000-0000-0008 -> ***-****-0008 (keeps the last group only) */
export function maskPhone(phone: string): string {
  const parts = phone.split('-');
  return parts.map((p, i) => (i === parts.length - 1 ? p : '*'.repeat(p.length))).join('-');
}

/** Masks every e-mail address and phone number found in free text. */
export function maskText(text: string): string {
  return text.replace(EMAIL, maskEmail).replace(PHONE, maskPhone);
}

const LOG_SUMMARY_KEYS = new Set(['body']);

/**
 * Makes tool arguments safe to write to the audit log:
 * strings are masked, long free-text fields are reduced to their length.
 */
export function maskArgs(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (LOG_SUMMARY_KEYS.has(key)) return `<${value.length} chars>`;
    return maskText(value.length > 200 ? `${value.slice(0, 200)}…` : value);
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => maskArgs(v));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = maskArgs(v, k);
    return out;
  }
  return value;
}
