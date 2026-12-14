"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { QRCodeCanvas } from "qrcode.react";
import { AtSign, Camera, Cloud, Copy, Download, Lock, ShieldAlert, Trash2, Upload, X } from "lucide-react";
import { HelperSessionView } from "@/components/HelperSessionView";
import { StoreProtectCard } from "@/components/StoreProtectCard";
import { Button, Field, Modal, inputClass } from "@/components/ui";
import { db, ensureSettings } from "@/lib/db";
import { nowIso } from "@/lib/id";
import {
  LINKED_OWNER_KEY,
  canEditBilling,
  canPairDevices,
  isAttendantDevice,
  isManagerDevice,
  isOwnerDevice,
  isStaffDevice,
  staffRole,
  staffRoleLabel,
  type StaffRole,
} from "@/lib/account";
import { downloadBackup, restoreBackupFromFile } from "@/lib/backup";
import {
  canBackupData,
  cycleDevPlan,
  effectivePlan,
  getDevPlanOverride,
  getDevSimulateLimit,
  isNegocio,
  isPro,
  openUpgradeModal,
  planLabel,
  simulateFreePlanLimit,
  subscribeDevPlan,
} from "@/lib/plan";
import {
  createPairingCode,
  inviteUrl,
} from "@/lib/pairing";
import { detectPixKeyType } from "@/lib/pix";
import { digitsOnly, maskWhatsAppContactInput } from "@/lib/phone";
import { useT } from "@/lib/i18n";
import type { AppCurrency, AppLanguage } from "@/lib/types";
import { setPrefs } from "@/lib/prefs";
import { compressLogoImage } from "@/lib/productImage";
import { normalizeInstagramHandle } from "@/lib/qrBrand";
import { deleteAccountAndAllData, saveSettings } from "@/lib/repo";
import { seedDemoProducts } from "@/lib/seed";
import { getSyncState, pushAndPull, subscribeSync } from "@/lib/sync";
import { toast } from "@/lib/toast";
import {
  BUSINESS_TYPES,
  customBusinessTypeLabel,
  normalizeBusinessType,
  persistBusinessType,
  type BusinessType,
  type Settings,
} from "@/lib/types";

const PAIRING_DISPLAY_KEY = "pairing_display";

type PairingDisplay = {
  pairingCode: string;
  pairingQrPayload: string;
  pairingExpires: string;
};

const EMPTY_PAIRING: PairingDisplay = {
  pairingCode: "",
  pairingQrPayload: "",
  pairingExpires: "",
};

function readPairingDisplay(): PairingDisplay {
  if (typeof window === "undefined") return EMPTY_PAIRING;
  try {
    const raw = sessionStorage.getItem(PAIRING_DISPLAY_KEY);
    if (!raw) return EMPTY_PAIRING;
    const parsed = JSON.parse(raw) as PairingDisplay;
    const code = String(parsed?.pairingCode ?? "").replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) return EMPTY_PAIRING;
    const expires = String(parsed?.pairingExpires ?? "");
    if (expires && Date.parse(expires) <= Date.now()) {
      sessionStorage.removeItem(PAIRING_DISPLAY_KEY);
      return EMPTY_PAIRING;
    }
    const payload = String(parsed?.pairingQrPayload ?? "").trim() || inviteUrl(code);
    return { pairingCode: code, pairingQrPayload: payload, pairingExpires: expires };
  } catch {
    return EMPTY_PAIRING;
  }
}

