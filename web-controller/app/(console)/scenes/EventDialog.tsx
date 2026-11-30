"use client";

import { useRef, useState, type PointerEvent } from "react";
import { MapBody } from "@/components/mapLayers";
import { clientToMm, svgY, VIEW_BOX, type Matrix, type Point } from "@/scene/mapView";
import { MAX_SECONDS, newAction } from "@/scene/model";
import { addActionToTrack, addTrack, replaceAction } from "@/scene/trackEdit";
import type { Action, SceneMap, Track } from "@/scene/types";
import { AREA_HEIGHT_MM, AREA_WIDTH_MM } from "@/scene/units";
import type { ActionEditRequest, EditMap } from "./editorTypes";
import { EditorShell } from "./EditorShell";
import styles from "./editors.module.css";

export function EventDialog({ map, track, request, edit, onClose }: {
  map: SceneMap; track: Track; request: ActionEditRequest; edit: EditMap; onClose(): void;
}) {
  const existing = request.actionId ? track.actions.find((action) => action.id === request.actionId)
    : request.type ? undefined : track.actions[0];
  const [action, setAction] = useState<Action>(() => structuredClone(existing ?? {
    ...newAction(map, track, "event-display"), ...request.overrides,
  }));
  const baseline = useRef(JSON.stringify(action));
  const [error, setError] = useState<string | null>(null);
  const start = useRef<Point | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const width = action.eventWidth ?? NaN, height = action.eventHeight ?? NaN;
  const areaProblem = !Number.isFinite(action.x) || !Number.isFinite(action.y) || !Number.isFinite(width) || !Number.isFinite(height) ||
    action.x < 0 || action.y < 0 || width <= 0 || height <= 0 || action.x + width > AREA_WIDTH_MM || action.y + height > AREA_HEIGHT_MM
    ? "表示範囲はマップ内に収まる正の幅・高さで指定してください。" : null;
  const timeProblem = !Number.isFinite(action.position) || !Number.isFinite(action.runSeconds) ||
    action.position < 0 || action.runSeconds < 0.1 || action.position + action.runSeconds > MAX_SECONDS
    ? `開始は0秒以上、表示時間は0.1秒以上、終了は${MAX_SECONDS}秒以内で指定してください。` : null;
  const missingProblem = request.actionId && !existing ? "編集するイベント表示が見つかりません。" : null;
  const change = (patch: Partial<Action>) => { setError(null); setAction((current) => ({ ...current, ...patch })); };
  const locate = (event: PointerEvent<SVGSVGElement>): Point | null => {
    const inverse = svg.current?.getScreenCTM()?.inverse();
    if (!inverse) return null;
    const point = clientToMm({ x: event.clientX, y: event.clientY }, inverse as Matrix);
    return { x: Math.max(0, Math.min(AREA_WIDTH_MM, point.x)), y: Math.max(0, Math.min(AREA_HEIGHT_MM, point.y)) };
  };
  const draw = (point: Point) => {
    const origin = start.current;
    if (!origin) return;
    change({ x: Math.min(origin.x, point.x), y: Math.min(origin.y, point.y),
      eventWidth: Math.abs(point.x - origin.x), eventHeight: Math.abs(point.y - origin.y) });
  };
  const field = (label: string, key: "x" | "y" | "eventWidth" | "eventHeight" | "position" | "runSeconds") =>
    <label className={styles.field}><span>{label}</span>
      <input type="number" step="any" value={Number.isFinite(action[key]) ? action[key] : ""}
        onChange={(event) => change({ [key]: event.target.value === "" ? NaN : Number(event.target.value) })} />
    </label>;
  const apply = () => {
    const failure = edit((current) => {
      const target = request.draftTrack && !current.tracks.some((item) => item.id === track.id)
        ? addTrack(current, "event", {}, () => track.id).map : current;
      return existing ? replaceAction(target, track.id, action) : addActionToTrack(target, track.id, "event-display", action).map;
    }, "イベント表示の設定");
    if (failure) setError(failure); else onClose();
  };
  return <EditorShell label="イベント表示の設定" title="イベント表示の設定" dirty={JSON.stringify(action) !== baseline.current}
    onClose={onClose} onApply={apply} applyDisabled={!!(missingProblem || areaProblem || timeProblem)}
    error={missingProblem ?? areaProblem ?? timeProblem ?? error}
    hint="マップ上をドラッグして範囲を選択するか、数値を入力します。他の配置と重ねられます。">
    <div className={styles.formGrid}>
      <div className={`${styles.fields} ${styles.eventFields}`}>
        <label className={styles.field}><span>種類</span><select value={action.eventKind}
          onChange={(event) => change({ eventKind: event.target.value === "dirt" ? "dirt" : "fire" })}>
          <option value="fire">火災</option><option value="dirt">ゴミ</option>
        </select></label>
        {field("左下 X（mm）", "x")}{field("左下 Y（mm）", "y")}
        {field("幅（mm）", "eventWidth")}{field("高さ（mm）", "eventHeight")}
        {field("表示開始（秒）", "position")}{field("表示時間（秒）", "runSeconds")}
      </div>
      <div>
        <p>マップ上をドラッグして表示範囲を指定</p>
        <svg ref={svg} viewBox={VIEW_BOX} role="img" aria-label="イベント表示範囲の選択"
          style={{ width: "100%", height: "auto", aspectRatio: "1100 / 620", touchAction: "none", cursor: "crosshair" }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            start.current = locate(event);
            if (start.current) event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => { if (start.current) { const point = locate(event); if (point) draw(point); } }}
          onPointerUp={(event) => {
            const point = locate(event); if (point) draw(point);
            start.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { start.current = null; }}>
          <MapBody map={map} time={0} scene={{ actors: [], displays: [], events: [], doors: [] }} scale={1} />
          {Number.isFinite(action.x) && Number.isFinite(action.y) && Number.isFinite(action.eventWidth) && Number.isFinite(action.eventHeight) &&
            <rect data-testid="event-area" x={action.x} y={svgY(action.y) - (action.eventHeight ?? 0)}
              width={action.eventWidth} height={action.eventHeight} fill={action.eventKind === "fire" ? "#ff675e" : "#bc8b52"}
              fillOpacity={0.45} stroke="#b91c1c" strokeWidth={3} />}
        </svg>
      </div>
    </div>
  </EditorShell>;
}
