# POHUDEL

POHUDEL is an iPhone-first nutrition tracker with English and Russian interfaces, personalized targets, a local food diary, and weight and nutrition analytics. Home, Diary, and Progress use saved entries and the same nutrition calculation services.

Meal Planner adds recipes, nutrition-aware day and week plans, and a persistent shopping list. It works with the same IndexedDB database as the diary.

## Local development

Requires Node.js 22.14 or later and npm.

```sh
npm ci
npm run dev
```

Use `npm.cmd` in Windows PowerShell if execution policy blocks `npm.ps1`. Guest mode needs no environment variables or external accounts. See [Supabase setup](src/services/supabase/README.md) for optional authentication, SQL verification, and the Phase 6 synchronization boundary.

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run preview
```

## Try the tracking workflow

1. Open the app on a fresh browser origin. Enter the measurements for the formula, activity level, goal, and weekly rate if applicable. Review the result and finish setup.
2. From Home, select **Add food**. Search for a food or choose **Custom food** and enter the values per 100 g. Choose a meal, enter a portion in grams, and save.
3. Browse **Recently used** and **Favorites** in the food picker. In Diary, use the day controls or calendar to log a different date. **Copy a meal** previews a source meal and copies the entries into the selected destination.
4. Compare the diary totals with Home. Edit a portion, reload to check persistence, then delete the entry and verify that both totals update.
5. Go to **Progress** to add or edit a body-weight measurement, filter the chart, and see nutrition averages and calories for 7 or 30 days.
6. Open **Profile & settings → Application settings → Language** and choose **English** or **Русский**. The interface updates immediately and the choice is saved. On first launch the first supported browser language is selected, with English as the fallback.

The bundled catalog is a small set of generic foods from [USDA Standard Reference](https://www.ars.usda.gov/ARSUserFiles/80400525/Data/SR/SR28/sr28_doc.pdf). Nutrition varies by preparation and brand. Saved custom foods appear in later searches. A diary entry retains its food name and nutrient values as saved.

## Meal Planner

- **Recipes** includes 20 bilingual starter recipes with estimated nutrition derived from generic ingredient values. Create your own recipe with quantity and unit for each ingredient, a recipe yield, serving weight, and calories and macros for one serving. Edit starter recipes by creating a custom copy. Custom recipes support editing, deletion, and favorites. User-written recipe text is shown in its original language when another version is unavailable.
- **Plan** supports a day, a Monday-to-Sunday week, and automatic generation for 1–31 days. Choose the meal slots, preferred and excluded food terms, cooking complexity, and variety. The generator selects from saved recipes using calorie and macro targets, modest serving increments, and penalties for repetition. Automatic generation requires a calculated target. Exclusions are text matches against recipe names, tags, and named ingredients. Check recipe ingredients for individual restrictions.
- Save a recipe to a date and meal slot with its planned servings. A plan stores a recipe snapshot, so changes to the catalog apply when assigning a new recipe or replacing the planned one. Generation preserves locked and logged entries. Copy day or week fills empty destination slots. Clearing a plan leaves diary entries intact.
- **Shopping list** accepts ingredients from a recipe, the selected day, selected days or meals in the displayed week, or the whole week. Quantities scale with planned servings. Equal ingredient names and compatible units are merged, including kilograms to grams and litres to millilitres. Adding ingredients again increases the quantity and unchecks affected items. Manually added and checked items stay in local storage.
- **Diary** accepts an individual planned recipe with adjustable servings, or all meals for one day using their planned portions. Today and earlier dates can be logged. The operation saves nutrition snapshots atomically and skips a meal already linked to a diary entry. Editing a diary entry keeps that link and updates only diary totals. Deleting the diary entry allows logging the planned meal again. Home shows a plan shortcut, while Progress uses saved diary totals.

## History rules

- A diary day uses the local calendar date. The meal copy writes independent entries and preserves each source food snapshot and serving weight. A repeat copy to the same date and meal skips entries already copied from that source. Copying again after deleting the destination entry is allowed.
- Progress keeps one weight measurement per day. To record a different weight on the same date, edit that measurement. The latest available measurement sets the profile weight. Editing or deleting an older measurement keeps the latest weight, and deleting the latest falls back to the next latest. If no measurements remain, the last profile weight is retained. Starting weight is the earliest available measurement. Editing weight through the profile updates today’s measurement while preserving its note.
- Weight measurements leave calorie and macro targets alone. **Edit nutrition goals → Continue → Save profile** previews and explicitly applies recalculation using the current weight. Changes to calculation inputs in **Edit personal information** also use the review step.
- Nutrition goals support automatic estimates, manually entered values, and tracking without a target. Automatic estimates use the existing safety checks. Manual values remain available when switching modes. New users can start tracking before entering body measurements.
- Confirmed targets take effect on the current local calendar day. A later change on the same day replaces that day's target. Historical views use the last target applicable to each date. Dates without a recorded target, including dates predating target history, have no comparison. Saved food values and portions stay intact. Weekly and period averages include only dates with a diary entry. Unlogged dates appear as gaps.
- Goal modes, saved manual targets, and target history are stored in IndexedDB settings and included in JSON export. Authenticated changes sync alongside profile measurements through a single revision-checked Supabase transaction.
- Goal direction is shown only after at least three measurements over at least 14 days. It is a simple comparison of the earliest and latest recorded weight.

## Nutrition calculations

- The [Mifflin–St Jeor equation](https://pubmed.ncbi.nlm.nih.gov/2305711/) estimates resting energy. The chosen activity multiplier converts it into an estimated maintenance intake.
- Loss and gain adjustments use roughly 7,700 kcal per kg to convert the requested weekly rate into a daily adjustment. POHUDEL caps the rate at 0.5% of body weight per week and the daily change at the smaller of 500 kcal or 20% of maintenance for loss, and 350 kcal or 15% of maintenance for gain. Loss additionally respects a 1,500 kcal product floor, the resting energy estimate, and an adult BMI screening threshold. These limits are product rules, and the conversion is an estimate.
- Minors and people who indicate pregnancy, breastfeeding, health conditions affecting nutrition, an eating disorder history, or uncertainty can use diary tracking without automatic targets. The app stores a single tracking preference and does not ask for the underlying reason. See the [NIDDK Body Weight Planner scope](https://www.niddk.nih.gov/bwp).
- Macro targets aim for 25% protein, 30% fat, and 45% carbohydrates. Whole-gram targets reconcile exactly to daily calories using 4, 9, and 4 kcal/g respectively.

## Architecture and storage

- `src/app` owns routing and the first-launch gate. Feature screens use shared components and preserve the mobile and desktop shell.
- `src/i18n` bundles the English and Russian i18next catalogs. Shared locale helpers wrap Intl for dates and numbers. App error messages use stable codes translated at render time. User-entered names and notes remain as entered. The shared date picker uses the app language for calendar labels and weekday order and submits local ISO date keys.
- `src/services/nutrition` contains pure calculators, validation, portion scaling, and day and period aggregation.
- `src/services/storage/repository.ts` defines the persistence interface. The Dexie implementation stores one profile and its plan, the food catalog, diary entries, and weight history in the browser’s IndexedDB database named `pohudel`. Related writes are transactional. Live queries keep the UI current with committed data.
- IndexedDB version 2 adds a `preferences` table and a `[day+slot]` diary index. Favorites, recent-use timestamps, meal copy provenance, and weight notes are optional fields. The upgrade preserves existing records and initializes recent-use ordering from previously logged dates where available.
- IndexedDB version 3 adds `recipes`, `mealPlan`, `plannerSettings`, and `shopping`. It seeds bilingual recipes, preserves earlier tables, and adds a unique optional `planEntryId` index to diary entries. Planner operations use a repository on the existing Dexie connection.
- The guest database remains `pohudel` at version 3. Account databases are keyed by project and user ID. Version 4 adds the durable queue and cursor. Version 5 retains that queue and seeds eligible account records into it. Signing out selects the guest repository and leaves unsent changes in the original account database. Language stays a device-level preference.
- Profile & Settings exports a version-1 `pohudel-data` JSON snapshot from the current repository, including nutrition targets, foods, diary, weight, recipes, meal plan, planner preferences, and shopping items. Export excludes account identity and Auth credentials. It is a portable snapshot, with no import action in Phase 5.
- Data is scoped to the browser profile and origin, including the port. Clearing site data or using private browsing can remove it. Supabase Auth supports email and Google. Phase 6B uses the existing Data API for diary, profile and goals, weight, food, recipes, meal plan and shopping writes and reads. Recipe image files remain on their device. Scanner remains a bilingual preview.
- Phase 6A provides an account-bound cloud repository and SQL transactions for the 14 private tables. The React application still uses IndexedDB. See [the cloud repository contract and test procedure](src/services/supabase/README.md#phase-6a-cloud-data-api).
- The npm override is scoped to Workbox’s build-time `glob` dependency. Recheck the override when Workbox updates its dependency range.

## PWA deployment

The production build generates a standalone manifest and a Workbox service worker with an update prompt. Serve `dist/` at the origin root over HTTPS and configure the host to serve `index.html` for direct visits to client routes. Verify Safari installation, standalone mode, and offline behavior on a physical iPhone before release.

### Гостевой режим на iPhone по локальной сети

1. На ПК выполните `npm.cmd run build`, затем `npm.cmd run preview -- --host 0.0.0.0 --port 4173 --strictPort`. На iPhone в той же Wi‑Fi сети откройте в Safari прежний HTTP-адрес ПК из строки `Network` с портом 4173. По тому же адресу Safari откроет существующую гостевую базу. Адрес с другим протоколом, хостом или портом имеет отдельное хранилище.
2. Оставаясь в гостевом режиме, сохраните возраст в профиле. Создайте тестовую запись дневника, отредактируйте порцию, обновите страницу, проверьте значение и удалите тестовую запись. Затем откройте «План питания → Рецепты → Новый рецепт», сохраните тестовый рецепт и добавьте встроенный рецепт в план. Обновите страницу и проверьте рецепт, дату и порцию в плане.
3. IndexedDB работает на HTTP LAN. Генерация новых UUID v4 использует `crypto.getRandomValues()`, когда `crypto.randomUUID()` недоступен. Существующие ключи, связи записей и гостевая схема v3 сохраняются. Для проверки service worker и запуска без сети разверните `dist/` на тестовом домене с действительным HTTPS-сертификатом, откройте его в Safari и загрузите приложение онлайн перед офлайн-прогоном.

Если ошибка повторится, остановите preview и для диагностики по тому же адресу запустите `npm.cmd run dev -- --host 0.0.0.0 --port 4173 --strictPort`. На iPhone включите **Настройки → Приложения → Safari → Дополнения → Веб-инспектор**. На Mac в дополнительных настройках Safari включите функции для веб-разработчиков, подключите iPhone и выберите **Разработка → iPhone → вкладка POHUDEL**. В консоли можно проверить `[window.isSecureContext, typeof window.crypto.randomUUID, typeof window.crypto.getRandomValues, typeof window.indexedDB]`. После повторения ошибки передайте только строки с префиксом `[POHUDEL]` из консоли. Они содержат код операции, тип исключения и очищенные позиции стека. [Инструкция WebKit](https://webkit.org/web-inspector/enabling-web-inspector/)

The supplied brand master is `public/icons/pohudel-logo.png`, copied unchanged. The header, favicon, Apple touch icon, and manifest icons use proportional PNG derivatives of the full artwork. Onboarding uses `BrandMark` to show the lime mark on a transparent background. `Select` provides the shared keyboard and touch interaction for dropdowns.
