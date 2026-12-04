/* =========================================================
   WOS Battle Planner — Step 2: Multi-Rally Sync & Countdown
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const { utils, store, audio } = WOS;

  const PREFS_KEY = 'wos_battle_planner_audio_prefs_v1';
  const els = {};
  let tickTimer = null;
  let firedCues = new Set();
  let lastRunId = null;
  let prefs = loadPrefs();

  function loadPrefs() {
    try {
      const saved = JSON.parse(global.localStorage.getItem(PREFS_KEY) || '{}');
      return {
        soundEnabled: saved.soundEnabled !== false,
        voiceEnabled: Boolean(saved.voiceEnabled)
      };
    } catch (_) {
      return { soundEnabled: true, voiceEnabled: false };
    }
  }

  function savePrefs() {
    try {
      global.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  /* ---------- Core Rally Sync Math ---------- */
  function getEffectiveMarchSec(captain, entry, targetKey) {
    if (entry && entry.customMarchSec != null && !Number.isNaN(entry.customMarchSec)) {
      return entry.customMarchSec;
    }
    const base = captain?.marchTimes?.[targetKey];
    return base != null && !Number.isNaN(base) ? base : null;
  }

  function computeSchedule(state) {
    const sync = state.rallySync || {};
    const targetKey = sync.target || 'castle';
    const rallyDurationSec = Number.isFinite(sync.rallyDurationSec) ? sync.rallyDurationSec : 300;
    const entries = Array.isArray(sync.entries) ? sync.entries : [];
    const capMap = new Map((state.captains || []).map((c) => [c.id, c]));

    const valid = [];
    for (const entry of entries) {
      const cap = capMap.get(entry.captainId);
      if (!cap) continue;
      const marchSec = getEffectiveMarchSec(cap, entry, targetKey);
      if (marchSec == null) continue;
      const offsetSec = Number.isFinite(entry.offsetSec) ? entry.offsetSec : 0;
      const leadTotal = rallyDurationSec + marchSec - offsetSec;
      valid.push({
        captainId: cap.id,
        name: cap.name,
        alliance: cap.alliance || '',
        role: cap.role || 'both',
        marchSec,
        offsetSec,
        leadTotal
      });
    }

    if (valid.length === 0) return [];

    const anchorLead = Math.max(...valid.map((v) => v.leadTotal));

    const scheduled = valid.map((item) => ({
      ...item,
      delaySec: Math.round(anchorLead - item.leadTotal)
    }));

    scheduled.sort((a, b) => a.delaySec - b.delaySec || a.offsetSec - b.offsetSec || a.name.localeCompare(b.name));

    return scheduled.map((item, idx) => ({
      ...item,
      order: idx + 1,
      totalTravelToWave1Sec: anchorLead
    }));
  }

  function formatCountdownMs(ms, showTenths = false) {
    const clamped = Math.max(0, ms);
    if (showTenths && clamped < 60000) {
      const totalTenths = Math.ceil(clamped / 100);
      const secs = Math.floor(totalTenths / 10);
      const tenths = totalTenths % 10;
      return `${utils.pad2(secs)}.${tenths}s`;
    }
    const totalSec = Math.ceil(clamped / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${utils.pad2(mins)}:${utils.pad2(secs)}`;
  }

  function formatEpochUtc(epochMs) {
    return utils.formatUtcTime(new Date(epochMs));
  }

  function getTargetInfo(key) {
    return utils.TARGETS.find((t) => t.key === key) || utils.TARGETS[0];
  }

  /* ---------- Store Mutations ---------- */
  function setTarget(targetKey) {
    store.update((s) => {
      s.rallySync.target = targetKey;
      // Clear per-entry custom march overrides when switching targets
      if (Array.isArray(s.rallySync.entries)) {
        s.rallySync.entries = s.rallySync.entries.map((e) => ({ ...e, customMarchSec: null }));
      }
    });
  }

  function setRallyDuration(sec) {
    store.update((s) => {
      s.rallySync.rallyDurationSec = sec;
    });
  }

  function setLeadIn(sec) {
    store.update((s) => {
      s.rallySync.leadInSec = sec;
    });
  }

  function toggleCaptainEntry(captainId) {
    store.update((s) => {
      if (!Array.isArray(s.rallySync.entries)) s.rallySync.entries = [];
      const idx = s.rallySync.entries.findIndex((e) => e.captainId === captainId);
      if (idx >= 0) {
        s.rallySync.entries.splice(idx, 1);
      } else {
        s.rallySync.entries.push({
          captainId,
          offsetSec: 0,
          customMarchSec: null
        });
      }
    });
  }

  function addAllReadyCaptains() {
    const state = store.getState();
    const targetKey = state.rallySync.target || 'castle';
    const ready = (state.captains || []).filter((c) => c.marchTimes?.[targetKey] != null);
    if (ready.length === 0) {
      WOS.ui.showToast(`No captains have a march time set for ${getTargetInfo(targetKey).label}.`);
      return;
    }
    store.update((s) => {
      const existing = new Set((s.rallySync.entries || []).map((e) => e.captainId));
      ready.forEach((c) => {
        if (!existing.has(c.id)) {
          s.rallySync.entries.push({ captainId: c.id, offsetSec: 0, customMarchSec: null });
        }
      });
    });
    WOS.ui.showToast(`Added ${ready.length} captain(s) for ${getTargetInfo(targetKey).short}`);
  }

  function clearWaveEntries() {
    store.update((s) => {
      s.rallySync.entries = [];
    });
  }

  function adjustEntryOffset(captainId, delta) {
    store.update((s) => {
      const entry = (s.rallySync.entries || []).find((e) => e.captainId === captainId);
      if (!entry) return;
      entry.offsetSec = Math.max(0, Math.min(60, (entry.offsetSec || 0) + delta));
    });
  }

  function setEntryCustomMarch(captainId, rawValue) {
    const parsed = utils.parseMarchSeconds(rawValue);
    if (Number.isNaN(parsed)) {
      WOS.ui.showToast('Invalid march time. Use seconds (42) or mm:ss (1:05).');
      render(store.getState());
      return;
    }
    store.update((s) => {
      const entry = (s.rallySync.entries || []).find((e) => e.captainId === captainId);
      if (!entry) return;
      entry.customMarchSec = parsed;
    });
  }

  /* ---------- Start / Stop Live Sync Run ---------- */
  function launchSyncRun(firstLaunchEpochMs, label) {
    audio.unlock();
    const state = store.getState();
    const schedule = computeSchedule(state);
    if (schedule.length === 0) {
      WOS.ui.showToast('Select at least 1 captain with a march time first.');
      return;
    }

    const rallyDurationSec = Number.isFinite(state.rallySync.rallyDurationSec)
      ? state.rallySync.rallyDurationSec
      : 300;
    const anchorLead = schedule[0].totalTravelToWave1Sec;
    const impactBaseEpochMs = firstLaunchEpochMs + anchorLead * 1000;

    const runSchedule = schedule.map((item) => {
      const launchEpochMs = firstLaunchEpochMs + item.delaySec * 1000;
      const marchStartEpochMs = launchEpochMs + rallyDurationSec * 1000;
      const impactEpochMs = marchStartEpochMs + item.marchSec * 1000;
      return {
        captainId: item.captainId,
        name: item.name,
        alliance: item.alliance,
        marchSec: item.marchSec,
        offsetSec: item.offsetSec,
        delaySec: item.delaySec,
        order: item.order,
        launchEpochMs,
        marchStartEpochMs,
        impactEpochMs
      };
    });

    const run = {
      id: utils.uid('run'),
      status: 'running',
      target: state.rallySync.target || 'castle',
      rallyDurationSec,
      firstLaunchEpochMs,
      impactBaseEpochMs,
      schedule: runSchedule
    };

    firedCues = new Set();
    lastRunId = run.id;

    store.update((s) => {
      s.rallySync.activeRun = run;
    });

    // If immediate launch (0s lead-in), fire launch sound right away for delay=0 captains
    const now = store.getState() ? store.getServerNow() : Date.now();
    if (firstLaunchEpochMs <= now + 250) {
      const firstGroup = runSchedule.filter((r) => r.delaySec === 0);
      firstGroup.forEach((r) => firedCues.add(`${run.id}:${r.captainId}:0`));
      if (prefs.soundEnabled) audio.playLaunchChime();
      if (prefs.voiceEnabled && firstGroup.length) {
        audio.speak(`${firstGroup.map((r) => r.name).join(' and ')}, launch now!`);
      }
    }

    WOS.ui.showToast(label || 'Live Rally Sync started!');
    if (els.countdownStage) {
      els.countdownStage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function startImmediateRun() {
    launchSyncRun(store.getServerNow(), '1st Captain GO! Counting down next waves...');
  }

  function startLeadInRun() {
    const state = store.getState();
    const leadInSec = Number.isFinite(state.rallySync.leadInSec) ? state.rallySync.leadInSec : 10;
    launchSyncRun(store.getServerNow() + leadInSec * 1000, `Sync starting in ${leadInSec}s!`);
  }

  function startScheduledUtcRun() {
    const raw = (els.utcScheduleInput?.value || '').trim();
    const match = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) {
      WOS.ui.showToast('Enter a valid UTC time like 15:30:00');
      els.utcScheduleInput?.focus();
      return;
    }
    const hh = parseInt(match[1], 10);
    const mm = parseInt(match[2], 10);
    const ss = match[3] ? parseInt(match[3], 10) : 0;
    if (hh > 23 || mm > 59 || ss > 59) {
      WOS.ui.showToast('UTC time must be between 00:00:00 and 23:59:59');
      return;
    }

    const nowMs = store.getServerNow();
    const d = new Date(nowMs);
    let targetMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hh, mm, ss);
    if (targetMs < nowMs - 2000) {
      targetMs += 86400000; // Next UTC day
    }
    launchSyncRun(targetMs, `Scheduled 1st launch for ${formatEpochUtc(targetMs)} UTC`);
  }

  function startCounterRallyRun() {
    const raw = (els.counterRallyInput?.value || '').trim();
    const enemyHitInSec = utils.parseMarchSeconds(raw);
    if (enemyHitInSec == null || Number.isNaN(enemyHitInSec) || enemyHitInSec <= 0) {
      WOS.ui.showToast('Enter enemy remaining time like 6:30 or 390');
      els.counterRallyInput?.focus();
      return;
    }
    const state = store.getState();
    const schedule = computeSchedule(state);
    if (schedule.length === 0) {
      WOS.ui.showToast('Select at least 1 captain first.');
      return;
    }
    const counterLagSec = parseInt(els.counterLagSelect?.value || '1', 10);
    const desiredWave1ImpactMs = store.getServerNow() + (enemyHitInSec + counterLagSec) * 1000;
    const anchorLeadSec = schedule[0].totalTravelToWave1Sec;
    const firstLaunchMs = desiredWave1ImpactMs - anchorLeadSec * 1000;

    if (firstLaunchMs < store.getServerNow() - 1000) {
      const shortage = Math.ceil((store.getServerNow() - firstLaunchMs) / 1000);
      WOS.ui.showToast(`Too late by ${shortage}s for a ${Math.round((state.rallySync.rallyDurationSec || 300) / 60)}m rally — try March-Only or a faster captain.`);
      return;
    }

    launchSyncRun(firstLaunchMs, `Counter-rally locked (+${counterLagSec}s after enemy hit)!`);
  }

  function stopActiveRun() {
    store.update((s) => {
      s.rallySync.activeRun = null;
    });
    firedCues = new Set();
    WOS.ui.showToast('Rally countdown reset');
  }

  /* ---------- Copy for Alliance Chat / Discord ---------- */
  function buildShareText(format) {
    const state = store.getState();
    const activeRun = state.rallySync?.activeRun;
    const targetKey = activeRun ? activeRun.target : state.rallySync?.target || 'castle';
    const targetInfo = getTargetInfo(targetKey);
    const rallyDur = activeRun ? activeRun.rallyDurationSec : state.rallySync?.rallyDurationSec ?? 300;
    const rallyLabel = rallyDur === 0 ? 'March-Only' : `${Math.round(rallyDur / 60)}m Rally`;

    let rows = [];
    let hasExactUtc = false;
    let impactBaseUtc = '';

    if (activeRun && activeRun.schedule?.length) {
      rows = activeRun.schedule;
      hasExactUtc = true;
      impactBaseUtc = formatEpochUtc(activeRun.impactBaseEpochMs);
    } else {
      rows = computeSchedule(state);
    }

    if (rows.length === 0) return '';

    if (format === 'alliance') {
      // Compact single-line format for WoS in-game alliance chat
      const parts = rows.map((r) => {
        const tag = r.offsetSec > 0 ? ` [hit +${r.offsetSec}s]` : '';
        const when = hasExactUtc ? `@${formatEpochUtc(r.launchEpochMs)}` : `+${r.delaySec}s`;
        return `${r.order}. ${r.name} (${when}${tag})`;
      });
      const tail = hasExactUtc ? ` -> Hit ${impactBaseUtc} UTC` : '';
      return `[${targetInfo.short} Sync | ${rallyLabel}] ${parts.join(' | ')}${tail}`;
    }

    // Discord multi-line formatted callout
    const lines = [
      `❄️ **WOS RALLY SYNC — ${targetInfo.icon} ${targetInfo.label}** (${rallyLabel})`,
      ''
    ];
    rows.forEach((r) => {
      const alliancePrefix = r.alliance ? `[${r.alliance}] ` : '';
      const waveLabel = r.offsetSec === 0 ? 'Wave 1 (Sync)' : `Lands +${r.offsetSec}s`;
      const timing = hasExactUtc
        ? `Launch **${formatEpochUtc(r.launchEpochMs)} UTC** (+${r.delaySec}s)`
        : `Launch **+${r.delaySec}s**`;
      lines.push(`**${r.order}. ${alliancePrefix}${r.name}** — ${timing} · March \`${utils.formatMarchSeconds(r.marchSec)}\` · _${waveLabel}_`);
    });
    if (hasExactUtc) {
      lines.push('');
      lines.push(`🎯 **Wave 1 Impact:** \`${impactBaseUtc} UTC\``);
    }
    return lines.join('\n');
  }

  function copyShareText(format) {
    const text = buildShareText(format);
    if (!text) {
      WOS.ui.showToast('Add at least one captain to the wave first.');
      return;
    }
    const label = format === 'alliance' ? 'Alliance Chat callout' : 'Discord callout';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => WOS.ui.showToast(`Copied ${label}!`),
        () => fallbackCopy(text, label)
      );
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      WOS.ui.showToast(`Copied ${label}!`);
    } catch (_) {
      WOS.ui.showToast('Copy failed — please select text manually.');
    }
    document.body.removeChild(ta);
  }

  /* ---------- Live 100ms Countdown Tick & Sound Cues ---------- */
  function processAudioCues(run, nowMs) {
    if (!run || !run.schedule?.length) return;
    if (run.id !== lastRunId) {
      lastRunId = run.id;
      firedCues = new Set();
    }

    // Group captains sharing the exact same launchEpochMs
    const groupsByLaunch = new Map();
    run.schedule.forEach((item) => {
      const key = item.launchEpochMs;
      if (!groupsByLaunch.has(key)) groupsByLaunch.set(key, []);
      groupsByLaunch.get(key).push(item);
    });

    groupsByLaunch.forEach((group, launchMs) => {
      const remMs = launchMs - nowMs;
      const groupKey = `${run.id}:launch:${launchMs}`;

      // 3-2-1 countdown cues
      [3, 2, 1].forEach((sec) => {
        const cueKey = `${groupKey}:${sec}`;
        if (!firedCues.has(cueKey) && remMs <= sec * 1000 && remMs > (sec - 1) * 1000 - 300) {
          firedCues.add(cueKey);
          if (prefs.soundEnabled) audio.playCountdownBeep(sec);
          if (prefs.voiceEnabled && sec === 3) {
            const names = group.map((g) => g.name).join(' and ');
            audio.speak(`${names}, 3, 2, 1`);
          }
        }
      });

      // LAUNCH NOW (0s)
      const goKey = `${groupKey}:0`;
      if (!firedCues.has(goKey) && remMs <= 120 && remMs > -1500) {
        firedCues.add(goKey);
        if (prefs.soundEnabled) audio.playLaunchChime();
        if (prefs.voiceEnabled) {
          const names = group.map((g) => g.name).join(' and ');
          audio.speak(`${names}, launch now!`);
        }
      }
    });

    // Wave 1 Impact chime
    const impRem = run.impactBaseEpochMs - nowMs;
    const impKey = `${run.id}:impact`;
    if (!firedCues.has(impKey) && impRem <= 120 && impRem > -1500) {
      firedCues.add(impKey);
      if (prefs.soundEnabled) audio.playImpactChime();
    }
  }

  function renderLiveStage() {
    const state = store.getState();
    const run = state.rallySync?.activeRun;

    if (!els.countdownStage) return;

    if (!run || !run.schedule?.length) {
      els.countdownStage.classList.add('hidden');
      els.countdownIdleCard.classList.remove('hidden');
      return;
    }

    els.countdownStage.classList.remove('hidden');
    els.countdownIdleCard.classList.add('hidden');

    const nowMs = store.getServerNow();
    processAudioCues(run, nowMs);

    const targetInfo = getTargetInfo(run.target);
    const schedule = run.schedule;

    // Determine Hero State
    const justLaunched = schedule.filter((item) => nowMs >= item.launchEpochMs && nowMs - item.launchEpochMs < 2600);
    const upcoming = schedule.filter((item) => item.launchEpochMs > nowMs);
    const maxImpactMs = Math.max(...schedule.map((s) => s.impactEpochMs));

    let heroMode = 'waiting';
    let heroEyebrow = '';
    let heroHeadline = '';
    let heroTimerText = '';
    let heroSub = '';

    if (justLaunched.length > 0) {
      heroMode = 'go';
      heroEyebrow = `🚀 LAUNCH NOW — ${targetInfo.icon} ${targetInfo.label.toUpperCase()}`;
      heroHeadline = justLaunched.map((r) => r.name).join(' + ');
      heroTimerText = 'LAUNCH!';
      if (upcoming.length > 0) {
        const nextUp = upcoming[0];
        heroSub = `Next: ${nextUp.name} in ${formatCountdownMs(nextUp.launchEpochMs - nowMs, true)}`;
      } else {
        heroSub = `All rallies called · Impact at ${formatEpochUtc(run.impactBaseEpochMs)} UTC`;
      }
    } else if (upcoming.length > 0) {
      const nextMs = upcoming[0].launchEpochMs;
      const nextBatch = upcoming.filter((u) => u.launchEpochMs === nextMs);
      const remMs = nextMs - nowMs;

      if (remMs <= 3000) heroMode = 'critical';
      else if (remMs <= 6000) heroMode = 'ready';
      else heroMode = 'waiting';

      heroEyebrow = `NEXT LAUNCH (${targetInfo.icon} ${targetInfo.label.toUpperCase()})`;
      heroHeadline = nextBatch.map((r) => r.name).join(' + ');
      heroTimerText = formatCountdownMs(remMs, remMs < 15000);
      heroSub = `Launch at ${formatEpochUtc(nextMs)} UTC · Wave 1 hits ${formatEpochUtc(run.impactBaseEpochMs)} UTC`;
    } else if (nowMs < maxImpactMs) {
      const wave1Rem = run.impactBaseEpochMs - nowMs;
      heroMode = wave1Rem <= 5000 ? 'ready' : 'in-flight';
      heroEyebrow = `ALL RALLIES CALLED — ${targetInfo.icon} ${targetInfo.label.toUpperCase()}`;
      heroHeadline = wave1Rem > 0 ? 'Wave 1 Impact In' : 'Waves Landing!';
      heroTimerText = wave1Rem > 0 ? formatCountdownMs(wave1Rem, wave1Rem < 15000) : 'HITTING!';
      heroSub = `Wave 1 Impact: ${formatEpochUtc(run.impactBaseEpochMs)} UTC`;
    } else {
      heroMode = 'done';
      heroEyebrow = `${targetInfo.icon} ${targetInfo.label.toUpperCase()} — SYNC COMPLETE`;
      heroHeadline = 'All Waves Impacted';
      heroTimerText = 'DONE ✓';
      heroSub = `Landed at ${formatEpochUtc(run.impactBaseEpochMs)} UTC · Ready for next wave`;
    }

    els.heroBanner.className = `hero-countdown-banner hero-state-${heroMode}`;
    els.heroEyebrow.textContent = heroEyebrow;
    els.heroHeadline.textContent = heroHeadline;
    els.heroTimer.textContent = heroTimerText;
    els.heroSub.textContent = heroSub;

    // Render live track per captain
    els.liveTrackList.innerHTML = schedule
      .map((item) => {
        let phaseClass = 'phase-waiting';
        let phaseLabel = 'WAITING';
        let timerDisplay = '';
        let progressPct = 0;

        if (nowMs < item.launchEpochMs) {
          const rem = item.launchEpochMs - nowMs;
          if (rem <= 3000) {
            phaseClass = 'phase-critical';
            phaseLabel = 'LAUNCH IN';
          } else if (rem <= 6000) {
            phaseClass = 'phase-ready';
            phaseLabel = 'GET READY';
          } else {
            phaseClass = 'phase-waiting';
            phaseLabel = 'WAIT';
          }
          timerDisplay = formatCountdownMs(rem, rem < 15000);
          const span = Math.max(1000, item.launchEpochMs - run.firstLaunchEpochMs + 10000);
          progressPct = Math.max(0, Math.min(100, 100 - (rem / span) * 100));
        } else if (nowMs < item.launchEpochMs + 2500) {
          phaseClass = 'phase-go';
          phaseLabel = '🚀 LAUNCH NOW';
          timerDisplay = 'GO!';
          progressPct = 100;
        } else if (nowMs < item.marchStartEpochMs) {
          const rem = item.marchStartEpochMs - nowMs;
          phaseClass = 'phase-rallying';
          phaseLabel = '⏳ RALLYING';
          timerDisplay = formatCountdownMs(rem, false);
          progressPct = run.rallyDurationSec > 0
            ? Math.min(100, ((nowMs - item.launchEpochMs) / (run.rallyDurationSec * 1000)) * 100)
            : 100;
        } else if (nowMs < item.impactEpochMs) {
          const rem = item.impactEpochMs - nowMs;
          phaseClass = 'phase-marching';
          phaseLabel = '🏃 MARCHING';
          timerDisplay = formatCountdownMs(rem, rem < 10000);
          progressPct = item.marchSec > 0
            ? Math.min(100, ((nowMs - item.marchStartEpochMs) / (item.marchSec * 1000)) * 100)
            : 100;
        } else {
          phaseClass = 'phase-impacted';
          phaseLabel = '✓ IMPACTED';
          timerDisplay = 'HIT';
          progressPct = 100;
        }

        const allianceHtml = item.alliance ? `<span class="alliance-tag">[${utils.escapeHtml(item.alliance)}]</span>` : '';
        const offsetText = item.offsetSec === 0 ? 'Sync (0s)' : `Lands +${item.offsetSec}s`;

        return `
          <div class="live-track-row ${phaseClass}">
            <div class="track-order">#${item.order}</div>
            <div class="track-main">
              <div class="track-top">
                <div class="track-name-group">
                  ${allianceHtml}
                  <strong>${utils.escapeHtml(item.name)}</strong>
                  <span class="track-meta">Delay +${item.delaySec}s · March ${utils.formatMarchSeconds(item.marchSec)} · ${offsetText}</span>
                </div>
                <div class="track-right">
                  <span class="phase-pill ${phaseClass}">${phaseLabel}</span>
                  <span class="track-timer">${timerDisplay}</span>
                </div>
              </div>
              <div class="track-times-sub">
                <span>Launch: <strong>${formatEpochUtc(item.launchEpochMs)} UTC</strong></span>
                <span>Impact: <strong>${formatEpochUtc(item.impactEpochMs)} UTC</strong></span>
              </div>
              <div class="track-bar-bg">
                <div class="track-bar-fill" style="width:${progressPct.toFixed(1)}%"></div>
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  /* ---------- Static UI Rendering (Builder & Preview) ---------- */
  function renderTargetPills(state) {
    const activeTarget = state.rallySync?.target || 'castle';
    const captains = state.captains || [];

    els.targetPills.innerHTML = utils.TARGETS.map((t) => {
      const count = captains.filter((c) => c.marchTimes?.[t.key] != null).length;
      const isActive = t.key === activeTarget;
      return `
        <button type="button" class="target-pill ${isActive ? 'active' : ''}" data-target="${t.key}">
          <span class="target-pill-icon">${t.icon}</span>
          <span class="target-pill-name">${t.short}</span>
          <span class="target-pill-count" title="${count} captain(s) with march time">${count}</span>
        </button>`;
    }).join('');
  }

  function renderCaptainPicker(state) {
    const captains = state.captains || [];
    const targetKey = state.rallySync?.target || 'castle';
    const selectedIds = new Set((state.rallySync?.entries || []).map((e) => e.captainId));

    if (captains.length === 0) {
      els.pickerGrid.innerHTML = `
        <div class="picker-empty">
          No captains in your roster yet. Add captains in the <strong>Captains &amp; Marches</strong> tab (or load the sample roster) to start syncing rallies.
        </div>`;
      return;
    }

    els.pickerGrid.innerHTML = captains
      .map((c) => {
        const march = c.marchTimes?.[targetKey];
        const isSelected = selectedIds.has(c.id);
        const allianceTag = c.alliance ? `[${utils.escapeHtml(c.alliance)}] ` : '';
        return `
          <button type="button" class="picker-chip ${isSelected ? 'selected' : ''} ${march == null ? 'no-march' : ''}" data-captain-id="${utils.escapeHtml(c.id)}">
            <span class="picker-check">${isSelected ? '✓' : '+'}</span>
            <span class="picker-name">${allianceTag}${utils.escapeHtml(c.name)}</span>
            <span class="picker-march">${march != null ? utils.formatMarchSeconds(march) : 'No time'}</span>
          </button>`;
      })
      .join('');
  }

  function renderWaveEntriesAndPreview(state) {
    const targetKey = state.rallySync?.target || 'castle';
    const targetInfo = getTargetInfo(targetKey);
    const entries = state.rallySync?.entries || [];
    const capMap = new Map((state.captains || []).map((c) => [c.id, c]));
    const schedule = computeSchedule(state);
    const schedMap = new Map(schedule.map((s) => [s.captainId, s]));

    els.selectedCountLabel.textContent = `${entries.length} selected`;

    if (entries.length === 0) {
      els.waveEntriesList.innerHTML = `
        <div class="wave-empty-hint">
          Tap 2 or more captains above to build a synchronized double, triple, or quad rally on <strong>${targetInfo.label}</strong>.
        </div>`;
      els.schedulePreviewWrap.classList.add('hidden');
      els.startLeadInBtn.disabled = true;
      els.startImmediateBtn.disabled = true;
      return;
    }

    els.waveEntriesList.innerHTML = entries
      .map((entry) => {
        const cap = capMap.get(entry.captainId);
        if (!cap) return '';
        const effMarch = getEffectiveMarchSec(cap, entry, targetKey);
        const sched = schedMap.get(cap.id);
        const delayBadge = sched
          ? sched.delaySec === 0
            ? '<span class="delay-badge delay-anchor">#1 LAUNCH FIRST (+0s)</span>'
            : `<span class="delay-badge">#${sched.order} · Launch +${sched.delaySec}s</span>`
          : '<span class="delay-badge delay-warn">Enter march time</span>';

        return `
          <div class="wave-entry-row" data-captain-id="${utils.escapeHtml(cap.id)}">
            <div class="wave-entry-info">
              <div class="wave-entry-name">
                ${cap.alliance ? `<span class="alliance-tag">[${utils.escapeHtml(cap.alliance)}]</span>` : ''}
                <strong>${utils.escapeHtml(cap.name)}</strong>
              </div>
              ${delayBadge}
            </div>

            <div class="wave-entry-controls">
              <div class="mini-control">
                <span class="mini-label">March (${targetInfo.short})</span>
                <input
                  type="text"
                  class="march-override-input"
                  data-action="override-march"
                  data-captain-id="${utils.escapeHtml(cap.id)}"
                  value="${effMarch != null ? utils.formatMarchSeconds(effMarch) : ''}"
                  placeholder="0:42"
                  title="Edit temporary march time for this sync"
                />
              </div>

              <div class="mini-control">
                <span class="mini-label">Hit Offset</span>
                <div class="stepper">
                  <button type="button" class="stepper-btn" data-action="offset-dec" data-captain-id="${utils.escapeHtml(cap.id)}" aria-label="Decrease offset">−</button>
                  <span class="stepper-val">${entry.offsetSec === 0 ? '0s Sync' : `+${entry.offsetSec}s`}</span>
                  <button type="button" class="stepper-btn" data-action="offset-inc" data-captain-id="${utils.escapeHtml(cap.id)}" aria-label="Increase offset">+</button>
                </div>
              </div>

              <button type="button" class="icon-btn" data-action="remove-entry" data-captain-id="${utils.escapeHtml(cap.id)}" title="Remove from wave">✕</button>
            </div>
          </div>`;
      })
      .join('');

    if (schedule.length > 0) {
      els.schedulePreviewWrap.classList.remove('hidden');
      els.startLeadInBtn.disabled = false;
      els.startImmediateBtn.disabled = false;

      const rallyDur = state.rallySync?.rallyDurationSec ?? 300;
      els.schedulePreviewBody.innerHTML = schedule
        .map((item) => {
          const hitText = item.offsetSec === 0 ? 'Wave 1 (0s)' : `Wave +${item.offsetSec}s`;
          const totalSec = rallyDur + item.marchSec;
          return `
            <tr>
              <td><strong>#${item.order}</strong></td>
              <td>${item.alliance ? `<span class="alliance-tag">[${utils.escapeHtml(item.alliance)}]</span> ` : ''}${utils.escapeHtml(item.name)}</td>
              <td class="col-num"><span class="march-val">${utils.formatMarchSeconds(item.marchSec)}</span></td>
              <td class="col-num">${hitText}</td>
              <td class="col-num"><span class="delay-pill ${item.delaySec === 0 ? 'is-first' : ''}">+${item.delaySec}s</span></td>
              <td class="col-num" style="color: var(--text-secondary);">${utils.formatMarchSeconds(totalSec)}</td>
            </tr>`;
        })
        .join('');
    } else {
      els.schedulePreviewWrap.classList.add('hidden');
      els.startLeadInBtn.disabled = true;
      els.startImmediateBtn.disabled = true;
    }
  }

  function renderControlsState(state) {
    const sync = state.rallySync || {};
    const rallyDur = Number.isFinite(sync.rallyDurationSec) ? sync.rallyDurationSec : 300;
    const leadIn = Number.isFinite(sync.leadInSec) ? sync.leadInSec : 10;

    els.rallyDurationSelect.value = String(rallyDur);
    els.leadInSelect.value = String(leadIn);
    els.startLeadInBtn.textContent = `⏱ Start (${leadIn}s Prep)`;

    els.soundToggle.checked = prefs.soundEnabled;
    els.voiceToggle.checked = prefs.voiceEnabled;
  }

  function render(state) {
    if (!els.targetPills) return;
    renderTargetPills(state);
    renderControlsState(state);
    renderCaptainPicker(state);
    renderWaveEntriesAndPreview(state);
    renderLiveStage();
  }

  /* ---------- DOM Cache & Event Binding ---------- */
  function cacheDom() {
    els.targetPills = document.getElementById('syncTargetPills');
    els.rallyDurationSelect = document.getElementById('rallyDurationSelect');
    els.leadInSelect = document.getElementById('leadInSelect');
    els.soundToggle = document.getElementById('syncSoundToggle');
    els.voiceToggle = document.getElementById('syncVoiceToggle');
    els.testSoundBtn = document.getElementById('testSoundBtn');

    els.pickerGrid = document.getElementById('syncCaptainPicker');
    els.addAllReadyBtn = document.getElementById('syncAddAllBtn');
    els.clearWaveBtn = document.getElementById('syncClearWaveBtn');
    els.selectedCountLabel = document.getElementById('syncSelectedCount');
    els.waveEntriesList = document.getElementById('syncWaveEntries');

    els.schedulePreviewWrap = document.getElementById('syncSchedulePreviewWrap');
    els.schedulePreviewBody = document.getElementById('syncSchedulePreviewBody');

    els.startImmediateBtn = document.getElementById('startImmediateSyncBtn');
    els.startLeadInBtn = document.getElementById('startLeadInSyncBtn');
    els.stopRunBtn = document.getElementById('stopSyncRunBtn');
    els.copyAllianceBtn = document.getElementById('copyAllianceCalloutBtn');
    els.copyDiscordBtn = document.getElementById('copyDiscordCalloutBtn');

    els.utcScheduleInput = document.getElementById('utcScheduleInput');
    els.startUtcScheduleBtn = document.getElementById('startUtcScheduleBtn');
    els.counterRallyInput = document.getElementById('counterRallyInput');
    els.counterLagSelect = document.getElementById('counterLagSelect');
    els.startCounterRallyBtn = document.getElementById('startCounterRallyBtn');

    els.countdownIdleCard = document.getElementById('syncCountdownIdle');
    els.countdownStage = document.getElementById('syncCountdownStage');
    els.heroBanner = document.getElementById('heroCountdownBanner');
    els.heroEyebrow = document.getElementById('heroEyebrow');
    els.heroHeadline = document.getElementById('heroHeadline');
    els.heroTimer = document.getElementById('heroTimer');
    els.heroSub = document.getElementById('heroSub');
    els.liveTrackList = document.getElementById('liveTrackList');
  }

  function bindEvents() {
    els.targetPills.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-target]');
      if (btn) setTarget(btn.dataset.target);
    });

    els.rallyDurationSelect.addEventListener('change', () => {
      setRallyDuration(parseInt(els.rallyDurationSelect.value, 10));
    });

    els.leadInSelect.addEventListener('change', () => {
      setLeadIn(parseInt(els.leadInSelect.value, 10));
    });

    els.soundToggle.addEventListener('change', () => {
      prefs.soundEnabled = els.soundToggle.checked;
      savePrefs();
      if (prefs.soundEnabled) audio.unlock();
    });

    els.voiceToggle.addEventListener('change', () => {
      prefs.voiceEnabled = els.voiceToggle.checked;
      savePrefs();
    });

    els.testSoundBtn.addEventListener('click', () => {
      audio.testSound(prefs.voiceEnabled);
      WOS.ui.showToast('Playing 3-2-1 Launch audio test');
    });

    els.pickerGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-captain-id]');
      if (btn) toggleCaptainEntry(btn.dataset.captainId);
    });

    els.addAllReadyBtn.addEventListener('click', addAllReadyCaptains);
    els.clearWaveBtn.addEventListener('click', clearWaveEntries);

    els.waveEntriesList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, captainId } = btn.dataset;
      if (action === 'offset-inc') adjustEntryOffset(captainId, 1);
      else if (action === 'offset-dec') adjustEntryOffset(captainId, -1);
      else if (action === 'remove-entry') toggleCaptainEntry(captainId);
    });

    els.waveEntriesList.addEventListener('change', (e) => {
      const input = e.target.closest('input[data-action="override-march"]');
      if (input) {
        setEntryCustomMarch(input.dataset.captainId, input.value);
      }
    });

    els.startImmediateBtn.addEventListener('click', startImmediateRun);
    els.startLeadInBtn.addEventListener('click', startLeadInRun);
    els.stopRunBtn.addEventListener('click', stopActiveRun);

    els.startUtcScheduleBtn.addEventListener('click', startScheduledUtcRun);
    els.startCounterRallyBtn.addEventListener('click', startCounterRallyRun);

    els.copyAllianceBtn.addEventListener('click', () => copyShareText('alliance'));
    els.copyDiscordBtn.addEventListener('click', () => copyShareText('discord'));
  }

  function init() {
    cacheDom();
    if (!els.targetPills) return;
    bindEvents();
    render(store.getState());
    if (!tickTimer) {
      tickTimer = setInterval(renderLiveStage, 100);
    }
  }

  WOS.rallySync = {
    init,
    render,
    computeSchedule
  };
})(window);
