import { parisDateTime, planningLocalParts } from "./partner-availability";
import type { TechnicianAbsence } from "./partner-availability";
import type { FieldSource } from "./partner-field";
import type { PartnerWorkStatus } from "./partner-workspace";

export const partnerDayPath = "/partenaire/ma-journee";

export type PartnerDayAppointment = {
  id: string;
  source: FieldSource;
  title: string;
  customer: string;
  phone: string | null;
  address: string;
  starts_at: string;
  ends_at: string;
  technician: string | null;
  status: PartnerWorkStatus;
  version: string;
  canUnplan: boolean;
};
export type PartnerDay = {
  day: string;
  scope: "team" | "personal" | "unlinked";
  appointments: PartnerDayAppointment[];
  more?: boolean;
  days?: string[];
  absences?: TechnicianAbsence[];
};
export type PartnerTeamLinks = {
  invitations?: {id:string;name:string;email:string;technician_id:string;expires_at:string;sent_at:string|null}[];
  technicians: { id: string; name: string }[];
  accounts: { user_id: string; name: string; active: boolean; technician_id: string | null }[];
};

export function partnerDayRange(now: Date) {
  const { day } = planningLocalParts(now.toISOString());
  const tomorrow = new Date(day + "T00:00:00Z");
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return { day, from: parisDateTime(day + "T00:00"), to: parisDateTime(tomorrow.toISOString().slice(0, 10) + "T00:00") };
}

/** Calendar arithmetic uses date-only UTC values; boundaries are Paris instants. */
export function shiftPartnerDay(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function partnerCalendarRange(selected: string, view: "today" | "week") {
  const date = new Date(selected + "T00:00:00Z");
  const day = view === "week" ? shiftPartnerDay(selected, -(date.getUTCDay() + 6) % 7) : selected;
  const days = Array.from({ length: view === "week" ? 7 : 1 }, (_, index) => shiftPartnerDay(day, index));
  return { day, days, from: parisDateTime(day + "T00:00"), to: parisDateTime(shiftPartnerDay(day, days.length) + "T00:00") };
}
