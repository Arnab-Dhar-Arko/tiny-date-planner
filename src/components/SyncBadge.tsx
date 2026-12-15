import { CloudOff, Eye, Radio } from "lucide-react";
import { useSyncState } from "../sync/useSync";

export function SyncBadge({ onClick }: { onClick: () => void }) {
  const { mode, detail } = useSyncState();
  if (mode === "local" || mode === "connecting") return null;
  const view = {
    shared: { icon: <Radio size={13} />, text: "Live · shared with your group" },
    readonly: { icon: <Eye size={13} />, text: "View only · shared trip" },
    offline: { icon: <CloudOff size={13} />, text: detail ?? "Offline · changes will sync later" },
  }[mode];
  return (
    <button className={`sync-badge sync-${mode}`} onClick={onClick} aria-label={`${view.text}. Open sharing`}>
      <span className="sync-dot" />{view.icon}<span>{view.text}</span>
    </button>
  );
}
