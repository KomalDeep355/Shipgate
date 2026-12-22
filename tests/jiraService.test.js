import { describe, it, expect, vi } from 'vitest';

// Forge packages only exist inside the Forge runtime, so stub them for unit tests.
vi.mock('@forge/api', () => {
  const route = (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (i < values.length ? encodeURIComponent(values[i]) : ''), '');
  return { default: { asUser: () => ({ requestJira: vi.fn(), requestConfluence: vi.fn() }) }, route };
});
vi.mock('@forge/resolver', () => ({
  default: class {
    define() {}
    getDefinitions() {
      return {};
    }
  },
}));

import { normalizeIssue, toIso, sortVersions, pickLatestUnreleased } from '../src/jiraService.js';
import { evaluateRelease } from '../src/gateEngine.js';
import { agentView } from '../src/index.js';

const rawIssue = (extra = {}) => ({
  key: 'SG-1',
  fields: {
    summary: 'Checkout API v2',
    status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
    issuetype: { name: 'Story' },
    assignee: { accountId: 'a', displayName: 'Alice', accountType: 'atlassian' },
    reporter: { accountId: 'b', displayName: 'Bob', accountType: 'atlassian' },
    created: '2026-12-10T10:00:00.000+0530',
    updated: '2026-12-16T10:00:00.000+0530',
    comment: { comments: [{ author: { accountId: 'c', displayName: 'Carol', accountType: 'atlassian' } }] },
    subtasks: [{ key: 'SG-2', fields: { summary: 'Verify: Checkout API v2', issuetype: { name: 'Subtask' }, status: { statusCategory: { key: 'done' } } } }],
    issuelinks: [
      {
        id: '1',
        type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
        inwardIssue: { key: 'SG-9', fields: { summary: 'Fix Redis SSL', issuetype: { name: 'Bug' }, status: { statusCategory: { key: 'new' } } } },
      },
    ],
    ...extra,
  },
  changelog: { histories: [] },
});

describe('jiraService normalization', () => {
  it('converts Jira offset timestamps without colons to ISO UTC', () => {
    expect(toIso('2026-12-10T10:00:00.000+0530')).toBe('2026-12-10T04:30:00.000Z');
    expect(toIso(null)).toBeNull();
  });

  it('maps subtasks, links and commenters into the engine shape', () => {
    const issue = normalizeIssue(rawIssue());
    expect(issue.subtasks[0]).toMatchObject({ key: 'SG-2', statusCategory: 'done' });
    expect(issue.links[0]).toMatchObject({ direction: 'inward', type: 'Blocks', linkedKey: 'SG-9', linkedStatusCategory: 'new' });
    expect(issue.commenters).toHaveLength(1);
    expect(issue.scopeSource).toBe('changelog');
  });

  it('uses the latest scope-changing history entry, and ignores unrelated edits', () => {
    const raw = rawIssue();
    raw.changelog.histories = [
      { created: '2026-12-12T10:00:00.000+0530', items: [{ field: 'description' }] },
      { created: '2026-12-15T10:00:00.000+0530', items: [{ field: 'status' }] },
    ];
    expect(normalizeIssue(raw).scopeChangedAt).toBe('2026-12-12T04:30:00.000Z');
  });

  it('falls back to the updated timestamp when no changelog is returned', () => {
    const raw = rawIssue();
    delete raw.changelog;
    const issue = normalizeIssue(raw);
    expect(issue.scopeSource).toBe('updated');
    expect(issue.scopeChangedAt).toBe('2026-12-16T04:30:00.000Z');
  });
});

describe('release helpers', () => {
  const versions = [
    { id: '3', name: 'v1', released: true, archived: false },
    { id: '5', name: 'v2', released: false, archived: false },
    { id: '9', name: 'v3', released: false, archived: false },
    { id: '8', name: 'old', released: false, archived: true },
  ];
  it('picks the newest unreleased, unarchived release', () => {
    expect(pickLatestUnreleased(versions).name).toBe('v3');
    expect(pickLatestUnreleased([versions[0]])).toBeNull();
  });
  it('sorts open releases first', () => {
    expect(sortVersions(versions).map((v) => v.name)).toEqual(['v3', 'v2', 'v1', 'old']);
  });
});

describe('Rovo agent view', () => {
  it('is compact, deterministic and names the suggested second person', () => {
    const issues = [
      normalizeIssue(rawIssue()),
      normalizeIssue(rawIssue({ summary: 'Core key rotation', assignee: { accountId: 'a', displayName: 'Alice', accountType: 'atlassian' }, reporter: { accountId: 'a', displayName: 'Alice', accountType: 'atlassian' }, comment: { comments: [] }, subtasks: [], issuelinks: [] })),
    ];
    issues[1].key = 'SG-3';
    const audit = evaluateRelease({ version: { id: '1', name: 'v2.4', released: false }, issues, spec: null });
    const view = agentView(audit);
    expect(view.verdict).toBe('BLOCKED');
    expect(view.busFactorRisks[0]).toMatchObject({ key: 'SG-3', soleOwner: 'Alice' });
    expect(view.busFactorRisks[0].suggestedSecondPerson).toBeTruthy();
    expect(view.recommendedOrder.length).toBeGreaterThan(0);
    expect(view.note).toMatch(/read-only/i);
    expect(JSON.stringify(view).length).toBeLessThan(20000);
  });
});
