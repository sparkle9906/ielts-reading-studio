import { describe, expect, it } from "vitest";
import { resolveAIRoute, type CloudSyncConfig } from "./cloudSync.ts";

const readyConfig: CloudSyncConfig = {
  enabled: true,
  endpoint: "https://sync.example.com",
  token: "secret-token",
  lastRevision: null,
  lastSyncedAt: null,
};

const disabledConfig: CloudSyncConfig = {
  enabled: false,
  endpoint: "https://sync.example.com",
  token: "secret-token",
  lastRevision: null,
  lastSyncedAt: null,
};

const incompleteConfig: CloudSyncConfig = {
  enabled: true,
  endpoint: "https://sync.example.com",
  token: "   ",
  lastRevision: null,
  lastSyncedAt: null,
};

describe("resolveAIRoute", () => {
  it("routes auto mode through cloud only when cloud config is ready", () => {
    expect(resolveAIRoute(readyConfig, { aiRoute: "auto" })).toEqual({
      viaCloud: true,
      mode: "auto",
      cloudReady: true,
    });
    expect(resolveAIRoute(disabledConfig, { aiRoute: "auto" })).toEqual({
      viaCloud: false,
      mode: "auto",
      cloudReady: false,
    });
    expect(resolveAIRoute(incompleteConfig)).toEqual({
      viaCloud: false,
      mode: "auto",
      cloudReady: false,
    });
  });

  it("forces local direct requests in direct mode even when cloud sync is enabled", () => {
    expect(resolveAIRoute(readyConfig, { aiRoute: "direct" })).toEqual({
      viaCloud: false,
      mode: "direct",
      cloudReady: true,
    });
    expect(resolveAIRoute(disabledConfig, { aiRoute: "direct" })).toEqual({
      viaCloud: false,
      mode: "direct",
      cloudReady: false,
    });
  });

  it("requires ready cloud sync in cloud mode and explains block reason when unavailable", () => {
    expect(resolveAIRoute(readyConfig, { aiRoute: "cloud" })).toEqual({
      viaCloud: true,
      mode: "cloud",
      cloudReady: true,
    });

    const blocked = resolveAIRoute(disabledConfig, { aiRoute: "cloud" });
    expect(blocked.viaCloud).toBe(true);
    expect(blocked.mode).toBe("cloud");
    expect(blocked.cloudReady).toBe(false);
    expect(blocked.blockedReason).toBeTruthy();
  });
});
