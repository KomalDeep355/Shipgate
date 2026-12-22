import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invokeBridge, isForge } from './forgeBridge.js';
import { FileText, FlaskConical, LoaderCircle, OctagonAlert, RefreshCw, ShieldCheck, Sparkles, Users, Zap } from 'lucide-react';
import GateCard from './components/GateCard.jsx';
import IssueAuditGrid from './components/IssueAuditGrid.jsx';
import RovoPromptBanner from './components/RovoPromptBanner.jsx';

const MOCK_STATE = {
  seeded: false,
  fixed: false,
};

function buildMockAudit(fixed) {
  const owner = { accountId: 'mock-owner', displayName: 'Komaldeep' };
  const reviewer = { accountId: 'mock-reviewer', displayName: 'Riya Singh' };
  const evidenceFor = (key) => [{ key: `${key}-VERIFY`, summary: `Verify: ${key}`, statusCategory: 'done', source: 'subtask' }];
  const failingTestIssues = fixed ? [] : ['SG-2', 'SG-3', 'SG-4'];
  const stalePages = fixed ? [] : [{ id: 'mock-spec', title: 'v2.4 Release Scope', url: '#', lastModified: null }];
  const blockerIssues = fixed ? [] : ['SG-3'];
  const ownerIssues = fixed ? [] : ['SG-4'];
  const issues = [
    {
      key: 'SG-1', summary: 'Deterministic 4-gate release evaluator', status: 'Done', statusCategory: 'done',
      contributors: [owner, reviewer], tests: { required: true, satisfied: true, evidence: evidenceFor('SG-1') },
      blockers: [], passesAll: true, fixes: [],
    },
    {
      key: 'SG-2', summary: 'Confluence spec freshness timestamp audit', status: 'Done', statusCategory: 'done',
      contributors: [owner, reviewer], tests: { required: true, satisfied: fixed, evidence: fixed ? evidenceFor('SG-2') : [] },
      blockers: [], passesAll: fixed,
      fixes: fixed ? [] : [
        { code: 'CREATE_TEST', text: 'Create a "Verify:" subtask for this issue, then complete it.' },
        { code: 'UPDATE_SPEC', text: 'Update the v2.4 Release Scope page after the last Jira scope change.' },
      ],
    },
    {
      key: 'SG-3', summary: 'Rovo read-only Release Guardian action', status: fixed ? 'Done' : 'In Progress',
      statusCategory: fixed ? 'done' : 'indeterminate', contributors: [owner, reviewer],
      tests: { required: true, satisfied: fixed, evidence: fixed ? evidenceFor('SG-3') : [] },
      blockers: fixed ? [] : [{ key: 'SG-5', summary: 'API dependency' }], passesAll: fixed,
      fixes: fixed ? [] : [
        { code: 'CREATE_TEST', text: 'Create a "Verify:" subtask for this issue, then complete it.' },
        { code: 'RESOLVE_BLOCKER', text: 'Resolve SG-5 or remove the blocking link.' },
      ],
    },
    {
      key: 'SG-4', summary: 'Idempotent test subtask generator', status: 'Done', statusCategory: 'done',
      contributors: fixed ? [owner, reviewer] : [owner],
      tests: { required: true, satisfied: fixed, evidence: fixed ? evidenceFor('SG-4') : [] },
      blockers: [], passesAll: fixed,
      fixes: fixed ? [] : [
        { code: 'CREATE_TEST', text: 'Create a "Verify:" subtask for this issue, then complete it.' },
        { code: 'ADD_SECOND_PERSON', text: 'Ask Riya Singh to review this issue and leave a comment.' },
      ],
    },
  ];
  return {
    version: { id: '10001', name: 'v2.4', released: false },
    verdict: fixed ? 'READY_TO_SHIP' : 'BLOCKED',
    scopeSource: 'changelog',
    counts: { issues: 4, passing: fixed ? 4 : 1, failing: fixed ? 0 : 3, autoFixable: fixed ? 0 : 3 },
    gates: {
      testCoverage: {
        id: 'testCoverage', name: 'Test coverage', status: fixed ? 'passed' : 'failed', passed: fixed,
        passedCount: fixed ? 4 : 1, total: 4, failingIssues: failingTestIssues, missingIssues: failingTestIssues,
        detail: fixed ? 'All release issues have completed verification subtasks.' : '1 of 4 issues have a completed verification item.',
      },
      specFreshness: {
        id: 'specFreshness', name: 'Spec freshness', status: fixed ? 'passed' : 'failed', passed: fixed,
        passedCount: fixed ? 1 : 0, total: 1, failingIssues: fixed ? [] : ['SG-2'], stalePages,
        detail: fixed ? '1 of 1 linked spec pages were edited after the last scope change.' : '1 spec page older than the last change to SG-2.',
      },
      openBlockers: {
        id: 'openBlockers', name: 'Open blockers', status: fixed ? 'passed' : 'failed', passed: fixed,
        passedCount: fixed ? 4 : 3, total: 4, failingIssues: blockerIssues,
        blockersByIssue: fixed ? {} : { 'SG-3': [{ key: 'SG-5', summary: 'API dependency' }] },
        detail: fixed ? 'No issue in this release is waiting on an unresolved blocker.' : '1 unresolved blocker across 1 issue.',
      },
      busFactor: {
        id: 'busFactor', name: 'Bus-factor risk', status: fixed ? 'passed' : 'failed', passed: fixed,
        passedCount: fixed ? 4 : 3, total: 4, failingIssues: ownerIssues,
        soleOwners: fixed ? {} : { 'SG-4': owner },
        detail: fixed ? 'Every issue has at least two people who have worked on it.' : '1 issue depends on a single person.',
      },
    },
    issues,
  };
}

