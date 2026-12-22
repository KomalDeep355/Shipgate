/**
 * ShipGate gate engine.
 *
 * Pure functions only: no network, no clock, no Forge imports. Everything is a
 * deterministic function of the normalized release object built by jiraService.js,
 * so the same input always gives the same verdict and every rule is unit-tested.
 *
 * Normalized release shape:
 * {
 *   version: { id, name, released, releaseDate },
 *   issues: [{
 *     key, summary, issueType, status, statusCategory,
 *     assignee: { accountId, displayName } | null,
 *     reporter: { accountId, displayName } | null,
 *     commenters: [{ accountId, displayName, accountType }],
 *     subtasks: [{ key, summary, issueType, statusCategory }],
 *     links: [{ type, direction: 'inward' | 'outward', linkedKey, linkedSummary,
 *               linkedIssueType, linkedStatusCategory }],
 *     scopeChangedAt: ISO string,
 *     scopeSource: 'changelog' | 'updated'
 *   }],
 *   spec: { available: boolean, message?: string, pages: [{ id, title, url, lastModified }] } | null
 * }
 */

export const DEFAULT_OPTIONS = Object.freeze({
  // Issue types that do not need their own verification evidence.
  exemptIssueTypes: ['Epic', 'Test'],
  // An issue needs at least this many distinct human contributors.
  minContributors: 2,
});

// Evidence convention: a subtask named "Verify: ...", "Test: ..." or "QA: ...",
// or a linked issue whose issue type or link type is a test relationship.
const TEST_SUMMARY = /^\s*(verify|test|qa)\s*[:\-\u2013\u2014]/i;
const TEST_NAME = /test/i;
const BLOCK_NAME = /block/i;

const isDone = (statusCategory) => statusCategory === 'done';
const ts = (iso) => {
  const n = Date.parse(iso);
  return Number.isNaN(n) ? null : n;
};

export function isTestSubtask(subtask) {
  return TEST_SUMMARY.test(subtask.summary || '') || TEST_NAME.test(subtask.issueType || '');
}

export function isTestLink(link) {
  if (BLOCK_NAME.test(link.type || '')) return false; // a blocker is never evidence
  return TEST_NAME.test(link.linkedIssueType || '') || TEST_NAME.test(link.type || '');
}

export function isBlockedByLink(link) {
  return link.direction === 'inward' && BLOCK_NAME.test(link.type || '');
}

/** All verification items attached to an issue, with their status. */
export function collectTestEvidence(issue) {
  const fromSubtasks = (issue.subtasks || [])
    .filter(isTestSubtask)
    .map((s) => ({ key: s.key, summary: s.summary, statusCategory: s.statusCategory, source: 'subtask' }));
  const fromLinks = (issue.links || [])
    .filter(isTestLink)
    .map((l) => ({
      key: l.linkedKey,
      summary: l.linkedSummary,
      statusCategory: l.linkedStatusCategory,
      source: 'link',
    }));
  return [...fromSubtasks, ...fromLinks];
}

/** Distinct human contributors: assignee, reporter and comment authors. */
export function collectContributors(issue) {
  const seen = new Map();
  const add = (person) => {
    if (!person || !person.accountId) return;
    if (person.accountType === 'app') return;
    if (!seen.has(person.accountId)) {
      seen.set(person.accountId, {
        accountId: person.accountId,
        displayName: person.displayName || person.accountId,
      });
    }
  };
  add(issue.assignee);
  add(issue.reporter);
  (issue.commenters || []).forEach(add);
  return [...seen.values()];
}

function requiresTests(issue, options) {
  return !options.exemptIssueTypes.some((t) => t.toLowerCase() === String(issue.issueType || '').toLowerCase());
}

/* ----------------------------- Gate 1 ----------------------------- */
export function testCoverage(issues, options = DEFAULT_OPTIONS) {
  const required = issues.filter((i) => requiresTests(i, options));
  const failingIssues = [];
  const pendingIssues = [];
  const missingIssues = [];
  let passedCount = 0;

  for (const issue of required) {
    const evidence = collectTestEvidence(issue);
    if (evidence.some((e) => isDone(e.statusCategory))) {
      passedCount += 1;
      continue;
    }
    failingIssues.push(issue.key);
    if (evidence.length > 0) pendingIssues.push(issue.key);
    else missingIssues.push(issue.key);
  }

  return {
    id: 'testCoverage',
    name: 'Test coverage',
    status: required.length === 0 ? 'na' : failingIssues.length === 0 ? 'passed' : 'failed',
    passed: failingIssues.length === 0,
    passedCount,
    total: required.length,
    failingIssues,
    pendingIssues, // evidence exists but is not done yet
    missingIssues, // no evidence at all, safe to auto-create
    detail:
      required.length === 0
        ? 'No issues in this release need test evidence.'
        : `${passedCount} of ${required.length} issues have a completed verification item.`,
  };
}

