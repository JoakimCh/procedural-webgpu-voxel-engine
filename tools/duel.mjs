#!/usr/bin/env node
// Is one version really faster than another, or was it luck? Both run by turns in the order A B B A, so a device that warms up treats them alike.
// The first run is thrown away. Then every way of dealing the results to two heaps is tried: how often would chance alone give this difference?
//   node tools/duel.mjs phone,tablet low --a='{"shade":0}' --b='{"shade":1}'        two graphics settings
//   node tools/duel.mjs tablet low --dir-a=/tmp/old --dir-b=.                       two copies of the engine
// Options: --rounds=4 (runs of each; fewer than 4 can never be sure)   --what=bench:still   (any check that gives milliseconds per place)
import { execFile } from 'node:child_process'; import path from 'node:path';
const args = process.argv.slice(2), opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, ...v] = a.slice(2).split('='); return [k, v.join('=') || true]; })), [who = 'all', q = 'medium'] = args.filter(a => !a.startsWith('--'));
const n = +(opt.rounds || 4), here = path.dirname(new URL(import.meta.url).pathname), got = {};
const run = k => new Promise(ok => execFile(process.execPath, [path.join(here, 'device.mjs'), who, opt.what || 'bench:still', q, '--close-tabs', `--effects=${opt[k] || '{}'}`, ...(opt['dir-' + k] ? [`--dir=${path.resolve(opt['dir-' + k])}`] : [])], (e, out) => ok(out)));
let bits = ''; const read = out => { const r = {}; for (const l of out.split('\n')) { const m = /^(\w+)\s+ok\s+(?!start)\w+\s+(.*)$/.exec(l); if (!m) { if (/FAIL/.test(l)) console.log(l.slice(0, 200)); continue; } const b = /bits (\w+)/.exec(m[2])?.[1]; if (b && bits !== (bits = b)) console.log(`${m[1]}: shaders in ${b}`); for (const p of m[2].split(', ')) { const [k, v] = p.split(' '); if (+v > 0) (r[m[1]] ??= {})[k] = +v; } } return r; };
await run('a'); for (let i = 0; i < n * 2; i++) { const k = 'abba'[i % 4], r = read(await run(k)); for (const d in r) { ((got[d] ??= { a: [], b: [] })[k]).push(r[d]); console.log(k.toUpperCase(), d, JSON.stringify(r[d])); } }
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function chance(A, B) { const all = [...A, ...B], N = all.length, d = Math.abs(mean(A) - mean(B)), sum = all.reduce((x, y) => x + y, 0); let ways = 0, as = 0; for (let m = 0; m < 1 << N; m++) { let c = 0, s = 0; for (let i = 0; i < N; i++) if (m >> i & 1) { c++; s += all[i]; } if (c !== A.length) continue; ways++; if (Math.abs(s / c - (sum - s) / (N - c)) >= d - 1e-9) as++; } return as / ways; }
for (const d in got) { const { a, b } = got[d]; if (!a.length || !b.length) continue; console.log(`\n${d}, ms a picture`); for (const k of [...Object.keys(a[0]), 'all']) { const v = l => l.map(r => k === 'all' ? mean(Object.values(r)) : r[k]), A = v(a), B = v(b), p = chance(A, B); console.log(' ', k.padEnd(10), `A ${mean(A).toFixed(1)}  B ${mean(B).toFixed(1)}  B - A ${(mean(B) - mean(A)).toFixed(1)}  `, p < .05 ? 'a real difference' : 'could be luck', `(${Math.round(p * 100)}%)`); } }
