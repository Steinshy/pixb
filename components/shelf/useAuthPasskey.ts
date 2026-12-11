'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';

export type AuthBusy = 'password' | 'passkey' | null;

export function useAuthPasskey({
  setup,
  challenge,
  destination,
  setBusy,
  setError,
  bumpAttempt,
}: {
  setup: boolean;
  challenge: string;
  destination: string;
  setBusy: (busy: AuthBusy) => void;
  setError: (message: string) => void;
  bumpAttempt: () => void;
}) {
  const t = useTranslations('shelf'),
    router = useRouter();
  const [autofillAttempt, setAutofillAttempt] = useState(0);
  // Offer saved passkeys inside the login field's autofill menu. The pending request
  // stays silent until a passkey is picked; the explicit button aborts and re-arms it.
  useEffect(() => {
    if (setup || challenge) return;
    let active = true,
      chosen = false;
    (async () => {
      if (!(await browserSupportsWebAuthnAutofill())) return;
      const options = await fetch('/api/v1/sessions/passkey-options', { method: 'POST' });
      if (!options.ok) return;
      const optionsJSON = await options.json();
      if (!active) return;
      const response = await startAuthentication({ optionsJSON, useBrowserAutofill: true });
      chosen = true;
      setBusy('passkey');
      setError('');
      const result = await fetch('/api/v1/sessions/passkey-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response }),
      });
      if (!result.ok) throw new Error();
      router.replace(destination);
      router.refresh();
    })().catch(() => {
      // Aborts and unsupported setups stay quiet; only a picked passkey that fails is reported.
      if (!active || !chosen) return;
      setError(t('passkeyFailed'));
      setBusy(null);
      setAutofillAttempt((n) => n + 1);
    });
    return () => {
      active = false;
      if (!chosen) WebAuthnAbortService.cancelCeremony();
    };
  }, [setup, challenge, autofillAttempt, destination, router, t, setBusy, setError]);
  return async function passkey() {
    bumpAttempt();
    setBusy('passkey');
    setError('');
    try {
      const options = await fetch('/api/v1/sessions/passkey-options', { method: 'POST' });
      if (!options.ok) throw new Error();
      const response = await startAuthentication({ optionsJSON: await options.json() });
      const result = await fetch('/api/v1/sessions/passkey-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response }),
      });
      if (!result.ok) throw new Error();
      router.replace(destination);
      router.refresh();
    } catch {
      setError(t('passkeyFailed'));
      setAutofillAttempt((n) => n + 1);
    } finally {
      setBusy(null);
    }
  };
}
