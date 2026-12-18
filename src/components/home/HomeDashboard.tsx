import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, GraduationCap, Target } from "lucide-react";
import { useCurrentRole } from "@/hooks/useAuth";
import { evaluationsQuery, programsQuery } from "@/lib/icc";
import { dateInPeriod, rangesOverlap, type DashboardPeriod } from "@/lib/period";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
const db=()=>supabase as any;
export function HomeDashboard({period}:{period:DashboardPeriod}){
 const{member,userId}=useCurrentRole();const memberId=member?.id??null;
 const programs=useQuery(programsQuery),evaluations=useQuery(evaluationsQuery);
 const memberPaths=useQuery({queryKey:["home-my-training",memberId],enabled:!!memberId,queryFn:async()=>{const{data,error}=await db().from("member_training_paths").select("*").eq("member_id",memberId).is("deleted_at",null);if(error)throw error;return data??[]}});
 const paths=useQuery({queryKey:["home-training-paths"],queryFn:async()=>{const{data,error}=await db().from("training_paths").select("id,name,path_kind,archived");if(error)throw error;return data??[]}});
 const objectives=useQuery({queryKey:["home-my-objectives",memberId],enabled:!!memberId,queryFn:async()=>{const{data,error}=await db().from("evaluation_objectives").select("*").eq("subject_member_id",memberId).order("created_at",{ascending:false});if(error)throw error;return data??[]}});
 const today=new Date().toISOString().slice(0,10);
 const mine=memberId?(programs.data??[]).filter(p=>!p.archived&&p.status!=="cancelled"&&p.assignments.some(a=>a.memberIds.includes(memberId))):[];
 const upcoming=mine.filter(p=>(p.start_date??"9999")>=today&&rangesOverlap(p.start_date,p.end_date,period)).sort((a,b)=>(a.start_date??"").localeCompare(b.start_date??""));
 const pathMap=new Map((paths.data??[]).map((p:any)=>[p.id,p]));
 const activeTraining=(memberPaths.data??[]).filter((x:any)=>x.status!=="completed"&&!x.deleted_at&&pathMap.has(x.path_id)&&!(pathMap.get(x.path_id) as any)?.archived);
 const activeObjectives=(objectives.data??[]).filter((o:any)=>o.status!=="done"&&o.status!=="cancelled");
 const myDraftEvals=(evaluations.data??[]).filter((e:any)=>e.status==="draft"&&e.evaluator_user_id===userId&&dateInPeriod(e.created_at,period));
 const lastEval=(evaluations.data??[]).find((e:any)=>e.subject_member_id===memberId&&e.status==="validated"&&dateInPeriod(e.created_at,period));
 const hasProgress=activeTraining.length>0||activeObjectives.length>0||!!lastEval||myDraftEvals.length>0;
 return <section className="mt-6 rounded-3xl border border-border bg-card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-black text-icc-violet">Mon tableau de bord</h2><p className="text-xs text-muted-foreground">Mes affectations et les éléments utiles de ma progression.</p></div><Link to="/mon-planning" className="rounded-lg bg-icc-violet px-3 py-2 text-xs font-bold text-white hover:bg-icc-violet-hover">📅 Mon planning</Link></div>
 <div className="mt-4 grid gap-4 lg:grid-cols-2">
  {upcoming.length?<div className="rounded-2xl border p-4"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><CalendarDays className="size-5 text-icc-violet"/><h3 className="font-black text-icc-violet">Mes prochaines affectations</h3></div><Link to="/mon-planning" className="text-xs font-bold text-icc-violet">Tout voir →</Link></div><div className="mt-3 space-y-2">{upcoming.slice(0,3).map((p:any)=><Link key={p.id} to="/programme/$id" params={{id:p.id}} className="block rounded-xl bg-muted/40 p-3 text-sm"><b>{p.title}</b><p className="text-xs text-muted-foreground">{p.start_date?new Date(p.start_date+"T12:00:00").toLocaleDateString("fr-FR",{dateStyle:"medium"}):"Date à définir"}</p></Link>)}</div></div>:<div className="rounded-2xl border p-4"><div className="flex items-center gap-2"><CalendarDays className="size-5 text-icc-violet"/><h3 className="font-black text-icc-violet">Mes prochaines affectations</h3></div><p className="mt-3 text-sm text-muted-foreground">Aucune affectation à venir sur cette période.</p></div>}
  {hasProgress?<div className="rounded-2xl border p-4"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><GraduationCap className="size-5 text-icc-violet"/><h3 className="font-black text-icc-violet">Ma progression</h3></div><Link to={activeTraining.length?"/formations":"/evaluations"} className="text-xs font-bold text-icc-violet">Consulter →</Link></div><div className="mt-3 space-y-2">{activeTraining.map((mp:any)=>{const p:any=pathMap.get(mp.path_id);return <Link key={mp.id} to="/formations" className="block rounded-xl bg-muted/40 p-3 text-sm"><b>{p?.name??"Formation"}</b><p className="text-xs text-muted-foreground">{p?.path_kind==="internal"?"Compétence en acquisition":"Parcours d’intégration"}</p></Link>})}{activeObjectives.map((o:any)=><Link key={o.id} to="/evaluations" className="block rounded-xl bg-muted/40 p-3 text-sm"><div className="flex items-center gap-2"><Target className="size-4 text-icc-violet"/><b>Objectif · {o.label}</b></div><p className="text-xs text-muted-foreground">{o.due_date?"Échéance "+new Date(o.due_date+"T12:00:00").toLocaleDateString("fr-FR"):"Sans échéance"}</p></Link>)}{lastEval?<Link to="/evaluations" className="block rounded-xl bg-muted/40 p-3 text-sm"><div className="flex items-center gap-2"><b>Dernière évaluation validée</b><Badge variant="outline">{lastEval.period_label??"Voir"}</Badge></div></Link>:null}{myDraftEvals.length?<Link to="/evaluations" className="block rounded-xl bg-muted/40 p-3 text-sm"><b>{myDraftEvals.length} évaluation(s) à finaliser</b></Link>:null}</div></div>:null}
 </div></section>
}
