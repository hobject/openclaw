import { EventEmitter } from "node:events";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  bundledDistPluginFile,
  bundledPluginFile,
  bundledPluginRoot,
} from "openclaw/plugin-sdk/test-fixtures";
import { describe, expect, it, vi } from "vitest";
import {
  BUILD_STAMP_FILE,
  RUNTIME_POSTBUILD_STAMP_FILE,
} from "../../scripts/lib/local-build-metadata-paths.mjs";
import {
  acquireRunNodeBuildLock,
  resolveBuildRequirement,
  resolveRuntimePostBuildRequirement,
  runNodeMain,
} from "../../scripts/run-node.mjs";
import { withTempDir } from "../test-helpers/temp-dir.js";

const ROOT_SRC = "src/index.ts";
const ROOT_TSCONFIG = "tsconfig.json";
const ROOT_PACKAGE = "package.json";
const ROOT_TSDOWN = "tsdown.config.ts";
const GENERATED_A2UI_BUNDLE = "src/canvas-host/a2ui/a2ui.bundle.js";
const GENERATED_A2UI_BUNDLE_HASH = "src/canvas-host/a2ui/.bundle.hash";
const DIST_ENTRY = "dist/entry.js";
const BUILD_STAMP = `dist/${BUILD_STAMP_FILE}`;
const RUNTIME_POSTBUILD_STAMP = `dist/${RUNTIME_POSTBUILD_STAMP_FILE}`;
const DIST_CHANNEL_CATALOG = "dist/channel-catalog.json";
const DIST_PLUGIN_SDK_ROOT_ALIAS = "dist/plugin-sdk/root-alias.cjs";
const DIST_PLUGIN_SDK_INDEX = "dist/plugin-sdk/index.js";
const DIST_PLUGIN_SDK_JSON_STORE = "dist/plugin-sdk/json-store.js";
const DIST_PLUGIN_SDK_STATE_PATHS = "dist/plugin-sdk/state-paths.js";
const DIST_EXTENSION_OPENCLAW_ALIAS_PACKAGE = "dist/extensions/node_modules/openclaw/package.json";
const DIST_EXTENSION_OPENCLAW_ALIAS_INDEX =
  "dist/extensions/node_modules/openclaw/plugin-sdk/index.js";
const DIST_EXTENSION_OPENCLAW_ALIAS_JSON_STORE =
  "dist/extensions/node_modules/openclaw/plugin-sdk/json-store.js";
const DIST_EXTENSION_OPENCLAW_ALIAS_STATE_PATHS =
  "dist/extensions/node_modules/openclaw/plugin-sdk/state-paths.js";
const QA_LAB_PLUGIN_SDK_ENTRY = "dist/plugin-sdk/qa-lab.js";
const QA_RUNTIME_PLUGIN_SDK_ENTRY = "dist/plugin-sdk/qa-runtime.js";
const DIST_EXTENSION_OPENCLAW_ALIAS_QA_RUNTIME =
  "dist/extensions/node_modules/openclaw/plugin-sdk/qa-runtime.js";
const EXTENSION_SRC = bundledPluginFile("demo", "src/index.ts");
const EXTENSION_MANIFEST = bundledPluginFile("demo", "openclaw.plugin.json");
const EXTENSION_PACKAGE = bundledPluginFile("demo", "package.json");
const EXTENSION_README = bundledPluginFile("demo", "README.md");
const QA_LAB_SOURCE_MANIFEST = bundledPluginFile("qa-lab", "openclaw.plugin.json");
const QA_LAB_SOURCE_PACKAGE = bundledPluginFile("qa-lab", "package.json");
const QA_LAB_SOURCE_CLI = bundledPluginFile("qa-lab", "cli.ts");
const QA_LAB_SOURCE_RUNTIME_API = bundledPluginFile("qa-lab", "runtime-api.ts");
const DIST_EXTENSION_SRC_INDEX = bundledDistPluginFile("demo", "src/index.js");
const DIST_EXTENSION_STRAY_RUNTIME_ASSET = bundledDistPluginFile("demo", "mcp-proxy.mjs");
const DIST_EXTENSION_MANIFEST = bundledDistPluginFile("demo", "openclaw.plugin.json");
const DIST_EXTENSION_PACKAGE = bundledDistPluginFile("demo", "package.json");
const DIST_RUNTIME_EXTENSION_SRC_INDEX = "dist-runtime/extensions/demo/src/index.js";
const DIST_RUNTIME_EXTENSION_MANIFEST = "dist-runtime/extensions/demo/openclaw.plugin.json";
const DIST_RUNTIME_EXTENSION_PACKAGE = "dist-runtime/extensions/demo/package.json";
const DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP = ".artifacts/bundled-runtime-deps-stamps/demo.json";
const DIST_EXTENSION_RUNTIME_DEP_FILE = bundledDistPluginFile(
  "demo",
  "node_modules/direct/index.js",
);
const DIFFS_EXTENSION_SRC = bundledPluginFile("diffs", "src/index.ts");
const DIFFS_EXTENSION_MANIFEST = bundledPluginFile("diffs", "openclaw.plugin.json");
const DIFFS_EXTENSION_PACKAGE = bundledPluginFile("diffs", "package.json");
const DIFFS_EXTENSION_ASSET_SOURCE = bundledPluginFile("diffs", "assets/viewer-runtime.js");
const DIFFS_EXTENSION_SKILL = bundledPluginFile("diffs", "skills/diffs/SKILL.md");
const DIST_DIFFS_EXTENSION_SRC_INDEX = bundledDistPluginFile("diffs", "src/index.js");
const DIST_DIFFS_EXTENSION_MANIFEST = bundledDistPluginFile("diffs", "openclaw.plugin.json");
const DIST_DIFFS_EXTENSION_PACKAGE = bundledDistPluginFile("diffs", "package.json");
const DIST_DIFFS_EXTENSION_ASSET = bundledDistPluginFile("diffs", "assets/viewer-runtime.js");
const DIST_DIFFS_EXTENSION_SKILL = bundledDistPluginFile("diffs", "skills/diffs/SKILL.md");
const DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX = "dist-runtime/extensions/diffs/src/index.js";
const DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST = "dist-runtime/extensions/diffs/openclaw.plugin.json";
const DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE = "dist-runtime/extensions/diffs/package.json";
const DIST_RUNTIME_DIFFS_EXTENSION_ASSET = "dist-runtime/extensions/diffs/assets/viewer-runtime.js";
const DIST_RUNTIME_DIFFS_EXTENSION_SKILL = "dist-runtime/extensions/diffs/skills/diffs/SKILL.md";
const DIST_QA_LAB_CLI = bundledDistPluginFile("qa-lab", "cli.js");
const DIST_QA_LAB_RUNTIME_API = bundledDistPluginFile("qa-lab", "runtime-api.js");
const DIST_QA_LAB_MANIFEST = bundledDistPluginFile("qa-lab", "openclaw.plugin.json");
const DIST_QA_LAB_PACKAGE = bundledDistPluginFile("qa-lab", "package.json");

const OLD_TIME = new Date("2026-03-13T10:00:00.000Z");
const BUILD_TIME = new Date("2026-03-13T12:00:00.000Z");
const NEW_TIME = new Date("2026-03-13T12:00:01.000Z");

const BASE_PROJECT_FILES = {
  [ROOT_TSCONFIG]: "{}\n",
  [ROOT_PACKAGE]: '{"name":"openclaw-test"}\n',
  [DIST_ENTRY]: "console.log('built');\n",
  [BUILD_STAMP]: '{"head":"abc123"}\n',
} as const;

const CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS = [
  DIST_PLUGIN_SDK_INDEX,
  DIST_PLUGIN_SDK_JSON_STORE,
  DIST_PLUGIN_SDK_STATE_PATHS,
] as const;

const CURRENT_STAGED_ALIAS_OUTPUT_PATHS = [
  DIST_EXTENSION_OPENCLAW_ALIAS_PACKAGE,
  DIST_EXTENSION_OPENCLAW_ALIAS_INDEX,
  DIST_EXTENSION_OPENCLAW_ALIAS_JSON_STORE,
  DIST_EXTENSION_OPENCLAW_ALIAS_STATE_PATHS,
] as const;

const PRIVATE_QA_SOURCE_PATHS = [
  QA_LAB_SOURCE_MANIFEST,
  QA_LAB_SOURCE_PACKAGE,
  QA_LAB_SOURCE_CLI,
  QA_LAB_SOURCE_RUNTIME_API,
] as const;

const PRIVATE_QA_DIST_OUTPUT_PATHS = [
  QA_LAB_PLUGIN_SDK_ENTRY,
  QA_RUNTIME_PLUGIN_SDK_ENTRY,
  DIST_QA_LAB_CLI,
  DIST_QA_LAB_RUNTIME_API,
  DIST_QA_LAB_MANIFEST,
  DIST_QA_LAB_PACKAGE,
  DIST_EXTENSION_OPENCLAW_ALIAS_QA_RUNTIME,
] as const;

