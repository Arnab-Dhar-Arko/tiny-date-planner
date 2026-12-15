import { ChevronDown, Menu, Share2 } from "lucide-react";
import type { Trip } from "../types";

interface HeaderProps {
  trip?: Trip;
  onMenu: () => void;
  onShare: () => void;
  onSwitchTrip: () => void;
}

export function Header({ trip, onMenu, onShare, onSwitchTrip }: HeaderProps) {
  return (
    <header className="app-header">
      <button className="header-icon" onClick={onMenu} aria-label="Open settings">
        <Menu size={21} />
      </button>
      <button className="trip-title-button" onClick={onSwitchTrip} aria-label="Switch trip">
        <span>{trip?.name ?? "My trip"}</span>
        <ChevronDown size={14} />
      </button>
      <button className="header-icon header-share" onClick={onShare} aria-label="Share with your group">
        <Share2 size={19} />
      </button>
    </header>
  );
}
