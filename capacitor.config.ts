import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.arnabdhar.traveltab",
  appName: "TravelTab",
  webDir: "dist",
  android: {
    allowMixedContent: false,
    backgroundColor: "#f4f3f8",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      launchAutoHide: true,
      backgroundColor: "#c80053",
      androidScaleType: "CENTER_INSIDE",
      showSpinner: false,
    },
    StatusBar: {
      backgroundColor: "#f4f3f8",
      style: "LIGHT",
      overlaysWebView: false,
    },
  },
};

export default config;
