import { afterEach, beforeAll, describe, expect, it } from "vitest";

interface SpawnResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

interface NodeChildProcess {
  spawnSync(
    command: string,
    args: string[],
    options?: { encoding?: "utf8"; env?: Record<string, string | undefined> }
  ): SpawnResult;
}

interface NodeCrypto {
  createHash(algorithm: string): {
    update(data: Uint8Array): { digest(encoding: "hex"): string };
  };
}

interface NodeFs {
  chmodSync(path: string, mode: number): void;
  existsSync(path: string): boolean;
  mkdtempSync(prefix: string): string;
  readFileSync(path: string): Uint8Array;
  readFileSync(path: string, encoding: "utf8"): string;
  rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
  symlinkSync(target: string, path: string): void;
  writeFileSync(path: string, data: string, encoding: "utf8"): void;
}

interface NodeOs {
  tmpdir(): string;
}

interface NodePath {
  dirname(path: string): string;
  join(...paths: string[]): string;
  resolve(...paths: string[]): string;
}

interface NodeUrl {
  fileURLToPath(url: string): string;
}

async function loadBuiltin<T>(name: string): Promise<T> {
  return (await import(/* @vite-ignore */ name)) as T;
}

let cp: NodeChildProcess;
let cryptoMod: NodeCrypto;
let fs: NodeFs;
let os: NodeOs;
let path: NodePath;
let installScriptPath: string;

beforeAll(async () => {
  const [childProcess, cryptoBuiltIn, fsBuiltIn, osBuiltIn, pathBuiltIn, urlMod] =
    await Promise.all([
      loadBuiltin<NodeChildProcess>("node:child_process"),
      loadBuiltin<NodeCrypto>("node:crypto"),
      loadBuiltin<NodeFs>("node:fs"),
      loadBuiltin<NodeOs>("node:os"),
      loadBuiltin<NodePath>("node:path"),
      loadBuiltin<NodeUrl>("node:url")
    ]);
  cp = childProcess;
  cryptoMod = cryptoBuiltIn;
  fs = fsBuiltIn;
  os = osBuiltIn;
  path = pathBuiltIn;
  const here = path.dirname(urlMod.fileURLToPath(import.meta.url));
  installScriptPath = path.resolve(here, "../../public/install.sh");
});

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function hostAssetName(): string {
  const unameS = cp.spawnSync("uname", ["-s"], { encoding: "utf8" }).stdout.trim();
  const unameM = cp.spawnSync("uname", ["-m"], { encoding: "utf8" }).stdout.trim();
  const osName = unameS === "Darwin" ? "darwin" : "linux";
  const arch = unameM === "arm64" || unameM === "aarch64" ? "arm64" : "amd64";
  return `gs_${osName}_${arch}.tar.gz`;
}

function createFakeArchive(dir: string, asset: string): { archivePath: string; sha256: string } {
  const stage = path.join(dir, "stage");
  cp.spawnSync("mkdir", ["-p", stage]);
  const fakeBin = path.join(stage, "gs");
  fs.writeFileSync(fakeBin, "#!/bin/sh\necho 'gs v0.4.3'\n", "utf8");
  fs.chmodSync(fakeBin, 0o755);
  const archivePath = path.join(dir, asset);
  const tarRes = cp.spawnSync("tar", ["-C", stage, "-czf", archivePath, "gs"], { encoding: "utf8" });
  expect(tarRes.status).toBe(0);
  const sha256 = cryptoMod.createHash("sha256").update(fs.readFileSync(archivePath)).digest("hex");
  return { archivePath, sha256 };
}

