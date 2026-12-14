"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  CircleHelp,
  CreditCard,
  Handshake,
  QrCode,
  Settings,
  Package,
  Store,
  WifiOff,
} from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { useHideBalances } from "@/components/Money";
import { MasterSettingsProvider } from "@/components/MasterSettingsProvider";
import { MetaAppPixel } from "@/components/MetaAppPixel";
import { PairingJoinModal } from "@/components/PairingJoinModal";
import { HelperReconnectBanner } from "@/components/HelperReconnectBanner";
import { StoreBackupBanner } from "@/components/StoreBackupBanner";
import { StoreLaunchModal } from "@/components/StoreLaunchModal";
import { TutorialModal, useTutorial } from "@/components/TutorialModal";
import { PwaInstallBanner } from "@/components/PwaInstallBanner";
import { UpgradeModal } from "@/components/UpgradeModal";
import {
  accountVendorId,
  getActiveOwnerId,
  isOwnerDevice,
  isStaffDevice,
  staffRole,
  staffRoleLabel,
  visibleSalesForDevice,
} from "@/lib/account";
import { toggleHideBalances } from "@/lib/privacy";
import { APP_NAME } from "@/lib/brand";
import { db } from "@/lib/db";
import {
  ensureDeviceAuth,
  getAuthSnapshot,
  readLaunchChoice,
  resetDeviceAuthCache,
  setLaunchChoice,
  subscribeAuthSnapshot,
} from "@/lib/deviceAuth";
import { isReceivableStatus } from "@/lib/types";
import {
  openUpgradeModal,
  planBadge,
  subscribeDevPlan,
  getDevPlanOverride,
  getDevSimulateLimit,
  getStoredActivePlan,
} from "@/lib/plan";
import { useChefeProfileOnce } from "@/lib/chefePix";
import { restorePairFromLocal, subscribePairingJoinModal } from "@/lib/pairing";
import {
  BACKUP_SALE_THRESHOLD,
  backupNagDismissed,
  ownerNeedsBackup,
} from "@/lib/storeBackup";
import { scheduleSync, startSalesRealtime, subscribeSync, getSyncState } from "@/lib/sync";
import { subscribeToast, type Toast } from "@/lib/toast";
import { useT } from "@/lib/i18n";
import { setPrefs } from "@/lib/prefs";

const NAV = [
  { href: "/", key: "nav.sell", icon: Store },
  { href: "/produtos", key: "nav.catalog", icon: Package },
  { href: "/pendentes", key: "nav.history", icon: Handshake },
  { href: "/fidelidade", key: "nav.loyalty", icon: CreditCard },
  { href: "/pix", key: "nav.pix", icon: QrCode },
] as const;

