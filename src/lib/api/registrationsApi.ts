import { API_URL, ApiError, apiFetch, getCurrentAccessToken, refreshOnce } from "./client";
import { getDeviceFingerprint } from "../utils/fingerprint";
import type {
  Gender,
  PendingRegistration,
  RegistrationDecision,
  RegistrationStatus,
} from "@/types/registration";

/**
 * `GET /api/admin/registrations?status={status}` — exam registrations in a
 * review state. The Bearer token is attached automatically by `apiFetch`;
 * the route is gated server-side by `RequireAccessToken` + `RequireAdmin`.
 *
 * The backend wraps the rows in `{ registrations }`; a bare array or
 * `{ data }` are tolerated too so a shape tweak doesn't break the queue.
 */
export interface RegistrationFilters {
  status?: RegistrationStatus;
  eventId?: string;
  gender?: Gender;
  /** Roll-number prefix, name, school, guardian mobile or TrxID. */
  q?: string;
  /** Page size, 1–500 (backend default 100). */
  limit?: number;
}

function filterParams({ status, eventId, gender, q, limit }: RegistrationFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (eventId) params.set("event_id", eventId);
  if (gender) params.set("gender", gender);
  if (q?.trim()) params.set("q", q.trim());
  if (limit) params.set("limit", String(limit));
  return params;
}

export async function getRegistrations(filters: RegistrationFilters = {}): Promise<PendingRegistration[]> {
  const params = filterParams(filters);
  const query = params.size ? `?${params.toString()}` : "";

  const res = await apiFetch<
    | PendingRegistration[]
    | { registrations?: PendingRegistration[]; data?: PendingRegistration[] }
    | null
  >(`/api/admin/registrations${query}`);

  if (Array.isArray(res)) return res;
  return res?.registrations ?? res?.data ?? [];
}

/**
 * `PUT /api/admin/registrations/{id}/review` with body `{ status }` —
 * approves (`"approved"`) or rejects (`"rejected"`) a pending
 * registration. The backend records the acting admin as `reviewed_by`
 * from the access token, not the request body. Bearer token attached
 * automatically.
 */
export function reviewRegistration(id: string, status: RegistrationDecision) {
  // For scholarship events the backend generates the admit card on approval
  // and returns its URL here.
  return apiFetch<{ id: string; status: string; admit_card_url?: string }>(`/api/admin/registrations/${encodeURIComponent(id)}/review`, {
    method: "PUT",
    body: { status },
  });
}

/**
 * `PUT /api/admin/registrations/{id}/unreject` — returns a rejected
 * registration to the pending payment-review queue. The request has no body.
 */
export function unrejectRegistration(id: string) {
  return apiFetch<{ id: string; status: "pending" }>(
    `/api/admin/registrations/${encodeURIComponent(id)}/unreject`,
    { method: "PUT" },
  );
}

/**
 * `DELETE /api/admin/registrations/{id}?confirm=<roll>` — permanent delete.
 * `confirm` must repeat the roll number (or the id for rows without one);
 * the server re-checks it.
 */
export function deleteRegistration(id: string, confirm: string) {
  return apiFetch<{ id: string; deleted: string }>(
    `/api/admin/registrations/${encodeURIComponent(id)}?confirm=${encodeURIComponent(confirm)}`,
    { method: "DELETE" },
  );
}

/**
 * `PUT /api/admin/registrations/bulk-review` — approve many pending rows at
 * once (e.g. a school's offline payments). Rows no longer pending are
 * skipped, not errors. Max 200 ids per call.
 */
export function bulkApproveRegistrations(ids: string[]) {
  return apiFetch<{ approved: number; skipped: number }>("/api/admin/registrations/bulk-review", {
    method: "PUT",
    body: { ids, status: "approved" },
  });
}

/**
 * Downloads `GET /api/admin/registrations/export` (CSV) with the same
 * filters. `apiFetch` parses JSON, so this fetches the blob itself, sending
 * the Bearer token and device fingerprint the admin routes require, and
 * retrying once after a silent refresh on 401.
 */
export function downloadRegistrationsCsv(filters: RegistrationFilters = {}): Promise<void> {
  return downloadAdminFile("export", filters, `registrations-${new Date().toISOString().slice(0, 10)}.csv`);
}

/**
 * Downloads `GET /api/admin/registrations/sheet`: a PDF hall attendance
 * sheet (roll, name, gender, school, signature column) for the same
 * filters — e.g. the approved boys of one class.
 */
export function downloadRegistrationsSheet(filters: RegistrationFilters = {}): Promise<void> {
  const parts = [filters.status, filters.gender].filter(Boolean).join("-");
  return downloadAdminFile(
    "sheet",
    filters,
    `attendance-sheet${parts ? `-${parts}` : ""}-${new Date().toISOString().slice(0, 10)}.pdf`,
  );
}

async function downloadAdminFile(route: "export" | "sheet", filters: RegistrationFilters, filename: string): Promise<void> {
  const params = filterParams({ ...filters, limit: undefined });
  const url = `${API_URL}/api/admin/registrations/${route}${params.size ? `?${params}` : ""}`;
  const fingerprint = await getDeviceFingerprint();
  const request = (token: string | null) =>
    fetch(url, {
      credentials: "include",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(fingerprint ? { "X-Device-Fingerprint": fingerprint } : {}),
      },
    });

  let res = await request(getCurrentAccessToken());
  if (res.status === 401) {
    const token = await refreshOnce();
    if (token) res = await request(token);
  }
  if (!res.ok) throw new ApiError(res.status, `Download failed (${res.status}).`);

  const objectUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

/**
 * `POST /api/admin/registrations/{id}/admit-card/generate` — re-render a
 * scholarship admit card (e.g. after the date/time is announced). No
 * notification is sent. 409 for events whose cards are uploaded manually.
 */
export function regenerateAdmitCard(id: string) {
  return apiFetch<{ id: string; admit_card_url: string }>(
    `/api/admin/registrations/${encodeURIComponent(id)}/admit-card/generate`,
    { method: "POST" },
  );
}

/** `POST /api/admin/events/{eventID}/admit-cards/generate` — re-render every
 * approved card of an event in the background. */
export function regenerateEventAdmitCards(eventId: string) {
  return apiFetch<{ queued: number }>(
    `/api/admin/events/${encodeURIComponent(eventId)}/admit-cards/generate`,
    { method: "POST" },
  );
}

interface AdmitCardUploadResponse {
  id: string;
  admit_card_url: string;
}

/**
 * `POST /api/admin/registrations/{id}/admit-card` — multipart upload of the
 * student's admit-card PDF in a `file` part. The backend only accepts this
 * for an approved registration and allows re-upload (a new file overwrites
 * the previous one). Responds with just `{ id, admit_card_url }`, not the
 * full registration row. Bearer token and multipart boundary are handled by
 * `apiFetch`.
 */
export function uploadAdmitCard(id: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  return apiFetch<AdmitCardUploadResponse>(
    `/api/admin/registrations/${encodeURIComponent(id)}/admit-card`,
    { method: "POST", body: form },
  );
}
