// Compiles content/ into public/build/content.json: checks every region against the schema in content-lib.mjs and
// every leader team (and the starter team) with the upstream TeamValidator in the game format, and copies custom media
// (content/{trainers,badges,music}/) into public/custom/. Exits 1 on any problem.
import { readContent, compile, writeBuild, CONTENT_DIR, ROOT } from './content-lib.mjs';
import { copyMedia } from './media-lib.mjs';

const { problems, content } = compile(readContent());
if (problems.length) {
  console.error(`content: ${problems.length} problem(s)\n  ` + problems.join('\n  '));
  process.exit(1);
}
writeBuild(content);
const copied = copyMedia(CONTENT_DIR, `${ROOT}/public`);
console.log(`content ok: ${content.regions.length} regions, ${content.regions.reduce((n, r) => n + r.gyms.length, 0)} gyms, ${copied.length} custom media files`);
