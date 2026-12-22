import { Download, Moon, Pencil, Plus, Radio, RefreshCw, Share2, ShieldCheck, Sun, Trash2, Upload } from "lucide-react";
import type { SyncMode } from "../sync/shared";
import { useEffect, useState } from "react";
import { installInfo, onInstallChange, promptInstall } from "../pwa";
import { Check, FileText, Grid3x3, KeyRound, Lock, LogOut, Smartphone, UserRound, UserX } from "lucide-react";
import { EMAIL_RE } from "../lock/profile";
import { APP_NAME } from "../legal/policy";
import { RecoveryCodeBox, useProfile } from "../lock/LockGate";
import { hasRecoveryCode } from "../lock/profile";
import { motion } from "framer-motion";
import type { ExchangeRate, Trip } from "../types";
import { money, shortDate } from "../utils/format";

export function SettingsScreen({ trips, currentTrip, rates, theme, onTheme, onAddTrip, onEditTrip, onDeleteTrip, onRate, onDeleteRate, onExport, onImport, onClear, onShare, syncMode, onPasswordChanged }: {
  trips: Trip[];
  currentTrip: Trip;
  rates: ExchangeRate[];
  theme: "light" | "dark";
  onTheme: () => void;
  onAddTrip: () => void;
  onEditTrip: (trip: Trip) => void;
  onDeleteTrip: (trip: Trip) => void;
  onRate: (rate?: ExchangeRate) => void;
  onDeleteRate: (rate: ExchangeRate) => void;
  onExport: () => void;
  onImport: () => void;
  onClear: () => void;
  onShare: () => void;
  syncMode: SyncMode;
  onPasswordChanged?: () => void;
}) {
  const { profile, lock, logout, changePin, updateDetails, changePassword, deleteAccount, newRecoveryCode, showPolicy } = useProfile();
  const [shownCode, setShownCode] = useState("");
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(profile?.name ?? "");
  const [draftEmail, setDraftEmail] = useState(profile?.email ?? "");
  const [panel, setPanel] = useState<"" | "password" | "delete" | "recovery">("");
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNext, setPwNext] = useState("");
  const [panelError, setPanelError] = useState("");
  const [panelBusy, setPanelBusy] = useState(false);
  const [install, setInstall] = useState(installInfo);
  const [showHowTo, setShowHowTo] = useState(false);
  const openPanel = (next: "" | "password" | "delete" | "recovery") => { setPanel(next); setPwCurrent(""); setPwNext(""); setPanelError(""); setShownCode(""); };
  useEffect(() => onInstallChange(() => setInstall(installInfo())), []);
  return (
    <motion.div className="screen" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="page-heading"><p className="eyebrow">Your app</p><h1>Settings</h1><p>Your profile, trips, rates, backups, and appearance.</p></div>
      {profile && (
        <section className="settings-section">
          <div className="section-heading"><div><p className="eyebrow">Signed in on this phone</p><h2>Account</h2></div></div>
          {editing ? (
            <form className="account-edit" onSubmit={(event) => { event.preventDefault(); if (!draftName.trim() || !EMAIL_RE.test(draftEmail.trim())) return; updateDetails({ name: draftName, email: draftEmail }); setEditing(false); }}>
              <label className="field full"><span>Name</span><input autoFocus value={draftName} onChange={(event) => setDraftName(event.target.value)} maxLength={40} /></label>
              <label className="field full"><span>Email</span><input type="email" inputMode="email" value={draftEmail} onChange={(event) => setDraftEmail(event.target.value)} /></label>
              {!EMAIL_RE.test(draftEmail.trim()) && <small className="field-error">Enter a valid email address.</small>}
              <div className="form-actions"><button type="button" className="button secondary small" onClick={() => setEditing(false)}>Cancel</button><button className="button primary small" disabled={!draftName.trim() || !EMAIL_RE.test(draftEmail.trim())}><Check size={15} /> Save</button></div>
            </form>
          ) : (
            <button className="setting-row" onClick={() => { setDraftName(profile.name); setDraftEmail(profile.email); setEditing(true); }}><span><UserRound size={18} /></span><p><strong>{profile.name}</strong><small>{profile.email}</small></p><b>Edit</b></button>
          )}
          <button className="setting-row" onClick={() => openPanel(panel === "password" ? "" : "password")}><span><KeyRound size={18} /></span><p><strong>Change password</strong><small>Used to sign in and to reset your PIN</small></p><b>Change</b></button>
          {panel === "password" && (
            <form className="account-edit" onSubmit={async (event) => { event.preventDefault(); setPanelBusy(true); const error = await changePassword(pwCurrent, pwNext); setPanelBusy(false); if (error) setPanelError(error); else { openPanel(""); onPasswordChanged?.(); } }}>
              <label className="field full"><span>Current password</span><input type="password" autoComplete="current-password" value={pwCurrent} onChange={(event) => setPwCurrent(event.target.value)} /></label>
              <label className="field full"><span>New password</span><input type="password" autoComplete="new-password" value={pwNext} onChange={(event) => setPwNext(event.target.value)} /></label>
              <small className="muted">At least 8 characters, with letters and a number.</small>
              {panelError && <small className="field-error">{panelError}</small>}
              <div className="form-actions"><button type="button" className="button secondary small" onClick={() => openPanel("")}>Cancel</button><button className="button primary small" disabled={!pwCurrent || !pwNext || panelBusy}>Save password</button></div>
            </form>
          )}
          <button className="setting-row" onClick={changePin}><span><Grid3x3 size={18} /></span><p><strong>Change PIN</strong><small>The 4 digits that open {APP_NAME}</small></p><b>Change</b></button>
          {install.ownSite && !install.installed && (
            <>
              <button className="setting-row" onClick={async () => { if (install.canPrompt) await promptInstall(); else setShowHowTo((v) => !v); }}><span><Smartphone size={18} /></span><p><strong>Install {APP_NAME} on this phone</strong><small>Opens from your home screen and works offline</small></p><b>{install.canPrompt ? "Install" : "How"}</b></button>
              {showHowTo && <p className="install-howto">{install.isIOS ? "In Safari, tap the Share button, then \u201CAdd to Home Screen\u201D." : "Open your browser menu (\u22EE) and tap \u201CInstall app\u201D or \u201CAdd to Home screen\u201D."}</p>}
            </>
          )}
          <button className="setting-row" onClick={() => openPanel(panel === "recovery" ? "" : "recovery")}><span><ShieldCheck size={18} /></span><p><strong>Recovery code</strong><small>{hasRecoveryCode(profile) ? "Lets you get back in if you forget your password and PIN" : "Not set up yet. Make one so you can't get locked out"}</small></p><b className={hasRecoveryCode(profile) ? "" : "attention"}>{hasRecoveryCode(profile) ? "New code" : "Set up"}</b></button>
          {panel === "recovery" && (shownCode ? (
            <div className="account-edit"><RecoveryCodeBox code={shownCode} /><div className="form-actions"><button type="button" className="button primary small" onClick={() => openPanel("")}>I've saved it</button></div></div>
          ) : (
            <form className="account-edit" onSubmit={async (event) => { event.preventDefault(); setPanelBusy(true); const result = await newRecoveryCode(pwCurrent); setPanelBusy(false); if (result.error) setPanelError(result.error); else if (result.code) setShownCode(result.code); }}>
              {hasRecoveryCode(profile) && <p className="muted small-note">A new code replaces your old one. The old code stops working.</p>}
              <label className="field full"><span>Enter your password</span><input type="password" autoComplete="current-password" value={pwCurrent} onChange={(event) => setPwCurrent(event.target.value)} /></label>
              {panelError && <small className="field-error">{panelError}</small>}
              <div className="form-actions"><button type="button" className="button secondary small" onClick={() => openPanel("")}>Cancel</button><button className="button primary small" disabled={!pwCurrent || panelBusy}>{hasRecoveryCode(profile) ? "Make a new code" : "Make my code"}</button></div>
            </form>
          ))}
          <button className="setting-row" onClick={lock}><span><Lock size={18} /></span><p><strong>Lock now</strong><small>Locks by itself after 5 minutes in the background</small></p><b>Lock</b></button>
          <button className="setting-row" onClick={logout}><span><LogOut size={18} /></span><p><strong>Log out</strong><small>Your trips stay on this phone. Sign in again with your password.</small></p><b>Log out</b></button>
          <button className="setting-row" onClick={showPolicy}><span><FileText size={18} /></span><p><strong>Privacy policy</strong><small>What {APP_NAME} stores and where</small></p><b>Read</b></button>
          <button className="setting-row danger-row" onClick={() => openPanel(panel === "delete" ? "" : "delete")}><span><UserX size={18} /></span><p><strong>Delete account</strong><small>Deletes your account and all trips on this phone</small></p><b>Delete</b></button>
          {panel === "delete" && (
            <form className="account-edit danger-box" onSubmit={async (event) => { event.preventDefault(); setPanelBusy(true); const error = await deleteAccount(pwCurrent); setPanelBusy(false); if (error) setPanelError(error); }}>
              <p><strong>This can't be undone.</strong> Your account and every trip, expense and bill photo on this phone will be deleted. Save a backup first if you want to keep them.</p>
              <label className="field full"><span>Enter your password to confirm</span><input type="password" autoComplete="current-password" value={pwCurrent} onChange={(event) => setPwCurrent(event.target.value)} /></label>
              {panelError && <small className="field-error">{panelError}</small>}
              <div className="form-actions"><button type="button" className="button secondary small" onClick={() => openPanel("")}>Cancel</button><button className="button primary small danger-fill" disabled={!pwCurrent || panelBusy}>Delete everything</button></div>
            </form>
          )}
        </section>
      )}
      <section className="settings-section">
        <div className="section-heading"><div><p className="eyebrow">Trip library</p><h2>Your trips</h2></div><button className="button secondary small" onClick={onAddTrip}><Plus size={15} /> New trip</button></div>
        <div className="settings-trip-list">
          {trips.map((trip) => <article key={trip.id} className={trip.id === currentTrip.id ? "selected" : ""}><div><span>{trip.name.slice(0, 2).toUpperCase()}</span><p><strong>{trip.name}</strong><small>{shortDate(trip.start_date)} to {shortDate(trip.end_date)} · {money(trip.total_budget, trip.home_currency, true)}</small></p></div><aside><button onClick={() => onEditTrip(trip)} aria-label={`Edit ${trip.name}`}><Pencil size={15} /></button><button onClick={() => onDeleteTrip(trip)} aria-label={`Delete ${trip.name}`}><Trash2 size={15} /></button></aside></article>)}
        </div>
      </section>
      <section className="settings-section">
        <div className="section-heading"><div><p className="eyebrow">Local conversion</p><h2>Exchange rates</h2></div><button className="button secondary small" onClick={() => onRate()}><RefreshCw size={15} /> Add rate</button></div>
        <div className="rate-list">
          {rates.slice(0, 5).map((rate) => <div key={rate.id}><span>{rate.base_currency} to {rate.target_currency}</span><strong>{rate.rate}</strong><small>{rate.source === "live" ? "Central bank" : rate.source === "manual" ? "Entered by you" : "Approximate"} · {rate.date}</small><aside><button onClick={() => onRate(rate)} aria-label={`Edit ${rate.base_currency} to ${rate.target_currency} rate`}><Pencil size={13} /></button><button onClick={() => onDeleteRate(rate)} aria-label={`Delete ${rate.base_currency} to ${rate.target_currency} rate`}><Trash2 size={13} /></button></aside></div>)}
          {!rates.length && <p className="muted">Rates you fetch or add will appear here.</p>}
        </div>
      </section>
      <section className="settings-section">
        <div className="section-heading"><div><p className="eyebrow">Preferences</p><h2>Device settings</h2></div></div>
        <button className="setting-row" onClick={onTheme}><span>{theme === "light" ? <Moon size={18} /> : <Sun size={18} />}</span><p><strong>{theme === "light" ? "Dark mode" : "Light mode"}</strong><small>Stored on this device</small></p><b>{theme === "light" ? "Off" : "On"}</b></button>
      </section>
      <section className="settings-section">
        <div className="section-heading"><div><p className="eyebrow">Travel group</p><h2>Share</h2></div></div>
        <div className="settings-actions">
          <button onClick={onShare}><Share2 size={19} /><span><strong>Email the trip</strong><small>Send your group a trip page or PDF — no app needed</small></span></button>
        </div>
      </section>
      <section className="settings-section">
        <div className="section-heading"><div><p className="eyebrow">Backup</p><h2>Your data</h2></div></div>
        <div className="settings-actions">
          <button onClick={onExport}><Download size={19} /><span><strong>Export backup</strong><small>Download trips, entries, and rates</small></span></button>
          <button onClick={onImport}><Upload size={19} /><span><strong>Import backup</strong><small>Merge a TravelTab backup file</small></span></button>
          <button className="danger-action" onClick={onClear}><Trash2 size={19} /><span><strong>{syncMode === "shared" ? "Clear all data" : "Clear local data"}</strong><small>{syncMode === "shared" ? "Deletes everything for everyone in the group" : "Delete all data from this device"}</small></span></button>
        </div>
      </section>
      {syncMode === "shared" || syncMode === "readonly" ? (
        <div className="local-first-card"><Radio size={22} /><div><strong>Shared live with your group.</strong><p>Trips sync to everyone this app is shared with, and a copy stays on this device so it works with a weak signal. No ads, no tracking.</p></div></div>
      ) : (
        <div className="local-first-card"><ShieldCheck size={22} /><div><strong>Your data stays on this phone.</strong><p>Trips, bills and photos are saved only on this device and protected by your PIN. Use Backup to keep a copy, and email the trip to share it.</p></div></div>
      )}
    </motion.div>
  );
}
