import { Check, Maximize2, ReceiptText, RefreshCw, Trash2, UserRound, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { currencies, categoryMeta } from "../data/categories";
import { saveExpenseWithSplits } from "../db/database";
import { getRate, type RateSource } from "../utils/rates";
import { categories, type Category, type Expense, type ExpenseSplit, type Participant, type SplitType, type Trip } from "../types";
import { dateInputValue, expenseTimestamp, money, parseAmount, timeInputValue } from "../utils/format";
import { equalSplit } from "../utils/group";
import { ReceiptButtons } from "./ReceiptPicker";
import { ReceiptViewer } from "./ReceiptViewer";
import { useProfile } from "../lock/LockGate";
import { haptic } from "../native";

const num = parseAmount;

export function ExpenseForm({ trip, participants, expenseSplits = [], expense, initialReceipt, onDone, onCancel, notify }: {
  trip: Trip;
  participants: Participant[];
  expenseSplits?: ExpenseSplit[];
  expense?: Expense;
  initialReceipt?: string;
  onDone: () => void;
  onCancel: () => void;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const initialDate = expense ? new Date(expense.timestamp) : new Date();
  const [title, setTitle] = useState(expense?.title ?? "");
  const [category, setCategory] = useState<Category>(expense?.category ?? "food");
  const [amountLocal, setAmountLocal] = useState(String(expense?.amount_local ?? ""));
  const [localCurrency, setLocalCurrency] = useState(expense?.local_currency ?? trip.home_currency);
  const [rate, setRate] = useState(String(expense?.exchange_rate ?? (trip.home_currency === localCurrency ? 1 : "")));
  const [date, setDate] = useState(dateInputValue(initialDate));
  const [time, setTime] = useState(timeInputValue(initialDate));
  const [location, setLocation] = useState(expense?.location ?? "");
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [loadingRate, setLoadingRate] = useState(false);
  const [rateSource, setRateSource] = useState<RateSource | "typed" | null>(expense ? "saved" : null);
  const [receipt, setReceipt] = useState(expense?.receipt_image ?? initialReceipt ?? "");
  const [viewReceipt, setViewReceipt] = useState(false);
  const { profile } = useProfile();
  const [paidByName, setPaidByName] = useState(expense ? expense.paid_by_name ?? "" : profile?.name ?? "");
  const [paidBy, setPaidBy] = useState(expense?.paid_by_participant_id ?? participants[0]?.id ?? "");
  const [splitType, setSplitType] = useState<SplitType>(expense?.split_type ?? "equal");
  const [customSplits, setCustomSplits] = useState<Record<string, string>>(() => Object.fromEntries(expenseSplits.map((split) => [split.participant_id, String(expense?.split_type === "percentage" && expense.amount_home ? Number(((split.amount_owed / expense.amount_home) * 100).toFixed(2)) : split.amount_owed)])));
  const [sharing, setSharing] = useState<string[]>(() => {
    const ids = new Set(participants.map((participant) => participant.id));
    const fromSplits = expenseSplits.filter((split) => split.amount_owed > 0 && ids.has(split.participant_id)).map((split) => split.participant_id);
    return fromSplits.length ? fromSplits : participants.map((participant) => participant.id);
  });
  const sharers = participants.filter((participant) => sharing.includes(participant.id));
  const leftOut = participants.filter((participant) => !sharing.includes(participant.id));
  const [customKind, setCustomKind] = useState<SplitType | null>(expense?.split_type && expense.split_type !== "equal" ? expense.split_type : null);
  function chooseSplitType(type: SplitType) {
    setSplitType(type);
    if (type !== "equal" && type !== customKind) { setCustomSplits({}); setCustomKind(type); }
  }
  const [saving, setSaving] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const amountHome = num(amountLocal) * num(rate);
  const isGroup = Boolean(trip.is_group && participants.length);
  const customTotal = sharers.reduce((sum, participant) => sum + (num(customSplits[participant.id] ?? "") || 0), 0);
  const expectedCustomTotal = splitType === "percentage" ? 100 : amountHome;
  const customValid = splitType === "equal" || Math.abs(customTotal - expectedCustomTotal) < 0.01;
  const problems = [
    !title.trim() && "add a title",
    !(num(amountLocal) > 0) && "enter an amount (for example 12.50)",
    !(num(rate) > 0) && `enter the exchange rate for ${localCurrency}`,
    !date && "pick a date",
    isGroup && !paidBy && "choose who paid",
    isGroup && !sharers.length && "tick at least one person in \"Split between\"",
    isGroup && !customValid && `make the split add up to ${splitType === "percentage" ? "100%" : money(amountHome || 0, trip.home_currency)}`,
  ].filter(Boolean) as string[];
  const valid = problems.length === 0;

  useEffect(() => {
    if (localCurrency === trip.home_currency) { setRate("1"); return; }
    if (expense && expense.local_currency === localCurrency) return;
    let cancelled = false;
    setRate(""); setRateSource(null); setLoadingRate(true);
    getRate(localCurrency, trip.home_currency, date).then((result) => {
      if (cancelled) return;
      setLoadingRate(false);
      if (result) { setRate(String(result.rate)); setRateSource(result.source); }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localCurrency, trip.home_currency]);

  useEffect(() => {
    if (splitType === "equal") return;
    if (!Object.keys(customSplits).length && sharers.length) {
      const equal = splitType === "percentage" ? 100 / sharers.length : amountHome / sharers.length;
      setCustomSplits(Object.fromEntries(sharers.map((participant) => [participant.id, String(Number(equal.toFixed(2)))])));
    }
  }, [amountHome, customSplits, sharers, splitType]);

  function toggleSharing(id: string) {
    setSharing((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]);
    setCustomSplits({});
    void haptic("light");
  }

  const rateHint = useMemo(() => `1 ${localCurrency} = ${rate || "—"} ${trip.home_currency}`, [localCurrency, rate, trip.home_currency]);
  const rateNote = loadingRate ? "Getting today's rate…"
    : rateSource === "live" ? "Central bank reference rate"
    : rateSource === "approx" ? "Approximate (offline): check your receipt or bank"
    : rateSource === "typed" ? "Your rate"
    : rateSource === "saved" ? "Saved rate"
    : localCurrency === trip.home_currency ? "Same currency" : "Enter the rate";

  async function fetchRate() {
    setLoadingRate(true);
    const result = await getRate(localCurrency, trip.home_currency, date, { refresh: true });
    setLoadingRate(false);
    if (!result) return notify("Couldn't get a rate for this currency. Enter it yourself.", "error");
    setRate(String(result.rate));
    setRateSource(result.source);
    notify(result.source === "live" ? "Up-to-date rate loaded." : "You're offline, so an approximate rate was filled in. Check it against your receipt.", result.source === "live" ? "success" : "error");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid) {
      setTriedSubmit(true);
      notify(`Almost there: ${problems[0]}.`, "error");
      return;
    }
    const now = new Date().toISOString();
    const data: Expense = {
      id: expense?.id ?? crypto.randomUUID(), trip_id: trip.id, title: title.trim(), category,
      amount_home: Number(amountHome.toFixed(4)), amount_local: num(amountLocal), local_currency: localCurrency,
      exchange_rate: num(rate), timestamp: expenseTimestamp(date, time), location: location.trim() || undefined,
      notes: notes.trim() || undefined, paid_by_participant_id: isGroup ? paidBy : undefined,
      paid_by_name: isGroup ? participants.find((p) => p.id === paidBy)?.name : paidByName.trim() || undefined,
      receipt_image: receipt || undefined,
      split_type: isGroup ? splitType : undefined, created_at: expense?.created_at ?? now, updated_at: now,
    };
    let splits: ExpenseSplit[] = [];
    if (isGroup && splitType === "equal") splits = equalSplit(data.amount_home, sharers);
    if (isGroup && splitType === "exact") splits = sharers.map((participant) => ({ id: crypto.randomUUID(), expense_id: data.id, participant_id: participant.id, amount_owed: num(customSplits[participant.id] ?? "") || 0 }));
    if (isGroup && splitType === "percentage") {
      splits = sharers.map((participant) => ({ id: crypto.randomUUID(), expense_id: data.id, participant_id: participant.id, amount_owed: Number((((num(customSplits[participant.id] ?? "") || 0) / 100) * data.amount_home).toFixed(2)) }));
      const roundedDifference = Number((data.amount_home - splits.reduce((sum, split) => sum + split.amount_owed, 0)).toFixed(2));
      if (splits.length) splits[splits.length - 1].amount_owed = Number((splits[splits.length - 1].amount_owed + roundedDifference).toFixed(2));
    }
    setSaving(true);
    try {
      await saveExpenseWithSplits(data, splits);
    } catch (error) {
      setSaving(false);
      console.error(error);
      return notify(receipt ? "Couldn't save — the bill photo may be too large for this device's storage. Try removing it." : "Couldn't save this expense. Please try again.", "error");
    }
    void haptic("success");
    notify(expense ? "Expense updated." : "Expense added.");
    onDone();
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <label className="field full"><span>Expense title</span><input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What did you spend on?" /></label>
      <section className="receipt-field">
        <div className="split-heading"><span><ReceiptText size={16} /> Bill photo <em>optional</em></span>{receipt && <small>Saved with this expense</small>}</div>
        {receipt ? (
          <div className="receipt-preview">
            <button type="button" className="receipt-thumb" onClick={() => setViewReceipt(true)} aria-label="View bill full size"><img src={receipt} alt="Bill" /><span><Maximize2 size={14} /></span></button>
            <div className="receipt-preview-actions">
              <ReceiptButtons onPick={setReceipt} onError={(message) => notify(message, "error")} compact />
              <button type="button" className="text-button danger-text" onClick={() => setReceipt("")}><Trash2 size={14} /> Remove photo</button>
            </div>
          </div>
        ) : <ReceiptButtons onPick={setReceipt} onError={(message) => notify(message, "error")} />}
      </section>
      {!isGroup && <label className="field full"><span><UserRound size={13} className="inline-icon" /> Paid by <em>optional</em></span><input value={paidByName} onChange={(event) => setPaidByName(event.target.value)} placeholder="Who paid this bill?" maxLength={60} /></label>}
      <fieldset className="category-picker"><legend>Category</legend><div>{categories.map((item) => { const meta = categoryMeta[item]; const Icon = meta.Icon; return <button type="button" key={item} className={category === item ? "selected" : ""} style={{ "--category": meta.color } as React.CSSProperties} onClick={() => setCategory(item)}><Icon size={18} /><span>{meta.shortLabel}</span></button>; })}</div></fieldset>
      <div className="form-grid">
        <label className="field"><span>Local amount</span><input type="text" inputMode="decimal" autoComplete="off" value={amountLocal} onChange={(event) => setAmountLocal(event.target.value)} placeholder="0.00" /></label>
        <label className="field"><span>Local currency</span><select value={localCurrency} onChange={(event) => setLocalCurrency(event.target.value)}>{currencies.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="field"><span>Exchange rate</span><input type="text" inputMode="decimal" autoComplete="off" value={rate} onChange={(event) => { setRate(event.target.value); setRateSource("typed"); }} placeholder="0.00" /></label>
        <div className="rate-card"><span>{rateHint}</span><button type="button" onClick={fetchRate} disabled={loadingRate || localCurrency === trip.home_currency}><RefreshCw size={14} className={loadingRate ? "spin" : ""} /> Update rate</button><small className={`rate-source ${rateSource === "approx" ? "warn" : ""}`}>{rateNote}</small></div>
      </div>
      <div className="conversion-preview"><span>Converted amount</span><strong>{money(Number.isFinite(amountHome) ? amountHome : 0, trip.home_currency)}</strong></div>
      {isGroup && (
        <section className="split-editor">
          <div className="split-heading"><span><Users size={16} /> Group split</span><small>{sharers.length === participants.length ? `${participants.length} people` : `${sharers.length} of ${participants.length} people`}</small></div>
          <label className="field full"><span>Paid by</span><select value={paidBy} onChange={(event) => setPaidBy(event.target.value)}>{participants.map((participant) => <option value={participant.id} key={participant.id}>{participant.name}</option>)}</select></label>
          <fieldset className="share-picker">
            <div className="share-picker-head">
              <legend>Who shared this bill?</legend>
              {leftOut.length > 0
                ? <button type="button" className="share-all" onClick={() => { setSharing(participants.map((participant) => participant.id)); setCustomSplits({}); }}>Everyone</button>
                : <span className="share-count">Everyone</span>}
            </div>
            <div className="share-people">{participants.map((participant, index) => {
              const on = sharing.includes(participant.id);
              const share = on && splitType === "equal" && sharers.length && amountHome > 0 ? money(amountHome / sharers.length, trip.home_currency) : "";
              return (
                <button type="button" key={participant.id} className={on ? "share-person on" : "share-person"} aria-pressed={on} onClick={() => toggleSharing(participant.id)} style={{ "--hue": `${(index * 67 + 340) % 360}` } as React.CSSProperties}>
                  <span className="share-avatar">{participant.name.trim().slice(0, 1).toUpperCase() || "?"}<i>{on ? <Check size={11} strokeWidth={3.5} /> : <X size={11} strokeWidth={3.5} />}</i></span>
                  <strong>{participant.name}</strong>
                  <small>{on ? share || "shares" : "skips"}</small>
                </button>
              );
            })}</div>
            <small className="share-note">{leftOut.length ? `${leftOut.map((participant) => participant.name).join(", ")} ${leftOut.length === 1 ? "isn't" : "aren't"} paying for this one.` : "Tap a person to leave them out."}</small>
          </fieldset>
          <div className="segmented-control" role="group" aria-label="Split type">
            <button type="button" className={splitType === "equal" ? "active" : ""} onClick={() => chooseSplitType("equal")}>Equally</button>
            <button type="button" className={splitType === "exact" ? "active" : ""} onClick={() => chooseSplitType("exact")}>Exact</button>
            <button type="button" className={splitType === "percentage" ? "active" : ""} onClick={() => chooseSplitType("percentage")}>Percent</button>
          </div>
          {splitType === "equal" ? <p className="equal-split-note">{sharers.length ? `Each of the ${sharers.length} ${sharers.length === 1 ? "person" : "people"} owes about ${money(amountHome / sharers.length || 0, trip.home_currency)}.` : "Tick at least one person above."}</p> : (
            <div className="custom-splits">
              {sharers.map((participant) => <label key={participant.id}><span className="person-avatar">{participant.name.slice(0, 1).toUpperCase()}</span><strong>{participant.name}</strong><div>{splitType === "exact" && <i>{trip.home_currency}</i>}<input type="text" inputMode="decimal" autoComplete="off" value={customSplits[participant.id] ?? ""} onChange={(event) => setCustomSplits((items) => ({ ...items, [participant.id]: event.target.value }))} aria-label={`${participant.name} ${splitType === "exact" ? "amount" : "percentage"}`} />{splitType === "percentage" && <i>%</i>}</div></label>)}
              <p className={customValid ? "split-total valid" : "split-total"}><span>Total</span><strong>{splitType === "percentage" ? `${customTotal.toFixed(2)}%` : money(customTotal, trip.home_currency)}</strong><small>needs {splitType === "percentage" ? "100%" : money(amountHome || 0, trip.home_currency)}</small></p>
            </div>
          )}
        </section>
      )}
      <div className="form-grid"><label className="field"><span>Date</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label><label className="field"><span>Time</span><input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label></div>
      <label className="field full"><span>Location <em>optional</em></span><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Hanoi, Vietnam" /></label>
      <label className="field full"><span>Notes <em>optional</em></span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="A useful detail to remember" rows={2} /></label>
      <ReceiptViewer src={viewReceipt ? receipt : undefined} title={title.trim() || "Bill"} onClose={() => setViewReceipt(false)} />
      {triedSubmit && !valid && <p className="form-problems" role="alert">To save, please {problems.join(", ")}.</p>}
      <div className="form-actions"><button type="button" className="button secondary" onClick={onCancel}>Cancel</button><button className={`button primary ${valid ? "" : "looks-incomplete"}`} disabled={saving}>{saving ? "Saving…" : expense ? "Save changes" : "Add expense"}</button></div>
    </form>
  );
}
