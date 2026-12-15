"use client";

import { useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api/client";
import { createEvent, updateEvent } from "@/lib/api/eventsApi";
import { datetimeLocalToISO, isoToDatetimeLocal } from "@/lib/utils/datetime";
import type { EventResponse } from "@/types/event";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Toggle } from "@/components/ui/Toggle";

interface EventFormProps {
  /** When provided, the form edits this event via PUT; otherwise it creates one via POST. */
  event?: EventResponse | null;
  onSuccess: (event: EventResponse) => void;
}

interface FieldErrors {
  title?: string;
  event_date?: string;
  registration_fee?: string;
}

export function EventForm({ event, onSuccess }: EventFormProps) {
  const isEditing = Boolean(event);

  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [eventDate, setEventDate] = useState(
    event?.event_date ? isoToDatetimeLocal(event.event_date) : "",
  );
  const [isActive, setIsActive] = useState(event?.is_active ?? false);
  const [bkashNumber, setBkashNumber] = useState(event?.bkash_number ?? "");
  const [nagadNumber, setNagadNumber] = useState(event?.nagad_number ?? "");
  const [rocketNumber, setRocketNumber] = useState(event?.rocket_number ?? "");
  const [registrationFee, setRegistrationFee] = useState(
    event?.registration_fee ? String(event.registration_fee) : "",
  );

  const [dateTBD, setDateTBD] = useState(event?.date_tbd ?? false);
  const [eventDateText, setEventDateText] = useState(event?.event_date_text ?? "");
  const [examTimeText, setExamTimeText] = useState(event?.exam_time_text ?? "");
  const [venue, setVenue] = useState(event?.venue ?? "");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    if (!title.trim()) errors.title = "Title is required.";
    if (!eventDate) errors.event_date = "Event date is required.";
    if (registrationFee.trim() !== "") {
      const fee = Number(registrationFee);
      if (!Number.isInteger(fee) || fee < 0) {
        errors.registration_fee = "Enter a whole number of Taka (0 or more).";
      }
    }
    return errors;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSavedMessage(null);

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    let eventDateISO: string;
    try {
      eventDateISO = datetimeLocalToISO(eventDate);
    } catch {
      setFieldErrors((prev) => ({ ...prev, event_date: "Enter a valid date and time." }));
      return;
    }

    setSubmitting(true);
    try {
      // Images are managed manually on the client frontend, so the admin
      // form always sends an empty image_url to satisfy the backend DTO.
      const payload = {
        title: title.trim(),
        description,
        image_url: "",
        event_date: eventDateISO,
        is_active: isActive,
        bkash_number: bkashNumber.trim(),
        nagad_number: nagadNumber.trim(),
        rocket_number: rocketNumber.trim(),
        registration_fee: registrationFee.trim() === "" ? 0 : Number(registrationFee),
        date_tbd: dateTBD,
        event_date_text: eventDateText.trim(),
        exam_time_text: examTimeText.trim(),
        venue: venue.trim(),
      };

      const result =
        isEditing && event
          ? await updateEvent(event.id, payload)
          : await createEvent(payload);

      setSavedMessage(isEditing ? "Event updated." : "Event created.");
      onSuccess(result);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(
          err.status === 403
            ? "Your account does not have admin access for this action."
            : err.message,
        );
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <Input
        id="title"
        label="Title"
        required
        value={title}
        error={fieldErrors.title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="National Math Olympiad 2026"
      />

      <Textarea
        id="description"
        label="Description"
        rows={5}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Describe the event shown on the public site…"
      />

      <Input
        id="event_date"
        label="Event date & time"
        type="datetime-local"
        required
        value={eventDate}
        error={fieldErrors.event_date}
        onChange={(e) => setEventDate(e.target.value)}
        hint="Stored in UTC; shown here in your local timezone."
      />

      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <Toggle
          checked={isActive}
          onChange={setIsActive}
          label="Active"
          description="Several events can be active at once. The homepage hero shows the newest regular event; EGA has its own banner."
        />
      </div>

      <fieldset className="flex flex-col gap-4 rounded-lg border border-slate-200 px-4 py-4">
        <legend className="px-1 text-sm font-medium text-ink-900">Exam schedule (shown to students and on admit cards)</legend>
        <Toggle
          checked={dateTBD}
          onChange={setDateTBD}
          label="Exam date not fixed yet"
          description="Hides the countdown and shows the text below (or “to be announced”) instead of the date above."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            id="event_date_text"
            label="Date text (optional)"
            value={eventDateText}
            onChange={(e) => setEventDateText(e.target.value)}
            placeholder="e.g. 3rd day of Eid"
            maxLength={200}
          />
          <Input
            id="exam_time_text"
            label="Exam time (optional)"
            value={examTimeText}
            onChange={(e) => setExamTimeText(e.target.value)}
            placeholder="e.g. 9:30 AM"
            maxLength={200}
          />
        </div>
        <Input
          id="venue"
          label="Exam centre / venue (optional)"
          value={venue}
          onChange={(e) => setVenue(e.target.value)}
          maxLength={200}
          hint="After changing the date, time or venue of a scholarship exam, use “Regenerate all cards” on its participant list."
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4 rounded-lg border border-slate-200 px-4 py-4">
        <legend className="px-1 text-sm font-medium text-ink-900">Registration payment</legend>
        <p className="text-xs text-ink-500">
          Shown to students on the payment page. Students send the fee to one of these
          numbers, then submit their transaction ID for manual review. Several numbers per
          wallet are allowed: separate them with commas, in the order students should use
          them (the next one is for when the first hits its Send Money limit). Leave Rocket
          empty to not offer it.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            id="bkash_number"
            label="bKash number"
            value={bkashNumber}
            onChange={(e) => setBkashNumber(e.target.value)}
            placeholder="01XXXXXXXXX, 01XXXXXXXXX"
          />
          <Input
            id="nagad_number"
            label="Nagad number"
            value={nagadNumber}
            onChange={(e) => setNagadNumber(e.target.value)}
            placeholder="01XXXXXXXXX, 01XXXXXXXXX"
          />
          <Input
            id="rocket_number"
            label="Rocket number"
            value={rocketNumber}
            onChange={(e) => setRocketNumber(e.target.value)}
            placeholder="01XXXXXXXXX (optional)"
          />
        </div>
        <Input
          id="registration_fee"
          label="Registration fee (৳)"
          type="number"
          min={0}
          step={1}
          value={registrationFee}
          error={fieldErrors.registration_fee}
          onChange={(e) => setRegistrationFee(e.target.value)}
          placeholder="0"
          hint="Whole Taka. Leave as 0 until the fee is finalised."
        />
      </fieldset>

      {formError && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {formError}
        </p>
      )}
      {savedMessage && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700" role="status">
          {savedMessage}
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button type="submit" loading={submitting}>
          {isEditing ? "Save changes" : "Create event"}
        </Button>
      </div>
    </form>
  );
}
