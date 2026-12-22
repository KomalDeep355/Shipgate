import { describe, it, expect } from 'vitest';
import {
  evaluateRelease,
  testCoverage,
  specFreshness,
  openBlockers,
  busFactor,
  suggestSecondPerson,
  collectContributors,
  isTestLink,
} from '../src/gateEngine.js';

const alice = { accountId: 'a-1', displayName: 'Alice', accountType: 'atlassian' };
const bob = { accountId: 'b-2', displayName: 'Bob', accountType: 'atlassian' };
const carol = { accountId: 'c-3', displayName: 'Carol', accountType: 'atlassian' };

const doneVerify = (key = 'P-100') => ({ key, summary: 'Verify: thing', issueType: 'Subtask', statusCategory: 'done' });
const openVerify = (key = 'P-101') => ({ key, summary: 'Verify: thing', issueType: 'Subtask', statusCategory: 'new' });

function makeIssue(overrides = {}) {
  return {
    key: 'P-1',
    summary: 'Sample issue',
    issueType: 'Story',
    status: 'In Progress',
    statusCategory: 'indeterminate',
    assignee: alice,
    reporter: bob,
    commenters: [],
    subtasks: [doneVerify()],
    links: [],
    scopeChangedAt: '2026-12-01T10:00:00.000Z',
    scopeSource: 'changelog',
    ...overrides,
  };
}

const spec = (lastModified) => ({
  available: true,
  pages: [{ id: '1', title: 'v2.4 Release & Test Plan', url: 'https://x/wiki/1', lastModified }],
});

const release = (issues, specValue = null) => ({
  version: { id: '10', name: 'v2.4', released: false },
  issues,
  spec: specValue,
});

describe('evaluateRelease', () => {
  it('is READY_TO_SHIP when every gate passes', () => {
    const r = evaluateRelease(release([makeIssue()], spec('2026-12-02T10:00:00.000Z')));
    expect(r.verdict).toBe('READY_TO_SHIP');
    expect(r.gates.testCoverage.passed).toBe(true);
    expect(r.gates.specFreshness.status).toBe('passed');
    expect(r.counts.failing).toBe(0);
  });

  it('is BLOCKED for an empty release instead of passing vacuously', () => {
    const r = evaluateRelease(release([], null));
    expect(r.verdict).toBe('BLOCKED');
    expect(r.reasons[0]).toMatch(/no issues/i);
    expect(r.gates.testCoverage.status).toBe('na');
    expect(r.gates.busFactor.status).toBe('na');
  });

  it('treats a missing Confluence space as N/A without blocking', () => {
    const r = evaluateRelease(release([makeIssue()], { available: false, message: 'Confluence not reachable', pages: [] }));
    expect(r.gates.specFreshness.status).toBe('na');
    expect(r.gates.specFreshness.passed).toBe(true);
    expect(r.verdict).toBe('READY_TO_SHIP');
  });
});

describe('Gate 1: test coverage', () => {
  it('fails an issue with no verification item and marks it auto-fixable', () => {
    const g = testCoverage([makeIssue({ key: 'P-2', subtasks: [] })]);
    expect(g.passed).toBe(false);
    expect(g.failingIssues).toEqual(['P-2']);
    expect(g.missingIssues).toEqual(['P-2']);
    expect(g.pendingIssues).toEqual([]);
  });

  it('passes when a verification subtask is done', () => {
    const g = testCoverage([makeIssue()]);
    expect(g.passed).toBe(true);
    expect(g.passedCount).toBe(1);
    expect(g.total).toBe(1);
  });

  it('fails when the verification subtask exists but is still open, and does not auto-create another', () => {
    const g = testCoverage([makeIssue({ subtasks: [openVerify()] })]);
    expect(g.passed).toBe(false);
    expect(g.pendingIssues).toEqual(['P-1']);
    expect(g.missingIssues).toEqual([]);
  });

  it('ignores ordinary done subtasks that are not verification items', () => {
    const dev = { key: 'P-9', summary: 'Implement endpoint', issueType: 'Subtask', statusCategory: 'done' };
    expect(testCoverage([makeIssue({ subtasks: [dev] })]).passed).toBe(false);
  });

  it('accepts a done linked Test issue but never counts a done blocker as evidence', () => {
    const testLink = { type: 'Relates', direction: 'outward', linkedKey: 'T-1', linkedIssueType: 'Test', linkedStatusCategory: 'done' };
    const blockLink = { type: 'Blocks', direction: 'inward', linkedKey: 'B-1', linkedIssueType: 'Bug', linkedStatusCategory: 'done' };
    expect(testCoverage([makeIssue({ subtasks: [], links: [testLink] })]).passed).toBe(true);
    expect(testCoverage([makeIssue({ subtasks: [], links: [blockLink] })]).passed).toBe(false);
    expect(isTestLink(blockLink)).toBe(false);
  });

  it('exempts Epics from needing their own tests', () => {
    const g = testCoverage([makeIssue({ issueType: 'Epic', subtasks: [] })]);
    expect(g.status).toBe('na');
    expect(g.passed).toBe(true);
  });
});

