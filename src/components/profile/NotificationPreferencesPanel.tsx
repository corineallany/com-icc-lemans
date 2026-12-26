import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { NOTIFICATION_EVENTS, notificationPreferencesQuery } from "@/lib/icc";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export function NotificationPreferencesPanel(){
 const {userId}=useCurrentRole(); const prefs=useQuery(notificationPreferencesQuery(userId)); const qc=useQueryClient();
 const save=useMutation({mutationFn:async({event,field,value}:{event:string;field:"in_app"|"push";value:boolean})=>{if(!userId)throw new Error("Session expirée.");const current=(prefs.data??[]).find(p=>p.event_type===event);const{error}=await(supabase as any).from("notification_preferences").upsert({user_id:userId,event_type:event,in_app:field==="in_app"?value:(current?.in_app??true),push:field==="push"?value:(current?.push??true)},{onConflict:"user_id,event_type"});if(error)throw new Error(error.message);},onSuccess:()=>{toast.success("Préférence enregistrée");qc.invalidateQueries({queryKey:["notification-preferences",userId]});},onError:(e:Error)=>toast.error("Enregistrement impossible",{description:e.message})});
 const valueOf=(event:string,field:"in_app"|"push")=>{const row=(prefs.data??[]).find(p=>p.event_type===event);return row?row[field]:true;};
 return <Card><CardHeader><CardTitle className="text-base">Mes notifications</CardTitle><CardDescription>Choisis les alertes que tu souhaites recevoir dans l’application et sur ton téléphone. Les délais de rappel sont définis par la Responsable ou l’administration. Chaque rappel est adressé uniquement à la personne concernée.</CardDescription></CardHeader><CardContent className="space-y-3">
 {NOTIFICATION_EVENTS.map(e=><div key={e.key} className="rounded-lg border border-border p-3"><div className="flex flex-wrap items-center justify-between gap-3"><span className="text-sm font-medium">{e.label}</span><div className="flex items-center gap-4 text-xs"><label className="flex items-center gap-2">Application <Switch checked={valueOf(e.key,"in_app")} onCheckedChange={v=>save.mutate({event:e.key,field:"in_app",value:v})}/></label><label className="flex items-center gap-2">Push <Switch checked={valueOf(e.key,"push")} onCheckedChange={v=>save.mutate({event:e.key,field:"push",value:v})}/></label></div></div></div>)}
 </CardContent></Card>;
}
