'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionDetails } from '@/components/ui/MotionDetails';
import { NumberInput } from '@/components/ui/NumberInput';
import { PasswordField } from '@/components/ui/PasswordField';
import { Checkbox, Input } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { shelfApi } from '../api';
import { useShelfUploads } from '../ShelfUploads';
import type { Mail, SubmitForm } from './types';

export function MailForm({
  initial,
  busy,
  submit,
}: {
  initial: Mail;
  busy: boolean;
  submit: SubmitForm;
}) {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  const uploads = useShelfUploads();
  const [mail, setMail] = useState<Mail>(initial);
  return (
    <MotionDetails className="settings-disclosure">
      <summary>
        <span>
          {t('mailSettings')}
          <small>{t('mailHint')}</small>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <form
        className="shelf-form settings-mail-form settings-disclosure-body"
        onSubmit={(e) =>
          void submit(e, async () => {
            await shelfApi('/api/v1/settings/smtp', { method: 'PUT', body: JSON.stringify(mail) });
            uploads.notify(t('mailSaved'));
          })
        }
      >
        {(['host', 'port', 'user', 'pass', 'from'] as const).map((key) =>
          key === 'pass' ? (
            <PasswordField
              key={key}
              id="smtp-password"
              label={t('smtp_pass')}
              autoComplete="off"
              value={mail.pass ?? ''}
              disabled={busy}
              onChange={(event) => setMail((prev) => ({ ...prev, pass: event.target.value }))}
            />
          ) : key === 'port' ? (
            <NumberInput
              key={key}
              label={t(`smtp_${key}`)}
              autoComplete="off"
              value={mail[key] ?? ''}
              onValueChange={(value) => setMail((prev) => ({ ...prev, [key]: Number(value) }))}
            />
          ) : (
            <Input
              key={key}
              label={t(`smtp_${key}`)}
              autoComplete="off"
              value={mail[key] ?? ''}
              onValueChange={(value) => setMail((prev) => ({ ...prev, [key]: value }))}
            />
          ),
        )}
        <Checkbox
          className="check-row"
          isSelected={mail.secure}
          onValueChange={(secure) => setMail((prev) => ({ ...prev, secure }))}
        >
          {t('smtp_secure')}
        </Checkbox>
        <ActionButton disabled={busy} aria-busy={busy || undefined} primary type="submit">
          {busy && <LoadingMark size={18} />}
          {tc('save')}
        </ActionButton>
      </form>
    </MotionDetails>
  );
}
