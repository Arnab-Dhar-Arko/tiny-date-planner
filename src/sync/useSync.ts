import { useSyncExternalStore } from "react";
import { syncStore } from "./shared";

export const useSyncState = () => useSyncExternalStore(syncStore.subscribe, syncStore.get);
