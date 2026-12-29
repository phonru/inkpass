(function (root) {
  "use strict";

  function fail(message) {
    throw new Error("笔迹复核失败：" + message);
  }

  function validPoint(p) {
    return Array.isArray(p) && p.length === 2 &&
      Number.isSafeInteger(p[0]) && Number.isSafeInteger(p[1]) &&
      Math.abs(p[0]) <= 1e9 && Math.abs(p[1]) <= 1e9;
  }

  function lineOf(segment) {
    if (!segment || !validPoint(segment.a) || !validPoint(segment.b)) {
      fail("原线段坐标无效。");
    }
    const { a, b } = segment;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (!dx && !dy) fail("原线段长度为零。");
    const end = Math.abs(dx || dy);
    return {
      a, dx, dy, end, last: 0,
      partition: new Map([[0, -1], [end, 1]]),
      retained: new Map()
    };
  }

  // Project onto an integer axis increasing in the original drawing direction.
  function position(line, point) {
    if (!validPoint(point)) fail("区间端点坐标无效。");
    const { a, dx, dy, end } = line;
    const x = point[0] - a[0], y = point[1] - a[1];
    const onLine = dx === 0 ? x === 0 : dy === 0 ? y === 0 :
      BigInt(x) * BigInt(dy) === BigInt(y) * BigInt(dx);
    const t = dx ? x * Math.sign(dx) : y * Math.sign(dy);
    if (!onLine || t < 0 || t > end) fail("区间端点偏离或超出原线段。");
    return t;
  }

  // A half-open interval changes coverage only at its two ends. Cancelling
  // opposite changes accepts different subdivisions, but never a gap or extra pass.
  function change(events, t, delta) {
    const count = (events.get(t) || 0) + delta;
    if (count) events.set(t, count);
    else events.delete(t);
  }

  function validIndex(index, count) {
    return Number.isInteger(index) && index >= 0 && index < count;
  }

  function check(segments, atoms, singles, selected) {
    if (!Array.isArray(segments) || !Array.isArray(atoms) || !Array.isArray(selected) ||
        !singles || typeof singles.has !== "function" ||
        typeof singles[Symbol.iterator] !== "function") fail("复核数据格式无效。");
    for (const index of singles) {
      if (!validIndex(index, atoms.length)) fail("保留策略引用了不存在的区间。");
    }
    const lines = Array.from(segments, lineOf);
    for (let i = 0; i < atoms.length; i++) {
      const atom = atoms[i];
      if (!atom || !Array.isArray(atom.users) || !atom.users.length) fail("区间缺少来源。");
      const once = singles.has(i);
      let previous = -1;
      for (const source of atom.users) {
        if (!validIndex(source, lines.length) || source <= previous) fail("区间来源或顺序无效。");
        const first = segments[atom.users[0]], current = segments[source];
        if (first.layer !== current.layer || first.stroke !== current.stroke ||
            first.width !== current.width || first.cap !== current.cap || first.join !== current.join) {
          fail("同一区间的笔画图层或样式不同。");
        }
        const line = lines[source];
        const a = position(line, atom.a), b = position(line, atom.b);
        if (a === b) fail("区间长度为零。");
        const start = Math.min(a, b), end = Math.max(a, b);
        change(line.partition, start, 1);
        change(line.partition, end, -1);
        if (!once || previous === -1) {
          change(line.retained, start, 1);
          change(line.retained, end, -1);
        }
        previous = source;
      }
    }

    let previous = -1;
    for (const piece of selected) {
      if (!piece || !validIndex(piece.source, lines.length)) fail("输出片段来源无效。");
      if (piece.source < previous) fail("输出片段改变了原笔画顺序。");
      previous = piece.source;
      const line = lines[piece.source];
      const start = position(line, piece.a), end = position(line, piece.b);
      if (start >= end) fail("输出片段反向或长度为零。");
      if (start < line.last) fail("同一笔画内的片段重复或乱序。");
      line.last = end;
      change(line.retained, start, -1);
      change(line.retained, end, 1);
    }
    for (const line of lines) {
      if (line.partition.size) fail("区间未恰好覆盖原线段一次。");
      if (line.retained.size) fail("输出有遗漏或添笔，与保留策略不符。");
    }
    return true;
  }

  const api = Object.freeze({ check });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.InkVerify = api;
})(globalThis);
