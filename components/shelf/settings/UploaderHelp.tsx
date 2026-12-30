'use client';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { MotionDetails } from '@/components/ui/MotionDetails';
import { CodeSample } from './CodeSample';

const UPLOAD_EXAMPLE =
  'curl "$PIXB_URL/api/v1/uploads" \\\n  -H "Authorization: Bearer $PIXB_API_KEY" \\\n  -F "file=@./image.png" \\\n  -F "share=true"';

const UPLOAD_RESPONSE = {
  file: {
    id: '42',
    name: 'image.png',
    mime: 'image/png',
    size: '24816',
    createdAt: '2026-11-01T12:00:00.000Z',
    kind: 'image',
    favorite: false,
    shared: true,
    collections: [],
    links: {
      original: 'https://pixb.example/raw/aB3dE7fGhJ9kLmNpQrStUw.png',
      download: 'https://pixb.example/dl/aB3dE7fGhJ9kLmNpQrStUw.png',
      thumbnail: 'https://pixb.example/thumb/aB3dE7fGhJ9kLmNpQrStUw',
      poster: null,
      preview: null,
      share: 'https://pixb.example/s/aB3dE7fGhJ9kLmNpQrStUw.png',
    },
  },
  shareUrl: 'https://pixb.example/s/aB3dE7fGhJ9kLmNpQrStUw.png',
  rawUrl: 'https://pixb.example/raw/aB3dE7fGhJ9kLmNpQrStUw.png',
};

export function UploaderHelp() {
  const t = useTranslations('shelf');
  return (
    <MotionDetails className="settings-disclosure">
      <summary>
        {t('uploaderInstructions')}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="settings-disclosure-body settings-uploader-help">
        <p>{t('apiHint', { permission: t('scope_write') })}</p>
        <dl className="settings-uploader-fields">
          <div>
            <dt>{t('uploaderEndpoint')}</dt>
            <dd>
              <code className="code-method">POST</code> <code>/api/v1/uploads</code>
            </dd>
          </div>
          <div>
            <dt>{t('uploaderAuth')}</dt>
            <dd>
              <code>Authorization: Bearer &lt;API_KEY&gt;</code>
            </dd>
          </div>
          <div>
            <dt>{t('uploaderContentType')}</dt>
            <dd>
              <code>multipart/form-data</code>
            </dd>
          </div>
          <div>
            <dt>
              <code>file</code>
            </dt>
            <dd>{t('uploaderFile')}</dd>
          </div>
          <div>
            <dt>
              <code>share</code>
            </dt>
            <dd>{t.rich('uploaderShare', { code: (chunks) => <code>{chunks}</code> })}</dd>
          </div>
          <div>
            <dt>
              <code>collection</code>
            </dt>
            <dd>{t('uploaderCollection')}</dd>
          </div>
        </dl>
        <h4>{t('uploaderExample')}</h4>
        <CodeSample language="shell">{UPLOAD_EXAMPLE}</CodeSample>
        <p>{t('uploaderExampleHint')}</p>
        <h4>{t('uploaderResponse')}</h4>
        <CodeSample language="json">{JSON.stringify(UPLOAD_RESPONSE, null, 2)}</CodeSample>
        <p>{t.rich('uploaderResponseHint', { code: (chunks) => <code>{chunks}</code> })}</p>
      </div>
    </MotionDetails>
  );
}
