/* =========================================================
   WOS Battle Planner — Centralized State Store
   (Designed for LocalStorage now + Live Room Sync in Step 5)
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const STORAGE_KEY = 'wos_battle_planner_state_v1';

  function createDefaultState() {
    return {
      version: 1,
      meta: {
        battleTitle: 'SvS Sunfire Castle',
        ourState: 'Our State',
        enemyState: 'Enemy State',
        updatedAt: Date.now()
      },
      captains: [],
      // Reserved state slices for Steps 2–4 so Live Sync schema stays consistent
      rallySync: {
        target: 'castle',
        rallyDurationSec: 300,
        leadInSec: 10,
        entries: [],
        activeRun: null
      },
      battlefield: {
        battleStartEpochMs: null,
        battleDurationSec: 21600, // 6 hours
        winGoalSec: 10800, // 3 hours
        buildings: {
          castle: { owner: 'neutral', garrisonLead: '', notes: '' },
          north: { owner: 'neutral', garrisonLead: '', notes: '' },
          south: { owner: 'neutral', garrisonLead: '', notes: '' },
          east: { owner: 'neutral', garrisonLead: '', notes: '' },
          west: { owner: 'neutral', garrisonLead: '', notes: '' }
        },
        occupancy: {
          ourHeldSec: 0,
          enemyHeldSec: 0,
          activeOwner: 'neutral',
          running: false,
          lastSwitchEpochMs: null
        }
      },
      squads: [],
      buffs: [],
      checkins: [],
      enemyIntel: []
    };
  }

  function createSampleCaptains() {
    const uid = WOS.utils.uid;
    return [
      {
        id: uid('cap'),
        name: 'FrostWhale',
        alliance: 'ICE',
        role: 'both',
        power: '265M · FC8',
        marchTimes: { castle: 36, north: 29, south: 48, east: 41, west: 32 },
        notes: 'Primary Castle Lead · Max Marksman/Infantry charms'
      },
      {
        id: uid('cap'),
        name: 'Valkyrie',
        alliance: 'ICE',
        role: 'attack',
        power: '218M · FC8',
        marchTimes: { castle: 43, north: 37, south: 41, east: 34, west: 49 },
        notes: 'Double rally partner · Jeronimo/Mia/Greg'
      },
      {
        id: uid('cap'),
        name: 'IronBastion',
        alliance: 'FURY',
        role: 'garrison',
        power: '232M · FC8',
        marchTimes: { castle: 47, north: 52, south: 36, east: 44, west: 40 },
        notes: 'Castle Garrison Lead · Patrick/Sergey joiners'
      },
      {
        id: uid('cap'),
        name: 'BlizzardRex',
        alliance: 'FURY',
        role: 'attack',
        power: '195M · FC7',
        marchTimes: { castle: 52, north: 45, south: 39, east: 56, west: 35 },
        notes: 'Turret breaker & 3rd wave sync anchor'
      }
    ];
  }

  let state = loadFromLocal();
  let serverTimeOffsetMs = 0; // Updated by Live Sync in Step 5
  const listeners = new Set();

  function mergeWithDefaults(parsed) {
    const def = createDefaultState();
    if (!parsed || typeof parsed !== 'object') return def;
    return {
      ...def,
      ...parsed,
      meta: { ...def.meta, ...(parsed.meta || {}) },
      captains: Array.isArray(parsed.captains) ? parsed.captains : [],
      rallySync: { ...def.rallySync, ...(parsed.rallySync || {}) },
      battlefield: {
        ...def.battlefield,
        ...(parsed.battlefield || {}),
        buildings: {
          ...def.battlefield.buildings,
          ...((parsed.battlefield && parsed.battlefield.buildings) || {})
        },
        occupancy: {
          ...def.battlefield.occupancy,
          ...((parsed.battlefield && parsed.battlefield.occupancy) || {})
        }
      },
      squads: Array.isArray(parsed.squads) ? parsed.squads : [],
      buffs: Array.isArray(parsed.buffs) ? parsed.buffs : [],
      checkins: Array.isArray(parsed.checkins) ? parsed.checkins : [],
      enemyIntel: Array.isArray(parsed.enemyIntel) ? parsed.enemyIntel : []
    };
  }

  function loadFromLocal() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return mergeWithDefaults(JSON.parse(raw));
    } catch (err) {
      console.warn('Could not load saved state:', err);
      return createDefaultState();
    }
  }

  function saveToLocal() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('Could not persist state to localStorage:', err);
    }
  }

  function notify(source) {
    listeners.forEach((fn) => {
      try {
        fn(state, source);
      } catch (err) {
        console.error('Store listener error:', err);
      }
    });
  }

  function getState() {
    return state;
  }

  function update(mutatorFn, source = 'local') {
    if (source === 'local' && WOS.liveRoom && WOS.liveRoom.isViewer && WOS.liveRoom.isViewer()) {
      if (WOS.ui && WOS.ui.showToast) {
        WOS.ui.showToast('Viewer Mode is read-only — unlock Commander PIN to edit.');
      }
      return;
    }
    mutatorFn(state);
    state.meta.updatedAt = getServerNow();
    saveToLocal();
    notify(source);
  }

  function replaceState(newState, source = 'remote') {
    state = mergeWithDefaults(newState);
    saveToLocal();
    notify(source);
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function setServerTimeOffset(offsetMs) {
    serverTimeOffsetMs = Number.isFinite(offsetMs) ? offsetMs : 0;
  }

  function getServerNow() {
    return Date.now() + serverTimeOffsetMs;
  }

  // Captain-specific convenience mutations
  function upsertCaptain(captain) {
    update((s) => {
      const idx = s.captains.findIndex((c) => c.id === captain.id);
      if (idx >= 0) {
        s.captains[idx] = captain;
      } else {
        s.captains.push(captain);
      }
    });
  }

  function deleteCaptain(id) {
    update((s) => {
      s.captains = s.captains.filter((c) => c.id !== id);
      if (s.rallySync && Array.isArray(s.rallySync.entries)) {
        s.rallySync.entries = s.rallySync.entries.filter((e) => e.captainId !== id);
      }
    });
  }

  function clearCaptains() {
    update((s) => {
      s.captains = [];
      if (s.rallySync) {
        s.rallySync.entries = [];
        s.rallySync.activeRun = null;
      }
    });
  }

  function loadSampleCaptains() {
    update((s) => {
      s.captains = createSampleCaptains();
    });
  }

  /**
   * Clears live battle timers, Castle/Turret ownership, active rally run, buffs, and Enemy Intel,
   * while preserving the alliance's Rally Captains & Member Check-Ins for next SvS.
   */
  function resetBattleOnly() {
    const def = createDefaultState();
    update((s) => {
      s.rallySync = def.rallySync;
      s.battlefield = def.battlefield;
      s.buffs = [];
      s.enemyIntel = [];
    });
  }

  /**
   * Full wipe back to a brand-new blank state across all tabs.
   */
  function resetAllData() {
    const def = createDefaultState();
    update((s) => {
      s.meta = def.meta;
      s.captains = [];
      s.rallySync = def.rallySync;
      s.battlefield = def.battlefield;
      s.squads = [];
      s.buffs = [];
      s.checkins = [];
      s.enemyIntel = [];
    });
  }

  WOS.store = {
    getState,
    update,
    replaceState,
    subscribe,
    getServerNow,
    setServerTimeOffset,
    upsertCaptain,
    deleteCaptain,
    clearCaptains,
    loadSampleCaptains,
    resetBattleOnly,
    resetAllData
  };
})(window);
