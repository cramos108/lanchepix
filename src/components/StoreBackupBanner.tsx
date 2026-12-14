"use client";

import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { useT } from "@/lib/i18n";
import { dismissBackupNag } from "@/lib/storeBackup";

export function StoreBackupBanner({
  onDismiss,
}: {
  onDismiss: () => void;
}) {
  const t = useT();
  const router = useRouter();

  return (
    <div className="print-hidden border-b-2 border-sun bg-sun px-4 py-3 text-sunink">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold leading-snug">{t("storeBackup.banner")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-full border-2 border-sunink bg-sunink px-3 py-1 text-[11px] font-black uppercase text-sun"
              onClick={() => {
                router.push("/configuracoes#proteger-loja");
              }}
            >
              {t("storeBackup.bannerCta")}
            </button>
            <button
              type="button"
              className="rounded-full border-2 border-sunink/40 px-3 py-1 text-[11px] font-black uppercase"
              onClick={() => {
                dismissBackupNag();
                onDismiss();
              }}
            >
              {t("storeBackup.bannerLater")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
