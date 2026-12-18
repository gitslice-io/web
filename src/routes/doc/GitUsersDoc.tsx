import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode,
  PageHeader
} from "./DocParts";
import { gitQuestions, gitTranslations } from "./gitUsersData";

export function GitUsersDoc() {
  return (
    <div>
      <PageHeader
        description="Start here if your muscle memory is built around repos, branches, local commits, and pull requests. Gitslice keeps familiar boundaries while simplifying the write and review path."
        section="git-users"
        title="For Git Users"
      />

      <DocSectionCard id="git-to-gitslice" title="Git to Gitslice">
        <DocTable
          ariaLabel="Git to Gitslice terminology mapping"
          head={["Git habit or term", "Gitslice equivalent"]}
          rows={gitTranslations}
        />
      </DocSectionCard>

      <DocSectionCard id="daily-workflow" title="Familiar workflow, native land">
        <CommandBlock label="daily workflow commands" lang="bash">{`gs auth login
gs init <account>/<slice> ~/work/project
cd ~/work/project
# edit files (flat at ./ for single-path slices, or <account>/... for multi-path slices)
gs status
gs diff
gs push -m "change title"
gs land --wait`}</CommandBlock>
        <p>
          The key shift: you do not create local commits or manage feature branches before review.
          Your changeset is the review unit (updated with <InlineCode>gs push</InlineCode>), and{" "}
          <InlineCode>gs land</InlineCode> creates the accepted native commit on{" "}
          <InlineCode>refs/accounts/&lt;account&gt;/main</InlineCode>. Need to bring an existing Git
          repo over first? Run{" "}
          <InlineCode>gs import &lt;repo-url&gt; --mount //&lt;account&gt;/&lt;project&gt;</InlineCode>{" "}
          or <InlineCode>gs migrate github &lt;owner/repo&gt;</InlineCode>, or attach a{" "}
          <DocLink hash="follower-mode" section="mirrors">
            Git mirror
          </DocLink>{" "}
          in follower mode (
          <InlineCode>--mode follow --open-prs</InlineCode>) to keep GitHub as source of truth. For
          commit-exact search without cloning everything locally, run{" "}
          <InlineCode>gs search &lt;query&gt;</InlineCode> (or use <InlineCode>/search</InlineCode>{" "}
          in the web UI). Wondering when to use Gitslice vs. plain Git? See{" "}
          <DocLink section="vs-worktrees">vs. Git</DocLink>.
        </p>
      </DocSectionCard>

      <DocSectionCard id="local-hooks" title="Local hooks (.gitslice/config.yaml)">
        <p>
          Gitslice workspaces do not carry a <InlineCode>.git/</InlineCode> directory, so local
          pre-commit formatters, fast linters, and commit-message checks live under{" "}
          <InlineCode>hooks:</InlineCode> in versioned{" "}
          <InlineCode>.gitslice/config.yaml</InlineCode> files:
        </p>
        <CommandBlock label="example .gitslice/config.yaml hooks" lang="yaml" title=".gitslice/config.yaml">{`version: 1
hooks:
  - name: format-go
    events: [pre-create, pre-modify]
    paths: ["**/*.go"]
    run: "gofmt -w $GS_CHANGED_FILES"
    timeout: 60s
    autofix: true
  - name: commit-msg-format
    events: [commit-msg]
    run: "echo \\"$GS_MESSAGE\\" | grep -qE '^(feat|fix|chore|docs):'"`}</CommandBlock>
        <CommandBlock label="local hooks commands" lang="bash">{`gs hooks status                           # inspect hooks in the workspace base .gitslice/config.yaml and trust state
gs hooks trust                            # explicitly opt in for this workspace
gs hooks trust --slice <account>/<slice>  # trust unchanged landed hooks across workspaces of a slice
gs hooks run pre-create                   # run matching trusted hooks on demand
gs push -m "fix: typo" --no-verify        # bypass local hooks for one command`}</CommandBlock>
        <ul className="space-y-2.5">
          <BulletPoint label="Landed base only + explicit trust:">
            Gitslice reads <InlineCode>hooks:</InlineCode> in{" "}
            <InlineCode>.gitslice/config.yaml</InlineCode> strictly from the
            workspace&apos;s landed base snapshot (never unreviewed local edits) and never executes
            hooks until you opt in with <InlineCode>gs hooks trust</InlineCode> (or per slice on
            this machine with <InlineCode>gs hooks trust --slice &lt;account/slice&gt;</InlineCode>,
            revoked via <InlineCode>gs hooks untrust --slice &lt;account/slice&gt;</InlineCode>). If
            the landed file changes after <InlineCode>gs sync</InlineCode>, you are prompted to
            re-trust it.
          </BulletPoint>
          <BulletPoint label="Autofix re-scanning:">
            When a hook sets <InlineCode>autofix: true</InlineCode> and exits 0,{" "}
            <InlineCode>gs create</InlineCode> and <InlineCode>gs modify</InlineCode> re-scan
            modified files so formatted changes are uploaded in the same patchset.
          </BulletPoint>
          <BulletPoint label="Environment variables:">
            Each hook receives <InlineCode>GS_HOOK_EVENT</InlineCode>,{" "}
            <InlineCode>GS_HOOK_NAME</InlineCode>, <InlineCode>GS_WORKSPACE_ROOT</InlineCode>,{" "}
            <InlineCode>GS_CHANGED_FILES</InlineCode> (newline-separated paths matching{" "}
            <InlineCode>paths</InlineCode>), and <InlineCode>GS_MESSAGE</InlineCode>. Validate
            syntax anytime with <InlineCode>gs validate</InlineCode>.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <section
        className="doc-section mt-9 scroll-mt-20 border-t border-slate-200/80 pt-8 outline-none dark:border-zinc-800/80"
        id="faq"
        tabIndex={-1}
      >
        <p className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Common questions
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {gitQuestions.map((item) => (
            <article
              className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
              key={item.question}
            >
              <h2 className="text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
                {item.question}
              </h2>
              <p className="mt-1.5 text-sm leading-6 text-slate-600 [overflow-wrap:anywhere] dark:text-zinc-400">
                {item.answer}
              </p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
