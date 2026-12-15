"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getAllEvents } from "@/lib/api/eventsApi";
import type { EventResponse } from "@/types/event";
import { EventForm } from "@/components/events/EventForm";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

type Mode =
  | { kind: "loading" }
  | { kind: "list" }
  | { kind: "edit"; event: EventResponse }
  | { kind: "create" };

function formatDate(event: EventResponse): string {
  if (event.date_tbd) {
    return event.event_date_text?.trim() || "Date not fixed yet";
  }
  const d = new Date(event.event_date);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * Lists every event (active or not) so inactive ones — such as the seeded
 * EGA scholarship exams — can be configured and switched on. Several events
 * may be active at once; the homepage hero shows the newest standard one.
 */
export default function EventsManagementPage() {
  const router = useRouter();
  const [events, setEvents] = useState<EventResponse[]>([]);
  const [mode, setMode] = useState<Mode>({ kind: "loading" });
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await getAllEvents();
      setEvents(list);
      setLoadError(null);
    } catch {
      setLoadError("Could not load events.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await load();
      if (!cancelled) setMode({ kind: "list" });
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  async function handleSuccess() {
    await load();
    setMode({ kind: "list" });
  }

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 sm:mb-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            Events Management
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-ink-900">Platform events</h1>
          <p className="mt-1 text-sm text-ink-500">
            Every event, active or not. Turn an event on with Edit → Active.
          </p>
        </div>
        {mode.kind === "list" && (
          <Button variant="outline" size="sm" onClick={() => setMode({ kind: "create" })}>
            New event
          </Button>
        )}
      </header>

      {loadError && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{loadError}</p>
      )}

      {mode.kind === "loading" && <p className="text-sm text-ink-500">Loading…</p>}

      {mode.kind === "list" && (
        <div className="flex flex-col gap-4">
          {events.length === 0 && !loadError && (
            <Card>
              <CardContent>
                <div className="flex flex-col items-start gap-3">
                  <p className="text-sm text-ink-500">No events yet.</p>
                  <Button size="sm" onClick={() => setMode({ kind: "create" })}>
                    Create event
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {events.map((event) => (
            <Card key={event.id}>
              <CardHeader className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink-900">{event.title}</h2>
                  <span
                    className={
                      event.is_active
                        ? "rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
                        : "rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-ink-500"
                    }
                  >
                    {event.is_active ? "Active" : "Inactive"}
                  </span>
                  {event.registration_kind === "scholarship" && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                      Scholarship
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      router.push(`/dashboard/registrations?event_id=${encodeURIComponent(event.id)}`)
                    }
                  >
                    View Participants
                  </Button>
                  {event.registration_kind !== "scholarship" && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          router.push(`/dashboard/rounds?event_id=${encodeURIComponent(event.id)}`)
                        }
                      >
                        Manage Rounds
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          router.push(`/dashboard/prizes?event_id=${encodeURIComponent(event.id)}`)
                        }
                      >
                        Manage Prizes
                      </Button>
                    </>
                  )}
                  <Button size="sm" onClick={() => setMode({ kind: "edit", event })}>
                    Edit
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label="Exam date" value={formatDate(event)} />
                  <Field label="Exam time" value={event.exam_time_text || "—"} />
                  <Field label="Venue" value={event.venue || "—"} />
                  <Field label="bKash number" value={event.bkash_number || "—"} />
                  <Field label="Nagad number" value={event.nagad_number || "—"} />
                  <Field label="Rocket number" value={event.rocket_number || "—"} />
                  <Field
                    label="Registration fee"
                    value={event.registration_fee ? `৳ ${event.registration_fee}` : "—"}
                  />
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {(mode.kind === "edit" || mode.kind === "create") && (
        <Card>
          <CardHeader className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-900">
              {mode.kind === "edit" ? `Edit: ${mode.event.title}` : "Create event"}
            </h2>
            <Button variant="ghost" size="sm" onClick={() => setMode({ kind: "list" })}>
              Cancel
            </Button>
          </CardHeader>
          <CardContent>
            <EventForm
              key={mode.kind === "edit" ? mode.event.id : "new"}
              event={mode.kind === "edit" ? mode.event : null}
              onSuccess={handleSuccess}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-ink-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-ink-900">{value}</dd>
    </div>
  );
}
