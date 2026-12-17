// Push-Nachrichten und tägliche Erinnerungen.
// Wird von Datenbank-Triggern (Ereignisse) und stündlich per pg_cron (Erinnerungen) aufgerufen.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
webpush.setVapidDetails(
  "https://davinci1404.github.io/Ponyhof-Manager/",
  Deno.env.get("VAPID_PUBLIC")!,
  Deno.env.get("VAPID_PRIVATE")!,
);

type Payload = { title: string; body: string; url?: string; tag?: string };

// Mitglieder ohne Gäste (Gäste bekommen nur Nachrichten zu ihrem Pferd)
async function activeMembers() {
  const { data } = await db.from("profiles").select("id, display_name, role").eq("active", true).neq("role", "guest");
  return data ?? [];
}
async function guestsOf(horseId: string | null) {
  if (!horseId) return [] as string[];
  const { data } = await db.from("profiles").select("id").eq("active", true).eq("role", "guest").eq("guest_horse_id", horseId);
  return (data ?? []).map((g) => g.id);
}
async function nameOf(id: string | null) {
  if (!id) return "Jemand";
  const { data } = await db.from("profiles").select("display_name").eq("id", id).maybeSingle();
  return data?.display_name ?? "Jemand";
}
async function send(userIds: string[], p: Payload) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return 0;
  const { data: subs } = await db.from("push_subscriptions").select("*").in("user_id", ids);
  let n = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(p),
        { TTL: 60 * 60 * 12, urgency: "high" },
      );
      n++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
      else console.error("push failed", code, (e as Error).message);
    }
  }));
  return n;
}

// ---------- Datum in deutscher Zeit ----------
const TZ = "Europe/Berlin";
function berlinParts(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const wd = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[p.weekday as string]!;
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour % 24, weekday: wd };
}
function addDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function deDate(iso: string) {
  const today = berlinParts().date;
  if (iso === today) return "heute";
  if (iso === addDays(today, 1)) return "morgen";
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "numeric", timeZone: "UTC" });
}
const short = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

