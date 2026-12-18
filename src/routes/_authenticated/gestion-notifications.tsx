import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { BellRing, Clock3, MessageSquareText, Save, ShieldCheck, Smartphone, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { NOTIFICATION_EVENTS } from "@/lib/icc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type EventSetting = { event_type:string; label:string; enabled:boolean; in_app_enabled:boolean; push_enabled:boolean; title_template:string; body_template:string; offset_minutes:number|null };
type Draft = Omit<EventSetting,"event_type"|"label">;
const REMINDER_TIMES=[{value:60,label:"1 heure avant"},{value:180,label:"3 heures avant"},{value:360,label:"6 heures avant"},{value:720,label:"12 heures avant"},{value:1440,label:"La veille (24 h avant)"},{value:2880,label:"2 jours avant"},{value:10080,label:"7 jours avant"}];
const REMINDER_EVENTS=["programme_rappel","autonomous_service_rappel","graphisme_deadline_rappel"];
const EXAMPLES:Record<string,string>={"{prenom}":"Sarah","{pole}":"Communication","{programme}":"Culte du dimanche","{date}":"20/12/2026","{heure}":"09:00","{heure_suffix}":" à 09:00","{titre}":"Tu es programmé(e)","{message}":"Une nouvelle information concernant ton programme."};
function preview(value:string){return Object.entries(EXAMPLES).reduce((s,[k,v])=>s.split(k).join(v),value);}

export const Route=createFileRoute("/_authenticated/gestion-notifications")({component:GestionNotifications});
function GestionNotifications(){
 const {role,roles,loading,userId}=useCurrentRole(); const qc=useQueryClient(); const canManage=role==="responsable"||(roles??[]).includes("admin_technique");
 const settings=useQuery({queryKey:["notification-event-settings"],queryFn:async()=>{const{data,error}=await (supabase as any).from("notification_event_settings").select("*").order("label");if(error)throw error;return data as EventSetting[]}});
 const rows=settings.data??[]; const [selected,setSelected]=useState("programme_affectation"); const [drafts,setDrafts]=useState<Record<string,Draft>>({});
 useEffect(()=>{if(!settings.data)return;setDrafts(Object.fromEntries(settings.data.map(r=>[r.event_type,{enabled:r.enabled,in_app_enabled:r.in_app_enabled,push_enabled:r.push_enabled,title_template:r.title_template,body_template:r.body_template,offset_minutes:r.offset_minutes}])));if(!settings.data.some(r=>r.event_type===selected)&&settings.data[0])setSelected(settings.data[0].event_type)},[settings.data]);
 const labels=useMemo(()=>new Map(NOTIFICATION_EVENTS.map(e=>[e.key,e.label])),[]); const active=rows.find(r=>r.event_type===selected); const draft=drafts[selected];
 const save=useMutation({mutationFn:async()=>{if(!userId||!active||!draft)throw new Error("Aucun réglage à enregistrer.");const{error}=await(supabase as any).from("notification_event_settings").update({enabled:draft.enabled,in_app_enabled:draft.in_app_enabled,push_enabled:draft.push_enabled,title_template:draft.title_template,body_template:draft.body_template,offset_minutes:REMINDER_EVENTS.includes(selected)?draft.offset_minutes:null,updated_at:new Date().toISOString(),updated_by:userId}).eq("event_type",selected);if(error)throw error},onSuccess:async()=>{toast.success("Réglages de notification enregistrés");await qc.invalidateQueries({queryKey:["notification-event-settings"]})},onError:(e:Error)=>toast.error("Enregistrement impossible",{description:e.message})});
 const setDraft=(patch:Partial<Draft>)=>setDrafts(old=>({...old,[selected]:{...old[selected],...patch}})); const reminderMinutes=draft?.offset_minutes??1440;
 if(loading||settings.isLoading)return <AppShell title="Notifications & rappels"><p className="text-sm text-muted-foreground">Chargement…</p></AppShell>;
 if(!canManage)return <AppShell title="Notifications & rappels"><Card><CardContent className="flex items-start gap-3 p-5"><ShieldCheck className="mt-0.5 size-5 text-icc-violet"/><div><b>Accès réservé à la Responsable et à l’administration</b><p className="mt-1 text-sm text-muted-foreground">Seules la Responsable et l’administration technique peuvent configurer les messages et les rappels.</p></div></CardContent></Card></AppShell>;
 if(settings.isError)return <AppShell title="Notifications & rappels"><p className="text-sm text-destructive">Impossible de charger les réglages.</p></AppShell>;
 return <AppShell title="Notifications & rappels" subtitle="Configure les messages, les canaux et le moment des alertes envoyées à l’équipe.">
 <div className="space-y-5">
  <div className="grid gap-3 sm:grid-cols-3">
   <Card><CardContent className="flex items-center gap-3 p-4"><BellRing className="size-5 text-icc-violet"/><div><p className="text-xs text-muted-foreground">Types de notifications</p><p className="text-xl font-black">{rows.length}</p></div></CardContent></Card>
   <Card><CardContent className="flex items-center gap-3 p-4"><Smartphone className="size-5 text-icc-violet"/><div><p className="text-xs text-muted-foreground">Canaux disponibles</p><p className="text-sm font-bold">Application & push</p></div></CardContent></Card>
   <Card><CardContent className="flex items-center gap-3 p-4"><Users className="size-5 text-icc-violet"/><div><p className="text-xs text-muted-foreground">Destinataires</p><p className="text-sm font-bold">Selon les affectations et profils</p></div></CardContent></Card>
  </div>
  <Card><CardHeader><CardTitle className="text-base">Bibliothèque des notifications</CardTitle><CardDescription>Choisis un événement pour adapter son message et les canaux utilisés. Les préférences personnelles des membres restent prioritaires pour désactiver une alerte.</CardDescription></CardHeader>
   <CardContent className="grid gap-4 lg:grid-cols-[minmax(230px,0.8fr)_minmax(0,1.7fr)]">
    <div className="space-y-1">{rows.map(row=>{const d=drafts[row.event_type];return <button key={row.event_type} type="button" onClick={()=>setSelected(row.event_type)} className={"flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors "+(selected===row.event_type?"border-icc-violet bg-violet-50 text-icc-violet":"border-border hover:bg-muted/40")}><span className="min-w-0"><span className="block font-semibold">{labels.get(row.event_type)??row.label}</span><span className="block text-xs text-muted-foreground">{REMINDER_EVENTS.includes(row.event_type)?"Rappel programmé":"À la création ou modification"}</span></span><Badge variant={d?.enabled?"default":"outline"}>{d?.enabled?"Actif":"Désactivé"}</Badge></button>})}</div>
    {active&&draft?<div className="min-w-0 space-y-4 rounded-xl border p-4">
     <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-black text-icc-violet">{labels.get(selected)??active.label}</h3><p className="text-xs text-muted-foreground">Personnalise le texte qui sera envoyé.</p></div><label className="flex items-center gap-2 text-sm font-semibold">Activer <Switch checked={draft.enabled} onCheckedChange={v=>setDraft({enabled:v})}/></label></div>
     <div className="grid gap-3 sm:grid-cols-2"><label className="flex items-center justify-between gap-3 rounded-lg bg-muted/30 p-3 text-sm">Notification dans l’application <Switch checked={draft.in_app_enabled} onCheckedChange={v=>setDraft({in_app_enabled:v})}/></label><label className="flex items-center justify-between gap-3 rounded-lg bg-muted/30 p-3 text-sm">Notification push <Switch checked={draft.push_enabled} onCheckedChange={v=>setDraft({push_enabled:v})}/></label></div>
     {REMINDER_EVENTS.includes(selected)?<div className="rounded-lg border border-violet-200 bg-violet-50/50 p-3"><Label className="flex items-center gap-2 font-bold text-icc-violet"><Clock3 className="size-4"/>Quand envoyer le rappel ?</Label><select className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={reminderMinutes} onChange={e=>setDraft({offset_minutes:Number(e.target.value)})}>{REMINDER_TIMES.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select><p className="mt-1 text-xs text-muted-foreground">{selected==="graphisme_deadline_rappel"?"Le délai est calculé à partir de la date limite de livraison renseignée dans la fiche Graphisme.":"Ce délai est défini ici par la Responsable ou l’administration et s’applique à toute l’équipe."}</p></div>:<p className="rounded-lg bg-muted/30 p-3 text-xs text-muted-foreground">Cette notification part dès la création, l’affectation ou la modification qui la déclenche. Les rappels sont configurés séparément.</p>}
     <div className="space-y-2"><Label>Titre de la notification</Label><Input value={draft.title_template} onChange={e=>setDraft({title_template:e.target.value})} placeholder="Titre du message"/></div>
     <div className="space-y-2"><Label>Message</Label><Textarea rows={4} value={draft.body_template} onChange={e=>setDraft({body_template:e.target.value})} placeholder="Écris ton message…"/></div>
     <div className="rounded-lg bg-muted/30 p-3"><div className="mb-2 flex items-center gap-2 text-xs font-bold"><MessageSquareText className="size-4"/>Aperçu</div><p className="font-semibold">{preview(draft.title_template)}</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{preview(draft.body_template)}</p></div>
     <div className="rounded-lg border border-dashed p-3"><p className="mb-2 text-xs font-bold">Variables disponibles</p><div className="flex flex-wrap gap-1.5">{["{prenom}","{pole}","{programme}","{date}","{heure}","{heure_suffix}","{titre}","{message}"].map(v=><code key={v} className="rounded bg-muted px-2 py-1 text-xs">{v}</code>)}</div><p className="mt-2 text-xs text-muted-foreground">Pour les notifications qui ne concernent pas un programme, les variables propres au programme restent vides. {"{titre}"} et {"{message}"} reprennent le contenu initial de l’alerte.</p></div>
     <div className="flex justify-end"><Button onClick={()=>save.mutate()} disabled={save.isPending}><Save className="mr-2 size-4"/>{save.isPending?"Enregistrement…":"Enregistrer les réglages"}</Button></div>
    </div>:<div className="flex min-h-48 items-center justify-center rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Sélectionne un type de notification.</div>}
   </CardContent>
  </Card>
 </div>
 </AppShell>;
}
