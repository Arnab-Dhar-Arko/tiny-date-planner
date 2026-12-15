import { Check, Copy, FileSpreadsheet, FileText, Globe, Loader2, Mail, Paperclip, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { db } from "../db/database";
import { copyText, saveFile } from "../sync/downloads";
import { isNativeApp } from "../native";
import type { Expense, ExpenseSplit, Participant, Transfer, Trip } from "../types";
import { money } from "../utils/format";
import { buildReport, expensesCsv, fileSafe, tripPageHtml, tripPdf, type TripReport } from "../utils/report";

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

function emailBody(r: TripReport, attachment: "page" | "pdf") {
  const m = (v: number) => money(v, r.trip.home_currency);
  const lines = [
    "Hi!",
    "",
    `Here's where we are with ${r.trip.name}:`,
    `• Total spent: ${m(r.total)} of ${m(r.trip.total_budget)}`,
    `• ${r.expenses.length} expense${r.expenses.length === 1 ? "" : "s"} so far`,
  ];
  if (r.balances.length) {
    lines.push("", "To settle up:");
    if (r.settlements.length) r.settlements.forEach((s) => lines.push(`• ${s.from.name} pays ${s.to.name} ${m(s.amount)}`));
    else lines.push("• Everyone is settled up");
  }
  lines.push("", attachment === "page"
    ? "The attached trip page has every expense, who paid and the bill photos. Open it in any web browser."
    : "The attached PDF has every expense, who paid and the bill photos.");
  return lines.join("\n");
}

export function ShareSheet({ trip, expenses, participants, splits, transfers, notify }: {
  trip: Trip;
  expenses: Expense[];
  participants: Participant[];
  splits: ExpenseSplit[];
  transfers: Transfer[];
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const [draft, setDraft] = useState("");
  const [format, setFormat] = useState<"page" | "pdf">("page");
  const [busy, setBusy] = useState<"" | "page" | "pdf" | "csv">("");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState("");
  const emails = trip.share_emails ?? [];
  const native = isNativeApp();
  const report = useMemo(() => buildReport(trip, expenses, participants, splits, transfers), [trip, expenses, participants, splits, transfers]);
  const base = `${fileSafe(trip.name)} ${new Date().toLocaleDateString("en-CA")}`;
  const subject = `${trip.name} — trip expenses`;
  const body = emailBody(report, format);
  const mailto = `mailto:${emails.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  const saveEmails = (list: string[]) => db.trips.update(trip.id, { share_emails: list, updated_at: new Date().toISOString() });
  function addEmails(text: string) {
    const found = text.split(/[\s,;]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
    const bad = found.filter((item) => !EMAIL.test(item));
    const good = found.filter((item) => EMAIL.test(item) && !emails.includes(item));
    if (good.length) void saveEmails([...emails, ...good]);
    setDraft(bad.join(" "));
    if (bad.length) notify(`"${bad[0]}" doesn't look like an email address.`, "error");
  }

  async function makeFile(kind: "page" | "pdf" | "csv") {
    setBusy(kind);
    try {
      const text = { title: subject, body };
      const result = kind === "page" ? await saveFile(`${base}.html`, tripPageHtml(report), text)
        : kind === "pdf" ? await saveFile(`${base}.pdf`, await tripPdf(report), text)
        : await saveFile(`${base}.csv`, expensesCsv(report));
      notify(result.message, result.ok ? "success" : "error");
      if (result.ok && kind === format) setSaved(true);
    } catch (error) {
      console.error(error);
      notify("The file couldn't be created.", "error");
    } finally {
      setBusy("");
    }
  }
  async function copy(what: "emails" | "message") {
    const ok = await copyText(what === "emails" ? emails.join(", ") : `${subject}\n\n${body}`);
    setCopied(ok ? what : "");
    notify(ok ? (what === "emails" ? "Addresses copied." : "Message copied.") : "Couldn't copy.", ok ? "success" : "error");
    if (ok) setTimeout(() => setCopied(""), 2000);
  }

  return (
    <div className="share-sheet">
      <section className="share-block">
        <div className="share-block-head">
          <span className="share-icon"><Mail size={18} /></span>
          <div><strong>Email the trip to your group</strong><small>They open it on any phone or computer — no app or account needed</small></div>
        </div>

        <div className="invite-steps">
          <div className="invite-step">
            <span className="step-num">1</span>
            <div>
              <strong>Who gets it</strong>
              <div className="email-chips">
                {emails.map((email) => (
                  <span key={email} className="email-chip">{email}<button onClick={() => saveEmails(emails.filter((item) => item !== email))} aria-label={`Remove ${email}`}><X size={12} /></button></span>
                ))}
              </div>
              <form className="email-add" onSubmit={(event) => { event.preventDefault(); addEmails(draft); }}>
                <input type="email" inputMode="email" autoComplete="email" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => draft.trim() && addEmails(draft)} placeholder="friend@email.com" aria-label="Add email address" />
                <button className="button secondary small" type="submit" disabled={!draft.trim()}><Plus size={15} /> Add</button>
              </form>
              <p>Saved with this trip, so next time it's one tap.</p>
            </div>
          </div>

          <div className="invite-step">
            <span className="step-num">2</span>
            <div>
              <strong>{native ? "Send the file" : "Save the attachment"}</strong>
              <div className="segmented-control format-pick" role="group" aria-label="Attachment type">
                <button type="button" className={format === "page" ? "active" : ""} onClick={() => { setFormat("page"); setSaved(false); }}><Globe size={14} /> Trip page</button>
                <button type="button" className={format === "pdf" ? "active" : ""} onClick={() => { setFormat("pdf"); setSaved(false); }}><FileText size={14} /> PDF</button>
              </div>
              <p>{format === "page" ? "A web page with every expense, balances and bill photos. Opens in any browser." : "A printable statement with every expense and the bill photos."}</p>
              {native && <p>Pick your email app in the share menu — the file and message are already attached. Use "Copy addresses" below to paste the recipients.</p>}
              <button className="button secondary invite-copy" onClick={() => makeFile(format)} disabled={Boolean(busy)}>
                {busy === format ? <><Loader2 size={16} className="spin" /> Preparing…</> : saved ? <><Check size={16} /> Saved — save again</> : <><Paperclip size={16} /> {native ? "Share" : "Save"} {format === "page" ? "trip page" : "PDF"}</>}
              </button>
            </div>
          </div>

          <div className="invite-step">
            <span className="step-num">3</span>
            <div>
              <strong>Send the email</strong>
              <p>Your email app opens with the addresses, subject and message filled in. Attach the file you just saved and press send.</p>
              <a className={`button primary invite-copy ${emails.length ? "" : "is-disabled"}`} href={emails.length ? mailto : undefined} aria-disabled={!emails.length} onClick={(event) => { if (!emails.length) { event.preventDefault(); notify("Add at least one email address first.", "error"); } }}>
                <Mail size={17} /> Open email
              </a>
              <div className="email-fallback">
                <span>Email app didn't open?</span>
                <button onClick={() => copy("emails")} disabled={!emails.length}>{copied === "emails" ? <Check size={13} /> : <Copy size={13} />} Copy addresses</button>
                <button onClick={() => copy("message")}>{copied === "message" ? <Check size={13} /> : <Copy size={13} />} Copy message</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="share-block">
        <div className="share-block-head">
          <span className="share-icon"><FileSpreadsheet size={18} /></span>
          <div><strong>Spreadsheet</strong><small>Every expense with each person's share — opens in Excel or Google Sheets</small></div>
        </div>
        <button className="report-button" onClick={() => makeFile("csv")} disabled={Boolean(busy)}>
          {busy === "csv" ? <Loader2 size={20} className="spin" /> : <FileSpreadsheet size={20} />}
          <span><strong>Save spreadsheet (CSV)</strong><small>Good for your own records</small></span>
        </button>
      </section>
    </div>
  );
}
