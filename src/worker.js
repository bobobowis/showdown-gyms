// Runs one battle off the main thread. p1 = the player (UI), p2 = gym leader AI.
import { BattleStream, getPlayerStreams, Teams, FORMAT } from './engine.js';
import { makeSet } from './data/creatures.js';
import { chooseAction } from './ai.js';

let streams = null;
let battleStream = null;

async function pumpPlayer(stream) {
  for await (const chunk of stream) {
    const lines = chunk.split('\n');
    const req = lines.find(l => l.startsWith('|request|'));
    if (req) {
      postMessage({ type: 'request', request: JSON.parse(req.slice(9)) });
    } else {
      postMessage({ type: 'log', lines: lines.filter(l => !l.startsWith('|t:|')) });
    }
  }
}

async function pumpAI(stream) {
  for await (const chunk of stream) {
    for (const line of chunk.split("\n")) {
      if (line.startsWith("|error|")) { console.warn("AI choice rejected:", line); stream.write("default"); continue; }
      if (!line.startsWith("|request|")) continue;
      const request = JSON.parse(line.slice(9));
      if (request.wait) continue;
      stream.write(chooseAction(battleStream.battle, request));
    }
  }
}

self.onmessage = ({ data }) => {
  if (data.type === 'start') {
    battleStream = new BattleStream();
    streams = getPlayerStreams(battleStream);
    pumpPlayer(streams.p1);
    pumpAI(streams.p2);
    const { gym, playerTeam, playerName } = data;
    const p1 = Teams.pack(playerTeam.map(id => makeSet(id, gym.level)));
    const p2 = Teams.pack(gym.team.map(id => makeSet(id, gym.level)));
    streams.omniscient.write(`>start ${JSON.stringify({ formatid: FORMAT })}
>player p1 ${JSON.stringify({ name: playerName, team: p1 })}
>player p2 ${JSON.stringify({ name: gym.leader, team: p2 })}`);
  } else if (data.type === 'choose') {
    streams.p1.write(data.choice);
  } else if (data.type === 'forfeit') {
    streams.omniscient.write('>forcelose p1');
  }
};
