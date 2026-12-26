import { programError } from "@/lib/program-errors";
import { useProgramEditorPermissions } from "@/hooks/useProgramEditorPermissions";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Copy, Pencil, Plus, Files } from "lucide-react";
import { toast } from "sonner";
import { RecurrenceFields } from "@/components/programs/RecurrenceFields";
import { recurrenceDates, type RecurrenceRule } from "@/lib/recurrence";
import {
  PROGRAM_EDITOR_AUDIENCE_OPTIONS,
  PROGRAM_EDITOR_FORMAT_OPTIONS,
  PROGRAM_EDITOR_TYPE_OPTIONS,
  PROGRAM_RECURRENCE_OPTIONS,
} from "@/lib/programLabels";
import { AppShell, EmptyState } from "@/components/AppShell";
import { Field, newId } from "@/components/admin/form-kit";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { logAction, polesQuery, programModelsQuery, type ProgramModel } from "@/lib/icc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/modeles")({
  head: () => ({
    meta: [
      { title: "Modèles de programme — COM ICC Le Mans" },
      {
        name: "description",
        content: "Modèles réutilisables : services à prévoir et tâches enrichies.",
      },
    ],
  }),
  component: Modeles,
});

type RichTask = {
  title: string;
  pole_id?: string | null;
  priority?: string;
  due_offset_days?: number | null;
};
type Draft = {
  id: string | null;
  name: string;
  description: string;
  program_type: string;
  format: string;
  audience: string;
  schedule: {
    frequency: string;
    start: string;
    until: string;
    start_time: string;
    end_time: string;
    rule: RecurrenceRule;
  };
  tasks: string;
  poles: string[];
  checklist: string;
  notification_rules: string[];
};
const EMPTY: Draft = {
  id: null,
  schedule: { frequency: "hebdo", start: "", until: "", start_time: "", end_time: "", rule: {} },
  name: "",
  description: "",
  program_type: "",
  format: "",
  audience: "",
  tasks: "",
  poles: [],
  checklist: "",
  notification_rules: [],
};
const arr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const obj = (v: unknown): Record<string, any> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {};
const modelAny = (m: ProgramModel) => m as any;

function parseTasks(text: string, poles: Array<{ id: string; name: string }>): RichTask[] {
  const byName = new Map(poles.map((p) => [p.name.trim().toLowerCase(), p.id]));
  return text
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((line) => {
      const [titleRaw, poleRaw, priorityRaw, offsetRaw] = line.split("|").map((x) => x?.trim());
      const title = titleRaw || line;
      const pole_id = poleRaw ? (byName.get(poleRaw.toLowerCase()) ?? null) : null;
      const priority = ["basse", "normale", "haute"].includes((priorityRaw || "").toLowerCase())
        ? priorityRaw!.toLowerCase()
        : "normale";
      const m = (offsetRaw || "").match(/^J([+-]\d+|0)$/i);
      const due_offset_days = m ? Number(m[1]) : null;
      return { title, pole_id, priority, due_offset_days };
    });
}

