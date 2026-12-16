import { createContext } from "react";
import type { CloudSyncConfig } from "../services/cloudSync.ts";
import type { Doc, Passage } from "../types/domain.ts";
import type { Action } from "./reducer.ts";

export type CloudSyncState = {
  status: "idle" | "syncing" | "ok" | "error";
  message: string;
};

export type StoreContextValue = {
  doc: Doc;
  passages: Passage[];
  dispatch: (action: Action) => void;
  cloudConfig: CloudSyncConfig;
  cloudState: CloudSyncState;
  updateCloudConfig: (patch: Partial<CloudSyncConfig>) => void;
  toggleCloudSync: (enabled: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
  resetAllData: (options?: { clearCloud?: boolean }) => Promise<void>;
};

export const StoreContext = createContext<StoreContextValue | null>(null);
