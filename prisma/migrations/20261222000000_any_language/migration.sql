-- The app decides which languages exist (i18n/config.ts), so adding one needs no migration. The
-- database only checks that the value looks like a language code: en, pt-BR, zh-Hant.
ALTER TABLE "users" DROP CONSTRAINT "users_locale_valid";
ALTER TABLE "users" ADD CONSTRAINT "users_locale_valid"
  CHECK ("locale" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$');
