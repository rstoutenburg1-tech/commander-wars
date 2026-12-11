import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadPuppeteer, resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteerPath = resolvePuppeteerCore();
const chromePath = resolveChrome();

if (!puppeteerPath || !chromePath) {
  test('selection browser sweep', { skip: `SKIP: ${!puppeteerPath ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}` }, () => {});
} else {
  const puppeteer = await loadPuppeteer(puppeteerPath);
  const baseUrl = process.env.CW_BROWSER_BASE_URL ?? 'http://127.0.0.1:4173';

  async function read(page, expression, ...args) {
    return page.evaluate(expression, ...args);
  }

  async function screenFor(page, target) {
    return read(page, (kind, id) => {
      const { world, view } = window.__cw;
      const item = kind === 'unit' ? world.units.find(candidate => candidate.id === id) : world.structures.find(candidate => candidate.id === id);
      if (!item) throw new Error(`${kind} ${id} is missing`);
      view.center({ x: item.x, z: item.z });
      return view.screen(item);
    }, target.kind, target.id);
  }

  async function centerOnUnits(page, ids) {
    await page.evaluate(movingIds => {
      const { world, view } = window.__cw;
      const units = movingIds.map(id => world.units.find(unit => unit.id === id));
      if (units.some(unit => !unit)) throw new Error('A camera subject is missing');
      view.center({
        x: units.reduce((sum, unit) => sum + unit.x, 0) / units.length,
        z: units.reduce((sum, unit) => sum + unit.z, 0) / units.length,
      });
    }, ids);
  }

  async function waitForVisibleMovement(page, ids, requireAll = false) {
    await page.waitForFunction(async ({ movingIds, all }) => {
      const { world, view } = window.__cw;
      const before = movingIds.map(id => {
        const unit = world.units.find(candidate => candidate.id === id);
        return unit && view.screen(unit);
      });
      await new Promise(resolve => requestAnimationFrame(resolve));
      const moving = movingIds.map((id, index) => {
        const unit = world.units.find(candidate => candidate.id === id);
        if (!unit || !before[index]) return false;
        const after = view.screen(unit);
        return Math.hypot(after.x - before[index].x, after.y - before[index].y) > 0.1;
      });
      return all ? moving.every(Boolean) : moving.some(Boolean);
    }, { timeout: 15000, polling: 'raf' }, { movingIds: ids, all: requireAll });
  }

  async function moveUnits(page, ids, offset = { x: 16, z: -12 }) {
    const start = await read(page, (ids, offset) => {
      const { input, world } = window.__cw;
      const units = ids.map(id => world.units.find(unit => unit.id === id));
      if (units.some(unit => !unit || unit.hp <= 0)) throw new Error('A movement test unit is unavailable');
      const point = {
        x: units.reduce((sum, unit) => sum + unit.x, 0) / units.length + offset.x,
        z: units.reduce((sum, unit) => sum + unit.z, 0) / units.length + offset.z,
      };
      const initial = Object.fromEntries(units.map(unit => [unit.id, { x: unit.x, z: unit.z }]));
      const accepted = input.dispatch({ type: 'order', ids, order: 'move', point });
      if (!accepted) throw new Error('The movement order was rejected');
      return { time: world.time, initial };
    }, ids, offset);
    await page.waitForFunction(({ ids: movingIds, initial, time }) => {
      const { world } = window.__cw;
      if (world.time < time + 0.25) return false;
      return movingIds.some(id => {
        const unit = world.units.find(candidate => candidate.id === id);
        const from = initial[id];
        return unit && Math.hypot(unit.x - from.x, unit.z - from.z) > 0.25;
      });
    }, { timeout: 12000 }, { ids, initial: start.initial, time: start.time });
    return start.initial;
  }

  async function moveUnitsTo(page, destinations) {
    const ids = destinations.map(destination => destination.id);
    const start = await read(page, moves => {
      const { input, world } = window.__cw;
      const initial = {};
      for (const { id, point } of moves) {
        const unit = world.units.find(candidate => candidate.id === id);
        if (!unit || unit.hp <= 0) throw new Error(`Movement test unit ${id} is unavailable`);
        initial[id] = { x: unit.x, z: unit.z };
        if (!input.dispatch({ type: 'order', ids: [id], order: 'move', point })) throw new Error(`Movement order for ${id} was rejected`);
      }
      return { time: world.time, initial };
    }, destinations);
    await page.waitForFunction(({ ids: movingIds, initial, time }) => {
      const { world } = window.__cw;
      if (world.time < time + 0.25) return false;
      return movingIds.every(id => {
        const unit = world.units.find(candidate => candidate.id === id);
        const from = initial[id];
        return unit && Math.hypot(unit.x - from.x, unit.z - from.z) > 0.25;
      });
    }, { timeout: 12000 }, { ids, initial: start.initial, time: start.time });
  }

  // Clicks use nearest-mesh picking, so a regiment-mate standing between the camera (+z)
  // and a moving footman legitimately takes the click. Regiment-one footmen are spawned
  // along +x, so moving toward -x/+z keeps the clicked footman in front of its neighbour.
  const AWAY_FROM_NEIGHBOUR = { x: -14, z: 10 };

  for (const viewport of [{ width: 1366, height: 768 }, { width: 2560, height: 1440 }]) {
    describe(`selection at ${viewport.width}x${viewport.height}`, { concurrency: false }, () => {
      let browser;
      let page;
      let testUnits;
      const pageErrors = [];

      before(async () => {
        browser = await puppeteer.launch({
          executablePath: chromePath,
          args: ['--use-angle=d3d11', '--enable-gpu'],
          headless: 'new',
        });
        page = await browser.newPage();
        page.on('pageerror', error => pageErrors.push(error.message));
        page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
        await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
        await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForSelector('[data-setup="solo"]', { timeout: 15000 });
        await page.click('[data-setup="solo"]');
        await page.waitForSelector('[data-setup="play"]', { timeout: 10000 });
        await page.click('[data-setup="play"]');
        await page.waitForSelector('#battlefield canvas', { timeout: 60000 });
        assert.ok(await page.evaluate(() => !!window.__cw), 'the ?testhooks page exposes window.__cw');
        await page.evaluate(() => {
          window.__cw.world.aiEnabled = false;
          window.__cw.world.paused = false;
        });
        testUnits = await page.evaluate(() => {
          const { view, spawnTestFootmen } = window.__cw;
          const regimentOne = spawnTestFootmen(2, { x: -79, z: 72 }, 1, 3);
          const regimentTwo = spawnTestFootmen(2, { x: -59, z: 72 }, 2, 3);
          const all = [...regimentOne, ...regimentTwo];
          const units = all.map(id => window.__cw.world.units.find(unit => unit.id === id));
          view.center({
            x: units.reduce((sum, unit) => sum + unit.x, 0) / units.length,
            z: units.reduce((sum, unit) => sum + unit.z, 0) / units.length,
          });
          return { regimentOne, regimentTwo, all };
        });
      });

      after(async () => {
        await browser?.close();
      });

      test('click-selects exactly one own unit while it is moving', async () => {
        const id = testUnits.regimentOne[0];
        await moveUnits(page, [id], AWAY_FROM_NEIGHBOUR);
        await centerOnUnits(page, [id]);
        await waitForVisibleMovement(page, [id]);
        const point = await screenFor(page, { kind: 'unit', id });
        await page.mouse.click(point.x, point.y);
        const selected = await read(page, () => [...window.__cw.input.selected]);
        assert.deepEqual(selected, [id]);
      });

      test('box-selects moving units and Shift adds to the selection', async () => {
        const ids = [...testUnits.regimentOne, ...testUnits.regimentTwo];
        await moveUnitsTo(page, [
          { id: testUnits.regimentOne[0], point: { x: -74, z: 68 } },
          { id: testUnits.regimentOne[1], point: { x: -71, z: 68 } },
          { id: testUnits.regimentTwo[0], point: { x: -54, z: 68 } },
          { id: testUnits.regimentTwo[1], point: { x: -51, z: 68 } },
        ]);
        await centerOnUnits(page, ids);
        await waitForVisibleMovement(page, ids, true);
        const leftGroup = testUnits.regimentOne;
        const rightGroup = testUnits.regimentTwo;
        const drag = async (groupIds, shift = false) => {
          const points = await read(page, selectedIds => {
            const { world, view } = window.__cw;
            return selectedIds.map(id => view.screen(world.units.find(unit => unit.id === id)));
          }, groupIds);
          const xs = points.map(point => point.x), ys = points.map(point => point.y);
          await page.mouse.move(Math.min(...xs) - 12, Math.min(...ys) - 12);
          await page.mouse.down({ button: 'left' });
          await page.mouse.move(Math.max(...xs) + 12, Math.max(...ys) + 12, { steps: 4 });
          await page.mouse.up({ button: 'left' });
          if (shift) await page.keyboard.up('Shift');
        };
        await drag(leftGroup);
        const first = await read(page, () => [...window.__cw.input.selected]);
        assert.deepEqual(first.sort((a, b) => a - b), testUnits.regimentOne.slice().sort((a, b) => a - b));

        await page.keyboard.down('Shift');
        await drag(rightGroup, true);
        const combined = await read(page, () => [...window.__cw.input.selected]);
        assert.deepEqual(combined.sort((a, b) => a - b), ids.sort((a, b) => a - b));
      });

      test('double-click selects the moving footman\'s regiment; Ctrl-click selects visible own footmen by kind', async () => {
        const id = testUnits.regimentOne[0];
        await moveUnits(page, [id], AWAY_FROM_NEIGHBOUR);
        await centerOnUnits(page, [id]);
        await waitForVisibleMovement(page, [id]);
        const target = await screenFor(page, { kind: 'unit', id });
        await page.mouse.click(target.x, target.y, { delay: 30 });
        const nextTarget = await screenFor(page, { kind: 'unit', id });
        await page.mouse.click(nextTarget.x, nextTarget.y, { delay: 30 });
        const regimentSelection = await read(page, clickedId => {
          const { world, input } = window.__cw;
          const clicked = world.units.find(unit => unit.id === clickedId);
          const troopKinds = ['footman', 'archer', 'musketeer', 'knight'];
          const expectedRegiment = world.units.filter(unit => unit.team === 0 && troopKinds.includes(unit.kind) && unit.hp > 0 && unit.garrison === undefined && unit.regiment === clicked.regiment).map(unit => unit.id);
          return { selected: [...input.selected], expectedRegiment, regiment: clicked.regiment };
        }, id);
        assert.deepEqual(regimentSelection.selected.sort((a, b) => a - b), regimentSelection.expectedRegiment.sort((a, b) => a - b));

        await page.keyboard.down('Control');
        const ctrlPoint = await screenFor(page, { kind: 'unit', id });
        await page.mouse.click(ctrlPoint.x, ctrlPoint.y);
        await page.keyboard.up('Control');
        const typeSelection = await read(page, clickedId => {
          const { world, input, view } = window.__cw;
          const bounds = view.getViewportRect();
          const clickedRegiment = world.units.find(unit => unit.id === clickedId).regiment;
          const visibleOwnFootmen = world.units.filter(unit => {
            if (unit.team !== 0 || unit.kind !== 'footman' || unit.hp <= 0) return false;
            const point = view.screen(unit);
            return point.x >= bounds.left && point.x <= bounds.right && point.y >= bounds.top && point.y <= bounds.bottom;
          }).map(unit => unit.id);
          const visibleOtherRegiment = visibleOwnFootmen.some(id => world.units.find(unit => unit.id === id).regiment !== clickedRegiment);
          return { selected: [...input.selected], visibleOwnFootmen, visibleOtherRegiment };
        }, id);
        assert.ok(typeSelection.visibleOtherRegiment, 'the visible fixture includes a footman from another regiment');
        assert.deepEqual(typeSelection.selected.sort((a, b) => a - b), typeSelection.visibleOwnFootmen.sort((a, b) => a - b));
      });

      test('Selection Rings stay aligned with each selected moving model over several frames', async () => {
        const ids = testUnits.all;
        const ringMoves = await read(page, selectedIds => {
          const { world, navigation } = window.__cw;
          if (!navigation) throw new Error('Navigation test helpers are unavailable');
          const candidates = [{ x: -30, z: 30 }, { x: -25, z: 25 }, { x: -20, z: 20 }, { x: -15, z: 15 }, { x: -10, z: 10 }, { x: 0, z: 0 }];
          return selectedIds.map(id => {
            const unit = world.units.find(candidate => candidate.id === id);
            const start = { x: unit.x, z: unit.z };
            const minimumDistance = Math.max(30, unit.speed * 6);
            const point = candidates.map(candidate => navigation.projectWalkable(candidate))
              .find(candidate => navigation.walkable(candidate) && Math.hypot(candidate.x - start.x, candidate.z - start.z) >= minimumDistance);
            if (!point) throw new Error(`No verified walkable destination at least ${minimumDistance} units from ${id}`);
            return { id, point, start, minimumDistance };
          });
        }, ids);
        await moveUnitsTo(page, ringMoves);
        const actualGoals = await read(page, moves => {
          const { world, navigation } = window.__cw;
          return moves.map(({ id, start, minimumDistance }) => {
            const unit = world.units.find(candidate => candidate.id === id);
            return {
              id,
              walkable: navigation.walkable(unit.goal),
              distance: Math.hypot(unit.goal.x - start.x, unit.goal.z - start.z),
              minimumDistance,
            };
          });
        }, ringMoves);
        assert.ok(actualGoals.every(goal => goal.walkable), `ordered goals must be walkable: ${JSON.stringify(actualGoals)}`);
        assert.ok(actualGoals.every(goal => goal.distance >= goal.minimumDistance), `ordered goals must preserve the march distance: ${JSON.stringify(actualGoals)}`);
        await centerOnUnits(page, ids);
        await page.evaluate(selectedIds => {
          window.__cw.input.selected.clear();
          selectedIds.forEach(id => window.__cw.input.selected.add(id));
        }, ids);
        const bounds = await read(page, () => window.__cw.view.getViewportRect());
        const selected = await read(page, () => [...window.__cw.input.selected]);
        assert.deepEqual(selected.sort((a, b) => a - b), ids.sort((a, b) => a - b));
        await waitForVisibleMovement(page, ids, true);
        const samples = await read(page, async asyncIds => {
          const { view, world } = window.__cw;
          const results = [];
          const bounds = view.getViewportRect();
          const startPositions = Object.fromEntries(asyncIds.map(id => {
            const unit = world.units.find(candidate => candidate.id === id);
            return [id, { x: unit.x, z: unit.z }];
          }));
          const previousPositions = new Map(Object.entries(startPositions));
          view.camera.updateMatrixWorld(true);
          const project = position => {
            const multiply = (vector, elements) => [
              elements[0] * vector[0] + elements[4] * vector[1] + elements[8] * vector[2] + elements[12] * vector[3],
              elements[1] * vector[0] + elements[5] * vector[1] + elements[9] * vector[2] + elements[13] * vector[3],
              elements[2] * vector[0] + elements[6] * vector[1] + elements[10] * vector[2] + elements[14] * vector[3],
              elements[3] * vector[0] + elements[7] * vector[1] + elements[11] * vector[2] + elements[15] * vector[3],
            ];
            const cameraPoint = multiply([position.x, position.y, position.z, 1], view.camera.matrixWorldInverse.elements);
            const clip = multiply(cameraPoint, view.camera.projectionMatrix.elements);
            return { x: clip[0] / clip[3], y: clip[1] / clip[3] };
          };
          for (let frame = 0; frame < 5; frame++) {
            const previousTime = world.time;
            await new Promise(resolve => {
              const waitForTick = () => world.time > previousTime ? resolve() : requestAnimationFrame(waitForTick);
              requestAnimationFrame(waitForTick);
            });
            view.scene.updateMatrixWorld(true);
            view.camera.updateMatrixWorld(true);
            for (const id of asyncIds) {
              let root;
              view.scene.traverse(object => { if (object.userData.id === id && object.name !== 'selection_ring') root = object; });
              const ring = root?.children.find(child => child.name === 'selection_ring');
              const unit = world.units.find(candidate => candidate.id === id);
              if (!root || !ring || !unit) throw new Error(`Missing model or Selection Ring for ${id}`);
              const modelPosition = { x: root.position.x, y: root.position.y, z: root.position.z };
              const ringWorld = ring.getWorldPosition(new ring.position.constructor());
              const ringPosition = { x: ringWorld.x, y: ringWorld.y, z: ringWorld.z };
              const ringScreen = project(ringPosition);
              const rootAtRingHeight = project({ x: modelPosition.x, y: ringPosition.y, z: modelPosition.z });
              const previousPosition = previousPositions.get(String(id));
              const movementDelta = Math.hypot(unit.x - previousPosition.x, unit.z - previousPosition.z);
              if (movementDelta <= 0.001) throw new Error(`Unit ${id} stopped before ring sample ${frame + 1}`);
              previousPositions.set(String(id), { x: unit.x, z: unit.z });
              results.push({
                id,
                groundPlaneError: Math.hypot(modelPosition.x - ringPosition.x, modelPosition.z - ringPosition.z),
                screenError: Math.hypot((rootAtRingHeight.x - ringScreen.x) * bounds.width / 2, (rootAtRingHeight.y - ringScreen.y) * bounds.height / 2),
                movementDelta,
                position: { x: unit.x, z: unit.z },
              });
            }
          }
          return { results, startPositions };
        }, ids);
        assert.ok(bounds.width > 0 && bounds.height > 0);
        for (const id of ids) {
          const trajectory = samples.results.filter(sample => sample.id === id);
          const start = samples.startPositions[id];
          const end = trajectory.at(-1).position;
          assert.ok(Math.hypot(end.x - start.x, end.z - start.z) > 0.01, `unit ${id} moves across the full ring sampling window`);
        }
        assert.ok(samples.results.every(sample => sample.movementDelta > 0.001), `all ring samples occur during movement: ${JSON.stringify(samples.results)}`);
        assert.ok(samples.results.every(sample => sample.groundPlaneError < 0.001), `ring ground-plane position differs from model root: ${JSON.stringify(samples.results)}`);
        assert.ok(samples.results.every(sample => sample.screenError <= 3), `ring screen projection differs from model root at ring height: ${JSON.stringify(samples.results)}`);
      });

      test('selects the Keep, Barracks, captured territory structure and territory panel by clicking them', async () => {
        const home = await read(page, () => {
          const { world } = window.__cw;
          return {
            keep: world.units.find(unit => unit.team === 0 && unit.kind === 'base').id,
            barracks: world.structures.find(structure => structure.team === 0 && structure.site === 0 && structure.structure === 'barracks').id,
          };
        });
        for (const target of [{ kind: 'unit', id: home.keep }, { kind: 'structure', id: home.barracks }]) {
          const point = await screenFor(page, target);
          await page.mouse.click(point.x, point.y);
          const selected = await read(page, () => ({ ids: [...window.__cw.input.selected], territory: window.__cw.input.selectedTerritorySite }));
          assert.deepEqual(selected.ids, [target.id]);
          assert.equal(selected.territory, null);
        }

        const outpost = await read(page, () => {
          const { world, view } = window.__cw;
          const mine = world.structures.find(structure => structure.team === 0 && structure.structure === 'goldmine');
          const site = world.map.territories[1];
          world.players[1].eliminated = true;
          world.units = world.units.filter(unit => unit.team !== 1);
          world.structures = world.structures.filter(structure => structure.team !== 1);
          world.territories[1].owner = 0;
          world.territories[1].kind = 'captured';
          const siteMine = { ...mine, id: world.nextId++, site: 1, x: site.structures.find(entry => entry.structure === 'goldmine').x, z: site.structures.find(entry => entry.structure === 'goldmine').z };
          world.structures.push(siteMine);
          view.center(site.base);
          return { mine: siteMine.id, keep: site.base };
        });
        await new Promise(resolve => setTimeout(resolve, 100));
        const minePoint = await screenFor(page, { kind: 'structure', id: outpost.mine });
        await page.mouse.click(minePoint.x, minePoint.y);
        let selected = await read(page, () => ({ ids: [...window.__cw.input.selected], territory: window.__cw.input.selectedTerritorySite }));
        assert.deepEqual(selected.ids, [outpost.mine]);
        assert.equal(selected.territory, null);

        const keepPoint = await read(page, point => window.__cw.view.screen(point), outpost.keep);
        await page.mouse.click(keepPoint.x, keepPoint.y);
        selected = await read(page, () => ({ ids: [...window.__cw.input.selected], territory: window.__cw.input.selectedTerritorySite, card: window.__cw.input.card().map(slot => slot.label) }));
        assert.deepEqual(selected.ids, []);
        assert.equal(selected.territory, 1);
        assert.ok(selected.card.includes('Build Gold Mine'), `territory panel command card: ${selected.card.join(', ')}`);
      });

      test('clicking empty ground clears selection', async () => {
        const empty = await read(page, () => {
          const { view } = window.__cw;
          const bounds = view.getViewportRect();
          for (let y = bounds.top + 24; y < bounds.bottom - 24; y += 28) {
            for (let x = bounds.left + 24; x < bounds.right - 24; x += 28) {
              if (!view.pickTarget(x, y).id && view.pickTarget(x, y).territorySite === undefined) return { x, y };
            }
          }
          throw new Error('Could not find a ground point without a pickable object');
        });
        await page.evaluate(() => window.__cw.input.selectKeep());
        await page.mouse.click(empty.x, empty.y);
        const selected = await read(page, () => ({ ids: [...window.__cw.input.selected], territory: window.__cw.input.selectedTerritorySite }));
        assert.deepEqual(selected, { ids: [], territory: null });
      });

      test('the opt-in page reports no runtime errors', () => {
        assert.deepEqual(pageErrors, []);
      });
    });
  }
}

