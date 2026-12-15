import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { qrcode } from "vite-plugin-qrcode";

// `npm run phone`: serves TravelTab on your Wi-Fi over https and prints a QR code to scan with your phone.
// (https is needed on the phone for passwords, PIN and the camera to work.)
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === "phone" ? [basicSsl({ name: "traveltab" }), qrcode()] : [])],
  server: { port: 3000 },
  preview: { port: 3000 },
}));
