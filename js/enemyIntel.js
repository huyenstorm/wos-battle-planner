/* =========================================================
   WOS Battle Planner — Enemy Intel & Battle Report Tracker
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const { utils, store } = WOS;

  const els = {};

  const THREAT_META = {
    high: { label: '🔴 High Whale', badgeClass: 'role-attack', rank: 3 },
    medium: { label: '🟠 Strong Lead', badgeClass: 'threat-med', rank: 2 },
    low: { label: '🟢 Beatable', badgeClass: 'role-garrison', rank: 1 }
  };

  function parsePct(raw) {
    const num = parseFloat(String(raw || '').replace(/[^0-9.]/g, ''));
    return Number.isFinite(num) ? Math.round(num) : null;
  }

  function computeStatTotal(r) {
    return (r.atkPct || 0) + (r.defPct || 0) + (r.lethPct || 0) + (r.hpPct || 0);
  }

  function buildCounterHint(r) {
    const hints = [];
    if (r.role === 'garrison' || (r.hpPct && r.defPct && (r.hpPct + r.defPct) > ((r.atkPct || 0) + (r.lethPct || 0)) + 80)) {
      hints.push('Tanky garrison — use Double/Triple Rally Sync with Jessie/Jasser/Seo-yoon');
    }
    if (r.lethPct && r.lethPct >= 950) {
      hints.push('High Lethality — stack Patrick & Ling Xue/Sergey joiners when defending');
    }
    if (r.ratio && /30|40|50\s*$/.test(r.ratio.trim())) {
      hints.push('Heavy Marksman backline — defend with Infantry-heavy 60/40/0');
    }
    if (r.marchSec != null) {
      hints.push(`Observed march ${utils.formatMarchSeconds(r.marchSec)} — watch for counter-rally window`);
    }
    return hints.length ? hints.join(' · ') : 'Log battle report stats (Atk/Def/Leth/HP) to auto-generate counter hints.';
  }

  /* ---------- CRUD ---------- */
  function openIntelForm(report = null) {
    if (report) {
      els.intelFormTitle.textContent = `Edit Enemy Intel — ${report.name}`;
      els.eiId.value = report.id;
      els.eiName.value = report.name || '';
      els.eiAlliance.value = report.alliance || '';
      els.eiRole.value = report.role || 'attack';
      els.eiThreat.value = report.threat || 'high';
      els.eiTarget.value = report.target || 'castle';
      els.eiHeroes.value = report.heroes || '';
      els.eiTier.value = report.tier || '';
      els.eiRallySize.value = report.rallySize || '';
      els.eiRatio.value = report.ratio || '';
      els.eiMarch.value = report.marchSec != null ? utils.formatMarchSeconds(report.marchSec) : '';
      els.eiAtk.value = report.atkPct != null ? report.atkPct : '';
      els.eiDef.value = report.defPct != null ? report.defPct : '';
      els.eiLeth.value = report.lethPct != null ? report.lethPct : '';
      els.eiHp.value = report.hpPct != null ? report.hpPct : '';
      els.eiOutcome.value = report.outcome || 'scouting';
      els.eiNotes.value = report.notes || '';
    } else {
      els.intelFormTitle.textContent = 'Log Enemy Battle Report';
      els.intelForm.reset();
      els.eiId.value = '';
      els.eiRole.value = 'attack';
      els.eiThreat.value = 'high';
      els.eiTarget.value = 'castle';
      els.eiOutcome.value = 'scouting';
    }
    els.intelFormCard.classList.remove('hidden');
    els.intelFormCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.eiName.focus();
  }

  function closeIntelForm() {
    els.intelFormCard.classList.add('hidden');
    els.intelForm.reset();
    els.eiId.value = '';
  }

  function handleIntelSubmit(e) {
    e.preventDefault();
    const name = els.eiName.value.trim();
    if (!name) {
      WOS.ui.showToast('Please enter the Enemy Leader Name.');
      els.eiName.focus();
      return;
    }

    const marchSec = utils.parseMarchSeconds(els.eiMarch.value);
    if (Number.isNaN(marchSec)) {
      WOS.ui.showToast('Invalid observed march time (use e.g. 44 or 1:05).');
      return;
    }

    const isEdit = Boolean(els.eiId.value);
    const report = {
      id: els.eiId.value || utils.uid('ei'),
      name,
      alliance: els.eiAlliance.value.trim().replace(/^\[|\]$/g, ''),
      role: els.eiRole.value,
      threat: els.eiThreat.value,
      target: els.eiTarget.value,
      heroes: els.eiHeroes.value.trim(),
      tier: els.eiTier.value.trim(),
      rallySize: els.eiRallySize.value.trim(),
      ratio: els.eiRatio.value.trim(),
      marchSec,
      atkPct: parsePct(els.eiAtk.value),
      defPct: parsePct(els.eiDef.value),
      lethPct: parsePct(els.eiLeth.value),
      hpPct: parsePct(els.eiHp.value),
      outcome: els.eiOutcome.value,
      notes: els.eiNotes.value.trim(),
      loggedAtUtc: utils.formatUtcTime(new Date(store.getServerNow()))
    };

    store.update((s) => {
      if (!Array.isArray(s.enemyIntel)) s.enemyIntel = [];
      const idx = s.enemyIntel.findIndex((item) => item.id === report.id);
      if (idx >= 0) s.enemyIntel[idx] = report;
      else s.enemyIntel.unshift(report);
    });

    closeIntelForm();
    WOS.ui.showToast(isEdit ? `Updated intel on ${report.name}` : `Logged battle report for ${report.name}`);
  }

  function deleteIntel(id) {
    const item = (store.getState().enemyIntel || []).find((r) => r.id === id);
    if (!item) return;
    if (!global.confirm(`Remove enemy intel for "${item.name}"?`)) return;
    store.update((s) => {
      s.enemyIntel = (s.enemyIntel || []).filter((r) => r.id !== id);
    });
    WOS.ui.showToast(`Removed intel on ${item.name}`);
  }

  function loadSampleIntel() {
    if ((store.getState().enemyIntel || []).length > 0 && !global.confirm('Replace current enemy intel with sample SvS battle reports?')) {
      return;
    }
    const utc = utils.formatUtcTime(new Date(store.getServerNow()));
    store.update((s) => {
      s.enemyIntel = [
        {
          id: utils.uid('ei'),
          name: 'KrakensBane',
          alliance: 'VEX',
          role: 'attack',
          threat: 'high',
          target: 'castle',
          heroes: 'Jeronimo / Mia / Gwen',
          tier: 'FC8 · T11',
          rallySize: '1.48M',
          ratio: '50 / 20 / 30',
          marchSec: 39,
          atkPct: 1185,
          defPct: 1020,
          lethPct: 1140,
          hpPct: 1055,
          outcome: 'enemy_win',
          notes: 'Primary enemy whale. Usually pairs with ShadowWolf for +1s double rally.',
          loggedAtUtc: utc
        },
        {
          id: utils.uid('ei'),
          name: 'IronWall99',
          alliance: 'VEX',
          role: 'garrison',
          threat: 'high',
          target: 'castle',
          heroes: 'Hector / Reina / Sergey',
          tier: 'FC8 · T11',
          rallySize: '1.52M',
          ratio: '60 / 40 / 0',
          marchSec: 45,
          atkPct: 990,
          defPct: 1160,
          lethPct: 960,
          hpPct: 1195,
          outcome: 'close',
          notes: 'Holds Castle with Patrick/Ling Xue joiners — requires synchronized double rally to break.',
          loggedAtUtc: utc
        },
        {
          id: utils.uid('ei'),
          name: 'ShadowWolf',
          alliance: 'DRK',
          role: 'turret',
          threat: 'medium',
          target: 'north',
          heroes: 'Flint / Philly / Alonso',
          tier: 'FC7 · T10',
          rallySize: '1.18M',
          ratio: '50 / 20 / 30',
          marchSec: 33,
          atkPct: 890,
          defPct: 840,
          lethPct: 865,
          hpPct: 830,
          outcome: 'we_defended',
          notes: 'Fast port near North Turret; solo counter-rallyable by our top leads.',
          loggedAtUtc: utc
        }
      ];
    });
    WOS.ui.showToast('Loaded 3 sample enemy battle reports');
  }

  function copyIntelBrief() {
    const list = store.getState().enemyIntel || [];
    if (list.length === 0) {
      WOS.ui.showToast('Log at least one enemy battle report first.');
      return;
    }
    const lines = ['🎯 **WOS SvS ENEMY INTEL BRIEF**', ''];
    list.forEach((r) => {
      const threat = THREAT_META[r.threat]?.label || r.threat;
      const alliance = r.alliance ? `[${r.alliance}] ` : '';
      const stats = [
        r.atkPct ? `Atk ${r.atkPct}%` : null,
        r.defPct ? `Def ${r.defPct}%` : null,
        r.lethPct ? `Leth ${r.lethPct}%` : null,
        r.hpPct ? `HP ${r.hpPct}%` : null
      ].filter(Boolean).join(' · ');
      lines.push(`**${alliance}${r.name}** — ${threat} (${r.role.toUpperCase()})`);
      if (r.heroes || r.tier) lines.push(`• Heroes/Tier: ${[r.heroes, r.tier, r.rallySize].filter(Boolean).join(' | ')}`);
      if (stats) lines.push(`• Report Stats: \`${stats}\``);
      if (r.ratio || r.marchSec != null) {
        lines.push(`• Ratio: \`${r.ratio || '?'}\` · March: \`${r.marchSec != null ? utils.formatMarchSeconds(r.marchSec) : '?'}\``);
      }
      if (r.notes) lines.push(`• Note: _${r.notes}_`);
      lines.push('');
    });

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(
        () => WOS.ui.showToast('Copied Enemy Intel Brief!'),
        () => WOS.ui.showToast('Copy failed')
      );
    }
  }

  /* ---------- Rendering ---------- */
  function render(state) {
    if (!els.intelList) return;
    const all = state.enemyIntel || [];
    els.intelCountBadge.textContent = all.length;

    const query = (els.intelSearch?.value || '').trim().toLowerCase();
    const threatFilter = els.intelThreatFilter?.value || 'all';

    const filtered = all
      .filter((r) => {
        if (threatFilter !== 'all' && r.threat !== threatFilter) return false;
        if (!query) return true;
        return `${r.name} ${r.alliance} ${r.heroes} ${r.notes} ${r.target}`.toLowerCase().includes(query);
      })
      .sort((a, b) => {
        const rankDiff = (THREAT_META[b.threat]?.rank || 0) - (THREAT_META[a.threat]?.rank || 0);
        return rankDiff || computeStatTotal(b) - computeStatTotal(a);
      });

    if (all.length === 0) {
      els.intelEmpty.classList.remove('hidden');
      els.intelList.innerHTML = '';
      return;
    }

    els.intelEmpty.classList.add('hidden');
    if (filtered.length === 0) {
      els.intelList.innerHTML = `<div class="wave-empty-hint">No enemy battle reports match your filter.</div>`;
      return;
    }

    const outcomeLabels = {
      we_defended: '✅ We Defended / Won',
      enemy_win: '⚠ Enemy Won / Captured',
      close: '⚖ Close Trade',
      scouting: '🔍 Scout / Report Only'
    };

    els.intelList.innerHTML = filtered
      .map((r) => {
        const threat = THREAT_META[r.threat] || THREAT_META.medium;
        const targetInfo = utils.TARGETS.find((t) => t.key === r.target) || utils.TARGETS[0];
        const totalStats = computeStatTotal(r);
        const allianceTag = r.alliance ? `<span class="alliance-tag enemy-tag">[${utils.escapeHtml(r.alliance)}]</span>` : '';

        return `
          <div class="intel-card intel-threat-${r.threat}">
            <div class="intel-card-top">
              <div>
                <div class="captain-name-line">
                  ${allianceTag}
                  <strong style="font-size:1.05rem;">${utils.escapeHtml(r.name)}</strong>
                  <span class="role-badge ${threat.badgeClass}">${threat.label}</span>
                </div>
                <div class="captain-meta" style="margin-top:3px;">
                  ${targetInfo.icon} ${targetInfo.short} · ${utils.escapeHtml(r.role.toUpperCase())}
                  ${r.tier ? ` · ${utils.escapeHtml(r.tier)}` : ''}
                  ${r.rallySize ? ` · Size ${utils.escapeHtml(r.rallySize)}` : ''}
                  ${r.loggedAtUtc ? ` · Logged ${r.loggedAtUtc} UTC` : ''}
                </div>
              </div>
              <div class="row-actions">
                <button type="button" class="btn btn-ghost btn-xs commander-only" data-action="edit-ei" data-id="${utils.escapeHtml(r.id)}">Edit</button>
                <button type="button" class="btn btn-danger-ghost btn-xs commander-only" data-action="del-ei" data-id="${utils.escapeHtml(r.id)}">Delete</button>
              </div>
            </div>

            <div class="intel-stats-grid">
              <div class="stat-pill"><span>ATK</span><strong>${r.atkPct != null ? `${r.atkPct}%` : '—'}</strong></div>
              <div class="stat-pill"><span>DEF</span><strong>${r.defPct != null ? `${r.defPct}%` : '—'}</strong></div>
              <div class="stat-pill"><span>LETH</span><strong>${r.lethPct != null ? `${r.lethPct}%` : '—'}</strong></div>
              <div class="stat-pill"><span>HP</span><strong>${r.hpPct != null ? `${r.hpPct}%` : '—'}</strong></div>
              <div class="stat-pill stat-pill-total"><span>TOTAL</span><strong>${totalStats > 0 ? `${totalStats}%` : '—'}</strong></div>
            </div>

            <div class="intel-details-row">
              <span><strong>Heroes:</strong> ${utils.escapeHtml(r.heroes || 'Unknown')}</span>
              <span><strong>Ratio:</strong> <code>${utils.escapeHtml(r.ratio || '—')}</code></span>
              <span><strong>March:</strong> <code>${r.marchSec != null ? utils.formatMarchSeconds(r.marchSec) : '—'}</code></span>
              <span><strong>Outcome:</strong> ${outcomeLabels[r.outcome] || r.outcome}</span>
            </div>

            ${r.notes ? `<div class="intel-notes">📝 ${utils.escapeHtml(r.notes)}</div>` : ''}
            <div class="intel-counter-hint">💡 <strong>Counter Tip:</strong> ${utils.escapeHtml(buildCounterHint(r))}</div>
          </div>`;
      })
      .join('');
  }

  /* ---------- DOM & Events ---------- */
  function cacheDom() {
    els.intelCountBadge = document.getElementById('intelCountBadge');
    els.openAddIntelBtn = document.getElementById('eiOpenAddBtn');
    els.loadSampleIntelBtn = document.getElementById('eiLoadSampleBtn');
    els.copyIntelBtn = document.getElementById('eiCopyBriefBtn');
    els.intelSearch = document.getElementById('eiSearch');
    els.intelThreatFilter = document.getElementById('eiThreatFilter');

    els.intelFormCard = document.getElementById('eiFormCard');
    els.intelFormTitle = document.getElementById('eiFormTitle');
    els.intelForm = document.getElementById('eiForm');
    els.closeIntelFormBtn = document.getElementById('eiCloseFormBtn');
    els.cancelIntelFormBtn = document.getElementById('eiCancelFormBtn');

    els.eiId = document.getElementById('eiId');
    els.eiName = document.getElementById('eiName');
    els.eiAlliance = document.getElementById('eiAlliance');
    els.eiRole = document.getElementById('eiRole');
    els.eiThreat = document.getElementById('eiThreat');
    els.eiTarget = document.getElementById('eiTarget');
    els.eiHeroes = document.getElementById('eiHeroes');
    els.eiTier = document.getElementById('eiTier');
    els.eiRallySize = document.getElementById('eiRallySize');
    els.eiRatio = document.getElementById('eiRatio');
    els.eiMarch = document.getElementById('eiMarch');
    els.eiAtk = document.getElementById('eiAtk');
    els.eiDef = document.getElementById('eiDef');
    els.eiLeth = document.getElementById('eiLeth');
    els.eiHp = document.getElementById('eiHp');
    els.eiOutcome = document.getElementById('eiOutcome');
    els.eiNotes = document.getElementById('eiNotes');

    els.intelEmpty = document.getElementById('eiEmptyState');
    els.intelEmptyAddBtn = document.getElementById('eiEmptyAddBtn');
    els.intelEmptySampleBtn = document.getElementById('eiEmptySampleBtn');
    els.intelList = document.getElementById('eiList');
  }

  function bindEvents() {
    els.openAddIntelBtn.addEventListener('click', () => openIntelForm(null));
    els.intelEmptyAddBtn.addEventListener('click', () => openIntelForm(null));
    els.closeIntelFormBtn.addEventListener('click', closeIntelForm);
    els.cancelIntelFormBtn.addEventListener('click', closeIntelForm);
    els.intelForm.addEventListener('submit', handleIntelSubmit);

    els.loadSampleIntelBtn.addEventListener('click', loadSampleIntel);
    els.intelEmptySampleBtn.addEventListener('click', loadSampleIntel);
    els.copyIntelBtn.addEventListener('click', copyIntelBrief);

    els.intelSearch.addEventListener('input', () => render(store.getState()));
    els.intelThreatFilter.addEventListener('change', () => render(store.getState()));

    els.intelList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === 'edit-ei') {
        const item = (store.getState().enemyIntel || []).find((r) => r.id === id);
        if (item) openIntelForm(item);
      } else if (action === 'del-ei') {
        deleteIntel(id);
      }
    });
  }

  function init() {
    cacheDom();
    if (!els.intelList) return;
    bindEvents();
    render(store.getState());
  }

  WOS.enemyIntel = {
    init,
    render
  };
})(window);
