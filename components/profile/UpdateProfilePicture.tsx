/**
 * ProfilePicture component for managing user avatar uploads and display.
 */

'use client';

// React
import { FC, JSX, useEffect, useCallback } from 'react';

// PixB UI
import { Avatar, Button } from '@/components/ui/primitives';
import { LoadingMark } from '@/components/ui/LoadingMark';

// i18n
import { useTranslations } from 'next-intl';

// Icons
import { Trash2, UploadIcon } from 'lucide-react';

// Actions
import { removeProfilePicture } from '@/lib/actions/avatars';

// Utils
import { showToast } from '@/lib/utils/helpers';
import { AVATAR_IMAGE_TYPES } from '@/lib/utils/avatar';
import { getApiErrorMessage } from '@/lib/utils/apiErrorMessages';
import AvatarCropModal from '@/components/profile/AvatarCropModal';
import {
  useAvatarManager,
  useAvatarUppyEvents,
  useFileHandler,
  useUppyUploader,
} from '@/components/profile/useAvatarUpload';

const UpdateProfilePicture: FC = (): JSX.Element | null => {
  const t = useTranslations('profile');
  const tc = useTranslations('common');
  const {
    isUploading,
    setIsUploading,
    uploadProgress,
    setUploadProgress,
    avatarSrc,
    updateAvatar,
    clearAvatar,
    username,
    hasUserData,
  } = useAvatarManager();

  const uppy = useUppyUploader();
  const handleAvatarTooLarge = useCallback(() => showToast(t('avatarTooLarge'), 'danger'), [t]);
  const { fileInputRef, handleFileChange, triggerFileSelect, selectedFile, setSelectedFile } =
    useFileHandler(handleAvatarTooLarge);

  const handleCroppedAvatar = useCallback(
    (file: File) => {
      setSelectedFile(null);
      uppy.getFiles().forEach((existingFile) => uppy.removeFile(existingFile.id));
      uppy.addFile({ name: file.name, type: file.type, data: file });
    },
    [setSelectedFile, uppy],
  );

  // Remove avatar handler
  const handleRemoveAvatar = useCallback(async (): Promise<void> => {
    setIsUploading(true);
    try {
      const { error } = await removeProfilePicture();
      if (error) {
        showToast(getApiErrorMessage(error, tc), 'danger');
      } else {
        clearAvatar();
        showToast(t('avatarRemoved'), 'success');
      }
    } catch (error) {
      showToast(t('avatarRemoveFailed'), 'danger');
      console.log(error);
    } finally {
      setIsUploading(false);
    }
  }, [setIsUploading, clearAvatar, t, tc]);

  useAvatarUppyEvents({ uppy, setIsUploading, setUploadProgress, updateAvatar });

  // Cleanup Uppy instance on unmount to allow bfcache
  useEffect(() => {
    return () => {
      // Cancel all uploads and close connections
      uppy.cancelAll();
      // Close method exists but TypeScript types don't include it
      if ('close' in uppy && typeof uppy.close === 'function') {
        uppy.close();
      }
    };
  }, [uppy]);

  // Early return if no user data
  if (!hasUserData) return null;

  return (
    <div className="profile-picture">
      <div>
        <div className="relative">
          <Avatar
            isLoading={isUploading}
            className="relative min-w-0 p-0 w-30 h-30"
            color="default"
            name={username || t('profilePhoto')}
            size="lg"
            radius="sm"
            src={avatarSrc}
            spinner={
              <span
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background text-primary"
                role="status"
                aria-label={tc('loading')}
              >
                <LoadingMark size={32} />
                {uploadProgress > 0 && uploadProgress < 100 && (
                  <span className="text-sm">{uploadProgress}%</span>
                )}
              </span>
            }
          />
        </div>
      </div>
      <div className="profile-picture-details">
        <div className="profile-avatar-actions flex flex-row gap-2 items-center">
          {/* Upload Button */}
          <Button
            startContent={<UploadIcon size={16} />}
            isDisabled={isUploading}
            onPress={triggerFileSelect}
          >
            {t('uploadAvatar')}
          </Button>

          {/* Remove Button */}
          <Button
            startContent={<Trash2 size={16} />}
            isDisabled={isUploading || !avatarSrc}
            onPress={handleRemoveAvatar}
          >
            {t('removeAvatar')}
          </Button>

          <input
            type="file"
            accept={AVATAR_IMAGE_TYPES.join(', ')}
            ref={fileInputRef}
            onChange={handleFileChange}
            hidden
          />
        </div>
        <div className="flex flex-col gap-1 text-sm text-foreground/60">
          <div>{t('avatarFormats')}</div>
          <div>{t('avatarMaxSize')}</div>
        </div>
      </div>
      <AvatarCropModal
        file={selectedFile}
        onCancel={() => setSelectedFile(null)}
        onConfirm={handleCroppedAvatar}
      />
    </div>
  );
};

export default UpdateProfilePicture;
