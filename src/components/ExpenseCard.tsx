import { animate, motion, useMotionValue, type PanInfo } from "framer-motion";
import { MoreHorizontal, Pencil, ReceiptText, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { categoryMeta } from "../data/categories";
import { haptic } from "../native";
import type { Expense, Trip } from "../types";
import { localMoney, money } from "../utils/format";
import { ReceiptViewer } from "./ReceiptViewer";

const OPEN_X = -152;

export function ExpenseCard({ expense, trip, shareNote, onEdit, onDelete }: { expense: Expense; trip: Trip; shareNote?: string; onEdit: () => void; onDelete: () => void }) {
  const [actions, setActions] = useState(false);
  const [viewReceipt, setViewReceipt] = useState(false);
  const [swiped, setSwiped] = useState(false);
  const x = useMotionValue(0);
  const dragged = useRef(false);
  const meta = categoryMeta[expense.category];
  const Icon = meta.Icon;

  const snap = (open: boolean) => { setSwiped(open); void animate(x, open ? OPEN_X : 0, { type: "spring", stiffness: 420, damping: 38 }); };
  // close an open row when another one is swiped or the page scrolls
  useEffect(() => {
    if (!swiped) return;
    const close = (event: Event) => { if (!(event.target as HTMLElement | null)?.closest?.(`[data-expense="${expense.id}"]`)) snap(false); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("scroll", close, true); };
  }, [swiped]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDragEnd = (_: unknown, info: PanInfo) => {
    const open = info.offset.x < -60 || info.velocity.x < -500 ? true : info.offset.x > 40 ? false : swiped;
    if (open && !swiped) { void haptic("light"); try { localStorage.setItem("traveltab-swipe-tip", "seen"); } catch { /* ignore */ } }
    snap(open);
    window.setTimeout(() => { dragged.current = false; }, 50);
  };

  return (
    <motion.article
      layout
      data-expense={expense.id}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -50, height: 0 }}
      className={`expense-card ${actions ? "actions-open" : ""}`}
    >
      <div className="swipe-wrap">
        <div className="swipe-actions" aria-hidden={!swiped}>
          <button className="swipe-edit" onClick={() => { snap(false); onEdit(); }} tabIndex={swiped ? 0 : -1}><Pencil size={18} /><span>Edit</span></button>
          <button className="swipe-delete" onClick={() => { snap(false); void haptic("medium"); onDelete(); }} tabIndex={swiped ? 0 : -1}><Trash2 size={18} /><span>Delete</span></button>
        </div>
        <motion.div
          className="expense-row"
          style={{ x }}
          drag="x"
          dragDirectionLock
          dragConstraints={{ left: OPEN_X, right: 0 }}
          dragElastic={{ left: 0.15, right: 0.05 }}
          dragMomentum={false}
          onDragStart={() => { dragged.current = true; setActions(false); }}
          onDragEnd={onDragEnd}
        >
          <button className="expense-main" onClick={() => { if (dragged.current) return; if (swiped) { snap(false); return; } onEdit(); }} aria-label={`Edit ${expense.title}`}>
            <span className="category-orb" style={{ background: meta.color }}><Icon size={20} /></span>
            <span className="expense-copy">
              <strong>{expense.title}</strong>
              <small>{meta.shortLabel}{expense.paid_by_name ? ` · Paid by ${expense.paid_by_name}` : ""}{expense.location ? ` · ${expense.location}` : ""}</small>{shareNote && <small className="share-tag">{shareNote}</small>}
            </span>
            <span className="expense-amount">
              <strong>{money(expense.amount_home, trip.home_currency)}</strong>
              <small>{localMoney(expense.amount_local, expense.local_currency)}</small>
            </span>
          </button>
          {expense.receipt_image && <button className="card-receipt" onClick={() => !dragged.current && setViewReceipt(true)} aria-label={`View bill for ${expense.title}`}><img src={expense.receipt_image} alt="" draggable={false} /></button>}
          <button className="more-button" onClick={() => setActions((value) => !value)} aria-label={`Actions for ${expense.title}`}><MoreHorizontal size={18} /></button>
        </motion.div>
      </div>
      {actions && (
        <div className="expense-actions">
          <button onClick={() => { setActions(false); onEdit(); }}><Pencil size={14} /> Edit</button>
          {expense.receipt_image && <button onClick={() => { setActions(false); setViewReceipt(true); }}><ReceiptText size={14} /> View bill</button>}
          <button className="danger" onClick={() => { setActions(false); onDelete(); }}><Trash2 size={14} /> Delete</button>
        </div>
      )}
      <ReceiptViewer src={viewReceipt ? expense.receipt_image : undefined} title={expense.title} onClose={() => setViewReceipt(false)} />
    </motion.article>
  );
}
