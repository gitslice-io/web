import { Link } from "@tanstack/react-router";

import { apiRows } from "../AutomationsDocData";
import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode,
  docTextLinkClass
} from "../DocParts";
import {
  OFFICIAL_CATALOG_SNIPPET,
  REUSABLE_TEMPLATE_SNIPPET,
  SCIP_AUTOMATION_SNIPPET,
  SCIP_CLI_SNIPPET,
  WORKER_SCRIPT_SNIPPET,
  officialTemplateRows
} from "./snippets";

export function CodeIntelligenceSection() {
  return (
    <DocSectionCard id="code-intelligence" title="Code intelligence (SCIP uploads)">
      <p>
        Gitslice provides compiler-precise symbol search (<InlineCode>sym:</InlineCode>,{" "}
        <InlineCode>gs search --symbols</InlineCode>, <InlineCode>gs codeintel search</InlineCode>),
        interactive hover, go-to-definition, implementations, and find-references in the web file
        viewer, Unified/Split changeset diffs, CLI (<InlineCode>gs codeintel resolve</InlineCode>),
        and MCP (<InlineCode>find_symbols</InlineCode>, <InlineCode>go_to_definition</InlineCode>,{" "}
        <InlineCode>symbol_hover</InlineCode>, <InlineCode>find_references</InlineCode>). See the
        dedicated{" "}
        <DocLink section="search">Search &amp; Code Intel</DocLink> guide for query syntax,
        polyglot monorepo setups, and 3-tier precision details (or read the{" "}
        <Link
          className={docTextLinkClass}
          params={{ slug: "semantic-symbol-navigation" }}
          to="/blogs/$slug"
        >
          Semantic Symbol Navigation post
        </Link>
        ).
      </p>
      <p>
        <span className="font-semibold text-zinc-950 dark:text-zinc-50">
          Zero tokens, zero secrets, zero custom images:
        </span>{" "}
        add the official first-party reusable templates{" "}
        <InlineCode>//gitslice/automations/codeintel-scip@v2.5.0</InlineCode> (Go default),{" "}
        <InlineCode>//gitslice/automations/codeintel-scip-ts@v2.5.0</InlineCode> (TypeScript/JS),{" "}
        <InlineCode>//gitslice/automations/codeintel-scip-rust@v2.5.0</InlineCode> (Rust/Cargo),{" "}
        <InlineCode>//gitslice/automations/codeintel-scip-jvm@v2.5.0</InlineCode>{" "}
        (Java/Kotlin/Android), or{" "}
        <InlineCode>//gitslice/automations/codeintel-scip-swift@v2.5.0</InlineCode> (Swift/Xcode).
        Every Gitslice automation run authenticates SCIP uploads
        automatically over its scoped run bridge—no <InlineCode>GS_CODEINTEL_TOKEN</InlineCode>{" "}
        or folder <InlineCode>secrets:</InlineCode> required:
      </p>
      <CommandBlock
        label="zero-token reusable SCIP automation examples"
        lang="yaml"
        title=".gitslice/config.yaml"
      >
        {SCIP_AUTOMATION_SNIPPET}
      </CommandBlock>
      <ul className="space-y-2.5">
        <BulletPoint label="Monorepo subprojects, custom indexers & outputs:">
          When <InlineCode>slice</InlineCode> is omitted, both templates auto-resolve the most
          specific slice covering the automation&apos;s folder. Pass{" "}
          <InlineCode>with</InlineCode> inputs <InlineCode>slice</InlineCode>,{" "}
          <InlineCode>workdir</InlineCode> (default <InlineCode>.</InlineCode>),{" "}
          <InlineCode>path_prefix</InlineCode>, <InlineCode>indexer</InlineCode>,{" "}
          <InlineCode>indexer_version</InlineCode> (default <InlineCode>latest</InlineCode>),{" "}
          <InlineCode>install_command</InlineCode>, <InlineCode>scip_args</InlineCode>,{" "}
          <InlineCode>command</InlineCode>, or <InlineCode>scip_file</InlineCode> (default{" "}
          <InlineCode>index.scip</InlineCode>) for subprojects or custom compilers. Each run
          emits <InlineCode>index_id</InlineCode>, <InlineCode>slice</InlineCode>,{" "}
          <InlineCode>commit_id</InlineCode>, <InlineCode>indexer_name</InlineCode>,{" "}
          <InlineCode>document_count</InlineCode>, <InlineCode>symbol_count</InlineCode>, and{" "}
          <InlineCode>occurrence_count</InlineCode> outputs.
        </BulletPoint>
        <BulletPoint label="Per-run security model:">
          The automatic run token is strictly bound to the run&apos;s account, folder/slice, and
          exact commit—cross-account targets, sibling slices outside the run&apos;s folder, and{" "}
          <InlineCode>path_prefix</InlineCode>/<InlineCode>workdir</InlineCode> escapes are
          rejected. Untrusted external public-slice draft runs cannot publish indexes unless
          CI-approved, and non-admins cannot upload indexes from unlanded{" "}
          <InlineCode>--from-changeset</InlineCode> definitions.
        </BulletPoint>
        <BulletPoint label="External CI & local uploads:">
          Running outside Gitslice (GitHub Actions, Buildkite, or locally)? Run any standard SCIP
          indexer (<InlineCode>scip-go</InlineCode>, <InlineCode>scip-typescript</InlineCode>,{" "}
          <InlineCode>scip-python</InlineCode>, <InlineCode>rust-analyzer scip</InlineCode>) and
          upload the <InlineCode>.scip</InlineCode> file with{" "}
          <InlineCode>gs codeintel upload</InlineCode> authenticated via{" "}
          <InlineCode>GS_TOKEN</InlineCode> (or your signed-in <InlineCode>gs</InlineCode>{" "}
          session). The CLI automatically gzips uncompressed indexes and defaults{" "}
          <InlineCode>--commit</InlineCode> to <InlineCode>GITSLICE_COMMIT</InlineCode> (or slice
          head).
        </BulletPoint>
      </ul>
      <CommandBlock label="manage SCIP code intelligence indexes" lang="bash">
        {SCIP_CLI_SNIPPET}
      </CommandBlock>
    </DocSectionCard>
  );
}

