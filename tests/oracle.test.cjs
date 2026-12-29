'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, select } = require('../geometry.js');

const line = (a, b, style = {}) => ({
  a, b, layer: 0, stroke: '#112233', width: 250, cap: 'butt', ...style
});
const horizontal = (a, b) => line([1000 * a, 0], [1000 * b, 0]);
const length = ({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1]) / 1000;
const sum = pieces => pieces.reduce((n, piece) => n + length(piece), 0);
const close = (x, y) => assert.ok(Math.abs(x - y) <= 1e-10, x + ' != ' + y);
const forward = ([x, y], [u, v]) => x < u || (x === u && y < v);

test('220 original, 120 single, 160 when the middle triple is kept', () => {
  const input = [horizontal(0, 100), horizontal(80, 20), horizontal(60, 120)];
  const { atoms, total, unique } = analyze(input);
  close(total, 220);
  close(unique, 120);
  const ordered = [...atoms].sort((l, r) => l.a[0] - r.a[0]);
  assert.deepEqual(ordered.map(p => [p.a[0] / 1000, p.b[0] / 1000, p.users]), [
    [0, 20, [0]], [20, 60, [0, 1]], [60, 80, [0, 1, 2]],
    [80, 100, [0, 2]], [100, 120, [2]]
  ]);
  const singles = new Set(atoms.keys());
  close(sum(select(input, atoms, new Set())), 220);
  close(sum(select(input, atoms, singles)), 120);
  singles.delete(atoms.indexOf(ordered[2]));
  close(sum(select(input, atoms, singles)), 160);
});

test('equal counts must preserve distinct users on either side of 50', () => {
  const input = [horizontal(0, 100), horizontal(0, 50), horizontal(100, 50)];
  const { atoms } = analyze(input);
  assert.equal(atoms.length, 2);
  const left = atoms.findIndex(p => p.a[0] === 0);
  assert.ok(left >= 0);
  assert.deepEqual(atoms[left].users, [0, 1]);
  assert.deepEqual(atoms[1 - left].users, [0, 2]);
  const kept = select(input, atoms, new Set([left]));
  assert.deepEqual([...new Set(kept.map(p => p.source))], [0, 2]);
  close(sum(kept.filter(p => p.source === 0)), 100);
  assert.deepEqual(kept.filter(p => p.source === 2).map(p => [p.a, p.b]),
    [[[100000, 0], [50000, 0]]]);
  // Replay every choice on the same layout scaled to small lattice units.
  verify([line([0, 0], [10, 0]), line([0, 0], [5, 0]), line([10, 0], [5, 0])]);
});

// Walk between consecutive integer lattice points. No line equations, sorting
// by slope or projections are needed. Only the small fixtures below use this.
function walk({ a, b }, style) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  assert.ok([...a, ...b].every(Number.isSafeInteger));
  let n = Math.abs(dx), m = Math.abs(dy);
  while (m) [n, m] = [m, n % m];
  assert.ok(n > 0 && n <= 1000, 'unexpected lattice step count ' + n);
  const pen = [style.layer, style.stroke, style.width, style.cap];
  const steps = [];
  let start = a;
  for (let k = 1; k <= n; k++) {
    const end = [a[0] + k * dx / n, a[1] + k * dy / n];
    const positive = forward(start, end);
    const endpoints = positive ? [start, end] : [end, start];
    steps.push({ key: JSON.stringify([pen, ...endpoints]), positive });
    start = end;
  }
  return steps;
}

