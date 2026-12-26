import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Link2, Paperclip, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell, EmptyState } from "@/components/AppShell";
import { ProgramFullExport } from "@/components/programs/ProgramFullExport";
import { ProgramParticipationPanel } from "@/components/programs/ProgramParticipationPanel";
import { CopyProgramLinkButton } from "@/components/programs/CopyProgramLinkButton";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { canonicalProgramFormat } from "@/lib/programLabels";
import {
  formatDate,
  formatDateTime,
  internalNotesQuery,
  logAction,
  membersQuery,
  polesQuery,
  programDocumentsQuery,
  programsQuery,
  recurrenceLabel,
  timelineQuery,
  tasksQuery,
  TASK_STATUS_LABEL,
  type Task,
} from "@/lib/icc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
export const Route = createFileRoute("/_authenticated/programme/$id")({
  head: () => ({
    meta: [
      { title: "Fiche programme — COM ICC Le Mans" },
      {
        name: "description",
        content: "Fiche programme complète : équipe, tâches, documents et historique.",
      },
    ],
  }),
  component: ProgramSheet,
});
const formatProgramDateLong = (value?: string | null) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
const formatProgramTime = (value?: string | null) => value ? `${value.slice(0, 2)}h${value.slice(3, 5) === "00" ? "" : value.slice(3, 5)}` : "";
const formatProgramPeriod = (p: any) => {
  const start = p.start_date;
  const end = p.end_date || start;
  if (!start) return "Date à définir";
  const startAt = formatProgramTime(p.start_time);
  const endAt = formatProgramTime(p.end_time);
  if (end !== start) return `Du ${formatProgramDateLong(start)}${startAt ? ` à ${startAt}` : ""} au ${formatProgramDateLong(end)}${endAt ? ` à ${endAt}` : ""}`;
  return `${formatProgramDateLong(start)}${startAt && endAt ? ` · ${startAt}–${endAt}` : startAt ? ` · ${startAt}` : ""}`;
};

