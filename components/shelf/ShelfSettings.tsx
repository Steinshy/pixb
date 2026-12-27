'use client';
import { LoadingState } from '@/components/ui/LoadingState';
import { useContext, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import UserContext from '@/lib/contexts/UserContext';
import UpdateProfile from '@/components/profile/UpdateProfile';
import UpdatePassword from '@/components/profile/UpdatePassword';
import UpdateProfilePicture from '@/components/profile/UpdateProfilePicture';
import SecuritySettings from '@/components/profile/SecuritySettings';
import { LoadError } from './LoadError';
import { useShelfUploads } from './ShelfUploads';
import { IconButton } from '@/components/ui/ShelfButtons';
import { ApiKeysSection } from './settings/ApiKeysSection';
import { DeleteAccount } from './settings/DeleteAccount';
import { ImportSection } from './settings/ImportSection';
import { InstanceSection } from './settings/InstanceSection';
import { KeyUserDialog, type DialogTarget } from './settings/KeyUserDialog';
import { RemovalDialog, useRemoval } from './settings/RemovalDialog';
import { SessionsSection } from './settings/SessionsSection';
import { SettingsNav } from './settings/SettingsNav';
import { UsersSection } from './settings/UsersSection';
import { ACCOUNT_SECTIONS, ADMIN_SECTIONS, DEMO_SECTIONS } from './settings/types';
import { useSettingsData } from './settings/useSettingsData';
import { useSettingsForm } from './settings/useSettingsForm';

export function ShelfSettings({
  initialTab,
  readOnly = false,
}: {
  initialTab?: string;
  /** Every setting can be seen, administration included, but none changed, as in a demo. */
  readOnly?: boolean;
}) {
  const t = useTranslations('shelf'),
    user = useContext(UserContext),
    router = useRouter(),
    uploads = useShelfUploads();
  const account = user?.data?.attributes;
  const own = account?.role === 'admin' ? ADMIN_SECTIONS : ACCOUNT_SECTIONS;
  const sections = readOnly ? DEMO_SECTIONS : own;
  const data = useSettingsData(initialTab, sections);
  const { section, page, pages, setPage, error, setError, reload } = data;
  const { busy, setBusy, submit } = useSettingsForm(setError);
  const removal = useRemoval(setBusy, reload);
  const [dialog, setDialog] = useState<DialogTarget | null>(null);
  const openDialog = (target: DialogTarget) => {
    setError('');
    setDialog(target);
  };
  const closeDialog = () => {
    setDialog(null);
    setError('');
  };
  return (
    <>
      <section className="intro">
        <h1>{t('settings')}</h1>
        <p>{t('settingsIntro')}</p>
      </section>
      <div className="settings-layout">
        <SettingsNav sections={sections} section={section} onChange={data.changeSection} />
        <section className="settings-panel">
          <h2>{t(`${section}Settings`)}</h2>
          <LoadError message={dialog ? '' : error} onRetry={reload} />
          {data.loading ? (
            <LoadingState />
          ) : !data.loadFailed ? (
            <div className="settings-section-content" key={`${section}:${page}`}>
              <fieldset className="settings-fields" disabled={readOnly}>
                {section === 'account' && (
                  <div className="settings-list settings-account">
                    <UpdateProfilePicture />
                    <UpdateProfile />
                    {account && account.role !== 'admin' && (
                      <DeleteAccount files={(uploads.quota ?? account.quota).count} />
                    )}
                  </div>
                )}
                {section === 'security' && (
                  <div className="settings-list">
                    <section className="settings-security-section">
                      <div className="settings-group-heading">
                        <h3>{t('password')}</h3>
                        <p>{t('passwordHint')}</p>
                      </div>
                      <UpdatePassword />
                    </section>
                    <SecuritySettings />
                  </div>
                )}
                {section === 'api' && (
                  <ApiKeysSection
                    keys={data.keys}
                    busy={busy}
                    removing={removal.removing}
                    onCreate={() => openDialog({ kind: 'key' })}
                    onRemove={removal.remove}
                  />
                )}
                {section === 'sessions' && (
                  <SessionsSection
                    sessions={data.sessions}
                    busy={busy}
                    removing={removal.removing}
                    onRemove={removal.remove}
                  />
                )}
                {section === 'import' && <ImportSection />}
                {section === 'users' && (
                  <UsersSection
                    users={data.users}
                    currentUserId={user?.data?.id}
                    busy={busy}
                    removing={removal.removing}
                    onCreate={() => openDialog({ kind: 'user', editing: null })}
                    onEdit={(editing) => openDialog({ kind: 'user', editing })}
                    onRemove={removal.remove}
                  />
                )}
                {section === 'instance' && data.instance && (
                  <InstanceSection data={data.instance} busy={busy} submit={submit} />
                )}
              </fieldset>
              {pages > 1 && (
                <div className="settings-pages">
                  <IconButton
                    aria-label={t('previousPage')}
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    <ArrowLeft size={18} />
                  </IconButton>
                  <span>
                    {page} / {pages}
                  </span>
                  <IconButton
                    aria-label={t('nextPage')}
                    disabled={page >= pages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    <ArrowRight size={18} />
                  </IconButton>
                </div>
              )}
            </div>
          ) : null}
        </section>
      </div>
      <RemovalDialog removal={removal} busy={busy} />
      {dialog && (
        <KeyUserDialog
          target={dialog}
          onClose={closeDialog}
          onKeyCreated={reload}
          onUserSaved={() => {
            setDialog(null);
            reload();
            uploads.refresh();
            uploads.notify(
              t(dialog.kind === 'user' && dialog.editing ? 'userSaved' : 'userCreated'),
            );
            router.refresh();
          }}
        />
      )}
    </>
  );
}
