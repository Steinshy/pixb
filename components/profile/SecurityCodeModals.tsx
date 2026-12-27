'use client';

import { useId, type ChangeEvent, type FormEvent } from 'react';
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
import { AccountUsername } from '@/components/ui/AccountUsername';
import { PasswordField } from '@/components/ui/PasswordField';
import type { SecuritySettingsState } from '@/components/profile/useSecuritySettings';

const submitWith = (action: () => Promise<void>) => (event: FormEvent) => {
  event.preventDefault();
  void action();
};

export function SecurityCodeModals({ state }: { state: SecuritySettingsState }) {
  const t = useTranslations('security');
  const tc = useTranslations('common');
  const ts = useTranslations('shelf');
  const regenFormId = useId(),
    passkeyFormId = useId();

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
            <form id={regenFormId} onSubmit={submitWith(state.handleRegenerateCodes)}>
              <AccountUsername />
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
            </form>
          </ModalBody>
          <ModalFooter>
            <Button onPress={state.regenModal.onClose}>{tc('cancel')}</Button>
            <Button
              color="primary"
              isLoading={state.regenSubmitting}
              type="submit"
              form={regenFormId}
            >
              {t('regenerateCodes')}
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
        <ModalContent>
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
            <form id={passkeyFormId} onSubmit={submitWith(state.handleAddPasskey)}>
              <AccountUsername />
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
            </form>
          </ModalBody>
          <ModalFooter>
            <Button onPress={state.passkeyModal.onClose}>{tc('cancel')}</Button>
            <Button
              color="primary"
              isLoading={state.passkeySubmitting}
              isDisabled={!state.passkeyName.trim() || !state.passkeyPassword}
              type="submit"
              form={passkeyFormId}
            >
              {tc('add')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
