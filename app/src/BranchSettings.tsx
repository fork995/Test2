import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import {
  BranchSettingsError,
  branchSettingsError,
  type BranchSettingsService,
} from "./branchSettings";
import type { Branch } from "./model";

type Confirmation =
  | { kind: "shift"; start: number }
  | { kind: "department"; name: string };

function shiftHour(raw: string) {
  const match = /^(\d{1,2})(?::00(?::00)?)?$/.exec(raw);
  return match && +match[1] <= 23 ? +match[1] : null;
}

export function BranchSettings({
  branch,
  service,
  enabled,
  onSaved,
  onExpire,
}: {
  branch: Branch;
  service: BranchSettingsService;
  enabled: boolean;
  onSaved: (branches: Branch[], message: string) => void;
  onExpire: () => void;
}) {
  const currentHour = shiftHour(branch.workShiftStart);
  const [start, setStart] = useState(
      currentHour === null ? "" : String(currentHour),
    ),
    [department, setDepartment] = useState(""),
    [confirmation, setConfirmation] = useState<Confirmation | null>(null),
    [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState("");
  const sending = useRef(false);
  useEffect(() => {
    const hour = shiftHour(branch.workShiftStart);
    setStart(hour === null ? "" : String(hour));
    setBlocked(false);
    setError("");
  }, [branch]);
  function prepareShift(event: React.FormEvent) {
    event.preventDefault();
    const value = Number(start);
    if (!Number.isInteger(value) || value < 0 || value > 23) {
      setError("Начало смены должно быть целым часом от 0 до 23.");
      return;
    }
    setError("");
    setConfirmation({ kind: "shift", start: value });
  }
  function prepareDepartment(event: React.FormEvent) {
    event.preventDefault();
    const name = department.trim();
    if (!name) {
      setError("Укажите название отделения.");
      return;
    }
    setError("");
    setConfirmation({ kind: "department", name });
  }
  async function confirm() {
    if (!confirmation || sending.current || blocked || !enabled) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result =
        confirmation.kind === "shift"
          ? await service.setWorkShift(branch, confirmation.start)
          : await service.addDepartment(branch, confirmation.name);
      onSaved(
        result.branches,
        confirmation.kind === "shift"
          ? "Начало смены подтверждено сервером"
          : "Отделение добавлено и подтверждено сервером",
      );
      if (confirmation.kind === "department") setDepartment("");
      setConfirmation(null);
    } catch (cause) {
      if (
        (cause instanceof ApiError && cause.kind === "Unauthorized") ||
        (cause instanceof BranchSettingsError &&
          cause.apiError?.kind === "Unauthorized")
      )
        onExpire();
      else {
        setError(branchSettingsError(cause));
        if (
          cause instanceof BranchSettingsError &&
          ["Conflict", "Unverified"].includes(cause.kind)
        )
          setBlocked(true);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="panel branch-server-settings">
      <h2>Базовые настройки филиала</h2>
      <p className="micro">
        Только начало 24-часовой смены и добавление отделения. После каждой
        записи филиал перечитывается.
      </p>
      <form onSubmit={prepareShift}>
        <label>
          Начало рабочей смены, час
          <input
            type="number"
            min="0"
            max="23"
            step="1"
            required
            aria-label="Начало рабочей смены"
            value={start}
            disabled={!enabled || busy || blocked}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <p className="micro">
          Текущее: {currentHour === null ? "не распознано" : `${String(currentHour).padStart(2, "0")}:00`} · выбранное: {start === "" ? "—" : `${String(Number(start)).padStart(2, "0")}:00`}
        </p>
        <button type="submit" className="secondary" disabled={!enabled || busy || blocked || start === "" || Number(start) === currentHour}>
          Проверить изменение смены
        </button>
      </form>
      <form onSubmit={prepareDepartment}>
        <label>
          Название нового отделения
          <input
            required
            aria-label="Название нового отделения"
            value={department}
            disabled={!enabled || busy || blocked}
            onChange={(event) => setDepartment(event.target.value)}
          />
        </label>
        <button type="submit" className="secondary" disabled={!enabled || busy || blocked || !department.trim()}>
          Проверить добавление отделения
        </button>
      </form>
      {!enabled && <p className="micro">Редактирование отключено в настройках.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {blocked && <p className="warning">Перечитайте страницу настроек перед новым действием.</p>}
      {confirmation && (
        <BranchConfirmation
          confirmation={confirmation}
          branch={branch}
          busy={busy}
          onCancel={() => !busy && setConfirmation(null)}
          onConfirm={() => void confirm()}
        />
      )}
    </section>
  );
}

function BranchConfirmation({
  confirmation,
  branch,
  busy,
  onCancel,
  onConfirm,
}: {
  confirmation: Confirmation;
  branch: Branch;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  return (
    <dialog ref={dialog} className="bottom-sheet test3-dialog" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <div className="sheet-header"><h2>{confirmation.kind === "shift" ? "Изменить начало смены?" : "Добавить отделение?"}</h2></div>
      <p><strong>{branch.name}</strong></p>
      <p>{confirmation.kind === "shift" ? `${String(confirmation.start).padStart(2, "0")}:00` : confirmation.name}</p>
      <p className="micro">Будет выполнена одна запись, затем состояние филиала будет перечитано.</p>
      <div className="sheet-actions">
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Отмена</button>
        <button type="button" disabled={busy} onClick={onConfirm}>{busy ? "Проверка…" : confirmation.kind === "shift" ? "Изменить смену" : "Добавить отделение"}</button>
      </div>
    </dialog>
  );
}
