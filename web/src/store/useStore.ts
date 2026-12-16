import { useContext } from "react";
import { StoreContext, type StoreContextValue } from "./context.ts";

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used within StoreProvider");
  return ctx;
}
