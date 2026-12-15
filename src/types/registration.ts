/**
 * Mirrors the Go backend's `dto.AdminRegistrationResponse`, one row of the
 * exam-registration payment review queue returned by
 * `GET /api/admin/registrations?status={status}`.
 *
 * A student has sent an event's registration fee to its bKash/Nagad number
 * and submitted the wallet transaction ID; an admin checks it against
 * their payment statement and approves or rejects.
 */
export interface PendingRegistration {
  id: string;
  student_name?: string | null;
  student_email: string;
  event_id: string;
  event_title: string;
  /** "offline" = cash paid to the organiser (scholarship events); no
   * sender number / TrxID — confirm it by roll number. */
  payment_method: "bkash" | "nagad" | "rocket" | "offline";
  /** The number the student paid from ("" for offline). */
  sender_number: string;
  transaction_id: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at?: string | null;
  /**
   * Public URL of the admit-card PDF once an admin has uploaded one. Only
   * ever set on approved registrations; `null`/absent means none uploaded.
   */
  admit_card_url?: string | null;
  /** The account's KYC state and document (e.g. birth certificate). */
  verification_status?: string;
  verification_doc?: string | null;
  /** Scholarship (e.g. EGA) registrations only. */
  roll_number?: string;
  applicant_name?: string;
  gender?: Gender;
  school_name?: string;
  guardian_name?: string;
  guardian_mobile?: string;
  signature_url?: string;
  /** Birth registration certificate (PDF or image), scholarship rows only. */
  birth_certificate_url?: string;
  /** Examinee's photo (printed on the admit card), scholarship rows only. */
  photo_url?: string;
  offline_note?: string;
}

export type Gender = "male" | "female";

/** States exposed in the admin payment-review queue. */
export type RegistrationStatus = "pending" | "approved" | "rejected";

/** The two terminal states an admin can move a pending registration to. */
export type RegistrationDecision = "approved" | "rejected";

/** Best-effort display name for a pending registration's student. */
export function registrationStudentName(reg: PendingRegistration): string {
  return reg.applicant_name?.trim() || reg.student_name?.trim() || reg.student_email?.trim() || "Unknown student";
}
