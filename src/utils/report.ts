import { categoryMeta } from "../data/categories";
import { categories, type Category, type Expense, type ExpenseSplit, type Participant, type Transfer, type Trip } from "../types";
import { calculateBalances, simplifyDebts, type ParticipantBalance, type SettlementSuggestion } from "./group";
import { localMoney, money } from "./format";

export interface TripReport {
  trip: Trip;
  expenses: Expense[]; // oldest first
  participants: Participant[];
  splits: ExpenseSplit[];
  total: number;
  days: number;
  dailyAverage: number;
  byCategory: { category: Category; label: string; total: number; share: number }[];
  balances: ParticipantBalance[];
  settlements: SettlementSuggestion[];
  payer: (expense: Expense) => string;
  /** names of people who did not share this bill */
  leftOut: (expense: Expense) => string;
  generatedAt: Date;
}

export function buildReport(trip: Trip, expenses: Expense[], participants: Participant[], splits: ExpenseSplit[], transfers: Transfer[]): TripReport {
  const sorted = [...expenses].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const total = sorted.reduce((sum, e) => sum + e.amount_home, 0);
  const start = new Date(`${trip.start_date}T00:00:00`);
  const end = new Date(`${trip.end_date}T23:59:59`);
  const days = Math.max(1, Math.ceil((Math.min(Date.now(), end.getTime()) - start.getTime()) / 86_400_000));
  const byCategory = categories
    .map((category) => ({ category, label: categoryMeta[category].label, total: sorted.filter((e) => e.category === category).reduce((s, e) => s + e.amount_home, 0), share: 0 }))
    .filter((row) => row.total > 0)
    .map((row) => ({ ...row, share: total ? row.total / total : 0 }))
    .sort((a, b) => b.total - a.total);
  const names = new Map(participants.map((p) => [p.id, p.name]));
  const isGroup = Boolean(trip.is_group && participants.length);
  const balances = isGroup ? calculateBalances(participants, sorted, splits, transfers) : [];
  return {
    trip, expenses: sorted, participants, splits, total, days, dailyAverage: total / days, byCategory,
    balances, settlements: isGroup ? simplifyDebts(balances) : [],
    payer: (e) => (e.paid_by_participant_id && names.get(e.paid_by_participant_id)) || e.paid_by_name || "",
    leftOut: (e) => {
      if (!isGroup || participants.length < 2) return "";
      const ids = new Set(splits.filter((s) => s.expense_id === e.id && s.amount_owed > 0).map((s) => s.participant_id));
      if (!ids.size) return "";
      const out = participants.filter((p) => !ids.has(p.id)).map((p) => p.name);
      return out.length && out.length < participants.length ? `not for ${out.join(", ")}` : "";
    },
    generatedAt: new Date(),
  };
}

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(iso));
const range = (trip: Trip) => `${day(`${trip.start_date}T12:00:00`)} – ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${trip.end_date}T12:00:00`))}`;

const csvCell = (value: unknown) => {
  const text = value === undefined || value === null ? "" : String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Opens cleanly in Excel, Numbers and Google Sheets. */
export function expensesCsv(r: TripReport) {
  const cur = r.trip.home_currency;
  const people = r.balances.length ? r.participants : [];
  const header = ["Date", "Time", "Title", "Category", "Location", "Paid by", "Amount (local)", "Local currency", "Exchange rate", `Amount (${cur})`, ...(people.length ? ["Split", ...people.map((p) => `${p.name}'s share (${cur})`)] : []), "Notes", "Bill photo"];
  const rows = r.expenses.map((e) => {
    const d = new Date(e.timestamp);
    const shares = people.map((p) => r.splits.find((s) => s.expense_id === e.id && s.participant_id === p.id)?.amount_owed ?? 0);
    return [
      d.toLocaleDateString("en-CA"), d.toTimeString().slice(0, 5), e.title, categoryMeta[e.category].label, e.location ?? "", r.payer(e),
      e.amount_local, e.local_currency, e.exchange_rate, e.amount_home.toFixed(2),
      ...(people.length ? [e.split_type ?? "equal", ...shares.map((v) => v.toFixed(2))] : []),
      e.notes ?? "", e.receipt_image ? "yes" : "",
    ];
  });
  rows.push([], ["", "", "Total", "", "", "", "", "", "", r.total.toFixed(2)]);
  return "﻿" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/** A tidy statement with totals, every expense, who owes whom, and the bill photos. */
