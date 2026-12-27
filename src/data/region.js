// Region "Ashvale": original trainers, gyms and badges.
export const REGION = {
  id: 'ashvale',
  name: 'Ashvale',
  gyms: [
    { id: 'dunewatch', name: 'Dunewatch Gym', leader: 'Sable, the Dune Warden', badge: 'Sand Seal Badge', color: '#c9a25a',
      intro: 'The desert does not forgive. Neither do I.', level: 50,
      team: ['quartzling', 'duneshell', 'sandwraith'], unlocks: ['duneshell', 'sandwraith'] },
    { id: 'ironfist', name: 'Ironfist Dojo', leader: 'Kael Stormfist', badge: 'Knuckle Badge', color: '#d9583b',
      intro: 'Show me your limit, then break it!', level: 55, requires: 1,
      team: ['gustkit', 'kilnox', 'brawlgor', 'titanfist'], unlocks: ['kilnox', 'titanfist'] },
    { id: 'tidecourt', name: 'Tidecourt Gym', leader: 'Nyra of the Tides', badge: 'Pearl Badge', color: '#3b8fd9',
      intro: 'The tide always comes back. Can you?', level: 60, requires: 2,
      team: ['frostmaw', 'rillotter', 'lumenmoth', 'reefjaw', 'coralith'], unlocks: ['reefjaw', 'coralith'] },
    { id: 'citadel', name: 'Iron Citadel', leader: 'Regent Vorn', badge: 'Crown Badge', color: '#6b6f80',
      intro: 'You stand before a sovereign. Kneel, or be made to.', level: 65, requires: 3,
      team: ['thornback', 'frostmaw', 'gloomwisp', 'coglord', 'stormdrake', 'hexmonarch'], unlocks: ['coglord', 'hexmonarch'] },
    { id: 'champion', name: 'Ashen Summit', leader: 'Champion Wren', badge: 'Champion Crest', color: '#9b59d0',
      intro: 'Four badges. Let us see if you earned them.', level: 70, requires: 4, champion: true,
      team: ['hexmonarch', 'stormdrake', 'sandwraith', 'coralith', 'titanfist', 'lumenmoth'], unlocks: ['stormdrake', 'lumenmoth', 'frostmaw', 'thornback'] },
  ],
};
