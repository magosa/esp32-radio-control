// ESP32 <-> フリートハブ <-> 操作UI 間で共有するJSONメッセージ仕様。
// ESP32ファームウェア側 (esp32_rc_car/esp32_rc_car.ino) のコメントと同期させること。

export type DriveCommand = "a" | "b" | "c" | "d" | "e";
export type VehicleMode = "manual" | "auto";
export type VehicleStatus = "online" | "offline";

export type DeviceCapability = "drive" | "display" | "camera";

export interface DeviceDescription {
  deviceId: string;
  name: string;
  fw: string;
  capabilities: DeviceCapability[];
}

export interface RobotMotionCalibration {
  calibratedAt: number;
  minDrivePwm: number;
  maxDrivePwm: number;
  speedMmS: number;
  minTurnPwm: number;
  maxTurnPwm: number;
  turnRateLeftDegS: number;
  turnRateRightDegS: number;
  yawOffsetDeg: number;
  // 直進時の左右モーター出力補正比（正で右車輪を強化して左曲がりを防ぐ。例: +0.04 は右+4%）
  leftRightTrimRatio?: number;
  // 停止指示後の惰走・制動距離 (mm)
  brakingDistanceMm?: number;
  // クリープ最小パルス時間 (ms)
  creepPulseMs?: number;
  // クリープ1パルスあたりの前進距離 (mm)
  creepStepMm?: number;
}

export interface RobotDefinition {
  robotId: string;
  driveDeviceId: string;
  cameraDeviceId: string | null;
  // 俯瞰カメラで識別するArUco(DICT_4X4_50)のID(0-7)。未設定はnull。
  markerId: number | null;
  // 走行面からマーカー印刷面までの高さ(mm)。高さ補正に使う。
  markerHeightMm: number;
  // シーン実行で道を譲る順(小さいほど優先、null は後ろ)。
  priority?: number | null;
  // シーン内のロボット行（ロボット 1, 2, ...）に割り当てる担当番号(1〜8)。未設定はnull。
  sceneSlot?: number | null;
  // 上から見た外形(mm, 60〜80)。表示と記録だけに使い、安全判定の半径は全台60mm固定。
  footprintMm?: { w: number; d: number };
  // 実機校正済みの運動特性。未校正時はundefinedまたはnull。
  motion?: RobotMotionCalibration | null;
}

// ロボット顔の表情ID (esp32_rc_car.ino の enum ExpressionId と同期させること)
export type ExpressionId =
  | "neutral"
  | "happy"
  | "fun"
  | "laugh"
  | "surprised"
  | "curious"
  | "thinking"
  | "wink"
  | "worried"
  | "angry"
  | "sleepy"
  | "love"
  | "shocked"
  | "giveup"
  | "shy"
  | "composed";

// ---- Device (ESP32) -> Server ----

export interface HelloMessage {
  type: "hello";
  deviceId: string;
  name: string;
  fw: string;
  capabilities?: DeviceCapability[];
}

export interface TelemetryMessage {
  type: "telemetry";
  deviceId: string;
  cmd: DriveCommand;
  speedL: number;
  speedR: number;
  heap: number;
  uptimeMs: number;
}

// OV2640カメラのスナップショット (JPEG/Base64)
export interface ImageFrameMessage {
  type: "imageFrame";
  deviceId: string;
  width: number;
  height: number;
  format: "jpeg";
  dataB64: string;
}

export interface HeartbeatMessage {
  type: "heartbeat";
  deviceId: string;
}

export type DeviceInboundMessage = HelloMessage | TelemetryMessage | ImageFrameMessage | HeartbeatMessage;

// ---- Server -> Device (ESP32) ----

export interface DriveMessage {
  type: "drive";
  cmd: DriveCommand;
  speedL: number;
  speedR: number;
  // 指定時間が経過したらESP32側で自律的にブレーキ停止する安全タイマー(ms)
  durationMs?: number;
}

export interface SetNameMessage {
  type: "setName";
  name: string;
}

export interface CaptureImageMessage {
  type: "captureImage";
}

// 連続ライブ配信の開始/停止 (ESP32側がCore0タスクで自律連写する)
export interface StreamStartMessage {
  type: "streamStart";
}

export interface StreamStopMessage {
  type: "streamStop";
}

// 手動で表情を指定する (durationMs省略時はファームウェア側デフォルトで自動判定表情に復帰)
export interface SetExpressionMessage {
  type: "setExpression";
  expression: ExpressionId;
  durationMs?: number;
}

