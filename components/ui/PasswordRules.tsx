'use client';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import {
  passwordLength,
  PASSWORD_LOWERCASE_REGEX,
  PASSWORD_MIN,
  PASSWORD_SPECIAL_REGEX,
  PASSWORD_UPPERCASE_REGEX,
} from '@/lib/utils/validationPatterns';

/** The new-password rules on one line, each ticked as the password meets it. */
export function PasswordRules({ password }: { password: string }) {
  const t = useTranslations('common');
  const rules = [
    { key: 'passwordRuleLength', met: passwordLength(password) >= PASSWORD_MIN },
    { key: 'passwordRuleLowercase', met: PASSWORD_LOWERCASE_REGEX.test(password) },
    { key: 'passwordRuleUppercase', met: PASSWORD_UPPERCASE_REGEX.test(password) },
    { key: 'passwordRuleNumber', met: /\d/.test(password) },
    { key: 'passwordRuleSymbol', met: PASSWORD_SPECIAL_REGEX.test(password) },
  ];
  return (
    <>
      <p className="sr-only">
        {t('passwordRequirementsProgress', {
          met: rules.filter((rule) => rule.met).length,
          total: rules.length,
        })}
      </p>
      <ul className="password-rules">
        {rules.map(({ key, met }) => (
          <li key={key} data-met={met}>
            <span className="password-rule-mark" aria-hidden="true">
              {met && <Check size={13} />}
            </span>
            <span aria-hidden="true">{t(`${key}Short`, { min: PASSWORD_MIN })}</span>
            <span className="sr-only">{t(key, { min: PASSWORD_MIN })}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
