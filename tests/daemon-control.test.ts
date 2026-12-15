import { describe, expect, it } from "vitest";
import { localDaemonClientOptions } from "../server/daemon-control";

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
