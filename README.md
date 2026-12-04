# ❄ WOS Battle Planner — SvS Command Center

A zero-build, mobile- and desktop-friendly web app for **Whiteout Survival** State vs. State (Sunfire Castle) battle coordination, ready for free hosting on **GitHub Pages**.

## Features
- **⚔ Captains & March Matrix:** Store rally captains with Attack/Garrison/Flex roles and march times to **Sunfire Castle** + all **4 Turrets (N, S, E, W)** (`42` or `1:05` format).
- **⏱ Multi-Rally Sync & Live Countdown:** Coordinate 2–4+ simultaneous (`0s`) or staggered (`+1s`, `+2s`) rallies, 3-2-1 audio beeps + optional voice callouts, exact UTC launch timestamps, counter-rally calculator, and one-click **Copy for Alliance Chat / Discord**.
- **🏰 Castle & Turret Control + 3-Hour Occupancy:** Diamond battlefield map for Sunfire Castle and all 4 Turrets, active Garrison Lead tracking, automatic 3-hour cumulative hold timer (Our State vs. Enemy State), and 6-hour SvS battle clock.
- **🛡 Squads, Joiner Hero Rules & Buff Timers:** Assign joiners to captains/garrison refill squads with built-in 1st-slot Hero rules (Jessie/Jasser/Seo-yoon vs. Patrick/Sergey/Ling Xue), troop ratio presets, and live 2-hour Pet / City / 30-min Minister / 3-min Turret Volley timers.
- **📋 Pre-Battle Alliance Check-In & Auto-Squad Optimizer:** Members submit their own FC level, Chief Gear, troop tier/counts, 1st-slot heroes, march capacity, and Castle march time ahead of battle (even in Read-Only Live Viewer Mode!). R4/R5s click **Auto-Assign Optimal Squads** to guarantee 4 top Hero Buff slots per rally first and balance troop composition & capacity across every captain.
- **🎯 Enemy Intel & Battle Report Tracker:** Log enemy rally leaders and garrison leads from live SvS battle reports (Atk/Def/Lethality/HP %, heroes, troop ratio, march time, threat level) with automatic tactical counter tips and one-click R4 Intel Brief copy.
- **📡 Live Shared Battle Rooms + Plan Sharing:**
  - **Live Shared Rooms (Optional free Firebase Realtime Database):** Everyone in your alliance opens one link (`?room=SVS412`) and watches the exact same live countdown with server clock-drift sync and a **Commander PIN** locking edits for viewers.
  - **Snapshot Share Link & JSON Backup:** Works with zero backend setup.

---

## 1. Host Free on GitHub Pages (2 Minutes)

1. Create a new **Public** repository on GitHub (e.g., `wos-battle-planner`).
2. Push this folder to your repository:
   ```bash
   git add .
   git commit -m "Initial WOS Battle Planner"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/wos-battle-planner.git
   git push -u origin main
   ```
3. In your GitHub repo, go to **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
5. Within ~1 minute your app will be live at:
   `https://YOUR-USERNAME.github.io/wos-battle-planner/`

---

## 2. Enable Live Shared Battle Rooms (Optional, Free, ~2 Minutes)

To have every alliance member see the **exact same live countdown** in real time:

1. Open [Firebase Console](https://console.firebase.google.com/) and create a free project (e.g. `wos-battle-planner`).
2. Go to **Build → Realtime Database → Create Database** and choose **Start in test mode** (or set rules to allow read/write on `rooms`).
3. Copy your Database URL (e.g. `https://wos-battle-planner-default-rtdb.firebaseio.com`).
4. Either:
   - Paste it directly into the **Live Room & Share** tab inside the app, **OR**
   - Paste it into `js/firebase-config.js` (`window.WOS_FIREBASE_URL = '...';`) and push to GitHub so your alliance links stay short (`?room=SVS412`).
5. Click **Start / Join as Commander**, set an optional **Commander PIN** for your R4/R5s, and click **Copy Alliance Link** to post in Discord or Alliance Chat!
