'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { number, path, points } = require('../path.js');

test('decimal and exponent syntax preserves exact thousandths', () => {
  const cases = [
    ['+.5', 500], ['1.', 1000], [' -0.0000\n', 0], ['.0001e1', 1],
    ['+1.001000', 1001], ['1e-3', 1], ['-12.3E+2', -1230000],
    ['1000000.000', 1e9], ['-1e6', -1e9], ['1' + '0'.repeat(97) + 'e-100', 1]
  ];
  for (const [input, expected] of cases) assert.equal(number(input), expected, input);
  for (let n = -1200; n <= 1200; n += 13) {
    assert.equal(number(n + '00e-5'), n);
    assert.equal(number((n / 1000).toFixed(3)), n);
  }
});

test('rejects precision loss, excess magnitude, malformed numbers and oversized tokens', () => {
  for (const input of [
    '1.00000000000000000000001', '0.0001', '1e-4', '-1000000.001', '1000001',
    '1e9999', '0E-101', '0'.repeat(129), '1e', '1e-', '0x20', '1_000',
    'NaN', 'Infinity', '12px', '', '1 2', '.', ',', '--1', '1,', '\u00a01', null, 7
  ]) assert.throws(() => number(input), /第 \d+ 个字符/, String(input));
});

test('relative moveto repeats as lineto and H/V repeat with signed compact syntax', () => {
  assert.deepEqual(path('m.5.7 1e-3-.2h2-1V2,3H0v-1,-2'), [
    { a: [500, 700], b: [501, 500], run: 0 },
    { a: [501, 500], b: [2501, 500], run: 0 },
    { a: [2501, 500], b: [1501, 500], run: 0 },
    { a: [1501, 500], b: [1501, 2000], run: 0 },
    { a: [1501, 2000], b: [1501, 3000], run: 0 },
    { a: [1501, 3000], b: [0, 3000], run: 0 },
    { a: [0, 3000], b: [0, 2000], run: 0 },
    { a: [0, 2000], b: [0, 0], run: 0 }
  ]);
});

test('close returns to start and the next drawing command opens a separate run', () => {
  assert.deepEqual(path('M1 2H3zv1Z m2 2 1 0 M4,4L3,3 4,4Z'), [
    { a: [1000, 2000], b: [3000, 2000], run: 0 },
    { a: [3000, 2000], b: [1000, 2000], run: 0 },
    { a: [1000, 2000], b: [1000, 3000], run: 1 },
    { a: [1000, 3000], b: [1000, 2000], run: 1 },
    { a: [3000, 4000], b: [4000, 4000], run: 2 },
    { a: [4000, 4000], b: [3000, 3000], run: 3 },
    { a: [3000, 3000], b: [4000, 4000], run: 3 }
  ]);
});

test('polyline and polygon agree with equivalent paths and never double-close', () => {
  const list = ' \t1-2,\n3.0,4  \r\n5e0 6 ';
  assert.deepEqual(points(list, false), path('M1 -2 3 4 5 6'));
  assert.deepEqual(points(list, true), path('M1 -2 3 4 5 6Z'));
  assert.deepEqual(points(list + '1,-2', true), points(list, true));
});

test('refuses empty runs, incomplete commands, unsupported semantics and misplaced commas', () => {
  for (const d of [
    '', ' ', 'H2', 'L0 1', 'Z', 'M', 'M1', 'M1 1', 'M1 1Z', 'M0 0M1 1L2 2',
    'M0 0L', 'M0 0L1z', 'M1 1H', 'M1 1v', 'M0 0 1 1 2', 'M1 1H2z3 4',
    'M1 1h1ZZ', 'M0 0,L1 1', 'M,1,2h1', 'M1 2,,3 4', 'M0 0V,1',
    'M0 0H1,', 'M0 0H1,z', 'M0 0L1,2;3,4', 'M1 2Q3 4 5 6', 'M0 0a0 0 0 0 0 1 2',
    'M1 2h0', 'M1 2L1 2', 'M1e6 0h.001', 'M0 -1e6v-.001', 'M1 2h1m1e6 0h1'
  ]) assert.throws(() => path(d), /第 \d+ 个字符/, d);
  for (const input of ['', '1 2', '1 2 3', '1 2,,3 4', '1 2 3 4,', ',1 2 3 4',
    '1 2 1 2', '1 2-3 4', '1.2.3 4 5', '1 2L3 4', '1 2 3 4px']) {
    assert.throws(() => points(input, true), /第 \d+ 个字符/, input);
  }
  assert.throws(() => path('M0 0C1 1 2 2 3 3'), /第 5 个字符：不支持路径命令 C/);
  assert.throws(() => path('M2 3L4'), /第 7 个字符/);
  assert.throws(() => points('0 0,1,,2'), /第 7 个字符/);
});

test('the segment budget includes the closing edge', () => {
  const d = 'M0 0h1' + ' 1'.repeat(19999);
  assert.equal(path(d).length, 20000);
  assert.throws(() => path(d + 'Z'), /超过 20000/);
  const list = '0 0 ' + '1 0 2 0 '.repeat(10000);
  assert.equal(points(list, false).length, 20000);
  assert.throws(() => points(list, true), /超过 20000/);
  assert.throws(() => path(' '.repeat(1000001)), /超过 1000000/);
});

test('classic script exposes InkPath without requiring a module loader', () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../path.js'), 'utf8'), context);
  assert.equal(context.InkPath.number('.125'), 125);
  assert.equal(context.InkPath.path('M0,0H1z').length, 2);
  assert.equal(context.InkPath.points('0 0 1 1', false).length, 1);
});
