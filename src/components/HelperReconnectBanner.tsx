"use client";

import { Link2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { openPairingJoinModal } from "@/lib/pairing";

export function HelperReconnectBanner() {
  const t = useT();

  return (
    <div className="print-hidden border-b-2 border-amber bg-amber px-4 py-3 text-sunink">
      <div className="flex items-start gap-3">
        <Link2 className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold leading-snug">{t("sync.helperRepair")}</p>
          <button
            type="button"
            className="mt-2 rounded-full border-2 border-sunink bg-sunink px-3 py-1 text-[11px] font-black uppercase text-amber"
            onClick={() => openPairingJoinModal()}
          >
            {t("sync.helperRepairCta")}
          </button>
        </div>
      </div>
    </div>
  );
}
