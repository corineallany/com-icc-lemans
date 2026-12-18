import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { NotificationPreferencesPanel } from "@/components/profile/NotificationPreferencesPanel";

export const Route=createFileRoute("/_authenticated/preferences-notifications")({component:PreferencesNotifications});
function PreferencesNotifications(){return <AppShell title="Préférences & notifications" subtitle="Choisissez les alertes que vous souhaitez recevoir"><NotificationPreferencesPanel/></AppShell>;}
