import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AnalyzeChangesetImpactResponse } from "../../api/types";
import { ImpactCard } from "./ImpactCard";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    to,
    ...rest
  }: {
    children: React.ReactNode;
    params?: { id?: string };
    to: string;
  }) => (
    <a href={to.replace("$id", params?.id ?? "")} {...rest}>
      {children}
    </a>
  )
}));

describe("ImpactCard", () => {
  it("shows clean implementation-only summary only when analysis is complete with no config/skipped files", () => {
    const impact: AnalyzeChangesetImpactResponse = {
      baseCommitId: "sha256:base",
      baseTreeId: "tree_1",
      changedSymbols: [],
      changesetId: "cs_1",
      coverage: {
        analysisState: "complete",
        analyzedCodeFiles: 2,
        configFiles: 0,
        exactIndexedFiles: 2,
        filesTruncated: false,
        heuristicFiles: 0,
        indexers: ["scip-go"],
        limitations: [],
        mappedIndexedFiles: 0,
        nonCodeFiles: 0,
        openChangesetsTruncated: false,
        precision: "precise",
        skippedFiles: 0,
        totalChangedFiles: 2,
        unknownFiles: 0
      },
      downstreamDirectories: [],
      downstreamDirectoryCount: 0,
      files: [],
      implementationOnlyFiles: 2,
      observedExternalReferences: 0,
      patchsetId: "ps_1",
      publicApiChangeCount: 0,
      publicApiChangedFiles: 0,
      resultTreeId: "tree_2",
      semanticConflicts: [],
      symbolsTruncated: false,
      totalChangedSymbols: 0
    };
    render(<ImpactCard impact={impact} />);
    expect(screen.getByText(/Implementation-only across 2 analyzed files/i)).toBeInTheDocument();
    expect(screen.getByText("SCIP 100%")).toBeInTheDocument();
  });

  it("auto-expands semantic conflicts with peer link and renders signature diff and jump button", () => {
    const onJump = vi.fn();
    const impact: AnalyzeChangesetImpactResponse = {
      baseCommitId: "sha256:base",
      baseTreeId: "tree_1",
      changedSymbols: [
        {
          changeKind: "signature_changed",
          externalReferenceCount: 3,
          implementations: [],
          implementationsTruncated: false,
          inChangedFileReferenceCount: 1,
          indexedCommitId: "sha256:base",
          kind: "function",
          name: "Charge",
          newLine: 12,
          newSignature: "func Charge(id string, cents int64) error",
          observedImplementationCount: 0,
          observedReferenceCount: 4,
          oldLine: 12,
          oldSignature: "func Charge(id string) error",
          path: "/acme/app/api/charge.go",
          precision: "precise",
          receiver: "",
          references: [],
          referencesTruncated: false,
          scipSymbol: "scip-go gomod acme api/Charge().",
          visibility: "public"
        }
      ],
      changesetId: "cs_1",
      coverage: {
        analysisState: "complete",
        analyzedCodeFiles: 1,
        configFiles: 0,
        exactIndexedFiles: 1,
        filesTruncated: false,
        heuristicFiles: 0,
        indexers: ["scip-go"],
        limitations: [],
        mappedIndexedFiles: 0,
        nonCodeFiles: 0,
        openChangesetsTruncated: false,
        precision: "precise",
        skippedFiles: 0,
        totalChangedFiles: 1,
        unknownFiles: 0
      },
      downstreamDirectories: [
        {
          affectedFileCount: 2,
          externalReferenceCount: 3,
          path: "/acme/app/web",
          sampleSymbols: ["Charge"]
        }
      ],
      downstreamDirectoryCount: 1,
      files: [],
      implementationOnlyFiles: 0,
      observedExternalReferences: 3,
      patchsetId: "ps_1",
      publicApiChangeCount: 1,
      publicApiChangedFiles: 1,
      resultTreeId: "tree_2",
      semanticConflicts: [
        {
          definitionPath: "/acme/app/api/charge.go",
          evidenceLevel: "file_overlap",
          kind: "peer_touches_referencing_file",
          peerAuthor: "agent_bob",
          peerChangesetHandle: "cs_aabbcc",
          peerChangesetId: "cs_aabbccddeeff",
          peerChangesetTitle: "Refactor checkout",
          peerPatchsetId: "ps_2",
          precision: "precise",
          referenceLine: 42,
          referencePath: "/acme/app/web/checkout.go",
          scipSymbol: "scip-go gomod acme api/Charge().",
          severity: "medium",
          summary: "Charge signature changed"
        }
      ],
      symbolsTruncated: false,
      totalChangedSymbols: 1
    };

    render(<ImpactCard impact={impact} onJumpToFile={onJump} pathPrefix="/acme/app" />);
    expect(screen.getByText(/1 open changeset overlap/i)).toBeInTheDocument();
    expect(screen.getByText("cs_aabbcc")).toHaveAttribute("href", "/cs/aabbccddeeff".slice(0, 14));
    expect(screen.getByText(/- func Charge\(id string\) error/)).toBeInTheDocument();
    expect(screen.getByText(/\+ func Charge\(id string, cents int64\) error/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "api/charge.go:12" }));
    expect(onJump).toHaveBeenCalledWith("/acme/app/api/charge.go");
  });
});
