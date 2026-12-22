import { programError } from "@/lib/program-errors";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, CalendarClock, CalendarDays, History, Trash2, Ban } from "lucide-react";
import { toast } from "sonner";
import { Field, newId } from "@/components/admin/form-kit";
import { useCurrentRole } from "@/hooks/useAuth";
import { RecurrenceFields } from "@/components/programs/RecurrenceFields";
import { recurrenceDates, type RecurrenceRule } from "@/lib/recurrence";
import {
  canonicalProgramRecurrence,
  PROGRAM_EDITOR_AUDIENCE_OPTIONS,
  PROGRAM_EDITOR_FORMAT_OPTIONS,
  PROGRAM_EDITOR_TYPE_OPTIONS,
} from "@/lib/programLabels";
import { supabase } from "@/integrations/supabase/client";
import {
  polesQuery,
  programsQuery,
  logAction,
  type ProgramWithDetails,
} from "@/lib/icc";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ProgramServiceSlotsEditor,
  type ServiceSlotDraft,
} from "@/components/admin/ProgramServiceSlotsEditor";

const RECURRENCES = [
  ["ponctuel", "Ponctuel"],
  ["hebdo", "Hebdomadaire"],
  ["1_semaine_sur_2", "Une semaine sur 2"],
  ["bimensuel", "Bimensuel"],
  ["mensuel", "Mensuel"],
  ["trimestriel", "Trimestriel"],
  ["annuel", "Annuel"],
];
type PoleDraft = { selected: boolean };
type Draft = {
  id: string | null;
  creation_key: string;
  title: string;
  description: string;
  program_type: string;
  start_date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  location: string;
  status: string;
  importance: string;
  format: string;
  recurrence: string;
  recurrence_until: string;
  recurrence_rule: RecurrenceRule & { source_program_id?: string };
  audience: string;
  onsite: string;
  travel: string;
  invite_members: string;
  resource_link: string;
  general_note: string;
  poles: Record<string, PoleDraft>;
  detailed_scheduling: boolean;
  serviceSlots: ServiceSlotDraft[];
};
const emptyDraft = (): Draft => ({
  id: null,
  creation_key: crypto.randomUUID(),
  title: "",
  description: "",
  program_type: "Église",
  start_date: "",
  start_time: "",
  end_date: "",
  end_time: "",
  location: "",
  status: "unconfirmed",
  importance: "normal",
  format: "Présentiel",
  recurrence: "ponctuel",
  recurrence_until: "",
  recurrence_rule: {},
  audience: "ICC",
  onsite: "",
  travel: "",
  invite_members: "",
  resource_link: "",
  general_note: "",
  poles: {},
  detailed_scheduling: false,
  serviceSlots: [],
});
const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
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
const shiftDate = (value: string | null | undefined, days: number) => {
  if (!value) return value ?? null;
  const d = new Date(`${value}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dateRange = (start: string, end: string) => {
  const out: string[] = [];
  if (!start) return out;
  let d = new Date(`${start}T12:00:00`),
    last = new Date(`${end || start}T12:00:00`);
  while (d <= last) {
    out.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() + 1);
  }
  return out;
};

export function AdminProgrammes({ openNewOnMount = false }: { openNewOnMount?: boolean }) {
  const programs = useQuery(programsQuery),
    poles = useQuery(polesQuery);
  const qc = useQueryClient();
  const { member: actor } = useCurrentRole();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [programPeriod, setProgramPeriod] = useState<"past" | "today" | "upcoming">("today");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [postponeProgram, setPostponeProgram] = useState<ProgramWithDetails | null>(null);
  const [postponeDate, setPostponeDate] = useState("");
  useEffect(() => {
    if (openNewOnMount) {
      setDraft(emptyDraft());
      setPendingFiles([]);
    }
  }, [openNewOnMount]);
  const activePrograms = useMemo(
    () => (programs.data ?? []).filter((p) => !p.archived && !p.deleted),
    [programs.data],
  );
  const today = todayIso();
  const programsByPeriod = useMemo(() => {
    const past = activePrograms.filter((p) => (p.end_date || p.start_date || "") < today);
    const todayPrograms = activePrograms.filter((p) => {
      const start = p.start_date || "";
      const end = p.end_date || start;
      return start <= today && end >= today;
    });
    const upcoming = activePrograms.filter((p) => (p.start_date || "") > today);
    const byDateAndTime = (a: ProgramWithDetails, b: ProgramWithDetails) =>
      (a.start_date || "").localeCompare(b.start_date || "") ||
      (a.start_time || "99:99").localeCompare(b.start_time || "99:99") ||
      a.title.localeCompare(b.title, "fr");
    const pastByDate = (a: ProgramWithDetails, b: ProgramWithDetails) =>
      (b.start_date || "").localeCompare(a.start_date || "") ||
      (a.start_time || "99:99").localeCompare(b.start_time || "99:99") ||
      a.title.localeCompare(b.title, "fr");
    return { past: [...past].sort(pastByDate), today: todayPrograms.sort(byDateAndTime), upcoming: upcoming.sort(byDateAndTime) };
  }, [activePrograms, today]);
  const visiblePrograms = programsByPeriod[programPeriod];
  const activePoles = useMemo(() => (poles.data ?? []).filter((p) => !p.archived), [poles.data]);
  async function edit(p: ProgramWithDetails) {
    const map: Record<string, PoleDraft> = {};
    p.assignments.forEach((a) => {
      if (activePoles.some((pole) => pole.id === a.pole_id)) map[a.pole_id] = { selected: true };
    });
    setPendingFiles([]);
    const t = supabase as any;
    const dayRes = await t.from("program_days").select("id,service_date").eq("program_id", p.id);
    const slotRes = await t
      .from("program_service_slots")
      .select("*")
      .eq("program_id", p.id)
      .order("position");
    if (dayRes.error || slotRes.error) {
      toast.error("Impossible de charger les créneaux.");
      return;
    }
    const dayMap = new Map((dayRes.data ?? []).map((d: any) => [d.id, d.service_date]));
    const serviceSlots: ServiceSlotDraft[] = (slotRes.data ?? []).map((s: any) => ({
      key: s.id,
      service_date: s.actual_start_date ?? dayMap.get(s.program_day_id) ?? p.start_date ?? "",
      label: s.label ?? "",
      start_time: s.start_time ?? "",
      end_time: s.end_time ?? "",
    }));
    setDraft({
      id: p.id,
      creation_key: (p as any).creation_key ?? crypto.randomUUID(),
      title: p.title,
      description: p.description ?? "",
      program_type: p.program_type ?? "Église",
      start_date: p.start_date ?? "",
      start_time: p.start_time ?? "",
      end_date: p.end_date ?? "",
      end_time: p.end_time ?? "",
      location: p.location ?? "",
      status: p.status,
      importance: p.importance ?? "normal",
      format: p.format ?? "Présentiel",
      recurrence: p.recurrence ?? "ponctuel",
      recurrence_until: p.recurrence_until ?? "",
      recurrence_rule: (p.recurrence_rule as any) ?? {},
      audience: p.audience ?? "ICC",
      onsite: p.onsite ?? "",
      travel: p.travel ?? "",
      invite_members: p.invite_members ?? "",
      resource_link: p.resource_link ?? "",
      general_note: p.general_note ?? "",
      poles: map,
      detailed_scheduling: (p as any).detailed_scheduling ?? serviceSlots.length > 0,
      serviceSlots,
    });
  }
  async function uploadFiles(programId: string) {
    if (!pendingFiles.length) return;
    for (const file of pendingFiles) {
      if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} dépasse 25 Mo.`);
      const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
      const path = `programs/${programId}/${crypto.randomUUID()}-${safe}`;
      const { error } = await supabase.storage.from("icc-files").upload(path, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type || undefined,
      });
      if (error) throw new Error(`Envoi de ${file.name} impossible : ${error.message}`);
      const { data } = supabase.storage.from("icc-files").getPublicUrl(path);
      const ins = await supabase.from("program_documents").insert({
        program_id: programId,
        title: file.name,
        url: data.publicUrl,
        kind: file.type || "fichier",
      });
      if (ins.error) throw new Error(`Fichier envoyé mais non enregistré : ${ins.error.message}`);
    }
  }
  const save = useMutation({
    mutationFn: async (v: Draft) => {
      if (!v.title.trim()) throw new Error("Le titre est obligatoire.");
      const dates = v.recurrence_rule.source_program_id
        ? [v.start_date]
        : recurrenceDates(
            v.start_date,
            v.recurrence_until,
            canonicalProgramRecurrence(v.recurrence),
            v.recurrence_rule,
          );
      if (!v.start_date) throw new Error("La date du programme est obligatoire.");
      if (v.detailed_scheduling && !v.serviceSlots.length)
        throw new Error("Ajoute au moins un créneau de service.");
      if (
        v.detailed_scheduling &&
        v.serviceSlots.some(
          (s) => !s.service_date || !s.start_time || !s.end_time || s.start_time === s.end_time,
        )
      )
        throw new Error("Chaque créneau doit avoir une date, une heure de début et une heure de fin différentes. Un créneau peut se terminer après minuit.");
      const selectedPoles = { ...v.poles };
      const targetPoles = Object.entries(selectedPoles).filter(([, x]) => x.selected).map(([id]) => id);
      const check = await (supabase as any).rpc("check_program_write_access", { p_program_id: v.id ?? null, p_poles: targetPoles, p_generate: dates.length > 1 });
      if (check.error) throw check.error;
      let id = v.id ?? newId("p");
      let isNewProgram = !v.id;
      const payload = {
        creation_key: v.creation_key,
        title: v.title.trim(),
        description: v.description.trim() || null,
        program_type: v.program_type || null,        start_date: v.start_date || null,
        start_time: v.start_time || null,
        end_date: v.end_date || null,
        end_time: v.end_time || null,
        response_deadline: null,
        response_deadline_offset_value: null,
        response_deadline_offset_unit: null,
        response_deadline_anchor: null,
        response_deadline_at: null,
        location: v.location.trim() || null,
        status: v.status,
        importance: v.importance,
        format: v.format || null,
        recurrence: v.recurrence || null,
        recurrence_until: v.recurrence === "ponctuel" ? null : v.recurrence_until || null,
        recurrence_rule: v.recurrence_rule,
        audience: v.audience || null,
        onsite: v.onsite.trim() || null,
        travel: v.travel.trim() || null,
        invite_members: v.invite_members.trim() || null,
        resource_link: v.resource_link.trim() || null,
        general_note: v.general_note.trim() || null,
        detailed_scheduling: v.detailed_scheduling,
        slot_selection_mode: "organizer",
      };
      const table = (supabase as any).from("programs");
      if (v.id) {
        const r = await table.update(payload).eq("id", id);
        if (r.error) throw new Error(r.error.message);
      } else {
        const existing = await table.select("id").eq("creation_key", v.creation_key).maybeSingle();
        if (existing.error) throw new Error(existing.error.message);
        if (existing.data?.id) {
          id = existing.data.id;
          isNewProgram = false;
          const r = await table.update(payload).eq("id", id);
          if (r.error) throw new Error(r.error.message);
        } else {
          const r = await table.insert({ id, ...payload });
          if (r.error) throw new Error(r.error.message);
        }
      }
      const db = supabase as any;
      const { data: existingAssignments, error: existingAssignmentsError } = await db
        .from("program_assignments")
        .select("id,pole_id,tasks,is_active")
        .eq("program_id", id);
      if (existingAssignmentsError) throw existingAssignmentsError;
      const existingByPole = new Map((existingAssignments ?? []).map((a: any) => [a.pole_id, a]));
      const selectedPoleEntries = Object.entries(selectedPoles).filter(([, value]) => value.selected);
      for (const [poleId, poleDraft] of selectedPoleEntries) {
        const previous: any = existingByPole.get(poleId);
        if (previous) {
          const { error } = await db.from("program_assignments").update({ is_active: true }).eq("id", previous.id);
          if (error) throw error;
          if (previous.is_active === false) await logAction({ action: "service_reactive_programme", entity: "program", entityId: id, detail: activePoles.find((p) => p.id === poleId)?.name ?? "Service", actorName: actor?.full_name });
        } else {
          const { error } = await db.from("program_assignments").insert({ program_id: id, pole_id: poleId, is_active: true });
          if (error) throw error;
          await logAction({ action: "service_ajoute_programme", entity: "program", entityId: id, detail: activePoles.find((p) => p.id === poleId)?.name ?? "Service", actorName: actor?.full_name });
        }
      }
      const selectedIds = new Set(selectedPoleEntries.map(([poleId]) => poleId));
      for (const previous of existingAssignments ?? []) {
        if (!selectedIds.has(previous.pole_id) && previous.is_active !== false) {
          const { error } = await db.from("program_assignments").update({ is_active: false }).eq("id", previous.id);
          if (error) throw error;
          await logAction({ action: "service_retire_programme", entity: "program", entityId: id, detail: activePoles.find((p) => p.id === previous.pole_id)?.name ?? "Service", actorName: actor?.full_name });
        }
      }
      // Keep existing days and slots so previous member-slot history is preserved.
      if (v.detailed_scheduling && isNewProgram) {
        // A slot after midnight can still belong to the logical service day that began the previous evening.
        // For a single overnight program, normalize early-morning slots on end_date back to start_date.
        const nextDate = (date: string) => {
          const d = new Date(`${date}T12:00:00`);
          d.setDate(d.getDate() + 1);
          return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
        };
        const isSingleOvernight = Boolean(v.start_date && v.end_date && v.end_date === nextDate(v.start_date) && v.start_time && v.end_time && v.end_time <= v.start_time);
        const logicalServiceDate = (slot: (typeof v.serviceSlots)[number]) =>
          isSingleOvernight && slot.service_date === v.end_date && slot.start_time < v.start_time
            ? v.start_date
            : slot.service_date;
        const dates = [...new Set(v.serviceSlots.map(logicalServiceDate))];
        const dayIns = await db
          .from("program_days")
          .insert(
            dates.map((service_date) => ({
              program_id: id,
              service_date,
              start_time: service_date === v.start_date ? (v.start_time || null) : (v.serviceSlots.filter((s) => logicalServiceDate(s) === service_date).map((s) => s.start_time).sort()[0] ?? null),
              end_time: service_date === v.start_date && isSingleOvernight ? (v.end_time || null) : (v.serviceSlots.filter((s) => logicalServiceDate(s) === service_date).map((s) => s.end_time).sort().slice(-1)[0] ?? null),
            })),
          )
          .select("id,service_date");
        if (dayIns.error) throw dayIns.error;
        const dayByDate = new Map((dayIns.data ?? []).map((d: any) => [d.service_date, d.id]));
        const slotRows = v.serviceSlots.map((s, position) => ({
          program_id: id,
          program_day_id: dayByDate.get(logicalServiceDate(s)),
          assignment_id: null,
          label: null,
          start_time: s.start_time,
          end_time: s.end_time,
          actual_start_date: s.service_date,
          actual_end_date: (() => { const d = new Date(`${s.service_date}T12:00:00`); if (s.end_time <= s.start_time) d.setDate(d.getDate() + 1); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); })(),
          position,
        }));
        const slotIns = await db
          .from("program_service_slots")
          .insert(slotRows)
          .select("id,position");
        if (slotIns.error) throw slotIns.error;
      }

      await uploadFiles(id);
      if (dates.length > 1) {
        const generated = await (supabase as any).rpc("generate_program_occurrences", {
          p_program_id: id,
          p_dates: dates,
        });
        if (generated.error) throw generated.error;
      }
      await logAction({
        action: isNewProgram ? "programme_cree" : "programme_modifie",
        entity: "program",
        entityId: id,
        detail: v.title,
        actorName: actor?.full_name,
      });
    },
    onSuccess: () => {
      toast.success(
        pendingFiles.length ? "Programme et fichiers enregistrés" : "Programme enregistré",
      );
      setPendingFiles([]);
      setDraft(null);
      qc.invalidateQueries({ queryKey: ["programs"] });
      qc.invalidateQueries({ queryKey: ["program-documents"] });
    },
    onError: (e: Error) =>
      toast.error(
        `Enregistrement interrompu : ${programError(e)}`,
      ),
  });
  const postpone = useMutation({
    mutationFn: async () => {
      if (!postponeProgram || !postponeDate) throw new Error("Choisis la nouvelle date du programme.");
      const oldDate = postponeProgram.start_date;
      if (!oldDate) throw new Error("Le programme n’a pas de date de départ.");
      const oldStart = new Date(`${oldDate}T12:00:00`);
      const newStart = new Date(`${postponeDate}T12:00:00`);
      const days = Math.round((newStart.getTime() - oldStart.getTime()) / 86400000);
      if (!days) throw new Error("Choisis une date différente.");
      const db = supabase as any;
      const nextEnd = shiftDate(postponeProgram.end_date || oldDate, days);
      const { error } = await db.from("programs").update({
        start_date: postponeDate,
        end_date: nextEnd,
        status: "postponed",
      }).eq("id", postponeProgram.id);
      if (error) throw error;
      const daysRes = await db.from("program_days").select("id,service_date").eq("program_id", postponeProgram.id);
      if (daysRes.error) throw daysRes.error;
      for (const day of daysRes.data ?? []) {
        const { error: dayError } = await db.from("program_days").update({ service_date: shiftDate(day.service_date, days) }).eq("id", day.id);
        if (dayError) throw dayError;
      }
      const slotsRes = await db.from("program_service_slots").select("id,actual_start_date,actual_end_date").eq("program_id", postponeProgram.id);
      if (slotsRes.error) throw slotsRes.error;
      for (const slot of slotsRes.data ?? []) {
        const { error: slotError } = await db.from("program_service_slots").update({
          actual_start_date: shiftDate(slot.actual_start_date, days),
          actual_end_date: shiftDate(slot.actual_end_date, days),
        }).eq("id", slot.id);
        if (slotError) throw slotError;
      }
      await logAction({ action: "programme reporte", entity: "program", entityId: postponeProgram.id, detail: `${oldDate} → ${postponeDate}`, actorName: actor?.full_name });
    },
    onSuccess: () => {
      toast.success("Programme reporté. Les créneaux et les affectations sont conservés.");
      setPostponeProgram(null);
      setPostponeDate("");
      qc.invalidateQueries({ queryKey: ["programs"] });
    },
    onError: (e: Error) => toast.error(programError(e)),
  });
  const cancelProgram = useMutation({
    mutationFn: async (p: ProgramWithDetails) => {
      const { error } = await (supabase as any).from("programs").update({ status: "cancelled" }).eq("id", p.id);
      if (error) throw error;
      await logAction({ action: "programme_annule", entity: "program", entityId: p.id, detail: p.title, actorName: actor?.full_name });
    },
    onSuccess: () => { toast.success("Programme annulé. Sa fiche et son historique sont conservés."); qc.invalidateQueries({ queryKey: ["programs"] }); },
    onError: (e: Error) => toast.error(programError(e)),
  });
  const deleteProgram = useMutation({
    mutationFn: async (p: ProgramWithDetails) => {
      const { error } = await (supabase as any).from("programs").update({ deleted: true, archived: false }).eq("id", p.id);
      if (error) throw error;
      await logAction({ action: "programme_supprime_corbeille", entity: "program", entityId: p.id, detail: p.title, actorName: actor?.full_name });
    },
    onSuccess: () => { toast.success("Programme déplacé dans la corbeille. L’historique est conservé."); qc.invalidateQueries({ queryKey: ["programs"] }); qc.invalidateQueries({ queryKey: ["archives-programs"] }); },
    onError: (e: Error) => toast.error(programError(e)),
  });
  const archive = useMutation({
    mutationFn: async (p: ProgramWithDetails) => {
      const { error } = await supabase
        .from("programs")
        .update({ archived: true, deleted: false })
        .eq("id", p.id);
      if (error) throw new Error(error.message);
      await logAction({
        action: "programme_archive",
        entity: "program",
        entityId: p.id,
        detail: p.title,
        actorName: actor?.full_name,
      });
    },
    onSuccess: () => {
      toast.success("Programme archivé — il reste disponible dans Archives & corbeille");
      qc.invalidateQueries({ queryKey: ["programs"] });
      qc.invalidateQueries({ queryKey: ["archives-programs"] });
    },
    onError: (e: Error) => toast.error(programError(e)),
  });
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          size="sm"
          disabled={save.isPending}
          onClick={() => {
            setPendingFiles([]);
            setDraft(emptyDraft());
          }}
        >
          + Nouveau programme
        </Button>
      </div>
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Classer les programmes par date">
          <Button
            type="button"
            size="sm"
            variant={programPeriod === "past" ? "default" : "outline"}
            className="min-w-0 gap-1 px-2"
            role="tab"
            aria-selected={programPeriod === "past"}
            onClick={() => setProgramPeriod("past")}
          >
            <History className="size-4 shrink-0" />
            <span>Passés</span>
            <span className="text-xs opacity-80">({programsByPeriod.past.length})</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={programPeriod === "today" ? "default" : "outline"}
            className="min-w-0 gap-1 px-2"
            role="tab"
            aria-selected={programPeriod === "today"}
            onClick={() => setProgramPeriod("today")}
          >
            <CalendarDays className="size-4 shrink-0" />
            <span>Aujourd’hui</span>
            <span className="text-xs opacity-80">({programsByPeriod.today.length})</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={programPeriod === "upcoming" ? "default" : "outline"}
            className="min-w-0 gap-1 px-2"
            role="tab"
            aria-selected={programPeriod === "upcoming"}
            onClick={() => setProgramPeriod("upcoming")}
          >
            <CalendarClock className="size-4 shrink-0" />
            <span>À venir</span>
            <span className="text-xs opacity-80">({programsByPeriod.upcoming.length})</span>
          </Button>
        </div>
        <div className="space-y-2">
          {visiblePrograms.length ? visiblePrograms.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
            >
              <div className="min-w-0">
                <b>{p.title}</b>
                <p className="text-xs text-muted-foreground">
                  {formatProgramPeriod(p)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => edit(p)}>Modifier</Button>
                <Button size="sm" variant="outline" onClick={() => { setPostponeProgram(p); setPostponeDate(p.start_date ?? ""); }}>
                  Reporter
                </Button>
                {p.status !== "cancelled" ? <Button size="sm" variant="outline" disabled={cancelProgram.isPending} onClick={() => {
                  if (window.confirm(`Annuler « ${p.title} » ? La fiche restera consultable.`)) cancelProgram.mutate(p);
                }}><Ban className="mr-1 size-4" />Annuler</Button> : null}
                <Button size="sm" variant="outline" className="gap-1" disabled={archive.isPending} onClick={() => {
                  if (window.confirm(`Archiver « ${p.title} » ? Le programme restera restaurable dans Archives.`)) archive.mutate(p);
                }}><Archive className="size-4" />Archiver</Button>
                <Button size="sm" variant="ghost" className="text-destructive" disabled={deleteProgram.isPending} onClick={() => {
                  if (window.confirm(`Mettre « ${p.title} » à la corbeille ? Sa fiche et son historique seront conservés et restaurables.`)) deleteProgram.mutate(p);
                }}><Trash2 className="mr-1 size-4" />Supprimer</Button>
              </div>
            </div>
          )) : (
            <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              {programPeriod === "past"
                ? "Aucun programme passé."
                : programPeriod === "today"
                  ? "Aucun programme prévu aujourd’hui."
                  : "Aucun programme à venir."}
            </div>
          )}
        </div>
      </div>
      <Dialog open={!!postponeProgram} onOpenChange={(open) => { if (!open && !postpone.isPending) { setPostponeProgram(null); setPostponeDate(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reporter le programme</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">La nouvelle date décale aussi les jours et les créneaux du programme. Les personnes affectées et leurs créneaux restent associés.</p>
          <Field label="Nouvelle date">
            <Input type="date" value={postponeDate} onChange={(e) => setPostponeDate(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPostponeProgram(null)}>Annuler</Button>
            <Button type="button" disabled={!postponeDate || postpone.isPending} onClick={() => postpone.mutate()}>{postpone.isPending ? "Report…" : "Confirmer le report"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!draft}
        onOpenChange={(o) => {
          if (!o && !save.isPending) {
            setDraft(null);
            setPendingFiles([]);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifier le programme" : "Nouveau programme"}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="space-y-5">
              <Field label="Titre">
                <Input
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Choice
                  label="Type"
                  value={draft.program_type}
                  set={(v) => setDraft({ ...draft, program_type: v })}
                  items={PROGRAM_EDITOR_TYPE_OPTIONS}
                />
                <Choice
                  label="Format"
                  value={draft.format}
                  set={(v) => setDraft({ ...draft, format: v })}
                  items={PROGRAM_EDITOR_FORMAT_OPTIONS}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Field label="Date début">
                  <Input
                    type="date"
                    value={draft.start_date}
                    onChange={(e) => setDraft({ ...draft, start_date: e.target.value })}
                  />
                </Field>
                <Field label="Heure début">
                  <Input
                    type="time"
                    value={draft.start_time}
                    onChange={(e) => setDraft({ ...draft, start_time: e.target.value })}
                  />
                </Field>
                <Field label="Date fin">
                  <Input
                    type="date"
                    value={draft.end_date}
                    onChange={(e) => setDraft({ ...draft, end_date: e.target.value })}
                  />
                </Field>
                <Field label="Heure fin">
                  <Input
                    type="time"
                    value={draft.end_time}
                    onChange={(e) => setDraft({ ...draft, end_time: e.target.value })}
                  />
                </Field>

              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Lieu">
                  <Input
                    value={draft.location}
                    onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                  />
                </Field>
                <Choice
                  label="Récurrence"
                  value={draft.recurrence}
                  set={(v) => setDraft({ ...draft, recurrence: v })}
                  items={RECURRENCES}
                />
                <Choice
                  label="Public / groupe"
                  value={draft.audience || "ICC"}
                  set={(v) => setDraft({ ...draft, audience: v })}
                  items={PROGRAM_EDITOR_AUDIENCE_OPTIONS}
                />
                <Field label="Lien / ressource">
                  <Input
                    value={draft.resource_link}
                    onChange={(e) => setDraft({ ...draft, resource_link: e.target.value })}
                  />
                </Field>
              </div>
              {!draft.recurrence_rule.source_program_id ? (
                <RecurrenceFields
                  frequency={canonicalProgramRecurrence(draft.recurrence)}
                  start={draft.start_date}
                  until={draft.recurrence_until}
                  rule={draft.recurrence_rule}
                  onChange={(recurrence_until, recurrence_rule) =>
                    setDraft({ ...draft, recurrence_until, recurrence_rule })
                  }
                />
              ) : (
                <p className="text-sm">Cette modification concerne uniquement cette occurrence.</p>
              )}
              {(draft.program_type === "Corporate" ||
                draft.program_type === "Autre église-Invitation") && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Invités extérieurs / contacts">
                    <Input
                      value={draft.invite_members}
                      onChange={(e) => setDraft({ ...draft, invite_members: e.target.value })}
                    />
                  </Field>
                </div>
              )}
              <Field label="Description / contexte">
                <Textarea
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </Field>
              <Field label="Consignes générales du programme (tous les pôles)">
                <Textarea
                  value={draft.general_note}
                  onChange={(e) => setDraft({ ...draft, general_note: e.target.value })}
                />
                <span className="block text-[11px] text-muted-foreground">
                  Informations communes à toute l’équipe. Les missions propres à chaque pôle se renseignent plus bas.
                </span>
              </Field>
              <ProgramServiceSlotsEditor
                enabled={draft.detailed_scheduling}
                slots={draft.serviceSlots}
                dates={dateRange(draft.start_date, draft.end_date || draft.start_date)}
                onEnabledChange={(detailed_scheduling) =>
                  setDraft({ ...draft, detailed_scheduling })
                }
                onChange={(serviceSlots) => setDraft({ ...draft, serviceSlots })}
              />

              <section className="space-y-3">
                <h3 className="font-black text-icc-violet">Services à prévoir</h3>
                <p className="text-xs text-muted-foreground">
                  Sélectionne uniquement les services concernés. Les personnes seront affectées plus tard dans la fiche du programme.
                </p>
                <div className="space-y-3">
                  {activePoles.map((pole) => {
                    const value = draft.poles[pole.id] ?? { selected: false };
                    return (
                      <div key={pole.id} className="space-y-2 border-b pb-3 last:border-0">
                        <label className="flex items-center gap-2 text-sm font-semibold">
                          <Checkbox checked={value.selected} onCheckedChange={(checked) => setDraft({
                            ...draft,
                            poles: { ...draft.poles, [pole.id]: { ...value, selected: checked === true } },
                          })} />
                          {pole.name}
                        </label>

                      </div>
                    );
                  })}
                </div>
              </section>
              <section className="rounded-xl border p-4">
                <h3 className="font-black text-icc-violet">Fichiers du programme</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Ajoute plusieurs fichiers : photos, PDF, Word, Excel ou tout autre document utile.
                  25 Mo maximum par fichier.
                </p>
                <Input
                  className="mt-3"
                  type="file"
                  multiple
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    setPendingFiles((prev) => [...prev, ...files]);
                    e.currentTarget.value = "";
                  }}
                />
                {pendingFiles.length ? (
                  <div className="mt-3 space-y-2">
                    {pendingFiles.map((f, i) => (
                      <div
                        key={`${f.name}-${i}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 truncate">📎 {f.name}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setPendingFiles((x) => x.filter((_, j) => j !== i))}
                        >
                          Retirer
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>

            </div>
          )}
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={() => {
                setDraft(null);
                setPendingFiles([]);
              }}
            >
              Annuler
            </Button>
            <Button disabled={save.isPending} onClick={() => draft && save.mutate(draft)}>
              {save.isPending ? "Enregistrement en cours…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
function Choice({
  label,
  value,
  set,
  items,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  items: ReadonlyArray<readonly [string, string]>;
}) {
  return (
    <Field label={label}>
      <Select value={value} onValueChange={set}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map(([v, l]) => (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}