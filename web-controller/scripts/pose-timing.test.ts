import assert from "node:assert/strict";
import { test } from "node:test";
import { PoseStore } from "../fleet/poseStore";
import type { PoseFrameMessage, RobotDefinition } from "../fleet/protocol";

const field = { cameraHeightMm: 800, widthMm: 1600, heightMm: 900, referenceSizeMm: 33 };
const robot: RobotDefinition = { robotId: "robot-a", driveDeviceId: "a", cameraDeviceId: null, markerId: 0, markerHeightMm: 90 };

function rig() {
  const clock = { now: 1_000_000 };
  const store = new PoseStore(() => clock.now);
  store.onHello({ type: "localizerHello", camera: "cam", width: 1280, height: 720 });
  const frame = (capturedAt: number): PoseFrameMessage => ({
    type: "poseFrame", frameId: 1, capturedAt, referenceCount: 4, referenceIds: [40, 41, 42, 43], extrinsicsOk: true,
    markers: [{ markerId: 0, valid: true, x: 800, y: 450, yawDeg: 0, insideField: true }],
  });
  return { clock, store, frame, pose: () => store.snapshot([robot], field).poses[0] };
}

test("a pose's age counts from when its frame was captured, not when the Hub received it", () => {
  const { clock, store, frame, pose } = rig();
  store.ingest(frame(clock.now - 120), field);
  assert.equal(pose().ageMs, 120);
  clock.now += 30;
  assert.equal(pose().ageMs, 150);
});

test("an implausible capture time falls back to the receive time", () => {
  const { clock, store, frame, pose } = rig();
  store.ingest(frame(clock.now + 5_000), field);
  assert.equal(pose().ageMs, 0);
  clock.now += 10;
  store.ingest(frame(clock.now - 60_000), field);
  assert.equal(pose().ageMs, 0);
});

test("the reported latency is the capture-to-receive delay", () => {
  const { clock, store, frame } = rig();
  for (let i = 0; i < 5; i++) { clock.now += 40; store.ingest(frame(clock.now - 100), field); }
  assert.equal(store.snapshot([robot], field).localizer.latencyMs, 100);
});
