// Team import/validation and battle setup on top of the upstream sim. Takes the sim modules as arguments so the
// same code runs in the browser worker (bundled) and in Node tests (vendor/pokemon-showdown/dist).
export const FORMAT = 'gen9multiversegym';

export function createCore({ Dex, Teams, TeamValidator }) {
  const format = Dex.formats.get(FORMAT);
  if (!format.exists) throw new Error(`format ${FORMAT} missing: custom-formats not loaded`);

  /** Parse Showdown export text, validate it in the game format, and return it packed and re-exported. */
  function importTeam(text) {
    const sets = Teams.import(String(text || ''));
    if (!sets || !sets.length) return { ok: false, problems: ['No Pokémon found. Paste a team in Showdown export format.'] };
    const problems = TeamValidator.get(FORMAT).validateTeam(sets) || [];
    return {
      ok: problems.length === 0,
      problems,
      sets,
      packed: Teams.pack(sets),
      exported: Teams.export(sets),
      species: sets.map(s => Dex.species.get(s.species).name),
    };
  }

  /** Gym level cap: the player's sets are capped at the gym level; leader sets default to it. */
  function atLevel(sets, level, { cap }) {
    return sets.map(s => ({ ...s, level: cap ? Math.min(s.level || 100, level) : (s.level || level) }));
  }

  function battleTeams(playerText, leaderText, level) {
    const p1 = importTeam(playerText);
    if (!p1.ok) throw new Error('player team invalid: ' + p1.problems.join('; '));
    const p2 = importTeam(leaderText);
    if (!p2.ok) throw new Error('leader team invalid: ' + p2.problems.join('; '));
    return {
      p1: Teams.pack(atLevel(p1.sets, level, { cap: true })),
      p2: Teams.pack(atLevel(p2.sets, level, { cap: false })),
    };
  }

  return { format, importTeam, battleTeams };
}
