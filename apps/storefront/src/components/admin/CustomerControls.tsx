"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  deleteCustomerAction,
  setCustomerActiveAction,
  setCustomerNoPickupAction,
  withdrawConsentAction,
} from "@/lib/admin/sales-actions";

/**
 * The narrow set of things an admin may do to a customer record.
 *
 * Notably absent, on purpose:
 *   - No "grant marketing consent". An admin ticking that box on someone
 *     else's behalf is precisely what consent rules exist to prevent, so the
 *     only direction offered is withdrawal.
 *   - No password reset from here. The customer requests it themselves; an
 *     admin-triggered reset is an account-takeover path.
 *
 * «Δεν παραλαμβάνει» (any admin) warns on their later orders. Delete is
 * owner-only (also enforced in the action): orders stay, the record goes.
 */
export function CustomerControls({
  customerId,
  customerLabel,
  isActive,
  hasAccount,
  marketingConsent,
  noPickupAt,
  orderCount,
  isOwner,
}: {
  customerId: string;
  customerLabel: string;
  isActive: boolean;
  hasAccount: boolean;
  marketingConsent: boolean;
  noPickupAt: string | null;
  orderCount: number;
  isOwner: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [markingNoPickup, setMarkingNoPickup] = useState(false);
  const [noPickupDraft, setNoPickupDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  function run(
    fn: () => Promise<{ ok: boolean; message?: string; error?: string }>,
    after?: () => void
  ) {
    startTransition(async () => {
      const result = await fn();
      setMsg(result.ok ? { ok: true, text: result.message ?? "Έγινε." } : { ok: false, text: result.error ?? "" });
      if (result.ok) {
        setConfirmDeactivate(false);
        setMarkingNoPickup(false);
        setNoPickupDraft("");
        if (after) after();
        else router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {msg && (
        <p role="status" className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.text}
        </p>
      )}

      {/* «Δεν παραλαμβάνει» */}
      {noPickupAt ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => setCustomerNoPickupAction(customerId, false, null))}
          className="rounded-md border border-border px-3 py-2 text-sm text-ink transition-colors hover:bg-surface disabled:opacity-50"
        >
          Αφαίρεση σήμανσης «Δεν παραλαμβάνει»
        </button>
      ) : markingNoPickup ? (
        <div className="flex flex-col gap-2 rounded-md border border-danger/40 p-3">
          <label htmlFor="no-pickup-note" className="text-sm font-medium text-ink">
            Σημείωση (προαιρετική)
          </label>
          <textarea
            id="no-pickup-note"
            rows={2}
            maxLength={500}
            value={noPickupDraft}
            onChange={(e) => setNoPickupDraft(e.target.value)}
            placeholder="π.χ. Δεν παρέλαβε την #1040 από courier"
            className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-ink"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMarkingNoPickup(false)}
              className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface"
            >
              Άκυρο
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => setCustomerNoPickupAction(customerId, true, noPickupDraft))}
              className="rounded-md bg-danger px-3 py-1.5 text-sm font-medium text-bg hover:bg-danger/90 disabled:opacity-50"
            >
              Σήμανση
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={() => setMarkingNoPickup(true)}
          className="rounded-md border border-danger/40 px-3 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger/5 disabled:opacity-50"
        >
          Σήμανση «Δεν παραλαμβάνει»
        </button>
      )}

      {marketingConsent && (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => withdrawConsentAction(customerId))}
          className="rounded-md border border-border px-3 py-2 text-sm text-ink transition-colors hover:bg-surface disabled:opacity-50"
        >
          Απόσυρση συγκατάθεσης marketing
        </button>
      )}

      {hasAccount &&
        (isActive ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirmDeactivate(true)}
            className="rounded-md border border-danger/40 px-3 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger/5 disabled:opacity-50"
          >
            Απενεργοποίηση λογαριασμού
          </button>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => setCustomerActiveAction(customerId, true))}
            className="rounded-md border border-border px-3 py-2 text-sm font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
          >
            Επανενεργοποίηση λογαριασμού
          </button>
        ))}

      {!hasAccount && (
        <p className="text-xs text-ink-muted">
          Ο πελάτης δεν έχει λογαριασμό — έχει παραγγείλει ως επισκέπτης.
        </p>
      )}

      {isOwner && (
        <button
          type="button"
          disabled={pending}
          onClick={() => setConfirmDelete(true)}
          className="rounded-md px-3 py-2 text-sm text-ink-muted transition-colors hover:bg-danger/5 hover:text-danger disabled:opacity-50"
        >
          Διαγραφή πελάτη
        </button>
      )}

      {confirmDeactivate && (
        <Dialog title="Απενεργοποίηση λογαριασμού" onClose={() => setConfirmDeactivate(false)}>
          <p className="mt-2 text-sm text-ink-muted">
            Ο πελάτης δεν θα μπορεί να συνδεθεί και όλες οι ενεργές συνεδρίες του τερματίζονται
            αμέσως. Οι παραγγελίες του παραμένουν. Μπορείς να το αναιρέσεις ανά πάσα στιγμή.
          </p>
          <DialogButtons
            pending={pending}
            confirmLabel="Απενεργοποίηση"
            onCancel={() => setConfirmDeactivate(false)}
            onConfirm={() => run(() => setCustomerActiveAction(customerId, false))}
          />
        </Dialog>
      )}

      {confirmDelete && (
        <Dialog title="Διαγραφή πελάτη" onClose={() => setConfirmDelete(false)}>
          <p className="mt-2 text-sm text-ink-muted">
            Θα διαγραφεί οριστικά ο πελάτης <strong className="text-ink">{customerLabel}</strong>
            {hasAccount ? " μαζί με τον λογαριασμό του, τις αποθηκευμένες διευθύνσεις και τη λίστα επιθυμιών" : ""}.
            Δεν αναιρείται.
          </p>
          <p className="mt-2 text-sm text-ink-muted">
            {orderCount > 0
              ? `Οι παραγγελίες του (${orderCount}) μένουν κανονικά στις Παραγγελίες με τα στοιχεία τους.`
              : "Δεν έχει παραγγελίες."}
            {noPickupAt
              ? " Προσοχή: χάνεται και η σήμανση «Δεν παραλαμβάνει», οπότε μια νέα παραγγελία του δεν θα δείξει προειδοποίηση."
              : ""}
          </p>
          <DialogButtons
            pending={pending}
            confirmLabel="Οριστική διαγραφή"
            onCancel={() => setConfirmDelete(false)}
            onConfirm={() =>
              run(
                () => deleteCustomerAction(customerId),
                () => router.push("/admin/customers")
              )
            }
          />
        </Dialog>
      )}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-5">
      <button type="button" aria-label="Άκυρο" onClick={onClose} className="absolute inset-0 bg-ink/30" />
      <div role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-lg border border-border bg-bg p-6">
        <h2 className="font-display text-lg text-ink">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function DialogButtons({
  pending,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  pending: boolean;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-5 flex justify-end gap-2">
      <button
        type="button"
        onClick={onCancel}
        className="rounded-md border border-border px-3.5 py-2 text-sm font-medium hover:bg-surface"
      >
        Άκυρο
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={onConfirm}
        className="rounded-md bg-danger px-3.5 py-2 text-sm font-medium text-bg hover:bg-danger/90 disabled:opacity-50"
      >
        {confirmLabel}
      </button>
    </div>
  );
}