function createIsolatedPath(
  dir: string,
  opts: { includeCurl?: boolean; includeWget?: boolean }
): string {
  const binDir = path.join(dir, "bin");
  cp.spawnSync("mkdir", ["-p", binDir]);

  const systemTools = [
    "sh",
    "awk",
    "tr",
    "uname",
    "mktemp",
    "tar",
    "gzip",
    "gunzip",
    "sha256sum",
    "shasum",
    "mkdir",
    "install",
    "cp",
    "chmod",
    "rm",
    "head",
    "cat"
  ];

  const searchDirs = ["/usr/bin", "/bin", "/usr/local/bin"];
  for (const tool of systemTools) {
    for (const candidateDir of searchDirs) {
      const full = path.join(candidateDir, tool);
      if (fs.existsSync(full)) {
        fs.symlinkSync(full, path.join(binDir, tool));
        break;
      }
    }
  }

  if (opts.includeCurl) {
    const stubCurl = path.join(binDir, "curl");
    fs.writeFileSync(
      stubCurl,
      `#!/bin/sh
set -eu
printf '%s\\n' "$*" >> "$STUB_LOG"
out=""
url=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    --proto) shift 2 ;;
    --) shift; url="$1"; shift ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
case "$url" in
  */checksums.txt) cp "$STUB_CHECKSUMS" "$out" ;;
  *) cp "$STUB_ARCHIVE" "$out" ;;
esac
`,
      "utf8"
    );
    fs.chmodSync(stubCurl, 0o755);
  }

  if (opts.includeWget) {
    const stubWget = path.join(binDir, "wget");
    fs.writeFileSync(
      stubWget,
      `#!/bin/sh
set -eu
if [ "\${1:-}" = "--help" ]; then
  echo "  --https-only                only follow secure HTTPS links"
  echo "  --secure-protocol=PR        choose secure protocol"
  exit 0
fi
printf '%s\\n' "$*" >> "$STUB_LOG"
out=""
url=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -O) out="$2"; shift 2 ;;
    --) shift; url="$1"; shift ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
case "$url" in
  */checksums.txt) cp "$STUB_CHECKSUMS" "$out" ;;
  *) cp "$STUB_ARCHIVE" "$out" ;;
esac
`,
      "utf8"
    );
    fs.chmodSync(stubWget, 0o755);
  }

  return binDir;
}

