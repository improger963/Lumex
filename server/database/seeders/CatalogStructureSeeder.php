<?php

namespace Database\Seeders;

use App\Enums\AttributeType;
use App\Models\AttributeDefinition;
use App\Models\AttributeOption;
use App\Models\Category;
use App\Models\CategoryAttribute;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Catalog structure seed (V3 §05 / §10 / §30).
 *
 * Seeds ONLY the durable scaffolding a working storefront needs to render: the
 * top-level category tree and the canonical technical attribute definitions with
 * their per-category bindings (§10). It deliberately creates NO products, brands,
 * prices, images or stock — those are real merchandise that must be authored or
 * imported by an operator, never invented by a seeder (§07 / §23). Idempotent: it
 * matches on stable machine keys (category slug, attribute code) and updates.
 */
final class CatalogStructureSeeder extends Seeder
{
    use WithoutModelEvents;

    /** Top-level categories: slug => [hy, ru] localized names. */
    private const CATEGORIES = [
        'faucets' => ['hy' => 'Խառնիչներ', 'ru' => 'Смесители'],
        'washbasins' => ['hy' => 'Լվացարաններ', 'ru' => 'Раковины'],
        'toilets' => ['hy' => 'Սպիտակամատույցներ', 'ru' => 'Унитазы'],
        'showers' => ['hy' => 'Դուշեր', 'ru' => 'Души'],
        'bathroom-furniture' => ['hy' => 'Սպասարկման կահույք', 'ru' => 'Мебель для ванной'],
        'pipes' => ['hy' => 'Խողովակներ', 'ru' => 'Трубы'],
        'mirrors' => ['hy' => 'Հայելիներ', 'ru' => 'Зеркала'],
        'water-filtration' => ['hy' => 'Ջրի զտում', 'ru' => 'Фильтрация воды'],
    ];

    /**
     * Technical attribute definitions (§10): code => [type, unit?, hy label, ru label].
     *
     * @var array<string, array{0: string, 1: ?string, 2: string, 3: string}>
     */
    private const ATTRIBUTES = [
        'mounting_type' => ['select', null, 'Տեղադրման եղանակ', 'Тип монтажа'],
        'material' => ['select', null, 'Նյութ', 'Материал'],
        'color' => ['select', null, 'Գույն', 'Цвет'],
        'finish' => ['select', null, 'Վերջնական մշակում', 'Покрытие'],
        'spout_reach' => ['measurement', 'mm', 'Խողովակի երկարություն', 'Вылет излива'],
        'hole_count' => ['integer', null, 'Անցքերի քանակ', 'Количество отверстий'],
        'width' => ['measurement', 'mm', 'Լայնություն', 'Ширина'],
        'height' => ['measurement', 'mm', 'Բարձրություն', 'Высота'],
        'depth' => ['measurement', 'mm', 'Խորություն', 'Глубина'],
        'installation' => ['select', null, 'Տեղադրում', 'Установка'],
        'direction' => ['select', null, 'Ուղղություն', 'Направление'],
        'release_type' => ['select', null, 'Բացման եղանակ', 'Тип выпуска'],
        'water_supply' => ['text', null, 'Ջրամատակարարում', 'Подводка воды'],
        'hygiene_function' => ['boolean', null, 'Հիգիենիկ ֆունկցիա', 'Гигиенический душ'],
        'diameter' => ['measurement', 'mm', 'Տրամագիծ', 'Диаметр'],
        'wall_thickness' => ['measurement', 'mm', 'Պատի հաստություն', 'Толщина стенки'],
        'shape' => ['select', null, 'Ձև', 'Форма'],
        'frame_color' => ['select', null, 'Շրջանակի գույն', 'Цвет рамы'],
        'filter_type' => ['select', null, 'Ֆիլտրի տեսակ', 'Тип фильтра'],
        'flow_rate' => ['measurement', 'l/min', 'Հոսողության արագություն', 'Производительность'],
    ];

