# Glass Finance V5

Premium personal finance app for Android. React + TypeScript + Capacitor + Kotlin, in new clean repo.

- Package: `com.samiulla.glassfinance` · Version: 5.0 · Currency: INR (₹, Indian formatting, integer paise)
- Features: Liquid Glass design, floating morphing bottom nav, dashboard, transactions (income/expense/transfer/refund/buy/sell), accounts, Automatic Tracking (NotificationListener for Paytm/GPay/PhonePe/BHIM/Amazon Pay + bank SMS where permitted + CSV import + diagnostics), Investment portfolio with automatic NSE/BSE refresh, Budgets, Analytics+Reports (CSV/JSON/PDF), Goals, Bills/Recurring, Net Worth, Assistant (stored data only), Backup/Restore, PIN lock, market/heatmaps, auto-categorisation.

## Market data (honest limits)

- Provider: Yahoo Finance free keyless via native Kotlin plugin (no API key in frontend). Quotes are typically delayed ~15 min — shown as **Delayed**, with last-updated timestamp. Free quotes are **not** exchange-authorised real-time NSE/BSE data. Paid real-time feeds need your own API key — integrate via native plugin, never in web code.
- On failure/offline/rate-limit (429/403/404), app keeps cached price and labels it **Cached**, manual override always available. Never fabricated.
- Mutual fund NAV: enter scheme + units + avg NAV; earliest version uses avg NAV as current until AMFI feed is connected. Gold: estimated, manual price as source.

## Tracking (honest limits)

Notification-based tracking is not guaranteed for every payment. Statuses Verified/Provisional/Pending/Failed/Reversed/Refunded/Unknown. Never collects UPI PINs, OTPs or passwords.

## Build

```bash
pnpm install
pnpm test
pnpm build
pnpm exec cap sync android
cd android && ./gradlew assembleDebug
```

Env: `GF_VERSION_CODE`, `GF_VERSION_NAME`. Debug-signed with committed debug keystore (same key across builds keeps data on update). No release secrets in repo — set `GF_KEYSTORE_PATH` etc. for release signing. See `.github/workflows/android.yml`.
