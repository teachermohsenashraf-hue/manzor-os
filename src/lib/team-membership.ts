import type { Role } from '@/generated/prisma/client';

export type TeamPosition = 'COMMUNICATION' | 'EXECUTION';

export function canFillTeamPosition(user: { role: Role; active: boolean } | null, position: TeamPosition) {
  return !!user?.active && (user.role === position || user.role === 'OWNER');
}

export function assignedToPosition(
  actor: { id: string; role: Role },
  assignedUserId: string,
  position: TeamPosition,
) {
  return actor.id === assignedUserId && (actor.role === position || actor.role === 'OWNER');
}
