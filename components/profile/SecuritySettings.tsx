'use client';

import { FC, JSX, useRef, useState } from 'react';
import { Key, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/primitives';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { LoadingState } from '@/components/ui/LoadingState';
import { Dialog } from '@/components/shelf/Dialog';
import { SecuritySettingsModals } from '@/components/profile/SecuritySettingsModals';
import { type PasskeyItem, useSecuritySettings } from '@/components/profile/useSecuritySettings';
import { ActionButton, TextButton } from '@/components/ui/ShelfButtons';

const SecuritySettings: FC = (): JSX.Element => {
  const t = useTranslations('security');
  const format = useFormatter();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tc = useTranslations('common');
  const security = useSecuritySettings();
  const regenerateCodesButton = useRef<HTMLButtonElement>(null);
  const addPasskeyButton = useRef<HTMLButtonElement>(null);
  // Enable is disabled while setup starts, so focus leaves it before the dialog opens.
  const enableTotpButton = useRef<HTMLButtonElement>(null);
  const [passkeyToDelete, setPasskeyToDelete] = useState<PasskeyItem | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const deleteInFlight = useRef(false);
  const deleting = security.deletingId !== null;

  const closeDeleteDialog = () => {
    if (!deleteInFlight.current) setPasskeyToDelete(null);
  };

  const confirmDeletePasskey = async () => {
    if (!passkeyToDelete || deleteInFlight.current) return;
    deleteInFlight.current = true;
    setDeleteFailed(false);
    try {
      if (await security.handleDeletePasskey(passkeyToDelete.id)) setPasskeyToDelete(null);
      else setDeleteFailed(true);
    } finally {
      deleteInFlight.current = false;
    }
  };

  if (security.isLoading) {
    return <LoadingState />;
  }

  return (
    <div className="settings-list">
      <section className="settings-security-section">
        <div className="settings-feature-heading">
          <div className="settings-feature-title">
            <Shield size={18} />
            <h3 className="font-semibold">{t('twoFactorAuth')}</h3>
          </div>
          {!security.totpStatusError && (
            <div className="settings-feature-actions">
              {security.totpEnabled && (
                <Button
                  ref={regenerateCodesButton}
                  startContent={<RefreshCw size={14} />}
                  onPress={security.openRegenerateModal}
                >
                  {t('regenerateCodes')}
                </Button>
              )}
              {security.totpEnabled ? (
                <Button color="danger" onPress={security.disableModal.onOpen}>
                  {tc('disable')}
                </Button>
              ) : (
                <Button
                  ref={enableTotpButton}
                  onPress={security.handleEnableTotp}
                  isLoading={security.totpSubmitting}
                >
                  {tc('enable')}
                </Button>
              )}
            </div>
          )}
        </div>
        {security.totpStatusError ? (
          <p className="shelf-error" role="alert">
            {t('failedLoadTotp')}{' '}
            <TextButton onClick={() => void security.fetchTotpStatus()}>{t('retry')}</TextButton>
          </p>
        ) : (
          <p className="settings-feature-description">
            {security.totpEnabled ? t('totpEnabled') : t('totpDisabled')}
          </p>
        )}
      </section>

      <section>
        <div className="settings-feature-heading">
          <div className="settings-feature-title">
            <Key size={18} />
            <h3 className="font-semibold">{t('passkeys')}</h3>
          </div>
          <Button
            ref={addPasskeyButton}
            startContent={<Plus size={14} />}
            onPress={security.passkeyModal.onOpen}
            isDisabled={security.passkeysError}
          >
            {t('addPasskey')}
          </Button>
        </div>
        <p className="settings-feature-description">{t('passkeyDescription')}</p>

        {security.passkeysError && (
          <p className="shelf-error" role="alert">
            {t('failedLoadPasskeys')}{' '}
            <TextButton onClick={() => void security.fetchPasskeys()}>{t('retry')}</TextButton>
          </p>
        )}
        {!security.passkeysError && security.passkeys.length > 0 && (
          <ul className="mt-3 divide-y divide-divider border-t border-divider">
            {security.passkeys.map((passkey) => (
              <li
                key={passkey.id}
                className="flex items-center justify-between gap-3 py-3 last:pb-0"
              >
                <div className="settings-row-copy">
                  <p className="font-medium text-sm">{passkey.name}</p>
                  <p className="text-sm text-foreground/70">
                    {t('added', {
                      date: format.dateTime(new Date(passkey.created_at), {
                        dateStyle: 'medium',
                        timeZone,
                      }),
                    })}
                    {passkey.last_used_at &&
                      ` | ${t('lastUsed', {
                        date: format.dateTime(new Date(passkey.last_used_at), {
                          dateStyle: 'medium',
                          timeZone,
                        }),
                      })}`}
                  </p>
                </div>
                <Button
                  color="danger"
                  isIconOnly
                  aria-label={t('deletePasskeyFor', { name: passkey.name })}
                  onPress={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setDeleteFailed(false);
                    setPasskeyToDelete(passkey);
                  }}
                >
                  <Trash2 size={15} />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SecuritySettingsModals
        state={security}
        recoveryReturnFocusRef={regenerateCodesButton}
        setupReturnFocusRef={enableTotpButton}
      />
      {passkeyToDelete && (
        <Dialog
          mobilePresentation="sheet"
          title={t('confirmDeletePasskey')}
          canClose={!deleting}
          onClose={closeDeleteDialog}
          fallbackFocusRef={addPasskeyButton}
        >
          <div className="shelf-form">
            <p className="[overflow-wrap:anywhere]">
              {t('deletePasskeyWarning', { name: passkeyToDelete.name })}
            </p>
            {deleteFailed && <p role="alert">{t('failedDeletePasskey')}</p>}
            <div className="settings-confirm-actions">
              <Button isDisabled={deleting} onPress={closeDeleteDialog}>
                {tc('cancel')}
              </Button>
              <ActionButton
                primary
                disabled={deleting}
                aria-busy={deleting || undefined}
                onClick={() => void confirmDeletePasskey()}
              >
                {deleting && <LoadingMark size={18} />}
                {t('deletePasskey')}
              </ActionButton>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
};

export default SecuritySettings;
