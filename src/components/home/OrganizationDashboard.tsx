import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Boxes, CalendarDays, GraduationCap, ListChecks, Users, Wrench, ClipboardClock, ClipboardCheck } from "lucide-react";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { availabilityQuery, evaluationsQuery, membersQuery, polesQuery, programsQuery, tasksQuery } from "@/lib/icc";
import { dateInPeriod, rangesOverlap, PERIOD_LABELS, type DashboardPeriod } from "@/lib/period";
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
 const linkedPoleIds=[...new Set((members.data?.links??[]).filter((l:any)=>l.member_id===member?.id).map((l:any)=>l.pole_id))];
 const activePoles=(poles.data??[]).filter((p:any)=>!p.archived&&!p.deleted&&String(p.name??"").trim());
 const myPoleIds=linkedPoleIds.filter((id:string)=>activePoles.some((p:any)=>p.id===id));
 const [view,setView]=useState<string>("auto");const [showHidden,setShowHidden]=useState<string[]>([]);useEffect(()=>{let active=true;supabase.auth.getUser().then(({data})=>{const saved=data.user?.user_metadata?.dashboard_visible_org_cards;if(active&&Array.isArray(saved))setShowHidden(saved.filter((x:any)=>typeof x==="string"))});return()=>{active=false}},[userId]);const persistVisibleCards=async(next:string[])=>{setShowHidden(next);await supabase.auth.updateUser({data:{dashboard_visible_org_cards:next}})};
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
 const scopeLabel=effective==="all"?"Toute la COM":effective==="mine"?"Mes pôles":activePoles.find((p:any)=>p.id===effective.slice(5))?.name??"Mon périmètre";
 const today=new Date().toISOString().slice(0,10);
 const scopedPrograms=(programs.data??[]).filter(p=>!p.archived&&p.status!=="cancelled"&&rangesOverlap(p.start_date,p.end_date,period)&&(
  p.assignments.some(a=>inScope("programmes",a.pole_id,a.memberIds.includes(member?.id??"")?member?.id:null))
 ));
 const upcoming=scopedPrograms.filter(p=>(p.start_date??"9999")>=today);
 const activeMembers=(members.data?.members??[]).filter((m:any)=>m.status!=="inactive"&&m.status!=="archived");
 const assignedMemberIds=new Set(scopedPrograms.flatMap(p=>p.assignments.filter(a=>inScope("programmes",a.pole_id,a.memberIds.includes(member?.id??"")?member?.id:null)).flatMap(a=>access.programmes==="moi"?a.memberIds.filter(id=>id===member?.id):a.memberIds)));
 const assignedMembers=activeMembers.filter((m:any)=>assignedMemberIds.has(m.id));
 const periodDisplay=period==="month"?`Mois de ${new Date().toLocaleDateString("fr-FR",{month:"long",year:"numeric"})}`:PERIOD_LABELS[period];
 const scopedMemberIds=new Set(activeMembers.filter((m:any)=>memberInScope("membres",m.id)).map((m:any)=>m.id));
 const visiblePoles=activePoles.filter((p:any)=>selectedPoleIds===null||selectedPoleIds.includes(p.id));

 const pendingAvail=(availability.data??[]).filter((x:any)=>x.status==="pending"&&memberInScope("indisponibilites",x.member_id)&&dateInPeriod(x.starts_at,period)).length;
 const evalPending=(evals.data??[]).filter((e:any)=>["submitted","revision_requested"].includes(e.status)&&inScope("evaluations",e.pole_id,e.subject_member_id)&&dateInPeriod(e.created_at,period)).length;
 const lateTasks=(tasks.data??[]).filter((t:any)=>t.status!=="done"&&t.due_date&&t.due_date<today&&inScope("taches",t.pole_id,t.assignee_member_id)).length;
 const validPathIds=new Set((trainingPaths.data??[]).map((p:any)=>p.id));
 const trainingActive=new Set((training.data??[]).filter((x:any)=>x.status!=="completed"&&validPathIds.has(x.path_id)&&memberInScope("formation",x.member_id)).map((x:any)=>x.member_id)).size;
 const matRepair=(materialItems.data??[]).filter((x:any)=>access.materiel==="tous"&&inSelectedScope(x.primary_pole_id)&&["a_reparer","hors_service"].includes(x.state)||access.materiel==="mon_pole"&&myPoleIds.includes(x.primary_pole_id)&&inSelectedScope(x.primary_pole_id)&&["a_reparer","hors_service"].includes(x.state)).length;
 const matOpen=(materialNeeds.data??[]).filter((x:any)=>(access.materiel==="tous"&&inSelectedScope(x.pole_id)||access.materiel==="mon_pole"&&!!x.pole_id&&myPoleIds.includes(x.pole_id)&&inSelectedScope(x.pole_id))&& !["recu","refuse"].includes(x.status)).length;
 const cards=[
  ...(moduleAllows("taches")&&lateTasks>0?[{n:lateTasks,l:"Tâches en retard",to:"/taches",icon:ListChecks}]:[]),
  ...(moduleAllows("indisponibilites")&&pendingAvail>0?[{n:pendingAvail,l:"Indisponibilités à valider",to:"/disponibilites",icon:ClipboardClock}]:[]),
  ...(moduleAllows("evaluations")&&evalPending>0?[{n:evalPending,l:"Évaluations à traiter",to:"/evaluations",icon:ClipboardCheck}]:[]),
  ...(moduleAllows("formation")&&trainingActive>0?[{n:trainingActive,l:"Personnes en formation",to:"/formations",icon:GraduationCap}]:[]),
  ...(moduleAllows("materiel")&&matRepair>0?[{n:matRepair,l:"Matériel à réparer / hors service",to:"/materiel-com",icon:Wrench}]:[]),
  ...(moduleAllows("materiel")&&matOpen>0?[{n:matOpen,l:"Demandes matériel ouvertes",to:"/materiel-com",icon:Boxes}]:[])
 ];
 return <section className="mt-6 rounded-3xl border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-black text-icc-violet">Vue organisation</h2><p className="text-xs text-muted-foreground">Indicateurs limités aux modules et au périmètre autorisés : {scopeLabel.toLowerCase()}.</p></div><div className="flex flex-wrap gap-2">{canSelectAll?<button onClick={()=>setView("all")} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="all"?"bg-icc-violet text-white":"bg-muted"}`}>Toute la COM</button>:null}{myPoleIds.length>1?<button onClick={()=>setView("mine")} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="mine"?"bg-icc-violet text-white":"bg-muted"}`}>Mes pôles</button>:null}{myPoleIds.map((id:string)=>{const name=activePoles.find((p:any)=>p.id===id)?.name;if(!name)return null;return <button key={id} onClick={()=>setView("pole:"+id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${effective==="pole:"+id?"bg-icc-violet text-white":"bg-muted"}`}>{name}</button>})}</div></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{cards.map(c=><Link key={c.l} to={c.to as any} className="rounded-2xl border p-4 transition hover:border-icc-violet/40 hover:bg-muted/20"><c.icon className="size-5 text-icc-violet"/><b className="mt-1 block text-2xl text-icc-violet">{c.n}</b><small className="text-muted-foreground">{c.l}</small></Link>)}</div><div className="mt-3 grid gap-2 sm:grid-cols-3">
{moduleAllows("programmes")?<Link to="/programmes" className="rounded-xl border p-3 transition hover:border-icc-violet/40 hover:bg-muted/20"><CalendarDays className="size-4 text-icc-violet"/><b className="mt-1 block text-xl text-icc-violet">{scopedPrograms.length}</b><small className="block text-xs text-muted-foreground">Programmes sur la période · {upcoming.length} à venir</small></Link>:null}
{moduleAllows("membres")?selectedPoleIds?.length===1?<Link to="/pole/$id" params={{id:selectedPoleIds[0]}} className="block rounded-xl border p-3 transition hover:border-icc-violet/40 hover:bg-muted/20"><Users className="size-4 text-icc-violet"/><b className="mt-1 block text-xl text-icc-violet">{scopedMemberIds.size}</b><small className="block text-xs text-muted-foreground">Membres actifs · {activePoles.find((p:any)=>p.id===selectedPoleIds[0])?.name??"ce pôle"}</small></Link>:<Link to="/poles" className="block rounded-xl border p-3 transition hover:border-icc-violet/40 hover:bg-muted/20"><Users className="size-4 text-icc-violet"/><b className="mt-1 block text-xl text-icc-violet">{scopedMemberIds.size}</b><small className="block text-xs text-muted-foreground">Membres actifs dans le périmètre</small></Link>:null}
{moduleAllows("programmes")?<Link to="/programmes" className="rounded-xl border p-3 transition hover:border-icc-violet/40 hover:bg-muted/20"><Users className="size-4 text-icc-violet"/><b className="mt-1 block text-xl text-icc-violet">{assignedMembers.length}</b><small className="block text-xs text-muted-foreground">Personnes affectées sur la période</small></Link>:null}
</div>{(()=>{const hidden=[moduleAllows("taches")&&lateTasks===0?"Tâches":null,moduleAllows("indisponibilites")&&pendingAvail===0?"Indisponibilités":null,moduleAllows("evaluations")&&evalPending===0?"Évaluations":null,moduleAllows("formation")&&trainingActive===0?"Formations":null,moduleAllows("materiel")&&matRepair===0&&matOpen===0?"Matériel":null].filter(Boolean) as string[];return hidden.length?<div className="mt-4 border-t pt-3"><p className="mb-2 text-xs font-semibold text-muted-foreground">Cartes masquées — touchez pour les afficher :</p><div className="flex flex-wrap gap-2">{hidden.map(label=><button key={label} type="button" onClick={()=>persistVisibleCards(showHidden.includes(label)?showHidden.filter(x=>x!==label):[...showHidden,label])} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${showHidden.includes(label)?"bg-icc-violet text-white":"hover:border-icc-violet"}`}>{showHidden.includes(label)?"✓ ":"＋ "}{label}</button>)}</div><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{showHidden.filter(label=>hidden.includes(label)).map(label=>{const values:Record<string,{n:number,to:string,icon:any}>={Tâches:{n:lateTasks,to:"/taches",icon:ListChecks},Indisponibilités:{n:pendingAvail,to:"/disponibilites",icon:ClipboardClock},Évaluations:{n:evalPending,to:"/evaluations",icon:ClipboardCheck},Formations:{n:trainingActive,to:"/formations",icon:GraduationCap},Matériel:{n:matRepair+matOpen,to:"/materiel-com",icon:Boxes}};const c=values[label];return c?<Link key={label} to={c.to as any} className="rounded-2xl border p-4 hover:border-icc-violet/40"><div className="flex items-center justify-between"><c.icon className="size-5 text-icc-violet"/><button type="button" onClick={e=>{e.preventDefault();e.stopPropagation();persistVisibleCards(showHidden.filter(x=>x!==label))}} className="text-xs text-muted-foreground">Masquer ×</button></div><b className="mt-1 block text-2xl text-icc-violet">{c.n}</b><small className="text-muted-foreground">{label}</small></Link>:null})}</div></div>:null})()}</section>
}