async function call(name, payload) {
  if (!isForge) {
    await new Promise((r) => setTimeout(r, 350));
    if (name === 'getReleases') {
      return {
        project: { key: 'SG', name: 'ShipGate Demo' },
        defaultVersionId: MOCK_STATE.seeded ? '10001' : '',
        versions: MOCK_STATE.seeded ? [{ id: '10001', name: 'v2.4', released: false }] : [],
      };
    }
    if (name === 'runAudit') return buildMockAudit(MOCK_STATE.fixed);
    if (name === 'seedDemoRelease') {
      MOCK_STATE.seeded = true;
      MOCK_STATE.fixed = false;
      return {
        seeded: { version: { id: '10001', name: 'v2.4' }, issues: [1, 2, 3, 4], blockerKey: 'SG-5', specPage: { title: 'v2.4 Release Scope', url: '#' }, warnings: [] },
        audit: buildMockAudit(false),
      };
    }
    if (name === 'createMissingTestSubtasks') {
      MOCK_STATE.fixed = true;
      return {
        results: { created: [{ key: 'SG-6' }, { key: 'SG-7' }, { key: 'SG-8' }], failed: [] },
        audit: buildMockAudit(true),
      };
    }
  }
  const res = await invokeBridge(name, payload || {});
  if (!res || res.ok === false) {
    const err = new Error((res && res.error && res.error.message) || 'Something went wrong.');
    err.hint = res && res.error && res.error.hint;
    throw err;
  }
  return res.data;
}

