import { boundaryEdge, furnitureCells, regionBounds, removeRegion } from "./floorPlan";
import { cellAt, cellCenter, cellNeighbor, type Edge } from "./grid";
import { defaultId, type IdFactory } from "./ids";
import { assertDoorReferences, DOOR_MAX_CELLS, DOOR_MIN_CELLS, doorWidthOk, placeElevator } from "./equipment";
import type { Room, SceneMap, Wall } from "./types";
import { CELL_COUNT, CELL_MM } from "./units";

export const MAX_ROOMS = 100;
export const REGION_COLORS = ["#8d9bff", "#58d8ca", "#ffbd70", "#73bafa", "#bd9afa"] as const;

const OVERLAP_MESSAGE = "別の領域と重なっています。消しゴムで空けるか別のセルを選んでください。";
const KINDS: readonly string[] = ["room", "corridor"];
const MATERIALS: readonly string[] = ["wood", "tile", "carpet", "concrete"];

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const validCells = (cells: readonly number[]) =>
  cells.every((cell) => Number.isInteger(cell) && cell >= 0 && cell < CELL_COUNT);

// Generate walls on room boundaries in zoning mode (not for corridors)
function generateBoundaryWalls(map: SceneMap, roomId: string, makeId: IdFactory = defaultId): void {
  const room = map.rooms.find((r) => r.id === roomId);
  if (!room || room.cells.length === 0 || room.kind === "corridor") return;
  
  // Initialize floorPlan if needed
  map.floorPlan ??= { doors: [], furniture: [] };
  map.floorPlan.walls ??= [];
  
  // Remove existing walls for this room to avoid duplicates/stale walls
  map.floorPlan.walls = map.floorPlan.walls.filter((wall) => wall.roomId !== roomId);
  
  // Find boundary edges and create walls
  const edges: Edge[] = ["top", "bottom", "left", "right"];
  
  for (const cell of room.cells) {
    for (const edge of edges) {
      // Check if this cell edge is a boundary (neighbor cell is not in room)
      const neighbor = cellNeighbor(cell, edge);
      if (neighbor < 0 || !room.cells.includes(neighbor)) {
        const { x: cx, y: cy } = cellCenter(cell);
        const halfMm = CELL_MM / 2;
        
        let x1: number, y1: number, x2: number, y2: number;
        if (edge === "top") {
          x1 = cx - halfMm; y1 = cy + halfMm; x2 = cx + halfMm; y2 = cy + halfMm;
        } else if (edge === "bottom") {
          x1 = cx - halfMm; y1 = cy - halfMm; x2 = cx + halfMm; y2 = cy - halfMm;
        } else if (edge === "left") {
          x1 = cx - halfMm; y1 = cy - halfMm; x2 = cx - halfMm; y2 = cy + halfMm;
        } else {
          x1 = cx + halfMm; y1 = cy - halfMm; x2 = cx + halfMm; y2 = cy + halfMm;
        }
        
        // Add wall for this boundary edge
        map.floorPlan.walls!.push({
          id: makeId(),
          roomId: room.id,
          name: "Zoning boundary",
          x1, y1, x2, y2,
        });
      }
    }
  }
}

export function addRegion(
  map: SceneMap, kind: "room" | "corridor" | "elevator", makeId: IdFactory = defaultId,
): { map: SceneMap; roomId: string } {
  const result = structuredClone(map);
  const last = result.rooms[result.rooms.length - 1];
  if (last?.appearance === "elevator" && last.cells.length === 0) return { map: result, roomId: last.id };
  check(result.rooms.length < MAX_ROOMS, `領域は${MAX_ROOMS}件までです。`);
  const label = kind === "corridor" ? "廊下" : kind === "elevator" ? "エレベーター" : "部屋";
  const room: Room = {
    id: makeId(), name: `${label} ${result.rooms.length + 1}`,
    color: REGION_COLORS[result.rooms.length % REGION_COLORS.length], cells: [],
    kind: kind === "corridor" ? "corridor" : "room",
    material: kind === "corridor" ? "tile" : "concrete",
    ...(kind === "elevator" ? { appearance: "elevator" as const } : {}),
  };
  result.rooms.push(room);
  return { map: result, roomId: room.id };
}

export function dropInvalidFixtures(map: SceneMap): { map: SceneMap; removed: number } {
  const result = structuredClone(map);
  const plan = result.floorPlan;
  if (!plan) return { map: result, removed: 0 };
  const rooms = new Map(result.rooms.map((room) => [room.id, room]));
  const before = plan.furniture.length + plan.doors.length;
  plan.furniture = plan.furniture.filter((item) => {
    const room = rooms.get(item.roomId);
    return room !== undefined && furnitureCells(item).every((cell) => room.cells.includes(cell));
  });
  const wallIds = new Set((plan.walls ?? []).map((wall) => wall.id));
  plan.doors = plan.doors.filter((door) => {
    if (Object.hasOwn(door, "x1")) return door.wallId !== undefined && wallIds.has(door.wallId);
    const room = rooms.get(door.roomId);
    return room !== undefined && door.cell !== undefined && door.edge !== undefined && boundaryEdge(room, door.cell, door.edge);
  });
  assertDoorReferences(result);
  return { map: result, removed: before - plan.furniture.length - plan.doors.length };
}

