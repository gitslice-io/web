import { describe, expect, it } from "vitest";

import { releasePath, releaseResponse } from "./releases";
import { renderReleaseTagPageHtml } from "./releasesHtml";

function path(p: string, method = "GET"): string[] | null {
  return releasePath(new Request(`https://gitslice.io${p}`, { method }));
}

describe("releasePath", () => {
  it("accepts release pages and downloads", () => {
    expect(path("/releases")).toEqual([]);
    expect(path("/releases/")).toEqual([]);
    expect(path("/releases/latest")).toEqual(["latest"]);
    expect(path("/releases/latest/download/gs_linux_amd64.tar.gz")).toEqual(["latest", "download", "gs_linux_amd64.tar.gz"]);
    expect(path("/releases/download/v0.2.0/gs_darwin_arm64.tar.gz")).toEqual(["download", "v0.2.0", "gs_darwin_arm64.tar.gz"]);
    expect(path("/releases/tag/v0.2.0")).toEqual(["tag", "v0.2.0"]);
    expect(path("/releases/latest", "HEAD")).toEqual(["latest"]);
    expect(path("/releases/badge.json")).toEqual(["badge.json"]);
    expect(path("/releases/badge.json", "HEAD")).toEqual(["badge.json"]);
  });

  it("rejects anything that could escape the releases tree", () => {
    expect(path("/releases/download/v0.2.0/../../settings")).toBeNull();
    expect(path("/releases/download/..%2F..%2Fsettings/x")).toBeNull();
    expect(path("/releases/latest/download/.hidden")).toBeNull();
    expect(path("/releases/download/v0.2.0")).toBeNull();
    expect(path("/releases/other")).toBeNull();
    expect(path("/releasesx")).toBeNull();
    expect(path("/releases/latest", "POST")).toBeNull();
  });
});

function bucket(objects: Record<string, string>) {
  const gets: string[] = [];
  return {
    gets,
    get: async (key: string) => {
      gets.push(key);
      if (!(key in objects)) {
        return null;
      }
      const data = objects[key];
      return {
        body: new Response(data).body,
        size: new TextEncoder().encode(data).length,
        text: async () => data
      };
    }
  };
}

const stored = {
  "releases/latest.json": '{"tag":"v0.4.2"}',
  "releases/v0.4.2/checksums.txt": "abc123  gs_linux_amd64.tar.gz\ndef456  gs_windows_amd64.zip\n",
  "releases/v0.4.2/gs_linux_amd64.tar.gz": "linux-archive",
  "releases/v0.4.2/install.sh": "#!/bin/sh\n"
};

async function serve(path: string, objects: Record<string, string> | null = stored, method = "GET") {
  return releaseResponse(new Request(`https://gitslice.io${path}`, { method }), objects ? bucket(objects) : null);
}

