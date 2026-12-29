export const configExamples: Record<string, string> = {
  config: `version: 2
owners:
  require_human_review_for_agents: true
  protect_agent_harness: true
  rules:
    - paths: ["proto/**", "api/**"]
      owners: ["@acme/api-owners", "alice"]
      require: 2
      require_human: 1
    - paths: ["**"]
      owners: ["@acme/maintainers"]
      require: 1

merge:
  merge_on_submit: true
  rules:
    - paths: ["**/go.sum"]
      merge: union
    - paths: ["**"]
      merge: ast

cache:
  mounts:
    - name: go-build
      mount_path: .cache/go-build
      key: "go-{{os}}-{{arch}}-{{hash('go.sum')}}"
      fallback_keys: ["go-{{os}}-{{arch}}-"]
      retention: 7d
      write_on: [pass]

hooks:
  - name: format-go
    events: [pre-create, pre-modify]
    paths: ["**/*.go"]
    run: 'gofmt -w $GS_CHANGED_FILES'
    autofix: true

agent:
  harnesses: [claude, codex, agy]
  guides: ["docs/architecture.md"]
  verify:
    - name: unit
      run: "go test ./..."

defaults:
  runs_on: pool
  container:
    build:
      dockerfile: .gitslice/Dockerfile
      inputs: [go.mod, go.sum]
  caches:
    - key: "go-build-\${{ hashFiles('go.sum') }}"
      restore_keys: ["go-build-"]
      paths: [/cache/go-build]
      share_with_untrusted_read: true
  env:
    GOFLAGS: "-mod=readonly"
  timeout: "20m"
  check:
    local_ci: trusted

services:
  postgres:
    image: postgres:16@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
    env:
      POSTGRES_PASSWORD: test
    ready: pg_isready -U postgres

checks:
  unit:
    description: Go unit tests
    paths: ["**/*.go", "**/go.mod", "**/go.sum"]
    run: "go test ./..."
  e2e-postgres:
    description: PostgreSQL integration tests
    paths: ["server/**", "cmd/**"]
    services: [postgres]
    run: "go test -tags=e2e ./server/postgres/..."`,

  workflows: `# .gitslice/workflows/deploy-server.yaml
version: 2
name: Deploy Server
on:
  push:
    paths: ["cmd/server/**", "server/**", "go.mod", "go.sum"]
  manual:
    roles: [admin, writer]
    confirm: "Deploy server to production?"

concurrency:
  group: prod-server
  scope: account
  policy: collapse-queued

retry:
  max_attempts: 1

timeout: 15m

steps:
  - id: build
    runs_on: hosted
    bash:
      runtime: go
      checkout: folder
      caches:
        - key: "go-\${{ hashFiles('go.sum') }}"
          restore_keys: ["go-"]
          paths: [.cache/go-build, /go/pkg/mod]
      run: |
        CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o /tmp/server ./cmd/server
        gs-run artifact upload server /tmp/server

  - id: deploy
    runs_on:
      self_hosted: [prod-vm]
      host_exec: true
    bash:
      checkout: none
      run: |
        gs-run artifact download server /opt/app/releases/$GITSLICE_COMMIT/server
        /opt/app/bin/activate.sh "$GITSLICE_COMMIT"`,

  templates: `# //acme/templates/deploy-cloudrun.yaml
version: 2
kind: template
description: Deploy a service to Google Cloud Run
inputs:
  service:
    type: string
    required: true
outputs:
  revision_url:
    description: "Deployed Cloud Run revision URL"
secrets: [GCP_SA_KEY]
reveal: [GCP_SA_KEY]
egress: direct
runs_on: hosted
bash:
  runtime: cloud
  script: deploy-cloudrun.sh`,

  slice: `# //acme/.gitslice/slices/billing.yaml
version: 1
description: Billing service and shared money library
paths:
  - //acme/services/billing
  - //acme/libs/money
mirror:
  mode: push
  url: https://github.com/acme/billing.git
  branch: main
  token_secret: GITHUB_MIRROR_TOKEN
  mirror_changesets: true
  open_pull_requests: true
  pr_identity: author`
};