describe('Gate 2: spec freshness', () => {
  it('fails when the spec page is older than the latest scope change', () => {
    const g = specFreshness([makeIssue({ scopeChangedAt: '2026-12-05T00:00:00.000Z' })], spec('2026-12-01T00:00:00.000Z'));
    expect(g.passed).toBe(false);
    expect(g.stalePages).toHaveLength(1);
    expect(g.scopeIssueKey).toBe('P-1');
  });

  it('passes when the spec was edited at exactly the same moment', () => {
    const g = specFreshness([makeIssue({ scopeChangedAt: '2026-12-05T00:00:00.000Z' })], spec('2026-12-05T00:00:00.000Z'));
    expect(g.passed).toBe(true);
  });

  it('requires every linked page to be fresh', () => {
    const multi = {
      available: true,
      pages: [
        { id: '1', title: 'Fresh', url: 'u1', lastModified: '2026-12-09T00:00:00.000Z' },
        { id: '2', title: 'Stale', url: 'u2', lastModified: '2026-11-01T00:00:00.000Z' },
      ],
    };
    const g = specFreshness([makeIssue()], multi);
    expect(g.passed).toBe(false);
    expect(g.passedCount).toBe(1);
    expect(g.stalePages.map((p) => p.title)).toEqual(['Stale']);
  });
});

describe('Gate 3: open blockers', () => {
  const blocked = (statusCategory) => ({
    type: 'Blocks',
    direction: 'inward',
    linkedKey: 'B-7',
    linkedSummary: 'Fix Redis SSL Handshake',
    linkedIssueType: 'Bug',
    linkedStatusCategory: statusCategory,
  });

  it('fails when an inward Blocks link points at an unresolved issue', () => {
    const g = openBlockers([makeIssue({ links: [blocked('new')] })]);
    expect(g.passed).toBe(false);
    expect(g.blockersByIssue['P-1'][0].key).toBe('B-7');
    expect(g.openBlockerCount).toBe(1);
  });

  it('passes once the blocker is done, and ignores issues this one blocks', () => {
    const outward = { ...blocked('new'), direction: 'outward' };
    expect(openBlockers([makeIssue({ links: [blocked('done')] })]).passed).toBe(true);
    expect(openBlockers([makeIssue({ links: [outward] })]).passed).toBe(true);
  });
});

describe('Gate 4: bus factor', () => {
  it('flags an issue worked on by a single person', () => {
    const g = busFactor([makeIssue({ assignee: alice, reporter: alice })]);
    expect(g.passed).toBe(false);
    expect(g.soleOwners['P-1'].displayName).toBe('Alice');
  });

  it('passes with two distinct contributors, including commenters', () => {
    expect(busFactor([makeIssue({ assignee: alice, reporter: bob })]).passed).toBe(true);
    expect(busFactor([makeIssue({ assignee: alice, reporter: alice, commenters: [carol] })]).passed).toBe(true);
  });

  it('does not count app accounts or duplicates as contributors', () => {
    const bot = { accountId: 'app-1', displayName: 'Automation', accountType: 'app' };
    const issue = makeIssue({ assignee: alice, reporter: alice, commenters: [bot, alice] });
    expect(collectContributors(issue)).toHaveLength(1);
    expect(busFactor([issue]).passed).toBe(false);
  });

  it('flags an unassigned issue reported by one person', () => {
    expect(busFactor([makeIssue({ assignee: null, reporter: bob })]).passed).toBe(false);
  });
});

describe('remediation and suggestions', () => {
  it('suggests the least-loaded teammate as second person and stays deterministic', () => {
    const issues = [
      makeIssue({ key: 'P-1', assignee: alice, reporter: alice }),
      makeIssue({ key: 'P-2', assignee: bob, reporter: carol }),
      makeIssue({ key: 'P-3', assignee: bob, reporter: carol }),
    ];
    const first = suggestSecondPerson(issues, alice.accountId);
    expect(first.displayName).toBe('Bob'); // Bob and Carol tie on load, Bob sorts first
    expect(suggestSecondPerson(issues, alice.accountId)).toEqual(first);
  });

  it('returns null when nobody else has contributed', () => {
    const issues = [makeIssue({ assignee: alice, reporter: alice })];
    expect(suggestSecondPerson(issues, alice.accountId)).toBeNull();
  });

  it('produces one precise fix per failing gate on each issue', () => {
    const issue = makeIssue({
      key: 'P-5',
      assignee: alice,
      reporter: alice,
      subtasks: [],
      links: [{ type: 'Blocks', direction: 'inward', linkedKey: 'B-1', linkedSummary: 'Bug', linkedIssueType: 'Bug', linkedStatusCategory: 'new' }],
    });
    const r = evaluateRelease(release([issue, makeIssue({ key: 'P-6', assignee: bob, reporter: carol })]));
    const audit = r.issues.find((i) => i.key === 'P-5');
    expect(audit.fixes.map((f) => f.code).sort()).toEqual(['ADD_SECOND_PERSON', 'CREATE_TEST', 'RESOLVE_BLOCKER']);
    expect(audit.passesAll).toBe(false);
    expect(r.counts.autoFixable).toBe(1);
    expect(r.verdict).toBe('BLOCKED');
  });
});
