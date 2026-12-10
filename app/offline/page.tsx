import { RotateCcw } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Brand } from '@/components/shelf/Brand';
import { LoadingMark } from '@/components/ui/LoadingMark';

// public/sw.js saves this page and shows it when the server can't be reached. React never starts
// there, so retrying is a plain link to the current address with a few lines of inline script.
const showRetrying = `
  (() => {
    const retry = document.getElementById('retry');
    retry.addEventListener('click', () => {
      retry.setAttribute('aria-busy', 'true');
      for (const label of retry.children) label.hidden = !label.hidden;
    }, { once: true });
  })();
`;

export async function generateMetadata() {
  const t = await getTranslations('errors');
  return { title: t('serverUnreachable') };
}

export default async function OfflinePage() {
  const [t, shelf] = await Promise.all([getTranslations('errors'), getTranslations('shelf')]);
  return (
    <div className="auth-shell">
      <header>
        <span className="topbar-brand">
          <Brand />
        </span>
      </header>
      <main>
        <section className="page-error" aria-labelledby="offline-title">
          <div className="page-error-content">
            <h1 id="offline-title">{t('serverUnreachable')}</h1>
            <p>{t('serverUnreachableHint')}</p>
            <div className="page-error-actions">
              <a id="retry" href="" className="button primary-button">
                <span className="inline-flex items-center gap-[inherit]">
                  <RotateCcw size={18} aria-hidden="true" />
                  {t('reload')}
                </span>
                <span className="inline-flex items-center gap-[inherit]" hidden>
                  <LoadingMark size={18} />
                  {shelf('working')}
                </span>
              </a>
            </div>
          </div>
        </section>
      </main>
      <script dangerouslySetInnerHTML={{ __html: showRetrying }} />
    </div>
  );
}
