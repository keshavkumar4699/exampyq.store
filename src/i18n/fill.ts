/** Fill {name} placeholders. Unknown placeholders are left as they are. */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/**
 * Headings: "Tier 1" never splits across lines, "B.Arch/B.Planning" may split at the slash.
 * In "சிபிஎஸ்இ 10ஆம் வகுப்பு" (CBSE 10th class) the number belongs to the next word, so that may split before it.
 */
export const tie = (text: string) => text.replace(/ (?=\d+(?![\d\p{L}\p{M}]))| (?=\d+[\p{L}\p{M}]+$)/gu, '\u00a0').replace(/\//g, '/\u200b');

const HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** Headlines: *a word* in red italics, _a phrase_ under the highlighter. Returns HTML. */
export const rich = (text: string) =>
  tie(text)
    .replace(/[&<>"]/g, (c) => HTML[c])
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/_([^_]+)_/g, '<mark>$1</mark>');

/** The same headline as plain words, for titles and screen readers. */
export const plain = (text: string) => text.replace(/[*_]/g, '');
