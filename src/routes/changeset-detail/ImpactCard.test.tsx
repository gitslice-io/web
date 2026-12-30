import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AnalyzeChangesetImpactResponse } from "../../api/types";
import { ImpactCard } from "./ImpactCard";

afterEach(() => {
  cleanup();
});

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

  it("applies safe wrapping and containment classes for long symbols, file paths, signatures, overlaps, and downstream dirs", () => {
    const longSymbol = "TestS3ObjectStoreMultipartPackedEdgeAndLogArchiveE2E";
    const longPath = "/gitslice/src/tests/cli/slice_git_mirror_reconcile_e2e_test.go";
    const longDir = "/gitslice/src/internal/services/codeintel/semantic/impact/downstream";
    const longOldSig =
      "func TestS3ObjectStoreMultipartPackedEdgeAndLogArchiveE2E(t *testing.T, store *S3ObjectStore)";
    const longNewSig =
      "func TestS3ObjectStoreMultipartPackedEdgeAndLogArchiveE2E(t *testing.T, store *S3ObjectStore, opts *MultipartArchiveOptions)";
    const longNote =
      "Skipped unindexed generated file /gitslice/src/gen/very_long_unbroken_generated_proto_bundle_descriptor_pb.go";

    const impact: AnalyzeChangesetImpactResponse = {
      baseCommitId: "sha256:base",
      baseTreeId: "tree_1",
      changedSymbols: [
        {
          changeKind: "signature_changed",
          externalReferenceCount: 2,
          implementations: [],
          implementationsTruncated: false,
          inChangedFileReferenceCount: 1,
          indexedCommitId: "sha256:base",
          kind: "function",
          name: longSymbol,
          newLine: 150,
          newSignature: longNewSig,
          observedImplementationCount: 0,
          observedReferenceCount: 3,
          oldLine: 148,
          oldSignature: longOldSig,
          path: longPath,
          precision: "precise",
          receiver: "",
          references: [],
          referencesTruncated: false,
          scipSymbol: "",
          visibility: "public"
        }
      ],
      changesetId: "cs_long",
      coverage: {
        analysisState: "complete",
        analyzedCodeFiles: 4,
        configFiles: 0,
        exactIndexedFiles: 1,
        filesTruncated: false,
        heuristicFiles: 3,
        indexers: ["scip-go"],
        limitations: [longNote],
        mappedIndexedFiles: 0,
        nonCodeFiles: 0,
        openChangesetsTruncated: false,
        precision: "precise",
        skippedFiles: 0,
        totalChangedFiles: 4,
        unknownFiles: 0
      },
      downstreamDirectories: [
        {
          affectedFileCount: 1,
          externalReferenceCount: 2,
          path: longDir,
          sampleSymbols: [longSymbol]
        }
      ],
      downstreamDirectoryCount: 1,
      files: [],
      implementationOnlyFiles: 0,
      observedExternalReferences: 2,
      patchsetId: "ps_long",
      publicApiChangeCount: 11,
      publicApiChangedFiles: 4,
      resultTreeId: "tree_2",
      semanticConflicts: [
        {
          definitionPath: longPath,
          evidenceLevel: "file_overlap",
          kind: "peer_touches_referencing_file",
          peerAuthor: "very_long_agent_username",
          peerChangesetHandle: "cs_very_long_changeset_handle_123456",
          peerChangesetId: "cs_112233445566",
          peerChangesetTitle: "Long conflict",
          peerPatchsetId: "ps_peer",
          precision: "precise",
          referenceLine: 214,
          referencePath: longPath,
          scipSymbol: "",
          severity: "high",
          summary: "Overlap",
          symbolName: longSymbol
        }
      ],
      symbolsTruncated: true,
      totalChangedSymbols: 45
    };

    const { rerender } = render(<ImpactCard impact={impact} onJumpToFile={vi.fn()} />);

    const card = screen.getByRole("region", { name: "Semantic impact summary" });
    expect(card).toHaveClass("min-w-0", "max-w-full", "overflow-hidden");

    const toggleButton = screen.getByRole("button", { name: /Hide/i });
    expect(toggleButton).toHaveClass("shrink-0");
    expect(toggleButton.parentElement).toHaveClass("min-w-0", "max-w-full", "flex-wrap");

    const symbolNode = screen.getByText(longSymbol, { selector: "span" });
    expect(symbolNode).toHaveClass("min-w-0", "max-w-full", "[overflow-wrap:anywhere]");
    expect(symbolNode).not.toHaveClass("whitespace-nowrap", "truncate");

    const pathButton = screen.getByRole("button", { name: `${longPath}:150` });
    expect(pathButton).toHaveClass("min-w-0", "max-w-full", "text-left", "[overflow-wrap:anywhere]");
    expect(pathButton).not.toHaveClass("whitespace-nowrap", "truncate");

    const rowInnerGroup = symbolNode.parentElement;
    expect(rowInnerGroup).toHaveClass("min-w-0", "max-w-full", "flex-wrap");
    const rowOuter = rowInnerGroup?.parentElement;
    expect(rowOuter).toHaveClass("min-w-0", "max-w-full", "flex-wrap");
    const listItem = rowOuter?.parentElement;
    expect(listItem).toHaveClass("min-w-0", "max-w-full");
    expect(listItem?.parentElement).toHaveClass("min-w-0", "max-w-full", "overflow-hidden");

    const oldSigNode = screen.getByText(`- ${longOldSig}`);
    const newSigNode = screen.getByText(`+ ${longNewSig}`);
    expect(oldSigNode).toHaveClass("min-w-0", "max-w-full", "[overflow-wrap:anywhere]");
    expect(oldSigNode).not.toHaveClass("truncate", "whitespace-nowrap");
    expect(newSigNode).toHaveClass("min-w-0", "max-w-full", "[overflow-wrap:anywhere]");
    expect(newSigNode).not.toHaveClass("truncate", "whitespace-nowrap");
    expect(oldSigNode.parentElement).toHaveClass("w-full", "min-w-0", "max-w-full");

    const conflictPathNode = screen.getByText(`${longPath}:214`);
    expect(conflictPathNode).toHaveClass("[overflow-wrap:anywhere]");
    expect(conflictPathNode).not.toHaveClass("whitespace-nowrap");

    const conflictSymbolNode = screen.getByText(longSymbol, { selector: "code" });
    expect(conflictSymbolNode).toHaveClass("[overflow-wrap:anywhere]");
    expect(conflictSymbolNode).not.toHaveClass("whitespace-nowrap");

    const dirPathNode = screen.getByText(longDir);
    expect(dirPathNode).toHaveClass("min-w-0", "max-w-full", "[overflow-wrap:anywhere]");
    expect(dirPathNode.parentElement).toHaveClass("min-w-0", "max-w-full", "flex-wrap");

    const noteNode = screen.getByText(`Notes: ${longNote}`);
    expect(noteNode).toHaveClass("min-w-0", "max-w-full", "[overflow-wrap:anywhere]");

    // Also verify the non-interactive file path span when onJumpToFile is omitted.
    rerender(<ImpactCard impact={impact} />);
    const pathSpan = screen.getByText(`${longPath}:150`, { selector: "span" });
    expect(pathSpan).toHaveClass("min-w-0", "max-w-full", "[overflow-wrap:anywhere]");
    expect(pathSpan).not.toHaveClass("whitespace-nowrap", "truncate");
  });
});
