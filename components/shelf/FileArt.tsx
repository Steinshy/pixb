import { Music } from 'lucide-react';

/** A record half out of its sleeve: what a track without a picture looks like. */
function RecordSleeve() {
  return (
    <svg className="file-art file-art-record" viewBox="0 0 204 140" aria-hidden="true">
      <g className="file-art-disc">
        <circle className="file-art-vinyl" cx="138" cy="70" r="62" />
        {[55, 48, 41, 34].map((radius) => (
          <circle key={radius} className="file-art-groove" cx="138" cy="70" r={radius} />
        ))}
        <circle className="file-art-label" cx="138" cy="70" r="22" />
        <circle className="file-art-hole" cx="138" cy="70" r="3" />
      </g>
      <rect className="file-art-sheet" x="4" y="4" width="132" height="132" rx="7" />
      <Music className="file-art-note" x="42" y="42" size={56} strokeWidth={1.3} />
    </svg>
  );
}

/** A sheet with a folded corner and its file type, or lines of writing where there is no name. */
function PaperSheet({ type }: { type?: string }) {
  return (
    <svg className="file-art file-art-paper" viewBox="0 0 102 136" aria-hidden="true">
      <path
        className="file-art-sheet"
        d="M9 1h66l26 26v100a8 8 0 0 1-8 8H9a8 8 0 0 1-8-8V9a8 8 0 0 1 8-8z"
      />
      <path className="file-art-fold" d="M75 1l26 26H82a7 7 0 0 1-7-7z" />
      {type ? (
        // Long types shrink to stay on the page.
        <text x="51" y="82" fontSize={Math.min(20, 122 / type.length)} textAnchor="middle">
          {type}
        </text>
      ) : (
        <path className="file-art-writing" d="M24 56h54M24 74h54M24 92h34" />
      )}
    </svg>
  );
}

/** Stands in for a file that has no picture of its own, so its kind reads at a glance. */
export function FileArt({ audio, type }: { audio: boolean; type?: string }) {
  return audio ? <RecordSleeve /> : <PaperSheet type={type} />;
}
