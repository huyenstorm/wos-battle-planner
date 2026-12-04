/* =========================================================
   WOS Battle Planner — Shared Utilities
   ========================================================= */
(function (global) {
  const WOS = (global.WOS = global.WOS || {});

  const TARGETS = [
    { key: 'castle', label: 'Sunfire Castle', short: 'Castle', icon: '🏰' },
    { key: 'north', label: 'North Turret', short: 'North', icon: '⬆' },
    { key: 'south', label: 'South Turret', short: 'South', icon: '⬇' },
    { key: 'east', label: 'East Turret', short: 'East', icon: '➡' },
    { key: 'west', label: 'West Turret', short: 'West', icon: '⬅' }
  ];

  const ROLES = {
    both: { label: 'Flex Lead', badgeClass: 'role-both' },
    attack: { label: 'Attack Lead', badgeClass: 'role-attack' },
    garrison: { label: 'Garrison Lead', badgeClass: 'role-garrison' }
  };

  function uid(prefix) {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix || 'id'}-${Date.now().toString(36)}-${rand}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return String(Math.floor(Math.abs(n))).padStart(2, '0');
  }

  /**
   * Parses user-entered march time into total integer seconds.
   * Accepts: "", "42", "42s", "1:05", "01:05", "1m 5s", "1m5s"
   * Returns null for empty input, NaN for invalid input.
   */
  function parseMarchSeconds(raw) {
    if (raw === null || raw === undefined) return null;
    const trimmed = String(raw).trim().toLowerCase();
    if (!trimmed) return null;

    // Plain integer seconds: "42" or "42s"
    if (/^\d+s?$/.test(trimmed)) {
      const sec = parseInt(trimmed, 10);
      return sec >= 0 && sec <= 3600 ? sec : NaN;
    }

    // mm:ss format: "1:05" or "01:05"
    const colonMatch = trimmed.match(/^(\d{1,2}):(\d{1,2})$/);
    if (colonMatch) {
      const mins = parseInt(colonMatch[1], 10);
      const secs = parseInt(colonMatch[2], 10);
      if (secs >= 60) return NaN;
      const total = mins * 60 + secs;
      return total >= 0 && total <= 3600 ? total : NaN;
    }

    // "1m 5s" or "1m" format
    const hmMatch = trimmed.match(/^(?:(\d{1,2})\s*m)?\s*(?:(\d{1,2})\s*s)?$/);
    if (hmMatch && (hmMatch[1] || hmMatch[2])) {
      const mins = hmMatch[1] ? parseInt(hmMatch[1], 10) : 0;
      const secs = hmMatch[2] ? parseInt(hmMatch[2], 10) : 0;
      if (secs >= 60) return NaN;
      const total = mins * 60 + secs;
      return total >= 0 && total <= 3600 ? total : NaN;
    }

    return NaN;
  }

  /**
   * Formats integer seconds as m:ss (e.g. 42 -> "0:42", 72 -> "1:12").
   */
  function formatMarchSeconds(seconds) {
    if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
      return '—';
    }
    const s = Math.max(0, Math.round(seconds));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${pad2(rem)}`;
  }

  function formatUtcTime(date) {
    return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`;
  }

  function formatUtcDate(date) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[date.getUTCMonth()]} ${pad2(date.getUTCDate())}, ${date.getUTCFullYear()} UTC`;
  }

  function formatLocalTime(date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  WOS.utils = {
    TARGETS,
    ROLES,
    uid,
    escapeHtml,
    pad2,
    parseMarchSeconds,
    formatMarchSeconds,
    formatUtcTime,
    formatUtcDate,
    formatLocalTime
  };
})(window);