// 画面レイアウト・サイネージの指定 (esp32_rc_car.ino の FaceLayoutMode/activeSignage と同期させること)
// "split": 上半分顔+下半分センサー情報 / "full": 顔のみ全画面 / "auto": 自動判定に戻す
// "evacuation": 火災・避難誘導サイネージ / "store": 店舗サイネージ / "vip": VIPお出迎えサイネージ
export type SignageId =
  | "evacuation"
  | "store"
  | "vip"
  | "delivery"
  | "charging"
  | "cleaning_active"
  | "cleaning"
  | "standby"
  | "env_sensing"
  | "security";

export type DisplayLayoutMode = "split" | "full" | "auto" | SignageId;

// ロボットディスプレイに時間指定で表示できる対象（表情またはサイネージ画像）
export type RobotDisplayId = ExpressionId | SignageId;

export interface SetDisplayLayoutMessage {
  type: "setDisplayLayout";
  layout: DisplayLayoutMode;
}

export type DeviceOutboundMessage =
  | DriveMessage
  | SetNameMessage
  | CaptureImageMessage
  | StreamStartMessage
  | StreamStopMessage
  | SetExpressionMessage
  | SetDisplayLayoutMessage
  | { type: "ping" };

// ---- 車両状態(フリートレジストリの1台分) ----

export interface VehicleTelemetry {
  cmd: DriveCommand;
  speedL: number;
  speedR: number;
  heap: number;
  uptimeMs: number;
}

export interface PhysicalDeviceState extends DeviceDescription {
  status: VehicleStatus;
  lastSeen: number;
  streaming?: boolean;
}

export interface RobotState extends RobotDefinition {
  name: string;
  status: VehicleStatus;
  cameraStatus: VehicleStatus | "unassigned";
}

export interface VehicleState extends PhysicalDeviceState {
  deviceId: string;
  name: string;
  status: VehicleStatus;
  mode: VehicleMode;
  lastSeen: number;
  telemetry: VehicleTelemetry | null;
  // 最新のスナップショットを受信した時刻(ms epoch)。未取得のuseundefined。
  lastImageAt?: number;
}

// ---- 操作UI -> Server ----

export interface ClientCommandMessage {
  type: "clientCommand";
  targetDeviceIds: string[] | "all";
  cmd: DriveCommand;
  speedL: number;
  speedR: number;
}

export interface SetModeMessage {
  type: "setMode";
  deviceId: string;
  mode: VehicleMode;
}

export interface SetVehicleNameMessage {
  type: "setVehicleName";
  deviceId: string;
  name: string;
}

export interface RouteStartMessage {
  type: "routeStart";
  routeId: string;
}

export interface RouteStopMessage {
  type: "routeStop";
}

// 指定した車両にスナップショット撮影を要求する (カメラ搬載機のみ対象)
export interface ClientCaptureRequestMessage {
  type: "clientCaptureRequest";
  targetDeviceIds: string[] | "all";
}

// 指定した車両のライブ映像配信(定期captureImage送信)を開始/停止する
export interface ClientStreamRequestMessage {
  type: "clientStreamRequest";
  deviceId: string;
  action: "start" | "stop";
}

// 指定した車両に手動表情を要求する
export interface ClientExpressionRequestMessage {
  type: "clientExpressionRequest";
  targetDeviceIds: string[] | "all";
  expression: ExpressionId;
  durationMs?: number;
}

// 指定した車両に画面レイアウトの切り替えを要求する
export interface ClientDisplayLayoutRequestMessage {
  type: "clientDisplayLayoutRequest";
  targetDeviceIds: string[] | "all";
  layout: DisplayLayoutMode;
}

export type ClientInboundMessage =
  | ClientCommandMessage
  | SetModeMessage
  | SetVehicleNameMessage
  | RouteStartMessage
  | RouteStopMessage
  | ClientCaptureRequestMessage
  | ClientStreamRequestMessage
  | ClientExpressionRequestMessage
  | ClientDisplayLayoutRequestMessage
  | { type: "assignCamera"; requestId: string; robotId: string; cameraDeviceId: string | null }
  | { type: "assignMarker"; requestId: string; robotId: string; markerId: number | null; markerHeightMm?: number }
  | { type: "setRobotSettings"; requestId: string; robotId: string; priority: number | null; footprintMm?: { w: number; d: number }; sceneSlot?: number | null }
  | { type: "setFieldConfig"; requestId: string; config: FieldConfig }
  // 実機運動校正の開始・中止
  | { type: "startCalibration"; requestId: string; robotId: string }
  | { type: "abortCalibration"; requestId: string; robotId: string }
  // 展示画面へ配信するシーンと時刻の操作。command の検証は Hub が行う。
  | { type: "exhibitCommand"; requestId: string; command: unknown }
  // シーン実行の操作。command の検証は Hub が行う。
  | { type: "sceneRunCommand"; requestId: string; command: unknown };

// ---- Server -> 操作UI ----

