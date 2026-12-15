"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { deleteRegistration } from "@/lib/api/registrationsApi";
import { registrationStudentName, type PendingRegistration } from "@/types/registration";
import { Button } from "@/components/ui/Button";

interface DeleteRegistrationModalProps {
  registration: PendingRegistration;
  onClose: () => void;
  onDeleted: (registration: PendingRegistration) => void;
}

const FINAL_WAIT_SECONDS = 5;

/**
 * Three deliberate steps before a registration is permanently deleted:
 * 1. read what will happen and tick "I understand";
 * 2. type the roll number (or DELETE for rows without one);
 * 3. wait out a short countdown, then press the final button.
 * The backend re-checks the typed roll, so a stray request cannot delete
 * the wrong row either.
 */
export function DeleteRegistrationModal({ registration: reg, onClose, onDeleted }: DeleteRegistrationModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [understood, setUnderstood] = useState(false);
  const [typed, setTyped] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(FINAL_WAIT_SECONDS);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expected = reg.roll_number || "DELETE";
  const typedMatches = typed.trim() === expected;
  const name = registrationStudentName(reg);

  useEffect(() => {
    if (step !== 3) return;
    setSecondsLeft(FINAL_WAIT_SECONDS);
    const timer = setInterval(() => setSecondsLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [step]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !deleting) onClose();
    }
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, deleting]);

  async function confirmDelete() {
    setDeleting(true);
    setError(null);
    try {
      // Rows without a roll number are confirmed by id on the server.
      await deleteRegistration(reg.id, reg.roll_number || reg.id);
      onDeleted(reg);
    } catch (err) {
      setDeleting(false);
      setError(
        err instanceof ApiError
          ? err.status === 403
            ? "Your account does not have admin access for this action."
            : err.message
          : "Could not delete. Please try again.",
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Delete registration of ${name}`}
      onClick={() => !deleting && onClose()}
    >
      <div className="max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-red-100 bg-red-50 px-4 py-4 sm:px-6 rounded-t-2xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-red-600">Delete registration · step {step} of 3</p>
            <h2 className="mt-0.5 text-lg font-semibold text-ink-900">{name}</h2>
          </div>
          <button
            type="button"
            className="rounded-lg px-2 py-1 text-ink-500 hover:bg-red-100 disabled:opacity-40"
            onClick={onClose}
            disabled={deleting}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4 px-4 py-4 text-sm sm:px-6 sm:py-5 text-ink-700">
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2 rounded-xl sm:grid-cols-2 bg-slate-50 p-4">
            <Field label="Roll" value={reg.roll_number || "—"} mono />
            <Field label="Status" value={reg.status} />
            <Field label="Event" value={reg.event_title || "—"} />
            <Field label="Payment" value={reg.payment_method + (reg.transaction_id ? ` · ${reg.transaction_id}` : "")} />
          </dl>

          {step === 1 && (
            <>
              <p className="font-medium text-ink-900">This permanently deletes the registration. It cannot be undone.</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>The student&apos;s entry, payment details and admit card link are removed.</li>
                <li>Roll number {reg.roll_number ? <strong>{reg.roll_number}</strong> : "(none)"} will not be given to anyone again.</li>
                <li>The student will be able to register again with a new roll number.</li>
              </ul>
              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-red-200 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-red-600"
                  checked={understood}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />
                <span>I understand this registration will be deleted permanently.</span>
              </label>
            </>
          )}

          {step === 2 && (
            <div className="space-y-2">
              <label htmlFor="delete-confirm" className="block font-medium text-ink-900">
                Type <span className="rounded bg-red-50 px-1.5 py-0.5 font-mono text-red-700">{expected}</span> to confirm
              </label>
              <input
                id="delete-confirm"
                autoFocus
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-base tracking-wider focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200"
                placeholder={expected}
              />
              {typed && !typedMatches && <p className="text-xs text-red-600">Does not match yet.</p>}
            </div>
          )}

          {step === 3 && (
            <p className="rounded-xl border border-red-200 bg-red-50 p-3 font-medium text-red-800">
              Last check: delete {name}
              {reg.roll_number ? ` (roll ${reg.roll_number})` : ""} for good?
            </p>
          )}

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-4 py-4 sm:px-6">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={deleting}>
            Cancel
          </Button>
          {step === 1 && (
            <Button size="sm" variant="outline" disabled={!understood} onClick={() => setStep(2)}>
              Continue
            </Button>
          )}
          {step === 2 && (
            <Button size="sm" variant="outline" disabled={!typedMatches} onClick={() => setStep(3)}>
              Continue
            </Button>
          )}
          {step === 3 && (
            <button
              type="button"
              onClick={confirmDelete}
              disabled={secondsLeft > 0 || deleting}
              className="inline-flex items-center rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deleting ? "Deleting…" : secondsLeft > 0 ? `Delete permanently (${secondsLeft})` : "Delete permanently"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-ink-500">{label}</dt>
      <dd className={`mt-0.5 break-words font-medium capitalize text-ink-900 ${mono ? "font-mono normal-case" : ""}`}>{value}</dd>
    </div>
  );
}
