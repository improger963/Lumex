# LUMEX — Content & Terminology Glossary

Single source of truth for bilingual (Eastern Armenian / Russian) commercial
language. Editorial decisions recorded here are binding for `src/lib/i18n.ts`,
`src/services/contentSeed.ts` and any CMS copy authored in the admin console.

---

## 1. Brand messaging hierarchy

Use the levels in order; do not repeat a higher level where a lower one carries
the same meaning.

| Level | Հայերեն | Русский |
| --- | --- | --- |
| Official slogan | Լույս քո աշխատանքին | Свет твоей работе |
| Secondary message | Գաղափարից մինչև իրականացում | От идеи до реализации |
| Positioning | Շինարարության, վերանորոգման և ինտերիերի լուծումներ | Решения для строительства, ремонта и интерьера |
| Supporting line | Բացահայտեք ապրանքներն ու լուծումները ձեր տան և մասնագիտական նախագծերի համար | Откройте товары и решения для дома и профессиональных проектов |

Slogan ownership: the slogan belongs to the hero, the footer and the legal
pages. It must not appear as the `<title>` of any page — titles carry the
commercial positioning instead.

## 2. Voice rules

- Professional, confident, factual. One clear practical value per sentence.
- Premium ≠ complicated. No bureaucratic Armenian, no literal Russian calques.
- No aggressive marketplace tone ("միայն այսօր", "ամենացածր գինը", "լավագույնը
  Հայաստանում") unless an approved business fact supports it.
- Address the customer formally in Armenian (Ձեր) and neutrally in Russian (вы).
- Buttons = verb + object, max 3 words: `Ավելացնել զամբյուղ` / `В корзину`.
- Empty and error states always state the next action
  (`Փոխեք որոնման բառը կամ մաքրեք զտիչները` / `Измените запрос или сбросьте фильтры`).
- Never display a raw localisation key; every user-visible string exists in both
  `hy` and `ru`.

## 3. Core commerce terms

| Հայերեն | Русский | Note |
| --- | --- | --- |
| Ապրանք | Товар | |
| Տեսականի | Ассортимент / Каталог | Каталог for navigation labels |
| Բաժին | Категория | |
| Ենթաբաժին | Подкатегория | |
| Ապրանքանիշ | Бренд | agreed standard — see §4 |
| Զամբյուղ | Корзина | |
| Նախընտրածներ | Избранное | |
| Համեմատում | Сравнение | |
| Պատվեր | Заказ | |
| Առաքում | Доставка | |
| Ինքնուրույն ստացում | Самовывоз | |
| Առկայություն | Наличие | |
| Զեղչ | Скидка | |
| Առաջարկ | Предложение | |
| Արժեք | Стоимость | price of a service/order |
| Գին | Цена | product price |
| Քանակ | Количество | |
| Ենթագումար | Подытог | |
| Ընդհանուր | Итого | |
| Վճարում | Оплата | |
| Հաշիվ-ապրանքագիր | Счёт | |
| Վերադարձ | Возврат | |
| Երաշխիք | Гарантия | |
| Մեծածախ վաճառք | Оптовая продажа | |
| Մանրածախ վաճառք | Розничная продажа | |
| Բնութագրեր | Характеристики | |
| Հոդված/կոդ | Артикул | SKU — keep the `LX-` prefix untouched |

## 4. Decision: «ապրանքանիշ» vs «բրենդ»

Standard: **ապրանքանիշ** (hy) / **Бренд** (ru).

Reason: one term per concept; «ապրանքանիշ» is the neutral Armenian noun and
avoids mixing a loanword into system labels. The Armenian dictionary keeps the
stem unchanged before endings (`ապրանքանիշներ`, `ապրանքանիշի`, `ապրանքանիշով`).
Russian keeps «бренд» — it is the established commercial term there.

## 5. Product directions (only when published in the assortment)

| Հայերեն | Русский |
| --- | --- |
| Սանտեխնիկա | Сантехника |
| Սանիտարական կերամիկա | Санитарная керамика |
| Լոգարանի կահույք | Мебель для ванной |
| Պահարաններ | Шкафы и тумбы |
| Լվացարաններ | Раковины |
| Խոհանոցային լվացարաններ | Кухонные мойки |
| Կորիան և ակրիլային քար | Кориан и акриловый камень |
| Ծորակներ | Смесители |
| Ցնցուղային համակարգեր | Душевые системы |
| Զուգարանակոնքեր | Унитазы |
| Ներկառուցվող համակարգեր | Системы инсталляции |
| Մեխանիզմներ | Механизмы |
| Խողովակներ և կցամասեր | Трубы и фитинги |
| Ջրի մաքրման համակարգեր | Системы очистки воды |
| Հայելիներ | Зеркала |
| Լոգարանի պարագաներ | Аксессуары для ванной |
| Շինանյութեր | Строительные материалы |
| Էլեկտրական գործիքներ | Электроинструменты |
| Ձեռքի գործիքներ | Ручной инструмент |
| Ամրակներ և ծախսվող նյութեր | Крепёж и расходные материалы |
| Տան բարեկարգման ապրանքներ | Товары для обустройства дома |

Never present a direction as an available category until it is published in the
assortment.

## 6. Technical attributes

| Հայերեն | Русский |
| --- | --- |
| Չափս / չափեր | Размер / габариты |
| Լայնություն, բարձրություն, խորություն | Ширина, высота, глубина |
| Նյութ | Материал |
| Մակերևույթ / ֆինիշ | Отделка / покрытие |
| Գույն | Цвет |
| Տեղադրման տեսակ | Тип установки |
| Միացման չափ | Присоединительный размер |
| Կառավարման մեխանիզմ | Механизм управления |
| Հոսքի արագություն | Расход воды |
| Հզորություն | Мощность |
| Լարման | Напряжение |
| Ամրակալ / պարուրակ | Резьба |
| Տրամագիծ | Диаметр |
| Խոնավության դիմացկունություն | Влагостойкость |
| Հավաքածուի բաղադրություն | Комплектация |

Only publish attributes confirmed by the supplier data — never infer a size,
finish or material.

## 7. Shopping actions

| Հայերեն | Русский |
| --- | --- |
| Ավելացնել զամբյուղ | В корзину |
| Համեմատել | Сравнить |
| Պահել նախընտրածներում | В избранное |
| Շարունակել գնումները | Продолжить покупки |
| Մաքրել զտիչները | Сбросить фильтры |
| Կիրառել | Применить |
| Ձևակերպել պատվեր | Оформить заказ |
| Հետևել պատվերին | Отследить заказ |
| Ստուգել առկայությունը | Проверить наличие |
| Տեղեկացնել առկայության մասին | Сообщить о поступлении |
| Պահպանել փոփոխությունները | Сохранить изменения |

## 8. Orders, inventory and operations (admin)

| Հայերեն | Русский |
| --- | --- |
| Կարգավիճակ | Статус |
| Նոր | Новый |
| Մշակվում է | В обработке |
| Հաստատված | Подтверждён |
| Ուղարկված | Отправлен |
| Ավարտված | Завершён |
| Չեղարկված | Отменён |
| Վճարման կարգավիճակ | Статус оплаты |
| Չվճարված | Не оплачен |
| Մասամբ վճարված | Частично оплачен |
| Վճարված | Оплачен |
| Պահեստ | Склад |
| Մնացորդ | Остаток |
| Նվազագույն մնացորդ | Минимальный остаток |
| Մատակարար | Поставщик |
| Գնում | Закупка |
| Մեծածախ գին | Оптовая цена |
| VIP գին | VIP-цена |
| Ակցիա | Акция |
| Կտրոն | Купон |
| Օրվա առաջարկ | Предложение дня |
| Հրապարակված | Опубликован |
| Սևագիր | Черновик |
| Ժամանակացույց | Расписание |
| Աուդիտի մատյան | Журнал аудита |
| Պահուստային պատճեն | Резервная копия |

Status labels are display strings only — enum values, API contracts and stored
records never change with a label.

## 9. SEO conventions

- `<title>` = commercial positioning + ` — LUMEX` (appended by the title
  template). Never repeat the brand twice in one title.
- Homepage: `Շինարարություն, սանտեխնիկա և ինտերիեր` /
  `Строительство, сантехника и интерьер`.
- Meta descriptions: 120–155 characters, name the concrete directions, end with
  a practical benefit (delivery, consultation, comparison) — no superlatives.
- Category/product titles keep the source product identity (brand, model,
  verified attribute); never invent a model or specification for SEO.
- Structured data never exposes cost price, margin or private financial fields.

## 10. Protected content

- Registered legal entity (invoice/footer): «ԼՈՒՄԵՔՍ ԳՈՐԾԻՔՆԵՐ» ՍՊԸ /
  ООО «ЛУМЕКС ИНСТРУМЕНТЫ».
- Contact details, working hours and addresses come from store settings, never
  from hardcoded UI copy.
- Copyright keeps the `{{year}}` interpolation.
- Administrator-authored CMS content always wins over these defaults. A seeded
  record is replaced only when `CONTENT_SEED_VERSION` increases **and** the
  record is still untouched (`updatedBy = system`, empty history); anything an
  administrator saved, edited or reordered is kept.

## 11. Where each string lives

| Content | Source of truth | Fallback |
| --- | --- | --- |
| Navigation, buttons, form labels, validation, admin UI | `src/lib/i18n.ts` | — |
| Home blocks, hero campaigns, benefits, CTA | CMS seed (`contentSeed.ts`) | i18n defaults |
| SEO title template and description defaults | CMS `seo` record | `src/lib/brand.ts` |
| FAQ categories and answers | CMS `faq` record | `trust.faqItems` in `i18n.ts` |
| About, delivery, returns, privacy, terms | CMS pages | `src/lib/legalContent.ts` |
| Address, phone, hours, legal entity | CMS `siteInfo` + store settings | i18n `footer.*` |
| Product names, specs, descriptions, images | product records (admin) | — |

Rules for FAQ answers: describe behaviour that exists on the platform (search,
filtering, comparison, back-in-stock alerts, payment methods, tracking, invoice,
returns flow) and point to the page that owns owner-editable facts — delivery
prices and thresholds, warranty terms, return deadlines, opening hours. The CMS
FAQ renders grouped by category; an item without a category is rendered after
the grouped sections.
