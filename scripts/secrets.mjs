// The website's three secrets, read from .secrets and sent along with a deploy.
// Cloudflare refuses the first deploy without them and keeps them afterwards.
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';

const NAMES = ['SESSION_SECRET', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'];
/** Stands for "I do not have it yet". The server treats it as missing (src/server/env.ts). */
const NOT_SET = 'not-set';

/**
 * What to send, and which names to leave as they are on Cloudflare.
 * Throws, in words for the owner, when a value cannot be right.
 * @param {string} text the contents of .secrets
 * @param {boolean} paymentsOn whether the pages are built with a Razorpay key ID
 */
export function readSecrets(text, paymentsOn) {
  const plain = text.replace(/^\uFEFF/, ''); // Notepad can add this mark
  const values = parseEnv(plain);
  const unknown = Object.keys(values).find((name) => !NAMES.includes(name));
  if (unknown) throw new Error(`"${unknown}" in .secrets is not a secret of this site. It takes ${NAMES.join(', ')}.`);
  // Without quotes, the rest of the line after a # is a comment, and a wrong value would be saved silently.
  const cut = NAMES.find((name) => new RegExp(`^\\s*${name}\\s*=\\s*[^\\s"'\`#][^\\n#]*#`, 'm').test(plain));
  if (cut) throw new Error(`${cut} in .secrets contains a #. Put the whole value in double quotes.`);

  const session = values.SESSION_SECRET ?? '';
  if (session.length < 32 || /local-development|replace-with/.test(session)) {
    throw new Error(`SESSION_SECRET in .secrets has to be long and random. Here is a new one:\n\nSESSION_SECRET=${randomBytes(32).toString('hex')}`);
  }
  const send = { SESSION_SECRET: session };
  const kept = [];
  for (const name of NAMES.slice(1)) {
    const value = values[name] ?? '';
    if (value && value !== NOT_SET) send[name] = value;
    // With payments on, never replace a working secret with "not-set".
    else if (paymentsOn) kept.push(name);
    else send[name] = NOT_SET;
  }
  return { send, kept };
}
