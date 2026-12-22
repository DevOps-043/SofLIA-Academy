"use client";

import glass from "@/core/components/panel/AcademyGlass.module.css";
import { trackGlass } from "@/core/components/panel/AcademyWave";
import type { ComponentProps } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import { InstructorScheduleForm } from "../../InstructorForms";
import { InLiveSurface } from "../InLiveSurface";
import styles from "./NewSession.module.css";

type FormProps = Omit<ComponentProps<typeof InstructorScheduleForm>, "onClose">;

interface NewSessionDialogProps extends FormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Hoja lateral con el formulario. Se monta en un portal, por eso vuelve a aplicar
 * InLiveSurface para heredar los colores de la organización.
 */
export function NewSessionDialog({ open, onOpenChange, busy, ...formProps }: NewSessionDialogProps) {
  const { t } = useTranslation("instructor");
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <Dialog.Portal>
        <InLiveSurface>
          <Dialog.Overlay className={styles.overlay} />
          <Dialog.Content onPointerMove={trackGlass} className={`${styles.sheet} ${glass.glint}`} aria-describedby={undefined}>
            <Dialog.Title className="sr-only">{t("inLive.form.title", "Nueva sesión")}</Dialog.Title>
            <div className={styles.sheetBody}>
              <InstructorScheduleForm {...formProps} busy={busy} onClose={busy ? undefined : () => onOpenChange(false)} />
            </div>
          </Dialog.Content>
        </InLiveSurface>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
