import Resolver from '@forge/resolver';
import { evaluateRelease } from './gateEngine.js';
import {
  ShipGateError,
  createVerifySubtask,
  getProject,
  listAccessibleProjectKeys,
  listVersions,
  loadRelease,
  pickLatestUnreleased,
  sortVersions,
} from './jiraService.js';
import { seedDemoRelease } from './demoSeeder.js';

/* ------------------------------ helpers ------------------------------ */

const errorPayload = (e) => ({
  ok: false,
  error: {
    message: e instanceof ShipGateError ? e.message : `Unexpected error: ${e && e.message ? e.message : String(e)}`,
    code: e && e.code ? e.code : 'ERROR',
    status: e && e.status ? e.status : 0,
    detail: e && e.detail ? e.detail : '',
    hint: hintFor(e),
  },
});

function hintFor(e) {
  const status = e && e.status;
  if (status === 401 || status === 403) return 'You may lack permission for this project, or the app needs to be reinstalled after a scope change (forge install --upgrade).';
  if (status === 400 && e.detail && /fixVersions/i.test(e.detail)) return 'This project does not allow setting a fix version. Use a company-managed Jira Software project.';
  return '';
}

async function safe(fn) {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    console.error('ShipGate error', e && e.message, e && e.detail);
    return errorPayload(e);
  }
}

const projectKeyFrom = (req) => req.context && req.context.extension && req.context.extension.project && req.context.extension.project.key;

function requireProjectKey(req) {
  const key = projectKeyFrom(req);
  if (!key) throw new ShipGateError('ShipGate must be opened from a Jira project page.', 'NO_PROJECT');
  return key;
}

async function auditVersion(projectKey, versionId) {
  const versions = await listVersions(projectKey);
  const version = versions.find((v) => v.id === String(versionId));
  if (!version) throw new ShipGateError('That release no longer exists in this project.', 'NO_VERSION');
  const release = await loadRelease(version);
  return evaluateRelease(release);
}

/* ------------------------------ resolvers ------------------------------ */

const resolver = new Resolver();

resolver.define('getReleases', (req) =>
  safe(async () => {
    const projectKey = requireProjectKey(req);
    const [project, versions] = await Promise.all([getProject(projectKey), listVersions(projectKey)]);
    const sorted = sortVersions(versions);
    const latest = pickLatestUnreleased(versions);
    return {
      project: { key: project.key, name: project.name },
      versions: sorted,
      defaultVersionId: latest ? latest.id : sorted[0] ? sorted[0].id : null,
    };
  })
);

resolver.define('runAudit', (req) =>
  safe(async () => {
    const projectKey = requireProjectKey(req);
    return auditVersion(projectKey, req.payload && req.payload.versionId);
  })
);

resolver.define('seedDemoRelease', (req) =>
  safe(async () => {
    const projectKey = requireProjectKey(req);
    const seeded = await seedDemoRelease({ projectKey });
    const audit = await auditVersion(projectKey, seeded.version.id);
    return { seeded, audit };
  })
);

resolver.define('createMissingTestSubtasks', (req) =>
  safe(async () => {
    const projectKey = requireProjectKey(req);
    const { versionId, issueKeys } = req.payload || {};
    const before = await auditVersion(projectKey, versionId);

    // Only act on issues that currently have no verification item at all. This keeps
    // the button idempotent: pressing it twice never creates duplicates.
    const missing = new Set(before.gates.testCoverage.missingIssues);
    const requested = Array.isArray(issueKeys) && issueKeys.length > 0 ? new Set(issueKeys) : null;
    const targets = before.issues.filter((i) => missing.has(i.key) && (!requested || requested.has(i.key)));

    const project = await getProject(projectKey);
    const subtaskType = project.issueTypes.find((t) => t.subtask);
    if (!subtaskType) throw new ShipGateError('This project has no subtask issue type.', 'NO_SUBTASK_TYPE');

    const results = { created: [], failed: [] };
    for (const issue of targets) {
      try {
        const sub = await createVerifySubtask({
          projectKey,
          parentKey: issue.key,
          subtaskTypeId: subtaskType.id,
          parentSummary: issue.summary,
        });
        results.created.push({ parent: issue.key, key: sub.key });
      } catch (e) {
        results.failed.push({ parent: issue.key, error: e.message });
      }
    }

    const audit = await auditVersion(projectKey, versionId);
    return { results, audit };
  })
);