function createBundledDistMetadataFiles() {
  return {
    [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
    [DIST_EXTENSION_PACKAGE]:
      JSON.stringify(
        {
          name: "@openclaw/demo",
          openclaw: {
            extensions: ["./index.js"],
          },
        },
        null,
        2,
      ) + "\n",
  };
}

function createCurrentRuntimePostBuildFiles() {
  return {
    [RUNTIME_POSTBUILD_STAMP]: '{"head":"abc123"}\n',
    [DIST_CHANNEL_CATALOG]: '{"entries":[]}\n',
    [DIST_PLUGIN_SDK_ROOT_ALIAS]: "module.exports = {};\n",
    [DIST_PLUGIN_SDK_INDEX]: "export {};\n",
    [DIST_PLUGIN_SDK_JSON_STORE]: "export {};\n",
    [DIST_PLUGIN_SDK_STATE_PATHS]: "export {};\n",
    [DIST_EXTENSION_OPENCLAW_ALIAS_PACKAGE]:
      JSON.stringify(
        {
          name: "openclaw",
          type: "module",
          exports: {
            "./plugin-sdk": "./plugin-sdk/index.js",
            "./plugin-sdk/*": "./plugin-sdk/*.js",
          },
        },
        null,
        2,
      ) + "\n",
    [DIST_EXTENSION_OPENCLAW_ALIAS_INDEX]: "export {};\n",
    [DIST_EXTENSION_OPENCLAW_ALIAS_JSON_STORE]: "export {};\n",
    [DIST_EXTENSION_OPENCLAW_ALIAS_STATE_PATHS]: "export {};\n",
    [DIST_RUNTIME_EXTENSION_SRC_INDEX]: "export {};\n",
    [DIST_RUNTIME_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
    [DIST_RUNTIME_EXTENSION_PACKAGE]:
      JSON.stringify(
        {
          name: "@openclaw/demo",
          openclaw: {
            extensions: ["./src/index.js"],
          },
        },
        null,
        2,
      ) + "\n",
  };
}

function createStalePrivateQaRuntimeFiles() {
  return {
    [QA_LAB_SOURCE_MANIFEST]: '{"id":"qa-lab","configSchema":{"type":"object"}}\n',
    [QA_LAB_SOURCE_PACKAGE]:
      JSON.stringify(
        {
          name: "@openclaw/qa-lab",
          openclaw: {
            extensions: ["./cli.ts", "./runtime-api.ts"],
          },
        },
        null,
        2,
      ) + "\n",
    [QA_LAB_SOURCE_CLI]: "export const qaLabCli = true;\n",
    [QA_LAB_SOURCE_RUNTIME_API]: "export const qaLabRuntime = true;\n",
    [DIST_QA_LAB_CLI]: "export const qaLabCli = true;\n",
    [DIST_QA_LAB_RUNTIME_API]: "export const qaLabRuntime = true;\n",
    [DIST_QA_LAB_MANIFEST]: '{"id":"qa-lab","configSchema":{"type":"object"}}\n',
    [DIST_QA_LAB_PACKAGE]:
      JSON.stringify(
        {
          name: "@openclaw/qa-lab",
          openclaw: {
            extensions: ["./cli.js", "./runtime-api.js"],
          },
        },
        null,
        2,
      ) + "\n",
    [QA_LAB_PLUGIN_SDK_ENTRY]: "export const qaLab = true;\n",
    [QA_RUNTIME_PLUGIN_SDK_ENTRY]: "export const qaRuntime = true;\n",
    [DIST_EXTENSION_OPENCLAW_ALIAS_QA_RUNTIME]: "export const qaRuntime = true;\n",
  };
}

function createCurrentRuntimePostBuildFilesWithout(...missingPaths: string[]) {
  const files: Record<string, string> = { ...createCurrentRuntimePostBuildFiles() };
  for (const missingPath of missingPaths) {
    delete files[missingPath];
  }
  return files;
}

function createExitedProcess(code: number | null, signal: string | null = null) {
  return {
    on: (event: string, cb: (code: number | null, signal: string | null) => void) => {
      if (event === "exit") {
        queueMicrotask(() => cb(code, signal));
      }
      return undefined;
    },
  };
}

function createPipedExitedProcess(params: {
  code?: number | null;
  signal?: string | null;
  stderr?: string;
  stdout?: string;
}) {
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  return {
    stdout,
    stderr,
    on: (event: string, cb: (code: number | null, signal: string | null) => void) => {
      if (event === "exit") {
        queueMicrotask(() => {
          if (params.stdout) {
            stdout.emit("data", Buffer.from(params.stdout));
          }
          if (params.stderr) {
            stderr.emit("data", Buffer.from(params.stderr));
          }
          cb(params.code ?? 0, params.signal ?? null);
        });
      }
      return undefined;
    },
  };
}

function createFakeProcess() {
  return Object.assign(new EventEmitter(), {
    pid: 4242,
    execPath: process.execPath,
  }) as unknown as NodeJS.Process;
}

async function writeRuntimePostBuildScaffold(tmp: string): Promise<void> {
  const pluginSdkAliasPath = path.join(tmp, "src", "plugin-sdk", "root-alias.cjs");
  await fs.mkdir(path.dirname(pluginSdkAliasPath), { recursive: true });
  await fs.mkdir(path.join(tmp, "extensions"), { recursive: true });
  await fs.writeFile(pluginSdkAliasPath, "module.exports = {};\n", "utf-8");
  await fs.utimes(pluginSdkAliasPath, BUILD_TIME, BUILD_TIME);
}

function expectedBuildSpawn() {
  return [process.execPath, "scripts/tsdown-build.mjs", "--no-clean"];
}

function statusCommandSpawn() {
  return [process.execPath, "openclaw.mjs", "status"];
}

function gatewayCallStatusCommandSpawn() {
  return [process.execPath, "openclaw.mjs", "gateway", "call", "status", "--json"];
}

function resolvePath(tmp: string, relativePath: string) {
  return path.join(tmp, relativePath);
}

async function writeProjectFiles(tmp: string, files: Record<string, string>) {
  for (const [relativePath, contents] of Object.entries(files)) {
    const absolutePath = resolvePath(tmp, relativePath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, contents, "utf-8");
  }
}

async function touchProjectFiles(tmp: string, relativePaths: string[], time: Date) {
  for (const relativePath of relativePaths) {
    const absolutePath = resolvePath(tmp, relativePath);
    await fs.utimes(absolutePath, time, time);
  }
}

async function setupTrackedProject(
  tmp: string,
  options: {
    files?: Record<string, string>;
    oldPaths?: string[];
    buildPaths?: string[];
    newPaths?: string[];
  } = {},
) {
  await writeRuntimePostBuildScaffold(tmp);
  await writeProjectFiles(tmp, {
    ...BASE_PROJECT_FILES,
    ...options.files,
  });
  await touchProjectFiles(tmp, options.oldPaths ?? [], OLD_TIME);
  await touchProjectFiles(tmp, options.buildPaths ?? [], BUILD_TIME);
  await touchProjectFiles(tmp, options.newPaths ?? [], NEW_TIME);
}

function createSpawnRecorder(
  options: {
    gitHead?: string;
    gitStatus?: string;
  } = {},
) {
  const spawnCalls: string[][] = [];
  const spawn = (cmd: string, args: string[]) => {
    spawnCalls.push([cmd, ...args]);
    return createExitedProcess(0);
  };
  const spawnSync = (cmd: string, args: string[]) => {
    if (cmd === "git" && args[0] === "rev-parse" && options.gitHead !== undefined) {
      return { status: 0, stdout: options.gitHead };
    }
    if (cmd === "git" && args[0] === "status" && options.gitStatus !== undefined) {
      return { status: 0, stdout: options.gitStatus };
    }
    return { status: 1, stdout: "" };
  };
  return { spawnCalls, spawn, spawnSync };
}

function createBuildRequirementDeps(
  tmp: string,
  options: {
    gitHead?: string;
    gitStatus?: string;
    env?: Record<string, string>;
  } = {},
) {
  const { spawnSync } = createSpawnRecorder({
    gitHead: options.gitHead,
    gitStatus: options.gitStatus,
  });
  return {
    cwd: tmp,
    env: {
      ...process.env,
      ...options.env,
    },
    fs: fsSync,
    spawnSync,
    distRoot: path.join(tmp, "dist"),
    distEntry: path.join(tmp, DIST_ENTRY),
    buildStampPath: path.join(tmp, BUILD_STAMP),
    runtimePostBuildStampPath: path.join(tmp, RUNTIME_POSTBUILD_STAMP),
    sourceRoots: [path.join(tmp, "src"), path.join(tmp, bundledPluginRoot("demo"))].map(
      (sourceRoot) => ({
        name: path.relative(tmp, sourceRoot).replaceAll("\\", "/"),
        path: sourceRoot,
      }),
    ),
    configFiles: [ROOT_TSCONFIG, ROOT_PACKAGE, ROOT_TSDOWN].map((filePath) =>
      path.join(tmp, filePath),
    ),
  };
}

async function runStatusCommand(params: {
  tmp: string;
  spawn: (cmd: string, args: string[]) => ReturnType<typeof createExitedProcess>;
  spawnSync?: (cmd: string, args: string[]) => { status: number; stdout: string };
  env?: Record<string, string>;
  runRuntimePostBuild?: (params?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
  }) => void | Promise<void>;
}) {
  return await runNodeMain({
    cwd: params.tmp,
    args: ["status"],
    env: {
      ...process.env,
      OPENCLAW_RUNNER_LOG: "0",
      ...params.env,
    },
    spawn: params.spawn,
    ...(params.spawnSync ? { spawnSync: params.spawnSync } : {}),
    ...(params.runRuntimePostBuild ? { runRuntimePostBuild: params.runRuntimePostBuild } : {}),
    execPath: process.execPath,
    platform: process.platform,
  });
}

async function runGatewayCallStatusCommand(params: {
  tmp: string;
  spawn: (cmd: string, args: string[]) => ReturnType<typeof createExitedProcess>;
  spawnSync?: (cmd: string, args: string[]) => { status: number; stdout: string };
  env?: Record<string, string>;
  runRuntimePostBuild?: (params?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
  }) => void | Promise<void>;
}) {
  return await runNodeMain({
    cwd: params.tmp,
    args: ["gateway", "call", "status", "--json"],
    env: {
      ...process.env,
      OPENCLAW_RUNNER_LOG: "0",
      ...params.env,
    },
    spawn: params.spawn,
    ...(params.spawnSync ? { spawnSync: params.spawnSync } : {}),
    ...(params.runRuntimePostBuild ? { runRuntimePostBuild: params.runRuntimePostBuild } : {}),
    execPath: process.execPath,
    platform: process.platform,
  });
}

