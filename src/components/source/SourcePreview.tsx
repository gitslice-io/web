import type { SliceRef } from "../../api/types";
import { projectRoot } from "../../lib/repoLinks";
import { DiagramViewer } from "./DiagramViewer";
import { JsonLinesViewer } from "./JsonLinesViewer";
import { JsonViewer } from "./JsonViewer";
import { LogViewer } from "./LogViewer";
import { MarkdownViewer } from "./MarkdownViewer";
import { NotebookViewer } from "./NotebookViewer";
import type { PreviewKind } from "./sourceUtils";
import { StructuredViewer } from "./StructuredViewer";
import { TableViewer } from "./TableViewer";
import { useRepoImageLoader } from "./useRepoImageLoader";

export interface SourceCodeLocationTarget {
  commitId?: string;
  line: number;
  path: string;
}

export interface SourceCodeRepoContext {
  changesetId?: string;
  commitId: string;
  includedPaths?: string[];
  patchsetId?: string;
  rootTreeId?: string;
  slice?: SliceRef;
  onOpenLocation?(target: SourceCodeLocationTarget): void;
  onOpenPath(path: string): void;
}

export function SourcePreview({
  code,
  kind,
  path,
  repo
}: {
  code: string;
  kind: PreviewKind;
  path: string;
  repo?: SourceCodeRepoContext;
}) {
  switch (kind) {
    case "markdown":
      return <RepoMarkdown code={code} path={path} repo={repo} />;
    case "table":
      return <TableViewer path={path} source={code} />;
    case "json":
      return <JsonViewer source={code} />;
    case "jsonl":
      return <JsonLinesViewer source={code} />;
    case "structured":
      return (
        <StructuredViewer
          format={path.toLowerCase().endsWith(".toml") ? "toml" : "yaml"}
          source={code}
        />
      );
    case "notebook":
      return <NotebookViewer source={code} />;
    case "diagram":
      return <DiagramViewer path={path} source={code} />;
    case "log":
      return <LogViewer source={code} />;
  }
}

// RepoMarkdown is a markdown file shown from the repository: its relative
// links open inside the app and its relative images load from the repository.
function RepoMarkdown({
  code,
  path,
  repo
}: {
  code: string;
  path: string;
  repo?: SourceCodeRepoContext;
}) {
  const loadImage = useRepoImageLoader(repo?.commitId ?? "", repo?.slice);
  if (!repo) {
    return <MarkdownViewer source={code} />;
  }
  const directory = path.slice(0, path.lastIndexOf("/"));
  return (
    <MarkdownViewer
      links={{
        directory,
        loadImage,
        onOpenPath: repo.onOpenPath,
        root: projectRoot(repo.includedPaths, path)
      }}
      source={code}
    />
  );
}
