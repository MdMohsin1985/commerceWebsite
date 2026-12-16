# Android App (Capacitor) — Architecture, Tools, Setup & Install Guide

This folder contains the native **Android** project (`com.mohsin.commerce`, app name **`CommerceStore`**) powered by **Capacitor 9**. It packages the shared React + Vite storefront (`../src/`) into an installable Android `.apk` with native Android bridges for Razorpay Checkout and saving PDF invoices to the phone's `Downloads` folder.

---

## 1. Purpose

- Provide a native Android shopping app using the **exact same React UI and backend REST API** as the Vercel web app, avoiding duplicate frontend codebases.
- Switch Razorpay checkout to the **native Android Razorpay SDK** (`capacitor-razorpay`) inside the APK while retaining `window.Razorpay` on web browsers.
- Save generated PDF invoices directly into Android's public **`Downloads`** folder (`Download/invoice-<ORDER_NUMBER>.pdf`) via `MediaStore.Downloads` so files are immediately visible in the phone's File Manager.
- Display a mobile-friendly sticky **Proceed to Buy** bar at the bottom of the storefront catalog **only inside the Android app**, scrolling straight down to Checkout.

---

## 2. How It Connects With Existing Code

### Shared Frontend & Web Assets
- **`../src/` (React + Vite):** All screens (`App.jsx`, `AccountPages.jsx`, `AdminDashboard.jsx`, `AuthPage.jsx`, `ProductDescription.jsx`, `App.css`) are shared between web and Android.
- **`../vite.config.js` (`base: './'`):** Ensures built asset paths inside `../dist/` resolve cleanly when loaded locally inside Android's WebView.
- **`../capacitor.config.json`:** Configures `appId: "com.mohsin.commerce"`, `appName: "CommerceStore"`, and `webDir: "dist"`. Running `npx cap sync android` copies `../dist/` into `app/src/main/assets/public/` and updates Capacitor plugin bindings.

### Android-Specific Bridges & Code Dependencies
1. **Dual-Mode Razorpay Checkout:**
   - **[`../src/utils/razorpayCheckout.js`](../src/utils/razorpayCheckout.js)** + **[`../src/App.jsx`](../src/App.jsx)**: Checks `Capacitor.isNativePlatform()`. On Android it calls `Checkout.open(options)` from `capacitor-razorpay`; on web browsers it uses `window.Razorpay`. Both paths call the same backend endpoints: `POST /api/orders/create`, `POST /api/orders/verify-payment`, and `POST /api/orders/:orderNumber/cancel`.
   - **[`app/src/main/java/com/mohsin/commerce/MainActivity.java`](app/src/main/java/com/mohsin/commerce/MainActivity.java)**: Registers `Checkout.class` before `super.onCreate(savedInstanceState)`.
2. **Native Downloads Folder PDF Invoice Saver:**
   - **[`../src/utils/format.js`](../src/utils/format.js)** (`downloadOrderInvoice`): Fetches `/api/orders/:orderNumber/invoice` from `VITE_API_BASE_URL`. On native Android, converts the PDF blob to base64 and calls `InvoiceDownloader.savePdf({ filename, base64 })`; on web browsers, triggers a `blob:` `<a download>` link.
   - **[`app/src/main/java/com/mohsin/commerce/InvoiceDownloaderPlugin.java`](app/src/main/java/com/mohsin/commerce/InvoiceDownloaderPlugin.java)**: Custom Capacitor plugin registered in `MainActivity.java`. Uses `MediaStore.Downloads` (Android 10+ / API 29+) with zero storage permission prompts, or `getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)` + `FileProvider` (`app/src/main/res/xml/file_paths.xml`) on Android 8–9, then opens `Intent.ACTION_VIEW` (`application/pdf`) if a PDF viewer is installed.
3. **Android-Only UI Enhancement:**
   - **[`../src/App.jsx`](../src/App.jsx)** (`isAndroidApp = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'`): Renders the sticky `.android-proceed-bar` (**Proceed to Buy**, enabled when cart count > 0) that smooth-scrolls to the Checkout form at the bottom.
