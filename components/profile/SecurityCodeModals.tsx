'use client';

import type React from 'react';
import { useTranslations } from 'next-intl';

import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from '@/components/ui/primitives';
import EnhancedInput from '@/components/ui/EnhancedInput';
import { PasswordField } from '@/components/ui/PasswordField';
import type { SecuritySettingsState } from '@/components/profile/useSecuritySettings';

/** Asks for a code from the authenticator app before going ahead. */
function CodeModal({
  modal,
  title,
  hint,
  action,
  color,
  code,
  onCode,
  error,
  onError,
  submitting,
  onConfirm,
}: {
  modal: SecuritySettingsState['disableModal'];
  title: string;
  hint: string;
  action: string;
  color: 'primary' | 'danger';
  code: string;
  onCode: (code: string) => void;
  error: string;
  onError: (error: string) => void;
  submitting: boolean;
  onConfirm: () => Promise<void>;
}) {
  const t = useTranslations('security');
  const tc = useTranslations('common');
  return (
    <Modal
      mobilePresentation="sheet"
      isOpen={modal.isOpen}
      onOpenChange={modal.onOpenChange}
      size="sm"
    >
      <ModalContent>
        <ModalHeader>{title}</ModalHeader>
        <ModalBody>
          <p className="text-sm text-foreground/70 mb-2">{hint}</p>
          <EnhancedInput
            size="md"
            placeholder={t('enterSixDigitCode')}
            value={code}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
              onCode(event.target.value);
              if (error) onError('');
            }}
            isInvalid={!!error}
            errorMessage={error}
            autoFocus
          />
        </ModalBody>
        <ModalFooter>
          <Button onPress={modal.onClose}>{tc('cancel')}</Button>
          <Button
            color={color}
            isLoading={submitting}
            isDisabled={code.length !== 6}
            onPress={onConfirm}
          >
            {action}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export function SecurityCodeModals({ state }: { state: SecuritySettingsState }) {
  const t = useTranslations('security');
  const tc = useTranslations('common');
  const ts = useTranslations('shelf');

  return (
    <>
      <CodeModal
        modal={state.regenModal}
        title={t('regenerateCodes')}
        hint={t('regenerateCodesDesc')}
        action={tc('create')}
        color="primary"
        code={state.regenTotpCode}
        onCode={state.setRegenTotpCode}
        error={state.regenError}
        onError={state.setRegenError}
        submitting={state.regenSubmitting}
        onConfirm={state.handleRegenerateCodes}
      />

      <CodeModal
        modal={state.disableModal}
        title={t('disableTotp')}
        hint={t('enterCodeToConfirm')}
        action={tc('disable')}
        color="danger"
        code={state.disableCode}
        onCode={state.setDisableCode}
        error={state.disableError}
        onError={state.setDisableError}
        submitting={state.disableSubmitting}
        onConfirm={state.handleDisableTotp}
      />

      <Modal
        mobilePresentation="sheet"
        isOpen={state.passkeyModal.isOpen}
        onOpenChange={state.passkeyModal.onOpenChange}
        size="sm"
      >
        <ModalContent>
          <ModalHeader>{t('addPasskeyTitle')}</ModalHeader>
          <ModalBody>
            <p className="text-sm text-foreground/70 mb-2">{t('passkeyNameDesc')}</p>
            <EnhancedInput
              size="md"
              placeholder={t('passkeyNamePlaceholder')}
              value={state.passkeyName}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                state.setPasskeyName(event.target.value)
              }
              autoFocus
            />
            <div className="mt-2">
              <PasswordField
                label={ts('currentPassword')}
                autoComplete="current-password"
                required
                disabled={state.passkeySubmitting}
                value={state.passkeyPassword}
                error={state.passkeyPasswordError}
                onChange={(event) => {
                  state.setPasskeyPassword(event.target.value);
                  if (state.passkeyPasswordError) state.setPasskeyPasswordError('');
                }}
              />
            </div>
          </ModalBody>
          <ModalFooter>
            <Button onPress={state.passkeyModal.onClose}>{tc('cancel')}</Button>
            <Button
              color="primary"
              isLoading={state.passkeySubmitting}
              isDisabled={!state.passkeyName.trim() || !state.passkeyPassword}
              onPress={state.handleAddPasskey}
            >
              {tc('add')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
