import { AnimatePresence, motion } from "framer-motion";
import { Download, X } from "lucide-react";

export function ReceiptViewer({ src, title, onClose }: { src?: string; title: string; onClose: () => void }) {
  return (
    <AnimatePresence>
      {src && (
        <motion.div className="receipt-viewer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} role="dialog" aria-label={`Bill for ${title}`}>
          <div className="receipt-viewer-bar" onClick={(event) => event.stopPropagation()}>
            <strong>{title}</strong>
            <a className="icon-button" href={src} download={`${title.replace(/[^\w\- ]+/g, "").trim() || "bill"}.jpg`} aria-label="Download bill"><Download size={18} /></a>
            <button className="icon-button" onClick={onClose} aria-label="Close bill"><X size={20} /></button>
          </div>
          <motion.img src={src} alt={`Bill for ${title}`} initial={{ scale: 0.96 }} animate={{ scale: 1 }} onClick={(event) => event.stopPropagation()} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
