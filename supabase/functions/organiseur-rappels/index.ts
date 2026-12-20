// Rappels de Mon organiseur : idées avec une date (et éventuellement une heure) de rappel, envoyées en notification Web Push.
// Appel tous les quarts d'heure par pg_cron (en-tête x-cron), ou appel « test » depuis l'app (JWT de l'utilisateur).
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
type Sub = { endpoint: string; p256dh: string; auth: string; user_id: string };

function local(tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}
async function send(subs: Sub[], payload: Record<string, unknown>) {
  let ok = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 24 * 3600 });
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from("org_push_abonnements").delete().eq("endpoint", s.endpoint);
      else console.warn("push", code, (e as Error).message);
    }
  }
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const { data: cfg, error: cfgErr } = await sb.rpc("config_serveur");
  if (cfgErr || !cfg) return json({ error: "config" }, 500);
  webpush.setVapidDetails(cfg.vapid_subject, cfg.vapid_public, cfg.vapid_private);

  // --- Mode test : notification à l'utilisateur connecté ---
  if (req.headers.get("x-cron") !== cfg.cron) {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = await sb.auth.getUser(token);
    if (!u?.user) return json({ error: "non autorisé" }, 401);
    const { data: subs } = await sb.from("org_push_abonnements").select("*").eq("user_id", u.user.id);
    const n = await send(subs ?? [], { title: "Mon organiseur", body: "Les rappels arriveront sur cet appareil 💡", tag: "test", url: "./" });
    return json({ envoyees: n, appareils: subs?.length ?? 0 });
  }

  // --- Mode planifié ---
  const { data: foyers } = await sb.from("foyers").select("id, fuseau, heure_rappel");
  const bilan: unknown[] = [];
  for (const f of foyers ?? []) {
    const now = local(f.fuseau || "Europe/Paris");
    const hDefaut = String(f.heure_rappel || "08:00").slice(0, 5);
    const { data: idees } = await sb.from("org_idees").select("*").eq("foyer_id", f.id).eq("statut", "active")
      .is("rappel_envoye_le", null).not("rappel_le", "is", null).lte("rappel_le", now.date);
    const dues = (idees ?? []).filter((i) => i.rappel_le < now.date || (i.rappel_heure ? String(i.rappel_heure).slice(0, 5) : hDefaut) <= now.hm);
    if (!dues.length) continue;
    const { data: membres } = await sb.from("foyer_membres").select("user_id").eq("foyer_id", f.id);
    const ids = (membres ?? []).map((m) => m.user_id);
    const { data: subs } = await sb.from("org_push_abonnements").select("*").in("user_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
    for (const i of dues) {
      // idée secrète : seulement son auteur. Sinon « moi » = la personne concernée (pour), à défaut l'auteur ; « foyer » = tout le monde
      const dest = (subs ?? []).filter((s) => i.secret ? s.user_id === i.created_by
        : i.rappel_pour === "foyer" || !(i.pour ?? i.created_by) || s.user_id === (i.pour ?? i.created_by));
      await send(dest, { title: `💡 ${i.titre}`, body: [i.categorie, i.note].filter(Boolean).join(" — ") || "Rappel de ton idée", tag: `idee-${i.id}`, url: `./#idee=${i.id}` });
      await sb.from("org_idees").update({ rappel_envoye_le: new Date().toISOString() }).eq("id", i.id);
    }
    bilan.push({ foyer: f.id, rappels: dues.length });
  }
  return json({ ok: true, bilan });
});
