import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFixtureSuite } from "../../test-utils/fixture-suite.js";
import {
  pruneOrphanedTranscripts,
  resolveMaintenanceConfigFromInput,
  resolveSessionEntryMaintenanceHighWater,
} from "./store-maintenance.js";
import { capEntryCount, getActiveSessionMaintenanceWarning, pruneStaleEntries } from "./store.js";
import type { SessionEntry } from "./types.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const fixtureSuite = createFixtureSuite("openclaw-pruning-suite-");

beforeAll(async () => {
  await fixtureSuite.setup();
});

afterAll(async () => {
  await fixtureSuite.cleanup();
});

function makeEntry(updatedAt: number): SessionEntry {
  return { sessionId: crypto.randomUUID(), updatedAt };
}

function makeStore(entries: Array<[string, SessionEntry]>): Record<string, SessionEntry> {
  return Object.fromEntries(entries);
}

// ---------------------------------------------------------------------------
// Unit tests — each function called with explicit override parameters.
// No config loading needed; overrides bypass resolveMaintenanceConfig().
// ---------------------------------------------------------------------------

describe("pruneStaleEntries", () => {
  it("removes entries older than maxAgeDays", () => {
    const now = Date.now();
    const store = makeStore([
      ["old", makeEntry(now - 31 * DAY_MS)],
      ["fresh", makeEntry(now - 1 * DAY_MS)],
    ]);

    const pruned = pruneStaleEntries(store, 30 * DAY_MS);

    expect(pruned).toBe(1);
    expect(store.old).toBeUndefined();
    expect(store.fresh).toBeDefined();
  });
});

describe("capEntryCount", () => {
  it("over limit: keeps N most recent by updatedAt, deletes rest", () => {
    const now = Date.now();
    const store = makeStore([
      ["oldest", makeEntry(now - 4 * DAY_MS)],
      ["old", makeEntry(now - 3 * DAY_MS)],
      ["mid", makeEntry(now - 2 * DAY_MS)],
      ["recent", makeEntry(now - 1 * DAY_MS)],
      ["newest", makeEntry(now)],
    ]);

    const evicted = capEntryCount(store, 3);

    expect(evicted).toBe(2);
    expect(Object.keys(store)).toHaveLength(3);
    expect(store.newest).toBeDefined();
    expect(store.recent).toBeDefined();
    expect(store.mid).toBeDefined();
    expect(store.oldest).toBeUndefined();
    expect(store.old).toBeUndefined();
  });
});

describe("resolveMaintenanceConfigFromInput", () => {
  it("defaults to enforcing session maintenance", () => {
    const maintenance = resolveMaintenanceConfigFromInput();

    expect(maintenance.mode).toBe("enforce");
  });

  it("batches normal entry-count maintenance for production-sized caps", () => {
    expect(resolveSessionEntryMaintenanceHighWater(2)).toBe(3);
    expect(resolveSessionEntryMaintenanceHighWater(50)).toBe(75);
    expect(resolveSessionEntryMaintenanceHighWater(500)).toBe(550);
  });
});

describe("getActiveSessionMaintenanceWarning", () => {
  it("warns when the active session is outside the retained recent entries", () => {
    const now = Date.now();
    const store = makeStore([
      ["newest", makeEntry(now)],
      ["recent", makeEntry(now - 1)],
      ["active", makeEntry(now - 2)],
      ["old", makeEntry(now - 3)],
    ]);

    const warning = getActiveSessionMaintenanceWarning({
      store,
      activeSessionKey: "active",
      pruneAfterMs: DAY_MS,
      maxEntries: 2,
      nowMs: now,
    });

    expect(warning?.wouldCap).toBe(true);
    expect(warning?.wouldPrune).toBe(false);
  });

  it("preserves insertion order tie behavior from stable sorting", () => {
    const now = Date.now();
    const store = makeStore([
      ["same-before", makeEntry(now)],
      ["active", makeEntry(now)],
      ["same-after", makeEntry(now)],
    ]);

    const warning = getActiveSessionMaintenanceWarning({
      store,
      activeSessionKey: "active",
      pruneAfterMs: DAY_MS,
      maxEntries: 1,
      nowMs: now,
    });

    expect(warning?.wouldCap).toBe(true);
  });
});

