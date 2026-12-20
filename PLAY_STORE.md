# Publishing TravelTab on Google Play

TravelTab's Android app lives in `android/` (Capacitor 9, package `com.arnabdhar.traveltab`, targets Android API 37 — Google Play requires API 36+ for new apps). The web code in `src/` is the app; Capacitor packages it as a native Android app.

---

## 1. Build the app on your computer (Windows)

You need: **Node.js 24** (`winget install OpenJS.NodeJS.LTS`, then reopen PowerShell; `node -v` should say v24 or later) and **Android Studio** (latest).

```powershell
cd $HOME\Dev\tiny-date-planner
npm ci
npm run build:android        # builds the web app and copies it into android/
npx cap open android         # opens the project in Android Studio
```

First open: let Android Studio finish "Gradle sync" (it downloads the Android SDK pieces it needs).

**Try it on your phone:** plug in your Android phone with USB debugging on, pick it at the top of Android Studio and press ▶ Run.

Each time you change the web code, run `npm run build:android` again before building.

## 2. Create your upload key (once — keep it forever)

Android Studio › **Build › Generate Signed App Bundle or APK… › Android App Bundle › Create new…**

- Key store path: somewhere safe *outside* the project, e.g. `C:\Users\arnab\keys\traveltab-upload.jks`
- Choose strong passwords, alias `traveltab`, validity 25+ years

**Back up the .jks file and both passwords** (password manager + a USB stick). If you lose them you can ask Google to reset the upload key, but it takes days.

Optional, for command-line builds: create `android/keystore.properties` (it is git-ignored):

```properties
storeFile=C:/Users/arnab/keys/traveltab-upload.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=traveltab
keyPassword=YOUR_KEY_PASSWORD
```

## 3. Build the release bundle (.aab)

Android Studio › **Build › Generate Signed App Bundle or APK… › Android App Bundle**, choose your key, build variant **release**.
Result: `android/app/release/app-release.aab` — this is the file you upload.

For every new version, raise `versionCode` (1 → 2 → 3…) and `versionName` in `android/app/build.gradle`.

## 4. Put the privacy policy online

Google needs public links. Push this repo to GitHub and enable Pages (repo **Settings › Pages › Source: GitHub Actions**). The workflow in `.github/workflows/pages.yml` publishes:

- Privacy policy: `https://arnab-dhar-arko.github.io/tiny-date-planner/privacy.html`
- Account deletion: `https://arnab-dhar-arko.github.io/tiny-date-planner/delete-account.html`
- The installable web version of the app at the same address

## 5. Play Console

1. Create a developer account at play.google.com/console (one-time US$25, identity verification).
2. **Create app**: name *TravelTab*, default language English, App, Free.
3. **Main store listing**: copy text from `store/store-listing.md`; upload `store/app-icon-512.png`, `store/feature-graphic.png` and the 8 images in `store/screenshots/`.
4. **App content** — answers for TravelTab:

| Section | Answer |
|---|---|
| Privacy policy | the privacy.html link above |
| App access | "All functionality is available without special access." Users create an account inside the app; it's stored on the device, so no login details are needed. |
| Ads | No, the app does not contain ads |
| Content rating | Questionnaire category **Utility / productivity**; answer **No** to everything (no violence, user interaction, sharing location, purchases, gambling). Expected rating: Everyone / PEGI 3 |
| Target audience | 18 and over (or 13+). Not designed for children |
| News app | No |
| Data safety | see below |
| Government app | No |
| Financial features | None of these (it only records spending; no banking, payments, loans or crypto) |
| Health | No |
| Account deletion | Yes, users can create an account. In-app path: Settings › Account › Delete account. Web link: delete-account.html above |

### Data safety form

TravelTab keeps everything on the device and sends nothing to a server, so under Google's definitions it **collects no data** and **shares no data**.

- Does your app collect or share any of the required user data types? **No**
- (If Play Console still asks:) Is all data encrypted in transit? *Not applicable — no data is transmitted.*
- Do you provide a way for users to request that their data is deleted? **Yes** (in-app and by uninstalling)

Exchange rates: the app asks api.frankfurter.dev for the rate between two currencies (only the currency codes and date are sent, over HTTPS). That is not user data, and the app doesn't collect or use the internet address that any web request carries, so it doesn't change the answers above.

Why "No" is correct: Google counts data as *collected* only when it is sent off the device. TravelTab's name, email, photos and trips stay on the phone; when a user chooses to email or share a file, that is the user's own action through another app.

## 6. Testing before you can go public (new personal accounts)

If your developer account is a **personal** account created after 13 Nov 2023, Google requires a **closed test with at least 12 testers who stay opted in for 14 days in a row** before you can apply for production.

1. Testing › **Closed testing** › Create track › upload the .aab › add testers (an email list or Google Group of 12–20 friends).
2. Share the opt-in link; everyone must install and stay opted in for 14 days. Ask them to really use it (add a trip, an expense, a bill photo).
3. After 14 days: **Apply for production** and answer Google's questions about the test (what testers did, what you fixed).
4. Then **Production › Create new release** › upload the .aab › roll out. First review usually takes a few days.

Use **Internal testing** (up to 100 testers, no review) for quick checks of each build — it does not count toward the 14 days.

## 7. Pre-launch checklist

- [ ] App opens, create account, PIN, add trip, add expense with camera photo, edit, delete
- [ ] Group trip: split equally / exact / percent, balances, record a payment
- [ ] Map, search, stats, dark mode
- [ ] Send to group: trip page and PDF share sheet opens Gmail with the file attached
- [ ] Settings: change password, change PIN, lock, export backup (share sheet), import backup, delete account
- [ ] Android back button: closes dialogs, returns to Entries, then leaves the app
- [ ] Turn on airplane mode: app still opens and works
- [ ] Rotate phone / large font size in Android settings: nothing cut off
- [ ] versionCode raised, release .aab signed with your upload key
