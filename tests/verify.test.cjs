"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { analyze } = require("../geometry.js");
const { check } = require("../verify.js");

const line = (a, b) => ({ a: [a, 0], b: [b, 0] });
const piece = (source, a, b) => ({ source, ...line(a, b) });

test("浏览器全局接口独立运行，允许空稿和跨上下文的策略集合", () => {
  const context = {};
  runInNewContext(readFileSync(require.resolve("../verify.js"), "utf8"), context);
  assert.equal(context.InkVerify.check([], [], new Set(), []), true);
  assert.equal(context.InkVerify.check([line(2, 0)], [{ ...line(0, 2), users: [0] }],
    new Set(), [piece(0, 2, 0)]), true);
});

test("混合保留策略允许等价拼接和分拆，拒绝漏画、跨断口和多画", () => {
  const input = [line(0, 100), line(80, 20), line(60, 120)];
  const { atoms } = analyze(input);
  const verify = selected => check(input, atoms, new Set([1, 3]), selected);
  const expected = [piece(0, 0, 100), piece(1, 80, 60), piece(2, 60, 80), piece(2, 100, 120)];
  assert.equal(verify(expected), true);
  assert.equal(verify([piece(0, 0, 43), piece(0, 43, 100), ...expected.slice(1)]), true);
  assert.throws(() => verify(expected.slice(0, 3)), /遗漏/);
  assert.throws(() => verify([...expected.slice(0, 2), piece(2, 60, 120)]), /添笔/);
  assert.throws(() => verify([...expected.slice(0, 3), piece(2, 80, 100), expected[3]]), /添笔/);
  // Same source, direction and total distance, but moved into an excluded interval.
  assert.throws(() => verify([expected[0], piece(1, 60, 40), ...expected.slice(2)]), /保留策略/);
});

test("拒绝篡改来源、调换原笔顺序、逆向、重复和乱序", () => {
  const input = [line(0, 8), line(0, 8)];
  const { atoms } = analyze(input);
  const a = piece(0, 0, 8), b = piece(1, 0, 8);
  assert.throws(() => check(input, atoms, new Set([0]), [b]), /保留策略/);
  assert.throws(() => check(input, atoms, new Set(), [b, a]), /顺序/);
  for (const invalid of [
    [piece(2, 0, 8)], [piece(-1, 0, 8)], [piece("0", 0, 8)],
    [piece(0, 8, 0)], [piece(0, 0, 0), a], [a, a],
    [piece(0, 4, 8), piece(0, 0, 4)], [piece(0, 0, 6), piece(0, 2, 8)]
  ]) assert.throws(() => check(input, atoms, new Set([0]), invalid), /复核失败/);
});

test("相邻重描次数相同时，核对保留的是哪一笔及其方向", () => {
  const input = [line(40, 20), line(0, 20), line(40, 0)];
  const { atoms } = analyze(input);
  const first = [piece(0, 40, 20), piece(1, 0, 20)];
  const left = piece(2, 20, 0), right = piece(2, 40, 20);
  assert.equal(check(input, atoms, new Set([0]), [...first, right]), true);
  assert.equal(check(input, atoms, new Set([1]), [...first, left]), true);
  assert.throws(() => check(input, atoms, new Set([0]), [...first, left]), /保留策略/);
  assert.throws(() => check(input, atoms, new Set([1]), [...first, right]), /保留策略/);
});

test("反向竖线、负斜率和负坐标按原方向投影", () => {
  const input = [
    { a: [-7, 8], b: [-7, -4] }, { a: [-7, -1], b: [-7, 10] },
    { a: [2, -3], b: [-6, 9] }
  ];
  const { atoms } = analyze(input);
  const selected = [
    { source: 0, ...input[0] }, { source: 1, a: [-7, 8], b: [-7, 10] },
    { source: 2, a: [2, -3], b: [0, 0] }, { source: 2, a: [0, 0], b: [-6, 9] }
  ];
  const verify = items => check(input, atoms, new Set([1]), items);
  assert.equal(verify(selected), true);
  for (const b of [[-7, -5], [-7, -3.5], [-6, -4], [NaN, -4], [Infinity, 1]]) {
    assert.throws(() => verify([{ ...selected[0], b }, ...selected.slice(1)]), /端点/);
  }
});

test("斜线叉积仅差 1 也不能把偏移点当成合法分割点", () => {
  const a = [-1e9, -1e9], b = [999999999, 999999998], off = [999999998, 999999997];
  const input = [{ a, b }];
  const { atoms } = analyze(input);
  assert.throws(() => check(input, atoms, new Set(),
    [{ source: 0, a, b: off }, { source: 0, a: off, b }]), /偏离/);
});

test("区间本身缺失、重复或跨图层时也阻止输出", () => {
  const input = [line(0, 4), { ...line(0, 4), layer: 2 }];
  const { atoms } = analyze(input);
  const selected = [piece(0, 0, 4), piece(1, 0, 4)];
  assert.equal(check(input, atoms, new Set(), selected), true);
  assert.throws(() => check(input, atoms, new Set([2]), selected), /不存在/);
  assert.throws(() => check(input, atoms.slice(0, 1), new Set(), [selected[0]]), /覆盖/);
  assert.throws(() => check(input, [...atoms, atoms[1]], new Set(), selected), /覆盖/);
  assert.throws(() => check(input, [{ ...atoms[0], users: [0, 1] }], new Set(), selected), /图层/);
  assert.throws(() => check(input, [{ ...atoms[0], users: [0, 0] }], new Set(), selected), /来源/);
});

test("模拟 20000 条原线段和 250000 个区间来源关系", () => {
  const input = Array.from({ length: 20000 }, (_, i) =>
    i < 10000 ? line(0, 24) : line(i % 24, i % 24 + 1));
  const { atoms } = analyze(input);
  assert.equal(atoms.reduce((sum, atom) => sum + atom.users.length, 0), 250000);
  const singles = new Set(atoms.map((_, i) => i));
  assert.equal(check(input, atoms, singles, [piece(0, 0, 24)]), true);
});
