type Props = {
  programId: string;
  memberId?: string | null;
  canChoose: boolean;
  isStaff: boolean;
  members: Array<{ id: string; full_name: string }>;
  poles: Array<{ id: string; name: string }>;
};

/**
 * Ancien parcours d'auto-positionnement / choix de créneaux par les membres.
 * Il est volontairement désactivé : les services sont préparés par la direction,
 * puis les personnes sont affectées explicitement dans la fiche du programme.
 */
export function ProgramMemberSlotChooser(_props: Props) {
  return null;
}