describe("releaseResponse", () => {
  it("sends latest to the newest release's page, which gs upgrade reads the tag from", async () => {
    for (const path of ["/releases", "/releases/latest"]) {
      const response = await serve(path);
      expect(response?.status).toBe(302);
      expect(response?.headers.get("Location")).toBe("/releases/tag/v0.4.2");
    }
    const page = await serve("/releases/tag/v0.4.2");
    expect(page?.status).toBe(200);
    const html = await page!.text();
    expect(html).toContain('name="viewport"');
    expect(html).toContain('name="color-scheme"');
    expect(html).toContain('localStorage.getItem("gitslice-theme")');
    expect(html).toContain('src="/brand/gitslice-mark-96.png"');
    expect(html).toContain('href="/releases/download/v0.4.2/gs_linux_amd64.tar.gz"');
    expect(html).toContain("checksums.txt");
    expect(html).toContain('aria-label="Footer"');
    expect((await serve("/releases/latest", stored, "HEAD"))?.headers.get("Location")).toBe("/releases/tag/v0.4.2");
  });

  it("serves Shields.io endpoint JSON for the latest release at /releases/badge.json", async () => {
    const response = await serve("/releases/badge.json");
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(await response!.json()).toEqual({
      schemaVersion: 1,
      label: "release",
      message: "v0.4.2",
      color: "0369a1"
    });
    const head = await serve("/releases/badge.json", stored, "HEAD");
    expect(head?.status).toBe(200);
    expect(await head!.text()).toBe("");
    expect((await serve("/releases/badge.json", {}))?.status).toBe(404);
  });

  it("serves a release's files from R2", async () => {
    const response = await serve("/releases/download/v0.4.2/gs_linux_amd64.tar.gz");
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Content-Type")).toBe("application/gzip");
    expect(response?.headers.get("Content-Length")).toBe("13");
    expect(await response!.text()).toBe("linux-archive");
    const sums = await serve("/releases/download/v0.4.2/checksums.txt");
    expect(sums?.headers.get("Content-Type")).toContain("text/plain");
    const head = await serve("/releases/download/v0.4.2/gs_linux_amd64.tar.gz", stored, "HEAD");
    expect(head?.status).toBe(200);
    expect(await head!.text()).toBe("");
  });

  it("serves a release's install script as text, to read before running", async () => {
    const script = await serve("/releases/download/v0.4.2/install.sh");
    expect(script?.status).toBe(200);
    expect(script?.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(await script!.text()).toBe("#!/bin/sh\n");
    const latest = await serve("/releases/latest/download/install.sh");
    expect(latest?.headers.get("Location")).toBe("/releases/download/v0.4.2/install.sh");
  });

  it("sends latest downloads through the tag's URL", async () => {
    const response = await serve("/releases/latest/download/gs_linux_amd64.tar.gz");
    expect(response?.headers.get("Location")).toBe("/releases/download/v0.4.2/gs_linux_amd64.tar.gz");
  });

  it("answers 404 for what R2 does not have, and never sends anyone to GitHub", async () => {
    const old = await serve("/releases/download/v0.3.0/gs_linux_amd64.tar.gz");
    expect(old?.status).toBe(404);
    expect(old?.headers.get("Location")).toBeNull();
    expect((await serve("/releases/tag/v0.3.0"))?.status).toBe(404);
    // No latest.json yet.
    expect((await serve("/releases/latest", {}))?.status).toBe(404);
    // No bucket at all.
    expect((await serve("/releases/latest", null))?.status).toBe(503);
  });

  it("never reads outside releases/ and ignores other paths", async () => {
    const objects = bucket(stored);
    await releaseResponse(new Request("https://gitslice.io/releases/download/..%2Fprod/x"), objects);
    await releaseResponse(new Request("https://gitslice.io/releases/download/v0.4.2/../../prod/secret"), objects);
    expect(objects.gets.every((key) => key.startsWith("releases/"))).toBe(true);
    expect(objects.gets).toHaveLength(0);
    expect(await serve("/doc")).toBeNull();
    expect(await serve("/releases/latest", stored, "POST")).toBeNull();
  });

  it("renders R2 release notes with HTML escaping and falls back to bundled CLI release notes", async () => {
    const withNotes = {
      ...stored,
      "releases/v0.4.2/notes.json": JSON.stringify({
        date: "2026-12-06",
        commit: "abcdef1234567890",
        summary: "Fixes <script>alert(1)</script> & adds auto-upgrade",
        items: ["runner: enable idle self-upgrade (abcdef123456)"]
      })
    };
    const page = await serve("/releases/tag/v0.4.2", withNotes);
    expect(page?.status).toBe(200);
    const html = await page!.text();
    expect(html).toContain("Release notes · v0.4.2");
    expect(html).toContain("2026-12-06");
    expect(html).toContain("abcdef123456");
    expect(html).toContain("Fixes &lt;script&gt;alert(1)&lt;/script&gt; &amp; adds auto-upgrade");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("runner: enable idle self-upgrade (abcdef123456)");

    const bundledOnly = {
      "releases/v0.4.41/checksums.txt": "abc123  gs_linux_amd64.tar.gz\n"
    };
    const bundledPage = await serve("/releases/tag/v0.4.41", bundledOnly);
    expect(bundledPage?.status).toBe(200);
    const bundledHtml = await bundledPage!.text();
    expect(bundledHtml).toContain("Release notes · v0.4.41");
    expect(bundledHtml).toContain("Idle runner auto-upgrade");

    const plainPage = await serve("/releases/tag/v0.4.2", stored);
    const plainHtml = await plainPage!.text();
    expect(plainHtml).not.toContain('id="release-notes-heading"');
  });

  it("answers 503 when R2 fails", async () => {
    const broken = { get: async () => { throw new Error("down"); } };
    const response = await releaseResponse(new Request("https://gitslice.io/releases/download/v0.4.2/gs_linux_amd64.tar.gz"), broken);
    expect(response?.status).toBe(503);
    expect(response?.headers.get("Location")).toBeNull();
  });

  it("serves newer native gitslice/cli releases first and skips incomplete releases missing checksums.txt", async () => {
    const nativeReleases = [
      {
        id: "rel_partial",
        tagName: "v0.4.48",
        commitId: "sha256:partial1234567890",
        title: "gs v0.4.48",
        body: "Still uploading",
        draft: false,
        prerelease: false,
        assets: [
          { name: "gs_linux_amd64.tar.gz", sizeBytes: "12", sha256: "aaa111", downloadUrl: "/v1/releases/rel_partial/assets/gs_linux_amd64.tar.gz" }
        ]
      },
      {
        id: "rel_rc",
        tagName: "v0.5.0-rc.1",
        commitId: "sha256:rc1234567890",
        draft: false,
        prerelease: true,
        assets: [{ name: "checksums.txt", sizeBytes: "10", sha256: "bbb222" }]
      },
      {
        id: "rel_47",
        tagName: "v0.4.47",
        commitId: "sha256:02a2c2f0839eabcdef",
        title: "gs v0.4.47",
        body: "Native release from <gitslice/cli>\n\n- cli: cut releases on gitslice/cli (02a2c2f0839e)\n- web: serve /releases from ReleaseService",
        draft: false,
        prerelease: false,
        publishedAt: "2026-12-08T06:30:00Z",
        assets: [
          {
            name: "gs_linux_amd64.tar.gz",
            sizeBytes: "18",
            sha256: "1111aaaa",
            downloadUrl: "/v1/releases/rel_47/assets/gs_linux_amd64.tar.gz"
          },
          {
            name: "install.sh",
            sizeBytes: "15",
            sha256: "2222bbbb",
            downloadUrl: "/v1/releases/rel_47/assets/install.sh"
          },
          {
            name: "checksums.txt",
            sizeBytes: "42",
            sha256: "3333cccc",
            downloadUrl: "/v1/releases/rel_47/assets/checksums.txt"
          }
        ]
      }
    ];

    const assetPayloads: Record<string, string> = {
      "/v1/releases/rel_47/assets/gs_linux_amd64.tar.gz": "native-linux-bytes",
      "/v1/releases/rel_47/assets/install.sh": "#!/bin/sh\necho\n",
      "/v1/releases/rel_47/assets/checksums.txt": "1111aaaa  gs_linux_amd64.tar.gz\n2222bbbb  install.sh\n"
    };

    const fetchMock: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://api.gitslice.io/gitslice.core.v1.ReleaseService/ListReleases") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(body.slice).toEqual({ account: "gitslice", slice: "cli" });
        return new Response(JSON.stringify({ releases: nativeReleases }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
      if (url === "https://api.gitslice.io/gitslice.core.v1.ReleaseService/GetRelease") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const found = nativeReleases.find((r) => r.tagName === body.tagName);
        if (!found) {
          return new Response(JSON.stringify({ code: "not_found", message: "release not found" }), { status: 404 });
        }
        return new Response(JSON.stringify(found), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
      const pathname = new URL(url).pathname;
      if (pathname in assetPayloads) {
        const payload = assetPayloads[pathname];
        return new Response(init?.method === "HEAD" ? null : payload, {
          status: 200,
          headers: {
            "Content-Length": String(payload.length),
            ETag: '"etag-native"',
            "X-Checksum-SHA256": "1111aaaa"
          }
        });
      }
      return new Response("not found", { status: 404 });
    };

    const opts = { apiBaseUrl: "https://api.gitslice.io", fetch: fetchMock };
    const r2 = bucket(stored);

    // Latest prefers v0.4.47 (native) over v0.4.2 (R2) and ignores partial v0.4.48 / prerelease v0.5.0-rc.1.
    const latest = await releaseResponse(new Request("https://gitslice.io/releases/latest"), r2, opts);
    expect(latest?.status).toBe(302);
    expect(latest?.headers.get("Location")).toBe("/releases/tag/v0.4.47");

    const latestDl = await releaseResponse(new Request("https://gitslice.io/releases/latest/download/checksums.txt"), r2, opts);
    expect(latestDl?.status).toBe(302);
    expect(latestDl?.headers.get("Location")).toBe("/releases/download/v0.4.47/checksums.txt");

    // Tag page works even without R2 and renders escaped release notes + native assets.
    const page = await releaseResponse(new Request("https://gitslice.io/releases/tag/v0.4.47"), null, opts);
    expect(page?.status).toBe(200);
    const html = await page!.text();
    expect(html).toContain("gs v0.4.47");
    expect(html).toContain("href=\"/slices/gitslice/cli/releases\"");
    expect(html).toContain("Native release from &lt;gitslice/cli&gt;");
    expect(html).toContain("cli: cut releases on gitslice/cli (02a2c2f0839e)");
    expect(html).toContain("2026-12-08");
    expect(html).toContain("02a2c2f0839e");
    expect(html).toContain("href=\"/releases/download/v0.4.47/gs_linux_amd64.tar.gz\"");
    expect(html).toContain("1111aaaa");

    // Asset download streams from native ReleaseService with proper headers.
    const bin = await releaseResponse(new Request("https://gitslice.io/releases/download/v0.4.47/gs_linux_amd64.tar.gz"), null, opts);
    expect(bin?.status).toBe(200);
    expect(bin?.headers.get("Content-Type")).toBe("application/gzip");
    expect(bin?.headers.get("Content-Length")).toBe("18");
    expect(bin?.headers.get("ETag")).toBe('"etag-native"');
    expect(bin?.headers.get("X-Checksum-SHA256")).toBe("1111aaaa");
    expect(await bin!.text()).toBe("native-linux-bytes");

    const script = await releaseResponse(new Request("https://gitslice.io/releases/download/v0.4.47/install.sh"), null, opts);
    expect(script?.status).toBe(200);
    expect(script?.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(await script!.text()).toBe("#!/bin/sh\necho\n");

    const head = await releaseResponse(new Request("https://gitslice.io/releases/download/v0.4.47/gs_linux_amd64.tar.gz", { method: "HEAD" }), null, opts);
    expect(head?.status).toBe(200);
    expect(await head!.text()).toBe("");

    // Historical R2 release v0.4.2 still falls back transparently to R2.
    const legacy = await releaseResponse(new Request("https://gitslice.io/releases/download/v0.4.2/gs_linux_amd64.tar.gz"), r2, opts);
    expect(legacy?.status).toBe(200);
    expect(await legacy!.text()).toBe("linux-archive");
  });

  it("falls back to R2 gracefully if ReleaseService is temporarily unavailable", async () => {
    const failingFetch: typeof fetch = async () => new Response("internal error", { status: 500 });
    const opts = { apiBaseUrl: "https://api.gitslice.io", fetch: failingFetch };
    const r2 = bucket(stored);

    const latest = await releaseResponse(new Request("https://gitslice.io/releases/latest"), r2, opts);
    expect(latest?.status).toBe(302);
    expect(latest?.headers.get("Location")).toBe("/releases/tag/v0.4.2");

    const bin = await releaseResponse(new Request("https://gitslice.io/releases/download/v0.4.2/gs_linux_amd64.tar.gz"), r2, opts);
    expect(bin?.status).toBe(200);
    expect(await bin!.text()).toBe("linux-archive");

    // If no R2 bucket is configured and ReleaseService fails, returns 503.
    const noFallback = await releaseResponse(new Request("https://gitslice.io/releases/latest"), null, opts);
    expect(noFallback?.status).toBe(503);
  });

  it("escapes HTML metacharacters in asset checksums on the tag page", async () => {
    const r2 = bucket({
      "releases/v0.9.9/checksums.txt": "<img/src=x/onerror=alert(1)>  gs_linux_amd64.tar.gz\n"
    });
    const res = await releaseResponse(new Request("https://gitslice.io/releases/tag/v0.9.9"), r2, {
      apiBaseUrl: ""
    });
    expect(res?.status).toBe(200);
    const html = await res!.text();
    expect(html).not.toContain("<img/src=x/onerror=alert(1)>");
    expect(html).toContain("&lt;img/src=x/onerror=alert(1)&gt;");
  });

  it("escapes and URL-encodes crafted tags across every HTML and href site in renderReleaseTagPageHtml", () => {
    const craftedTag = `v1.0.0"><script>alert(1)</script>'&`;
    const escapedTag = "v1.0.0&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&#39;&amp;";
    const encodedTag = "v1.0.0%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E&#39;%26";

    const html = renderReleaseTagPageHtml(
      craftedTag,
      [{ name: `gs_linux_amd64.tar.gz"`, sha: "a".repeat(64) }],
      { date: "2026-12-20", commit: "abcdef123456", summary: "Release summary", items: [] }
    );

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain('v1.0.0">');
    expect(html).toContain(`<title>gs ${escapedTag} · Gitslice Releases</title>`);
    expect(html).toContain(`<h1>gs ${escapedTag}</h1>`);
    expect(html).toContain(`<code>go install gitslice.io/gitslice/cmd/gs@${escapedTag}</code>`);
    expect(html).toContain(`<caption>Release archives and SHA-256 checksums for gs ${escapedTag}</caption>`);
    expect(html).toContain(`<code class="sha">SHA-256 manifest for ${escapedTag}</code>`);
    expect(html).toContain(`Release notes · ${escapedTag}`);
    expect(html).toContain(`href="https://gitslice.io/releases/tag/${encodedTag}"`);
    expect(html).toContain(`href="/releases/download/${encodedTag}/checksums.txt"`);
    expect(html).toContain(`href="/releases/download/${encodedTag}/gs_linux_amd64.tar.gz%22"`);
  });
});
