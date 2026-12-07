const test = require('node:test'); const assert = require('node:assert');
const load = require('./load');

test('pay status: components, yesterday and tips hold together', () => {
  const FD = load(9); FD.init(7, { storage: null });
  const st = FD.state, d = st.clock.date;
  for (const v of st.world.vsrs.filter(x => x.kind === 'sales')) {
    const p = FD.kpiStatus(st, v.id, d), mt = FD.monthTarget(v.route, d);
    // bonus pending: no amount anywhere
    assert.strictEqual(p.pot, null); assert.strictEqual(p.likely, null);
    assert.strictEqual(p.parts.cake.pay, null); assert.strictEqual(p.parts.grocery.pay, null);
    assert.strictEqual(p.target, mt ? mt.total : 0);
    assert.strictEqual(p.parts.cake.goal, mt ? mt.cake : 0);
    assert.strictEqual(p.parts.grocery.goal, mt ? mt.canned : 0);
    assert.strictEqual(p.parts.active.need, mt ? mt.active : 0);
    if (!mt) for (const k of ['cake', 'grocery', 'active']) assert.strictEqual(p.parts[k].status, null, 'no target, no status');
    assert.ok(FD.isSellingDay(p.yesterday.date) && p.yesterday.date < d);
    // off-plan invoices count: invoiced is every store with an order this month
    const m0 = d.slice(0, 8) + '01', inv = new Set(st.orders.filter(o => o.vsr === v.id && o.date >= m0 && o.date <= d && o.value > 0).map(o => o.store));
    assert.strictEqual(p.parts.active.done, inv.size);
    for (let i = 1; i < p.tips.length; i++) assert.ok(p.tips[i - 1].risk > p.tips[i].risk || p.tips[i - 1].risk === p.tips[i].risk && p.tips[i - 1].stake >= p.tips[i].stake);
  }
});

// Acceptance tests from the KPI targets spec (7 Dec 2026), on a small December state
test('December targets: %, status, stores, product groups, Friday, month edge, no row', () => {
  const FD = load(9); FD.init(7, { storage: null });
  const cake = FD.SKUS.find(k => k.category !== 'other').code, canned = FD.SKUS.find(k => k.category === 'other').code;
  const nuts = FD.SKUS.find(k => k.category === 'nuts').code;
  const mk = (route, orders) => ({ dv: 0, lang: 'en', clock: { date: '2026-12-31', time: '23:00' }, covers: [], recs: [], returns: [], visits: [], rules: {},
    world: { vsrs: [{ id: 'X', route, kind: 'sales' }], stores: [] }, orders: orders.map(([store, date, sku, value]) => ({ store, date, sku, value, units: 1, vsr: 'X' })) });
  const day = '2026-12-31';
  // 1 Cake %: RYD 01, 26,066 of 52,131 -> 50
  let p = FD.kpiStatus(mk('RYD_01', [['A', '2026-12-10', cake, 26066]]), 'X', day);
  assert.strictEqual(Math.floor(100 * p.parts.cake.done / p.parts.cake.goal), 50);
  // 2 Canned met: RYD 03, 10,001 of 10,001
  p = FD.kpiStatus(mk('RYD_03', [['A', '2026-12-10', canned, 10001]]), 'X', day);
  assert.strictEqual(p.parts.grocery.status, 'DONE'); assert.strictEqual(Math.floor(100 * p.parts.grocery.done / p.parts.grocery.goal), 100);
  // 3 Over target: RYD 06, 56,677 of 51,524 -> 110
  p = FD.kpiStatus(mk('RYD_06', [['A', '2026-12-10', cake, 56677]]), 'X', day);
  assert.strictEqual(Math.floor(100 * p.parts.cake.done / p.parts.cake.goal), 110); assert.strictEqual(p.parts.cake.status, 'DONE');
  // 4-5 Stores: 48 different stores (no plan, so all off-plan) of 97
  p = FD.kpiStatus(mk('RYD_01', Array.from({ length: 48 }, (_, i) => ['S' + i, '2026-12-10', cake, 10])), 'X', day);
  assert.strictEqual(p.parts.active.done, 48); assert.strictEqual(p.parts.active.need, 97);
  // 6 Product group: nuts count to Cake, not Canned
  p = FD.kpiStatus(mk('RYD_01', [['A', '2026-12-10', nuts, 100]]), 'X', day);
  assert.strictEqual(p.parts.cake.done, 100); assert.strictEqual(p.parts.grocery.done, 0);
  // 8 Friday sale counts; Friday is not a selling day
  p = FD.kpiStatus(mk('RYD_01', [['A', '2026-12-18', cake, 500]]), 'X', day);
  assert.strictEqual(p.parts.cake.done, 500); assert.ok(!FD.isSellingDay('2026-12-18'));
  assert.strictEqual(FD.periodSales(mk('RYD_01', []), 'X', '2026-12-18', '2026-12-18').days, 0);
  // 9 Day target = (Cake + Canned) / 27 selling days
  const one = FD.periodSales(mk('RYD_01', [['A', '2026-12-02', cake, 2309]]), 'X', '2026-12-02', '2026-12-02');
  assert.ok(Math.abs(one.target - 62318 / 27) < 1e-6); assert.strictEqual(Math.floor(100 * one.sales / one.target), 100);
  // 10 Range into January with no January row: only December days carry a target
  const span = FD.periodSales(mk('RYD_01', []), 'X', '2026-12-28', '2027-01-04');
  const decDays = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].length;
  assert.ok(Math.abs(span.target - decDays * 62318 / 27) < 1e-6);
  // 11 No row: January, and a route outside the pilot
  for (const [route, d] of [['RYD_01', '2027-01-20'], ['RYD_02', '2026-12-20']]) {
    p = FD.kpiStatus(mk(route, [['A', d, cake, 100]]), 'X', d);
    assert.strictEqual(p.target, 0); assert.strictEqual(p.parts.cake.status, null); assert.strictEqual(p.parts.active.status, null);
  }
  // 13 Bonus pending: no amount
  assert.strictEqual(FD.BONUS_PENDING, true);
  p = FD.kpiStatus(mk('RYD_01', [['A', '2026-12-10', cake, 100]]), 'X', day);
  assert.strictEqual(p.likely, null); assert.strictEqual(p.pot, null);
});

