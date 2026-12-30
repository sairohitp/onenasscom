// Upload checks (feature nfr.security): the stored type comes from the file's own bytes where it matters, never only
// from what the browser claims, so "selfie.jpg.php" or a web page renamed .png cannot be served as a picture or a page.

const BLOCKED_EXT = /\.(php\d?|phtml|phar|aspx?|jsp|cgi|pl|py|rb|sh|bash|bat|cmd|ps1|vbs|vbe|wsf|scr|exe|dll|msi|com|jar|hta|html?|xhtml|shtml|svgz?|js|mjs|xml|swf)$/i;
const BLOCKED_TYPE = /^(text\/html|application\/xhtml|image\/svg|application\/(x-)?javascript|text\/javascript|application\/x-httpd|application\/x-sh|application\/x-msdownload|application\/java-archive|application\/xml|text\/xml)/i;

/** Raster picture formats recognised from their first bytes. */
export function sniffImage(b: Uint8Array): string | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(4, 0x66, 0x74, 0x79, 0x70) && [0x61, 0x68].includes(b[8]) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x68, 0x65, 0x69, 0x63))) return b[8] === 0x61 ? 'image/avif' : 'image/heic';
  return null;
}

/**
 * The type to store for an upload, or an error message. Pictures and PDFs must carry their real signature; script,
 * page and executable types and names are refused outright; anything else keeps its claimed type and is only ever
 * served as a download.
 */
export function checkUpload(bytes: Uint8Array, claimed: string, name: string): { type: string } | { error: string } {
  const t = (claimed || 'application/octet-stream').toLowerCase().split(';')[0].trim().slice(0, 100);
  if (!bytes.length) return { error: 'The file is empty' };
  if (BLOCKED_EXT.test(name) || BLOCKED_TYPE.test(t)) return { error: 'This kind of file cannot be uploaded. Send a picture, PDF, office document, spreadsheet or text file.' };
  const img = sniffImage(bytes);
  if (t.startsWith('image/')) return img ? { type: img } : { error: 'This file is not a picture. Upload a PNG, JPEG, GIF or WebP image.' };
  if (t === 'application/pdf' || /\.pdf$/i.test(name)) {
    const head = String.fromCharCode(...bytes.slice(0, 5));
    return head === '%PDF-' ? { type: 'application/pdf' } : { error: 'This file is not a PDF.' };
  }
  if (img) return { type: img };
  // Text-like files that a browser could render are stored as plain text so they never run as a page.
  if (t.startsWith('text/') && t !== 'text/csv') return { type: 'text/plain' };
  return { type: t };
}

/** Types a browser may show inline; anything else is sent as a download of opaque bytes. */
export const INLINE_SAFE = /^(image\/(png|jpeg|gif|webp|avif|heic)|application\/pdf)$/;
export const servedType = (t: string) => INLINE_SAFE.test(t) || /^(text\/(plain|csv)|application\/(vnd\.|msword|zip|json|octet-stream))/.test(t) ? t : 'application/octet-stream';
