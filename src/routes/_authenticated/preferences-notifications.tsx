import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useCurrentRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { NOTIFICATION_EVENTS, notificationPreferencesQuery } from "@/lib/icc";

export const Route = createFileRoute("/_authenticated/preferences-notifications")({ component: PreferencesNotifications });

function PreferencesNotifications() {
  const { userId } = useCurrentRole();
  const prefs = useQuery(notificationPreferencesQuery(userId));
  const qc = useQueryClient();
  const reminderSetting = useQuery({queryKey:["notification-event-settings","programme_rappel"],queryFn:async()=>{const {data,error}=await (supabase as any).from("notification_event_settings").select("offset_minutes").eq("event_type","programme_rappel").maybeSingle();if(error)throw error;return data?.offset_minutes??1440;}});
  const save = useMutation({
    mutationFn: async ({ event, field, value }: { event: string; field: "in_app" | "push"; value: boolean }) => {
      if (!userId) throw new Error("Session expirée.");
      const current = (prefs.data ?? []).find((p) => p.event_type === event);
      const { error } = await supabase.from("notification_preferences").upsert({ user_id: userId, event_type: event, in_app: field === "in_app" ? value : (current?.in_app ?? true), push: field === "push" ? value : (current?.push ?? true) }, { onConflict: "user_id,event_type" });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Préférence enregistrée"); qc.invalidateQueries({ queryKey: ["notification-preferences", userId] }); },
    onError: (e: Error) => toast.error("Enregistrement impossible", { description: e.message }),
  });
  const saveReminder = useMutation({
    mutationFn: async (value: string) => {
      if (!userId) throw new Error("Session expirée.");
      const current = (prefs.data ?? []).find((p) => p.event_type === "programme_rappel");
      const { error } = await (supabase as any).from("notification_preferences").upsert({
        user_id:userId,event_type:"programme_rappel",
        in_app:current?.in_app??true,push:current?.push??true,
        reminder_minutes_before:value===""?null:Number(value),
      },{onConflict:"user_id,event_type"});
      if(error)throw new Error(error.message);
    },
    onSuccess:()=>{toast.success("Moment du rappel enregistré");qc.invalidateQueries({queryKey:["notification-preferences",userId]});},
    onError:(e:Error)=>toast.error("Enregistrement impossible",{description:e.message}),
  });
  const valueOf = (event: string, field: "in_app" | "push") => {
    const row = (prefs.data ?? []).find((p) => p.event_type === event);
    return row ? row[field] : true;
  };
  return <AppShell title="Préférences & notifications" subtitle="Choisissez les alertes que vous souhaitez recevoir">
    <Card><CardHeader><CardTitle className="text-base">Mes notifications</CardTitle></CardHeader><CardContent className="space-y-3">
      {NOTIFICATION_EVENTS.map((e) => <div key={e.key} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
        <span className="text-sm font-medium">{e.label}</span><div className="flex items-center gap-4 text-xs">
          <label className="flex items-center gap-2">Application <Switch checked={valueOf(e.key,"in_app")} onCheckedChange={(v)=>save.mutate({event:e.key,field:"in_app",value:v})}/></label>
          <label className="flex items-center gap-2">Push <Switch checked={valueOf(e.key,"push")} onCheckedChange={(v)=>save.mutate({event:e.key,field:"push",value:v})}/></label>
        </div>
        {e.key==="programme_rappel"?<div className="rounded-lg bg-violet-50/60 p-3"><Label className="text-xs font-semibold text-icc-violet">Quand recevoir mon rappel ?</Label><select className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={String(((prefs.data??[]).find(p=>p.event_type==="programme_rappel") as any)?.reminder_minutes_before??"")} onChange={e=>saveReminder.mutate(e.target.value)}><option value="">Par défaut ({reminderSetting.data===1440?"la veille":reminderSetting.data?String(reminderSetting.data/60)+" h avant":"responsable"})</option><option value="60">1 heure avant</option><option value="180">3 heures avant</option><option value="360">6 heures avant</option><option value="720">12 heures avant</option><option value="1440">La veille (24 h avant)</option><option value="2880">2 jours avant</option><option value="10080">7 jours avant</option></select><p className="mt-1 text-xs text-muted-foreground">Tu peux choisir ton délai personnel ou conserver celui défini par la responsable.</p></div>:null}
      </div>)}
    </CardContent></Card>
  </AppShell>;
}
