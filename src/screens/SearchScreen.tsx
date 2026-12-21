import { motion } from "framer-motion";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { ExpenseCard } from "../components/ExpenseCard";
import { categoryMeta, currencies } from "../data/categories";
import { categories, type Category, type Expense, type Participant, type Trip } from "../types";
import { money } from "../utils/format";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function SearchScreen({ trip, expenses, shareNotes = {}, participants = [], onEdit, onDelete }: {
  trip: Trip;
  expenses: Expense[];
  shareNotes?: Record<string, string>;
  participants?: Participant[];
  onEdit: (expense: Expense) => void;
  onDelete: (expense: Expense) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [currency, setCurrency] = useState("all");
  const [after, setAfter] = useState("");
  const [before, setBefore] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Ctrl+K / ⌘K (or "/") jumps to the search box
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") || (event.key === "/" && !typing)) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const names = useMemo(() => Object.fromEntries(participants.map((p) => [p.id, p.name])), [participants]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const results = useMemo(() => expenses.filter((expense) => {
    const meta = categoryMeta[expense.category];
    const payer = expense.paid_by_name ?? (expense.paid_by_participant_id ? names[expense.paid_by_participant_id] : "") ?? "";
    const amounts = [expense.amount_home, expense.amount_local].flatMap((value) => [String(value), value.toFixed(2), value.toFixed(2).replace(".", ",")]);
    const haystack = [expense.title, expense.category, meta.label, meta.shortLabel, expense.local_currency, expense.location, expense.notes, payer, ...amounts]
      .filter(Boolean).join(" ").toLowerCase();
    const day = expense.timestamp.slice(0, 10);
    return words.every((word) => haystack.includes(word))
      && (category === "all" || expense.category === category)
      && (currency === "all" || expense.local_currency === currency)
      && (!after || day >= after)
      && (!before || day <= before);
  }), [after, before, category, currency, expenses, names, words.join(" ")]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtering = words.length > 0 || category !== "all" || currency !== "all" || after || before;
  const clear = () => { setQuery(""); setCategory("all"); setCurrency("all"); setAfter(""); setBefore(""); };
  const total = results.reduce((sum, expense) => sum + expense.amount_home, 0);
  const datesBackwards = Boolean(after && before && after > before);

  return (
    <motion.div className="screen" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="page-heading"><p className="eyebrow">Find anything</p><h1>Search entries</h1><p>Search by title, place, notes, who paid or amount.</p></div>
      <section className="search-panel">
        <label className="search-input">
          <Search size={19} />
          <input ref={inputRef} type="search" enterKeyHint="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. pizza, Levi, Sami, 32.50" aria-label="Search expenses" />
          {query ? <button type="button" className="search-clear" onClick={() => { setQuery(""); inputRef.current?.focus(); }} aria-label="Clear search"><X size={16} /></button> : <kbd>{isMac ? "⌘" : "Ctrl"} K</kbd>}
        </label>
        <div className="search-filters">
          <label className="filter-field"><span>Category</span><select value={category} onChange={(event) => setCategory(event.target.value as Category | "all")}><option value="all">All categories</option>{categories.map((item) => <option value={item} key={item}>{categoryMeta[item].label}</option>)}</select></label>
          <label className="filter-field"><span>Currency</span><select value={currency} onChange={(event) => setCurrency(event.target.value)}><option value="all">All currencies</option>{currencies.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="filter-field"><span>From</span><input type="date" value={after} max={before || undefined} onChange={(event) => setAfter(event.target.value)} /></label>
          <label className="filter-field"><span>To</span><input type="date" value={before} min={after || undefined} onChange={(event) => setBefore(event.target.value)} /></label>
        </div>
        {datesBackwards && <p className="filter-warning">"From" is after "To", so nothing can match. Swap the dates.</p>}
        {filtering && <button className="button secondary small clear-filters" onClick={clear}><X size={14} /> Clear search &amp; filters</button>}
      </section>
      <div className="result-heading"><strong>{results.length} result{results.length === 1 ? "" : "s"}{results.length > 0 && <> · {money(total, trip.home_currency)}</>}</strong><span>Newest first</span></div>
      <div className="search-results">
        {results.length ? results.map((expense) => <ExpenseCard key={expense.id} expense={expense} trip={trip} shareNote={shareNotes[expense.id]} onEdit={() => onEdit(expense)} onDelete={() => onDelete(expense)} />) : <EmptyState title={expenses.length ? "Nothing found" : "No expenses yet"} text={expenses.length ? "Try a broader search or clear the active filters." : "Add an expense on the Entries screen and it will show up here."} />}
      </div>
    </motion.div>
  );
}
