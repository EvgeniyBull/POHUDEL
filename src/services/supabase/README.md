# Supabase Phase 5

Guest mode remains the default. Each verified account gets a separate local dataset. Authentication uses **Supabase Auth** when configured. An empty account cache can restore its existing profile and exact nutrition targets from PostgreSQL. Pending local edits are protected by the same revision and conflict rules as the diary. Account data synchronizes through the existing Data API.

## Configure Auth

1. Create a dedicated test Supabase project. In the project API settings, copy the project URL and its publishable key (`sb_publishable_…`). Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Restart Vite or rebuild the PWA. Both options enter the browser bundle. Keep secret and service-role keys and the database password out of Vite.
2. Enable the Email provider and Confirm Email under Authentication. Supabase enforces the configured password policy. Configure delivery and apply the two OTP templates below before testing registration and recovery.
3. Configure the Site URL, exact redirect URLs and email templates according to [the instructions below](#адреса-возврата-и-шаблоны-писем). Serve client routes through the SPA fallback.
4. The callback clears its URL and accepts token hashes with `verifyOtp` and codes with `exchangeCodeForSession`. It uses the verified recovery result to authorize the password reset form. Configure the web host to redact callback query strings from access logs.
5. Verify in two isolated browser profiles: sign up, resend, confirm the code, sign in, reload, sign out and recover the password. Sign in with another account in the first browser and verify it sees only its own local data. Run the same workflow on a test PWA origin before release.

Official references: [Password authentication](https://supabase.com/docs/guides/auth/passwords), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), and [email templates](https://supabase.com/docs/guides/auth/auth-email-templates).

### Google OAuth

Enable Google in Supabase Auth. Keep the Google client secret in the provider configuration. The authorized Google redirect URI is the **Supabase** OAuth callback shown in that configuration. Allow the application's exact `/auth/callback` URL separately in Supabase Auth. If Google's app is in Testing mode, have an approved test user complete sign-in. No changes to the Google project's publishing status are needed to test.

The app uses an authorization-code flow with PKCE and asks for `openid email profile`. It restores the prior allowed in-app path using a short-lived session-storage entry. Supabase decides whether Google and email identities resolve to the same user. POHUDEL keys the cache by the verified UUID and never merges records by matching email addresses. The profile page displays supported linked methods. Manual account linking remains outside this implementation.

Official references: [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking), and [Google sign-in branding](https://developers.google.com/identity/branding-guidelines).

### Адреса возврата и шаблоны писем

В **Authentication → URL Configuration** добавьте точные адреса в **Redirect URLs**. Используйте только те адреса, по которым реально открывается POHUDEL.

| Среда                                      | Redirect URL                                                                                                    |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Vite на ПК                                 | `http://localhost:5173/auth/callback`                                                                           |
| Preview на ПК, если используется localhost | `http://localhost:4173/auth/callback`                                                                           |
| Preview на ПК, если используется 127.0.0.1 | `http://127.0.0.1:4173/auth/callback`                                                                           |
| Preview на iPhone по LAN                   | `http://192.168.0.101:4173/auth/callback` при таком адресе ПК. Если IP изменился, подставьте текущий IP         |
| Preview на iPhone по локальному DNS        | Например, `http://pohudel.local:4173/auth/callback`, если имя разрешается на iPhone и открывает этот же preview |
| Продакшен                                  | `https://<ваш-домен>/auth/callback`                                                                             |

**Site URL** — адрес приложения по умолчанию без маршрута, например `https://<ваш-домен>`. Для тестового проекта с прямым LAN IP укажите `http://192.168.0.101:4173` как Site URL. Текущий исходный код Supabase Auth пропускает адрес с совпадающими схемой, хостом и портом Site URL ещё до проверки IP, а отдельный IP-адрес вне этого правила может отклонить до проверки Redirect URLs. Если продакшен-ссылки уже работают через Site URL проекта, сохраните его и используйте точное локальное DNS-имя в Redirect URLs или HTTPS-стенд. Открывайте POHUDEL именно по выбранному адресу. Смена хоста, схемы или порта меняет origin, а с ним и доступную браузеру IndexedDB. [Настройка Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [Проверка URL в Supabase Auth](https://github.com/supabase/auth/blob/master/internal/utilities/request.go)

Оставьте `VITE_APP_ORIGIN` пустым для одной сборки на нескольких разрешённых адресах. По умолчанию callback строится от `window.location.origin`. Для отдельной среды можно задать `VITE_APP_ORIGIN` в `.env.local` или настройках сборки. Значение должно совпадать с origin открытой страницы, иначе приложение останавливает запрос. Это сохраняет PKCE verifier и возврат Google в том origin, где начался вход. После изменения переменной перезапустите dev-сервер или пересоберите preview. В Google Cloud Authorized redirect URI остаётся callback **Supabase**, `https://<project-ref>.supabase.co/auth/v1/callback` (либо точный URL, показанный настройками провайдера).

#### Настройка писем с кодом

1. В **Authentication → Sign In / Providers → Email** оставьте **Confirm email** включённым. Проверьте длину кода, срок действия и политику паролей. Сам Supabase определяет требования к паролю и срок действия OTP. При необходимости укажите точные значения проекта в `VITE_AUTH_MIN_PASSWORD_LENGTH` и `VITE_AUTH_OTP_LENGTH`, затем пересоберите приложение. Без этих значений требования к паролю проверяет сервер, а поле кода принимает цифровые коды длиной 6–10 символов. Пауза перед повтором по умолчанию 60 секунд. `VITE_AUTH_RESEND_SECONDS` задаёт только таймер интерфейса и не меняет ограничения сервера.
2. В **Authentication → Email Templates → Confirm signup** установите тему `POHUDEL · Код подтверждения / Verification code` и вставьте полный HTML из [confirmation.html](../../../supabase/templates/confirmation.html). Повторная отправка использует тот же шаблон.
3. В **Authentication → Email Templates → Reset password** установите тему `POHUDEL · Код восстановления / Recovery code` и вставьте полный HTML из [recovery.html](../../../supabase/templates/recovery.html). Оба шаблона используют `{{ .Token }}`. Они подходят для Русского и Английского и не требуют перехода по ссылке. Для старых писем и Google по-прежнему действует callback, настроенный выше.
4. Если письмо не приходит, откройте **Logs → Auth Logs** (источник `auth_logs`) и найдите запрос по времени и маршруту `/signup`, `/resend` или `/recover`. Проверьте статус HTTP и код ошибки. **Authentication → Users** покажет, подтверждён ли одноразовый тестовый адрес. **Authentication → Rate Limits** показывает лимиты. Встроенный почтовый сервис Supabase отправляет только на разрешённые адреса команды и ограничен двумя письмами в час на проект. Для остальных адресов настройте **Authentication → SMTP Settings** и проверьте события доставки, отказы, карантин и спам у почтового провайдера. HTTP 200 означает принятие запроса. При восстановлении он может прийти для отсутствующего адреса.
5. Для отдельного локального стека конфигурация в `supabase/config.toml` включает подтверждение и оба шаблона. Коды можно читать в локальном Mailpit. Изменения локального файла не применяются к облачному проекту. [Шаблоны Supabase](https://supabase.com/docs/guides/auth/auth-email-templates) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Лимиты](https://supabase.com/docs/guides/auth/rate-limits)

#### Проверка OTP на физическом iPhone

1. Пересоберите preview командой `npm.cmd run build` и запустите `npm.cmd run preview -- --host 0.0.0.0 --port 4173 --strictPort`. В Safari откройте прежний LAN-адрес. Используйте одноразовый аккаунт и гостевую тестовую запись.
2. Создайте аккаунт, перейдите в почту в другом приложении, вернитесь в Safari, вставьте код и проверьте результат. Повторите с обновлением страницы на этапе ввода кода. В сессии вкладки восстанавливаются адрес и таймер. Пароль и код нужно вводить заново. После закрытия вкладки начните с формы входа или регистрации. Для уже зарегистрированного неподтверждённого адреса есть действие «У меня есть код подтверждения».
3. Проверьте неверный или истёкший код, повторную отправку после таймера и отсутствие дубля аккаунта. Supabase может вернуть один код ошибки `otp_expired` и для неверного, и для истёкшего значения. Проверьте, что после подтверждения приложение открывает хранилище подтверждённого UUID. Для существующего профиля ожидается главный экран, для нового — настройка профиля. После выхода гостевая запись должна быть доступна.
4. Выйдите, запросите восстановление, введите код из нового письма и сохраните пароль. После смены приложение оставляет текущую подтверждённую сессию этого устройства. Проверьте вход с новым паролем отдельно. Форма смены пароля открывается по разрешению, привязанному к ID сессии и хранящемуся в памяти до 15 минут. После перезагрузки на самой форме смены пароля запросите новый код. Проверьте также вход через Google в отдельном прогоне с настроенным callback. Для продакшена используйте HTTPS.

## PostgreSQL and RLS

The schema requires PostgreSQL 15 or later. Apply migrations in timestamp order. `20261124000100_account_data.sql` creates the schema. `20261124000200_private_data_api_access.sql` restricts all 14 tables to permanent authenticated accounts and revokes explicit Data API grants on the revision trigger function. The app's offline guest mode is independent of Supabase anonymous sign-ins.

Run `supabase/tests/account_data_rls.sql` with `psql -v ON_ERROR_STOP=1 -f supabase/tests/account_data_rls.sql` connected to the disposable database as its administrator. It seeds two fixture identities, switches to the API roles using JWT claims, checks ownership, cross-owner writes and references, duplicate diary links and deletion behavior, and rolls back. The script can also run on PostgreSQL WASM with an `auth.users` and `auth.uid()` test shim. It does not exercise Supabase's HTTP, token issuance, or email delivery.

The schema has owner-scoped rows for profiles, targets, language, weight, food metadata, custom recipes, ingredients, favorites, day plans, planned meals, diary, planner settings, shopping lists, and shopping items. Starter recipes remain app seed data. Composite foreign keys include the authenticated owner's ID. Nutrition and quantity columns use constrained decimal values. Localized strings, recipe steps, and historical food and recipe snapshots use JSONB. A deleted plan leaves the diary snapshot and its stable provenance intact.

Each table has four owner policies using `auth.uid()` and a restrictive policy that requires `is_anonymous: false` in the signed JWT. The Data API role `authenticated` has only `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on these tables. The `anon` role has no table access. Server triggers assign revisions, write timestamps, and tombstone timestamps. Phase 6 must add checked RPCs and atomic change-feed writes before enabling synchronization. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [anonymous Auth sessions](https://supabase.com/docs/guides/auth/auth-anonymous).

### Apply to a new hosted project

Run the following from the repository root in PowerShell. Use an authorized Supabase dashboard account for CLI login. The Vite publishable key is for the application.

```powershell
npx.cmd supabase@3.3.0 login
if (-not (Test-Path 'supabase/config.toml')) { npx.cmd supabase@3.3.0 init }
$projectRef = Read-Host 'Project reference from the Supabase dashboard'
npx.cmd supabase@3.3.0 migration list "--remote=$projectRef"
npx.cmd supabase@3.3.0 db query "--remote=$projectRef" --read-only --file supabase/checks/account_data_preflight.sql
npx.cmd supabase@3.3.0 db push "--remote=$projectRef" --dry-run --skip-vault
```

Verify that the target matches the project you intend to use. For a new project, the preflight should return `supports_required_postgres = true` and `existing_objects = []`. The dry run should list just the two POHUDEL migrations in order. If the registry already shows the first migration as applied, compare its installed schema before proceeding with the second migration alone. Stop if objects exist without corresponding migration history or if the CLI lists unexpected migrations.

Run the following separately after reviewing the dry run. Confirm only the expected target and migrations at the CLI prompt.

```powershell
npx.cmd supabase@3.3.0 db push "--remote=$projectRef" --skip-vault
npx.cmd supabase@3.3.0 migration list "--remote=$projectRef"
```

Both timestamps should now appear in the remote history. Before enabling real synchronization, verify the project’s Data API exposes `public` and exercise the API with two test accounts. Run the fixture SQL only on an isolated database. See [Supabase CLI workflow](https://supabase.com/docs/guides/local-development/cli-workflows) and [Data API privileges](https://supabase.com/docs/guides/api/securing-your-api).

## Local data and sessions

The existing guest IndexedDB `pohudel` stays at version 3 with the same tables and keys. Registration or sign-in leaves that database untouched. Each account repository is a separate database keyed by Supabase project and verified user UUID. Ordinary app navigation and export bind directly to that repository, including during asynchronous writes. After logout the private views unmount and the guest dataset becomes active again. Caches are isolated within the app, with no protection against someone controlling the browser profile or same-origin scripts.

Initial profile restoration uses the account-scoped settings RPC to read `nutrition_profiles`, `nutrition_targets` and `user_preferences` together. It validates ownership and settings, and handles deleted rows. A local transaction writes only if settings are still missing. If the account is new or the user chooses local setup after a connection failure, onboarding proceeds. JSON export contains the active device's cached dataset.

The SDK retains its Auth session for this origin. POHUDEL uses `getUser` for online identity verification. If a loaded SDK session still identifies a previously verified account, a connection failure can open its local cache with an explicit unverified status. If the SDK cannot restore the session, the app uses guest mode. The device language preference and PWA shell work independently of the account.

## Account deletion status

`supabase/functions/delete-account` contains the server-side handler. It requires a permanent, verified identity, an explicit confirmation, and a password or OAuth sign-in recorded within five minutes in the verified token's authentication method claims. The Auth Admin API deletes the verified caller. Each private table has an owner foreign key that cascades when the Auth user is deleted. The service role key is read only on the server. The handler and SQL cascades have local tests.

The Edge Function is not deployed and the application keeps deletion unavailable. Before enabling it, verify the Edge runtime and Auth claims against disposable password and Google accounts, then add provider-specific reauthentication and confirm the account ID across the flow. After success, stop sync, clear the deleted account's session and local cache, and leave guest storage and downloaded exports intact. Document backup retention and verify the expiry of outstanding access tokens. Run the SQL fixture only on a disposable database. See [Supabase account deletion](https://supabase.com/docs/guides/auth/managing-user-data#deleting-users) and [Edge Function authorization](https://supabase.com/docs/guides/functions/auth-headers).

## Phase 6 synchronization contract

The account coordinator uses the existing Dexie journal and Phase 6A RPCs. Local changes and their queued snapshots commit together. The server scopes each request to the verified account. Web Locks coordinate tabs in the same browser. Revision conflicts persist locally until explicitly resolved. Downloads are checkpointed in the same local transaction that applies the changes.

## Phase 6A cloud data API

`openCloudRepository(client, expectedOwner)` binds the typed Supabase client after verifying its permanent Auth user. The expected account is rechecked in each RPC against `auth.uid()` and the signed `is_anonymous` claim. Functions run as the caller with the existing table RLS and an empty search path. Anonymous execution is revoked. Identifiers used in SQL are derived from a fixed relation list or the schema; payload values are bound parameters. Existing table privileges remain compatible with the two deployed migrations. Applications should use RPC writes for revision checks and deletion tracking; raw Data API writes do not have the repository's write contract.

| Tables                                                        | Keys within an account and notes                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nutrition_profiles`, `nutrition_targets`, `user_preferences` | One row each. Target values for the three modes are supported. Goal mode, saved custom values and effective-date history live in `goal_configuration`. Preferences can represent goals for a user without measurements. Legacy language values are preserved and app language is device-local. |
| `weight_measurements`, `meal_plans`                           | Local calendar date, one parent row per day.                                                                                                                                                                                                                                                   |
| `food_records`, `diary_entries`                               | Stable food key or diary UUID. Diary stores a nutrition snapshot; food sources and plan provenance are optional references.                                                                                                                                                                    |
| `recipes`, `recipe_ingredients`, `recipe_favorites`           | Recipe UUID, recipe UUID plus ingredient position, or recipe key. Starter recipes are bundled; their favorites and planned snapshots use a shared starter key.                                                                                                                                 |
| `planned_meals`, `planner_preferences`                        | Planned meal UUID under an account/date plan and an account singleton for planner options. Logged state comes from active diary links.                                                                                                                                                         |
| `shopping_lists`, `shopping_items`                            | List key and item UUID. Items reference a list under the same owner.                                                                                                                                                                                                                           |

Every table exposes typed key lookup, keyset listing, insert, revision-checked update, soft removal, explicit revision-checked restore, and incremental retrieval. Cloud records include metadata and validated database fields. Domain mapping preserves numeric values, nullability, dates and snapshots, with no nutrition recalculation. New custom recipe photo uploads are outside these operations. Each compound operation uses one RPC and returns persisted row revisions. The helpers support profile/target/settings saves, replacement of a recipe's ingredient set, plan saves and copies, shopping list saves and idempotent planned-to-diary logging. An ingredient guard compares the complete collection of revisions while holding the account's transaction lock.

The write RPC checks the supplied revision while holding the row lock. Missing or inaccessible rows are indistinguishable, and a stale write receives a conflict with the current revision when the caller can see the row. Soft removal emits tombstones for logical children of a profile, recipe, meal plan or shopping list. Meal history and recipe snapshots remain intact. Natural keys such as a date or favorite key can be reused only through explicit restore with the tombstone's revision.

The sequence in migration `20261124000300` orders committed changes within an account. A transaction holds its account lock while issuing cursors. Per-table change queries are indexed and return the latest state for each changed row, including tombstones. Revisions and cursors are carried as decimal strings so the SDK does not round PostgreSQL integers. Before consuming incremental pages, bootstrap with a keyset scan. Existing records start with cursor zero, so pull changes from zero after scanning and deduplicate by record and revision. The API does not retain every intermediate revision or acknowledge operation IDs. A retry of a general write must reconcile by key and revision; only planned-to-diary logging returns the existing active entry on a repeat. Durable acknowledgments and checkpoints belong to Phase 6B.

### Phase 6A verification

Run the SQL fixtures on a disposable local Supabase database after applying all migrations. They run in transactions and roll back their fixtures:

```powershell
npx.cmd supabase@3.3.0 db query --local --file supabase/tests/account_data_rls.sql
npx.cmd supabase@3.3.0 db query --local --file supabase/tests/cloud_operations.sql
```

Preview the remote migration with `npx.cmd supabase@3.3.0 db push --dry-run "--remote=$projectRef" --skip-vault`. Review only the expected migration before choosing to deploy. The first two applied migrations are unchanged.

After migration deployment on a project dedicated to testing, provision two distinct confirmed email/password accounts reserved for destructive fixtures. Set `POHUDEL_TEST_A_EMAIL`, `POHUDEL_TEST_A_PASSWORD`, `POHUDEL_TEST_A_ID` and the corresponding `POHUDEL_TEST_B_*` values through your shell or secret manager. Set `POHUDEL_TEST_PROJECT_ORIGIN` to the same origin as `VITE_SUPABASE_URL` and `POHUDEL_TEST_DISPOSABLE_ONLY=yes`. The runner uses the public key only, verifies both account IDs and creates a new uniquely named fixture. The fixture is soft-deleted on success. If a check fails, it may remain in the disposable account. Keep test credentials out of Git and terminal output.

```powershell
node --disable-warning=ExperimentalWarning --experimental-strip-types --env-file-if-exists=.env.local scripts/cloud-smoke.mjs
```

## Phase 6B account synchronization

- Account IndexedDB version 5 extends the existing queue without discarding rows or diary revisions. It queues configured profiles, weights, user-owned and used or favorite foods, custom recipes and starter favorites, planned meals, planner settings and shopping items. A legacy no-target placeholder does not create a competing cloud profile. The version-3 guest database stays separate.
- Profile, current targets and account goal configuration write together. A composite revision includes all three row revisions. The latest server change sequence orders the composite snapshots. An empty response cannot remove local settings. The conflict choice preserves goal history on dates unique to either side and uses the selected version on overlapping dates.
- Diary, weight, foods, planned meals and shopping use row revisions and tombstones. Recipe content and ingredients use a single checked transaction. Starter favorites use cloud references only. The active diary keeps food snapshots and uses stable plan provenance for logged meals.
- A planned meal creates its day parent when needed. Shopping items create the application's single `local` list when needed. Empty day parents and additional named shopping lists have no local UI representation. Removing a planned meal leaves the diary intact. An old plan snapshot whose custom recipe no longer exists on the server cannot be uploaded as a newly planned meal under the current foreign-key rules.
- Independent cursor positions are saved together with the data. Version 5 rescans by stable key, then uses incremental server sequences. Retry reconciliation accepts an existing row only if its content matches the queued intent. Sync starts on login, new work, reconnect, foreground and manual request.
- Guest import covers supported account records after explicit confirmation. It skips existing identities and tombstones rather than overwriting account records. Bundled recipes and products are only offered when they carry relevant user data. Language and local image files remain on the device. If two devices create equivalent foods under different IDs, the unique cloud signature prevents duplicates, and the local duplicate stays available for explicit resolution.

### Phase 6B — проверка на реальном Supabase

Используйте отдельный подтверждённый аккаунт с email и паролем. Для Node-проверки подойдёт аккаунт A из настройки Phase 6A. Значение `POHUDEL_TEST_DISPOSABLE_ONLY=yes` подтверждает, что аккаунт выделен для тестовых данных. Пароли вводите через `Read-Host -MaskInput` в отдельном окне PowerShell 7.1+. Они передаются только через окружение процесса. В `.env.local` нужны URL проекта и публичный ключ приложения.

```powershell
$testVars = @(
  'POHUDEL_TEST_PROJECT_ORIGIN', 'POHUDEL_TEST_DISPOSABLE_ONLY',
  'POHUDEL_TEST_A_EMAIL', 'POHUDEL_TEST_A_ID', 'POHUDEL_TEST_A_PASSWORD'
)
try {
  $env:POHUDEL_TEST_PROJECT_ORIGIN = 'https://mglswglyqvesxdurfukk.supabase.co'
  $env:POHUDEL_TEST_A_EMAIL = (Read-Host 'Email выделенного тестового аккаунта').Trim()
  $env:POHUDEL_TEST_A_ID = ([guid](Read-Host 'User UID из Supabase Authentication')).ToString()
  $env:POHUDEL_TEST_A_PASSWORD = Read-Host 'Пароль тестового аккаунта' -MaskInput
  $env:POHUDEL_TEST_DISPOSABLE_ONLY = 'yes'
  node --disable-warning=ExperimentalWarning --experimental-strip-types --env-file=.env.local scripts/diary-sync-live.mjs
  Write-Host "Код завершения $LASTEXITCODE"
} finally {
  foreach ($name in $testVars) {
    Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
  }
}
```

Скрипт использует реальные Auth и RPC, два временных IndexedDB-кэша в процессе Node и третий гостевой кэш. Он не обращается к браузерным базам. При успешном прохождении остаются только мягко удалённые тестовые записи с префиксом `phase6b-`. При ошибке скрипт показывает этап и пометку текущего прогона, если успел начать запись. Код 2 означает пропуск без сетевых запросов. Проверку React-интерфейса, Web Locks и service worker выполните отдельно в браузере.

Для расширенного прогона добавьте аргумент `--account-fixtures` после имени скрипта. Он требует свежий выделенный аккаунт без облачного профиля и настроек планировщика. Расширенный прогон создаёт тестовые настройки, вес, рецепт, план и покупки. Эти данные остаются в выделенном аккаунте после проверки.

### Профиль и нормы на двух устройствах

На клиенте A сохраните заполненный профиль и свою норму 3 491 ккал, белки 218 г, углеводы 396 г, жиры 115 г. Дождитесь нулевой очереди. Войдите в тот же тестовый аккаунт на B либо нажмите «Синхронизировать сейчас», если сеанс открыт. Проверьте возраст, рост, текущий вес, пол для формулы, активность, цель и значения на главной. На B смените режим целей и подтвердите его, затем синхронизируйте B и A. Сверьте режим, значения и дневник на обоих клиентах. Поддерживаются также проверочные сценарии с историческим измерением, закладкой продукта, созданием рецепта, блокировкой блюда и отметкой покупки.

### Ручная проверка в двух профилях браузера

1. В корне проекта выполните `npm.cmd run build`, затем `npm.cmd run preview -- --host localhost --port 4173 --strictPort`. Откройте `http://localhost:4173/` в двух **новых обычных профилях** Chrome или Edge. Назовите их A и B. Две вкладки одного профиля используют общую IndexedDB. Перед тестом выберите русский язык на обоих клиентах. Для записи используйте сегодняшнюю дату и уникальный префикс, например `6B-1124-1530`.
2. **Гостевой маркер.** В A без входа выберите «Начать вести дневник без нормы», если показан онбординг. В дневнике нажмите «Добавить запись» → «Свой продукт», задайте 100 ккал, Б 4 г, Ж 2 г, У 8 г на 100 г и сохраните запись `<префикс>-GUEST` с порцией 73 г. Не подтверждайте гостевой импорт в ходе этого прогона.
3. **Подготовка облачной записи.** Войдите в A по email и паролю тестового аккаунта. Если требуется, завершите локальное начало работы без нормы. В разделе «Профиль и настройки → Аккаунт → Синхронизация данных аккаунта» дождитесь сообщения «Все изменения аккаунта синхронизированы» и нулевой очереди. В A создайте `<префикс>-SEED` на сегодня, 80 г, дождитесь синхронизации.
4. **Первичная загрузка.** Впервые войдите в B под тем же аккаунтом. При отсутствии облачного профиля выберите начало работы без нормы и в B. Дождитесь нулевой очереди, откройте тот же день. Должна появиться ровно одна `SEED` на 80 г. Проверьте, что `GUEST` отсутствует в обоих аккаунтных дневниках.
5. **A → B и B → A.** В A добавьте собственный продукт `<префикс>-ONLINE` на 100 г и дождитесь подтверждения. В B нажмите «Синхронизировать сейчас», откройте тот же день и проверьте, что запись появилась ровно один раз. В B откройте её редактирование и измените только порцию на 175 г. В A запустите обмен вручную. Ожидается одна та же запись на 175 г на обоих клиентах.
6. **Офлайн и перезагрузка.** В A откройте DevTools → Application → Service Workers и убедитесь, что worker активирован и страница им контролируется. При необходимости один раз обновите страницу онлайн. В DevTools → Network выберите `Offline` только в A. Создайте `<префикс>-OFFLINE` на 120 г, затем обновите страницу обычным способом при открытых DevTools. Запись должна сохраниться, статус — «Нет интернета — изменения сохранены на устройстве», очередь — не менее одного изменения. Запустите синхронизацию в B и убедитесь, что `OFFLINE` пока отсутствует.
7. **Возврат в сеть и дубли.** Верните A в `No throttling` и дождитесь статуса «Все изменения аккаунта синхронизированы». Запустите обмен в B. Проверьте запись `OFFLINE` на 120 г. Обновите оба клиента, повторите обмен и убедитесь, что `SEED`, `ONLINE` и `OFFLINE` отображаются по одному разу и очереди пусты.
8. **Удаление и гостевые данные.** В B удалите только `<префикс>-ONLINE`. Дождитесь подтверждения, синхронизируйте A и убедитесь, что запись отсутствует в обоих дневниках после перезагрузки. Выйдите из аккаунта в A и нажмите «Продолжить без аккаунта». В гостевом дневнике должна остаться одна запись `GUEST` на 73 г. Аккаунтные базы и данные сайта очищать не нужно.

Для отчёта фиксируйте этап, время и статус синхронизации. Пароль, токены и заголовки авторизации в отчёт не включайте.

### Перенос гостевых данных до настройки профиля

Только новая регистрация по email с подтверждённым OTP может показать предложение автоматически. При создании пользователя Supabase сохраняет случайную служебную метку попытки. После OTP клиент сверяет её и UUID с ответом `getUser()`, а предложение допускается один раз при переходе с экрана подтверждения. Метка служит для выбора интерфейса. Доступ и владение данными по-прежнему проверяются Supabase. Вход с паролем, восстановление и Google всегда оставляют перенос ручным. Новые записи копируются только после нажатия **Перенести данные** и завершения проверки облачного аккаунта. Совпадающие записи, облачные ревизии и гостевые оригиналы сохраняются. Полный импортированный профиль позволяет пропустить онбординг.

**Не сейчас** закрывает однократное предложение. **Продолжить без переноса** сохраняет отсрочку в аккаунтной базе. Запустить перенос позже можно в **Профиль и настройки → Аккаунт → Перенос гостевых данных**. При ошибке копирования повторите действие. Если копирование уже подтверждено локально, очередь возобновит отправку после подключения, а прогресс доступен в профиле.

Сохранение профиля, нормы, веса и записи очереди происходит атомарно в IndexedDB. При недоступном облаке можно выбрать **Продолжить локальную настройку** и сохранить профиль. Данные отправятся после возобновления обмена. На HTTP LAN для журнала используется UUID из `crypto.getRandomValues()`, а при отсутствии Web Locks вкладки согласуют обмен через краткосрочную блокировку в существующей базе аккаунта. Настройки service worker по-прежнему требуют подходящего защищённого контекста.

Для проверки на физическом iPhone используйте прежний LAN origin на порту 4173. Сохраните тестовую гостевую запись и профиль. Зарегистрируйтесь с OTP на одноразовый адрес, проверьте сводку и нажмите **Не сейчас**. После выхода откроется приветствие. Войдите в созданный аккаунт повторно и убедитесь, что сводка не появляется. Подтвердите перенос вручную в настройках. Выйдите, нажмите **Продолжить без аккаунта** и проверьте оригинал.

### Офлайн-проверка на HTTPS

1. Для тестового стенда подойдёт бесплатный план Netlify. В настройках сайта используйте Node 22.14 или новее, сборку `npm run build` и каталог публикации `dist`. Добавьте SPA rewrite `/* /index.html 200` в `dist/_redirects` при ручной загрузке сборки или задайте эквивалентную настройку хостинга. Откройте выданный адрес `https://<site>.netlify.app` с действительным сертификатом. В переменных сборки задайте только публичный URL и publishable key тестового Supabase. Для Google и старых ссылок добавьте точный HTTPS-адрес `/auth/callback` в Supabase. [Настройка Vite на Netlify](https://docs.netlify.com/build/frameworks/framework-setup-guides/vite/) · [HTTPS Netlify](https://docs.netlify.com/manage/domains/secure-domains-with-https/https-ssl/)
2. Локально после `npm run build` можно выполнить `node scripts/check-pwa.mjs`. Проверка читает сгенерированный service worker и сверяет список статических ресурсов, навигацию по маршрутам приложения и исключение путей API. Сервис-воркер регистрируется уже на приветствии. Его кэш содержит оболочку и статические ресурсы, ответы Auth и Data API в него не добавляются.
3. На iPhone откройте новый HTTPS-адрес в Safari, добавьте PWA на экран «Домой» и откройте установленную PWA онлайн. При помощи Safari Web Inspector проверьте, что worker активен и контролирует страницу. Выберите гостевой режим, добавьте тестовую запись, включите авиарежим и убедитесь, что Wi‑Fi выключен. Закройте PWA, откройте заново и проверьте дневник и переходы.
4. Для аккаунта войдите онлайн в той же установленной PWA под одноразовым аккаунтом, дождитесь первоначального обмена и проверьте наличие локального дневника. Затем в авиарежиме добавьте запись, полностью закройте PWA, откройте её и проверьте запись и очередь. После возвращения сети дождитесь синхронизации и проверьте запись в другом браузере. Отдельно проверьте предупреждение при выходе с ненулевой очередью, экран приветствия после успешного выхода и сохранение очереди при повторном входе. Вход, регистрация и серверная отправка требуют подключения.

**Перенос между HTTP и HTTPS.** Гостевая IndexedDB текущего LAN-адреса остаётся под этим origin. На HTTPS она появится только через поддерживаемое копирование: откройте старый адрес, войдите в нужный аккаунт, явно подтвердите гостевой перенос в настройках и дождитесь облачного подтверждения. Затем войдите в тот же аккаунт на HTTPS и проверьте полученные записи. Уникальные и поддерживаемые записи переносятся через облако, локальные файлы фото остаются на исходном устройстве. JSON-экспорт можно сохранить как копию для просмотра. В приложении нет функции восстановления из JSON. Не очищайте данные старого адреса.

Если сохранение повторно завершится ошибкой, после остановки preview запустите `npm.cmd run dev -- --host 0.0.0.0 --port 4173 --strictPort` и воспроизведите её по прежнему адресу. В Safari Web Inspector на Mac скопируйте только записи `[POHUDEL] storage.saveProfile` и `[POHUDEL] onboarding.saveProfile`. Они показывают этап, имя ошибки, состояние сессии и факт отката профиля и очереди. [Как подключить Safari Web Inspector](https://webkit.org/web-inspector/enabling-web-inspector/)

### Автоматический обмен Chrome ↔ Opera, офлайн и импорт

1. Повторите подготовку выше с отдельным обычным профилем Chrome (A) и обычным профилем Opera (B). Используйте один одноразовый аккаунт. Сначала дождитесь первоначальной загрузки на обоих клиентах.
2. В A добавьте запись с новым префиксом и дождитесь подтверждения. В Opera оставьте вкладку POHUDEL активной. Проверьте получение записи в течение примерно минуты при работающей сети. Затем измените порцию в Chrome, переключив Opera на другую вкладку, и вернитесь в POHUDEL. Проверьте новую порцию без нажатия «Синхронизировать сейчас». Повторите в обратном направлении. Откройте ещё одну вкладку POHUDEL в том же профиле Opera и убедитесь, что обе показывают одну запись.
3. В A убедитесь, что сервис-воркер контролирует страницу. В DevTools выключите `Bypass for network`, если эта настройка включена. Затем в Network включите `Offline` и внесите два изменения — добавьте продукт в дневник и добавьте позицию в список покупок через «План питания → Список покупок». Проверьте статус офлайн и увеличение очереди. Выполните обычное обновление страницы, сохранив режим `Offline`, и проверьте обе записи и очередь. В B их пока быть не должно.
4. В A верните `No throttling` и дождитесь автоматического подтверждения и нулевой очереди. В B вернитесь на вкладку POHUDEL и проверьте обе записи. В списке покупок нажмите Tab до флажка новой позиции и дважды нажмите Пробел. Проверьте видимый фокус и смену состояния в обе стороны. Обновите страницы и проверьте отсутствие дублей.
5. Для проверки импорта сделайте отдельный прогон с новым префиксом гостевой записи. Войдите, откройте «Профиль и настройки → Аккаунт → Перенос гостевых данных». Проверьте сообщение о наличии данных в облаке. Нажмите «Позже», обновите страницу, возобновите перенос и подтвердите его. Дождитесь подтверждения облаком. Проверьте одну импортированную запись в B и исходную гостевую запись после выхода из аккаунта в A. Не очищайте данные сайта.
6. На физическом iPhone добавьте PWA на экран «Домой» из Safari. Один раз откройте её онлайн, войдите этим же тестовым аккаунтом и дождитесь синхронизации. В авиарежиме повторите шаг 3. Сверните и снова откройте приложение, затем проверьте запуск из закрытого состояния. Включите сеть, вернитесь в приложение и проверьте очередь и появление записей на настольном клиенте. Проверьте флажок касанием по подписи.
