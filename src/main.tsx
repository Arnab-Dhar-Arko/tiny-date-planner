import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { LockGate } from "./lock/LockGate";
import { registerServiceWorker } from "./pwa";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LockGate>
      <App />
    </LockGate>
  </StrictMode>,
);

registerServiceWorker();
