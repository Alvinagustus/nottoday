import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Sparkles, Users, X } from 'lucide-react';
import {
  MESSY_MORNING_SCENARIOS,
  type MessyMorningScenario,
} from '../shared/simulator-engine';

interface ScenarioRoleModalProps {
  isOpen: boolean;
  initialScenarioId?: string | null;
  initialRole?: string | null;
  onClose: () => void;
  onConfirm: (scenarioId: string, chosenRole: string) => void;
  mode?: 'demo' | 'live';
}

export function ScenarioRoleModal({
  isOpen,
  initialScenarioId,
  initialRole,
  onClose,
  onConfirm,
  mode = 'demo',
}: ScenarioRoleModalProps) {
  const isLive = mode === 'live';
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    initialScenarioId || MESSY_MORNING_SCENARIOS[0].id
  );
  const [selectedRole, setSelectedRole] = useState<string>(
    initialRole || MESSY_MORNING_SCENARIOS[0].roles[0].role
  );

  useEffect(() => {
    if (!isOpen) return;
    const scenario =
      MESSY_MORNING_SCENARIOS.find((s) => s.id === initialScenarioId) ??
      MESSY_MORNING_SCENARIOS[0];
    setSelectedScenarioId(scenario.id);
    const matchingRole = scenario.roles.find(
      (r) => r.role.toUpperCase() === (initialRole || '').trim().toUpperCase()
    );
    setSelectedRole(matchingRole?.role ?? scenario.roles[0].role);
  }, [isOpen, initialScenarioId, initialRole]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const activeScenario: MessyMorningScenario = useMemo(
    () =>
      MESSY_MORNING_SCENARIOS.find((s) => s.id === selectedScenarioId) ??
      MESSY_MORNING_SCENARIOS[0],
    [selectedScenarioId]
  );

  const simulatedTeammates = useMemo(
    () =>
      activeScenario.roles.filter(
        (r) => r.role.toUpperCase() !== selectedRole.toUpperCase()
      ),
    [activeScenario, selectedRole]
  );

  if (!isOpen) return null;

  const handleSelectScenario = (scenario: MessyMorningScenario) => {
    setSelectedScenarioId(scenario.id);
    const sameRole = scenario.roles.find(
      (r) => r.role.toUpperCase() === selectedRole.toUpperCase()
    );
    setSelectedRole(sameRole?.role ?? scenario.roles[0].role);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#1A1917]/35 backdrop-blur-[3px] p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scenario-role-modal-title"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-[24px] bg-[#FAF8F4] border border-[#E5DFD3] shadow-[0_24px_60px_rgba(26,25,23,0.18)] overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E5DFD3] bg-white/80 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-[0.12em] text-[#D9481E] mb-1">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isLive ? 'Live AI Workspace' : 'Interactive Roleplay Demo'}</span>
            </div>
            <h2
              id="scenario-role-modal-title"
              className="text-[19px] font-semibold tracking-[-0.02em] text-[#1A1917]"
            >
              {isLive ? 'Load Sample Scenario into Live AI' : 'Choose a scenario & role to try'}
            </h2>
            <p className="text-[13px] text-[#5C5851] mt-1">
              {isLive
                ? 'Prefills a realistic Weekly Goal and tasks so you can test real Netlify AI Gateway right away. Zero simulated teammates — create or join a Team Room for real multi-user sync.'
                : 'You play your chosen role. The other 4 roles become your live simulated teammates with interconnected tasks and handoffs.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scenario picker"
            className="w-10 h-10 rounded-full border border-[#E5DFD3] bg-white hover:bg-[#F3EFE6] text-[#5C5851] hover:text-[#1A1917] inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Step 1: Scenario Picker */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.12em] text-[#5C5851]">
                1. Pick a Team Scenario
              </span>
              <span className="text-[11px] font-mono text-[#0F766E]">
                {activeScenario.tasks.length} interconnected tasks
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {MESSY_MORNING_SCENARIOS.map((scenario) => {
                const isSelected = scenario.id === activeScenario.id;
                return (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => handleSelectScenario(scenario)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-[12.5px] font-medium border transition-all ${
                      isSelected
                        ? 'bg-[#1A1917] text-white border-[#1A1917] shadow-[0_4px_12px_rgba(26,25,23,0.14)]'
                        : 'bg-white text-[#3A3732] border-[#E5DFD3] hover:border-[#CFC7B7] hover:bg-[#F7F4ED]'
                    }`}
                  >
                    {scenario.label}
                  </button>
                );
              })}
            </div>

            {/* Weekly Goal preview */}
            <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-default)] px-4 py-3">
              <div className="text-[10.5px] font-mono font-semibold uppercase tracking-[0.12em] text-[#D9481E]">
                Weekly Goal
              </div>
              <p className="text-[13.5px] font-medium text-[#1A1917] mt-0.5 leading-snug">
                {activeScenario.weeklyObjective}
              </p>
              <p className="text-[12px] text-[#5C5851] mt-1">
                {activeScenario.tagline} · 10 goal-aligned tasks (incl. Team Leader) + 4 distractions
              </p>
            </div>
          </div>

          {/* Step 2: Role Picker */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.12em] text-[#5C5851]">
                2. Which role do you want to play?
              </span>
              <span className="text-[11px] font-mono text-[#5C5851]">
                {isLive ? 'Tailors your task list' : 'Other 4 roles auto-simulated'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activeScenario.roles.map((option) => {
                const isPicked =
                  option.role.toUpperCase() === selectedRole.toUpperCase();
                const isLeader = option.role.toUpperCase() === 'TEAM LEADER';
                return (
                  <button
                    key={option.role}
                    type="button"
                    onClick={() => setSelectedRole(option.role)}
                    className={`text-left rounded-2xl p-3.5 border transition-all flex flex-col gap-1.5 ${
                      isPicked
                        ? 'bg-white border-[#D9481E] ring-2 ring-[#D9481E]/15 shadow-[0_6px_18px_rgba(217,72,30,0.08)]'
                        : 'bg-white/75 border-[#E5DFD3] hover:border-[#CFC7B7] hover:bg-white'
                    } ${isLeader ? 'sm:col-span-2' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10.5px] font-mono font-semibold uppercase tracking-[0.1em] px-2.5 py-0.5 rounded-full ${
                            isPicked
                              ? 'bg-[#D9481E] text-white'
                              : isLeader
                              ? 'bg-[#1A1917] text-white'
                              : 'bg-[#F3EFE6] text-[#3A3732]'
                          }`}
                        >
                          {option.role}
                        </span>
                        {isLeader && (
                          <span className="text-[10.5px] font-mono text-[#0F766E]">
                            Full team visibility + Leader Nudges
                          </span>
                        )}
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full inline-flex items-center justify-center border shrink-0 ${
                          isPicked
                            ? 'bg-[#D9481E] border-[#D9481E] text-white'
                            : 'border-[#CFC7B7] bg-white'
                        }`}
                      >
                        {isPicked && <Check className="w-3 h-3" />}
                      </span>
                    </div>

                    <p className="text-[12.5px] text-[var(--ink-body)] leading-snug">
                      {option.summary}
                    </p>
                    <p className="text-[11px] font-mono text-[#5C5851]">
                      ↳ {option.handoffChain}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Simulated Teammates Preview */}
          {isLive ? (
            <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] px-4 py-3 flex items-start gap-3">
              <Users className="w-4 h-4 text-[#065F46] shrink-0 mt-0.5" />
              <p className="text-[12.5px] text-[#065F46] font-medium leading-relaxed">
                Real Live AI Workspace · Open 2 tabs with the same Room Code to test live multi-user sync.
              </p>
            </div>
          ) : (
          <div className="rounded-2xl bg-white/80 border border-[#E5DFD3] px-4 py-3 flex items-start gap-3">
            <Users className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.1em] text-[#0F766E]">
                Simulated Teammates in Demo Room ({simulatedTeammates.length})
              </div>
              <p className="text-[12.5px] text-[#3A3732] mt-1 leading-relaxed">
                {simulatedTeammates
                  .map((t) => `${t.memberName} (${t.role})`)
                  .join(' · ')}
              </p>
            </div>
          </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#E5DFD3] bg-white/90 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 py-2 rounded-full border border-[#E5DFD3] bg-white hover:bg-[#F3EFE6] text-[13px] font-medium text-[#3A3732] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(activeScenario.id, selectedRole)}
            className="paper-btn-primary min-h-[42px] px-5 py-2 rounded-full text-[13px] font-semibold inline-flex items-center gap-2"
          >
            <span>{isLive ? 'Load Sample Tasks' : `Start Demo as ${selectedRole}`}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
