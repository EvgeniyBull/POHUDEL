# Supabase Phase 5

Guest mode remains the default. Phase 5 connects only to **Supabase Auth** when configured. Each verified account gets a separate local dataset. The app does not use the PostgreSQL tables for nutrition persistence in this phase.

## Configure Auth

1. Create a dedicated test Supabase project. In the project API settings, copy the project URL and its publishable key (`sb_publishable_…`). Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Restart Vite or rebuild the PWA. Both options enter the browser bundle. Keep secret and service-role keys and the database password out of Vite.
2. Enable the Email provider and Confirm Email under Authentication. Set the minimum password length to 8. Supabase enforces any additional password policy on the server. Configure delivery for your authorized test addresses and check the provider’s mail settings before testing registration, resend, or password recovery.
3. Under Authentication → URL Configuration, set the Site URL to the HTTPS production origin. Allow exact redirects such as `http://localhost:5173/auth/callback` and `https://your-pohudel-host/auth/callback`. Add other trusted test origins individually if needed. Serve client routes through the SPA fallback.
4. In Authentication → Email Templates, set the link for **Confirm signup** to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email` and for **Reset password** to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`. In HTML attributes, encode the separator as `&amp;`. The application supplies the callback URL via the SDK, removes the token query when the callback opens, and redeems the hash with `verifyOtp`. The stock templates that return a PKCE code or an implicit token fragment need to be replaced with these links. Configure the web host to redact Auth callback query strings from access logs.
5. Verify in two isolated browser profiles: sign up, resend, confirm, sign in, reload, sign out, recover the password, and reopen a used or expired link. Sign in with another account on the first browser and verify it sees only its own local data. Run the same workflow on a test PWA origin before release.

Official references: [Password authentication](https://supabase.com/docs/guides/auth/passwords), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), and [email templates](https://supabase.com/docs/guides/auth/auth-email-templates).

## PostgreSQL and RLS

The versioned migration in `supabase/migrations` is the first migration. Apply it to a **disposable** Supabase instance with the CLI or SQL editor. For CLI setup, initialize Supabase CLI configuration when it is absent, start the isolated local stack, then run `supabase migration up --local`. On a dedicated linked project, review `supabase db push --dry-run` before applying `supabase db push`. Never reset an instance containing user data.

Run `supabase/tests/account_data_rls.sql` with `psql -v ON_ERROR_STOP=1 -f supabase/tests/account_data_rls.sql` connected to the disposable database as its administrator. It seeds two fixture identities, switches to the API roles using JWT claims, checks ownership, cross-owner writes and references, duplicate diary links and deletion behavior, and rolls back. The script can also run on PostgreSQL WASM with an `auth.users` and `auth.uid()` test shim. It does not exercise Supabase's HTTP, token issuance, or email delivery.

The schema has owner-scoped rows for profiles, targets, language, weight, food metadata, custom recipes, ingredients, favorites, day plans, planned meals, diary, planner settings, shopping lists, and shopping items. Starter recipes remain app seed data. Composite foreign keys include the authenticated owner's ID. Nutrition and quantity columns use constrained decimal values. Localized strings, recipe steps, and historical food and recipe snapshots use JSONB. A deleted plan leaves the diary snapshot and its stable provenance intact.

The four policies on each owned table use `auth.uid()`. Anonymous roles receive no table grants here. Server triggers assign revisions, write timestamps, and tombstone timestamps. The existing direct table policies are for scoped CRUD. Phase 6 must add checked RPCs and atomic change-feed writes before enabling synchronization. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Local data and sessions

The existing guest IndexedDB `pohudel` stays at version 3 with the same tables and keys. Registration or sign-in leaves that database untouched. Each account repository is a separate database keyed by Supabase project and verified user UUID. Ordinary app navigation and export bind directly to that repository, including during asynchronous writes. After logout the private views unmount and the guest dataset becomes active again. Caches are isolated within the app, with no protection against someone controlling the browser profile or same-origin scripts.

The SDK retains its Auth session for this origin. POHUDEL uses `getUser` for online identity verification. If a loaded SDK session still identifies a previously verified account, a connection failure can open its local cache with an explicit unverified status. If the SDK cannot restore the session, the app uses guest mode. The device language preference and PWA shell work independently of the account. Account deletion is unavailable pending a privileged server operation with recent-authentication checks.

## Phase 6 synchronization contract

`sync-contract.ts` defines account-bound remote and journal interfaces. `sync-engine.ts` runs a transport-independent cycle with single-flight coordination, bounded batches, retry backoff, acknowledgments, tombstones, conflict handoff, and incremental cursors. It is unconnected to the browser UI and does not upload records. Implement the following with a configured test project:

- A Dexie journal in an additive upgrade of the **account caches**, using each business write transaction to add its outgoing mutation. Separate guest migration from journal processing. Coordinate tabs with a cross-tab lock or durable lease and never change the scope of an existing queue.
- A Supabase transport bound to a verified account. Use transactional RPCs to validate payloads, compare record revisions, deduplicate operation IDs, and emit tombstones and a per-account change feed. Allocate feed cursors in committed account order using an account-level write lock. Never use client clocks or a raw sequence from independent concurrent transactions as the download cursor. Group related updates such as profile and targets or recipe and ingredients.
- A transactional remote-page applier that updates the cursor only after local writes commit. Hold later mutations to the same record behind the oldest unsent one. Preserve the local pending payload and remote revision on a conflict. Resolve explicitly before rebasing, and retain tombstones until clients can safely catch up.
- A consent-based guest import that retains the guest database through interruption, verifies uploaded IDs and relations, and handles an existing remote dataset without silent merges. Map uploaded photos to private storage and enforce storage ownership policies. Test migration, retries, account switching, and two-device round trips against the actual test project.
