/**
 * Jira + Confluence REST helpers.
 *
 * Every call runs as the signed-in user (asUser), so ShipGate can only see and change
 * what that person is allowed to. Nothing here scores anything: it fetches and
 * normalizes data for gateEngine.js and performs explicit, user-triggered writes.
 */
import api, { route } from '@forge/api';

export class ShipGateError extends Error {
  constructor(message, code = 'ERROR', status = 0, detail = '') {
    super(message);
    this.name = 'ShipGateError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

const jiraClient = () => api.asUser();

async function parse(res, label) {
  if (res.ok) {
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  const body = await res.text().catch(() => '');
  throw new ShipGateError(`${label} failed (HTTP ${res.status})`, `HTTP_${res.status}`, res.status, body.slice(0, 500));
}

/** Jira timestamps look like 2026-12-17T12:29:01.123+0530; normalize to ISO-8601 UTC. */
export function toIso(value) {
  if (!value) return null;
  const fixed = String(value).replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const ms = Date.parse(fixed);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export const adf = (text) => ({
  version: 1,
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return out;
}

/* ------------------------------ Reads ------------------------------ */

export async function getMyself() {
  return parse(await jiraClient().requestJira(route`/rest/api/3/myself`), 'Load current user');
}

export async function getProject(projectKey) {
  const p = await parse(await jiraClient().requestJira(route`/rest/api/3/project/${projectKey}`), 'Load project');
  return { id: p.id, key: p.key, name: p.name, issueTypes: p.issueTypes || [], style: p.style || 'classic' };
}

export async function listVersions(projectKey) {
  const versions = await parse(
    await jiraClient().requestJira(route`/rest/api/3/project/${projectKey}/versions`),
    'Load releases'
  );
  return (versions || []).map((v) => ({
    id: String(v.id),
    name: v.name,
    released: !!v.released,
    archived: !!v.archived,
    releaseDate: v.releaseDate || null,
  }));
}

/** Unreleased, unarchived versions first (newest first), then released ones. */
export function sortVersions(versions) {
  const rank = (v) => (v.archived ? 2 : v.released ? 1 : 0);
  return [...versions].sort((a, b) => rank(a) - rank(b) || Number(b.id) - Number(a.id));
}

export function pickLatestUnreleased(versions) {
  const open = versions.filter((v) => !v.released && !v.archived);
  if (open.length === 0) return null;
  return open.reduce((best, v) => (Number(v.id) > Number(best.id) ? v : best));
}

export async function listAccessibleProjectKeys(limit = 15) {
  const data = await parse(
    await jiraClient().requestJira(route`/rest/api/3/project/search?maxResults=${limit}&orderBy=lastIssueUpdatedTime`),
    'List projects'
  );
  return (data.values || []).map((p) => p.key);
}

export async function listAssignableHumans(projectKey) {
  const users = await parse(
    await jiraClient().requestJira(route`/rest/api/3/user/assignable/search?project=${projectKey}&maxResults=25`),
    'List assignable users'
  );
  return (users || []).filter((u) => u.accountType === 'atlassian' && u.active !== false);
}

const SCOPE_FIELDS = new Set(['summary', 'description', 'fix version', 'fixversions']);

function scopeChange(raw) {
  const created = toIso(raw.fields.created);
  const histories = raw.changelog && raw.changelog.histories;
  if (!Array.isArray(histories)) {
    return { at: toIso(raw.fields.updated) || created, source: 'updated' };
  }
  let latest = created;
  for (const h of histories) {
    const touchesScope = (h.items || []).some((it) => SCOPE_FIELDS.has(String(it.field).toLowerCase()));
    const at = toIso(h.created);
    if (touchesScope && at && (!latest || Date.parse(at) > Date.parse(latest))) latest = at;
  }
  return { at: latest, source: 'changelog' };
}

const person = (p) => (p ? { accountId: p.accountId, displayName: p.displayName, accountType: p.accountType } : null);

export function normalizeIssue(raw) {
  const f = raw.fields || {};
  const scope = scopeChange(raw);
  return {
    key: raw.key,
    summary: f.summary || '',
    issueType: f.issuetype ? f.issuetype.name : '',
    status: f.status ? f.status.name : '',
    statusCategory: f.status && f.status.statusCategory ? f.status.statusCategory.key : 'new',
    assignee: person(f.assignee),
    reporter: person(f.reporter),
    commenters: ((f.comment && f.comment.comments) || []).map((c) => person(c.author)).filter(Boolean),
    subtasks: (f.subtasks || []).map((s) => ({
      key: s.key,
      summary: (s.fields && s.fields.summary) || '',
      issueType: s.fields && s.fields.issuetype ? s.fields.issuetype.name : '',
      statusCategory:
        s.fields && s.fields.status && s.fields.status.statusCategory ? s.fields.status.statusCategory.key : 'new',
    })),
    links: (f.issuelinks || []).flatMap((l) => {
      const other = l.inwardIssue || l.outwardIssue;
      if (!other) return [];
      const of = other.fields || {};
      return [
        {
          id: l.id,
          type: l.type ? l.type.name : '',
          direction: l.inwardIssue ? 'inward' : 'outward',
          relation: l.type ? (l.inwardIssue ? l.type.inward : l.type.outward) : '',
          linkedKey: other.key,
          linkedSummary: of.summary || '',
          linkedIssueType: of.issuetype ? of.issuetype.name : '',
          linkedStatusCategory: of.status && of.status.statusCategory ? of.status.statusCategory.key : 'new',
        },
      ];
    }),
    scopeChangedAt: scope.at,
    scopeSource: scope.source,
  };
}

const ISSUE_FIELDS = 'summary,status,issuetype,assignee,reporter,subtasks,issuelinks,created,updated,comment';
const MAX_ISSUES = 100;

export async function fetchReleaseIssues(versionId) {
  const jql = `fixVersion = ${Number(versionId)} AND issuetype not in subTaskIssueTypes() ORDER BY key ASC`;
  const issues = [];
  let token = null;
  while (issues.length < MAX_ISSUES) {
    const res = token
      ? await jiraClient().requestJira(
          route`/rest/api/3/search/jql?jql=${jql}&fields=${ISSUE_FIELDS}&expand=changelog&maxResults=50&nextPageToken=${token}`
        )
      : await jiraClient().requestJira(
          route`/rest/api/3/search/jql?jql=${jql}&fields=${ISSUE_FIELDS}&expand=changelog&maxResults=50`
        );
    const data = await parse(res, 'Load release issues');
    (data.issues || []).forEach((raw) => issues.push(normalizeIssue(raw)));
    token = data.nextPageToken || null;
    if (!token) break;
  }
  return issues.slice(0, MAX_ISSUES);
}

export async function fetchIssueLinks(issueKey) {
  const raw = await parse(
    await jiraClient().requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks`),
    'Load issue links'
  );
  return (raw.fields.issuelinks || []).map((l) => ({
    id: l.id,
    typeName: l.type ? l.type.name : '',
    inwardText: l.type ? l.type.inward : '',
    inwardKey: l.inwardIssue ? l.inwardIssue.key : null,
    outwardKey: l.outwardIssue ? l.outwardIssue.key : null,
  }));
}

/* --------------------------- Confluence spec --------------------------- */

const escapeCql = (s) => String(s).replace(/(["\\])/g, '\\$1');

async function fetchConfluencePage(id) {
  const res = await jiraClient().requestConfluence(route`/wiki/rest/api/content/${id}?expand=version`);
  if (res.status === 404) return null;
  const page = await parse(res, 'Load Confluence page');
  const links = page._links || {};
  return {
    id: String(page.id),
    title: page.title,
    url: links.base && links.webui ? `${links.base}${links.webui}` : null,
    lastModified: toIso(page.version && page.version.when),
  };
}

/**
 * Finds the spec pages for a release: Confluence pages linked from its issues
 * (remote links), plus pages whose title contains the version name.
 * Never throws: if Confluence is unreachable the gate degrades to N/A with a message.
 */
export async function fetchSpec(issues, versionName) {
  const unavailable = (message) => ({ available: false, message, pages: [] });
  try {
    const ids = new Set();

    await mapLimit(issues.slice(0, 40), 5, async (issue) => {
      try {
        const res = await jiraClient().requestJira(route`/rest/api/3/issue/${issue.key}/remotelink`);
        if (!res.ok) return;
        const links = (await res.json()) || [];
        for (const l of links) {
          const url = (l.object && l.object.url) || '';
          const m = /\/wiki\/.*\/pages\/(\d+)/.exec(url);
          if (m) ids.add(m[1]);
        }
      } catch (e) {
        // A single unreadable issue must not hide the rest of the evidence.
      }
    });

    const cql = `type = page AND title ~ "${escapeCql(versionName)}"`;
    const searchRes = await jiraClient().requestConfluence(
      route`/wiki/rest/api/content/search?cql=${cql}&limit=10`
    );
    if (searchRes.status === 401 || searchRes.status === 403 || searchRes.status === 404) {
      if (ids.size === 0) {
        return unavailable('Confluence is not reachable from this installation, so the spec gate is skipped (N/A).');
      }
    } else if (searchRes.ok) {
      const found = await searchRes.json();
      for (const r of found.results || []) {
        if ((r.title || '').toLowerCase().includes(String(versionName).toLowerCase())) ids.add(String(r.id));
      }
    }

    const pages = (await mapLimit([...ids].slice(0, 10), 4, (id) => fetchConfluencePage(id))).filter(Boolean);
    if (pages.length === 0) {
      return { available: true, message: 'No Confluence spec is linked to this release (N/A).', pages: [] };
    }
    return { available: true, pages };
  } catch (e) {
    return unavailable('Confluence could not be read from this installation, so the spec gate is skipped (N/A).');
  }
}

/* ------------------------------ Release ------------------------------ */

export async function loadRelease(version) {
  const issues = await fetchReleaseIssues(version.id);
  const spec = await fetchSpec(issues, version.name);
  return {
    version: {
      id: String(version.id),
      name: version.name,
      released: !!version.released,
      releaseDate: version.releaseDate || null,
    },
    issues,
    spec,
  };
}

/* ------------------------------ Writes ------------------------------ */

export async function createVersion(projectId, name, description) {
  const body = { name, projectId: Number(projectId), description, released: false };
  const v = await parse(
    await jiraClient().requestJira(route`/rest/api/3/version`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    }),
    'Create release'
  );
  return { id: String(v.id), name: v.name, released: false, archived: false, releaseDate: null };
}

export async function createIssue(fields) {
  return parse(
    await jiraClient().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ fields }),
    }),
    'Create issue'
  );
}

export async function createVerifySubtask({ projectKey, parentKey, subtaskTypeId, parentSummary }) {
  const summary = `Verify: ${parentSummary}`.slice(0, 250);
  return createIssue({
    project: { key: projectKey },
    parent: { key: parentKey },
    issuetype: { id: String(subtaskTypeId) },
    summary,
    labels: ['shipgate-verification'],
    description: adf(`Created by ShipGate. Complete this once ${parentKey} has been verified against its acceptance criteria.`),
  });
}

export async function transitionToDone(issueKey) {
  const data = await parse(
    await jiraClient().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`),
    'Load transitions'
  );
  const target = (data.transitions || []).find((t) => t.to && t.to.statusCategory && t.to.statusCategory.key === 'done');
  if (!target) return false;
  await parse(
    await jiraClient().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transition: { id: target.id } }),
    }),
    'Complete subtask'
  );
  return true;
}

