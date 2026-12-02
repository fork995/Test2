import { useEffect, useState } from "react";
import { ApiError } from "./api";
import type { Branch } from "./model";
import { OperationError, operationError, type OperationsService } from "./operations";

function startHour(value: string) {
  const match = /^(\d{1,2})(?::00(?::00)?)?$/.exec(value);
  return match && Number(match[1]) <= 23 ? Number(match[1]) : 0;
}

export function BranchSettings({
  branch,
  service,
  enabled,
  onSaved,
  onExpire,
}: {
  branch: Branch;
  service: OperationsService;
  enabled: boolean;
  onSaved: (branches: Branch[]) => void;
  onExpire: () => void;
}) {
  const [hour, setHour] = useState(() => startHour(branch.workShiftStart)),
    [department, setDepartment] = useState(""),
    [confirm, setConfirm] = useState<"shift" | "department" | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  useEffect(() => setHour(startHour(branch.workShiftStart)), [branch.id, branch.workShiftStart]);
  async function save() {
    if (!confirm || busy) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const branches = confirm === "shift"
        ? await service.setWorkShiftStart(branch, hour)
        : await service.addDepartment(branch, department);
      onSaved(branches);
      setSuccess(confirm === "shift" ? "Начало смены подтверждено сервером." : "Отделение добавлено и подтверждено повторным чтением.");
      if (confirm === "department") setDepartment("");
      setConfirm(null);
    } catch (reason) {
      if (
        (reason instanceof ApiError && reason.kind === "Unauthorized") ||
        (reason instanceof OperationError && reason.apiError?.kind === "Unauthorized")
      ) onExpire();
      else setError(operationError(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel branch-settings">
      <h2>Базовые настройки филиала</h2>
      <p className="micro">{branch.name}. Только начало смены и добавление отделения — подтверждённые операции.</p>
      <label>
        Начало рабочей смены, полный час
        <input aria-label="Серверное начало смены" type="number" min="0" max="23" step="1" value={hour} disabled={!enabled || busy} onChange={(event) => { setHour(Number(event.target.value)); setConfirm(null); }} />
      </label>
      <p className="micro">Сейчас на сервере: {String(startHour(branch.workShiftStart)).padStart(2, "0")}:00. Выбрано: {String(hour).padStart(2, "0")}:00.</p>
      <button type="button" className="secondary small" disabled={!enabled || busy || !Number.isInteger(hour) || hour < 0 || hour > 23 || hour === startHour(branch.workShiftStart)} onClick={() => setConfirm("shift")}>Изменить начало смены</button>
      <hr />
      <label>
        Название нового отделения
        <input aria-label="Название нового отделения" maxLength={256} value={department} disabled={!enabled || busy} onChange={(event) => { setDepartment(event.target.value); setConfirm(null); }} />
      </label>
      <button type="button" className="secondary small" disabled={!enabled || busy || !department.trim()} onClick={() => setConfirm("department")}>Добавить отделение</button>
      {confirm && (
        <div className="notice" role="status">
          <p>{confirm === "shift" ? `Подтвердите начало смены ${String(hour).padStart(2, "0")}:00 для филиала «${branch.name}».` : `Подтвердите создание отделения «${department.trim()}» в филиале «${branch.name}».`}</p>
          <div className="entity-actions">
            <button type="button" disabled={busy} onClick={() => void save()}>{busy ? "Проверка…" : "Подтвердить"}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setConfirm(null)}>Отмена</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {success && <p className="success" role="status">{success}</p>}
    </section>
  );
}
