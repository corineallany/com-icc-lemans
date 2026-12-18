import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarHeart, HandCoins, Vote } from "lucide-react";
import { membersQuery, settingsQuery } from "@/lib/icc";
import { supabase } from "@/integrations/supabase/client";

function nextBirthday(day: number, month: number) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), month - 1, day);
  if (next < today) next = new Date(now.getFullYear() + 1, month - 1, day);
  return next;
}
function daysUntil(date: Date) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((date.getTime() - today.getTime()) / 86400000);
}
function whenLabel(date: Date) {
  const d = daysUntil(date);
  if (d === 0) return "Aujourd’hui";
  if (d === 1) return "Demain";
  if (d < 7) return `Dans ${d} jours`;
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long" });
}
const db = () => supabase as any;
const euro = (v: any) => Number(v ?? 0).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export function TeamLifePanel() {
  const members = useQuery(membersQuery);
  const settings = useQuery(settingsQuery);
  const finance = useQuery({
    queryKey: ["team-finance-summary"],
    queryFn: async () => {
      const { data, error } = await db().rpc("team_finance_public_summary");
      if (error) throw error;
      return data as any;
    },
    retry: false,
    refetchOnMount: "always",
  });
  const events = useQuery({
    queryKey: ["home-team-life-events"],
    queryFn: async () => {
      const { data, error } = await db().from("team_life_events").select("*").order("starts_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    retry: false,
    refetchOnMount: "always",
  });
  const polls = useQuery({
    queryKey: ["home-team-life-polls"],
    queryFn: async () => {
      const { data, error } = await db().from("team_life_polls").select("id,event_id,status");
      if (error) throw error;
      return data ?? [];
    },
    retry: false,
    refetchOnMount: "always",
  });

  const hideAllowed = Boolean((settings.data as any)?.birthday_hide_allowed);
  const birthdays = (members.data?.members ?? [])
    .filter((m: any) => m.status === "active" && m.birthday_day && m.birthday_month && (!hideAllowed || !m.birthday_hidden))
    .map((m: any) => ({ ...m, nextBirthday: nextBirthday(m.birthday_day, m.birthday_month) }))
    .filter((m: any) => daysUntil(m.nextBirthday) <= 30)
    .sort((a: any, b: any) => a.nextBirthday.getTime() - b.nextBirthday.getTime());

  const visibleEventIds = new Set((events.data ?? []).filter((e: any) => !e.deleted_at).map((e: any) => e.id));
  const upcoming = (events.data ?? [])
    .filter((e: any) => !e.deleted_at && e.status === "scheduled" && e.starts_at && new Date(e.starts_at) >= new Date())
    .slice(0, 3);
  const activePolls = (polls.data ?? []).filter((p: any) => p.status === "open" && visibleEventIds.has(p.event_id)).length;

  return (
    <section className="mt-4 rounded-2xl border border-border bg-card px-4 py-3">
      <div className="flex items-center gap-2">
        <CalendarHeart className="size-4 text-icc-violet" />
        <h2 className="text-sm font-black text-icc-violet">Vie d’équipe</h2>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
        {birthdays.length > 0 ? (
          <div className="min-w-0 flex-1">
            <div className="mb-1 text-xs font-bold text-icc-violet">🎂 Anniversaires à venir</div>
            <div className="flex flex-wrap gap-2">
              {birthdays.slice(0, 4).map((m: any) => (
                <Link key={m.id} to="/membre/$id" params={{ id: m.id }} className="rounded-lg bg-muted/40 px-2.5 py-1.5">
                  <b className="text-xs">{m.full_name}</b>
                  <span className="ml-2 text-xs text-muted-foreground">{whenLabel(m.nextBirthday)}</span>
                </Link>
              ))}
            </div>
          </div>
        ) : null}
        {upcoming.length > 0 ? (
          <div className="min-w-0 flex-1">
            <div className="mb-1 text-xs font-bold text-icc-violet">💜 Prochains moments d’équipe</div>
            <div className="flex flex-wrap gap-2">
              {upcoming.map((e: any) => (
                <Link key={e.id} to="/vie-equipe" className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs">
                  <b>{e.title}</b>
                  <span className="ml-2 text-muted-foreground">{new Date(e.starts_at).toLocaleDateString("fr-FR", { dateStyle: "medium" })}</span>
                </Link>
              ))}
            </div>
          </div>
        ) : null}
        {activePolls > 0 ? (
          <Link to="/vie-equipe" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold">
            <Vote className="size-4 text-icc-violet" />
            Propositions & sondages · {activePolls} ouvert(s)
          </Link>
        ) : null}
        <Link to="/caisse-fraternelle" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs">
          <HandCoins className="size-4 text-icc-violet" />
          <span className="font-semibold">Caisse fraternelle</span>
          <span className="text-muted-foreground">{euro(finance.data?.balance)}</span>
        </Link>
      </div>
    </section>
  );
}
