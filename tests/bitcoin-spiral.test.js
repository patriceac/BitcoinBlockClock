const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPoints, priceRadius, yearLabel, createInspection } = require('../app/src/main/assets/bitcoin-spiral');

test('calendar years turn clockwise from north, including leap years, with equal price decades', () => {
    const seed = { start: '2021-01-01', prices: [10] };
    const updates = { '2022-01-01': 10, '2023-01-01': 10, '2024-01-01': 10, '2024-07-02': 10, '2025-01-01': 10 };
    const points = buildPoints(seed, updates, Date.UTC(2025, 0, 1));
    const expected = [[0, -1], [1, 0], [0, 1], [-1, 0], [-Math.SQRT1_2, -Math.SQRT1_2], [0, -1]];
    points.forEach(({ x, y }, i) => {
        assert.ok(Math.abs(x / priceRadius(10) - expected[i][0]) < 1e-10);
        assert.ok(Math.abs(y / priceRadius(10) - expected[i][1]) < 1e-10);
    });
    assert.equal(priceRadius(1000) - priceRadius(100), 1);
    assert.ok(priceRadius(.01) > 0 && priceRadius(.01) < priceRadius(1));
    assert.equal(yearLabel(3, 2026), '2012, ’16, ’20, ’24, ’28');
});

test('merges dated observations in order, preserving gaps, rejecting bad and future prices', () => {
    const seed = { start: '2024-04-17', prices: [61000, null, 62000, 63800] };
    const updates = { '2024-04-19': 0, '2024-04-20': 63823.55, '2024-04-21': 63000, '2024-04-22': 90000 };
    const points = buildPoints(seed, updates, Date.UTC(2024, 3, 21));
    assert.deepEqual(points.map(p => p.price), [61000, 62000, 63823.55, 63000]);
    assert.equal(points[1].day - points[0].day, 2);
    assert.equal(points[2].halving, 840000);
    assert.deepEqual(points.map(p => p.high), [true, true, true, false]);
    assert.equal(seed.prices[3], 63800);
});

test('plots the dashboard daily USD prices and uses its live quote only for the quoted UTC day', () => {
    const now = Date.UTC(2026, 11, 5, 23, 59);
    const seed = { start: '2026-12-02', prices: [50000, null, 52926.48, 45185.08] };
    const archive = { '2026-12-03': 54000 };
    const daily = [{ x: '2026-12-03', y: null }, { x: '2026-12-04', y: 52885.58 }, { x: '2026-12-05', y: 45000 }];
    const quote = { asOf: now, USD: 42332.02, EUR: 39094.97 };
    const points = buildPoints(seed, archive, now, daily, quote);
    assert.deepEqual(points.map(p => p.price), [50000, 54000, 52885.58, 42332.02]);
    const latest = points.at(-1);
    assert.ok(Math.abs(Math.hypot(latest.x, latest.y) - priceRadius(quote.USD)) < 1e-10);
    assert.ok(latest.lowSoFar);
    assert.equal(buildPoints(seed, archive, now, daily).at(-1).price, 45000);
    assert.equal(buildPoints(seed, archive, now + 60000, daily, quote).at(-1).price, 45000);
});

test('marks the deepest drop in each turn and moves the current marker when a deeper low arrives', () => {
    const seed = { start: '2021-01-01', prices: [100, 25, 1000, 100, 650, 200] };
    const updates = { '2025-01-01': 800, '2025-01-02': 80, '2025-01-03': 40 };
    const lows = (now) => buildPoints(seed, updates, now).filter(p => p.low).map(p => [p.price, !!p.lowSoFar]);
    assert.deepEqual(lows(Date.UTC(2024, 11, 31)), [[100, true]]);
    assert.deepEqual(lows(Date.UTC(2025, 0, 1)), [[100, false], [800, true]]);
    assert.deepEqual(lows(Date.UTC(2025, 0, 2)), [[100, false], [80, true]]);
    assert.deepEqual(lows(Date.UTC(2025, 0, 3)), [[100, false], [40, true]]);
});

test('mouse inspection lasts until exit, keyboard and touch expire after one second, and close cancels', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let releases = 0;
    const inspection = createInspection(() => releases++, 1000);
    inspection.select(10);
    t.mock.timers.tick(500);
    inspection.select(11);
    t.mock.timers.tick(999);
    assert.equal(inspection.day, 11);
    t.mock.timers.tick(1);
    assert.equal(inspection.day, null);
    assert.equal(releases, 1);

    inspection.select(12, true);
    t.mock.timers.tick(2000);
    assert.equal(inspection.day, 12);
    inspection.select(inspection.day);
    t.mock.timers.tick(999);
    assert.equal(inspection.day, 12);
    t.mock.timers.tick(1);
    assert.equal(releases, 2);

    inspection.select(13);
    inspection.mouseEnter();
    t.mock.timers.tick(2000);
    assert.equal(inspection.day, 13);
    inspection.select(14);
    t.mock.timers.tick(2000);
    assert.equal(inspection.day, 14);
    inspection.release();
    assert.equal(inspection.day, null);
    assert.equal(releases, 3);

    inspection.select(15);
    inspection.select(null);
    t.mock.timers.tick(1000);
    assert.equal(releases, 3);
});
