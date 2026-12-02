# image: node:22-alpine
# cache: /root/.npm shared
# on: push main, pull_request
#
# What n8n's verification checks: the package builds and passes the
# community-node lint.
set -eu
npm ci --no-audit --no-fund
npm run lint
npm run build
