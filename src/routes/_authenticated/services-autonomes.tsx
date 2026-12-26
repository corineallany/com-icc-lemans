import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell, EmptyState } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentRole } from "@/hooks/useAuth";
import { programsQuery } from "@/lib/icc";
import { buildAutonomousCalendarHtml } from "@/lib/planning-print";

export const Route = createFileRoute("/_authenticated/services-autonomes")({ component: ServicesAutonomes });

const monthKey = (value: string) => value.slice(0, 7);
const isWeekendDay = (value: string) => { const day = new Date(value + "T12:00:00").getDay(); return day === 0 || day === 6; };
const dateKey = (value: string) => {
  const d = new Date(value);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};
const monthLabel = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? new Date(month + "-01T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) : "Mois non sélectionné";
const shiftMonth = (value: string, delta: number) => {
  const base = /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? new Date(value + "-01T12:00:00") : new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + delta);
  return [base.getFullYear(), String(base.getMonth() + 1).padStart(2, "0")].join("-");
};
const prettyDate = (day: string) => new Date(day + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function ServicesAutonomes() {
  const qc = useQueryClient();
  const { userId, isStaff } = useCurrentRole();
  const canManage = !!isStaff;
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [selectedMonth, setSelectedMonth] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [activePeriodId, setActivePeriodId] = useState(() => new URLSearchParams(window.location.search).get("periodId") ?? "");
  const [view, setView] = useState<"home" | "month" | "create" | "calendar" | "graphisme" | "day">(() => new URLSearchParams(window.location.search).has("periodId") ? "calendar" : "home");
  const viewHistory = useRef<Array<typeof view>>([]);

  const navigateView = (next: typeof view) => { if (next !== view) viewHistory.current.push(view); setView(next); };
  const goBackView = (fallback: typeof view) => { setView(viewHistory.current.pop() ?? fallback); };
  useEffect(() => { let start: { x: number; y: number } | null = null; const onStart = (event: TouchEvent) => { const touch = event.touches[0]; const target = event.target as HTMLElement | null; if (touch.clientX <= 48 && !target?.closest("input,textarea,select,.overflow-x-auto")) start = { x: touch.clientX, y: touch.clientY }; else start = null; }; const onEnd = (event: TouchEvent) => { if (!start) return; const touch = event.changedTouches[0]; const dx = touch.clientX - start.x, dy = touch.clientY - start.y; start = null; if (dx >= 85 && Math.abs(dy) <= 70) { const fallback = view === "day" ? "calendar" : view === "create" ? "home" : view === "calendar" || view === "graphisme" ? "month" : "home"; goBackView(fallback); } }; window.addEventListener("touchstart", onStart, { capture: true, passive: true }); window.addEventListener("touchend", onEnd, { capture: true, passive: true }); return () => { window.removeEventListener("touchstart", onStart, true); window.removeEventListener("touchend", onEnd, true); }; }, [view]);
  const closeDay = (fallback: typeof view) => { if (viewHistory.current.at(-1) === "day") viewHistory.current.pop(); setView(fallback); };
  const [assignmentsByPerson, setAssignmentsByPerson] = useState<Record<string, string[]>>({});
  const [activePersonId, setActivePersonId] = useState("");
  const dateDrag = useRef<{ personId: string; selected: boolean } | null>(null);
  const applyPersonDate = (personId: string, day: string, selected: boolean) => setAssignmentsByPerson((old) => { const current = old[personId] ?? []; const next = selected ? (current.includes(day) ? current : [...current, day].sort()) : current.filter((x) => x !== day); return { ...old, [personId]: next }; });
  const stopDateDrag = () => { dateDrag.current = null; };
  useEffect(() => {
    window.addEventListener("pointerup", stopDateDrag);
    window.addEventListener("pointercancel", stopDateDrag);
    window.addEventListener("blur", stopDateDrag);
    return () => {
      window.removeEventListener("pointerup", stopDateDrag);
      window.removeEventListener("pointercancel", stopDateDrag);
      window.removeEventListener("blur", stopDateDrag);
    };
  }, []);
  const [selectedPeople, setSelectedPeople] = useState<string[]>([]);
  const [detailDate, setDetailDate] = useState("");
  const [taskNote, setTaskNote] = useState("");
  const [deadlineAt, setDeadlineAt] = useState("");
  const [graphismeMonth, setGraphismeMonth] = useState(new Date().toISOString().slice(0, 7));
  const [selectedSlotId, setSelectedSlotId] = useState("");

  const programs = useQuery(programsQuery);
  const models = useQuery({
    queryKey: ["autonomous-service-models"],
    queryFn: async () => {
      const db = supabase as any;
      const [modelsRes, polesRes] = await Promise.all([
        db.from("autonomous_service_models").select("id,name,pole_id,archived").eq("archived", false).order("name"),
        db.from("poles").select("id,name").eq("archived", false).eq("deleted", false),
      ]);
      if (modelsRes.error || polesRes.error) throw modelsRes.error || polesRes.error;
      const activePoles = new Map((polesRes.data ?? []).map((p: any) => [p.id, p.name]));
      return (modelsRes.data ?? []).filter((model: any) => activePoles.has(model.pole_id)).map((model: any) => ({ ...model, pole_name: activePoles.get(model.pole_id) ?? "" }));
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
      return (data ?? []).filter((m: any) => !m.deleted);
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

  const activeModelIds = useMemo(() => new Set((models.data ?? []).map((model: any) => model.id)), [models.data]);
  const periodsByMonth = useMemo(() => {
    const groups = new Map<string, any[]>();
    for (const period of periods.data ?? []) {
      if (period.status === "archived" || !activeModelIds.has(period.model_id)) continue;
      const key = monthKey(period.planning_month ?? period.starts_on);
      groups.set(key, [...(groups.get(key) ?? []), period]);
    }
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [periods.data, activeModelIds]);

  const existingPeriod = useMemo(
    () => (periods.data ?? []).find((p: any) => p.status !== "archived" && activeModelIds.has(p.model_id) && p.model_id === serviceId && monthKey(p.planning_month ?? p.starts_on) === month),
    [periods.data, activeModelIds, serviceId, month],
  );
  const activePeriod = (periods.data ?? []).find((p: any) => p.id === activePeriodId && p.status !== "archived" && activeModelIds.has(p.model_id)) ?? existingPeriod;
  const allowedMembers = useMemo(() => {
    const model = (models.data ?? []).find((m: any) => m.id === (activePeriod?.model_id || serviceId));
    if (!model) return [];
    const ids = new Set((memberPoles.data ?? []).filter((x: any) => x.pole_id === model.pole_id).map((x: any) => String(x.member_id)));
    const eligible = (members.data ?? []).filter((m: any) => ids.has(String(m.id)));\n    const byName = new Map<string, any>();\n    for (const member of eligible) {\n      const key = String(member.full_name ?? "").trim().toLocaleLowerCase("fr-FR");\n      const current = byName.get(key);\n      const rank = (status: string) => status === "active" ? 0 : status === "inactive" ? 1 : status === "archived" ? 2 : 3;\n      if (!current || rank(String(member.status)) < rank(String(current.status))) byName.set(key, member);\n    }\n    return [...byName.values()];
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
  const memberIdForAssignment = (a: any) => a.member_id ?? allowedMembers.find((m: any) => m.auth_user_id === a.user_id)?.id ?? "";
  const namesFor = (slotId: string) => activeAssignmentsFor(slotId).map((a: any) => allowedMembers.find((m: any) => String(m.id) === String(memberIdForAssignment(a)))?.full_name ?? "Équipier");
  const selectedSlot = (slots.data ?? []).find((s: any) => s.id === selectedSlotId) ?? (slots.data ?? []).find((s: any) => dateKey(s.starts_at) === detailDate);
  const graphismeModel = (models.data ?? []).find((m: any) => m.name.toLowerCase() === "graphisme");

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["autonomous-service-periods"] });
    qc.invalidateQueries({ queryKey: ["autonomous-service-simple-slots"] });
    qc.invalidateQueries({ queryKey: ["autonomous-service-simple-assignments"] });
    qc.invalidateQueries({ queryKey: ["autonomous-service-month-slots"] });
  };

  const createPlanning = useMutation({
    mutationFn: async () => {
      if (!canManage) throw new Error("Seuls les responsables autorisés peuvent créer un planning.");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choisis un mois valide.");
      if (!serviceId) throw new Error("Choisis le service concerné.");
      const assignedDates = [...new Set(Object.values(assignmentsByPerson).flat())].sort();
      const assignmentCount = Object.values(assignmentsByPerson).reduce((total, dates) => total + dates.length, 0);
      if (!assignmentCount) throw new Error("Choisis au moins une personne et une date pour elle.");
      if (existingPeriod) throw new Error("Un planning existe déjà pour ce service et ce mois. Ouvre-le pour le modifier.");
      const days = assignedDates;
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
        people_needed: Object.values(assignmentsByPerson).filter((dates) => dates.includes(day)).length,
        sort_order: index,
        notes: "",
      }));
      const { data: newSlots, error: slotError } = await (supabase as any).from("autonomous_service_slots").insert(slotRows).select();
      if (slotError) throw slotError;
      const assignmentRows = (newSlots ?? []).flatMap((slot: any) => {
        const day = dateKey(slot.starts_at);
        return Object.entries(assignmentsByPerson).filter(([, dates]) => dates.includes(day)).map(([memberId]) => {
          const member = allowedMembers.find((m: any) => String(m.id) === memberId);
          return { period_id: period.id, slot_id: slot.id, member_id: memberId, user_id: member?.auth_user_id ?? null, assignment_source: "direct",
            status: "confirmed", confirmed_by: userId, confirmed_at: new Date().toISOString() };
        });
      });
      const { error: assignmentError } = await (supabase as any).from("autonomous_service_assignments").insert(assignmentRows);
      if (assignmentError) throw assignmentError;
      return period;
    },
    onSuccess: (period: any) => {
      toast.success("Planning créé et personnes prévenues.");
      setActivePeriodId(period.id);
      navigateView("calendar");
      setAssignmentsByPerson({});
      setActivePersonId("");
      setSelectedPeople([]);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });


  const syncGraphisme = useMutation({
    mutationFn: async () => {
      if (!canManage || !graphismeModel) throw new Error("Tu n'as pas les droits pour gérer le Graphisme.");
      if (!/^\d{4}-\d{2}$/.test(graphismeMonth)) throw new Error("Choisis un mois valide.");
      const first = graphismeMonth + "-01";
      const lastDay = dateKey(new Date(Number(graphismeMonth.slice(0, 4)), Number(graphismeMonth.slice(5, 7)), 0).toISOString());
      let targetPeriod = (periods.data ?? []).find((p: any) => p.model_id === graphismeModel.id && monthKey(p.planning_month ?? p.starts_on) === graphismeMonth);
      if (!targetPeriod) {
        const { data, error } = await (supabase as any).from("autonomous_service_periods").insert({
          model_id: graphismeModel.id, planning_month: first, title: "Graphisme — " + monthLabel(graphismeMonth),
          starts_on: first, ends_on: lastDay, date_config: { kind: "program_sync", month: graphismeMonth },
          objectives: [], instructions: "Programmes synchronisés depuis le Planning général.", status: "draft", created_by: userId,
        }).select().single();
        if (error) throw error;
        targetPeriod = data;
      }
      const periodIds = (periods.data ?? []).filter((p: any) => p.model_id === graphismeModel.id).map((p: any) => p.id);
      if (!periodIds.includes(targetPeriod.id)) periodIds.push(targetPeriod.id);
      const { data: oldSlots, error: slotError } = await (supabase as any).from("autonomous_service_slots").select("*").in("period_id", periodIds);
      if (slotError) throw slotError;
      const { data: oldAssignments, error: assignmentError } = await (supabase as any).from("autonomous_service_assignments").select("*").in("period_id", periodIds);
      if (assignmentError) throw assignmentError;
      const sourcePrograms = (programs.data ?? []).filter((p: any) => !p.archived);
      const currentProgramIds = new Set(sourcePrograms.map((p: any) => String(p.id)));
      for (const p of sourcePrograms) {
        const effectiveDate = p.status === "postponed" ? (p.postponed_new_start_date ?? p.start_date ?? null) : (p.start_date ?? null);
        const previous = (oldSlots ?? []).find((s: any) => s.program_id === p.id && s.program_status !== "moved");
        if (p.status === "cancelled" || p.deleted) {
          if (previous) {
            const { error } = await (supabase as any).from("autonomous_service_slots").update({ program_status: "cancelled" }).eq("id", previous.id);
            if (error) throw error;
          }
          continue;
        }
        const inMonth = !!effectiveDate && effectiveDate >= first && effectiveDate <= lastDay;
        if (!inMonth) {
          if (previous?.period_id === targetPeriod.id && effectiveDate) {
            const { error } = await (supabase as any).from("autonomous_service_slots").update({ program_status: "moved" }).eq("id", previous.id);
            if (error) throw error;
          }
          continue;
        }
        const targetSlot = (oldSlots ?? []).find((s: any) => s.program_id === p.id && s.period_id === targetPeriod.id);
        if (targetSlot) {
          const { error } = await (supabase as any).from("autonomous_service_slots").update({
            label: p.title, starts_at: new Date(effectiveDate + "T12:00:00").toISOString(),
            ends_at: new Date(effectiveDate + "T12:00:00").toISOString(), program_status: "active",
          }).eq("id", targetSlot.id);
          if (error) throw error;
        } else {
          const { data: newSlot, error } = await (supabase as any).from("autonomous_service_slots").insert({
            period_id: targetPeriod.id, label: p.title, starts_at: new Date(effectiveDate + "T12:00:00").toISOString(),
            ends_at: new Date(effectiveDate + "T12:00:00").toISOString(), people_needed: 1,
            sort_order: (oldSlots ?? []).length, notes: previous?.notes ?? "", role_label: "Programme du Planning",
            program_id: p.id, program_status: "active", deadline_at: previous?.deadline_at ?? null,
          }).select().single();
          if (error) throw error;
          if (previous) {
            const copied = (oldAssignments ?? []).filter((a: any) => a.slot_id === previous.id && a.status === "confirmed");
            if (copied.length) {
              const { error: copyError } = await (supabase as any).from("autonomous_service_assignments").insert(copied.map((a: any) => ({
                period_id: targetPeriod.id, slot_id: newSlot.id, user_id: a.user_id, member_id: a.member_id ?? null, assignment_source: "direct",
                status: "confirmed", confirmed_by: userId, confirmed_at: new Date().toISOString(),
              })));
              if (copyError) throw copyError;
            }
            const { error: movedError } = await (supabase as any).from("autonomous_service_slots").update({ program_status: "moved" }).eq("id", previous.id);
            if (movedError) throw movedError;
          }
        }
      }
      for (const slot of oldSlots ?? []) {
        if (slot.period_id === targetPeriod.id && slot.program_id && !currentProgramIds.has(String(slot.program_id))) {
          const { error } = await (supabase as any).from("autonomous_service_slots").update({ program_status: "removed" }).eq("id", slot.id);
          if (error) throw error;
        }
      }
      return targetPeriod;
    },
    onSuccess: (period: any) => {
      setActivePeriodId(period.id); setServiceId(graphismeModel.id); setMonth(graphismeMonth);
      navigateView("graphisme"); invalidate();
      toast.success("Planning Graphisme synchronisé avec les programmes du mois.");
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
          people_needed: Math.max(1, selectedPeople.length), sort_order: (slots.data ?? []).length, notes: taskNote, deadline_at: serviceName === "Graphisme" && deadlineAt ? new Date(deadlineAt).toISOString() : null,
        }).select().single();
        if (error) throw error;
        slot = data;
      } else {
        const { error } = await (supabase as any).from("autonomous_service_slots").update({
          notes: taskNote, people_needed: Math.max(1, selectedPeople.length), deadline_at: serviceName === "Graphisme" ? (deadlineAt ? new Date(deadlineAt).toISOString() : null) : null,
        }).eq("id", slot.id);
        if (error) throw error;
      }
      const current = activeAssignmentsFor(slot.id);
      const remove = current.filter((a: any) => !selectedPeople.includes(memberIdForAssignment(a)));
      for (const assignment of remove) {
        const { error } = await (supabase as any).from("autonomous_service_assignments").update({ status: "withdrawn", updated_at: new Date().toISOString() }).eq("id", assignment.id);
        if (error) throw error;
      }
      const add = selectedPeople.filter((memberId) => !current.some((a: any) => memberIdForAssignment(a) === memberId));
      if (add.length) {
        const rows = add.map((memberId) => {
          const member = allowedMembers.find((m: any) => String(m.id) === memberId);
          return { period_id: activePeriod.id, slot_id: slot.id, member_id: memberId, user_id: member?.auth_user_id ?? null, assignment_source: "direct",
            status: "confirmed", confirmed_by: userId, confirmed_at: new Date().toISOString() };
        });
        const { error } = await (supabase as any).from("autonomous_service_assignments").insert(rows);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success("Fiche de service enregistrée.");
      invalidate();
      navigateView(serviceName === "Graphisme" ? "graphisme" : "calendar");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openDay = (day: string) => {
    setSelectedSlotId("");
    setDetailDate(day);
    const slot = (slots.data ?? []).find((s: any) => dateKey(s.starts_at) === day);
    setTaskNote(slot?.notes ?? "");
    setDeadlineAt(slot?.deadline_at ? new Date(new Date(slot.deadline_at).getTime()-new Date(slot.deadline_at).getTimezoneOffset()*60000).toISOString().slice(0,16) : "");
    setSelectedPeople(slot ? activeAssignmentsFor(slot.id).map((a: any) => memberIdForAssignment(a)).filter(Boolean) : []);
    navigateView("day");
  };

  const calendarMonth = (view === "calendar" || view === "graphisme") && activePeriod ? monthKey(activePeriod.planning_month ?? activePeriod.starts_on) : month;
  // Un champ type="month" peut être vidé. Protéger les calculs pour éviter Array.from({ length: NaN }).
  const validCalendarMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(calendarMonth);
  const daysCount = validCalendarMonth ? new Date(Number(calendarMonth.slice(0, 4)), Number(calendarMonth.slice(5, 7)), 0).getDate() : 0;
  const firstOffset = validCalendarMonth ? (new Date(calendarMonth + "-01T12:00:00").getDay() + 6) % 7 : 0;
  const calendarDays = validCalendarMonth ? [...Array(firstOffset).fill(null), ...Array.from({ length: daysCount }, (_, i) => {
    const d = i + 1;
    return calendarMonth + "-" + String(d).padStart(2, "0");
  })] : [];
  const serviceName = (models.data ?? []).find((m: any) => m.id === (activePeriod?.model_id || serviceId))?.name ?? "Service";


  const openGraphismeSlot = (slot: any) => {
    setSelectedSlotId(slot.id); setDetailDate(dateKey(slot.starts_at)); setTaskNote(slot.notes ?? "");
    setSelectedPeople(activeAssignmentsFor(slot.id).map((a: any) => memberIdForAssignment(a)).filter(Boolean)); setDeadlineAt(slot.deadline_at ? new Date(new Date(slot.deadline_at).getTime()-new Date(slot.deadline_at).getTimezoneOffset()*60000).toISOString().slice(0,16) : ""); navigateView("day");
  };
  const printGraphisme = () => {
    const graphSlots = (slots.data ?? []).filter((slot: any) => !!slot.program_id).sort((a: any, b: any) => a.starts_at.localeCompare(b.starts_at));
    if (!graphSlots.length) { toast.info("Aucun programme synchronisé pour ce mois."); return; }
    const entries = graphSlots.map((slot: any) => ({
      date: dateKey(slot.starts_at),
      title: slot.label ?? "Programme",
      names: namesFor(slot.id),
      notes: slot.notes ? "Consignes : " + slot.notes : "",
      status: slot.program_status === "cancelled" ? "ANNULÉ" : slot.program_status === "moved" ? "REPORTÉ" : slot.program_status === "removed" ? "RETIRÉ" : "",
      deadline: slot.deadline_at ? new Date(slot.deadline_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "",
    }));
    const html = buildAutonomousCalendarHtml({ service: "Graphisme", month: calendarMonth, entries, documentLabel: "Planning" });
    const popup = window.open("", "_blank");
    if (!popup) { toast.error("Autorise les fenêtres pop-up pour exporter le planning."); return; }
    popup.document.open(); popup.document.write(html); popup.document.close();
  };

  const printPlanning = () => {
    const isReels = /réels|reels/i.test(serviceName);
    const entries = (slots.data ?? []).flatMap((slot: any) => {
      const date = dateKey(slot.starts_at);
      const names = namesFor(slot.id);
      const notes = slot.notes ?? "";
      // Seules les anciennes affectations de Réels de novembre 2026
      // suivent encore la règle hebdomadaire historique. Les nouvelles dates
      // restent strictement ponctuelles et ne sont jamais étendues.
      if (!isReels || calendarMonth !== "2026-11" || !names.length) return [{ date, names, notes }];
      // Pour les Réels, une affectation représente toute la semaine éditoriale,
      // du dimanche au samedi : on répète les personnes dans chaque case.
      const sunday = new Date(date + "T12:00:00");
      sunday.setDate(sunday.getDate() - sunday.getDay());
      return Array.from({ length: 7 }, (_, index) => {
        const day = new Date(sunday);
        day.setDate(sunday.getDate() + index);
        return {
          date: day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") + "-" + String(day.getDate()).padStart(2, "0"),
          names,
          notes,
        };
      });
    }).sort((a: any, b: any) => a.date.localeCompare(b.date));
    const html = buildAutonomousCalendarHtml({
      service: serviceName,
      month: calendarMonth,
      entries,
      documentLabel: "Planning",
    });
    const popup = window.open("", "_blank");
    if (!popup) { toast.error("Autorise les fenêtres pop-up pour exporter le planning."); return; }
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
  };

  return <AppShell title="Services autonomes" subtitle="Les plannings mensuels de chaque service, simplement.">
    <div>
    {view === "home" && <div className="space-y-5">
      {canManage && <div className="flex flex-wrap gap-2"><Button onClick={() => { setServiceId(""); setMonth(new Date().toISOString().slice(0, 7)); navigateView("create"); }} className="w-full sm:w-auto">+ Créer planning</Button></div>}
      <Card><CardHeader><CardTitle>Planning</CardTitle></CardHeader><CardContent className="space-y-2">
        {periodsByMonth.length === 0 ? <EmptyState title="Aucun planning créé" description="Les mois avec des plannings apparaîtront ici."/> :
          periodsByMonth.map(([monthKeyValue, monthPeriods]) => <button key={monthKeyValue} onClick={() => { setSelectedMonth(monthKeyValue); navigateView("month"); }} className="flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left hover:bg-muted/40">
            <b className="capitalize">{monthLabel(monthKeyValue)}</b><span className="text-sm text-primary">Voir les services ({monthPeriods.length}) →</span>
          </button>)}
      </CardContent></Card>
    </div>}
    {view === "month" && <div className="space-y-4">
      <Button variant="ghost" onClick={() => goBackView("home")}>← Tous les mois</Button>
      <Card><CardHeader><CardTitle className="capitalize">{monthLabel(selectedMonth)}</CardTitle><p className="text-sm text-muted-foreground">Choisis le service à consulter.</p></CardHeader><CardContent className="space-y-2">
        {(periodsByMonth.find(([key]) => key === selectedMonth)?.[1] ?? []).map((p: any) => <button key={p.id} onClick={() => { setActivePeriodId(p.id); setServiceId(p.model_id); setMonth(selectedMonth); const isGraphisme = (models.data ?? []).some((m: any) => m.id === p.model_id && m.name.toLowerCase() === "graphisme"); if (isGraphisme) { setGraphismeMonth(selectedMonth); navigateView("graphisme"); } else navigateView("calendar"); }} className="flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left hover:bg-muted/40">
          <b>{(models.data ?? []).find((m: any) => m.id === p.model_id)?.name ?? "Service"}</b><span className="text-sm text-primary">Ouvrir →</span>
        </button>)}
      </CardContent></Card>
    </div>}


    {view === "graphisme" && <div className="space-y-4">
      <Button variant="ghost" onClick={() => goBackView("month")}>← Services autonomes</Button>
      <Card><CardHeader><CardTitle>Planning Graphisme</CardTitle><p className="text-sm text-muted-foreground">Les programmes du Planning général sont récupérés automatiquement. Les affectations et consignes sont conservées lors des reports.</p></CardHeader><CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2"><div className="min-w-40 flex-1"><Label>Mois à organiser</Label><Input type="month" value={graphismeMonth} onChange={e => { const value = e.target.value; setGraphismeMonth(value); const existing = (periods.data ?? []).find((p: any) => p.model_id === graphismeModel?.id && monthKey(p.planning_month ?? p.starts_on) === value); setActivePeriodId(existing?.id ?? ""); if (graphismeModel) setServiceId(graphismeModel.id); }}/></div><Button disabled={!canManage || syncGraphisme.isPending || programs.isLoading} onClick={() => syncGraphisme.mutate()}>{syncGraphisme.isPending ? "Synchronisation…" : "Actualiser depuis Planning"}</Button></div>
        {activePeriod && serviceId === graphismeModel?.id && monthKey(activePeriod.planning_month ?? activePeriod.starts_on) === graphismeMonth ? <>
          <div className="flex flex-wrap items-center justify-between gap-2"><div><b className="capitalize">{monthLabel(graphismeMonth)}</b><p className="text-xs text-muted-foreground">{(slots.data ?? []).filter((s: any) => s.program_id && s.program_status === "active").length} programme(s) à traiter</p></div><Button variant="outline" onClick={printGraphisme}>Exporter le PDF ICC</Button></div>
          <div className="space-y-2">{(slots.data ?? []).filter((s: any) => !!s.program_id).sort((a: any,b: any) => a.starts_at.localeCompare(b.starts_at)).map((slot: any) => <button key={slot.id} onClick={() => openGraphismeSlot(slot)} className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-left hover:bg-muted/40"><div className="min-w-0 flex-1"><b className="block">{slot.label}</b><span className="text-xs text-muted-foreground">{prettyDate(dateKey(slot.starts_at))}</span>{slot.notes ? <span className="mt-1 block truncate text-xs text-muted-foreground">{slot.notes}</span> : null}{slot.deadline_at ? <span className="mt-1 block text-xs font-medium text-icc-violet">Deadline : {new Date(slot.deadline_at).toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"})}</span> : null}</div><div className="flex flex-wrap items-center gap-2">{namesFor(slot.id).map((name: string) => <span key={name} className="rounded-full bg-primary/10 px-2 py-1 text-xs">{name}</span>)}<span className={"rounded-full px-2 py-1 text-xs " + (slot.program_status === "cancelled" ? "bg-red-100 text-red-800" : slot.program_status === "moved" ? "bg-blue-100 text-blue-800" : "bg-green-100 text-green-800")}>{slot.program_status === "cancelled" ? "Annulé" : slot.program_status === "moved" ? "Reporté" : slot.program_status === "removed" ? "Retiré" : namesFor(slot.id).length ? "Attribué" : "À attribuer"}</span></div></button>)}{!(slots.data ?? []).some((s: any) => s.program_id) && <EmptyState title="Aucun programme synchronisé" description="Actualise le planning pour récupérer les programmes du mois."/>}</div>
        </> : <EmptyState title="Choisis le mois puis actualise" description="Les programmes seront importés depuis le Planning général, sans ressaisie."/>}
      </CardContent></Card>
    </div>}

    {view === "create" && <div className="space-y-4">
      <Button variant="ghost" onClick={() => goBackView("home")}>← Retour</Button>
      <Card><CardHeader><CardTitle>Créer un planning</CardTitle></CardHeader><CardContent className="space-y-4">
        <div><Label>Mois à planifier</Label><div className="mt-1 flex items-center gap-2"><Button type="button" size="icon" variant="outline" aria-label="Mois précédent" onClick={() => { const next = shiftMonth(month, -1); setMonth(next); setGraphismeMonth(next); setAssignmentsByPerson({}); setActivePersonId(""); }}>←</Button><Input aria-label="Mois du planning" type="month" value={month} onChange={(e) => { setMonth(e.target.value); setGraphismeMonth(e.target.value); setAssignmentsByPerson({}); setActivePersonId(""); }}/><Button type="button" size="icon" variant="outline" aria-label="Mois suivant" onClick={() => { const next = shiftMonth(month, 1); setMonth(next); setGraphismeMonth(next); setSelectedDates([]); }}>→</Button></div><p className="mt-1 text-xs text-muted-foreground">Tu peux préparer n’importe quel mois à venir, y compris toute l’année 2027 et au-delà.</p></div>
        <div><Label>Service concerné</Label><select className="mt-1 h-10 w-full rounded-md border bg-background px-3" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setAssignmentsByPerson({}); setActivePersonId(""); }}><option value="">Choisir un service…</option>{(models.data ?? []).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
        {serviceId && graphismeModel?.id === serviceId ? <div className="space-y-3 rounded-lg border p-3"><p className="text-sm text-muted-foreground">Le Graphisme récupère automatiquement les programmes du Planning général pour le mois choisi. Tu pourras ensuite répartir les réalisations entre les personnes et ajouter les consignes.</p>{existingPeriod && <p className="text-sm text-muted-foreground">Un planning Graphisme existe déjà pour ce mois : l’actualisation le mettra à jour sans effacer les affectations ni les consignes.</p>}<Button disabled={!canManage || syncGraphisme.isPending || programs.isLoading} onClick={() => { setGraphismeMonth(month); syncGraphisme.mutate(); }}>{syncGraphisme.isPending ? "Synchronisation…" : existingPeriod ? "Actualiser le planning Graphisme" : "Créer le planning Graphisme"}</Button></div> : existingPeriod ? <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><b>Un planning existe déjà pour ce service et ce mois.</b><p className="mt-1">Tu peux l'ouvrir pour le consulter ou le modifier.</p><Button className="mt-3" onClick={() => { setActivePeriodId(existingPeriod.id); navigateView("calendar"); }}>Ouvrir le planning existant</Button></div> : serviceId && <>
          <div className="space-y-3 rounded-lg border p-3">
            <div><Label>1. Choisis une personne</Label><p className="mt-1 text-xs text-muted-foreground">Membres du pôle : {(models.data ?? []).find((m: any) => m.id === serviceId)?.pole_name || "—"}. Les personnes proposées proviennent uniquement de ce pôle.</p></div>
            <div className="flex flex-wrap gap-2">{allowedMembers.map((m: any) => { const count = (assignmentsByPerson[String(m.id)] ?? []).length; const active = activePersonId === String(m.id); return <button type="button" key={m.id} disabled={m.status !== "active" && !count} onClick={() => setActivePersonId(String(m.id))} className={"rounded-lg border px-3 py-2 text-left text-sm " + (active ? "border-primary bg-primary text-primary-foreground" : count ? "border-emerald-300 bg-emerald-50 text-emerald-950" : "bg-background hover:bg-muted")}>{m.full_name}<span className="ml-2 text-xs opacity-80">{count ? `${count} date(s)` : ""}{!m.auth_user_id ? " · Sans compte" : ""}{m.status !== "active" ? " · Inactif" : ""}</span></button>; })}{allowedMembers.length === 0 && <p className="text-sm text-muted-foreground">Aucun membre actif associé à ce service.</p>}</div>
            {activePersonId && <div><div className="mb-2 flex items-center justify-between"><Label>2. Sélectionne les dates de cette personne</Label><span className="text-xs text-muted-foreground">{(assignmentsByPerson[activePersonId] ?? []).length} date(s)</span></div>
              <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">{["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
              {validCalendarMonth ? <div className="grid grid-cols-7 gap-1 select-none" onPointerDown={(e) => {
                const cell = (e.target as HTMLElement).closest("button[data-planning-day]") as HTMLButtonElement | null;
                if (!cell || e.button !== 0) return;
                const day = cell.dataset.planningDay;
                if (!day) return;
                const chosen = (assignmentsByPerson[activePersonId] ?? []).includes(day);
                dateDrag.current = { personId: activePersonId, selected: !chosen };
                applyPersonDate(activePersonId, day, !chosen);
                e.preventDefault();
              }} onPointerMove={(e) => {
                if (!dateDrag.current || (e.buttons & 1) !== 1) return;
                const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest("button[data-planning-day]") as HTMLButtonElement | null;
                const day = cell?.dataset.planningDay;
                if (day) applyPersonDate(dateDrag.current.personId, day, dateDrag.current.selected);
              }}>{calendarDays.map((day: any, i: number) => { const chosen = (assignmentsByPerson[activePersonId] ?? []).includes(day); const assigned = allowedMembers.filter((m: any) => (assignmentsByPerson[String(m.id)] ?? []).includes(day)); const initials = (name: string) => name.trim().split(/\\s+/).filter(Boolean).map((part: string) => part[0]).slice(0, 2).join("").toUpperCase(); const names = assigned.map((m: any) => m.full_name).join(", "); return day ? <button type="button" key={day} data-planning-day={day} title={assigned.length ? day + " : " + names : day} className={"min-h-12 touch-none rounded-lg border p-1 text-sm " + (chosen ? "border-primary bg-primary text-primary-foreground" : assigned.length ? "border-slate-400 bg-slate-200 text-slate-900 hover:bg-slate-300 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" : isWeekendDay(day) ? "border-emerald-200 bg-emerald-50 text-emerald-950 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100" : "bg-background hover:bg-muted")}>{Number(day.slice(-2))}{assigned.length > 0 && <span className={"mt-1 flex flex-wrap justify-center gap-0.5 " + (chosen ? "text-primary-foreground" : "")}>{assigned.map((m: any) => <span key={m.id} className={"rounded px-1 text-[9px] font-semibold " + (chosen ? "bg-primary-foreground/20" : "bg-slate-300 dark:bg-slate-700")}>{initials(m.full_name)}</span>)}</span>}</button> : <div key={"blank" + i}/>; })}</div> : <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Choisis un mois pour afficher son calendrier.</p>}
            </div>}
            <div className="border-t pt-3"><Label>Récapitulatif des affectations</Label><div className="mt-2 space-y-2">{allowedMembers.filter((m: any) => (assignmentsByPerson[String(m.id)] ?? []).length).map((m: any) => <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2 text-sm"><b>{m.full_name}</b><span>{(assignmentsByPerson[String(m.id)] ?? []).sort().map((d: string) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" })).join(" · ")}</span></div>)}{!Object.values(assignmentsByPerson).some((dates) => dates.length) && <p className="text-xs text-muted-foreground">Aucune date affectée pour le moment.</p>}</div></div>
          </div>
          <Button disabled={!validCalendarMonth || createPlanning.isPending || !Object.values(assignmentsByPerson).some((dates) => dates.length)} onClick={() => createPlanning.mutate()}>{createPlanning.isPending ? "Enregistrement…" : "Enregistrer le planning"}</Button>
        </>}
      </CardContent></Card>
    </div>}

    {view === "calendar" && activePeriod && <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><Button variant="ghost" onClick={() => goBackView("month")}>← Plannings</Button><Button variant="outline" onClick={printPlanning}>Exporter / Imprimer</Button></div>
      <Card><CardHeader><CardTitle>{serviceName}</CardTitle><p className="text-sm text-muted-foreground">{monthLabel(calendarMonth)}</p></CardHeader><CardContent>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">{["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
        <div className="grid grid-cols-7 gap-1">{calendarDays.map((day: any, i: number) => {
          if (!day) return <div key={"blank" + i}/>;
          const slot = (slots.data ?? []).find((s: any) => dateKey(s.starts_at) === day);
          const names = slot ? namesFor(slot.id) : [];
          return <button key={day} onClick={() => openDay(day)} className={"min-h-20 rounded-lg border p-1 text-left align-top hover:border-primary " + (isWeekendDay(day) ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40" : slot ? "bg-primary/5" : "bg-background")}>
            <span className="block text-xs font-semibold">{Number(day.slice(-2))}</span>
            {names.slice(0, 2).map((n: string) => <span key={n} className="mt-1 block truncate rounded bg-primary/10 px-1 py-0.5 text-[10px]">{n}</span>)}
            {names.length > 2 && <span className="text-[10px] text-muted-foreground">+{names.length - 2}</span>}
          </button>;
        })}</div>
      </CardContent></Card>
    </div>}

    {view === "day" && activePeriod && <div className="space-y-4">
      <Button variant="ghost" onClick={() => goBackView(serviceName === "Graphisme" ? "graphisme" : "calendar")}>← Retour au calendrier</Button>
      <Card><CardHeader><CardTitle>{selectedSlot?.program_id ? selectedSlot.label : prettyDate(detailDate)}</CardTitle><p className="text-sm text-muted-foreground">{selectedSlot?.program_id ? prettyDate(detailDate) + " · Graphisme" : serviceName}</p></CardHeader><CardContent className="space-y-4">
        <div><Label>Personnes de service</Label><div className="mt-2 max-h-72 space-y-2 overflow-auto rounded-lg border p-3">{allowedMembers.map((m: any) => <label key={m.id} className={"flex items-center gap-3 py-1 text-sm " + (m.status === "active" ? "" : "text-muted-foreground")}><input type="checkbox" disabled={!canManage || (m.status !== "active" && !selectedPeople.includes(String(m.id)))} checked={selectedPeople.includes(String(m.id))} onChange={(e) => setSelectedPeople((old) => e.target.checked ? [...old, String(m.id)] : old.filter((x) => x !== String(m.id)))}/>{m.full_name}{!m.auth_user_id ? <Badge variant="outline">Sans compte</Badge> : null}{m.status === "archived" ? <Badge variant="secondary" className="text-muted-foreground">Archivé</Badge> : m.status !== "active" ? <Badge variant="secondary" className="text-muted-foreground">Inactif</Badge> : null}</label>)}</div></div>
        {serviceName === "Graphisme" && selectedSlot?.program_id ? <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-3"><Label>Date limite de livraison</Label><Input type="datetime-local" value={deadlineAt} onChange={e=>setDeadlineAt(e.target.value)} className="mt-2"/><p className="mt-1 text-xs text-muted-foreground">Le rappel Graphisme sera envoyé à l’approche de cette deadline. La notification initiale, elle, renvoie directement au programme concerné.</p></div> : null}<div><Label>Consignes et tâches à effectuer</Label><Textarea value={taskNote} onChange={(e) => setTaskNote(e.target.value)} placeholder="Décris précisément ce que la ou les personnes doivent faire…" rows={4}/></div>
        <div className="flex flex-wrap gap-2"><Button disabled={!canManage || saveDay.isPending} onClick={() => saveDay.mutate()}>{saveDay.isPending ? "Enregistrement…" : "Enregistrer"}</Button><Button variant="outline" onClick={() => closeDay(serviceName === "Graphisme" ? "graphisme" : "calendar")}>Annuler</Button></div>
        <div className="border-t pt-4">
          <div className="mb-3 flex items-center justify-between"><div><h3 className="font-semibold">Historique des modifications</h3><p className="text-xs text-muted-foreground">Les anciennes affectations restent conservées, même après retrait.</p></div><span className="text-xs text-muted-foreground">{(changeLog.data ?? []).filter((entry: any) => entry.slot_id === selectedSlot?.id).length} action(s)</span></div>
          {(changeLog.data ?? []).filter((entry: any) => entry.slot_id === selectedSlot?.id).length === 0 ? <p className="text-sm text-muted-foreground">Aucune modification enregistrée pour cette date.</p> :
            <ol className="space-y-3">{(changeLog.data ?? []).filter((entry: any) => entry.slot_id === selectedSlot?.id).map((entry: any) => {
              const personId = entry.after_data?.member_id ?? entry.before_data?.member_id;
              const personUserId = entry.after_data?.user_id ?? entry.before_data?.user_id;
              const person = (members.data ?? []).find((m: any) => (personId && String(m.id) === String(personId)) || (personUserId && m.auth_user_id === personUserId))?.full_name ?? "Personne";
              const actor = (members.data ?? []).find((m: any) => m.auth_user_id === entry.actor_id)?.full_name ?? "Membre de l'équipe";
              const action = entry.action === "person_added" ? "a ajouté" : entry.action === "person_removed" ? "a retiré" : entry.action === "instructions_updated" ? "a modifié les consignes" : "a modifié l'affectation";
              return <li key={entry.id} className="rounded-lg bg-muted/40 px-3 py-2 text-sm"><div><b>{actor}</b> {action}{entry.action.startsWith("person_") ? <> <b>{person}</b></> : null}</div><div className="mt-1 text-xs text-muted-foreground">{new Date(entry.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</div></li>;
            })}</ol>}
        </div>
      </CardContent></Card>
    </div>}
    </div>
  </AppShell>;
}
