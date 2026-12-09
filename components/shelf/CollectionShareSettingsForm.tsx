'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, ModalFooter } from '@/components/ui/primitives';
import { MotionPresence } from '@/components/ui/MotionPresence';
import type { LibraryCollection } from '@/types/library';
import {
  resolveShareExpiration,
  type ExpirationChoice,
  type ExpirationUnit,
} from './CollectionShareExpirationField';
import { CollectionShareAccessSettings } from './CollectionShareAccessSettings';

export type ShareSettingsBody = {
  allowDownload: boolean;
  expiresAt: string | null;
  password?: string | null;
};

function validFutureExpiration(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || date.getTime() <= Date.now() ? null : date;
}

export function CollectionShareSettingsForm({
  collection,
  busy,
  onSave,
  onClose,
}: {
  collection: LibraryCollection;
  busy: boolean;
  onSave: (body: ShareSettingsBody) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTranslations('shelf');
  const tc = useTranslations('common');
  const currentExpiration = validFutureExpiration(collection.expiresAt);
  const [allowDownload, setAllowDownload] = useState(collection.allowDownload);
  const [password, setPassword] = useState('');
  const [passwordEnabled, setPasswordEnabled] = useState(collection.passwordProtected);
  const [expirationChoice, setExpirationChoice] = useState<ExpirationChoice>(() =>
    currentExpiration ? 'current' : 'never',
  );
  const [customExpirationAmount, setCustomExpirationAmount] = useState('1');
  const [customExpirationUnit, setCustomExpirationUnit] = useState<ExpirationUnit>('day');
  const [validationError, setValidationError] = useState('');

  async function save() {
    setValidationError('');
    if (
      passwordEnabled &&
      ((!collection.passwordProtected && !password) || password.length > 128)
    ) {
      setValidationError(t('collectionShareInvalidPassword'));
      return;
    }
    const expiresAt = resolveShareExpiration(
      expirationChoice,
      currentExpiration,
      customExpirationAmount,
      customExpirationUnit,
    );
    if (expiresAt === undefined) {
      setValidationError(t('collectionShareInvalidExpiration'));
      return;
    }
    const saved = await onSave({
      allowDownload,
      expiresAt: expiresAt?.toISOString() ?? null,
      ...(!passwordEnabled && collection.passwordProtected
        ? { password: null }
        : passwordEnabled && password
          ? { password }
          : {}),
    });
    if (saved) {
      setPassword('');
      if (expirationChoice !== 'never') setExpirationChoice('current');
    }
  }

  return (
    <div className="collection-share-settings-shell">
      <div className="collection-share-settings-scroll dialog-scroll-body">
        <div className="collection-share-form">
          <CollectionShareAccessSettings
            busy={busy}
            collectionPasswordProtected={collection.passwordProtected}
            allowDownload={allowDownload}
            passwordEnabled={passwordEnabled}
            password={password}
            currentExpiration={currentExpiration}
            expirationChoice={expirationChoice}
            customExpirationAmount={customExpirationAmount}
            customExpirationUnit={customExpirationUnit}
            onAllowDownloadChange={setAllowDownload}
            onPasswordEnabledChange={(selected) => {
              setPasswordEnabled(selected);
              if (!selected) setPassword('');
            }}
            onPasswordChange={setPassword}
            onExpirationChoiceChange={setExpirationChoice}
            onCustomExpirationAmountChange={setCustomExpirationAmount}
            onCustomExpirationUnitChange={setCustomExpirationUnit}
          />
          <MotionPresence present={Boolean(validationError)}>
            <p role="alert" className="form-field-error">
              {validationError}
            </p>
          </MotionPresence>
        </div>
      </div>
      <ModalFooter>
        <Button isDisabled={busy} onPress={onClose}>
          {tc('cancel')}
        </Button>
        <Button color="primary" isLoading={busy} onPress={() => void save()}>
          {tc('save')}
        </Button>
      </ModalFooter>
    </div>
  );
}
