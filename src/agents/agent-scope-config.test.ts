import { describe, expect, it } from "vitest";
import { listAgentIds, resolveDefaultAgentId } from "./agent-scope-config.js";

describe("resolveDefaultAgentId", () => {
  it("returns config defaultAgentId when agents.list is absent", () => {
    const result = resolveDefaultAgentId({ agents: { defaultAgentId: "ops" } }, {});
    expect(result).toBe("ops");
  });

  it("returns config defaultAgentId when agents.list is empty", () => {
    const result = resolveDefaultAgentId({ agents: { list: [], defaultAgentId: "ops" } }, {});
    expect(result).toBe("ops");
  });

  it("returns first agents.list entry when list is populated, ignoring defaultAgentId", () => {
    const result = resolveDefaultAgentId(
      {
        agents: {
          list: [{ id: "alpha" }, { id: "beta" }],
          defaultAgentId: "ops",
        },
      },
      {},
    );
    expect(result).toBe("alpha");
  });

  it("returns agents.list default:true entry over first when present", () => {
    const result = resolveDefaultAgentId(
      {
        agents: {
          list: [{ id: "alpha" }, { id: "beta", default: true }],
          defaultAgentId: "ops",
        },
      },
      {},
    );
    expect(result).toBe("beta");
  });

  it("falls back to OPENCLAW_DEFAULT_AGENT_ID env when no agents and no config defaultAgentId", () => {
    const result = resolveDefaultAgentId({}, { OPENCLAW_DEFAULT_AGENT_ID: "envagent" });
    expect(result).toBe("envagent");
  });

  it("config defaultAgentId takes precedence over OPENCLAW_DEFAULT_AGENT_ID env", () => {
    const result = resolveDefaultAgentId(
      { agents: { defaultAgentId: "cfgagent" } },
      { OPENCLAW_DEFAULT_AGENT_ID: "envagent" },
    );
    expect(result).toBe("cfgagent");
  });

  it("returns DEFAULT_AGENT_ID when nothing is configured", () => {
    const result = resolveDefaultAgentId({}, {});
    expect(result).toBe("main");
  });
});

describe("listAgentIds", () => {
  it("returns config defaultAgentId when agents.list is absent", () => {
    expect(listAgentIds({ agents: { defaultAgentId: "ops" } })).toEqual(["ops"]);
  });

  it("returns env default agent id when no agents are configured", () => {
    const previous = process.env.OPENCLAW_DEFAULT_AGENT_ID;
    process.env.OPENCLAW_DEFAULT_AGENT_ID = "envagent";
    try {
      expect(listAgentIds({})).toEqual(["envagent"]);
    } finally {
      if (previous === undefined) {
        delete process.env.OPENCLAW_DEFAULT_AGENT_ID;
      } else {
        process.env.OPENCLAW_DEFAULT_AGENT_ID = previous;
      }
    }
  });
});
