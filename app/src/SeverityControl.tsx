import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import type { Patient } from "./model";
import { OperationError, operationError, type OperationsService } from "./operations";
import { SEVERITIES, SeverityBadge } from "./patientPresentation";

export function SeverityControl({
  patient,
  service,
  enabled,
  onSaved,
  onExpire,
}: {
  patient: Patient;
  service: OperationsService;
  enabled: boolean;
  onSaved: (receipt: { patient: Patient; patients: Patient[] }) => void;
  onExpire: () => void;
}) {
  const [value, setValue] = useState(patient.severity),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const sending = useRef(false);
  useEffect(() => setValue(patient.severity), [patient.id, patient.severity]);
  async function save() {
    if (sending.current || value === patient.severity) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      onSaved(await service.setSeverity(patient, patient.severity, value));
    } catch (reason) {
      setValue(patient.severity);
      if (
        (reason instanceof ApiError && reason.kind === "Unauthorized") ||
        (reason instanceof OperationError && reason.apiError?.kind === "Unauthorized")
      ) onExpire();
      else setError(operationError(reason));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="panel patient-severity-control" aria-label="Тяжесть пациента">
      <div>
        <h2>Тяжесть состояния</h2>
        <SeverityBadge value={patient.severity} />
      </div>
      <label>
        Новое значение
        <select aria-label="Новая тяжесть" value={value} disabled={!enabled || busy} onChange={(event) => setValue(event.target.value)}>
          {Object.entries(SEVERITIES).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}
        </select>
      </label>
      <button className="secondary small" type="button" disabled={!enabled || busy || value === patient.severity} onClick={() => void save()}>
        {busy ? "Проверка…" : "Подтвердить тяжесть"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