function verify(input, exhaustive = true) {
  const cells = new Map();
  const paths = input.map((s, i) => walk(s, s).map(step => {
    if (!cells.has(step.key)) cells.set(step.key, { users: [] });
    cells.get(step.key).users.push(i);
    return { ...step, source: i };
  }));
  const { atoms, total, unique } = analyze(input);
  close(total, sum(input));
  let expectedUnique = 0;
  for (const [key] of cells) {
    const [, a, b] = JSON.parse(key);
    expectedUnique += length({ a, b });
  }
  close(unique, expectedUnique);
  atoms.forEach((atom, index) => {
    assert.ok(forward(atom.a, atom.b));
    close(atom.length, length(atom));
    for (const { key } of walk(atom, input[atom.users[0]])) {
      const cell = cells.get(key);
      assert.ok(cell, 'extra step ' + key);
      assert.equal(cell.index, undefined, 'duplicate step ' + key);
      assert.deepEqual(atom.users, cell.users, key);
      cell.index = index;
    }
  });
  for (const [key, cell] of cells) assert.ok(cell.index !== undefined, 'lost ' + key);

  // Comparing the directed sequence allows merging within a source but detects
  // bridges across gaps, reordered pieces, reversed travel and wrong ownership.
  const all = [...atoms.keys()];
  const choices = [[], all, all.filter(i => i % 2), all.filter(i => !(i % 2))];
  if (exhaustive) {
    const repeats = all.filter(i => atoms[i].users.length > 1);
    assert.ok(repeats.length <= 8, 'reserve exhaustive checks for small fixtures');
    for (let mask = 1; mask < 2 ** repeats.length; mask++) {
      choices.push(repeats.filter((_, bit) => mask & (1 << bit)));
    }
  }
  for (const indices of choices) {
    const singles = new Set(indices);
    const expected = paths.flat().filter(({ key, source }) => {
      const cell = cells.get(key);
      return !singles.has(cell.index) || source === cell.users[0];
    });
    const actual = select(input, atoms, singles).flatMap(piece => {
      const source = piece.source;
      assert.ok(Number.isInteger(source) && input[source]);
      return walk(piece, input[source]).map(step => ({ ...step, source }));
    });
    assert.deepEqual(actual, expected);
  }
}

test('removing the penultimate square edge leaves a gap before closure', () => {
  verify([line([0, 12], [12, 12]), line([0, 0], [12, 0]),
    line([12, 0], [12, 12]), line([12, 12], [0, 12]), line([0, 12], [0, 0])]);
});

test('diagonal retracing, reversed vertical and disconnected remnants', () => {
  verify([line([6, -9], [-6, 9]), line([-6, 9], [2, -3]),
    line([2, -3], [-12, 18]), line([10, -15], [-8, 12]),
    line([-4, 1], [-4, -2]), line([-4, 7], [-4, -6])]);
});

test('disjoint intervals with the very same users remain independently selectable', () => {
  const row = (a, b) => line([a, -5], [b, -5]);
  verify([row(0, 24), row(24, 0), row(8, 12), row(16, 20)]);
});

test('crossings, endpoint contact, one-tick offset and different pens', () => {
  const a = [-8, 0], b = [8, 0];
  verify([line(a, b), line(b, [10, 0]), line([0, 9], [0, -8]),
    line([-8, 1], [8, 1]), line(b, a, { layer: 1 }),
    line(a, b, { width: 251 }), line(a, b, { stroke: '#112234' }),
    line(b, a, { cap: 'round' }), line(b, a, { cap: 'square' })]);
});

test('a determinant of one still separates almost collinear strokes', () => {
  // (99991,99990) and (99992,99991) are primitive and span unit area.
  // The parallel stroke translated by (1,1) is also distinct.
  const p = k => [99991 * k, 99990 * k];
  const q = k => [99992 * k, 99991 * k];
  const shift = k => p(k).map(x => x + 1);
  verify([line(p(-3), p(4)), line(p(3), p(-1)),
    line(q(-3), q(4)), line(shift(-3), shift(4))]);
});

test('64 reproducible mixtures of short strokes on integer lattices', () => {
  let seed = 37617;
  function pick(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed * n / 4294967296);
  }
  const directions = [[1, 0], [0, 1], [2, -3], [-1, -2], [-3, 1], [5, 7]];
  for (let trial = 0; trial < 64; trial++) {
    const input = [];
    for (let group = 0; group < 2; group++) {
      const [dx, dy] = directions[pick(directions.length)];
      const x = pick(21) - 10, y = pick(21) - 10;
      const point = k => [x + dx * k, y + dy * k];
      for (let i = 0; i < 6; i++) {
        const a = pick(17) - 8, b = pick(17) - 8;
        input.push(line(point(a), point(a === b ? b + 1 : b), { layer: pick(5) === 0 ? 1 : 0 }));
      }
    }
    try {
      verify(input, false);
    } catch (error) {
      throw new Error('synthetic trial ' + trial, { cause: error });
    }
  }
});
