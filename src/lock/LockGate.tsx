import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Check, Copy, Delete, Eye, EyeOff, KeyRound, Lock, ShieldCheck, Trash2, X } from "lucide-react";
import { copyText } from "../sync/downloads";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "../components/Logo";
import { APP_NAME, POLICY, POLICY_UPDATED } from "../legal/policy";
import { exitNativeApp, haptic } from "../native";
import {
  attemptState, checkLegacyPin, checkPassword, checkPin, checkRecoveryCode, clearMisses, createAccount, EMAIL_RE, eraseDevice, generateRecoveryCode, hasRecoveryCode, loadLegacy, loadProfile,
  isSignedOut, passwordStrength, recordMiss, RELOCK_AFTER_MS, setPassword, setPin, setRecoveryCode, setSignedOut, storageWorks, updateDetails, type Profile,
} from "./profile";

interface AccountApi {
  profile: Profile | null;
  lock: () => void;
  logout: () => void;
  changePin: () => void;
  updateDetails: (details: { name?: string; email?: string }) => void;
  verifyPassword: (password: string) => Promise<boolean>;
  changePassword: (current: string, next: string) => Promise<string | null>;
  deleteAccount: (password: string) => Promise<string | null>;
  /** Checks the password, then makes a new recovery code (the old one stops working). */
  newRecoveryCode: (password: string) => Promise<{ code?: string; error?: string }>;
  showPolicy: () => void;
}
const AccountContext = createContext<AccountApi>({
  profile: null, lock: () => {}, logout: () => {}, changePin: () => {}, updateDetails: () => {}, verifyPassword: async () => false,
  changePassword: async () => null, deleteAccount: async () => null, newRecoveryCode: async () => ({}), showPolicy: () => {},
});
export const useProfile = () => useContext(AccountContext);

type PinPurpose = "setup" | "reset" | "change";
type Screen =
  | { kind: "open" }
  | { kind: "welcome" }
  | { kind: "register"; upgrade?: { name: string; pin: string } }
  | { kind: "pin-new"; purpose: PinPurpose }
  | { kind: "pin-confirm"; purpose: PinPurpose; first: string }
  | { kind: "unlock" }
  | { kind: "change-current" }
  | { kind: "password"; purpose: "unlock" | "reset-pin" | "signin" }
  | { kind: "forgot" }
  | { kind: "forgot-pin" }
  | { kind: "forgot-code" }
  | { kind: "new-password"; then: "open" | "pin" }
  | { kind: "erase" }
  | { kind: "show-code"; code: string }
  | { kind: "logged-out" };

