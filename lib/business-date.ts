export const BUSINESS_TIME_ZONE = "America/Sao_Paulo";

export function businessDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((entry) => entry.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

// Resolve the zone's offset instead of inheriting the server's timezone.
export function businessDayStart(date: string): string {
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE, timeZoneName: "longOffset",
  }).formatToParts(new Date(`${date}T12:00:00Z`)).find((part) => part.type === "timeZoneName")!.value;
  return new Date(`${date}T00:00:00${offset === "GMT" ? "Z" : offset.slice(3)}`).toISOString();
}
