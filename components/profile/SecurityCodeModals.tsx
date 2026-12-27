'use client';

import type { ChangeEvent, RefObject } from 'react';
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

export function SecurityCodeModals({
  state,
  disabledReturnFocusRef,
}: {
  state: SecuritySettingsState;
  /** The button that takes the place of "Disable" once two-factor authentication is off. */
  disabledReturnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('security');
  const tc = useTranslations('common');
  const ts = useTranslations('shelf');

  return (
    <>
      <Modal
        mobilePresentation="sheet"
        isOpen={state.regenModal.isOpen}
        onOpenChange={state.regenModal.onOpenChange}
        size="sm"
      >
        <ModalContent>
          <ModalHeader>{t('regenerateCodes')}</ModalHeader>
          <ModalBody>
            <p className="text-sm text-foreground/70 mb-2">{t('regenerateCodesDesc')}</p>
            <PasswordField
              id="regenerate-password"
              label={t('enterPassword')}
              autoComplete="current-password"
              disabled={state.regenSubmitting}
              value={state.regenPassword}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                state.setRegenPassword(event.target.value);
                if (state.regenError) state.setRegenError('');
              }}
            />
            <p className="text-sm text-foreground/70 text-center my-1">{tc('or')}</p>
            <EnhancedInput
              size="md"
              placeholder={t('enterSixDigitCode')}
              value={state.regenTotpCode}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                state.setRegenTotpCode(event.target.value);
                if (state.regenError) state.setRegenError('');
              }}
              isInvalid={!!state.regenError}
              errorMessage={state.regenError}
            />
          </ModalBody>
          <ModalFooter>
            <Button onPress={state.regenModal.onClose}>{tc('cancel')}</Button>
            <Button
              color="primary"
              isLoading={state.regenSubmitting}
              onPress={state.handleRegenerateCodes}
            >
              {t('regenerate')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Modal
        mobilePresentation="sheet"
        isOpen={state.disableModal.isOpen}
        onOpenChange={state.disableModal.onOpenChange}
        size="sm"
      >
        <ModalContent returnFocusTo={disabledReturnFocusRef}>
          <ModalHeader>{t('disableTotp')}</ModalHeader>
          <ModalBody>
            <p className="text-sm text-foreground/70 mb-2">{t('enterCodeToConfirm')}</p>
            <EnhancedInput
              size="md"
              placeholder={t('enterSixDigitCode')}
              value={state.disableCode}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                state.setDisableCode(event.target.value);
                if (state.disableError) state.setDisableError('');
              }}
              isInvalid={!!state.disableError}
              errorMessage={state.disableError}
              autoFocus
            />
          </ModalBody>
          <ModalFooter>
            <Button onPress={state.disableModal.onClose}>{tc('cancel')}</Button>
            <Button
              color="danger"
              isLoading={state.disableSubmitting}
              isDisabled={state.disableCode.length !== 6}
              onPress={state.handleDisableTotp}
            >
              {tc('disable')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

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
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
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
