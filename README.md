# ShipGate

**Deterministic release readiness and engineering evidence gatekeeper for Jira and Confluence — powered by Atlassian Forge and a read-only Rovo Agent.**

**[👉 1-Click Install ShipGate on Jira & Confluence (Production)](https://developer.atlassian.com/console/install/2607ce26-aea3-47ff-9a79-209c6258102c?signature=AYABeOrAT0Ylmmtu9%2F%2BxX3DobLsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBLGVfiKe%2BFPl5pYgD2An%2BnQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAdp%2BNc0tlDPRHKV3QIBEIA76PBCNdaUFfTfahwcaifK4%2BY7ZtNBcjQvYxZfKvPHvRZuH%2FW799mv6lH5exzrjER37yDuOnZIa6adPHoAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHTLf5IPpngHz64%2BCDsVVBiAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMe%2BArTHs4nXp7pW4AAgEQgDu94RUbD9MD%2FWm3rht%2Fq969eDa24rhp2MsatQ7%2F5Bh5zZ44pSWE%2F7JxmbTVaCfjcys4K1%2Fo3%2BZlIZWySgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAfxySNZQB7e0ouTspIQWZJ8AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy%2FaesQO6qAMyMx39ACARCAOyTRKCKJ5g858NwSd%2BuK60rxcYq0u%2BdQwqAfiXgDGe4FT8foFZkYhq3tyWFplEYULsrosc7yiieVG2XjAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH5i3ZLQLEAqLTzP1Rq1hML%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLkcObKJ8TAyRjtrOV4dt0RQ855pMvQ32wNuShGPUVS9wdiZvqMFEopsAjkZeLMdTtg52qNYy%2FxlS0zlVEtJULuI3M%3D&product=confluence&product=jira)**

## The four gates

| Gate | Passes when | Data used |
|---|---|---|
| Test coverage | Every issue has at least one completed verification item: a subtask named `Verify:`/`Test:`/`QA:`, or a linked issue of type Test. A done *blocker* never counts as evidence. | Subtasks, issue links, status category |
| Spec freshness | Every Confluence spec page linked to the release was edited at or after the last scope change (summary, description or fix version) of any issue. Shows N/A, not a failure, if no spec or no Confluence. | Remote links, Confluence page version, Jira changelog |
| Open blockers | No issue has an unresolved "is blocked by" link. | Issue links, status category |
| Bus-factor risk | Every issue was touched by at least two distinct people (assignee, reporter, commenters; automation accounts excluded). | Assignee, reporter, comments |

The release is **Ready to ship** only when all four gates pass or are N/A. An empty release is **Blocked**, because nothing can be certified.

For each failing issue ShipGate names the exact fix and, for single-owner work, suggests a second reviewer: the release contributor who currently touches the fewest issues.

## Architecture

```mermaid
flowchart LR
  subgraph Jira
    JP[Jira project page<br/>Custom UI]
    JI[Issues, links,<br/>subtasks, comments]
    JV[Fix Version]
  end
  subgraph Confluence
    CP[Spec / test plan pages]
  end
  subgraph Forge app
    R[Resolvers<br/>index.js]
    S[jiraService.js<br/>REST + normalize]
    E[gateEngine.js<br/>pure, deterministic]
    D[demoSeeder.js]
    A[Rovo action<br/>GET only]
  end
  AG[Rovo agent<br/>ShipGate Release Guardian]

  JP -->|invoke| R
  R --> S
  S --> JI
  S --> JV
  S --> CP
  S --> E
  R --> D
  D -->|writes demo data| JI
  AG -->|reads| A
  A --> S
  A --> E
  R -->|Create missing test subtasks| JI
```

Design rules:

- **The engine is pure.** `src/gateEngine.js` has no network and no clock, so a verdict is reproducible.
- **The agent cannot change anything.** Its single action is `actionVerb: GET`. All writes (demo seeding, creating subtasks) happen through UI buttons and resolvers, run as the signed-in user.
- **Idempotent fixes.** "Create missing test subtasks" only touches issues that have no verification item at all, so pressing it twice never duplicates work.
- **Graceful degradation.** If Confluence is unreachable, Gate 2 shows N/A with the reason instead of failing the release.

## Quick start for judges

1. Install the app on a Jira Software project (company-managed).
2. Open the project, then **ShipGate Release Audit** in the project sidebar.
3. Press **Seed demo release (v2.4)**. In about ten seconds you get a release with four issues, one per gate state, and a spec page.
4. Press **Create missing test subtasks**, complete the new subtask in Jira, resolve the blocker, add a second person to the single-owner issue and edit the spec page in Confluence. Press **Re-run audit** and watch the stamp turn from *Ship blocked* to *Ready to ship*.
5. Open Rovo Chat, pick **ShipGate Release Guardian** and ask "Can we ship v2.4?"

## Known limits (stated honestly)

- The bus-factor gate is a proxy: it measures who touched an issue in Jira, not who understands the code.
- Test evidence follows a naming convention (`Verify:` subtasks or Test-type links) because Jira has no universal "test" field.
- Spec freshness needs Confluence reachable from the installation and a page linked to the release (remote link) or titled with the release name.
- Team-managed Jira projects handle fix versions differently; use a company-managed project.
- Pull-request and commit evidence is intentionally out of scope: it needs a connected repository, which a fresh site does not have.

## Project layout

```
manifest.yml          Forge manifest (project page, Rovo agent + action, scopes)
src/gateEngine.js     Pure 4-gate engine
src/jiraService.js    Jira + Confluence REST helpers, normalization
src/demoSeeder.js     One-click demo release
src/index.js          Resolvers and the read-only Rovo action
tests/                Vitest suites (28 tests)
static/ui/            Custom UI (React 18, Vite, Tailwind, Lucide)
```

## Develop

```
npm install
npm test
cd static/ui && npm install && npm run build
```

See DEPLOYMENT.md for deploy, install and the Devpost install link.