test('Stores status by selling days gone; tips read sales only, never the plan', () => {
  const FD = load(9); FD.init(7, { storage: null });
  const cake = FD.SKUS.find(k => k.category !== 'other').code;
  const mk = (route, orders) => ({ dv: 0, lang: 'en', clock: { date: '2026-12-10', time: '07:00' }, covers: [], recs: [], returns: [], visits: [], rules: {},
    world: { vsrs: [{ id: 'X', route, kind: 'sales' }], stores: [] }, orders: orders.map(([store, date, sku, value]) => ({ store, date, sku, value, units: 1, vsr: 'X' })) });
  const stores = n => Array.from({ length: n }, (_, i) => ['S' + i, '2026-12-02', cake, 10]);
  // Rahim (RYD 03, 92) on 10 Dec: 8 of 27 selling days gone -> 92 x 8 / 27 = 27.3, so 28 stores are On track
  assert.strictEqual(FD.kpiStatus(mk('RYD_03', stores(27)), 'X', '2026-12-10').parts.active.status, 'AT_RISK');
  assert.strictEqual(FD.kpiStatus(mk('RYD_03', stores(28)), 'X', '2026-12-10').parts.active.status, 'ON_TRACK');
  assert.strictEqual(FD.kpiStatus(mk('RYD_03', stores(92)), 'X', '2026-12-10').parts.active.status, 'DONE');
  // Get an order from: his customers last month that have not bought this month
  const p = FD.kpiStatus(mk('RYD_03', [['A', '2026-11-20', cake, 10], ['B', '2026-11-21', cake, 10], ['A', '2026-12-02', cake, 10]]), 'X', '2026-12-10');
  const nobuy = p.tips.find(x => x.k === 'NOBUY');
  assert.deepStrictEqual(nobuy.stores, ['B']);
  assert.ok(!p.tips.some(x => x.k === 'UNVISITED'), 'no plan-based tip');
});
