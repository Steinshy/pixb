import { memo, type KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { MotionDetails } from '@/components/ui/MotionDetails';
import { jsonSections, type JsonPart } from '@/lib/utils/jsonSections';
import { CodeColors } from '../CodeColors';

/** Up and down go from section to section, so Tab doesn't have to stop at each of them. */
function moveBetweenSections(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const page = event.currentTarget.closest('.text-preview');
  if (!step || !page) return;
  const shown = [...page.querySelectorAll('summary')].filter(
    (summary) => !summary.parentElement!.parentElement!.closest('details:not([open])'),
  );
  const next = shown[shown.indexOf(event.currentTarget) + step];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

function Parts({ parts, tabStop = -1 }: { parts: JsonPart[]; tabStop?: number }) {
  return parts.map((part, index) =>
    typeof part === 'string' ? (
      <CodeColors key={index} language="json">
        {part}
      </CodeColors>
    ) : (
      <MotionDetails key={index} className="json-section" open>
        <summary
          tabIndex={index === tabStop ? 0 : -1}
          onKeyDown={moveBetweenSections}
          onClickCapture={(event) => {
            // The click ends a selection of text.
            if (document.getSelection()?.isCollapsed === false) event.preventDefault();
          }}
        >
          <ChevronDown size={14} aria-hidden="true" />
          {/* Its line ends with the summary; a line break too would leave an empty line. */}
          <CodeColors language="json">{part.opening.trimEnd()}</CodeColors>
        </summary>
        <div>
          <Parts parts={part.inside} />
        </div>
      </MotionDetails>
    ),
  );
}

/** JSON in colors, whose lists and objects fold away. */
export const JsonSections = memo(function JsonSections({ text }: { text: string }) {
  const parts = jsonSections(text);
  return <Parts parts={parts} tabStop={parts.findIndex((part) => typeof part !== 'string')} />;
});
