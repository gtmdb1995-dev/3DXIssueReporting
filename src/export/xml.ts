/** XML text shared by the Office Open XML writers (XLSX, PPTX). */

/** Text and attribute values: escaped, without the characters XML 1.0 does not allow. */
export const xmlEscape = (s: string): string =>
  s
    // Characters XML 1.0 does not allow.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
