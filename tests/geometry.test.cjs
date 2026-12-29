"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { analyze, select } = require("../geometry.js");

function segment(a, b, style = {}) {
  return { a, b, layer: 0, stroke: "#456", width: 1000, cap: "butt", ...style };
}

const horizontal = (x, y, style) => segment([x * 1000, 0], [y * 1000, 0], style);
const overlaps = atoms => new Set(atoms.flatMap((atom, i) => atom.users.length > 1 ? [i] : []));
const paths = pieces => pieces.map(p => [p.a[0] / 1000, p.b[0] / 1000, p.source]);

test("无 CommonJS 时暴露 InkGeometry 全局对象", () => {
  const context = {};
  runInNewContext(readFileSync(require.resolve("../geometry.js"), "utf8"), context);
  const input = [horizontal(0, 4), horizontal(3, 1)];
  const { atoms } = context.InkGeometry.analyze(input);
  assert.equal(context.InkGeometry.select(input, atoms, new Set([1])).length, 1);
});

test("三条笔画可保留原稿、只留一次或仅保留中间三遍", () => {
  const input = [horizontal(0, 100), horizontal(80, 20), horizontal(60, 120)];
  const { atoms, total, unique } = analyze(input);
  assert.equal(total, 220);
  assert.equal(unique, 120);
  assert.deepEqual(atoms.map(a => [a.length, a.users]), [
    [20, [0]], [40, [0, 1]], [20, [0, 1, 2]], [20, [0, 2]], [20, [2]]
  ]);
  assert.deepEqual(paths(select(input, atoms, new Set())), [[0, 100, 0], [80, 20, 1], [60, 120, 2]]);
  const singles = overlaps(atoms);
  assert.deepEqual(paths(select(input, atoms, singles)), [[0, 100, 0], [100, 120, 2]]);
  singles.delete(2);
  const kept = select(input, atoms, singles);
  assert.deepEqual(paths(kept), [[0, 100, 0], [80, 60, 1], [60, 80, 2], [100, 120, 2]]);
  assert.equal(kept.reduce((sum, p) => sum + Math.abs(p.b[0] - p.a[0]) / 1000, 0), 160);
});

test("相邻等次数区间来源不同，保留右侧时还原对应的两笔", () => {
  const input = [horizontal(40, 20), horizontal(0, 20), horizontal(40, 0)];
  const { atoms } = analyze(input);
  assert.deepEqual(atoms.map(a => a.users), [[1, 2], [0, 2]]);
  assert.deepEqual(paths(select(input, atoms, new Set([0]))), [[40, 20, 0], [0, 20, 1], [40, 20, 2]]);
});

test("逆向笔画跨越两个删除区间时按原顺序断开", () => {
  const input = [horizontal(-4, -2), horizontal(1, 3), horizontal(6, -6)];
  const { atoms } = analyze(input);
  assert.deepEqual(paths(select(input, atoms, overlaps(atoms))), [
    [-4, -2, 0], [1, 3, 1], [6, 3, 2], [1, -2, 2], [-4, -6, 2]
  ]);
});

test("闭合方框去掉先画过的边后不跨接相邻笔画", () => {
  const input = [
    segment([1000, 1000], [1000, 0]), segment([0, 0], [1000, 0]),
    segment([1000, 0], [1000, 1000]), segment([1000, 1000], [0, 1000]),
    segment([0, 1000], [0, 0])
  ];
  const { atoms, total, unique } = analyze(input);
  assert.equal(total, 5);
  assert.equal(unique, 4);
  assert.deepEqual(select(input, atoms, overlaps(atoms)),
    [0, 1, 3, 4].map(source => ({ a: input[source].a, b: input[source].b, source })));
});

test("负斜率、不同长度和反向的共线段按 x 切分，竖线按 y 切分", () => {
  const input = [
    segment([6000, -8000], [-3000, 4000]), segment([0, 0], [3000, -4000]),
    segment([-20, 1500], [-20, -1500]), segment([-20, -500], [-20, 500])
  ];
  const { atoms, total, unique } = analyze(input);
  assert.equal(total, 24);
  assert.equal(unique, 18);
  assert.deepEqual(atoms.filter(a => a.users.length > 1), [
    { a: [0, 0], b: [3000, -4000], users: [0, 1], length: 5 },
    { a: [-20, -500], b: [-20, 500], users: [2, 3], length: 1 }
  ]);
  assert.deepEqual(select(input, atoms, overlaps(atoms)),
    [0, 2].map(source => ({ a: input[source].a, b: input[source].b, source })));
});

test("端点接触、空隙、交叉和相邻平行线不计重描", () => {
  const input = [
    horizontal(-2, 0), horizontal(0, 2), horizontal(3, 5),
    segment([-2000, 1], [2000, 1]), segment([500, -500], [500, 500])
  ];
  const { atoms, total, unique } = analyze(input);
  assert.equal(total, 11);
  assert.equal(unique, total);
  assert.equal(atoms.length, 5);
  assert.equal(overlaps(atoms).size, 0);
});