function Modeles() {
  const models = useQuery(programModelsQuery),
    poles = useQuery(polesQuery),
    taskTemplates = useQuery({ queryKey: ["task-template-models"], queryFn: async () => {
      const { data, error } = await (supabase as any).from("task_template_models").select("*").eq("deleted", false).eq("archived", false).order("name");
      if (error) throw error;
      return data ?? [];
    } }),
    templateLinks = useQuery({ queryKey: ["task-template-model-links"], queryFn: async () => {
      const { data, error } = await (supabase as any).from("task_template_model_program_links").select("task_template_model_id,program_model_id").order("created_at");
      if (error) throw error;
      return data ?? [];
    } }),
    qc = useQueryClient();
  const archivedPoles = useQuery({
    queryKey: ["archived-poles-for-models"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("poles").select("id, name").eq("deleted", false).eq("archived", true);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { member } = useCurrentRole();
  const permissions = useProgramEditorPermissions();
  const isStaff = !!permissions.data && permissions.data.model_scope !== "interdit" && (['tous', 'all'].includes(permissions.data.model_scope) || permissions.data.model_poles.length > 0);
  const [draft, setDraft] = useState<Draft | null>(null),
    [arch, setArch] = useState(false);
  const [propagationOpen, setPropagationOpen] = useState(false);
  const [propagationScope, setPropagationScope] = useState<"future" | "past" | "from_date" | "model_only">("future");
  const [propagationDate, setPropagationDate] = useState("");
  const [generation, setGeneration] = useState<{
    model: ProgramModel;
    start: string;
    until: string;
  } | null>(null);
  const poleName = new Map([
    ...(poles.data ?? []).map((p) => [p.id, p.name] as const),
    ...(archivedPoles.data ?? []).map((p: { id: string; name: string }) => [p.id, p.name] as const),
  ]);
  const archivedPoleIds = new Set((archivedPoles.data ?? []).map((p: { id: string }) => p.id));
  const activePoles = (poles.data ?? []).filter((p) => !p.archived);
  const rows = (models.data ?? []).filter((m) => (arch ? m.archived : !m.archived));
  const refresh = () => qc.invalidateQueries({ queryKey: ["program-models"] });

  const save = useMutation({
    mutationFn: async ({ v, scope, fromDate }: { v: Draft; scope: "future" | "past" | "from_date" | "model_only"; fromDate?: string }) => {
      const name = v.name.trim();
      if (!name) throw new Error("Le nom du modèle est obligatoire.");
      const dates = recurrenceDates(
        v.schedule.start,
        v.schedule.until,
        v.schedule.frequency,
        v.schedule.rule,
      );
      const modelId = v.id ?? newId("mdl");
      const rich = parseTasks(v.checklist, activePoles);
      const allowed = await (supabase as any).rpc("can_manage_program_model", { p_poles: v.poles });
      if (allowed.error) throw allowed.error;
      if (!allowed.data) throw new Error("Vous ne pouvez pas gérer les modèles de ces pôles. Contactez la responsable pour vérifier vos accès aux modèles.");
      if (dates.length) {
        const check = await (supabase as any).rpc("check_program_write_access", { p_program_id: null, p_poles: v.poles, p_task_poles: rich.map(t => t.pole_id || (v.poles.length === 1 ? v.poles[0] : null)), p_generate: true });
        if (check.error) throw check.error;
      }
      const checklist = rich.map((t) => t.title);
      const payload: any = {
        schedule: v.schedule,
        name,
        description: v.description.trim() || null,
        program_type: v.program_type.trim() || null,
        format: v.format.trim() || null,
        audience: v.audience.trim() || null,
        tasks: v.tasks.trim() || null,
        poles: v.poles,
        checklist,
        task_templates: rich,
        notification_rules: v.notification_rules.filter((rule) => !["response_deadline", "staffing_alert"].includes(rule)),
      };
      const table: any = supabase.from("program_models");
      if (v.id) {
        const currentModel = (models.data ?? []).find((m) => m.id === v.id);
        if (!currentModel) throw new Error("Le modèle n’a pas pu être rechargé. Actualisez la page puis réessayez.");
        const current = modelAny(currentModel);
        payload.version = Number(current?.version || 1) + 1;
        const oldSnapshot = {
          name: current.name ?? "",
          description: current.description ?? "",
          program_type: current.program_type ?? "",
          format: current.format ?? "",
          audience: current.audience ?? "",
          tasks: current.tasks ?? "",
          poles: current.poles ?? [],
          schedule: current.schedule ?? {},
          notification_rules: current.notification_rules ?? [],
        };
        const { error } = await table.update(payload).eq("id", v.id);
        if (error) throw error;
        const { error: propagationError } = await (supabase as any).rpc("propagate_program_model_changes", {
          p_model_id: v.id,
          p_old: oldSnapshot,
          p_new: payload,
          p_scope: scope,
          p_from_date: scope === "from_date" ? fromDate : null,
        });
        if (propagationError) throw propagationError;
      } else {
        const { error } = await table.insert({ id: modelId, version: 1, ...payload });
        if (error) throw error;
      }

      // La checklist du modèle de programme est également enregistrée dans la bibliothèque centrale.
      const { data: linkedTemplates, error: linksReadError } = await (supabase as any)
        .from("task_template_model_program_links")
        .select("task_template_model_id")
        .eq("program_model_id", modelId)
        .order("created_at", { ascending: true });
      if (linksReadError) throw linksReadError;
      const linkedTemplateId = linkedTemplates?.[0]?.task_template_model_id as string | undefined;
      if (linkedTemplateId) {
        const { data: existingTemplate, error: templateReadError } = await (supabase as any)
          .from("task_template_models")
          .select("version")
          .eq("id", linkedTemplateId)
          .maybeSingle();
        if (templateReadError) throw templateReadError;
        const { error: templateUpdateError } = await (supabase as any)
          .from("task_template_models")
          .update({
            name: `${name} — checklist`,
            description: v.description.trim() || null,
            tasks: rich,
            poles: v.poles,
            version: Number(existingTemplate?.version ?? 1) + 1,
          })
          .eq("id", linkedTemplateId);
        if (templateUpdateError) throw templateUpdateError;
      } else if (rich.length) {
        const templateId = `ttm_${crypto.randomUUID().replace(/-/g, "")}`;
        const { error: templateInsertError } = await (supabase as any)
          .from("task_template_models")
          .insert({
            id: templateId,
            name: `${name} — checklist`,
            description: v.description.trim() || null,
            tasks: rich,
            poles: v.poles,
            version: 1,
            created_by: (await supabase.auth.getUser()).data.user?.id ?? null,
          });
        if (templateInsertError) throw templateInsertError;
        const { error: linkInsertError } = await (supabase as any)
          .from("task_template_model_program_links")
          .insert({ task_template_model_id: templateId, program_model_id: modelId });
        if (linkInsertError) throw linkInsertError;
      }
      setDraft((current) => (current ? { ...current, id: modelId } : current));
      // Une modification met à jour le modèle uniquement. La génération des occurrences
      // est réservée à la création initiale d’un nouveau modèle.
      if (!v.id && dates.length) {
        const { error } = await (supabase as any).rpc("generate_model_programs", {
          p_model_id: modelId,
          p_dates: dates,
        });
        if (error) throw error;
      }
      // L'enregistrement du modèle n'envoie aucune notification : seules les affectations réelles en déclenchent.
      // Le journal d’audit ne doit jamais transformer un enregistrement réussi en erreur visible.
      await logAction({
        action: v.id ? "modele_modifie" : "modele_cree",
        entity: "program_model",
        entityId: v.id ?? name,
        detail: name,
        actorName: member?.full_name,
      }).catch(() => undefined);
    },
    onSuccess: () => {
      toast.success("Modèle enregistré.");
      setDraft(null);
      refresh();
      qc.invalidateQueries({ queryKey: ["programs"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["task-template-models"] });
      qc.invalidateQueries({ queryKey: ["task-template-model-links"] });
    },
    onError: (e: Error) => toast.error(programError(e)),
  });

  const toggle = useMutation({
    mutationFn: async (m: ProgramModel) => {
      const { error } = await supabase
        .from("program_models")
        .update({ archived: !m.archived })
        .eq("id", m.id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });

  const duplicate = useMutation({
    mutationFn: async (m: ProgramModel) => {
      const mm = modelAny(m);
      const id = newId("mdl");
      const payload: any = {
        ...mm,
        id,
        name: `${m.name} — copie`,
        archived: false,
        version: 1,
        created_at: undefined,
        updated_at: undefined,
      };
      delete payload.created_at;
      delete payload.updated_at;
      const { error } = await (supabase.from("program_models") as any).insert(payload);
      if (error) throw error;
      await logAction({
        action: "modele_duplique",
        entity: "program_model",
        entityId: id,
        detail: m.name,
        actorName: member?.full_name,
      });
    },
    onSuccess: () => {
      toast.success("Modèle dupliqué");
      refresh();
    },
    onError: (e: Error) => toast.error(programError(e)),
  });

  const instantiate = useMutation({
    mutationFn: async () => {
      if (!generation) throw new Error("Choisis une date.");
      const schedule = (generation.model as any).schedule ?? EMPTY.schedule;
      const dates = recurrenceDates(
        generation.start,
        generation.until,
        schedule.frequency ?? "hebdo",
        schedule.rule ?? {},
      );
      const { data, error } = await (supabase as any).rpc("generate_model_programs", {
        p_model_id: generation.model.id,
        p_dates: dates,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      setGeneration(null);
      toast.success("Programmes ajoutés au planning");
      qc.invalidateQueries({ queryKey: ["programs"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e: Error) => toast.error(programError(e)),
  });

  const editDraft = (m: ProgramModel): Draft => {
    const mm = modelAny(m);
    const linkedTemplateId = (templateLinks.data ?? []).find((link: any) => link.program_model_id === m.id)?.task_template_model_id;
    const centralTemplate = (taskTemplates.data ?? []).find((template: any) => template.id === linkedTemplateId);
    const rich: RichTask[] = Array.isArray(centralTemplate?.tasks)
      ? centralTemplate.tasks
      : Array.isArray(mm.task_templates) && mm.task_templates.length
        ? mm.task_templates
        : arr(m.checklist).map((title) => ({ title }));
    return {
      schedule: { ...EMPTY.schedule, ...(mm.schedule ?? {}) },
      id: m.id,
      name: m.name,
      description: m.description ?? "",
      program_type: m.program_type ?? "",
      format: m.format ?? "",
      audience: m.audience ?? "",
      tasks: m.tasks ?? "",
      poles: arr(m.poles).filter((poleId) => !archivedPoleIds.has(poleId)),
      checklist: rich
        .map((t) =>
          [
            t.title,
            t.pole_id ? (poleName.get(t.pole_id) ?? t.pole_id) : "",
            t.priority && t.priority !== "normale" ? t.priority : "",
            t.due_offset_days != null
              ? `J${t.due_offset_days >= 0 ? "+" : ""}${t.due_offset_days}`
              : "",
          ]
            .join(" | "),
        )
        .join("\n"),
      notification_rules: arr(mm.notification_rules).filter((rule) => rule !== "response_deadline"),
    };
  };

  return (
    <AppShell
      title="Modèles de programme"
      subtitle="Préparez les services à prévoir et les tâches réutilisables."
      actions={
        <>
          <Button variant="outline" size="sm" onClick={() => setArch((v) => !v)}>
            {arch ? "Voir les modèles actifs" : "Voir les archives"}
          </Button>
          {isStaff ? (
            <Button size="sm" onClick={() => setDraft({ ...EMPTY })}>
              <Plus className="mr-1 size-4" />
              Nouveau modèle
            </Button>
          ) : null}
        </>
      }
    >
      {(models.isLoading || taskTemplates.isLoading || templateLinks.isLoading || poles.isLoading) ? (
        <Skeleton className="h-60 rounded-xl" />
      ) : rows.length === 0 ? (
        <EmptyState title={arch ? "Aucun modèle archivé" : "Aucun modèle"} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((m) => {
            const mm = modelAny(m);
            const linkedTemplateId = (templateLinks.data ?? []).find((link: any) => link.program_model_id === m.id)?.task_template_model_id;
            const centralTemplate = (taskTemplates.data ?? []).find((template: any) => template.id === linkedTemplateId);
            const checklistTitles = Array.isArray(centralTemplate?.tasks)
              ? centralTemplate.tasks.map((task: any) => task.title).filter(Boolean)
              : arr(m.checklist);
            return (
              <Card key={m.id}>
                <CardContent className="space-y-3 p-5">
                  <div className="flex justify-between gap-2">
                    <div>
                      <b>{m.name}</b>
                      <p className="text-[11px] text-muted-foreground">Version {mm.version ?? 1}</p>
                    </div>
                    {m.program_type ? <Badge variant="secondary">{m.program_type}</Badge> : null}
                  </div>
                  {m.description ? (
                    <p className="text-sm text-muted-foreground">{m.description}</p>
                  ) : null}
                  <div>
                    <p className="mb-1 text-xs font-semibold">Services à prévoir</p>
                    <div className="flex flex-wrap gap-1">
                      {arr(m.poles).map((pid) => (
                        <Badge key={pid} variant={archivedPoleIds.has(pid) ? "secondary" : "outline"} className={archivedPoleIds.has(pid) ? "text-muted-foreground" : undefined}>
                          {poleName.get(pid) ?? "Pôle indisponible"}{archivedPoleIds.has(pid) ? " · Archivé" : ""}
                        </Badge>
                      ))}
                    </div>
                  </div>
{checklistTitles.length ? (
                    <div>
                      <p className="mb-1 text-xs font-semibold">Tâches générées</p>
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {checklistTitles.slice(0, 6).map((x: string) => <li key={x}>□ {x}</li>)}
                      </ul>
                      {checklistTitles.length > 6 ? (
                        <p className="mt-1 text-[11px] text-muted-foreground">+ {checklistTitles.length - 6} autre(s)</p>
                      ) : null}
                    </div>
                  ) : null}
                  {isStaff ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={instantiate.isPending || m.archived}
                        onClick={() => setGeneration({ model: m, start: mm.schedule?.start ?? "", until: mm.schedule?.until ?? "" })}
                      >
                        <Copy className="mr-1 size-4" /> Ajouter au planning
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => duplicate.mutate(m)}>
                        <Files className="mr-1 size-4" /> Dupliquer
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setDraft(editDraft(m))}>
                        <Pencil className="mr-1 size-4" /> Modifier
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => toggle.mutate(m)}>
                        {m.archived ? <ArchiveRestore className="mr-1 size-4" /> : <Archive className="mr-1 size-4" />}
                        {m.archived ? "Restaurer" : "Archiver"}
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!generation} onOpenChange={(o) => { if (!o) setGeneration(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ajouter au planning</DialogTitle></DialogHeader>
          {generation ? (
            <div className="space-y-3">
              <p>{generation.model.name}</p>
              <Field label="Première date">
                <Input type="date" value={generation.start} onChange={(e) => setGeneration({ ...generation, start: e.target.value })} />
              </Field>
              <Field label="Répéter jusqu’au">
                <Input type="date" min={generation.start} value={generation.until} onChange={(e) => setGeneration({ ...generation, until: e.target.value })} />
              </Field>
              <p className="text-sm">Chaque programme pourra être adapté individuellement.</p>
            </div>
          ) : null}
          <DialogFooter><Button disabled={instantiate.isPending} onClick={() => instantiate.mutate()}>Ajouter au planning</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={propagationOpen} onOpenChange={setPropagationOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Appliquer les modifications du modèle</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Choisissez les programmes concernés. Aucun nouveau programme ne sera créé. Les champs modifiés manuellement dans une occurrence seront conservés.</p>
            <div className="space-y-2">
              {([
                ["future", "Uniquement les occurrences à venir"],
                ["past", "Toutes les anciennes occurrences, depuis le début"],
                ["from_date", "Les anciennes occurrences à partir d’une date"],
                ["model_only", "Modifier le modèle uniquement, sans toucher aux occurrences"],
              ] as const).map(([value, label]) => (
                <label key={value} className="flex items-start gap-2 rounded-lg border p-3 text-sm">
                  <input type="radio" name="model-propagation-scope" checked={propagationScope === value} onChange={() => setPropagationScope(value)} className="mt-0.5" />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            {propagationScope === "from_date" ? (
              <Field label="À partir du">
                <Input type="date" value={propagationDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setPropagationDate(e.target.value)} />
              </Field>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPropagationOpen(false)}>Annuler</Button>
            <Button disabled={save.isPending || (propagationScope === "from_date" && !propagationDate)} onClick={() => {
              if (!draft) return;
              setPropagationOpen(false);
              save.mutate({ v: draft, scope: propagationScope, fromDate: propagationDate });
            }}>Confirmer et enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!draft} onOpenChange={(o) => { if (!o) setDraft(null); }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{draft?.id ? "Modifier le modèle" : "Nouveau modèle"}</DialogTitle></DialogHeader>
          {draft ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nom du modèle">
                  <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </Field>

              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Récurrence">
                  <select
                    className="h-10 w-full rounded-md border bg-background px-3"
                    value={draft.schedule.frequency}
                    onChange={(e) => setDraft({ ...draft, schedule: { ...draft.schedule, frequency: e.target.value } })}
                  >
                    {PROGRAM_RECURRENCE_OPTIONS.filter(([v]) => v !== "ponctuel").map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
                <Field label="Première date">
                  <Input type="date" value={draft.schedule.start} onChange={(e) => setDraft({ ...draft, schedule: { ...draft.schedule, start: e.target.value } })} />
                </Field>
                <Field label="Heure de début">
                  <Input type="time" value={draft.schedule.start_time} onChange={(e) => setDraft({ ...draft, schedule: { ...draft.schedule, start_time: e.target.value } })} />
                </Field>
                <Field label="Heure de fin">
                  <Input type="time" value={draft.schedule.end_time} onChange={(e) => setDraft({ ...draft, schedule: { ...draft.schedule, end_time: e.target.value } })} />
                </Field>
              </div>
              <RecurrenceFields
                frequency={draft.schedule.frequency}
                start={draft.schedule.start}
                until={draft.schedule.until}
                rule={draft.schedule.rule}
                onChange={(until, rule) => setDraft({ ...draft, schedule: { ...draft.schedule, until, rule } })}
              />
              <Field label="Description">
                <Textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </Field>

              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Type">
                  <Select value={draft.program_type || "__none"} onValueChange={(v) => setDraft({ ...draft, program_type: v === "__none" ? "" : v })}>
                    <SelectTrigger><SelectValue placeholder="Non renseigné" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">Non renseigné</SelectItem>
                      {PROGRAM_EDITOR_TYPE_OPTIONS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Format">
                  <Select value={draft.format || "__none"} onValueChange={(v) => setDraft({ ...draft, format: v === "__none" ? "" : v })}>
                    <SelectTrigger><SelectValue placeholder="Non renseigné" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">Non renseigné</SelectItem>
                      {PROGRAM_EDITOR_FORMAT_OPTIONS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Public">
                  <Select value={draft.audience || "__none"} onValueChange={(v) => setDraft({ ...draft, audience: v === "__none" ? "" : v })}>
                    <SelectTrigger><SelectValue placeholder="Non renseigné" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">Non renseigné</SelectItem>
                      {PROGRAM_EDITOR_AUDIENCE_OPTIONS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <p className="-mt-2 text-xs text-muted-foreground">Ces trois listes utilisent exactement les mêmes valeurs que la fiche Programme.</p>

              <Field label="Consignes générales du programme (tous les pôles)">
                <Textarea value={draft.tasks} onChange={(e) => setDraft({ ...draft, tasks: e.target.value })} />
              </Field>
              <Field label="Services à prévoir">
                <div className="space-y-2">
                  {activePoles.map((p) => {
                    const on = draft.poles.includes(p.id);
                    return (
                      <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border p-2">
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, poles: on ? draft.poles.filter((x) => x !== p.id) : [...draft.poles, p.id] })}
                          className={on ? "rounded-full bg-icc-violet px-3 py-1 text-xs font-bold text-white" : "rounded-full border px-3 py-1 text-xs"}
                        >
                          {p.name}
                        </button>

                      </div>
                    );
                  })}
                </div>
              </Field>

              <Field label="Tâches modèles enrichies par pôle">
                <Textarea rows={7} value={draft.checklist} onChange={(e) => setDraft({ ...draft, checklist: e.target.value })} />
                <p className="mt-1 text-xs text-muted-foreground">
                  Une ligne par tâche. Format optionnel : <b>Titre | Pôle | priorité | J-2</b>. Exemple : “Préparer les visuels | Stories | haute | J-2”. Cette checklist est synchronisée dans la bibliothèque centrale pour être réutilisée par les programmes.
                </p>
              </Field>
              <Field label="Notifications par défaut">
                <div className="flex flex-wrap gap-2">
                  {[
                    { k: "program_reminder", l: "Rappel avant programme" },
                  ].map((x) => {
                    const on = draft.notification_rules.includes(x.k);
                    return (
                      <button
                        key={x.k}
                        type="button"
                        onClick={() => setDraft({ ...draft, notification_rules: on ? draft.notification_rules.filter((v) => v !== x.k) : [...draft.notification_rules, x.k] })}
                        className={on ? "rounded-full bg-icc-violet px-3 py-1 text-xs font-bold text-white" : "rounded-full border px-3 py-1 text-xs"}
                      >
                        {x.l}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                À l’enregistrement, vous choisissez la portée des changements : futurs programmes, anciennes occurrences à partir d’une date, toutes les anciennes occurrences ou modèle uniquement. Les champs du programme personnalisés manuellement sont préservés.
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDraft(null)}>Annuler</Button>
            <Button disabled={save.isPending} onClick={() => {
              if (!draft) return;
              if (draft.id) {
                setPropagationScope("future");
                setPropagationDate("");
                setPropagationOpen(true);
              } else {
                save.mutate({ v: draft, scope: "model_only" });
              }
            }}>Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
