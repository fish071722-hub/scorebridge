// Checks a BENCH_IMAGE report for samples/four-steps.webp against the printed score.
const { execSync } = require('child_process');
const C = '1@0+3@0+5@0', A = '6@-1+1@0+3@0', F = '6@-1+1@0+4@0', G = '7@-1+2@0+5@0';
const n = (list, dur) => list.split(' ').map((p) => `${p}:${dur}`);
const q = (l) => n(l, 'quarter'), h = (l) => n(l, 'half'), e = (l) => n(l, 'eighth');
const melody = [
  q('3@0 5@0 5@0 3@0'), q('6@0 5@0 3@0 1@0'), q('4@0 6@0 5@0 4@0'), q('2@0 5@0 7@0 5@0'),
  [...h('3@0'), ...q('5@0 6@0')], [...h('1@1'), ...q('6@0 3@0')], [...q('4@0 5@0'), ...h('6@0')], [...q('7@0 6@0'), ...h('5@0')],
  [...e('3@0 4@0'), ...q('5@0 1@1 5@0')], [...q('6@0'), ...e('5@0 3@0'), ...q('1@0 3@0')],
  [...e('4@0 5@0'), ...q('6@0 1@1 6@0')], [...q('7@0 6@0'), ...e('5@0 4@0'), ...q('2@0')],
  [...q('5@0 3@0'), ...h('1@0')], [...q('3@0 6@0'), ...h('1@1')], q('6@0 5@0 4@0 6@0'), [...q('7@0 6@0'), ...h('5@0')]
];
const piano = Array.from({ length: 16 }, (_, i) => [`${[C, A, F, G][i % 4]}:whole`]);
const half = (a, b) => h(`${a} ${b}`);
const roots = ['1@-1', '6@-2', '4@-2', '5@-2'];
const fifths = ['5@-1', '3@-1', '1@-1', '2@-1'];
const bass = [
  ...roots.map((r) => half(r, r)),
  ...roots.map((r, i) => half(r, fifths[i])),
  ...roots.map((r, i) => q(`${r} ${r} ${fifths[i]} ${r}`)),
  ...roots.slice(0, 3).map((r, i) => half(r, fifths[i])), n('5@-2', 'whole')
];
const drums = Array.from({ length: 16 }, () => q('4@0 1@1 4@0 1@1'));
const out = execSync('npx electron bench/run.cjs', { env: { ...process.env, BENCH_IMAGE: 'samples/four-steps.webp' } }).toString();
let failed = 0;
[['melody', melody], ['piano', piano], ['bass', bass], ['drums', drums]].forEach(([name, truth], staff) => {
  const block = out.split(/^== staff \d+ .*$/m)[staff + 1] || '';
  const got = block.trim().split('\n').map((l) => l.replace(/^\d+: /, ''));
  const ok = truth.filter((m, i) => got[i] === m.join(' ')).length;
  console.log(`${name.padEnd(7)} exact measures ${ok}/16 (read ${got.length})`);
  if (ok !== 16 || got.length !== 16) failed++;
});
const chords = Object.fromEntries((out.match(/^chords (.*)$/m)?.[1] || '').split(' ').map((c) => c.split('=')));
const names = ['C', 'Am', 'F', 'G'];
const hit = Array.from({ length: 16 }, (_, i) => chords[i + 1] === names[i % 4]).filter(Boolean).length;
console.log(`chords  measures right ${hit}/16`);
process.exit(failed ? 1 : 0);
