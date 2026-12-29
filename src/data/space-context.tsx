import { createContext, useContext } from 'react';
import { teamPermissions, type Team, type RosterMember, type TeamRole } from '@/domain/workspaces';

export interface Space {
  team: Team | null;
  role: TeamRole;
  roster: RosterMember[];
  permissions: ReturnType<typeof teamPermissions>;
}

export const personalSpace: Space = {
  team: null,
  role: 'owner',
  roster: [],
  permissions: teamPermissions('owner', false),
};
export const SpaceContext = createContext<Space>(personalSpace);
export function useSpace() {
  return useContext(SpaceContext);
}