    /**
     * Select/multi_select attribute options (§09).
     *
     * Each entry: attribute code => list of [machine_value, hy label, ru label, color_hex|null].
     * Options are catalog structure, not merchandise: an operator must never face an
     * empty dropdown, and the publish-completeness gate (§07) needs real rows to
     * resolve against (AttributeValueResolver::resolveOption).
     *
     * @var array<string, list<array{0: string, 1: string, 2: string, 3: ?string}>>
     */
    private const OPTIONS = [
        'mounting_type' => [
            ['wall_mounted',  'Պատի',        'Настенный',      null],
            ['countertop',    'Սեղանիկի',    'На столешнице',  null],
            ['floor_mounted', 'Հատակի',      'Напольный',      null],
            ['recessed',      'Թաղման',      'Скрытый монтаж', null],
        ],
        'material' => [
            ['brass',               'Պղինձ',           'Латунь',              null],
            ['stainless_steel',     'Անխнձոր պողպատ',  'Нержавеющая сталь',   null],
            ['ceramic',             'Կերամիկա',        'Керамика',            null],
            ['chrome_plated_brass', 'Քրոմապատ պղինձ',  'Хромированная латунь', null],
            ['plastic_abs',         'Պլաստ ԱԲՍ',       'АБС-пластик',         null],
        ],
        'color' => [
            ['white',   'Սպիտակ',      'Белый',    '#FFFFFF'],
            ['chrome',  'Քրոմ',        'Хром',     '#C0C0C0'],
            ['black',   'Սև',          'Чёрный',   '#000000'],
            ['beige',   'Կավիս',       'Бежевый',  '#F5DCB5'],
            ['red',     'Կարմիր',      'Красный',  '#CC0000'],
        ],
        'finish' => [
            ['chrome_gloss',     'Փայլուն քրոմ',      'Глянцевый хром',    null],
            ['matte',            'Մատ',               'Матовый',           null],
            ['brushed_nickel',   'Ցողցված նիկել',     'Шлифованный никель', null],
            ['pvd_gold',         'PVD ոսկեգույն',     'PVD золото',        null],
        ],
        'installation' => [
            ['wall_hung',   'Կախովի պատի',    'Подвесной',      null],
            ['floor_standing', 'Հատակի',       'Напольный',      null],
            ['countertop',  'Սեղանիկի',       'На столешнице', null],
            ['recessed',    'Թաղման',         'Скрытый монтаж',  null],
        ],
        'direction' => [
            ['left',       'Խաղ',            'Левый',      null],
            ['right',      'Աջ',             'Правый',     null],
            ['universal',  'Ունիվերսալ',     'Универсальный', null],
        ],
        'release_type' => [
            ['push_button', 'Սեղմակ',          'Кнопка',          null],
            ['twist',       'Պտուտիկ',         'Круток',          null],
            ['pull_rod',    'Ձողիկ',           'Штанга',          null],
            ['automatic',   'Ավտոմատ',         'Автоматический',  null],
        ],
        'shape' => [
            ['round',       'Կլոր',            'Круглая',      null],
            ['square',      'Քառակուսի',       'Квадратная',   null],
            ['rectangular', 'Ուղղանկյուն',     'Прямоугольная', null],
            ['oval',        'Օվալ',            'Овальная',     null],
        ],
        'frame_color' => [
            ['chrome', 'Քրոմ',    'Хром',   '#C0C0C0'],
            ['white',  'Սպիտակ',  'Белый',  '#FFFFFF'],
            ['black',  'Սև',      'Чёрный', '#000000'],
            ['gold',   'Ոսկեգույն', 'Золото', '#C9A836'],
        ],
        'filter_type' => [
            ['mechanical',       'Մեխանիկական',      'Механический',      null],
            ['carbon',           'Ածխածնի',          'Угольный',          null],
            ['reverse_osmosis',  'Հակադարձ օսմոս',   'Обратный осмос',    null],
            ['softener',         'Փափուկացում',      'Умягчитель',        null],
            ['uv',               'ՈՒՖ',              'УФ-стерилизация',   null],
        ],
    ];

