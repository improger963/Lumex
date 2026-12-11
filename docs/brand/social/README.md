# LUMEX social & external templates

Editable, token-derived artwork for social posts, stories and external placement.
Every file here is a vector source: open it, fill the campaign copy slot, export.
Nothing in this folder is a finished campaign — the copy slot is intentionally
empty so no unapproved claim ships.

## Files

| File | Size | Use |
| --- | --- | --- |
| `lumex-post-square-1080.svg` | 1080×1080 | Feed post · 1:1 |
| `lumex-post-square-1080-light.svg` | 1080×1080 | Feed post · 1:1 · light surface |
| `lumex-post-portrait-1080x1350.svg` | 1080×1350 | Portrait feed · 4:5 |
| `lumex-story-1080x1920.svg` | 1080×1920 | Story / reel cover · 9:16 |

## Regenerate

```bash
npm run assets:social
```

The generator reads color values from `src/index.css` and the wordmark/slogan
from `src/lib/i18n.ts` (hy `brand.name` / `brand.tagline`). Never hand-edit the
fill values in the SVGs: change the token, re-run the script, re-export.

Current token values on this run: `background` #101614 · `title` #FFFFFF · `subtitle` #D8E1DC · `accent` #C6A875 · `plate` #05503D · `star` #E5D3B4 · `guide` #C6A875.

## The mark

The identity tile (emerald plate + champagne four-point star) is the same drawing
as `src/components/brand/BrandMark.tsx` and the generated favicon/install icons.
Copy the `#lockup` group; never redraw the star by hand, and never recolor the
star — it stays champagne on the emerald plate.

## Rules

- Background is `surface-dark` or `bg-page`. No third surface.
- Text is `ink-inverse` / `ink-inverse-secondary` on dark, `ink-primary` /
  `ink-secondary` on light. Champagne is the accent rule only — never body text.
- One campaign message per post, set in Manrope (Latin/digits) and Noto Sans
  Armenian (Armenian), max two lines inside the copy slot.
- Keep the outer dashed margin and the copy slot free of platform UI (avatars,
  captions, story controls). The story template reserves 320 px top and bottom.
- Delete `#safe-area-guides` and `#guide-labels` before export.
- Fonts are the brand files in `public/fonts/`; install them locally so the text
  stays editable instead of being converted to outlines.

## Related

- `LUMEX_BRAND_GUIDELINES.md` §20 — external and social identity standards.
- `DESIGN_SYSTEM.md` — technical token authority.
- `scripts/generate-brand-assets.mjs` — favicon, install icons, 1200×630 share card.
