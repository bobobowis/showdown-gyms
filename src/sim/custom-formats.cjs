// The game's battle format, built only from upstream rules. Loaded through the sim's own custom-formats hook
// (config/custom-formats), in the browser bundle and in Node tests alike.
exports.Formats = [
  { section: 'Multiverse Gym Challenge' },
  {
    name: '[Gen 9] Multiverse Gym',
    mod: 'gen9',
    ruleset: ['Standard NatDex', 'Max Team Size = 6', '+Malamar-Mega', '+Malamarite'],
    searchShow: false, challengeShow: false, tournamentShow: false,
  },
];