function writePairingDisplay(next: PairingDisplay): void {
  try {
    if (!next.pairingCode) sessionStorage.removeItem(PAIRING_DISPLAY_KEY);
    else sessionStorage.setItem(PAIRING_DISPLAY_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
}

export default function ConfiguracoesPage() {
  const settings = useLiveQuery(async () => {
    await ensureSettings();
    return db.settings.get("app");
  }, []);
  const [restoreNonce, setRestoreNonce] = useState(0);
  const [pairingCode, setPairingCode] = useState("");
  const [pairingQrPayload, setPairingQrPayload] = useState("");
  const [pairingExpires, setPairingExpires] = useState("");

  useEffect(() => {
    const loaded = readPairingDisplay();
    setPairingCode(loaded.pairingCode);
    setPairingQrPayload(loaded.pairingQrPayload);
    setPairingExpires(loaded.pairingExpires);
  }, []);

  function setPairingDisplay(next: PairingDisplay) {
    setPairingCode(next.pairingCode);
    setPairingQrPayload(next.pairingQrPayload);
    setPairingExpires(next.pairingExpires);
    writePairingDisplay(next);
  }

  if (!settings) {
    return <p className="text-muted">Carregando configurações…</p>;
  }

  return (
    <SettingsForm
      key={`${settings.vendorId}:${restoreNonce}`}
      settings={settings}
      pairingCode={pairingCode}
      pairingQrPayload={pairingQrPayload}
      pairingExpires={pairingExpires}
      onPairingDisplay={setPairingDisplay}
      onRestored={() => setRestoreNonce((n) => n + 1)}
    />
  );
}

function DiagnosticIds({ vendorId }: { vendorId?: string }) {
  const linked = useSyncExternalStore(
    () => () => undefined,
    () => {
      try {
        return localStorage.getItem(LINKED_OWNER_KEY)?.trim() || "Nenhum";
      } catch {
        return "Nenhum";
      }
    },
    () => "Nenhum",
  );
  return (
    <div className="mt-6 space-y-0.5 break-all text-[11px] leading-relaxed text-muted/80">
      <p>Meu ID: {vendorId || "Deslogado"}</p>
      <p>ID do Chefe (Linked): {linked}</p>
    </div>
  );
}

function SettingsForm({
  settings,
  pairingCode,
  pairingQrPayload,
  pairingExpires,
  onPairingDisplay,
  onRestored,
}: {
  settings: Settings;
  pairingCode: string;
  pairingQrPayload: string;
  pairingExpires: string;
  onPairingDisplay: (next: PairingDisplay) => void;
  onRestored: () => void;
}) {
  const [storeName, setStoreName] = useState(settings.storeName);
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl || "");
  const [instagramHandle, setInstagramHandle] = useState(
    settings.instagramHandle || "",
  );
  const [customQrFooter, setCustomQrFooter] = useState(
    settings.customQrFooter || "",
  );
  const [pixKey, setPixKey] = useState(settings.pixKey);
  const [merchantName, setMerchantName] = useState(settings.merchantName);
  const [merchantCity, setMerchantCity] = useState(settings.merchantCity);
  const [whatsapp, setWhatsapp] = useState(
    maskWhatsAppContactInput(settings.whatsapp || ""),
  );
  const [currency, setCurrency] = useState<AppCurrency>(settings.currency || "BRL");
  const [language, setLanguage] = useState<AppLanguage>(settings.language || "pt");
  const [paymentLink, setPaymentLink] = useState(settings.paymentLink || "");
  const t = useT();
  const [rewardLabel, setRewardLabel] = useState(settings.rewardLabel);
  const [attendantName, setAttendantName] = useState(settings.attendantName ?? "");
  const [businessType, setBusinessType] = useState<BusinessType>(
    normalizeBusinessType(settings.businessType),
  );
  const [customBusiness, setCustomBusiness] = useState(
    customBusinessTypeLabel(settings.businessType),
  );
  const [syncLabel, setSyncLabel] = useState("Sincronizar agora");
  const [wipe, setWipe] = useState<null | "day" | "week" | "month" | "year" | "all">(
    null,
  );
  const [deleteAccount, setDeleteAccount] = useState(false);
  const [pairBusy, setPairBusy] = useState(false);
  const [pairRole, setPairRole] = useState<StaffRole>("ajudante");
  const [allowHelperTotals, setAllowHelperTotals] = useState(
    settings.hideStoreTotals === false,
  );
  const [allowHelperEditPrices, setAllowHelperEditPrices] = useState(
    settings.allowHelperEditPrices === true,
  );
  const [backupBusy, setBackupBusy] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const activePlan = useSyncExternalStore(
    subscribeDevPlan,
    () => effectivePlan(settings),
    () => settings.plan,
  );
  const devQuery = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("popstate", onStoreChange);
      return () => window.removeEventListener("popstate", onStoreChange);
    },
    () => new URLSearchParams(window.location.search).get("dev") === "true",
    () => false,
  );
  const showDevTools = process.env.NODE_ENV === "development" || devQuery;

  useEffect(() => subscribeSync(() => {
    const s = getSyncState();
    if (s.running) setSyncLabel("Sincronizando…");
    else if (s.linkState === "not_linked") setSyncLabel(t("sync.notLinked"));
    else if (s.lastError) setSyncLabel("Falhou — tocar de novo");
    else setSyncLabel("Sincronizar agora");
  }), []);

  async function save() {
    await saveSettings({
      storeName: storeName.trim() || "Meu negócio",
      pixKey: pixKey.trim(),
      merchantName: merchantName.trim().slice(0, 25),
      merchantCity: merchantCity.trim().slice(0, 15),
      whatsapp: digitsOnly(whatsapp),
      currency,
      language,
      paymentLink: paymentLink.trim(),
      rewardLabel: rewardLabel.trim() || "1 brinde grátis",
      businessType: persistBusinessType(businessType, customBusiness),
      attendantName: attendantName.trim(),
      hideStoreTotals: !allowHelperTotals,
      allowHelperEditPrices,
      ...(isPro(settings)
        ? {
            logoUrl,
            instagramHandle: normalizeInstagramHandle(instagramHandle),
            customQrFooter: customQrFooter.trim().slice(0, 120),
          }
        : {}),
    });
    setPrefs({ currency, language });
    toast(t("settings.saved"));
  }

  const sync = getSyncState();

  if (isStaffDevice(settings)) {
    return <HelperSessionView />;
  }

  return (
    <div className="flex flex-col gap-5">
      {canEditBilling(settings) ? (
      <section className="rounded-3xl border-2 border-sun bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-widest text-sun">
              Plano
            </p>
            <p className="mt-1 text-xl font-black leading-tight">
              Plano Atual: {planLabel(activePlan)}
            </p>
            {sync.planUnconfirmed ? (
              <p className="mt-2 text-sm font-extrabold text-amber">
                {t("sync.planUnconfirmed")}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={openUpgradeModal}
            className="shrink-0 pt-1 text-sm font-extrabold text-sun underline decoration-sun/60 underline-offset-4"
          >
            Mudar Plano
          </button>
        </div>
        <p className="mt-2 text-sm font-bold text-muted">
          {activePlan === "equipe"
            ? "Tudo do Pro + multi-dispositivo e relatório por ajudante."
            : activePlan === "pro"
              ? "Cartões ilimitados, cobrança em lote e relatórios MEI."
              : "Pix Confiança ilimitado e até 100 cartões fidelidade. Catálogo e QR Pix continuam grátis."}
        </p>
      </section>
      ) : (
        <p className="text-sm font-bold text-muted">
          Perfil {staffRoleLabel(staffRole(settings))}: catálogo e conexão de
          aparelhos liberados. Totais, Pix e planos só o dono vê.
        </p>
      )}

      {isOwnerDevice(settings) ? (
        <StoreProtectCard settings={settings} onRestored={onRestored} />
      ) : null}

      <Field label="Tipo de negócio">
        <select
          className={inputClass}
          value={businessType}
          onChange={(e) => {
            const next = e.target.value as BusinessType;
            setBusinessType(next);
            if (next !== "outros") setCustomBusiness("");
          }}
        >
          {BUSINESS_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>
      {businessType === "outros" ? (
        <Field label="Qual é o seu tipo de negócio?">
          <input
            className={inputClass}
            value={customBusiness}
            onChange={(e) => setCustomBusiness(e.target.value)}
            placeholder="Ex: Pet Shop Móvel, Açaí, Biju..."
          />
        </Field>
      ) : null}
      <Field label={t("settings.store")}>
        <input
          className={inputClass}
          value={storeName}
          onChange={(e) => setStoreName(e.target.value)}
          placeholder="Banca da Maria"
        />
      </Field>
      <section className="rounded-3xl border-2 border-line bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black">Marca no adesivo QR</h2>
            <p className="mt-1 text-sm font-bold text-muted">
              Logo, Instagram e texto do rodapé nos adesivos Pro e Negócio.
            </p>
          </div>
          {isPro(settings) ? null : (
            <Lock className="mt-1 h-5 w-5 shrink-0 text-sun" />
          )}
        </div>
        {isPro(settings) ? (
          <div className="mt-4 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-2xl border-2 border-line bg-white">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt="Logo"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-[10px] font-black uppercase text-black">
                    Logo
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-2">
                <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-sun bg-sun/10 px-3 text-xs font-extrabold uppercase text-sun">
                  <Camera className="h-4 w-4" />
                  Enviar logo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      void compressLogoImage(file)
                        .then((data) => setLogoUrl(data))
                        .catch(() => toast("Não deu para ler a logo.", "err"));
                    }}
                  />
                </label>
                {logoUrl ? (
                  <button
                    type="button"
                    className="text-left text-sm font-bold text-alert underline"
                    onClick={() => setLogoUrl("")}
                  >
                    Remover logo
                  </button>
                ) : null}
              </div>
            </div>
            <Field label="Instagram" hint="Ex: @minhaloja">
              <div className="relative">
                <AtSign className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
                <input
                  className={`${inputClass} pl-12`}
                  value={instagramHandle}
                  onChange={(e) => setInstagramHandle(e.target.value)}
                  onBlur={() =>
                    setInstagramHandle(normalizeInstagramHandle(instagramHandle))
                  }
                  placeholder="@minhaloja"
                  autoCapitalize="off"
                  autoCorrect="off"
                />
              </div>
            </Field>
            <Field
              label="Texto do adesivo"
              hint="Aparece embaixo do QR. Deixe vazio para o texto padrão."
            >
              <textarea
                className={`${inputClass} min-h-24 py-3`}
                maxLength={120}
                value={customQrFooter}
                onChange={(e) => setCustomQrFooter(e.target.value)}
                placeholder="Siga no Instagram e pague no Pix!"
              />
            </Field>
          </div>
        ) : (
          <Button
            className="mt-4 w-full"
            onClick={() =>
              openUpgradeModal(
                "Personalize o adesivo QR com sua logo e Instagram no Pro.",
              )
            }
          >
            Personalizar com minha marca/Instagram
          </Button>
        )}
      </section>
      {canEditBilling(settings) ? (
      <>
      <Field
        label={t("settings.pixKey")}
        hint="Recomendamos usar uma Chave Aleatória para proteger sua privacidade e não expor seu CPF aos clientes."
      >
        <input
          className={inputClass}
          value={pixKey}
          onChange={(e) => setPixKey(e.target.value)}
          placeholder="Chave Aleatória (EVP)"
          autoComplete="off"
        />
        {pixKey ? (
          <span className="text-xs font-extrabold uppercase tracking-widest text-sun">
            {detectPixKeyType(pixKey)}
          </span>
        ) : null}
      </Field>
      <Field label="Nome no QR (máx. 25, sem acento)">
        <input
          className={inputClass}
          maxLength={25}
          value={merchantName}
          onChange={(e) => setMerchantName(e.target.value)}
          placeholder="MARIA BANCA"
        />
      </Field>
      <Field label="Cidade no QR (máx. 15)">
        <input
          className={inputClass}
          maxLength={15}
          value={merchantCity}
          onChange={(e) => setMerchantCity(e.target.value)}
          placeholder="SAO PAULO"
        />
      </Field>
      </>
      ) : null}
      <Field
        label={t("settings.whatsapp")}
        hint="Com código do país, só números. Brasil: 5511999999999 · EUA: 13525550199"
      >
        <input
          className={inputClass}
          inputMode="tel"
          autoComplete="tel"
          value={whatsapp}
          onChange={(e) => setWhatsapp(maskWhatsAppContactInput(e.target.value))}
          placeholder="5511999999999"
        />
      </Field>
      {canEditBilling(settings) ? (
      <>
      <Field label={t("settings.currency")}>
        <select
          className={inputClass}
          value={currency}
          onChange={(e) => {
            const next = e.target.value as AppCurrency;
            setCurrency(next);
            setPrefs({ currency: next });
          }}
        >
          <option value="BRL">R$ (BRL)</option>
          <option value="USD">$ (USD)</option>
          <option value="EUR">€ (EUR)</option>
        </select>
      </Field>
      <Field label={t("settings.language")}>
        <select
          className={inputClass}
          value={language}
          onChange={(e) => {
            const next = e.target.value as AppLanguage;
            setLanguage(next);
            setPrefs({ language: next });
          }}
        >
          <option value="pt">Português (PT)</option>
          <option value="en">English (EN)</option>
          <option value="es">Español (ES)</option>
        </select>
      </Field>
      <Field label={t("settings.paymentLink")} hint="https://buy.stripe.com/… ou PayPal">
        <input
          className={inputClass}
          inputMode="url"
          placeholder="https://"
          value={paymentLink}
          onChange={(e) => setPaymentLink(e.target.value)}
        />
      </Field>
      </>
      ) : null}
      {isOwnerDevice(settings) && !isNegocio(settings) ? (
        <section className="rounded-3xl border-2 border-sun bg-surface p-4">
          <h2 className="text-lg font-black">Conectar Novo Aparelho / Ajudante</h2>
          <p className="mt-1 text-sm font-bold text-muted">
            Multi-dispositivo é exclusivo do plano Negócio (R$ 24,90/mês).
          </p>
          <Button className="mt-3 w-full" onClick={openUpgradeModal}>
            Fazer upgrade
          </Button>
        </section>
      ) : null}
      {canPairDevices(settings) && (isNegocio(settings) || isManagerDevice(settings)) ? (
        <section className="rounded-3xl border-2 border-sun bg-surface p-4">
          <h2 className="text-lg font-black">Conectar Novo Aparelho / Ajudante</h2>
          <p className="mt-1 text-sm font-bold text-muted">
            Gere um código de 6 dígitos (válido por 2 horas) ou um QR. O ajudante
            entra sem login da conta principal.
          </p>
          {isOwnerDevice(settings) ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(["ajudante", "gerente"] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setPairRole(role)}
                className={`min-h-12 rounded-2xl border-2 text-sm font-extrabold uppercase ${
                  pairRole === role
                    ? "border-sun bg-sun text-sunink"
                    : "border-line bg-surface2 text-white"
                }`}
              >
                {role === "gerente" ? "Gerente" : "Ajudante"}
              </button>
            ))}
          </div>
          ) : (
            <p className="mt-2 text-xs font-bold text-muted">
              Gerente só pode conectar novos aparelhos como Ajudante.
            </p>
          )}
          {isOwnerDevice(settings) ? (
          <>
          <label className="mt-3 flex items-start gap-3 rounded-2xl border-2 border-line bg-surface2 p-3">
            <input
              type="checkbox"
              className="mt-1 h-6 w-6 shrink-0 accent-sun"
              checked={allowHelperTotals}
              onChange={(e) => setAllowHelperTotals(e.target.checked)}
            />
            <span className="text-sm font-bold leading-snug">
              Permitir que ajudantes vejam o total geral da banca
              <span className="mt-1 block text-xs font-bold text-muted">
                Gerente sempre vê totais e o filtro por ajudante.
              </span>
            </span>
          </label>
          <label className="mt-3 flex items-start gap-3 rounded-2xl border-2 border-line bg-surface2 p-3">
            <input
              type="checkbox"
              className="mt-1 h-6 w-6 shrink-0 accent-sun"
              checked={allowHelperEditPrices}
              onChange={(e) => setAllowHelperEditPrices(e.target.checked)}
            />
            <span className="text-sm font-bold leading-snug">
              Permitir que o Ajudante edite preços
              <span className="mt-1 block text-xs font-bold text-muted">
                Desligado: o Ajudante não altera preço no catálogo nem no carrinho.
              </span>
            </span>
          </label>
          </>
          ) : null}
          <Button
            className="mt-3 w-full"
            disabled={pairBusy}
            onClick={async () => {
              setPairBusy(true);
              try {
                await saveSettings({
                  hideStoreTotals: !allowHelperTotals,
                  allowHelperEditPrices,
                });
                const created = await createPairingCode(
                  isOwnerDevice(settings) ? pairRole : "ajudante",
                );
                const payload = created.url || inviteUrl(created.code);
                onPairingDisplay({
                  pairingCode: created.code,
                  pairingQrPayload: payload,
                  pairingExpires: created.expiresAt,
                });
                toast("Código de conexão gerado");
                window.setTimeout(() => {
                  document
                    .getElementById("pairing-code-display")
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                }, 50);
              } catch (err) {
                const message = err instanceof Error ? err.message : "";
                if (message.startsWith("PLAN_LIMIT")) {
                  openUpgradeModal();
                } else {
                  toast(message || "Não deu para gerar o código.", "err");
                }
              } finally {
                setPairBusy(false);
              }
            }}
          >
            {pairBusy ? "Gerando…" : "Gerar Código de Conexão"}
          </Button>
          {pairingCode ? (
            <div
              id="pairing-code-display"
              className="mt-4 flex flex-col items-center gap-3 rounded-2xl border-2 border-sun bg-ink p-4"
            >
              <p className="text-xs font-extrabold uppercase tracking-widest text-sun">
                Código de conexão
              </p>
              <p className="text-3xl font-bold tracking-widest text-yellow-400">
                {pairingCode}
              </p>
              {pairingExpires ? (
                <p className="text-center text-xs font-bold text-muted">
                  Expira em {new Date(pairingExpires).toLocaleString("pt-BR")}
                </p>
              ) : null}
              <div className="rounded-2xl bg-white p-3">
                <QRCodeCanvas
                  value={pairingQrPayload || inviteUrl(pairingCode)}
                  size={180}
                  bgColor="#ffffff"
                  fgColor="#000000"
                  level="M"
                />
              </div>
              <p className="text-center text-xs font-bold text-muted">
                O ajudante aponta a câmera neste QR ou digita o código de 6 dígitos.
              </p>
              <p className="break-all text-center text-xs font-bold text-muted">
                {pairingQrPayload || inviteUrl(pairingCode)}
              </p>
              <Button
                variant="line"
                className="w-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      pairingQrPayload || inviteUrl(pairingCode),
                    );
                    toast("Link copiado");
                  } catch {
                    toast("Não deu para copiar.", "err");
                  }
                }}
              >
                <Copy className="h-5 w-5" />
                Copiar link do convite
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => onPairingDisplay(EMPTY_PAIRING)}
              >
                <X className="h-5 w-5" />
                Fechar código
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {isNegocio(settings) || activePlan === "equipe" || isAttendantDevice(settings) ? (
        <Field
          label="Nome do atendente / aparelho"
          hint="Usado no relatório Desempenho por Ajudante (plano Negócio). Cada celular pode ter um nome."
        >
          <input
            className={inputClass}
            value={attendantName}
            onChange={(e) => setAttendantName(e.target.value)}
            placeholder="Ex.: Maria, Banca 2"
          />
        </Field>
      ) : null}
      <Field label="Prêmio do cartão fidelidade">
        <input
          className={inputClass}
          value={rewardLabel}
          onChange={(e) => setRewardLabel(e.target.value)}
          placeholder="1 brinde grátis"
        />
      </Field>

      <Button onClick={() => void save()}>Salvar</Button>

      <div className="h-px bg-line" />

      <Button
        variant="line"
        onClick={async () => {
          setSyncLabel("Sincronizando…");
          await pushAndPull();
          const s = getSyncState();
          toast(s.lastError ? s.lastError : "Sincronizado com o Supabase", s.lastError ? "err" : "ok");
        }}
      >
        <Cloud className="h-5 w-5" />
        {syncLabel}
      </Button>
      {sync.lastError ? (
        <p className="text-sm font-bold text-alert">{sync.lastError}</p>
      ) : null}

      <Button
        variant="line"
        onClick={async () => {
          try {
            const n = await seedDemoProducts(businessType);
            toast(`${n} produtos de exemplo adicionados`);
          } catch (err) {
            toast(
              err instanceof Error ? err.message : "Não deu pra gravar os exemplos.",
              "err",
            );
          }
        }}
      >
        Carregar catálogo de exemplo
      </Button>

      <p className="text-sm text-muted">
        Os dados ficam neste celular (IndexedDB) e sobem para o Supabase quando houver
        internet. Instale o app na tela inicial para usar como PWA.
      </p>

      {canEditBilling(settings) ? (
        canBackupData(settings) ? (
          <section className="rounded-3xl border-2 border-sun bg-surface p-4">
            <h2 className="text-lg font-black">Backup dos dados</h2>
            <p className="mt-1 text-sm font-bold text-muted">
              Exporta configurações, catálogo e histórico de vendas deste celular
              em um arquivo JSON. Restaurar substitui os dados locais.
            </p>
            <Button
              className="mt-3 w-full"
              disabled={backupBusy}
              onClick={async () => {
                setBackupBusy(true);
                try {
                  await downloadBackup();
                  toast("Backup baixado");
                } catch (err) {
                  toast(
                    err instanceof Error ? err.message : "Não deu para exportar o backup.",
                    "err",
                  );
                } finally {
                  setBackupBusy(false);
                }
              }}
            >
              <Download className="h-5 w-5" />
              {backupBusy ? "Exportando…" : "Fazer Backup (Exportar Dados)"}
            </Button>
            <input
              ref={restoreInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const ok = window.confirm(
                  "Restaurar este backup substitui as configurações, o catálogo e o histórico de vendas deste celular. Continuar?",
                );
                if (!ok) return;
                setBackupBusy(true);
                try {
                  await restoreBackupFromFile(file);
                  toast("Backup restaurado neste celular");
                  onRestored();
                } catch (err) {
                  toast(
                    err instanceof Error ? err.message : "Não deu para restaurar o backup.",
                    "err",
                  );
                } finally {
                  setBackupBusy(false);
                }
              }}
            />
            <Button
              variant="line"
              className="mt-2 w-full"
              disabled={backupBusy}
              onClick={() => restoreInputRef.current?.click()}
            >
              <Upload className="h-5 w-5" />
              Restaurar Backup
            </Button>
          </section>
        ) : (
          <section className="rounded-3xl border-2 border-sun bg-surface p-4">
            <h2 className="text-lg font-black">Backup dos dados</h2>
            <p className="mt-1 text-sm font-bold text-muted">
              Exportar e restaurar um JSON com configurações, catálogo e
              histórico é exclusivo dos planos Pro e Negócio.
            </p>
            <Button className="mt-3 w-full" onClick={openUpgradeModal}>
              <Lock className="h-5 w-5" />
              Fazer Backup (Exportar Dados)
            </Button>
          </section>
        )
      ) : null}

      {showDevTools ? (
        <>
          <div className="h-px bg-line" />
          <h2 className="text-lg font-black">Dados e Testes</h2>
          <p className="text-xs font-bold text-muted">
            Ferramentas locais (localStorage). Não criam 100 vendas de verdade.
            Só aparece em desenvolvimento ou com ?dev=true.
          </p>
          <Button
            variant="line"
            className="min-h-12 text-sm"
            onClick={() => {
              simulateFreePlanLimit();
              toast("Paywall do plano grátis (simulado)", "info");
            }}
          >
            Simular Limite do Plano Grátis (100 Vendas)
          </Button>
          <Button
            variant="line"
            className="min-h-12 text-sm"
            onClick={() => {
              const next = cycleDevPlan(settings.plan);
              toast(`Modo Dev: ${planLabel(next)}`, "info");
            }}
          >
            Alternar Modo Dev: Simulador de Planos (Grátis / Pro / Negócio)
          </Button>
          <p className="text-xs font-extrabold uppercase tracking-wide text-muted">
            Simulador: {planLabel(activePlan)}
            {getDevPlanOverride() ? " · override local" : ""}
            {getDevSimulateLimit() ? " · limite grátis ligado" : ""}
          </p>
        </>
      ) : null}

      {canEditBilling(settings) ? (
      <>
      <div className="h-px bg-line" />
      <h2 className="text-lg font-black">Gerenciar dados e saldo</h2>
      <p className="text-sm font-bold text-muted">
        Zerar saldo esconde o lucro do período no painel. As vendas continuam no
        histórico até você excluir.
      </p>
      <Button variant="line" onClick={() => setWipe("day")}>
        Zerar saldo de hoje
      </Button>
      <Button variant="line" onClick={() => setWipe("week")}>
        Zerar saldo da semana
      </Button>
      <Button variant="line" onClick={() => setWipe("month")}>
        Zerar saldo do mês
      </Button>
      <Button variant="line" onClick={() => setWipe("year")}>
        Zerar saldo do ano
      </Button>
      <Button variant="alert" onClick={() => setWipe("all")}>
        Limpar Dados de Teste (Zerar Saldo)
      </Button>

      <Button
        variant="alert"
        onClick={async () => {
          const ok = window.confirm(
            "Apagar TODOS os dados deste celular? Produtos, Pix Confiança e cartões somem daqui.",
          );
          if (!ok) return;
          try {
            const { deleteRemoteOwnerCatalogAndOrders } = await import("@/lib/sync");
            await deleteRemoteOwnerCatalogAndOrders(settings.vendorId);
          } catch {
            /* offline */
          }
          await db.products.clear();
          await db.sales.clear();
          await db.customers.clear();
          const { clearCatalogBackup } = await import("@/lib/persist");
          clearCatalogBackup();
          const { restorePaidPlanIfNeeded } = await import("@/lib/plan");
          await restorePaidPlanIfNeeded();
          toast("Dados locais apagados", "info");
        }}
      >
        <Trash2 className="h-5 w-5" />
        Apagar dados locais
      </Button>

      <div className="h-px bg-line" />
      <h2 className="text-lg font-black">Privacidade e Dados (LGPD)</h2>
      <p className="text-sm font-bold text-muted">
        Guardamos apenas o necessário para o app funcionar. Você pode excluir
        perfil, Chave Pix, catálogo e histórico quando quiser.
      </p>
      <Button variant="alert" onClick={() => setDeleteAccount(true)}>
        <ShieldAlert className="h-5 w-5" />
        Excluir Minha Conta e Todos os Dados
      </Button>
      </>
      ) : null}

      <Modal
        open={Boolean(wipe)}
        title="Confirmar"
        onClose={() => setWipe(null)}
      >
        <p className="mb-4 font-bold text-muted">
          {wipe === "day"
            ? "Tem certeza que deseja zerar apenas as vendas de HOJE? Semana, mês e ano serão mantidos."
            : wipe === "week"
              ? "Tem certeza que deseja zerar apenas as vendas da SEMANA? Hoje, mês e ano serão mantidos."
              : wipe === "month"
                ? "Tem certeza que deseja zerar apenas as vendas do MÊS? As vendas do ano serão mantidas."
                : wipe === "year"
                  ? "Tem certeza que deseja zerar apenas as vendas do ANO? Hoje, semana e mês serão mantidos."
                  : "Apaga TODAS as vendas e o catálogo neste aparelho e no servidor (owner_id). Cartões locais ficam."}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={() => setWipe(null)}>
            Cancelar
          </Button>
          <Button
            variant="alert"
            onClick={async () => {
              const now = nowIso();
              if (wipe === "day") await saveSettings({ resetDayAt: now });
              if (wipe === "week") await saveSettings({ resetWeekAt: now });
              if (wipe === "month") await saveSettings({ resetMonthAt: now });
              if (wipe === "year") await saveSettings({ resetYearAt: now });
              if (wipe === "all") {
                try {
                  const { deleteRemoteOwnerCatalogAndOrders } = await import("@/lib/sync");
                  await deleteRemoteOwnerCatalogAndOrders(settings.vendorId);
                } catch {
                  /* offline */
                }
                await db.products.clear();
                await db.sales.clear();
                const { clearCatalogBackup } = await import("@/lib/persist");
                clearCatalogBackup();
                await saveSettings({
                  resetDayAt: now,
                  resetWeekAt: now,
                  resetMonthAt: now,
                  resetYearAt: now,
                });
              }
              setWipe(null);
              toast("Saldo atualizado", "info");
            }}
          >
            Confirmar
          </Button>
        </div>
      </Modal>

      <Modal
        open={deleteAccount}
        title="Excluir conta"
        onClose={() => setDeleteAccount(false)}
      >
        <p className="mb-4 font-bold text-muted">
          Esta ação apagará permanentemente seu perfil, Chave Pix, catálogo e
          histórico de vendas em conformidade com a LGPD. Deseja continuar?
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={() => setDeleteAccount(false)}>
            Cancelar
          </Button>
          <Button
            variant="alert"
            onClick={async () => {
              await deleteAccountAndAllData();
              setDeleteAccount(false);
              toast("Conta e dados excluídos", "info");
            }}
          >
            Excluir tudo
          </Button>
        </div>
      </Modal>

      <DiagnosticIds vendorId={settings.vendorId} />
    </div>
  );
}
