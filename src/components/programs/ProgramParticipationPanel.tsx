import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentRole } from "@/hooks/useAuth";
import { dedupeMembersByName, logAction } from "@/lib/icc";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";

type Assignment = { id: string; pole_id: string; tasks?: string | null };
type Props = { programId: string; assignments: Assignment[]; members: any[]; poles: any[] };

export function ProgramParticipationPanel({ programId, assignments, members, poles }: Props) {
  const { isStaff, member } = useCurrentRole();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const activePoles = useMemo(() => poles.filter((p) => !p.archived && !p.deleted), [poles]);
  const assignmentRows = useQuery({
    queryKey: ["program-direct-team", programId, assignments.map((a) => a.id).join(",")],
    queryFn: async () => {
      const ids = assignments.map((a) => a.id);
      if (!ids.length) return [];
      const { data, error } = await (supabase as any).from("program_assignment_members")
        .select("id,assignment_id,member_id,assignment_mode,process_status,assigned_at")
        .in("assignment_id", ids).order("assigned_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
  const memberships = useQuery({
    queryKey: ["program-direct-team-memberships", programId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("member_poles").select("member_id,pole_id");
      if (error) throw error;
      return data ?? [];
    },
  });
  const serviceSlots = useQuery({
    queryKey: ["program-service-slots", programId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("program_service_slots")
        .select("id,program_day_id,start_time,end_time,actual_start_date,position")
        .eq("program_id", programId).order("position");
      if (error) throw error;
      return data ?? [];
    },
  });
  const memberSlots = useQuery({
    queryKey: ["program-member-slots", programId, (assignmentRows.data ?? []).map((x: any) => x.id).sort().join(",")],
    enabled: (assignmentRows.data ?? []).length > 0,
    queryFn: async () => {
      const ids = (assignmentRows.data ?? []).map((x: any) => x.id);
      if (!ids.length) return [];
      const { data, error } = await (supabase as any).from("program_assignment_member_slots")
        .select("assignment_member_id,service_slot_id").in("assignment_member_id", ids);
      if (error) throw error;
      return data ?? [];
    },
  });
  const poleById = useMemo(() => new Map(activePoles.map((p) => [p.id, p.name])), [activePoles]);
  const nameById = useMemo(() => new Map(members.map((m) => [m.id, m.full_name])), [members]);
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["programs"] }),
      qc.invalidateQueries({ queryKey: ["program-direct-team", programId] }),
      qc.invalidateQueries({ queryKey: ["program-member-slots", programId] }),
      qc.invalidateQueries({ queryKey: ["timeline", "program", programId] }),
    ]);
  };
  const assign = useMutation({
    mutationFn: async ({ assignmentId, memberId }: { assignmentId: string; memberId: string }) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      const assignment = assignments.find((a) => a.id === assignmentId);
      if (!assignment || !(memberships.data ?? []).some((m: any) => m.member_id === memberId && m.pole_id === assignment.pole_id)) {
        throw new Error("Cette personne n’est pas rattachée à ce pôle.");
      }
      const { error } = await (supabase as any).rpc("direct_assign_program_member", {
        p_assignment_id: assignmentId, p_member_id: memberId, p_source: "direct",
      });
      if (error) throw error;
      await logAction({
        action: "membre_affecte_service",
        entity: "program",
        entityId: programId,
        detail: (poleById.get(assignment.pole_id) ?? "Service") + " · " + (nameById.get(memberId) ?? "Membre"),
        actorName: member?.full_name,
      });
    },
    onSuccess: refresh,
    onError: (e: any) => toast.error(e.message || "Affectation impossible."),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      const row = (assignmentRows.data ?? []).find((item: any) => item.id === id);
      const assignment = assignments.find((item) => item.id === row?.assignment_id);
      const { error } = await (supabase as any).rpc("remove_direct_program_assignment", {
        p_assignment_member_id: id, p_reason: null,
      });
      if (error) throw error;
      await logAction({
        action: "membre_retire_service",
        entity: "program",
        entityId: programId,
        detail: (poleById.get(assignment?.pole_id ?? "") ?? "Service") + " · " + (nameById.get(row?.member_id) ?? "Membre"),
        actorName: member?.full_name,
      });
    },
    onSuccess: async () => { await refresh(); toast.success("Personne retirée. La trace est conservée dans la timeline."); },
    onError: (e: any) => toast.error(e.message || "Retrait impossible."),
  });
  const setMemberSlots = useMutation({
    mutationFn: async ({ assignmentMemberId, slotIds }: { assignmentMemberId: string; slotIds: string[] }) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      const current = (memberSlots.data ?? []).filter((row: any) => row.assignment_member_id === assignmentMemberId);
      const currentIds = new Set(current.map((row: any) => row.service_slot_id));
      const nextIds = new Set(slotIds);
      const toAdd = slotIds.filter((slotId) => !currentIds.has(slotId));
      const toRemove = [...currentIds].filter((slotId) => !nextIds.has(slotId));
      if (toRemove.length) {
        const { error } = await (supabase as any).from("program_assignment_member_slots")
          .delete().eq("assignment_member_id", assignmentMemberId).in("service_slot_id", toRemove);
        if (error) throw error;
      }
      if (toAdd.length) {
        const { error } = await (supabase as any).from("program_assignment_member_slots").insert(
          toAdd.map((service_slot_id) => ({ assignment_member_id: assignmentMemberId, service_slot_id })),
        );
        if (error) throw error;
      }
      const person = (assignmentRows.data ?? []).find((row: any) => row.id === assignmentMemberId);
      await logAction({
        action: "creneaux_personne_modifies",
        entity: "program",
        entityId: programId,
        detail: (nameById.get(person?.member_id) ?? "Membre") + " · " + slotIds.length + " créneau(x)",
        actorName: member?.full_name,
      });
    },
    onSuccess: refresh,
    onError: (e: any) => toast.error(e.message || "Impossible d’enregistrer les créneaux."),
  });
  const saveInstructions = useMutation({
    mutationFn: async ({ id, tasks }: { id: string; tasks: string }) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      const { error } = await (supabase as any).from("program_assignments").update({ tasks: tasks.trim() || null }).eq("id", id);
      if (error) throw error;
      await logAction({
        action: "consignes_service_modifiees",
        entity: "program",
        entityId: programId,
        detail: (poleById.get(assignments.find((a) => a.id === id)?.pole_id ?? "") ?? "Service") + " : " + (tasks.trim() || "Consignes effacées"),
        actorName: member?.full_name,
      });
    },
    onSuccess: refresh,
    onError: (e: any) => toast.error(e.message || "Consignes non enregistrées."),
  });
  const addPole = useMutation({
    mutationFn: async (poleId: string) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      const { data: existing, error: lookupError } = await (supabase as any).from("program_assignments").select("id,is_active").eq("program_id", programId).eq("pole_id", poleId).maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) {
        const { error } = await (supabase as any).from("program_assignments").update({ is_active: true }).eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any).from("program_assignments").insert({ program_id: programId, pole_id: poleId, tasks: null, is_active: true });
        if (error) throw error;
      }
      await logAction({ action: "service_ajoute_programme", entity: "program", entityId: programId, detail: poleById.get(poleId) ?? "Service", actorName: member?.full_name });
    },
    onSuccess: refresh,
    onError: (e: any) => toast.error(e.message || "Impossible d’ajouter ce service."),
  });
  const removePole = useMutation({
    mutationFn: async (assignment: Assignment) => {
      if (!isStaff) throw new Error("Action réservée à la direction.");
      // Retire d'abord chaque personne via la procédure métier : l'affectation
      // reste traçable et la personne reçoit la notification de retrait.
      const linked = (assignmentRows.data ?? []).filter((row: any) =>
        row.assignment_id === assignment.id &&
        ["direct", "proposal"].includes(row.assignment_mode) &&
        !["covered", "withdrawn", "refused"].includes(row.process_status),
      );
      for (const row of linked) {
        const { error } = await (supabase as any).rpc("remove_direct_program_assignment", {
          p_assignment_member_id: row.id,
          p_reason: "Service retiré du programme",
        });
        if (error) throw error;
      }
      const { error } = await (supabase as any)
        .from("program_assignments")
        .update({ is_active: false })
        .eq("id", assignment.id);
      if (error) throw error;
      await logAction({
        action: "service_retire_programme",
        entity: "program",
        entityId: programId,
        detail: (poleById.get(assignment.pole_id) ?? "Service") +
          (linked.length ? ` · ${linked.length} personne(s) retirée(s)` : ""),
        actorName: member?.full_name,
      });
    },
    onSuccess: async () => { await refresh(); toast.success("Service retiré avec toutes ses personnes affectées. L’historique est conservé."); },
    onError: (e: any) => toast.error(e.message || "Impossible de retirer ce service."),
  });
  if (assignmentRows.isLoading || memberships.isLoading || serviceSlots.isLoading || memberSlots.isLoading) return <p className="text-sm text-muted-foreground">Chargement des équipes…</p>;
  const rows = assignmentRows.data ?? [];
  const activeRows = rows.filter((r: any) => ["direct", "proposal"].includes(r.assignment_mode) && !["covered", "withdrawn", "refused"].includes(r.process_status));
  const q = search.trim().toLocaleLowerCase("fr");
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-semibold text-icc-violet">Services prévus pour ce programme</h3><p className="text-sm text-muted-foreground">Les services sélectionnés dans le modèle ou à la création du programme servent à préparer les affectations. Ils ne créent aucun besoin ouvert et ne déclenchent aucune notification. La direction positionne ensuite les personnes ici.</p></div>
      {isStaff ? <select aria-label="Ajouter un service" className="h-9 rounded-md border bg-background px-3 text-sm" value="" onChange={(e) => e.target.value && addPole.mutate(e.target.value)}><option value="">+ Ajouter un service</option>{activePoles.filter((p) => !assignments.some((a) => a.pole_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : null}
    </div>
    {assignments.length ? assignments.map((assignment) => {
      const poleMembers = dedupeMembersByName(members.filter((m) => (memberships.data ?? []).some((x: any) => x.member_id === m.id && x.pole_id === assignment.pole_id) && !m.deleted && (!q || m.full_name?.toLocaleLowerCase("fr").includes(q))));
      const assigned = activeRows.filter((r: any) => r.assignment_id === assignment.id);
      const assignedByMember = new Map(assigned.map((r: any) => [r.member_id, r]));
      return <section key={assignment.id} className="space-y-3 border-b pb-4 last:border-0">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">{poleById.get(assignment.pole_id) ?? "Service archivé ou indisponible"}</h4><div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{assigned.length} personne(s) affectée(s)</span>{isStaff ? <Button size="sm" variant="ghost" disabled={removePole.isPending} onClick={() => {
        const count = activeRows.filter((r: any) => r.assignment_id === assignment.id).length;
        if (window.confirm(`Retirer le service « ${poleById.get(assignment.pole_id) ?? "Service"} » du programme ? Les ${count} personne(s) affectée(s) seront également retirées et notifiées. L’historique sera conservé.`)) removePole.mutate(assignment);
      }}>Supprimer le service</Button> : null}</div></div>
        {isStaff ? <>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher une personne…" className="h-9" />
          <div className="grid gap-1 sm:grid-cols-2">{poleMembers.map((m) => {
            const assignedRow: any = assignedByMember.get(m.id);
            const isAssigned = !!assignedRow;
            const archived = m.status === "archived" || !!m.archived;
            const inactive = m.status !== "active" || archived;
            return <label key={m.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50">
              <Checkbox checked={isAssigned} disabled={assign.isPending || remove.isPending || (inactive && !isAssigned)} onCheckedChange={(checked) => {
                if (checked === true && !isAssigned) assign.mutate({ assignmentId: assignment.id, memberId: m.id });
                if (checked === false && assignedRow) remove.mutate(assignedRow.id);
              }} />
              <span className={inactive ? "text-muted-foreground" : ""}>{m.full_name}</span>{archived ? <Badge variant="secondary" className="text-muted-foreground">Archivé</Badge> : inactive ? <Badge variant="secondary" className="text-muted-foreground">Inactif</Badge> : null}
            </label>;
          })}</div>
          {serviceSlots.data?.length ? <div className="space-y-2 rounded-lg bg-muted/30 p-3">
            <p className="text-xs font-semibold text-muted-foreground">Créneaux — coche ceux sur lesquels chaque personne intervient :</p>
            {assigned.map((row: any) => {
              const selected = (memberSlots.data ?? []).filter((x: any) => x.assignment_member_id === row.id).map((x: any) => x.service_slot_id);
              return <div key={row.id} className="space-y-1 border-b pb-2 last:border-0">
                <p className="text-sm font-medium">{nameById.get(row.member_id) ?? "Membre"}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {serviceSlots.data.map((slot: any) => <label key={slot.id} className="flex items-center gap-2 text-xs">
                    <Checkbox checked={selected.includes(slot.id)} disabled={setMemberSlots.isPending} onCheckedChange={(checked) => {
                      const next = checked === true ? [...selected, slot.id] : selected.filter((id: string) => id !== slot.id);
                      setMemberSlots.mutate({ assignmentMemberId: row.id, slotIds: next });
                    }} />
                    <span>{slot.actual_start_date ? new Date(slot.actual_start_date + "T12:00:00").toLocaleDateString("fr-FR") + " · " : ""}{String(slot.start_time ?? "").slice(0,5)}–{String(slot.end_time ?? "").slice(0,5)}</span>
                  </label>)}
                </div>
              </div>;
            })}
          </div> : null}
          <Instructions assignment={assignment} onSave={(tasks) => saveInstructions.mutate({ id: assignment.id, tasks })} saving={saveInstructions.isPending} />
        </> : assignment.tasks ? <p className="text-sm text-muted-foreground">{assignment.tasks}</p> : null}
      </section>;
    }) : <p className="text-sm text-muted-foreground">Aucun service n’a encore été ajouté à ce programme.</p>}
  </div>;
}

function Instructions({ assignment, onSave, saving }: { assignment: Assignment; onSave: (value: string) => void; saving: boolean }) {
  const [value, setValue] = useState(assignment.tasks ?? "");
  return <div className="space-y-2"><label className="text-xs font-semibold text-muted-foreground">Consignes propres à ce service</label><Textarea value={value} onChange={(e) => setValue(e.target.value)} placeholder="Décris les tâches et attentes propres à ce service…" rows={2} /><div className="flex justify-end"><Button size="sm" variant="outline" disabled={saving || value === (assignment.tasks ?? "")} onClick={() => onSave(value)}>Enregistrer les consignes</Button></div></div>;
}
