# Trip Companion (beta)

A phone web app for travelling with a day-by-day plan. It shows:

- **Where you are.** It uses the phone's location and recognises when you are at a stop in the plan.
- **The next stop.** It shows how to get there on foot, by taxi or car, and by metro where there is one, with an estimated time for each and a recommended choice.
- **Whether you are on time.** It shows when to leave for the next stop, or how far behind you are.
- **What to skip when you are late.** Every stop has a priority (P1, P2, P3). The app suggests skipping P3 stops first, then P2, and says which stops to keep short.

It also has a day-by-day plan with Done and Skip, a before-you-go checklist, a card that shows the destination address to a taxi driver, and a test drive mode that shows what the app would say at any moment of the trip.

## Privacy

- **Location.** It is used only on the phone, while the app is open. It is never sent anywhere.
- **Trips.** Each trip is published as an encrypted file in `trips/` (AES-256-GCM, with the key derived from a passcode using PBKDF2-SHA256). Without the passcode the file cannot be read, even though this repository is public.
- **Ticks and settings.** These are stored only on the phone. Each phone keeps its own.
- **Tracking.** The app has no analytics, advertising or tracking code.

## Install on a phone

1. Open the site in Safari on iPhone, or Chrome on Android.
2. Add it to your Home Screen:
   - On iPhone, tap **Share**, then **Add to Home Screen**.
   - On Android, open the menu and tap **Install app**.
3. Open it from the Home Screen, enter the trip passcode, and allow location **While Using the App**.

Once a trip is unlocked, the app works offline.

## How travel times are estimated

Times are estimated from straight-line distance:

- **Walking.** The straight-line distance is increased by 30% to allow for the route. The walking pace can be set in Settings, and is slower for steep climbs.
- **Taxi.** City speeds plus a few minutes to get a car.
- **Metro.** Approximate, in Madrid and Barcelona only.

Tap **Go** to open Apple Maps or Google Maps with live directions.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The app |
| `sw.js` | Offline cache |
| `manifest.webmanifest`, `icons/` | Home Screen install |
| `trips/*.enc.json` | Encrypted trips |
| `privacy.html` | Privacy notice |
