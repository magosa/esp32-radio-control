import test from "node:test";
import assert from "node:assert/strict";
import { cellIndex } from "../../scene/grid";
import { compilePlan, samplePlan } from "../../scene/timedPlan";
import type { Furniture, SceneMap } from "../../scene/types";
import {
  VIEW_BOX, ZOOMS, applyMatrix, axisTicks, cellPath, clampToArea, clientToMm, displayLayout, doorLayout, furnitureLayout, gridLines,
  headingArrow, hitStageItem, humanGroupLayout, isTap, mapSummary, mmToSvg, moveMarkers, pxPerMm, resizeDisplayBox, svgAngle, svgToMm, svgY, textMm, wrapDisplayText, zoomWidth,
} from "../../scene/mapView";

const near = (actual: number, expected: number, epsilon = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} is not within ${epsilon} of ${expected}`);

test("the view box is the 1100 x 620 mm area", () => {
  assert.equal(VIEW_BOX, "0 0 1100 620");
});

test("human groups keep every icon inside the map, including 1000 people at its corners", () => {
  for (const count of [1, 2, 12, 1000]) {
    for (const center of [{ x: 14, y: 14 }, { x: 1086, y: 606 }, { x: 550, y: 310 }]) {
      const box = humanGroupLayout(count, center);
      assert.ok(box.width <= 144 && box.height <= 144);
      for (let index = 0; index < count; index++) {
        const x = box.x - box.width / 2 + (index % box.columns + 0.5) * box.step;
        const y = box.y + box.height / 2 - (Math.floor(index / box.columns) + 0.5) * box.step;
        const half = box.step * 14 / 32;
        assert.ok(x - half >= 0 && x + half <= 1100);
        assert.ok(y - half >= 0 && y + half <= 620);
      }
    }
  }
  for (const invalid of [0, -1, 1.5, 1001, Number.NaN]) assert.throws(() => humanGroupLayout(invalid, { x: 0, y: 0 }), /人数/);
});

test("y is flipped at both edges of the area", () => {
  assert.equal(svgY(0), 620);
  assert.equal(svgY(620), 0);
  assert.deepEqual(mmToSvg({ x: 30, y: 100 }), { x: 30, y: 520 });
  assert.deepEqual(svgToMm({ x: 30, y: 520 }), { x: 30, y: 100 });
});

test("angles are negated because svg y points down", () => {
  assert.equal(svgAngle(90), -90);
  assert.equal(svgAngle(-45), 45);
  assert.equal(svgAngle(0), 0);
});

test("the top-right cell lands in the top-right corner of the svg", () => {
  assert.equal(cellPath([cellIndex(54, 30)]), "M1080 0h20v20h-20Z");
  assert.equal(cellPath([0]), "M0 600h20v20h-20Z");
  assert.equal(cellPath([0, 1]), "M0 600h20v20h-20ZM20 600h20v20h-20Z");
});

test("a 90 degree yaw arrow points up on screen", () => {
  const arrow = headingArrow(90, 52, 10);
  near(arrow.tip.x, 0);
  near(arrow.tip.y, -52);
  near(arrow.barbs[0].x + arrow.barbs[1].x, 0);
  near(arrow.barbs[0].y, arrow.barbs[1].y);
  assert.ok(arrow.barbs[0].y > arrow.tip.y, "barbs sit behind the tip");
  const east = headingArrow(0, 52, 10);
  near(east.tip.x, 52);
  near(east.tip.y, 0);
  const west = headingArrow(180, 52, 10);
  near(west.tip.x, -52);
});

test("client to mm converts through the inverse matrix and round-trips", () => {
  // svg is drawn at 0.8 px/mm with its origin at client (100, 50).
  const forward = { a: 0.8, b: 0, c: 0, d: 0.8, e: 100, f: 50 };
  const inverse = { a: 1.25, b: 0, c: 0, d: 1.25, e: -125, f: -62.5 };
  const target = { x: 250, y: 410 };
  const svg = mmToSvg(target);
  const client = applyMatrix(forward, svg.x, svg.y);
  const back = clientToMm(client, inverse);
  near(back.x, target.x);
  near(back.y, target.y);
  // y = 0 sits on the bottom edge of the drawing.
  const bottom = clientToMm(applyMatrix(forward, 0, 620), inverse);
  near(bottom.y, 0);
});

test("points outside the area are clamped", () => {
  const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  assert.deepEqual(clientToMm({ x: -40, y: -10 }, identity), { x: 0, y: 620 });
  assert.deepEqual(clientToMm({ x: 5000, y: 900 }, identity), { x: 1100, y: 0 });
  assert.deepEqual(clampToArea({ x: 1200, y: -5 }), { x: 1100, y: 0 });
});

test("a tap tolerates small movement and rejects a drag", () => {
  assert.equal(isTap({ x: 10, y: 10 }, { x: 14, y: 12 }), true);
  assert.equal(isTap({ x: 10, y: 10 }, { x: 40, y: 10 }), false);
});

test("zoom level is fit (全体) only", () => {
  assert.deepEqual(ZOOMS.map((zoom) => zoom.label), ["全体"]);
  assert.deepEqual(ZOOMS.map((zoom) => zoomWidth(zoom.id)), ["100%"]);
});

test("text never drops below 12 screen pixels", () => {
  near(pxPerMm(550, 310), 0.5);
  near(pxPerMm(1100, 100), 100 / 620);
  assert.equal(pxPerMm(0, 0), 0);
  near(textMm(10, 0.5), 24);
  near(textMm(10, 2), 10);
  near(textMm(10, 0), 10);
});

test("grid lines sit on multiples of the edit grid inside the area", () => {
  const hundred = gridLines(100);
  assert.deepEqual(hundred.xs, [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
  assert.deepEqual(hundred.ys, [100, 200, 300, 400, 500, 600]);
  assert.equal(gridLines(20).xs.length, 54);
  assert.equal(gridLines(20).ys.length, 30);
});

test("furniture keeps its footprint centre and flips y", () => {
  const desk: Furniture = { id: "d", roomId: "r", cell: 0, type: "desk", rotation: 0 };
  assert.deepEqual(furnitureLayout(desk), { x: 10, y: 610, width: 20, height: 20, rotation: 0, long: false });
  const bench: Furniture = { id: "b", roomId: "r", cell: 0, cells: [0, 1], type: "chair", rotation: 0 };
  assert.deepEqual(furnitureLayout(bench), { x: 20, y: 610, width: 40, height: 20, rotation: 0, long: true });
});

test("a vertical long item is turned so its back follows the long side", () => {
  const tall: Furniture = { id: "t", roomId: "r", cell: 0, cells: [0, 55], type: "desk", rotation: 0 };
  assert.deepEqual(furnitureLayout(tall), { x: 10, y: 600, width: 40, height: 20, rotation: 90, long: true });
  const plant: Furniture = { id: "p", roomId: "r", cell: 0, cells: [0, 55], type: "plant", rotation: 0 };
  assert.deepEqual(furnitureLayout(plant), { x: 10, y: 600, width: 20, height: 40, rotation: 0, long: true });
});

test("door layout is anchored at the left or at the top in svg space", () => {
  assert.deepEqual(doorLayout({ x1: 100, y1: 200, x2: 140, y2: 200 }), { x: 100, y: 420, length: 40, rotate: 0 });
  assert.deepEqual(doorLayout({ x1: 100, y1: 200, x2: 100, y2: 240 }), { x: 100, y: 380, length: 40, rotate: 90 });
});

test("display text wraps at 22 characters and keeps five lines", () => {
  assert.deepEqual(wrapDisplayText("a\n\nb"), ["a", "", "b"]);
  assert.deepEqual(wrapDisplayText("x".repeat(23)), ["x".repeat(22), "x"]);
  const many = wrapDisplayText("1\n2\n3\n4\n5\n6");
  assert.equal(many.length, 5);
  assert.equal(many[4], "5…");
});

test("a display box is clamped inside the area", () => {
  const box = displayLayout("hello", 14, { x: 1095, y: 5 });
  assert.ok(box.x + box.width / 2 <= 1100);
  assert.ok(box.y + box.height / 2 <= 620);
  assert.ok(box.x - box.width / 2 >= 0);
  assert.ok(box.y - box.height / 2 >= 0);
  assert.deepEqual(box.lines, ["hello"]);
  const middle = displayLayout("hello", 14, { x: 500, y: 300 });
  assert.equal(middle.x, 500);
  assert.equal(middle.y, 300);
});

test("resized display geometry and fitted font are independent of viewport scale", () => {
  const size = { width: 240, height: 100 }, center = { x: 500, y: 300 };
  assert.deepEqual(displayLayout("hello\nworld", 14, center, size), displayLayout("hello\nworld", 70, center, size));
  const box = displayLayout("hello\nworld", 14, center, size);
  assert.ok(box.font * 6 <= size.width);
  assert.ok(box.lineHeight * box.lines.length + box.font <= size.height + 1e-9);
  assert.deepEqual(resizeDisplayBox({ x: 100, y: 100 }, { x: 1, y: 1 }, { x: 400, y: 250 }),
    { x: 250, y: 175, width: 300, height: 150 });
  assert.deepEqual(resizeDisplayBox({ x: 100, y: 100 }, { x: -1, y: -1 }, { x: -50, y: -50 }),
    { x: 50, y: 50, width: 100, height: 100 });
  assert.deepEqual(resizeDisplayBox({ x: 100, y: 100 }, { x: 1, y: 1 }, { x: 0, y: 0 }),
    { x: 100.5, y: 100.5, width: 1, height: 1 });
  for (const x of [-1, 1] as const) for (const y of [-1, 1] as const) {
    assert.deepEqual(resizeDisplayBox(center, { x, y }, { x: center.x + x * 80, y: center.y + y * 40 }),
      { x: center.x + x * 40, y: center.y + y * 20, width: 80, height: 40 });
  }
});

test("the summary counts rooms and actors for assistive technology", () => {
  const map: SceneMap = {
    id: "m", name: "本館", editGridMm: 20, doorMode: "story", rooms: [], tracks: [],
  };
  const text = mapSummary(map, {
    time: 2.345, actors: [{ kind: "robot", count: 1 }, { kind: "human", count: 3 }, { kind: "robot", count: 1 }],
  });
  assert.equal(text, "本館。部屋0室、ロボット2台、人3人、時刻2.3秒");
});

test("axisTicks, moveMarkers and hitStageItem resolve waypoints, displays, actors and rooms", () => {
  assert.deepEqual(axisTicks(), { xs: [0, 200, 400, 600, 800, 1000, 1100], ys: [0, 200, 400, 620] });
  const cells: number[] = [];
  for (let r = 2; r <= 25; r++) for (let c = 2; c <= 45; c++) cells.push(cellIndex(c, r));
  const map: SceneMap = {
    id: "m", name: "本館", editGridMm: 20, doorMode: "story",
    rooms: [{ id: "r1", name: "会議室", color: "#8d9bff", kind: "room", material: "wood", cells }],
    tracks: [
      {
        id: "tr-robot", kind: "robot", name: "R1", color: "#8d9bff", muted: false, locked: false,
        initial: { x: 100, y: 100, yaw: 0, roomId: "r1" },
        actions: [
          { id: "a-show", name: "表示1", type: "show", position: 0, runSeconds: 1, x: 0, y: 0, yaw: 0, roomId: "r1", targetId: "tg2", text: "案内中", state: "meeting" },
          { id: "a-move", name: "移動1", type: "move", position: 1, runSeconds: 5, x: 400, y: 200, yaw: 0, roomId: "r1", targetId: "tg1", text: "", state: "meeting" },
        ],
      },
      {
        id: "tr-human", kind: "human", name: "来場者", color: "#58d8ca", muted: false, locked: false, count: 12,
        initial: { x: 200, y: 300, yaw: 0, roomId: "r1" }, actions: [],
      },
    ],
  };
  const plan = compilePlan(map);
  const state = samplePlan(plan, 0.5);
  const markers = moveMarkers(plan);
  assert.equal(markers.length, 1);
  assert.equal(markers[0].actionId, "a-move");
  assert.equal(markers[0].label, "1");

  // Waypoint hit
  assert.deepEqual(hitStageItem(map, plan, state, { x: 400, y: 200 }, 1, true), { kind: "waypoint", trackId: "tr-robot", actionId: "a-move" });
  // When paths are hidden, waypoint is not hit; falls through to room
  assert.deepEqual(hitStageItem(map, plan, state, { x: 400, y: 200 }, 1, false), { kind: "room", roomId: "r1" });
  // Display hit (actor-attached display is drawn at state.displays[0].x, y)
  const disp = state.displays[0];
  assert.ok(disp);
  assert.deepEqual(hitStageItem(map, plan, state, { x: disp.x, y: disp.y }, 1, true), { kind: "display", trackId: "tr-robot", actionId: "a-show" });
  disp.displayWidth = 300;
  disp.displayHeight = 120;
  assert.deepEqual(hitStageItem(map, plan, state, { x: 290, y: 60 }, 1, true), { kind: "display", trackId: "tr-robot", actionId: "a-show" });
  delete disp.displayWidth;
  delete disp.displayHeight;
  // Actor hit
  assert.deepEqual(hitStageItem(map, plan, state, { x: 100, y: 100 }, 1, true), { kind: "actor", trackId: "tr-robot", actorKind: "robot" });
  assert.deepEqual(hitStageItem(map, plan, state, { x: 250, y: 330 }, 1, true), { kind: "actor", trackId: "tr-human", actorKind: "human" });
  // Room hit
  assert.deepEqual(hitStageItem(map, plan, state, { x: 300, y: 300 }, 1, true), { kind: "room", roomId: "r1" });
  // Outside room
  assert.equal(hitStageItem(map, plan, state, { x: 1090, y: 610 }, 1, true), null);
});
