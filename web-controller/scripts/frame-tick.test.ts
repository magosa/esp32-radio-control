import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { WebSocket } from "ws";
import { FieldConfigStore } from "../fleet/fieldConfigStore";
import { FleetHub } from "../fleet/hub";
import { RobotStore } from "../fleet/robotStore";
import type { SceneMap } from "../scene/types";

function fakeSocket() {
  const messages: Record<string, any>[] = [];
  const handlers = new Map<string, (...args: any[]) => void>();
  const socket = { OPEN: 1, readyState: 1, bufferedAmount: 0, send: (data: string) => messages.push(JSON.parse(data)),
    on: (event: string, handler: (...args: any[]) => void) => handlers.set(event, handler),
    terminate: () => handlers.get("close")?.(), close: () => handlers.get("close")?.() } as unknown as WebSocket;
  return { socket, messages, receive: (value: unknown) => handlers.get("message")?.(Buffer.from(JSON.stringify(value))) };
}

const cells = Array.from({ length: 27 * 49 }, (_, i) => (2 + Math.floor(i / 49)) * 55 + 2 + (i % 49));
const scene = {
  id: "m1", name: "scene", editGridMm: 20, doorMode: "story", floorPlan: { doors: [], furniture: [], walls: [] },
  rooms: [{ id: "r1", name: "room", color: "#8d9bff", kind: "room", material: "concrete", cells }],
  tracks: [{ id: "A", kind: "robot", name: "A", color: "#8d9bff", muted: false, locked: false, robotRole: "cleaning", robotId: "robot-d0",
    initial: { x: 110, y: 110, yaw: 0, roomId: "r1" },
    actions: [{ id: "a1", name: "a1", type: "move", position: 1, runSeconds: 6, x: 410, y: 110, yaw: 0, roomId: "r1", targetId: "t", text: "", state: "meeting" }] }],
} as unknown as SceneMap;

test("the scene run reacts when a pose frame arrives, not only on its 100 ms timer", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "frame-tick-"));
  const hub = new FleetHub(new RobotStore(path.join(directory, "fleet.json")), new FieldConfigStore(path.join(directory, "field.json")), () => scene);
  context.after(() => { hub.dispose(); fs.rmSync(directory, { recursive: true, force: true }); });
  let accept: (socket: WebSocket, request: { url: string }) => void = () => {};
  hub.attach({ on: (_e: string, handler: typeof accept) => { accept = handler; } } as never);
  const connect = (url: string) => { const s = fakeSocket(); accept(s.socket, { url }); return s; };

  connect("/ws/device").receive({ type: "hello", deviceId: "d0", name: "R0", fw: "t", capabilities: ["drive", "display"] });
  const operator = connect("/ws/client");
  operator.receive({ type: "assignMarker", requestId: "m", robotId: "robot-d0", markerId: 0 });
  const localizer = connect("/ws/localizer");
  localizer.receive({ type: "localizerHello", camera: "t", width: 1280, height: 720 });
  const frame = (id: number) => localizer.receive({ type: "poseFrame", frameId: id, capturedAt: Date.now(), referenceCount: 4, referenceIds: [40, 41, 42, 43],
    extrinsicsOk: true, markers: [{ markerId: 0, valid: true, x: 110 / 1106.93 * 1600, y: 110 / 622.65 * 900, yawDeg: 0, insideField: true }] });
  const clock = () => operator.messages.filter((m) => m.type === "sceneRunState").at(-1)!.state.clock as number;

  frame(1);
  operator.receive({ type: "sceneRunCommand", requestId: "p", command: { type: "prepare", mapId: "m1" } });
  operator.receive({ type: "sceneRunCommand", requestId: "s", command: { type: "start" } });
  const before = clock();
  context.mock.timers.tick(30);
  frame(2);
  assert.ok(clock() - before >= 0.025, `the run clock advanced ${clock() - before}s on a frame 30 ms after the last step`);
});
