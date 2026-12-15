"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  bulkApproveRegistrations,
  downloadRegistrationsCsv,
  downloadRegistrationsSheet,
  getRegistrations,
  regenerateAdmitCard,
  regenerateEventAdmitCards,
  reviewRegistration,
  unrejectRegistration,
  uploadAdmitCard,
} from "@/lib/api/registrationsApi";
import { ApiError } from "@/lib/api/client";
import {
  registrationStudentName,
  type Gender,
  type PendingRegistration,
  type RegistrationDecision,
  type RegistrationStatus,
} from "@/types/registration";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DocumentViewerModal } from "@/components/verification/DocumentViewerModal";
import { DeleteRegistrationModal } from "@/components/registrations/DeleteRegistrationModal";

type RegistrationFilter = "all" | RegistrationStatus;
type RowAction = RegistrationDecision | "unrejected" | "admit-card" | "regenerate";
type RowState = { kind: "idle" } | { kind: "working"; action: RowAction };

/** Admit cards must be PDFs — validated on the client before upload. */
function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

const QUEUE_FILTERS: RegistrationFilter[] = ["pending", "rejected"];
const PARTICIPANT_FILTERS: RegistrationFilter[] = ["all", "pending", "approved", "rejected"];

function formatSubmitted(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function filterLabel(filter: RegistrationFilter): string {
  return filter === "all" ? "All" : `${filter[0].toUpperCase()}${filter.slice(1)}`;
}

export default function ExamRegistrationsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-500">Loading…</p>}>
      <ExamRegistrationsContent />
    </Suspense>
  );
}