function Banner({ tone, children }) {
  const cls = {
    error: 'border-coral-fg/30 bg-coral-bg text-coral-fg',
    warn: 'border-amber-fg/30 bg-amber-bg text-amber-fg',
    ok: 'border-sage-fg/30 bg-sage-bg text-sage-fg',
    info: 'border-hairline bg-white text-ink',
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm leading-snug ${cls}`}>
      {children}
    </div>
  );
}

function VerdictStamp({ verdict }) {
  const ready = verdict === 'READY_TO_SHIP';
  return (
    <div
      className={`-rotate-2 rounded-lg border-[3px] px-5 py-2 text-xl font-extrabold tracking-tight ${
        ready ? 'border-sage-fg text-sage-fg bg-sage-bg' : 'border-coral-fg text-coral-fg bg-coral-bg'
      }`}
      aria-label={ready ? 'Verdict: ready to ship' : 'Verdict: ship blocked'}
    >
      {ready ? 'Ready to ship' : 'Ship blocked'}
    </div>
  );
}

export default function App() {
  const [releases, setReleases] = useState(null);
  const [versionId, setVersionId] = useState('');
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [notices, setNotices] = useState([]);

  const fail = (e) => setError({ message: e.message, hint: e.hint });

  const loadAudit = useCallback(async (id) => {
    if (!id) {
      setAudit(null);
      return;
    }
    setAudit(await call('runAudit', { versionId: id }));
  }, []);

  const init = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await call('getReleases');
      setReleases(data);
      setVersionId(data.defaultVersionId || '');
      await loadAudit(data.defaultVersionId);
    } catch (e) {
      fail(e);
    } finally {
      setLoading(false);
    }
  }, [loadAudit]);

  useEffect(() => {
    init();
  }, [init]);

  const onSelect = async (id) => {
    setVersionId(id);
    setNotices([]);
    setError(null);
    setBusy('refresh');
    try {
      await loadAudit(id);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    setBusy('refresh');
    setError(null);
    try {
      await loadAudit(versionId);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const seed = async () => {
    setBusy('seed');
    setError(null);
    setNotices([]);
    try {
      const { seeded, audit: fresh } = await call('seedDemoRelease');
      const data = await call('getReleases');
      setReleases(data);
      setVersionId(seeded.version.id);
      setAudit(fresh);
      const next = [{ tone: 'ok', text: `Created release ${seeded.version.name} with ${seeded.issues.length} issues and a blocker (${seeded.blockerKey}).` }];
      if (seeded.specPage && seeded.specPage.url) {
        next.push({ tone: 'info', text: `The spec page "${seeded.specPage.title}" is older than the issues on purpose. Edit it in Confluence, then refresh, to turn the spec gate green.` });
      }
      seeded.warnings.forEach((w) => next.push({ tone: 'warn', text: w }));
      setNotices(next);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const fixTests = async () => {
    setBusy('fix');
    setError(null);
    setNotices([]);
    try {
      const { results, audit: fresh } = await call('createMissingTestSubtasks', {
        versionId,
        issueKeys: audit.gates.testCoverage.missingIssues,
      });
      setAudit(fresh);
      const next = [];
      if (results.created.length > 0) {
        next.push({ tone: 'ok', text: `Created ${results.created.length} verification subtask${results.created.length === 1 ? '' : 's'}: ${results.created.map((c) => c.key).join(', ')}. Complete them in Jira to pass the test gate.` });
      }
      results.failed.forEach((f) => next.push({ tone: 'warn', text: `Could not create a subtask for ${f.parent}: ${f.error}` }));
      if (next.length === 0) next.push({ tone: 'info', text: 'Every issue already has a verification subtask.' });
      setNotices(next);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const selected = useMemo(() => (releases ? releases.versions.find((v) => v.id === versionId) : null), [releases, versionId]);
  const autoFixCount = audit ? audit.gates.testCoverage.missingIssues.length : 0;
  const hasReleases = releases && releases.versions.length > 0;

  return (
    <main className="mx-auto max-w-[1240px] px-5 py-8 md:px-8">
      <header className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck size={28} aria-hidden="true" />
            <h1 className="text-3xl font-extrabold md:text-4xl">ShipGate</h1>
          </div>
          <p className="mt-2 max-w-xl text-base text-mute">
            Four checks that decide whether a release is safe to ship, using only the evidence already in Jira and Confluence.
            {releases && <span className="text-ink"> Project: {releases.project.name}.</span>}
          </p>
        </div>
        {audit && <VerdictStamp verdict={audit.verdict} />}
      </header>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {hasReleases && (
          <label className="flex items-center gap-2 text-sm font-semibold">
            Release
            <select
              value={versionId}
              onChange={(e) => onSelect(e.target.value)}
              disabled={!!busy}
              className="rounded-xl border border-hairline bg-white px-3 py-2 text-sm font-semibold shadow-soft"
            >
              {releases.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.released ? ' (released)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="btn" onClick={seed} disabled={!!busy || loading}>
          {busy === 'seed' ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" /> : <Sparkles size={16} aria-hidden="true" />}
          Seed demo release (v2.4)
        </button>
        <button type="button" className="btn btn-primary" onClick={fixTests} disabled={!!busy || loading || autoFixCount === 0}>
          {busy === 'fix' ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" /> : <Zap size={16} aria-hidden="true" />}
          Create missing test subtasks{autoFixCount > 0 ? ` (${autoFixCount})` : ''}
        </button>
        {hasReleases && (
          <button type="button" className="btn" onClick={refresh} disabled={!!busy || loading} aria-label="Re-run the audit">
            <RefreshCw size={16} className={busy === 'refresh' ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
            Re-run audit
          </button>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2">
        {error && (
          <Banner tone="error">
            <strong>{error.message}</strong>
            {error.hint && <span> {error.hint}</span>}
          </Banner>
        )}
        {notices.map((n, i) => (
          <Banner key={i} tone={n.tone}>
            {n.text}
          </Banner>
        ))}
        {audit && audit.scopeSource === 'updated' && (
          <Banner tone="info">
            Jira did not return change history, so spec freshness compares against each issue's last update. Adding subtasks may make the spec look older than it is.
          </Banner>
        )}
        {audit && audit.gates.specFreshness.status === 'na' && (
          <Banner tone="info">Spec freshness skipped: {audit.gates.specFreshness.detail}</Banner>
        )}
      </div>

      {loading && (
        <p className="mt-10 flex items-center gap-2 text-mute">
          <LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          Reading your releases
        </p>
      )}

      {!loading && releases && !hasReleases && (
        <div className="card mt-8 p-8">
          <h2 className="text-xl font-bold">This project has no releases yet</h2>
          <p className="mt-1 max-w-prose text-mute">
            ShipGate audits a Jira release (Fix Version). Create one and add issues to it, or press &ldquo;Seed demo release&rdquo; to generate a sample release that shows every gate state in seconds.
          </p>
        </div>
      )}

      {audit && (
        <>
          <section className="mt-8" aria-label="Gates">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <GateCard gate={audit.gates.testCoverage} icon={FlaskConical} title="Test coverage" question="Issues with a completed verification" />
              <GateCard gate={audit.gates.specFreshness} icon={FileText} title="Spec freshness" question="Spec pages newer than the last scope change" />
              <GateCard gate={audit.gates.openBlockers} icon={OctagonAlert} title="Open blockers" question="Issues free of unresolved blockers" />
              <GateCard gate={audit.gates.busFactor} icon={Users} title="Bus-factor risk" question="Issues touched by two or more people" />
            </div>
          </section>

          <section className="mt-10" aria-label="Issues in this release">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold">
                {selected ? selected.name : 'Release'} issues
              </h2>
              <p className="text-sm tabular-nums text-mute">
                {audit.counts.passing} of {audit.counts.issues} ready
              </p>
            </div>
            <IssueAuditGrid issues={audit.issues} />
          </section>

          <div className="mt-8">
            <RovoPromptBanner versionName={selected ? selected.name : ''} />
          </div>
        </>
      )}
    </main>
  );
}