// ---------- Ereignisse aus der Datenbank ----------
async function onEvent(type: string, r: Record<string, any>, actor: string | null) {
  const members = await activeMembers();
  const others = (except: string | null) => members.filter((m) => m.id !== except).map((m) => m.id);

  if (type === "help") {
    const who = await nameOf(r.created_by);
    let horse = "";
    if (r.horse_id) {
      const { data } = await db.from("horses").select("name").eq("id", r.horse_id).maybeSingle();
      horse = data?.name ? ` (${data.name})` : "";
    }
    return send([...others(r.created_by), ...(await guestsOf(r.horse_id)).filter((id) => id !== r.created_by)], {
      title: `Hilfe gesucht${horse}`,
      body: `${who} fragt für ${deDate(r.date)}: ${short(r.what)}`,
      url: "#start", tag: `help-${r.id}`,
    });
  }
  if (type === "help_taken") {
    const taker = await nameOf(r.taken_by);
    await send([r.created_by], { title: `${taker} hilft dir`, body: `${taker} übernimmt: ${short(r.what)}`, url: "#start", tag: `help-${r.id}` });
    return send([...others(r.taken_by), ...(await guestsOf(r.horse_id))].filter((id) => id !== r.created_by && id !== r.taken_by), {
      title: "Hat sich erledigt", body: `${taker} übernimmt: ${short(r.what)}`, url: "#start", tag: `help-${r.id}`,
    });
  }
  if (type === "message") {
    const { data: conv } = await db.from("conversations").select("kind, title").eq("id", r.conversation_id).maybeSingle();
    if (!conv) return 0;
    const who = await nameOf(r.sender_id);
    let to: string[];
    if (conv.kind === "group") to = others(r.sender_id);
    else {
      const { data: mem } = await db.from("conversation_members").select("user_id").eq("conversation_id", r.conversation_id);
      to = (mem ?? []).map((m) => m.user_id).filter((id) => id !== r.sender_id);
    }
    return send(to, {
      title: conv.kind === "group" ? `${conv.title ?? "Stallchat"} · ${who}` : who,
      body: short(r.content), url: `#chat/${r.conversation_id}`, tag: `chat-${r.conversation_id}`,
    });
  }
  if (type === "task_assigned") {
    if (r.user_id === actor) return 0;
    const { data: t } = await db.from("tasks").select("title, due_date").eq("id", r.task_id).maybeSingle();
    if (!t) return 0;
    return send([r.user_id], {
      title: "Neue Aufgabe für dich",
      body: `${t.title}${t.due_date ? ` · fällig ${deDate(t.due_date)}` : ""}`, url: "#aufgaben", tag: `task-${r.task_id}`,
    });
  }
  if (type === "duty_assigned") {
    if (r.user_id === actor) return 0;
    const { data: s } = await db.from("duty_slots").select("label").eq("id", r.slot_id).maybeSingle();
    return send([r.user_id], {
      title: "Du bist eingeteilt", body: `${s?.label ?? "Dienst"} am ${deDate(r.date)}`, url: "#dienste", tag: `duty-${r.slot_id}-${r.date}`,
    });
  }
  if (type === "event") {
    const who = await nameOf(r.created_by);
    const when = new Date(r.starts_at);
    const day = berlinParts(when).date;
    const time = r.all_day ? "" : ", " + when.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ }) + " Uhr";
    return send(others(r.created_by), { title: `Neuer Termin: ${r.title}`, body: `${deDate(day)}${time} · eingetragen von ${who}`, url: "#kalender", tag: `event-${r.id}` });
  }
  if (type === "absence") {
    const { data: hs } = await db.from("horses").select("id, name").eq("owner_id", r.user_id);
    if (!hs?.length) return 0;
    const { data: cs } = await db.from("horse_contacts").select("horse_id, user_id").in("horse_id", hs.map((h) => h.id)).not("user_id", "is", null);
    const who = await nameOf(r.user_id);
    const span = r.start_date === r.end_date ? deDate(r.start_date) : `${deDate(r.start_date)} bis ${deDate(r.end_date)}`;
    let n = 0;
    for (const uid of new Set((cs ?? []).map((c) => c.user_id).filter((u) => u !== r.user_id))) {
      const names = hs.filter((h) => (cs ?? []).some((c) => c.user_id === uid && c.horse_id === h.id)).map((h) => h.name).join(" und ");
      n += await send([uid], {
        title: `${who} ist nicht im Stall`,
        body: `${span}${r.note ? ` (${short(r.note, 60)})` : ""}. Du bist als Vertretung für ${names} eingetragen.`,
        url: "#kalender", tag: `absence-${r.id}`,
      });
    }
    return n;
  }
  if (type === "care_change") {
    const { data: h } = await db.from("horses").select("name, owner_id").eq("id", r.horse_id).maybeSingle();
    if (!h) return 0;
    let taker = "Jemand";
    if (r.user_id) taker = await nameOf(r.user_id);
    else if (r.contact_id) {
      const { data: c } = await db.from("horse_contacts").select("name").eq("id", r.contact_id).maybeSingle();
      taker = c?.name ?? taker;
    }
    const when = `${deDate(r.date)} ${r.daytime}`;
    let n = 0;
    if (r.user_id && r.user_id !== actor) n += await send([r.user_id], { title: "Tausch eingetragen", body: `Du kümmerst dich ${when} um ${h.name}.${r.notes ? " " + short(r.notes, 80) : ""}`, url: "#start", tag: `care-${r.horse_id}-${r.date}-${r.daytime}` });
    if (h.owner_id && h.owner_id !== actor && h.owner_id !== r.user_id) n += await send([h.owner_id], { title: `${h.name}: Tausch`, body: `${taker} kümmert sich ${when} um ${h.name}.`, url: "#start", tag: `care-${r.horse_id}-${r.date}-${r.daytime}` });
    return n;
  }
  if (type === "defect") {
    const who = await nameOf(r.reported_by);
    const urgent = r.urgency === "sofort";
    const to = urgent ? others(r.reported_by) : members.filter((m) => m.role === "admin" && m.id !== r.reported_by).map((m) => m.id);
    return send(to, {
      title: urgent ? `Achtung: ${r.title}` : `Defekt gemeldet: ${r.title}`,
      body: `${r.location}${r.description ? " · " + short(r.description, 90) : ""} (gemeldet von ${who})`,
      url: "#defekte", tag: `defect-${r.id}`,
    });
  }
  if (type === "defect_fixed") {
    if (!r.reported_by || r.reported_by === actor) return 0;
    const who = await nameOf(r.handled_by ?? actor);
    return send([r.reported_by], { title: "Repariert", body: `${r.title} ist erledigt (${who}). Danke!`, url: "#defekte", tag: `defect-${r.id}` });
  }
  if (type === "greeting") {
    const who = await nameOf(r.from_user);
    if (r.to_user) return send([r.to_user].filter((id) => id !== r.from_user), { title: `${who} gratuliert dir! 🎉`, body: short(r.message), url: "#start", tag: `greet-${r.id}` });
    const { data: h } = await db.from("horses").select("name, owner_id").eq("id", r.to_horse).maybeSingle();
    if (!h) return 0;
    return send([h.owner_id, ...(await guestsOf(r.to_horse))].filter((id) => id && id !== r.from_user), { title: `${who} gratuliert ${h.name}! 🎉`, body: short(r.message), url: "#start", tag: `greet-${r.id}` });
  }
  if (type === "thanks") {
    const who = await nameOf(r.from_user);
    return send([r.to_user], { title: `${who} sagt Danke ❤️`, body: r.label ? `Für: ${short(r.label, 80)}` : "Für deinen Einsatz im Stall.", url: "#start", tag: `thanks-${r.kind}-${r.ref}` });
  }
  if (type === "reaction") {
    const { data: m } = await db.from("messages").select("sender_id, content").eq("id", r.message_id).maybeSingle();
    if (!m || m.sender_id === r.user_id) return 0;
    const who = await nameOf(r.user_id);
    return send([m.sender_id], { title: `${who} hat reagiert ${r.emoji}`, body: short(m.content, 90), url: "#chat", tag: `react-${r.message_id}` });
  }
  if (type === "task_taken") {
    if (!r.from_user || r.from_user === actor) return 0;
    const who = await nameOf(actor);
    return send([r.from_user], {
      title: `${who} hat eine Aufgabe übernommen`,
      body: `„${r.title}“ macht jetzt ${who}. Du bist dafür ausgetragen.`, url: "#aufgaben", tag: `task-${r.task_id}`,
    });
  }
  if (type === "event_join") {
    const { data: e } = await db.from("events").select("title, created_by").eq("id", r.event_id).maybeSingle();
    if (!e || e.created_by === r.user_id) return 0;
    const who = await nameOf(r.user_id);
    let horse = "";
    if (r.horse_id) {
      const { data } = await db.from("horses").select("name").eq("id", r.horse_id).maybeSingle();
      horse = data?.name ? ` mit ${data.name}` : "";
    }
    return send([e.created_by], { title: e.title, body: `${who} ist dabei${horse}.`, url: "#kalender", tag: `event-${r.event_id}` });
  }
  return 0;
}

