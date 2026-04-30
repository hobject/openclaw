import { describe, expect, it } from "vitest";
import type { OpenClawConfig } from "../../../config/types.openclaw.js";
import {
  collectTelegramReplyToStreamingConflictWarnings,
  scanTelegramReplyToStreamingConflict,
} from "./telegram-replyto-streaming.js";

function telegramCfg(telegram: Record<string, unknown>): Pick<OpenClawConfig, "channels"> {
  return {
    channels: {
      telegram,
    },
  } as Pick<OpenClawConfig, "channels">;
}

describe("scanTelegramReplyToStreamingConflict", () => {
  it("returns no hits when telegram is not configured", () => {
    const hits = scanTelegramReplyToStreamingConflict({} as OpenClawConfig);
    expect(hits).toEqual([]);
  });

  it("returns no hits when replyToMode is 'off' (the documented compatible setting)", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({ replyToMode: "off" }) as OpenClawConfig,
    );
    expect(hits).toEqual([]);
  });

  it("returns no hits when replyToMode is unset (defaults to 'off')", () => {
    const hits = scanTelegramReplyToStreamingConflict(telegramCfg({}) as OpenClawConfig);
    expect(hits).toEqual([]);
  });

  it("returns one hit when replyToMode is 'first' with default toolProgress (true)", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({ replyToMode: "first" }) as OpenClawConfig,
    );
    expect(hits).toEqual([{ path: "channels.telegram", replyToMode: "first" }]);
  });

  it("returns one hit when replyToMode is 'all'", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({ replyToMode: "all" }) as OpenClawConfig,
    );
    expect(hits).toEqual([{ path: "channels.telegram", replyToMode: "all" }]);
  });

  it("returns one hit when replyToMode is 'batched'", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({ replyToMode: "batched" }) as OpenClawConfig,
    );
    expect(hits).toEqual([{ path: "channels.telegram", replyToMode: "batched" }]);
  });

  it("returns no hits when toolProgress is explicitly disabled (user opted out)", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({
        replyToMode: "first",
        streaming: { mode: "partial", preview: { toolProgress: false } },
      }) as OpenClawConfig,
    );
    expect(hits).toEqual([]);
  });

  it("returns no hits when streaming.mode is 'off' (preview path inactive anyway)", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({ replyToMode: "first", streaming: { mode: "off" } }) as OpenClawConfig,
    );
    expect(hits).toEqual([]);
  });

  it("flags per-account replyToMode overrides", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({
        replyToMode: "off",
        accounts: {
          primary: { replyToMode: "first" },
          quiet: { replyToMode: "off" },
        },
      }) as OpenClawConfig,
    );
    expect(hits).toEqual([{ path: "channels.telegram.accounts.primary", replyToMode: "first" }]);
  });

  it("evaluates merged per-account configs when accounts are configured", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({
        replyToMode: "first",
        accounts: {
          primary: {},
          opted_out: {
            streaming: { mode: "partial", preview: { toolProgress: false } },
          },
        },
      }) as OpenClawConfig,
    );

    expect(hits).toEqual([{ path: "channels.telegram.accounts.primary", replyToMode: "first" }]);
  });

  it("inherits top-level streaming.mode 'off' for per-account configs that omit it", () => {
    // Regression: top-level streaming.mode='off' suppresses preview path for the whole
    // channel. Per-account entries that don't re-enable streaming inherit that off state
    // and must not produce false-positive warnings even with their own replyToMode.
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({
        replyToMode: "off",
        streaming: { mode: "off" },
        accounts: {
          bot: { replyToMode: "first" },
        },
      }) as OpenClawConfig,
    );
    expect(hits).toEqual([]);
  });

  it("flags per-account replyToMode when the account explicitly re-enables streaming over an off top-level", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({
        replyToMode: "off",
        streaming: { mode: "off" },
        accounts: {
          bot: { replyToMode: "first", streaming: { mode: "partial" } },
        },
      }) as OpenClawConfig,
    );
    expect(hits).toEqual([{ path: "channels.telegram.accounts.bot", replyToMode: "first" }]);
  });

  it("uses Telegram's shallow account merge for streaming preview config", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({
        replyToMode: "first",
        streaming: { mode: "partial", preview: { toolProgress: false } },
        accounts: {
          bot: { streaming: { mode: "partial" } },
        },
      }) as OpenClawConfig,
    );

    expect(hits).toEqual([{ path: "channels.telegram.accounts.bot", replyToMode: "first" }]);
  });

  it("does not warn for top-level settings that all configured accounts override", () => {
    const hits = scanTelegramReplyToStreamingConflict(
      telegramCfg({
        replyToMode: "first",
        accounts: {
          bot: { replyToMode: "off" },
        },
      }) as OpenClawConfig,
    );

    expect(hits).toEqual([]);
  });
});

describe("collectTelegramReplyToStreamingConflictWarnings", () => {
  it("returns an empty array when there are no hits", () => {
    expect(
      collectTelegramReplyToStreamingConflictWarnings({
        hits: [],
      }),
    ).toEqual([]);
  });

  it("renders a single bundled warning naming both keys, the trade-off, and remediations", () => {
    const warnings = collectTelegramReplyToStreamingConflictWarnings({
      hits: [{ path: "channels.telegram", replyToMode: "first" }],
    });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("channels.telegram");
    expect(warnings[0]).toContain('replyToMode: "first"');
    expect(warnings[0]).toContain("streaming.preview.toolProgress");
    expect(warnings[0]).toContain('replyToMode: "off"');
    expect(warnings[0]).toContain("streaming.preview.toolProgress: false");
  });

  it("lists every affected path on multi-account hits", () => {
    const warnings = collectTelegramReplyToStreamingConflictWarnings({
      hits: [
        { path: "channels.telegram", replyToMode: "first" },
        { path: "channels.telegram.accounts.primary", replyToMode: "all" },
      ],
    });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("channels.telegram");
    expect(warnings[0]).toContain("channels.telegram.accounts.primary");
    expect(warnings[0]).toContain('replyToMode: "all"');
  });

  it("strips ANSI escape and control characters from interpolated paths and modes (CWE-117)", () => {
    // Account record keys are user-controlled config; sanitizeForLog must keep escape
    // sequences and bare newlines out of terminal output to prevent log injection.
    const ESC = String.fromCharCode(0x1b);
    const warnings = collectTelegramReplyToStreamingConflictWarnings({
      hits: [
        {
          path: `channels.telegram.accounts.${ESC}[31mhostile${ESC}[0m\nspoof`,
          replyToMode: "first" as const,
        },
      ],
    });

    expect(warnings).toHaveLength(1);
    const rendered = warnings[0];
    expect(rendered).not.toContain(ESC);
    expect(rendered).not.toContain("\nspoof");
    expect(rendered).toContain("channels.telegram.accounts.");
    expect(rendered).toContain("hostile");
  });
});