export interface FleetStateMessage {
  type: "fleetState";
  vehicles: VehicleState[];
  devices: PhysicalDeviceState[];
  robots: RobotState[];
}

export interface RouteStatusMessage {
  type: "routeStatus";
  routeId: string;
  running: boolean;
  elapsedMs: number;
  perVehicle: { deviceId: string; stepIndex: number; totalSteps?: number }[];
}

// デバイスから到着したimageFrameに受信時刻を付与してクライアントへ中継する
export interface ImageFrameBroadcastMessage extends ImageFrameMessage {
  capturedAt: number;
}

export interface OperationResultMessage {
  type: "operationResult";
  requestId: string;
  ok: boolean;
  error?: string;
}

export type CalibrationStep = "idle" | "preparing" | "forward" | "turnLeft" | "turnRight" | "done" | "aborted";

export interface CalibrationProgressMessage {
  type: "calibrationProgress";
  robotId: string;
  step: CalibrationStep;
  progressPct: number;
  message: string;
  calibration?: RobotMotionCalibration;
  error?: string;
}

export type ClientOutboundMessage = FleetStateMessage | RouteStatusMessage | ImageFrameBroadcastMessage | OperationResultMessage | PoseStateMessage
  | ExhibitStateMessage | SceneRunStateMessage | CalibrationProgressMessage;

// 終了(完了・中止)したときだけ result が入る。
export interface SceneRunStateMessage {
  type: "sceneRunState";
  state: import("../scene/runTypes").RunSnapshot;
  result: import("../scene/runTypes").RunResultFile | null;
}

// serverNow は送信時の Hub の時計(ms)。別PCの展示画面が自分の時計との差を求めるのに使う。
export interface ExhibitStateMessage {
  type: "exhibitState";
  session: import("../scene/exhibitSession").ExhibitSession;
  serverNow: number;
}

// ---- 測位(俯瞰カメラのArUco検出) ----
// 座標はrobot_pose/v3と同じ: 領域左下(0,0)・右上(1600,900)の比率座標、yawは右0°・反時計回り正。

export interface FieldConfig {
  cameraHeightMm: number;
  widthMm: number;
  heightMm: number;
  referenceSizeMm: number;
}

export interface LocalizerMarkerPose {
  markerId: number;
  valid: boolean;
  x?: number;
  y?: number;
  yawDeg?: number;
  insideField?: boolean;
}

// ---- Localizer(/ws/localizer) -> Server ----

export interface LocalizerHelloMessage {
  type: "localizerHello";
  camera: string;
  width: number;
  height: number;
}

export interface PoseFrameMessage {
  type: "poseFrame";
  frameId: number;
  // フレームの撮影時刻(ms epoch)。Hubと同じPCの時計を使う。
  capturedAt: number;
  referenceCount: number;
  // 検出できた基準マーカーのID(40-43)。未検出の四隅の判定に使う。
  referenceIds: number[];
  extrinsicsOk: boolean;
  markers: LocalizerMarkerPose[];
}

export interface LocalizerStatusMessage {
  type: "localizerStatus";
  state: "running" | "stopped";
  reason?: string;
}

export type LocalizerInboundMessage = LocalizerHelloMessage | PoseFrameMessage | LocalizerStatusMessage;

// ---- Server -> 操作UI ----

// tracking: 最新フレームで検出・妥当 / lost: フレームは届いているが未検出・棄却
// stale: フレームが途絶えた・localizer未接続・停止 / unassigned: マーカー未割当
export type TrackingState = "tracking" | "stale" | "lost" | "unassigned";

export interface RobotPoseState {
  robotId: string;
  deviceId: string;
  markerId: number | null;
  tracking: TrackingState;
  // trackingのときのみ。mm(原点左下、X右・Y上)、headingは右0°・反時計回り正。
  xMm?: number;
  yMm?: number;
  headingDeg?: number;
  insideField?: boolean;
  // 姿勢の撮影からの経過(ms)。撮影時刻が信用できないときだけ受信時刻から数える。
  ageMs?: number;
}

export interface LocalizerState {
  connected: boolean;
  running: boolean;
  camera?: string;
  referenceCount: number;
  // 最新フレームで検出できた基準マーカーID(40-43)
  referenceIds: number[];
  extrinsicsOk: boolean;
  // 最新フレームの受信からの経過(ms)。未受信はnull。
  frameAgeMs: number | null;
  fps: number | null;
  // 撮影からHub受信までの遅延(ms)。直近フレームの中央値。
  latencyMs: number | null;
  stopReason?: string;
}

export interface PoseStateMessage {
  type: "poseState";
  localizer: LocalizerState;
  field: FieldConfig;
  poses: RobotPoseState[];
}
