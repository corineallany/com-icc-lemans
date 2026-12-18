import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Boxes, CalendarDays, GraduationCap, ListChecks, Users, Wrench, ClipboardClock, ClipboardCheck } from "lucide-react";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { availabilityQuery, evaluationsQuery, membersQuery, polesQuery, programsQuery, tasksQuery } from "@/lib/icc";
import { dateInPeriod, rangesOverlap, type DashboardPeriod } from "@/lib/period";
const db=()=>supabase as any;
function perm(uid:string|undefined){return useQuery({queryKey:["org-dashboard-scope",uid],enabled:!!uid,queryFn:async()=>{const tries=[["programmes","consulter"],["membres","consulter"],["pilotage","consulter"]];for(const[p_module,p_action]of tries){const{data}=await db().rpc("access_scope_for_user",{p_user:uid,p_module,p_action});if(data&&data!=="interdit")return data as string}return"interdit"}})}
export function OrganizationDashboard({period}:{period:DashboardPeriod}){
 const{member,userId,isTechAdmin}=useCurrentRole(),scope=perm(userId),programs=useQuery(programsQuery),members=useQuery(membersQuery),poles=useQuery(polesQuery),availability=useQuery(availabilityQuery),evals=useQuery(evaluationsQuery),tasks=useQuery(tasksQuery);
 const training=useQuery({queryKey:["org-training"],queryFn:async()=>{const{data,error}=await db().from("member_training_paths").select("id,member_id,path_id,status,deleted_at").is("deleted_at",null);if(error)throw error;return data??[]}});
 const trainingPaths=useQuery({queryKey:["org-training-paths"],queryFn:async()=>{const{data,error}=await db().from("training_paths").select("id,archived").eq("archived",false);if(error)throw error;return data??[]}});
 const materialItems=useQuery({queryKey:["org-material-items"],queryFn:async()=>{const{data,error}=await db().from("material_items").select("id,state,primary_pole_id,archived").eq("archived",false);if(error)throw error;return data??[]},retry:false});
 const materialNeeds=useQuery({queryKey:["org-material-needs"],queryFn:async()=>{const{data,error}=await db().from("material_needs").select("id,pole_id,status");if(error)throw error;return data??[]},retry:false});
 const raw=isTechAdmin?"tous":scope.data;if(!raw||raw==="interdit"||raw==="moi")return null;
 const myPoleIds=(members.data?.links??[]).filter((l:any)=>l.member_id===member?.id).map((l:any)=>l.pole_id),canAll=isTechAdmin||["tous","all"].includes(raw),[view,setView]=useState<string>("auto");
 const effective=view==="auto"?(canAll?"all":myPoleIds.length>1?"mine":myPoleIds[0]?"pole:"+myPoleIds[0]:"mine"):view;
 const activePoleIds=effective==="all"?null:effective==="mine"?myPoleIds:effective.startsWith("pole:")?[effective.slice(5)]:myPoleIds;
 const inScope=(poleId:string|null|undefined)=>activePoleIds===null||!!poleId&&activePoleIds.includes(poleId),scopeLabel=effective==="all"?"Toute la COM":effective==="mine"?"Tous mes pôles":poles.data?.find((p:any)=>p.id===effective.slice(5))?.name??"Mon pôle";
 const today=new Date().toISOString().slice(0,10);
 const scopedPrograms=(programs.data??[]).filter(p=>!p.archived&&p.status!=="cancelled"&&rangesOverlap(p.start_date,p.end_date,period)&&p.assignments.some(a=>inScope(a.pole_id)));
 const upcoming=scopedPrograms.filter(p=>(p.start_date??"9999")>=today);
 const assignedMemberIds=new Set(scopedPrograms.flatMap(p=>p.assignments.filter(a=>inScope(a.pole_id)).flatMap(a=>a.memberIds)));
 const activeMembers=(members.data?.members??[]).filter((m:any)=>m.status!=="inactive"&&m.status!=="archived");
 const activeMemberIds=new Set(activeMembers.map((m:any)=>m.id));
 const scopedMemberIds=effective==="all"?activeMemberIds:new Set((members.data?.links??[]).filter((l:any)=>inScope(l.pole_id)&&activeMemberIds.has(l.member_id)).map((l:any)=>l.member_id));
 const pendingAvail=(availability.data??[]).filter((x:any)=>x.status==="pending"&&scopedMemberIds.has(x.member_id)&&dateInPeriod(x.starts_at,period)).length;
 const evalPending=(evals.data??[]).filter((e:any)=>["submitted","revision_requested"].includes(e.status)&&scopedMemberIds.has(e.subject_member_id)&&dateInPeriod(e.created_at,period)).length;
 const lateTasks=(tasks.data??[]).filter((t:any)=>t.status!=="done"&&t.due_date&&t.due_date<today&&(effective==="all"||inScope(t.pole_id))).length;
 const validPathIds=new Set((trainingPaths.data??[]).map((p:any)=>p.id));
 const trainingActive=new Set((training.data??[]).filter((x:any)=>x.status!=="completed"&&validPathIds.has(x.path_id)&&scopedMemberIds.has(x.member_id)).map((x:any)=>x.member_id)).size;
 const matRepair=(materialItems.data??[]).filter((x:any)=>inScope(x.primary_pole_id)&&["a_reparer","hors_service"].includes(x.state)).length;
 const matOpen=(materialNeeds.data??[]).filter((x:any)=>inScope(x.pole_id)&&!["recu","refuse"].includes(x.status)).length;
 const cards=[
  {n:upcoming.length,l:"Programmes à venir",to:"/programmes",icon:CalendarDays},
  {n:assignedMemberIds.size,l:"Personnes affectées",to:"/programmes",icon:Users},
  {n:lateTasks,l:"Tâches en retard",to:"/taches",icon:ListChecks},
  {n:pendingAvail,l:"Indisponibilités à valider",to:"/disponibilites",icon:ClipboardClock},
  {n:evalPending,l:"Évaluations à traiter",to:"/evaluations",icon:ClipboardCheck},
  {n:trainingActive,l:"Personnes en formation",to:"/formations",icon:GraduationCap},
  {n:matRepair,l:"Matériel à réparer / hors service",to:"/materiel-com",icon:Wrench},
  {n:matOpen,l:"Demandes matériel ouvertes",to:"/materiel-com",icon:Boxes}
 ];
 return <section className="mt-6 rounded-3xl border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-black text-icc-violet">Vue organisation</h2><p className="text-xs text-muted-foreground">Activité réelle de {scopeLabel.toLowerCase()} : affectations, tâches et suivis utiles.</p></div><div className="flex flex-wrap gap-2">{canAll?<button onClick={()=>setView("all")} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="all"?"bg-icc-violet text-white":"bg-muted"}`}>Toute la COM</button>:null}{myPoleIds.length>1?<button onClick={()=>setView("mine")} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="mine"?"bg-icc-violet text-white":"bg-muted"}`}>Tous mes pôles</button>:null}{myPoleIds.map((id:string)=>{const name=poles.data?.find((p:any)=>p.id===id)?.name??"Pôle";return <button key={id} onClick={()=>setView("pole:"+id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="pole:"+id?"bg-icc-violet text-white":"bg-muted"}`}>{name}</button>})}</div></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{cards.map(c=><Link key={c.l} to={c.to as any} className="rounded-2xl border p-4 transition hover:border-icc-violet/40 hover:bg-muted/20"><c.icon className="size-5 text-icc-violet"/><b className="mt-1 block text-2xl text-icc-violet">{c.n}</b><small className="text-muted-foreground">{c.l}</small></Link>)}</div><div className="mt-4 grid gap-3 sm:grid-cols-2"><Link to="/programmes" className="rounded-2xl border p-4 transition hover:border-icc-violet/40 hover:bg-muted/20"><CalendarDays className="size-5 text-icc-violet"/><b className="mt-1 block text-2xl text-icc-violet">{scopedPrograms.length}</b><small className="text-muted-foreground">Programmes sur la période</small></Link><Link to="/trombinoscope" className="rounded-2xl border p-4 transition hover:border-icc-violet/40 hover:bg-muted/20"><Users className="size-5 text-icc-violet"/><b className="mt-1 block text-2xl text-icc-violet">{scopedMemberIds.size}</b><small className="text-muted-foreground">Membres actifs dans le périmètre</small></Link></div></section>
}