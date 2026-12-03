# Cursor Pointer & Interactive Element Audit Notes

## 1. Global CSS Rules (`src/index.css`)
Added rules inside `@layer base`:
- `cursor: pointer` on enabled `button`, `[role="button"]`, `a[href]`, `label[for]`, `select`, `summary`, `[role="tab"]`, `[role="menuitem"]`, `[role="option"]`, `[role="switch"]`, `[role="checkbox"]`, and `[role="radio"]` (excluding `:disabled`, `[aria-disabled="true"]`, `[data-disabled]`, and `.disabled`).
- `cursor: not-allowed` on `:disabled` buttons/selects/inputs/textareas, `[aria-disabled="true"]`, `[data-disabled]`, `[data-disabled="true"]`, and `.disabled`.
- `cursor: text` preserved on enabled text-like inputs (`text`, `email`, `tel`, `password`, `search`, `number`, `date`, `url`), `textarea`, and `[contenteditable="true"]`, while disabled text inputs fall back to `cursor: not-allowed`.
- `cursor: pointer` on `checkbox`, `radio`, `range`, `color`, and `file` inputs (`cursor: not-allowed` when disabled).
- `cursor: default` on `a:not([href])`.

## 2. Per-Component Fixes
- `src/components/ui/button.tsx`: Replaced `disabled:pointer-events-none` with `cursor-pointer disabled:cursor-not-allowed aria-disabled:cursor-not-allowed`, scoped hover lift/shadow classes to `enabled:hover:*` (`disabled:hover:translate-y-0`), and blocked click navigation while showing `cursor-not-allowed` on disabled non-native renders (`<a>`/`<Link>`).
- `src/components/ui/dropdown-menu.tsx`: Replaced `cursor-default` with `cursor-pointer` and `data-disabled:pointer-events-none` with `data-disabled:cursor-not-allowed` across `DropdownMenuItem`, `DropdownMenuSubTrigger`, `DropdownMenuCheckboxItem`, and `DropdownMenuRadioItem`.
- `src/components/ui/select.tsx`: Added `cursor-pointer` on `SelectTrigger`, `SelectScrollUpButton`, `SelectScrollDownButton`, and `SelectItem`, and replaced `data-disabled:pointer-events-none` with `data-disabled:cursor-not-allowed`.
- `src/components/ui/tabs.tsx`: Added `cursor-pointer` and replaced `disabled:pointer-events-none` / `aria-disabled:pointer-events-none` with `disabled:cursor-not-allowed aria-disabled:cursor-not-allowed`.
- `src/components/ui/checkbox.tsx`, `src/components/ui/radio-group.tsx`, `src/components/ui/switch.tsx`, `src/components/ui/label.tsx`: Added explicit `cursor-pointer` and `disabled:`/`data-disabled:`/`aria-disabled:cursor-not-allowed` classes (removing `group-data-[disabled=true]:pointer-events-none` on `Label`).
- `src/components/catalog/Pagination.tsx`: Replaced `pointer-events-none` on disabled previous/next links with `cursor-not-allowed`.
- `src/components/admin/TablePagination.tsx`: Added `cursor-pointer` to the per-page `<label>` wrapping `<select>`.
- `src/app/admin/DashboardPage.tsx` & `src/components/admin/DataTable.tsx`: Ensured clickable `<tr>` elements have `cursor-pointer`, `tabIndex={0}`, and both `Enter`/`Space` keyboard activation, while non-clickable rows retain default cursor.

## 3. `onClick` Element Audit (`div` / `span` / `li` / `tr`)
- Scanned all `onClick` handlers across `src/`.
- All interactive buttons, chips, pagination controls, qty steppers, sidebar items, language switches, and image thumbnails already use semantic `<button>` or `<a>` / `<Link>`.
- `src/components/admin/ImageUploader.tsx` dropzone `<div>` wraps a hidden `<input type="file">` and already carries `role="button"`, `tabIndex={0}`, `Enter`/`Space` key handler, and `cursor-pointer` (kept as `<div>` because nested interactive file input cannot live inside `<button>`).
- `src/app/admin/DashboardPage.tsx` clickable `<tr>` updated with `tabIndex={0}` + `Enter`/`Space` keyboard handler; `src/components/admin/DataTable.tsx` clickable `<tr>` already handles `onRowClick` + keyboard activation.