test("同位置的笔画严格按图层、颜色、宽度和端帽分组", () => {
  const input = [{}, { layer: 1 }, { stroke: "#457" }, { width: 1001 }, { cap: "round" }]
    .map(style => horizontal(0, 1, style));
  assert.equal(analyze(input).unique, 5);
});

test("大整数截距仅差 1 的近邻平行线保持分离", () => {
  const a = [99000000, 990000000];
  const b = [999000001, 90000000];
  const c = [a[0] + 1, a[1] - 1];
  const d = [b[0] + 1, b[1] - 1];
  const { atoms } = analyze([segment(a, b), segment(d, c), segment(b, a)]);
  assert.deepEqual(atoms.map(p => p.users), [[0, 2], [1]]);
});

test("空输入可用，零长、越界、非法坐标和超量输入明确拒绝", () => {
  assert.deepEqual(analyze([]), { atoms: [], total: 0, unique: 0 });
  assert.throws(() => analyze([horizontal(1, 1)]), /零/);
  for (const x of [NaN, Infinity, 0.3, -1000000001, 1000000001]) {
    assert.throws(() => analyze([segment([0, 0], [x, 0])]), /坐标/);
  }
  const input = Array(20000).fill(horizontal(0, 1));
  assert.equal(analyze(input).atoms[0].users.length, 20000);
  input.push(input[0]);
  assert.throws(() => analyze(input), /20000/);
});

test("嵌套区间关系数达到 250000 可用，超出时立即拒绝", () => {
  const nested = n => Array.from({ length: n }, (_, i) => horizontal(i, 2 * n - i));
  const { atoms } = analyze(nested(500));
  assert.equal(atoms.reduce((sum, a) => sum + a.users.length, 0), 250000);
  assert.throws(() => analyze(nested(501)), /250000/);
});

test("交替累加极长与极短笔画仍能保留千分位，重排后总长不变", () => {
  const input = [];
  for (let i = 0; i < 10000; i++) {
    input.push(segment([-1e9, i + 1], [1e9, i + 1]), segment([i, 0], [i + 1, 0]));
  }
  const { total, unique } = analyze(input);
  assert.equal(total, 20000000010);
  assert.equal(unique, total);
});

test("在 120 组模拟输入上逐格回算区间、线长和逐笔保留结果", () => {
  let seed = 48271;
  function random(n) {
    seed = seed * 48271 % 2147483647;
    return seed % n;
  }
  const directions = [[1, 0], [0, 1], [3, -4], [3, 4], [7, -11]];
  for (let trial = 0; trial < 120; trial++) {
    const [dx, dy] = directions[trial % directions.length];
    const point = t => [dx * t - 47, dy * t - 29];
    const step = Math.hypot(dx, dy) / 1000;
    const grid = Array.from({ length: 40 }, () => []);
    const sources = Array.from({ length: 1 + random(16) }, (_, source) => {
      const start = random(41);
      const end = (start + 1 + random(40)) % 41;
      for (let i = Math.min(start, end); i < Math.max(start, end); i++) grid[i].push(source);
      return [start, end];
    });
    const input = sources.map(([a, b]) => segment(point(a), point(b)));
    const { atoms, total, unique } = analyze(input);
    assert.ok(Math.abs(total - step * grid.reduce((n, g) => n + g.length, 0)) < 1e-10);
    assert.ok(Math.abs(unique - step * grid.filter(g => g.length).length) < 1e-10);

    // Independently find each maximal run of cells with the same source list.
    const expected = [];
    const singles = new Set();
    for (let i = 0; i < grid.length;) {
      const users = grid[i];
      let j = i + 1;
      while (j < grid.length && grid[j].join() === users.join()) j++;
      if (users.length) {
        if (random(2)) {
          singles.add(expected.length);
          for (let k = i; k < j; k++) grid[k] = [users[0]];
        }
        expected.push({ a: point(i), b: point(j), users });
      }
      i = j;
    }
    assert.deepEqual(atoms.map(({ a, b, users }) => ({ a, b, users })), expected);

    // Walk each original stroke one cell at a time, lifting at rejected cells.
    const strokes = [];
    sources.forEach(([start, end], source) => {
      const sign = Math.sign(end - start);
      let down = false;
      for (let t = start; t !== end; t += sign) {
        const keep = grid[Math.min(t, t + sign)].includes(source);
        if (keep && !down) strokes.push({ a: point(t), b: point(t + sign), source });
        if (keep && down) strokes.at(-1).b = point(t + sign);
        down = keep;
      }
    });
    assert.deepEqual(select(input, atoms, singles), strokes);
  }
});
