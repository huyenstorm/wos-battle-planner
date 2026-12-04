/* =========================================================
   WOS Battle Planner — Step 4: Squads, Joiner Hero Rules
   & Live Pet / City / Minister Buff Timers
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const { utils, store } = WOS;

  const els = {};
  let tickTimer = null;

  const SQUAD_TYPES = {
    attack: {
      label: 'Attack Rally Squad',
      badgeClass: 'role-attack',
      defaultHero: 'Jessie / Jasser / Seo-yoon / Jeronimo',
      defaultRatio: '50 / 20 / 30'
    },
    garrison: {
      label: 'Garrison & Refill',
      badgeClass: 'role-garrison',
      defaultHero: 'Patrick / Sergey / Ling Xue / Walis',
      defaultRatio: '60 / 40 / 0'
    },
    turret: {
      label: 'Turret Strike',
      badgeClass: 'role-both',
      defaultHero: 'Jessie / Jasser / Seo-yoon',
      defaultRatio: '50 / 20 / 30'
    }
  };

  const BUFF_PRESETS = [
    { key: 'pet-2h', icon: '🐺', label: 'Combat Pet Buffs', durationSec: 7200, note: 'Rhino / Cave Lion / Snow Leopard / Titan Roc' },
    { key: 'city-2h', icon: '⚔', label: 'City Atk/Def Buff (2h)', durationSec: 7200, note: '+10% / +20% Battle Bonus' },
    { key: 'city-12h', icon: '🛡', label: 'City Buff (12h)', durationSec: 43200, note: 'Full SvS coverage' },
    { key: 'minister-30m', icon: '🏛', label: 'Minister Slot (30m)', durationSec: 1800, note: 'Strategy / Defense / Vice President' },
    { key: 'turret-3m', icon: '🔥', label: 'Turret Volley (3m)', durationSec: 180, note: 'Next Sunfire Turret strike' }
  ];

  function formatHms(totalSec) {
    const s = Math.max(0, Math.ceil(totalSec || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return hrs > 0
      ? `${utils.pad2(hrs)}:${utils.pad2(mins)}:${utils.pad2(secs)}`
      : `${utils.pad2(mins)}:${utils.pad2(secs)}`;
  }

  /* ---------- Squad CRUD ---------- */
  function openSquadForm(squad = null) {
    populateCaptainDropdown(squad?.captainName || '');
    if (squad) {
      els.squadFormTitle.textContent = `Edit Squad — ${squad.name}`;
      els.squadId.value = squad.id;
      els.squadName.value = squad.name || '';
      els.squadType.value = squad.type || 'attack';
      els.squadCaptain.value = squad.captainName || '';
      els.squadLeadHero.value = squad.leadHero || '';
      els.squadRatio.value = squad.ratio || '';
      els.squadMembers.value = (squad.members || []).join(', ');
    } else {
      els.squadFormTitle.textContent = 'Create Rally / Garrison Squad';
      els.squadForm.reset();
      els.squadId.value = '';
      els.squadType.value = 'attack';
      applyTypeDefaults('attack');
    }
    els.squadFormCard.classList.remove('hidden');
    els.squadFormCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.squadName.focus();
  }

  function closeSquadForm() {
    els.squadFormCard.classList.add('hidden');
    els.squadForm.reset();
    els.squadId.value = '';
  }

  function applyTypeDefaults(type) {
    const info = SQUAD_TYPES[type] || SQUAD_TYPES.attack;
    els.squadLeadHero.value = info.defaultHero;
    els.squadRatio.value = info.defaultRatio;
  }

  function populateCaptainDropdown(selectedValue) {
    const captains = store.getState().captains || [];
    const options = captains.map((c) => {
      const label = c.alliance ? `[${c.alliance}] ${c.name}` : c.name;
      return `<option value="${utils.escapeHtml(label)}">${utils.escapeHtml(label)}</option>`;
    });
    const hasCustom = selectedValue && !captains.some((c) => c.name === selectedValue || `[${c.alliance}] ${c.name}` === selectedValue);
    els.squadCaptain.innerHTML =
      `<option value="">— Select Captain (optional) —</option>` +
      (hasCustom ? `<option value="${utils.escapeHtml(selectedValue)}">${utils.escapeHtml(selectedValue)}</option>` : '') +
      options.join('');
    if (selectedValue) els.squadCaptain.value = selectedValue;
  }

  function handleSquadSubmit(e) {
    e.preventDefault();
    const name = els.squadName.value.trim();
    if (!name) {
      WOS.ui.showToast('Please enter a Squad Name.');
      els.squadName.focus();
      return;
    }
    const members = els.squadMembers.value
      .split(/[\n,]+/)
      .map((m) => m.trim())
      .filter(Boolean);

    const squad = {
      id: els.squadId.value || utils.uid('sq'),
      name,
      type: els.squadType.value,
      captainName: els.squadCaptain.value,
      leadHero: els.squadLeadHero.value.trim(),
      ratio: els.squadRatio.value.trim(),
      members
    };

    const isEdit = Boolean(els.squadId.value);
    store.update((s) => {
      if (!Array.isArray(s.squads)) s.squads = [];
      const idx = s.squads.findIndex((q) => q.id === squad.id);
      if (idx >= 0) s.squads[idx] = squad;
      else s.squads.push(squad);
    });

    closeSquadForm();
    WOS.ui.showToast(isEdit ? `Updated ${squad.name}` : `Created ${squad.name}`);
  }

  function deleteSquad(id) {
    const sq = (store.getState().squads || []).find((s) => s.id === id);
    if (!sq) return;
    if (!global.confirm(`Delete squad "${sq.name}"?`)) return;
    store.update((s) => {
      s.squads = (s.squads || []).filter((q) => q.id !== id);
    });
    WOS.ui.showToast(`Removed ${sq.name}`);
  }

  function loadSampleSquads() {
    const state = store.getState();
    if ((state.squads || []).length > 0 && !global.confirm('Replace current squads with sample SvS squads?')) {
      return;
    }
    const caps = state.captains || [];
    const cap0 = caps[0] ? (caps[0].alliance ? `[${caps[0].alliance}] ${caps[0].name}` : caps[0].name) : 'FrostWhale';
    const cap1 = caps[1] ? (caps[1].alliance ? `[${caps[1].alliance}] ${caps[1].name}` : caps[1].name) : 'Valkyrie';
    const cap2 = caps[2] ? (caps[2].alliance ? `[${caps[2].alliance}] ${caps[2].name}` : caps[2].name) : 'IronBastion';

    store.update((s) => {
      s.squads = [
        {
          id: utils.uid('sq'),
          name: 'Alpha Strike (Wave 1)',
          type: 'attack',
          captainName: cap0,
          leadHero: 'Jessie / Jasser / Seo-yoon',
          ratio: '50 / 20 / 30',
          members: ['Nova', 'Kael', 'Ragnar', 'Yuki', 'Soren', 'Luna', 'Tundra', 'Echo']
        },
        {
          id: utils.uid('sq'),
          name: 'Bravo Capture (Wave 2 +1s)',
          type: 'attack',
          captainName: cap1,
          leadHero: 'Jessie / Jeronimo / Seo-yoon',
          ratio: '50 / 20 / 30',
          members: ['Dante', 'Freya', 'Boreal', 'Vex', 'Kira', 'Milo', 'Zane']
        },
        {
          id: utils.uid('sq'),
          name: 'Castle Garrison & Refill',
          type: 'garrison',
          captainName: cap2,
          leadHero: 'Patrick / Sergey / Ling Xue',
          ratio: '60 / 40 / 0',
          members: ['Aegis', 'Bram', 'Cora', 'Hilda', 'Orion', 'Pax', 'Sable', 'Wren', 'Nyx']
        }
      ];
    });
    WOS.ui.showToast('Loaded 3 sample SvS squads');
  }

  function copySquadsText() {
    const squads = store.getState().squads || [];
    if (squads.length === 0) {
      WOS.ui.showToast('Create at least one squad first.');
      return;
    }
    const lines = ['🛡 **WOS SvS SQUAD & HERO ASSIGNMENTS**', ''];
    squads.forEach((sq) => {
      const typeInfo = SQUAD_TYPES[sq.type] || SQUAD_TYPES.attack;
      lines.push(`**${sq.name}** (${typeInfo.label})`);
      if (sq.captainName) lines.push(`• Captain: **${sq.captainName}**`);
      if (sq.leadHero) lines.push(`• 1st-Slot Joiner Hero: \`${sq.leadHero}\``);
      if (sq.ratio) lines.push(`• Troop Ratio (Inf/Lan/Marks): \`${sq.ratio}\``);
      lines.push(`• Joiners (${sq.members.length}): ${sq.members.length ? sq.members.join(', ') : 'Open'}`);
      lines.push('');
    });

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(
        () => WOS.ui.showToast('Copied Squad Assignments!'),
        () => WOS.ui.showToast('Copy failed')
      );
    }
  }

  /* ---------- Live Buff Timers ---------- */
  function startBuffPreset(presetKey) {
    const preset = BUFF_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    const nowMs = store.getServerNow();
    store.update((s) => {
      if (!Array.isArray(s.buffs)) s.buffs = [];
      // Replace same preset if already active so it restarts cleanly
      s.buffs = s.buffs.filter((b) => b.presetKey !== presetKey);
      s.buffs.push({
        id: utils.uid('buff'),
        presetKey: preset.key,
        icon: preset.icon,
        label: preset.label,
        note: preset.note,
        durationSec: preset.durationSec,
        endsAtEpochMs: nowMs + preset.durationSec * 1000
      });
    });
    WOS.ui.showToast(`Started ${preset.label}`);
  }

  function addCustomBuff(e) {
    e.preventDefault();
    const label = els.customBuffLabel.value.trim();
    const mins = parseFloat(els.customBuffMins.value);
    if (!label || !Number.isFinite(mins) || mins <= 0) {
      WOS.ui.showToast('Enter a buff name and duration in minutes.');
      return;
    }
    const durationSec = Math.round(mins * 60);
    const nowMs = store.getServerNow();
    store.update((s) => {
      if (!Array.isArray(s.buffs)) s.buffs = [];
      s.buffs.push({
        id: utils.uid('buff'),
        presetKey: null,
        icon: '⏱',
        label,
        note: `${mins} min custom timer`,
        durationSec,
        endsAtEpochMs: nowMs + durationSec * 1000
      });
    });
    els.customBuffForm.reset();
    WOS.ui.showToast(`Started timer: ${label}`);
  }

  function restartBuff(id) {
    const nowMs = store.getServerNow();
    store.update((s) => {
      const buff = (s.buffs || []).find((b) => b.id === id);
      if (buff) {
        buff.endsAtEpochMs = nowMs + (buff.durationSec || 3600) * 1000;
      }
    });
  }

  function removeBuff(id) {
    store.update((s) => {
      s.buffs = (s.buffs || []).filter((b) => b.id !== id);
    });
  }

  /* ---------- Rendering ---------- */
  function renderSquads(state) {
    const squads = state.squads || [];
    if (squads.length === 0) {
      els.squadsGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1; padding: 30px 20px;">
          <div class="empty-icon">🛡</div>
          <h3>No Squads Assigned Yet</h3>
          <p>Group your alliance joiners under each rally captain or garrison refill team so everyone brings the right 1st-slot hero and troop ratio.</p>
          <div class="empty-actions">
            <button type="button" class="btn btn-primary btn-sm" data-action="new-squad">+ Create First Squad</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="sample-squads">Load Sample Squads</button>
          </div>
        </div>`;
      return;
    }

    els.squadsGrid.innerHTML = squads
      .map((sq) => {
        const typeInfo = SQUAD_TYPES[sq.type] || SQUAD_TYPES.attack;
        const memberChips = (sq.members || []).length
          ? sq.members.map((m) => `<span class="member-chip">${utils.escapeHtml(m)}</span>`).join('')
          : '<span class="captain-meta">No joiners listed yet</span>';

        return `
          <div class="squad-card" data-squad-id="${utils.escapeHtml(sq.id)}">
            <div class="squad-card-top">
              <div>
                <h4 class="squad-title">${utils.escapeHtml(sq.name)}</h4>
                ${sq.captainName ? `<div class="squad-captain">Lead: <strong>${utils.escapeHtml(sq.captainName)}</strong></div>` : ''}
              </div>
              <span class="role-badge ${typeInfo.badgeClass}">${typeInfo.label}</span>
            </div>

            <div class="squad-rules-box">
              <div><span class="rule-k">1st Hero:</span> <span class="rule-v">${utils.escapeHtml(sq.leadHero || 'Any')}</span></div>
              <div><span class="rule-k">Ratio:</span> <span class="rule-v accent-amber">${utils.escapeHtml(sq.ratio || 'Flexible')}</span></div>
            </div>

            <div class="squad-members-label">Assigned Joiners (${(sq.members || []).length})</div>
            <div class="member-chips">${memberChips}</div>

            <div class="squad-card-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-action="edit-squad" data-id="${utils.escapeHtml(sq.id)}">Edit</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-squad" data-id="${utils.escapeHtml(sq.id)}">Delete</button>
            </div>
          </div>`;
      })
      .join('');
  }

  function renderBuffPresets() {
    els.buffPresetsRow.innerHTML = BUFF_PRESETS.map(
      (p) => `
        <button type="button" class="buff-preset-btn" data-preset="${p.key}">
          <span>${p.icon}</span>
          <span>${p.label}</span>
        </button>`
    ).join('');
  }

  function renderActiveBuffs() {
    if (!els.activeBuffsList) return;
    const buffs = store.getState().buffs || [];
    if (buffs.length === 0) {
      els.activeBuffsList.innerHTML = `
        <div class="wave-empty-hint">
          No active buff timers. Tap a preset above (Pet Buffs, City Buff, Minister Slot, or 3m Turret Volley) to start a live countdown.
        </div>`;
      return;
    }

    const nowMs = store.getServerNow();
    els.activeBuffsList.innerHTML = buffs
      .map((b) => {
        const remSec = (b.endsAtEpochMs - nowMs) / 1000;
        const expired = remSec <= 0;
        const warning = !expired && remSec <= 300; // <= 5 min left
        const pct = b.durationSec > 0 ? Math.max(0, Math.min(100, (remSec / b.durationSec) * 100)) : 0;
        const statusClass = expired ? 'buff-expired' : warning ? 'buff-warn' : '';

        return `
          <div class="buff-row ${statusClass}">
            <div class="buff-info">
              <div class="buff-name">${utils.escapeHtml(b.icon || '⏱')} <strong>${utils.escapeHtml(b.label)}</strong></div>
              <div class="buff-note">${utils.escapeHtml(b.note || '')} · Ends ${utils.formatUtcTime(new Date(b.endsAtEpochMs))} UTC</div>
              <div class="track-bar-bg"><div class="track-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
            </div>
            <div class="buff-right">
              <div class="buff-countdown">${expired ? 'EXPIRED' : formatHms(remSec)}</div>
              <div class="row-actions">
                <button type="button" class="btn btn-ghost btn-xs" data-action="restart-buff" data-id="${utils.escapeHtml(b.id)}" title="Restart timer">↻</button>
                <button type="button" class="btn btn-danger-ghost btn-xs" data-action="remove-buff" data-id="${utils.escapeHtml(b.id)}" title="Remove">✕</button>
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  function render(state) {
    if (!els.squadsGrid) return;
    renderSquads(state);
    renderActiveBuffs();
  }

  /* ---------- DOM & Events ---------- */
  function cacheDom() {
    els.openAddSquadBtn = document.getElementById('openAddSquadBtn');
    els.loadSampleSquadsBtn = document.getElementById('loadSampleSquadsBtn');
    els.copySquadsBtn = document.getElementById('copySquadsBtn');
    els.squadFormCard = document.getElementById('squadFormCard');
    els.squadFormTitle = document.getElementById('squadFormTitle');
    els.squadForm = document.getElementById('squadForm');
    els.squadId = document.getElementById('squadId');
    els.squadName = document.getElementById('squadName');
    els.squadType = document.getElementById('squadType');
    els.squadCaptain = document.getElementById('squadCaptain');
    els.squadLeadHero = document.getElementById('squadLeadHero');
    els.squadRatio = document.getElementById('squadRatio');
    els.squadMembers = document.getElementById('squadMembers');
    els.closeSquadFormBtn = document.getElementById('closeSquadFormBtn');
    els.cancelSquadFormBtn = document.getElementById('cancelSquadFormBtn');
    els.squadsGrid = document.getElementById('squadsGrid');

    els.buffPresetsRow = document.getElementById('buffPresetsRow');
    els.customBuffForm = document.getElementById('customBuffForm');
    els.customBuffLabel = document.getElementById('customBuffLabel');
    els.customBuffMins = document.getElementById('customBuffMins');
    els.activeBuffsList = document.getElementById('activeBuffsList');
  }

  function bindEvents() {
    els.openAddSquadBtn.addEventListener('click', () => openSquadForm(null));
    els.loadSampleSquadsBtn.addEventListener('click', loadSampleSquads);
    els.copySquadsBtn.addEventListener('click', copySquadsText);
    els.closeSquadFormBtn.addEventListener('click', closeSquadForm);
    els.cancelSquadFormBtn.addEventListener('click', closeSquadForm);
    els.squadType.addEventListener('change', () => applyTypeDefaults(els.squadType.value));
    els.squadForm.addEventListener('submit', handleSquadSubmit);

    els.squadsGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'edit-squad') {
        const sq = (store.getState().squads || []).find((s) => s.id === id);
        if (sq) openSquadForm(sq);
      } else if (action === 'delete-squad') {
        deleteSquad(id);
      } else if (action === 'new-squad') {
        openSquadForm(null);
      } else if (action === 'sample-squads') {
        loadSampleSquads();
      }
    });

    els.buffPresetsRow.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-preset]');
      if (btn) startBuffPreset(btn.dataset.preset);
    });

    els.customBuffForm.addEventListener('submit', addCustomBuff);

    els.activeBuffsList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'restart-buff') restartBuff(id);
      else if (action === 'remove-buff') removeBuff(id);
    });
  }

  function init() {
    cacheDom();
    if (!els.squadsGrid) return;
    renderBuffPresets();
    bindEvents();
    render(store.getState());
    if (!tickTimer) {
      tickTimer = setInterval(renderActiveBuffs, 500);
    }
  }

  WOS.squadsBuffs = {
    init,
    render
  };
})(window);
