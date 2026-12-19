import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Assignment = { id: string; pole_id: string; memberIds: string[] };

export function ProgramStaffingSummary({
  assignments,
  poleName,
}: {
  programId: string;
  assignments: Assignment[];
  poleName: Map<string, string>;
  isStaff?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Affectations prévues</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Les services sélectionnés préparent l’organisation du programme. Seules les personnes effectivement positionnées sont comptabilisées ici ; aucun besoin ouvert ni appel à volontaires n’est créé.
        </p>
        {assignments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun service prévu pour ce programme.</p>
        ) : assignments.map((assignment) => (
          <div key={assignment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
            <b>{poleName.get(assignment.pole_id) ?? "Service archivé ou indisponible"}</b>
            <Badge variant="secondary">
              {assignment.memberIds.length} personne(s) affectée(s)
            </Badge>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
