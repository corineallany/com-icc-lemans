import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useCurrentRole } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

type Item={key:string;icon:string;title:string;desc:string;to:string;tone?:"default"|"violet"|"dark"};

const ITEMS:Item[]=[
 {key:"planning",icon:"📅",title:"Planning",desc:"Calendrier général et liste chronologique.",to:"/planning"},
 {key:"programmes",icon:"☑️",title:"Programmes",desc:"Calendrier et fiches détaillées des événements.",to:"/programmes"},
 {key:"services_autonomes",icon:"🔄",title:"Service autonome",desc:"Modèles, périodes personnalisées et affectations directes indépendantes des programmes.",to:"/services-autonomes"},
 {key:"trombinoscope",icon:"👥",title:"Trombinoscope",desc:"Membres, rôles, pôles et intégration.",to:"/trombinoscope"},
 {key:"formations",icon:"🎓",title:"Formations",desc:"Parcours par pôle, progression et validations.",to:"/formations"},
 {key:"poles",icon:"🗂️",title:"Pôles",desc:"Référents et organisation des pôles.",to:"/poles"},
 {key:"materiel_com",icon:"📦",title:"Matériel COM",desc:"Inventaire, état du parc, besoins, devis, acquisitions et suivi.",to:"/materiel-com"},
 {key:"pilotage",icon:"📊",title:"Pilotage",desc:"Suivi, priorités et indicateurs.",to:"/pilotage"},
 {key:"disponibilites",icon:"🕒",title:"Disponibilités",desc:"Déclarer ses indisponibilités personnelles.",to:"/disponibilites"},
 {key:"taches",icon:"📋",title:"Tâches",desc:"Étapes, priorités et préparation des programmes.",to:"/taches"},
 {key:"modeles",icon:"🧩",title:"Modèles de programme",desc:"Modèles réutilisables avec les services à prévoir.",to:"/modeles"},
 {key:"evaluations",icon:"⭐",title:"Évaluations",desc:"Évaluations opérationnelles, référents et leadership.",to:"/evaluations"},
 {key:"vie_equipe",icon:"💜",title:"Vie d’équipe",desc:"Anniversaires, propositions, sondages, communions fraternelles et caisse commune.",to:"/vie-equipe"},
 {key:"recherche",icon:"🔎",title:"Recherche",desc:"Recherche universelle dans toutes les données.",to:"/recherche"},
 {key:"historique",icon:"🕰️",title:"Historique",desc:"Journal des actions et traçabilité.",to:"/historique"},
 {key:"archives",icon:"🗄️",title:"Archives & corbeille",desc:"Éléments archivés, restauration et suppression.",to:"/archives"},
 {key:"exports",icon:"📤",title:"Exports",desc:"Exports Excel des membres, programmes, matériel et journal.",to:"/exports"},
 {key:"nouveau_programme",icon:"＋",title:"Administration / Nouveau programme",desc:"Créer un programme et choisir les services concernés.",to:"/administration",tone:"violet"},
 {key:"parametres",icon:"⚙️",title:"Paramètres",desc:"Structure, droits et configuration.",to:"/parametres",tone:"dark"},
 {key:"gestion_notifications",icon:"🔔",title:"Notifications & rappels",desc:"Messages, moments d’envoi et alertes de l’équipe.",to:"/gestion-notifications",tone:"violet"},
];

export function HomeMenuGrid(){
 const [expanded,setExpanded]=useState(false);
 const {role,roles}=useCurrentRole();
 const canManageNotifications=role==="responsable"||(roles??[]).includes("admin_technique");
 const visibleItems=ITEMS.filter(item=>item.key!=="gestion_notifications"||canManageNotifications);
 return <section className="mt-6">
  <button type="button" aria-expanded={expanded} aria-controls="icc-home-modules" onClick={()=>setExpanded(value=>!value)} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-violet-50/50 p-4 text-left transition-colors hover:bg-violet-50">
   <span className="min-w-0"><b className="block text-sm text-icc-violet">Accès aux modules</b><span className="mt-1 block line-clamp-2 text-xs text-muted-foreground">Retrouvez toutes les fonctionnalités de COM ICC Le Mans. Les droits de modification restent appliqués selon votre rôle.</span></span>
   <ChevronDown className={cn("size-5 shrink-0 text-icc-violet transition-transform",expanded&&"rotate-180")} aria-hidden="true"/>
  </button>
  {expanded?<div id="icc-home-modules" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
   {visibleItems.map(item=><Link key={item.key} to={item.to as any} className={cn("icc-menu-card block",item.tone==="violet"&&"bg-icc-violet text-white hover:bg-icc-violet-hover",item.tone==="dark"&&"border-slate-800 bg-slate-800 text-white hover:bg-slate-900")}>
    <span className={cn("text-2xl",item.tone?"text-icc-yellow":"text-icc-violet")}>{item.icon}</span>
    <h3 className="mt-2.5 font-black">{item.title}</h3>
    <p className={cn("mt-1 line-clamp-2 text-xs",item.tone?"text-white/70":"text-muted-foreground")}>{item.desc}</p>
   </Link>)}
  </div>:null}
 </section>;
}
