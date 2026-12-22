# Deployment guide

Works on Windows (PowerShell) and macOS. Total time: about 20 minutes the first time.

## 0. Prerequisites

- Node.js 22 or newer (`node -v`)
- An Atlassian account (use a work or school email if you have one)

```
npm install -g @forge/cli@latest
forge login
```

`forge login` asks for an Atlassian API token from https://id.atlassian.com/manage-profile/security/api-tokens

## 1. Install and test

```
cd shipgate
npm install
npm test
```

All 28 tests must pass.

## 2. Build the UI

```
cd static/ui
npm install
npm run build
cd ../..
```

`static/ui/dist` must exist before every deploy.

## 3. Register the app

`manifest.yml` has no app id on purpose: the id belongs to your account.

```
forge register
```

Choose a unique name (for example `shipgate-yourname`). The command writes `app.id` into `manifest.yml`.

## 4. Get a site that has Rovo

Free developer sites often have no Rovo Chat. Use a Forge demo site (Jira, Confluence, JSM and Rovo, valid for 90 days):

```
forge site provision
```

If it prints `FAILED`, run it again: the site may already exist. If it says no sites are available, retry later. Do this first, because the pool can be full.

## 5. Deploy and install

```
forge lint
forge deploy -e development
forge install --demo-site --product jira -e development
```

Optional, for the spec gate to read Confluence: try `forge install --demo-site --product confluence -e development`. If it refuses because the app has no Confluence module, ignore it. ShipGate then shows the spec gate as N/A with a clear message. **Check this on day one** (see section 8).

After any change to `manifest.yml` scopes:

```
forge deploy -e development
forge install --upgrade --demo-site --product jira -e development
```

For live logs while testing:

```
forge tunnel
forge logs -e development
```

(`forge tunnel` does not hot-reload the Custom UI; rebuild with `npm run build` in `static/ui` and redeploy after UI changes.)

## 6. Smoke test (10 minutes)

1. Open a **company-managed** Jira Software project on the demo site.
2. Open **ShipGate Release Audit** in the project sidebar.
3. Press **Seed demo release (v2.4)**. Expect four issues, a "Ship blocked" stamp, Test coverage 3/4, Open blockers 3/4, Bus-factor risk 3/4.
4. Press **Create missing test subtasks**. Expect one new `Verify:` subtask.
5. Open Rovo Chat, choose **ShipGate Release Guardian**, ask "Can we ship v2.4?" The answer must list all four gates.

## 7. Production deploy and Devpost install link

```
forge deploy -e production
```

Then in the developer console (https://developer.atlassian.com/console/myapps):

1. Open your app, then **Distribution**.
2. Change distribution controls to **Sharing** and save.
3. Copy the **installation link**.
4. Test the link from a second Atlassian account on a different site, as a judge would. Do not skip this step.

Follow Atlassian's "Start sharing your app" instructions if the console wording differs.

## 8. Things only a live site can confirm (do these on day one)

| Check | If it fails |
|---|---|
| Seed button completes and the blocker shows as "Blocked by" in Jira | The link direction is verified by read-back; if it still fails, send me the error text |
| Spec gate finds the demo spec page | Confluence is not reachable from the Jira install: gate shows N/A. Decide whether to mention it in the video or add a Confluence module |
| Rovo Chat lists ShipGate Release Guardian | You are not on a demo site; run `forge site provision` |
| Audit banner "Jira did not return change history" does not appear | Spec freshness is approximate; creating subtasks can make the spec look older |
| Seeding works for a second user on a fresh site | Check the scopes with `forge install --upgrade` |

## 9. Four-minute demo outline

1. (0:00) The problem in one sentence: releases ship on gut feel.
2. (0:20) Open the release page, seed the demo release.
3. (0:50) Walk the four gates and the four issue cards; point at one fix.
4. (1:40) Create missing test subtasks, complete one, resolve the blocker.
5. (2:30) Edit the spec page, add a reviewer to the single-owner issue, re-run: stamp turns green.
6. (3:15) Ask the Rovo agent "Can we ship v2.4?" and show the answer.
7. (3:45) One line on how it was built: deterministic engine, read-only agent, 28 tests.

Record the video early with a backup take. Upload to YouTube as public.

## 10. Devpost submission checklist

- Category: Apps for Software Teams. Bonus: Best Agents (`rovo:agent` + `rovo:action`).
- Installation link tested from a second account.
- Public YouTube video under five minutes.
- Explanation: Forge project page, Rovo agent with a GET action, Jira and Confluence REST, deterministic engine.