// ---------- Tägliche Erinnerungen um 18 Uhr ----------
async function reminders(force: boolean) {
  const now = berlinParts();
  const out: Record<string, number> = {};
  const members = await activeMembers();

  // Morgens um 8: Geburtstage
  if (force || now.hour === 8) {
    const { data: horses } = await db.from("horses").select("id, name, birthday").not("birthday", "is", null);
    out.birthday = 0;
    for (const h of (horses ?? []).filter((h) => String(h.birthday).slice(5) === now.date.slice(5))) {
      const age = +now.date.slice(0, 4) - +String(h.birthday).slice(0, 4);
      out.birthday += await send(members.map((m) => m.id), {
        title: `${h.name} hat heute Geburtstag!`,
        body: age > 0 ? `${h.name} wird heute ${age}. Ein Leckerli zur Feier?` : `Alles Gute, ${h.name}!`,
        url: `#pferd/${h.id}`, tag: `bday-${h.id}`,
      });
    }
    const { data: ppl } = await db.from("profiles").select("id, display_name, birthday").eq("active", true).not("birthday", "is", null);
    for (const p of (ppl ?? []).filter((p) => String(p.birthday).slice(5) === now.date.slice(5))) {
      out.birthday += await send(members.map((m) => m.id).filter((id) => id !== p.id), {
        title: `${p.display_name} hat heute Geburtstag!`, body: "Vergiss nicht zu gratulieren.", url: "#chat", tag: `bday-p-${p.id}`,
      });
      out.birthday += await send([p.id], { title: `Alles Gute, ${p.display_name}!`, body: "Der ganze Stall wünscht dir einen schönen Geburtstag.", url: "#start", tag: `bday-p-${p.id}` });
    }
  }
  if (!force && now.hour !== 18) return { ...out, hour: now.hour };

  // Gesundheitspass: 14 Tage und 1 Tag vorher sowie am Tag selbst an Besitzer (ohne Besitzer: Admins)
  {
    const { data: hh } = await db.from("horse_health").select("horse_id, kind, title, date, next_due").not("next_due", "is", null).order("date", { ascending: false });
    const latest = new Map<string, any>();
    for (const x of hh ?? []) { const k = `${x.horse_id}|${x.kind}|${x.title.toLowerCase()}`; if (!latest.has(k)) latest.set(k, x); }
    const { data: hs } = await db.from("horses").select("id, name, owner_id");
    const admins = members.filter((m) => m.role === "admin").map((m) => m.id);
    out.health = 0;
    for (const x of latest.values()) {
      const days = Math.round((new Date(x.next_due + "T12:00:00Z").getTime() - new Date(now.date + "T12:00:00Z").getTime()) / 864e5);
      if (![14, 1, 0].includes(days)) continue;
      const h = (hs ?? []).find((y) => y.id === x.horse_id);
      if (!h) continue;
      out.health += await send(h.owner_id ? [h.owner_id] : admins, {
        title: `${h.name}: ${x.title}`,
        body: days === 0 ? "Ist heute fällig." : days === 1 ? "Ist morgen fällig." : `Ist in 2 Wochen fällig (${deDate(x.next_due)}). Zeit für einen Termin?`,
        url: `#pferd/${h.id}`, tag: `health-${h.id}-${x.kind}`,
      });
    }
  }
  const { data: slots } = await db.from("duty_slots").select("*").eq("active", true).order("sort");
  const tomorrow = addDays(now.date, 1);

  // Wochenende, das als Nächstes kommt (Freitag dieser Woche)
  const friday = addDays(now.date, (5 - now.weekday + 7) % 7);
  const slotDates = (slots ?? []).map((s) => ({ ...s, date: addDays(friday, s.weekday - 5) }));
  const weekendDates = [...new Set(slotDates.map((s) => s.date))];

  // Mittwoch (2 Tage vor Freitag): Abstimmung
  if (now.weekday === 3 && slotDates.length) {
    const { data: votes } = await db.from("duty_votes").select("user_id, slot_id, date").in("date", weekendDates);
    const { data: taken } = await db.from("duty_assignments").select("user_id, slot_id, date").in("date", weekendDates);
    const { data: away } = await db.from("absences").select("user_id, start_date, end_date").lte("start_date", weekendDates.at(-1)).gte("end_date", weekendDates[0]);
    // Nur noch freie Dienste zählen; wer an dem Tag abwesend ist, wird dafür nicht gefragt
    const free = slotDates.filter((s) => !(taken ?? []).some((a) => a.slot_id === s.id && a.date === s.date));
    const missing = members.filter((m) =>
      free.some((s) =>
        !(votes ?? []).some((v) => v.user_id === m.id && v.slot_id === s.id && v.date === s.date) &&
        !(away ?? []).some((x) => x.user_id === m.id && x.start_date <= s.date && x.end_date >= s.date))
    ).map((m) => m.id);
    out.vote = await send(missing, {
      title: "Dienste fürs Wochenende",
      body: "Bitte trag bis morgen ein, wann du am Wochenende kannst.",
      url: "#dienste", tag: `vote-${friday}`,
    });
  }
  // Donnerstag: offene Dienste melden
  if (now.weekday === 4 && slotDates.length) {
    const { data: asg } = await db.from("duty_assignments").select("slot_id, date").in("date", weekendDates);
    const open = slotDates.filter((s) => !(asg ?? []).some((a) => a.slot_id === s.id && a.date === s.date));
    if (open.length) {
      out.open = await send(members.map((m) => m.id), {
        title: `${open.length} ${open.length === 1 ? "Dienst ist" : "Dienste sind"} noch frei`,
        body: open.map((s) => s.label).join(", ") + ". Wer kann übernehmen?",
        url: "#dienste", tag: `open-${friday}`,
      });
    }
  }
  // Stallmiete: 2 Tage vor dem Monatsletzten
  const [y, m] = now.date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  if (now.date === addDays(lastDay, -2)) {
    const month = now.date.slice(0, 7);
    const { data: paid } = await db.from("rent_payments").select("user_id").eq("month", month);
    const open = members.filter((mm) => !(paid ?? []).some((p) => p.user_id === mm.id)).map((mm) => mm.id);
    const d = new Date(lastDay + "T12:00:00Z").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    out.rent = await send(open, {
      title: "Stallmiete",
      body: `Bitte denk dran: Die Stallmiete muss bis ${d} passend da sein.`,
      url: "#start", tag: `rent-${month}`,
    });
  }
  // Dienst morgen
  const { data: duties } = await db.from("duty_assignments").select("user_id, slot_id").eq("date", tomorrow);
  out.duty = 0;
  for (const d of duties ?? []) {
    const s = (slots ?? []).find((x) => x.id === d.slot_id);
    out.duty += await send([d.user_id], {
      title: "Morgen hast du Stalldienst",
      body: `${s?.label ?? "Dienst"}${s ? ` ab ${String(s.start_time).slice(0, 5)} Uhr` : ""}`,
      url: "#dienste", tag: `duty-${d.slot_id}-${tomorrow}`,
    });
  }
  // Aufgaben morgen fällig
  const { data: tasks } = await db.from("tasks").select("id, title, task_assignees(user_id)").eq("status", "offen").eq("due_date", tomorrow);
  out.tasks = 0;
  for (const t of tasks ?? []) {
    const ids = (t.task_assignees as { user_id: string }[]).map((a) => a.user_id);
    out.tasks += await send(ids, { title: "Morgen fällig", body: t.title, url: "#aufgaben", tag: `task-${t.id}` });
  }
  // Vorräte: Erinnerung, wenn die Schätzung bald endet
  {
    const { data: sup } = await db.from("supplies").select("name, lasts_until, remind_days").not("lasts_until", "is", null);
    out.supplies = 0;
    for (const x of sup ?? []) {
      const days = Math.round((new Date(x.lasts_until + "T12:00:00Z").getTime() - new Date(now.date + "T12:00:00Z").getTime()) / 864e5);
      if (days !== x.remind_days && days !== 0) continue;
      out.supplies += await send(members.map((m) => m.id), {
        title: `${x.name} wird knapp`,
        body: days === 0 ? `Laut Schätzung reicht ${x.name} nur noch bis heute. Ist schon bestellt?` : `${x.name} reicht laut Schätzung noch ca. ${days} ${days === 1 ? "Tag" : "Tage"} (bis ${deDate(x.lasts_until)}). Zeit zum Bestellen?`,
        url: "#hof", tag: `supply-${x.name}`,
      });
    }
  }
  // Termine morgen
  const from = new Date(tomorrow + "T00:00:00Z"); from.setUTCHours(from.getUTCHours() - 2);
  const to = new Date(tomorrow + "T23:59:59Z");
  const { data: evs } = await db.from("events").select("*").gte("starts_at", from.toISOString()).lte("starts_at", to.toISOString());
  out.events = 0;
  for (const e of (evs ?? []).filter((e) => berlinParts(new Date(e.starts_at)).date === tomorrow)) {
    const time = e.all_day ? "" : " um " + new Date(e.starts_at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ }) + " Uhr";
    out.events += await send(members.map((m) => m.id), { title: `Morgen: ${e.title}`, body: `${e.location ? e.location + " · " : ""}${time.trim() || "ganztägig"}`, url: "#kalender", tag: `event-${e.id}` });
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.headers.get("x-push-secret") !== Deno.env.get("PUSH_SECRET")) {
    return new Response("forbidden", { status: 403 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const result = body.action === "reminders"
      ? await reminders(!!body.force)
      : { sent: await onEvent(body.type, body.record ?? {}, body.actor ?? null) };
    return Response.json(result);
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
