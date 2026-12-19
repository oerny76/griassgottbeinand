// Liefert einen Stammtisch-Termin als Kalenderdatei (.ics). Öffentlich (ohne Anmeldung), enthält nur die per URL übergebenen Angaben.
// iOS öffnet Blob- und data-Links nicht als Termin, eine echte https-Adresse mit text/calendar aber schon (Terminvorschau mit "Hinzufügen").
// GET ?d=YYYY-MM-DD[&loc=Name][&adr=Adresse][&chair=Name]. Beginn 19 Uhr, Ende 23 Uhr, deutsche Zeit.
const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const clean = (v: string | null) => (v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 150);

Deno.serve((req) => {
  const q = new URL(req.url).searchParams;
  const d = q.get("d") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) return new Response("Ungültiges Datum", { status: 400 });
  const ymd = d.replace(/-/g, ""), loc = clean(q.get("loc")), adr = clean(q.get("adr")), chair = clean(q.get("chair"));
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Griassgottbeinand//Stammtisch//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE", "TZID:Europe/Berlin",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT", `UID:stammtisch-${ymd}@griassgottbeinand`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;TZID=Europe/Berlin:${ymd}T190000`, `DTEND;TZID=Europe/Berlin:${ymd}T230000`,
    `SUMMARY:${esc("Stammtisch" + (loc ? " – " + loc : ""))}`,
    loc ? `LOCATION:${esc([loc, adr].filter(Boolean).join(", "))}` : "",
    chair ? `DESCRIPTION:${esc("Vorsitz: " + chair)}` : "",
    "END:VEVENT", "END:VCALENDAR"].filter(Boolean);
  return new Response(lines.join("\r\n"), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `inline; filename="stammtisch-${d}.ics"`, "Cache-Control": "no-store" },
  });
});
