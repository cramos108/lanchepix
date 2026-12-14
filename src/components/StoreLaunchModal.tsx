"use client";

import { useState } from "react";
import { Button, Modal } from "@/components/ui";
import { StoreRestoreForm } from "@/components/StoreRestoreForm";
import { setLaunchChoice } from "@/lib/deviceAuth";
import { useT } from "@/lib/i18n";

export function StoreLaunchModal({
  open,
  onStartNew,
  onHelper,
}: {
  open: boolean;
  onStartNew: () => void;
  onHelper: () => void;
}) {
  const t = useT();
  const [restore, setRestore] = useState(false);

  return (
    <Modal
      open={open}
      title={restore ? t("storeRestore.title") : t("storeLaunch.title")}
      onClose={() => {
        if (restore) {
          setRestore(false);
          return;
        }
        setLaunchChoice("new");
        onStartNew();
      }}
    >
      {restore ? (
        <StoreRestoreForm />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-bold text-muted">{t("storeLaunch.hint")}</p>
          <Button
            onClick={() => {
              setLaunchChoice("new");
              onStartNew();
            }}
          >
            {t("storeLaunch.new")}
          </Button>
          <Button
            variant="line"
            onClick={() => {
              setLaunchChoice("restore");
              setRestore(true);
            }}
          >
            {t("storeLaunch.restore")}
          </Button>
          <Button variant="ghost" onClick={onHelper}>
            {t("storeLaunch.helper")}
          </Button>
        </div>
      )}
    </Modal>
  );
}
