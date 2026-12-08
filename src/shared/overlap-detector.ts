import type { DailyManifestRecord } from './types';

export interface OverlapSuggestion {
  teammateName: string;
  teammateRole: string;
  myTask: string;
  theirTask: string;
  sharedKeywords: string[];
  reason: string;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'onto',
  'that',
  'this',
  'these',
  'those',
  'your',
  'our',
  'their',
  'all',
  'any',
  'new',
  'fix',
  'add',
  'run',
  'set',
  'get',
  'put',
  'use',
  'make',
  'work',
  'task',
  'tasks',
  'day',
  'today',
  'tomorrow',
  'before',
  'after',
  'more',
  'less',
  'out',
  'off',
  'over',
  'under',
  'about',
  'around',
  'check',
  'update',
  'finish',
  'complete',
  'finalize',
  'ship',
  'build',
  'create',
  'review',
  'write',
  'draft',
  'test',
  'verify',
  'pass',
  'step',
  'item',
  'list',
  'note',
  'plan',
  'week',
  'weekly',
  'daily',
  'team',
  'hook',
  'prep',
  'lead',
  'with',
  'state',
  'flow',
]);

interface SynonymCluster {
  label: string;
  terms: string[];
}

const DOMAIN_SYNONYM_CLUSTERS: SynonymCluster[] = [
  {
    label: 'checkout',
    terms: [
      'stripe',
      'checkout',
      'billing',
      'payment',
      'card',
      'charge',
      'invoice',
      'order',
      'cart',
      'subscription',
    ],
  },
  {
    label: 'backend',
    terms: [
      'api',
      'backend',
      'webhook',
      'schema',
      'database',
      'postgres',
      'sql',
      'migration',
      'endpoint',
      'server',
      'pooler',
      'retry',
      'backoff',
    ],
  },
  {
    label: 'mobile',
    terms: [
      'ios',
      'android',
      'mobile',
      'push',
      'crash',
      'touch',
      'responsive',
      'native',
      'sheet',
    ],
  },
  {
    label: 'cafe',
    terms: [
      'coffee',
      'espresso',
      'oat',
      'milk',
      'qris',
      'cashless',
      'latte',
      'barista',
      'brew',
      'syrup',
      'pos',
      'menu',
    ],
  },
  {
    label: 'frontend',
    terms: [
      'frontend',
      'layout',
      'drawer',
      'modal',
      'lighthouse',
      'accessibility',
      'a11y',
      'animation',
      'theme',
      'component',
      'validation',
      'feedback',
      'error',
    ],
  },
  {
    label: 'research',
    terms: [
      'interview',
      'beta',
      'research',
      'prototype',
      'figma',
      'onboarding',
      'hierarchy',
    ],
  },
  {
    label: 'course',
    terms: [
      'lesson',
      'curriculum',
      'cohort',
      'student',
      'workbook',
      'portal',
      'enrollment',
      'video',
      'waitlist',
      'syllabus',
    ],
  },
];

const TERM_TO_CLUSTER = new Map<string, SynonymCluster>();
for (const cluster of DOMAIN_SYNONYM_CLUSTERS) {
  for (const term of cluster.terms) {
    TERM_TO_CLUSTER.set(term, cluster);
  }
}

function normalizeToken(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.length > 4 && lower.endsWith('ies')) {
    return `${lower.slice(0, -3)}y`;
  }
  if (
    lower.length > 3 &&
    lower.endsWith('s') &&
    !lower.endsWith('ss') &&
    !lower.endsWith('us') &&
    !lower.endsWith('is') &&
    lower !== 'ios' &&
    lower !== 'pos' &&
    lower !== 'qris'
  ) {
    return lower.slice(0, -1);
  }
  return lower;
}

function tokenizeTask(title: string): string[] {
  const matches = title.toLowerCase().match(/[a-z0-9]+/g);
  if (!matches) {
    return [];
  }

  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const raw of matches) {
    if (raw.length < 3) {
      continue;
    }
    const normalized = normalizeToken(raw);
    if (normalized.length < 3 || STOP_WORDS.has(normalized) || STOP_WORDS.has(raw)) {
      continue;
    }
    if (/^\d+$/.test(normalized)) {
      continue;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      tokens.push(normalized);
    }
  }
  return tokens;
}

