// Do the decks fit on top of each other? node tools/holes.mjs [first seed] [last seed]
// Every hole in a ceiling must be the same hole in the floor above it, and no flight up may stand in the way of the one down.
import * as D from '../js/deck.js';
const [a = 1, b = a] = process.argv.slice(2).map(Number); let n = 0; const bad = [], key = q => [q.x0, q.x1, q.z0, q.z1].join();
for (let seed = a; seed <= b; seed++) { const P = D.plan({ seed }); D.useShip(P); for (let d = 0; d < P.D; d++) { D.useDeck(d); for (let j = 0; j < P.W; j++) for (let i = 0; i < P.L; i++) { const all = D.holesAt(i, j), floor = all.filter(q => !q.up).map(key), tell = s => bad.push(`ship ${seed}, deck ${d + 1}, cell ${i},${j}: ${s}`);
  for (const [up, to] of [[true, 1], [false, -1]]) { const there = (d + to < 0 || d + to >= P.D ? [] : D.onDeck(d + to, () => D.holesAt(i, j))).filter(q => q.up !== up).map(key); for (const q of all) if (q.up === up) { n++; if (!there.includes(key(q))) tell(`the hole ${up ? 'up' : 'down'} at ${key(q)} is not in the other deck`); } }
  for (const q of all) if (q.up && all.some(p => !p.up && p.x0 < q.x1 && p.x1 > q.x0 && p.z0 < q.z1 && p.z1 > q.z0 && !(p.inner && q.inner) && !(p.lift && q.lift) && !(p.hall && q.hall))) tell('the way up stands over the way down'); } } }
console.log(`${n} holes in ${b - a + 1} ships.`); console.log(bad.length ? `FAIL, ${bad.length}\n` + bad.slice(0, 20).join('\n') : 'ok, every hole goes through'); process.exit(bad.length ? 1 : 0);
