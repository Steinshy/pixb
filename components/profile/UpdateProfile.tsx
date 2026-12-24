/**
 * UpdateProfile component for managing user profile information.
 */

'use client';

// React
import { useContext, FC, JSX } from 'react';

// Third-party
import { Formik, Form, Field } from 'formik';
import * as yup from 'yup';

// PixB UI
import { Button } from '@/components/ui/primitives';

// i18n
import { useTranslations } from 'next-intl';

// Components
import EnhancedInput from '@/components/ui/EnhancedInput';
import { MotionPresence } from '@/components/ui/MotionPresence';
import { PasswordField } from '@/components/ui/PasswordField';

// Context
import userContext from '@/lib/contexts/UserContext';

// API
import { currentPasswordApi } from '@/components/shelf/api';

// Utils
import { showToast } from '@/lib/utils/helpers';
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/utils/apiErrorMessages';
import {
  EMAIL_REGEX,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_REGEX,
} from '@/lib/utils/validationPatterns';

// Icons
import { Mail, User } from 'lucide-react';

// Types
import { profileFormType, UserResponseType } from '@/types';

const UpdateProfile: FC = (): JSX.Element | null => {
  const tp = useTranslations('profile');
  const tc = useTranslations('common');
  const ts = useTranslations('shelf');
  const tv = useTranslations('validation');
  const userStore = useContext(userContext);
  if (!userStore.data) return null;
  const {
    data: {
      attributes: { username, email },
    },
  } = userStore;

  // A new address could receive a password reset, so the server asks for the password with it.
  const changesEmail = (next = '') => next.trim().toLowerCase() !== email.toLowerCase();

  const profileSchema = yup.object().shape({
    username: yup
      .string()
      .trim()
      .required(tv('usernameRequired'))
      .min(USERNAME_MIN, tv('usernameMin', { min: USERNAME_MIN }))
      .max(USERNAME_MAX, tv('usernameMax', { max: USERNAME_MAX }))
      .matches(USERNAME_REGEX, tv('usernameFormat')),
    email: yup
      .string()
      .trim()
      .required(tv('emailRequired'))
      .matches(EMAIL_REGEX, tv('invalidEmail')),
    current_password: yup.string().when('email', {
      is: changesEmail,
      then: (field) => field.required(tc('fieldValidation.current_password.required')),
    }),
  });

  return (
    <Formik
      initialValues={{ username, email, current_password: '' }}
      validationSchema={profileSchema}
      validateOnChange={false}
      validateOnBlur={false}
      onSubmit={async (
        values: profileFormType,
        { setSubmitting, setFieldError, setFieldValue },
      ): Promise<void> => {
        try {
          const data = await currentPasswordApi<UserResponseType>('/api/v1/user', 'PATCH', {
            user: { username: values.username.trim(), email: values.email.trim() },
            ...(changesEmail(values.email) ? { current_password: values.current_password } : {}),
          });
          userStore.update(data);
          void setFieldValue('current_password', '');
          showToast(tp('profileUpdated'), 'success');
        } catch (error) {
          const fields = getApiFieldErrors(error, tc);
          for (const [field, message] of Object.entries(fields)) setFieldError(field, message);
          if (!Object.keys(fields).length)
            showToast(getApiErrorMessage(error, tc, 'apiErrorRequestFailed'), 'danger');
        } finally {
          setSubmitting(false);
        }
      }}
    >
      {({ errors, isSubmitting, values, handleChange }): JSX.Element => (
        <Form className="settings-profile-form">
          <div className="settings-profile-field">
            <label className="settings-input-label" htmlFor="username">
              {tp('usernamePlaceholder')}
            </label>
            <Field
              startContent={<User size={16} className="shrink-0" />}
              aria-label={tp('usernamePlaceholder')}
              id="username"
              name="username"
              placeholder={tp('usernamePlaceholder')}
              type="text"
              as={EnhancedInput}
              isDisabled={isSubmitting}
              isInvalid={errors.username}
              errorMessage={errors.username}
            />
          </div>
          <div className="settings-profile-email">
            <div className="settings-profile-field">
              <label className="settings-input-label" htmlFor="email">
                {tp('emailLabel')}
              </label>
              <Field
                startContent={<Mail size={16} className="shrink-0" />}
                aria-label={tp('emailLabel')}
                id="email"
                name="email"
                placeholder={tp('emailPlaceholder')}
                type="email"
                as={EnhancedInput}
                isDisabled={isSubmitting}
                isInvalid={errors.email}
                errorMessage={errors.email}
              />
            </div>
            <MotionPresence present={changesEmail(values.email)}>
              <PasswordField
                id="profile-email-password"
                name="current_password"
                label={ts('currentPassword')}
                autoComplete="current-password"
                required
                disabled={isSubmitting}
                value={values.current_password}
                error={errors.current_password}
                onChange={handleChange}
              />
            </MotionPresence>
          </div>

          <div className="settings-form-actions">
            <Button
              isLoading={isSubmitting}
              isDisabled={isSubmitting}
              type="submit"
              color="primary"
            >
              {isSubmitting ? tp('saving') : tc('save')}
            </Button>
          </div>
        </Form>
      )}
    </Formik>
  );
};

export default UpdateProfile;
