'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDownToLine } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { ShelfApiError } from './api';
import { startDownload } from './download';

export function RecipientDownloadAll({ uid }: { uid: string }) {
  const t = useTranslations('shelf');
  const running = useRef(false);
  const [preparing, setPreparing] = useState(false);
  const [message, setMessage] = useState('');
  const [present, setPresent] = useState(false);
  async function download() {
    if (running.current) return;
    running.current = true;
    setPreparing(true);
    setPresent(false);
    try {
      const missing = await startDownload(`/c/${encodeURIComponent(uid)}/download`);
      if (missing) {
        setMessage(t('downloadMissing', { count: missing }));
        setPresent(true);
      }
    } catch (error) {
      const gone = error instanceof ShelfApiError && error.code === 'downloadUnavailable';
      setMessage(t(gone ? 'downloadUnavailable' : 'requestFailed'));
      setPresent(true);
    } finally {
      running.current = false;
      setPreparing(false);
    }
  }
  return (
    <div className="recipient-download-all">
      <ActionButton primary aria-busy={preparing || undefined} onClick={() => void download()}>
        {preparing ? <LoadingMark size={16} /> : <ArrowDownToLine size={16} aria-hidden="true" />}
        {t('downloadAll')}
      </ActionButton>
      <MotionPresence present={present}>
        <p role="alert">{message}</p>
      </MotionPresence>
    </div>
  );
}
