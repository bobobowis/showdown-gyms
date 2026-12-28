// Web Worker: runs the upstream simulator off the main thread. p1 = the player (UI), p2 = the gym leader AI.
import { Dex } from 'ps-sim/dex.js';
import { Teams } from 'ps-sim/teams.js';
import { TeamValidator } from 'ps-sim/team-validator.js';
import { BattleStream, getPlayerStreams } from 'ps-sim/battle-stream.js';
import { createCore, FORMAT } from './core.js';
import { chooseAction } from './ai.js';

const core = createCore({ Dex, Teams, TeamValidator });
let streams = null;
let battleStream = null;

async function pumpPlayer(stream) {
  for await (const chunk of stream) {
    const lines = chunk.split('\n');
    const req = lines.find(l => l.startsWith('|request|'));
    if (req) {
      postMessage({ type: 'request', request: JSON.parse(req.slice(9)) });
      continue;
    }
    postMessage({ type: 'log', lines });
    if (lines.some(l => l.startsWith('|win|') || l === '|tie')) {
      const b = battleStream.battle;
      const winner = !b.winner ? 'tie' : b.winner === b.p1.name ? 'p1' : 'p2';
      postMessage({ type: 'end', winner, turns: b.turn });
    }
  }
}

async function pumpAI(stream) {
  for await (const chunk of stream) {
    for (const line of chunk.split('\n')) {
      if (line.startsWith('|error|')) { console.warn('AI choice rejected:', line); stream.write('default'); continue; }
      if (!line.startsWith('|request|')) continue;
      const request = JSON.parse(line.slice(9));
      if (request.wait) continue;
      stream.write(chooseAction(battleStream.battle, request));
    }
  }
}

self.onmessage = ({ data }) => {
  try {
    if (data.type === 'validate') {
      const r = core.importTeam(data.text, { variants: data.variants });
      postMessage({ type: "validated", id: data.id, ok: r.ok, problems: r.problems, exported: r.exported, species: r.species, sets: r.sets });
    } else if (data.type === "fromSets") {
      const r = core.importTeam(Teams.export(data.sets));
      postMessage({ type: "validated", id: data.id, ok: r.ok, problems: r.problems, exported: r.exported, species: r.species, sets: r.sets });
    } else if (data.type === 'start') {
      const teams = core.battleTeams(data.playerTeam, data.leaderTeam, data.level);
      const clean = n => String(n).replace(/[|\r\n]/g, '').slice(0, 40) || 'Trainer';
      data.playerName = clean(data.playerName); data.leaderName = clean(data.leaderName);
      const avatar = a => (/^[a-z0-9-]{1,40}$/.test(a || '') ? { avatar: a } : {});
      battleStream = new BattleStream();
      streams = getPlayerStreams(battleStream);
      pumpPlayer(streams.p1);
      pumpAI(streams.p2);
      const spec = { formatid: FORMAT, ...(data.seed ? { seed: data.seed } : {}) };
      streams.omniscient.write(`>start ${JSON.stringify(spec)}
>player p1 ${JSON.stringify({ name: data.playerName, ...avatar(data.playerAvatar), team: teams.p1 })}
>player p2 ${JSON.stringify({ name: data.leaderName, ...avatar(data.leaderAvatar), team: teams.p2 })}`);
    } else if (data.type === 'choose') {
      streams.p1.write(data.choice);
    } else if (data.type === 'forfeit') {
      streams.omniscient.write('>forcelose p1');
    }
  } catch (e) {
    console.error(e.stack);
    postMessage({ type: 'error', message: e.message, id: data.id });
  }
};
