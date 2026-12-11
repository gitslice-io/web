import { describe, expect, it } from "vitest";

import { appendCheckLogChunk, createEmptyCheckLogBuffer } from "./CheckRunLogTail";

describe("CheckRunLogTail log buffer", () => {
  it("deduplicates log chunks by seq and trims to maxChars", () => {
    let buf = createEmptyCheckLogBuffer();
    buf = appendCheckLogChunk(buf, { seq: "1", chunk: "line1\n" }, 20);
    buf = appendCheckLogChunk(buf, { seq: "1", chunk: "duplicate\n" }, 20);
    buf = appendCheckLogChunk(buf, { seq: "2", chunk: "line2\n" }, 20);
    expect(buf.text).toBe("line1\nline2\n");
    expect(buf.chunkCount).toBe(2);
    expect(buf.lastSeq).toBe(2);

    buf = appendCheckLogChunk(buf, { seq: "3", chunk: "0123456789abcdefghij" }, 20);
    expect(buf.text).toBe("0123456789abcdefghij");
    expect(buf.chunkCount).toBe(3);
    expect(buf.lastSeq).toBe(3);
    expect(buf.contiguousSeq).toBe(3);
    expect(buf.seenSeqs.size).toBe(0);
  });

  it("handles out-of-order chunks and drains seenSeqs once gaps fill", () => {
    let buf = createEmptyCheckLogBuffer();
    buf = appendCheckLogChunk(buf, { seq: "1", chunk: "a" });
    buf = appendCheckLogChunk(buf, { seq: "3", chunk: "c" });
    expect(buf.contiguousSeq).toBe(1);
    expect(buf.seenSeqs.has(3)).toBe(true);

    // Duplicate of out-of-order seq is ignored.
    buf = appendCheckLogChunk(buf, { seq: "3", chunk: "dup" });
    expect(buf.text).toBe("ac");

    // Filling seq 2 advances contiguousSeq past 3 and clears seenSeqs.
    buf = appendCheckLogChunk(buf, { seq: "2", chunk: "b" });
    expect(buf.text).toBe("acb");
    expect(buf.contiguousSeq).toBe(3);
    expect(buf.seenSeqs.size).toBe(0);

    // Replay of seq <= 3 is ignored in O(1).
    buf = appendCheckLogChunk(buf, { seq: "2", chunk: "dup2" });
    expect(buf.text).toBe("acb");
  });
});
