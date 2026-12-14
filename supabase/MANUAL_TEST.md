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

## Store backup (preview, live policies still open)

1. Owner-only **Proteger minha loja** converts anonymous → email; uid stays the same.
2. **Já tenho uma loja** on first launch and in Configurações: email OTP code (PWA), then Dexie rehydrates.
3. Helpers never see backup/restore; they re-pair as today.
4. After 10 sales without backup, the banner appears; dismiss lasts 7 days.
