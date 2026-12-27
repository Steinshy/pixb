/**
 * UpdatePassword component for managing user password changes.
 */

'use client';

// React
import { useContext, FC, JSX } from 'react';

// Third-party
import { Formik, Form } from 'formik';
import * as yup from 'yup';

// PixB UI
import { Button } from '@/components/ui/primitives';

// i18n
import { useTranslations } from 'next-intl';

// Components
import { AccountUsername } from '@/components/ui/AccountUsername';
import { PasswordField, PasswordFields } from '@/components/ui/PasswordField';

// Context
import userContext from '@/lib/contexts/UserContext';

// API
import { currentPasswordApi } from '@/components/shelf/api';

// Utils
import { showToast } from '@/lib/utils/helpers';
import { PASSWORD_MIN, PASSWORD_REGEX } from '@/lib/utils/validationPatterns';
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/utils/apiErrorMessages';

// Types
import { PasswordFormType, UserResponseType } from '@/types';

const UpdatePassword: FC = (): JSX.Element => {
  const tp = useTranslations('profile');
  const tc = useTranslations('common');
  const ts = useTranslations('shelf');
  const tv = useTranslations('validation');
  const userStore = useContext(userContext);

  const passwordSchema = yup.object().shape({
    current_password: yup.string().required(tc('fieldValidation.current_password.required')),
    password: yup
      .string()
      .required(tv('passwordRequired'))
      .matches(PASSWORD_REGEX, tv('passwordFormat', { min: PASSWORD_MIN })),
    password_confirmation: yup
      .string()
      .required(tv('passwordConfirmRequired'))
      .oneOf([yup.ref('password')], tv('passwordsMustMatch')),
  });

  return (
    <Formik
      initialValues={{
        current_password: '',
        password: '',
        password_confirmation: '',
      }}
      validationSchema={passwordSchema}
      validateOnChange={false}
      validateOnBlur={false}
      onSubmit={async (
        values: PasswordFormType,
        { setSubmitting, setFieldError, resetForm },
      ): Promise<void> => {
        try {
          const data = await currentPasswordApi<UserResponseType>(
            '/api/v1/user/password',
            'PATCH',
            values,
          );
          resetForm();
          userStore.update(data);
          showToast(tp('passwordUpdated'), 'success');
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
      {({ errors, isSubmitting, values, setValues, handleChange }): JSX.Element => (
        <Form className="grid gap-3">
          <AccountUsername />
          <PasswordField
            id="profile-current-password"
            name="current_password"
            label={ts('currentPassword')}
            autoComplete="current-password"
            required
            disabled={isSubmitting}
            value={values.current_password}
            error={errors.current_password}
            onChange={handleChange}
          />
          <PasswordFields
            idPrefix="profile"
            passwordLabel={tp('newPassword')}
            confirmationLabel={tp('confirmPasswordLabel')}
            confirmationAriaLabel={tp('newPasswordConfirmation')}
            values={values}
            onValuesChange={(next) => void setValues({ ...values, ...next })}
            disabled={isSubmitting}
            errors={errors}
          />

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

export default UpdatePassword;
