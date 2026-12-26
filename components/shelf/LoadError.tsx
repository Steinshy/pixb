import { useTranslations } from 'next-intl';
import { CircleAlert, RotateCw } from 'lucide-react';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { TextButton } from '@/components/ui/ShelfButtons';

/** What went wrong while something was fetched, with a way to try again. Without a message, nothing. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useTranslations('shelf');
  return (
    <MotionPresence present={!!message}>
      <div className="form-error load-error" role="alert">
        <CircleAlert size={20} aria-hidden="true" />
        <p>{message}</p>
        <TextButton onClick={onRetry}>
          <RotateCw size={15} aria-hidden="true" />
          {t('retry')}
        </TextButton>
      </div>
    </MotionPresence>
  );
}
