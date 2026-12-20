// XSS rules (docs/ENGINEERING.md S1): React escapes text; these cover the two places it cannot.

/** Only http(s) and mailto links reach an href: blocks javascript: and data: URLs from imported data. */
export function safeUrl(u: unknown): string | undefined {
  const s = String(u ?? '').trim();
  if (!s) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try {
    const p = new URL(withScheme);
    return ['http:', 'https:', 'mailto:'].includes(p.protocol) ? p.href : undefined;
  } catch { return undefined; }
}
/** Escape text for the rare string-built HTML (mail previews are rendered by the server and sandboxed in an iframe). */
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
