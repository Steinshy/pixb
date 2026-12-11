// Avatar upload hooks: user state, Uppy transport, file picking and Uppy event wiring.
import { useState, useRef, ChangeEvent, useContext, useEffect, useCallback } from 'react';
import Uppy, { UppyFile, Meta } from '@uppy/core';
import XHRUpload from '@uppy/xhr-upload';
import { useTranslations } from 'next-intl';
import userContext from '@/lib/contexts/UserContext';
import { showToast, uppyConfig } from '@/lib/utils/helpers';
import { getApiUrlWithPort } from '@/lib/utils/config';
import { getApiErrorMessage } from '@/lib/utils/apiErrorMessages';
import { AVATAR_MAX_BYTES } from '@/lib/utils/avatar';

export type AvatarUrls = { small: string; medium: string; large: string };

function useCurrentOriginForAvatar(url: string): string {
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.pathname.startsWith('/avatar/')) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Keep malformed response values for the existing validation/error path.
  }
  return url;
}

function normalizeAvatarUrls(avatar: AvatarUrls): AvatarUrls {
  return {
    small: useCurrentOriginForAvatar(avatar.small),
    medium: useCurrentOriginForAvatar(avatar.medium),
    large: useCurrentOriginForAvatar(avatar.large),
  };
}

// Custom hook for avatar management
export const useAvatarManager = () => {
  const userStore = useContext(userContext);
  const targetUser = userStore.data;
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const avatarSrc = targetUser?.attributes?.avatar?.large || undefined;

  const updateAvatar = useCallback(
    (newAvatar: AvatarUrls) => {
      if (userStore.data) {
        userStore.update({
          ...userStore.data,
          attributes: {
            ...userStore.data.attributes,
            avatar: newAvatar,
          },
        });
      }
    },
    [userStore],
  );

  const clearAvatar = useCallback(
    () => updateAvatar({ small: '', medium: '', large: '' }),
    [updateAvatar],
  );

  return {
    isUploading,
    setIsUploading,
    uploadProgress,
    setUploadProgress,
    avatarSrc,
    updateAvatar,
    clearAvatar,
    username: targetUser?.attributes?.username,
    hasUserData: !!userStore.data,
  };
};

// Custom hook for Uppy configuration
export const useUppyUploader = () => {
  const [uppy] = useState(() => {
    const instance = new Uppy<Meta, Record<string, never>>({
      ...uppyConfig,
      autoProceed: true,
      restrictions: {
        ...uppyConfig.restrictions,
        maxFileSize: AVATAR_MAX_BYTES,
        maxNumberOfFiles: 1,
      },
    });

    const baseUrl = getApiUrlWithPort();
    const endpoint = `${baseUrl}/user/update_profile_picture`;

    instance.use(XHRUpload, {
      endpoint,
      fieldName: 'user[avatar]',
      formData: true,
      bundle: false,
      withCredentials: true,
    });

    return instance;
  });

  return uppy;
};

// Custom hook for file handling
export const useFileHandler = (onTooLarge: () => void) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>): void => {
      const file = event.target.files?.[0];
      if (file && file.size <= AVATAR_MAX_BYTES) setSelectedFile(file);
      else if (file) onTooLarge();
      event.target.value = '';
    },
    [onTooLarge],
  );

  const triggerFileSelect = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  return { fileInputRef, handleFileChange, triggerFileSelect, selectedFile, setSelectedFile };
};

type UppyInstance = ReturnType<typeof useUppyUploader>;

// Mirrors Uppy upload events into the avatar state and toasts.
export const useAvatarUppyEvents = ({
  uppy,
  setIsUploading,
  setUploadProgress,
  updateAvatar,
}: {
  uppy: UppyInstance;
  setIsUploading: (value: boolean) => void;
  setUploadProgress: (value: number) => void;
  updateAvatar: (avatar: AvatarUrls) => void;
}) => {
  const t = useTranslations('profile');
  const tc = useTranslations('common');
  useEffect(() => {
    const handleFileAdded = () => {
      setIsUploading(true);
    };

    const handleProgress = (progress: number) => {
      setUploadProgress(progress);
    };

    const handleUploadSuccess = (
      file: UppyFile<Meta, Record<string, never>> | undefined,
      response: { body?: unknown },
    ) => {
      setIsUploading(false);
      setUploadProgress(0);

      if (
        response.body &&
        typeof response.body === 'object' &&
        response.body !== null &&
        'attributes' in response.body
      ) {
        const userData = response.body as {
          attributes?: { avatar?: { small: string; medium: string; large: string } };
        };
        const newAvatar = userData?.attributes?.avatar;
        if (newAvatar?.small && newAvatar.medium && newAvatar.large) {
          updateAvatar(normalizeAvatarUrls(newAvatar));
          showToast(t('avatarUpdated'), 'success');
        } else {
          showToast(t('avatarUpdateFailed'), 'danger');
        }
      } else {
        showToast(t('avatarUpdateFailed'), 'danger');
      }
    };

    const handleError = (error: { message: string }) => {
      console.error('[Avatar Upload] Error:', error);
      setIsUploading(false);
      setUploadProgress(0);
      showToast(
        error.message ? getApiErrorMessage(error.message, tc) : t('avatarUpdateFailed'),
        'danger',
      );
    };

    uppy.on('file-added', handleFileAdded);
    uppy.on('progress', handleProgress);
    uppy.on('upload-success', handleUploadSuccess);
    uppy.on('error', handleError);

    return () => {
      uppy.off('file-added', handleFileAdded);
      uppy.off('progress', handleProgress);
      uppy.off('upload-success', handleUploadSuccess);
      uppy.off('error', handleError);
    };
  }, [uppy, setIsUploading, setUploadProgress, updateAvatar, t, tc]);
};
