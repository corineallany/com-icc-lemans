import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock3, Eye } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useConflicts } from "@/components/ConflictsPanel";
import { useCurrentRole } from "@/hooks/useAuth";
import { availabilityQuery,evaluationsQuery,membersQuery,polesQuery,programsQuery,tasksQuery } from "@/lib/icc";
import { supabase } from "@/integrations/supabase/client";
import { Card,CardContent,CardHeader,CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
export const Route=createFileRoute("/_authenticated/pilotage")({head:()=>({meta:[{title:"Pilotage — COM ICC Le Mans"}]}),component:Pilotage});
type Period="7"|"30"|"90"|"180"|"365"|"custom";type Scope="tous"|"mon_pole"|"moi"|"interdit";
const iso=(d:Date)=>d.toISOString().slice(0,10);const plus=(date:string,days:number)=>{const d=new Date(`${date}T12:00:00`);d.setDate(d.getDate()+days);return iso(d)};
const MODULES={pilotage:["pilotage","consulter"],programmes:["programmes","consulter"],taches:["taches","modifier"],indisponibilites:["indisponibilites","traiter"],evaluations:["evaluations","resultats_agreges"],membres:["membres","consulter"]} as const;
function usePilotageScopes(userId:string|undefined){return useQuery({queryKey:["pilotage-access-scopes",userId],enabled:!!userId,queryFn:async()=>{const entries=await Promise.all(Object.entries(MODULES).map(async([key,[p_module,p_action]])=>{const{data,error}=await(supabase as any).rpc("access_scope_for_user",{p_user:userId,p_module,p_action});if(error)throw error;return[key,(data??"interdit") as Scope] as const}));return Object.fromEntries(entries) as Record<keyof typeof MODULES,Scope>}})}
function Kpi({value,label,hint,to}:{value:string|number;label:string;hint?:string;to?:string}){const body=<Card className="h-full"><CardContent className="p-4"><p className="font-display text-2xl font-semibold text-icc-violet">{value}</p><p className="mt-0.5 text-xs font-semibold">{label}</p>{hint?<p className="text-xs text-muted-foreground">{hint}</p>:null}</CardContent></Card>;return to?<Link to={to as any}>{body}</Link>:body}
function Pilotage(){
 const{member,userId,loading:roleLoading}=useCurrentRole(),scopes=usePilotageScopes(userId);
 const programs=useQuery(programsQuery),poles=useQuery(polesQuery),members=useQuery(membersQuery),tasks=useQuery(tasksQuery),availability=useQuery(availabilityQuery),evaluations=useQuery(evaluationsQuery);
 const{conflicts}=useConflicts();const today=iso(new Date());
 const[period,setPeriod]=useState<Period>("30"),[pole,setPole]=useState("all"),[from,setFrom]=useState(today),[to,setTo]=useState(plus(today,30));
 const range=useMemo(()=>period==="custom"?{from,to}:{from:today,to:plus(today,Number(period))},[period,from,to,today]);
 const access=scopes.data;const myPoleIds=(members.data?.links??[]).filter((l:any)=>l.member_id===member?.id).map((l:any)=>l.pole_id);
 const activePoles=(poles.data??[]).filter(p=>!p.archived&& (access?.pilotage==="tous"||myPoleIds.includes(p.id)));
 if(roleLoading||scopes.isLoading)return <AppShell title="Pilotage"><Skeleton className="h-96"/></AppShell>;
 if(!access||access.pilotage==="interdit")return <AppShell title="Pilotage"><Card><CardContent className="p-6 text-sm text-muted-foreground">Vous n’avez pas accès à ce périmètre de pilotage.</CardContent></Card></AppShell>;
 const moduleScope=(module:keyof typeof MODULES):Scope=>{const rank:Record<Scope,number>={interdit:0,moi:1,mon_pole:2,tous:3};return rank[access.pilotage]<rank[access[module]]?access.pilotage:access[module]};
 const allowed=(key:keyof typeof MODULES)=>moduleScope(key)!=="interdit";
 const effectivePole=access.pilotage==="moi"?"mine":access.pilotage==="mon_pole"&&pole==="all"?"mine":pole;
 const inModuleScope=(module:keyof typeof MODULES,poleId:string|null|undefined,memberId?:string|null)=>{
  const scope=moduleScope(module);
  if(scope==="interdit")return false;
  if(scope==="moi")return !!member?.id&&memberId===member.id;
  const selected=effectivePole==="all"?null:effectivePole==="mine"?myPoleIds:[effectivePole];
  if(scope==="mon_pole")return !!poleId&&myPoleIds.includes(poleId)&&(selected===null||selected.includes(poleId));
  return scope==="tous"&&(selected===null||!!poleId&&selected.includes(poleId));
 };
 const rows=(programs.data??[]).filter(p=>!p.archived&&p.status!=="cancelled"&&p.start_date>=range.from&&p.start_date<=range.to&&(
  p.assignments.some(a=>inModuleScope("programmes",a.pole_id,a.memberIds.includes(member?.id??"")?member?.id:null))
 ));
 const withTeam=rows.filter(p=>p.assignments.some(a=>a.memberIds.length>0&&inModuleScope("programmes",a.pole_id,a.memberIds.includes(member?.id??"")?member?.id:null)));
 const memberInScope=(module:keyof typeof MODULES,memberId:string)=>{const scope=moduleScope(module);if(scope==="interdit")return false;if(scope==="moi")return memberId===member?.id;if(scope==="tous")return effectivePole==="all"||(members.data?.links??[]).some((l:any)=>l.member_id===memberId&&(effectivePole==="mine"?myPoleIds.includes(l.pole_id):l.pole_id===effectivePole));return (members.data?.links??[]).some((l:any)=>l.member_id===memberId&&myPoleIds.includes(l.pole_id)&&(effectivePole==="mine"||effectivePole===l.pole_id));};
 const activeMembers=(members.data?.members??[]).filter((m:any)=>m.status==="active"&&memberInScope("membres",m.id));
 const memberIds=new Set(activeMembers.map((m:any)=>m.id));
 const pendingAvail=(availability.data??[]).filter((x:any)=>x.status==="pending"&&memberInScope("indisponibilites",x.member_id)).length;
 const evalPending=(evaluations.data??[]).filter((e:any)=>["submitted","revision_requested"].includes(e.status)&&inModuleScope("evaluations",e.pole_id,e.subject_member_id)).length;
 const lateTasks=(tasks.data??[]).filter((t:any)=>t.status!=="done"&&t.due_date&&t.due_date<today&&inModuleScope("taches",t.pole_id,t.assignee_member_id)).length;
 const canShowConflicts=moduleScope("programmes")==="tous"&&moduleScope("indisponibilites")==="tous"&&effectivePole==="all";
 const statsCards=[
  ...(allowed("programmes")?[<Kpi key="programmes" value={rows.length} label="Programmes sur la période" hint={`${range.from} → ${range.to}`} to="/programmes"/>,<Kpi key="team" value={withTeam.length} label="Programmes avec équipe affectée" hint="Affectations directes enregistrées" to="/programmes"/>]:[]),
  ...(canShowConflicts?[<Kpi key="conflicts" value={conflicts.length} label="Conflits détectés" hint="Double affectation, indisponibilité…" to="/conflits"/>]:[]),
  ...(allowed("taches")?[<Kpi key="tasks" value={lateTasks} label="Tâches en retard" hint="Échéance dépassée" to="/taches"/>]:[]),
  ...(allowed("membres")?[<Kpi key="members" value={memberIds.size} label="Membres actifs" hint="Membres de votre périmètre" to="/trombinoscope"/>]:[]),
  ...(allowed("indisponibilites")?[<Kpi key="availability" value={pendingAvail} label="Indisponibilités à valider" hint="Déclarations en attente" to="/disponibilites"/>]:[]),
  ...(allowed("evaluations")?[<Kpi key="evaluations" value={evalPending} label="Évaluations à traiter" hint="Évaluations soumises ou à réviser" to="/evaluations"/>]:[])
 ];
 const hasPriorities=(allowed("taches")&&lateTasks>0)||(allowed("indisponibilites")&&pendingAvail>0)||(allowed("evaluations")&&evalPending>0);
 return <AppShell title="Pilotage" subtitle="Voir l’état réel du service, dans les limites de vos autorisations">
 <div className="space-y-6">
  {access.pilotage==="moi"?<Card className="border-violet-200 bg-violet-50"><CardContent className="flex gap-3 p-4"><Eye className="size-5 text-icc-violet"/><div><b>Vue personnelle</b><p className="text-sm text-muted-foreground">Les indicateurs sont limités à vos propres éléments.</p></div></CardContent></Card>:null}
  <Card><CardContent className="flex flex-wrap items-end gap-3 p-4"><div><p className="mb-1 text-xs font-semibold">Période</p><Select value={period} onValueChange={v=>setPeriod(v as Period)}><SelectTrigger className="w-44"><SelectValue/></SelectTrigger><SelectContent>{[["7","7 jours"],["30","30 jours"],["90","3 mois"],["180","6 mois"],["365","1 an"],["custom","Personnalisée"]].map(x=><SelectItem key={x[0]} value={x[0]}>{x[1]}</SelectItem>)}</SelectContent></Select></div>{period==="custom"?<><Input type="date" className="w-auto" value={from} onChange={e=>setFrom(e.target.value)}/><Input type="date" className="w-auto" value={to} onChange={e=>setTo(e.target.value)}/></>:null}{access.pilotage!=="moi"?<div><p className="mb-1 text-xs font-semibold">Périmètre</p><Select value={effectivePole} onValueChange={setPole}><SelectTrigger className="w-56"><SelectValue/></SelectTrigger><SelectContent>{access.pilotage==="tous"?<SelectItem value="all">Tous les pôles</SelectItem>:null}{access.pilotage==="mon_pole"?<SelectItem value="mine">Mes pôles</SelectItem>:null}{myPoleIds.map((id:string)=><SelectItem key={id} value={id}>{activePoles.find(p=>p.id===id)?.name??"Mon pôle"}</SelectItem>)}</SelectContent></Select></div>:null}</CardContent></Card>
  {statsCards.length?<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{statsCards}</div>:<Card><CardContent className="p-5 text-sm text-muted-foreground">Aucun indicateur disponible avec vos droits actuels.</CardContent></Card>}
  {(allowed("taches")||allowed("indisponibilites")||allowed("evaluations"))?<Card><CardHeader><CardTitle className="flex items-center gap-2"><AlertTriangle className="size-5"/>À traiter en priorité</CardTitle></CardHeader><CardContent>{hasPriorities?<div className="space-y-2 text-sm">{allowed("taches")?<p>{lateTasks} tâche(s) en retard</p>:null}{allowed("indisponibilites")?<p>{pendingAvail} indisponibilité(s) en attente de validation</p>:null}{allowed("evaluations")?<p>{evalPending} évaluation(s) à traiter</p>:null}</div>:<div className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4"/>Aucune priorité détectée sur ce périmètre.</div>}</CardContent></Card>:null}
  {allowed("programmes")?<Card><CardHeader><CardTitle>Lecture de la période</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2"><Mini value={rows.length} label="Programmes planifiés"/><Mini value={withTeam.length} label="Programmes avec équipe affectée"/></CardContent></Card>:null}
  <p className="text-xs text-muted-foreground">Les indicateurs sont filtrés selon les autorisations de consultation et le périmètre associé à chaque module.</p>
 </div></AppShell>
}
function Mini({value,label}:{value:number;label:string}){return <div className="rounded-xl bg-muted/50 p-4"><Clock3 className="mb-2 size-4"/><b>{value}</b><p className="text-xs text-muted-foreground">{label}</p></div>}
