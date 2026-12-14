"use client";

import { useState, useSyncExternalStore } from "react";
import { Mail, ShieldCheck } from "lucide-react";
import { Button, Field, Modal, inputClass } from "@/components/ui";
import { StoreRestoreForm } from "@/components/StoreRestoreForm";
import { isOwnerDevice, isStaffDevice } from "@/lib/account";
import {
  getAuthSnapshot,
  subscribeAuthSnapshot,
} from "@/lib/deviceAuth";
import { useT } from "@/lib/i18n";
import {
  confirmBackupOtp,
  isValidEmail,
  normalizeOtp,
  ownerBackupConfirmed,
  ownerNeedsBackup,
  startStoreBackup,
} from "@/lib/storeBackup";
import { toast } from "@/lib/toast";
import type { Settings } from "@/lib/types";

export function StoreProtectCard({
  settings,
  onRestored,
}: {
  settings: Settings;
  onRestored?: () => void;
}) {
  const t = useT();
  const snapshot = useSyncExternalStore(
    subscribeAuthSnapshot,
    getAuthSnapshot,
    getAuthSnapshot,
  );
  const [email, setEmail] = useState(snapshot.pendingEmail || snapshot.email || "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restoreOpen, setRestoreOpen] = useState(false);

  if (isStaffDevice(settings) || !isOwnerDevice(settings)) return null;

  const confirmed = ownerBackupConfirmed(snapshot);
  const pending = ownerNeedsBackup(snapshot, settings) && Boolean(snapshot.pendingEmail);
  const showForm = ownerNeedsBackup(snapshot, settings) && !pending;

  async function send() {
    setError("");
    if (!isValidEmail(email)) {
      setError(t("storeProtect.invalidEmail"));
      return;
    }
    setBusy(true);
    try {
      await startStoreBackup(email);
      toast(t("storeProtect.check").replace("{email}", email.trim().toLowerCase()));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("storeProtect.invalidEmail"));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setError("");
    const target = (snapshot.pendingEmail || email).trim();
    if (normalizeOtp(code).length !== 6) {
      setError(t("storeProtect.code"));
      return;
    }
    setBusy(true);
    try {
      await confirmBackupOtp(target, code);
      toast(t("storeProtect.confirmed"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("storeProtect.code"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="proteger-loja"
      className="rounded-3xl border-2 border-sun bg-surface p-4"
    >
      <div className="flex items-start gap-3">
        {confirmed ? (
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-mint" />
        ) : (
          <Mail className="mt-0.5 h-6 w-6 shrink-0 text-sun" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-black">{t("storeProtect.title")}</h2>
          {confirmed ? (
            <p className="mt-1 text-sm font-bold text-muted">
              {t("storeProtect.confirmedEmail").replace(
                "{email}",
                snapshot.email || "",
              )}
            </p>
          ) : (
            <p className="mt-1 text-sm font-bold text-muted">{t("storeProtect.body")}</p>
          )}
        </div>
      </div>

      {confirmed ? (
        <p className="mt-3 text-sm font-extrabold text-mint">{t("storeProtect.confirmed")}</p>
      ) : null}

      {pending ? (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm font-bold text-muted">
            {t("storeProtect.check").replace("{email}", snapshot.pendingEmail || email)}
          </p>
          <Field label={t("storeProtect.code")}>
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
          {error ? <p className="text-sm font-extrabold text-alert">{error}</p> : null}
          <Button disabled={busy} onClick={() => void confirm()}>
            {busy ? t("storeProtect.confirming") : t("storeProtect.confirmCode")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => void send()}>
            {t("storeProtect.resend")}
          </Button>
        </div>
      ) : null}

      {showForm ? (
        <div className="mt-4 flex flex-col gap-3">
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
          {error ? <p className="text-sm font-extrabold text-alert">{error}</p> : null}
          <Button disabled={busy} onClick={() => void send()}>
            {busy ? t("storeProtect.sending") : t("storeProtect.send")}
          </Button>
          <Button variant="line" onClick={() => setRestoreOpen(true)}>
            {t("storeRestore.title")}
          </Button>
        </div>
      ) : null}

      <Modal
        open={restoreOpen}
        title={t("storeRestore.title")}
        onClose={() => setRestoreOpen(false)}
      >
        <StoreRestoreForm
          onRestored={() => {
            setRestoreOpen(false);
            onRestored?.();
          }}
        />
      </Modal>
    </section>
  );
}
