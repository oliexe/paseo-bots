import { describe, expect, it } from "vitest";
import { localDaemonClientOptions, pickLocalDaemonEndpoint } from "../server/daemon-control";

describe("localDaemonClientOptions", () => {
  it("passes PASEO_PASSWORD to the plugin's own daemon connections", () => {
    expect(localDaemonClientOptions("paseo-bots-control", { PASEO_PASSWORD: "s3cret" })).toEqual({
      clientId: "paseo-bots-control",
      password: "s3cret",
      connectTimeoutMs: 10_000,
      reconnect: { enabled: true },
    });
  });

  it("leaves the password out when none is set", () => {
    for (const env of [{}, { PASEO_PASSWORD: "" }, { PASEO_PASSWORD: "   " }]) {
      expect(localDaemonClientOptions("paseo-bots-scheduler", env)).not.toHaveProperty("password");
    }
  });
});

describe("owner endpoint", () => {
  it("prefers the daemon's owner socket over the TCP listen address", () => {
    expect(pickLocalDaemonEndpoint({ connectedDaemon: "reachable", listen: "127.0.0.1:6767", ownerEndpoint: "/tmp/paseo-501/owner.sock" }))
      .toEqual({ target: "/tmp/paseo-501/owner.sock", owner: true });
    expect(pickLocalDaemonEndpoint({ connectedDaemon: "reachable", listen: "127.0.0.1:6767", ownerEndpoint: "\\\\.\\pipe\\paseo-owner" }))
      .toEqual({ target: "\\\\.\\pipe\\paseo-owner", owner: true });
  });

  it("falls back to listen on daemons without an owner socket", () => {
    expect(pickLocalDaemonEndpoint({ connectedDaemon: "reachable", listen: "127.0.0.1:6767" })).toEqual({ target: "127.0.0.1:6767", owner: false });
    expect(pickLocalDaemonEndpoint({ connectedDaemon: "reachable", listen: "127.0.0.1:6767", ownerEndpoint: " " })).toEqual({ target: "127.0.0.1:6767", owner: false });
  });

  it("rejects an unreachable daemon", () => {
    expect(() => pickLocalDaemonEndpoint({ connectedDaemon: "unreachable", listen: "127.0.0.1:6767", ownerEndpoint: "/tmp/o.sock" })).toThrow(/not reachable/);
    expect(() => pickLocalDaemonEndpoint({ connectedDaemon: "reachable" })).toThrow(/not reachable/);
  });

  it("never sends PASEO_PASSWORD over the owner socket", () => {
    expect(localDaemonClientOptions("paseo-bots-control", { PASEO_PASSWORD: "s3cret" }, true)).not.toHaveProperty("password");
  });
});
