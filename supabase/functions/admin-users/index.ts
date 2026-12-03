// Kontenverwaltung: nur für Admins. Legt Konten mit Startpasswort an (Supabase verschickt im Gratis-Tarif
// keine E-Mails an fremde Adressen), setzt Passwörter zurück und sperrt/entsperrt Konten.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return json({ error: "Nicht angemeldet." }, 401);
  const { data: me } = await admin.from("profiles").select("role, active").eq("id", user.id).maybeSingle();
  if (!me || !me.active || me.role === "guest") return json({ error: "Nicht erlaubt." }, 403);
  const isAdmin = me.role === "admin";
  const b = await req.json().catch(() => ({}));

  // Darf die angemeldete Person die Gäste dieses Pferdes verwalten? (Admin oder Besitzerin)
  const ownsHorse = async (horseId: string | null) => {
    if (!horseId) return false;
    if (isAdmin) return true;
    const { data: h } = await admin.from("horses").select("owner_id").eq("id", horseId).maybeSingle();
    return h?.owner_id === user.id;
  };
  const guestCount = async (horseId: string) => {
    const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "guest").eq("active", true).eq("guest_horse_id", horseId);
    return count ?? 0;
  };
  const target = b.user_id ? (await admin.from("profiles").select("id, role, guest_horse_id").eq("id", b.user_id).maybeSingle()).data : null;
  const guestAction = ["create_guest"].includes(b.action) || (target?.role === "guest" && ["reset_password", "set_active"].includes(b.action));
  if (!isAdmin && !(guestAction && await ownsHorse(b.action === "create_guest" ? b.horse_id : target?.guest_horse_id))) {
    return json({ error: "Nur für Admins oder die Besitzerin des Pferdes." }, 403);
  }

  try {
    if (b.action === "create_guest") {
      const email = String(b.email ?? "").trim().toLowerCase();
      const name = String(b.display_name ?? "").trim();
      if (!b.horse_id || !email || !name || String(b.password ?? "").length < 8) return json({ error: "Name, E-Mail und ein Passwort mit mindestens 8 Zeichen angeben." }, 400);
      if (await guestCount(b.horse_id) >= 2) return json({ error: "Dieses Pferd hat schon 2 Gastzugänge. Sperre zuerst einen." }, 400);
      const { data, error } = await admin.auth.admin.createUser({
        email, password: b.password, email_confirm: true,
        user_metadata: { display_name: name, must_change_password: true },
      });
      if (error) return json({ error: error.message.includes("already") ? "Diese E-Mail-Adresse hat schon ein Konto." : error.message }, 400);
      const id = data.user!.id;
      await admin.from("profiles").update({ role: "guest", guest_horse_id: b.horse_id, display_name: name, must_change_password: true }).eq("id", id);
      return json({ id });
    }
    if (b.action === "create") {
      const email = String(b.email ?? "").trim().toLowerCase();
      const name = String(b.display_name ?? "").trim();
      if (!email || !name || String(b.password ?? "").length < 8) return json({ error: "Name, E-Mail und ein Passwort mit mindestens 8 Zeichen angeben." }, 400);
      const { data, error } = await admin.auth.admin.createUser({
        email, password: b.password, email_confirm: true,
        user_metadata: { display_name: name, must_change_password: true },
      });
      if (error) return json({ error: error.message.includes("already") ? "Diese E-Mail-Adresse hat schon ein Konto." : error.message }, 400);
      const id = data.user!.id;
      await admin.from("profiles").update({ role: b.role === "admin" ? "admin" : "member", display_name: name, must_change_password: true }).eq("id", id);
      if (b.horse_id) await admin.from("horses").update({ owner_id: id }).eq("id", b.horse_id);
      // Pferde, bei denen dieser Name als Besitzer eingetragen ist, automatisch verknüpfen
      await admin.from("horses").update({ owner_id: id }).is("owner_id", null).ilike("owner_name", name.replace(/[\\%_]/g, (c) => "\\" + c));
      return json({ id });
    }
    if (b.action === "reset_password") {
      if (String(b.password ?? "").length < 8) return json({ error: "Mindestens 8 Zeichen." }, 400);
      const { error } = await admin.auth.admin.updateUserById(b.user_id, { password: b.password });
      if (error) return json({ error: error.message }, 400);
      await admin.from("profiles").update({ must_change_password: true }).eq("id", b.user_id);
      return json({ ok: true });
    }
    if (b.action === "set_active") {
      if (b.user_id === user.id) return json({ error: "Du kannst dich nicht selbst sperren." }, 400);
      if (b.active && target?.role === "guest" && target.guest_horse_id && await guestCount(target.guest_horse_id) >= 2) {
        return json({ error: "Dieses Pferd hat schon 2 aktive Gastzugänge." }, 400);
      }
      await admin.auth.admin.updateUserById(b.user_id, { ban_duration: b.active ? "none" : "876000h" });
      await admin.from("profiles").update({ active: !!b.active }).eq("id", b.user_id);
      if (!b.active) await admin.from("push_subscriptions").delete().eq("user_id", b.user_id);
      return json({ ok: true });
    }
    return json({ error: "Unbekannte Aktion." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
