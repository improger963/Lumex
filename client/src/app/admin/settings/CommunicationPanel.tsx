import { useTranslation } from 'react-i18next';
import { BilingualInput } from '../../../components/admin/BilingualInput';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Checkbox } from '../../../components/ui/checkbox';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Switch } from '../../../components/ui/switch';
import { SettingsGroup, SettingsSection, type SettingsPanelProps } from './SettingsShared';

/**
 * Phase 05 §8 — communication channels, the default greeting and the working
 * schedule. BUG-011 keeps this the only hours authority: the localized storefront
 * text (`workingHours`) is regenerated server-side from this schedule, so no
 * second copy of it is editable anywhere.
 */
export function CommunicationPanel({ form, saving }: SettingsPanelProps) {
  const { t } = useTranslation();
  const { register, watch, setValue, formState: { errors } } = form;

  return (
    <SettingsSection
      disabled={saving}
      id="settings-communication"
      title={t('comm.settings.title')}
      description={t('admin.settings.tabs.communicationHint')}
    >
      <SettingsGroup title={t('admin.settings.groups.channels')}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="comm-tg-enabled" className="font-semibold text-ink">
                {t('comm.settings.telegramEnabled')}
              </Label>
              <Switch
                id="comm-tg-enabled"
                data-testid="settings-telegram-enabled"
                checked={Boolean(watch('communication.telegram.enabled'))}
                onCheckedChange={(val) =>
                  setValue('communication.telegram.enabled', Boolean(val), { shouldDirty: true })
                }
              />
            </div>
            <FieldWrapper
              htmlFor="comm-tg-username"
              label={t('comm.settings.telegramUsername')}
            >
              <Input
                id="comm-tg-username"
                data-testid="settings-telegram-username"
                placeholder="lumex_am"
                {...register('communication.telegram.username')}
              />
            </FieldWrapper>
          </div>

          <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="comm-viber-enabled" className="font-semibold text-ink">
                {t('comm.settings.viberEnabled')}
              </Label>
              <Switch
                id="comm-viber-enabled"
                data-testid="settings-viber-enabled"
                checked={Boolean(watch('communication.viber.enabled'))}
                onCheckedChange={(val) =>
                  setValue('communication.viber.enabled', Boolean(val), { shouldDirty: true })
                }
              />
            </div>
            <FieldWrapper htmlFor="comm-viber-number" label={t('comm.settings.viberNumber')}>
              <Input
                id="comm-viber-number"
                data-testid="settings-viber-number"
                placeholder="+37410554433"
                className="font-sans tabular-nums"
                {...register('communication.viber.number')}
              />
            </FieldWrapper>
          </div>

          <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="comm-wa-enabled" className="font-semibold text-ink">
                {t('comm.settings.whatsappEnabled')}
              </Label>
              <Switch
                id="comm-wa-enabled"
                data-testid="settings-whatsapp-enabled"
                checked={Boolean(watch('communication.whatsapp.enabled'))}
                onCheckedChange={(val) =>
                  setValue('communication.whatsapp.enabled', Boolean(val), { shouldDirty: true })
                }
              />
            </div>
            <FieldWrapper htmlFor="comm-wa-number" label={t('comm.settings.whatsappNumber')}>
              <Input
                id="comm-wa-number"
                data-testid="settings-whatsapp-number"
                placeholder="+37410554433"
                className="font-sans tabular-nums"
                {...register('communication.whatsapp.number')}
              />
            </FieldWrapper>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('admin.settings.groups.options')}>
        <BilingualInput
          idPrefix="comm-greeting"
          labelHy={t('comm.settings.greetingHy')}
          labelRu={t('comm.settings.greetingRu')}
          registerHy={register('communication.defaultGreeting.hy')}
          registerRu={register('communication.defaultGreeting.ru')}
        />
      </SettingsGroup>

      <SettingsGroup title={t('admin.settings.groups.schedule')}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FieldWrapper
            htmlFor="comm-hours-start"
            label={t('comm.settings.hoursStart')}
            error={
              errors.communication?.businessHours?.start?.message
                ? t(errors.communication.businessHours.start.message)
                : undefined
            }
          >
            <Input
              id="comm-hours-start"
              placeholder="09:00"
              className="font-sans tabular-nums"
              {...register('communication.businessHours.start')}
            />
          </FieldWrapper>
          <FieldWrapper
            htmlFor="comm-hours-end"
            label={t('comm.settings.hoursEnd')}
            error={
              errors.communication?.businessHours?.end?.message
                ? t(errors.communication.businessHours.end.message)
                : undefined
            }
          >
            <Input
              id="comm-hours-end"
              placeholder="19:00"
              className="font-sans tabular-nums"
              {...register('communication.businessHours.end')}
            />
          </FieldWrapper>
          <FieldWrapper htmlFor="comm-timezone" label={t('comm.settings.timezone')}>
            <Input
              id="comm-timezone"
              placeholder="Asia/Yerevan"
              className="font-sans tabular-nums"
              {...register('communication.businessHours.timezone')}
            />
          </FieldWrapper>
        </div>

        <div className="space-y-2">
          <Label className="text-caption text-ink-muted">{t('comm.settings.workDays')}</Label>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 0].map((dayNum) => {
              const days = watch('communication.businessHours.workDays') ?? [1, 2, 3, 4, 5, 6];
              const checked = days.includes(dayNum);
              const toggleDay = (nextVal: boolean) => {
                const set = new Set<number>(days);
                if (nextVal) set.add(dayNum);
                else if (set.size > 1) set.delete(dayNum);
                setValue('communication.businessHours.workDays', Array.from(set), {
                  shouldDirty: true,
                });
              };
              return (
                <label
                  key={dayNum}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface-muted px-3 py-2 text-caption font-medium text-ink"
                >
                  <Checkbox checked={checked} onCheckedChange={(v) => toggleDay(Boolean(v))} />
                  <span>{t(`comm.settings.days.d${dayNum}`)}</span>
                </label>
              );
            })}
          </div>
        </div>
      </SettingsGroup>
    </SettingsSection>
  );
}