export function LockGate({ children }: { children: ReactNode }) {
  const canStore = useRef(storageWorks()).current;
  const [profile, setProfile] = useState<Profile | null>(() => (canStore ? loadProfile() : null));
  const legacy = useRef(canStore && !profile ? loadLegacy() : null);
  const [screen, setScreen] = useState<Screen>(() => (!canStore ? { kind: "open" } : profile && isSignedOut() ? { kind: "password", purpose: "signin" } : profile || legacy.current ? { kind: "unlock" } : { kind: "welcome" }));
  const [everOpened, setEverOpened] = useState(screen.kind === "open");
  const [policyOpen, setPolicyOpen] = useState(false);
  const pending = useRef<{ name: string; email: string; password: string } | null>(null);
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => { if (screen.kind === "open") setEverOpened(true); }, [screen.kind]);

  // Lock again after the app has been in the background for a while
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) hiddenAt.current = Date.now();
      else if (hiddenAt.current && Date.now() - hiddenAt.current > RELOCK_AFTER_MS && profile && screen.kind === "open") setScreen({ kind: "unlock" });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [profile, screen.kind]);

  // Android back button / browser back on lock screens: step back where it makes sense
  const goBack = useCallback((): boolean => {
    switch (screen.kind) {
      case "register": if (!screen.upgrade) { setScreen({ kind: "welcome" }); return true; } return false;
      case "pin-new": if (screen.purpose === "setup") { setScreen({ kind: "register" }); return true; } if (screen.purpose === "change") { setScreen({ kind: "open" }); return true; } setScreen({ kind: "unlock" }); return true;
      case "pin-confirm": setScreen({ kind: "pin-new", purpose: screen.purpose }); return true;
      case "change-current": setScreen({ kind: "open" }); return true;
      case "password": if (screen.purpose === "signin") return false; setScreen({ kind: "unlock" }); return true;
      case "forgot": setScreen(isSignedOut() ? { kind: "password", purpose: "signin" } : { kind: "unlock" }); return true;
      case "forgot-pin": case "forgot-code": case "erase": setScreen({ kind: "forgot" }); return true;
      case "new-password": setScreen({ kind: "forgot" }); return true;
      default: return false;
    }
  }, [screen]);
  useEffect(() => {
    const handler = (event: Event) => { if (screen.kind !== "open" && goBack()) event.preventDefault(); };
    window.addEventListener("traveltab:back", handler);
    return () => window.removeEventListener("traveltab:back", handler);
  }, [goBack, screen.kind]);

  async function finishPin(purpose: PinPurpose, pin: string) {
    if (purpose === "setup" && pending.current) {
      const code = generateRecoveryCode();
      const created = await setRecoveryCode(await createAccount({ ...pending.current, pin }), code);
      pending.current = null;
      setProfile(created);
      clearMisses();
      setScreen({ kind: "show-code", code });
      return;
    } else if (profile) {
      setProfile(await setPin(profile, pin));
    }
    clearMisses();
    setScreen({ kind: "open" });
  }

  const api: AccountApi = {
    profile,
    lock: () => setScreen({ kind: "unlock" }),
    logout: () => {
      setSignedOut(true);
      setEverOpened(false); // unmount the app: nothing of the trips stays on screen
      setScreen({ kind: "logged-out" });
      void exitNativeApp().then((exited) => {
        // Installed web app / browser tab: try to close it (browsers only allow this for some windows)
        if (!exited) try { window.close(); } catch { /* the goodbye screen stays */ }
      });
    },
    changePin: () => setScreen({ kind: "change-current" }),
    updateDetails: (details) => { if (profile) setProfile(updateDetails(profile, details)); },
    verifyPassword: async (password) => Boolean(profile && (await checkPassword(profile, password))),
    changePassword: async (current, next) => {
      if (!profile) return "No account on this phone.";
      if (!(await checkPassword(profile, current))) return "Your current password isn't right.";
      if (!passwordStrength(next).ok) return "Use at least 8 characters with letters and a number.";
      setProfile(await setPassword(profile, next));
      return null;
    },
    deleteAccount: async (password) => {
      if (!profile) return "No account on this phone.";
      if (!(await checkPassword(profile, password))) return "That password isn't right.";
      await eraseDevice();
      window.location.reload();
      return null;
    },
    newRecoveryCode: async (password) => {
      if (!profile) return { error: "No account on this phone." };
      if (!(await checkPassword(profile, password))) return { error: "That password isn't right." };
      const code = generateRecoveryCode();
      setProfile(await setRecoveryCode(profile, code));
      return { code };
    },
    showPolicy: () => setPolicyOpen(true),
  };

  // Once unlocked, the app stays mounted (hidden) under the lock screens, so you come back to where you were.
  const app = everOpened ? <div hidden={screen.kind !== "open"}>{children}</div> : null;
  let lockScreen: ReactNode = null;

  switch (screen.kind) {
    case "open": break;
    case "welcome":
      lockScreen = (
        <main className="lock-screen">
          <div className="lock-brand"><Logo size={88} title={APP_NAME} /><strong>{APP_NAME}</strong><span>Every trip's shared tab, settled.</span></div>
          <ul className="welcome-points">
            <li>Track every expense, in any currency</li>
            <li>Snap bills, split costs, see who owes whom</li>
            <li>Private: your data stays on your phone</li>
          </ul>
          <button className="button primary lock-cta" onClick={() => setScreen({ kind: "register" })}>Create your account</button>
          <p className="lock-foot"><ShieldCheck size={14} /> Takes a minute. No ads, no tracking.</p>
        </main>
      );
      break;
    case "register":
      lockScreen = <RegisterForm upgrade={screen.upgrade} onPolicy={() => setPolicyOpen(true)} onBack={screen.upgrade ? undefined : () => setScreen({ kind: "welcome" })}
        onDone={async (details) => {
          if (screen.upgrade) {
            const code = generateRecoveryCode();
            setProfile(await setRecoveryCode(await createAccount({ ...details, pin: screen.upgrade.pin }), code));
            legacy.current = null;
            setScreen({ kind: "show-code", code });
          } else {
            pending.current = details;
            setScreen({ kind: "pin-new", purpose: "setup" });
          }
        }} />;
      break;
    case "pin-new":
      lockScreen = <PinPad key={`new-${screen.purpose}`} title={screen.purpose === "setup" ? "Create a 4-digit PIN" : "Choose a new PIN"} subtitle={screen.purpose === "setup" ? "For quick unlocking. Your password still works too." : "4 digits you'll remember."}
        onBack={goBack} onComplete={async (pin) => { if (/^(\d)\1{3}$/.test(pin) || ["1234", "4321", "0123"].includes(pin)) return "That PIN is too easy to guess. Try another."; setScreen({ kind: "pin-confirm", purpose: screen.purpose, first: pin }); return null; }} />;
      break;
    case "pin-confirm":
      lockScreen = <PinPad key={`confirm-${screen.purpose}`} title="Enter the PIN again" subtitle="Just to be sure." onBack={goBack}
        onComplete={async (pin) => { if (pin !== screen.first) { setScreen({ kind: "pin-new", purpose: screen.purpose }); return "Those PINs didn't match. Start again."; } await finishPin(screen.purpose, pin); return null; }} />;
      break;
    case "unlock":
    case "change-current":
      lockScreen = <PinPad key={screen.kind} title={screen.kind === "unlock" ? `Hi ${profile?.name ?? legacy.current?.name ?? ""}` : "Enter your current PIN"} subtitle={screen.kind === "unlock" ? `Enter your PIN to open ${APP_NAME}.` : "Then choose a new one."} limited
        onBack={screen.kind === "change-current" ? goBack : undefined}
        footer={screen.kind === "unlock" && profile ? (
          <div className="lock-links"><button className="text-button" onClick={() => setScreen({ kind: "password", purpose: "unlock" })}>Use password</button><button className="text-button" onClick={() => setScreen({ kind: "password", purpose: "reset-pin" })}>Forgot PIN?</button></div>
        ) : screen.kind === "unlock" ? <div className="lock-links"><button className="text-button" onClick={() => setScreen({ kind: "forgot" })}>Forgot PIN?</button></div> : null}
        onComplete={async (pin) => {
          let ok = false;
          if (profile) ok = await checkPin(profile, pin);
          else if (legacy.current) ok = await checkLegacyPin(legacy.current, pin);
          if (!ok) return null; // PinPad handles the miss
          clearMisses();
          if (!profile && legacy.current) { setScreen({ kind: "register", upgrade: { name: legacy.current.name, pin } }); return "ok"; }
          setScreen(screen.kind === "unlock" ? { kind: "open" } : { kind: "pin-new", purpose: "change" });
          return "ok";
        }} />;
      break;
    case "password":
      lockScreen = <PasswordUnlock email={profile?.email ?? ""} purpose={screen.purpose} onBack={goBack} onForgot={() => setScreen({ kind: "forgot" })}
        check={async (password) => Boolean(profile && (await checkPassword(profile, password)))}
        onSuccess={() => { clearMisses(); setSignedOut(false); setScreen(screen.purpose === "reset-pin" ? { kind: "pin-new", purpose: "reset" } : { kind: "open" }); }} />;
      break;
    case "logged-out":
      lockScreen = (
        <main className="lock-screen">
          <div className="lock-card logged-out-card">
            <Logo size={64} title={APP_NAME} />
            <h1>You're logged out</h1>
            <p>Your trips are safe on this phone. You can close {APP_NAME} now. Next time you open it, sign in with your password.</p>
            <p className="lock-foot"><Lock size={13} /> Nothing is shown until you sign in again.</p>
          </div>
        </main>
      );
      break;
    case "forgot":
      lockScreen = profile ? (
        <main className="lock-screen">
          <div className="lock-card recover-card">
            <BackButton onClick={goBack} />
            <h1>Can't get in?</h1>
            <p>Your password and PIN are kept only on this phone, so there's no email reset. Choose what you still have:</p>
            <button className="recover-option" onClick={() => setScreen({ kind: "forgot-pin" })}>
              <span><Lock size={18} /></span><p><strong>I remember my PIN</strong><small>Enter your PIN, then choose a new password.</small></p>
            </button>
            <button className="recover-option" onClick={() => setScreen({ kind: "forgot-code" })} disabled={!hasRecoveryCode(profile)}>
              <span><KeyRound size={18} /></span><p><strong>I have my recovery code</strong><small>{hasRecoveryCode(profile) ? "The XXXX-XXXX-XXXX code you saved. Set a new password and PIN." : "No recovery code was made on this phone."}</small></p>
            </button>
            <button type="button" className="text-button lock-link danger-link" onClick={() => setScreen({ kind: "erase" })}><Trash2 size={14} /> I have none of these</button>
          </div>
        </main>
      ) : <EraseCard onBack={goBack} />;
      break;
    case "erase":
      lockScreen = <EraseCard onBack={goBack} />;
      break;
    case "forgot-pin":
      lockScreen = <PinPad key="forgot-pin" title="Enter your PIN" subtitle="Then choose a new password." limited onBack={goBack}
        onComplete={async (pin) => {
          if (!profile || !(await checkPin(profile, pin))) return null;
          clearMisses();
          setScreen({ kind: "new-password", then: "open" });
          return "ok";
        }} />;
      break;
    case "forgot-code":
      lockScreen = <CodeEntry onBack={goBack} check={async (code) => Boolean(profile && (await checkRecoveryCode(profile, code)))}
        onSuccess={() => { clearMisses(); setScreen({ kind: "new-password", then: "pin" }); }} />;
      break;
    case "new-password":
      lockScreen = <NewPassword email={profile?.email ?? ""} onBack={goBack} afterPin={screen.then === "pin"}
        onSave={async (password) => {
          if (!profile) return;
          setProfile(await setPassword(profile, password));
          setSignedOut(false);
          clearMisses();
          setScreen(screen.then === "pin" ? { kind: "pin-new", purpose: "reset" } : { kind: "open" });
        }} />;
      break;
    case "show-code":
      lockScreen = (
        <main className="lock-screen">
          <div className="lock-card">
            <h1>Save your recovery code</h1>
            <RecoveryCodeBox code={screen.code} />
            <SavedCheck onContinue={() => setScreen({ kind: "open" })} />
          </div>
        </main>
      );
      break;
  }

  return (
    <AccountContext.Provider value={api}>
      {app}
      {lockScreen}
      <PolicyModal open={policyOpen} onClose={() => setPolicyOpen(false)} />
    </AccountContext.Provider>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return <button className="lock-back icon-button" onClick={onClick} aria-label="Back"><ArrowLeft size={20} /></button>;
}

