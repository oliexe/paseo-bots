import { describe, expect, it, vi } from "vitest";
import { BotsHost } from "../server/host";
import type { PaseoApi } from "../server/paseo";

const host = () => new BotsHost({ read: async () => ({ status: "ready", values: { bots: [] }, revision: "1" }) } as never);
const api = (name: string) => ({ name }) as unknown as PaseoApi;

describe("BotsHost", () => {
  it("switches to the latest handler API on daemons without a durable one", () => {
    const h = host();
    h.attach(api("fallback"), true);
    h.attach(api("rpc"));
    expect(h.paseo).toEqual({ name: "rpc" });
    expect(h.hasPluginApi).toBe(true);
  });

  it("keeps a pinned durable API and ignores caller-scoped ones (#125)", () => {
    const h = host();
    const durable = api("server");
    const listener = vi.fn();
    h.onAttach(listener);
    h.pin(durable);
    h.attach(api("rpc"));
    h.attach(api("fallback"), true);
    expect(h.paseo).toBe(durable);
    expect(h.hasPluginApi).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(durable);
  });
});
