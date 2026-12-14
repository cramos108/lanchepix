# Manual test checklist (RLS lock-down)

Do not run `rls_lockdown.sql` on production until go. Do not merge to `main`.

## claim_legacy_vendor takeover

After the lock-down script on a **test** project (or after you say go):

1. Owner A (anonymous) opens the app once. A listed pre-migration `vendor_id` is claimed. `legacy_vendor_claims.claimed_by` is A's uid and A is `dono` on `vendor_members`.
2. Second anonymous user B calls `select public.claim_legacy_vendor('<A vendor_id>');` → `vendor already claimed`. B's local Dexie `vendor_id` does not change.
3. B calls `select public.claim_legacy_vendor('<random uuid not in the allowlist>');` → `vendor not listed for legacy claim`. Local id unchanged.
4. B calls `select public.claim_legacy_vendor(auth.uid());` → `cannot claim auth user id`. Local id unchanged.
5. On the preview app, a refused claim shows a toast and does **not** rewrite settings to another vendor id.

Also: a helper already in `vendor_members` as `gerente`/`ajudante` calling claim on that vendor → `already a member of this vendor`. One auth uid can claim at most one listed id. After `legacy_claim_config.claim_deadline` (30 days), new claims fail with `legacy claim window closed`.

## Cross-tenant writes

As authenticated user B (not a member of vendor A):

1. `insert into public.products (vendor_id, owner_id, name, price_cents) values ('<A>', auth.uid(), 'x', 100);` → RLS failure. Trigger sets `owner_id = vendor_id` (A) first; B is not a member of A. Same for `sales`, `customers`, and `settings` (including a fake Pix key). A's rows stay unchanged.
2. `update public.settings set plan = 'equipe' where vendor_id = auth.uid();` → `plan` stays `OLD.plan`. Inserts from the app force `plan = 'free'`. Stripe webhook with the service role can still set `pro` / `equipe`.
3. `insert into public.device_sessions (device_id, owner_id, role) values (auth.uid(), '<A>', 'dono');` → RLS failure.
4. Owner A still syncs products, sales, customers, and settings. A paired helper still reads the catalog, records sales, and (if allowed) edits prices. Helper catalog inserts stay blocked unless role is `dono`/`gerente`.

## Pairing (single-use, 2h, rate limit)

Keep the 6-digit UX. After the lock-down script on a **test** project:

1. Owner A generates a code. Helper B redeems it once and joins. B redeems the same code again → `code used` / toast "Este código já foi usado."
2. As one anonymous session, submit six wrong 6-digit codes. The sixth returns `pairing locked` (generic lockout, no remaining-attempt count). Wait 15 minutes or use a new uid.
3. As helper B, `select * from public.pairing_codes;` returns no rows. `dono`/`gerente` can still read their own codes.
4. Gerente cannot insert a row with `role = 'gerente'`. Dono can. New codes expire in 2 hours.

## Store backup (preview, live policies still open)

1. Owner-only **Proteger minha loja** converts anonymous → email; uid stays the same.
2. **Já tenho uma loja** on first launch and in Configurações: email OTP code (PWA), then Dexie rehydrates.
3. Helpers never see backup/restore; they re-pair as today.
4. After 10 sales without backup, the banner appears; dismiss lasts 7 days.

## Data-loss guards (sync / pairing / restore)

Do this on the preview app. Do not run SQL on production. Local Dexie stays until a confirmed `vendor_members` row exists for `auth.uid()` on the active owner id.

1. **Legacy helper with 3 unsynced sales re-pairs and the sales arrive.** Helper phone still has `linked_owner_id` from old pairing (no `vendor_members` row). Record 3 sales while offline (or while not a member). Catalog pull must not wipe them; console shows `sync pull skipped: empty list without confirmed membership`. Banner: "Peça um novo código ao dono para reconectar". Owner generates a new 6-digit code. Helper redeems it. The 3 dirty sales push under the new membership and appear on the owner's history.

2. **Owner before claim keeps its local catalog.** Owner phone has a local catalog, no `vendor_members` dono row yet (claim not done). Cloud product list is empty (RLS). Open the app / tap sync. Local products stay. Sync state shows "Ainda não vinculado" / "Not linked yet". Console: one-line skip log. After a successful claim, the next pull may replace with the cloud catalog.

3. **Restore on a phone with dirty rows warns first.** Phone has at least one local sale with `dirty=true`. Configurações → Já tenho uma loja (or first-launch restore). Enter email + code. Before the OTP is consumed, the app tries to push; if that fails, a confirm dialog: offline sales have not synced yet, with "Continuar e perder essas vendas?". Cancel keeps local data. Confirm (`discardDirty`) then hydrates the restored shop. Pairing/disconnect never offer that confirm: they stop and show the unsynced message.
