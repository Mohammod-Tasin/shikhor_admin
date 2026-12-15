"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ApiError } from "@/lib/api/client";
import { deletePrize, listPrizes } from "@/lib/api/prizesApi";
import { LEVEL_OPTIONS } from "@/lib/constants/academic";
import type { PrizeResponse } from "@/types/prize";
import { PrizeForm } from "@/components/prizes/PrizeForm";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

type Mode = { kind: "list" } | { kind: "create" } | { kind: "edit"; row: PrizeResponse };
type RowState = { kind: "idle" } | { kind: "deleting" };
type LevelFilter = "all" | string;

const LEVEL_FILTERS: LevelFilter[] = ["all", ...LEVEL_OPTIONS.map((option) => option.value)];

// Rank ranges can legitimately repeat across levels now (two different
// "1st place" rows for two different levels), so a level badge on every
// row is essential to avoid confusion regardless of which filter tab is
// active.
const LEVEL_BADGE: Record<string, string> = {
  Junior: "bg-sky-100 text-sky-700",
  Secondary: "bg-violet-100 text-violet-700",
  "Higher Secondary": "bg-rose-100 text-rose-700",
};

function LevelBadge({ level }: { level: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${LEVEL_BADGE[level] ?? "bg-slate-100 text-slate-700"}`}
    >
      {level}
    </span>
  );
}

function sortByRankFrom(rows: PrizeResponse[]): PrizeResponse[] {
  return [...rows].sort((a, b) => a.rank_from - b.rank_from);
}

function rankLabel(row: PrizeResponse): string {
  return row.rank_from === row.rank_to ? `Rank ${row.rank_from}` : `Ranks ${row.rank_from}-${row.rank_to}`;
}

export default function PrizesPage() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-500">Loading…</p>}>
      <PrizesContent />
    </Suspense>
  );
}

function PrizesContent() {
  const searchParams = useSearchParams();
  const eventId = searchParams.get("event_id")?.trim() || null;

  const [rows, setRows] = useState<PrizeResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<LevelFilter>("all");

  useEffect(() => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const data = await listPrizes(eventId);
        if (!cancelled) setRows(sortByRankFrom(data));
      } catch {
        if (!cancelled) setLoadError("Could not load prizes for this event.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  if (!eventId) {
    return (
      <div>
        <header className="mb-6 sm:mb-8">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            Prizes Management
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-ink-900">Event prizes</h1>
        </header>
        <Card>
          <CardContent>
            <p className="text-sm text-ink-500">
              Open prizes management from an event on the{" "}
              <Link href="/dashboard/events" className="text-brand-600 underline">
                Events Management
              </Link>{" "}
              page.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const filteredRows = levelFilter === "all" ? rows : rows.filter((r) => r.level === levelFilter);

  function handleSuccess(saved: PrizeResponse) {
    setRows((prev) =>
      sortByRankFrom(
        prev.some((r) => r.id === saved.id) ? prev.map((r) => (r.id === saved.id ? saved : r)) : [...prev, saved],
      ),
    );
    setNotice(mode.kind === "edit" ? "Prize updated." : "Prize created.");
    setActionError(null);
    setMode({ kind: "list" });
  }

  async function remove(row: PrizeResponse) {
    if (!eventId) return;
    if (!window.confirm(`Delete "${row.prize_name}"?`)) return;
    setActionError(null);
    setNotice(null);
    setRowState((prev) => ({ ...prev, [row.id]: { kind: "deleting" } }));

    try {
      await deletePrize(eventId, row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setRowState((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      setNotice(`"${row.prize_name}" was deleted.`);
    } catch (err) {
      setRowState((prev) => ({ ...prev, [row.id]: { kind: "idle" } }));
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
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 sm:mb-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            Prizes Management
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-ink-900">Event prizes</h1>
          <p className="mt-1 text-sm text-ink-500">
            Configure the prize tiers awarded for final-round placements.
          </p>
        </div>
        {mode.kind === "list" && (
          <Button variant="outline" size="sm" onClick={() => setMode({ kind: "create" })}>
            New prize
          </Button>
        )}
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

      {mode.kind === "list" ? (
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-900">All prizes</h2>
              <span className="text-xs text-ink-500">
                {loading ? "…" : `${filteredRows.length} ${levelFilter === "all" ? "total" : "shown"}`}
              </span>
            </div>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Level">
              {LEVEL_FILTERS.map((lvl) => (
                <Button
                  key={lvl}
                  role="tab"
                  aria-selected={levelFilter === lvl}
                  variant={levelFilter === lvl ? "primary" : "outline"}
                  size="sm"
                  onClick={() => setLevelFilter(lvl)}
                >
                  {lvl === "all" ? "All" : lvl}
                </Button>
              ))}
            </div>
          </CardHeader>
          {loading ? (
            <CardContent>
              <p className="text-sm text-ink-500">Loading…</p>
            </CardContent>
          ) : loadError ? (
            <CardContent>
              <p className="text-sm text-red-600">{loadError}</p>
            </CardContent>
          ) : filteredRows.length === 0 ? (
            <CardContent>
              <p className="text-sm text-ink-500">
                {rows.length === 0 ? "No prizes configured yet for this event." : "No prizes for this level yet."}
              </p>
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="rtable w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-ink-500">
                    <th className="px-6 py-3 font-medium">Level</th>
                    <th className="px-6 py-3 font-medium">Rank</th>
                    <th className="px-6 py-3 font-medium">Prize</th>
                    <th className="px-6 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const state = rowState[row.id] ?? { kind: "idle" };
                    const deleting = state.kind === "deleting";
                    return (
                      <tr key={row.id} className="border-b border-slate-100 align-top last:border-0">
                        <td data-label="Level" className="px-6 py-4">
                          <LevelBadge level={row.level} />
                        </td>
                        <td data-label="Rank" className="px-6 py-4 whitespace-nowrap font-medium text-ink-900">
                          {rankLabel(row)}
                        </td>
                        <td data-label="Prize" className="px-6 py-4">
                          <p className="font-medium text-ink-900">{row.prize_name}</p>
                          {row.prize_description && (
                            <p className="mt-0.5 line-clamp-2 text-xs text-ink-500">{row.prize_description}</p>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={deleting}
                              onClick={() => setMode({ kind: "edit", row })}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              loading={deleting}
                              disabled={deleting}
                              onClick={() => remove(row)}
                            >
                              Delete
                            </Button>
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
      ) : (
        <Card>
          <CardHeader className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-900">
              {mode.kind === "edit" ? "Edit prize" : "Create prize"}
            </h2>
            <Button variant="ghost" size="sm" onClick={() => setMode({ kind: "list" })}>
              Cancel
            </Button>
          </CardHeader>
          <CardContent>
            <PrizeForm
              eventId={eventId}
              prize={mode.kind === "edit" ? mode.row : null}
              onSuccess={handleSuccess}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
