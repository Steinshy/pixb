import { useFormatter } from 'next-intl';

/** The bar of a running import, with the words under it. `share` goes from 0 to 1. */
export function ImportProgressBar({
  share,
  label,
  text,
}: {
  share: number;
  label: string;
  text: string;
}) {
  const format = useFormatter();
  return (
    <div className="import-progress">
      <progress max={1} value={share} aria-label={label} />
      <strong>{text}</strong>
      {/* Every tenth is enough to hear. */}
      <span className="sr-only" role="status">
        {format.number(Math.floor(share * 10) / 10, { style: 'percent' })}
      </span>
    </div>
  );
}
