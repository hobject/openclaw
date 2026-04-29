import type { OpenClawConfig } from "openclaw/plugin-sdk/config-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResolvedSlackAccount } from "../../accounts.js";
import type { SlackMessageEvent } from "../../types.js";
import { prepareSlackMessage } from "./prepare.js";
import { createInboundSlackTestContext, createSlackTestAccount } from "./prepare.test-helpers.js";

// Capture calls to recordInboundSession so we can assert on the updateLastRoute argument.
const recordInboundSessionSpy = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("../conversation.runtime.js", () => ({
  recordInboundSession: recordInboundSessionSpy,
  resolveConversationLabel: () => undefined,
}));

const defaultAccount: ResolvedSlackAccount = createSlackTestAccount();

function createDmMessage(overrides?: Partial<SlackMessageEvent>): SlackMessageEvent {
  return {
    channel: "D123",
    channel_type: "im",
    user: "UA1",
    text: "hello",
    ts: "1.000",
    ...overrides,
  } as SlackMessageEvent;
}

function createDmCtx(dmScope?: string) {
  const ctx = createInboundSlackTestContext({
    cfg: {
      channels: { slack: { enabled: true } },
      ...(dmScope !== undefined ? { session: { dmScope } } : {}),
    } as OpenClawConfig,
  });
  ctx.resolveUserName = async () => ({ name: "Alice" }) as never;
  return ctx;
}

type RecordInboundSessionArgs = {
  sessionKey?: string;
  updateLastRoute?: {
    sessionKey?: string;
  };
};

function getRecordedSessionArgs(): RecordInboundSessionArgs {
  expect(recordInboundSessionSpy).toHaveBeenCalledOnce();
  const firstCall = recordInboundSessionSpy.mock.calls[0] as unknown as
    | [RecordInboundSessionArgs]
    | undefined;
  expect(firstCall).toBeDefined();
  return firstCall![0];
}

describe("slack prepareSlackMessage: dmScope gate for main-session route", () => {
  afterEach(() => {
    recordInboundSessionSpy.mockClear();
  });

  it("omits updateLastRoute for main session when dmScope is per-channel-peer", async () => {
    const ctx = createDmCtx("per-channel-peer");
    await prepareSlackMessage({
      ctx,
      account: defaultAccount,
      message: createDmMessage(),
      opts: { source: "message" },
    });

    const args = getRecordedSessionArgs();
    expect(args.updateLastRoute).toBeUndefined();
  });

  it("omits updateLastRoute for main session when dmScope is per-peer", async () => {
    const ctx = createDmCtx("per-peer");
    await prepareSlackMessage({
      ctx,
      account: defaultAccount,
      message: createDmMessage(),
      opts: { source: "message" },
    });

    const args = getRecordedSessionArgs();
    expect(args.updateLastRoute).toBeUndefined();
  });

  it("omits updateLastRoute for main session when dmScope is per-account-channel-peer", async () => {
    const ctx = createDmCtx("per-account-channel-peer");
    await prepareSlackMessage({
      ctx,
      account: defaultAccount,
      message: createDmMessage(),
      opts: { source: "message" },
    });

    const args = getRecordedSessionArgs();
    expect(args.updateLastRoute).toBeUndefined();
  });

  it("passes updateLastRoute targeting main session key when dmScope is main", async () => {
    const ctx = createDmCtx("main");
    await prepareSlackMessage({
      ctx,
      account: defaultAccount,
      message: createDmMessage(),
      opts: { source: "message" },
    });

    const args = getRecordedSessionArgs();
    expect(args.updateLastRoute).toBeDefined();
    expect(args.updateLastRoute?.sessionKey).toBe("agent:main:main");
  });

  it("passes updateLastRoute targeting main session key when dmScope is unset (default behavior)", async () => {
    const ctx = createDmCtx(undefined);
    await prepareSlackMessage({
      ctx,
      account: defaultAccount,
      message: createDmMessage(),
      opts: { source: "message" },
    });

    const args = getRecordedSessionArgs();
    expect(args.updateLastRoute).toBeDefined();
    expect(args.updateLastRoute?.sessionKey).toBe("agent:main:main");
  });

  it("does not contaminate main session key with sender info when dmScope is per-channel-peer", async () => {
    const ctx = createDmCtx("per-channel-peer");
    await prepareSlackMessage({
      ctx,
      account: defaultAccount,
      message: createDmMessage({ user: "U_SENDER" }),
      opts: { source: "message" },
    });

    const args = getRecordedSessionArgs();
    // Peer session key should still be set (DM is processed normally)
    expect(args.sessionKey).toBeDefined();
    expect(args.sessionKey).not.toBe("agent:main:main");
    // No main-session route update
    expect(args.updateLastRoute).toBeUndefined();
  });
});