export async function tripPdf(r: TripReport): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const accent: [number, number, number] = [200, 0, 83];
  const cur = r.trip.home_currency;
  // jsPDF's built-in fonts have no € or other symbols outside Latin-1: write codes instead
  const m = (v: number) => `${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
  const safe = (text: string) => text.replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, "...").normalize("NFC").replace(/[^\x20-\x7E -ÿ]/g, (c) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, "?"));

  doc.setFillColor(...accent);
  doc.rect(0, 0, W, 6, "F");
  doc.setFont("helvetica", "bold").setFontSize(24).setTextColor(20);
  doc.text(safe(r.trip.name), 40, 56);
  doc.setFont("helvetica", "normal").setFontSize(11).setTextColor(110);
  doc.text(safe(`${range(r.trip)}  ·  Trip statement  ·  Generated ${r.generatedAt.toLocaleDateString("en-GB")}`), 40, 76);

  const stats: [string, string][] = [
    ["Total spent", m(r.total)],
    ["Budget", m(r.trip.total_budget)],
    ["Used", `${r.trip.total_budget ? Math.round((r.total / r.trip.total_budget) * 100) : 0}%`],
    ["Daily average", m(r.dailyAverage)],
  ];
  const boxW = (W - 80 - 30) / 4;
  stats.forEach(([label, value], i) => {
    const x = 40 + i * (boxW + 10);
    doc.setFillColor(246, 244, 250).roundedRect(x, 94, boxW, 54, 6, 6, "F");
    doc.setFontSize(8.5).setTextColor(120).text(label.toUpperCase(), x + 10, 112);
    doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(20).text(value, x + 10, 134);
    doc.setFont("helvetica", "normal");
  });

  let y = 172;
  const heading = (text: string) => {
    if (y > H - 120) { doc.addPage(); y = 50; }
    doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(...accent).text(text, 40, y);
    doc.setFont("helvetica", "normal");
    y += 8;
  };
  const table = (head: string[], body: (string | number)[][], opts: Record<string, unknown> = {}) => {
    autoTable(doc, {
      startY: y, head: [head], body: body.map((row) => row.map((cell) => safe(String(cell)))), margin: { left: 40, right: 40 },
      styles: { fontSize: 9, cellPadding: 5, textColor: 30 }, headStyles: { fillColor: [40, 38, 48], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 247, 251] }, ...opts,
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24;
  };

  if (r.balances.length) {
    heading("Settle up");
    table(["Who", "Pays", "Amount"], r.settlements.length ? r.settlements.map((s) => [s.from.name, s.to.name, m(s.amount)]) : [["Everyone is settled up", "", ""]], { columnStyles: { 2: { halign: "right", fontStyle: "bold" } } });
    heading("Who paid what");
    table(["Person", "Paid", "Share", "Balance"], r.balances.map((b) => [b.participant.name, m(b.paid), m(b.owed), b.net > 0.009 ? `gets back ${m(b.net)}` : b.net < -0.009 ? `owes ${m(-b.net)}` : "all square"]), { columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } } });
  }
  if (r.byCategory.length) {
    heading("By category");
    table(["Category", "Spent", "Share"], r.byCategory.map((row) => [row.label, m(row.total), `${Math.round(row.share * 100)}%`]), { columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } } });
  }
  heading(`All expenses (${r.expenses.length})`);
  table(["Date", "Expense", "Category", "Paid by", "Place", "Local", cur],
    r.expenses.map((e) => [day(e.timestamp), e.title + (r.leftOut(e) ? ` (${r.leftOut(e)})` : "") + (e.receipt_image ? " *" : ""), categoryMeta[e.category].shortLabel, r.payer(e), e.location ?? "", e.local_currency !== cur ? `${e.amount_local} ${e.local_currency}` : "", m(e.amount_home)]).concat([["", "Total", "", "", "", "", m(r.total)]]),
    { columnStyles: { 5: { halign: "right" }, 6: { halign: "right", fontStyle: "bold" } }, didParseCell: (data: { row: { index: number }; cell: { styles: { fontStyle: string; fillColor: number[] } } }) => { if (data.row.index === r.expenses.length) { data.cell.styles.fontStyle = "bold"; data.cell.styles.fillColor = [236, 233, 243]; } } });

  const withPhotos = r.expenses.filter((e) => e.receipt_image);
  if (withPhotos.length) {
    doc.setFontSize(8.5).setTextColor(120).text("* bill photo attached at the end of this statement", 40, y - 12);
    for (const e of withPhotos) {
      doc.addPage();
      doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(20).text(safe(e.title), 40, 50);
      doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(110).text(safe(`${day(e.timestamp)} · ${m(e.amount_home)}${r.payer(e) ? ` · paid by ${r.payer(e)}` : ""}`), 40, 68);
      try {
        const props = doc.getImageProperties(e.receipt_image!);
        const maxW = W - 80, maxH = H - 130;
        const scale = Math.min(maxW / props.width, maxH / props.height, 1.5);
        doc.addImage(e.receipt_image!, "JPEG", 40, 86, props.width * scale, props.height * scale);
      } catch {
        doc.text("(This photo couldn't be added.)", 40, 100);
      }
    }
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8).setTextColor(150).text(`TravelTab · ${safe(r.trip.name)} · page ${i} of ${pages}`, 40, H - 24);
  }
  return doc.output("blob");
}

export const fileSafe = (name: string) => name.replace(/[^\p{L}\p{N} _.-]+/gu, "").trim().replace(/\s+/g, " ") || "trip";

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** One self-contained web page (opens in any browser, no app or account) with the whole trip. */
export function tripPageHtml(r: TripReport) {
  const cur = r.trip.home_currency;
  const m = (v: number) => esc(money(v, cur));
  const used = r.trip.total_budget ? Math.min(100, Math.round((r.total / r.trip.total_budget) * 100)) : 0;
  const people = r.balances.length > 0;
  const stamp = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(r.generatedAt);
  const settle = people ? `
  <section><h2>Settle up</h2>${r.settlements.length ? r.settlements.map((s) => `
    <div class="row pay"><span><b>${esc(s.from.name)}</b> pays <b>${esc(s.to.name)}</b></span><strong>${m(s.amount)}</strong></div>`).join("") : `<p class="muted">Everyone is settled up.</p>`}
  </section>
  <section><h2>Who paid what</h2>${r.balances.map((b) => `
    <div class="row"><span><b>${esc(b.participant.name)}</b><small>paid ${m(b.paid)} · share ${m(b.owed)}</small></span><strong class="${b.net > 0.009 ? "plus" : b.net < -0.009 ? "minus" : ""}">${b.net > 0.009 ? `gets back ${m(b.net)}` : b.net < -0.009 ? `owes ${m(-b.net)}` : "all square"}</strong></div>`).join("")}
  </section>` : "";
  const cats = r.byCategory.length ? `
  <section><h2>By category</h2>${r.byCategory.map((c) => `
    <div class="cat"><span>${esc(c.label)}</span><i><em style="width:${(c.share * 100).toFixed(1)}%;background:${categoryMeta[c.category].color}"></em></i><strong>${m(c.total)}</strong></div>`).join("")}
  </section>` : "";
  const list = r.expenses.length ? r.expenses.slice().reverse().map((e) => {
    const extra = [r.payer(e) && `paid by ${r.payer(e)}`, r.leftOut(e), e.location, categoryMeta[e.category].label].filter(Boolean).map(esc).join(" · ");
    const local = e.local_currency !== cur ? `<small>${esc(localMoney(e.amount_local, e.local_currency))}</small>` : "";
    const photo = e.receipt_image && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(e.receipt_image) ? `<details><summary>Bill photo</summary><img src="${e.receipt_image}" alt="Bill for ${esc(e.title)}"></details>` : "";
    return `
    <article><div class="row"><span><small>${esc(day(e.timestamp))}</small><b>${esc(e.title)}</b><small>${extra}</small></span><strong>${m(e.amount_home)}${local}</strong></div>${e.notes ? `<p class="note">${esc(e.notes)}</p>` : ""}${photo}</article>`;
  }).join("") : `<p class="muted">No expenses yet.</p>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(r.trip.name)} · trip expenses</title>
