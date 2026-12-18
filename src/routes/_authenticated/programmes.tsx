import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AppShell, EmptyState } from "@/components/AppShell";
import { formatDate, programsQuery, STATUS_LABEL } from "@/lib/icc";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_authenticated/programmes")({ component: Programmes });

function Programmes() {
  const programs = useQuery(programsQuery);
  const [search, setSearch] = useState("");
  const rows = useMemo(() => (programs.data ?? [])
    .filter((p: any) => !p.deleted)
    .filter((p: any) => !search.trim() || [p.title, p.location, p.description].some((v: any) => String(v ?? "").toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr"))))
    .sort((a: any, b: any) => String(b.start_date ?? "").localeCompare(String(a.start_date ?? "")) || String(b.start_time ?? "").localeCompare(String(a.start_time ?? ""))), [programs.data, search]);
  if (programs.isLoading) return <AppShell title="Programme"><Skeleton className="h-40 rounded-xl" /></AppShell>;
  return <AppShell title="Programme" subtitle="Tous les programmes, du plus récent au plus ancien." actions={<Button asChild size="sm"><Link to="/administration" search={{ newProgram: "1" } as any}>＋ Nouveau programme</Link></Button>}>
    <div className="mb-4"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un programme…" /></div>
    {rows.length ? <div className="divide-y rounded-xl border bg-card">
      {rows.map((p: any) => <Link key={p.id} to="/programme/$id" params={{ id: p.id }} className="flex items-center justify-between gap-3 p-4 transition-colors hover:bg-muted/40">
        <span className="min-w-0"><b className="block truncate text-icc-violet">{p.title}</b><span className="mt-1 block text-xs text-muted-foreground">{p.start_date ? formatDate(p.start_date) : "Date à définir"}{p.start_time ? " · " + p.start_time.slice(0,5) : ""}{p.location ? " · " + p.location : ""}</span></span>
        <span className="flex shrink-0 items-center gap-2"><Badge variant={p.archived ? "outline" : "secondary"}>{p.archived ? "Archivé" : STATUS_LABEL[p.status] ?? p.status}</Badge><span aria-hidden="true" className="text-muted-foreground">›</span></span>
      </Link>)}
    </div> : <EmptyState title="Aucun programme" description="Aucun programme ne correspond à cette recherche." />}
  </AppShell>;
}
