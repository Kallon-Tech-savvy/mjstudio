import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";

/** Accessible modal built on Radix Dialog: focus is trapped and restored automatically. */
export function ModalDialog({
  children,
  className,
  label,
  closeDisabled = false,
  onRequestClose,
}: {
  children: ReactNode;
  className: string;
  label: string;
  closeDisabled?: boolean;
  onRequestClose: () => void;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !closeDisabled) onRequestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(24_31_26/0.48)] backdrop-blur-[2px]" />
        <Dialog.Content
          className={className}
          aria-label={label}
          onEscapeKeyDown={(event) => {
            if (closeDisabled) event.preventDefault();
          }}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <Dialog.Title className="sr-only">{label}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
