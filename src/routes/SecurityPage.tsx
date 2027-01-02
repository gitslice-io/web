import { Link } from "@tanstack/react-router";

import {
  GITHUB_MIRROR_URL,
  RELEASES_URL,
  SECURITY_EMAIL,
  SitePageHeader,
  SiteSection
} from "./site/SitePageChrome";

const securityControls: Array<{ title: string; body: string }> = [
  {
    title: "Encryption in transit and at rest",
    body: "All web, API, Git, and CLI traffic is encrypted over TLS. Folder secrets are stored encrypted at rest, decrypted only for an authorized check or workflow run, and fail closed pre-launch if any declared secret is missing at the defining folder."
  },
  {
    title: "Sealed secrets & host-bound egress",
    body: "By default, workflow workers and HTTP-gated containers receive opaque secret placeholders rather than plaintext tokens. Values are unwrapped only on outbound HTTPS requests to hosts you explicitly allowlist in network:, and all logs, step outputs, and attached agent transcripts are scrubbed before storage."
  },
  {
    title: "Server-enforced admission & harness protection",
    body: "Every landing is admitted by the server against unified .gitslice/config.yaml path owners, required CI checks, human-only approval rules, and optional cross-model agent approval gates (owners.agent_approval with different_family / require_trusted_attestation, require_resolved_p0_p1, and block_on_changes_requested). Changes under .gitslice/ — and agent guides like AGENTS.md or CLAUDE.md when protect_agent_harness: true is enabled — always require account owner or admin approval."
  },
  {
    title: "Contributor, preview & agent isolation",
    body: "Draft patchsets from untrusted contributors require explicit maintainer approval (gs cs approve-ci) before running secretless external CI, and explicit secret authorization (gs cs allow-secrets) before injecting folder secrets—code review approval never silently unlocks CI secrets. Draft workflow previews (--from-changeset) require account-admin authority when using secrets, reveal, or self-hosted runners and stay strictly isolated from real check verdicts, submit gates, and cache writes, while capability-based RunAccess preserves private-folder privacy on run logs and artifacts. Cross-folder slice: workflows that use secrets, runs_on runners, or agent writes require explicit account-admin grants (gs workflow grant-slice) pinned to the target slice's version, checkout scope hash, and workflow authority digest, failing closed on expansion or revocation. Coding agents authenticate with scoped, revocable API keys and dedicated agent identities, can be restricted from human-only gates and manual runbooks, and run BYOA agent workflows inside isolated runner sandboxes."
  },
  {
    title: "Caller-bounded template ceilings",
    body: "Standalone reusable workflow templates live outside .gitslice/, never read secrets from the template's folder, cannot escalate to plaintext reveal or direct internet egress without explicit caller opt-in, and require immutable tag or commit SHA pins across accounts."
  },
  {
    title: "Self-hosted OIDC SSO & open-source auditability",
    body: "Gitslice is licensed under Apache 2.0 and developed in the open. Self-hosted deployments support any standard OIDC provider (Okta, Google Workspace, GitHub, Dex, Authentik, Keycloak) with PKCE, and every slice remains cloneable over standard Git or mirrored in real time."
  }
];

export function SecurityPage() {
  return (
    <article className="mx-auto w-full max-w-4xl pb-16">
      <SitePageHeader
        description="How Gitslice protects your source code, encrypted folder secrets, CI runners, and agent workflows — and how to report a vulnerability."
        eyebrow="Trust & Security"
        title="Security at Gitslice"
        updated="2027-01-02"
      />

      <section className="border-b border-slate-200/80 py-8 dark:border-zinc-800/80">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Security architecture
        </h2>
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {securityControls.map((item) => (
            <div
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/50"
              key={item.title}
            >
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-zinc-400">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <SiteSection id="verified-installs" title="Verified CLI releases">
        <p>
          The installer at{" "}
          <a
            className="font-mono text-xs font-medium text-sky-700 underline underline-offset-4 dark:text-sky-300"
            href="/install.sh"
          >
            https://gitslice.io/install.sh
          </a>{" "}
          downloads prebuilt <code className="font-mono text-xs">gs</code> binaries from{" "}
          <a
            className="font-mono text-xs font-medium text-sky-700 underline underline-offset-4 dark:text-sky-300"
            href={RELEASES_URL}
          >
            gitslice.io/releases
          </a>{" "}
          and verifies SHA-256 checksums before installation. You can also build directly from
          source with Go:
        </p>
        <pre
          aria-label="Build gs CLI from source"
          className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs text-slate-100 dark:border-zinc-800"
          role="region"
          tabIndex={0}
        >
          <code>go install gitslice.io/gitslice/cmd/gs@latest</code>
        </pre>
        <p>
          Full source code is auditable on{" "}
          <Link
            className="font-medium text-sky-700 underline underline-offset-4 dark:text-sky-300"
            params={{ account: "gitslice", slice: "gitslice" }}
            to="/slices/$account/$slice"
          >
            gitslice/gitslice
          </Link>{" "}
          and mirrored to{" "}
          <a
            className="font-medium text-sky-700 underline underline-offset-4 dark:text-sky-300"
            href={GITHUB_MIRROR_URL}
            rel="noopener noreferrer"
            target="_blank"
          >
            GitHub
          </a>
          .
        </p>
      </SiteSection>

      <SiteSection id="disclosure" title="Responsible vulnerability disclosure">
        <p>
          If you discover a security vulnerability in Gitslice, please report it privately to{" "}
          <a
            className="font-medium text-sky-700 underline underline-offset-4 dark:text-sky-300"
            href={`mailto:${SECURITY_EMAIL}`}
          >
            {SECURITY_EMAIL}
          </a>{" "}
          before opening a public issue. Our RFC 9116 metadata is published at{" "}
          <a
            className="font-mono text-xs font-medium text-sky-700 underline underline-offset-4 dark:text-sky-300"
            href="/.well-known/security.txt"
          >
            /.well-known/security.txt
          </a>
          .
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Include reproduction steps, affected endpoints or CLI commands, and potential impact.</li>
          <li>We acknowledge reports within 2 business days and coordinate remediation and disclosure timelines with you.</li>
          <li>Please avoid testing against other users&apos; private slices or running denial-of-service traffic against production.</li>
        </ul>
      </SiteSection>
    </article>
  );
}
