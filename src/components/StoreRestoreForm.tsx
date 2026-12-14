"use client";

import { useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import { useT } from "@/lib/i18n";
import {
  isValidEmail,
  normalizeOtp,
  sendRestoreOtp,
  verifyRestoreOtp,
} from "@/lib/storeBackup";
import { toast } from "@/lib/toast";

export function StoreRestoreForm({
  onRestored,
}: {
  onRestored?: () => void;
}) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    setError("");
    if (!isValidEmail(email)) {
      setError(t("storeProtect.invalidEmail"));
      return;
    }
    setBusy(true);
    try {
      await sendRestoreOtp(email);
      setSent(true);
      toast(t("storeProtect.check").replace("{email}", email.trim().toLowerCase()));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("storeProtect.invalidEmail"));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setError("");
    if (normalizeOtp(code).length !== 6) {
      setError(t("storeProtect.code"));
      return;
    }
    setBusy(true);
    try {
      const { countDirtyLocalRows, pushDirtyRows } = await import("@/lib/sync");
      let discardDirty = false;
      if ((await countDirtyLocalRows()) > 0) {
        try {
          await pushDirtyRows();
        } catch {
          /* still dirty — warn before consuming the OTP */
        }
        if ((await countDirtyLocalRows()) > 0) {
          const ok = window.confirm(
            `${t("sync.unsyncedDirty")}\n\n${t("sync.loseDirtyConfirm")}`,
          );
          if (!ok) {
            setError(t("sync.unsyncedDirty"));
            return;
          }
          discardDirty = true;
        }
      }
      await verifyRestoreOtp(email, code, { discardDirty });
      toast(t("storeRestore.success"));
      onRestored?.();
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("storeProtect.code"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-bold text-muted">{t("storeRestore.body")}</p>
      <Field label={t("storeProtect.email")}>
        <input
          className={inputClass}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="off"
          autoCorrect="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="maria@email.com"
        />
      </Field>
      {sent ? (
        <Field label={t("storeRestore.enterCode")} hint={t("storeRestore.hint")}>
          <input
            className={`${inputClass} tracking-[0.4em]`}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(normalizeOtp(e.target.value))}
            placeholder="000000"
          />
        </Field>
      ) : null}
      {error ? <p className="text-sm font-extrabold text-alert">{error}</p> : null}
      {sent ? (
        <Button disabled={busy} onClick={() => void verify()}>
          {busy ? t("storeRestore.verifying") : t("storeRestore.verify")}
        </Button>
      ) : (
        <Button disabled={busy} onClick={() => void send()}>
          {busy ? t("storeProtect.sending") : t("storeRestore.sendCode")}
        </Button>
      )}
      {sent ? (
        <Button variant="ghost" disabled={busy} onClick={() => void send()}>
          {t("storeProtect.resend")}
        </Button>
      ) : null}
    </div>
  );
}
