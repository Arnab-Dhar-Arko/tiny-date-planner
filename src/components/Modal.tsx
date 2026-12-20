import { AnimatePresence, motion, useDragControls, type PanInfo } from "framer-motion";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  wide?: boolean;
}

let openCount = 0;
/** Stop the page behind a sheet from scrolling (iPhone scrolls the page under fixed layers otherwise). */
function lockScroll() {
  if (openCount++ > 0) return;
  const y = window.scrollY;
  document.body.dataset.scrollY = String(y);
  Object.assign(document.body.style, { position: "fixed", top: `-${y}px`, left: "0", right: "0", overflow: "hidden" });
}
function unlockScroll() {
  if (--openCount > 0) return;
  const y = Number(document.body.dataset.scrollY ?? 0);
  Object.assign(document.body.style, { position: "", top: "", left: "", right: "", overflow: "" });
  window.scrollTo(0, y);
}

const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 600px)").matches;

export function Modal({ open, onClose, title, eyebrow, children, wide }: ModalProps) {
  const drag = useDragControls();
  const sheetRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    lockScroll();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => { unlockScroll(); window.removeEventListener("keydown", onKey); };
  }, [open]);

  // Swipe down on the handle or header to close (only when the sheet is scrolled to the top)
  const startDrag = (event: React.PointerEvent) => {
    if (!isPhone() || (sheetRef.current?.scrollTop ?? 0) > 0) return;
    if ((event.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    drag.start(event);
  };
  const endDrag = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 650) onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.section
            ref={sheetRef}
            className={`modal-sheet ${wide ? "modal-wide" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 60 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 80 }}
            transition={{ type: "spring", damping: 30, stiffness: 320 }}
            drag="y"
            dragListener={false}
            dragControls={drag}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={endDrag}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="sheet-grab" onPointerDown={startDrag}>
              <span className="sheet-handle" aria-hidden="true" />
              <div className="modal-heading">
                <div>
                  {eyebrow && <p className="eyebrow">{eyebrow}</p>}
                  <h2>{title}</h2>
                </div>
                <button className="icon-button" onClick={onClose} aria-label={`Close ${title}`}>
                  <X size={20} />
                </button>
              </div>
            </div>
            {children}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
