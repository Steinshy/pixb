'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowUpRight } from 'lucide-react';
import { LoadingMark } from '@/components/ui/LoadingMark';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { NumberInput } from '@/components/ui/NumberInput';
import { Checkbox, Input } from '@/components/ui/primitives';
import { RadioOption } from '@/components/ui/RadioOption';
import { ActionButton } from '@/components/ui/ShelfButtons';
import { shelfApi } from '../api';
import { useShelfUploads } from '../ShelfUploads';
import { ImmichAddress } from './ImmichAddress';
import { MailForm } from './MailForm';
import type { InstanceData, InstanceResponse, SubmitForm } from './types';
import { useImmichCheck } from './useImmichCheck';

export function InstanceSection({
  data,
  busy,
  submit,
}: {
  data: InstanceData;
  busy: boolean;
  submit: SubmitForm;
}) {
  const t = useTranslations('shelf'),
    tc = useTranslations('common'),
    router = useRouter(),
    uploads = useShelfUploads();
  const { settings } = data;
  const installationAddress = settings.installationUrl;
  const [customAddress, setCustomAddress] = useState(settings.publicUrlOverride ?? ''),
    [useCustomAddress, setUseCustomAddress] = useState(Boolean(settings.publicUrlOverride)),
    [uploadLimit, setUploadLimit] = useState(
      settings.maxUploadSize > 0 ? String(settings.maxUploadSize) : '',
    ),
    [hasUploadLimit, setHasUploadLimit] = useState(settings.maxUploadSize > 0),
    [immichUrl, setImmichUrl] = useState(settings.immichUrl ?? '');
  const [saved, setSaved] = useState(settings);
  const next = {
    publicUrl: useCustomAddress ? customAddress.trim() : '',
    maxUploadSize: hasUploadLimit ? Number(uploadLimit) : 0,
    immichUrl: immichUrl.trim(),
  };
  const newImmich = next.immichUrl !== (saved.immichUrl ?? '');
  const immich = useImmichCheck(immichUrl, newImmich);
  // A new Immich address has to answer first; an old one that is off holds nothing else back.
  const canSave = newImmich
    ? !next.immichUrl || immich.found
    : next.publicUrl !== (saved.publicUrlOverride ?? '') ||
      next.maxUploadSize !== saved.maxUploadSize;
  const saveInstance = async () => {
    const answer = await shelfApi<InstanceResponse>('/api/v1/instance', {
      method: 'PATCH',
      body: JSON.stringify({ settings: next }),
    }).catch(immich.refused);
    if (!answer) return;
    const { settings: kept } = answer;
    setSaved(kept);
    if (kept.publicUrlOverride) setCustomAddress(kept.publicUrlOverride);
    setImmichUrl(kept.immichUrl ?? '');
    uploads.notify(t('profileSaved'));
    router.refresh();
  };
  return (
    <div className="settings-list">
      <form
        className="shelf-form settings-instance-form"
        onSubmit={(e) => void submit(e, saveInstance)}
      >
        <fieldset className="settings-instance-row" disabled={busy}>
          <legend className="sr-only">{t('generatedLinkAddress')}</legend>
          <div className="settings-instance-copy">
            <h3 aria-hidden="true">{t('generatedLinkAddress')}</h3>
            <p id="instance-address-hint">{t('generatedLinkAddressHint')}</p>
          </div>
          <div className="settings-instance-controls">
            <RadioOption
              name="addressMode"
              checked={!useCustomAddress}
              onChange={() => setUseCustomAddress(false)}
              aria-describedby="instance-address-hint"
            >
              {t('useInstallationAddress')}
            </RadioOption>
            <MotionPresence present={!useCustomAddress}>
              <div className="settings-instance-detail">
                {installationAddress ? (
                  <a
                    href={installationAddress}
                    target="_blank"
                    rel="noreferrer"
                    title={tc('openInNewTab')}
                  >
                    {installationAddress}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                ) : (
                  t('noInstallationAddress')
                )}
              </div>
            </MotionPresence>
            <RadioOption
              name="addressMode"
              checked={useCustomAddress}
              onChange={() => setUseCustomAddress(true)}
              aria-describedby="instance-address-hint"
            >
              {t('useCustomAddress')}
            </RadioOption>
            <fieldset className="settings-instance-reveal" disabled={!useCustomAddress}>
              <MotionPresence present={useCustomAddress}>
                <Input
                  className="settings-instance-address-input"
                  type="text"
                  aria-label={t('publicUrl')}
                  inputMode="url"
                  autoComplete="url"
                  maxLength={2000}
                  required
                  pattern={'.*\\S.*'}
                  value={customAddress}
                  onValueChange={setCustomAddress}
                />
              </MotionPresence>
            </fieldset>
          </div>
        </fieldset>
        <fieldset className="settings-instance-row" disabled={busy}>
          <legend className="sr-only">{t('perFileUploadLimit')}</legend>
          <div className="settings-instance-copy">
            <h3 aria-hidden="true">{t('perFileUploadLimit')}</h3>
            <p id="instance-upload-hint">{t('perFileUploadLimitHint')}</p>
          </div>
          <div className="settings-instance-controls">
            <Checkbox
              className="settings-instance-option"
              classNames={{ wrapper: 'shrink-0' }}
              isSelected={hasUploadLimit}
              onValueChange={setHasUploadLimit}
              isDisabled={busy}
              aria-describedby="instance-upload-hint"
            >
              {t('setUploadLimit')}
            </Checkbox>
            <fieldset className="settings-instance-reveal" disabled={!hasUploadLimit}>
              <MotionPresence present={hasUploadLimit}>
                <div className="settings-instance-detail">
                  <span id="instance-upload-size-label">{t('maxUploadSize')}</span>
                  <div className="settings-instance-size">
                    <NumberInput
                      min={1}
                      max={Number.MAX_SAFE_INTEGER}
                      step={1}
                      required
                      value={uploadLimit}
                      aria-labelledby="instance-upload-size-label"
                      aria-describedby="instance-upload-unit"
                      onValueChange={setUploadLimit}
                    />
                    <span id="instance-upload-unit">{t('uploadSizeUnit')}</span>
                  </div>
                </div>
              </MotionPresence>
            </fieldset>
            <MotionPresence present={!hasUploadLimit}>
              <p className="settings-instance-detail">{t('unlimitedUploadSize')}</p>
            </MotionPresence>
          </div>
        </fieldset>
        <ImmichAddress
          value={immichUrl}
          onChange={setImmichUrl}
          isNew={newImmich}
          check={immich}
          busy={busy}
        />
        <ActionButton
          disabled={busy || !canSave}
          aria-busy={busy || undefined}
          primary
          type="submit"
        >
          {busy && <LoadingMark size={18} />}
          {tc('save')}
        </ActionButton>
      </form>
      <MailForm initial={data.mail} busy={busy} submit={submit} />
    </div>
  );
}
