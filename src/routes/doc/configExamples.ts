export const configExamples: Record<string, string> = {
  config: `version: 1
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
  image: golang:1.24
  timeout: "15m"
  cache: ["/go/pkg/mod"]

checks:
  unit:
    description: Go unit tests
    paths: ["**/*.go", "**/go.mod", "**/go.sum"]
    runs_on: [ci]
    run: "go test ./..."

automations:
  release-notes:
    description: Draft release notes on submit
    on: [changeset.submitted]
    action:
      bash:
        run: "./scripts/release-notes.sh"`,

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
