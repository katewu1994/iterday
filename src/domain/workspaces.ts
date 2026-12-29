import type { Timestamp } from 'firebase/firestore';
import { z } from 'zod';

export type AccessMode = 'owner' | 'personal' | 'teams';
export type AssignmentMode = 'enabled' | 'read-only';
export type AccountStatus = 'invited' | 'active' | 'suspended' | 'revoked';
export interface AccountAccess {
  uid: string;
  status: AccountStatus;
  invitationId: string;
  expiresAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  lastOperationId: string;
}
export type TeamRole = 'owner' | 'admin' | 'member';
export interface Team {
  id: string;
  name: string;
  ownerUid: string;
  archived: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  lastOperationId: string;
}
export interface TeamMember {
  uid: string;
  teamId: string;
  role: Exclude<TeamRole, 'owner'>;
  joinedAt: Timestamp;
  updatedAt: Timestamp;
}
// Membership and assignments use UIDs. The display name comes from the account.
export type RosterMember = TeamMember & { username?: string };
export interface TeamJournal {
  teamId: string;
  teamName: string;
  updatedAt: Timestamp;
}

export const accountId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9:_-]{1,128}$/, 'Enter a valid account ID.');
export const teamName = z
  .string()
  .trim()
  .min(1, 'Enter a team name.')
  .max(80, 'Use up to 80 characters.');
export function documentIdPart(value: string) {
  if (!value || value.includes('/') || value === '.' || value === '..' || value.length > 1500)
    throw new Error('Invalid document ID.');
  return value;
}
export function teamRole(team: Team, member: TeamMember): TeamRole {
  return member.uid === team.ownerUid ? 'owner' : member.role;
}
export function teamPermissions(
  role: TeamRole,
  archived: boolean,
  assignment: AssignmentMode = 'enabled',
) {
  const owner = role === 'owner';
  const manager = owner || role === 'admin';
  return {
    edit: !archived,
    assign: !archived && assignment === 'enabled',
    manage: manager && !archived,
    delete: owner && !archived,
    transfer: owner && !archived,
    archive: owner,
    leave: !owner,
  };
}
export function memberLabel({ username, uid }: RosterMember) {
  return username && username !== uid ? `${username} (${uid})` : uid;
}
export type AssigneeFilter = 'all' | 'mine' | 'unassigned';
export function assignmentValue(uid: string, filter: AssigneeFilter) {
  return filter === 'mine' ? uid : filter === 'unassigned' ? null : undefined;
}
