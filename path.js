(function (root) {
  'use strict';

  const LIMIT = 1_000_000_000;
  const MAX_SEGMENTS = 20_000;
  const decimal = /([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?/y;

  function fail(at, reason) {
    throw new Error('第 ' + (at + 1) + ' 个字符：' + reason);
  }

  // Shift the decimal point as text. Rounding Number(token) * 1000 would
  // silently turn some off-grid coordinates into exact-looking overlaps.
  function fixed(match, at) {
    if (match[0].length > 128) fail(at, '单个数值超过 128 个字符');
    const exponent = Number(match[5] || 0);
    if (Math.abs(exponent) > 100) fail(at, '指数绝对值不能超过 100');
    const fraction = match[3] || match[4] || '';
    let digits = ((match[2] || '') + fraction).replace(/^0+/, '');
    if (!digits) return 0;
    const shift = exponent + 3 - fraction.length;
    if (shift < 0) {
      if (!digits.endsWith('0'.repeat(-shift))) fail(at, '坐标必须是 0.001 的整数倍');
      digits = digits.slice(0, shift);
    } else {
      digits += '0'.repeat(shift);
    }
    const value = Number(digits);
    if (value > LIMIT) fail(at, '坐标绝对值不能超过 1000000');
    return match[1] === '-' ? -value : value;
  }

  class Scanner {
    constructor(text) {
      if (typeof text !== 'string') fail(0, '需要文本');
      if (text.length > 1_000_000) fail(1_000_000, '输入超过 1000000 个字符');
      this.text = text;
      this.i = 0;
    }

    space() {
      while (this.i < this.text.length && /[ \t\r\n]/.test(this.text[this.i])) this.i++;
    }

    read(allowComma, origin = 0) {
      this.space();
      if (allowComma && this.text[this.i] === ',') {
        const comma = this.i++;
        this.space();
        if (this.i === this.text.length || /[a-zA-Z]/.test(this.text[this.i])) {
          fail(comma, '逗号后需要坐标');
        }
      }
      const at = this.i;
      decimal.lastIndex = at;
      const match = decimal.exec(this.text);
      if (!match) fail(at, this.text[at] === ',' ? '多余的逗号' : '需要有效的坐标');
      this.i = decimal.lastIndex;
      const result = origin + fixed(match, at);
      if (Math.abs(result) > LIMIT) fail(at, '相对移动后坐标绝对值超过 1000000');
      return result;
    }
  }

  function number(text) {
    const s = new Scanner(text);
    const value = s.read(false);
    s.space();
    if (s.i !== text.length) fail(s.i, '数值后有多余字符');
    return value;
  }

  function same(a, b) {
    return a[0] === b[0] && a[1] === b[1];
  }

  function line(segments, a, b, run, at) {
    if (same(a, b)) fail(at, '零长度线段可能表示圆点，无法安全处理');
    if (segments.length >= MAX_SEGMENTS) fail(at, '线段数超过 20000');
    segments.push({ a, b, run });
  }

  function path(d, closedRuns) {
    const s = new Scanner(d);
    const segments = [];
    let current = [0, 0], start = null, run = -1;
    let repeat = '', pendingMove = -1;
    for (;;) {
      s.space();
      if (s.i === d.length) break;
      const at = s.i;
      const explicit = /[a-zA-Z]/.test(d[at]);
      const command = explicit ? d[s.i++] : repeat;
      if (!command) fail(at, '需要路径命令');
      const op = command.toUpperCase();
      if (!'MLHVZ'.includes(op)) fail(at, '不支持路径命令 ' + command + '，仅支持 M、L、H、V、Z');
      if (run < 0 && op !== 'M') fail(at, '路径必须以 M 或 m 开始');
      if (pendingMove >= 0 && (op === 'M' || op === 'Z')) fail(at, '子路径缺少线段');

      if (op === 'Z') {
        if (!start) fail(at, '重复闭合命令');
        if (!same(current, start)) line(segments, current, start, run, at);
        closedRuns?.add(run);
        current = start;
        start = null;
        repeat = '';
        continue;
      }

      const relative = command !== op;
      const [x, y] = current;
      const next = [
        op === 'V' ? x : s.read(!explicit, relative ? x : 0),
        op === 'H' ? y : s.read(op !== 'V' || !explicit, relative ? y : 0)
      ];
      if (op === 'M') {
        start = next;
        run++;
        pendingMove = at;
        repeat = relative ? 'l' : 'L';
      } else {
        // After Z a drawing command starts another subpath at the old start.
        if (!start) {
          start = current;
          run++;
        }
        line(segments, current, next, run, at);
        pendingMove = -1;
        repeat = command;
      }
      current = next;
    }
    if (pendingMove >= 0) fail(pendingMove, '子路径缺少线段');
    if (!segments.length) fail(0, '路径缺少线段');
    return segments;
  }

  function points(text, closed) {
    const s = new Scanner(text);
    const segments = [];
    let first, last;
    for (;;) {
      const end = s.i;
      s.space();
      if (s.i === text.length) break;
      const at = s.i;
      if (last && at === end && text[at] !== ',') fail(at, '坐标对之间需要空白或逗号');
      const x = s.read(!!last);
      if (s.i < text.length && !/[ \t\r\n,-]/.test(text[s.i])) fail(s.i, '横纵坐标之间缺少分隔符');
      const next = [x, s.read(true)];
      if (last) line(segments, last, next, 0, at);
      else first = next;
      last = next;
    }
    if (!segments.length) fail(s.i, '至少需要两个点');
    if (closed && !same(last, first)) line(segments, last, first, 0, s.i);
    return segments;
  }

  const api = { number, path, points };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.InkPath = api;
})(globalThis);
