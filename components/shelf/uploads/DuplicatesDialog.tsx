import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { Button, type ToastColor } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { Dialog } from '../Dialog';
import { AffectedFiles } from '../library/AffectedFiles';
import type { DuplicateQuestion, useDuplicates } from './useDuplicates';

/** Asks once per selection about the files that are already in the library. */
export function DuplicatesDialog({
  duplicates,
  refresh,
  notify,
}: {
  duplicates: Pick<ReturnType<typeof useDuplicates>, 'question' | 'skip' | 'keepBoth'>;
  refresh: () => void;
  notify: (message: string, color?: ToastColor) => void;
}) {
  const t = useTranslations('shelf');
  const { question, skip, keepBoth } = duplicates;
  if (!question) return null;
  return (
    <Question
      key={question.id}
      question={question}
      onKeepBoth={() => keepBoth(question)}
      onSkip={async () => {
        try {
          await skip(question);
          if (question.target) refresh();
        } catch {
          // The question stays open, so it can be answered again.
          notify(t('collectionAddFailed'), 'danger');
        }
      }}
    />
  );
}
function Question({
  question,
  onSkip,
  onKeepBoth,
}: {
  question: DuplicateQuestion;
  onSkip: () => Promise<void>;
  onKeepBoth: () => void;
}) {
  const t = useTranslations('shelf');
  const [busy, setBusy] = useState(false);
  const count = question.copies.length;
  const skip = async () => {
    setBusy(true);
    try {
      await onSkip();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      mobilePresentation="sheet"
      canClose={!busy}
      title={t('duplicatesTitle', { count })}
      onClose={() => void skip()}
    >
      <form
        className="shelf-form dialog-layout-body"
        onSubmit={(event) => {
          event.preventDefault();
          void skip();
        }}
      >
        <div className="dialog-scroll-body">
          <AffectedFiles
            heading={false}
            files={[
              ...new Map(question.copies.map(({ existing }) => [existing.id, existing])).values(),
            ]}
          />
          {question.target && <p>{t('duplicatesCollection', { count })}</p>}
        </div>
        <div className="dialog-actions">
          <Button isDisabled={busy} onPress={onKeepBoth}>
            {t('duplicatesKeep')}
          </Button>
          <ActionButton primary type="submit" disabled={busy} aria-busy={busy || undefined}>
            {busy && <LoadingMark size={18} />}
            {t('duplicatesSkip', { count })}
          </ActionButton>
        </div>
      </form>
    </Dialog>
  );
}
