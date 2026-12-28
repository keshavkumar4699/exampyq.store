// The buyer's mark. When a paper is uploaded, scripts/upload.mjs writes a line
// of text into it that every page shows, with room for an email address. When
// a buyer opens the paper, the Worker writes their address into that room
// while the file is on its way (src/server/files.ts). Every copy is therefore
// signed, and a copy that turns up elsewhere says who it was sold to.
//
// The line always has the same length, so nothing else in the PDF moves.

/** Letters in the line. */
const LETTERS = 96;
/** Written as hexadecimal, two digits a letter, so no letter needs escaping. */
export const STAMP_BYTES = LETTERS * 2;

const centred = (text: string) => text.padStart(Math.floor((LETTERS + text.length) / 2)).padEnd(LETTERS);

const hex = (text: string) => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/** What the line says before anyone has bought the paper. */
export const STAMP_BLANK = hex(centred('exampyq.store'));

/** The line for one buyer: "Only for name@example.com (ID 1a2b3c4d) exampyq.store". */
export function stampText(user: { id: string; email: string }): string {
  const before = 'Only for ';
  const after = ` (ID ${user.id.slice(-8)}) exampyq.store`;
  const room = LETTERS - before.length - after.length;
  let email = user.email.replace(/[^\x21-\x7e]/g, '?');
  if (email.length > room) email = `${email.slice(0, Math.ceil(room / 2) - 2)}...${email.slice(-(Math.floor(room / 2) - 1))}`;
  return centred(before + email + after);
}

export const stampBytes = (user: { id: string; email: string }): Uint8Array<ArrayBuffer> => new TextEncoder().encode(hex(stampText(user)));

/** Where the blank lines are in a PDF. */
export function findStamps(pdf: Uint8Array): number[] {
  const at: number[] = [];
  const blank = new TextEncoder().encode(STAMP_BLANK);
  outer: for (let i = pdf.indexOf(blank[0]); i >= 0; i = pdf.indexOf(blank[0], i + 1)) {
    for (let k = 1; k < blank.length; k++) if (pdf[i + k] !== blank[k]) continue outer;
    at.push(i);
    i += blank.length - 1;
  }
  return at;
}

// The places are stored with the file, as part of its type: that is the one
// note that Cloudflare's upload command can attach.
export const stampedType = (at: number[]) => (at.length ? `application/pdf; stamp=${at.join('-')}` : 'application/pdf');

export function stampsOf(contentType: string | undefined): number[] {
  const m = contentType?.match(/;\s*stamp="?(\d{1,12}(?:-\d{1,12}){0,7})"?\s*$/);
  return m ? m[1].split('-').map(Number).sort((a, b) => a - b) : [];
}
