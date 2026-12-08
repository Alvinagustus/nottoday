export const LEADER_ROLE_RE = /^TEAM[\s_-]*LEADER$/i;

/**
 * Returns true only for the reserved Team Leader role ("TEAM LEADER", "team_leader", "Team-Leader").
 * Specialist or management titles such as "Product Manager" or "Design Lead" are NOT Team Leaders.
 */
export function isLeaderRole(role: string | null | undefined): boolean {
  return LEADER_ROLE_RE.test((role ?? '').trim());
}
