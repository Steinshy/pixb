'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { AccountUsername } from '@/components/ui/AccountUsername';
import { FormError } from '@/components/ui/FormError';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { PasswordField } from '@/components/ui/PasswordField';
import { Button } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { currentPasswordApi } from '../api';
import { Dialog } from '../Dialog';
import { useSettingsForm } from './useSettingsForm';

function DeleteAccountDialog({ files, onClose }: { files: number; onClose: () => void }) {
  const t = useTranslations('profile'),
    ts = useTranslations('shelf'),
    tc = useTranslations('common'),
    router = useRouter();
  const [error, setError] = useState(''),
    [deleted, setDeleted] = useState(false);
  const { busy: sending, attempt, fieldErrors, submit } = useSettingsForm(setError);
  const form = useRef<HTMLFormElement>(null);
  const wrongPassword = fieldErrors.current_password;
  // The button that was pressed went off while sending, so the way back starts at the field.
  useEffect(() => {
    if (wrongPassword) form.current?.querySelector<HTMLElement>('input:not([hidden])')?.focus();
  }, [wrongPassword, attempt]);
  // Stays busy after it worked: there is nothing left to delete while the sign-in page loads.
  const busy = sending || deleted;
  const remove = async (values: Record<string, FormDataEntryValue>) => {
    await currentPasswordApi('/api/v1/user', 'DELETE', values);
    setDeleted(true);
    router.replace('/login?deleted=1');
    router.refresh();
  };
  return (
    <Dialog
      mobilePresentation="sheet"
      title={t('deleteAccountTitle')}
      canClose={!busy}
      onClose={onClose}
    >
      <form ref={form} className="shelf-form" onSubmit={(event) => void submit(event, remove)}>
        {error && !wrongPassword && <FormError message={error} key={attempt} />}
        <p>{t('deleteAccountWarning', { count: files })}</p>
        <AccountUsername />
        <PasswordField
          name="current_password"
          label={ts('currentPassword')}
          autoComplete="current-password"
          required
          disabled={busy}
          error={wrongPassword}
        />
        <div className="settings-confirm-actions">
          <Button isDisabled={busy} onPress={onClose}>
            {tc('cancel')}
          </Button>
          <ActionButton primary type="submit" disabled={busy} aria-busy={busy || undefined}>
            {busy && <LoadingMark size={18} />}
            {t('deleteMyAccount')}
          </ActionButton>
        </div>
      </form>
    </Dialog>
  );
}

/** Lets someone leave for good. Administrators remove accounts from the Users section instead. */
export function DeleteAccount({ files }: { files: number }) {
  const t = useTranslations('profile');
  const [open, setOpen] = useState(false);
  return (
    <section className="settings-delete-account">
      <div className="settings-group-heading">
        <h3>{t('deleteAccount')}</h3>
        <p>{t('deleteAccountDesc')}</p>
      </div>
      <ActionButton className="danger-button" onClick={() => setOpen(true)}>
        {t('deleteMyAccount')}
      </ActionButton>
      {open && <DeleteAccountDialog files={files} onClose={() => setOpen(false)} />}
    </section>
  );
}