const arr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const dateWithOffset = (value: string, days: number) => {
  const date = new Date(value + "T12:00:00");
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};
const dateOffset = (start: string, end: string) => {
  const a = new Date(start + "T12:00:00").getTime();
  const b = new Date(end + "T12:00:00").getTime();
  return Math.round((b - a) / 86400000);
};
function ProgramSheet() {
  const { id } = Route.useParams();
  const focusDate = new URLSearchParams(window.location.search).get("date");
  const [activeTab, setActiveTab] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get("tab") ?? "infos";
    return ["infos", "participation", "taches", "equipe", "documents", "post-service", "timeline"].includes(requested) ? requested : "infos";
  });
  const { member, userId, isStaff } = useCurrentRole();
  const qc = useQueryClient();
  const [documentTitle, setDocumentTitle] = useState("");
  const [documentUrl, setDocumentUrl] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const programs = useQuery(programsQuery),
    poles = useQuery(polesQuery),
    members = useQuery(membersQuery),
    documents = useQuery(programDocumentsQuery),
    notes = useQuery(internalNotesQuery),
    timeline = useQuery(timelineQuery("program", id)),
    tasks = useQuery(tasksQuery),
    taskTemplates = useQuery({ queryKey: ["task-template-models"], queryFn: async () => {
      const { data, error } = await (supabase as any).from("task_template_models").select("*").eq("deleted", false).eq("archived", false).order("name");
      if (error) throw error;
      return data ?? [];
    } });

  const refreshDocuments = () => {
    qc.invalidateQueries({ queryKey: ["program-documents"] });
    qc.invalidateQueries({ queryKey: ["internal-notes"] });
    qc.invalidateQueries({ queryKey: ["timeline", "program", id] });
  };
  const addDocumentLink = useMutation({
    mutationFn: async () => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      if (!documentTitle.trim()) throw new Error("Donne un nom au lien.");
      let url: URL;
      try { url = new URL(documentUrl.trim()); } catch { throw new Error("Saisis un lien valide."); }
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("Le lien doit commencer par http ou https.");
      const { error } = await supabase.from("program_documents").insert({
        program_id: id, title: documentTitle.trim(), url: url.toString(), kind: "lien", created_by: userId ?? null,
      });
      if (error) throw error;
      await logAction({ action: "document_programme_ajoute", entity: "program", entityId: id, detail: documentTitle.trim(), actorName: member?.full_name });
    },
    onSuccess: () => { setDocumentTitle(""); setDocumentUrl(""); refreshDocuments(); toast.success("Lien ajouté."); },
    onError: (e: any) => toast.error(e.message || "Impossible d’ajouter le lien."),
  });
  const addDocumentFile = useMutation({
    mutationFn: async (file: File) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      if (file.size > 25 * 1024 * 1024) throw new Error("Le fichier dépasse 25 Mo.");
      const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
      const path = `programs/${id}/${crypto.randomUUID()}-${safe}`;
      const { error: uploadError } = await supabase.storage.from("icc-files").upload(path, file, {
        cacheControl: "3600", upsert: false, contentType: file.type || undefined,
      });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("icc-files").getPublicUrl(path);
      const { error } = await supabase.from("program_documents").insert({
        program_id: id, title: file.name, url: data.publicUrl, kind: file.type || "fichier", created_by: userId ?? null,
      });
      if (error) {
        await supabase.storage.from("icc-files").remove([path]);
        throw error;
      }
      await logAction({ action: "document_programme_ajoute", entity: "program", entityId: id, detail: file.name, actorName: member?.full_name });
    },
    onSuccess: refreshDocuments,
    onError: (e: any) => toast.error(e.message || "Impossible d’ajouter le fichier."),
  });
  const addProgramNote = useMutation({
    mutationFn: async () => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      if (!noteDraft.trim()) throw new Error("Écris une note avant de l’ajouter.");
      if (!userId) throw new Error("Session introuvable.");
      const { error } = await supabase.from("internal_notes").insert({
        entity: "program", entity_id: id, body: noteDraft.trim(), visibility: "equipe",
        author_id: userId, author_name: member?.full_name ?? null,
      });
      if (error) throw error;
      await logAction({ action: "note_programme_ajoutee", entity: "program", entityId: id, detail: "Note ajoutée", actorName: member?.full_name });
    },
    onSuccess: () => { setNoteDraft(""); refreshDocuments(); toast.success("Note ajoutée."); },
    onError: (e: any) => toast.error(e.message || "Impossible d’ajouter la note."),
  });
  const deleteProgramDocument = useMutation({
    mutationFn: async (doc: any) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      const marker = "/storage/v1/object/public/icc-files/";
      if (typeof doc.url === "string" && doc.url.includes(marker)) {
        const storagePath = decodeURIComponent(doc.url.split(marker)[1].split("?")[0]);
        const { error: storageError } = await supabase.storage.from("icc-files").remove([storagePath]);
        if (storageError) throw storageError;
      }
      const { error } = await supabase.from("program_documents").delete().eq("id", doc.id);
      if (error) throw error;
      await logAction({ action: "document_programme_supprime", entity: "program", entityId: id, detail: doc.title, actorName: member?.full_name });
    },
    onSuccess: () => { refreshDocuments(); toast.success("Document supprimé."); },
    onError: (e: any) => toast.error(e.message || "Impossible de supprimer le document."),
  });
  const deleteProgramNote = useMutation({
    mutationFn: async (note: any) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      const { error } = await supabase.from("internal_notes").delete().eq("id", note.id);
      if (error) throw error;
      await logAction({ action: "note_programme_supprimee", entity: "program", entityId: id, detail: "Note supprimée", actorName: member?.full_name });
    },
    onSuccess: () => { refreshDocuments(); toast.success("Note supprimée."); },
    onError: (e: any) => toast.error(e.message || "Impossible de supprimer la note."),
  });
  const foundProgram = (programs.data ?? []).find((p) => p.id === id);
  const activePoleIds = new Set((poles.data ?? []).filter((p) => !p.archived && !p.deleted).map((p) => p.id));
  const program = foundProgram ? { ...foundProgram, assignments: foundProgram.assignments.filter((a) => activePoleIds.has(a.pole_id)) } : undefined;
  const participationModes = useQuery({
    queryKey: [
      "program-sheet-participation-modes",
      id,
      (program?.assignments ?? []).map((a) => a.id).sort().join(","),
    ],
    enabled: !!program,
    queryFn: async () => {
      const assignmentIds = (program?.assignments ?? []).map((a) => a.id);
      if (!assignmentIds.length) return [];
      const { data, error } = await (supabase as any)
        .from("program_assignment_members")
        .select("id,assignment_id,member_id,assignment_mode,process_status")
        .in("assignment_id", assignmentIds);
      if (error) throw error;
      return data ?? [];
    },
  });
  const programDays = useQuery({
    queryKey: ["program-days-sheet", id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("program_days")
        .select("*")
        .eq("program_id", id)
        .order("service_date");
      if (error) throw error;
      return data ?? [];
    },
  });
  const serviceSlots = useQuery({
    queryKey: ["program-service-slots", id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("program_service_slots")
        .select("*")
        .eq("program_id", id)
        .order("position");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Lecture contextuelle des services autonomes : aucune donnée n'est copiée
  // dans le programme, on affiche simplement les affectations déjà enregistrées.
  const autonomousTeam = useQuery({
    queryKey: ["program-autonomous-team", id, program?.start_date, program?.end_date, focusDate],
    enabled: !!program?.start_date,
    queryFn: async () => {
      const db = supabase as any;
      const [periodsRes, modelsRes, membersRes] = await Promise.all([
        db.from("autonomous_service_periods").select("id,title,model_id,starts_on,ends_on").neq("status", "archived"),
        db.from("autonomous_service_models").select("id,name"),
        db.from("members").select("id,auth_user_id,full_name"),
      ]);
      if (periodsRes.error || modelsRes.error || membersRes.error) throw periodsRes.error || modelsRes.error || membersRes.error;
      const periods = periodsRes.data ?? [];
      const periodIds = periods.map((p: any) => p.id);
      if (!periodIds.length) return [];
      const [slotsRes, assignmentsRes] = await Promise.all([
        db.from("autonomous_service_slots").select("id,period_id,starts_at,ends_at,notes").in("period_id", periodIds).order("starts_at"),
        db.from("autonomous_service_assignments").select("id,period_id,slot_id,user_id,member_id,status").in("period_id", periodIds).in("status", ["confirmed", "completed"]),
      ]);
      if (slotsRes.error || assignmentsRes.error) throw slotsRes.error || assignmentsRes.error;
      const start = program!.start_date;
      const end = program!.end_date ?? start;
      const models = new Map((modelsRes.data ?? []).map((m: any) => [m.id, m.name]));
      const names = new Map((membersRes.data ?? []).flatMap((m: any) => [[m.id, m.full_name], ...(m.auth_user_id ? [[m.auth_user_id, m.full_name]] : [])]));
      return (slotsRes.data ?? []).filter((slot: any) => {
        const date = String(slot.starts_at).slice(0, 10);
        return focusDate ? date === focusDate : date >= start && date <= end;
      }).map((slot: any) => ({
        ...slot,
        serviceName: models.get(periods.find((p: any) => p.id === slot.period_id)?.model_id) ?? "Service autonome",
        people: (assignmentsRes.data ?? []).filter((a: any) => a.slot_id === slot.id).map((a: any) => names.get(a.member_id ?? a.user_id) ?? "Équipier"),
      }));
    },
  });
  const assignmentMemberSlots = useQuery({
    queryKey: ["program-assignment-member-slots-sheet", id, (participationModes.data ?? []).map((x: any) => x.id).sort().join(",")],
    enabled: (participationModes.data ?? []).length > 0,
    queryFn: async () => {
      const ids = (participationModes.data ?? []).map((x: any) => x.id);
      const { data, error } = await (supabase as any)
        .from("program_assignment_member_slots")
        .select("assignment_member_id,service_slot_id")
        .in("assignment_member_id", ids);
      if (error) throw error;
      return data ?? [];
    },
  });
  const poleName = new Map((poles.data ?? []).map((p) => [p.id, p.name]));
  const memberName = new Map((members.data?.members ?? []).map((m) => [m.id, m.full_name]));
  const memberById = new Map((members.data?.members ?? []).map((m) => [m.id, m]));
  const programTasks = (tasks.data ?? []).filter((t) => t.program_id === id).sort((a, b) => Number((a as any).sort_order ?? 0) - Number((b as any).sort_order ?? 0) || a.created_at.localeCompare(b.created_at));
  const teamLocation = (mid: string) =>
    ((program as any)?.travel_member_ids ?? []).includes(mid) ? "travel" : "onsite";
  const setTeamLocation = useMutation({
    mutationFn: async ({
      memberId,
      location,
    }: {
      memberId: string;
      location: "travel" | "onsite" | null;
    }) => {
      if (!isStaff) throw new Error("Action réservée aux responsables autorisés.");
      const ids: string[] = (program as any)?.travel_member_ids ?? [];
      const next =
        location === "travel"
          ? [...new Set([...ids, memberId])]
          : ids.filter((x) => x !== memberId);
      const { error } = await (supabase as any)
        .from("programs")
        .update({ travel_member_ids: next })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["programs"] });
      toast.success("Répartition mise à jour");
    },
    onError: (e: any) => toast.error(e.message),
  });
  const toggleTask = useMutation({
    mutationFn: async (t: Task) => {
      const status = t.status === "done" ? "todo" : "done";
      const { error } = await supabase.from("tasks").update({ status }).eq("id", t.id);
      if (error) throw error;
      await logAction({
        action: "tache_statut",
        entity: "program",
        entityId: id,
        detail: `${t.title} → ${TASK_STATUS_LABEL[status]}`,
        actorName: member?.full_name,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["timeline", "program", id] });
      toast.success("Statut de la tâche mis à jour");
    },
    onError: (e: any) => toast.error(e.message || "Impossible de modifier la tâche."),
  });
  const postService = useQuery({
    queryKey: ["program-post-service", id],
    enabled: !!program,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("program_debriefs")
        .select("*")
        .eq("program_id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const [postServiceDraft, setPostServiceDraft] = useState({
    went_well: "",
    difficulties: "",
    to_improve: "",
    summary: "",
    needs: "",
  });
  useEffect(() => {
    const saved = postService.data;
    setPostServiceDraft({
      went_well: saved?.went_well ?? "",
      difficulties: saved?.difficulties ?? "",
      to_improve: saved?.to_improve ?? "",
      summary: saved?.summary ?? "",
      needs: saved?.needs ?? "",
    });
  }, [postService.data]);
  const [taskTitle, setTaskTitle] = useState("");
  const savePostService = useMutation({ mutationFn: async () => { if (!member?.id || !actualTeamMembers.includes(member.id)) throw new Error("Seules les personnes ayant servi peuvent renseigner ce bilan."); const payload = { ...postServiceDraft, program_id: id, author_member_id: member.id, created_by: userId ?? null, updated_at: new Date().toISOString(), status: "draft" }; const existing = postService.data; const result = existing ? await (supabase as any).from("program_debriefs").update(payload).eq("id", existing.id) : await (supabase as any).from("program_debriefs").insert(payload); if (result.error) throw result.error; await logAction({ action: existing ? "post_service_modifie" : "post_service_cree", entity: "program", entityId: id, detail: "Bilan collectif du programme", actorName: member.full_name }); }, onSuccess: () => { qc.invalidateQueries({ queryKey: ["program-post-service", id] }); qc.invalidateQueries({ queryKey: ["timeline", "program", id] }); toast.success("Bilan collectif enregistré"); }, onError: (e: any) => toast.error(e.message || "Impossible d’enregistrer le bilan.") });
  const reorderProgramTask = useMutation({
    mutationFn: async ({ task, neighbor }: { task: Task; neighbor: Task }) => {
      const table = (supabase as any).from("tasks");
      const taskOrder = Number((task as any).sort_order ?? 0), neighborOrder = Number((neighbor as any).sort_order ?? 0);
      const first = await table.update({ sort_order: neighborOrder }).eq("id", task.id);
      if (first.error) throw first.error;
      const second = await table.update({ sort_order: taskOrder }).eq("id", neighbor.id);
      if (second.error) throw second.error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
    onError: (e: any) => { toast.error(e.message || "Impossible de réordonner les tâches."); qc.invalidateQueries({ queryKey: ["tasks"] }); },
  });
  const addTask = useMutation({
    mutationFn: async () => {
      if (!taskTitle.trim()) throw new Error("Saisis le titre de la tâche.");
      const nextOrder = programTasks.reduce((max, t) => Math.max(max, Number((t as any).sort_order ?? -1)), -1) + 1;
      const { error } = await (supabase as any)
        .from("tasks")
        .insert({ title: taskTitle.trim(), program_id: id, status: "todo", priority: "normale", sort_order: nextOrder });
      if (error) throw error;
    },
    onSuccess: () => {
      setTaskTitle("");
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast.success("Tâche ajoutée");
    },
    onError: (e: any) => toast.error(e.message || "Impossible d’ajouter la tâche."),
  });
  const [bulkOpen, setBulkOpen] = useState(false),
    [bulkText, setBulkText] = useState("");
  const addBulk = useMutation({
    mutationFn: async () => {
      const lines = [
        ...new Set(
          bulkText
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean),
        ),
      ];
      const existing = new Set(programTasks.map((t) => t.title.trim().toLowerCase()));
      const fresh = lines.filter((x) => !existing.has(x.toLowerCase()));
      if (!fresh.length) throw new Error("Aucune nouvelle tâche à ajouter.");
      const firstOrder = programTasks.reduce((max, t) => Math.max(max, Number((t as any).sort_order ?? -1)), -1) + 1;
      const { error } = await (supabase as any)
        .from("tasks")
        .insert(fresh.map((title, index) => ({ title, program_id: id, status: "todo", priority: "normale", sort_order: firstOrder + index })));
      if (error) throw error;
      return fresh.length;
    },
    onSuccess: (n) => {
      setBulkOpen(false);
      setBulkText("");
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast.success(`${n} tâche(s) ajoutée(s)`);
    },
    onError: (e: any) => toast.error(e.message),
  });
  const [importOpen, setImportOpen] = useState(false),
    [selectedModel, setSelectedModel] = useState(""),
    [selectedTitles, setSelectedTitles] = useState<string[]>([]);
  const chosenModel = (taskTemplates.data ?? []).find((m: any) => m.id === selectedModel);
  const chooseModel = (mid: string) => {
    setSelectedModel(mid);
    const m = (taskTemplates.data ?? []).find((x: any) => x.id === mid);
    setSelectedTitles(Array.isArray(m?.tasks) ? m.tasks.map((t: any) => t.title).filter(Boolean) : []);
  };
  const importTasks = useMutation({
    mutationFn: async () => {
      if (!chosenModel) throw new Error("Choisissez un modèle.");
      const existing = new Set(programTasks.map((t) => t.title.trim().toLowerCase()));
      const selectedTasks = (Array.isArray(chosenModel.tasks) ? chosenModel.tasks : [])
        .filter((task: any) => selectedTitles.includes(task.title));
      const fresh = selectedTasks.filter((task: any) => !existing.has(String(task.title ?? "").trim().toLowerCase()));
      if (!fresh.length)
        throw new Error("Toutes les tâches choisies existent déjà dans ce programme.");
      const allowedPoleIds = new Set((program?.assignments ?? []).map((a) => a.pole_id));
      const firstOrder = programTasks.reduce((max, t) => Math.max(max, Number((t as any).sort_order ?? -1)), -1) + 1;
      const { error } = await (supabase as any)
        .from("tasks")
        .insert(fresh.map((task: any, index: number) => ({
          title: task.title,
          program_id: id,
          pole_id: task.pole_id && allowedPoleIds.has(task.pole_id) ? task.pole_id : null,
          due_date: program?.start_date && task.due_offset_days != null ? dateWithOffset(program.start_date, Number(task.due_offset_days)) : null,
          status: "todo",
          priority: task.priority ?? "normale",
          sort_order: firstOrder + index,
        })));
      if (error) throw error;
      return fresh.length;
    },
    onSuccess: (n) => {
      setImportOpen(false);
      setSelectedModel("");
      setSelectedTitles([]);
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast.success(`${n} tâche(s) importée(s) depuis le modèle`);
    },
    onError: (e: any) => toast.error(e.message),
  });
  const [saveModelOpen, setSaveModelOpen] = useState(false),
    [modelMode, setModelMode] = useState<"new" | "existing">("new"),
    [newModelName, setNewModelName] = useState(""),
    [targetModel, setTargetModel] = useState("");
  const saveTasksToModel = useMutation({
    mutationFn: async () => {
      if (!programTasks.length) throw new Error("Le programme n'a aucune tâche à enregistrer.");
      const taskRows = programTasks.map((task) => ({
        title: task.title.trim(),
        pole_id: task.pole_id ?? null,
        priority: task.priority ?? "normale",
        due_offset_days: task.due_date && program?.start_date ? dateOffset(program.start_date, task.due_date) : null,
      })).filter((task) => task.title);
      const poles = (program?.assignments ?? []).map((a) => a.pole_id);
      let templateId: string;
      if (modelMode === "new") {
        if (!newModelName.trim()) throw new Error("Donnez un nom au nouveau modèle.");
        templateId = "ttm_" + crypto.randomUUID().replace(/-/g, "");
        const { error } = await (supabase as any).from("task_template_models").insert({
          id: templateId, name: newModelName.trim(), description: program?.description ?? null,
          tasks: taskRows, poles, version: 1, created_by: userId ?? null,
        });
        if (error) throw error;
      } else {
        const target = (taskTemplates.data ?? []).find((m: any) => m.id === targetModel);
        if (!target) throw new Error("Choisissez un modèle existant.");
        templateId = target.id;
        const current = Array.isArray(target.tasks) ? target.tasks : [];
        const seen = new Set(current.map((task: any) => String(task.title ?? "").trim().toLowerCase()));
        const merged = [...current, ...taskRows.filter((task) => !seen.has(task.title.toLowerCase()))];
        const { error } = await (supabase as any).from("task_template_models")
          .update({ tasks: merged, poles: [...new Set([...arr(target.poles), ...poles])], version: Number(target.version ?? 1) + 1 })
          .eq("id", templateId);
        if (error) throw error;
      }
      const sourceModelId = program?.creation_key?.startsWith("model:") ? program.creation_key.split(":")[1] : null;
      if (sourceModelId) {
        const { data: existingLink, error: linkReadError } = await (supabase as any)
          .from("task_template_model_program_links").select("task_template_model_id")
          .eq("task_template_model_id", templateId).eq("program_model_id", sourceModelId).maybeSingle();
        if (linkReadError) throw linkReadError;
        if (!existingLink) {
          const { error } = await (supabase as any).from("task_template_model_program_links")
            .insert({ task_template_model_id: templateId, program_model_id: sourceModelId });
          if (error) throw error;
        }
      }
      return modelMode === "new" ? "Modèle de tâches créé dans la bibliothèque centrale" : "Bibliothèque de tâches enrichie";
    },
    onSuccess: (msg) => {
      setSaveModelOpen(false);
      setNewModelName("");
      setTargetModel("");
      qc.invalidateQueries({ queryKey: ["task-template-models"] });
      qc.invalidateQueries({ queryKey: ["task-template-model-links"] });
      toast.success(msg);
    },
    onError: (e: any) => toast.error(e.message),
  });
  if (programs.isLoading)
    return (
      <AppShell title="Fiche programme">
        <Skeleton className="h-40" />
      </AppShell>
    );
  if (!program)
    return (
      <AppShell title="Fiche programme">
        <EmptyState title="Programme introuvable" />
      </AppShell>
    );
  const participationRows = participationModes.data ?? [];
  const actualAssignments = participationRows.filter(
    (r: any) =>
      ["direct", "proposal"].includes(r.assignment_mode) &&
      !["covered", "withdrawn", "refused"].includes(r.process_status),
  );
  const actualTeamMembers = [...new Set(actualAssignments.map((r: any) => r.member_id))] as string[];
  const canEditPostService = !!member?.id && actualTeamMembers.includes(member.id);
  const hasTravel = canonicalProgramFormat(program.format).startsWith("deplacement");
  const slotById = new Map((serviceSlots.data ?? []).map((slot: any) => [slot.id, slot]));
  const slotsForAssignmentMember = (assignmentMemberId: string) =>
    (assignmentMemberSlots.data ?? [])
      .filter((x: any) => x.assignment_member_id === assignmentMemberId)
      .map((x: any) => slotById.get(x.service_slot_id))
      .filter(Boolean);
  const slotLabel = (slot: any) =>
    [slot.service_date ?? slot.date ?? (programDays.data ?? []).find((day: any) => day.id === slot.program_day_id)?.service_date, slot.start_time && slot.end_time ? `${String(slot.start_time).slice(0,5)}–${String(slot.end_time).slice(0,5)}` : slot.start_time ?? slot.end_time]
      .filter(Boolean)
      .join(" · ") || "Créneau du programme";
  return (
    <AppShell
      title={program.title}
      subtitle={`${formatProgramPeriod(program)}${program.location ? ` · ${program.location}` : ""}`}
      actions={
        <>
          <CopyProgramLinkButton programId={id} />
          <ProgramFullExport
            program={program}
            tasks={programTasks}
            documents={documents.data ?? []}
            notes={notes.data ?? []}
            memberName={memberName}
            poleName={poleName}
          />
        </>
      }
    >
      {program.archived ? <div className="mb-3"><Badge variant="secondary" className="text-muted-foreground">Archivé</Badge></div> : null}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-4 flex w-full flex-nowrap justify-start overflow-x-auto whitespace-nowrap">
          <TabsTrigger value="infos" className="shrink-0">Informations</TabsTrigger>
          <TabsTrigger value="participation" className="shrink-0">Affectations</TabsTrigger>
          <TabsTrigger value="taches" className="shrink-0">Tâches / checklist</TabsTrigger>
          <TabsTrigger value="equipe" className="shrink-0">Équipe du jour</TabsTrigger>
          <TabsTrigger value="documents" className="shrink-0">Documents & notes</TabsTrigger>
          <TabsTrigger value="post-service" className="shrink-0">Post-service</TabsTrigger>
          <TabsTrigger value="timeline" className="shrink-0">Timeline</TabsTrigger>
        </TabsList>
        <TabsContent value="infos" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Informations générales</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <Info label="Début" value={`${formatProgramDateLong(program.start_date)}${formatProgramTime(program.start_time) ? ` à ${formatProgramTime(program.start_time)}` : ""}`} />
              <Info label="Fin" value={`${formatProgramDateLong(program.end_date ?? program.start_date)}${formatProgramTime(program.end_time) ? ` à ${formatProgramTime(program.end_time)}` : ""}`} />
              <Info label="Lieu" value={program.location ?? "—"} />
              <Info label="Public" value={program.audience ?? "—"} />
              <Info label="Récurrence" value={recurrenceLabel(program.recurrence)} />
              <Info
                label="Pôles mobilisés"
                value={
                  program.assignments.map((a) => poleName.get(a.pole_id) ?? "").join(", ") || "—"
                }
              />
              {program.description ? (
                <Info label="Description" value={program.description} />
              ) : null}
            </CardContent>
          </Card>
          {(programDays.data ?? []).length || (serviceSlots.data ?? []).length ? (
            <Card>
              <CardHeader><CardTitle>Déroulé détaillé et créneaux</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {(programDays.data ?? []).length ? (programDays.data ?? []).map((day: any) => {
                  const daySlots = (serviceSlots.data ?? []).filter((slot: any) => slot.program_day_id === day.id);
                  return (
                    <div key={day.id} className="rounded-lg border p-3">
                      <b>{formatDate(day.service_date)}</b>
                      <p className="text-sm text-muted-foreground">
                        {formatProgramTime(day.start_time || program.start_time) || "—"} – {formatProgramTime(day.end_time || program.end_time) || "—"}
                      </p>
                      {day.note ? <p className="mt-1 text-sm">{day.note}</p> : null}
                      {daySlots.length ? <div className="mt-2 space-y-2">{daySlots.map((slot: any) => (
                        <div key={slot.id} className="rounded-md bg-muted/60 p-2 text-sm">
                          <b>{slot.label || "Créneau"}</b> · {formatProgramDateLong(slot.actual_start_date || day.service_date)} · {formatProgramTime(slot.start_time) || "—"}–{formatProgramTime(slot.end_time) || "—"}{slot.actual_end_date && slot.actual_start_date && slot.actual_end_date !== slot.actual_start_date ? <span className="text-muted-foreground"> · fin le {formatProgramDateLong(slot.actual_end_date)}</span> : null}
                          
                        </div>
                      ))}</div> : null}
                    </div>
                  );
                }) : (serviceSlots.data ?? []).map((slot: any) => (
                  <div key={slot.id} className="rounded-lg border p-3 text-sm">
                    <b>{slot.label || "Créneau"}</b> · {formatProgramDateLong(slot.actual_start_date || program.start_date)} · {formatProgramTime(slot.start_time) || "—"}–{formatProgramTime(slot.end_time) || "—"}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}


        </TabsContent>
        <TabsContent value="participation" className="space-y-4">
          <ProgramParticipationPanel
            programId={id}
            assignments={program.assignments as any}
            members={(members.data?.members ?? []) as any}
            poles={(poles.data ?? []) as any}
          />
        </TabsContent>
        <TabsContent value="taches">
          <Card>
            <CardHeader>
              <CardTitle>Tâches / checklist du programme</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {programTasks.length === 0 ? (
                <EmptyState title="Aucune tâche" />
              ) : (
                <div className="space-y-2">
                  {programTasks.map((t, index) => {
                    const previous = programTasks[index - 1], next = programTasks[index + 1];
                    return (
                      <div key={t.id} className="flex items-center gap-2 rounded-lg border p-3">
                        <button type="button" onClick={() => toggleTask.mutate(t)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                          <span>{t.status === "done" ? "☑" : "☐"}</span>
                          <span><b className={t.status === "done" ? "line-through" : ""}>{t.title}</b></span>
                        </button>
                        {isStaff ? <div className="flex shrink-0">
                          <Button type="button" size="icon" variant="ghost" className="size-8" title="Remonter la tâche" aria-label={"Remonter "+t.title} disabled={!previous || reorderProgramTask.isPending} onClick={() => previous && reorderProgramTask.mutate({ task: t, neighbor: previous })}><ArrowUp className="size-4" /></Button>
                          <Button type="button" size="icon" variant="ghost" className="size-8" title="Descendre la tâche" aria-label={"Descendre "+t.title} disabled={!next || reorderProgramTask.isPending} onClick={() => next && reorderProgramTask.mutate({ task: t, neighbor: next })}><ArrowDown className="size-4" /></Button>
                        </div> : null}
                      </div>
                    );
                  })}
                </div>
              )}
              {isStaff ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Ajouter une tâche…"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                    />
                    <Button onClick={() => addTask.mutate()}>Ajouter</Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)}>
                      Ajouter plusieurs tâches
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                      Importer depuis un modèle
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!programTasks.length}
                      onClick={() => setSaveModelOpen(true)}
                    >
                      Enregistrer ces tâches comme modèle
                    </Button>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="equipe" className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Les personnes affectées au programme apparaissent ici. Les services autonomes prévus aux mêmes dates restent affichés séparément.
          </p>
          <Card>
            <CardHeader>
              <CardTitle>Équipe affectée ({actualTeamMembers.length})</CardTitle>
              <p className="text-sm text-muted-foreground">
                Le service, les créneaux associés et les consignes utiles sont indiqués pour chaque personne.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {actualTeamMembers.length ? actualTeamMembers.map((mid) => {
                const person = memberById.get(mid);
                const memberAssignments = actualAssignments.filter((r: any) => r.member_id === mid);
                const poleIds = [...new Set(memberAssignments.map((r: any) => (program.assignments ?? []).find((a) => a.id === r.assignment_id)?.pole_id).filter(Boolean))] as string[];
                const poleLabels = poleIds.map((poleId) => poleName.get(poleId)).filter((name): name is string => !!name);
                const linkedSlots = [...new Map(memberAssignments.flatMap((r: any) => slotsForAssignmentMember(r.id)).map((slot: any) => [slot.id, slot])).values()];
                const tasks = [...new Set(memberAssignments.map((r: any) => (program.assignments ?? []).find((a) => a.id === r.assignment_id)?.tasks).filter(Boolean))];
                const isTravelling = hasTravel && teamLocation(mid) === "travel";
                return (
                  <div key={mid} className="rounded-lg border p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <b>{memberName.get(mid) ?? "Membre indisponible"}</b> {person?.status === "archived" || person?.archived ? <Badge variant="secondary" className="text-muted-foreground">Archivé</Badge> : person && person.status !== "active" ? <Badge variant="secondary" className="text-muted-foreground">Inactif</Badge> : null}
                        <p className="text-sm text-muted-foreground">{poleLabels.join(", ")}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {isTravelling ? <Badge>🚐 En déplacement</Badge> : null}
                        {isStaff && hasTravel ? (
                          <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                            <input
                              type="checkbox"
                              checked={isTravelling}
                              onChange={(e) => setTeamLocation.mutate({ memberId: mid, location: e.target.checked ? "travel" : null })}
                            />
                            En déplacement
                          </label>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {linkedSlots.map((slot: any) => (
                        <Badge key={slot.id} variant="secondary">{slotLabel(slot)}</Badge>
                      ))}
                    </div>
                    {tasks.length ? <p className="mt-2 text-sm">{tasks.join(" · ")}</p> : null}
                  </div>
                );
              }) : <EmptyState title="Aucune personne affectée" />}
            </CardContent>
          </Card>
          {(autonomousTeam.data ?? []).length ? (
            <section className="space-y-3">
              <h3 className="font-semibold text-icc-violet">{focusDate ? "Services autonomes prévus ce jour-là" : "Services autonomes prévus sur la période"}</h3>
              <p className="text-xs text-muted-foreground">Affichage contextuel uniquement : ces plannings restent gérés dans Services autonomes.</p>
              {(autonomousTeam.data ?? []).map((slot: any) => (
                <div key={slot.id} className="space-y-1 border-b pb-3 last:border-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b className="text-sm">{slot.serviceName}</b>
                    <span className="text-xs text-muted-foreground">{formatDate(String(slot.starts_at).slice(0, 10))} · {String(slot.starts_at).slice(11, 16)}</span>
                  </div>
                  <p className="text-sm">{slot.people.length ? slot.people.join(" · ") : "Personne affectée"}</p>
                  {slot.notes ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">{slot.notes}</p> : null}
                </div>
              ))}
            </section>
          ) : null}
        </TabsContent>
        <TabsContent value="documents">
          <Card>
            <CardHeader><CardTitle>Documents & notes</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              {isStaff ? <>
                <section className="space-y-2 rounded-xl border p-3">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Link2 className="size-4" /> Ajouter un lien</h3>
                  <Input value={documentTitle} onChange={(e) => setDocumentTitle(e.target.value)} placeholder="Nom du lien" />
                  <Input value={documentUrl} onChange={(e) => setDocumentUrl(e.target.value)} placeholder="https://…" inputMode="url" />
                  <div className="flex justify-end"><Button size="sm" disabled={addDocumentLink.isPending} onClick={() => addDocumentLink.mutate()}><Plus className="mr-1 size-4" /> Ajouter le lien</Button></div>
                </section>
                <section className="space-y-2 rounded-xl border p-3">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Paperclip className="size-4" /> Ajouter une image ou un fichier</h3>
                  <Input type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv" disabled={addDocumentFile.isPending} onChange={(e) => { const file = e.target.files?.[0]; if (file) addDocumentFile.mutate(file); e.currentTarget.value = ""; }} />
                  <p className="text-xs text-muted-foreground">Images, PDF et documents · 25 Mo maximum par fichier.</p>
                </section>
                <section className="space-y-2 rounded-xl border p-3">
                  <h3 className="text-sm font-semibold">Ajouter une note</h3>
                  <Textarea value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} placeholder="Écris une note utile à l’équipe…" rows={3} />
                  <div className="flex justify-end"><Button size="sm" disabled={addProgramNote.isPending || !noteDraft.trim()} onClick={() => addProgramNote.mutate()}><Plus className="mr-1 size-4" /> Ajouter la note</Button></div>
                </section>
              </> : null}
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Fichiers et liens</h3>
                {(documents.data ?? []).filter((d) => d.program_id === id).length ? (documents.data ?? []).filter((d) => d.program_id === id).map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <a id={`program-document-${d.id}`} href={d.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-words font-semibold text-icc-violet underline">{d.title}</a>
                    {isStaff ? <Button type="button" size="icon" variant="ghost" aria-label={`Supprimer ${d.title}`} title="Supprimer" disabled={deleteProgramDocument.isPending} onClick={() => { if (window.confirm(`Supprimer « ${d.title} » ?`)) deleteProgramDocument.mutate(d); }}><Trash2 className="size-4 text-destructive" /></Button> : null}
                  </div>
                )) : <p className="text-sm text-muted-foreground">Aucun fichier ou lien ajouté.</p>}
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Notes</h3>
                {(notes.data ?? []).filter((n) => n.entity === "program" && n.entity_id === id).length ? (notes.data ?? []).filter((n) => n.entity === "program" && n.entity_id === id).map((n) => (
                  <div key={n.id} className="flex items-start justify-between gap-3 rounded-lg bg-muted p-3 text-sm">
                    <div className="min-w-0 flex-1 whitespace-pre-wrap">{n.body}<p className="mt-2 text-xs text-muted-foreground">{n.author_name} · {formatDateTime(n.created_at)}</p></div>
                    {isStaff ? <Button type="button" size="icon" variant="ghost" aria-label="Supprimer la note" title="Supprimer" disabled={deleteProgramNote.isPending} onClick={() => { if (window.confirm("Supprimer cette note ?")) deleteProgramNote.mutate(n); }}><Trash2 className="size-4 text-destructive" /></Button> : null}
                  </div>
                )) : <p className="text-sm text-muted-foreground">Aucune note ajoutée.</p>}
              </section>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="post-service" className="space-y-4">
          <div className="space-y-1">
            <h2 className="font-semibold text-icc-violet">Bilan collectif du programme</h2>
            <p className="text-sm text-muted-foreground">Un seul bilan pour toutes les personnes et tous les services ayant participé. Une personne ayant servi peut le remplir pour l’équipe, puis le compléter ou le modifier plus tard.</p>
          </div>
          {postService.isLoading ? <Skeleton className="h-28" /> : (
            <Card>
              <CardContent className="space-y-4 pt-6">
                <div className="space-y-1"><label className="text-sm font-medium">Ce qui s’est bien passé</label><Textarea value={postServiceDraft.went_well} onChange={(e) => setPostServiceDraft(v => ({...v, went_well:e.target.value}))} placeholder="Les points positifs à retenir…" disabled={!canEditPostService} /></div>
                <div className="space-y-1"><label className="text-sm font-medium">Difficultés rencontrées</label><Textarea value={postServiceDraft.difficulties} onChange={(e) => setPostServiceDraft(v => ({...v, difficulties:e.target.value}))} placeholder="Les difficultés ou imprévus…" disabled={!canEditPostService} /></div>
                <div className="space-y-1"><label className="text-sm font-medium">Améliorations à envisager</label><Textarea value={postServiceDraft.to_improve} onChange={(e) => setPostServiceDraft(v => ({...v, to_improve:e.target.value}))} placeholder="Ce que l’équipe pourrait ajuster…" disabled={!canEditPostService} /></div>
                <div className="space-y-1"><label className="text-sm font-medium">Remarques complémentaires</label><Textarea value={postServiceDraft.summary} onChange={(e) => setPostServiceDraft(v => ({...v, summary:e.target.value}))} placeholder="Autres éléments à garder en mémoire…" disabled={!canEditPostService} /></div>
                <div className="space-y-1"><label className="text-sm font-medium">Besoins ou points à transmettre</label><Textarea value={postServiceDraft.needs} onChange={(e) => setPostServiceDraft(v => ({...v, needs:e.target.value}))} placeholder="Un besoin ou une information utile pour la suite…" disabled={!canEditPostService} /></div>
                {canEditPostService ? <div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">{postService.data ? "Bilan modifiable à tout moment." : "Aucun bilan enregistré pour le moment."}</span><Button onClick={() => savePostService.mutate()} disabled={savePostService.isPending}>{savePostService.isPending ? "Enregistrement…" : postService.data ? "Enregistrer les modifications" : "Enregistrer le bilan"}</Button></div> : <p className="text-sm text-muted-foreground">Le bilan est consultable ici. Une personne affectée ayant servi peut le compléter ou le modifier.</p>}
              </CardContent>
            </Card>
          )}
        </TabsContent>
        <TabsContent value="timeline">
          <Card>
            <CardHeader>
              <CardTitle>Histoire du programme</CardTitle>
            </CardHeader>
            <CardContent>
              {(timeline.data ?? []).map((e) => (
                <p key={e.id} className="mb-2 text-sm">
                  <b>{e.action}</b>
                  {e.detail ? ` — ${e.detail}` : ""}
                  <span className="block text-xs text-muted-foreground">
                    {e.actor_name ?? "Système"} · {formatDateTime(e.occurred_at)}
                  </span>
                </p>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajouter plusieurs tâches</DialogTitle>
          </DialogHeader>
          <Textarea
            rows={10}
            placeholder="Une tâche par ligne"
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBulkOpen(false)}>
              Annuler
            </Button>
            <Button onClick={() => addBulk.mutate()}>Ajouter les tâches</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Importer les tâches d’un modèle</DialogTitle>
          </DialogHeader>
          <Select value={selectedModel} onValueChange={chooseModel}>
            <SelectTrigger>
              <SelectValue placeholder="Choisir un modèle" />
            </SelectTrigger>
            <SelectContent>
              {(taskTemplates.data ?? []).map((m: any) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {chosenModel ? (
            <div className="space-y-2">
              {(Array.isArray(chosenModel.tasks) ? chosenModel.tasks : []).map((task: any, index: number) => (
                <label key={task.title + "-" + index} className="flex items-center gap-3 rounded-lg border p-3">
                  <input
                    type="checkbox"
                    checked={selectedTitles.includes(task.title)}
                    onChange={(e) =>
                      setSelectedTitles((x) =>
                        e.target.checked ? [...x, task.title] : x.filter((v) => v !== task.title),
                      )
                    }
                  />
                  <span className="flex-1">{task.title}<span className="block text-xs text-muted-foreground">{task.priority && task.priority !== "normale" ? task.priority : ""}{task.due_offset_days != null ? " · J" + (task.due_offset_days >= 0 ? "+" : "") + task.due_offset_days : ""}</span></span>
                </label>
              ))}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setImportOpen(false)}>
              Annuler
            </Button>
            <Button onClick={() => importTasks.mutate()}>Importer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={saveModelOpen} onOpenChange={setSaveModelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Réutiliser les tâches de ce programme</DialogTitle>
          </DialogHeader>
          <Select value={modelMode} onValueChange={(v) => setModelMode(v as "new" | "existing")}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="new">Créer un nouveau modèle</SelectItem>
              <SelectItem value="existing">Ajouter à un modèle existant</SelectItem>
            </SelectContent>
          </Select>
          {modelMode === "new" ? (
            <Input
              placeholder="Nom du nouveau modèle"
              value={newModelName}
              onChange={(e) => setNewModelName(e.target.value)}
            />
          ) : (
            <Select value={targetModel} onValueChange={setTargetModel}>
              <SelectTrigger>
                <SelectValue placeholder="Choisir le modèle" />
              </SelectTrigger>
              <SelectContent>
                {(taskTemplates.data ?? []).map((m: any) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSaveModelOpen(false)}>
              Annuler
            </Button>
            <Button onClick={() => saveTasksToModel.mutate()}>Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    
</AppShell>
  );
}
function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p>
      <p className="text-sm">{value}</p>
    </div>
  );
}
