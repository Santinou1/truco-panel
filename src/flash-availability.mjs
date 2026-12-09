export function flashAvailability(settings) {
  return Number.isSafeInteger(settings?.version) && settings.version > 0
    && typeof settings.enabled === "boolean" ? settings.enabled : null;
}

// Only editable policy fields decide whether a draft's CAS baseline can move.
// Availability and identity labels may change without changing that policy.
export function sameFlashPolicy(first, second) {
  if (!first || !second || !Array.isArray(first.probabilities) || !Array.isArray(second.probabilities)
    || !Array.isArray(first.restrictedPlayers) || !Array.isArray(second.restrictedPlayers)) return false;
  const policy = settings => ({
    probabilities: settings.probabilities.map(row => [row.multiplierBps,row.probabilityBps])
      .sort((left,right) => left[0]-right[0]),
    players: settings.restrictedPlayers.map(player => player.userId).sort(),
  });
  return JSON.stringify(policy(first)) === JSON.stringify(policy(second));
}

export function newerFlashSettings(current, incoming) {
  if (!Number.isSafeInteger(incoming?.version) || incoming.version < 1) return current;
  return !current || incoming.version >= current.version ? incoming : current;
}
