'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionDetails } from '@/components/ui/MotionDetails';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { NumberInput } from '@/components/ui/NumberInput';
import { PasswordField } from '@/components/ui/PasswordField';
import { Checkbox, Input } from '@/components/ui/primitives';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { mailSender } from '@/lib/utils/validationPatterns';
import { shelfApi } from '../api';
import { useShelfUploads } from '../ShelfUploads';
import type { Mail, SubmitForm } from './types';
import { useMailTest } from './useMailTest';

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
  const [mail, setMail] = useState<Mail>(initial),
    [reviewed, setReviewed] = useState(false);
  const { testing, result, test, reset } = useMailTest();
  const change = (next: Partial<Mail>) => {
    reset();
    setMail((prev) => ({ ...prev, ...next }));
  };
  const hasHost = !!mail.host?.trim();
  // Without a host, email is off and needs no sender.
  const senderIssue = hasHost && !mailSender(mail) ? t('mailSenderInvalid') : '';
  const locked = busy || testing;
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
          void submit(
            e,
            async () => {
              await shelfApi('/api/v1/settings/smtp', {
                method: 'PUT',
                body: JSON.stringify(mail),
              });
              uploads.notify(t('mailSaved'));
            },
            (): Record<string, string> => {
              setReviewed(true);
              return senderIssue ? { from: senderIssue } : {};
            },
          )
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
              onChange={(event) => change({ pass: event.target.value })}
            />
          ) : key === 'port' ? (
            <NumberInput
              key={key}
              label={t(`smtp_${key}`)}
              autoComplete="off"
              value={mail[key] ?? ''}
              onValueChange={(value) => change({ [key]: Number(value) })}
            />
          ) : (
            <Input
              key={key}
              label={t(`smtp_${key}`)}
              autoComplete="off"
              value={mail[key] ?? ''}
              errorMessage={key === 'from' && reviewed ? senderIssue : undefined}
              isInvalid={key === 'from' && reviewed && !!senderIssue}
              onValueChange={(value) => change({ [key]: value })}
            />
          ),
        )}
        <Checkbox
          className="check-row"
          isSelected={mail.secure}
          onValueChange={(secure) => change({ secure })}
        >
          {t('smtp_secure')}
        </Checkbox>
        <div role="status">
          <MotionPresence present={!!result}>
            <p className="settings-mail-status" data-state={result?.state}>
              {result?.text}
            </p>
          </MotionPresence>
        </div>
        <div className="dialog-actions">
          <ActionButton
            disabled={busy || !hasHost}
            // Not `disabled` while sending, which would drop the keyboard focus.
            aria-disabled={testing || undefined}
            aria-busy={testing || undefined}
            type="button"
            onClick={() => {
              setReviewed(true);
              if (!senderIssue && !testing) void test(mail);
            }}
          >
            {testing && <LoadingMark size={18} />}
            {t('mailTest')}
          </ActionButton>
          <ActionButton disabled={locked} aria-busy={busy || undefined} primary type="submit">
            {busy && <LoadingMark size={18} />}
            {tc('save')}
          </ActionButton>
        </div>
      </form>
    </MotionDetails>
  );
}
