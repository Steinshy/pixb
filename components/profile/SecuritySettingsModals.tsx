'use client';

import type React from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';

import {
  Button,
  Checkbox,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from '@/components/ui/primitives';
import EnhancedInput from '@/components/ui/EnhancedInput';
import { SecurityCodeModals } from '@/components/profile/SecurityCodeModals';
import type { SecuritySettingsState } from '@/components/profile/useSecuritySettings';

export function SecuritySettingsModals({
  state,
  recoveryReturnFocusRef,
  setupReturnFocusRef,
}: {
  state: SecuritySettingsState;
  recoveryReturnFocusRef?: React.RefObject<HTMLElement | null>;
  setupReturnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('security');
  const tc = useTranslations('common');

  return (
    <>
      <Modal
        mobilePresentation="sheet"
        isOpen={state.setupModal.isOpen}
        onOpenChange={state.setupModal.onOpenChange}
        size="md"
      >
        <ModalContent returnFocusTo={setupReturnFocusRef}>
          <ModalHeader>{t('setupTotp')}</ModalHeader>
          <ModalBody>
            <p className="text-sm text-foreground/70 mb-2">{t('scanQrCode')}</p>
            <div className="flex justify-center p-4 bg-white rounded-lg">
              <QRCodeSVG
                role="img"
                aria-label={t('totpQrCodeAlt')}
                value={state.totpUri}
                size={200}
                level="M"
                marginSize={4}
              />
            </div>
            <div className="mt-2">
              <p className="text-sm text-foreground/70 mb-1">{t('enterKeyManually')}</p>
              <div className="flex items-center gap-2 bg-content2 p-2 rounded">
                <code className="text-sm break-all select-all flex-1">{state.totpSecret}</code>
                <Button isIconOnly onPress={state.copySecret} aria-label={tc('copy')}>
                  {state.secretCopied ? <Check size={14} /> : <Copy size={14} />}
                </Button>
              </div>
            </div>
            <div className="mt-2">
              <EnhancedInput
                size="md"
                placeholder={t('enterSixDigitCode')}
                value={state.totpCode}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                  state.setTotpCode(event.target.value);
                  if (state.totpError) state.setTotpError('');
                }}
                isInvalid={!!state.totpError}
                errorMessage={state.totpError}
                autoFocus
              />
            </div>
          </ModalBody>
          <ModalFooter>
            <Button onPress={state.setupModal.onClose}>{tc('cancel')}</Button>
            <Button
              color="primary"
              isLoading={state.totpSubmitting}
              isDisabled={state.totpCode.length !== 6}
              onPress={state.handleVerifyTotp}
            >
              {t('verifyAndEnable')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Modal
        mobilePresentation="sheet"
        isOpen={state.recoveryModal.isOpen}
        size="md"
        isDismissable={false}
      >
        <ModalContent returnFocusTo={recoveryReturnFocusRef}>
          <ModalHeader hideCloseButton>{t('recoveryCodes')}</ModalHeader>
          <ModalBody>
            <p className="text-sm text-foreground/70 mb-2">{t('saveRecoveryCodes')}</p>
            <div className="bg-content2 p-4 rounded-lg">
              <div className="grid grid-cols-2 gap-2">
                {state.recoveryCodes.map((code, index) => (
                  <code key={index} className="text-sm font-mono">
                    {code}
                  </code>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 mt-2">
              <Button
                startContent={state.codesCopied ? <Check size={14} /> : <Copy size={14} />}
                onPress={state.copyRecoveryCodes}
              >
                {state.codesCopied ? tc('copied') : t('copyCodes')}
              </Button>
              <Button startContent={<Download size={14} />} onPress={state.downloadRecoveryCodes}>
                {t('downloadCodes')}
              </Button>
            </div>
            <Checkbox
              className="mt-2 align-top"
              isSelected={state.codesSaved}
              onValueChange={state.setCodesSaved}
            >
              <span className="text-sm">{t('codesSavedConfirm')}</span>
            </Checkbox>
          </ModalBody>
          <ModalFooter>
            <Button
              color="primary"
              isDisabled={!state.codesSaved}
              onPress={state.recoveryModal.onClose}
            >
              {tc('done')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
      <SecurityCodeModals state={state} disabledReturnFocusRef={setupReturnFocusRef} />
    </>
  );
}
