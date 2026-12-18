import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Boxes, CalendarDays, GraduationCap, ListChecks, Users, Wrench, ClipboardClock, ClipboardCheck } from "lucide-react";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { availabilityQuery, evaluationsQuery, membersQuery, polesQuery, programsQuery, tasksQuery } from "@/lib/icc";
import { dateInPeriod, rangesOverlap, type DashboardPeriod } from "@/lib/period";
const db=()=>supabase as any;
type AccessScope="tous"|"mon_pole"|"moi"|"interdit";
const MODULES={pilotage:["pilotage","consulter"],programmes:["programmes","consulter"],taches:["taches","modifier"],indisponibilites:["indisponibilites","traiter"],evaluations:["evaluations","resultats_agreges"],formation:["formation","consulter"],materiel:["materiel_com","consulter"],membres:["membres","consulter"]} as const;
function useDashboardScopes(userId:string|undefined){
 return useQuery({queryKey:["home-dashboard-scopes",userId],enabled:!!userId,queryFn:async()=>{
  const entries=await Promise.all(Object.entries(MODULES).map(async([key,[p_module,p_action]])=>{
   const{data,error}=await db().rpc("access_scope_for_user",{p_user:userId,p_module,p_action});
   if(error)throw error;
   return [key,(data??"interdit") as AccessScope] as const;
  }));
  return Object.fromEntries(entries) as Record<keyof typeof MODULES,AccessScope>;
 }});
}
export function OrganizationDashboard({period}:{period:DashboardPeriod}){
 const{member,userId,isTechAdmin}=useCurrentRole(),scopes=useDashboardScopes(userId);
 const programs=useQuery(programsQuery),members=useQuery(membersQuery),poles=useQuery(polesQuery),availability=useQuery(availabilityQuery),evals=useQuery(evaluationsQuery),tasks=useQuery(tasksQuery);
 const training=useQuery({queryKey:["org-training"],queryFn:async()=>{const{data,error}=await db().from("member_training_paths").select("id,member_id,path_id,status,deleted_at").is("deleted_at",null);if(error)throw error;return data??[]}});
 const trainingPaths=useQuery({queryKey:["org-training-paths"],queryFn:async()=>{const{data,error}=await db().from("training_paths").select("id,archived").eq("archived",false);if(error)throw error;return data??[]}});
 const materialItems=useQuery({queryKey:["org-material-items"],queryFn:async()=>{const{data,error}=await db().from("material_items").select("id,state,primary_pole_id,archived").eq("archived",false);if(error)throw error;return data??[]},retry:false});
 const materialNeeds=useQuery({queryKey:["org-material-needs"],queryFn:async()=>{const{data,error}=await db().from("material_needs").select("id,pole_id,status");if(error)throw error;return data??[]},retry:false});
 const access=scopes.data;
 const myPoleIds=(members.data?.links??[]).filter((l:any)=>l.member_id===member?.id).map((l:any)=>l.pole_id);
 const [view,setView]=useState<string>("auto");
 if(scopes.isLoading||!access||access.pilotage==="interdit"||access.pilotage==="moi")return null;
 const canSelectAll=access.pilotage==="tous"&&(isTechAdmin||Object.values(access).some(v=>v==="tous"));
 const effective=view==="auto"?(canSelectAll?"all":myPoleIds.length>1?"mine":myPoleIds[0]?"pole:"+myPoleIds[0]:"mine"):view;
 const selectedPoleIds=effective==="all"?null:effective==="mine"?myPoleIds:effective.startsWith("pole:")?[effective.slice(5)]:myPoleIds;
 const inSelectedScope=(poleId:string|null|undefined)=>selectedPoleIds===null||!!poleId&&selectedPoleIds.includes(poleId);
 const moduleScope=(module:keyof typeof MODULES):AccessScope=>{const rank:Record<AccessScope,number>={interdit:0,moi:1,mon_pole:2,tous:3};return rank[access.pilotage]<rank[access[module]]?access.pilotage:access[module]};
 const moduleAllows=(module:keyof typeof MODULES)=>moduleScope(module)!=="interdit";
 const memberInScope=(module:keyof typeof MODULES,memberId:string)=>{const scope=moduleScope(module);if(scope==="interdit")return false;if(scope==="moi")return memberId===member?.id;if(scope==="tous")return selectedPoleIds===null||(members.data?.links??[]).some((l:any)=>l.member_id===memberId&&inSelectedScope(l.pole_id));return (members.data?.links??[]).some((l:any)=>l.member_id===memberId&&myPoleIds.includes(l.pole_id)&&inSelectedScope(l.pole_id));};
 const inScope=(module:keyof typeof MODULES,poleId:string|null|undefined,memberId?:string|null)=>{
  const scope=moduleScope(module);
  if(scope==="interdit")return false;
  if(scope==="moi")return !!member?.id&&memberId===member.id;
  if(scope==="mon_pole")return !!poleId&&myPoleIds.includes(poleId)&&inSelectedScope(poleId);
  return scope==="tous"&&inSelectedScope(poleId);
 };
 const scopeLabel=effective==="all"?"Toute la COM":effective==="mine"?"Mes pôles":poles.data?.find((p:any)=>p.id===effective.slice(5))?.name??"Mon périmètre";
 const today=new Date().toISOString().slice(0,10);
 const scopedPrograms=(programs.data??[]).filter(p=>!p.archived&&p.status!=="cancelled"&&rangesOverlap(p.start_date,p.end_date,period)&&(
  p.assignments.some(a=>inScope("programmes",a.pole_id,a.memberIds.includes(member?.id??"")?member?.id:null))
 ));
 const upcoming=scopedPrograms.filter(p=>(p.start_date??"9999")>=today);
 const assignedMemberIds=new Set(scopedPrograms.flatMap(p=>p.assignments.filter(a=>inScope("programmes",a.pole_id,a.memberIds.includes(member?.id??"")?member?.id:null)).flatMap(a=>access.programmes==="moi"?a.memberIds.filter(id=>id===member?.id):a.memberIds)));
 const activeMembers=(members.data?.members??[]).filter((m:any)=>m.status!=="inactive"&&m.status!=="archived");
 const scopedMemberIds=new Set(activeMembers.filter((m:any)=>memberInScope("membres",m.id)).map((m:any)=>m.id));
 const pendingAvail=(availability.data??[]).filter((x:any)=>x.status==="pending"&&memberInScope("indisponibilites",x.member_id)&&dateInPeriod(x.starts_at,period)).length;
 const evalPending=(evals.data??[]).filter((e:any)=>["submitted","revision_requested"].includes(e.status)&&inScope("evaluations",e.pole_id,e.subject_member_id)&&dateInPeriod(e.created_at,period)).length;
 const lateTasks=(tasks.data??[]).filter((t:any)=>t.status!=="done"&&t.due_date&&t.due_date<today&&inScope("taches",t.pole_id,t.assignee_member_id)).length;
 const validPathIds=new Set((trainingPaths.data??[]).map((p:any)=>p.id));
 const trainingActive=new Set((training.data??[]).filter((x:any)=>x.status!=="completed"&&validPathIds.has(x.path_id)&&memberInScope("formation",x.member_id)).map((x:any)=>x.member_id)).size;
 const matRepair=(materialItems.data??[]).filter((x:any)=>access.materiel==="tous"&&inSelectedScope(x.primary_pole_id)&&["a_reparer","hors_service"].includes(x.state)||access.materiel==="mon_pole"&&myPoleIds.includes(x.primary_pole_id)&&inSelectedScope(x.primary_pole_id)&&["a_reparer","hors_service"].includes(x.state)).length;
 const matOpen=(materialNeeds.data??[]).filter((x:any)=>(access.materiel==="tous"&&inSelectedScope(x.pole_id)||access.materiel==="mon_pole"&&!!x.pole_id&&myPoleIds.includes(x.pole_id)&&inSelectedScope(x.pole_id))&& !["recu","refuse"].includes(x.status)).length;
 const cards=[
  ...(moduleAllows("programmes")?[{n:upcoming.length,l:"Programmes à venir",to:"/programmes",icon:CalendarDays}]:[]),
  ...(moduleAllows("programmes")?[{n:assignedMemberIds.size,l:"Personnes affectées",to:"/programmes",icon:Users}]:[]),
  ...(moduleAllows("taches")&&lateTasks>0?[{n:lateTasks,l:"Tâches en retard",to:"/taches",icon:ListChecks}]:[]),
  ...(moduleAllows("indisponibilites")&&pendingAvail>0?[{n:pendingAvail,l:"Indisponibilités à valider",to:"/disponibilites",icon:ClipboardClock}]:[]),
  ...(moduleAllows("evaluations")&&evalPending>0?[{n:evalPending,l:"Évaluations à traiter",to:"/evaluations",icon:ClipboardCheck}]:[]),
  ...(moduleAllows("formation")&&trainingActive>0?[{n:trainingActive,l:"Personnes en formation",to:"/formations",icon:GraduationCap}]:[]),
  ...(moduleAllows("materiel")&&matRepair>0?[{n:matRepair,l:"Matériel à réparer / hors service",to:"/materiel-com",icon:Wrench}]:[]),
  ...(moduleAllows("materiel")&&matOpen>0?[{n:matOpen,l:"Demandes matériel ouvertes",to:"/materiel-com",icon:Boxes}]:[])
 ];
 return <section className="mt-6 rounded-3xl border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-black text-icc-violet">Vue organisation</h2><p className="text-xs text-muted-foreground">Indicateurs limités aux modules et au périmètre autorisés : {scopeLabel.toLowerCase()}.</p></div><div className="flex flex-wrap gap-2">{canSelectAll?<button onClick={()=>setView("all")} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="all"?"bg-icc-violet text-white":"bg-muted"}`}>Toute la COM</button>:null}{myPoleIds.length>1?<button onClick={()=>setView("mine")} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="mine"?"bg-icc-violet text-white":"bg-muted"}`}>Mes pôles</button>:null}{myPoleIds.map((id:string)=>{const name=poles.data?.find((p:any)=>p.id===id)?.name??"Pôle";return <button key={id} onClick={()=>setView("pole:"+id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="pole:"+id?"bg-icc-violet text-white":"bg-muted"}`}>{name}</button>})}</div></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{cards.map(c=><Link key={c.l} to={c.to as any} className="rounded-2xl border p-4 transition hover:border-icc-violet/40 hover:bg-muted/20"><c.icon className="size-5 text-icc-violet"/><b className="mt-1 block text-2xl text-icc-violet">{c.n}</b><small className="text-muted-foreground">{c.l}</small></Link>)}</div>{(()=>{const hidden=[moduleAllows("taches")&&lateTasks===0?{label:"Tâches",to:"/taches"}:null,moduleAllows("indisponibilites")&&pendingAvail===0?{label:"Indisponibilités",to:"/disponibilites"}:null,moduleAllows("evaluations")&&evalPending===0?{label:"Évaluations",to:"/evaluations"}:null,moduleAllows("formation")&&trainingActive===0?{label:"Formations",to:"/formations"}:null,moduleAllows("materiel")&&matRepair===0&&matOpen===0?{label:"Matériel",to:"/materiel-com"}:null].filter(Boolean) as {label:string;to:string}[];return hidden.length?<p className="mt-3 text-xs text-muted-foreground">{hidden.map((item,i)=><span key={item.label}>{i>0?" · ":""}<Link to={item.to as any} className="font-semibold text-icc-violet">{item.label}</Link> · Non affiché</span>)}</p>:null})()}<div className="mt-4 grid gap-3 sm:grid-cols-2">{moduleAllows("programmes")?<Link to="/programmes" className="rounded-2xl border p-4 transition hover:border-icc-violet/40 hover:bg-muted/20"><CalendarDays className="size-5 text-icc-violet"/><b className="mt-1 block text-2xl text-icc-violet">{scopedPrograms.length}</b><small className="text-muted-foreground">Programmes sur la période</small></Link>:null}{moduleAllows("membres")?<Link to="/trombinoscope" className="rounded-2xl border p-4 transition hover:border-icc-violet/40 hover:bg-muted/20"><Users className="size-5 text-icc-violet"/><b className="mt-1 block text-2xl text-icc-violet">{scopedMemberIds.size}</b><small className="text-muted-foreground">Membres actifs dans le périmètre</small></Link>:null}</div></section>
}