describe("public/install.sh hardening", () => {
  it("passes POSIX sh syntax validation", () => {
    const res = cp.spawnSync("sh", ["-n", installScriptPath], { encoding: "utf8" });
    expect(res.status).toBe(0);
    expect(res.stderr).toBe("");
  });

  it("rejects invalid GS_VERSION values before invoking curl", () => {
    const invalidVersions = [
      "../evil",
      "v1.0.0/../../etc/passwd",
      "v1.0.0;id",
      "$(whoami)",
      "v1.0.0\nfoo",
      "v1.0.0..1",
      "v1.0",
      "latest/foo",
      "main"
    ];

    for (const version of invalidVersions) {
      const work = makeTempDir("gs-install-badver-");
      const logPath = path.join(work, "curl.log");
      const binDir = createIsolatedPath(work, { includeCurl: true });

      const res = cp.spawnSync("sh", [installScriptPath], {
        encoding: "utf8",
        env: {
          PATH: binDir,
          HOME: work,
          GS_INSTALL_DIR: path.join(work, "out"),
          GS_VERSION: version,
          GS_NON_INTERACTIVE: "1",
          STUB_LOG: logPath,
          STUB_ARCHIVE: path.join(work, "missing"),
          STUB_CHECKSUMS: path.join(work, "missing")
        }
      });

      expect(res.status, `expected failure for GS_VERSION=${JSON.stringify(version)}`).not.toBe(0);
      expect(res.stderr).toContain("invalid GS_VERSION");
      expect(fs.existsSync(logPath)).toBe(false);
    }
  });

  it("enforces curl --proto '=https' --tlsv1.2 for HTTPS downloads and allows explicit HTTP GS_DOWNLOAD_BASE", () => {
    const asset = hostAssetName();

    for (const version of ["latest", "v0.4.3", "v0.5.0-rc.1"]) {
      const work = makeTempDir("gs-install-https-");
      const { archivePath, sha256 } = createFakeArchive(work, asset);
      const checksumsPath = path.join(work, "checksums.txt");
      fs.writeFileSync(checksumsPath, `${sha256}  ${asset}\n`, "utf8");
      const logPath = path.join(work, "curl.log");
      const binDir = createIsolatedPath(work, { includeCurl: true });
      const installDir = path.join(work, "install-bin");

      const res = cp.spawnSync("sh", [installScriptPath], {
        encoding: "utf8",
        env: {
          PATH: binDir,
          HOME: work,
          GS_INSTALL_DIR: installDir,
          GS_VERSION: version,
          GS_NON_INTERACTIVE: "1",
          STUB_LOG: logPath,
          STUB_ARCHIVE: archivePath,
          STUB_CHECKSUMS: checksumsPath
        }
      });

      expect(res.status, res.stderr).toBe(0);
      expect(fs.existsSync(path.join(installDir, "gs"))).toBe(true);
      const calls = fs.readFileSync(logPath, "utf8").trim().split("\n");
      expect(calls).toHaveLength(2);
      for (const call of calls) {
        expect(call).toContain("--proto =https");
        expect(call).toContain("--tlsv1.2");
      }
    }

    // Explicit HTTP override for local testing is allowed with --proto =http,https.
    const httpWork = makeTempDir("gs-install-http-");
    const { archivePath, sha256 } = createFakeArchive(httpWork, asset);
    const checksumsPath = path.join(httpWork, "checksums.txt");
    fs.writeFileSync(checksumsPath, `${sha256}  ${asset}\n`, "utf8");
    const httpLog = path.join(httpWork, "curl.log");
    const httpBin = createIsolatedPath(httpWork, { includeCurl: true });

    const httpRes = cp.spawnSync("sh", [installScriptPath], {
      encoding: "utf8",
      env: {
        PATH: httpBin,
        HOME: httpWork,
        GS_INSTALL_DIR: path.join(httpWork, "install-bin"),
        GS_DOWNLOAD_BASE: "http://127.0.0.1:18080/releases",
        GS_NON_INTERACTIVE: "1",
        STUB_LOG: httpLog,
        STUB_ARCHIVE: archivePath,
        STUB_CHECKSUMS: checksumsPath
      }
    });
    expect(httpRes.status, httpRes.stderr).toBe(0);
    expect(fs.readFileSync(httpLog, "utf8")).toContain("--proto =http,https");

    // Non-HTTP(S) schemes in GS_DOWNLOAD_BASE are rejected.
    const fileRes = cp.spawnSync("sh", [installScriptPath], {
      encoding: "utf8",
      env: {
        PATH: httpBin,
        HOME: httpWork,
        GS_INSTALL_DIR: path.join(httpWork, "install-bin"),
        GS_DOWNLOAD_BASE: "file:///etc/passwd",
        GS_NON_INTERACTIVE: "1",
        STUB_LOG: path.join(httpWork, "unused.log"),
        STUB_ARCHIVE: archivePath,
        STUB_CHECKSUMS: checksumsPath
      }
    });
    expect(fileRes.status).not.toBe(0);
    expect(fileRes.stderr).toContain("invalid GS_DOWNLOAD_BASE");
  });

  it("enforces wget --https-only --secure-protocol=TLSv1_2 for HTTPS URLs when supported", () => {
    const asset = hostAssetName();
    const work = makeTempDir("gs-install-wget-");
    const { archivePath, sha256 } = createFakeArchive(work, asset);
    const checksumsPath = path.join(work, "checksums.txt");
    fs.writeFileSync(checksumsPath, `${sha256}  ${asset}\n`, "utf8");
    const logPath = path.join(work, "wget.log");
    const binDir = createIsolatedPath(work, { includeWget: true });

    const res = cp.spawnSync("sh", [installScriptPath], {
      encoding: "utf8",
      env: {
        PATH: binDir,
        HOME: work,
        GS_INSTALL_DIR: path.join(work, "install-bin"),
        GS_NON_INTERACTIVE: "1",
        STUB_LOG: logPath,
        STUB_ARCHIVE: archivePath,
        STUB_CHECKSUMS: checksumsPath
      }
    });

    expect(res.status, res.stderr).toBe(0);
    const calls = fs.readFileSync(logPath, "utf8").trim().split("\n");
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call).toContain("--https-only");
      expect(call).toContain("--secure-protocol=TLSv1_2");
    }
  });

  it("uses exact filename matching and strict 64-hex SHA-256 validation on checksums.txt", () => {
    const asset = hostAssetName();
    const regexDecoyAsset = asset.replace(/\./g, "X");

    // 1. Regex decoy (dots replaced by X) and space-prefixed decoy must NOT match.
    {
      const work = makeTempDir("gs-install-decoy-");
      const { archivePath, sha256 } = createFakeArchive(work, asset);
      const checksumsPath = path.join(work, "checksums.txt");
      fs.writeFileSync(
        checksumsPath,
        `${sha256}  ${regexDecoyAsset}\n${sha256}  evil ${asset}\n`,
        "utf8"
      );
      const binDir = createIsolatedPath(work, { includeCurl: true });

      const res = cp.spawnSync("sh", [installScriptPath], {
        encoding: "utf8",
        env: {
          PATH: binDir,
          HOME: work,
          GS_INSTALL_DIR: path.join(work, "install-bin"),
          GS_NON_INTERACTIVE: "1",
          STUB_LOG: path.join(work, "curl.log"),
          STUB_ARCHIVE: archivePath,
          STUB_CHECKSUMS: checksumsPath
        }
      });

      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain(`no checksum for ${asset}`);
    }

    // 2. When decoy precedes exact match, exact match (including binary '*' prefix, uppercase hex, CRLF) wins.
    {
      const work = makeTempDir("gs-install-exact-");
      const { archivePath, sha256 } = createFakeArchive(work, asset);
      const wrongSha = "0".repeat(64);
      const checksumsPath = path.join(work, "checksums.txt");
      fs.writeFileSync(
        checksumsPath,
        `${wrongSha}  ${regexDecoyAsset}\r\n${sha256.toUpperCase()} *${asset}\r\n`,
        "utf8"
      );
      const binDir = createIsolatedPath(work, { includeCurl: true });

      const res = cp.spawnSync("sh", [installScriptPath], {
        encoding: "utf8",
        env: {
          PATH: binDir,
          HOME: work,
          GS_INSTALL_DIR: path.join(work, "install-bin"),
          GS_NON_INTERACTIVE: "1",
          STUB_LOG: path.join(work, "curl.log"),
          STUB_ARCHIVE: archivePath,
          STUB_CHECKSUMS: checksumsPath
        }
      });

      expect(res.status, res.stderr).toBe(0);
    }

    // 3. Non-64-hex and duplicate checksum entries are rejected.
    for (const badContent of [
      `not-a-sha256  ${asset}\n`,
      `${"a".repeat(63)}  ${asset}\n`,
      `${"g".repeat(64)}  ${asset}\n`,
      `${"a".repeat(64)}  ${asset}\n${"b".repeat(64)}  ${asset}\n`
    ]) {
      const work = makeTempDir("gs-install-badsha-");
      const { archivePath } = createFakeArchive(work, asset);
      const checksumsPath = path.join(work, "checksums.txt");
      fs.writeFileSync(checksumsPath, badContent, "utf8");
      const binDir = createIsolatedPath(work, { includeCurl: true });

      const res = cp.spawnSync("sh", [installScriptPath], {
        encoding: "utf8",
        env: {
          PATH: binDir,
          HOME: work,
          GS_INSTALL_DIR: path.join(work, "install-bin"),
          GS_NON_INTERACTIVE: "1",
          STUB_LOG: path.join(work, "curl.log"),
          STUB_ARCHIVE: archivePath,
          STUB_CHECKSUMS: checksumsPath
        }
      });

      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain(`invalid checksum for ${asset}`);
    }
  });
});
