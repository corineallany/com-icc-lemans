import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell, EmptyState } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentRole } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/services-autonomes")({ component: ServicesAutonomes });

const monthKey = (value: string) => value.slice(0, 7);
const dateKey = (value: string) => {
  const d = new Date(value);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};
const monthLabel = (month: string) => new Date(month + "-01T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const prettyDate = (day: string) => new Date(day + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function ServicesAutonomes() {
  const qc = useQueryClient();
  const { userId, isStaff } = useCurrentRole();
  const canManage = !!isStaff;
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [selectedMonth, setSelectedMonth] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [activePeriodId, setActivePeriodId] = useState(() => new URLSearchParams(window.location.search).get("periodId") ?? "");
  const [view, setView] = useState<"home" | "month" | "create" | "calendar" | "day">(() => new URLSearchParams(window.location.search).has("periodId") ? "calendar" : "home");
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [selectedPeople, setSelectedPeople] = useState<string[]>([]);
  const [detailDate, setDetailDate] = useState("");
  const [taskNote, setTaskNote] = useState("");

  const models = useQuery({
    queryKey: ["autonomous-service-models"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("autonomous_service_models").select("id,name,pole_id,archived").eq("archived", false).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const periods = useQuery({
    queryKey: ["autonomous-service-periods"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("autonomous_service_periods").select("*").order("planning_month", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const members = useQuery({
    queryKey: ["autonomous-service-simple-members"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("members").select("id,auth_user_id,full_name,status,deleted").order("full_name");
      if (error) throw error;
      return (data ?? []).filter((m: any) => !m.deleted && !!m.auth_user_id);
    },
  });
  const memberPoles = useQuery({
    queryKey: ["autonomous-service-simple-member-poles"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("member_poles").select("member_id,pole_id");
      if (error) throw error;
      return data ?? [];
    },
  });

  const periodsByMonth = useMemo(() => {
    const groups = new Map<string, any[]>();
    for (const period of periods.data ?? []) {
      const key = monthKey(period.planning_month ?? period.starts_on);
      groups.set(key, [...(groups.get(key) ?? []), period]);
    }
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [periods.data]);

  const existingPeriod = useMemo(
    () => (periods.data ?? []).find((p: any) => p.model_id === serviceId && monthKey(p.planning_month ?? p.starts_on) === month),
    [periods.data, serviceId, month],
  );
  const activePeriod = (periods.data ?? []).find((p: any) => p.id === activePeriodId) ?? existingPeriod;
  const allowedMembers = useMemo(() => {
    const model = (models.data ?? []).find((m: any) => m.id === (activePeriod?.model_id || serviceId));
    if (!model) return [];
    const ids = new Set((memberPoles.data ?? []).filter((x: any) => x.pole_id === model.pole_id).map((x: any) => String(x.member_id)));
    return (members.data ?? []).filter((m: any) => ids.has(String(m.id)));
  }, [models.data, members.data, memberPoles.data, activePeriod?.model_id, serviceId]);

  const slots = useQuery({
    queryKey: ["autonomous-service-simple-slots", activePeriod?.id],
    enabled: !!activePeriod?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("autonomous_service_slots").select("*").eq("period_id", activePeriod.id).order("starts_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const assignments = useQuery({
    queryKey: ["autonomous-service-simple-assignments", activePeriod?.id],
    enabled: !!activePeriod?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("autonomous_service_assignments").select("*").eq("period_id", activePeriod.id);
      if (error) throw error;
      return data ?? [];
    },
  });

  const changeLog = useQuery({
    queryKey: ["autonomous-service-change-log", activePeriod?.id],
    enabled: !!activePeriod?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("autonomous_service_change_log").select("*").eq("period_id", activePeriod.id).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const activeAssignmentsFor = (slotId: string) => (assignments.data ?? []).filter((a: any) => a.slot_id === slotId && a.status === "confirmed");
  const namesFor = (slotId: string) => activeAssignmentsFor(slotId).map((a: any) => allowedMembers.find((m: any) => m.auth_user_id === a.user_id)?.full_name ?? "Équipier");
  const selectedSlot = (slots.data ?? []).find((s: any) => dateKey(s.starts_at) === detailDate);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["autonomous-service-periods"] });
    qc.invalidateQueries({ queryKey: ["autonomous-service-simple-slots"] });
    qc.invalidateQueries({ queryKey: ["autonomous-service-simple-assignments"] });
    qc.invalidateQueries({ queryKey: ["autonomous-service-month-slots"] });
  };

  const createPlanning = useMutation({
    mutationFn: async () => {
      if (!canManage) throw new Error("Seuls les responsables autorisés peuvent créer un planning.");
      if (!serviceId) throw new Error("Choisis le service concerné.");
      if (!selectedDates.length) throw new Error("Sélectionne au moins une date dans le calendrier.");
      if (!selectedPeople.length) throw new Error("Sélectionne au moins une personne.");
      if (existingPeriod) throw new Error("Un planning existe déjà pour ce service et ce mois. Ouvre-le pour le modifier.");
      const days = [...selectedDates].sort();
      const { data: period, error: periodError } = await (supabase as any).from("autonomous_service_periods").insert({
        model_id: serviceId,
        planning_month: month + "-01",
        title: (models.data ?? []).find((m: any) => m.id === serviceId)?.name + " — " + monthLabel(month),
        starts_on: days[0],
        ends_on: days[days.length - 1],
        date_config: { kind: "monthly_calendar", dates: days },
        objectives: [],
        status: "draft",
        created_by: userId,
      }).select().single();
      if (periodError) throw periodError;
      const slotRows = days.map((day, index) => ({
        period_id: period.id,
        label: "Service",
        starts_at: new Date(day + "T12:00:00").toISOString(),
        ends_at: new Date(day + "T12:00:00").toISOString(),
        people_needed: selectedPeople.length,
        sort_order: index,
        notes: "",
      }));
      const { data: newSlots, error: slotError } = await (supabase as any).from("autonomous_service_slots").insert(slotRows).select();
      if (slotError) throw slotError;
      const assignmentRows = (newSlots ?? []).flatMap((slot: any) => selectedPeople.map((uid) => ({
        period_id: period.id, slot_id: slot.id, user_id: uid, assignment_source: "direct",
        status: "confirmed", confirmed_by: userId, confirmed_at: new Date().toISOString(),
      })));
      const { error: assignmentError } = await (supabase as any).from("autonomous_service_assignments").insert(assignmentRows);
      if (assignmentError) throw assignmentError;
      return period;
    },
    onSuccess: (period: any) => {
      toast.success("Planning créé et personnes prévenues.");
      setActivePeriodId(period.id);
      setView("calendar");
      setSelectedDates([]);
      setSelectedPeople([]);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveDay = useMutation({
    mutationFn: async () => {
      if (!canManage || !activePeriod || !detailDate) throw new Error("Modification non autorisée ou date manquante.");
      let slot = selectedSlot;
      if (!slot) {
        const { data, error } = await (supabase as any).from("autonomous_service_slots").insert({
          period_id: activePeriod.id, label: "Service",
          starts_at: new Date(detailDate + "T12:00:00").toISOString(),
          ends_at: new Date(detailDate + "T12:00:00").toISOString(),
          people_needed: Math.max(1, selectedPeople.length), sort_order: (slots.data ?? []).length, notes: taskNote,
        }).select().single();
        if (error) throw error;
        slot = data;
      } else {
        const { error } = await (supabase as any).from("autonomous_service_slots").update({
          notes: taskNote, people_needed: Math.max(1, selectedPeople.length),
        }).eq("id", slot.id);
        if (error) throw error;
      }
      const current = activeAssignmentsFor(slot.id);
      const remove = current.filter((a: any) => !selectedPeople.includes(a.user_id));
      for (const assignment of remove) {
        const { error } = await (supabase as any).from("autonomous_service_assignments").update({ status: "withdrawn", updated_at: new Date().toISOString() }).eq("id", assignment.id);
        if (error) throw error;
      }
      const add = selectedPeople.filter((uid) => !current.some((a: any) => a.user_id === uid));
      if (add.length) {
        const rows = add.map((uid) => ({
          period_id: activePeriod.id, slot_id: slot.id, user_id: uid, assignment_source: "direct",
          status: "confirmed", confirmed_by: userId, confirmed_at: new Date().toISOString(),
        }));
        const { error } = await (supabase as any).from("autonomous_service_assignments").insert(rows);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success("Fiche de service enregistrée.");
      invalidate();
      setView("calendar");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openDay = (day: string) => {
    setDetailDate(day);
    const slot = (slots.data ?? []).find((s: any) => dateKey(s.starts_at) === day);
    setTaskNote(slot?.notes ?? "");
    setSelectedPeople(slot ? activeAssignmentsFor(slot.id).map((a: any) => a.user_id) : []);
    setView("day");
  };

  const calendarMonth = view === "calendar" && activePeriod ? monthKey(activePeriod.planning_month ?? activePeriod.starts_on) : month;
  const daysCount = new Date(Number(calendarMonth.slice(0, 4)), Number(calendarMonth.slice(5, 7)), 0).getDate();
  const firstOffset = (new Date(calendarMonth + "-01T12:00:00").getDay() + 6) % 7;
  const calendarDays = [...Array(firstOffset).fill(null), ...Array.from({ length: daysCount }, (_, i) => {
    const d = i + 1;
    return calendarMonth + "-" + String(d).padStart(2, "0");
  })];
  const serviceName = (models.data ?? []).find((m: any) => m.id === (activePeriod?.model_id || serviceId))?.name ?? "Service";

  const printPlanning = () => {
    const rows = (slots.data ?? []).map((slot: any) => ({
      day: dateKey(slot.starts_at), names: namesFor(slot.id), notes: slot.notes ?? "",
    })).sort((a: any, b: any) => a.day.localeCompare(b.day));
    const popup = window.open("", "_blank");
    if (!popup) { toast.error("Autorise les fenêtres pop-up pour exporter le planning."); return; }
    const esc = (v: any) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const body = rows.map((r: any) => "<tr><th>" + esc(prettyDate(r.day)) + "</th><td>" + esc(r.names.join(" · ") || "À pourvoir") + (r.notes ? "<div class='note'>" + esc(r.notes) + "</div>" : "") + "</td></tr>").join("");
    popup.document.write("<!doctype html><html lang='fr'><head><meta charset='utf-8'><title>Planning " + esc(serviceName) + "</title><style>@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#253247;margin:0}header{background:#263c55;color:#fff;padding:18px 22px;margin-bottom:16px;border-radius:8px}header strong{font-size:10px;letter-spacing:2px;text-transform:uppercase}h1{font-size:23px;margin:7px 0 3px}header p{margin:0;color:#e3eaf1;font-size:11px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #d5dce5;padding:9px 10px;vertical-align:top}thead th{background:#e9edf3;color:#263c55;text-align:left}tbody th{width:190px;background:#f4f6f9;text-align:left;color:#43536a}tbody td{line-height:1.55}.note{margin-top:5px;color:#68758a;font-size:10px;white-space:pre-wrap}.foot{margin-top:12px;color:#778397;font-size:9px;text-align:right}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><header><strong>COM ICC LE MANS</strong><h1>" + esc(serviceName) + "</h1><p>Planning mensuel · " + esc(monthLabel(calendarMonth)) + "</p></header><table><thead><tr><th>Date</th><th>Personnes affectées et consignes</th></tr></thead><tbody>" + (body || "<tr><td colspan='2'>Aucune affectation enregistrée.</td></tr>") + "</tbody></table><div class='foot'>Document généré depuis les services autonomes COM ICC Le Mans</div><script>window.addEventListener('load',()=>setTimeout(()=>{window.focus();window.print()},250));<\\/script></body></html>");
    popup.document.close();
  };

  return <AppShell title="Services autonomes" subtitle="Les plannings mensuels de chaque service, simplement.">
    {view === "home" && <div className="space-y-5">
      {canManage && <Button onClick={() => setView("create")} className="w-full sm:w-auto">+ Nouveau planning</Button>}
      <Card><CardHeader><CardTitle>Planning</CardTitle></CardHeader><CardContent className="space-y-2">
        {periodsByMonth.length === 0 ? <EmptyState title="Aucun planning créé" description="Les mois avec des plannings apparaîtront ici."/> :
          periodsByMonth.map(([monthKeyValue, monthPeriods]) => <button key={monthKeyValue} onClick={() => { setSelectedMonth(monthKeyValue); setView("month"); }} className="flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left hover:bg-muted/40">
            <b className="capitalize">{monthLabel(monthKeyValue)}</b><span className="text-sm text-primary">Voir les services ({monthPeriods.length}) →</span>
          </button>)}
      </CardContent></Card>
    </div>}
    {view === "month" && <div className="space-y-4">
      <Button variant="ghost" onClick={() => setView("home")}>← Tous les mois</Button>
      <Card><CardHeader><CardTitle className="capitalize">{monthLabel(selectedMonth)}</CardTitle><p className="text-sm text-muted-foreground">Choisis le service à consulter.</p></CardHeader><CardContent className="space-y-2">
        {(periodsByMonth.find(([key]) => key === selectedMonth)?.[1] ?? []).map((p: any) => <button key={p.id} onClick={() => { setActivePeriodId(p.id); setServiceId(p.model_id); setMonth(selectedMonth); setView("calendar"); }} className="flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left hover:bg-muted/40">
          <b>{(models.data ?? []).find((m: any) => m.id === p.model_id)?.name ?? "Service"}</b><span className="text-sm text-primary">Ouvrir →</span>
        </button>)}
      </CardContent></Card>
    </div>}

    {view === "create" && <div className="space-y-4">
      <Button variant="ghost" onClick={() => setView("home")}>← Retour</Button>
      <Card><CardHeader><CardTitle>Créer un planning</CardTitle></CardHeader><CardContent className="space-y-4">
        <div><Label>Mois</Label><Input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setSelectedDates([]); }}/></div>
        <div><Label>Service concerné</Label><select className="mt-1 h-10 w-full rounded-md border bg-background px-3" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setSelectedDates([]); }}><option value="">Choisir un service…</option>{(models.data ?? []).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
        {existingPeriod ? <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><b>Un planning existe déjà pour ce service et ce mois.</b><p className="mt-1">Tu peux l'ouvrir pour le consulter ou le modifier.</p><Button className="mt-3" onClick={() => { setActivePeriodId(existingPeriod.id); setView("calendar"); }}>Ouvrir le planning existant</Button></div> : serviceId && <>
          <div><div className="mb-2 flex items-center justify-between"><Label>Dates de service</Label><span className="text-xs text-muted-foreground">{selectedDates.length} date(s) sélectionnée(s)</span></div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">{["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
            <div className="grid grid-cols-7 gap-1">{calendarDays.map((day: any, i: number) => day ? <button key={day} onClick={() => setSelectedDates((old) => old.includes(day) ? old.filter((x) => x !== day) : [...old, day])} className={"min-h-11 rounded-lg border text-sm " + (selectedDates.includes(day) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{Number(day.slice(-2))}</button> : <div key={"blank" + i}/>)}</div>
          </div>
          <div><Label>Personnes de service</Label><div className="mt-2 max-h-64 space-y-2 overflow-auto rounded-lg border p-3">{allowedMembers.map((m: any) => <label key={m.auth_user_id} className="flex items-center gap-3 py-1 text-sm"><input type="checkbox" checked={selectedPeople.includes(m.auth_user_id)} disabled={m.status !== "active" && !selectedPeople.includes(m.auth_user_id)} onChange={(e) => setSelectedPeople((old) => e.target.checked ? [...old, m.auth_user_id] : old.filter((x) => x !== m.auth_user_id))}/>{m.full_name}{m.status !== "active" ? " · Inactif" : ""}</label>)}{allowedMembers.length === 0 && <p className="text-sm text-muted-foreground">Aucun membre actif associé à ce service.</p>}</div></div>
          <Button disabled={createPlanning.isPending || !selectedDates.length || !selectedPeople.length} onClick={() => createPlanning.mutate()}>{createPlanning.isPending ? "Enregistrement…" : "Enregistrer le planning"}</Button>
        </>}
      </CardContent></Card>
    </div>}

    {view === "calendar" && activePeriod && <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><Button variant="ghost" onClick={() => setView("home")}>← Plannings</Button><Button variant="outline" onClick={printPlanning}>Exporter / Imprimer</Button></div>
      <Card><CardHeader><CardTitle>{serviceName}</CardTitle><p className="text-sm text-muted-foreground">{monthLabel(calendarMonth)}</p></CardHeader><CardContent>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">{["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
        <div className="grid grid-cols-7 gap-1">{calendarDays.map((day: any, i: number) => {
          if (!day) return <div key={"blank" + i}/>;
          const slot = (slots.data ?? []).find((s: any) => dateKey(s.starts_at) === day);
          const names = slot ? namesFor(slot.id) : [];
          return <button key={day} onClick={() => openDay(day)} className={"min-h-20 rounded-lg border p-1 text-left align-top hover:border-primary " + (slot ? "bg-primary/5" : "bg-background")}>
            <span className="block text-xs font-semibold">{Number(day.slice(-2))}</span>
            {names.slice(0, 2).map((n: string) => <span key={n} className="mt-1 block truncate rounded bg-primary/10 px-1 py-0.5 text-[10px]">{n}</span>)}
            {names.length > 2 && <span className="text-[10px] text-muted-foreground">+{names.length - 2}</span>}
          </button>;
        })}</div>
      </CardContent></Card>
    </div>}

    {view === "day" && activePeriod && <div className="space-y-4">
      <Button variant="ghost" onClick={() => setView("calendar")}>← Retour au calendrier</Button>
      <Card><CardHeader><CardTitle>{prettyDate(detailDate)}</CardTitle><p className="text-sm text-muted-foreground">{serviceName}</p></CardHeader><CardContent className="space-y-4">
        <div><Label>Personnes de service</Label><div className="mt-2 max-h-72 space-y-2 overflow-auto rounded-lg border p-3">{allowedMembers.map((m: any) => <label key={m.auth_user_id} className="flex items-center gap-3 py-1 text-sm"><input type="checkbox" checked={selectedPeople.includes(m.auth_user_id)} onChange={(e) => setSelectedPeople((old) => e.target.checked ? [...old, m.auth_user_id] : old.filter((x) => x !== m.auth_user_id))}/>{m.full_name}</label>)}</div></div>
        <div><Label>Consignes et tâches à effectuer</Label><Textarea value={taskNote} onChange={(e) => setTaskNote(e.target.value)} placeholder="Décris précisément ce que la ou les personnes doivent faire…" rows={4}/></div>
        <div className="flex flex-wrap gap-2"><Button disabled={!canManage || saveDay.isPending} onClick={() => saveDay.mutate()}>{saveDay.isPending ? "Enregistrement…" : "Enregistrer"}</Button><Button variant="outline" onClick={() => setView("calendar")}>Annuler</Button></div>
        <div className="border-t pt-4">
          <div className="mb-3 flex items-center justify-between"><div><h3 className="font-semibold">Historique des modifications</h3><p className="text-xs text-muted-foreground">Les anciennes affectations restent conservées, même après retrait.</p></div><span className="text-xs text-muted-foreground">{(changeLog.data ?? []).filter((entry: any) => entry.slot_id === selectedSlot?.id).length} action(s)</span></div>
          {(changeLog.data ?? []).filter((entry: any) => entry.slot_id === selectedSlot?.id).length === 0 ? <p className="text-sm text-muted-foreground">Aucune modification enregistrée pour cette date.</p> :
            <ol className="space-y-3">{(changeLog.data ?? []).filter((entry: any) => entry.slot_id === selectedSlot?.id).map((entry: any) => {
              const personId = entry.after_data?.user_id ?? entry.before_data?.user_id;
              const person = (members.data ?? []).find((m: any) => m.auth_user_id === personId)?.full_name ?? "Personne";
              const actor = (members.data ?? []).find((m: any) => m.auth_user_id === entry.actor_id)?.full_name ?? "Membre de l'équipe";
              const action = entry.action === "person_added" ? "a ajouté" : entry.action === "person_removed" ? "a retiré" : entry.action === "instructions_updated" ? "a modifié les consignes" : "a modifié l'affectation";
              return <li key={entry.id} className="rounded-lg bg-muted/40 px-3 py-2 text-sm"><div><b>{actor}</b> {action}{entry.action.startsWith("person_") ? <> <b>{person}</b></> : null}</div><div className="mt-1 text-xs text-muted-foreground">{new Date(entry.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</div></li>;
            })}</ol>}
        </div>
      </CardContent></Card>
    </div>}
  </AppShell>;
}
