(function (root) {
  "use strict";

  const SCALE = 1000;
  const MAX_SEGMENTS = 20000;
  const MAX_USES = 250000;

  function checkPoint(point) {
    if (!Array.isArray(point) || point.length !== 2 ||
        !Number.isSafeInteger(point[0]) || !Number.isSafeInteger(point[1]) ||
        Math.abs(point[0]) > 1e9 || Math.abs(point[1]) > 1e9) {
      throw new RangeError("线段坐标必须是绝对值不超过 10 亿的定点整数。");
    }
  }

  // Every nonvertical line is ordered by x, including descending diagonals.
  function compare(a, b) {
    return a[0] - b[0] || a[1] - b[1];
  }

  function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a;
  }

  function lineKey(segment, low, high) {
    const dx = high[0] - low[0];
    const dy = high[1] - low[1];
    const divisor = gcd(dx, Math.abs(dy));
    const x = dx / divisor;
    const y = dy / divisor;
    // Products can exceed 2^53 even though all differences are exact.
    const offset = BigInt(x) * BigInt(low[1]) - BigInt(y) * BigInt(low[0]);
    return JSON.stringify([segment.layer, segment.stroke, segment.width,
      segment.cap, segment.join, x, y, offset.toString()]);
  }

  function distance(a, b) {
    return Math.hypot(b[0] - a[0], b[1] - a[1]) / SCALE;
  }

  // Neumaier compensation keeps small strokes visible in very large drawings.
  function lengthSum() {
    let sum = 0;
    let correction = 0;
    return {
      add(length) {
        const next = sum + length;
        correction += sum >= length ? (sum - next) + length : (length - next) + sum;
        sum = next;
      },
      value() { return sum + correction; }
    };
  }

  function analyze(segments) {
    if (segments.length > MAX_SEGMENTS) {
      throw new RangeError("线段数量超过 20000，请拆分线稿后再试。");
    }
    const lines = new Map();
    const total = lengthSum();
    segments.forEach((segment, index) => {
      const { a, b } = segment;
      checkPoint(a);
      checkPoint(b);
      const order = compare(a, b);
      if (!order) throw new RangeError("第 " + (index + 1) + " 条线段长度为零。");
      const [low, high] = order < 0 ? [a, b] : [b, a];
      const key = lineKey(segment, low, high);
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push({ point: low, index, start: true },
        { point: high, index, start: false });
      total.add(distance(a, b));
    });

    const atoms = [];
    const unique = lengthSum();
    let uses = 0;
    for (const events of lines.values()) {
      events.sort((p, q) => compare(p.point, q.point));
      const active = new Set();
      let a;
      for (const { point: b, index, start } of events) {
        // Events sharing an endpoint all take effect before the next interval.
        if (active.size && compare(a, b)) {
          uses += active.size;
          if (uses > MAX_USES) {
            throw new RangeError("区间与原线段的对应关系超过 250000，请拆分线稿后再试。");
          }
          const users = Array.from(active).sort((i, j) => i - j);
          const length = distance(a, b);
          atoms.push({ a, b, users, length });
          unique.add(length);
        }
        if (start) active.add(index);
        else active.delete(index);
        a = b;
      }
    }
    return { atoms, total: total.value(), unique: unique.value() };
  }

  function select(segments, atoms, singles) {
    const retained = segments.map(() => []);
    atoms.forEach((atom, index) => {
      if (singles.has(index)) retained[atom.users[0]].push(atom);
      else for (const source of atom.users) retained[source].push(atom);
    });

    const result = [];
    retained.forEach((pieces, source) => {
      const segment = segments[source];
      const reverse = compare(segment.a, segment.b) > 0;
      pieces.sort((p, q) => compare(p.a, q.a));
      if (reverse) pieces.reverse();
      let last;
      for (const piece of pieces) {
        const a = reverse ? piece.b : piece.a;
        const b = reverse ? piece.a : piece.b;
        if (last && !compare(last.b, a)) {
          last.b = b;
        } else {
          last = { a, b, source };
          result.push(last);
        }
      }
    });
    return result;
  }

  const api = Object.freeze({ analyze, select });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.InkGeometry = api;
})(globalThis);
