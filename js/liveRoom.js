/* =========================================================
   WOS Battle Planner — Step 5: Live Shared Battle Rooms
   (Firebase Realtime Database + Snapshot Links + JSON Backup)
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const { utils, store } = WOS;

  const DB_PREF_KEY = 'wos_battle_planner_fb_url_v1';
  const CLIENT_ID = utils.uid('client');

  const els = {};
  let fbApp = null;
  let fbDb = null;
  let stateRef = null;
  let checkinsRef = null;
  let metaRef = null;
  let presenceRef = null;
  let presenceCountRef = null;
  let offsetRef = null;

  let session = {
    connected: false,
    connecting: false,
    dbUrl: '',
    roomCode: '',
    role: 'local', // 'local' | 'commander' | 'viewer'
    onlineCount: 0,
    clockOffsetMs: 0,
    roomPinHash: null,
    lastPushedAt: 0
  };

  let pushTimer = null;

  /* ---------- Helpers ---------- */
  function normalizeRoomCode(raw) {
    return String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 24);
  }

  function normalizeDbUrl(raw) {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)$/i.test(trimmed)) {
      return '';
    }
    return trimmed;
  }

  function simplePinHash(pin) {
    const str = String(pin || '').trim();
    if (!str) return '';
    // Lightweight deterministic hash (not for high-security secrets—just accidental-click guard)
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `p_${(h >>> 0).toString(36)}`;
  }

  function getSavedDbUrl() {
    if (global.WOS_FIREBASE_URL && normalizeDbUrl(global.WOS_FIREBASE_URL)) {
      return normalizeDbUrl(global.WOS_FIREBASE_URL);
    }
    try {
      return normalizeDbUrl(global.localStorage.getItem(DB_PREF_KEY) || '');
    } catch (_) {
      return '';
    }
  }

  function saveDbUrl(url) {
    try {
      if (url) global.localStorage.setItem(DB_PREF_KEY, url);
    } catch (_) {}
  }

  function encodePlanBase64(obj) {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodePlanBase64(b64) {
    const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function copyToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => WOS.ui.showToast(successMsg),
        () => fallbackCopy(text, successMsg)
      );
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      WOS.ui.showToast(successMsg);
    } catch (_) {
      WOS.ui.showToast('Could not copy automatically.');
    }
    document.body.removeChild(ta);
  }

  /* ---------- Role & Viewer Lock Management ---------- */
  function applyRoleToDom() {
    const isViewer = session.connected && session.role === 'viewer';
    document.body.classList.toggle('viewer-mode', isViewer);

    // Update top header status pill
    if (els.roomStatusBadge) {
      if (session.connected) {
        const roleTag = session.role === 'commander' ? 'Commander' : 'Viewer';
        els.roomStatusBadge.className = 'status-pill status-live';
        els.roomStatusBadge.innerHTML = `<span class="pulse-dot"></span> LIVE · ${utils.escapeHtml(session.roomCode)} (${roleTag}) · ${session.onlineCount} online`;
      } else if (session.connecting) {
        els.roomStatusBadge.className = 'status-pill status-local';
        els.roomStatusBadge.innerHTML = `<span class="pulse-dot"></span> Connecting...`;
      } else {
        els.roomStatusBadge.className = 'status-pill status-local';
        els.roomStatusBadge.innerHTML = `<span class="pulse-dot"></span> Local Mode`;
      }
    }

    // Persistent viewer banner
    if (els.viewerBanner) {
      if (isViewer) {
        els.viewerBanner.classList.remove('hidden');
        els.viewerBannerText.textContent = `Alliance Member Mode — Synced live to "${session.roomCode}" (${session.onlineCount} online). Submit your heroes & troops in Check-In; rally/map controls are R4/R5 only.`;
      } else {
        els.viewerBanner.classList.add('hidden');
      }
    }
  }

  /* ---------- Firebase Connection ---------- */
  function disconnectRoom(silent = false) {
    clearTimeout(pushTimer);
    try {
      if (stateRef) stateRef.off();
      if (checkinsRef) checkinsRef.off();
      if (metaRef) metaRef.off();
      if (presenceCountRef) presenceCountRef.off();
      if (offsetRef) offsetRef.off();
      if (presenceRef) presenceRef.remove().catch(() => {});
    } catch (_) {}

    stateRef = null;
    checkinsRef = null;
    metaRef = null;
    presenceRef = null;
    presenceCountRef = null;
    offsetRef = null;

    session = {
      connected: false,
      connecting: false,
      dbUrl: session.dbUrl,
      roomCode: '',
      role: 'local',
      onlineCount: 0,
      clockOffsetMs: 0,
      roomPinHash: null,
      lastPushedAt: 0
    };

    store.setServerTimeOffset(0);
    applyRoleToDom();
    renderPanel();
    if (!silent) WOS.ui.showToast('Disconnected from Live Room (back in Local Mode)');
  }

  function pushStateToFirebase(state) {
    if (!session.connected || session.role !== 'commander' || !stateRef) return;
    const payload = JSON.parse(JSON.stringify(state));
    payload.meta = payload.meta || {};
    payload.meta.lastWriterId = CLIENT_ID;
    payload.meta.updatedAt = store.getServerNow();
    session.lastPushedAt = payload.meta.updatedAt;

    stateRef.set(payload).catch((err) => {
      console.error('Firebase write error:', err);
      WOS.ui.showToast('Sync write failed — check Firebase Realtime Database rules.');
    });
  }

  function schedulePush(state) {
    if (!session.connected || session.role !== 'commander') return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => pushStateToFirebase(state), 60);
  }

  function connectToRoom({ dbUrl, roomCode, pin, mode }) {
    if (!global.firebase || !global.firebase.database) {
      WOS.ui.showToast('Firebase SDK not loaded (check internet connection).');
      return;
    }

    const cleanUrl = normalizeDbUrl(dbUrl);
    const cleanRoom = normalizeRoomCode(roomCode);
    if (!cleanUrl) {
      WOS.ui.showToast('Enter a valid Firebase Realtime Database URL (https://...firebaseio.com or ...firebasedatabase.app).');
      return;
    }
    if (!cleanRoom) {
      WOS.ui.showToast('Enter a Room Code (letters/numbers, e.g. SVS412).');
      return;
    }

    disconnectRoom(true);
    saveDbUrl(cleanUrl);
    session.connecting = true;
    session.dbUrl = cleanUrl;
    session.roomCode = cleanRoom;
    applyRoleToDom();
    renderPanel();

    try {
      const appName = `wos_${cleanUrl.replace(/[^a-z0-9]/gi, '').slice(0, 24)}`;
      fbApp = (global.firebase.apps || []).find((a) => a.name === appName) ||
        global.firebase.initializeApp({ databaseURL: cleanUrl }, appName);
      fbDb = fbApp.database();
    } catch (err) {
      session.connecting = false;
      applyRoleToDom();
      renderPanel();
      WOS.ui.showToast(`Could not initialize Firebase: ${err.message}`);
      return;
    }

    const roomRoot = fbDb.ref(`rooms/${cleanRoom}`);
    metaRef = roomRoot.child('meta');
    stateRef = roomRoot.child('state');
    checkinsRef = roomRoot.child('checkins');
    presenceCountRef = roomRoot.child('presence');
    presenceRef = presenceCountRef.child(CLIENT_ID);
    offsetRef = fbDb.ref('.info/serverTimeOffset');

    // 1. Server Clock-Drift Sync
    offsetRef.on('value', (snap) => {
      const offset = Number(snap.val()) || 0;
      session.clockOffsetMs = offset;
      store.setServerTimeOffset(offset);
      renderPanel();
    });

    // 2. Check existing room meta to determine Commander vs Viewer access
    metaRef.once('value').then(
      (snap) => {
        const existingMeta = snap.val();
        const enteredHash = simplePinHash(pin);

        if (!existingMeta) {
          // Brand new room!
          if (mode === 'viewer') {
            WOS.ui.showToast(`Room "${cleanRoom}" does not exist yet — waiting for Commander...`);
            session.role = 'viewer';
          } else {
            const newMeta = {
              createdAt: Date.now(),
              pinHash: enteredHash || ''
            };
            metaRef.set(newMeta).catch(() => {});
            session.roomPinHash = newMeta.pinHash;
            session.role = 'commander';
          }
        } else {
          session.roomPinHash = existingMeta.pinHash || '';
          if (mode === 'viewer') {
            session.role = 'viewer';
          } else if (!session.roomPinHash || enteredHash === session.roomPinHash) {
            session.role = 'commander';
          } else {
            session.role = 'viewer';
            WOS.ui.showToast('Incorrect Commander PIN — joined in Read-Only Viewer Mode.');
          }
        }

        session.connected = true;
        session.connecting = false;

        // 3. Register live presence
        presenceRef.onDisconnect().remove();
        presenceRef.set({ joinedAt: Date.now(), role: session.role }).catch(() => {});
        presenceCountRef.on('value', (pSnap) => {
          const val = pSnap.val();
          session.onlineCount = val ? Object.keys(val).length : 1;
          applyRoleToDom();
          renderPanel();
        });

        // 4. Subscribe to live shared state
        let initialCheckDone = false;
        stateRef.on('value', (sSnap) => {
          const remoteVal = sSnap.val();
          if (!remoteVal) {
            if (!initialCheckDone && session.role === 'commander') {
              // Seed newly created room with commander's current local plan
              pushStateToFirebase(store.getState());
            }
            initialCheckDone = true;
            return;
          }
          initialCheckDone = true;

          // Skip echo of our own write
          if (
            remoteVal.meta &&
            remoteVal.meta.lastWriterId === CLIENT_ID &&
            remoteVal.meta.updatedAt === session.lastPushedAt
          ) {
            return;
          }

          // Preserve live checkins node (managed separately so Viewers can self-submit without race conditions)
          const currentCheckins = store.getState().checkins || [];
          remoteVal.checkins = currentCheckins;
          store.replaceState(remoteVal, 'remote');
        });

        // 4b. Subscribe to live self-submitted Pre-Battle Check-Ins (separate node so Viewers can submit!)
        let checkinsSeeded = false;
        checkinsRef.on('value', (cSnap) => {
          const val = cSnap.val();
          if (!val) {
            if (!checkinsSeeded && session.role === 'commander') {
              const localCheckins = store.getState().checkins || [];
              if (localCheckins.length > 0) {
                const mapObj = {};
                localCheckins.forEach((c) => { mapObj[c.id] = c; });
                checkinsRef.set(mapObj).catch(() => {});
              }
            }
            checkinsSeeded = true;
            return;
          }
          checkinsSeeded = true;
          const list = Object.values(val).filter(Boolean);
          store.update((s) => {
            s.checkins = list;
          }, 'remote');
        });

        // Keep room meta synced in case PIN updates
        metaRef.on('value', (mSnap) => {
          const m = mSnap.val();
          if (m) session.roomPinHash = m.pinHash || '';
        });

        applyRoleToDom();
        renderPanel();
        WOS.ui.showToast(
          session.role === 'commander'
            ? `Live Room "${cleanRoom}" active (Commander Mode)`
            : `Joined Live Room "${cleanRoom}" (Viewer Mode)`
        );
      },
      (err) => {
        console.error('Firebase connect error:', err);
        session.connecting = false;
        applyRoleToDom();
        renderPanel();
        WOS.ui.showToast('Connection failed — verify your Database URL & rules allow read/write.');
      }
    );
  }

  function unlockCommanderPrompt() {
    if (!session.connected) return;
    if (!session.roomPinHash) {
      session.role = 'commander';
      if (presenceRef) presenceRef.update({ role: 'commander' }).catch(() => {});
      if (metaRef) {
        metaRef.once('value').then((snap) => {
          if (!snap.val()) {
            metaRef.set({ createdAt: Date.now(), pinHash: '' }).catch(() => {});
            pushStateToFirebase(store.getState());
          }
        }).catch(() => {});
      }
      applyRoleToDom();
      renderPanel();
      WOS.ui.showToast('Commander Mode unlocked! (Tip: Set a Commander PIN in the Live Room tab)');
      return;
    }
    const pin = global.prompt(`Enter Commander PIN for room "${session.roomCode}":`);
    if (pin === null) return;
    if (simplePinHash(pin) === session.roomPinHash) {
      session.role = 'commander';
      if (presenceRef) presenceRef.update({ role: 'commander' }).catch(() => {});
      applyRoleToDom();
      renderPanel();
      WOS.ui.showToast('Commander Mode unlocked!');
    } else {
      WOS.ui.showToast('Wrong PIN — staying in Viewer Mode.');
    }
  }

  function setCommanderPinPrompt() {
    if (!session.connected || session.role !== 'commander' || !metaRef) return;
    const newPin = global.prompt(
      'Enter a new Commander PIN for R4/R5s (or leave blank to remove PIN protection):'
    );
    if (newPin === null) return;
    const hash = simplePinHash(newPin);
    metaRef.update({ pinHash: hash, updatedAt: Date.now() }).then(
      () => {
        session.roomPinHash = hash;
        renderPanel();
        WOS.ui.showToast(hash ? 'Commander PIN saved! Only R4/R5s with the PIN can edit.' : 'Commander PIN removed.');
      },
      () => WOS.ui.showToast('Could not update PIN — check Firebase rules.')
    );
  }

  function switchToViewerMode() {
    if (!session.connected) return;
    session.role = 'viewer';
    if (presenceRef) presenceRef.update({ role: 'viewer' }).catch(() => {});
    applyRoleToDom();
    renderPanel();
    WOS.ui.showToast('Switched to Read-Only Viewer Mode');
  }

  function buildLiveRoomUrl() {
    const base = `${global.location.origin}${global.location.pathname}`;
    const defaultCfg = normalizeDbUrl(global.WOS_FIREBASE_URL || '');
    const defaultRoom = normalizeRoomCode(global.WOS_DEFAULT_ROOM || '');
    const usingDefaultDb = Boolean(defaultCfg && defaultCfg === session.dbUrl);
    const usingDefaultRoom = Boolean(defaultRoom && defaultRoom === session.roomCode);

    if (usingDefaultDb && usingDefaultRoom) {
      return base;
    }

    const params = new URLSearchParams();
    params.set('room', session.roomCode);
    if (!usingDefaultDb) {
      params.set('db', session.dbUrl);
    }
    return `${base}?${params.toString()}`;
  }

  /* ---------- Snapshot Link & JSON Import/Export ---------- */
  function copySnapshotLink() {
    try {
      const state = store.getState();
      // Clone without activeRun so snapshot loads cleanly as a template
      const snapshot = JSON.parse(JSON.stringify(state));
      const encoded = encodePlanBase64(snapshot);
      const base = `${global.location.origin}${global.location.pathname}`;
      const url = `${base}#plan=${encoded}`;
      copyToClipboard(url, 'Copied Snapshot Share Link!');
    } catch (err) {
      WOS.ui.showToast('Could not generate share link.');
    }
  }

  function downloadJsonBackup() {
    const state = store.getState();
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `wos-battle-plan-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    WOS.ui.showToast('Downloaded JSON plan backup');
  }

  function handleJsonImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        store.replaceState(parsed, 'local');
        if (session.connected && session.role === 'commander') {
          pushStateToFirebase(store.getState());
        }
        WOS.ui.showToast(`Imported plan from ${file.name}`);
      } catch (_) {
        WOS.ui.showToast('Invalid JSON plan file.');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  }

  /* ---------- Auto-Join from URL Query / Snapshot Hash ---------- */
  function handleIncomingUrlParams() {
    // 1. Check Snapshot Hash (#plan=...)
    const hash = global.location.hash || '';
    if (hash.startsWith('#plan=')) {
      try {
        const decoded = decodePlanBase64(hash.slice(6));
        store.replaceState(decoded, 'local');
        WOS.ui.showToast('Loaded shared battle plan from link!');
        // Clean hash so reload doesn't overwrite later edits
        if (global.history && global.history.replaceState) {
          global.history.replaceState(null, '', global.location.pathname + global.location.search);
        }
      } catch (err) {
        console.warn('Could not decode shared plan hash:', err);
      }
    }

    // 2. Check Live Room Params (?room=STATE412&db=...) or configured WOS_DEFAULT_ROOM
    const params = new URLSearchParams(global.location.search);
    const roomParam = normalizeRoomCode(params.get('room')) || normalizeRoomCode(global.WOS_DEFAULT_ROOM || '');
    const dbParam = normalizeDbUrl(params.get('db')) || getSavedDbUrl();

    if (roomParam && dbParam) {
      if (els.dbUrlInput) els.dbUrlInput.value = dbParam;
      if (els.roomCodeInput) els.roomCodeInput.value = roomParam;
      // Default to Read-Only Viewer Mode when opening a shared alliance link!
      connectToRoom({ dbUrl: dbParam, roomCode: roomParam, pin: '', mode: 'viewer' });
    }
  }

  /* ---------- Rendering ---------- */
  function renderPanel() {
    if (!els.liveSetupCard) return;

    if (session.connected) {
      els.liveSetupCard.classList.add('hidden');
      els.liveActiveCard.classList.remove('hidden');

      els.activeRoomCodeDisplay.textContent = session.roomCode;
      els.activeRoomRoleBadge.textContent = session.role === 'commander' ? 'Commander (Can Edit & Launch)' : 'Viewer (Read-Only)';
      els.activeRoomRoleBadge.className = `role-badge ${session.role === 'commander' ? 'role-garrison' : 'role-both'}`;
      els.activeOnlineCount.textContent = `${session.onlineCount} connected`;
      const secOffset = (session.clockOffsetMs / 1000).toFixed(2);
      els.activeClockOffset.textContent = `${session.clockOffsetMs >= 0 ? '+' : ''}${secOffset}s drift corrected`;

      const isFileProto = global.location.protocol === 'file:';
      els.shareRoomUrlOutput.value = isFileProto
        ? `Host on GitHub Pages first to share links — Room Code: ${session.roomCode}`
        : buildLiveRoomUrl();

      els.unlockCommanderBtn.classList.toggle('hidden', session.role === 'commander');
      els.lockToViewerBtn.classList.toggle('hidden', session.role !== 'commander');
      if (els.setPinBtn) {
        els.setPinBtn.classList.toggle('hidden', session.role !== 'commander');
        els.setPinBtn.textContent = session.roomPinHash ? '🔐 Change PIN (Protected)' : '🔓 Set Commander PIN';
      }
    } else {
      els.liveSetupCard.classList.remove('hidden');
      els.liveActiveCard.classList.add('hidden');
      els.connectCommanderBtn.disabled = session.connecting;
      els.connectViewerBtn.disabled = session.connecting;
      els.connectCommanderBtn.textContent = session.connecting ? 'Connecting...' : '🚀 Start / Join as Commander';
    }
  }

  /* ---------- DOM & Events ---------- */
  function cacheDom() {
    els.roomStatusBadge = document.getElementById('roomStatusBadge');
    els.viewerBanner = document.getElementById('viewerModeBanner');
    els.viewerBannerText = document.getElementById('viewerBannerText');
    els.viewerGoCheckinBtn = document.getElementById('viewerGoCheckinBtn');
    els.viewerUnlockBtn = document.getElementById('viewerUnlockBtn');

    els.liveSetupCard = document.getElementById('liveRoomSetupCard');
    els.liveActiveCard = document.getElementById('liveRoomActiveCard');
    els.dbUrlInput = document.getElementById('liveDbUrlInput');
    els.roomCodeInput = document.getElementById('liveRoomCodeInput');
    els.pinInput = document.getElementById('livePinInput');
    els.connectCommanderBtn = document.getElementById('liveConnectCommanderBtn');
    els.connectViewerBtn = document.getElementById('liveConnectViewerBtn');

    els.activeRoomCodeDisplay = document.getElementById('activeRoomCodeDisplay');
    els.activeRoomRoleBadge = document.getElementById('activeRoomRoleBadge');
    els.activeOnlineCount = document.getElementById('activeOnlineCount');
    els.activeClockOffset = document.getElementById('activeClockOffset');
    els.shareRoomUrlOutput = document.getElementById('shareRoomUrlOutput');
    els.copyRoomUrlBtn = document.getElementById('copyRoomUrlBtn');
    els.unlockCommanderBtn = document.getElementById('liveUnlockCommanderBtn');
    els.lockToViewerBtn = document.getElementById('liveLockViewerBtn');
    els.setPinBtn = document.getElementById('liveSetPinBtn');
    els.disconnectBtn = document.getElementById('liveDisconnectBtn');

    els.copySnapshotBtn = document.getElementById('copySnapshotLinkBtn');
    els.exportJsonBtn = document.getElementById('exportPlanJsonBtn');
    els.importJsonInput = document.getElementById('importPlanJsonInput');
    els.resetBattleOnlyBtn = document.getElementById('resetBattleOnlyBtn');
    els.resetEverythingBtn = document.getElementById('resetEverythingBtn');
  }

  function bindEvents() {
    els.connectCommanderBtn.addEventListener('click', () => {
      connectToRoom({
        dbUrl: els.dbUrlInput.value,
        roomCode: els.roomCodeInput.value,
        pin: els.pinInput.value,
        mode: 'commander'
      });
    });

    els.connectViewerBtn.addEventListener('click', () => {
      connectToRoom({
        dbUrl: els.dbUrlInput.value,
        roomCode: els.roomCodeInput.value,
        pin: '',
        mode: 'viewer'
      });
    });

    els.copyRoomUrlBtn.addEventListener('click', () => {
      if (global.location.protocol === 'file:') {
        WOS.ui.showToast('Push to GitHub Pages first to get a clickable link for your alliance!');
        return;
      }
      copyToClipboard(buildLiveRoomUrl(), 'Copied Live Alliance Viewer Link!');
    });

    els.unlockCommanderBtn.addEventListener('click', unlockCommanderPrompt);
    els.viewerUnlockBtn.addEventListener('click', unlockCommanderPrompt);
    if (els.viewerGoCheckinBtn) {
      els.viewerGoCheckinBtn.addEventListener('click', () => {
        WOS.ui.switchTab('checkin');
        const nameInput = document.getElementById('ciName');
        if (nameInput) {
          nameInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          nameInput.focus();
        }
      });
    }
    els.lockToViewerBtn.addEventListener('click', switchToViewerMode);
    if (els.setPinBtn) els.setPinBtn.addEventListener('click', setCommanderPinPrompt);
    els.disconnectBtn.addEventListener('click', () => disconnectRoom(false));

    els.copySnapshotBtn.addEventListener('click', copySnapshotLink);
    els.exportJsonBtn.addEventListener('click', downloadJsonBackup);
    els.importJsonInput.addEventListener('change', handleJsonImport);

    if (els.resetBattleOnlyBtn) {
      els.resetBattleOnlyBtn.addEventListener('click', () => {
        if (!global.confirm('Clear live battle data (countdowns, Castle/Turrets, occupancy, buffs & enemy intel)? Your Captains and Check-Ins will be kept.')) {
          return;
        }
        store.resetBattleOnly();
        WOS.ui.showToast('Cleared battle timers, map & enemy intel (Captains & Check-Ins kept)');
      });
    }

    if (els.resetEverythingBtn) {
      els.resetEverythingBtn.addEventListener('click', () => {
        if (!global.confirm('FULL WIPE: Clear ALL captains, squads, check-ins, battle timers, and enemy intel?')) {
          return;
        }
        if (!global.confirm('Are you sure? This will reset the entire planner to empty (consider downloading a JSON backup first).')) {
          return;
        }
        store.resetAllData();
        if (session.connected && session.role === 'commander' && checkinsRef) {
          checkinsRef.remove().catch(() => {});
        }
        WOS.ui.showToast('Full reset complete — ready for next SvS!');
      });
    }

    // Push local edits to Firebase whenever Commander modifies state
    store.subscribe((state, source) => {
      if (source === 'local' && session.connected && session.role === 'commander') {
        schedulePush(state);
      }
    });
  }

  function init() {
    cacheDom();
    if (!els.liveSetupCard) return;

    const savedDb = getSavedDbUrl();
    if (savedDb) els.dbUrlInput.value = savedDb;
    if (els.roomCodeInput && !els.roomCodeInput.value) {
      els.roomCodeInput.value = normalizeRoomCode(global.WOS_DEFAULT_ROOM || '') || 'SVS-MAIN';
    }

    bindEvents();
    applyRoleToDom();
    renderPanel();
    handleIncomingUrlParams();
  }

  function submitCheckin(profile) {
    if (!session.connected || !checkinsRef) return;
    checkinsRef.child(profile.id).set(profile).catch((err) => {
      console.error('Check-in sync error:', err);
      WOS.ui.showToast('Could not submit check-in to Live Room.');
    });
  }

  function deleteCheckin(id) {
    if (!session.connected || !checkinsRef) return;
    checkinsRef.child(id).remove().catch(() => {});
  }

  function replaceAllCheckins(list) {
    if (!session.connected || !checkinsRef) return;
    const mapObj = {};
    list.forEach((c) => { mapObj[c.id] = c; });
    checkinsRef.set(mapObj).catch(() => {});
  }

  WOS.liveRoom = {
    init,
    isConnected: () => session.connected,
    isViewer: () => session.connected && session.role === 'viewer',
    submitCheckin,
    deleteCheckin,
    replaceAllCheckins
  };
})(window);
