// Persönlicher Kalender-Link (iCal) zum Abonnieren in Apple-, Google- oder Android-Kalender.
// Enthält: Stalltermine, eigene Dienste, eigene Aufgaben, Abwesenheiten im Team.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

function offsetMin(d: Date) {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset" })
    .formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const m = s.match(/GMT([+-]\d+)(?::(\d+))?/);
  return m ? +m[1] * 60 + (m[2] ? Math.sign(+m[1]) * +m[2] : 0) : 0;
}
function berlinToUtc(date: string, time: string) {
  const guess = new Date(`${date}T${time}Z`);
  return new Date(guess.getTime() - offsetMin(guess) * 60000);
}
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dayStamp = (iso: string) => iso.replace(/-/g, "");
const nextDay = (iso: string) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const esc = (s: string) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function fold(line: string) {
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 73) { out.push(cur); cur = " " + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n");
}

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response("not found", { status: 404 });
  const { data: me } = await db.from("profiles").select("id, display_name, active, role").eq("calendar_token", token).maybeSingle();
  if (!me || !me.active || me.role === "guest") return new Response("not found", { status: 404 });

  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const [events, duties, tasks, absences, people, horses, parts] = await Promise.all([
    db.from("events").select("*").gte("starts_at", since),
    db.from("duty_assignments").select("date, slot_id, duty_slots(label, start_time)").eq("user_id", me.id).gte("date", since),
    db.from("tasks").select("id, title, description, due_date, task_assignees!inner(user_id)").eq("task_assignees.user_id", me.id).eq("status", "offen").not("due_date", "is", null),
    db.from("absences").select("*").gte("end_date", since),
    db.from("profiles").select("id, display_name"),
    db.from("horses").select("id, name, owner_id"),
    db.from("event_participants").select("event_id, user_id, horse_id"),
  ]);
  const myHorseIds = (horses.data ?? []).filter((h) => h.owner_id === me.id).map((h) => h.id);
  const { data: health } = myHorseIds.length
    ? await db.from("horse_health").select("id, horse_id, kind, title, date, next_due").in("horse_id", myHorseIds).not("next_due", "is", null).order("date", { ascending: false })
    : { data: [] };
  const pname = (id: string) => people.data?.find((p) => p.id === id)?.display_name ?? "Jemand";
  const hname = (id: string | null) => (id ? horses.data?.find((h) => h.id === id)?.name : null);
  const now = stamp(new Date());
  const L: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ponyhof Manager//DE", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH", "X-WR-CALNAME:Ponyhof", "X-WR-TIMEZONE:Europe/Berlin", "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H"];
  const ev = (uid: string, summary: string, when: string[], desc?: string, loc?: string) => {
    L.push("BEGIN:VEVENT", `UID:${uid}@ponyhof`, `DTSTAMP:${now}`, ...when, `SUMMARY:${esc(summary)}`);
    if (desc) L.push(`DESCRIPTION:${esc(desc)}`);
    if (loc) L.push(`LOCATION:${esc(loc)}`);
    L.push("END:VEVENT");
  };

  for (const e of events.data ?? []) {
    const h = hname(e.horse_id);
    const title = h ? `${e.title} (${h})` : e.title;
    const ps = (parts.data ?? []).filter((p) => p.event_id === e.id)
      .map((p) => pname(p.user_id) + (p.horse_id ? ` mit ${hname(p.horse_id)}` : ""));
    const desc = [e.notes, ps.length ? `Dabei: ${ps.join(", ")}` : ""].filter(Boolean).join("\n\n") || undefined;
    if (e.all_day) {
      const d = new Date(e.starts_at).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
      ev(`event-${e.id}`, title, [`DTSTART;VALUE=DATE:${dayStamp(d)}`, `DTEND;VALUE=DATE:${dayStamp(nextDay(d))}`], desc, e.location);
    } else {
      const s = new Date(e.starts_at), en = e.ends_at ? new Date(e.ends_at) : new Date(s.getTime() + 3600e3);
      ev(`event-${e.id}`, title, [`DTSTART:${stamp(s)}`, `DTEND:${stamp(en)}`], desc, e.location);
    }
  }
  for (const d of duties.data ?? []) {
    const slot = d.duty_slots as unknown as { label: string; start_time: string };
    const s = berlinToUtc(d.date, slot.start_time);
    ev(`duty-${d.slot_id}-${d.date}`, `Stalldienst: ${slot.label}`, [`DTSTART:${stamp(s)}`, `DTEND:${stamp(new Date(s.getTime() + 3600e3))}`]);
  }
  for (const t of tasks.data ?? []) {
    ev(`task-${t.id}`, `Aufgabe: ${t.title}`, [`DTSTART;VALUE=DATE:${dayStamp(t.due_date)}`, `DTEND;VALUE=DATE:${dayStamp(nextDay(t.due_date))}`], t.description ?? undefined);
  }
  for (const a of absences.data ?? []) {
    const who = a.user_id === me.id ? "Ich bin" : `${pname(a.user_id)} ist`;
    ev(`absence-${a.id}`, `${who} nicht im Stall`, [`DTSTART;VALUE=DATE:${dayStamp(a.start_date)}`, `DTEND;VALUE=DATE:${dayStamp(nextDay(a.end_date))}`], a.note ?? undefined);
  }
  const seen = new Set<string>();
  for (const x of health ?? []) {
    const k = `${x.horse_id}|${x.kind}|${x.title.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    ev(`health-${x.id}`, `${hname(x.horse_id)}: ${x.title} fällig`, [`DTSTART;VALUE=DATE:${dayStamp(x.next_due)}`, `DTEND;VALUE=DATE:${dayStamp(nextDay(x.next_due))}`]);
  }
  L.push("END:VCALENDAR");
  return new Response(L.map(fold).join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-cache" },
  });
});
