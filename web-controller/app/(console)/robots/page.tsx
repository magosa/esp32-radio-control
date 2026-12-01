"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useFleetSocket } from "@/hooks/useFleetSocket";
import { MAX_ROBOTS } from "@/localization/geometry";
import type { RobotState } from "@/fleet/protocol";
import { TRACKING_LABEL } from "../tracking";
import styles from "../console.module.css";

const MARKER_IDS = Array.from({ length: MAX_ROBOTS }, (_, id) => id);
const SCENE_SLOTS = Array.from({ length: MAX_ROBOTS }, (_, index) => index + 1);

function MarkerHeight({ robot, disabled, onCommit }: { robot: RobotState; disabled: boolean; onCommit: (height: number) => void }) {
  const [draft, setDraft] = useState(String(robot.markerHeightMm));
  const [synced, setSynced] = useState(robot.markerHeightMm);
  if (synced !== robot.markerHeightMm) {
    setSynced(robot.markerHeightMm);
    setDraft(String(robot.markerHeightMm));
  }
  const value = Number(draft);
  const valid = draft.trim() !== "" && Number.isFinite(value) && value > 0 && value <= 1000;
  const commit = () => { if (valid && value !== robot.markerHeightMm) onCommit(value); };
  return <label>マーカー高さ (mm)
    <input type="number" inputMode="decimal" min="1" max="1000" step="1" value={draft} disabled={disabled}
      aria-invalid={!valid} aria-label={`${robot.name}のマーカー高さ`}
      onChange={(event) => setDraft(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />
    {!valid && <small role="alert">1〜1000の数値を入力してください</small>}
  </label>;
}

// An integer field that commits on blur/Enter; `blankOk` lets it be cleared to null.
function IntField({ label, value, min, max, blankOk, disabled, hint, onCommit }: {
  label: string; value: number | null; min: number; max: number; blankOk?: boolean; disabled: boolean; hint: string;
  onCommit: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setDraft(value === null ? "" : String(value));
  }
  const blank = draft.trim() === "";
  const number = Number(draft);
  const valid = blank ? !!blankOk : Number.isInteger(number) && number >= min && number <= max;
  const commit = () => { if (valid && (blank ? null : number) !== value) onCommit(blank ? null : number); };
  return <label>{label}
    <input type="number" inputMode="numeric" min={min} max={max} step="1" value={draft} disabled={disabled} aria-invalid={!valid}
      onChange={(event) => setDraft(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />
    <small>{valid ? hint : `${min}〜${max}の整数を入力してください`}</small>
  </label>;
}

export default function RobotsPage() {
  const {
    status,
    devices,
    robots,
    assignment,
    assignCamera,
    poseState,
    markerAssignment,
    assignMarker,
    settingsOp,
    saveRobotSettings,
    calibration,
    calibrationOp,
    startCalibration,
    abortCalibration,
  } = useFleetSocket();
  const connected = status === "connected";
  const cameras = devices.filter((device) => device.capabilities.includes("camera"));

  return <div className={styles.robotsGrid}>
    {!robots.length && <p className={styles.empty}>{connected ? "登録済みのロボットはありません" : "ロボット一覧を取得できません"}</p>}
    {robots.map((robot) => {
      const camera = devices.find((device) => device.deviceId === robot.cameraDeviceId);
      const robotAssignment = assignment?.robotId === robot.robotId ? assignment : null;
      const robotMarker = markerAssignment?.robotId === robot.robotId ? markerAssignment : null;
      const tracking = poseState?.poses.find((pose) => pose.robotId === robot.robotId)?.tracking ?? "stale";
      const online = connected && robot.status === "online";
      return <section key={robot.robotId} className={`${styles.preferenceCard} ${styles.robotCard}`} aria-label={`${robot.name}の構成`}>
        <h2>{robot.name}</h2>
        <span className={styles.deviceId}>{robot.driveDeviceId}</span>
        <span className={styles.vehicleStatus}><i data-online={online} />{online ? "接続中" : "未接続"}</span>
        <label>カメラの紐付け<select aria-label={`${robot.name}のカメラの紐付け`} value={robot.cameraDeviceId ?? ""}
          disabled={!connected || !!assignment?.pending}
          onChange={(event) => assignCamera(robot.robotId, event.target.value || null)}>
          <option value="">未割当</option>
          {cameras.map((device) => {
            const owner = robots.find((candidate) => candidate.cameraDeviceId === device.deviceId);
            return <option key={device.deviceId} value={device.deviceId} disabled={!!owner && owner.robotId !== robot.robotId}>
              {device.name} ({device.deviceId}){owner && owner.robotId !== robot.robotId ? ` · ${owner.name}に割当済み` : device.status === "offline" ? " · 未接続" : ""}
            </option>;
          })}
        </select></label>
        {robotAssignment && <p className={styles.assignmentStatus} role={robotAssignment.error ? "alert" : "status"}>
          {robotAssignment.pending ? "保存中…" : robotAssignment.error || "保存しました"}
        </p>}
        {robot.cameraDeviceId && camera?.status !== "online" && <p className={styles.cameraWarning} role="status">
          <TriangleAlert aria-hidden="true" />カメラ未接続</p>}
        <label>測位マーカーID<select aria-label={`${robot.name}の測位マーカーID`} value={robot.markerId ?? ""}
          disabled={!connected || !!markerAssignment?.pending}
          onChange={(event) => assignMarker(robot.robotId, event.target.value === "" ? null : Number(event.target.value))}>
          <option value="">未割当</option>
          {MARKER_IDS.map((id) => {
            const owner = robots.find((candidate) => candidate.markerId === id);
            return <option key={id} value={id} disabled={!!owner && owner.robotId !== robot.robotId}>
              ID {id}{owner && owner.robotId !== robot.robotId ? ` · ${owner.name}に割当済み` : ""}
            </option>;
          })}
        </select></label>
        <MarkerHeight robot={robot} disabled={!connected || !!markerAssignment?.pending}
          onCommit={(height) => assignMarker(robot.robotId, robot.markerId, height)} />
        {robotMarker && <p className={styles.assignmentStatus} role={robotMarker.error ? "alert" : "status"}>
          {robotMarker.pending ? "保存中…" : robotMarker.error || "保存しました"}
        </p>}
        <label>シーン担当（ロボット番号）<select aria-label={`${robot.name}のシーン担当`} value={robot.sceneSlot ?? ""}
          disabled={!connected || !!settingsOp?.pending}
          onChange={(event) => saveRobotSettings(robot.robotId, robot.priority ?? null, undefined, event.target.value === "" ? null : Number(event.target.value))}>
          <option value="">未設定</option>
          {SCENE_SLOTS.map((slot) => {
            const owner = robots.find((candidate) => candidate.sceneSlot === slot);
            return <option key={slot} value={slot} disabled={!!owner && owner.robotId !== robot.robotId}>
              ロボット {slot}{owner && owner.robotId !== robot.robotId ? ` · ${owner.name}に割当済み` : ""}
            </option>;
          })}
        </select></label>
        <IntField label="優先順位" value={robot.priority ?? null} min={1} max={99} blankOk disabled={!connected || !!settingsOp?.pending}
          hint="小さいほど優先。空欄は後ろ" onCommit={(value) => saveRobotSettings(robot.robotId, value)} />
        <IntField label="外形 幅 (mm)" value={robot.footprintMm?.w ?? 80} min={60} max={80} disabled={!connected || !!settingsOp?.pending}
          hint="安全判定の半径は全台60mm固定。表示と記録のみ"
          onCommit={(value) => saveRobotSettings(robot.robotId, robot.priority ?? null, { w: value ?? 80, d: robot.footprintMm?.d ?? 80 })} />
        <IntField label="外形 奥行 (mm)" value={robot.footprintMm?.d ?? 80} min={60} max={80} disabled={!connected || !!settingsOp?.pending}
          hint="上から見た大きさ"
          onCommit={(value) => saveRobotSettings(robot.robotId, robot.priority ?? null, { w: robot.footprintMm?.w ?? 80, d: value ?? 80 })} />
        {settingsOp?.robotId === robot.robotId && <p className={styles.assignmentStatus} role={settingsOp.error ? "alert" : "status"}>
          {settingsOp.pending ? "保存中…" : settingsOp.error || "保存しました"}
        </p>}
        <p className={styles.trackingLine} data-tracking={tracking} role="status">
          {tracking === "tracking" ? null : <TriangleAlert aria-hidden="true" />}測位: {TRACKING_LABEL[tracking]}
        </p>

        {(() => {
          const isCalibrating = calibration?.robotId === robot.robotId && calibration.step !== "done" && calibration.step !== "aborted";
          const motion = robot.motion;
          const isExpired = motion ? Date.now() - motion.calibratedAt > 24 * 3600 * 1000 : false;
          const canCalibrate = online && robot.markerId !== null && tracking === "tracking" && (!calibration || calibration.step === "done" || calibration.step === "aborted");

          return (
            <div className={styles.calibrationBox}>
              <div className={styles.calibrationHeader}>
                <span>走行特性（校正）</span>
                {isCalibrating ? (
                  <button type="button" className={`${styles.calibrationBtn} ${styles.abortBtn}`} onClick={() => abortCalibration(robot.robotId)}>
                    校正中止
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.calibrationBtn}
                    disabled={!canCalibrate}
                    title={!online ? "未接続" : robot.markerId === null ? "マーカー未設定" : tracking !== "tracking" ? "未測位" : "校正を開始します"}
                    onClick={() => startCalibration(robot.robotId)}
                  >
                    {motion ? "再校正" : "校正開始"}
                  </button>
                )}
              </div>

              {isCalibrating && (
                <div className={styles.calibrationProgress} role="status">
                  <span>{calibration.message} ({calibration.progressPct}%)</span>
                  <div className={styles.calibrationBar}>
                    <div className={styles.calibrationFill} style={{ width: `${calibration.progressPct}%` }} />
                  </div>
                </div>
              )}

              {calibration?.robotId === robot.robotId && calibration.error && (
                <small role="alert" style={{ color: "#ef4444" }}>{calibration.error}</small>
              )}

              {calibrationOp?.robotId === robot.robotId && calibrationOp.error && (
                <small role="alert" style={{ color: "#ef4444" }}>{calibrationOp.error}</small>
              )}

              {!isCalibrating && motion && (
                <div className={styles.calibrationDetails}>
                  <div>直進: {motion.speedMmS} mm/s (PWM {motion.minDrivePwm}〜{motion.maxDrivePwm})</div>
                  <div>オフセット: {motion.yawOffsetDeg}°</div>
                  <div>旋回(左): {motion.turnRateLeftDegS}°/s</div>
                  <div>旋回(右): {motion.turnRateRightDegS}°/s</div>
                  <div>左右トリム: {motion.leftRightTrimRatio !== undefined ? `${motion.leftRightTrimRatio >= 0 ? "+" : ""}${(motion.leftRightTrimRatio * 100).toFixed(1)}%` : "-"}</div>
                  <div>制動距離: {motion.brakingDistanceMm !== undefined ? `${motion.brakingDistanceMm} mm` : "-"}</div>
                  {isExpired && (
                    <div style={{ gridColumn: "1 / -1", color: "#f59e0b", display: "flex", alignItems: "center", gap: 4 }}>
                      <TriangleAlert size={14} /> 24時間以上経過したため再校正を推奨
                    </div>
                  )}
                </div>
              )}

              {!isCalibrating && !motion && (
                <small style={{ color: "var(--muted)" }}>未校正（固定規定値で動作中）</small>
              )}
            </div>
          );
        })()}
      </section>;
    })}
  </div>;
}
