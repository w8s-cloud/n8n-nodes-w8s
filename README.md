# n8n-nodes-w8s

[n8n](https://n8n.io) nodes for [w8s](https://www.w8s.cloud) pipelines:
start a run of a repository's pipeline in one of your clusters, wait for
it, read, cancel and rerun runs, and start a workflow when a run finishes.

Every call goes to the w8s hub's API as the person who connected the
credential, so a workflow can do what that person may do in the
organisation, and nothing more.

## Nodes

**w8s**

| Resource | Operation | What it does |
|---|---|---|
| Pipeline Run | Start | Runs a pipeline of a connected repository at a branch (its head commit, or one you name), with parameters and an environment. Optionally waits until the run has finished. |
| Pipeline Run | Get | One run by ID or URL. |
| Pipeline Run | Get Many | A cluster's latest runs, newest first. |
| Pipeline Run | Cancel | Stops a run that is still going. |
| Pipeline Run | Rerun | Starts a run again: same commit, same parameters. |
| Cluster | Get Many | Your organisation's clusters. |

Without a cluster, Start runs where the repository builds (its build
cluster in w8s), else on the environment's cluster, as the web app's Run
button does. Every run output has a `url` to the run in w8s.

**w8s Trigger** polls a cluster's runs and fires once for each run that
finishes Failed, Succeeded or Cancelled (you choose), optionally only for
one repository, pipeline or branch.

## Credentials

**w8s OAuth2 API.** Click *Connect* and sign in to w8s. The credential
uses w8s's Keycloak client `w8s-n8n` (code flow with PKCE, no client
secret) and keeps a refresh token, so workflows run unattended.

Callback URLs the client accepts today:

- n8n Cloud: `https://oauth.n8n.cloud/oauth2/callback`
- a local n8n on port 5678: `http://localhost:5678/rest/oauth2-credential/callback`

A self-hosted n8n elsewhere needs its own callback
(`<your n8n URL>/rest/oauth2-credential/callback`) added to w8s: ask us
until organisations can add it themselves.

*Hub URL* is `https://www.w8s.cloud` unless you run your own hub.

## Development

```
npm ci
npm run dev     # n8n with these nodes on http://localhost:5678
npm run lint
npm run build
```

CI is the repository's own `.w8s/pipeline/`, run by w8s.

## Licence

MIT