function buildReason(sharedKeywords: string[]): string {
  if (sharedKeywords.length >= 2) {
    return `Both touch ${sharedKeywords[0]} & ${sharedKeywords[1]} work — sync before tomorrow.`;
  }
  if (sharedKeywords.length === 1) {
    return `Both touch ${sharedKeywords[0]} work — sync before tomorrow.`;
  }
  return 'Related task areas detected — sync before tomorrow.';
}

interface ScoredSuggestion {
  score: number;
  suggestion: OverlapSuggestion;
}

export function detectTaskOverlaps(
  myTasks: { title: string; completed?: boolean }[],
  teammateManifests: DailyManifestRecord[],
  currentMemberName: string
): OverlapSuggestion[] {
  const normalizedSelf = currentMemberName.trim().toLowerCase();
  const validMyTasks = myTasks
    .map((task) => ({
      title: task.title.trim(),
      completed: Boolean(task.completed),
      tokens: tokenizeTask(task.title),
    }))
    .filter((task) => task.title.length > 0 && task.tokens.length > 0);

  if (validMyTasks.length === 0 || teammateManifests.length === 0) {
    return [];
  }

  const scored: ScoredSuggestion[] = [];

  for (const manifest of teammateManifests) {
    if (manifest.member_name.trim().toLowerCase() === normalizedSelf) {
      continue;
    }

    for (const slot of manifest.slots) {
      const theirTitle = slot.task_title.trim();
      const theirTokens = tokenizeTask(theirTitle);
      if (theirTitle.length === 0 || theirTokens.length === 0) {
        continue;
      }

      const theirTokenSet = new Set(theirTokens);
      const theirClusters = new Map<string, string>();
      for (const token of theirTokens) {
        const cluster = TERM_TO_CLUSTER.get(token);
        if (cluster && !theirClusters.has(cluster.label)) {
          theirClusters.set(cluster.label, token);
        }
      }

      for (const myTask of validMyTasks) {
        const directMatches: string[] = [];
        const synonymMatches: string[] = [];
        const matchedSet = new Set<string>();

        for (const myToken of myTask.tokens) {
          if (theirTokenSet.has(myToken)) {
            if (!matchedSet.has(myToken)) {
              matchedSet.add(myToken);
              directMatches.push(myToken);
            }
          }
        }

        const matchedClusters = new Set<string>();
        for (const myToken of myTask.tokens) {
          const cluster = TERM_TO_CLUSTER.get(myToken);
          if (!cluster || matchedClusters.has(cluster.label)) {
            continue;
          }
          const theirClusterToken = theirClusters.get(cluster.label);
          if (theirClusterToken && theirClusterToken !== myToken) {
            matchedClusters.add(cluster.label);
            if (!matchedSet.has(myToken)) {
              matchedSet.add(myToken);
              synonymMatches.push(myToken);
            }
            if (!matchedSet.has(theirClusterToken)) {
              matchedSet.add(theirClusterToken);
              synonymMatches.push(theirClusterToken);
            }
          }
        }

        const sharedKeywords = [...directMatches, ...synonymMatches].slice(0, 4);
        if (sharedKeywords.length === 0) {
          continue;
        }

        const score =
          directMatches.length * 3 +
          matchedClusters.size * 2 +
          (!myTask.completed ? 0.5 : 0) +
          (!slot.completed ? 0.5 : 0);

        scored.push({
          score,
          suggestion: {
            teammateName: manifest.member_name,
            teammateRole: manifest.member_role,
            myTask: myTask.title,
            theirTask: theirTitle,
            sharedKeywords,
            reason: buildReason(sharedKeywords),
          },
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const deduped: OverlapSuggestion[] = [];
  const seenPairs = new Set<string>();
  for (const entry of scored) {
    const key = `${entry.suggestion.teammateName.toLowerCase()}::${entry.suggestion.theirTask.toLowerCase()}`;
    if (seenPairs.has(key)) {
      continue;
    }
    seenPairs.add(key);
    deduped.push(entry.suggestion);
  }

  return deduped;
}

export interface TeammateClaimMatch {
  teammateName: string;
  teammateRole: string;
  theirTask: string;
  completed: boolean;
}

/**
 * Checks if a teammate has already claimed or finished a closely related task
 * so Step 2 (Dump & Sort) can warn the user before duplicate work happens.
 */
export function findTeammateClaim(
  taskTitle: string,
  teammateManifests: DailyManifestRecord[],
  currentMemberName: string
): TeammateClaimMatch | null {
  const overlaps = detectTaskOverlaps(
    [{ title: taskTitle, completed: false }],
    teammateManifests,
    currentMemberName
  );
  if (overlaps.length === 0) return null;

  const top = overlaps[0];
  const manifest = teammateManifests.find(
    (m) => m.member_name.trim().toLowerCase() === top.teammateName.trim().toLowerCase()
  );
  const slot = manifest?.slots.find(
    (s) => s.task_title.trim().toLowerCase() === top.theirTask.trim().toLowerCase()
  );

  return {
    teammateName: top.teammateName,
    teammateRole: top.teammateRole,
    theirTask: top.theirTask,
    completed: Boolean(slot?.completed),
  };
}

export interface DownstreamNudge {
  recipientName: string;
  recipientRole: string;
  reason: string;
}

const ROLE_DOWNSTREAM_MAP: Record<string, { targetRoles: string[]; actionHint: string }> = {
  'TEAM LEADER': {
    targetRoles: [
      'CURRICULUM',
      'QA AUDITOR',
      'SOCIAL MEDIA',
      'COMMUNITY',
      'SYSTEMS ENG',
      'FRONTEND ENG',
      'PRODUCT DESIGN',
      'HEAD BARISTA',
      'OPS LEAD',
      'FINANCE OPS',
      'IOS ENG',
      'ANDROID ENG',
      'RELEASE MGR',
      'INFRA LEAD',
      'SOLUTIONS ENG',
      'BILLING OPS',
      'ACCOUNT EXEC',
    ],
    actionHint: 'leadership milestone cleared — ready for team execution',
  },
  CURRICULUM: {
    targetRoles: ['QA AUDITOR', 'SOCIAL MEDIA', 'COMMUNITY', 'INSTRUCTOR', 'TEAM LEADER'],
    actionHint: 'ready for QA audit, social announcement, and student rollout',
  },
  'QA AUDITOR': {
    targetRoles: ['RELEASE MGR', 'SOCIAL MEDIA', 'COMMUNITY', 'PRODUCT DESIGN', 'ACCOUNT EXEC', 'TEAM LEADER'],
    actionHint: 'passed audit — cleared for launch & team announcement',
  },
  'SOCIAL MEDIA': {
    targetRoles: ['COMMUNITY', 'OPS LEAD', 'ACCOUNT EXEC', 'TEAM LEADER'],
    actionHint: 'announcement live — ready to welcome incoming audience',
  },
  COMMUNITY: {
    targetRoles: ['CURRICULUM', 'SOCIAL MEDIA', 'TEAM LEADER'],
    actionHint: 'student feedback & enrollment synced for next cohort update',
  },
  'HEAD BARISTA': {
    targetRoles: ['OPS LEAD', 'SOCIAL MEDIA', 'FINANCE OPS', 'TEAM LEADER'],
    actionHint: 'menu & stock locked — ready for booth prep and promo stories',
  },
  'OPS LEAD': {
    targetRoles: ['HEAD BARISTA', 'FINANCE OPS', 'SOCIAL MEDIA', 'TEAM LEADER'],
    actionHint: 'booth & payment hardware verified — ready for opening day',
  },
  'FINANCE OPS': {
    targetRoles: ['OPS LEAD', 'HEAD BARISTA', 'TEAM LEADER'],
    actionHint: 'payout & supplier invoices reconciled',
  },
  'SYSTEMS ENG': {
    targetRoles: ['FRONTEND ENG', 'QA AUDITOR', 'PRODUCT DESIGN', 'TEAM LEADER'],
    actionHint: 'backend ready for UI integration and QA verification',
  },
  'BACKEND ENG': {
    targetRoles: ['FRONTEND ENG', 'QA AUDITOR', 'PRODUCT DESIGN', 'TEAM LEADER'],
    actionHint: 'backend API ready for frontend integration and QA verification',
  },
  'FRONTEND ENG': {
    targetRoles: ['QA AUDITOR', 'PRODUCT DESIGN', 'TEAM LEADER'],
    actionHint: 'UI ready for QA sign-off and design polish review',
  },
  'INFRA LEAD': {
    targetRoles: ['SOLUTIONS ENG', 'BILLING OPS', 'ACCOUNT EXEC', 'TEAM LEADER'],
    actionHint: 'infrastructure verified — cleared for client onboarding',
  },
  'SOLUTIONS ENG': {
    targetRoles: ['BILLING OPS', 'ACCOUNT EXEC', 'INFRA LEAD', 'TEAM LEADER'],
    actionHint: 'pilot SSO & onboarding ready for executive sign-off',
  },
  'BILLING OPS': {
    targetRoles: ['ACCOUNT EXEC', 'SOLUTIONS ENG', 'TEAM LEADER'],
    actionHint: 'pilot invoices verified — ready for contract kickoff',
  },
  'ACCOUNT EXEC': {
    targetRoles: ['TEAM LEADER', 'SOLUTIONS ENG', 'BILLING OPS'],
    actionHint: 'enterprise sponsor sign-off confirmed for go-live',
  },
  'IOS ENG': {
    targetRoles: ['QA AUDITOR', 'ANDROID ENG', 'RELEASE MGR', 'TEAM LEADER'],
    actionHint: 'iOS build ready for QA parity check and store release',
  },
  'ANDROID ENG': {
    targetRoles: ['QA AUDITOR', 'IOS ENG', 'RELEASE MGR', 'TEAM LEADER'],
    actionHint: 'Android AAB ready for QA regression and Play Store rollout',
  },
  'RELEASE MGR': {
    targetRoles: ['TEAM LEADER', 'QA AUDITOR', 'IOS ENG', 'ANDROID ENG'],
    actionHint: 'store metadata & rollout approved — ready for launch',
  },
  'PRODUCT DESIGN': {
    targetRoles: ['FRONTEND ENG', 'QA AUDITOR', 'IOS ENG', 'TEAM LEADER'],
    actionHint: 'specs finalized and ready for implementation',
  },
};

/**
 * Determines which downstream teammates (by role dependency or task overlap)
 * should be nudged immediately when someone completes a task.
 * Optionally includes the active user (`currentUser`) so when a simulated teammate
 * completes upstream work, the user's chosen role receives a real handoff nudge!
 */
export function getDownstreamHandoffTargets(
  senderName: string,
  senderRole: string,
  completedTaskTitle: string,
  teammateManifests: DailyManifestRecord[],
  currentUser?: { name: string; role: string; tasks?: { title: string; completed?: boolean }[] }
): DownstreamNudge[] {
  const normalizedSender = senderName.trim().toLowerCase();
  const normalizedRole = senderRole.trim().toUpperCase();
  const rule = ROLE_DOWNSTREAM_MAP[normalizedRole];
  const nudges: DownstreamNudge[] = [];
  const seen = new Set<string>();

  // 1. Check if the active user's chosen role is a downstream recipient first!
  if (currentUser && currentUser.name.trim()) {
    const userKey = currentUser.name.trim().toLowerCase();
    const userRoleUpper = (currentUser.role || 'MEMBER').trim().toUpperCase();
    if (
      userKey !== normalizedSender &&
      userRoleUpper !== 'MEMBER' &&
      rule &&
      rule.targetRoles.some((r) => userRoleUpper.includes(r))
    ) {
      seen.add(userKey);
      nudges.push({
        recipientName: currentUser.name.trim(),
        recipientRole: userRoleUpper,
        reason: `${senderName} (${normalizedRole}) finished "${completedTaskTitle}" — ${rule.actionHint}.`,
      });
    }
  }

  for (const m of teammateManifests) {
    const key = m.member_name.trim().toLowerCase();
    if (!key || key === normalizedSender || key === 'you' || seen.has(key)) continue;
    const roleUpper = (m.member_role || 'MEMBER').trim().toUpperCase();

    if (rule && rule.targetRoles.some((r) => roleUpper.includes(r))) {
      seen.add(key);
      nudges.push({
        recipientName: m.member_name,
        recipientRole: roleUpper,
        reason: `${senderName} (${normalizedRole}) finished "${completedTaskTitle}" — ${rule.actionHint}.`,
      });
    }
  }

  // Also include any teammate with direct task overlap
  const overlaps = detectTaskOverlaps(
    [{ title: completedTaskTitle, completed: true }],
    teammateManifests,
    senderName
  );
  for (const o of overlaps) {
    const key = o.teammateName.trim().toLowerCase();
    if (key === normalizedSender || key === 'you' || seen.has(key)) continue;
    seen.add(key);
    nudges.push({
      recipientName: o.teammateName,
      recipientRole: o.teammateRole,
      reason: `${senderName} finished "${completedTaskTitle}" (related to your "${o.theirTask}") — ready for handoff.`,
    });
  }

  return nudges.slice(0, 4);
}
