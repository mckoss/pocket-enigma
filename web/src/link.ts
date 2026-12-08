/*
  link.ts - A link that carries a message to another copy of the app.

  The letters travel in the URL's fragment (#m=LETTERS). The fragment never
  leaves the browser, so the message is not sent to the web server, and the
  page still loads from the offline cache. The link holds only the letters:
  never the machine's settings, which the receiver must already share.
*/

/** The most letters taken from a link (or a paste). */
export const MAX_LETTERS = 5000;

/** A link to the app at `page` (its URL, less any fragment) with a message. */
export function messageLink(page: string, letters: string): string {
  return `${page.replace(/#.*$/, '')}#m=${letters.toUpperCase().replace(/[^A-Z]/g, '')}`;
}

/** The message in a URL fragment such as "#m=DLTBB", or '' if it has none. */
export function lettersFromHash(hash: string): string {
  const message = new URLSearchParams(hash.replace(/^#/, '')).get('m') ?? '';
  return message.toUpperCase().replace(/[^A-Z]/g, '').slice(0, MAX_LETTERS);
}
