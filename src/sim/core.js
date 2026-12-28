// Team import/validation and battle setup on top of the upstream sim. Takes the sim modules as arguments so the
// same code runs in the browser worker (bundled) and in Node tests (vendor/pokemon-showdown/dist).
import { carryVariants, variantProblems, emptyCatalog, toID } from '../variants.js';

export const FORMAT = 'gen9multiversegym';

export function createCore({ Dex, Teams, TeamValidator }) {
  const format = Dex.formats.get(FORMAT);
  if (!format.exists) throw new Error(`format ${FORMAT} missing: custom-formats not loaded`);

  /**
   * Parse Showdown export text, validate it in the game format, and return it packed and re-exported. Sprite variant
   * lines (src/variants.js) are checked against `variants` (the content's catalog; false skips the check, as for a
   * battle, which never reads them) and kept in the export.
   */
  function importTeam(text, { variants = emptyCatalog() } = {}) {
    text = String(text || '');
    const sets = Teams.import(text);
    if (!sets || !sets.length) return { ok: false, problems: ['No Pokémon found. Paste a team in Showdown export format.'] };
    const problems = [...(TeamValidator.get(FORMAT).validateTeam(sets) || []),
      ...(variants === false ? [] : variantProblems(text, variants || emptyCatalog(), id => toID(Dex.species.get(id).baseSpecies)))];
    return {
      ok: problems.length === 0,
      problems,
      sets,
      packed: Teams.pack(sets),
      exported: carryVariants(text, Teams.export(sets)),
      species: sets.map(s => Dex.species.get(s.species).name),
    };
  }

  /** Explicit "Level: N" per set in Showdown export text (Teams.import fills in 100 when it is missing). */
  function explicitLevels(text) {
    const blocks = String(text).split(/\r?\n\s*\r?\n/).filter(b => b.trim());
    return blocks.map(b => +(/^\s*Level:\s*(\d+)/mi.exec(b)?.[1]) || null);
  }

  /** Gym levels: the player's sets are capped at the gym level; a leader set uses its Level line, else the gym level. */
  function battleTeams(playerText, leaderText, level) {
    const p1 = importTeam(playerText, { variants: false });
    if (!p1.ok) throw new Error('player team invalid: ' + p1.problems.join('; '));
    const p2 = importTeam(leaderText, { variants: false });
    if (!p2.ok) throw new Error('leader team invalid: ' + p2.problems.join('; '));
    const p1lv = explicitLevels(playerText), p2lv = explicitLevels(leaderText);
    const own = (lv, i, n) => (lv.length === n ? lv[i] : null);
    return {
      p1: Teams.pack(p1.sets.map((s, i) => ({ ...s, level: Math.min(own(p1lv, i, p1.sets.length) || 100, level) }))),
      p2: Teams.pack(p2.sets.map((s, i) => ({ ...s, level: own(p2lv, i, p2.sets.length) || level }))),
    };
  }

  return { format, importTeam, battleTeams };
}
