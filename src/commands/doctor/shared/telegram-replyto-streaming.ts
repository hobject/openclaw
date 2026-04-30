import type { OpenClawConfig } from "../../../config/types.openclaw.js";
import { resolveChannelStreamingPreviewToolProgress } from "../../../plugin-sdk/channel-streaming.js";
import { sanitizeForLog } from "../../../terminal/ansi.js";

type ReplyToMode = "off" | "first" | "all" | "batched";

export type TelegramReplyToStreamingHit = {
  path: string;
  replyToMode: Exclude<ReplyToMode, "off">;
};

function hasRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function readReplyToMode(entry: Record<string, unknown> | undefined): ReplyToMode | undefined {
  const raw = entry?.replyToMode;
  if (raw === "off" || raw === "first" || raw === "all" || raw === "batched") {
    return raw;
  }
  return undefined;
}

function readStreamingMode(entry: Record<string, unknown> | undefined): string | undefined {
  const streaming = entry?.streaming;
  if (!hasRecord(streaming)) {
    return undefined;
  }
  return typeof streaming.mode === "string" ? streaming.mode : undefined;
}

function mergeTelegramAccountEntry(params: {
  telegram: Record<string, unknown>;
  account: Record<string, unknown>;
}): Record<string, unknown> {
  const { accounts: _accounts, defaultAccount: _defaultAccount, ...base } = params.telegram;
  return { ...base, ...params.account };
}

function evaluateEntry(params: {
  entry: Record<string, unknown>;
  path: string;
}): TelegramReplyToStreamingHit | undefined {
  const replyToMode = readReplyToMode(params.entry) ?? "off";
  if (replyToMode === "off") {
    return undefined;
  }
  // Effective streaming.mode === "off" disables the preview path entirely; no conflict to surface.
  if (readStreamingMode(params.entry) === "off") {
    return undefined;
  }
  const toolProgress = resolveChannelStreamingPreviewToolProgress(params.entry as never);
  if (!toolProgress) {
    return undefined;
  }
  return { path: params.path, replyToMode };
}

export function scanTelegramReplyToStreamingConflict(
  cfg: OpenClawConfig,
): TelegramReplyToStreamingHit[] {
  const channels = cfg.channels;
  if (!hasRecord(channels)) {
    return [];
  }
  const telegram = channels.telegram;
  if (!hasRecord(telegram)) {
    return [];
  }

  const hits: TelegramReplyToStreamingHit[] = [];

  const accounts = telegram.accounts;
  if (hasRecord(accounts)) {
    for (const [accountId, account] of Object.entries(accounts)) {
      if (!hasRecord(account)) {
        continue;
      }
      const accountHit = evaluateEntry({
        entry: mergeTelegramAccountEntry({ telegram, account }),
        path: `channels.telegram.accounts.${accountId}`,
      });
      if (accountHit) {
        hits.push(accountHit);
      }
    }
    return hits;
  }

  const topLevelHit = evaluateEntry({
    entry: telegram,
    path: "channels.telegram",
  });
  if (topLevelHit) {
    hits.push(topLevelHit);
  }

  return hits;
}

export function collectTelegramReplyToStreamingConflictWarnings(params: {
  hits: TelegramReplyToStreamingHit[];
}): string[] {
  if (params.hits.length === 0) {
    return [];
  }
  const lines: string[] = [
    '- Telegram `streaming.preview.toolProgress` is enabled by default, but this config also sets `replyToMode != "off"`. Quote-reply requires the final message reference at send time, which is incompatible with preview-edit streaming, so tool-progress lines are silently dropped on every reply that quotes an inbound.',
    ...params.hits.map(
      (hit) =>
        `- ${sanitizeForLog(hit.path)}: replyToMode: "${sanitizeForLog(hit.replyToMode)}" (tool-progress preview will not render).`,
    ),
    '- To restore tool-progress visibility, set `replyToMode: "off"`.',
    "- To keep quote-reply and acknowledge the trade-off, set `streaming.preview.toolProgress: false` to silence this warning.",
  ];
  return [lines.join("\n")];
}
