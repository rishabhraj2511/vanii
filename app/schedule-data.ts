// Browser-local organizer key for guests. Signed-in ownership comes from the server.
let sessionKey = "";
export function guestCalendarKey() {
  try {
    const key = "vanii.organizer";
    let value = localStorage.getItem(key);
    if (!value) {
      value = crypto.randomUUID() + crypto.randomUUID();
      localStorage.setItem(key, value);
    }
    return value;
  } catch {
    return (sessionKey ||= crypto.randomUUID() + crypto.randomUUID());
  }
}
export type Booking = {
  code: string;
  title: string;
  starts: number;
  duration: number;
  zone: string;
  active: number;
};
export function invitation(code: string) {
  const url = new URL("/", location.origin);
  url.searchParams.set("join", code);
  return url.href;
}
export function localInput(date: Date) {
  return new Date(+date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function calendarFile(event: Booking) {
  const stamp = (ms: number) =>
    new Date(ms)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const escape = (v: string) =>
    v.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[,;]/g, "\\$&");
  const url = invitation(event.code),
    lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Vanii//Meeting Studio//EN",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      "UID:" + event.code + "@" + location.hostname,
      "DTSTAMP:" + stamp(Date.now()),
      "DTSTART:" + stamp(event.starts),
      "DTEND:" + stamp(event.starts + event.duration * 60000),
      "SUMMARY:" + escape(event.title),
      "URL:" + url,
      "DESCRIPTION:" + escape("Join Vanii at " + url),
      "END:VEVENT",
      "END:VCALENDAR",
    ];
  const blob = new Blob([lines.join("\r\n") + "\r\n"], {
    type: "text/calendar;charset=utf-8",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "vanii-" + event.code + ".ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
