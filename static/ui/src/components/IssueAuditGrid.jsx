import React from 'react';
import { openInJira } from '../forgeBridge.js';
import { CircleCheck, FlaskConical, Link2, Users } from 'lucide-react';

const initials = (name) =>
  String(name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

const STATUS_CLS = {
  done: 'bg-sage-bg text-sage-fg',
  indeterminate: 'bg-sky-bg text-sky-fg',
  new: 'bg-[#EFEDE8] text-mute',
};

function Avatars({ people }) {
  return (
    <span className="inline-flex -space-x-1.5" aria-hidden="true">
      {people.slice(0, 3).map((p) => (
        <span
          key={p.accountId}
          title={p.displayName}
          className="flex h-5 w-5 items-center justify-center rounded-full border border-white bg-[#E9E4DA] text-[9px] font-bold text-ink"
        >
          {initials(p.displayName)}
        </span>
      ))}
    </span>
  );
}

function TestBadge({ tests }) {
  if (!tests.required) return <span className="pill bg-[#EFEDE8] text-mute">No test needed</span>;
  const done = tests.evidence.filter((e) => e.statusCategory === 'done');
  if (done.length > 0) {
    return (
      <span className="pill bg-sage-bg text-sage-fg">
        <FlaskConical size={12} aria-hidden="true" />
        Verified by {done[0].key}
      </span>
    );
  }
  if (tests.evidence.length > 0) {
    return (
      <span className="pill bg-amber-bg text-amber-fg">
        <FlaskConical size={12} aria-hidden="true" />
        {tests.evidence[0].key} still open
      </span>
    );
  }
  return (
    <span className="pill bg-coral-bg text-coral-fg">
      <FlaskConical size={12} aria-hidden="true" />
      No test
    </span>
  );
}

function IssueCard({ issue }) {
  const solo = issue.contributors.length < 2;
  return (
    <article className="card mb-4 break-inside-avoid p-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => openInJira(`/browse/${issue.key}`)}
          className="text-sm font-bold tabular-nums text-sky-fg underline-offset-2 hover:underline"
        >
          {issue.key}
        </button>
        <span className={`pill ${STATUS_CLS[issue.statusCategory] || STATUS_CLS.new}`}>{issue.status}</span>
      </div>

      <h3 className="mt-2 text-base font-bold leading-snug">{issue.summary}</h3>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className={`pill ${solo ? 'bg-amber-bg text-amber-fg' : 'bg-[#EFEDE8] text-ink'}`}>
          <Users size={12} aria-hidden="true" />
          <Avatars people={issue.contributors} />
          {issue.contributors.length} {issue.contributors.length === 1 ? 'person' : 'people'}
        </span>
        <TestBadge tests={issue.tests} />
        {issue.blockers.map((b) => (
          <span key={b.key} className="pill bg-coral-bg text-coral-fg" title={b.summary}>
            <Link2 size={12} aria-hidden="true" />
            Blocked by {b.key}
          </span>
        ))}
      </div>

      {issue.passesAll ? (
        <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-sage-fg">
          <CircleCheck size={15} aria-hidden="true" />
          Ready: every gate passes for this issue.
        </p>
      ) : (
        <div className="mt-3 rounded-xl bg-alabaster p-3">
          <p className="text-xs font-semibold text-mute">To fix</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-sm leading-snug">
            {issue.fixes.map((f) => (
              <li key={`${f.code}-${f.text}`}>{f.text}</li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export default function IssueAuditGrid({ issues }) {
  if (!issues || issues.length === 0) {
    return (
      <div className="card p-8 text-center">
        <h3 className="text-lg font-bold">This release has no issues yet</h3>
        <p className="mt-1 text-sm text-mute">Add issues to the release in Jira, or seed the demo release to see ShipGate at work.</p>
      </div>
    );
  }
  const sorted = [...issues].sort((a, b) => Number(a.passesAll) - Number(b.passesAll) || a.key.localeCompare(b.key, undefined, { numeric: true }));
  return (
    <div className="columns-1 gap-4 md:columns-2 xl:columns-3">
      {sorted.map((issue) => (
        <IssueCard key={issue.key} issue={issue} />
      ))}
    </div>
  );
}