function RegisterForm({ upgrade, onDone, onPolicy, onBack }: {
  upgrade?: { name: string; pin: string };
  onDone: (details: { name: string; email: string; password: string }) => Promise<void>;
  onPolicy: () => void;
  onBack?: () => void;
}) {
  const [name, setName] = useState(upgrade?.name ?? "");
  const [email, setEmail] = useState("");
  const [password, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [agree, setAgree] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const strength = passwordStrength(password);
  const problems = {
    name: !name.trim() ? "Enter your name." : "",
    email: !EMAIL_RE.test(email.trim()) ? "Enter a valid email address." : "",
    password: !strength.ok ? "At least 8 characters, with letters and a number." : "",
    confirm: confirm !== password ? "Passwords don't match." : "",
    agree: !agree ? "Please accept the privacy policy." : "",
  };
  const valid = Object.values(problems).every((p) => !p);
  return (
    <main className="lock-screen">
      <form className="lock-card register-card" noValidate onSubmit={async (event) => {
        event.preventDefault();
        setTried(true);
        if (!valid || busy) return;
        setBusy(true);
        try { await onDone({ name: name.trim(), email: email.trim(), password }); } finally { setBusy(false); }
      }}>
        {onBack && <BackButton onClick={onBack} />}
        <Logo size={48} />
        <h1>{upgrade ? "Add your email" : "Create your account"}</h1>
        <p>{upgrade ? `${APP_NAME} accounts now use an email and password. Your trips stay right where they are.` : "Your account and trips are stored only on this phone."}</p>
        <label className="field full"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={40} placeholder="e.g. Arnab" aria-invalid={tried && !!problems.name} />{tried && problems.name && <small className="field-error">{problems.name}</small>}</label>
        <label className="field full"><span>Email</span><input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@email.com" aria-invalid={tried && !!problems.email} />{tried && problems.email && <small className="field-error">{problems.email}</small>}</label>
        <label className="field full"><span>Password</span>
          <div className="pw-input"><input type={show ? "text" : "password"} value={password} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" aria-invalid={tried && !!problems.password} /><button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
          {password && <span className={`pw-meter s${Math.min(strength.score, 4)}`}><i /><b>{strength.label}</b></span>}
          {tried && problems.password && <small className="field-error">{problems.password}</small>}
        </label>
        <label className="field full"><span>Confirm password</span><input type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" aria-invalid={tried && !!problems.confirm} />{tried && problems.confirm && <small className="field-error">{problems.confirm}</small>}</label>
        <label className="agree-row"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>I agree to the <button type="button" className="inline-link" onClick={onPolicy}>privacy policy</button></span></label>
        {tried && problems.agree && <small className="field-error">{problems.agree}</small>}
        <button className="button primary" disabled={busy}>{busy ? "Saving…" : upgrade ? "Save and continue" : "Continue"}</button>
      </form>
    </main>
  );
}

function PasswordUnlock({ email, purpose, check, onSuccess, onBack, onForgot }: {
  email: string; purpose: "unlock" | "reset-pin" | "signin";
  check: (password: string) => Promise<boolean>; onSuccess: () => void; onBack: () => void; onForgot: () => void;
}) {
  const [password, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState(() => attemptState().until);
  const waiting = waitUntil > Date.now();
  return (
    <main className="lock-screen">
      <form className="lock-card" onSubmit={async (event) => {
        event.preventDefault();
        if (!password || busy || waiting) return;
        setBusy(true);
        const ok = await check(password);
        setBusy(false);
        if (ok) { onSuccess(); return; }
        const miss = recordMiss();
        setWaitUntil(miss.until);
        setError(miss.until ? "Too many wrong tries. Wait a moment and try again." : "That password isn't right.");
        setPw("");
      }}>
        {purpose === "signin" ? <Logo size={56} title={APP_NAME} /> : <BackButton onClick={onBack} />}
        <h1>{purpose === "signin" ? "Sign in" : purpose === "unlock" ? "Enter your password" : "Reset your PIN"}</h1>
        <p>{purpose === "signin" ? `You're signed out. Enter the password for ${email}.` : purpose === "unlock" ? `Signed in as ${email}` : `Enter the password for ${email}, then choose a new PIN.`}</p>
        <label className="field full"><span>Password</span>
          <div className="pw-input"><input autoFocus type={show ? "text" : "password"} value={password} onChange={(e) => { setPw(e.target.value); setError(""); }} autoComplete="current-password" /><button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
        </label>
        <p className="pin-error" role="alert">{error}</p>
        <button className="button primary" disabled={!password || busy || waiting}>{busy ? "Checking…" : purpose === "signin" ? "Sign in" : "Continue"}</button>
        <button type="button" className="text-button lock-link" onClick={onForgot}>Forgot password?</button>
      </form>
    </main>
  );
}

function EraseCard({ onBack }: { onBack: () => void }) {
  return (
    <main className="lock-screen">
      <div className="lock-card">
        <BackButton onClick={onBack} />
        <h1>Start again on this phone</h1>
        <p>Without your password, PIN or recovery code, nobody can open this account, us included. You can erase {APP_NAME} on this phone and create a new account.</p>
        <p className="lock-warn">This deletes every trip, expense and bill photo saved on this phone. If you made a backup, you can restore it after.</p>
        <button className="button primary danger-fill" onClick={async () => { await eraseDevice(); window.location.reload(); }}>Erase and start again</button>
        <button className="button secondary" onClick={onBack}>Back</button>
      </div>
    </main>
  );
}

/** Shows a recovery code with a copy button. Used after sign-up and in Settings. */
export function RecoveryCodeBox({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="recovery-box">
      <p>If you ever forget your password and PIN, this code lets you set new ones and keep your trips. Write it down or take a screenshot, and keep it somewhere safe. It's shown only now.</p>
      <output className="recovery-code" aria-label="Recovery code">{code}</output>
      <button type="button" className="button secondary small" onClick={async () => { await copyText(code); setCopied(true); }}>{copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy code</>}</button>
    </div>
  );
}

function SavedCheck({ onContinue }: { onContinue: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <>
      <label className="agree-row"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /><span>I've saved my recovery code</span></label>
      <button className="button primary" disabled={!saved} onClick={onContinue}>Continue</button>
    </>
  );
}

function CodeEntry({ check, onSuccess, onBack }: { check: (code: string) => Promise<boolean>; onSuccess: () => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState(() => attemptState().until);
  const waiting = waitUntil > Date.now();
  return (
    <main className="lock-screen">
      <form className="lock-card" onSubmit={async (event) => {
        event.preventDefault();
        if (!code.trim() || busy || waiting) return;
        setBusy(true);
        const ok = await check(code);
        setBusy(false);
        if (ok) { onSuccess(); return; }
        const miss = recordMiss();
        setWaitUntil(miss.until);
        setError(miss.until ? "Too many wrong tries. Wait a moment and try again." : "That code isn't right. Check each letter and try again.");
      }}>
        <BackButton onClick={onBack} />
        <h1>Enter your recovery code</h1>
        <p>The 12-character code you saved when you made your account, like ABCD-EF23-GH45.</p>
        <label className="field full"><span>Recovery code</span>
          <input className="code-input" autoFocus value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(""); }} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={20} placeholder="XXXX-XXXX-XXXX" />
        </label>
        <p className="pin-error" role="alert">{error}</p>
        <button className="button primary" disabled={!code.trim() || busy || waiting}>{busy ? "Checking…" : "Continue"}</button>
      </form>
    </main>
  );
}

function NewPassword({ email, afterPin, onSave, onBack }: { email: string; afterPin: boolean; onSave: (password: string) => Promise<void>; onBack: () => void }) {
  const [password, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const strength = passwordStrength(password);
  const problem = !strength.ok ? "At least 8 characters, with letters and a number." : confirm !== password ? "Passwords don't match." : "";
  return (
    <main className="lock-screen">
      <form className="lock-card" noValidate onSubmit={async (event) => {
        event.preventDefault();
        setTried(true);
        if (problem || busy) return;
        setBusy(true);
        try { await onSave(password); } finally { setBusy(false); }
      }}>
        <BackButton onClick={onBack} />
        <h1>Choose a new password</h1>
        <p>For {email}.{afterPin ? " Next you'll choose a new PIN." : ""} Your trips stay as they are.</p>
        <label className="field full"><span>New password</span>
          <div className="pw-input"><input autoFocus type={show ? "text" : "password"} value={password} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /><button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
          {password && <span className={`pw-meter s${Math.min(strength.score, 4)}`}><i /><b>{strength.label}</b></span>}
        </label>
        <label className="field full"><span>Confirm new password</span><input type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>
        {tried && problem && <small className="field-error">{problem}</small>}
        <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
      </form>
    </main>
  );
}

function PinPad({ title, subtitle, onComplete, onBack, footer, limited }: {
  title: string; subtitle: string;
  /** Return an error message to show, "ok" (or null on success screens) to continue. For limited pads, null means a wrong PIN. */
  onComplete: (pin: string) => Promise<string | null>;
  onBack?: () => void; footer?: ReactNode; limited?: boolean;
}) {
  const [pin, setPinValue] = useState("");
  const [error, setError] = useState("");
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState(() => (limited ? attemptState().until : 0));
  const [now, setNow] = useState(Date.now());
  const waiting = waitUntil > now;

  useEffect(() => {
    if (waitUntil <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [waitUntil]);

  const submit = useCallback(async (value: string) => {
    setBusy(true);
    const result = await onComplete(value);
    setBusy(false);
    if (limited && result === null) {
      const miss = recordMiss();
      setWaitUntil(miss.until); setNow(Date.now());
      setError(miss.until ? "Too many wrong tries. Wait a moment." : `Wrong PIN. ${5 - miss.count} tr${5 - miss.count === 1 ? "y" : "ies"} left before a short wait.`);
      setPinValue(""); setShake((n) => n + 1); void haptic("medium");
    } else if (result && result !== "ok") {
      setError(result); setPinValue(""); setShake((n) => n + 1);
    }
  }, [onComplete, limited]);

  const press = useCallback((digit: string) => {
    if (waiting || busy || pin.length >= 4) return;
    setError("");
    const next = pin + digit;
    setPinValue(next);
    if (next.length === 4) setTimeout(() => void submit(next), 120);
  }, [pin, submit, waiting, busy]);
  const back = useCallback(() => setPinValue((current) => current.slice(0, -1)), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (/^[0-9]$/.test(event.key)) press(event.key);
      else if (event.key === "Backspace") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press, back]);

  const seconds = Math.ceil((waitUntil - now) / 1000);
  return (
    <main className="lock-screen">
      <div className="lock-brand small"><Logo size={56} title={APP_NAME} /></div>
      <div className="lock-card pin-card">
        {onBack && <BackButton onClick={onBack} />}
        <h1>{title}</h1>
        <p>{waiting ? `Try again in ${seconds} s.` : subtitle}</p>
        <div key={shake} className={`pin-dots ${shake ? "shake" : ""}`} role="status" aria-label={`${pin.length} of 4 digits entered`}>
          {[0, 1, 2, 3].map((i) => <span key={i} className={i < pin.length ? "filled" : ""} />)}
        </div>
        <p className="pin-error" role="alert">{error}</p>
        <div className="pin-pad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} onClick={() => press(d)} disabled={waiting}>{d}</button>)}
          <span />
          <button onClick={() => press("0")} disabled={waiting}>0</button>
          <button onClick={back} aria-label="Delete last digit" className="pin-back"><Delete size={22} /></button>
        </div>
        {footer}
      </div>
      {title.startsWith("Hi") && <p className="lock-foot"><Lock size={13} /> Locked to keep your trips private</p>}
    </main>
  );
}

function PolicyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-backdrop policy-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.section className="modal-sheet modal-wide" role="dialog" aria-modal="true" aria-label="Privacy policy" initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 30 }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-heading"><div><p className="eyebrow">{APP_NAME}</p><h2>Privacy policy</h2></div><button className="icon-button" onClick={onClose} aria-label="Close privacy policy"><X size={20} /></button></div>
            <div className="policy-body">
              <p className="muted">Last updated {POLICY_UPDATED}</p>
              {POLICY.map((section) => <section key={section.heading}><h3>{section.heading}</h3>{section.body.map((line) => <p key={line}>{line}</p>)}</section>)}
            </div>
            <button className="button primary" onClick={onClose}>Done</button>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
