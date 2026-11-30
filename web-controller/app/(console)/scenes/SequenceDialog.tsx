"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { availableTypes, setMotion, validateAction } from "@/scene/actionEdit";
import { newAction } from "@/scene/model";
import { equipmentTargets } from "@/scene/equipment";
import { EXPRESSIONS, SIGNAGE_DISPLAYS, robotDisplayInfo } from "@/fleet/expressions";
import { defaultId } from "@/scene/ids";
import { MAX_SECONDS } from "@/scene/model";
import { actionPreview, compilePlan } from "@/scene/timedPlan";
import { checkSequence, reorderSequence } from "@/scene/timelineEdit";
import { actionTypeLabel, addTrack, replaceTrack, updateTrack } from "@/scene/trackEdit";
import type { Action, ActionType, ExpressionCue, Pose, RobotRole, SceneMap, Track } from "@/scene/types";
import { normalizeYaw } from "@/scene/units";
import consoleStyles from "../console.module.css";
import { ActionForm, Marker, PreviewPane, fmt, messageOf, pickValueOf } from "./ActionDialog";
import { EditorShell } from "./EditorShell";
import type { ActionEditRequest, EditMap, PickRequest } from "./editorTypes";
import { ColorField, SelectField, TextCommit } from "./MapEditorFields";
import styles from "./editors.module.css";

export interface SequenceDialogProps {
  request: ActionEditRequest;
  map: SceneMap;
  edit: EditMap;
  requestPick(request: PickRequest): void;
  onClose(): void;
}

const ROLE_OPTIONS: { value: RobotRole; label: string }[] = [
  { value: "cleaning", label: "清掃" },
  { value: "security", label: "警備" },
  { value: "delivery", label: "配送" },
];
const ROTATE_SECONDS = 1;
const ROTATE_STEP_DEG = 90;

type NewKind = ActionType | "rotate";

const bySequence = (track: Track): Action[] => [...track.actions].sort((a, b) => a.position - b.position);
const endOf = (track: Track): number => Math.max(track.appearAt ?? 0, ...track.actions.map((action) => action.position + action.runSeconds));
const isRotation = (action: Action): boolean => action.type === "move" && action.motion === "rotate";
const actionLabel = (action: Action): string => `${isRotation(action) ? "回転" : actionTypeLabel(action.type)} · ${action.name}`;

// Appends to the end of the sequence; "rotate" is the robot-only turn on the spot, a move with motion "rotate".
function addAction(map: SceneMap, track: Track, kind: NewKind, overrides: Partial<Omit<Action, "id" | "type">> = {}): { track: Track; action: Action } {
  let action: Action = { ...newAction(map, track, kind === "rotate" ? "move" : kind), position: endOf(track) };
  if (kind === "rotate") {
    action = setMotion({ ...action, runSeconds: ROTATE_SECONDS }, "rotate");
    action.yaw = normalizeYaw(action.yaw + ROTATE_STEP_DEG);
  }
  action = { ...action, ...structuredClone(overrides) };
  if (action.motion === "rotate" && action.rotationSeconds === undefined) action.rotationSeconds = action.runSeconds;
  return { track: { ...track, actions: [...track.actions, action] }, action };
}

type Opened =
  | { ok: true; track: Track; activeId: string | null; askInitial: boolean; baseline: string }
  | { ok: false; error: string };

