/* =========================================================
   WOS Battle Planner — Step 3: Castle & Turret Control
   + 3-Hour Occupancy Tracker & 6-Hour SvS Clock
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const { utils, store } = WOS;

  const els = {};
  let tickTimer = null;

  const OWNER_META = {
    ours: { label: 'Our State', pillClass: 'owner-ours' },
    neutral: { label: 'Neutral', pillClass: 'owner-neutral' },
    enemy: { label: 'Enemy', pillClass: 'owner-enemy' }
  };

  function formatHms(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return `${utils.pad2(hrs)}:${utils.pad2(mins)}:${utils.pad2(secs)}`;
  }

  function parseHmsToSec(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return 0;
    if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
    const parts = trimmed.split(':').map((p) => parseInt(p, 10));
    if (parts.some((n) => Number.isNaN(n) || n < 0)) return NaN;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return NaN;
  }

  /* ---------- Live Occupancy Calculation (Drift-Free) ---------- */
  function getLiveOccupancy(bf, nowMs) {
    const occ = bf.occupancy || {};
    let ourSec = Number(occ.ourHeldSec) || 0;
    let enemySec = Number(occ.enemyHeldSec) || 0;

    if (occ.running && occ.lastSwitchEpochMs && (occ.activeOwner === 'ours' || occ.activeOwner === 'enemy')) {
      const elapsedSec = Math.max(0, (nowMs - occ.lastSwitchEpochMs) / 1000);
      if (occ.activeOwner === 'ours') ourSec += elapsedSec;
      else if (occ.activeOwner === 'enemy') enemySec += elapsedSec;
    }

    const winGoalSec = Number(bf.winGoalSec) || 10800; // 3 hours
    return {
      ourSec: Math.min(winGoalSec, ourSec),
      enemySec: Math.min(winGoalSec, enemySec),
      winGoalSec,
      running: Boolean(occ.running),
      activeOwner: occ.activeOwner || 'neutral'
    };
  }

  function bankOccupancyIntoState(bf, nowMs) {
    const occ = bf.occupancy;
    if (occ.running && occ.lastSwitchEpochMs && (occ.activeOwner === 'ours' || occ.activeOwner === 'enemy')) {
      const elapsedSec = Math.max(0, (nowMs - occ.lastSwitchEpochMs) / 1000);
      const goal = Number(bf.winGoalSec) || 10800;
      if (occ.activeOwner === 'ours') {
        occ.ourHeldSec = Math.min(goal, (Number(occ.ourHeldSec) || 0) + elapsedSec);
      } else if (occ.activeOwner === 'enemy') {
        occ.enemyHeldSec = Math.min(goal, (Number(occ.enemyHeldSec) || 0) + elapsedSec);
      }
    }
    occ.lastSwitchEpochMs = nowMs;
  }

  /* ---------- Store Mutations ---------- */
  function setBuildingOwner(key, owner) {
    const nowMs = store.getServerNow();
    store.update((s) => {
      const bf = s.battlefield;
      if (!bf.buildings[key]) bf.buildings[key] = { owner: 'neutral', garrisonLead: '', notes: '' };
      bf.buildings[key].owner = owner;

      // Castle ownership directly drives the 3-hour occupancy timer!
      if (key === 'castle') {
        bankOccupancyIntoState(bf, nowMs);
        bf.occupancy.activeOwner = owner;
        bf.occupancy.running = owner === 'ours' || owner === 'enemy';
        bf.occupancy.lastSwitchEpochMs = nowMs;
      }
    });
  }

  function setBuildingField(key, field, value) {
    store.update((s) => {
      if (!s.battlefield.buildings[key]) {
        s.battlefield.buildings[key] = { owner: 'neutral', garrisonLead: '', notes: '' };
      }
      s.battlefield.buildings[key][field] = value;
    });
  }

  function toggleOccupancyPause() {
    const nowMs = store.getServerNow();
    store.update((s) => {
      const bf = s.battlefield;
      bankOccupancyIntoState(bf, nowMs);
      if (bf.occupancy.running) {
        bf.occupancy.running = false;
      } else {
        const castleOwner = bf.buildings.castle?.owner || 'neutral';
        if (castleOwner === 'neutral') {
          WOS.ui.showToast('Set Sunfire Castle owner to Our State or Enemy first.');
          return;
        }
        bf.occupancy.activeOwner = castleOwner;
        bf.occupancy.running = true;
        bf.occupancy.lastSwitchEpochMs = nowMs;
      }
    });
  }

  function resetOccupancy() {
    if (!global.confirm('Reset Castle hold timers back to 00:00:00?')) return;
    const nowMs = store.getServerNow();
    store.update((s) => {
      const bf = s.battlefield;
      bf.occupancy.ourHeldSec = 0;
      bf.occupancy.enemyHeldSec = 0;
      bf.occupancy.running = false;
      bf.occupancy.activeOwner = 'neutral';
      bf.occupancy.lastSwitchEpochMs = nowMs;
      bf.buildings.castle.owner = 'neutral';
    });
    WOS.ui.showToast('Occupancy timers reset');
  }

  function applyManualOccupancy() {
    const ourParsed = parseHmsToSec(els.manualOurTime.value);
    const enemyParsed = parseHmsToSec(els.manualEnemyTime.value);
    if (Number.isNaN(ourParsed) || Number.isNaN(enemyParsed)) {
      WOS.ui.showToast('Use HH:MM:SS or MM:SS format (e.g. 01:15:30).');
      return;
    }
    const nowMs = store.getServerNow();
    store.update((s) => {
      const bf = s.battlefield;
      const goal = Number(bf.winGoalSec) || 10800;
      bf.occupancy.ourHeldSec = Math.min(goal, ourParsed);
      bf.occupancy.enemyHeldSec = Math.min(goal, enemyParsed);
      bf.occupancy.lastSwitchEpochMs = nowMs;
    });
    WOS.ui.showToast('Updated Castle hold times');
  }

  function saveStateNames() {
    const ourName = els.ourStateInput.value.trim() || 'Our State';
    const enemyName = els.enemyStateInput.value.trim() || 'Enemy State';
    store.update((s) => {
      s.meta.ourState = ourName;
      s.meta.enemyState = enemyName;
    });
  }

  function startBattleClockNow() {
    store.update((s) => {
      s.battlefield.battleStartEpochMs = store.getServerNow();
    });
    WOS.ui.showToast('6-hour SvS Battle clock started!');
  }

  function setBattleClock12Utc() {
    const now = new Date(store.getServerNow());
    const start12 = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0);
    store.update((s) => {
      s.battlefield.battleStartEpochMs = start12;
    });
    WOS.ui.showToast('Battle clock anchored to 12:00 UTC');
  }

  function clearBattleClock() {
    store.update((s) => {
      s.battlefield.battleStartEpochMs = null;
    });
    WOS.ui.showToast('Battle clock cleared');
  }

  function jumpToSyncForTarget(targetKey) {
    if (!WOS.liveRoom || !WOS.liveRoom.isViewer()) {
      store.update((s) => {
        s.rallySync.target = targetKey;
      });
    }
    WOS.ui.switchTab('rally-sync');
    const tInfo = utils.TARGETS.find((t) => t.key === targetKey);
    WOS.ui.showToast(`Switched to Rally Sync (${tInfo ? tInfo.label : targetKey})`);
  }

  function copySitrep() {
    const state = store.getState();
    const bf = state.battlefield;
    const nowMs = store.getServerNow();
    const live = getLiveOccupancy(bf, nowMs);
    const ourName = state.meta.ourState || 'Our State';
    const enemyName = state.meta.enemyState || 'Enemy State';

    const lines = [
      `🏰 **SvS BATTLEFIELD SITREP** (${utils.formatUtcTime(new Date(nowMs))} UTC)`,
      `⏱ **Castle Hold (Goal 3h):** ${ourName} \`${formatHms(live.ourSec)}\` vs ${enemyName} \`${formatHms(live.enemySec)}\``,
      ''
    ];

    utils.TARGETS.forEach((t) => {
      const b = bf.buildings[t.key] || { owner: 'neutral', garrisonLead: '' };
      const ownerLabel = b.owner === 'ours' ? `🔵 ${ourName}` : b.owner === 'enemy' ? `🔴 ${enemyName}` : '⚪ Neutral';
      const lead = b.garrisonLead ? ` · Lead: **${b.garrisonLead}**` : '';
      lines.push(`${t.icon} **${t.label}:** ${ownerLabel}${lead}`);
    });

    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => WOS.ui.showToast('Copied Battlefield Sitrep!'),
        () => WOS.ui.showToast('Copy failed')
      );
    }
  }

  /* ---------- Rendering ---------- */
  function renderLiveTimers() {
    if (!els.ourHoldTimer) return;
    const state = store.getState();
    const bf = state.battlefield;
    const nowMs = store.getServerNow();
    const live = getLiveOccupancy(bf, nowMs);

    const ourPct = Math.min(100, (live.ourSec / live.winGoalSec) * 100);
    const enemyPct = Math.min(100, (live.enemySec / live.winGoalSec) * 100);

    els.ourHoldTimer.textContent = formatHms(live.ourSec);
    els.enemyHoldTimer.textContent = formatHms(live.enemySec);
    els.ourHoldRem.textContent = `${formatHms(live.winGoalSec - live.ourSec)} to win`;
    els.enemyHoldRem.textContent = `${formatHms(live.winGoalSec - live.enemySec)} to win`;
    els.ourHoldBar.style.width = `${ourPct.toFixed(2)}%`;
    els.enemyHoldBar.style.width = `${enemyPct.toFixed(2)}%`;

    const diff = Math.round(live.ourSec - live.enemySec);
    if (live.ourSec >= live.winGoalSec) {
      els.occupancyStatusPill.textContent = `🏆 ${state.meta.ourState || 'Our State'} REACHED 3 HOURS!`;
      els.occupancyStatusPill.className = 'occ-status-pill is-ours';
    } else if (live.enemySec >= live.winGoalSec) {
      els.occupancyStatusPill.textContent = `⚠ ${state.meta.enemyState || 'Enemy'} REACHED 3 HOURS`;
      els.occupancyStatusPill.className = 'occ-status-pill is-enemy';
    } else if (live.running) {
      const holder = live.activeOwner === 'ours' ? (state.meta.ourState || 'Our State') : (state.meta.enemyState || 'Enemy');
      const deltaStr = diff === 0 ? 'Tied' : diff > 0 ? `+${formatHms(diff)} ahead` : `-${formatHms(-diff)} behind`;
      els.occupancyStatusPill.textContent = `LIVE: ${holder} holding · ${deltaStr}`;
      els.occupancyStatusPill.className = `occ-status-pill ${live.activeOwner === 'ours' ? 'is-ours' : 'is-enemy'}`;
    } else {
      const deltaStr = diff === 0 ? 'Tied' : diff > 0 ? `+${formatHms(diff)} ahead` : `-${formatHms(-diff)} behind`;
      els.occupancyStatusPill.textContent = `PAUSED · ${deltaStr}`;
      els.occupancyStatusPill.className = 'occ-status-pill';
    }

    els.pauseOccupancyBtn.textContent = live.running ? '⏸ Pause Timer' : '▶ Resume Timer';

    // 6-Hour Battle Clock
    const startMs = bf.battleStartEpochMs;
    const durSec = Number(bf.battleDurationSec) || 21600;
    if (!startMs) {
      els.battleClockValue.textContent = 'Not Started';
      els.battleClockSub.textContent = '6h SvS window (typically 12:00–18:00 UTC)';
    } else {
      const endMs = startMs + durSec * 1000;
      if (nowMs < startMs) {
        els.battleClockValue.textContent = `Starts in ${formatHms((startMs - nowMs) / 1000)}`;
        els.battleClockSub.textContent = `Start: ${utils.formatUtcTime(new Date(startMs))} UTC`;
      } else if (nowMs < endMs) {
        els.battleClockValue.textContent = `${formatHms((endMs - nowMs) / 1000)} left`;
        els.battleClockSub.textContent = `Ends at ${utils.formatUtcTime(new Date(endMs))} UTC`;
      } else {
        els.battleClockValue.textContent = 'Battle Ended';
        els.battleClockSub.textContent = `Ended at ${utils.formatUtcTime(new Date(endMs))} UTC`;
      }
    }
  }

  function renderBuildingCard(target, building, captains, ourName, enemyName) {
    const owner = building?.owner || 'neutral';
    const isCastle = target.key === 'castle';
    const lead = building?.garrisonLead || '';
    const notes = building?.notes || '';

    const capOptions = captains
      .map((c) => {
        const label = c.alliance ? `[${c.alliance}] ${c.name}` : c.name;
        const selected = lead === label || lead === c.name ? 'selected' : '';
        return `<option value="${utils.escapeHtml(label)}" ${selected}>${utils.escapeHtml(label)}</option>`;
      })
      .join('');

    const hasCustomLead = lead && !captains.some((c) => c.name === lead || `[${c.alliance}] ${c.name}` === lead);

    return `
      <div class="bldg-card bldg-${target.key} bldg-owner-${owner} ${isCastle ? 'bldg-is-castle' : ''}" data-building="${target.key}">
        <div class="bldg-header">
          <div class="bldg-title">
            <span class="bldg-icon">${target.icon}</span>
            <span>${target.label}</span>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-action="sync-target" data-building="${target.key}" title="Open in Rally Sync">
            ⏱ Sync →
          </button>
        </div>

        <div class="owner-toggle-group">
          <button type="button" class="owner-btn ${owner === 'ours' ? 'active-ours' : ''}" data-action="set-owner" data-building="${target.key}" data-owner="ours">
            ${utils.escapeHtml(ourName)}
          </button>
          <button type="button" class="owner-btn ${owner === 'neutral' ? 'active-neutral' : ''}" data-action="set-owner" data-building="${target.key}" data-owner="neutral">
            Neutral
          </button>
          <button type="button" class="owner-btn ${owner === 'enemy' ? 'active-enemy' : ''}" data-action="set-owner" data-building="${target.key}" data-owner="enemy">
            ${utils.escapeHtml(enemyName)}
          </button>
        </div>

        <div class="bldg-fields">
          <div class="bldg-field">
            <label>Garrison Lead</label>
            <select data-action="set-lead" data-building="${target.key}">
              <option value="">— Unassigned —</option>
              ${hasCustomLead ? `<option value="${utils.escapeHtml(lead)}" selected>${utils.escapeHtml(lead)}</option>` : ''}
              ${capOptions}
            </select>
          </div>
          <div class="bldg-field">
            <label>Status / Refill Note</label>
            <input type="text" data-action="set-notes" data-building="${target.key}" value="${utils.escapeHtml(notes)}" placeholder="e.g. Full · Patrick joiners" maxlength="60" />
          </div>
        </div>
      </div>`;
  }

  function render(state) {
    if (!els.bfMapGrid) return;
    const bf = state.battlefield;
    const ourName = state.meta.ourState || 'Our State';
    const enemyName = state.meta.enemyState || 'Enemy State';

    if (document.activeElement !== els.ourStateInput) {
      els.ourStateInput.value = ourName;
    }
    if (document.activeElement !== els.enemyStateInput) {
      els.enemyStateInput.value = enemyName;
    }
    els.ourHoldLabel.textContent = ourName;
    els.enemyHoldLabel.textContent = enemyName;

    // Count controlled turrets
    const turretKeys = ['north', 'south', 'east', 'west'];
    const ourTurrets = turretKeys.filter((k) => bf.buildings[k]?.owner === 'ours').length;
    const enemyTurrets = turretKeys.filter((k) => bf.buildings[k]?.owner === 'enemy').length;
    els.turretSummaryBadge.textContent = `Turrets: ${ourName} ${ourTurrets}/4 · ${enemyName} ${enemyTurrets}/4`;

    // Render 5-building diamond layout
    const order = ['north', 'west', 'castle', 'east', 'south'];
    els.bfMapGrid.innerHTML = order
      .map((key) => {
        const target = utils.TARGETS.find((t) => t.key === key);
        return renderBuildingCard(target, bf.buildings[key], state.captains || [], ourName, enemyName);
      })
      .join('');

    renderLiveTimers();
  }

  /* ---------- DOM & Events ---------- */
  function cacheDom() {
    els.ourStateInput = document.getElementById('bfOurStateInput');
    els.enemyStateInput = document.getElementById('bfEnemyStateInput');
    els.ourHoldLabel = document.getElementById('bfOurHoldLabel');
    els.enemyHoldLabel = document.getElementById('bfEnemyHoldLabel');
    els.ourHoldTimer = document.getElementById('bfOurHoldTimer');
    els.enemyHoldTimer = document.getElementById('bfEnemyHoldTimer');
    els.ourHoldRem = document.getElementById('bfOurHoldRem');
    els.enemyHoldRem = document.getElementById('bfEnemyHoldRem');
    els.ourHoldBar = document.getElementById('bfOurHoldBar');
    els.enemyHoldBar = document.getElementById('bfEnemyHoldBar');
    els.occupancyStatusPill = document.getElementById('bfOccupancyStatus');
    els.pauseOccupancyBtn = document.getElementById('bfPauseOccupancyBtn');
    els.resetOccupancyBtn = document.getElementById('bfResetOccupancyBtn');
    els.manualOurTime = document.getElementById('bfManualOurTime');
    els.manualEnemyTime = document.getElementById('bfManualEnemyTime');
    els.applyManualBtn = document.getElementById('bfApplyManualBtn');

    els.battleClockValue = document.getElementById('bfBattleClockValue');
    els.battleClockSub = document.getElementById('bfBattleClockSub');
    els.startBattleNowBtn = document.getElementById('bfStartBattleNowBtn');
    els.setBattle12UtcBtn = document.getElementById('bfSetBattle12UtcBtn');
    els.clearBattleClockBtn = document.getElementById('bfClearBattleClockBtn');
    els.copySitrepBtn = document.getElementById('bfCopySitrepBtn');

    els.turretSummaryBadge = document.getElementById('bfTurretSummary');
    els.bfMapGrid = document.getElementById('bfMapGrid');
  }

  function bindEvents() {
    els.ourStateInput.addEventListener('change', saveStateNames);
    els.enemyStateInput.addEventListener('change', saveStateNames);

    els.pauseOccupancyBtn.addEventListener('click', toggleOccupancyPause);
    els.resetOccupancyBtn.addEventListener('click', resetOccupancy);
    els.applyManualBtn.addEventListener('click', applyManualOccupancy);

    els.startBattleNowBtn.addEventListener('click', startBattleClockNow);
    els.setBattle12UtcBtn.addEventListener('click', setBattleClock12Utc);
    els.clearBattleClockBtn.addEventListener('click', clearBattleClock);
    els.copySitrepBtn.addEventListener('click', copySitrep);

    els.bfMapGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, building, owner } = btn.dataset;
      if (action === 'set-owner') {
        setBuildingOwner(building, owner);
      } else if (action === 'sync-target') {
        jumpToSyncForTarget(building);
      }
    });

    els.bfMapGrid.addEventListener('change', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const { action, building } = el.dataset;
      if (action === 'set-lead') {
        setBuildingField(building, 'garrisonLead', el.value);
      } else if (action === 'set-notes') {
        setBuildingField(building, 'notes', el.value.trim());
      }
    });
  }

  function init() {
    cacheDom();
    if (!els.bfMapGrid) return;
    bindEvents();
    render(store.getState());
    if (!tickTimer) {
      tickTimer = setInterval(renderLiveTimers, 250);
    }
  }

  WOS.battlefield = {
    init,
    render
  };
})(window);