4. **Backend Dependency (`../.env` / Render):**
   - **[`../.env.production`](../.env.production)** configures `VITE_API_BASE_URL=https://fitness-ggcr.onrender.com` so production/APK builds talk directly to the live Render backend (`backend/src/server.js`), Neon PostgreSQL, Redis, Razorpay, Cloudinary, and Brevo.

---

## 3. Required Tools & SDK Setup

### Versions Used in This Project
- **Node.js** (v18+ / v20+ LTS) & **npm**
- **Java Development Kit (JDK):** Java **21+** (`capacitor.build.gradle` targets `JavaVersion.VERSION_21`; verified building with JDK `26.0.1`). Ensure `JAVA_HOME` points to your JDK installation.
- **Android Studio & Android SDK:**
  - `minSdkVersion`: **26** (Android 8.0)
  - `compileSdkVersion` / `targetSdkVersion`: **37** (`variables.gradle`)
  - Install via **Android Studio -> SDK Manager**:
    - Android SDK Platform (API 37)
    - Android SDK Build-Tools
    - Android SDK Platform-Tools (`adb`)
    - Android Emulator *(if testing on a virtual device instead of a physical phone)*
- **Gradle & Android Gradle Plugin (managed by wrapper):**
  - Gradle **`9.8.2`** (`gradle/wrapper/gradle-wrapper.properties`)
  - Android Gradle Plugin **`9.4.1`** (`build.gradle`)
- **Capacitor & NPM Dependencies (`../package.json`):**
  - `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` (`^9.2.0`)
  - `capacitor-razorpay` (`^1.3.0`)
  - `patch-package` (`^8.0.1`, `"postinstall": "patch-package"`)

### Environment Variables Setup (Windows PowerShell Example)
1. Set `JAVA_HOME` (e.g., `C:\Program Files\Java\jdk-21` or `jdk-26.0.1`) and `ANDROID_HOME` (e.g., `%LOCALAPPDATA%\Android\Sdk`), and add `%ANDROID_HOME%\platform-tools` to `PATH`.
2. Ensure `frontend/android/local.properties` (auto-created by Android Studio, gitignored) points to your SDK if `ANDROID_HOME` isn't set globally:
   ```properties
   sdk.dir=C\:\\Users\\YOUR_USER\\AppData\\Local\\Android\\Sdk
   ```
3. Configure **`frontend/.env.production`** (or `frontend/.env` for local backend testing):
   ```env
   VITE_API_BASE_URL=https://fitness-ggcr.onrender.com
   ```
   > **Tip for testing against a local backend on a physical phone:** Replace `localhost` with your PC's Wi-Fi IPv4 address (e.g., `http://192.168.1.10:5000`), or use `http://10.0.2.2:5000` inside the Android Studio Emulator.

---

## 4. Setup & Build Commands

### Step 1: Install NPM Dependencies
```powershell
cd frontend
npm install
```

### Step 2: Capacitor 9 Compatibility Patch for `capacitor-razorpay@1.3.0`
`capacitor-razorpay@1.3.0` ships with Capacitor 2's removed `@NativePlugin` import/annotation in `frontend/node_modules/capacitor-razorpay/android/src/main/java/com/ionicframework/capacitor/Checkout.java`.

If `frontend/patches/capacitor-razorpay+1.3.0.patch` is not yet generated after a fresh `npm install`, update `Checkout.java` to use `@CapacitorPlugin`:
```java
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(
        name = "Checkout",
        requestCodes = {com.razorpay.Checkout.RZP_REQUEST_CODE}
)
public class Checkout extends Plugin {
```
And save the patch once from an online terminal so `"postinstall": "patch-package"` reapplies it automatically on future `npm install` runs:
```powershell
cd frontend
npx patch-package capacitor-razorpay
```

### Step 3: Build Web Bundle & Sync to Android
Whenever you modify files in `frontend/src/` or `frontend/.env.production`:
```powershell
cd frontend
npm run lint
npm run build
npx cap sync android
```

