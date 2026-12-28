import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
type Tables = Database["public"]["Tables"];
/** Retourne une seule fiche par nom de membre, en privilégiant l'état le plus actuel. */
export function dedupeMembersByName<T extends { id: string; full_name?: string | null; status?: string | null; updated_at?: string | null; created_at?: string | null }>(members: T[]): T[] {
  const rank = (status: string | null | undefined) => status === "active" ? 0 : status === "inactive" ? 1 : status === "archived" ? 2 : 3;
  const unique = new Map<string, T>();
  for (const member of members) {
    const name = String(member.full_name ?? "").trim().replace(/\\s+/g, " ").toLocaleLowerCase("fr-FR");
    const key = name || String(member.id);
    const current = unique.get(key);
    if (!current || rank(member.status) < rank(current.status) || (rank(member.status) === rank(current.status) && String(member.updated_at ?? member.created_at ?? "") > String(current.updated_at ?? current.created_at ?? ""))) unique.set(key, member);
  }
  return [...unique.values()];
}

export type Pole = Tables["poles"]["Row"]; export type Member = Tables["members"]["Row"]; export type Program = Tables["programs"]["Row"]; export type Solicitation = Tables["solicitations"]["Row"]; export type AuditEntry = Tables["audit_log"]["Row"]; export type AppSettings = Tables["app_settings"]["Row"]; export type Notification = Tables["notifications"]["Row"]; export type ResponseStatus = Database["public"]["Enums"]["response_status"];
function unwrap<T>(res:{data:T|null;error:{message:string}|null}):T{if(res.error)throw new Error(res.error.message);return(res.data??[])as T}
export const polesQuery=queryOptions({queryKey:["poles"],queryFn:async()=>unwrap<any[]>(await (supabase as any).from("poles").select("*").eq("deleted",false).eq("archived",false).order("sort_order",{ascending:true}))});
export const membersQuery=queryOptions({queryKey:["members"],queryFn:async()=>{const[members,links,poles]=await Promise.all([(supabase as any).from("members").select("*").eq("deleted",false).order("full_name"),supabase.from("member_poles").select("member_id, pole_id, is_referent"),(supabase as any).from("poles").select("id").eq("deleted",false).eq("archived",false)]);const activePoleIds=new Set(unwrap<any[]>(poles).map(p=>p.id));return{members:unwrap<any[]>(members),links:unwrap<any[]>(links).filter(l=>activePoleIds.has(l.pole_id))}}});
export type ProgramWithDetails=Program&{assignments:Array<{id:string;pole_id:string;tasks:string|null;required_count:number;memberIds:string[]}>;responses:Array<{member_id:string;status:ResponseStatus;reason:string|null}>};
export const programsQuery=queryOptions({queryKey:["programs"],queryFn:async():Promise<ProgramWithDetails[]>=>{const[programs,assignments,assignMembers,responses,poles]=await Promise.all([supabase.from("programs").select("*").eq("deleted",false).eq("archived",false).order("start_date",{ascending:true,nullsFirst:false}).order("start_time",{ascending:true,nullsFirst:false}).order("title",{ascending:true}),(supabase as any).from("program_assignments").select("id, program_id, pole_id, tasks, required_count, is_active").eq("is_active", true),supabase.from("program_assignment_members").select("assignment_id, member_id, process_status, assignment_mode"),supabase.from("program_member_responses").select("program_id, member_id, status, reason"),(supabase as any).from("poles").select("id").eq("deleted",false).eq("archived",false)]);const rows=unwrap(programs),asg=unwrap(assignments)as any[],asgMembers=unwrap(assignMembers),resp=unwrap(responses),activePoleIds=new Set(unwrap<any[]>(poles).map(p=>p.id));return rows.map(p=>({...p,assignments:asg.filter(a=>a.program_id===p.id&&activePoleIds.has(a.pole_id)).map(a=>({id:a.id,pole_id:a.pole_id,tasks:a.tasks,required_count:Number(a.required_count??0),memberIds:asgMembers.filter(m=>m.assignment_id===a.id&&["direct","proposal"].includes(m.assignment_mode)&&m.process_status!=="covered").map(m=>m.member_id)})),responses:resp.filter(r=>r.program_id===p.id).map(r=>({member_id:r.member_id,status:r.status,reason:r.reason}))}))}});
export const solicitationsQuery=queryOptions({queryKey:["solicitations"],queryFn:async()=>unwrap(await supabase.from("solicitations").select("*").eq("deleted",false).order("event_date",{ascending:true}))});
export const auditQuery=queryOptions({queryKey:["audit-log"],queryFn:async()=>unwrap(await supabase.from("audit_log").select("*").order("occurred_at",{ascending:false}).limit(100))});
export const settingsQuery=queryOptions({queryKey:["app-settings"],queryFn:async()=>{const{data,error}=await supabase.from("app_settings").select("*").eq("id","main").maybeSingle();if(error)throw new Error(error.message);return data}});
export async function logAction(entry:{action:string;detail?:string;entity?:string;entityId?:string;actorName?:string|null|undefined}){const id=`a${Date.now()}${Math.random().toString(36).slice(2,7)}`;const{data:{session}}=await supabase.auth.getSession();const actorId=session?.user?.id??null;let actorName=entry.actorName??null;if(actorId&&!actorName){const{data:linked}=await supabase.from("members").select("full_name").eq("auth_user_id",actorId).maybeSingle();actorName=linked?.full_name??session?.user?.email??null}await supabase.from("audit_log").insert({id,action:entry.action,detail:entry.detail??null,entity:entry.entity??null,entity_id:entry.entityId??null,actor_name:actorName,actor_id:actorId})}
export const RESPONSE_LABEL:Record<ResponseStatus,string>={available:"Disponible",partial:"Partiel",unavailable:"Indisponible",pending:"En attente"};
export const STATUS_LABEL:Record<string,string>={unconfirmed:"",confirmed:"Confirmé",postponed:"Reporté",cancelled:"Annulé",draft:"Brouillon",pending:"En attente",done:"Terminé",accepted:"Acceptée",refused:"Refusée"};
export const RECURRENCE_LABEL:Record<string,string>={ponctuel:"Ponctuel",weekly:"Hebdomadaire",hebdo:"Hebdomadaire",hebdomadaire:"Hebdomadaire",biweekly:"Une semaine sur 2","1_semaine_sur_2":"Une semaine sur 2",bimonthly:"Bimensuel",bimensuel:"Bimensuel",monthly:"Mensuel",mensuel:"Mensuel",quarterly:"Trimestriel",trimestriel:"Trimestriel",yearly:"Annuel",annuel:"Annuel"};
export function recurrenceLabel(value:string|null|undefined){if(!value)return"Ponctuel";return RECURRENCE_LABEL[value.toLowerCase()]??value}
export function formatDate(value:string|null|undefined){if(!value)return"Date à définir";return new Date(`${value}T12:00:00`).toLocaleDateString("fr-FR",{weekday:"short",day:"2-digit",month:"long",year:"numeric"})}
export function formatDateTime(value:string|null|undefined){if(!value)return"—";return new Date(value).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"})}
export type Task=Tables["tasks"]["Row"];
export const availabilityQuery=queryOptions({queryKey:["member-availability"],queryFn:async()=>unwrap(await supabase.from("member_availability").select("id, member_id, starts_at, ends_at, note, status, decided_at, validated_starts_at, validated_ends_at, decision_note").order("starts_at"))});
export const tasksQuery=queryOptions({queryKey:["tasks"],queryFn:async()=>unwrap<any[]>(await (supabase as any).from("tasks").select("*").order("sort_order",{ascending:true}).order("due_date",{ascending:true,nullsFirst:false}).order("created_at",{ascending:true}))});
export const TASK_STATUS_LABEL:Record<string,string>={todo:"À faire",doing:"En cours",done:"Terminée"}; export const TASK_PRIORITY_LABEL:Record<string,string>={basse:"Basse",normale:"Normale",haute:"Haute"};
export type ProgramModel=Tables["program_models"]["Row"]; export type ProgramDebrief=Tables["program_debriefs"]["Row"]; export type EvaluationRow=Tables["evaluations"]["Row"];
export const programModelsQuery=queryOptions({queryKey:["program-models"],queryFn:async()=>unwrap<any[]>(await (supabase as any).from("program_models").select("*").eq("deleted",false).order("name"))});
export const debriefsQuery=queryOptions({queryKey:["program-debriefs"],queryFn:async()=>unwrap(await supabase.from("program_debriefs").select("*").order("created_at",{ascending:false}))});
export const evaluationsQuery=queryOptions({queryKey:["evaluations"],queryFn:async()=>unwrap(await supabase.from("evaluations").select("*").order("created_at",{ascending:false}))});
export const AVAILABILITY_STATUS_LABEL:Record<string,string>={pending:"En attente de validation",validated:"Validée",refused:"Refusée"};
export type Attendance=Tables["program_attendance"]["Row"]; export type ProgramDocument=Tables["program_documents"]["Row"]; export type InternalNote=Tables["internal_notes"]["Row"]; export type NotificationPreference=Tables["notification_preferences"]["Row"];
export const PRESENCE_LABEL:Record<string,string>={present:"Présent",absent:"Absent",retard:"Retard",partiel:"Présence partielle",remplace:"Remplacé",renfort:"Renfort"}; export const COMPLETION_LABEL:Record<string,string>={total:"Réalisé totalement",partiel:"Réalisé partiellement",non:"Non réalisé"};
export const INCIDENT_TYPES=["Technique","Organisation","Matériel","Retard-absence","Communication","Autre"]as const;
export const NOTIFICATION_EVENTS:Array<{key:string;label:string}>= [
 {key:"programme_affectation",label:"Personne affectée à un programme"},
 {key:"programme_retrait",label:"Affectation retirée d’un programme"},
 {key:"programme_modification",label:"Programme modifié, reporté ou annulé"},
 {key:"programme_rappel",label:"Rappel avant un programme"},
 {key:"autonomous_service_assignment",label:"Personne affectée à un service autonome"},
 {key:"autonomous_service_rappel",label:"Rappel avant un service autonome"},
 {key:"graphisme_programme",label:"Nouvelle tâche Graphisme liée à un programme"},
 {key:"graphisme_deadline_rappel",label:"Rappel de deadline Graphisme"},
 {key:"indisponibilite",label:"Indisponibilité personnelle créée ou mise à jour"},
 {key:"conflit_planning",label:"Conflit de planning détecté"},
 {key:"tache",label:"Tâche qui m’est affectée ou échéance"},
 {key:"post_service",label:"Retour collectif de post-service"},
 {key:"vie_equipe",label:"Événement Vie d’équipe créé ou modifié"},
 {key:"formation_affectation",label:"Formation attribuée"},
 {key:"formation_session",label:"Session de formation planifiée ou modifiée"},
 {key:"formation_progression",label:"Progression de formation"},
 {key:"formation_terminee",label:"Formation terminée"},
 {key:"evaluation",label:"Évaluation à rédiger, soumise ou validée"},
 {key:"objectif_evaluation",label:"Objectif d’évaluation à suivre"},
 {key:"materiel",label:"Demande ou incident matériel"},
 {key:"finance",label:"Information ou opération financière"},
 {key:"document",label:"Nouveau document ou ressource"},
 {key:"anniversaire",label:"Anniversaire d’un membre"},
 {key:"administration",label:"Information administrative"},
 {key:"notification_test",label:"Notification de test"}
];
export const attendanceQuery=queryOptions({queryKey:["program-attendance"],queryFn:async()=>unwrap(await supabase.from("program_attendance").select("*"))});
export const programDocumentsQuery=queryOptions({queryKey:["program-documents"],queryFn:async()=>unwrap(await supabase.from("program_documents").select("*").order("created_at"))});
export const internalNotesQuery=queryOptions({queryKey:["internal-notes"],queryFn:async()=>unwrap(await supabase.from("internal_notes").select("*").order("created_at",{ascending:false}))});
export function notificationPreferencesQuery(userId:string|undefined){return queryOptions({queryKey:["notification-preferences",userId],enabled:!!userId,queryFn:async()=>unwrap(await supabase.from("notification_preferences").select("*").eq("user_id",userId!))})}
export function shortcutsQuery(userId:string|undefined){return queryOptions({queryKey:["user-shortcuts",userId],enabled:!!userId,queryFn:async()=>unwrap(await supabase.from("user_shortcuts").select("*").eq("user_id",userId!).order("sort_order"))})}
export function hiddenItemsQuery(userId:string|undefined){return queryOptions({queryKey:["user-hidden-items",userId],enabled:!!userId,queryFn:async()=>unwrap(await supabase.from("user_hidden_items").select("*").eq("user_id",userId!).order("sort_order"))})}
export function isProgramFinished(p:{start_date:string|null;end_date:string|null;end_time:string|null}){const day=p.end_date??p.start_date;if(!day)return false;const end=new Date(`${day}T${p.end_time&&/^\d{2}:\d{2}/.test(p.end_time)?p.end_time:"23:59"}:00`);return end.getTime()<Date.now()}
export function timelineQuery(entity:string,entityId:string){return queryOptions({queryKey:["timeline",entity,entityId],queryFn:async()=>unwrap(await supabase.from("audit_log").select("*").eq("entity",entity).eq("entity_id",entityId).order("occurred_at",{ascending:false}))})}