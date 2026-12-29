'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { WebAuthnErrorCode } from '@simplewebauthn/browser';

import { currentPasswordApi, ShelfApiError } from '@/components/shelf/api';
import { addToast, useDisclosure } from '@/components/ui/primitives';
import { getApiErrorMessage } from '@/lib/utils/apiErrorMessages';

export type PasskeyItem = {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
};

// The key itself can't do what a passkey needs: save it, check its owner or use a known kind of key.
// `code` comes from @simplewebauthn/browser, whose message is English and technical.
const UNUSABLE_KEY_CODES: ReadonlySet<string> = new Set<WebAuthnErrorCode>([
  'ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT',
  'ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT',
  'ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG',
]);

export function useSecuritySettings() {
  const t = useTranslations('security');
  const tc = useTranslations('common');
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpStatusError, setTotpStatusError] = useState(false);
  const [passkeysError, setPasskeysError] = useState(false);
  const [totpLoading, setTotpLoading] = useState(true);
  const [totpSecret, setTotpSecret] = useState('');
  const [totpUri, setTotpUri] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpSubmitting, setTotpSubmitting] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [disableCode, setDisableCode] = useState('');
  const [disableSubmitting, setDisableSubmitting] = useState(false);
  const [totpError, setTotpError] = useState('');
  const [disableError, setDisableError] = useState('');
  const [secretCopied, setSecretCopied] = useState(false);
  const secretCopiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [codesCopied, setCodesCopied] = useState(false);
  const codesCopiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [codesSaved, setCodesSaved] = useState(false);
  const [regenTotpCode, setRegenTotpCode] = useState('');
  const [regenSubmitting, setRegenSubmitting] = useState(false);
  const [regenError, setRegenError] = useState('');
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(true);
  const [passkeyName, setPasskeyName] = useState('');
  const [passkeyPassword, setPasskeyPassword] = useState('');
  const [passkeyPasswordError, setPasskeyPasswordError] = useState('');
  const [passkeySubmitting, setPasskeySubmitting] = useState(false);
  const cancelPasskey = useRef<(() => void) | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const setupModal = useDisclosure();
  const recoveryModal = useDisclosure();
  const disableModal = useDisclosure();
  const passkeyModal = useDisclosure();
  const regenModal = useDisclosure();

  const fetchTotpStatus = useCallback(async () => {
    setTotpLoading(true);
    setTotpStatusError(false);
    try {
      const res = await fetch('/api/v1/user/totp/status', { credentials: 'include' });
      if (!res.ok) throw new Error('Status unavailable');
      const data = await res.json();
      setTotpEnabled(data.enabled);
    } catch {
      setTotpStatusError(true);
    }
    setTotpLoading(false);
  }, []);

  const fetchPasskeys = useCallback(async () => {
    setPasskeysLoading(true);
    setPasskeysError(false);
    try {
      const res = await fetch('/api/v1/user/passkeys', { credentials: 'include' });
      if (!res.ok) throw new Error('Passkeys unavailable');
      const data = await res.json();
      setPasskeys(data.passkeys);
    } catch {
      setPasskeysError(true);
    }
    setPasskeysLoading(false);
  }, []);

  useEffect(() => {
    void fetchTotpStatus();
    void fetchPasskeys();
  }, [fetchTotpStatus, fetchPasskeys]);

  useEffect(() => {
    return () => {
      if (secretCopiedTimer.current) clearTimeout(secretCopiedTimer.current);
      if (codesCopiedTimer.current) clearTimeout(codesCopiedTimer.current);
    };
  }, []);

  const handleEnableTotp = useCallback(async () => {
    setTotpSubmitting(true);
    try {
      const res = await fetch('/api/v1/user/totp/enable', {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setTotpSecret(data.secret);
        setTotpUri(data.uri);
        setTotpCode('');
        setupModal.onOpen();
      } else {
        addToast({ title: t('failedStartSetup'), color: 'danger' });
      }
    } catch {
      addToast({ title: t('failedStartSetup'), color: 'danger' });
    }
    setTotpSubmitting(false);
  }, [setupModal, t]);

  const handleVerifyTotp = useCallback(async () => {
    setTotpSubmitting(true);
    try {
      const res = await fetch('/api/v1/user/totp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token: totpCode }),
      });
      if (res.ok) {
        const data = await res.json();
        setRecoveryCodes(data.recovery_codes);
        setTotpEnabled(true);
        setTotpError('');
        setCodesSaved(false);
        setupModal.onClose();
        recoveryModal.onOpen();
        addToast({ title: t('totpEnabledToast'), color: 'success' });
      } else {
        setTotpError(t('invalidCode'));
      }
    } catch {
      setTotpError(t('verificationFailed'));
    }
    setTotpSubmitting(false);
  }, [recoveryModal, setupModal, t, totpCode]);

  const handleDisableTotp = useCallback(async () => {
    setDisableSubmitting(true);
    try {
      const res = await fetch('/api/v1/user/totp/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token: disableCode }),
      });
      if (res.ok) {
        setTotpEnabled(false);
        setDisableCode('');
        setDisableError('');
        disableModal.onClose();
        addToast({ title: t('totpDisabledToast'), color: 'success' });
      } else {
        setDisableError(t('invalidCode'));
      }
    } catch {
      setDisableError(t('failedDisable2FA'));
    }
    setDisableSubmitting(false);
  }, [disableCode, disableModal, t]);

  const handleRegenerateCodes = useCallback(async () => {
    setRegenSubmitting(true);
    setRegenError('');
    try {
      const res = await fetch('/api/v1/user/totp/regenerate-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ totp_code: regenTotpCode }),
      });
      if (res.ok) {
        const data = await res.json();
        setRecoveryCodes(data.recovery_codes);
        setCodesSaved(false);
        setRegenTotpCode('');
        regenModal.onClose();
        recoveryModal.onOpen();
        addToast({ title: t('codesRegenerated'), color: 'success' });
      } else {
        const data = await res.json().catch(() => null);
        setRegenError(
          data?.message === '2FA is not enabled.'
            ? t('totpNotEnabled')
            : data?.message === 'Invalid code.'
              ? t('invalidCode')
              : getApiErrorMessage(
                  { message: data?.message, status: res.status },
                  tc,
                  'apiErrorRequestFailed',
                ),
        );
      }
    } catch {
      setRegenError(t('failedRegenerateCodes'));
    }
    setRegenSubmitting(false);
  }, [recoveryModal, regenModal, regenTotpCode, t, tc]);

  // Closing the dialog, in any way, gives up on the passkey being added.
  useEffect(() => {
    if (!passkeyModal.isOpen) return;
    return () => {
      cancelPasskey.current?.();
      setPasskeySubmitting(false);
    };
  }, [passkeyModal.isOpen]);

  const handleAddPasskey = useCallback(async () => {
    let cancelled = false;
    cancelPasskey.current = () => (cancelled = true);
    setPasskeySubmitting(true);
    try {
      const { startRegistration, WebAuthnAbortService } = await import('@simplewebauthn/browser');
      let options: Parameters<typeof startRegistration>[0]['optionsJSON'];
      try {
        options = await currentPasswordApi('/api/v1/user/passkeys/register-options', 'POST', {
          current_password: passkeyPassword,
        });
      } catch (error) {
        if (cancelled) return;
        // A wrong password, or too many of them, is said where it was typed.
        if (error instanceof ShelfApiError && (error.items || error.status === 429))
          setPasskeyPasswordError(getApiErrorMessage(error, tc));
        else addToast({ title: t('failedStartPasskey'), color: 'danger' });
        setPasskeySubmitting(false);
        return;
      }
      if (cancelled) return;
      cancelPasskey.current = () => {
        cancelled = true;
        WebAuthnAbortService.cancelCeremony();
      };
      const credential = await startRegistration({ optionsJSON: options });
      // A password manager can answer after it was told to stop.
      if (cancelled) return;
      const verifyRes = await fetch('/api/v1/user/passkeys/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: passkeyName.trim(), response: credential }),
      });

      if (verifyRes.ok) {
        addToast({ title: t('passkeyRegistered'), color: 'success' });
        if (!cancelled) {
          setPasskeyName('');
          setPasskeyPassword('');
          passkeyModal.onClose();
        }
        void fetchPasskeys();
      } else {
        addToast({ title: t('registrationFailed'), color: 'danger' });
      }
    } catch (error) {
      if (!cancelled && error instanceof Error && error.name !== 'AbortError') {
        const unusable = 'code' in error && UNUSABLE_KEY_CODES.has(String(error.code));
        addToast({ title: t(unusable ? 'passkeyUnusable' : 'passkeyRegFailed'), color: 'danger' });
      }
    }
    if (!cancelled) setPasskeySubmitting(false);
  }, [fetchPasskeys, passkeyModal, passkeyName, passkeyPassword, t, tc]);

  const openPasskeyModal = useCallback(() => {
    setPasskeyName('');
    setPasskeyPassword('');
    setPasskeyPasswordError('');
    passkeyModal.onOpen();
  }, [passkeyModal]);

  const handleDeletePasskey = useCallback(
    async (id: string) => {
      setDeletingId(id);
      try {
        const res = await fetch(`/api/v1/user/passkeys/${id}`, {
          method: 'DELETE',
          credentials: 'include',
        });
        // An earlier attempt or another session may have already removed the passkey.
        if (!res.ok && res.status !== 404) return false;
        setPasskeys((prev) => prev.filter((passkey) => passkey.id !== id));
        addToast({ title: t('passkeyDeleted'), color: 'success' });
        return true;
      } catch {
        return false;
      } finally {
        setDeletingId(null);
      }
    },
    [t],
  );

  const copySecret = useCallback(async () => {
    setSecretCopied(false);
    try {
      await navigator.clipboard.writeText(totpSecret);
      setSecretCopied(true);
      if (secretCopiedTimer.current) clearTimeout(secretCopiedTimer.current);
      secretCopiedTimer.current = setTimeout(() => setSecretCopied(false), 2000);
    } catch {
      addToast({ title: t('copyFailed'), color: 'danger' });
    }
  }, [totpSecret, t]);

  const copyRecoveryCodes = useCallback(async () => {
    setCodesCopied(false);
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCodesCopied(true);
      if (codesCopiedTimer.current) clearTimeout(codesCopiedTimer.current);
      codesCopiedTimer.current = setTimeout(() => setCodesCopied(false), 2000);
    } catch {
      addToast({ title: t('copyFailed'), color: 'danger' });
    }
  }, [recoveryCodes, t]);

  const downloadRecoveryCodes = useCallback(() => {
    const content = `${t('recoveryFileTitle')}\n${'='.repeat(30)}\n\n${recoveryCodes.join('\n')}\n\n${t('recoveryFileSingleUse')}\n${t('recoveryFileGenerated', { date: new Date().toISOString() })}\n`;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'pixb-recovery-codes.txt';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, [recoveryCodes, t]);

  const openRegenerateModal = useCallback(() => {
    setRegenTotpCode('');
    setRegenError('');
    regenModal.onOpen();
  }, [regenModal]);

  return {
    codesCopied,
    codesSaved,
    copyRecoveryCodes,
    copySecret,
    deletingId,
    disableCode,
    disableError,
    disableModal,
    disableSubmitting,
    downloadRecoveryCodes,
    handleAddPasskey,
    handleDeletePasskey,
    handleDisableTotp,
    handleEnableTotp,
    handleRegenerateCodes,
    handleVerifyTotp,
    isLoading: totpLoading || passkeysLoading,
    openPasskeyModal,
    openRegenerateModal,
    passkeyModal,
    passkeyName,
    passkeyPassword,
    passkeyPasswordError,
    passkeySubmitting,
    passkeys,
    passkeysError,
    totpStatusError,
    fetchPasskeys,
    fetchTotpStatus,
    recoveryCodes,
    recoveryModal,
    regenError,
    regenModal,
    regenSubmitting,
    regenTotpCode,
    secretCopied,
    setCodesSaved,
    setDisableCode,
    setDisableError,
    setPasskeyName,
    setPasskeyPassword,
    setPasskeyPasswordError,
    setRegenError,
    setRegenTotpCode,
    setTotpCode,
    setTotpError,
    setupModal,
    totpCode,
    totpEnabled,
    totpError,
    totpSecret,
    totpSubmitting,
    totpUri,
  };
}

export type SecuritySettingsState = ReturnType<typeof useSecuritySettings>;
