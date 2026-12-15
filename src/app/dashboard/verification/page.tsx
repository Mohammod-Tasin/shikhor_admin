"use client";

import { useEffect, useMemo, useState } from "react";
import { getUsers, verifyUser, type UserListStatus } from "@/lib/api/adminApi";
import { ApiError } from "@/lib/api/client";
import { pendingUserName, type PendingUser, type VerificationDecision } from "@/types/verification";
import { DocumentViewerModal } from "@/components/verification/DocumentViewerModal";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

type RowState = { kind: "idle" } | { kind: "working"; decision: VerificationDecision };

const TABS: { key: UserListStatus; label: string; empty: string }[] = [
  { key: "pending", label: "Pending", empty: "No users are waiting for verification right now." },
  { key: "verified", label: "Verified", empty: "No verified users yet." },
  { key: "rejected", label: "Rejected", empty: "No rejected users." },
  { key: "all", label: "All users", empty: "No users yet." },
];

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700 ring-amber-600/20",
  verified: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  rejected: "bg-red-50 text-red-700 ring-red-600/20",
  unverified: "bg-slate-100 text-slate-600 ring-slate-500/20",
};

export default function UserVerificationPage() {
  const [users, setUsers] = useState<PendingUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [viewing, setViewing] = useState<PendingUser | null>(null);
  const [tab, setTab] = useState<UserListStatus>("pending");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const list = await getUsers(tab);
        if (!cancelled) setUsers(list);
      } catch {
        if (!cancelled) setLoadError("Could not load users.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [pendingUserName(u), u.email, u.institution_name].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [users, query]);
  const activeTab = TABS.find((t) => t.key === tab) ?? TABS[0];

  async function decide(user: PendingUser, decision: VerificationDecision) {
    setActionError(null);
    setNotice(null);
    setRowState((prev) => ({ ...prev, [user.user_id]: { kind: "working", decision } }));

    try {
      await verifyUser(user.user_id, decision);
      // In a status tab the user moves to another tab; in "All" they stay
      // with their new status.
      setUsers((prev) =>
        tab === "all"
          ? prev.map((u) => (u.user_id === user.user_id ? { ...u, verification_status: decision } : u))
          : prev.filter((u) => u.user_id !== user.user_id),
      );
      setRowState((prev) => {
        const next = { ...prev };
        delete next[user.user_id];
        return next;
      });
      setNotice(
        `${pendingUserName(user)} was ${decision === "verified" ? "approved" : "rejected"}.`,
      );
    } catch (err) {
      setRowState((prev) => ({ ...prev, [user.user_id]: { kind: "idle" } }));
      setActionError(
        err instanceof ApiError
          ? err.status === 403
            ? "Your account does not have admin access for this action."
            : err.message
          : "Something went wrong. Please try again.",
      );
    }
  }

  return (
    <div>
      <header className="mb-6 sm:mb-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
          User Verification
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-ink-900">KYC document review</h1>
        <p className="mt-1 text-sm text-ink-500">
          Review the identity documents submitted by users and approve or reject each request.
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

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Verification status">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => {
                setTab(t.key);
                setNotice(null);
                setActionError(null);
              }}
              className={
                tab === t.key
                  ? "rounded-full bg-brand-600 px-4 py-1.5 text-sm font-medium text-white"
                  : "rounded-full bg-white px-4 py-1.5 text-sm font-medium text-ink-700 ring-1 ring-slate-200 hover:bg-slate-50"
              }
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, email, institution"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 sm:w-72"
        />
      </div>

      <Card>
        <CardHeader className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink-900">
            {tab === "pending" ? "Awaiting approval" : activeTab.label}
          </h2>
          <span className="text-xs text-ink-500">
            {loading ? "…" : `${shown.length}${shown.length !== users.length ? ` of ${users.length}` : ""} users`}
          </span>
        </CardHeader>
        {loading ? (
          <CardContent>
            <p className="text-sm text-ink-500">Loading…</p>
          </CardContent>
        ) : loadError ? (
          <CardContent>
            <p className="text-sm text-red-600">{loadError}</p>
          </CardContent>
        ) : shown.length === 0 ? (
          <CardContent>
            <p className="text-sm text-ink-500">{query.trim() ? "No users match this search." : activeTab.empty}</p>
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="rtable w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-ink-500">
                  <th className="px-6 py-3 font-medium">Name</th>
                  <th className="px-6 py-3 font-medium">Institution</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((user) => {
                  const state = rowState[user.user_id] ?? { kind: "idle" };
                  const working = state.kind === "working";
                  return (
                    <tr
                      key={user.user_id}
                      className="border-b border-slate-100 align-top last:border-0"
                    >
                      <td data-label="Name" className="px-6 py-4">
                        <p className="font-medium text-ink-900">{pendingUserName(user)}</p>
                        {user.email && <p className="text-xs text-ink-500">{user.email}</p>}
                      </td>
                      <td data-label="Institution" className="px-6 py-4 text-ink-700">{user.institution_name || "—"}</td>
                      <td data-label="Status" className="px-6 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ${STATUS_BADGE[user.verification_status ?? ""] ?? STATUS_BADGE.unverified}`}
                        >
                          {user.verification_status || "unverified"}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={working || !user.verification_doc}
                            onClick={() => setViewing(user)}
                          >
                            View Document
                          </Button>
                          {user.verification_status !== "verified" && user.verification_doc && (
                          <Button
                            variant="primary"
                            size="sm"
                            loading={working && state.decision === "verified"}
                            disabled={working}
                            onClick={() => decide(user, "verified")}
                          >
                            Approve
                          </Button>
                          )}
                          {user.verification_status !== "rejected" && user.verification_doc && (
                          <Button
                            variant="danger"
                            size="sm"
                            loading={working && state.decision === "rejected"}
                            disabled={working}
                            onClick={() => decide(user, "rejected")}
                          >
                            {user.verification_status === "verified" ? "Revoke" : "Reject"}
                          </Button>
                          )}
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

      {viewing && viewing.verification_doc && (
        <DocumentViewerModal
          doc={viewing.verification_doc}
          userName={pendingUserName(viewing)}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}