export function paintCells(map: SceneMap, roomId: string, cells: number[], kind: "room" | "corridor"): SceneMap {
  check(map.rooms.some((item) => item.id === roomId), "先に「新しい領域」を追加してください。");
  check(validCells(cells), "セルが範囲外です。");
  const result = structuredClone(map);
  const room = result.rooms.find((item) => item.id === roomId)!;
  const painted = new Set(cells);
  const overlaps = result.rooms.filter((item) => item !== room && item.cells.some((cell) => painted.has(cell)));
  if (overlaps.length > 0) {
    // Elevators may only cut a piece out of a corridor, never consume it entirely.
    check(room.appearance === "elevator" &&
      !overlaps.some((item) => item.kind !== "corridor" || item.cells.every((cell) => painted.has(cell))), OVERLAP_MESSAGE);
    for (const corridor of overlaps) corridor.cells = corridor.cells.filter((cell) => !painted.has(cell));
  }
  room.cells = Array.from(new Set([...room.cells, ...cells])).sort((a, b) => a - b);
  room.kind = kind;
  
  // Auto-generate walls at room boundaries in zoning mode
  generateBoundaryWalls(result, roomId);
  
  return dropInvalidFixtures(result).map;
}

export function prepareEraseCells(map: SceneMap, cells: number[]): { map: SceneMap; confirmation: string | null } {
  const erased = new Set(cells);
  let result = structuredClone(map);
  const removedRooms = result.rooms.filter((room) => room.cells.length > 0 && room.cells.every((cell) => erased.has(cell)));
  const removedIds = new Set(removedRooms.map((room) => room.id));
  const removedCells = new Set(removedRooms.flatMap((room) => room.cells));
  const plan = result.floorPlan;
  const removedWalls = (plan?.walls ?? []).filter((wall) => removedIds.has(wall.roomId));
  const wallIds = new Set(removedWalls.map((wall) => wall.id));
  const removedDoors = (plan?.doors ?? []).filter((door) => removedIds.has(door.roomId) || (door.wallId !== undefined && wallIds.has(door.wallId)));
  const doorIds = new Set(removedDoors.map((door) => door.id));
  const removedFurniture = (plan?.furniture ?? []).filter((item) => removedIds.has(item.roomId));
  const deletedTrack = (track: SceneMap["tracks"][number]) =>
    (track.kind === "room" && removedIds.has(track.roomId ?? "")) || (track.doorId !== undefined && doorIds.has(track.doorId));
  const deletedAction = (action: SceneMap["tracks"][number]["actions"][number]) =>
    (action.doorId !== undefined && doorIds.has(action.doorId)) ||
    (removedIds.has(action.roomId) && ["event-start", "event-end", "unlock"].includes(action.type));
  const deletedTargets = new Set(result.tracks.flatMap((track) => track.actions
    .filter((action) => (deletedTrack(track) || deletedAction(action)) && action.type === "event-start")
    .map((action) => action.targetId)));
  for (const track of result.tracks) for (const action of track.actions) {
    if (!deletedTrack(track) && !deletedAction(action) && action.type === "event-start") deletedTargets.delete(action.targetId);
  }
  const removesAction = (action: SceneMap["tracks"][number]["actions"][number]) =>
    deletedAction(action) || (action.type === "event-end" && deletedTargets.has(action.targetId));
  let rows = 0, actions = 0, references = 0, positions = 0;
  for (const track of result.tracks) {
    if (track.kind === "robot" || track.kind === "human") {
      if (track.initial && removedCells.has(cellAt(track.initial.x, track.initial.y))) positions++;
      positions += track.actions.filter((action) => action.type === "move" && removedCells.has(cellAt(action.x, action.y))).length;
    }
    const remove = deletedTrack(track);
    const changed = remove || removedIds.has(track.roomId ?? "") || removedIds.has(track.initial?.roomId ?? "") ||
      track.actions.some((action) => removedIds.has(action.roomId) || removesAction(action));
    check(!changed || !track.locked, `「${track.name}」は固定中です。固定を解除してから領域を消してください。`);
    if (remove) {
      rows++;
      actions += track.actions.length;
      continue;
    }
    if (removedIds.has(track.roomId ?? "")) { track.roomId = ""; references++; }
    if (track.initial && removedIds.has(track.initial.roomId)) { track.initial.roomId = ""; references++; }
    track.actions = track.actions.filter((action) => {
      if (removesAction(action)) { actions++; return false; }
      if (removedIds.has(action.roomId)) { action.roomId = ""; references++; }
      return true;
    });
  }
  result.tracks = result.tracks.filter((track) => !deletedTrack(track));
  for (const room of removedRooms) result = removeRegion(result, room.id);
  const needsConfirmation = actions > 0 || references > 0 || positions > 0 || removedDoors.length > 0 || removedFurniture.length > 0 || removedWalls.length > 0;
  const confirmation = needsConfirmation
    ? `「${removedRooms.map((room) => room.name).join("、")}」を消すと、関連する行 ${rows}件・動作 ${actions}件、扉 ${removedDoors.length}件・家具 ${removedFurniture.length}件・壁 ${removedWalls.length}件を削除し、位置や動作の領域参照 ${references}件を解除します。消去範囲にある初期位置・移動先 ${positions}件を含め、経路や位置の再設定が必要になる場合があります。`
    : null;
  const roomsModified: string[] = [];
  for (const room of result.rooms) {
    if (room.cells.length === 0) continue;
    const remaining = room.cells.filter((cell) => !erased.has(cell));
    // Only track rooms that actually changed
    if (remaining.length !== room.cells.length) {
      roomsModified.push(room.id);
    }
    room.cells = remaining;
  }
  // Regenerate walls for modified rooms after cell changes
  for (const roomId of roomsModified) {
    generateBoundaryWalls(result, roomId);
  }
  return { map: dropInvalidFixtures(result).map, confirmation };
}