    /** category slug => [attribute codes bound to it, required codes]. */
    private const BINDINGS = [
        'faucets' => [['mounting_type', 'spout_reach', 'hole_count', 'material', 'finish'], ['mounting_type', 'material']],
        'washbasins' => [['mounting_type', 'width', 'depth', 'hole_count', 'release_type', 'material'], ['mounting_type', 'width']],
        'toilets' => [['installation', 'water_supply', 'hygiene_function', 'material'], ['installation']],
        'showers' => [['mounting_type', 'direction', 'finish', 'material'], ['mounting_type']],
        'bathroom-furniture' => [['mounting_type', 'width', 'height', 'material', 'color'], ['width']],
        'pipes' => [['diameter', 'wall_thickness', 'material'], ['diameter']],
        'mirrors' => [['shape', 'width', 'height', 'frame_color'], ['shape']],
        'water-filtration' => [['filter_type', 'flow_rate', 'mounting_type'], ['filter_type']],
    ];

    public function run(): void
    {
        DB::transaction(function (): void {
            $categories = $this->seedCategories();
            $attributes = $this->seedAttributes();
            $this->seedOptions($attributes);
            $this->seedBindings($categories, $attributes);
        });
    }

    /** @return array<string, Category> slug => model */
    private function seedCategories(): array
    {
        $made = [];
        $order = 0;
        foreach (self::CATEGORIES as $slug => $labels) {
            $category = Category::query()->firstOrNew(['slug' => $slug]);
            $category->fill([
                'parent_id' => null,
                'depth' => 0,
                'sort_order' => ++$order,
                'is_active' => true,
                'is_published' => true,
            ]);
            $category->save();
            $category->setTranslations(['hy' => ['name' => $labels['hy']], 'ru' => ['name' => $labels['ru']]]);
            $made[$slug] = $category;
        }

        return $made;
    }

    /** @return array<string, AttributeDefinition> code => model */
    private function seedAttributes(): array
    {
        $made = [];
        $order = 0;
        foreach (self::ATTRIBUTES as $code => [$type, $unit, $hy, $ru]) {
            $definition = AttributeDefinition::query()->firstOrNew(['code' => $code]);
            $definition->fill([
                'type' => AttributeType::from($type),
                'unit' => $unit,
                'is_filterable' => in_array($type, ['select', 'boolean', 'measurement', 'integer'], true),
                'is_comparable' => true,
                'sort_order' => ++$order,
            ]);
            $definition->save();
            $definition->setTranslations(['hy' => ['label' => $hy], 'ru' => ['label' => $ru]]);
            $made[$code] = $definition;
        }

        return $made;
    }

    /**
     * Seed attribute options for every select/multi_select attribute (§09).
     *
     * Idempotent: matches on (attribute_definition_id, value) so a re-run never
     * duplicates rows.  Colour-hex is stored for visual swatches; null is fine.
     *
     * @param  array<string, AttributeDefinition>  $attributes  code => model
     */
    private function seedOptions(array $attributes): void
    {
        foreach (self::OPTIONS as $code => $rows) {
            $def = $attributes[$code] ?? null;
            if ($def === null) {
                continue;
            }
            $sortOrder = 0;
            foreach ($rows as [$value, $hyLabel, $ruLabel, $colorHex]) {
                $option = AttributeOption::query()->firstOrNew([
                    'attribute_definition_id' => $def->id,
                    'value' => $value,
                ]);
                $option->fill(['color_hex' => $colorHex, 'sort_order' => ++$sortOrder]);
                $option->save();
                $option->setTranslations([
                    'hy' => ['label' => $hyLabel],
                    'ru' => ['label' => $ruLabel],
                ]);
            }
        }
    }

    /**
     * @param  array<string, Category>  $categories
     * @param  array<string, AttributeDefinition>  $attributes
     */
    private function seedBindings(array $categories, array $attributes): void
    {
        foreach (self::BINDINGS as $slug => [$codes, $required]) {
            $category = $categories[$slug] ?? null;
            if ($category === null) {
                continue;
            }
            foreach ($codes as $i => $code) {
                $definition = $attributes[$code] ?? null;
                if ($definition === null) {
                    continue;
                }
                CategoryAttribute::query()->updateOrCreate(
                    ['category_id' => $category->id, 'attribute_definition_id' => $definition->id],
                    ['is_required' => in_array($code, $required, true), 'is_filterable' => $definition->is_filterable, 'sort_order' => $i + 1],
                );
            }
        }
    }
}
