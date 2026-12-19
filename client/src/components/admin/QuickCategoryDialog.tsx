import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { categoryFormSchema, type CategoryFormValues } from '../../lib/validation';
import { mapCatalogConflict } from '../../lib/catalogConflicts';
import { slugify, getLocalized } from '../../lib/utils';
import { useAdminCreateCategory } from '../../hooks/admin/useAdminCategories';
import { useCategories } from '../../hooks/useCategories';
import { useUiStore } from '../../store/uiStore';
import { ApiError } from '../../services/types';
import { BilingualInput } from './BilingualInput';
import { FieldWrapper } from '../common/FieldWrapper';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

export function QuickCategoryDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang);
  const categories = useCategories();
  const create = useAdminCreateCategory();
  const { register, handleSubmit, setValue, getValues, setError, formState: { errors, isSubmitting } } = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema), defaultValues: { name: { hy: '', ru: '' }, slug: '', parentId: null, image: '' },
  });
  const saving = isSubmitting || create.isPending;
  return <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
    <DialogContent width="md">
      <form noValidate onSubmit={handleSubmit(async (values) => {
        try {
          const category = await create.mutateAsync(values);
          onCreated(category.id);
          onClose();
        } catch (error) {
          const mapped = mapCatalogConflict(error);
          if (mapped?.field) setError(mapped.field as 'slug', { message: mapped.messageKey });
          else toast.error(error instanceof ApiError ? error.message : t('common.error'));
        }
      })} className="flex min-h-0 flex-1 flex-col">
        <DialogHeader><DialogTitle>{t('adminV7.addCategory')}</DialogTitle></DialogHeader>
        <DialogBody>
        <BilingualInput idPrefix="quick-category-name" labelHy={t('admin.products.form.nameHy')} labelRu={t('admin.products.form.nameRu')} registerHy={register('name.hy')} registerRu={register('name.ru')} errorHy={errors.name?.hy?.message && t(errors.name.hy.message)} errorRu={errors.name?.ru?.message && t(errors.name.ru.message)} required />
        <FieldWrapper htmlFor="quick-category-slug" label={t('admin.products.form.slug')} error={errors.slug?.message && t(errors.slug.message)} required>
          <Input id="quick-category-slug" {...register('slug')} />
          <Button type="button" variant="ghost" onClick={() => setValue('slug', slugify(getValues('name.hy') || getValues('name.ru')), { shouldValidate: true })}>{t('admin.products.form.slugAuto')}</Button>
        </FieldWrapper>
        <FieldWrapper htmlFor="quick-category-parent" label={t('adminV7.parentCategory')}>
          <select id="quick-category-parent" {...register('parentId', { setValueAs: (value: string) => value || null })} className="h-11 w-full rounded-control border border-border-subtle bg-surface px-3">
            <option value="">{t('adminV7.noParent')}</option>
            {categories.data?.map((c) => <option key={c.id} value={c.id}>{getLocalized(c.name, lang)}</option>)}
          </select>
        </FieldWrapper>
        </DialogBody>
        <DialogFooter><Button type="button" variant="secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button><Button type="submit" loading={saving} disabled={saving}>{t('common.save')}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
