import React from 'react';
import { openInJira } from '../forgeBridge.js';
import { CircleCheck, OctagonAlert, TriangleAlert, Ban, ExternalLink } from 'lucide-react';

const STYLE = {
  passed: { label: 'Passed', cls: 'bg-sage-bg text-sage-fg', Icon: CircleCheck },
  failed: { label: 'Blocked', cls: 'bg-coral-bg text-coral-fg', Icon: OctagonAlert },
  risk: { label: 'Bus-factor risk', cls: 'bg-amber-bg text-amber-fg', Icon: TriangleAlert },
  na: { label: 'Skipped', cls: 'bg-[#EFEDE8] text-mute', Icon: Ban },
};

function pickStyle(gate) {
  if (gate.status === 'na') return STYLE.na;
  if (gate.status === 'passed') return STYLE.passed;
  return gate.id === 'busFactor' ? STYLE.risk : STYLE.failed;
}

const openIssue = (key) => openInJira(`/browse/${key}`);

export default function GateCard({ gate, icon: Icon, title, question }) {
  const style = pickStyle(gate);
  const StatusIcon = style.Icon;
  const showRatio = gate.status !== 'na' && gate.total > 0;

  return (
    <section className="card flex flex-col gap-3 p-5" aria-label={title}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Icon size={18} aria-hidden="true" />
          {title}
        </div>
        <span className={`pill ${style.cls}`}>
          <StatusIcon size={13} aria-hidden="true" />
          {style.label}
        </span>
      </div>

      <div>
        {showRatio ? (
          <p className="text-4xl font-extrabold tabular-nums leading-none">
            {gate.passedCount}
            <span className="text-mute"> / {gate.total}</span>
          </p>
        ) : (
          <p className="text-4xl font-extrabold leading-none text-mute">n/a</p>
        )}
        <p className="mt-1 text-xs text-mute">{question}</p>
      </div>

      <p className="text-sm leading-snug text-ink">{gate.detail}</p>

      {gate.failingIssues && gate.failingIssues.length > 0 && gate.id !== 'specFreshness' && (
        <div className="flex flex-wrap gap-1.5">
          {gate.failingIssues.slice(0, 6).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => openIssue(key)}
              className="rounded-md border border-hairline bg-alabaster px-2 py-0.5 text-xs font-semibold tabular-nums text-ink hover:bg-[#f3f0ea]"
            >
              {key}
            </button>
          ))}
          {gate.failingIssues.length > 6 && <span className="text-xs text-mute">+{gate.failingIssues.length - 6} more</span>}
        </div>
      )}

      {gate.id === 'specFreshness' && gate.stalePages && gate.stalePages.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {gate.stalePages.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => p.url && openInJira(p.url)}
                className="inline-flex items-center gap-1.5 text-left text-sm font-semibold text-sky-fg underline-offset-2 hover:underline"
              >
                {p.title}
                <ExternalLink size={13} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
