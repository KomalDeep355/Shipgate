/**
 * One-click demo data.
 *
 * Creates a Fix Version with four issues that each exercise a different gate, so a
 * reviewer on an empty site sees every state of ShipGate in seconds:
 *
 *   1. OAuth Token Refresh        passes everything
 *   2. Payment Webhook Retry Queue  no verification item       (Gate 1)
 *   3. Checkout API v2            blocked by an open bug         (Gate 3)
 *   4. Core Encryption Key Rotation  only one person involved    (Gate 4)
 *
 * The Confluence spec page is created BEFORE the issues, so by construction it is
 * older than the latest scope change and Gate 2 starts out stale. Editing the page
 * in Confluence is the human step that turns it green.
 */
import {
  ShipGateError,
  adf,
  addRemoteLink,
  createIssue,
  createSpecPage,
  createVerifySubtask,
  createVersion,
  ensureBlockedBy,
  getMyself,
  getProject,
  listAssignableHumans,
  listVersions,
  transitionToDone,
} from './jiraService.js';

const BASE_NAME = 'v2.4-shipgate';

function uniqueVersionName(existing) {
  const taken = new Set(existing.map((v) => v.name.toLowerCase()));
  if (!taken.has(BASE_NAME)) return BASE_NAME;
  let n = 2;
  while (taken.has(`${BASE_NAME}-${n}`)) n += 1;
  return `${BASE_NAME}-${n}`;
}

function pickTypes(project) {
  const types = project.issueTypes || [];
  const plain = types.filter((t) => !t.subtask);
  const standard = plain.find((t) => /^(story|task)$/i.test(t.name)) || plain.find((t) => !/epic/i.test(t.name)) || plain[0];
  const bug = plain.find((t) => /bug/i.test(t.name)) || standard;
  const subtask = types.find((t) => t.subtask);
  if (!standard) throw new ShipGateError('This project has no standard issue type to seed.', 'NO_ISSUE_TYPE');
  if (!subtask) {
    throw new ShipGateError(
      'This project has no subtask issue type. Use a Jira Software project with subtasks enabled.',
      'NO_SUBTASK_TYPE'
    );
  }
  return { standard, bug, subtask };
}

const SPEC_HTML = `
<h2>Goal</h2><p>Ship the v2.4 checkout hardening release with verified payments, a stable checkout API and rotated encryption keys.</p>
<h2>Scope</h2><ul>
<li>OAuth token refresh for long-lived sessions</li>
<li>Payment webhook retry queue</li>
<li>Checkout API v2</li>
<li>Core encryption key rotation</li></ul>
<h2>Test plan</h2><p>Each item needs a completed Verify subtask before release. Update this page whenever scope changes.</p>`;

export async function seedDemoRelease({ projectKey }) {
  const warnings = [];
  const project = await getProject(projectKey);
  if (project.style === 'next-gen') {
    warnings.push('This looks like a team-managed project. Releases and fix versions work best in company-managed projects.');
  }
  const types = pickTypes(project);

  const me = await getMyself();
  const humans = await listAssignableHumans(projectKey);
  const other = humans.find((u) => u.accountId !== me.accountId) || null;
  if (!other) {
    warnings.push(
      'Only one person can be assigned in this project, so every issue shows as single-owner. Add a second user to see the bus-factor gate pass.'
    );
  }
  const collaborator = other || me;

  const versions = await listVersions(projectKey);
  const versionName = uniqueVersionName(versions);

  // 1. Spec page first, so it is older than every issue created below.
  let specPage = null;
  try {
    specPage = await createSpecPage(`${versionName} Release & Test Plan`, SPEC_HTML);
  } catch (e) {
    warnings.push(`Confluence spec page was skipped: ${e.message}. The spec gate will show N/A.`);
  }

  // 2. Release.
  const version = await createVersion(
    project.id,
    versionName,
    'Demo release created by ShipGate to show every gate state.'
  );

  // 3. Issues (parallel).
  const issueSpecs = [
    { summary: 'OAuth Token Refresh', assignee: collaborator, verified: true, text: 'Refresh tokens before expiry so sessions stay signed in.' },
    { summary: 'Payment Webhook Retry Queue', assignee: collaborator, verified: false, text: 'Retry failed payment webhooks with exponential backoff.' },
    { summary: 'Checkout API v2', assignee: collaborator, verified: true, text: 'Second version of the checkout API with idempotency keys.' },
    { summary: 'Core Encryption Key Rotation', assignee: me, verified: true, text: 'Rotate encryption keys without downtime.' },
  ];

  const created = await Promise.all(
    issueSpecs.map(async (spec) => {
      const issue = await createIssue({
        project: { key: projectKey },
        issuetype: { id: String(types.standard.id) },
        summary: spec.summary,
        description: adf(spec.text),
        assignee: { accountId: spec.assignee.accountId },
        fixVersions: [{ id: version.id }],
      });
      return { ...spec, key: issue.key };
    })
  );

  const bug = await createIssue({
    project: { key: projectKey },
    issuetype: { id: String(types.bug.id) },
    summary: 'Fix Redis SSL Handshake',
    description: adf('Redis connections fail the TLS handshake in staging. Blocks the checkout API v2.'),
  });

  // 4. Verification subtasks (completed ones), blocker link and spec link.
  const checkout = created.find((c) => c.summary === 'Checkout API v2');
  const oauth = created.find((c) => c.summary === 'OAuth Token Refresh');

  await Promise.all([
    ...created
      .filter((c) => c.verified)
      .map(async (c) => {
        const sub = await createVerifySubtask({
          projectKey,
          parentKey: c.key,
          subtaskTypeId: types.subtask.id,
          parentSummary: c.summary,
        });
        const done = await transitionToDone(sub.key);
        if (!done) warnings.push(`Could not complete ${sub.key}; its workflow has no transition to a Done status.`);
      }),
    ensureBlockedBy(checkout.key, bug.key),
    specPage && specPage.url
      ? addRemoteLink(oauth.key, specPage.url, specPage.title).catch((e) => {
          warnings.push(`Could not link the spec page to ${oauth.key}: ${e.message}`);
        })
      : Promise.resolve(),
  ]);

  return {
    projectKey,
    version,
    issues: created.map((c) => ({ key: c.key, summary: c.summary })),
    blockerKey: bug.key,
    specPage,
    singleUserSite: !other,
    warnings,
  };
}