async function postLink(inwardKey, outwardKey) {
  await parse(
    await jiraClient().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: { name: 'Blocks' },
        inwardIssue: { key: inwardKey },
        outwardIssue: { key: outwardKey },
      }),
    }),
    'Link issues'
  );
}

/**
 * Makes `blockedKey` read "is blocked by" `blockerKey`. Jira's inward/outward naming is
 * easy to get backwards, so the link is verified by reading it back and, if needed,
 * deleted and recreated the other way round.
 */
export async function ensureBlockedBy(blockedKey, blockerKey) {
  const isCorrect = async () => {
    const links = await fetchIssueLinks(blockedKey);
    return links.find((l) => /block/i.test(l.typeName) && l.inwardKey === blockerKey && /blocked/i.test(l.inwardText || ''));
  };

  await postLink(blockerKey, blockedKey);
  if (await isCorrect()) return true;

  const wrong = (await fetchIssueLinks(blockedKey)).find(
    (l) => /block/i.test(l.typeName) && (l.inwardKey === blockerKey || l.outwardKey === blockerKey)
  );
  if (wrong) {
    await parse(await jiraClient().requestJira(route`/rest/api/3/issueLink/${wrong.id}`, { method: 'DELETE' }), 'Fix link');
  }
  await postLink(blockedKey, blockerKey);
  if (await isCorrect()) return true;
  throw new ShipGateError('Could not create a "blocked by" link between the demo issues.', 'LINK_DIRECTION');
}

export async function addRemoteLink(issueKey, url, title) {
  await parse(
    await jiraClient().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ object: { url, title } }),
    }),
    'Link Confluence page'
  );
}

export async function createSpecPage(title, html) {
  const spaces = await parse(
    await jiraClient().requestConfluence(route`/wiki/rest/api/space?type=global&limit=1`),
    'List Confluence spaces'
  );
  const space = spaces && spaces.results && spaces.results[0];
  if (!space) throw new ShipGateError('No Confluence space is available for the demo spec page.', 'NO_SPACE');
  const page = await parse(
    await jiraClient().requestConfluence(route`/wiki/rest/api/content`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        type: 'page',
        title,
        space: { key: space.key },
        body: { storage: { value: html, representation: 'storage' } },
      }),
    }),
    'Create Confluence page'
  );
  const links = page._links || {};
  return {
    id: String(page.id),
    title: page.title,
    url: links.base && links.webui ? `${links.base}${links.webui}` : null,
  };
}
