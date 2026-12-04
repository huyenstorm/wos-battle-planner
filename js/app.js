/* =========================================================
   WOS Battle Planner — Main UI Controller (Step 1)
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const { utils, store } = WOS;
  const APP_VERSION = '1.1.0';

  // Cached DOM references
  const els = {};
  let toastTimer = null;

  function cacheDom() {
    els.utcClock = document.getElementById('utcClock');
    els.utcDate = document.getElementById('utcDate');
    els.localClock = document.getElementById('localClock');
    els.battleTitleDisplay = document.getElementById('battleTitleDisplay');
    els.captainCountBadge = document.getElementById('captainCountBadge');

    // Tabs
    els.navTabs = Array.from(document.querySelectorAll('.nav-tab'));
    els.tabPanels = Array.from(document.querySelectorAll('.tab-panel'));

    // KPIs
    els.kpiTotalCaptains = document.getElementById('kpiTotalCaptains');
    els.kpiFastestCastle = document.getElementById('kpiFastestCastle');
    els.kpiFastestCastleName = document.getElementById('kpiFastestCastleName');
    els.kpiSlowestCastle = document.getElementById('kpiSlowestCastle');
    els.kpiSlowestCastleName = document.getElementById('kpiSlowestCastleName');
    els.kpiCastleSpread = document.getElementById('kpiCastleSpread');

    // Form
    els.captainFormCard = document.getElementById('captainFormCard');
    els.captainFormTitle = document.getElementById('captainFormTitle');
    els.captainForm = document.getElementById('captainForm');
    els.captainId = document.getElementById('captainId');
    els.captainName = document.getElementById('captainName');
    els.captainAlliance = document.getElementById('captainAlliance');
    els.captainRole = document.getElementById('captainRole');
    els.captainPower = document.getElementById('captainPower');
    els.marchCastle = document.getElementById('marchCastle');
    els.marchNorth = document.getElementById('marchNorth');
    els.marchSouth = document.getElementById('marchSouth');
    els.marchEast = document.getElementById('marchEast');
    els.marchWest = document.getElementById('marchWest');
    els.captainNotes = document.getElementById('captainNotes');
    els.captainFormError = document.getElementById('captainFormError');
    els.saveCaptainBtn = document.getElementById('saveCaptainBtn');

    // Buttons & Filters
    els.openAddCaptainBtn = document.getElementById('openAddCaptainBtn');
    els.closeCaptainFormBtn = document.getElementById('closeCaptainFormBtn');
    els.cancelCaptainFormBtn = document.getElementById('cancelCaptainFormBtn');
    els.loadSampleBtn = document.getElementById('loadSampleBtn');
    els.emptyAddCaptainBtn = document.getElementById('emptyAddCaptainBtn');
    els.emptyLoadSampleBtn = document.getElementById('emptyLoadSampleBtn');
    els.clearCaptainsBtn = document.getElementById('clearCaptainsBtn');
    els.captainSearch = document.getElementById('captainSearch');
    els.captainRoleFilter = document.getElementById('captainRoleFilter');
    els.captainSortBy = document.getElementById('captainSortBy');

    // List Views
    els.captainsEmptyState = document.getElementById('captainsEmptyState');
    els.captainsTableWrap = document.getElementById('captainsTableWrap');
    els.captainsTableBody = document.getElementById('captainsTableBody');
    els.captainsMobileList = document.getElementById('captainsMobileList');

    // Toast & Update Banner
    els.toast = document.getElementById('toast');
    els.updateBanner = document.getElementById('updateBanner');
    els.updateBannerText = document.getElementById('updateBannerText');
    els.reloadForUpdateBtn = document.getElementById('reloadForUpdateBtn');
    els.appVersionBadge = document.getElementById('appVersionBadge');
  }

  /* ---------- Automatic New-Version Check (Prevents Stale Cache) ---------- */
  function checkForAppUpdate() {
    if (global.location.protocol !== 'http:' && global.location.protocol !== 'https:') return;
    fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.version && data.version !== APP_VERSION) {
          if (els.updateBanner && els.updateBannerText) {
            els.updateBannerText.textContent = `New version available (v${data.version}) — tap Reload to get the latest updates.`;
            els.updateBanner.classList.remove('hidden');
          }
        }
      })
      .catch(() => {});
  }

  function startUpdateWatcher() {
    if (els.appVersionBadge) els.appVersionBadge.textContent = `v${APP_VERSION}`;
    if (els.reloadForUpdateBtn) {
      els.reloadForUpdateBtn.addEventListener('click', () => {
        const url = new URL(global.location.href);
        url.searchParams.set('_refresh', String(Date.now()));
        global.location.replace(url.toString());
      });
    }
    // Clean temporary _refresh param from address bar after reload
    const currentUrl = new URL(global.location.href);
    if (currentUrl.searchParams.has('_refresh') && global.history && global.history.replaceState) {
      currentUrl.searchParams.delete('_refresh');
      global.history.replaceState(null, '', currentUrl.toString());
    }

    if (global.location.protocol === 'http:' || global.location.protocol === 'https:') {
      setTimeout(checkForAppUpdate, 4000);
      setInterval(checkForAppUpdate, 180000); // Every 3 minutes
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForAppUpdate();
      });
    }
  }

  /* ---------- Toast Notifications ---------- */
  function showToast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 2600);
  }

  /* ---------- Live UTC Clock ---------- */
  function tickClock() {
    const now = new Date(store.getServerNow());
    els.utcClock.textContent = utils.formatUtcTime(now);
    els.utcDate.textContent = utils.formatUtcDate(now);
    els.localClock.textContent = `Local ${utils.formatLocalTime(now)}`;
  }

  function startClock() {
    tickClock();
    setInterval(tickClock, 250);
  }

  /* ---------- Tab Navigation ---------- */
  function switchTab(tabId) {
    els.navTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    els.tabPanels.forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tabId}`);
    });
  }

  /* ---------- Captain Form Handling ---------- */
  function openCaptainForm(captain = null) {
    els.captainFormError.classList.add('hidden');
    els.captainFormError.textContent = '';

    if (captain) {
      els.captainFormTitle.textContent = `Edit Captain — ${captain.name}`;
      els.saveCaptainBtn.textContent = 'Update Captain';
      els.captainId.value = captain.id;
      els.captainName.value = captain.name || '';
      els.captainAlliance.value = captain.alliance || '';
      els.captainRole.value = captain.role || 'both';
      els.captainPower.value = captain.power || '';
      els.marchCastle.value = captain.marchTimes?.castle != null ? utils.formatMarchSeconds(captain.marchTimes.castle) : '';
      els.marchNorth.value = captain.marchTimes?.north != null ? utils.formatMarchSeconds(captain.marchTimes.north) : '';
      els.marchSouth.value = captain.marchTimes?.south != null ? utils.formatMarchSeconds(captain.marchTimes.south) : '';
      els.marchEast.value = captain.marchTimes?.east != null ? utils.formatMarchSeconds(captain.marchTimes.east) : '';
      els.marchWest.value = captain.marchTimes?.west != null ? utils.formatMarchSeconds(captain.marchTimes.west) : '';
      els.captainNotes.value = captain.notes || '';
    } else {
      els.captainFormTitle.textContent = 'Add Rally Captain';
      els.saveCaptainBtn.textContent = 'Save Captain';
      els.captainForm.reset();
      els.captainId.value = '';
      els.captainRole.value = 'both';
    }

    els.captainFormCard.classList.remove('hidden');
    els.captainFormCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.captainName.focus();
  }

  function closeCaptainForm() {
    els.captainFormCard.classList.add('hidden');
    els.captainForm.reset();
    els.captainId.value = '';
    els.captainFormError.classList.add('hidden');
  }

  function handleCaptainSubmit(e) {
    e.preventDefault();
    const name = els.captainName.value.trim();
    if (!name) {
      showFormError('Please enter a Captain Name.');
      els.captainName.focus();
      return;
    }

    const rawMarches = {
      castle: els.marchCastle.value,
      north: els.marchNorth.value,
      south: els.marchSouth.value,
      east: els.marchEast.value,
      west: els.marchWest.value
    };

    const parsedMarches = {};
    for (const target of utils.TARGETS) {
      const val = utils.parseMarchSeconds(rawMarches[target.key]);
      if (Number.isNaN(val)) {
        showFormError(`Invalid march time for ${target.label}. Use seconds (e.g. 42) or mm:ss (e.g. 1:05).`);
        return;
      }
      parsedMarches[target.key] = val;
    }

    const isEdit = Boolean(els.captainId.value);
    const allianceClean = els.captainAlliance.value.trim().replace(/^\[|\]$/g, '');

    const captain = {
      id: els.captainId.value || utils.uid('cap'),
      name,
      alliance: allianceClean,
      role: els.captainRole.value,
      power: els.captainPower.value.trim(),
      marchTimes: parsedMarches,
      notes: els.captainNotes.value.trim()
    };

    store.upsertCaptain(captain);
    closeCaptainForm();
    showToast(isEdit ? `Updated ${captain.name}` : `Added ${captain.name} to roster`);
  }

  function showFormError(msg) {
    els.captainFormError.textContent = msg;
    els.captainFormError.classList.remove('hidden');
  }

  /* ---------- Filtering, Sorting & Rendering Captains ---------- */
  function getFilteredSortedCaptains(captains) {
    const query = els.captainSearch.value.trim().toLowerCase();
    const roleFilter = els.captainRoleFilter.value;
    const sortBy = els.captainSortBy.value;

    let list = captains.filter((c) => {
      if (roleFilter !== 'all' && c.role !== roleFilter) return false;
      if (!query) return true;
      const haystack = `${c.name} ${c.alliance} ${c.power} ${c.notes}`.toLowerCase();
      return haystack.includes(query);
    });

    list.sort((a, b) => {
      if (sortBy === 'name-asc') {
        return a.name.localeCompare(b.name);
      }
      const aTime = a.marchTimes?.castle;
      const bTime = b.marchTimes?.castle;
      if (sortBy === 'castle-asc') {
        if (aTime == null && bTime == null) return a.name.localeCompare(b.name);
        if (aTime == null) return 1;
        if (bTime == null) return -1;
        return aTime - bTime || a.name.localeCompare(b.name);
      }
      if (sortBy === 'castle-desc') {
        if (aTime == null && bTime == null) return a.name.localeCompare(b.name);
        if (aTime == null) return 1;
        if (bTime == null) return -1;
        return bTime - aTime || a.name.localeCompare(b.name);
      }
      return 0;
    });

    return list;
  }

  function computeFastestByTarget(captains) {
    const fastest = {};
    utils.TARGETS.forEach(({ key }) => {
      let min = Infinity;
      captains.forEach((c) => {
        const val = c.marchTimes?.[key];
        if (val != null && val < min) min = val;
      });
      fastest[key] = min === Infinity ? null : min;
    });
    return fastest;
  }

  function renderKpis(captains) {
    els.kpiTotalCaptains.textContent = captains.length;
    els.captainCountBadge.textContent = captains.length;

    const withCastle = captains.filter((c) => c.marchTimes?.castle != null);
    if (withCastle.length === 0) {
      els.kpiFastestCastle.textContent = '—';
      els.kpiFastestCastleName.textContent = 'Add Castle march times';
      els.kpiSlowestCastle.textContent = '—';
      els.kpiSlowestCastleName.textContent = 'Sets sync anchor';
      els.kpiCastleSpread.textContent = '—';
      return;
    }

    const sorted = [...withCastle].sort((a, b) => a.marchTimes.castle - b.marchTimes.castle);
    const fastest = sorted[0];
    const slowest = sorted[sorted.length - 1];
    const spread = slowest.marchTimes.castle - fastest.marchTimes.castle;

    els.kpiFastestCastle.textContent = utils.formatMarchSeconds(fastest.marchTimes.castle);
    els.kpiFastestCastleName.textContent = fastest.name;
    els.kpiSlowestCastle.textContent = utils.formatMarchSeconds(slowest.marchTimes.castle);
    els.kpiSlowestCastleName.textContent = slowest.name;
    els.kpiCastleSpread.textContent = spread > 0 ? `+${spread}s` : '0s';
  }

  function renderMarchCell(seconds, isCastle, isFastest) {
    if (seconds == null) {
      return '<span class="march-empty">—</span>';
    }
    const classes = ['march-val'];
    if (isCastle) classes.push('march-castle');
    if (isFastest) classes.push('march-fastest');
    const title = isFastest ? 'Fastest march to this target' : `${seconds} seconds`;
    return `<span class="${classes.join(' ')}" title="${title}">${utils.formatMarchSeconds(seconds)}</span>`;
  }

  function renderCaptains(state) {
    const allCaptains = state.captains || [];
    renderKpis(allCaptains);

    if (allCaptains.length === 0) {
      els.captainsEmptyState.classList.remove('hidden');
      els.captainsTableWrap.classList.add('hidden');
      els.captainsMobileList.classList.add('hidden');
      els.clearCaptainsBtn.classList.add('hidden');
      return;
    }

    els.captainsEmptyState.classList.add('hidden');
    els.captainsTableWrap.classList.remove('hidden');
    els.captainsMobileList.classList.remove('hidden');
    els.clearCaptainsBtn.classList.remove('hidden');

    const filtered = getFilteredSortedCaptains(allCaptains);
    const fastestMap = computeFastestByTarget(allCaptains);

    if (filtered.length === 0) {
      els.captainsTableBody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding: 28px; color: var(--text-secondary);">
            No captains match your search/filter.
          </td>
        </tr>`;
      els.captainsMobileList.innerHTML = `
        <div class="captain-card" style="text-align:center; color: var(--text-secondary);">
          No captains match your search/filter.
        </div>`;
      return;
    }

    // Desktop Table Rows
    els.captainsTableBody.innerHTML = filtered
      .map((c) => {
        const roleInfo = utils.ROLES[c.role] || utils.ROLES.both;
        const allianceHtml = c.alliance ? `<span class="alliance-tag">[${utils.escapeHtml(c.alliance)}]</span>` : '';
        const metaParts = [c.power, c.notes].filter(Boolean).map(utils.escapeHtml);
        const metaHtml = metaParts.length ? `<div class="captain-meta">${metaParts.join(' · ')}</div>` : '';

        const marchCols = utils.TARGETS.map((t) => {
          const val = c.marchTimes?.[t.key];
          const isFast = val != null && fastestMap[t.key] === val && allCaptains.length > 1;
          return `<td class="col-num">${renderMarchCell(val, t.key === 'castle', isFast)}</td>`;
        }).join('');

        return `
          <tr data-id="${utils.escapeHtml(c.id)}">
            <td>
              <div class="captain-cell">
                <div class="captain-name-line">
                  ${allianceHtml}
                  <span>${utils.escapeHtml(c.name)}</span>
                </div>
                ${metaHtml}
              </div>
            </td>
            <td><span class="role-badge ${roleInfo.badgeClass}">${roleInfo.label}</span></td>
            ${marchCols}
            <td class="col-actions">
              <div class="row-actions">
                <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${utils.escapeHtml(c.id)}" type="button">Edit</button>
                <button class="btn btn-danger-ghost btn-sm" data-action="delete" data-id="${utils.escapeHtml(c.id)}" type="button">Delete</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');

    // Mobile Cards
    els.captainsMobileList.innerHTML = filtered
      .map((c) => {
        const roleInfo = utils.ROLES[c.role] || utils.ROLES.both;
        const allianceHtml = c.alliance ? `<span class="alliance-tag">[${utils.escapeHtml(c.alliance)}]</span>` : '';
        const metaParts = [c.power, c.notes].filter(Boolean).map(utils.escapeHtml);

        const miniMarches = utils.TARGETS.map((t) => {
          const val = c.marchTimes?.[t.key];
          const isCastle = t.key === 'castle';
          return `
            <div class="mini-march ${isCastle ? 'is-castle' : ''}">
              <div class="mini-march-label">${t.short}</div>
              <div class="mini-march-time ${isCastle && val != null ? 'accent-amber' : ''}">
                ${utils.formatMarchSeconds(val)}
              </div>
            </div>`;
        }).join('');

        return `
          <div class="captain-card" data-id="${utils.escapeHtml(c.id)}">
            <div class="captain-card-top">
              <div>
                <div class="captain-name-line">
                  ${allianceHtml}
                  <span>${utils.escapeHtml(c.name)}</span>
                </div>
                ${metaParts.length ? `<div class="captain-meta">${metaParts.join(' · ')}</div>` : ''}
              </div>
              <span class="role-badge ${roleInfo.badgeClass}">${roleInfo.label}</span>
            </div>
            <div class="captain-card-marches">${miniMarches}</div>
            <div class="captain-card-footer">
              <span class="captain-meta">March times (mm:ss)</span>
              <div class="row-actions">
                <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${utils.escapeHtml(c.id)}" type="button">Edit</button>
                <button class="btn btn-danger-ghost btn-sm" data-action="delete" data-id="${utils.escapeHtml(c.id)}" type="button">Delete</button>
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  function handleCaptainListClick(e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    const captain = store.getState().captains.find((c) => c.id === id);
    if (!captain) return;

    if (action === 'edit') {
      openCaptainForm(captain);
    } else if (action === 'delete') {
      if (global.confirm(`Remove ${captain.name} from the rally captain roster?`)) {
        store.deleteCaptain(id);
        showToast(`Removed ${captain.name}`);
      }
    }
  }

  /* ---------- Event Binding & Boot ---------- */
  function bindEvents() {
    els.navTabs.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    els.openAddCaptainBtn.addEventListener('click', () => openCaptainForm(null));
    els.emptyAddCaptainBtn.addEventListener('click', () => openCaptainForm(null));
    els.closeCaptainFormBtn.addEventListener('click', closeCaptainForm);
    els.cancelCaptainFormBtn.addEventListener('click', closeCaptainForm);
    els.captainForm.addEventListener('submit', handleCaptainSubmit);

    const loadSamples = () => {
      if (store.getState().captains.length > 0) {
        if (!global.confirm('Replace current roster with 4 sample SvS rally captains?')) return;
      }
      store.loadSampleCaptains();
      showToast('Loaded 4 sample SvS rally captains');
    };
    els.loadSampleBtn.addEventListener('click', loadSamples);
    els.emptyLoadSampleBtn.addEventListener('click', loadSamples);

    els.clearCaptainsBtn.addEventListener('click', () => {
      if (global.confirm('Clear all rally captains from your roster?')) {
        store.clearCaptains();
        closeCaptainForm();
        showToast('Cleared captain roster');
      }
    });

    els.captainSearch.addEventListener('input', () => renderCaptains(store.getState()));
    els.captainRoleFilter.addEventListener('change', () => renderCaptains(store.getState()));
    els.captainSortBy.addEventListener('change', () => renderCaptains(store.getState()));

    els.captainsTableBody.addEventListener('click', handleCaptainListClick);
    els.captainsMobileList.addEventListener('click', handleCaptainListClick);
  }

  function renderAll(state) {
    if (state.meta?.battleTitle) {
      els.battleTitleDisplay.textContent = state.meta.battleTitle;
    }
    renderCaptains(state);
    if (WOS.rallySync && WOS.rallySync.render) {
      WOS.rallySync.render(state);
    }
    if (WOS.battlefield && WOS.battlefield.render) {
      WOS.battlefield.render(state);
    }
    if (WOS.squadsBuffs && WOS.squadsBuffs.render) {
      WOS.squadsBuffs.render(state);
    }
    if (WOS.rosterCheckin && WOS.rosterCheckin.render) {
      WOS.rosterCheckin.render(state);
    }
    if (WOS.enemyIntel && WOS.enemyIntel.render) {
      WOS.enemyIntel.render(state);
    }
  }

  function init() {
    cacheDom();
    bindEvents();
    startClock();
    startUpdateWatcher();
    if (WOS.rallySync && WOS.rallySync.init) {
      WOS.rallySync.init();
    }
    if (WOS.battlefield && WOS.battlefield.init) {
      WOS.battlefield.init();
    }
    if (WOS.squadsBuffs && WOS.squadsBuffs.init) {
      WOS.squadsBuffs.init();
    }
    if (WOS.rosterCheckin && WOS.rosterCheckin.init) {
      WOS.rosterCheckin.init();
    }
    if (WOS.enemyIntel && WOS.enemyIntel.init) {
      WOS.enemyIntel.init();
    }
    store.subscribe((state) => renderAll(state));
    if (WOS.liveRoom && WOS.liveRoom.init) {
      WOS.liveRoom.init();
    }
    renderAll(store.getState());
  }

  WOS.ui = {
    showToast,
    switchTab
  };

  document.addEventListener('DOMContentLoaded', init);
})(window);
