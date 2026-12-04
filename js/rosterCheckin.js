/* =========================================================
   WOS Battle Planner — Pre-Battle Member Check-In
   & High-Efficiency Auto-Squad Optimizer
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});
  const { utils, store } = WOS;

  const els = {};
  let lastRecommendation = null;

  const ATTACK_HERO_SCORES = {
    'Jessie Lv5': 100,
    'Jasser Lv5': 98,
    'Seo-yoon Lv5': 96,
    'Jeronimo Lv5': 95,
    'Jessie Lv4': 82,
    'Jasser Lv4': 80,
    'Seo-yoon Lv4': 78,
    'Other / Low': 35
  };

  const GARRISON_HERO_SCORES = {
    'Patrick Lv5': 100,
    'Sergey Lv5': 96,
    'Ling Xue Lv5': 94,
    'Walis Bokan Lv5': 90,
    'Patrick Lv4': 82,
    'Sergey Lv4': 80,
    'Other / Low': 35
  };

  const FURNACE_RANK = {
    'FC8': 10,
    'FC7': 9,
    'FC6': 8,
    'FC5': 7,
    'FC4': 6,
    'FC3': 5,
    'FC2': 4,
    'FC1': 3,
    'F30': 2,
    'F29 or below': 1,
    'F30 or below': 1
  };

  const TIER_SCORES = {
    'T11': 100,
    'T10 FC5+': 96,
    'T10 FC4': 92,
    'T10 FC3': 88,
    'T10 FC2': 82,
    'T10 FC1': 76,
    'T10': 70,
    'T9 FC3': 62,
    'T9 FC2': 58,
    'T9 FC1': 54,
    'T9': 48,
    'T8 or below': 30,
    'T8 or lower': 30
  };

  const GEAR_SCORES = {
    'Mythic T2+': 100,
    'Mythic T1': 88,
    'Mythic': 76,
    'Epic T1+': 62,
    'Epic': 50,
    'Rare / Below': 30
  };

  function parseKNumber(raw) {
    if (raw === null || raw === undefined) return 0;
    const str = String(raw).trim().toLowerCase().replace(/,/g, '');
    if (!str) return 0;
    if (str.endsWith('m')) return Math.round(parseFloat(str) * 1000000) || 0;
    if (str.endsWith('k')) return Math.round(parseFloat(str) * 1000) || 0;
    const num = parseFloat(str);
    if (Number.isNaN(num)) return 0;
    // If someone types "350" for troop count (meaning 350k), keep raw if >= 1000, else treat small troop inputs intelligently via placeholder hint
    return Math.round(num);
  }

  function formatCompact(n) {
    const val = Number(n) || 0;
    if (val >= 1000000) return `${(val / 1000000).toFixed(2)}M`;
    if (val >= 1000) return `${Math.round(val / 1000)}k`;
    return String(val);
  }

  function getTierScore(tier) {
    return TIER_SCORES[tier] || 55;
  }

  /* ---------- Efficiency Scoring & Auto-Optimizer ---------- */
  function scorePlayerForAttack(p) {
    const heroScore = ATTACK_HERO_SCORES[p.attackHero] || 35;
    // Attack relies heavily on Marksman + Lancer troop tiers (and Infantry front line)
    const infSc = getTierScore(p.infTier || p.troopTier);
    const lanSc = getTierScore(p.lanTier || p.troopTier);
    const marksSc = getTierScore(p.marksTier || p.troopTier);
    const tierScore = marksSc * 0.45 + infSc * 0.3 + lanSc * 0.25;
    const gearScore = GEAR_SCORES[p.gearTier] || 50;
    const totalTroops = Math.max(1, (p.infantry || 0) + (p.lancer || 0) + (p.marksman || 0));
    const offenseRatio = ((p.marksman || 0) + (p.lancer || 0)) / totalTroops;
    const capScore = Math.min(100, ((p.marchCap || 100000) / 160000) * 100);
    const prefBonus = p.preferredRole === 'attack' ? 12 : p.preferredRole === 'garrison' ? -18 : 0;
    return Math.round(heroScore * 0.42 + tierScore * 0.22 + capScore * 0.16 + gearScore * 0.1 + offenseRatio * 100 * 0.1 + prefBonus);
  }

  function scorePlayerForGarrison(p) {
    const heroScore = GARRISON_HERO_SCORES[p.garrisonHero] || 35;
    // Garrison relies heavily on Infantry + Lancer troop tiers (60/40/0)
    const infSc = getTierScore(p.infTier || p.troopTier);
    const lanSc = getTierScore(p.lanTier || p.troopTier);
    const tierScore = infSc * 0.65 + lanSc * 0.35;
    const gearScore = GEAR_SCORES[p.gearTier] || 50;
    const totalTroops = Math.max(1, (p.infantry || 0) + (p.lancer || 0) + (p.marksman || 0));
    const infRatio = (p.infantry || 0) / totalTroops;
    const capScore = Math.min(100, ((p.marchCap || 100000) / 160000) * 100);
    const speedBonus = p.castleMarchSec != null && p.castleMarchSec <= 45 ? 10 : p.castleMarchSec != null && p.castleMarchSec <= 65 ? 5 : 0;
    const prefBonus = p.preferredRole === 'garrison' ? 14 : p.preferredRole === 'attack' ? -15 : 0;
    return Math.round(heroScore * 0.4 + tierScore * 0.2 + capScore * 0.15 + infRatio * 100 * 0.15 + gearScore * 0.1 + speedBonus + prefBonus);
  }

  function isTopAttackHero(hero) {
    return (ATTACK_HERO_SCORES[hero] || 0) >= 80;
  }

  function isTopGarrisonHero(hero) {
    return (GARRISON_HERO_SCORES[hero] || 0) >= 80;
  }

  /**
   * Builds optimal captain-to-joiner squads:
   * 1. Creates buckets from registered Rally Captains (Attack/Flex -> Attack Rally; Garrison -> Garrison Squad;
   *    if a Flex captain exists and no dedicated Garrison captain exists, creates a Castle Garrison bucket for the strongest Flex/Garrison lead).
   * 2. Pass 1 (Hero Buff Guarantee): Gives every Attack captain up to 4 Lv4/Lv5 Attack-Hero joiners and every Garrison lead up to 4 Lv4/Lv5 Garrison-Hero joiners.
   * 3. Pass 2 (Capacity & Troop-Mix Fill): Distributes remaining joiners by highest role-fit score + balanced march capacity + march time compatibility!
   */
  function runAutoOptimizer(state) {
    const captains = state.captains || [];
    const checkins = state.checkins || [];

    if (captains.length === 0) {
      WOS.ui.showToast('Add Rally Captains in the first tab before running Auto-Assign.');
      return null;
    }
    if (checkins.length === 0) {
      WOS.ui.showToast('Add or collect Player Check-Ins first (or try Sample Check-Ins).');
      return null;
    }

    const captainNamesLower = new Set(captains.map((c) => c.name.trim().toLowerCase()));
    const availableJoiners = checkins.filter((p) => !captainNamesLower.has(p.name.trim().toLowerCase()));

    if (availableJoiners.length === 0) {
      WOS.ui.showToast('All checked-in players are already Rally Captains — add joiners to optimize!');
      return null;
    }

    // Build rally buckets from Captains (sorted by Castle march time so primary leads get top fill)
    const sortedCaps = [...captains].sort((a, b) => {
      const am = a.marchTimes?.castle ?? 999;
      const bm = b.marchTimes?.castle ?? 999;
      return am - bm;
    });

    const buckets = sortedCaps.map((c, idx) => {
      const isGarrison = c.role === 'garrison';
      const label = c.alliance ? `[${c.alliance}] ${c.name}` : c.name;
      return {
        captainId: c.id,
        captainName: label,
        rawName: c.name,
        castleMarchSec: c.marchTimes?.castle ?? null,
        type: isGarrison ? 'garrison' : 'attack',
        squadName: isGarrison
          ? `Garrison — ${c.name}`
          : `Rally Wave #${idx + 1} — ${c.name}`,
        leadHero: isGarrison
          ? 'Patrick / Sergey / Ling Xue'
          : 'Jessie / Jasser / Seo-yoon / Jeronimo',
        ratio: isGarrison ? '60 / 40 / 0' : '50 / 20 / 30',
        heroSlotsFilled: 0,
        totalMarchCap: 0,
        assigned: [] // { player, reason, score, isHeroSlot }
      };
    });

    // If all captains are attack/flex and none are garrison, designate the last flex captain as Garrison if >1 captain
    if (!buckets.some((b) => b.type === 'garrison') && buckets.length > 1) {
      const flexIdx = [...buckets].reverse().findIndex((b) => {
        const cap = captains.find((c) => c.id === b.captainId);
        return cap && cap.role === 'both';
      });
      if (flexIdx >= 0) {
        const realIdx = buckets.length - 1 - flexIdx;
        buckets[realIdx].type = 'garrison';
        buckets[realIdx].squadName = `Castle Garrison — ${buckets[realIdx].rawName}`;
        buckets[realIdx].leadHero = 'Patrick / Sergey / Ling Xue';
        buckets[realIdx].ratio = '60 / 40 / 0';
      }
    }

    const unassigned = new Map(availableJoiners.map((p) => [p.id, p]));

    // Pass 1: Guarantee up to 4 Hero Buff Slots per Captain (round-robin across captains so every rally gets strong buffs!)
    for (let slot = 0; slot < 4; slot++) {
      for (const bucket of buckets) {
        let bestPlayer = null;
        let bestScore = -Infinity;

        unassigned.forEach((p) => {
          const hasRightHero = bucket.type === 'garrison' ? isTopGarrisonHero(p.garrisonHero) : isTopAttackHero(p.attackHero);
          if (!hasRightHero) return;
          const sc = bucket.type === 'garrison' ? scorePlayerForGarrison(p) : scorePlayerForAttack(p);
          if (sc > bestScore) {
            bestScore = sc;
            bestPlayer = p;
          }
        });

        if (bestPlayer) {
          const heroUsed = bucket.type === 'garrison' ? bestPlayer.garrisonHero : bestPlayer.attackHero;
          bucket.assigned.push({
            player: bestPlayer,
            isHeroSlot: true,
            score: bestScore,
            reason: `★ Buff Slot (${heroUsed} · ${bestPlayer.troopTier || 'T10'} · ${formatCompact(bestPlayer.marchCap || 120000)} cap)`
          });
          bucket.heroSlotsFilled += 1;
          bucket.totalMarchCap += bestPlayer.marchCap || 120000;
          unassigned.delete(bestPlayer.id);
        }
      }
    }

    // Pass 2: Assign remaining joiners to the captain where they bring the highest marginal efficiency (balanced by fill)
    const remainingList = Array.from(unassigned.values()).sort(
      (a, b) => (b.marchCap || 0) - (a.marchCap || 0)
    );

    remainingList.forEach((p) => {
      let chosenBucket = null;
      let bestCombined = -Infinity;
      let rawRoleScore = 0;

      buckets.forEach((b) => {
        const roleScore = b.type === 'garrison' ? scorePlayerForGarrison(p) : scorePlayerForAttack(p);
        // Balance load so one captain doesn't get 25 joiners while another gets 4
        const loadPenalty = b.assigned.length * 6;
        // Slight bonus if joiner's Castle march time is close to or faster than captain's for smooth refills
        let marchBonus = 0;
        if (b.type === 'garrison' && p.castleMarchSec != null && p.castleMarchSec <= 45) {
          marchBonus = 8;
        }
        const combined = roleScore + marchBonus - loadPenalty;
        if (combined > bestCombined) {
          bestCombined = combined;
          chosenBucket = b;
          rawRoleScore = roleScore;
        }
      });

      if (chosenBucket) {
        const heroHint = chosenBucket.type === 'garrison' ? p.garrisonHero : p.attackHero;
        const troopTag = chosenBucket.type === 'garrison'
          ? `${formatCompact(p.infantry || 0)} Inf`
          : `${formatCompact((p.marksman || 0) + (p.lancer || 0))} Marks/Lan`;
        chosenBucket.assigned.push({
          player: p,
          isHeroSlot: false,
          score: rawRoleScore,
          reason: `${p.troopTier || 'T10'} · ${troopTag} · ${heroHint || 'Fill'}`
        });
        chosenBucket.totalMarchCap += p.marchCap || 120000;
      }
    });

    return buckets;
  }

  /* ---------- Store / Firebase Mutations ---------- */
  function handleCheckinSubmit(e) {
    e.preventDefault();
    const name = els.ciName.value.trim();
    if (!name) {
      WOS.ui.showToast('Please enter your In-Game Player Name.');
      els.ciName.focus();
      return;
    }

    const castleMarchSec = utils.parseMarchSeconds(els.ciCastleMarch.value);
    if (Number.isNaN(castleMarchSec)) {
      WOS.ui.showToast('Invalid Castle March time (use e.g. 42 or 1:05).');
      return;
    }

    const existingId = els.ciId.value;
    const profile = {
      id: existingId || utils.uid('mem'),
      name,
      alliance: els.ciAlliance.value.trim().replace(/^\[|\]$/g, ''),
      power: els.ciPower.value.trim(),
      furnace: els.ciFurnace.value,
      troopTier: els.ciTroopTier.value,
      gearTier: els.ciGearTier.value,
      marchCap: parseKNumber(els.ciMarchCap.value) || 120000,
      infantry: parseKNumber(els.ciInfantry.value),
      infTier: els.ciInfTier ? els.ciInfTier.value : els.ciTroopTier.value,
      lancer: parseKNumber(els.ciLancer.value),
      lanTier: els.ciLanTier ? els.ciLanTier.value : els.ciTroopTier.value,
      marksman: parseKNumber(els.ciMarksman.value),
      marksTier: els.ciMarksTier ? els.ciMarksTier.value : els.ciTroopTier.value,
      attackHero: els.ciAttackHero.value,
      garrisonHero: els.ciGarrisonHero.value,
      offenseLineup: els.ciOffenseLineup ? els.ciOffenseLineup.value.trim() : '',
      defenseLineup: els.ciDefenseLineup ? els.ciDefenseLineup.value.trim() : '',
      captainLineup: els.ciCaptainLineup ? els.ciCaptainLineup.value.trim() : '',
      charms: els.ciCharms ? els.ciCharms.value.trim() : '',
      preferredRole: els.ciPreferredRole.value,
      castleMarchSec,
      notes: els.ciNotes.value.trim(),
      updatedAt: store.getServerNow()
    };

    // Route through Live Room check-in writer if connected (allows alliance members to self-submit even in Viewer Mode!)
    if (WOS.liveRoom && WOS.liveRoom.submitCheckin && WOS.liveRoom.isConnected && WOS.liveRoom.isConnected()) {
      WOS.liveRoom.submitCheckin(profile);
    } else {
      store.update((s) => {
        if (!Array.isArray(s.checkins)) s.checkins = [];
        const idx = s.checkins.findIndex((c) => c.id === profile.id);
        if (idx >= 0) s.checkins[idx] = profile;
        else s.checkins.push(profile);
      });
    }

    els.checkinForm.reset();
    els.ciId.value = '';
    els.ciSubmitBtn.textContent = '✓ Submit Battle Profile';
    WOS.ui.showToast(existingId ? `Updated ${profile.name}'s profile` : `Checked in ${profile.name}!`);
  }

  function editCheckin(id) {
    const p = (store.getState().checkins || []).find((c) => c.id === id);
    if (!p) return;
    els.ciId.value = p.id;
    els.ciName.value = p.name || '';
    els.ciAlliance.value = p.alliance || '';
    els.ciPower.value = p.power || '';
    els.ciFurnace.value = p.furnace || 'FC1';
    els.ciTroopTier.value = p.troopTier || 'T10';
    els.ciGearTier.value = p.gearTier || 'Epic T1+';
    els.ciMarchCap.value = p.marchCap ? formatCompact(p.marchCap) : '';
    els.ciInfantry.value = p.infantry ? formatCompact(p.infantry) : '';
    if (els.ciInfTier) els.ciInfTier.value = p.infTier || p.troopTier || 'T10';
    els.ciLancer.value = p.lancer ? formatCompact(p.lancer) : '';
    if (els.ciLanTier) els.ciLanTier.value = p.lanTier || p.troopTier || 'T10';
    els.ciMarksman.value = p.marksman ? formatCompact(p.marksman) : '';
    if (els.ciMarksTier) els.ciMarksTier.value = p.marksTier || p.troopTier || 'T10';
    els.ciAttackHero.value = p.attackHero || 'Jessie Lv5';
    els.ciGarrisonHero.value = p.garrisonHero || 'Patrick Lv5';
    if (els.ciOffenseLineup) els.ciOffenseLineup.value = p.offenseLineup || p.mainHeroes || '';
    if (els.ciDefenseLineup) els.ciDefenseLineup.value = p.defenseLineup || '';
    if (els.ciCaptainLineup) els.ciCaptainLineup.value = p.captainLineup || '';
    if (els.ciCharms) els.ciCharms.value = p.charms || '';
    els.ciPreferredRole.value = p.preferredRole || 'either';
    els.ciCastleMarch.value = p.castleMarchSec != null ? utils.formatMarchSeconds(p.castleMarchSec) : '';
    els.ciNotes.value = p.notes || '';
    els.ciSubmitBtn.textContent = `Update ${p.name}`;
    els.checkinForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function findLinkedCaptain(state, profile) {
    const caps = state.captains || [];
    const nameLower = (profile.name || '').trim().toLowerCase();
    return caps.find((c) => c.checkinId === profile.id || (c.name || '').trim().toLowerCase() === nameLower) || null;
  }

  function togglePromoteCaptain(checkinId) {
    const state = store.getState();
    const p = (state.checkins || []).find((c) => c.id === checkinId);
    if (!p) return;

    const existing = findLinkedCaptain(state, p);
    if (existing) {
      if (!global.confirm(`Demote ${p.name} from Rally Captain back to Joiner?`)) return;
      store.deleteCaptain(existing.id);
      WOS.ui.showToast(`Removed ${p.name} from Rally Captains`);
      return;
    }

    const role = p.preferredRole === 'attack' ? 'attack' : p.preferredRole === 'garrison' ? 'garrison' : 'both';
    const powerSummary = [p.power, p.furnace, p.troopTier].filter(Boolean).join(' · ');
    const noteParts = [
      p.captainLineup ? `Lead: ${p.captainLineup}` : null,
      !p.captainLineup && p.offenseLineup ? `Off: ${p.offenseLineup}` : null,
      p.defenseLineup ? `Def: ${p.defenseLineup}` : null,
      p.gearTier,
      p.charms
    ].filter(Boolean);

    const captain = {
      id: utils.uid('cap'),
      checkinId: p.id,
      name: p.name,
      alliance: p.alliance || '',
      role,
      power: powerSummary,
      marchTimes: {
        castle: p.castleMarchSec != null ? p.castleMarchSec : null,
        north: null,
        south: null,
        east: null,
        west: null
      },
      notes: noteParts.join(' · ').slice(0, 120)
    };

    store.upsertCaptain(captain);
    WOS.ui.showToast(`⭐ Promoted ${p.name} to Rally Captain! (Add turret marches in Captains tab)`);
  }

  function deleteCheckin(id) {
    const p = (store.getState().checkins || []).find((c) => c.id === id);
    if (!p) return;
    if (!global.confirm(`Remove ${p.name} from pre-battle check-ins?`)) return;
    if (WOS.liveRoom && WOS.liveRoom.deleteCheckin && WOS.liveRoom.isConnected && WOS.liveRoom.isConnected()) {
      WOS.liveRoom.deleteCheckin(id);
    } else {
      store.update((s) => {
        s.checkins = (s.checkins || []).filter((c) => c.id !== id);
      });
    }
    WOS.ui.showToast(`Removed ${p.name}`);
  }

  function loadSampleCheckins() {
    if ((store.getState().checkins || []).length > 0 && !global.confirm('Replace current check-ins with 12 sample alliance members?')) {
      return;
    }
    const samples = [
      { name: 'Nova', alliance: 'OUT', power: '98M', furnace: 'FC3', troopTier: 'T10 FC3', infTier: 'T10 FC3', lanTier: 'T10 FC2', marksTier: 'T10 FC3', gearTier: 'Mythic T1', charms: 'Lv.5 Charms', marchCap: 148000, infantry: 280000, lancer: 210000, marksman: 360000, attackHero: 'Jessie Lv5', garrisonHero: 'Patrick Lv5', offenseLineup: 'Jessie / Flint / Alonso', defenseLineup: 'Patrick / Flint / Molly', captainLineup: 'Jeronimo / Flint / Alonso', preferredRole: 'attack', castleMarchSec: 39, notes: 'FC3 Inf + Marks ready' },
      { name: 'Kael', alliance: 'OUT', power: '86M', furnace: 'FC2', troopTier: 'T10 FC2', infTier: 'T10 FC2', lanTier: 'T10 FC1', marksTier: 'T10 FC2', gearTier: 'Mythic', charms: 'Lv.4 Charms', marchCap: 138000, infantry: 240000, lancer: 190000, marksman: 310000, attackHero: 'Jasser Lv5', garrisonHero: 'Sergey Lv5', offenseLineup: 'Jasser / Molly / Bahiti', defenseLineup: 'Sergey / Flint / Molly', captainLineup: '', preferredRole: 'attack', castleMarchSec: 44, notes: '' },
      { name: 'Ragnar', alliance: 'OUT', power: '104M', furnace: 'FC3', troopTier: 'T10 FC3', infTier: 'T10 FC3', lanTier: 'T10 FC3', marksTier: 'T10 FC2', gearTier: 'Mythic T1', charms: 'Lv.5 Inf Charms', marchCap: 152000, infantry: 420000, lancer: 250000, marksman: 180000, attackHero: 'Jeronimo Lv5', garrisonHero: 'Patrick Lv5', offenseLineup: 'Jeronimo / Philly / Alonso', defenseLineup: 'Patrick / Sergey / Philly', captainLineup: 'Jeronimo / Philly / Alonso', preferredRole: 'garrison', castleMarchSec: 36, notes: 'Infantry specialist' },
      { name: 'Yuki', alliance: 'OUT', power: '74M', furnace: 'FC1', troopTier: 'T10 FC1', infTier: 'T10 FC1', lanTier: 'T10', marksTier: 'T10 FC1', gearTier: 'Epic T1+', marchCap: 128000, infantry: 210000, lancer: 170000, marksman: 280000, attackHero: 'Seo-yoon Lv5', garrisonHero: 'Ling Xue Lv5', preferredRole: 'either', castleMarchSec: 47, notes: '' },
      { name: 'Soren', alliance: 'OUT', power: '89M', furnace: 'FC2', troopTier: 'T10 FC2', infTier: 'T10 FC2', lanTier: 'T10 FC2', marksTier: 'T10 FC1', gearTier: 'Mythic', marchCap: 140000, infantry: 360000, lancer: 220000, marksman: 160000, attackHero: 'Jessie Lv5', garrisonHero: 'Sergey Lv5', preferredRole: 'garrison', castleMarchSec: 38, notes: 'Fast Castle refill' },
      { name: 'Luna', alliance: 'OUT', power: '68M', furnace: 'F30', troopTier: 'T10', infTier: 'T10', lanTier: 'T10', marksTier: 'T10', gearTier: 'Epic T1+', marchCap: 122000, infantry: 190000, lancer: 165000, marksman: 250000, attackHero: 'Jessie Lv5', garrisonHero: 'Patrick Lv4', preferredRole: 'attack', castleMarchSec: 46, notes: '' },
      { name: 'Dante', alliance: 'OUT', power: '81M', furnace: 'FC2', troopTier: 'T10 FC1', infTier: 'T10 FC2', lanTier: 'T10 FC1', marksTier: 'T10 FC1', gearTier: 'Mythic', marchCap: 135000, infantry: 240000, lancer: 200000, marksman: 290000, attackHero: 'Jasser Lv5', garrisonHero: 'Walis Bokan Lv5', preferredRole: 'either', castleMarchSec: 42, notes: '' },
      { name: 'Freya', alliance: 'OUT', power: '72M', furnace: 'FC1', troopTier: 'T10 FC1', infTier: 'T10 FC1', lanTier: 'T10 FC1', marksTier: 'T10', gearTier: 'Epic T1+', marchCap: 130000, infantry: 330000, lancer: 210000, marksman: 140000, attackHero: 'Seo-yoon Lv4', garrisonHero: 'Patrick Lv5', preferredRole: 'garrison', castleMarchSec: 41, notes: 'Garrison refill ready' },
      { name: 'Boreal', alliance: 'OUT', power: '58M', furnace: 'F30', troopTier: 'T10', infTier: 'T10', lanTier: 'T9', marksTier: 'T10', gearTier: 'Epic', marchCap: 115000, infantry: 170000, lancer: 140000, marksman: 220000, attackHero: 'Jessie Lv5', garrisonHero: 'Sergey Lv4', preferredRole: 'either', castleMarchSec: 53, notes: '' },
      { name: 'Aegis', alliance: 'OUT', power: '77M', furnace: 'FC1', troopTier: 'T10 FC1', infTier: 'T10 FC1', lanTier: 'T10 FC1', marksTier: 'T10', gearTier: 'Epic T1+', marchCap: 132000, infantry: 380000, lancer: 195000, marksman: 120000, attackHero: 'Other / Low', garrisonHero: 'Ling Xue Lv5', preferredRole: 'garrison', castleMarchSec: 35, notes: 'Parked right on Castle' },
      { name: 'Kira', alliance: 'OUT', power: '49M', furnace: 'F29 or below', troopTier: 'T9', infTier: 'T9', lanTier: 'T9', marksTier: 'T9', gearTier: 'Epic', marchCap: 105000, infantry: 150000, lancer: 130000, marksman: 190000, attackHero: 'Seo-yoon Lv5', garrisonHero: 'Patrick Lv5', preferredRole: 'either', castleMarchSec: 50, notes: '' },
      { name: 'Tundra', alliance: 'OUT', power: '54M', furnace: 'F30', troopTier: 'T9 FC1', infTier: 'T10', lanTier: 'T9 FC1', marksTier: 'T9 FC1', gearTier: 'Epic', marchCap: 112000, infantry: 200000, lancer: 145000, marksman: 165000, attackHero: 'Jessie Lv4', garrisonHero: 'Patrick Lv5', preferredRole: 'either', castleMarchSec: 49, notes: '' }
    ].map((s) => ({ ...s, id: utils.uid('mem'), updatedAt: store.getServerNow() }));

    if (WOS.liveRoom && WOS.liveRoom.replaceAllCheckins && WOS.liveRoom.isConnected && WOS.liveRoom.isConnected()) {
      WOS.liveRoom.replaceAllCheckins(samples);
    } else {
      store.update((st) => {
        st.checkins = samples;
      });
    }
    WOS.ui.showToast('Loaded 12 sample alliance member profiles');
  }

  function applyRecommendationToSquads() {
    if (!lastRecommendation || lastRecommendation.length === 0) return;
    if ((store.getState().squads || []).length > 0 && !global.confirm('Replace existing squads in the Squads & Buffs tab with these optimized assignments?')) {
      return;
    }

    const newSquads = lastRecommendation.map((b) => ({
      id: utils.uid('sq'),
      name: b.squadName,
      type: b.type,
      captainName: b.captainName,
      leadHero: b.leadHero,
      ratio: b.ratio,
      members: b.assigned.map((a) => (a.isHeroSlot ? `★ ${a.player.name}` : a.player.name))
    }));

    store.update((s) => {
      s.squads = newSquads;
    });
    WOS.ui.showToast('Applied optimized assignments to Squads & Buffs!');
    WOS.ui.switchTab('squads');
  }

  function copyRecommendations() {
    if (!lastRecommendation || lastRecommendation.length === 0) {
      WOS.ui.showToast('Run Auto-Assign first.');
      return;
    }
    const lines = ['⚡ **WOS OPTIMAL RALLY JOINER ASSIGNMENTS**', '_(★ = Priority 1st-4 Hero Buff Slot)_', ''];
    lastRecommendation.forEach((b) => {
      const marchTxt = b.castleMarchSec != null ? ` · Castle March ${utils.formatMarchSeconds(b.castleMarchSec)}` : '';
      lines.push(`**${b.squadName}** (Lead: **${b.captainName}**${marchTxt})`);
      lines.push(`• 1st Hero: \`${b.leadHero}\` · Ratio: \`${b.ratio}\` · Est. Fill: \`${formatCompact(b.totalMarchCap)}\``);
      b.assigned.forEach((a) => {
        const star = a.isHeroSlot ? '★ ' : '• ';
        lines.push(`  ${star}**${a.player.name}** — ${a.reason}`);
      });
      lines.push('');
    });

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(
        () => WOS.ui.showToast('Copied Optimized Squad Assignments!'),
        () => WOS.ui.showToast('Copy failed')
      );
    }
  }

  /* ---------- Rendering ---------- */
  function renderRecommendations(buckets) {
    if (!buckets || buckets.length === 0) {
      els.optResultsWrap.classList.add('hidden');
      return;
    }
    els.optResultsWrap.classList.remove('hidden');

    els.optResultsGrid.innerHTML = buckets
      .map((b) => {
        const typeBadge = b.type === 'garrison'
          ? '<span class="role-badge role-garrison">Garrison</span>'
          : '<span class="role-badge role-attack">Attack Rally</span>';
        const rows = b.assigned.length
          ? b.assigned
              .map(
                (a) => `
                  <div class="opt-member-row ${a.isHeroSlot ? 'is-hero-slot' : ''}">
                    <div class="opt-member-name">
                      <strong>${a.isHeroSlot ? '★ ' : ''}${utils.escapeHtml(a.player.name)}</strong>
                      <span class="opt-score">${a.score} pts</span>
                    </div>
                    <div class="opt-member-reason">${utils.escapeHtml(a.reason)}</div>
                  </div>`
              )
              .join('')
          : '<div class="captain-meta">No joiners assigned</div>';

        return `
          <div class="squad-card">
            <div class="squad-card-top">
              <div>
                <h4 class="squad-title">${utils.escapeHtml(b.squadName)}</h4>
                <div class="squad-captain">
                  ${utils.escapeHtml(b.captainName)}
                  ${b.castleMarchSec != null ? `· Castle ${utils.formatMarchSeconds(b.castleMarchSec)}` : ''}
                </div>
              </div>
              ${typeBadge}
            </div>
            <div class="squad-rules-box">
              <div><span class="rule-k">Hero Buff Slots Filled:</span> <span class="rule-v accent-ice">${b.heroSlotsFilled}/4</span></div>
              <div><span class="rule-k">Combined March Cap:</span> <span class="rule-v accent-amber">${formatCompact(b.totalMarchCap)}</span> (${b.assigned.length} joiners)</div>
              <div><span class="rule-k">Ratio:</span> <span class="rule-v">${b.ratio}</span></div>
            </div>
            <div class="opt-members-list">${rows}</div>
          </div>`;
      })
      .join('');
  }

  function matchesFurnaceFilter(p, filterVal) {
    if (!filterVal || filterVal === 'all') return true;
    const f = p.furnace || '';
    if (filterVal === 'FC4+') return (FURNACE_RANK[f] || 0) >= 6;
    if (filterVal === 'FC_ANY') return (FURNACE_RANK[f] || 0) >= 3;
    return f === filterVal;
  }

  function matchesTierFilter(p, filterVal) {
    if (!filterVal || filterVal === 'all') return true;
    const tiers = [p.troopTier, p.infTier, p.lanTier, p.marksTier].filter(Boolean);
    if (tiers.length === 0) return false;
    if (filterVal === 'T10 FC3+') return tiers.some((t) => getTierScore(t) >= 88);
    if (filterVal === 'T10_ANY') return tiers.some((t) => /^T1[01]/i.test(t));
    if (filterVal === 'T9_FC') return tiers.some((t) => /^T9 FC/i.test(t));
    return tiers.includes(filterVal);
  }

  function getFilteredSortedCheckins(checkins) {
    const query = (els.ciSearch?.value || '').trim().toLowerCase();
    const fFilter = els.ciFurnaceFilter?.value || 'all';
    const tFilter = els.ciTierFilter?.value || 'all';
    const sortBy = els.ciSortBy?.value || 'cap-desc';

    const filtered = checkins.filter((p) => {
      if (!matchesFurnaceFilter(p, fFilter)) return false;
      if (!matchesTierFilter(p, tFilter)) return false;
      if (!query) return true;
      const hay = `${p.name} ${p.alliance} ${p.furnace} ${p.troopTier} ${p.attackHero} ${p.garrisonHero} ${p.offenseLineup} ${p.defenseLineup} ${p.captainLineup} ${p.notes}`.toLowerCase();
      return hay.includes(query);
    });

    filtered.sort((a, b) => {
      if (sortBy === 'name-asc') return (a.name || '').localeCompare(b.name || '');
      if (sortBy === 'furnace-desc') {
        return (FURNACE_RANK[b.furnace] || 0) - (FURNACE_RANK[a.furnace] || 0) || (b.marchCap || 0) - (a.marchCap || 0);
      }
      if (sortBy === 'march-asc') {
        const am = a.castleMarchSec ?? 9999;
        const bm = b.castleMarchSec ?? 9999;
        return am - bm || (a.name || '').localeCompare(b.name || '');
      }
      return (b.marchCap || 0) - (a.marchCap || 0);
    });

    return filtered;
  }

  function render(state) {
    if (!els.checkinTableBody) return;
    const checkins = state.checkins || [];
    els.checkinCountBadge.textContent = checkins.length;
    els.checkinKpiCount.textContent = checkins.length;

    const totalInf = checkins.reduce((sum, p) => sum + (p.infantry || 0), 0);
    const totalLan = checkins.reduce((sum, p) => sum + (p.lancer || 0), 0);
    const totalMarks = checkins.reduce((sum, p) => sum + (p.marksman || 0), 0);
    const fcCount = checkins.filter((p) => /^FC/i.test(p.furnace || '')).length;
    const t10Count = checkins.filter((p) => /^T1[01]/i.test(p.troopTier || p.infTier || '')).length;

    els.checkinKpiTroops.textContent = formatCompact(totalInf + totalLan + totalMarks);
    els.checkinKpiBreakdown.textContent = `Inf ${formatCompact(totalInf)} · Lan ${formatCompact(totalLan)} · Marks ${formatCompact(totalMarks)}`;
    els.checkinKpiT11.textContent = `${fcCount} FC · ${t10Count} T10+`;

    if (checkins.length === 0) {
      els.checkinEmpty.classList.remove('hidden');
      els.checkinTableWrap.classList.add('hidden');
      return;
    }

    els.checkinEmpty.classList.add('hidden');
    els.checkinTableWrap.classList.remove('hidden');

    const sorted = getFilteredSortedCheckins(checkins);
    if (sorted.length === 0) {
      els.checkinTableBody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center; padding: 26px; color: var(--text-secondary);">
            No battle profiles match the selected Furnace / Troop Tier filter.
          </td>
        </tr>`;
      return;
    }
    els.checkinTableBody.innerHTML = sorted
      .map((p) => {
        const isCaptain = Boolean(findLinkedCaptain(state, p));
        const allianceTag = p.alliance ? `<span class="alliance-tag">[${utils.escapeHtml(p.alliance)}]</span>` : '';
        const capPill = isCaptain ? '<span class="captain-promoted-pill">★ Captain</span>' : '';
        const infT = p.infTier || p.troopTier || 'T10';
        const lanT = p.lanTier || p.troopTier || 'T10';
        const marksT = p.marksTier || p.troopTier || 'T10';
        const mixedTiers = infT !== lanT || lanT !== marksT;
        const troopHtml = mixedTiers
          ? `<div class="troop-stack">
               <span>Inf ${formatCompact(p.infantry)} <em>(${utils.escapeHtml(infT)})</em></span>
               <span>Lan ${formatCompact(p.lancer)} <em>(${utils.escapeHtml(lanT)})</em></span>
               <span>Mrk ${formatCompact(p.marksman)} <em>(${utils.escapeHtml(marksT)})</em></span>
             </div>`
          : `${formatCompact(p.infantry)} / ${formatCompact(p.lancer)} / ${formatCompact(p.marksman)}`;

        const lineupLines = [
          p.offenseLineup ? `<div class="lineup-mini"><span>Off:</span> ${utils.escapeHtml(p.offenseLineup)}</div>` : '',
          p.defenseLineup ? `<div class="lineup-mini"><span>Def:</span> ${utils.escapeHtml(p.defenseLineup)}</div>` : '',
          p.captainLineup ? `<div class="lineup-mini is-lead"><span>Lead:</span> ${utils.escapeHtml(p.captainLineup)}</div>` : ''
        ].filter(Boolean).join('');

        return `
          <tr class="${isCaptain ? 'row-is-captain' : ''}">
            <td>
              <div class="captain-cell">
                <div class="captain-name-line">${allianceTag}<span>${utils.escapeHtml(p.name)}</span>${capPill}</div>
                <div class="captain-meta">${utils.escapeHtml([p.furnace, p.power, p.gearTier, p.charms].filter(Boolean).join(' · '))}</div>
              </div>
            </td>
            <td><strong>${utils.escapeHtml(p.troopTier || 'T10')}</strong><div class="captain-meta">Cap ${formatCompact(p.marchCap)}</div></td>
            <td class="col-num" style="font-size:0.8rem;">${troopHtml}</td>
            <td>
              <div style="font-size:0.78rem;">⚔ ${utils.escapeHtml(p.attackHero || '—')} · 🛡 ${utils.escapeHtml(p.garrisonHero || '—')}</div>
              ${lineupLines}
            </td>
            <td class="col-num">${p.castleMarchSec != null ? `<span class="march-val">${utils.formatMarchSeconds(p.castleMarchSec)}</span>` : '<span class="march-empty">—</span>'}</td>
            <td class="col-actions">
              <div class="row-actions">
                <button type="button" class="btn ${isCaptain ? 'btn-amber' : 'btn-secondary'} btn-xs commander-only" data-action="promote-ci" data-id="${utils.escapeHtml(p.id)}" title="${isCaptain ? 'Remove from Rally Captains' : 'Promote to Rally Captain'}">
                  ${isCaptain ? '★ Captain' : '⭐ Make Captain'}
                </button>
                <button type="button" class="btn btn-ghost btn-xs" data-action="edit-ci" data-id="${utils.escapeHtml(p.id)}">Edit</button>
                <button type="button" class="btn btn-danger-ghost btn-xs commander-only" data-action="del-ci" data-id="${utils.escapeHtml(p.id)}">✕</button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  /* ---------- DOM & Events ---------- */
  function cacheDom() {
    els.checkinCountBadge = document.getElementById('checkinCountBadge');
    els.checkinKpiCount = document.getElementById('ciKpiCount');
    els.checkinKpiTroops = document.getElementById('ciKpiTroops');
    els.checkinKpiBreakdown = document.getElementById('ciKpiBreakdown');
    els.checkinKpiT11 = document.getElementById('ciKpiT11');

    els.checkinForm = document.getElementById('checkinForm');
    els.ciId = document.getElementById('ciId');
    els.ciName = document.getElementById('ciName');
    els.ciAlliance = document.getElementById('ciAlliance');
    els.ciPower = document.getElementById('ciPower');
    els.ciFurnace = document.getElementById('ciFurnace');
    els.ciTroopTier = document.getElementById('ciTroopTier');
    els.ciGearTier = document.getElementById('ciGearTier');
    els.ciMarchCap = document.getElementById('ciMarchCap');
    els.ciInfantry = document.getElementById('ciInfantry');
    els.ciInfTier = document.getElementById('ciInfTier');
    els.ciLancer = document.getElementById('ciLancer');
    els.ciLanTier = document.getElementById('ciLanTier');
    els.ciMarksman = document.getElementById('ciMarksman');
    els.ciMarksTier = document.getElementById('ciMarksTier');
    els.ciAttackHero = document.getElementById('ciAttackHero');
    els.ciGarrisonHero = document.getElementById('ciGarrisonHero');
    els.ciOffenseLineup = document.getElementById('ciOffenseLineup');
    els.ciDefenseLineup = document.getElementById('ciDefenseLineup');
    els.ciCaptainLineup = document.getElementById('ciCaptainLineup');
    els.ciCharms = document.getElementById('ciCharms');
    els.ciPreferredRole = document.getElementById('ciPreferredRole');
    els.ciCastleMarch = document.getElementById('ciCastleMarch');
    els.ciNotes = document.getElementById('ciNotes');
    els.ciSubmitBtn = document.getElementById('ciSubmitBtn');

    els.loadSampleCheckinsBtn = document.getElementById('ciLoadSampleBtn');
    els.runOptimizerBtn = document.getElementById('ciRunOptimizerBtn');
    els.optResultsWrap = document.getElementById('ciOptResultsWrap');
    els.optResultsGrid = document.getElementById('ciOptResultsGrid');
    els.applyOptBtn = document.getElementById('ciApplyOptBtn');
    els.copyOptBtn = document.getElementById('ciCopyOptBtn');

    els.checkinEmpty = document.getElementById('ciEmptyState');
    els.checkinTableWrap = document.getElementById('ciTableWrap');
    els.checkinTableBody = document.getElementById('ciTableBody');
    els.ciSearch = document.getElementById('ciSearch');
    els.ciFurnaceFilter = document.getElementById('ciFurnaceFilter');
    els.ciTierFilter = document.getElementById('ciTierFilter');
    els.ciSortBy = document.getElementById('ciSortBy');
  }

  function bindEvents() {
    els.checkinForm.addEventListener('submit', handleCheckinSubmit);
    // Changing Default Troop Level conveniently updates all 3 camp tier selectors
    els.ciTroopTier.addEventListener('change', () => {
      const val = els.ciTroopTier.value;
      if (els.ciInfTier) els.ciInfTier.value = val;
      if (els.ciLanTier) els.ciLanTier.value = val;
      if (els.ciMarksTier) els.ciMarksTier.value = val;
    });
    els.loadSampleCheckinsBtn.addEventListener('click', loadSampleCheckins);

    els.runOptimizerBtn.addEventListener('click', () => {
      const buckets = runAutoOptimizer(store.getState());
      if (buckets) {
        lastRecommendation = buckets;
        renderRecommendations(buckets);
        els.optResultsWrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        WOS.ui.showToast(`Optimized joiners across ${buckets.length} rally captain(s)!`);
      }
    });

    els.applyOptBtn.addEventListener('click', applyRecommendationToSquads);
    els.copyOptBtn.addEventListener('click', copyRecommendations);

    if (els.ciSearch) els.ciSearch.addEventListener('input', () => render(store.getState()));
    if (els.ciFurnaceFilter) els.ciFurnaceFilter.addEventListener('change', () => render(store.getState()));
    if (els.ciTierFilter) els.ciTierFilter.addEventListener('change', () => render(store.getState()));
    if (els.ciSortBy) els.ciSortBy.addEventListener('change', () => render(store.getState()));

    els.checkinTableBody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'promote-ci') togglePromoteCaptain(btn.dataset.id);
      else if (btn.dataset.action === 'edit-ci') editCheckin(btn.dataset.id);
      else if (btn.dataset.action === 'del-ci') deleteCheckin(btn.dataset.id);
    });
  }

  function init() {
    cacheDom();
    if (!els.checkinForm) return;
    bindEvents();
    render(store.getState());
  }

  WOS.rosterCheckin = {
    init,
    render
  };
})(window);
