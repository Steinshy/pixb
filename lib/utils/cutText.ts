/** The start of a text, at most `max` long, without half an emoji at its end. */
export const cutText = (text: string, max: number) =>
  text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