/* ----------------------------- Gate 2 ----------------------------- */
export function specFreshness(issues, spec) {
  const na = (detail) => ({
    id: 'specFreshness',
    name: 'Spec freshness',
    status: 'na',
    passed: true,
    passedCount: 0,
    total: 0,
    failingIssues: [],
    stalePages: [],
    latestScopeChangeAt: null,
    scopeIssueKey: null,
    detail,
  });

  if (!spec || !spec.available) {
    return na(spec && spec.message ? spec.message : 'No Confluence spec linked (N/A).');
  }
  if (!spec.pages || spec.pages.length === 0) {
    return na(spec.message || 'No Confluence spec linked to this release (N/A).');
  }

  let latest = null;
  let latestKey = null;
  for (const issue of issues) {
    const t = ts(issue.scopeChangedAt);
    if (t !== null && (latest === null || t > latest)) {
      latest = t;
      latestKey = issue.key;
    }
  }

  const stalePages = [];
  let fresh = 0;
  for (const page of spec.pages) {
    const edited = ts(page.lastModified);
    if (latest === null || (edited !== null && edited >= latest)) fresh += 1;
    else stalePages.push({ id: page.id, title: page.title, url: page.url, lastModified: page.lastModified });
  }

  const passed = stalePages.length === 0;
  return {
    id: 'specFreshness',
    name: 'Spec freshness',
    status: passed ? 'passed' : 'failed',
    passed,
    passedCount: fresh,
    total: spec.pages.length,
    failingIssues: passed || !latestKey ? [] : [latestKey],
    stalePages,
    latestScopeChangeAt: latest === null ? null : new Date(latest).toISOString(),
    scopeIssueKey: latestKey,
    detail: passed
      ? `${fresh} of ${spec.pages.length} linked spec pages were edited after the last scope change.`
      : `${stalePages.length} spec page${stalePages.length === 1 ? '' : 's'} older than the last change to ${latestKey}.`,
  };
}

/* ----------------------------- Gate 3 ----------------------------- */
export function openBlockers(issues) {
  const failingIssues = [];
  const blockersByIssue = {};
  let openCount = 0;

  for (const issue of issues) {
    const open = (issue.links || [])
      .filter(isBlockedByLink)
      .filter((l) => !isDone(l.linkedStatusCategory))
      .map((l) => ({ key: l.linkedKey, summary: l.linkedSummary }));
    if (open.length > 0) {
      failingIssues.push(issue.key);
      blockersByIssue[issue.key] = open;
      openCount += open.length;
    }
  }

  const clean = issues.length - failingIssues.length;
  return {
    id: 'openBlockers',
    name: 'Open blockers',
    status: issues.length === 0 ? 'na' : failingIssues.length === 0 ? 'passed' : 'failed',
    passed: failingIssues.length === 0,
    passedCount: clean,
    total: issues.length,
    failingIssues,
    blockersByIssue,
    openBlockerCount: openCount,
    detail:
      failingIssues.length === 0
        ? 'No issue in this release is waiting on an unresolved blocker.'
        : `${openCount} unresolved blocker${openCount === 1 ? '' : 's'} across ${failingIssues.length} issue${failingIssues.length === 1 ? '' : 's'}.`,
  };
}

/* ----------------------------- Gate 4 ----------------------------- */
export function busFactor(issues, options = DEFAULT_OPTIONS) {
  const failingIssues = [];
  const soleOwners = {};

  for (const issue of issues) {
    const people = collectContributors(issue);
    if (people.length < options.minContributors) {
      failingIssues.push(issue.key);
      soleOwners[issue.key] = people[0] || null;
    }
  }

  const covered = issues.length - failingIssues.length;
  return {
    id: 'busFactor',
    name: 'Bus-factor risk',
    status: issues.length === 0 ? 'na' : failingIssues.length === 0 ? 'passed' : 'failed',
    passed: failingIssues.length === 0,
    passedCount: covered,
    total: issues.length,
    failingIssues,
    soleOwners,
    detail:
      failingIssues.length === 0
        ? 'Every issue has at least two people who have worked on it.'
        : `${failingIssues.length} issue${failingIssues.length === 1 ? ' depends' : 's depend'} on a single person.`,
  };
}

/**
 * Suggest a second pair of eyes for a single-owner issue: the release contributor
 * (other than the owner) who currently touches the fewest issues, so load is spread.
 * Ties break alphabetically so the result is stable.
 */
