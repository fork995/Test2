import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "./api";
import type { Patient, Sheet } from "./model";
import {
  nextTreatmentSheet,
  TreatmentSheetError,
  treatmentSheetError,
  type TreatmentSheetService,
} from "./treatmentSheets";
import { formatStamp } from "./time";

type Action =
  | { kind: "create" }
  | { kind: "lock"; sheet: Sheet }
  | { kind: "delete"; sheet: Sheet };

export function TreatmentSheetsPanel({
  patient,
  zone,
  service,
  enabled,
  onSaved,
  onRefresh,
  onExpire,
}: {
  patient: Patient;
  zone: string;
  service: TreatmentSheetService;
  enabled: boolean;
  onSaved: (receipt: { patients: Patient[]; patient: Patient }, message: string) => void;
  onRefresh: () => void;
  onExpire: () => void;
}) {
  const sheets = useMemo(
      () => [...patient.sheets].sort((a, b) => a.start - b.start),
      [patient],
    ),
    current =
      sheets.find((sheet) => Date.now() >= sheet.start && Date.now() < sheet.end) ??
      sheets.at(-1),
    [selectedId, setSelectedId] = useState(current?.id ?? ""),
    selected = sheets.find((sheet) => sheet.id === selectedId) ?? current,
    proposal = useMemo(
      () => nextTreatmentSheet(patient, zone),
      [patient, zone],
    );
  const [action, setAction] = useState<Action | null>(null),
    [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState("");
  const sending = useRef(false);
  useEffect(() => {
    if (!sheets.some((sheet) => sheet.id === selectedId))
      setSelectedId(current?.id ?? "");
  }, [current?.id, selectedId, sheets]);
  const index = selected
      ? sheets.findIndex((sheet) => sheet.id === selected.id)
      : -1,
    canLock =
      !!selected &&
      selected.locked === false &&
      (index === 0 || sheets[index - 1]?.locked === true),
    canDelete =
      !!selected &&
      sheets.length > 1 &&
      sheets.at(-1)?.id === selected.id &&
      selected.locked === false;
  async function confirm() {
    if (!action || sending.current || blocked || !enabled) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const receipt =
        action.kind === "create"
          ? proposal
            ? await service.create(patient, proposal)
            : (() => {
                throw new TreatmentSheetError("Conflict");
              })()
          : action.kind === "lock"
            ? await service.lock(patient, action.sheet)
            : await service.remove(patient, action.sheet);
      onSaved(
        receipt,
        action.kind === "create"
          ? "Новый лист подтверждён сервером"
          : action.kind === "lock"
            ? "Лист заблокирован"
            : "Пустой лист удалён",
      );
      setAction(null);
    } catch (cause) {
      if (
        (cause instanceof ApiError && cause.kind === "Unauthorized") ||
        (cause instanceof TreatmentSheetError &&
          cause.apiError?.kind === "Unauthorized")
      )
        onExpire();
      else {
        setError(treatmentSheetError(cause));
        if (
          cause instanceof TreatmentSheetError &&
          ["Conflict", "Unverified"].includes(cause.kind)
        )
          setBlocked(true);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const label = (sheet: Sheet) =>
    `${formatStamp(sheet.start, zone)} → ${formatStamp(sheet.end, zone)}`;
  return (
    <section className="panel treatment-sheets" aria-label="Листы лечения">
      <div className="section-heading">
        <h2>Листы лечения</h2>
        <span className="read-badge">{sheets.length}</span>
      </div>
      {sheets.length ? (
        <label>
          Выбранный лист
          <select
            aria-label="Выбранный лист лечения"
            value={selected?.id ?? ""}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            {sheets.map((sheet, sheetIndex) => (
              <option value={sheet.id} key={sheet.id}>
                {sheetIndex + 1} из {sheets.length} · {sheet.locked ? "заблокирован" : "открыт"} · {label(sheet)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="warning">Сервер не вернул ни одного подтверждённого листа.</p>
      )}
      {selected && (
        <p className="micro">
          Лист {index + 1} из {sheets.length} · {selected.locked ? "заблокирован" : "открыт"}<br />
          {label(selected)}
        </p>
      )}
      <div className="entity-actions">
        <button
          type="button"
          className="secondary small"
          disabled={!enabled || !proposal || busy || blocked}
          onClick={() => setAction({ kind: "create" })}
        >
          Новый лист
        </button>
        <button
          type="button"
          className="secondary small"
          disabled={!enabled || !canLock || busy || blocked}
          onClick={() => selected && setAction({ kind: "lock", sheet: selected })}
        >
          Заблокировать
        </button>
        <button
          type="button"
          className="quiet small danger-text"
          disabled={!enabled || !canDelete || busy || blocked}
          onClick={() => selected && setAction({ kind: "delete", sheet: selected })}
        >
          Удалить пустой
        </button>
      </div>
      {!enabled && <p className="micro">Редактирование отключено в настройках.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {blocked && (
        <button type="button" className="secondary full" onClick={onRefresh}>
          Перечитать карту
        </button>
      )}
      {action && (
        <ConfirmSheetAction
          action={action}
          proposal={proposal}
          position={sheets.length + (action.kind === "create" ? 1 : 0)}
          zone={zone}
          busy={busy}
          onCancel={() => !busy && setAction(null)}
          onConfirm={() => void confirm()}
        />
      )}
    </section>
  );
}

function ConfirmSheetAction({
  action,
  proposal,
  position,
  zone,
  busy,
  onCancel,
  onConfirm,
}: {
  action: Action;
  proposal: ReturnType<typeof nextTreatmentSheet>;
  position: number;
  zone: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  const range =
    action.kind === "create"
      ? proposal && `${formatStamp(Date.parse(proposal.start), zone)} → ${formatStamp(Date.parse(proposal.end), zone)}`
      : `${formatStamp(action.sheet.start, zone)} → ${formatStamp(action.sheet.end, zone)}`;
  return (
    <dialog ref={dialog} className="bottom-sheet test3-dialog" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <div className="sheet-header">
        <h2>{action.kind === "create" ? "Создать лист?" : action.kind === "lock" ? "Заблокировать лист?" : "Удалить лист?"}</h2>
      </div>
      <p><strong>Лист {position} · {range}</strong></p>
      <p className={action.kind === "delete" ? "error" : "micro"}>
        {action.kind === "create"
          ? "Будет создан один следующий лист. После подтверждения состояние будет перечитано."
          : action.kind === "lock"
            ? "После блокировки результаты на этом листе нельзя будет изменять. Разблокировка не поддерживается."
            : "Удаление разрешится только для последнего открытого листа без назначений и результатов."}
      </p>
      <div className="sheet-actions">
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Отмена</button>
        <button type="button" className={action.kind === "delete" ? "danger-text" : ""} disabled={busy || !range} onClick={onConfirm}>
          {busy ? "Проверка…" : action.kind === "create" ? "Создать один лист" : action.kind === "lock" ? "Заблокировать" : "Удалить пустой лист"}
        </button>
      </div>
    </dialog>
  );
}
