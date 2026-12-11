'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { UserRound } from 'lucide-react';
import { USERNAME_MIN, USERNAME_MAX } from '@/lib/utils/validationPatterns';
import { PasswordField, PasswordFields } from '@/components/ui/PasswordField';
import { TextButton } from '@/components/ui/ShelfButtons';
import { Input } from '@/components/ui/primitives';

export function AuthFields({
  setup,
  challenge,
  recovery,
  onToggleRecovery,
  emailConfigured,
  busy,
  fieldErrors,
  onPasswordValuesChange,
}: {
  setup: boolean;
  challenge: string;
  recovery: boolean;
  onToggleRecovery: () => void;
  emailConfigured: boolean;
  busy: boolean;
  fieldErrors: Record<string, string>;
  onPasswordValuesChange: () => void;
}) {
  const t = useTranslations('shelf');
  if (challenge) {
    return (
      <>
        <Input
          label={t(recovery ? 'recoveryCode' : 'twoFactor')}
          name="code"
          required
          autoComplete="one-time-code"
          inputMode={recovery ? 'text' : 'numeric'}
          autoFocus
        />
        <TextButton onClick={onToggleRecovery}>
          {t(recovery ? 'useAuthenticator' : 'useRecoveryCode')}
        </TextButton>
      </>
    );
  }
  return (
    <>
      {setup && (
        <Input
          className="auth-field"
          id="auth-username"
          label={t('username')}
          name="username"
          autoComplete="username"
          required
          minLength={USERNAME_MIN}
          maxLength={USERNAME_MAX}
          isInvalid={!!fieldErrors.username}
          aria-describedby={fieldErrors.username ? 'auth-username-error' : undefined}
        />
      )}
      {setup && fieldErrors.username && (
        <span className="form-field-error" id="auth-username-error">
          {fieldErrors.username}
        </span>
      )}
      <Input
        className="auth-field"
        id={setup ? 'auth-email' : 'auth-login'}
        label={t(setup ? 'email' : 'loginLabel')}
        name={setup ? 'email' : 'login'}
        type={setup ? 'email' : 'text'}
        autoComplete={setup ? 'email' : 'username webauthn'}
        required
        startContent={!setup ? <UserRound size={16} aria-hidden="true" /> : undefined}
        isInvalid={!!fieldErrors.email}
        aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
      />
      {fieldErrors.email && (
        <span className="form-field-error" id="auth-email-error">
          {fieldErrors.email}
        </span>
      )}
      {setup ? (
        <PasswordFields
          idPrefix="auth"
          passwordLabel={t('password')}
          confirmationLabel={t('confirmPassword')}
          errors={fieldErrors}
          disabled={busy}
          onValuesChange={onPasswordValuesChange}
        />
      ) : (
        <PasswordField
          id="auth-password"
          name="password"
          label={t('password')}
          autoComplete="current-password"
          disabled={busy}
          required
          error={fieldErrors.password}
          labelAction={
            emailConfigured ? (
              <Link className="text-button" href="/forgot-password">
                {t('recoverPassword')}
              </Link>
            ) : undefined
          }
        />
      )}
    </>
  );
}
