# Supabase Phase 5

Guest mode remains the default. Each verified account gets a separate local dataset. Authentication uses **Supabase Auth** when configured. If a verified account opens an empty local cache, the app can restore its existing profile and exact nutrition targets from PostgreSQL. A local profile takes precedence. The app does not upload nutrition changes yet.

## Configure Auth

1. Create a dedicated test Supabase project. In the project API settings, copy the project URL and its publishable key (`sb_publishable_…`). Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Restart Vite or rebuild the PWA. Both options enter the browser bundle. Keep secret and service-role keys and the database password out of Vite.
2. Enable the Email provider and Confirm Email under Authentication. Set the minimum password length to 8. Supabase enforces any additional password policy on the server. Configure delivery for your authorized test addresses and check the provider’s mail settings before testing registration, resend, or password recovery.
3. Under Authentication → URL Configuration, set the Site URL to the HTTPS production origin. Allow exact redirects such as `http://localhost:5173/auth/callback` and `https://your-pohudel-host/auth/callback`. Add other trusted test origins individually if needed. Serve client routes through the SPA fallback.
4. The stock email links can return a PKCE code to the browser that started the flow. For confirmation or recovery in a different browser, use **Confirm signup** with `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email` and **Reset password** with `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` under Authentication → Email Templates. In HTML attributes, encode the separator as `&amp;`. The callback clears its URL and handles token hashes with `verifyOtp` and codes with `exchangeCodeForSession`. It uses the SDK's recovery result to authorize the password reset form. Configure the web host to redact callback query strings from access logs.
5. Verify in two isolated browser profiles: sign up, resend, confirm, sign in, reload, sign out, recover the password, and reopen a used or expired link. Sign in with another account on the first browser and verify it sees only its own local data. Run the same workflow on a test PWA origin before release.

Official references: [Password authentication](https://supabase.com/docs/guides/auth/passwords), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), and [email templates](https://supabase.com/docs/guides/auth/auth-email-templates).

### Google OAuth

Enable Google in Supabase Auth. Keep the Google client secret in the provider configuration. The authorized Google redirect URI is the **Supabase** OAuth callback shown in that configuration. Allow the application's exact `/auth/callback` URL separately in Supabase Auth. If Google's app is in Testing mode, have an approved test user complete sign-in. No changes to the Google project's publishing status are needed to test.

The app uses an authorization-code flow with PKCE and asks for `openid email profile`. It restores the prior allowed in-app path using a short-lived session-storage entry. Supabase decides whether Google and email identities resolve to the same user. POHUDEL keys the cache by the verified UUID and never merges records by matching email addresses. The profile page displays supported linked methods. Manual account linking remains outside this implementation.

Official references: [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking), and [Google sign-in branding](https://developers.google.com/identity/branding-guidelines).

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

The initial profile read joins `nutrition_profiles` and `nutrition_targets` through the deployed foreign key. The query is account-scoped, filters deleted profiles, and validates both owners and the resulting domain values. A local transaction writes only if settings are still missing. If the account is new or the user chooses local setup after a connection failure, onboarding proceeds. This read restores profile and targets only. JSON export contains the active device's cached dataset.

The SDK retains its Auth session for this origin. POHUDEL uses `getUser` for online identity verification. If a loaded SDK session still identifies a previously verified account, a connection failure can open its local cache with an explicit unverified status. If the SDK cannot restore the session, the app uses guest mode. The device language preference and PWA shell work independently of the account.

## Account deletion status

`supabase/functions/delete-account` contains the server-side handler. It requires a permanent, verified identity, an explicit confirmation, and a password or OAuth sign-in recorded within five minutes in the verified token's authentication method claims. The Auth Admin API deletes the verified caller. Each private table has an owner foreign key that cascades when the Auth user is deleted. The service role key is read only on the server. The handler and SQL cascades have local tests.

The Edge Function is not deployed and the application keeps deletion unavailable. Before enabling it, verify the Edge runtime and Auth claims against disposable password and Google accounts, then add provider-specific reauthentication and confirm the account ID across the flow. After success, stop sync, clear the deleted account's session and local cache, and leave guest storage and downloaded exports intact. Document backup retention and verify the expiry of outstanding access tokens. Run the SQL fixture only on a disposable database. See [Supabase account deletion](https://supabase.com/docs/guides/auth/managing-user-data#deleting-users) and [Edge Function authorization](https://supabase.com/docs/guides/functions/auth-headers).

## Phase 6 synchronization contract

`sync-contract.ts` defines account-bound remote and journal interfaces. `sync-engine.ts` runs a transport-independent cycle with single-flight coordination, bounded batches, retry backoff, acknowledgments, tombstones, conflict handoff, and incremental cursors. It is unconnected to the browser UI and does not upload records. Implement the following with a configured test project:

- A Dexie journal in an additive upgrade of the **account caches**, using each business write transaction to add its outgoing mutation. Separate guest migration from journal processing. Coordinate tabs with a cross-tab lock or durable lease and never change the scope of an existing queue.
- A Supabase transport bound to a verified account. Use transactional RPCs to validate payloads, compare record revisions, deduplicate operation IDs, and emit tombstones and a per-account change feed. Allocate feed cursors in committed account order using an account-level write lock. Never use client clocks or a raw sequence from independent concurrent transactions as the download cursor. Group related updates such as profile and targets or recipe and ingredients.
- A transactional remote-page applier that updates the cursor only after local writes commit. Hold later mutations to the same record behind the oldest unsent one. Preserve the local pending payload and remote revision on a conflict. Resolve explicitly before rebasing, and retain tombstones until clients can safely catch up.
- A consent-based guest import that retains the guest database through interruption, verifies uploaded IDs and relations, and handles an existing remote dataset without silent merges. Map uploaded photos to private storage and enforce storage ownership policies. Test migration, retries, account switching, and two-device round trips against the actual test project.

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
