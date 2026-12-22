/** Single source for the privacy policy: shown in the app and published as privacy.html for the Play Store. */
export const APP_NAME = "TravelTab";
export const CONTACT_EMAIL = "arnab20.dhar@gmail.com";
export const POLICY_UPDATED = "22 December 2026";

export const POLICY: { heading: string; body: string[] }[] = [
  { heading: "The short version", body: [
    "TravelTab keeps your trips, expenses, bill photos and account on your own phone. We don't run servers that collect your data, we don't show ads, and we don't track you.",
  ] },
  { heading: "What the app stores, and where", body: [
    "Your account: your name, email address, and your password, PIN and recovery code in scrambled (hashed) form. They are stored only on this phone and are used only to open the app or to let you back in if you forget your password or PIN.",
    "Your trips: budgets, expenses, notes, places, the names of people you travel with, and bill photos you add. They are stored only on this phone, in the app's private storage.",
    "Settings such as dark mode are stored on this phone.",
  ] },
  { heading: "What leaves your phone", body: [
    "Your trips and account never leave your phone unless you choose to send them. When you use Share, Email the trip, or save a PDF, spreadsheet or backup, the file goes to the app or person you pick, and that app's own privacy policy applies.",
    "Exchange rates: when you add an expense in another currency, TravelTab asks the free Frankfurter service (frankfurter.dev, which publishes European Central Bank and other central bank reference rates) for the rate between the two currencies on that date. Only the two currency codes and the date are sent, never your name, email, amounts or trips. Like any website, the service can see your device's internet address when it answers.",
    "TravelTab does not use analytics, advertising IDs, crash reporters or any third-party tracking.",
  ] },
  { heading: "Camera and photos", body: [
    "The camera and photo picker are used only when you tap Camera or Gallery to add a bill photo. Photos are shrunk and saved with that expense on your phone.",
  ] },
  { heading: "Children", body: [
    "TravelTab is not directed at children under 13 and does not knowingly collect information from them.",
  ] },
  { heading: "Deleting your data", body: [
    "In the app: Settings › Account › Delete account. This permanently deletes your account and every trip, expense and photo from this phone.",
    "Uninstalling TravelTab also deletes all of its data from the phone. Because we hold no copy, there is nothing on our side to delete; if you have questions, email us.",
  ] },
  { heading: "Changes", body: [
    "If this policy changes, the new version will be shown in the app and on this page, with a new date.",
  ] },
  { heading: "Contact", body: [
    `Questions or requests: ${CONTACT_EMAIL}`,
  ] },
];
