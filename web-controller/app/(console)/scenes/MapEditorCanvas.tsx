"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { DisplayResizeHandles } from "@/components/mapLayers";
import { mergedDoors } from "@/scene/equipment";
import { shortcutAction } from "@/scene/editorShortcuts";
import { furnitureCells, roomAnchor } from "@/scene/floorPlan";
import { cellAt } from "@/scene/grid";
import { hitItem } from "@/scene/mapEditHit";
import type { MapEditSession } from "@/scene/mapEditSession";
import { applyMatrix, cellPath, clampToArea, isTap, svgToMm, svgY } from "@/scene/mapView";
import type { Room } from "@/scene/types";
import { MapStage } from "./MapStage";
import styles from "./mapEditor.module.css";

const DOOR_REACH_PX = 12;
const HIT_REACH_PX = 10;
const MIN_DOOR_REACH_MM = 24;
const MIN_HIT_REACH_MM = 6;
type Label = NonNullable<Room["label"]>;
type LabelBox = { x: number; y: number; width: number; height: number };
type LabelDrag = {
  pointerId: number; id: string; start: { x: number; y: number }; initial: Label;
  box: LabelBox; resizeX: number; resizeY: number; changed: boolean; current: Label;
};

const line = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${svgY(y1)}L${x2} ${svgY(y2)}`;

function Overlay({ session }: { session: MapEditSession }) {
  const map = session.draft();
  const room = map.rooms.find((item) => item.id === session.selectedRoomId());
  const stroke = session.stroke();
  const itemId = session.selectedItemId();
  const plan = map.floorPlan;
  const furniture = plan?.furniture.find((item) => item.id === itemId);
  const wall = plan?.walls?.find((item) => item.id === itemId);
  const zone = plan?.chargingZones?.find((item) => item.id === itemId);
  const door = itemId ? mergedDoors(map).find((item) => item.memberIds.includes(itemId)) : undefined;
  const preview = session.doorPreview();
  const gate = session.gatePreview();
  const previewClass = stroke?.invalid ? styles.invalid : stroke?.tool === "erase" ? styles.erasePreview : styles.preview;
  return <g className={styles.overlay}>
    {room && room.cells.length > 0 && <path d={cellPath(room.cells)} className={styles.selection} />}
    {stroke && stroke.tool !== "gate" && stroke.cells.length > 0 && <path d={cellPath(stroke.cells)} className={previewClass} />}
    {furniture && <path d={cellPath(furnitureCells(furniture))} className={styles.itemSelection} />}
    {wall && <path d={line(wall.x1, wall.y1, wall.x2, wall.y2)} className={styles.itemSelection} />}
    {door && <path d={line(door.opening.x1, door.opening.y1, door.opening.x2, door.opening.y2)} className={styles.itemSelection} />}
    {zone && <rect x={zone.x} y={svgY(zone.y + zone.height)} width={zone.width} height={zone.height} className={styles.itemSelection} />}
    {preview && preview.length > 0 && <path data-part="door-placement-preview" d={preview.map((s) => line(s.x1, s.y1, s.x2, s.y2)).join("")} className={styles.doorPreview} />}
    {gate && <>
      <rect data-part="gate-placement-preview" data-valid={gate.valid} x={gate.bounds.x} y={svgY(gate.bounds.y + gate.bounds.height)}
        width={gate.bounds.width} height={gate.bounds.height} className={gate.valid ? styles.preview : styles.invalid} />
      {gate.valid && <path d={gate.segments.map((s) => line(s.x1, s.y1, s.x2, s.y2)).join("")} className={styles.doorPreview} />}
    </>}
  </g>;
}

export function MapEditorCanvas({ session }: { session: MapEditSession }) {
  const wrap = useRef<HTMLDivElement>(null);
  const click = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const labelDrag = useRef<LabelDrag | null>(null);
  const [labelPreview, setLabelPreview] = useState<{ id: string; label: Label } | null>(null);
  const [labelBox, setLabelBox] = useState<LabelBox | null>(null);
  const [directLabelId, setDirectLabelId] = useState<string | null>(null);
  const draft = session.draft();
  const mode = session.mode();
  // Tracks and actors would only clutter the layout, and a just-added empty region fails the plan's floor-plan validation.
  const view = useMemo(() => ({
    ...draft, tracks: [], rooms: draft.rooms.filter((item) => item.cells.length > 0)
      .map((item) => labelPreview?.id === item.id ? { ...item, label: labelPreview.label } : item),
  }), [draft, labelPreview]);
  const tool = session.tool();
  const selectedRoomId = session.selectedRoomId();
  const directLabelTool = tool === "room" || tool === "corridor" || tool === "select";
  const labelId = tool === "label" ? selectedRoomId : directLabelTool && selectedRoomId === directLabelId ? directLabelId : null;

  useLayoutEffect(() => {
    if (!labelId) { setLabelBox(null); return; }
    const measure = () => {
      const text = Array.from(wrap.current?.querySelectorAll<SVGTextElement>("[data-room-label-id]") ?? [])
        .find((element) => element.dataset.roomLabelId === labelId);
      if (!text) { setLabelBox(null); return; }
      const box = text.getBBox();
      setLabelBox({ x: box.x + box.width / 2, y: svgY(box.y + box.height / 2), width: Math.max(box.width, 1), height: Math.max(box.height, 1) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (wrap.current) observer.observe(wrap.current);
    return () => observer.disconnect();
  }, [labelId, view]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!labelDrag.current || (event.key !== "Escape" && !shortcutAction(event))) return;
      event.preventDefault();
      event.stopPropagation();
      labelDrag.current = null;
      setLabelPreview(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const locate = (event: PointerEvent<HTMLDivElement>) => {
    const svg = wrap.current?.querySelector<SVGSVGElement>('svg[role="img"]');
    const inverse = svg?.getScreenCTM()?.inverse();
    if (!svg || !inverse) return null;
    const raw = svgToMm(applyMatrix(inverse, event.clientX, event.clientY));
    const mm = clampToArea(raw);
    return { ...mm, inside: cellAt(raw.x, raw.y) >= 0, cell: cellAt(mm.x, mm.y), mmPerPx: Math.abs(inverse.a) };
  };

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!(event.target as Element).closest('svg[role="img"]')) return;
    const at = locate(event);
    if (!at || !at.inside || at.cell < 0) return;
    const target = event.target as Element;
    const handle = target.closest<SVGElement>('[data-placement-handle="resize"]');
    const text = target.closest<SVGTextElement>("[data-room-label-id]");
    const isLabelTarget = !!text || (!!labelId && !!(handle || target.closest('[data-part="room-label-box"]')));
    if (tool === "label" || (directLabelTool && isLabelTarget)) {
      const id = text?.dataset.roomLabelId ?? (handle || target.closest('[data-part="room-label-box"]') ? labelId : null);
      const room = draft.rooms.find((item) => item.id === id);
      const textElement = room && Array.from(wrap.current?.querySelectorAll<SVGTextElement>("[data-room-label-id]") ?? [])
        .find((element) => element.dataset.roomLabelId === room.id);
      if (!room || !textElement) {
        session.pick(at.cell);
        return;
      }
      const bounds = textElement.getBBox();
      const box = { x: bounds.x + bounds.width / 2, y: svgY(bounds.y + bounds.height / 2), width: Math.max(bounds.width, 1), height: Math.max(bounds.height, 1) };
      const initial = room.label ?? { ...roomAnchor(room), fontSize: Number(textElement.getAttribute("font-size")) };
      labelDrag.current = {
        pointerId: event.pointerId, id: room.id, start: at, initial, box,
        resizeX: Number(handle?.dataset.resizeX ?? 0), resizeY: Number(handle?.dataset.resizeY ?? 0),
        changed: false, current: initial,
      };
      setDirectLabelId(room.id);
      session.selectRoom(room.id);
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    } else if (tool === "select") {
      setDirectLabelId(null);
      session.pick(at.cell, hitItem(draft, at.x, at.y, Math.max(MIN_HIT_REACH_MM, HIT_REACH_PX * at.mmPerPx)));
    } else if (tool === "door") {
      click.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
      session.hoverDoor(at.x, at.y, Math.max(MIN_DOOR_REACH_MM, DOOR_REACH_PX * at.mmPerPx));
    } else {
      setDirectLabelId(null);
      event.currentTarget.setPointerCapture(event.pointerId);
      session.strokeBegin(at.cell);
    }
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const at = locate(event);
    if (!at) return;
    const drag = labelDrag.current;
    if (drag?.pointerId === event.pointerId) {
      const dx = at.x - drag.start.x, dy = at.y - drag.start.y;
      let next: Label;
      if (drag.resizeX && drag.resizeY) {
        const vx = drag.resizeX * drag.box.width, vy = drag.resizeY * drag.box.height;
        const ratio = Math.max(1 / drag.initial.fontSize, Math.min(200 / drag.initial.fontSize,
          1 + (dx * vx + dy * vy) / (vx * vx + vy * vy)));
        const opposite = { x: drag.box.x - vx / 2, y: drag.box.y - vy / 2 };
        const position = clampToArea({ x: opposite.x + (drag.initial.x - opposite.x) * ratio, y: opposite.y + (drag.initial.y - opposite.y) * ratio });
        next = { ...position, fontSize: drag.initial.fontSize * ratio };
      } else {
        next = { ...clampToArea({ x: drag.initial.x + dx, y: drag.initial.y + dy }), fontSize: drag.initial.fontSize };
      }
      drag.changed = drag.changed || dx !== 0 || dy !== 0;
      drag.current = next;
      setLabelPreview({ id: drag.id, label: next });
    } else if (session.stroke()) {
      if (at.inside && at.cell >= 0) session.strokeMove(at.cell);
    } else if (tool === "door" || tool === "gate") {
      if (!at.inside || at.cell < 0 || (click.current?.pointerId !== event.pointerId && !(event.target as Element).closest('svg[role="img"]'))) session.clearPlacementPreview();
      else if (tool === "door") session.hoverDoor(at.x, at.y, Math.max(MIN_DOOR_REACH_MM, DOOR_REACH_PX * at.mmPerPx));
      else session.hoverGate(at.x, at.y);
    }
  };
  const onUp = (event: PointerEvent<HTMLDivElement>) => {
    const drag = labelDrag.current;
    if (drag?.pointerId === event.pointerId) {
      labelDrag.current = null;
      setLabelPreview(null);
      if (drag.changed) session.setRoomLabel(drag.id, drag.current);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    const pending = click.current;
    if (pending?.pointerId === event.pointerId) {
      click.current = null;
      const at = locate(event);
      if (at && at.inside && at.cell >= 0 && tool === "door" && isTap(pending, { x: event.clientX, y: event.clientY })) {
        session.placeDoorAt(at.x, at.y, Math.max(MIN_DOOR_REACH_MM, DOOR_REACH_PX * at.mmPerPx));
      }
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    if (!session.stroke()) return;
    const at = locate(event);
    if (session.stroke()?.tool === "gate" && (!at || !at.inside || at.cell < 0)) session.strokeCancel();
    else session.strokeEnd(at && at.cell >= 0 ? at.cell : undefined);
  };
  const cancel = () => {
    click.current = null;
    labelDrag.current = null;
    setLabelPreview(null);
    session.strokeCancel();
    if (tool === "door" || tool === "gate") session.clearPlacementPreview();
  };

  return <div ref={wrap} className={styles.canvas} data-tool={tool}
    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
    onPointerLeave={() => { if (!session.stroke() && (tool === "door" || tool === "gate")) session.clearPlacementPreview(); }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <MapStage map={view} time={0} showGrid showRoomLabels showRoomBoundaries={mode === "zoning"} gridMm={draft.editGridMm} drawing
      overlay={(scale) => <>
        <Overlay session={session} />
        {labelId && labelBox && <g>
          <rect data-part="room-label-box" x={labelBox.x - labelBox.width / 2} y={svgY(labelBox.y + labelBox.height / 2)}
            width={labelBox.width} height={labelBox.height} fill="transparent" stroke="#1d4ed8" strokeWidth={2} style={{ cursor: "move" }} />
          <DisplayResizeHandles box={labelBox} scale={scale} />
        </g>}
      </>} />
  </div>;
}