### Step 4: Compile & Build the Debug `.apk`
```powershell
cd frontend\android
.\gradlew.bat compileDebugJavaWithJavac
.\gradlew.bat assembleDebug
```
The installable debug-signed APK is written to:
```text
frontend\android\app\build\outputs\apk\debug\app-debug.apk
```

*(Note: `assembleRelease` produces an unsigned APK unless you configure a release `signingConfig` keystore in `app/build.gradle`.)*

---

## 5. Installing on a Mobile Phone or Emulator

### Method A — Transfer to Phone Without a USB Cable (Wi-Fi Download, Fastest)
1. Serve the `debug` output folder from your PC over local Wi-Fi:
   ```powershell
   npx serve frontend\android\app\build\outputs\apk\debug
   ```
   *(or `python -m http.server 8080 -d frontend\android\app\build\outputs\apk\debug`)*
2. Find your PC's local IPv4 address (`ipconfig`), open `http://<YOUR-PC-IP>:<PORT>/app-debug.apk` in Chrome on your phone (on the same Wi-Fi), download the file, and tap it to install *(allow **Install unknown apps** if Android prompts)*.

### Method B — Transfer Without a Cable via Cloud / Messaging
Upload `frontend\android\app\build\outputs\apk\debug\app-debug.apk` to **Google Drive**, **WhatsApp Web** (message yourself), **Telegram**, or email, open it on your phone, and tap **Install**.

### Method C — Wireless ADB (No Cable, Command-Line Install)
1. Enable **Settings -> Developer options -> Wireless debugging** on your Android phone.
2. Pair once and install over Wi-Fi:
   ```powershell
   adb pair <PHONE-IP>:<PAIR-PORT>
   adb connect <PHONE-IP>:<DEBUG-PORT>
   adb install -r frontend\android\app\build\outputs\apk\debug\app-debug.apk
   ```

### Method D — USB Cable + `adb`
Enable **USB debugging** on your phone, connect via USB, and run:
```powershell
adb devices
adb install -r frontend\android\app\build\outputs\apk\debug\app-debug.apk
```

### Method E — Android Studio Emulator (AVD)
1. Open the project in Android Studio from `frontend/`:
   ```powershell
   npx cap open android
   ```
2. Wait for Gradle Sync to finish, select an Android Virtual Device (API 26+, e.g. Pixel with API 34/35/37) in the top device dropdown, and click **Run (`Shift+F10`)** — or start an emulator and run `adb install -r frontend\android\app\build\outputs\apk\debug\app-debug.apk`.

---

## 6. Key Native Files & Troubleshooting

```text
frontend/android/
├── build.gradle                                            # AGP 9.4.1 & repositories
├── variables.gradle                                        # minSdk 26, compileSdk 37, targetSdk 37
├── gradle/wrapper/gradle-wrapper.properties                # Gradle 9.8.2
└── app/
    ├── build.gradle                                        # App ID com.mohsin.commerce, dependencies
    ├── capacitor.build.gradle                              # Generated plugin dependencies & Java 21
    └── src/main/
        ├── AndroidManifest.xml                             # INTERNET permission & FileProvider
        ├── res/xml/file_paths.xml                          # FileProvider paths (external/cache)
        └── java/com/mohsin/commerce/
            ├── MainActivity.java                           # Registers Checkout & InvoiceDownloaderPlugin
            └── InvoiceDownloaderPlugin.java                # Saves invoice PDFs into Android Downloads
```

- **`error: cannot find symbol class NativePlugin` during Gradle build:** Apply the `@CapacitorPlugin` patch to `capacitor-razorpay` (`Checkout.java`) described in Step 2 above.
- **Blank white screen on app launch:** Verify `base: './'` is present in `frontend/vite.config.js` and re-run `npm run build && npx cap sync android`.
- **Downloaded invoice not visible in phone File Manager:** Verify `InvoiceDownloaderPlugin.class` is registered **before** `super.onCreate(savedInstanceState)` in `MainActivity.java` and rebuild/reinstall the APK.
- **Backend changes not reflected in APK:** `frontend/.env.production` points to `https://fitness-ggcr.onrender.com`, so backend updates must be committed and pushed to Render before testing from the APK.
