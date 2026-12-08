import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NORTH_STAR,
  INITIAL_MORNING_TASKS,
  MESSY_MORNING_BATCH,
  MESSY_MORNING_SCENARIOS,
  evaluateTaskAgainstNorthStar,
  getScenarioTeamManifests,
} from '../src/shared/simulator-engine.ts';

describe('simulator-engine', () => {
  it('audits MESSY_MORNING_BATCH against DEFAULT_NORTH_STAR into all 3 categories', () => {
    const results = MESSY_MORNING_BATCH.map((task) => ({
      title: task.title,
      ...evaluateTaskAgainstNorthStar(task.title, DEFAULT_NORTH_STAR),
    }));

    const categories = new Set(results.map((r) => r.category));
    expect(categories.has('ALIGNED')).toBe(true);
    expect(categories.has('SCOPE_CREEP')).toBe(true);
    expect(categories.has('BUSYWORK')).toBe(true);

    for (const r of results) {
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      expect(Number.isInteger(r.score)).toBe(true);
      expect(r.diagnosis.trim().length).toBeGreaterThan(0);
    }
  });

  it('classifies "Compare 5 headless CMS options for future changelog blog" as SCOPE_CREEP (precedence over busywork "compare")', () => {
    const target = MESSY_MORNING_BATCH.find((t) =>
      t.title.includes('Compare 5 headless CMS options for future changelog blog')
    );
    expect(target).toBeDefined();

    const result = evaluateTaskAgainstNorthStar(
      'Compare 5 headless CMS options for future changelog blog',
      DEFAULT_NORTH_STAR
    );

    expect(result.category).toBe('SCOPE_CREEP');
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.diagnosis.trim().length).toBeGreaterThan(0);
  });

  it('validates INITIAL_MORNING_TASKS scores, categories, and diagnoses', () => {
    expect(INITIAL_MORNING_TASKS.length).toBeGreaterThanOrEqual(5);

    const categories = new Set(INITIAL_MORNING_TASKS.map((t) => t.category));
    expect(categories.has('ALIGNED')).toBe(true);
    expect(categories.has('SCOPE_CREEP')).toBe(true);
    expect(categories.has('BUSYWORK')).toBe(true);

    for (const task of INITIAL_MORNING_TASKS) {
      expect(task.audited).toBe(true);
      expect(task.score).not.toBeNull();
      expect(task.score!).toBeGreaterThanOrEqual(0);
      expect(task.score!).toBeLessThanOrEqual(100);
      expect(task.diagnosis.trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps scores in 0..100 and produces non-empty diagnoses for arbitrary tasks', () => {
    const customNorthStar = 'Launch GraphQL billing API before Thursday';
    const samples = [
      'Write GraphQL billing resolver unit tests',
      'Build AI-powered analytics dashboard with QR export',
      'Polish button font color and icon spacing',
      'Schedule team offsite catering',
    ];

    for (const title of samples) {
      const res = evaluateTaskAgainstNorthStar(title, customNorthStar);
      expect(res.score).toBeGreaterThanOrEqual(0);
      expect(res.score).toBeLessThanOrEqual(100);
      expect(['ALIGNED', 'SCOPE_CREEP', 'BUSYWORK']).toContain(res.category);
      expect(res.diagnosis.trim().length).toBeGreaterThan(0);
    }
  });

  it('ensures all 5 MESSY_MORNING_SCENARIOS have 14 interconnected tasks (incl. Team Leader tasks), 5 roles, and exclude chosen role from simulated teammates', () => {
    expect(MESSY_MORNING_SCENARIOS.length).toBe(5);

    for (const scenario of MESSY_MORNING_SCENARIOS) {
      expect(scenario.tasks.length).toBe(14);
      expect(scenario.roles.length).toBe(5);
      expect(scenario.roles.some((r) => r.role === 'TEAM LEADER')).toBe(true);

      const evaluated = scenario.tasks.map((task) => ({
        title: task.title,
        ...evaluateTaskAgainstNorthStar(task.title, scenario.weeklyObjective),
      }));

      const aligned = evaluated.filter((r) => r.category === 'ALIGNED');
      const drift = evaluated.filter(
        (r) => r.category === 'SCOPE_CREEP' || r.category === 'BUSYWORK'
      );

      expect(aligned.length).toBe(10);
      expect(drift.length).toBe(4);

      for (const item of aligned) {
        expect(item.score).toBeGreaterThanOrEqual(85);
      }

      // Choosing any role leaves the other 4 roles as simulated teammates
      for (const roleOption of scenario.roles) {
        const simulated = getScenarioTeamManifests(scenario.id, roleOption.role);
        expect(simulated.length).toBe(4);
        expect(
          simulated.every(
            (m) => m.member_role.toUpperCase() !== roleOption.role.toUpperCase()
          )
        ).toBe(true);
      }
    }
  });
});