function ExamRegistrationsContent() {
  const searchParams = useSearchParams();
  const eventId = searchParams.get("event_id")?.trim() || null;
  const [registrations, setRegistrations] = useState<PendingRegistration[]>([]);
  const [status, setStatus] = useState<RegistrationFilter>("pending");
  const appliedEventId = useRef<string | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Search (roll prefix, name, school, guardian mobile, TrxID) is debounced
  // so typing a roll number doesn't fire a request per keystroke.
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [gender, setGender] = useState<"" | Gender>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkWorking, setBulkWorking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [viewing, setViewing] = useState<{ doc: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<PendingRegistration | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const filters = eventId ? PARTICIPANT_FILTERS : QUEUE_FILTERS;

  useEffect(() => {
    const defaultStatus: RegistrationFilter = eventId ? "all" : "pending";
    if (appliedEventId.current !== eventId) {
      appliedEventId.current = eventId;
      if (status !== defaultStatus) {
        setStatus(defaultStatus);
        return;
      }
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const rows = await getRegistrations({
          status: status === "all" ? undefined : status,
          eventId: eventId ?? undefined,
          gender: gender || undefined,
          q: debouncedQuery || undefined,
          limit: 500,
        });
        if (!cancelled) {
          setRegistrations(rows);
          setSelected(new Set());
        }
      } catch {
        if (!cancelled) {
          setLoadError(
            eventId
              ? "Could not load participants for this event."
              : "Could not load registrations awaiting review.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [eventId, status, gender, debouncedQuery]);

  async function decide(reg: PendingRegistration, decision: RegistrationDecision) {
    setActionError(null);
    setNotice(null);
    setRowState((prev) => ({ ...prev, [reg.id]: { kind: "working", action: decision } }));

    try {
      const res = await reviewRegistration(reg.id, decision);
      setRegistrations((prev) =>
        status === "all"
          ? prev.map((row) =>
              row.id === reg.id ? { ...row, status: decision, admit_card_url: res?.admit_card_url ?? row.admit_card_url } : row,
            )
          : prev.filter((row) => row.id !== reg.id),
      );
      setRowState((prev) => {
        const next = { ...prev };
        delete next[reg.id];
        return next;
      });
      setNotice(
        `${registrationStudentName(reg)}'s payment for "${reg.event_title}" was ${
          decision === "approved" ? "approved" : "rejected"
        }.`,
      );
    } catch (err) {
      setRowState((prev) => ({ ...prev, [reg.id]: { kind: "idle" } }));
      setActionError(
        err instanceof ApiError
          ? err.status === 403
            ? "Your account does not have admin access for this action."
            : err.status === 409
              ? "This registration was already reviewed. Refresh to see the current queue."
              : err.message
          : "Something went wrong. Please try again.",
      );
    }
  }

  async function unreject(reg: PendingRegistration) {
    setActionError(null);
    setNotice(null);
    setRowState((prev) => ({ ...prev, [reg.id]: { kind: "working", action: "unrejected" } }));

    try {
      await unrejectRegistration(reg.id);
      setRegistrations((prev) =>
        status === "all"
          ? prev.map((row) => (row.id === reg.id ? { ...row, status: "pending" } : row))
          : prev.filter((row) => row.id !== reg.id),
      );
      setRowState((prev) => {
        const next = { ...prev };
        delete next[reg.id];
        return next;
      });
      setNotice(`${registrationStudentName(reg)}'s registration was returned to pending review.`);
    } catch (err) {
      setRowState((prev) => ({ ...prev, [reg.id]: { kind: "idle" } }));
      setActionError(
        err instanceof ApiError
          ? err.status === 403
            ? "Your account does not have admin access for this action."
            : err.message
          : "Something went wrong. Please try again.",
      );
    }
  }

  async function regenerate(reg: PendingRegistration) {
    setActionError(null);
    setNotice(null);
    setRowState((prev) => ({ ...prev, [reg.id]: { kind: "working", action: "regenerate" } }));
    try {
      const res = await regenerateAdmitCard(reg.id);
      setRegistrations((prev) => prev.map((row) => (row.id === reg.id ? { ...row, admit_card_url: res.admit_card_url } : row)));
      setNotice(`Admit card regenerated for ${registrationStudentName(reg)} (roll ${reg.roll_number}).`);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not regenerate the admit card.");
    } finally {
      setRowState((prev) => {
        const next = { ...prev };
        delete next[reg.id];
        return next;
      });
    }
  }

  async function regenerateAll() {
    if (!eventId) return;
    if (!window.confirm("Re-generate every approved admit card for this event? Students are not notified.")) return;
    setActionError(null);
    try {
      const res = await regenerateEventAdmitCards(eventId);
      setNotice(`${res.queued} admit card(s) are being regenerated. Refresh in a minute to see them.`);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not start regeneration.");
    }
  }

  async function sendAdmitCard(reg: PendingRegistration, file: File) {
    setActionError(null);
    setNotice(null);

    if (!isPdfFile(file)) {
      setActionError(`"${file.name}" is not a PDF. Admit cards must be uploaded as PDF files.`);
      return;
    }

    setRowState((prev) => ({ ...prev, [reg.id]: { kind: "working", action: "admit-card" } }));

    try {
      const updated = await uploadAdmitCard(reg.id, file);
      setRegistrations((prev) =>
        prev.map((row) =>
          row.id === reg.id
            ? { ...row, admit_card_url: updated.admit_card_url ?? row.admit_card_url ?? "" }
            : row,
        ),
      );
      setRowState((prev) => {
        const next = { ...prev };
        delete next[reg.id];
        return next;
      });
      setNotice(`Admit card uploaded for ${registrationStudentName(reg)}.`);
    } catch (err) {
      setRowState((prev) => ({ ...prev, [reg.id]: { kind: "idle" } }));
      setActionError(
        err instanceof ApiError
          ? err.status === 403
            ? "Your account does not have admin access for this action."
            : err.status === 409
              ? "An admit card can only be uploaded for an approved registration."
              : err.message
          : "Something went wrong. Please try again.",
      );
    }
  }

  const filterArgs = {
    status: status === "all" ? undefined : status,
    eventId: eventId ?? undefined,
    gender: gender || undefined,
    q: debouncedQuery || undefined,
  } as const;

  const pendingIds = registrations.filter((r) => r.status === "pending").map((r) => r.id);
  const allPendingSelected = pendingIds.length > 0 && pendingIds.every((id) => selected.has(id));

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function approveSelected() {
    const ids = [...selected].slice(0, 200);
    if (ids.length === 0) return;
    setActionError(null);
    setNotice(null);
    setBulkWorking(true);
    try {
      const res = await bulkApproveRegistrations(ids);
      const done = new Set(ids);
      setRegistrations((prev) =>
        status === "all"
          ? prev.map((row) => (done.has(row.id) && row.status === "pending" ? { ...row, status: "approved" } : row))
          : prev.filter((row) => !done.has(row.id)),
      );
      setSelected(new Set());
      setNotice(
        `${res.approved} registration${res.approved === 1 ? "" : "s"} approved` +
          (res.skipped ? `, ${res.skipped} skipped (no longer pending).` : "."),
      );
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Bulk approval failed. Please try again.");
    } finally {
      setBulkWorking(false);
    }
  }

  async function exportCsv() {
    setActionError(null);
    setExporting(true);
    try {
      await downloadRegistrationsCsv(filterArgs);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  async function downloadSheet() {
    setActionError(null);
    setSheetLoading(true);
    try {
      await downloadRegistrationsSheet(filterArgs);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not create the PDF. Please try again.");
    } finally {
      setSheetLoading(false);
    }
  }

  const title = eventId
    ? "Event participants"
    : status === "pending"
      ? "Awaiting review"
      : "Rejected registrations";
  const emptyMessage = eventId
    ? `No ${status === "all" ? "registrations" : `${status} registrations`} found for this event.`
    : status === "pending"
      ? "No exam-registration payments are waiting for review right now."
      : "No exam registrations have been rejected.";

  return (
    <div>
      <header className="mb-6 sm:mb-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
          {eventId ? "Event Participants" : "Exam Registrations"}
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-ink-900">
          {eventId ? "Participant list" : "Payment verification"}
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          {eventId
            ? "Review this event's registrations and their payment status."
            : "Check each transaction ID against your bKash/Nagad/Rocket statement, then approve or reject the registration."}
        </p>
      </header>

      {notice && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status">
          {notice}
        </p>
      )}
      {actionError && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {actionError}
        </p>
      )}

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink-900">{title}</h2>
            <span className="text-xs text-ink-500">
              {loading ? "…" : `${registrations.length} ${status === "all" ? "total" : status}`}
            </span>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Registration status">
            {filters.map((tab) => (
              <Button
                key={tab}
                role="tab"
                aria-selected={status === tab}
                variant={status === tab ? "primary" : "outline"}
                size="sm"
                onClick={() => setStatus(tab)}
              >
                {filterLabel(tab)}
              </Button>
            ))}
          </div>
        </CardHeader>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-6">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search roll, name, school, mobile, TrxID"
            aria-label="Search registrations"
            className="w-full min-w-0 flex-1 rounded-lg sm:w-auto sm:min-w-56 border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-200"
          />
          <select
            value={gender}
            onChange={(e) => setGender(e.target.value as "" | Gender)}
            aria-label="Filter by gender"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
          >
            <option value="">All genders</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            loading={sheetLoading}
            onClick={downloadSheet}
            title="Printable hall attendance sheet (roll, name, gender, school, signature) for the current tab and filters"
          >
            Download PDF
          </Button>
          <Button variant="outline" size="sm" loading={exporting} onClick={exportCsv}>
            Export CSV
          </Button>
          {eventId && registrations.some((r) => r.roll_number) && (
            <Button variant="ghost" size="sm" onClick={regenerateAll}>
              Regenerate all cards
            </Button>
          )}
          {pendingIds.length > 0 && (
            // The table's select-all checkbox lives in the header row, which is hidden on phones.
            <Button
              className="md:hidden"
              variant="ghost"
              size="sm"
              onClick={() => setSelected(allPendingSelected ? new Set() : new Set(pendingIds))}
            >
              {allPendingSelected ? "Clear selection" : `Select all pending (${pendingIds.length})`}
            </Button>
          )}
          {selected.size > 0 && (
            <Button size="sm" loading={bulkWorking} onClick={approveSelected}>
              Approve selected ({selected.size})
            </Button>
          )}
        </div>
        {loading ? (
          <CardContent>
            <p className="text-sm text-ink-500">Loading…</p>
          </CardContent>
        ) : loadError ? (
          <CardContent>
            <p className="text-sm text-red-600">{loadError}</p>
          </CardContent>
        ) : registrations.length === 0 ? (
          <CardContent>
            <p className="text-sm text-ink-500">{emptyMessage}</p>
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="rtable w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-ink-500">
                  <th className="py-3 pl-6 font-medium">
                    <input
                      type="checkbox"
                      aria-label="Select all pending"
                      checked={allPendingSelected}
                      disabled={pendingIds.length === 0}
                      onChange={() => setSelected(allPendingSelected ? new Set() : new Set(pendingIds))}
                    />
                  </th>
                  <th className="px-6 py-3 font-medium">Roll</th>
                  <th className="px-6 py-3 font-medium">Student</th>
                  <th className="px-6 py-3 font-medium">Event</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 font-medium">Payment</th>
                  <th className="px-6 py-3 font-medium">Transaction ID</th>
                  <th className="px-6 py-3 font-medium">KYC / Documents</th>
                  <th className="px-6 py-3 font-medium">Submitted</th>
                  <th className="px-6 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {registrations.map((reg) => {
                  const state = rowState[reg.id] ?? { kind: "idle" };
                  const working = state.kind === "working";
                  return (
                    <tr key={reg.id} className="border-b border-slate-100 align-top last:border-0">
                      <td className="py-4 pl-6">
                        {reg.status === "pending" && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${registrationStudentName(reg)}`}
                            checked={selected.has(reg.id)}
                            onChange={() => toggleSelected(reg.id)}
                          />
                        )}
                      </td>
                      <td data-label="Roll" className="px-6 py-4 font-mono text-sm font-semibold text-ink-900">
                        {reg.roll_number ?? "—"}
                        {reg.gender && <p className="font-sans text-xs font-normal capitalize text-ink-500">{reg.gender}</p>}
                      </td>
                      <td data-label="Student" className="px-6 py-4">
                        <p className="font-medium text-ink-900">{registrationStudentName(reg)}</p>
                        {reg.school_name && <p className="text-xs text-ink-700">{reg.school_name}</p>}
                        {reg.guardian_name && (
                          <p className="text-xs text-ink-500">
                            Guardian: {reg.guardian_name}
                            {reg.guardian_mobile ? ` · ${reg.guardian_mobile}` : ""}
                          </p>
                        )}
                        <p className="text-xs text-ink-500">{reg.student_email}</p>
                      </td>
                      <td data-label="Event" className="px-6 py-4 text-ink-700">{reg.event_title}</td>
                      <td data-label="Status" className="px-6 py-4">
                        <span className="font-medium capitalize text-ink-700">{reg.status}</span>
                      </td>
                      <td data-label="Payment" className="px-6 py-4 text-ink-700">
                        <span className="font-medium capitalize">{reg.payment_method}</span>
                        {reg.payment_method === "offline" ? (
                          reg.offline_note && <p className="text-xs text-ink-500">{reg.offline_note}</p>
                        ) : (
                          <p className="text-xs text-ink-500">from {reg.sender_number}</p>
                        )}
                      </td>
                      <td data-label="Transaction ID" className="px-6 py-4 font-mono text-xs text-ink-900">{reg.transaction_id || "—"}</td>
                      <td data-label="KYC / Documents" className="px-6 py-4 text-xs">
                        <p className="capitalize text-ink-700">{reg.verification_status ?? "—"}</p>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {reg.verification_doc && (
                            <button
                              type="button"
                              className="font-medium text-brand-600 hover:underline"
                              onClick={() => setViewing({ doc: reg.verification_doc!, name: registrationStudentName(reg) })}
                            >
                              Document
                            </button>
                          )}
                          {reg.photo_url && (
                            <button
                              type="button"
                              className="font-medium text-brand-600 hover:underline"
                              onClick={() => setViewing({ doc: reg.photo_url!, name: `${registrationStudentName(reg)} (photo)` })}
                            >
                              Photo
                            </button>
                          )}
                          {reg.signature_url && (
                            <button
                              type="button"
                              className="font-medium text-brand-600 hover:underline"
                              onClick={() => setViewing({ doc: reg.signature_url!, name: `${registrationStudentName(reg)} (signature)` })}
                            >
                              Signature
                            </button>
                          )}
                          {reg.birth_certificate_url && (
                            <button
                              type="button"
                              className="font-medium text-brand-600 hover:underline"
                              onClick={() =>
                                setViewing({
                                  doc: reg.birth_certificate_url!,
                                  name: `${registrationStudentName(reg)} (birth certificate)`,
                                })
                              }
                            >
                              Birth certificate
                            </button>
                          )}
                        </div>
                      </td>
                      <td data-label="Submitted" className="px-6 py-4 text-xs text-ink-500">{formatSubmitted(reg.created_at)}</td>
                      <td className="px-6 py-4">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {reg.status === "pending" ? (
                            <>
                              <Button
                                variant="primary"
                                size="sm"
                                loading={working && state.action === "approved"}
                                disabled={working}
                                onClick={() => decide(reg, "approved")}
                              >
                                Approve
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                loading={working && state.action === "rejected"}
                                disabled={working}
                                onClick={() => decide(reg, "rejected")}
                              >
                                Reject
                              </Button>
                            </>
                          ) : reg.status === "rejected" ? (
                            <Button
                              variant="outline"
                              size="sm"
                              loading={working && state.action === "unrejected"}
                              disabled={working}
                              onClick={() => unreject(reg)}
                            >
                              Un-reject
                            </Button>
                          ) : reg.status === "approved" ? (
                            <>
                              {reg.admit_card_url && (
                                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-emerald-700">
                                  <svg
                                    className="h-4 w-4 shrink-0"
                                    viewBox="0 0 20 20"
                                    fill="currentColor"
                                    aria-hidden="true"
                                  >
                                    <path
                                      fillRule="evenodd"
                                      d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                                      clipRule="evenodd"
                                    />
                                  </svg>
                                  Admit card uploaded
                                </span>
                              )}
                              {reg.admit_card_url && (
                                <Button
                                  className="shrink-0 whitespace-nowrap"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setViewing({ doc: reg.admit_card_url!, name: `${registrationStudentName(reg)} (admit card)` })}
                                >
                                  View
                                </Button>
                              )}
                              {reg.roll_number && (
                                <Button
                                  className="shrink-0 whitespace-nowrap"
                                  variant="outline"
                                  size="sm"
                                  loading={working && state.action === "regenerate"}
                                  disabled={working}
                                  onClick={() => regenerate(reg)}
                                >
                                  {reg.admit_card_url ? "Regenerate" : "Generate card"}
                                </Button>
                              )}
                              <input
                                ref={(el) => {
                                  fileInputs.current[reg.id] = el;
                                }}
                                type="file"
                                accept="application/pdf,.pdf"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = "";
                                  if (file) sendAdmitCard(reg, file);
                                }}
                              />
                              <Button
                                className="shrink-0 whitespace-nowrap"
                                variant={reg.admit_card_url ? "outline" : "primary"}
                                size="sm"
                                loading={working && state.action === "admit-card"}
                                disabled={working}
                                onClick={() => fileInputs.current[reg.id]?.click()}
                              >
                                {reg.admit_card_url ? "Re-upload" : "Upload Admit Card"}
                              </Button>
                            </>
                          ) : (
                            <span className="text-xs text-ink-500">—</span>
                          )}
                          <button
                            type="button"
                            className="shrink-0 rounded-lg p-1.5 text-ink-500 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                            title="Delete registration"
                            aria-label={`Delete registration of ${registrationStudentName(reg)}`}
                            disabled={working}
                            onClick={() => setDeleting(reg)}
                          >
                            <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                              <path
                                fillRule="evenodd"
                                d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {viewing && <DocumentViewerModal doc={viewing.doc} userName={viewing.name} onClose={() => setViewing(null)} />}
      {deleting && (
        <DeleteRegistrationModal
          registration={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(reg) => {
            setDeleting(null);
            setRegistrations((prev) => prev.filter((row) => row.id !== reg.id));
            setSelected((prev) => {
              const next = new Set(prev);
              next.delete(reg.id);
              return next;
            });
            setNotice(
              `Deleted the registration of ${registrationStudentName(reg)}${reg.roll_number ? ` (roll ${reg.roll_number})` : ""}.`,
            );
          }}
        />
      )}
    </div>
  );
}
