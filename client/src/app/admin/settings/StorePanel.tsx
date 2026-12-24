import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BilingualInput } from '../../../components/admin/BilingualInput';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Input } from '../../../components/ui/input';
import { SettingsGroup, SettingsSection, type SettingsPanelProps } from './SettingsShared';

/**
 * Phase 05 §4/§8 — store information and contacts.
 *
 * The brand block is read-only here on purpose: store name, tagline, logo,
 * favicon and the social sharing image are authored once in Website Management
 * → Branding (the CMS `siteInfo` record), so this tab carries a pointer instead
 * of a second editor. Phone, e-mail, address and social profiles stay here.
 */
export function StorePanel({ form, saving }: SettingsPanelProps) {
  const { t } = useTranslation();
  const {
    register,
    formState: { errors },
  } = form;

  return (
    <SettingsSection
      disabled={saving}
      id="settings-store"
      title={t('admin.settings.sections.storeInfo')}
      description={t('admin.settings.tabs.storeHint')}
    >
      <SettingsGroup title={t('admin.settings.groups.brand')}>
        <p className="text-small text-ink-muted">{t('admin.settings.groups.brandHint')}</p>
        <Link
          to="/admin/website?tab=branding"
          className="inline-flex min-h-11 items-center font-semibold text-lime-700 underline"
        >
          {t('admin.website.tabs.branding')}
        </Link>
      </SettingsGroup>

      <SettingsGroup title={t('admin.settings.groups.contact')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FieldWrapper
            htmlFor="store-phone"
            label={t('admin.settings.fields.phone')}
            error={
              errors.contactPhone?.message
                ? t(errors.contactPhone.message)
                : undefined
            }
            required
          >
            <Input
              id="store-phone"
              type="tel"
              {...register('contactPhone')}
              className="font-sans tabular-nums"
            />
          </FieldWrapper>

          <FieldWrapper
            htmlFor="store-email"
            label={t('admin.settings.fields.email')}
            error={
              errors.contactEmail?.message
                ? t(errors.contactEmail.message)
                : undefined
            }
            required
          >
            <Input id="store-email" type="email" {...register('contactEmail')} />
          </FieldWrapper>
        </div>

        <BilingualInput
          idPrefix="store-address"
          labelHy={t('admin.settings.fields.addressHy')}
          labelRu={t('admin.settings.fields.addressRu')}
          registerHy={register('address.hy')}
          registerRu={register('address.ru')}
          errorHy={
            errors.address?.hy?.message
              ? t(errors.address.hy.message)
              : undefined
          }
          errorRu={
            errors.address?.ru?.message
              ? t(errors.address.ru.message)
              : undefined
          }
          required
        />

        {/* BUG-011: the hand-typed hy/ru hours block is gone. The schedule in the
            Communication tab is the single knob; the server regenerates the
            localized storefront text from it on every save. */}
      </SettingsGroup>

      <SettingsGroup title={t('admin.settings.sections.social')}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <FieldWrapper
            htmlFor="social-ig"
            label={t('adminWorkspace.socialLabels.instagram')}
            error={
              errors.socialLinks?.instagram?.message
                ? t(errors.socialLinks.instagram.message)
                : undefined
            }
          >
            <Input
              id="social-ig"
              type="url"
              placeholder="https://instagram.com/..."
              {...register('socialLinks.instagram')}
            />
          </FieldWrapper>
          <FieldWrapper
            htmlFor="social-fb"
            label={t('adminWorkspace.socialLabels.facebook')}
            error={
              errors.socialLinks?.facebook?.message
                ? t(errors.socialLinks.facebook.message)
                : undefined
            }
          >
            <Input
              id="social-fb"
              type="url"
              placeholder="https://facebook.com/..."
              {...register('socialLinks.facebook')}
            />
          </FieldWrapper>
          <FieldWrapper
            htmlFor="social-tg"
            label={t('adminWorkspace.socialLabels.telegram')}
            error={
              errors.socialLinks?.telegram?.message
                ? t(errors.socialLinks.telegram.message)
                : undefined
            }
          >
            <Input
              id="social-tg"
              type="url"
              placeholder="https://t.me/..."
              {...register('socialLinks.telegram')}
            />
          </FieldWrapper>
        </div>
      </SettingsGroup>
    </SettingsSection>
  );
}
