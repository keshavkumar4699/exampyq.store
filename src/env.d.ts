// Types for the Worker side. Cloudflare's types are imported per file from
// '@cloudflare/workers-types' (not loaded globally) so they do not clash with
// the browser types used by src/scripts.

interface ImportMetaEnv {
  readonly PUBLIC_GOOGLE_CLIENT_ID?: string;
  readonly PUBLIC_RAZORPAY_KEY_ID?: string;
  readonly PUBLIC_SHOW_EXAMPLES?: string;
}

declare module 'cloudflare:workers' {
  /** Bindings and secrets; src/server/runtime.ts gives them their types. */
  export const env: unknown;
}

/** What @astrojs/cloudflare puts in Astro.locals (its own types expect the global). */
type ExecutionContext = import('@cloudflare/workers-types').ExecutionContext;

// The small player for the animation after a purchase; the package only describes its big one.
declare module 'lottie-web/build/player/lottie_light.min.js' {
  import player from 'lottie-web';
  export default player;
}