describe("pruneOrphanedTranscripts", () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fixtureSuite.createCaseDir("orphan-prune");
  });

  async function writeTranscript(
    fileName: string,
    headerSessionId: string,
    mtimeOffsetMs: number,
  ): Promise<void> {
    const filePath = path.join(testDir, `${fileName}.jsonl`);
    const header = {
      type: "session",
      version: 1,
      id: headerSessionId,
      timestamp: new Date().toISOString(),
    };
    await fs.writeFile(filePath, `${JSON.stringify(header)}\n`, "utf-8");
    if (mtimeOffsetMs !== 0) {
      const mtime = new Date(Date.now() + mtimeOffsetMs);
      await fs.utimes(filePath, mtime, mtime);
    }
  }

  it("warn mode: reports orphans but does not delete", async () => {
    await writeTranscript("orphan-old", "orphan-old", -60 * DAY_MS);
    await writeTranscript("kept", "kept", 0);
    const preservedPaths = [path.join(testDir, "kept.jsonl")];

    const result = await pruneOrphanedTranscripts(testDir, preservedPaths, {
      mode: "warn",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(0);
    expect(result.wouldPrune).toBe(1);
    expect(result.wouldBytes).toBeGreaterThan(0);
    const remaining = (await fs.readdir(testDir)).toSorted();
    expect(remaining).toEqual(["kept.jsonl", "orphan-old.jsonl"]);
  });

  it("enforce mode: unlinks orphan older than grace window", async () => {
    await writeTranscript("orphan-old", "orphan-old", -60 * DAY_MS);
    await writeTranscript("kept", "kept", 0);
    const preservedPaths = [path.join(testDir, "kept.jsonl")];

    const result = await pruneOrphanedTranscripts(testDir, preservedPaths, {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(1);
    expect(result.bytes).toBeGreaterThan(0);
    expect(result.wouldPrune).toBe(0);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain("kept.jsonl");
    expect(remaining).not.toContain("orphan-old.jsonl");
    // bytes actually reclaimed, not hidden in a sibling archive directory
    expect(remaining).not.toContain(".orphans-archive");
  });

  it("preserves orphan transcripts younger than pruneAfterMs", async () => {
    await writeTranscript("orphan-young", "orphan-young", -1 * DAY_MS);

    const result = await pruneOrphanedTranscripts(testDir, [], {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(0);
    expect(result.wouldPrune).toBe(0);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain("orphan-young.jsonl");
  });

  it("preserves topic-thread transcript (sessionId-topic-threadId.jsonl) when the caller supplies its path", async () => {
    // Topic sessions derive transcript path as `${sessionId}-topic-${encoded-topicId}.jsonl`
    // via resolveSessionTranscriptPathInDir. The caller (e.g. a sessions-cleanup
    // CLI wired through resolveSessionTranscriptCandidates) is responsible for
    // enumerating those derived paths; the utility only does path matching.
    await writeTranscript("abc-uuid-topic-456", "abc-uuid", -60 * DAY_MS);
    const preservedPaths = [path.join(testDir, "abc-uuid-topic-456.jsonl")];

    const result = await pruneOrphanedTranscripts(testDir, preservedPaths, {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(0);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain("abc-uuid-topic-456.jsonl");
  });

  it("prunes an orphan even when its sessionId shares a prefix with a live session (no filename-pattern shortcut)", async () => {
    // validateSessionId() allows "-topic-" in ordinary session IDs, and the
    // utility no longer uses any filename-pattern shortcut: preservation is
    // driven by caller-supplied paths. A file outside preservedPaths is
    // pruned regardless of any accidental basename resemblance to a live
    // session's id.
    await writeTranscript("abc-topic-123", "abc-topic-123", -60 * DAY_MS);
    const preservedPaths = [path.join(testDir, "abc.jsonl")];

    const result = await pruneOrphanedTranscripts(testDir, preservedPaths, {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(1);
    const remaining = await fs.readdir(testDir);
    expect(remaining).not.toContain("abc-topic-123.jsonl");
  });

  it("preserves a file referenced by preservedPaths even when the header id is stale", async () => {
    // ensureSessionHeader() never rewrites an existing header, so a live
    // entry can keep an explicit sessionFile whose header carries a previous
    // session's id. The path reference must preserve that file regardless of
    // the on-disk header.
    await writeTranscript("legacy-file", "stale-header-id", -60 * DAY_MS);
    const preservedPaths = [path.join(testDir, "legacy-file.jsonl")];

    const result = await pruneOrphanedTranscripts(testDir, preservedPaths, {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(0);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain("legacy-file.jsonl");
  });

  it("prunes duplicate transcripts whose header id matches a live session but whose path is not preserved", async () => {
    // If a session has multiple on-disk copies (e.g. after moving onto a
    // custom sessionFile), only the preserved path is live — leftover copies
    // with the same header id should still be reclaimed.
    await writeTranscript("live-file", "session-1", -60 * DAY_MS);
    await writeTranscript("duplicate-copy", "session-1", -60 * DAY_MS);
    const preservedPaths = [path.join(testDir, "live-file.jsonl")];

    const result = await pruneOrphanedTranscripts(testDir, preservedPaths, {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(1);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain("live-file.jsonl");
    expect(remaining).not.toContain("duplicate-copy.jsonl");
  });

  it("recursively traverses sessionsDir for orphans in subdirectories", async () => {
    // resolveSessionFilePath() accepts sessionFile values under subdirs of
    // sessionsDir, so the sweep must traverse to find those orphans too.
    const nestedDir = path.join(testDir, "nested");
    await fs.mkdir(nestedDir, { recursive: true });
    const nestedOrphanPath = path.join(nestedDir, "nested-orphan.jsonl");
    const header = {
      type: "session",
      version: 1,
      id: "nested-orphan",
      timestamp: new Date().toISOString(),
    };
    await fs.writeFile(nestedOrphanPath, `${JSON.stringify(header)}\n`, "utf-8");
    const mtime = new Date(Date.now() - 60 * DAY_MS);
    await fs.utimes(nestedOrphanPath, mtime, mtime);

    const result = await pruneOrphanedTranscripts(testDir, [], {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(1);
    await expect(fs.stat(nestedOrphanPath)).rejects.toThrow();
  });

  it("missing sessions dir: no-op, no throw", async () => {
    const missingDir = path.join(testDir, "does-not-exist");
    const result = await pruneOrphanedTranscripts(missingDir, [], {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });
    expect(result.pruned).toBe(0);
    expect(result.wouldPrune).toBe(0);
  });

  it("ignores non-jsonl files and subdirectories", async () => {
    await writeTranscript("orphan-old", "orphan-old", -60 * DAY_MS);
    await fs.writeFile(path.join(testDir, "sessions.json"), "{}", "utf-8");
    await fs.mkdir(path.join(testDir, "empty-subdir"), { recursive: true });

    const result = await pruneOrphanedTranscripts(testDir, [], {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(1);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain("sessions.json");
    expect(remaining).toContain("empty-subdir");
  });

  it("refuses to unlink files that physically live outside sessionsDir (symlinked subdir containment)", async () => {
    // readdir({ recursive: true }) follows symlinked subdirectories. If an
    // attacker (or an accidental symlink) places a link inside sessionsDir
    // pointing to a directory elsewhere on the filesystem, .jsonl files there
    // would surface in our walk. Their canonical path is outside sessionsDir,
    // so the containment guard must skip them rather than unlink the real
    // file at its outside-the-tree realpath.
    const outsideDir = await fixtureSuite.createCaseDir("outside-tree");
    const outsideOrphanName = "outside-orphan";
    const outsideOrphanPath = path.join(outsideDir, `${outsideOrphanName}.jsonl`);
    const header = {
      type: "session",
      version: 1,
      id: outsideOrphanName,
      timestamp: new Date().toISOString(),
    };
    await fs.writeFile(outsideOrphanPath, `${JSON.stringify(header)}\n`, "utf-8");
    const oldMtime = new Date(Date.now() - 60 * DAY_MS);
    await fs.utimes(outsideOrphanPath, oldMtime, oldMtime);

    // Symlink the outside dir into sessionsDir as a subdirectory; readdir
    // recursive will walk into it and surface outside-orphan.jsonl.
    await fs.symlink(outsideDir, path.join(testDir, "linked-elsewhere"));

    const result = await pruneOrphanedTranscripts(testDir, [], {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    // The candidate is outside the canonical sessionsDir — it must not be
    // counted as pruned, and the file must still exist at its real location.
    expect(result.pruned).toBe(0);
    await expect(fs.stat(outsideOrphanPath)).resolves.toBeDefined();
  });

  it("defensively skips *.checkpoint.*.jsonl snapshots even when not in preservedPaths", async () => {
    // Compaction-checkpoint snapshots written by session-compaction-checkpoints
    // are referenced from entry.compactionCheckpoints[] rather than
    // resolveSessionTranscriptCandidates, so a caller that forgets to
    // enumerate them must not lose live snapshots. The dirent filter skips
    // `*.checkpoint.*.jsonl` regardless of preservedPaths.
    const sessionName = "abc-uuid";
    const checkpointName = `${sessionName}.checkpoint.${crypto.randomUUID()}`;
    await writeTranscript(sessionName, "abc-uuid", 0);
    await writeTranscript(checkpointName, "abc-uuid", -60 * DAY_MS);
    const preservedPaths = [path.join(testDir, `${sessionName}.jsonl`)];

    const result = await pruneOrphanedTranscripts(testDir, preservedPaths, {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(0);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain(`${checkpointName}.jsonl`);
    expect(remaining).toContain(`${sessionName}.jsonl`);
  });

  it("prunes orphan transcripts whose session id contains the literal '.checkpoint.' (no checkpoint-pattern over-match)", async () => {
    // SAFE_SESSION_ID_RE permits dots, so a session id like
    // `release.checkpoint.2026` produces `release.checkpoint.2026.jsonl`. The
    // dirent filter must not skip this file: only `.checkpoint.<uuid-v4>.jsonl`
    // shapes belong to compaction snapshots. Substring-matching `.checkpoint.`
    // would silently leave real orphans behind.
    const overMatchName = "release.checkpoint.2026";
    await writeTranscript(overMatchName, overMatchName, -60 * DAY_MS);

    const result = await pruneOrphanedTranscripts(testDir, [], {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(1);
    const remaining = await fs.readdir(testDir);
    expect(remaining).not.toContain(`${overMatchName}.jsonl`);
  });

  it("does not delete unrelated .jsonl files lacking a session header (custom session.store scenario)", async () => {
    // Simulate a custom session.store dir that contains unrelated logs or
    // exports. An old-enough .jsonl without a valid session header is left
    // alone even though it is not in preservedPaths.
    const filePath = path.join(testDir, "my-unrelated-log.jsonl");
    await fs.writeFile(filePath, `{"kind":"log","ts":"2025-01-01T00:00:00Z"}\n`, "utf-8");
    const mtime = new Date(Date.now() - 60 * DAY_MS);
    await fs.utimes(filePath, mtime, mtime);

    const result = await pruneOrphanedTranscripts(testDir, [], {
      mode: "enforce",
      pruneAfterMs: 30 * DAY_MS,
    });

    expect(result.pruned).toBe(0);
    const remaining = await fs.readdir(testDir);
    expect(remaining).toContain("my-unrelated-log.jsonl");
  });
});