<style>
:root{color-scheme:light dark;--bg:#f4f3f8;--card:#fff;--ink:#1d1c22;--muted:#75747f;--line:#e7e5ee;--accent:#c80053}
@media(prefers-color-scheme:dark){:root{--bg:#17161b;--card:#222128;--ink:#f1f0f5;--muted:#a6a4b0;--line:#34323c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:680px;margin:0 auto;padding:20px 16px 40px}header{padding:8px 4px 16px}header p{margin:0;color:var(--accent);font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
h1{margin:4px 0 2px;font-size:34px;line-height:1.1;letter-spacing:-.03em}h2{margin:0 0 10px;font-size:18px}.muted,small{color:var(--muted)}
.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:14px}.stats>div{padding:14px;background:var(--card);border:1px solid var(--line);border-radius:16px}
.stats small{display:block;font-size:13px}.stats .k{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}.stats b{font-size:22px}
.bar{height:8px;margin-top:8px;background:var(--line);border-radius:9px;overflow:hidden}.bar em{display:block;height:100%;background:var(--accent)}
section{margin-bottom:14px;padding:16px;background:var(--card);border:1px solid var(--line);border-radius:18px}
.row{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:8px 0}.row+.row,article+article{border-top:1px solid var(--line)}
.row span{display:grid;min-width:0}.row strong{display:grid;flex:none;text-align:right}.row small{font-size:13px}
.pay span{display:block}.pay strong{color:var(--accent);font-size:18px}.plus{color:#11865d}.minus{color:#d03a2f}
.cat{display:grid;grid-template-columns:minmax(0,9em) 1fr auto;gap:10px;align-items:center;padding:6px 0;font-size:14px}.cat i{height:8px;background:var(--line);border-radius:9px;overflow:hidden}.cat em{display:block;height:100%}
article{padding:2px 0}.note{margin:0 0 8px;font-size:14px;color:var(--muted)}
details{margin:0 0 10px}summary{cursor:pointer;color:var(--accent);font-size:14px;font-weight:700}details img{display:block;max-width:100%;margin-top:8px;border-radius:10px;border:1px solid var(--line)}
footer{color:var(--muted);font-size:13px;text-align:center}
</style></head><body><main>
<header><p>Trip expenses</p><h1>${esc(r.trip.name)}</h1><span class="muted">${esc(range(r.trip))} · ${r.expenses.length} expense${r.expenses.length === 1 ? "" : "s"}</span></header>
<div class="stats">
  <div><small class="k">Total spent</small><b>${m(r.total)}</b><div class="bar"><em style="width:${used}%"></em></div><small>${used}% of ${m(r.trip.total_budget)}</small></div>
  <div><small class="k">Daily average</small><b>${m(r.dailyAverage)}</b><small>over ${r.days} day${r.days === 1 ? "" : "s"}</small></div>
</div>${settle}${cats}
<section><h2>All expenses</h2>${list}
</section>
<footer>Snapshot from ${esc(stamp)} · made with TravelTab</footer>
</main></body></html>`;
}