function openSequence(map: SceneMap, request: ActionEditRequest): Opened {
  const original = map.tracks.find((item) => item.id === request.trackId) ?? request.draftTrack;
  if (!original) return { ok: false, error: "編集する行がありません。" };
  if (original.locked) return { ok: false, error: `${original.name} はロックされています。` };
  if (request.actionId !== null && !original.actions.some((item) => item.id === request.actionId)) {
    return { ok: false, error: "編集する動作が見つかりません。" };
  }
  const baseline = JSON.stringify(original);
  let track = structuredClone(original);
  let activeId = request.actionId ?? bySequence(track)[0]?.id ?? null;
  let askInitial = false;
  if (request.type) {
    try {
      const earliest = bySequence(track)[0];
      const added = addAction(map, track, request.type, request.overrides);
      track = added.track;
      activeId = added.action.id;
      askInitial = track.initial !== undefined && (!earliest || added.action.position < earliest.position);
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  }
  return { ok: true, track, activeId, askInitial, baseline };
}

export function SequenceDialog(props: SequenceDialogProps) {
  const [opened] = useState(() => openSequence(props.map, props.request));
  if (!opened.ok) {
    return <EditorShell label="シーケンスを一括設定" title="シーケンスを一括設定" dirty={false} error={opened.error} onClose={props.onClose}>
      <p className={styles.empty}>この行は開けません。内容を確認して閉じてください。</p>
    </EditorShell>;
  }
  return <SequenceEditor {...props} opened={opened} />;
}

function SequenceEditor({ map, edit, request, requestPick, onClose, opened }: SequenceDialogProps & {
  opened: { track: Track; activeId: string | null; askInitial: boolean; baseline: string };
}) {
  const [track, setTrack] = useState<Track>(opened.track);
  const [activeId, setActiveId] = useState<string | null>(opened.activeId);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [expressionId, setExpressionId] = useState<string | null>(opened.track.expressions?.[0]?.id ?? null);
  const [countText, setCountText] = useState(String(opened.track.count ?? 1));
  const baseline = useRef(opened.baseline);
  const count = Number(countText);
  const countProblem = track.kind === "human" && (!countText.trim() || !Number.isInteger(count) || count < 1 || count > 1000)
    ? "人数は1〜1000の整数で入力してください。" : null;

  const creating = request.draftTrack?.id === track.id && !map.tracks.some((item) => item.id === track.id);
  const workMap = useMemo<SceneMap>(() => ({
    ...map, tracks: creating ? [...map.tracks, track] : map.tracks.map((item) => item.id === track.id ? track : item),
  }), [map, track, creating]);
  const ordered = useMemo(() => bySequence(track), [track]);
  const action = track.actions.find((item) => item.id === activeId) ?? null;
  const robot = track.kind === "robot";
  const expressions = track.expressions ?? [];
  const selectedExpression = expressions.find((item) => item.id === expressionId);
  const expressionProblem = expressions.some((item) => !Number.isFinite(item.position) || item.position < 0 ||
    !Number.isFinite(item.runSeconds) || item.runSeconds < 0.1 || item.position + item.runSeconds > MAX_SECONDS)
    ? `表情の開始時刻と表示時間は、開始0秒以上・表示0.1秒以上・終了${MAX_SECONDS}秒以内で指定してください。` : null;
  const scheduleProblem = useMemo(() => {
    if (track.muted) return null;
    const failed = compilePlan(workMap).entries.find((entry) => entry.track.id === track.id &&
      (entry.blocked || entry.outcome === "failure"));
    return failed ? `${failed.action.name}: ${failed.reason}` : null;
  }, [workMap, track.id, track.muted]);

  const change = (patch: (current: Track) => Track) => { setApplyError(null); setTrack(patch); };
  const guarded = (fn: () => void) => {
    setApplyError(null);
    try { fn(); } catch (error) { setApplyError(messageOf(error)); }
  };

  const pickInitial = () => {
    const pose = track.initial;
    if (!pose) return;
    requestPick({
      mode: "initial", kind: track.kind, trackId: track.id, title: "初期位置を配置", color: track.color,
      count: track.count,
      help: "マーカーをドラッグして初期位置を決め、向きを指定します。位置の確定後、元の画面の「適用」で保存します。",
      value: { ...pickValueOf(pose), appearAt: track.appearAt ?? 0 },
      onSelect: (value) => {
        if (track.kind === "human") setCountText(String(value.count));
        const next: Pose = {
          x: value.x, y: value.y, yaw: value.yaw ?? pose.yaw, roomId: value.roomId ?? "",
          ...(value.coordinateMode ? { coordinateMode: value.coordinateMode } : {}),
        };
        change((current) => ({ ...current, initial: next, appearAt: value.appearAt, ...(track.kind === "human" ? { count: value.count } : {}) }));
        return null;
      },
    });
  };
  useEffect(() => { if (opened.askInitial) pickInitial(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (kind: NewKind) => guarded(() => {
    const added = addAction(workMap, track, kind);
    setTrack(added.track);
    setActiveId(added.action.id);
  });
  const reorder = (id: string, direction: -1 | 1) => guarded(() => {
    const next = structuredClone(track);
    reorderSequence(next, id, direction);
    setTrack(next);
  });
  const remove = (id: string) => {
    const rest = track.actions.filter((item) => item.id !== id);
    change((current) => ({ ...current, actions: current.actions.filter((item) => item.id !== id) }));
    if (activeId === id) setActiveId(bySequence({ ...track, actions: rest })[0]?.id ?? null);
  };
  const updateActive = (patch: (current: Action) => Action) => {
    if (!action) return;
    change((current) => ({ ...current, actions: current.actions.map((item) => item.id === action.id ? patch(item) : item) }));
  };
  const updateExpression = (id: string, patch: Partial<ExpressionCue>) =>
    change((current) => ({ ...current, expressions: (current.expressions ?? []).map((item) => item.id === id ? { ...item, ...patch } : item) }));

  const live = useMemo(() => {
    if (!action) return null;
    const check = validateAction(workMap, track.id, action);
    return check.ok ? null : check.error;
  }, [workMap, track.id, action]);

  const apply = () => {
    if (countProblem) { setApplyError(countProblem); return; }
    if (expressionProblem) { setApplyError(expressionProblem); return; }
    if (scheduleProblem) { setApplyError(scheduleProblem); return; }
    try {
      const draft = structuredClone(track);
      checkSequence(draft);
      const editing: SceneMap = { ...workMap, tracks: workMap.tracks.map((item) => item.id === draft.id ? draft : item) };
      for (const item of bySequence(draft)) {
        if (item.type !== "move") continue;
        const context = actionPreview(editing, draft.id, item);
        if (context.geometryProblem) throw new Error(`${item.name}: ${context.geometryProblem}`);
        if (item.motion === "rotate") item.rotationSeconds = item.runSeconds;
        else if (context.from) item.yaw = context.from.yaw;
      }
      for (const item of bySequence(draft)) {
        const check = validateAction(editing, draft.id, item);
        if (!check.ok) throw new Error(check.error);
      }
      const patch = { name: draft.name, color: draft.color,
        ...(draft.kind === "human" ? { count: draft.count } : {}),
        ...(draft.kind === "room" ? { roomId: draft.roomId } : {}),
        ...(draft.kind === "robot" ? { robotRole: draft.robotRole, robotId: draft.robotId } : {}) };
      const failure = edit((current) => {
        const target = creating ? addTrack(current, "room", { roomId: draft.roomId }, () => draft.id).map : current;
        return replaceTrack(updateTrack(target, draft.id, patch), draft);
      }, "シーケンスの一括設定");
      if (failure) setApplyError(failure); else onClose();
    } catch (error) {
      setApplyError(messageOf(error));
    }
  };

  const error = applyError ?? countProblem ?? expressionProblem ?? live ?? scheduleProblem;
  const initial = track.initial;
  return <EditorShell label="シーケンスを一括設定" title={`シーケンスを一括設定 · ${track.name}`}
    dirty={JSON.stringify(track) !== baseline.current || (track.kind === "human" && countText !== String(opened.track.count ?? 1))}
    onClose={onClose} onApply={apply} applyDisabled={!!error} error={error}
    hint="作業コピーを編集します。「適用」まで保存されません。↑↓で実行順を入れ替えます。">
    <div className={styles.sequence}>
      <section className={styles.seqMeta} aria-label="行の設定">
        <TextCommit label="名称（120文字まで）" value={track.name} syncKey={0}
          onCommit={(text) => change((current) => ({ ...current, name: text }))} />
        <ColorField label="色" value={track.color} onCommit={(color) => change((current) => ({ ...current, color }))} />
        {track.kind === "door" && <p>対象設備：{equipmentTargets(map).find((target) => target.memberIds.includes(track.doorId ?? ""))?.label ?? "設備が見つかりません"}</p>}
        {track.kind === "human" && <label className={styles.field}><span>人数（人）</span>
          <input type="number" value={countText} min={1} max={1000} step={1} onChange={(event) => {
            setCountText(event.target.value);
            setApplyError(null);
            const value = Number(event.target.value);
            if (event.target.value.trim() && Number.isInteger(value) && value >= 1 && value <= 1000) change((current) => ({ ...current, count: value }));
          }} />
        </label>}
        {track.kind === "room" && <SelectField label="対象の部屋" value={track.roomId ?? ""}
          options={map.rooms.map((room) => ({ value: room.id, label: room.name }))}
          onChange={(roomId) => change((current) => ({ ...current, roomId }))} />}
        {robot && <SelectField label="ロボット種別" value={track.robotRole ?? "cleaning"} options={ROLE_OPTIONS}
          onChange={(role) => change((current) => ({ ...current, robotRole: role }))} />}
        {robot && <TextCommit label="ロボットID" value={track.robotId ?? ""} syncKey={0}
          onCommit={(text) => change((current) => ({ ...current, robotId: text }))} />}
      </section>
      {initial && <div className={styles.seqInitial}>
        <button type="button" className={consoleStyles.secondary} onClick={pickInitial}>初期位置をマップで配置</button>
        <span data-testid="initial-coords">初期位置 X {fmt(initial.x)} / Y {fmt(initial.y)} / {fmt(initial.yaw)}° / 表示開始 {fmt(track.appearAt ?? 0)}秒</span>
      </div>}
      <div className={`${styles.seqWorkspace} ${robot ? styles.seqWorkspaceRobot : ""}`}>
        <div className={styles.seqList}>
          <ul className={styles.seqRows} aria-label="シーケンスの動作">
            {ordered.map((item) => <li key={item.id} className={styles.seqRow} data-active={item.id === activeId}
              data-sequence-action={item.id}>
              <button type="button" className={styles.seqSelect} aria-current={item.id === activeId ? "true" : undefined}
                onClick={() => setActiveId(item.id)}>
                <span>{actionLabel(item)}</span>
                <small>{fmt(item.position)}〜{fmt(item.position + item.runSeconds)}秒</small>
              </button>
              <button type="button" className={styles.seqIcon} aria-label={`${item.name} を前へ`} onClick={() => reorder(item.id, -1)}>↑</button>
              <button type="button" className={styles.seqIcon} aria-label={`${item.name} を後ろへ`} onClick={() => reorder(item.id, 1)}>↓</button>
              <button type="button" className={styles.seqIcon} aria-label={`${item.name} を削除`} onClick={() => remove(item.id)}>削除</button>
            </li>)}
          </ul>
          <div className={styles.seqAdditions} role="group" aria-label="動作を追加">
            {availableTypes(track).flatMap<NewKind>((type) => type === "move" && robot ? ["move", "rotate"] : [type]).map((kind) =>
              <button key={kind} type="button" className={styles.seqAdd} onClick={() => add(kind)}>
                ＋ {kind === "rotate" ? "回転" : actionTypeLabel(kind)}
              </button>)}
          </div>
        </div>
        {robot && <section className={styles.seqList} aria-label="表情の設定">
          <h3>画面表示</h3>
          <p>シーンのプレビューと実機実行時に表示します。重なった場合は開始が最も遅い設定、同時開始なら先に追加した設定を表示します。</p>
          <ul className={styles.seqRows}>
            {expressions.map((cue) => {
              const info = robotDisplayInfo(cue.expression);
              return <li key={cue.id} className={styles.seqRow} data-active={cue.id === expressionId}>
                <button type="button" className={styles.seqSelect} onClick={() => setExpressionId(cue.id)}>
                  <span>{info?.icon} {info?.label}</span>
                  <small>{fmt(cue.position)}〜{fmt(cue.position + cue.runSeconds)}秒</small>
                </button>
                <button type="button" className={styles.seqIcon} aria-label="表情を削除" onClick={() => {
                  change((current) => ({ ...current, expressions: (current.expressions ?? []).filter((item) => item.id !== cue.id) }));
                  if (expressionId === cue.id) setExpressionId(null);
                }}>削除</button>
              </li>;
            })}
          </ul>
          <button type="button" className={styles.seqAdd} onClick={() => {
            const cue: ExpressionCue = { id: defaultId(), expression: "neutral", position: 0, runSeconds: 3 };
            change((current) => ({ ...current, expressions: [...(current.expressions ?? []), cue] }));
            setExpressionId(cue.id);
          }}>＋ 画面表示</button>
          {selectedExpression && <>
            <label className={styles.field}><span>表示の開始（秒）</span>
              <input type="number" min={0} step="any" value={Number.isFinite(selectedExpression.position) ? selectedExpression.position : ""}
                onChange={(event) => updateExpression(selectedExpression.id, { position: event.target.value === "" ? NaN : Number(event.target.value) })} />
            </label>
            <label className={styles.field}><span>表示時間（秒）</span>
              <input type="number" min={0.1} step="any" value={Number.isFinite(selectedExpression.runSeconds) ? selectedExpression.runSeconds : ""}
                onChange={(event) => updateExpression(selectedExpression.id, { runSeconds: event.target.value === "" ? NaN : Number(event.target.value) })} />
            </label>
            <fieldset className={styles.expressionGrid}><legend>表情を選択</legend>
              {EXPRESSIONS.map((item) => <label key={item.id} className={styles.expressionChoice}>
                <input type="radio" name="expression" value={item.id} checked={selectedExpression.expression === item.id}
                  onChange={() => updateExpression(selectedExpression.id, { expression: item.id })} />
                <span aria-hidden="true">{item.face}</span><small>{item.label}</small>
              </label>)}
            </fieldset>
            <fieldset className={styles.signageGrid}><legend>サイネージを選択</legend>
              {SIGNAGE_DISPLAYS.map((item) => <label key={item.id} className={styles.signageChoice}>
                <input type="radio" name="expression" value={item.id} checked={selectedExpression.expression === item.id}
                  onChange={() => updateExpression(selectedExpression.id, { expression: item.id })} />
                <span aria-hidden="true">{item.badge}</span><small>{item.label}</small>
              </label>)}
            </fieldset>
          </>}
        </section>}
        <div className={styles.seqForm}>
          {action
            ? <ActionForm key={action.id} map={workMap} layout={map} track={track} action={action}
              update={updateActive} requestPick={requestPick} />
            : <PreviewPane layout={map} note="動作を追加し、マップで位置や経路を確認してください。「適用」まで保存されません。"
              overlay={initial && (track.kind === "robot" || track.kind === "human")
                ? <g className={styles.overlay}><Marker kind={track.kind} pose={initial} fill={track.color} stroke="#0f172a" count={track.count} /></g>
                : null} />}
        </div>
      </div>
    </div>
  </EditorShell>;
}