export const handler = resolver.getDefinitions();

/* ------------------------- read-only Rovo action ------------------------- */

const norm = (s) => String(s || '').trim().toLowerCase();

async function resolveVersion(projectKey, requestedName) {
  const keys = projectKey ? [projectKey] : await listAccessibleProjectKeys(15);
  const candidates = [];
  for (const key of keys) {
    const versions = await listVersions(key);
    versions.forEach((v) => candidates.push({ ...v, projectKey: key }));
  }

  if (requestedName) {
    const wanted = norm(requestedName);
    const exact = candidates.filter((v) => norm(v.name) === wanted);
    const pool = exact.length > 0 ? exact : candidates.filter((v) => norm(v.name).includes(wanted));
    if (pool.length === 0) return { version: null, candidates };
    return { version: pool.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a)), candidates };
  }

  const open = candidates.filter((v) => !v.released && !v.archived);
  if (open.length === 0) return { version: null, candidates };
  return { version: open.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a)), candidates };
}

const FIX_ORDER = ['RESOLVE_BLOCKER', 'CREATE_TEST', 'COMPLETE_TEST', 'ADD_SECOND_PERSON'];

/** Compact, citation-friendly view of an audit for the agent (stays far below Rovo's size limits). */
export function agentView(audit) {
  const g = audit.gates;
  const attention = audit.issues.filter((i) => !i.passesAll).slice(0, 25);
  const steps = [];
  for (const code of FIX_ORDER) {
    const keys = audit.issues.filter((i) => i.fixes.some((f) => f.code === code)).map((i) => i.key);
    if (keys.length === 0) continue;
    const label = {
      RESOLVE_BLOCKER: 'Resolve the open blockers on',
      CREATE_TEST: 'Create and complete verification subtasks for',
      COMPLETE_TEST: 'Finish the open verification subtasks on',
      ADD_SECOND_PERSON: 'Get a second person to review and comment on',
    }[code];
    steps.push(`${label} ${keys.join(', ')}.`);
  }
  if (!g.specFreshness.passed) steps.push(`Update the spec page(s): ${g.specFreshness.stalePages.map((p) => p.title).join(', ')}.`);

  return {
    release: audit.version.name,
    verdict: audit.verdict,
    headline:
      audit.verdict === 'READY_TO_SHIP'
        ? `${audit.version.name} passes all gates.`
        : `${audit.version.name} is blocked. ${audit.reasons.join(' ')}`,
    gates: Object.values(g).map((x) => ({
      gate: x.name,
      status: x.status,
      ratio: x.total > 0 ? `${x.passedCount} / ${x.total}` : 'n/a',
      detail: x.detail,
      failingIssues: x.failingIssues,
    })),
    issuesNeedingAttention: attention.map((i) => ({
      key: i.key,
      summary: i.summary,
      status: i.status,
      problems: i.fixes.map((f) => f.text),
    })),
    busFactorRisks: audit.issues
      .filter((i) => i.soleOwner || (i.fixes || []).some((f) => f.code === 'ADD_SECOND_PERSON'))
      .map((i) => ({
        key: i.key,
        summary: i.summary,
        soleOwner: i.soleOwner ? i.soleOwner.displayName : 'nobody',
        suggestedSecondPerson: i.suggestedSecondPerson ? i.suggestedSecondPerson.displayName : null,
      })),
    recommendedOrder: steps,
    autoFixAvailable: audit.counts.autoFixable,
    note:
      'This agent is read-only. To create the missing verification subtasks, open "ShipGate Release Audit" in the Jira project and press "Create missing test subtasks".',
  };
}

export async function rovoReadiness(payload) {
  try {
    const projectKey = payload && payload.context && payload.context.jira && payload.context.jira.projectKey;
    const requested = payload && payload.versionName;
    const { version, candidates } = await resolveVersion(projectKey || null, requested);

    if (!version) {
      return {
        found: false,
        message: requested
          ? `No release matching "${requested}" was found.`
          : 'There is no unreleased release to check.',
        knownReleases: candidates.slice(0, 20).map((v) => v.name),
      };
    }

    const release = await loadRelease(version);
    return { found: true, ...agentView(evaluateRelease(release)) };
  } catch (e) {
    console.error('ShipGate Rovo action error', e && e.message, e && e.detail);
    return {
      found: false,
      message: `ShipGate could not read the release: ${e && e.message ? e.message : 'unknown error'}.`,
    };
  }
}