async function runQaCommand(params: {
  tmp: string;
  spawn: (cmd: string, args: string[]) => ReturnType<typeof createExitedProcess>;
  spawnSync?: (cmd: string, args: string[]) => { status: number; stdout: string };
  env?: Record<string, string>;
  runRuntimePostBuild?: (params?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
  }) => void | Promise<void>;
}) {
  return await runNodeMain({
    cwd: params.tmp,
    args: ["qa", "suite", "--transport", "qa-channel", "--provider-mode", "mock-openai"],
    env: {
      ...process.env,
      OPENCLAW_RUNNER_LOG: "0",
      ...params.env,
    },
    spawn: params.spawn,
    ...(params.spawnSync ? { spawnSync: params.spawnSync } : {}),
    ...(params.runRuntimePostBuild ? { runRuntimePostBuild: params.runRuntimePostBuild } : {}),
    execPath: process.execPath,
    platform: process.platform,
  });
}

async function expectManifestId(tmp: string, relativePath: string, id: string) {
  await expect(
    fs.readFile(resolvePath(tmp, relativePath), "utf-8").then((raw) => JSON.parse(raw)),
  ).resolves.toMatchObject({ id });
}

describe("run-node script", () => {
  it.runIf(process.platform !== "win32")(
    "preserves control-ui assets by building with tsdown --no-clean",
    async () => {
      await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
        const argsPath = resolvePath(tmp, ".build-args.txt");
        const indexPath = resolvePath(tmp, "dist/control-ui/index.html");

        await writeRuntimePostBuildScaffold(tmp);
        await fs.mkdir(path.dirname(indexPath), { recursive: true });
        await fs.writeFile(indexPath, "<html>sentinel</html>\n", "utf-8");

        const nodeCalls: string[][] = [];
        const spawn = (cmd: string, args: string[]) => {
          if (cmd === process.execPath && args[0] === "scripts/tsdown-build.mjs") {
            fsSync.writeFileSync(argsPath, args.join(" "), "utf-8");
            if (!args.includes("--no-clean")) {
              fsSync.rmSync(resolvePath(tmp, "dist/control-ui"), { recursive: true, force: true });
            }
          }
          if (cmd === process.execPath) {
            nodeCalls.push([cmd, ...args]);
          }
          return createExitedProcess(0);
        };

        const exitCode = await runNodeMain({
          cwd: tmp,
          args: ["--version"],
          env: {
            ...process.env,
            OPENCLAW_FORCE_BUILD: "1",
            OPENCLAW_RUNNER_LOG: "0",
          },
          spawn,
          execPath: process.execPath,
          platform: process.platform,
        });

        expect(exitCode).toBe(0);
        await expect(fs.readFile(argsPath, "utf-8")).resolves.toContain(
          "scripts/tsdown-build.mjs --no-clean",
        );
        await expect(fs.readFile(indexPath, "utf-8")).resolves.toContain("sentinel");
        expect(nodeCalls).toEqual([
          [process.execPath, "scripts/tsdown-build.mjs", "--no-clean"],
          [process.execPath, "openclaw.mjs", "--version"],
        ]);
      });
    },
  );

  it("copies bundled plugin metadata after rebuilding from a clean dist", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await writeRuntimePostBuildScaffold(tmp);
      await writeProjectFiles(tmp, {
        [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
        [EXTENSION_PACKAGE]:
          JSON.stringify(
            {
              name: "demo",
              openclaw: {
                extensions: ["./src/index.ts", "./nested/entry.mts"],
              },
            },
            null,
            2,
          ) + "\n",
      });

      const spawnCalls: string[][] = [];
      const spawn = (cmd: string, args: string[]) => {
        spawnCalls.push([cmd, ...args]);
        return createExitedProcess(0);
      };

      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        env: { OPENCLAW_FORCE_BUILD: "1" },
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([expectedBuildSpawn(), statusCommandSpawn()]);

      await expect(
        fs.readFile(resolvePath(tmp, "dist/plugin-sdk/root-alias.cjs"), "utf-8"),
      ).resolves.toContain("module.exports = {};");
      await expect(
        fs
          .readFile(resolvePath(tmp, DIST_EXTENSION_MANIFEST), "utf-8")
          .then((raw) => JSON.parse(raw)),
      ).resolves.toMatchObject({ id: "demo" });
      await expect(
        fs.readFile(resolvePath(tmp, DIST_EXTENSION_PACKAGE), "utf-8"),
      ).resolves.toContain(
        '"extensions": [\n      "./src/index.js",\n      "./nested/entry.js"\n    ]',
      );
    });
  });

  it("tees launcher output into the requested generic output log", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp);
      const outputPath = path.join(tmp, ".artifacts", "qa-e2e", "matrix", "output.log");
      const spawnCalls: Array<{
        args: string[];
        env: Record<string, string | undefined>;
        stdio: unknown;
      }> = [];
      const spawn = (_cmd: string, args: string[], options?: unknown) => {
        const opts = options as { env?: NodeJS.ProcessEnv; stdio?: unknown } | undefined;
        spawnCalls.push({
          args,
          env: { ...opts?.env },
          stdio: opts?.stdio,
        });
        return createPipedExitedProcess({
          stdout: args[0] === "openclaw.mjs" ? "child stdout\n" : "",
          stderr: args[0] === "openclaw.mjs" ? "child stderr\n" : "",
        });
      };
      const mutedStream = {
        write: () => true,
      } as unknown as NodeJS.WriteStream;

      const exitCode = await runNodeMain({
        cwd: tmp,
        args: ["status"],
        env: {
          ...process.env,
          OPENCLAW_FORCE_BUILD: "1",
          OPENCLAW_RUNNER_LOG: "1",
          OPENCLAW_RUN_NODE_OUTPUT_LOG: outputPath,
        },
        spawn,
        stderr: mutedStream,
        stdout: mutedStream,
        execPath: process.execPath,
        platform: process.platform,
      } as Parameters<typeof runNodeMain>[0] & { stdout: NodeJS.WriteStream });

      expect(exitCode).toBe(0);
      await expect(fs.readFile(outputPath, "utf-8")).resolves.toContain("child stdout\n");
      await expect(fs.readFile(outputPath, "utf-8")).resolves.toContain("child stderr\n");
      await expect(fs.readFile(outputPath, "utf-8")).resolves.toContain("[openclaw]");
      expect(spawnCalls.at(-1)?.args).toEqual(["openclaw.mjs", "status"]);
      expect(spawnCalls.at(-1)?.env.OPENCLAW_RUN_NODE_OUTPUT_LOG).toBe(outputPath);
      expect(spawnCalls.at(-1)?.stdio).toEqual(["inherit", "pipe", "pipe"]);
    });
  });

  it("surfaces generic output log stream errors", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp);
      const outputPath = path.join(tmp, ".artifacts", "qa-e2e", "matrix", "output.log");
      await fs.mkdir(outputPath, { recursive: true });
      const spawn = () => createPipedExitedProcess({ stdout: "child stdout\n" });
      const stderrChunks: string[] = [];
      const mutedStream = {
        write: (chunk: string | Buffer) => {
          stderrChunks.push(String(chunk));
          return true;
        },
      } as unknown as NodeJS.WriteStream;

      const exitCode = await runNodeMain({
        cwd: tmp,
        args: ["status"],
        env: {
          ...process.env,
          OPENCLAW_RUNNER_LOG: "0",
          OPENCLAW_RUN_NODE_OUTPUT_LOG: outputPath,
        },
        spawn,
        stderr: mutedStream,
        stdout: mutedStream,
        execPath: process.execPath,
        platform: process.platform,
      } as Parameters<typeof runNodeMain>[0] & { stdout: NodeJS.WriteStream });

      expect(exitCode).toBe(1);
      expect(stderrChunks.join("")).toContain("Failed to write output log");
    });
  });

  it("does not mutate Matrix QA args when no generic output log is requested", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp);
      const spawnCalls: Array<{ args: string[]; env: Record<string, string | undefined> }> = [];
      const spawn = (_cmd: string, args: string[], options?: unknown) => {
        const opts = options as { env?: NodeJS.ProcessEnv } | undefined;
        spawnCalls.push({ args, env: { ...opts?.env } });
        return createPipedExitedProcess({});
      };
      const mutedStream = {
        write: () => true,
      } as unknown as NodeJS.WriteStream;

      const exitCode = await runNodeMain({
        cwd: tmp,
        args: ["qa", "matrix"],
        env: {
          ...process.env,
          OPENCLAW_RUNNER_LOG: "0",
        },
        spawn,
        stderr: mutedStream,
        stdout: mutedStream,
        execPath: process.execPath,
        platform: process.platform,
      } as Parameters<typeof runNodeMain>[0] & { stdout: NodeJS.WriteStream });

      expect(exitCode).toBe(0);
      const childArgs = spawnCalls.at(-1)?.args ?? [];
      expect(childArgs).toEqual(["openclaw.mjs", "qa", "matrix"]);
      expect(spawnCalls.at(-1)?.env.OPENCLAW_RUN_NODE_OUTPUT_LOG).toBeUndefined();
    });
  });

  it("skips rebuilding when dist is current and the source tree is clean", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
    });
  });

  it("skips rebuilding for private QA commands when the private QA facades are present", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [QA_LAB_PLUGIN_SDK_ENTRY]: "export const qaLab = true;\n",
          [QA_RUNTIME_PLUGIN_SDK_ENTRY]: "export const qaRuntime = true;\n",
        },
        oldPaths: [
          ROOT_SRC,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          QA_LAB_PLUGIN_SDK_ENTRY,
          QA_RUNTIME_PLUGIN_SDK_ENTRY,
        ],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runQaCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([
        [
          process.execPath,
          "openclaw.mjs",
          "qa",
          "suite",
          "--transport",
          "qa-channel",
          "--provider-mode",
          "mock-openai",
        ],
      ]);
    });
  });

  it("rebuilds private QA commands when the private QA runtime facade is missing", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [QA_LAB_PLUGIN_SDK_ENTRY]: "export const qaLab = true;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE, QA_LAB_PLUGIN_SDK_ENTRY],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runQaCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([
        expectedBuildSpawn(),
        [
          process.execPath,
          "openclaw.mjs",
          "qa",
          "suite",
          "--transport",
          "qa-channel",
          "--provider-mode",
          "mock-openai",
        ],
      ]);
    });
  });

  it("passes the synthesized private QA env into runtime postbuild staging", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [QA_LAB_PLUGIN_SDK_ENTRY]: "export const qaLab = true;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE, QA_LAB_PLUGIN_SDK_ENTRY],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runQaCommand({ tmp, spawn, spawnSync, runRuntimePostBuild });

      expect(exitCode).toBe(0);
      expect(runRuntimePostBuild).toHaveBeenCalledWith(
        expect.objectContaining({
          cwd: tmp,
          env: expect.objectContaining({
            OPENCLAW_BUILD_PRIVATE_QA: "1",
            OPENCLAW_ENABLE_PRIVATE_QA_CLI: "1",
          }),
        }),
      );
    });
  });

  it("derives private QA facade checks from distRoot for direct freshness checks", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [QA_LAB_PLUGIN_SDK_ENTRY]: "export const qaLab = true;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE, QA_LAB_PLUGIN_SDK_ENTRY],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const requirement = resolveBuildRequirement(
        createBuildRequirementDeps(tmp, {
          env: { OPENCLAW_BUILD_PRIVATE_QA: "1" },
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldBuild: true,
        reason: "missing_private_qa_dist",
      });
    });
  });

  it("ignores stale private QA outputs during non-QA runtime postbuild checks", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          ...createCurrentRuntimePostBuildFiles(),
          ...createStalePrivateQaRuntimeFiles(),
        },
        oldPaths: [...PRIVATE_QA_SOURCE_PATHS, ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
          ...PRIVATE_QA_DIST_OUTPUT_PATHS,
        ],
      });

      expect(
        resolveRuntimePostBuildRequirement(
          createBuildRequirementDeps(tmp, {
            gitHead: "abc123\n",
            gitStatus: "",
          }),
        ),
      ).toEqual({
        shouldSync: false,
        reason: "clean",
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });

      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).not.toHaveBeenCalled();
    });
  });

  it("requires private QA wrappers when private QA runtime outputs are enabled", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          ...createCurrentRuntimePostBuildFiles(),
          ...createStalePrivateQaRuntimeFiles(),
        },
        oldPaths: [...PRIVATE_QA_SOURCE_PATHS, ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
          ...PRIVATE_QA_DIST_OUTPUT_PATHS,
        ],
      });

      expect(
        resolveRuntimePostBuildRequirement(
          createBuildRequirementDeps(tmp, {
            env: { OPENCLAW_BUILD_PRIVATE_QA: "1" },
            gitHead: "abc123\n",
            gitStatus: "",
          }),
        ),
      ).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("skips runtime postbuild restaging in watch mode when staged runtime artifacts are current", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).not.toHaveBeenCalled();
    });
  });

  it("restages runtime artifacts in watch mode when required staged outputs are missing", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFilesWithout(DIST_EXTENSION_OPENCLAW_ALIAS_JSON_STORE),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_EXTENSION_OPENCLAW_ALIAS_PACKAGE,
          DIST_EXTENSION_OPENCLAW_ALIAS_INDEX,
          DIST_EXTENSION_OPENCLAW_ALIAS_STATE_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledOnce();
    });
  });

  it("rebuilds in watch mode when bundled plugin package entries need new dist outputs", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./new-entry.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [bundledPluginFile("demo", "new-entry.ts")]: "export default 1;\n",
          [bundledDistPluginFile("demo", "index.js")]: "export default 1;\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./index.js"],
                },
              },
              null,
              2,
            ) + "\n",
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          EXTENSION_PACKAGE,
          bundledPluginFile("demo", "new-entry.ts"),
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          bundledDistPluginFile("demo", "index.js"),
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const spawnCalls: string[][] = [];
      const spawn = (cmd: string, args: string[]) => {
        spawnCalls.push([cmd, ...args]);
        if (cmd === process.execPath && args[0] === "scripts/tsdown-build.mjs") {
          fsSync.mkdirSync(
            path.dirname(resolvePath(tmp, bundledDistPluginFile("demo", "new-entry.js"))),
            {
              recursive: true,
            },
          );
          fsSync.writeFileSync(
            resolvePath(tmp, bundledDistPluginFile("demo", "new-entry.js")),
            "export default 1;\n",
            "utf8",
          );
        }
        return createExitedProcess(0);
      };
      const { spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_PACKAGE}\n`,
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([expectedBuildSpawn(), statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledOnce();
    });
  });

  it("rebuilds before syncing missing runtime outputs when bundled plugin package entries need new dist outputs", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./new-entry.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [bundledPluginFile("demo", "new-entry.ts")]: "export default 1;\n",
          [bundledDistPluginFile("demo", "index.js")]: "export default 1;\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./index.js"],
                },
              },
              null,
              2,
            ) + "\n",
          ...createCurrentRuntimePostBuildFilesWithout(DIST_CHANNEL_CATALOG),
        },
        oldPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          EXTENSION_PACKAGE,
          bundledPluginFile("demo", "new-entry.ts"),
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          bundledDistPluginFile("demo", "index.js"),
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const spawnCalls: string[][] = [];
      const spawn = (cmd: string, args: string[]) => {
        spawnCalls.push([cmd, ...args]);
        if (cmd === process.execPath && args[0] === "scripts/tsdown-build.mjs") {
          fsSync.mkdirSync(
            path.dirname(resolvePath(tmp, bundledDistPluginFile("demo", "new-entry.js"))),
            {
              recursive: true,
            },
          );
          fsSync.writeFileSync(
            resolvePath(tmp, bundledDistPluginFile("demo", "new-entry.js")),
            "export default 1;\n",
            "utf8",
          );
        }
        return createExitedProcess(0);
      };
      const { spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_PACKAGE}\n`,
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([expectedBuildSpawn(), statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledOnce();
    });
  });

  it("skips runtime postbuild in watch mode for dirty bundled plugin package metadata when dist is current", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
                version: "2.0.0",
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.js"],
                },
                version: "1.0.0",
              },
              null,
              2,
            ) + "\n",
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_PACKAGE}\n`,
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).not.toHaveBeenCalled();
    });
  });

  it("restages runtime postbuild in watch mode for dirty bundled plugin skill edits", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const diffsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/diffs",
            openclaw: {
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";
      const diffsManifest =
        '{"id":"diffs","configSchema":{"type":"object"},"skills":["./skills"]}\n';

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [DIFFS_EXTENSION_SRC]: "export const diffs = true;\n",
          [DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIFFS_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/diffs",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          [DIST_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIST_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_RUNTIME_DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [
          ROOT_SRC,
          DIFFS_EXTENSION_SRC,
          DIFFS_EXTENSION_MANIFEST,
          DIFFS_EXTENSION_PACKAGE,
          DIFFS_EXTENSION_SKILL,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_DIFFS_EXTENSION_SRC_INDEX,
          DIST_DIFFS_EXTENSION_MANIFEST,
          DIST_DIFFS_EXTENSION_PACKAGE,
          DIST_DIFFS_EXTENSION_SKILL,
          DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST,
          DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE,
          DIST_RUNTIME_DIFFS_EXTENSION_SKILL,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${DIFFS_EXTENSION_SKILL}\n`,
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledOnce();
    });
  });

  it("preserves package rewrite skips in watch mode when git status is unavailable", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./new-entry.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [bundledPluginFile("demo", "new-entry.ts")]: "export default 1;\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFilesWithout(DIST_PLUGIN_SDK_ROOT_ALIAS),
        },
        oldPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          EXTENSION_PACKAGE,
          bundledPluginFile("demo", "new-entry.ts"),
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
        ],
      });

      const runRuntimePostBuild = vi.fn(async () => {
        await writeProjectFiles(tmp, {
          ...createCurrentRuntimePostBuildFiles(),
        });
      });
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledWith(
        expect.objectContaining({
          cwd: tmp,
          env: expect.objectContaining({
            OPENCLAW_RUNTIME_POSTBUILD_SKIP_PACKAGE_REWRITE_IDS: "demo",
          }),
        }),
      );
    });
  });

  it("rebuilds in watch mode when other dirty runtime inputs accompany an unbuilt package entry", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const diffsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/diffs",
            openclaw: {
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";
      const diffsManifest =
        '{"id":"diffs","configSchema":{"type":"object"},"skills":["./skills"]}\n';

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./new-entry.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [bundledPluginFile("demo", "new-entry.ts")]: "export default 1;\n",
          [bundledDistPluginFile("demo", "index.js")]: "export default 1;\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./index.js"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIFFS_EXTENSION_SRC]: "export const diffs = true;\n",
          [DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIFFS_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/diffs",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          [DIST_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIST_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_RUNTIME_DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          EXTENSION_PACKAGE,
          bundledPluginFile("demo", "new-entry.ts"),
          DIFFS_EXTENSION_SRC,
          DIFFS_EXTENSION_MANIFEST,
          DIFFS_EXTENSION_PACKAGE,
          DIFFS_EXTENSION_SKILL,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          bundledDistPluginFile("demo", "index.js"),
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_DIFFS_EXTENSION_SRC_INDEX,
          DIST_DIFFS_EXTENSION_MANIFEST,
          DIST_DIFFS_EXTENSION_PACKAGE,
          DIST_DIFFS_EXTENSION_SKILL,
          DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST,
          DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE,
          DIST_RUNTIME_DIFFS_EXTENSION_SKILL,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const spawnCalls: string[][] = [];
      const spawn = (cmd: string, args: string[]) => {
        spawnCalls.push([cmd, ...args]);
        if (cmd === process.execPath && args[0] === "scripts/tsdown-build.mjs") {
          fsSync.mkdirSync(
            path.dirname(resolvePath(tmp, bundledDistPluginFile("demo", "new-entry.js"))),
            {
              recursive: true,
            },
          );
          fsSync.writeFileSync(
            resolvePath(tmp, bundledDistPluginFile("demo", "new-entry.js")),
            "export default 1;\n",
            "utf8",
          );
        }
        return createExitedProcess(0);
      };
      const { spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_PACKAGE}\n M ${DIFFS_EXTENSION_SKILL}\n`,
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        env: { OPENCLAW_WATCH_MODE: "1" },
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([expectedBuildSpawn(), statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledOnce();
    });
  });

  it("skips runtime postbuild restaging when the runtime stamp is current", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).not.toHaveBeenCalled();
    });
  });

  it("restages runtime artifacts when runtime metadata is dirty", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFiles(),
        },
        buildPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_MANIFEST}\n`,
      });
      const exitCode = await runStatusCommand({
        tmp,
        spawn,
        spawnSync,
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledOnce();
    });
  });

  it("serializes runtime postbuild restaging across concurrent clean launchers", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      let activePostbuilds = 0;
      let maxActivePostbuilds = 0;
      const runRuntimePostBuild = vi.fn(async () => {
        activePostbuilds += 1;
        maxActivePostbuilds = Math.max(maxActivePostbuilds, activePostbuilds);
        await new Promise((resolve) => setTimeout(resolve, 25));
        await writeProjectFiles(tmp, createCurrentRuntimePostBuildFiles());
        activePostbuilds -= 1;
      });
      const { spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });

      await expect(
        Promise.all([
          runStatusCommand({
            tmp,
            spawn,
            spawnSync,
            env: {
              OPENCLAW_RUN_NODE_BUILD_LOCK_POLL_MS: "1",
            },
            runRuntimePostBuild,
          }),
          runStatusCommand({
            tmp,
            spawn,
            spawnSync,
            env: {
              OPENCLAW_RUN_NODE_BUILD_LOCK_POLL_MS: "1",
            },
            runRuntimePostBuild,
          }),
        ]),
      ).resolves.toEqual([0, 0]);

      expect(runRuntimePostBuild).toHaveBeenCalledTimes(1);
      expect(maxActivePostbuilds).toBe(1);
      expect(fsSync.existsSync(path.join(tmp, ".artifacts", "run-node-build.lock"))).toBe(false);
    });
  });

  it("serializes watch-mode runtime postbuild restaging across concurrent launchers", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFilesWithout(DIST_EXTENSION_OPENCLAW_ALIAS_JSON_STORE),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_EXTENSION_OPENCLAW_ALIAS_PACKAGE,
          DIST_EXTENSION_OPENCLAW_ALIAS_INDEX,
          DIST_EXTENSION_OPENCLAW_ALIAS_STATE_PATHS,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
        ],
      });

      let activePostbuilds = 0;
      let maxActivePostbuilds = 0;
      const runRuntimePostBuild = vi.fn(async () => {
        activePostbuilds += 1;
        maxActivePostbuilds = Math.max(maxActivePostbuilds, activePostbuilds);
        await new Promise((resolve) => setTimeout(resolve, 25));
        await writeProjectFiles(tmp, createCurrentRuntimePostBuildFiles());
        activePostbuilds -= 1;
      });
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });

      await expect(
        Promise.all([
          runStatusCommand({
            tmp,
            spawn,
            spawnSync,
            env: {
              OPENCLAW_WATCH_MODE: "1",
              OPENCLAW_RUN_NODE_BUILD_LOCK_POLL_MS: "1",
            },
            runRuntimePostBuild,
          }),
          runStatusCommand({
            tmp,
            spawn,
            spawnSync,
            env: {
              OPENCLAW_WATCH_MODE: "1",
              OPENCLAW_RUN_NODE_BUILD_LOCK_POLL_MS: "1",
            },
            runRuntimePostBuild,
          }),
        ]),
      ).resolves.toEqual([0, 0]);

      expect(spawnCalls).toEqual([statusCommandSpawn(), statusCommandSpawn()]);
      expect(runRuntimePostBuild).toHaveBeenCalledTimes(1);
      expect(maxActivePostbuilds).toBe(1);
      expect(fsSync.existsSync(path.join(tmp, ".artifacts", "run-node-build.lock"))).toBe(false);
    });
  });

  it("returns the build exit code when the compiler step fails", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const spawn = (cmd: string, args: string[] = []) => {
        if (cmd === process.execPath && args[0] === "scripts/tsdown-build.mjs") {
          return createExitedProcess(23);
        }
        return createExitedProcess(0);
      };

      const exitCode = await runNodeMain({
        cwd: tmp,
        args: ["status"],
        env: {
          ...process.env,
          OPENCLAW_FORCE_BUILD: "1",
          OPENCLAW_RUNNER_LOG: "0",
        },
        spawn,
        execPath: process.execPath,
        platform: process.platform,
      });

      expect(exitCode).toBe(23);
    });
  });

  it("returns failure and releases the build lock when the compiler spawn errors", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const spawn = (cmd: string, args: string[] = []) => {
        if (cmd === process.execPath && args[0] === "scripts/tsdown-build.mjs") {
          const events = new EventEmitter();
          queueMicrotask(() => events.emit("error", new Error("spawn failed")));
          return {
            on: (event: string, cb: (code: number | null, signal: string | null) => void) => {
              events.on(event, cb);
              return undefined;
            },
          };
        }
        return createExitedProcess(0);
      };

      const exitCode = await runNodeMain({
        cwd: tmp,
        args: ["status"],
        env: {
          ...process.env,
          OPENCLAW_FORCE_BUILD: "1",
          OPENCLAW_RUNNER_LOG: "0",
        },
        spawn,
        execPath: process.execPath,
        platform: process.platform,
      });

      expect(exitCode).toBe(1);
      expect(fsSync.existsSync(path.join(tmp, ".artifacts", "run-node-build.lock"))).toBe(false);
    });
  });

  it("forwards wrapper SIGTERM to the active openclaw child and returns 143", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const fakeProcess = createFakeProcess();
      const child = Object.assign(new EventEmitter(), {
        kill: vi.fn((signal: string) => {
          queueMicrotask(() => child.emit("exit", 0, null));
          return signal;
        }),
      });
      const spawn = vi.fn<
        (
          cmd: string,
          args: string[],
          options: unknown,
        ) => {
          kill: (signal?: string) => boolean;
          on: (event: "exit", cb: (code: number | null, signal: string | null) => void) => void;
        }
      >(() => ({
        kill: (signal) => {
          child.kill(signal ?? "SIGTERM");
          return true;
        },
        on: (event, cb) => {
          child.on(event, cb);
        },
      }));

      const exitCodePromise = runNodeMain({
        cwd: tmp,
        args: ["status"],
        env: {
          ...process.env,
          OPENCLAW_RUNNER_LOG: "0",
        },
        process: fakeProcess,
        spawn,
        execPath: process.execPath,
      });

      while (spawn.mock.calls.length === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      fakeProcess.emit("SIGTERM");
      const exitCode = await exitCodePromise;

      expect(exitCode).toBe(143);
      expect(spawn).toHaveBeenCalledWith(
        process.execPath,
        ["openclaw.mjs", "status"],
        expect.objectContaining({ stdio: "inherit" }),
      );
      expect(child.kill).toHaveBeenCalledWith("SIGTERM");
      expect(fakeProcess.listenerCount("SIGINT")).toBe(0);
      expect(fakeProcess.listenerCount("SIGTERM")).toBe(0);
    });
  });

  it("rebuilds when extension sources are newer than the build stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [EXTENSION_SRC]: "export const extensionValue = 1;\n",
        },
        buildPaths: [ROOT_TSCONFIG, ROOT_PACKAGE, DIST_ENTRY, BUILD_STAMP],
        newPaths: [EXTENSION_SRC],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder();
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([expectedBuildSpawn(), statusCommandSpawn()]);
    });
  });

  it("rebuilds when git HEAD changes even if source mtimes do not exceed the old build stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "def456\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([expectedBuildSpawn(), statusCommandSpawn()]);
    });
  });

  it("skips rebuilding when extension package metadata is newer than the build stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]: '{"name":"demo","openclaw":{"extensions":["./index.ts"]}}\n',
          [ROOT_TSDOWN]: "export default {};\n",
          [DIST_EXTENSION_PACKAGE]: '{"name":"demo","openclaw":{"extensions":["./stale.js"]}}\n',
        },
        oldPaths: [EXTENSION_MANIFEST, ROOT_TSCONFIG, ROOT_PACKAGE, ROOT_TSDOWN],
        buildPaths: [DIST_ENTRY, BUILD_STAMP, DIST_EXTENSION_PACKAGE],
        newPaths: [EXTENSION_PACKAGE],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder();
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      await expect(
        fs.readFile(resolvePath(tmp, DIST_EXTENSION_PACKAGE), "utf-8"),
      ).resolves.toContain('"./index.js"');
    });
  });

  it("skips rebuilding for dirty non-source files under extensions", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_README]: "# demo\n",
          [ROOT_TSDOWN]: "export default {};\n",
        },
        buildPaths: [
          ROOT_SRC,
          EXTENSION_README,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          ROOT_TSDOWN,
          DIST_ENTRY,
          BUILD_STAMP,
        ],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_README}\n`,
      });
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
    });
  });

  it("skips rebuilding for dirty extension manifests that only affect runtime reload", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [ROOT_TSDOWN]: "export default {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"stale","configSchema":{"type":"object"}}\n',
        },
        buildPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          ROOT_TSDOWN,
          DIST_ENTRY,
          BUILD_STAMP,
          DIST_EXTENSION_MANIFEST,
        ],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_MANIFEST}\n`,
      });
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      await expectManifestId(tmp, DIST_EXTENSION_MANIFEST, "demo");
    });
  });

  it("reports dirty watched source trees as an explicit build reason", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
        },
        buildPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE, DIST_ENTRY, BUILD_STAMP],
      });

      const requirement = resolveBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: ` M ${ROOT_SRC}\n`,
        }),
      );

      expect(requirement).toEqual({
        shouldBuild: true,
        reason: "dirty_watched_tree",
      });
    });
  });

  it("does not rebuild for gateway client calls against an existing dirty dist", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [RUNTIME_POSTBUILD_STAMP]: '{"head":"abc123"}\n',
        },
        buildPaths: [
          ROOT_SRC,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
        ],
      });

      const runRuntimePostBuild = vi.fn();
      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: ` M ${ROOT_SRC}\n`,
      });
      const exitCode = await runGatewayCallStatusCommand({
        tmp,
        spawn,
        spawnSync,
        runRuntimePostBuild,
      });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([gatewayCallStatusCommandSpawn()]);
      expect(runRuntimePostBuild).not.toHaveBeenCalled();
    });
  });

  it("treats fallback bundled plugin entry packages as build-relevant when their built output is missing", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [bundledPluginFile("demo", "index.ts")]: "export default 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]: '{"name":"@openclaw/demo"}\n',
        },
        oldPaths: [
          ROOT_SRC,
          bundledPluginFile("demo", "index.ts"),
          EXTENSION_MANIFEST,
          EXTENSION_PACKAGE,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const requirement = resolveBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: ` M ${EXTENSION_PACKAGE}\n`,
        }),
      );

      expect(requirement).toEqual({
        shouldBuild: true,
        reason: "dirty_watched_tree",
      });
    });
  });

  it("reports a clean tree explicitly when dist is current", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const requirement = resolveBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldBuild: false,
        reason: "clean",
      });
    });
  });

  it("reports clean runtime postbuild artifacts when the runtime stamp matches HEAD", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: false,
        reason: "clean",
      });
    });
  });

  it("derives the runtime dist root from cwd for direct freshness checks", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const { distRoot: _distRoot, ...runtimeDeps } = createBuildRequirementDeps(tmp, {
        gitHead: "abc123\n",
        gitStatus: "",
      });

      expect(resolveRuntimePostBuildRequirement(runtimeDeps)).toEqual({
        shouldSync: false,
        reason: "clean",
      });
    });
  });

  it("reports missing staged runtime outputs before trusting the runtime postbuild stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFilesWithout(DIST_EXTENSION_OPENCLAW_ALIAS_JSON_STORE),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_EXTENSION_OPENCLAW_ALIAS_PACKAGE,
          DIST_EXTENSION_OPENCLAW_ALIAS_INDEX,
          DIST_EXTENSION_OPENCLAW_ALIAS_STATE_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("reports missing dist-runtime overlay outputs before trusting the runtime postbuild stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFilesWithout(DIST_RUNTIME_EXTENSION_SRC_INDEX),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("reports missing staged runtime dependency outputs before trusting the runtime postbuild stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const runtimeDepsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/demo",
            dependencies: {
              direct: "1.0.0",
            },
            openclaw: {
              bundle: {
                stageRuntimeDependencies: true,
              },
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                dependencies: {
                  direct: "1.0.0",
                },
                openclaw: {
                  bundle: {
                    stageRuntimeDependencies: true,
                  },
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]: runtimeDepsPackageJson,
          [DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP]: '{"fingerprint":"demo"}\n',
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("detects corrupted staged runtime dependency trees before trusting the runtime postbuild stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const runtimeDepsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/demo",
            dependencies: {
              direct: "1.0.0",
            },
            openclaw: {
              bundle: {
                stageRuntimeDependencies: true,
              },
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                dependencies: {
                  direct: "1.0.0",
                },
                openclaw: {
                  bundle: {
                    stageRuntimeDependencies: true,
                  },
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]: runtimeDepsPackageJson,
          [DIST_EXTENSION_RUNTIME_DEP_FILE]: "module.exports = 1;\n",
          [DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP]:
            '{"fingerprint":"demo","stagedNodeModules":true,"nodeModulesTreeFingerprint":"expected-tree"}\n',
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_EXTENSION_RUNTIME_DEP_FILE,
          DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("restages when staged runtime dependency tree state drifts from its stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const runtimeDepsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/demo",
            dependencies: {
              direct: "1.0.0",
            },
            openclaw: {
              bundle: {
                stageRuntimeDependencies: true,
              },
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                dependencies: {
                  direct: "1.0.0",
                },
                openclaw: {
                  bundle: {
                    stageRuntimeDependencies: true,
                  },
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]: runtimeDepsPackageJson,
          [DIST_EXTENSION_RUNTIME_DEP_FILE]: "module.exports = 1;\n",
          [DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP]:
            '{"fingerprint":"demo","stagedNodeModules":true,"nodeModulesTreeFingerprint":"expected-tree","nodeModulesTreeEntryCount":0,"nodeModulesTreeLatestMtimeMs":0}\n',
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_EXTENSION_RUNTIME_DEP_FILE,
          DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("restages legacy runtime-deps stamps before trusting staged dependency trees", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const runtimeDepsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/demo",
            dependencies: {
              direct: "1.0.0",
            },
            openclaw: {
              bundle: {
                stageRuntimeDependencies: true,
              },
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                dependencies: {
                  direct: "1.0.0",
                },
                openclaw: {
                  bundle: {
                    stageRuntimeDependencies: true,
                  },
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]: runtimeDepsPackageJson,
          [DIST_EXTENSION_RUNTIME_DEP_FILE]: "module.exports = 1;\n",
          [DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP]: '{"fingerprint":"demo"}\n',
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_EXTENSION_RUNTIME_DEP_FILE,
          DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("accepts empty optional-only runtime-deps stages when the stamp records no node_modules tree", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const runtimeDepsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/demo",
            optionalDependencies: {
              optional: "1.0.0",
            },
            openclaw: {
              bundle: {
                stageRuntimeDependencies: true,
              },
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                optionalDependencies: {
                  optional: "1.0.0",
                },
                openclaw: {
                  bundle: {
                    stageRuntimeDependencies: true,
                  },
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]: runtimeDepsPackageJson,
          [DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP]:
            '{"fingerprint":"demo","stagedNodeModules":false}\n',
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: false,
        reason: "clean",
      });
    });
  });

  it("treats unexpected staged runtime dependency trees as stale when the stamp records none", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const runtimeDepsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/demo",
            optionalDependencies: {
              optional: "1.0.0",
            },
            openclaw: {
              bundle: {
                stageRuntimeDependencies: true,
              },
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                optionalDependencies: {
                  optional: "1.0.0",
                },
                openclaw: {
                  bundle: {
                    stageRuntimeDependencies: true,
                  },
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]: runtimeDepsPackageJson,
          [DIST_EXTENSION_RUNTIME_DEP_FILE]: "module.exports = 1;\n",
          [DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP]:
            '{"fingerprint":"demo","stagedNodeModules":false}\n',
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          DIST_EXTENSION_RUNTIME_DEP_FILE,
          DIST_RUNTIME_DEMO_RUNTIME_DEPS_STAMP,
          DIST_RUNTIME_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_EXTENSION_MANIFEST,
          DIST_RUNTIME_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("reports missing bundled plugin metadata when built plugin js exists before metadata copy", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("reports missing copied static assets before trusting the runtime postbuild stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const diffsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/diffs",
            openclaw: {
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [DIFFS_EXTENSION_SRC]: "export const diffs = true;\n",
          [DIFFS_EXTENSION_MANIFEST]: '{"id":"diffs","configSchema":{"type":"object"}}\n',
          [DIFFS_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/diffs",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIFFS_EXTENSION_ASSET_SOURCE]: "export const viewer = true;\n",
          [DIST_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_DIFFS_EXTENSION_MANIFEST]: '{"id":"diffs","configSchema":{"type":"object"}}\n',
          [DIST_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST]:
            '{"id":"diffs","configSchema":{"type":"object"}}\n',
          [DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_RUNTIME_DIFFS_EXTENSION_ASSET]: "export const viewer = true;\n",
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [
          ROOT_SRC,
          DIFFS_EXTENSION_SRC,
          DIFFS_EXTENSION_MANIFEST,
          DIFFS_EXTENSION_PACKAGE,
          DIFFS_EXTENSION_ASSET_SOURCE,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_DIFFS_EXTENSION_SRC_INDEX,
          DIST_DIFFS_EXTENSION_MANIFEST,
          DIST_DIFFS_EXTENSION_PACKAGE,
          DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST,
          DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE,
          DIST_RUNTIME_DIFFS_EXTENSION_ASSET,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("treats static extension assets as dist-only outputs during clean runtime postbuild checks", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const diffsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/diffs",
            openclaw: {
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [DIFFS_EXTENSION_SRC]: "export const diffs = true;\n",
          [DIFFS_EXTENSION_MANIFEST]: '{"id":"diffs","configSchema":{"type":"object"}}\n',
          [DIFFS_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/diffs",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIFFS_EXTENSION_ASSET_SOURCE]: "export const viewer = true;\n",
          [DIST_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_DIFFS_EXTENSION_MANIFEST]: '{"id":"diffs","configSchema":{"type":"object"}}\n',
          [DIST_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_DIFFS_EXTENSION_ASSET]: "export const viewer = true;\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST]:
            '{"id":"diffs","configSchema":{"type":"object"}}\n',
          [DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [
          ROOT_SRC,
          DIFFS_EXTENSION_SRC,
          DIFFS_EXTENSION_MANIFEST,
          DIFFS_EXTENSION_PACKAGE,
          DIFFS_EXTENSION_ASSET_SOURCE,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_DIFFS_EXTENSION_SRC_INDEX,
          DIST_DIFFS_EXTENSION_MANIFEST,
          DIST_DIFFS_EXTENSION_PACKAGE,
          DIST_DIFFS_EXTENSION_ASSET,
          DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST,
          DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: false,
        reason: "clean",
      });
    });
  });

  it("reports missing bundled plugin skill outputs before trusting the runtime postbuild stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      const diffsPackageJson =
        JSON.stringify(
          {
            name: "@openclaw/diffs",
            openclaw: {
              extensions: ["./src/index.js"],
            },
          },
          null,
          2,
        ) + "\n";
      const diffsManifest =
        '{"id":"diffs","configSchema":{"type":"object"},"skills":["./skills"]}\n';

      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [DIFFS_EXTENSION_SRC]: "export const diffs = true;\n",
          [DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIFFS_EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/diffs",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          [DIST_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIST_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          [DIST_DIFFS_EXTENSION_SKILL]: "# Diffs\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX]: "export {};\n",
          [DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST]: diffsManifest,
          [DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE]: diffsPackageJson,
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [
          ROOT_SRC,
          DIFFS_EXTENSION_SRC,
          DIFFS_EXTENSION_MANIFEST,
          DIFFS_EXTENSION_PACKAGE,
          DIFFS_EXTENSION_SKILL,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
        ],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_CHANNEL_CATALOG,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_DIFFS_EXTENSION_SRC_INDEX,
          DIST_DIFFS_EXTENSION_MANIFEST,
          DIST_DIFFS_EXTENSION_PACKAGE,
          DIST_DIFFS_EXTENSION_SKILL,
          DIST_RUNTIME_DIFFS_EXTENSION_SRC_INDEX,
          DIST_RUNTIME_DIFFS_EXTENSION_MANIFEST,
          DIST_RUNTIME_DIFFS_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("ignores stray bundled plugin assets when deciding whether metadata must be restaged", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_STRAY_RUNTIME_ASSET]: "export {};\n",
          ...createCurrentRuntimePostBuildFiles(),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_STRAY_RUNTIME_ASSET,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: false,
        reason: "clean",
      });
    });
  });

  it("reports missing staged alias wrappers when built plugin js exists before metadata copy", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [EXTENSION_PACKAGE]:
            JSON.stringify(
              {
                name: "@openclaw/demo",
                openclaw: {
                  extensions: ["./src/index.ts"],
                },
              },
              null,
              2,
            ) + "\n",
          [DIST_EXTENSION_SRC_INDEX]: "export {};\n",
          ...createCurrentRuntimePostBuildFilesWithout(DIST_EXTENSION_OPENCLAW_ALIAS_JSON_STORE),
        },
        oldPaths: [ROOT_SRC, EXTENSION_MANIFEST, EXTENSION_PACKAGE, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_SRC_INDEX,
          DIST_EXTENSION_OPENCLAW_ALIAS_PACKAGE,
          DIST_EXTENSION_OPENCLAW_ALIAS_INDEX,
          DIST_EXTENSION_OPENCLAW_ALIAS_STATE_PATHS,
        ],
      });

      const requirement = resolveRuntimePostBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: "",
        }),
      );

      expect(requirement).toEqual({
        shouldSync: true,
        reason: "missing_runtime_postbuild_output",
      });
    });
  });

  it("reports dirty runtime postbuild inputs separately from rebuild inputs", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          ...createBundledDistMetadataFiles(),
          ...createCurrentRuntimePostBuildFiles(),
        },
        buildPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          DIST_ENTRY,
          BUILD_STAMP,
          RUNTIME_POSTBUILD_STAMP,
          DIST_PLUGIN_SDK_ROOT_ALIAS,
          ...CURRENT_DIST_PLUGIN_SDK_RUNTIME_ENTRY_PATHS,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
          ...CURRENT_STAGED_ALIAS_OUTPUT_PATHS,
        ],
      });

      const deps = createBuildRequirementDeps(tmp, {
        gitHead: "abc123\n",
        gitStatus: ` M ${EXTENSION_MANIFEST}\n`,
      });

      expect(resolveBuildRequirement(deps)).toEqual({
        shouldBuild: false,
        reason: "clean",
      });
      expect(resolveRuntimePostBuildRequirement(deps)).toEqual({
        shouldSync: true,
        reason: "dirty_runtime_postbuild_inputs",
      });
    });
  });

  it("ignores dirty generated A2UI bundle artifacts when dist is current", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
      });

      const requirement = resolveBuildRequirement(
        createBuildRequirementDeps(tmp, {
          gitHead: "abc123\n",
          gitStatus: ` M ${GENERATED_A2UI_BUNDLE_HASH}\n M ${GENERATED_A2UI_BUNDLE}\n`,
        }),
      );

      expect(requirement).toEqual({
        shouldBuild: false,
        reason: "clean",
      });
    });
  });

  it("repairs missing bundled plugin metadata without rerunning tsdown", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_MANIFEST]: '{"id":"demo","configSchema":{"type":"object"}}\n',
          [ROOT_TSDOWN]: "export default {};\n",
        },
        buildPaths: [
          ROOT_SRC,
          EXTENSION_MANIFEST,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          ROOT_TSDOWN,
          DIST_ENTRY,
          BUILD_STAMP,
        ],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      await expectManifestId(tmp, DIST_EXTENSION_MANIFEST, "demo");
    });
  });

  it("removes stale bundled plugin metadata when the source manifest is gone", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [ROOT_TSDOWN]: "export default {};\n",
          [DIST_EXTENSION_MANIFEST]: '{"id":"stale","configSchema":{"type":"object"}}\n',
          [DIST_EXTENSION_PACKAGE]: '{"name":"stale"}\n',
        },
        buildPaths: [
          ROOT_SRC,
          ROOT_TSCONFIG,
          ROOT_PACKAGE,
          ROOT_TSDOWN,
          DIST_ENTRY,
          BUILD_STAMP,
          DIST_EXTENSION_MANIFEST,
          DIST_EXTENSION_PACKAGE,
        ],
      });

      await fs.mkdir(resolvePath(tmp, bundledPluginRoot("demo")), { recursive: true });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
      await expect(fs.access(resolvePath(tmp, DIST_EXTENSION_MANIFEST))).rejects.toThrow();
      await expect(fs.access(resolvePath(tmp, DIST_EXTENSION_PACKAGE))).rejects.toThrow();
    });
  });

  it("skips rebuilding when only non-source extension files are newer than the build stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [EXTENSION_README]: "# demo\n",
          [ROOT_TSDOWN]: "export default {};\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE, ROOT_TSDOWN],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
        newPaths: [EXTENSION_README],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder();
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([statusCommandSpawn()]);
    });
  });

  it("rebuilds when tsdown config is newer than the build stamp", async () => {
    await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
      await setupTrackedProject(tmp, {
        files: {
          [ROOT_SRC]: "export const value = 1;\n",
          [ROOT_TSDOWN]: "export default {};\n",
        },
        oldPaths: [ROOT_SRC, ROOT_TSCONFIG, ROOT_PACKAGE],
        buildPaths: [DIST_ENTRY, BUILD_STAMP],
        newPaths: [ROOT_TSDOWN],
      });

      const { spawnCalls, spawn, spawnSync } = createSpawnRecorder({
        gitHead: "abc123\n",
        gitStatus: "",
      });
      const exitCode = await runStatusCommand({ tmp, spawn, spawnSync });

      expect(exitCode).toBe(0);
      expect(spawnCalls).toEqual([expectedBuildSpawn(), statusCommandSpawn()]);
    });
  });

  describe("acquireRunNodeBuildLock", () => {
    const lockDeps = (tmp: string, fakeProcess: NodeJS.Process) => ({
      cwd: tmp,
      args: ["status"],
      env: { OPENCLAW_RUNNER_LOG: "0" },
      fs: fsSync,
      process: fakeProcess,
      stderr: { write: () => true } as unknown as NodeJS.WriteStream,
    });

    it("releases the lock directory when the wrapper receives SIGINT", async () => {
      await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
        const fakeProcess = createFakeProcess();
        const lockDir = path.join(tmp, ".artifacts", "run-node-build.lock");

        const release = await acquireRunNodeBuildLock(lockDeps(tmp, fakeProcess));
        expect(fsSync.existsSync(lockDir)).toBe(true);

        fakeProcess.emit("SIGINT");
        expect(fsSync.existsSync(lockDir)).toBe(false);

        // Normal release after signal must be a no-op, not throw.
        expect(() => release()).not.toThrow();
        expect(fakeProcess.listenerCount("SIGINT")).toBe(0);
        expect(fakeProcess.listenerCount("SIGTERM")).toBe(0);
        expect(fakeProcess.listenerCount("exit")).toBe(0);
      });
    });

    it("releases the lock directory when the wrapper receives SIGTERM", async () => {
      await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
        const fakeProcess = createFakeProcess();
        const lockDir = path.join(tmp, ".artifacts", "run-node-build.lock");

        const release = await acquireRunNodeBuildLock(lockDeps(tmp, fakeProcess));
        expect(fsSync.existsSync(lockDir)).toBe(true);

        fakeProcess.emit("SIGTERM");
        expect(fsSync.existsSync(lockDir)).toBe(false);
        expect(() => release()).not.toThrow();
      });
    });

    it("releases the lock directory on process exit", async () => {
      await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
        const fakeProcess = createFakeProcess();
        const lockDir = path.join(tmp, ".artifacts", "run-node-build.lock");

        const release = await acquireRunNodeBuildLock(lockDeps(tmp, fakeProcess));
        expect(fsSync.existsSync(lockDir)).toBe(true);

        fakeProcess.emit("exit");
        expect(fsSync.existsSync(lockDir)).toBe(false);
        expect(() => release()).not.toThrow();
      });
    });

    it("detaches signal listeners after a normal release", async () => {
      await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
        const fakeProcess = createFakeProcess();
        const lockDir = path.join(tmp, ".artifacts", "run-node-build.lock");

        const release = await acquireRunNodeBuildLock(lockDeps(tmp, fakeProcess));
        expect(fakeProcess.listenerCount("SIGINT")).toBe(1);
        expect(fakeProcess.listenerCount("SIGTERM")).toBe(1);
        expect(fakeProcess.listenerCount("exit")).toBe(1);

        release();
        expect(fsSync.existsSync(lockDir)).toBe(false);
        expect(fakeProcess.listenerCount("SIGINT")).toBe(0);
        expect(fakeProcess.listenerCount("SIGTERM")).toBe(0);
        expect(fakeProcess.listenerCount("exit")).toBe(0);
      });
    });

    it("removes a lock left by a dead wrapper process without waiting for age-out", async () => {
      await withTempDir({ prefix: "openclaw-run-node-" }, async (tmp) => {
        const lockDir = path.join(tmp, ".artifacts", "run-node-build.lock");
        await fs.mkdir(lockDir, { recursive: true });
        await fs.writeFile(
          path.join(lockDir, "owner.json"),
          JSON.stringify({ pid: 987654, args: ["gateway"] }),
          "utf-8",
        );

        const fakeProcess = Object.assign(createFakeProcess(), {
          kill: vi.fn((pid: number, signal?: NodeJS.Signals | number) => {
            if (pid === 987654 && signal === 0) {
              const err = new Error("missing process") as Error & { code: string };
              err.code = "ESRCH";
              throw err;
            }
            return true;
          }),
        }) as unknown as NodeJS.Process;

        const release = await acquireRunNodeBuildLock(lockDeps(tmp, fakeProcess));
        expect(fakeProcess.kill).toHaveBeenCalledWith(987654, 0);
        expect(JSON.parse(await fs.readFile(path.join(lockDir, "owner.json"), "utf-8")).pid).toBe(
          4242,
        );

        release();
        expect(fsSync.existsSync(lockDir)).toBe(false);
      });
    });
  });
});
