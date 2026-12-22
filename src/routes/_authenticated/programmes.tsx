import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AppShell, EmptyState } from "@/components/AppShell";
import { programsQuery } from "@/lib/icc";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/programmes")({ component: Programmes });

const formatProgramDateLong = (value?: string | null) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
const formatProgramTime = (value?: string | null) => value ? `${value.slice(0, 2)}h${value.slice(3, 5) === "00" ? "" : value.slice(3, 5)}` : "";
const formatProgramPeriod = (p: any) => {
  const start = p.start_date;
  const end = p.end_date || start;
  if (!start) return "Date à définir";
  const startDate = formatProgramDateLong(start);
  const endDate = formatProgramDateLong(end);
  const startAt = formatProgramTime(p.start_time);
  const endAt = formatProgramTime(p.end_time);
  if (end !== start) return `Du ${startDate}${startAt ? ` à ${startAt}` : ""} au ${endDate}${endAt ? ` à ${endAt}` : ""}`;
  if (startAt && endAt) return `${startDate} · ${startAt}–${endAt}`;
  return `${startDate}${startAt ? ` · ${startAt}` : ""}`;
};

function Programmes() {
  const programs = useQuery(programsQuery);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<"past" | "today" | "upcoming">("upcoming");
  const today = useMemo(() => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  }, []);
  const rows = useMemo(() => (Array.isArray(programs.data) ? programs.data : [])
    .filter((p: any) => !!p && !p.deleted && !p.archived)
    .filter((p: any) => !search.trim() || [p.title, p.location, p.description].some((v: any) => String(v ?? "").toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr")))), [programs.data, search]);
  const periodCounts = useMemo(() => ({
    past: rows.filter((p: any) => p.start_date && p.start_date < today).length,
    today: rows.filter((p: any) => p.start_date === today).length,
    upcoming: rows.filter((p: any) => !p.start_date || p.start_date > today).length,
  }), [rows, today]);
  const visibleRows = useMemo(() => rows
    .filter((p: any) => period === "past" ? !!p.start_date && p.start_date < today : period === "today" ? p.start_date === today : !p.start_date || p.start_date > today)
    .sort((a: any, b: any) => period === "past"
      ? String(b.start_date ?? "").localeCompare(String(a.start_date ?? "")) || String(a.start_time ?? "").localeCompare(String(b.start_time ?? ""))
      : String(a.start_date ?? "").localeCompare(String(b.start_date ?? "")) || String(a.start_time ?? "").localeCompare(String(b.start_time ?? ""))), [rows, period, today]);
  const monthGroups = useMemo(() => {
    const groups = new Map<string, { year: string; month: string; items: any[] }>();
    visibleRows.forEach((p: any) => {
      const date = String(p.start_date ?? "");
      const key = date ? date.slice(0, 7) : "sans-date";
      if (!groups.has(key)) {
        const d = date ? new Date(date + "T12:00:00") : null;
        groups.set(key, { year: d && !Number.isNaN(d.getTime()) ? String(d.getFullYear()) : "À définir", month: d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("fr-FR", { month: "long" }) : "Sans date", items: [] });
      }
      groups.get(key)?.items.push(p);
    });
    return [...groups.entries()].sort((a, b) => period === "past" ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]));
  }, [visibleRows, period]);
  const pastMonthGroups = useMemo(() => {
    const past = rows.filter((p: any) => !!p.start_date && p.start_date < today)
      .sort((a: any, b: any) => String(b.start_date).localeCompare(String(a.start_date)) || String(a.start_time ?? "").localeCompare(String(b.start_time ?? "")));
    const groups = new Map<string, { year: string; month: string; items: any[] }>();
    past.forEach((p: any) => {
      const date = String(p.start_date);
      const key = date.slice(0, 7);
      if (!groups.has(key)) {
        const d = new Date(date + "T12:00:00");
        groups.set(key, { year: String(d.getFullYear()), month: d.toLocaleDateString("fr-FR", { month: "long" }), items: [] });
      }
      groups.get(key)?.items.push(p);
    });
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows, today]);
  if (programs.isLoading) return <AppShell title="Programme"><Skeleton className="h-40 rounded-xl" /></AppShell>;
  if (programs.isError) return <AppShell title="Programme"><EmptyState title="Impossible de charger les programmes" description="Réessaie dans quelques instants. Si le problème persiste, contacte l’administrateur." /></AppShell>;
  return <AppShell title="Programme" subtitle="Tous les programmes, du plus récent au plus ancien." actions={<Button asChild size="sm"><Link to="/administration" search={{ newProgram: "1" } as any}>＋ Nouveau programme</Link></Button>}>
    <div className="mb-3"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un programme…" /></div>
    <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filtrer les programmes">
      <Button size="sm" variant={period === "past" ? "default" : "outline"} onClick={() => setPeriod("past")}>Passés ({periodCounts.past})</Button>
      <Button size="sm" variant={period === "today" ? "default" : "outline"} onClick={() => setPeriod("today")}>Aujourd’hui ({periodCounts.today})</Button>
      <Button size="sm" variant={period === "upcoming" ? "default" : "outline"} onClick={() => setPeriod("upcoming")}>À venir ({periodCounts.upcoming})</Button>
    </div>
    {monthGroups.length > 0 ? <div className="space-y-3">
      {monthGroups.map(([key, group]) => {
        const items = Array.isArray(group?.items) ? group.items : [];
        return <details key={key} className="overflow-hidden rounded-xl border bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
            <span className="capitalize text-icc-violet">{group?.month ?? "Sans date"} <span className="text-foreground">{group?.year ?? "À définir"}</span></span>
            <span className="flex items-center gap-2 text-xs text-muted-foreground"><span>{items.length} programme(s)</span><span aria-hidden="true">⌄</span></span>
          </summary>
          <div className="divide-y border-t">
            {items.map((p: any) => <Link key={p.id} to="/programme/$id" params={{ id: p.id }} className="flex items-center justify-between gap-3 p-4 transition-colors hover:bg-muted/40">
              <span className="min-w-0"><b className="block truncate text-icc-violet">{p.title ?? "Programme sans titre"}</b><span className="mt-1 block text-xs text-muted-foreground">{formatProgramPeriod(p)}{p.location ? " · " + p.location : ""}</span></span>
              <span className="shrink-0 text-muted-foreground" aria-hidden="true">›</span>
            </Link>)}
          </div>
        </details>;
      })}
    </div> : <EmptyState title={period === "past" ? "Aucun programme passé" : period === "today" ? "Aucun programme aujourd’hui" : "Aucun programme à venir"} description="Aucun programme ne correspond à cette recherche dans cette période." />}
    {period !== "past" && pastMonthGroups.length > 0 ? <section className="mt-8">
      <h2 className="mb-3 text-lg font-bold text-icc-violet">Programmes passés</h2>
      <div className="space-y-2">{pastMonthGroups.map(([key, group]) => <details key={key} className="overflow-hidden rounded-xl border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-3 font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
          <span className="capitalize text-icc-violet">{group.month} <span className="text-foreground">{group.year}</span></span>
          <span className="text-xs text-muted-foreground">{group.items.length} programme(s)</span>
        </summary>
        <div className="divide-y border-t">{group.items.map((p: any) => <Link key={p.id} to="/programme/$id" params={{ id: p.id }} className="flex items-center justify-between gap-3 p-3 transition-colors hover:bg-muted/40">
          <span className="min-w-0"><b className="block truncate text-icc-violet">{p.title ?? "Programme sans titre"}</b><span className="mt-1 block text-xs text-muted-foreground">{formatProgramPeriod(p)}</span></span><span className="shrink-0 text-muted-foreground" aria-hidden="true">›</span>
        </Link>)}</div>
      </details>)}</div>
    </section> : null}
  </AppShell>;
}