export function suggestSecondPerson(issues, ownerAccountId) {
  const load = new Map();
  for (const issue of issues) {
    for (const p of collectContributors(issue)) {
      const entry = load.get(p.accountId) || { person: p, count: 0 };
      entry.count += 1;
      load.set(p.accountId, entry);
    }
  }
  const candidates = [...load.values()].filter((e) => e.person.accountId !== ownerAccountId);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.count - b.count || a.person.displayName.localeCompare(b.person.displayName));
  return candidates[0].person;
}

/* --------------------------- Orchestration --------------------------- */
export function evaluateRelease(release, userOptions = {}) {
  const options = { ...DEFAULT_OPTIONS, ...userOptions };
  const issues = release.issues || [];

  const gates = {
    testCoverage: testCoverage(issues, options),
    specFreshness: specFreshness(issues, release.spec),
    openBlockers: openBlockers(issues),
    busFactor: busFactor(issues, options),
  };

  const reasons = [];
  if (issues.length === 0) reasons.push('The release contains no issues, so there is nothing to verify.');
  if (!gates.testCoverage.passed) {
    reasons.push(`${gates.testCoverage.failingIssues.length} issue(s) lack a completed verification item.`);
  }
  if (!gates.specFreshness.passed) reasons.push(gates.specFreshness.detail);
  if (!gates.openBlockers.passed) reasons.push(gates.openBlockers.detail);
  if (!gates.busFactor.passed) reasons.push(gates.busFactor.detail);

  const verdict =
    issues.length > 0 &&
    gates.testCoverage.passed &&
    gates.openBlockers.passed &&
    gates.busFactor.passed &&
    gates.specFreshness.passed
      ? 'READY_TO_SHIP'
      : 'BLOCKED';

  const issueAudits = issues.map((issue) => {
    const evidence = collectTestEvidence(issue);
    const contributors = collectContributors(issue);
    const blockers = gates.openBlockers.blockersByIssue[issue.key] || [];
    const flaggedBus = gates.busFactor.failingIssues.includes(issue.key);
    const needsTests = requiresTests(issue, options);
    const hasDoneEvidence = evidence.some((e) => isDone(e.statusCategory));
    const pending = evidence.filter((e) => !isDone(e.statusCategory));

    const fixes = [];
    if (needsTests && !hasDoneEvidence) {
      if (pending.length > 0) {
        fixes.push({
          gate: 'testCoverage',
          code: 'COMPLETE_TEST',
          autoFixable: false,
          text: `Finish ${pending.map((p) => p.key).join(', ')} so the verification is marked done.`,
        });
      } else {
        fixes.push({
          gate: 'testCoverage',
          code: 'CREATE_TEST',
          autoFixable: true,
          text: 'Create a "Verify:" subtask for this issue, then complete it.',
        });
      }
    }
    for (const b of blockers) {
      fixes.push({
        gate: 'openBlockers',
        code: 'RESOLVE_BLOCKER',
        autoFixable: false,
        text: `Resolve ${b.key}${b.summary ? ` (${b.summary})` : ''} or remove the blocking link.`,
      });
    }
    let suggested = null;
    if (flaggedBus) {
      const owner = contributors[0] || null;
      suggested = suggestSecondPerson(issues, owner ? owner.accountId : null);
      fixes.push({
        gate: 'busFactor',
        code: 'ADD_SECOND_PERSON',
        autoFixable: false,
        text: owner
          ? `Only ${owner.displayName} has worked on this. ${
              suggested ? `Ask ${suggested.displayName} to review it and leave a comment.` : 'Ask a teammate to review it and leave a comment.'
            }`
          : 'Nobody is attached to this issue. Assign an owner and a reviewer.',
      });
    }

    return {
      key: issue.key,
      summary: issue.summary,
      issueType: issue.issueType,
      status: issue.status,
      statusCategory: issue.statusCategory,
      tests: {
        required: needsTests,
        satisfied: !needsTests || hasDoneEvidence,
        evidence,
      },
      blockers,
      contributors,
      soleOwner: flaggedBus ? contributors[0] || null : null,
      suggestedSecondPerson: suggested,
      passesAll: fixes.length === 0,
      fixes,
    };
  });

  return {
    version: release.version,
    verdict,
    reasons,
    gates,
    issues: issueAudits,
    counts: {
      issues: issues.length,
      passing: issueAudits.filter((i) => i.passesAll).length,
      failing: issueAudits.filter((i) => !i.passesAll).length,
      autoFixable: gates.testCoverage.missingIssues.length,
    },
    scopeSource: issues.some((i) => i.scopeSource === 'updated') ? 'updated' : 'changelog',
  };
}
