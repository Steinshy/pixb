import type { TextMatch } from '@/types/library';

/** The words a search found inside a document, with what stands around them. */
export function TextExcerpt({ match }: { match: TextMatch }) {
  return (
    <span className="text-excerpt">
      {match.before}
      <mark>{match.match}</mark>
      {match.after}
    </span>
  );
}
