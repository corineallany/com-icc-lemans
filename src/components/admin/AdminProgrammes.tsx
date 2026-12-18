import { programError } from "@/lib/program-errors";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, CalendarClock, CalendarDays, History } from "lucide-react";
import { toast } from "sonner";
import { Field, newId } from "@/components/admin/form-kit";
import { useCurrentRole } from "@/hooks/useAuth";
import { RecurrenceFields } from "@/components/programs/RecurrenceFields";
import { recurrenceDates, type RecurrenceRule } from "@/lib/recurrence";
import {
  canonicalProgramFormat,
  canonicalProgramRecurrence,
  PROGRAM_EDITOR_AUDIENCE_OPTIONS,
  PROGRAM_EDITOR_FORMAT_OPTIONS,
  PROGRAM_EDITOR_TYPE_OPTIONS,
} from "@/lib/programLabels";
import { supabase } from "@/integrations/supabase/client";
import {
  availabilityQuery,
  membersQuery,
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

const STATUSES = [
  ["unconfirmed", "Non confirmé"],
  ["confirmed", "Confirmé"],
  ["postponed", "Reporté"],
  ["cancelled", "Annulé"],
];
const IMPORTANCES = [
  ["critical", "Critique"],
  ["important", "Importante"],
  ["normal", "Normale"],
  ["low", "Faible"],
];
const RECURRENCES = [
  ["ponctuel", "Ponctuel"],
  ["hebdo", "Hebdomadaire"],
  ["1_semaine_sur_2", "Une semaine sur 2"],
  ["bimensuel", "Bimensuel"],
  ["mensuel", "Mensuel"],
  ["trimestriel", "Trimestriel"],
  ["annuel", "Annuel"],
];
type PoleDraft = { selected: boolean; tasks: string; memberIds: string[]; requiredBySlot: Record<string, number | "">; memberModes: Record<string, "direct" | "solicited">; memberSlotIds: Record<string, string[]> };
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
  response_deadline: string;
  response_deadline_offset_value: string;
  response_deadline_offset_unit: "hours" | "days";
  response_deadline_anchor: "program" | "slot";
  location: string;
  status: string;
  importance: string;
  format: string;
  recurrence: string;
  recurrence_until: string;
  recurrence_rule: RecurrenceRule & { source_program_id?: string };
  travel_member_ids: string[];
  audience: string;
  onsite: string;
  travel: string;
  invite_members: string;
  resource_link: string;
  general_note: string;
  poles: Record<string, PoleDraft>;
  detailed_scheduling: boolean;
  slot_selection_mode: "organizer" | "member";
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
  response_deadline: "",
  response_deadline_offset_value: "",
  response_deadline_offset_unit: "hours",
  response_deadline_anchor: "program",
  location: "",
  status: "unconfirmed",
  importance: "normal",
  format: "Présentiel",
  recurrence: "ponctuel",
  recurrence_until: "",
  recurrence_rule: {},
  travel_member_ids: [],
  audience: "ICC",
  onsite: "",
  travel: "",
  invite_members: "",
  resource_link: "",
  general_note: "",
  poles: {},
  detailed_scheduling: false,
  slot_selection_mode: "organizer",
  serviceSlots: [],
});
const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const formatProgramDate = (value?: string | null) =>
  value ? new Date(`${value}T12:00:00`).toLocaleDateString("fr-FR") : "";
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
    poles = useQuery(polesQuery),
    members = useQuery(membersQuery),
    availability = useQuery(availabilityQuery);
  const qc = useQueryClient();
  const { member: actor } = useCurrentRole();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [programPeriod, setProgramPeriod] = useState<"past" | "today" | "upcoming">("today");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [showAllComMembers, setShowAllComMembers] = useState(false);
  const [globalPoleChoice, setGlobalPoleChoice] = useState<Record<string, string>>({});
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
    const byStart = (a: ProgramWithDetails, b: ProgramWithDetails) =>
      (a.start_date || "").localeCompare(b.start_date || "") || a.title.localeCompare(b.title, "fr");
    return { past: [...past].sort((a, b) => byStart(b, a)), today: todayPrograms.sort(byStart), upcoming: upcoming.sort(byStart) };
  }, [activePrograms, today]);
  const visiblePrograms = programsByPeriod[programPeriod];
  const activePoles = useMemo(() => (poles.data ?? []).filter((p) => !p.archived), [poles.data]);
  const links = members.data?.links ?? [],
    allMembers = members.data?.members ?? [];
  function unavailable(mid: string) {
    if (!draft?.start_date) return false;
    const s = new Date(`${draft.start_date}T${draft.start_time || "00:00"}:00`).getTime(),
      e = new Date(
        `${draft.end_date || draft.start_date}T${draft.end_time || "23:59"}:00`,
      ).getTime();
    return (availability.data ?? []).some(
      (a: any) =>
        a.member_id === mid &&
        a.status === "validated" &&
        new Date(a.validated_starts_at || a.starts_at).getTime() <= e &&
        new Date(a.validated_ends_at || a.ends_at).getTime() >= s,
    );
  }
  async function edit(p: ProgramWithDetails) {
    const map: Record<string, PoleDraft> = {};
    p.assignments.forEach(
      (a) => (map[a.pole_id] = { selected: true, tasks: a.tasks ?? "", memberIds: a.memberIds, requiredBySlot: {}, memberModes: {}, memberSlotIds: {} }),
    );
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
    const memberRows = p.assignments.length
      ? await t
          .from("program_assignment_members")
          .select("id,assignment_id,member_id,assignment_mode")
          .in(
            "assignment_id",
            p.assignments.map((a) => a.id),
          )
      : { data: [], error: null };
    const needRes = p.assignments.length && (slotRes.data ?? []).length
      ? await t
          .from("program_assignment_slot_needs")
          .select("assignment_id,service_slot_id,required_count")
          .in("assignment_id", p.assignments.map((a: any) => a.id))
          .in("service_slot_id", (slotRes.data ?? []).map((s: any) => s.id))
      : { data: [], error: null };
    const memberSlots = (slotRes.data ?? []).length
      ? await t
          .from("program_assignment_member_slots")
          .select("assignment_member_id,service_slot_id")
          .in(
            "service_slot_id",
            slotRes.data.map((s: any) => s.id),
          )
      : { data: [], error: null };
    if (memberRows.error || memberSlots.error || needRes.error) {
      toast.error("Impossible de charger les besoins ou affectations des créneaux.");
      return;
    }
    const dayMap = new Map((dayRes.data ?? []).map((d: any) => [d.id, d.service_date]));
    const assignmentMap = new Map(p.assignments.map((a: any) => [a.id, a.pole_id]));
    for (const memberAssignment of (memberRows.data ?? []) as any[]) {
      const poleId = assignmentMap.get(memberAssignment.assignment_id);
      if (!poleId) continue;
      const existing = map[poleId] ?? { selected: true, tasks: "", memberIds: [], requiredBySlot: {}, memberModes: {}, memberSlotIds: {} };
      map[poleId] = {
        ...existing,
        memberModes: {
          ...(existing.memberModes ?? {}),
          [memberAssignment.member_id]: memberAssignment.assignment_mode === "solicited" ? "solicited" : "direct",
        },
      };
    }
    const serviceSlots: ServiceSlotDraft[] = (slotRes.data ?? []).map((s: any) => ({
      key: s.id,
      service_date: s.actual_start_date ?? dayMap.get(s.program_day_id) ?? p.start_date ?? "",
      label: s.label ?? "",
      start_time: s.start_time ?? "",
      end_time: s.end_time ?? "",
      required_count: s.required_count ?? 1,
      deadline_override: s.response_deadline_offset_value != null,
      response_deadline_offset_value: s.response_deadline_offset_value == null ? "" : String(s.response_deadline_offset_value),
      response_deadline_offset_unit: s.response_deadline_offset_unit === "days" ? "days" : "hours",
      response_deadline_anchor: s.response_deadline_anchor === "program" ? "program" : "slot",
      // Legacy pole/member fields are intentionally no longer edited inside a slot.
      pole_id: "",
      memberIds: [],
    }));
    for (const memberSlot of (memberSlots.data ?? []) as any[]) {
      const memberAssignment = (memberRows.data ?? []).find((row: any) => row.id === memberSlot.assignment_member_id);
      const poleId = memberAssignment ? assignmentMap.get(memberAssignment.assignment_id) : null;
      const slot = serviceSlots.find((item) => item.key === memberSlot.service_slot_id);
      if (poleId && memberAssignment && slot) {
        const existing = map[poleId] ?? { selected: true, tasks: "", memberIds: [], requiredBySlot: {}, memberModes: {}, memberSlotIds: {} };
        const priorSlots = existing.memberSlotIds?.[memberAssignment.member_id] ?? [];
        map[poleId] = {
          ...existing,
          memberIds: [...new Set([...existing.memberIds, memberAssignment.member_id])],
          memberModes: {
            ...(existing.memberModes ?? {}),
            [memberAssignment.member_id]: memberAssignment.assignment_mode === "solicited" ? "solicited" : "direct",
          },
          memberSlotIds: {
            ...(existing.memberSlotIds ?? {}),
            [memberAssignment.member_id]: [...new Set([...priorSlots, slot.key])],
          },
        };
      }
    }
    for (const need of (needRes.data ?? []) as any[]) {
      const poleId = assignmentMap.get(
        p.assignments.find((a: any) => a.id === need.assignment_id)?.id ?? "",
      );
      const slot = serviceSlots.find((s) => s.key === need.service_slot_id);
      if (poleId && slot) {
        const existing = map[poleId] ?? { selected: true, tasks: "", memberIds: [], requiredBySlot: {}, memberModes: {}, memberSlotIds: {} };
        map[poleId] = {
          ...existing,
          requiredBySlot: { ...(existing.requiredBySlot ?? {}), [slot.key]: Number(need.required_count) },
        };
      }
    }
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
      response_deadline: (p as any).response_deadline ?? "",
      response_deadline_offset_value: (p as any).response_deadline_offset_value == null ? "" : String((p as any).response_deadline_offset_value),
      response_deadline_offset_unit: (p as any).response_deadline_offset_unit === "days" ? "days" : "hours",
      response_deadline_anchor: (p as any).response_deadline_anchor === "slot" ? "slot" : "program",
      location: p.location ?? "",
      status: p.status,
      importance: p.importance ?? "normal",
      format: p.format ?? "Présentiel",
      recurrence: p.recurrence ?? "ponctuel",
      recurrence_until: p.recurrence_until ?? "",
      recurrence_rule: (p.recurrence_rule as any) ?? {},
      travel_member_ids: (p as any).travel_member_ids ?? [],
      audience: p.audience ?? "ICC",
      onsite: p.onsite ?? "",
      travel: p.travel ?? "",
      invite_members: p.invite_members ?? "",
      resource_link: p.resource_link ?? "",
      general_note: p.general_note ?? "",
      poles: map,
      detailed_scheduling: (p as any).detailed_scheduling ?? serviceSlots.length > 0,
      slot_selection_mode: (p as any).slot_selection_mode === "recipient_choice" ? "member" : "organizer",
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
      const deadlineOffset = v.response_deadline_offset_value === "" ? null : Number(v.response_deadline_offset_value);
      if (deadlineOffset !== null && (!Number.isInteger(deadlineOffset) || deadlineOffset < 1))
        throw new Error("Le délai doit être un nombre entier positif d’heures ou de jours.");
      if (deadlineOffset !== null && v.response_deadline_anchor === "slot" && !v.detailed_scheduling)
        throw new Error("Pour calculer l’échéance avant chaque créneau, active les créneaux de service.");
      if (v.serviceSlots.some((slot) => slot.deadline_override && (!Number.isInteger(Number(slot.response_deadline_offset_value)) || Number(slot.response_deadline_offset_value) < 1)))
        throw new Error("Chaque délai personnalisé doit contenir un nombre entier positif d’heures ou de jours.");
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
      const payload = {
        creation_key: v.creation_key,
        title: v.title.trim(),
        description: v.description.trim() || null,
        program_type: v.program_type || null,        start_date: v.start_date || null,
        start_time: v.start_time || null,
        end_date: v.end_date || null,
        end_time: v.end_time || null,
        response_deadline: (() => {
          if (deadlineOffset === null) return v.response_deadline || null;
          const starts = v.response_deadline_anchor === "slot" && v.serviceSlots.length
            ? v.serviceSlots.map((slot) => new Date(`${slot.service_date}T${slot.start_time || "00:00"}:00`).getTime() - deadlineOffset * (v.response_deadline_offset_unit === "days" ? 86400000 : 3600000))
            : [new Date(`${v.start_date}T${v.start_time || "00:00"}:00`).getTime() - deadlineOffset * (v.response_deadline_offset_unit === "days" ? 86400000 : 3600000)];
          const earliest = Math.min(...starts);
          if (!Number.isFinite(earliest)) return null;
          const d = new Date(earliest);
          return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
        })(),
        response_deadline_offset_value: deadlineOffset,
        response_deadline_offset_unit: deadlineOffset === null ? null : v.response_deadline_offset_unit,
        response_deadline_anchor: deadlineOffset === null ? null : v.response_deadline_anchor,
        response_deadline_at: (() => {
          if (deadlineOffset === null) return null;
          const starts = v.response_deadline_anchor === "slot" && v.serviceSlots.length
            ? v.serviceSlots.map((slot) => new Date(`${slot.service_date}T${slot.start_time || "00:00"}:00`).getTime() - deadlineOffset * (v.response_deadline_offset_unit === "days" ? 86400000 : 3600000))
            : [new Date(`${v.start_date}T${v.start_time || "00:00"}:00`).getTime() - deadlineOffset * (v.response_deadline_offset_unit === "days" ? 86400000 : 3600000)];
          const earliest = Math.min(...starts);
          return Number.isFinite(earliest) ? new Date(earliest).toISOString() : null;
        })(),
        location: v.location.trim() || null,
        status: v.status,
        importance: v.importance,
        format: v.format || null,
        recurrence: v.recurrence || null,
        recurrence_until: v.recurrence === "ponctuel" ? null : v.recurrence_until || null,
        recurrence_rule: v.recurrence_rule,
        travel_member_ids: [],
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
          const { error } = await db.from("program_assignments").update({ tasks: poleDraft.tasks.trim() || null, is_active: true }).eq("id", previous.id);
          if (error) throw error;
          if (previous.is_active === false) await logAction({ action: "service_reactive_programme", entity: "program", entityId: id, detail: activePoles.find((p) => p.id === poleId)?.name ?? "Service", actorName: actor?.full_name });
        } else {
          const { error } = await db.from("program_assignments").insert({ program_id: id, pole_id: poleId, tasks: poleDraft.tasks.trim() || null, is_active: true });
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
      if (v.detailed_scheduling && !v.id) {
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
          required_count: 1,
          response_deadline_offset_value: s.deadline_override && s.response_deadline_offset_value !== "" ? Number(s.response_deadline_offset_value) : null,
          response_deadline_offset_unit: s.deadline_override && s.response_deadline_offset_value !== "" ? s.response_deadline_offset_unit : null,
          response_deadline_anchor: s.deadline_override && s.response_deadline_offset_value !== "" ? s.response_deadline_anchor : null,
          response_deadline_at: (() => {
            if (!s.deadline_override || s.response_deadline_offset_value === "") return null;
            const anchorDate = s.response_deadline_anchor === "program" ? v.start_date : s.service_date;
            const anchorTime = s.response_deadline_anchor === "program" ? (v.start_time || "00:00") : (s.start_time || "00:00");
            const base = new Date(`${anchorDate}T${anchorTime}:00`).getTime();
            return Number.isFinite(base) ? new Date(base - Number(s.response_deadline_offset_value) * (s.response_deadline_offset_unit === "days" ? 86400000 : 3600000)).toISOString() : null;
          })(),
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
        action: v.id ? "programme_modifie" : "programme_cree",
        entity: "program",
        entityId: id,
        detail: `${v.title} · réponses avant ${v.response_deadline}`,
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
                  {formatProgramDate(p.start_date)}
                  {p.end_date && p.end_date !== p.start_date ? ` – ${formatProgramDate(p.end_date)}` : ""}
                </p>
                {(p as any).response_deadline ? (
                  <p className="text-xs text-muted-foreground">
                    Réponses attendues avant le{" "}
                    {formatProgramDate((p as any).response_deadline)}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => edit(p)}>
                  Modifier
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1"
                  disabled={archive.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Archiver « ${p.title} » ? Le programme quittera la liste active mais restera entièrement restaurable.`,
                      )
                    )
                      archive.mutate(p);
                  }}
                >
                  <Archive className="size-4" />
                  Archiver
                </Button>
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
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Choice
                  label="Statut"
                  value={draft.status}
                  set={(v) => setDraft({ ...draft, status: v })}
                  items={STATUSES}
                />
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
                <Choice
                  label="Importance"
                  value={draft.importance}
                  set={(v) => setDraft({ ...draft, importance: v })}
                  items={IMPORTANCES}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Field label="Date début">
                  <Input
                    type="date"
                    value={draft.start_date}
                    onChange={(e) =>                      setDraft({
                        ...draft,
                        start_date: e.target.value,
                        response_deadline:
                          draft.response_deadline && draft.response_deadline > e.target.value
                            ? e.target.value
                            : draft.response_deadline,
                      })
                    }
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
                  <Field label="Personnes invitées / déplacement">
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
              {draft.detailed_scheduling && draft.serviceSlots.length > 0 ? (
                <section className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
                  <h3 className="font-black text-icc-violet">Mode de mobilisation</h3>
                  <p className="text-sm text-muted-foreground">
                    Choisis dès maintenant comment les demandes seront organisées. Tu peux ensuite modifier ce réglage dans « Participation & besoins ».
                  </p>
                  <Select
                    value={draft.slot_selection_mode}
                    onValueChange={(value: "organizer" | "member") => setDraft({ ...draft, slot_selection_mode: value })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">Mobilisation globale : les membres sollicités indiquent les créneaux où ils sont disponibles</SelectItem>
                      <SelectItem value="organizer">Créneau par créneau : le responsable sollicite ou affecte sur des horaires précis</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {draft.slot_selection_mode === "member"
                      ? "Les demandes « Solliciter » portent sur le programme et les membres choisissent leurs disponibilités. Les affectations sont confirmées ensuite dans la fiche du programme. Une affectation directe peut toujours être limitée à des créneaux précis."
                      : "Pour chaque personne sollicitée ou affectée, sélectionne les créneaux concernés ci-dessous. Les demandes sont envoyées lors de l’enregistrement du programme."}
                  </p>
                </section>
              ) : null}
              <p className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
                Tu peux toujours sélectionner les pôles, préciser les besoins par créneau, puis choisir les personnes à solliciter ou à affecter directement. Pour un programme simple sans créneaux détaillés, le fonctionnement reste inchangé : aucun mode de mobilisation supplémentaire n’est demandé.
              </p>
              <section className="space-y-3">
                <h3 className="font-black text-icc-violet">Services à prévoir</h3>
                <p className="text-xs text-muted-foreground">
                  Sélectionne uniquement les services concernés. Les personnes seront affectées plus tard dans la fiche du programme.
                </p>
                <div className="space-y-3">
                  {activePoles.map((pole) => {
                    const value = draft.poles[pole.id] ?? { selected: false, tasks: "", memberIds: [], requiredBySlot: {}, memberModes: {}, memberSlotIds: {} };
                    return (
                      <div key={pole.id} className="space-y-2 border-b pb-3 last:border-0">
                        <label className="flex items-center gap-2 text-sm font-semibold">
                          <Checkbox checked={value.selected} onCheckedChange={(checked) => setDraft({
                            ...draft,
                            poles: { ...draft.poles, [pole.id]: { ...value, selected: checked === true } },
                          })} />
                          {pole.name}
                        </label>
                        {value.selected ? (
                          <Textarea rows={2} placeholder="Consignes générales pour ce service (facultatif)…" value={value.tasks} onChange={(e) => setDraft({
                            ...draft,
                            poles: { ...draft.poles, [pole.id]: { ...value, tasks: e.target.value } },
                          })} />
                        ) : null}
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