export function WorkerScriptsSection() {
  return (
    <DocSectionCard id="worker-scripts" title="Worker scripts">
      <p>
        A worker automation is a standard JavaScript ES module stored under{" "}
        <InlineCode>.gitslice/</InlineCode>. It may import sibling modules from the same{" "}
        <InlineCode>.gitslice</InlineCode> folder and has standard Web APIs (
        <InlineCode>fetch</InlineCode>, <InlineCode>crypto.subtle</InlineCode>,{" "}
        <InlineCode>URL</InlineCode>), with no external npm packages.
      </p>
      <CommandBlock
        label="automation worker script example"
        lang="javascript"
        title="services/billing/.gitslice/scripts/ci.js"
      >
        {WORKER_SCRIPT_SNIPPET}
      </CommandBlock>
      <DocTable
        ariaLabel="worker script API"
        firstColMono
        head={["API", "Purpose"]}
        rows={apiRows}
      />
    </DocSectionCard>
  );
}

export function ReusableTemplatesSection() {
  return (
    <DocSectionCard id="reusable-templates" title="Reusable automation templates">
      <p>
        Publish a reusable template in any regular folder outside{" "}
        <InlineCode>.gitslice/</InlineCode> as a standalone{" "}
        <InlineCode>&lt;name&gt;.yaml</InlineCode> file (with any relative{" "}
        <InlineCode>bash.script</InlineCode> or <InlineCode>worker</InlineCode> files beside it).
        Because standalone templates cannot attach to events on their own, editing them does not
        require <InlineCode>.gitslice/</InlineCode> admin approval. Callers invoke a template with{" "}
        <InlineCode>action.uses</InlineCode>, pass static or interpolated parameters via{" "}
        <InlineCode>with</InlineCode>, and bind folder secrets by name or slot mapping. Unbound
        template inputs automatically appear on the caller&apos;s manual Run modal and CLI prompt.
      </p>
      <CommandBlock
        label="template and caller example"
        lang="yaml"
        title="deploy-cloudrun.yaml + .gitslice/config.yaml"
      >
        {REUSABLE_TEMPLATE_SNIPPET}
      </CommandBlock>
      <ul className="space-y-2.5">
        <BulletPoint label="Pinning rules:">
          Same-account references may omit a version pin to follow the caller&apos;s tree live, or
          pin <InlineCode>@&lt;slice-tag&gt;</InlineCode> /{" "}
          <InlineCode>@sha256:&lt;commit&gt;</InlineCode>. Cross-account references must always
          pin an immutable public slice tag or commit SHA. To publish a versioned template for
          other accounts, expose its folder in a public slice and cut an immutable tag with{" "}
          <InlineCode>gs tag create v1.0.0</InlineCode>, then inspect it with{" "}
          <InlineCode>
            gs auto inspect //&lt;account&gt;/&lt;folder&gt;/&lt;name&gt;@v1.0.0
          </InlineCode>
          .
        </BulletPoint>
        <BulletPoint label="Caller-bounded security ceilings:">
          Secrets always resolve from the caller&apos;s folder (never the template&apos;s). A
          template cannot reveal secrets, use <InlineCode>egress: direct</InlineCode>, or exceed
          the caller&apos;s explicit <InlineCode>timeout</InlineCode> without caller opt-in.
          Cross-account callers must also allowlist every host the template declares in{" "}
          <InlineCode>network</InlineCode>.
        </BulletPoint>
      </ul>
    </DocSectionCard>
  );
}

export function OfficialTemplatesSection() {
  return (
    <DocSectionCard id="official-templates" title="Official first-party automations">
      <p>
        The public{" "}
        <Link
          className={docTextLinkClass}
          params={{ account: "gitslice", slice: "automations" }}
          to="/slices/$account/$slice"
        >
          gitslice/automations
        </Link>{" "}
        slice publishes ready-to-use standalone templates. Third-party integrations run
        exclusively with sealed secrets through HTTP-Gate (no <InlineCode>reveal</InlineCode> or{" "}
        <InlineCode>egress: direct</InlineCode> required), and code-intelligence/validation
        templates require zero user secrets.
      </p>
      <DocTable
        ariaLabel="Official first-party automation templates"
        firstColMono
        head={["Template", "Secret, network & outputs"]}
        rows={officialTemplateRows}
      />
      <CommandBlock
        label="first-party catalog examples"
        lang="yaml"
        title=".gitslice/config.yaml"
      >
        {OFFICIAL_CATALOG_SNIPPET}
      </CommandBlock>
    </DocSectionCard>
  );
}