const TITLE_KEYS: Record<string, string> = {
  "/": "title.sell",
  "/produtos": "title.catalog",
  "/pendentes": "title.history",
  "/fidelidade": "title.loyalty",
  "/pix": "title.pix",
  "/configuracoes": "title.settings",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const t = useT();
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [toasts, setToasts] = useState<Toast[]>([]);

  const [syncTick, setSyncTick] = useState(0);
  const [pairManual, setPairManual] = useState(false);
  const [pairDismissed, setPairDismissed] = useState(false);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [nagHidden, setNagHidden] = useState(false);
  const authSnapshot = useSyncExternalStore(
    subscribeAuthSnapshot,
    getAuthSnapshot,
    getAuthSnapshot,
  );
  const pairCodeFromUrl = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("popstate", onChange);
      return () => window.removeEventListener("popstate", onChange);
    },
    () =>
      (new URLSearchParams(window.location.search).get("pair_code") ?? "")
        .replace(/\D/g, "")
        .slice(0, 6),
    () => "",
  );
  const pairOpen = pairManual || (pairCodeFromUrl.length === 6 && !pairDismissed);

  useEffect(() => subscribePairingJoinModal(() => setPairManual(true)), []);
  const {
    open: tutorialOpen,
    openTutorial,
    closeTutorial,
    step: tutorialStep,
    setStep: setTutorialStep,
  } = useTutorial();
  const hideBalances = useHideBalances();
  const devPlanTick = useSyncExternalStore(
    subscribeDevPlan,
    () =>
      `${getDevPlanOverride() ?? ""}:${getDevSimulateLimit() ? "1" : "0"}:${getStoredActivePlan() ?? ""}`,
    () => "",
  );

  const pendingCount =
    useLiveQuery(async () => {
      const app = await db.settings.get("app");
      const rows = await db.sales.filter((s) => isReceivableStatus(s.status)).toArray();
      return visibleSalesForDevice(rows, app).length;
    }, []) ?? 0;
  const saleCount = useLiveQuery(() => db.sales.count(), []) ?? 0;
  const settings = useLiveQuery(() => db.settings.get("app"), []);
  const helper = isStaffDevice(settings);
  const chefeProfile = useChefeProfileOnce(
    settings,
    helper,
    settings?.pairedOwnerId || getActiveOwnerId(settings),
  );
  const chefeBadge =
    [chefeProfile.storeName, chefeProfile.city].filter(Boolean).join(" · ") ||
    staffRoleLabel(staffRole(settings));

  useEffect(() => {
    if (!settings) return;
    setPrefs({
      currency: settings.currency || "BRL",
      language: "pt",
    });
  }, [settings, settings?.currency, settings?.language]);

  useEffect(() => {
    void ensureDeviceAuth()
      .then(() => restorePairFromLocal())
      .then(async () => {
        const { restorePaidPlanIfNeeded } = await import("@/lib/plan");
        await restorePaidPlanIfNeeded();
        const app = await db.settings.get("app");
        const helper = isStaffDevice(app);
        const emptyShop = (await db.products.count()) === 0 && (await db.sales.count()) === 0;
        const auth = getAuthSnapshot();
        if (
          !helper &&
          isOwnerDevice(app) &&
          emptyShop &&
          !readLaunchChoice() &&
          (auth.isAnonymous || !auth.userId)
        ) {
          setLaunchOpen(true);
          return;
        }
        const { refetchOwnerProducts, refetchOwnerSettings } = await import("@/lib/sync");
        try {
          await refetchOwnerSettings();
        } catch {
          /* offline or unpaired helper */
        }
        try {
          await refetchOwnerProducts();
        } catch {
          /* offline or unpaired helper */
        }
        scheduleSync();
      });
  }, []);

  useEffect(() => {
    const accountId = getActiveOwnerId(settings) || accountVendorId(settings);
    if (!accountId) return;
    return startSalesRealtime(accountId);
  }, [settings, settings?.vendorId, settings?.plan, settings?.pairedOwnerId, devPlanTick]);



  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      scheduleSync();
      void import("@/lib/sync").then((m) => m.pushAndPull());
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => subscribeSync(() => setSyncTick((n) => n + 1)), []);

  useEffect(() => {
    return subscribeToast((t) => {
      setToasts((list) => [...list.slice(-3), t]);
      window.setTimeout(() => {
        setToasts((list) => list.filter((x) => x.id !== t.id));
      }, 2800);
    });
  }, []);



  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js");
    }
  }, []);

  const sync = getSyncState();
  void syncTick;

  if (pathname === "/campanha") {
    return <>{children}</>;
  }

  return (
    <MasterSettingsProvider>
    <MetaAppPixel />
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col bg-ink">
      <header className="print-hidden sticky top-0 z-30 border-b-2 border-line bg-ink/95 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-sun">
              {APP_NAME}
            </p>
            <h1 className="truncate text-2xl font-black leading-tight">
              {TITLE_KEYS[pathname] ? t(TITLE_KEYS[pathname]) : settings?.storeName ?? APP_NAME}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            {isStaffDevice(settings) ? (
              <span className="max-w-[11rem] truncate rounded-full border-2 border-mint bg-mint px-2 py-1 text-[11px] font-black uppercase text-sunink">
                {chefeBadge}
              </span>
            ) : planBadge(settings) ? (
              <span className="rounded-full border-2 border-sun bg-sun px-2 py-1 text-[11px] font-black uppercase text-sunink">
                {planBadge(settings)}
              </span>
            ) : (
              <button
                type="button"
                onClick={openUpgradeModal}
                className="rounded-full border-2 border-sun bg-sun px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-sunink"
              >
                Seja Pro
              </button>
            )}
            {!online ? (
              <span className="inline-flex items-center gap-1 rounded-full border-2 border-amber bg-amber px-2 py-1 text-[11px] font-black uppercase text-sunink">
                <WifiOff className="h-3.5 w-3.5" />
                Offline
              </span>
            ) : sync.running ? (
              <span className="rounded-full border-2 border-sky px-2 py-1 text-[11px] font-black uppercase text-sky">
                Sync
              </span>
            ) : sync.linkState === "not_linked" ? (
              <span className="rounded-full border-2 border-amber px-2 py-1 text-[11px] font-black uppercase text-amber">
                {t("sync.notLinked")}
              </span>
            ) : planBadge(settings) ? (
              <span className="rounded-full border-2 border-mint px-2 py-1 text-[11px] font-black uppercase text-mint">
                Online
              </span>
            ) : null}
            <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label={hideBalances ? "Mostrar saldos" : "Ocultar saldos"}
              title={hideBalances ? "Saldos ocultos — toque para mostrar" : "Saldos visíveis — toque para ocultar"}
              onClick={toggleHideBalances}
              className="p-1 focus:outline-none hover:opacity-80 transition-opacity"
            >
              {hideBalances ? (
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-6 w-6 text-zinc-300"
                  aria-hidden
                >
                  <path d="M2 10s3 5 10 5 10-5 10-5" />
                  <path d="M4 11l-1.5 2.5" />
                  <path d="M8 14l-1 3" />
                  <path d="M12 15v3.5" />
                  <path d="M16 14l1 3" />
                  <path d="M20 11l1.5 2.5" />
                </svg>
              ) : (
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-6 w-6 text-zinc-100"
                  aria-hidden
                >
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z" />
                  <circle cx="12" cy="12" r="3" fill="currentColor" />
                </svg>
              )}
            </button>
            <button
              type="button"
              aria-label="Abrir tutorial"
              onClick={openTutorial}
              className="p-1.5 text-zinc-300 hover:text-white transition-colors"
            >
              <CircleHelp className="h-6 w-6" />
            </button>
            <Link
              href="/configuracoes"
              aria-label={t("title.settings")}
              className={`p-1 focus:outline-none transition-colors ${
                pathname === "/configuracoes"
                  ? "text-yellow-400"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              <Settings className="h-6 w-6" />
            </Link>
            </div>
          </div>
        </div>
      </header>

      {!online ? (
        <div className="print-hidden border-b-2 border-amber bg-amber px-4 py-2 text-center text-sm font-extrabold text-sunink">
          Sem internet — tudo continua salvo neste celular.
        </div>
      ) : null}

      {isStaffDevice(settings) && sync.linkState === "not_linked" ? (
        <HelperReconnectBanner />
      ) : null}

      {ownerNeedsBackup(authSnapshot, settings) &&
      saleCount >= BACKUP_SALE_THRESHOLD &&
      !backupNagDismissed() &&
      !nagHidden ? (
        <StoreBackupBanner onDismiss={() => setNagHidden(true)} />
      ) : null}

      <PwaInstallBanner />

      <main className="flex-1 px-4 pb-28 pt-4">
        {children}
        <p className="print-hidden mt-8 pb-2 text-center text-xs font-bold text-muted">
          <Link href="/termos" className="underline decoration-sun/60 underline-offset-2">
            Termos de uso
          </Link>
          {" · "}
          {APP_NAME} não é um serviço financeiro.
        </p>
      </main>

      <nav className="print-hidden fixed bottom-0 left-1/2 z-30 w-full max-w-lg -translate-x-1/2 border-t-2 border-line bg-ink/95 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur">
        <ul className="grid grid-cols-5 px-1">
          {NAV.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={`relative flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl ${
                    active ? "text-sun" : "text-muted"
                  }`}
                >
                  <span className="relative">
                    <Icon className="h-6 w-6" strokeWidth={active ? 2.6 : 2} />
                    {item.href === "/pendentes" && pendingCount > 0 ? (
                      <span className="absolute -right-3 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-alert px-1 text-[10px] font-black text-white">
                        {pendingCount > 9 ? "9+" : pendingCount}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-[10px] font-extrabold uppercase tracking-wide">
                    {t(item.key)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <TutorialModal
        open={tutorialOpen && !launchOpen}
        onClose={closeTutorial}
        step={tutorialStep}
        setStep={setTutorialStep}
        onConnectHelper={() => setPairManual(true)}
      />
      <StoreLaunchModal
        open={launchOpen}
        onStartNew={() => {
          setLaunchOpen(false);
          resetDeviceAuthCache();
          void ensureDeviceAuth().then(() => {
            scheduleSync();
            void import("@/lib/sync").then((m) => m.pushAndPull());
          });
        }}
        onHelper={() => {
          setLaunchChoice("new");
          setLaunchOpen(false);
          setPairManual(true);
          resetDeviceAuthCache();
          void ensureDeviceAuth();
        }}
      />
      <PairingJoinModal
        key={`${pairOpen ? "open" : "shut"}-${pairCodeFromUrl}`}
        open={pairOpen}
        initialCode={pairCodeFromUrl}
        onClose={() => {
          setPairManual(false);
          setPairDismissed(true);
        }}
      />
      <UpgradeModal />

      <div className="print-hidden pointer-events-none fixed inset-x-0 bottom-24 z-40 mx-auto flex w-full max-w-lg flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto w-full rounded-2xl border-2 px-4 py-3 text-center text-sm font-extrabold ${
              t.kind === "err"
                ? "border-alert bg-alert text-white"
                : t.kind === "info"
                  ? "border-sky bg-sky text-sunink"
                  : "border-sun bg-sun text-sunink"
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
    </MasterSettingsProvider>
  );
}