export function eraseCells(map: SceneMap, cells: number[]): SceneMap {
  const result = prepareEraseCells(map, cells);
  check(!result.confirmation, "関連する動作や設備を削除するには確認が必要です。");
  return result.map;
}

export function setRoomProps(
  map: SceneMap, roomId: string, patch: Partial<Pick<Room, "name" | "kind" | "material" | "color" | "appearance">>,
): SceneMap {
  const result = structuredClone(map);
  const room = result.rooms.find((item) => item.id === roomId);
  check(room, "領域が見つかりません。");
  if (patch.appearance !== undefined) {
    check(["standard", "elevator", "continuing-hall"].includes(patch.appearance), "領域の表示が正しくありません。");
    check(patch.appearance !== "elevator" || room.kind === "room", "エレベーターは部屋に設定してください。");
    room.appearance = patch.appearance;
  }
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    check(name.length >= 1 && name.length <= 120, "領域名は1〜120文字で入力してください。");
    room.name = name;
  }
  if (patch.kind !== undefined) {
    check(KINDS.includes(patch.kind), "領域の種類が正しくありません。");
    room.kind = patch.kind;
    if (patch.kind === "corridor" && room.appearance === "elevator") room.appearance = "standard";
  }
  if (patch.material !== undefined) {
    check(MATERIALS.includes(patch.material), "床材が正しくありません。");
    room.material = patch.material;
  }
  if (patch.color !== undefined) {
    check(typeof patch.color === "string" && /^#[0-9a-f]{6}$/i.test(patch.color), "色は#rrggbb形式で指定してください。");
    room.color = patch.color;
  }
  return result;
}

export function removeRegionChecked(map: SceneMap, roomId: string): SceneMap {
  check(map.rooms.some((room) => room.id === roomId), "削除する領域を選択してください。");
  check(map.rooms.length > 1, "最後の領域は削除できません。");
  try {
    return removeRegion(map, roomId);
  } catch {
    throw new Error("この領域はトラックまたは動作から参照されているため削除できません。");
  }
}

const ELEVATOR_ERRORS: readonly (readonly [string, string])[] = [
  ["only a new, empty elevator", "新しい空のエレベーター領域にのみ配置できます。"],
  ["entrance edge is invalid", "エレベーターの入口の向きが正しくありません。"],
  ["new elevators must be a rectangle", `エレベーターは長方形で、入口幅${DOOR_MIN_CELLS}〜${DOOR_MAX_CELLS}マスにしてください。`],
  ["elevators may only cover", "エレベーターは空きセルか廊下の一部にのみ置けます(他の領域や廊下全体は不可)。"],
  ["walls or gates", "エレベーターは壁やゲートと重ねて置けません。"],
];

export function commitElevator(
  map: SceneMap, roomId: string, cells: number[], entrance: Edge, doorCells: number, makeId: IdFactory = defaultId,
): SceneMap {
  check(doorWidthOk(doorCells), `入口幅は${DOOR_MIN_CELLS}〜${DOOR_MAX_CELLS}マスで指定してください。`);
  check(Array.isArray(cells) && validCells(cells) && cells.length > 0, "セルが範囲外です。");
  const bounds = regionBounds(cells);
  const horizontal = entrance === "top" || entrance === "bottom";
  check((horizontal ? bounds.width : bounds.height) / CELL_MM === doorCells, "入口幅が指定と一致しません。");
  const trial = structuredClone(map);
  trial.floorPlan ??= { doors: [], furniture: [] };
  try {
    return placeElevator(trial, roomId, cells, entrance, makeId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const known = ELEVATOR_ERRORS.find(([needle]) => message.includes(needle));
    throw new Error(known ? known[1] : `エレベーターを配置できません: ${message}`);
  }
}
