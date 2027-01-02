// A page parsed this way never runs its scripts or loads its pictures.
const readHtml = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;

/** Text with `&amp;` and the like as the letters they stand for. */
export function letters(text: string): string {
  return text.replace(
    /&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/gi,
    (code) => readHtml(code).textContent ?? '',
  );
}

/** The words in a piece of HTML, without its tags. */
export function htmlWords(html: string): string {
  const body = readHtml(html);
  body.querySelectorAll('script, style').forEach((element) => element.remove());
  return body.textContent?.trim() ?? '';
}

/** A web or mail address; null for anything else, such as `javascript:` or a neighboring file. */
export function safeAddress(href: string): string | null {
  try {
    const url = new URL(letters(href));
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
