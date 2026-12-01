"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type PointerEvent } from "react";
import { Download, FilePlus2, Upload } from "lucide-react";
import { MapBody } from "@/components/mapLayers";
import { VIEW_BOX } from "@/scene/mapView";
import { MAX_FILE_BYTES, TOO_LARGE_MESSAGE, appendSceneMaps, fileNameFor, parseSceneFile, replaceProject } from "@/scene/sceneFile";
import { createProject, projectForSave } from "@/scene/model";
import type { Commit } from "@/scene/sceneSession";
import type { SceneProject } from "@/scene/types";
import consoleStyles from "../console.module.css";
import type { Confirm } from "./editorTypes";
import styles from "./dialog.module.css";
import mapStyles from "./mapTabs.module.css";

export interface FileActionsProps {
  project: SceneProject;
  commit: Commit;
  confirm?: Confirm;
  saveSignal?: number;
}

export function FileActions({ project, commit, confirm, saveSignal = 0 }: FileActionsProps) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [importProject, setImportProject] = useState<SceneProject | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const exportDialog = useRef<HTMLDialogElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMapIds, setExportMapIds] = useState<string[]>([]);
  const [exportError, setExportError] = useState<string | null>(null);
  const backdropPointerDown = useRef(false);
  const lastSignal = useRef(saveSignal);

  useEffect(() => {
    if (importProject && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [importProject]);

  useEffect(() => {
    if (exportOpen && exportDialog.current && !exportDialog.current.open) exportDialog.current.showModal();
  }, [exportOpen]);

  const openExport = useCallback(() => {
    setExportMapIds(project.maps.map((map) => map.id));
    setExportError(null);
    setExportOpen(true);
  }, [project.maps]);

  const outsideDialog = (event: MouseEvent<HTMLDialogElement> | PointerEvent<HTMLDialogElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
  };

  const onDialogPointerDown = (event: PointerEvent<HTMLDialogElement>) => {
    backdropPointerDown.current = event.button === 0 && outsideDialog(event);
  };

  const onDialogClick = (event: MouseEvent<HTMLDialogElement>, close: () => void) => {
    if (backdropPointerDown.current && event.target === event.currentTarget && outsideDialog(event)) close();
    backdropPointerDown.current = false;
  };

  const closeExport = () => {
    exportDialog.current?.close();
    setExportOpen(false);
  };

  const save = () => {
    try {
      const maps = project.maps.filter((map) => exportMapIds.includes(map.id));
      if (maps.length === 0 || maps.length !== exportMapIds.length) throw new Error("選択したシナリオが見つかりません。");
      const selectedProject = { ...project, maps };
      const blob = new Blob([JSON.stringify(projectForSave(selectedProject), null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileNameFor(project.name);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setError(null);
      closeExport();
    } catch (cause) {
      setExportError(`保存できません: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  };

  useEffect(() => {
    if (saveSignal !== lastSignal.current) {
      lastSignal.current = saveSignal;
      openExport();
    }
  }, [saveSignal, openExport]);

  const resetProject = async () => {
    if (confirm) {
      const ok = await confirm("新規プロジェクト", "現在のプロジェクトを空の新規プロジェクトで置き換えます。元に戻せます。", {
        danger: true,
        confirmLabel: "新規作成",
      });
      if (!ok) return;
    }
    setError(commit((draft) => replaceProject(draft, createProject("新規プロジェクト")), "新規プロジェクト"));
  };

  const open = async (event: ChangeEvent<HTMLInputElement>) => {
    const target = event.currentTarget;
    const file = target.files?.[0];
    target.value = "";
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) { setError(TOO_LARGE_MESSAGE); return; }
    let text: string;
    try {
      text = await file.text();
    } catch {
      setError("ファイルを読み込めません。");
      return;
    }
    const parsed = parseSceneFile(text);
    if (!parsed.ok) { setError(parsed.error); return; }
    setError(null);
    setSelected([]);
    setImportError(null);
    setImportProject(parsed.project);
  };

  const closeImport = () => {
    dialog.current?.close();
    setImportProject(null);
  };

  const addMaps = () => {
    if (!importProject) return;
    const maps = importProject.maps.filter((map) => selected.includes(map.id));
    const failure = commit((draft) => appendSceneMaps(draft, maps), "JSONからマップを追加");
    if (failure) { setImportError(failure); return; }
    closeImport();
  };

  return <>
    <button type="button" className={consoleStyles.secondary} onClick={() => { void resetProject(); }}>
      <FilePlus2 aria-hidden="true" />新規
    </button>
    <button type="button" className={consoleStyles.secondary} onClick={openExport}>
      <Download aria-hidden="true" />JSON保存
    </button>
    <button type="button" className={consoleStyles.secondary} onClick={() => input.current?.click()}>
      <Upload aria-hidden="true" />JSON読込
    </button>
    <input ref={input} type="file" accept=".json,application/json" hidden onChange={open} />
    {error && <p className={styles.fileError} role="alert">{error}</p>}
    {exportOpen && <dialog ref={exportDialog} className={`${mapStyles.dialog} ${mapStyles.wideDialog}`}
      aria-labelledby="export-maps-title" onCancel={(event) => { event.preventDefault(); closeExport(); }}
      onPointerDown={onDialogPointerDown} onClick={(event) => onDialogClick(event, closeExport)}>
      <h2 id="export-maps-title">JSONに書き出すシナリオ</h2>
      <p>書き出すシナリオを選択してください。シーケンスも一緒に保存されます。</p>
      <p>選択中 {exportMapIds.length}枚</p>
      <div className={mapStyles.actions}>
        <button type="button" className={consoleStyles.secondary} onClick={() => { setExportMapIds(project.maps.map((map) => map.id)); setExportError(null); }}>すべて選択</button>
        <button type="button" className={consoleStyles.secondary} onClick={() => { setExportMapIds([]); setExportError(null); }}>選択を解除</button>
      </div>
      <fieldset className={mapStyles.choices}>
        <legend>書き出す対象</legend>
        {project.maps.map((map) => <label key={map.id} className={mapStyles.choice} data-selected={exportMapIds.includes(map.id)}>
          <input type="checkbox" checked={exportMapIds.includes(map.id)} onChange={(event) => {
            const checked = event.target.checked;
            setExportMapIds((previous) => checked ? [...previous, map.id] : previous.filter((id) => id !== map.id));
            setExportError(null);
          }} />
          <svg className={mapStyles.thumbnail} viewBox={VIEW_BOX} aria-hidden="true">
            <MapBody map={{ ...map, presentation: undefined }} scene={{ actors: [], displays: [], events: [], doors: [] }}
              time={0} scale={0.25} showPaths={false} showRoomLabels />
          </svg>
          <span>{map.name}<br /><small>行 {map.tracks.length}件・動作 {map.tracks.reduce((count, track) => count + track.actions.length, 0)}件</small></span>
        </label>)}
      </fieldset>
      {exportError && <p className={mapStyles.error} role="alert">{exportError}</p>}
      <div className={mapStyles.actions}>
        <button type="button" className={consoleStyles.secondary} onClick={closeExport}>キャンセル</button>
        <button type="button" className={consoleStyles.primary} onClick={save} disabled={exportMapIds.length === 0}>JSONを書き出す</button>
      </div>
    </dialog>}
    {importProject && <dialog ref={dialog} className={`${mapStyles.dialog} ${mapStyles.wideDialog}`}
      aria-labelledby="import-maps-title" onCancel={(event) => { event.preventDefault(); closeImport(); }}
      onPointerDown={onDialogPointerDown} onClick={(event) => onDialogClick(event, closeImport)}>
      <h2 id="import-maps-title">JSONからマップを追加</h2>
      <p>追加するマップを選択してください。シーケンスも一緒に追加され、既存のマップは変更されません。</p>
      <p>現在 {project.maps.length}枚、選択中 {selected.length}枚。同名のマップも別のマップとして追加します。</p>
      <fieldset className={mapStyles.choices}>
        <legend>追加するマップ</legend>
        {importProject.maps.map((map) => <label key={map.id} className={mapStyles.choice} data-selected={selected.includes(map.id)}>
          <input type="checkbox" checked={selected.includes(map.id)} onChange={(event) => {
            const checked = event.target.checked;
            setSelected((previous) => checked ? [...previous, map.id] : previous.filter((id) => id !== map.id));
            setImportError(null);
          }} />
          <svg className={mapStyles.thumbnail} viewBox={VIEW_BOX} aria-hidden="true" data-map-preview={map.id}>
            <MapBody map={{ ...map, presentation: undefined }} scene={{ actors: [], displays: [], events: [], doors: [] }}
              time={0} scale={0.25} showPaths={false} showRoomLabels />
          </svg>
          <span>{map.name}<br /><small>行 {map.tracks.length}件・動作 {map.tracks.reduce((count, track) => count + track.actions.length, 0)}件</small></span>
        </label>)}
      </fieldset>
      {importError && <p className={mapStyles.error} role="alert">{importError}</p>}
      <div className={mapStyles.actions}>
        <button type="button" className={consoleStyles.secondary} onClick={closeImport}>キャンセル</button>
        <button type="button" className={consoleStyles.primary} onClick={addMaps}
          disabled={selected.length === 0}>選択したマップを追加</button>
      </div>
    </dialog>}
  </>;
}
