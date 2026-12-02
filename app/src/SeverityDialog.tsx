import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { EntityError, entityError, type EntityService } from "./entities";
import type { Patient } from "./model";
import { SEVERITIES } from "./patientPresentation";

export function SeverityDialog({
  patient,
  service,
  onClose,
  onSaved,
  onExpire,
}: {
  patient: Patient;
  service: EntityService;
  onClose: () => void;
  onSaved: (receipt: { patients: Patient[]; patient: Patient }) => void;
  onExpire: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    sending = useRef(false),
    live = useRef(true);
  const [fresh, setFresh] = useState<Patient | null>(null),
    [value, setValue] = useState(patient.severity),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState(""),
    [reload, setReload] = useState(0);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      live.current = false;
      dialog.current?.close();
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    if (!service.read) {
      setLoading(false);
      setError("Изменение тяжести недоступно в этом источнике данных.");
      return () => controller.abort();
    }
    service
      .read(patient, controller.signal)
      .then((current) => {
        if (controller.signal.aborted) return;
        setFresh(current);
        setValue(current.severity);
        setBlocked(false);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        if (
          (cause instanceof ApiError && cause.kind === "Unauthorized") ||
          (cause instanceof EntityError &&
            cause.apiError?.kind === "Unauthorized")
        )
          onExpire();
        else setError(entityError(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [patient, reload, service]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!fresh || sending.current || blocked || value === fresh.severity) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      if (!service.setSeverity) throw new EntityError("Disabled");
      const receipt = await service.setSeverity(fresh, value);
      if (live.current) onSaved(receipt);
    } catch (cause) {
      if (!live.current) return;
      if (
        (cause instanceof ApiError && cause.kind === "Unauthorized") ||
        (cause instanceof EntityError && cause.apiError?.kind === "Unauthorized")
      )
        onExpire();
      else {
        setError(entityError(cause));
        if (cause instanceof EntityError && ["Conflict", "Unverified"].includes(cause.kind))
          setBlocked(true);
      }
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} className="bottom-sheet test3-dialog" aria-labelledby="severity-title" onCancel={(event) => { event.preventDefault(); if (!sending.current) onClose(); }}>
      <div className="sheet-header">
        <h2 id="severity-title">Тяжесть · {patient.name}</h2>
        <button type="button" className="icon-button" aria-label="Закрыть изменение тяжести" disabled={busy} onClick={onClose}>×</button>
      </div>
      <form onSubmit={submit}>
        <fieldset disabled={busy || blocked || loading}>
          <label>
            Уровень тяжести
            <select aria-label="Уровень тяжести" value={value} onChange={(event) => setValue(event.target.value)}>
              {Object.entries(SEVERITIES).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}
            </select>
          </label>
        </fieldset>
        {loading && <p role="status">Чтение текущего значения…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {blocked && <button type="button" className="secondary full" onClick={() => setReload((v) => v + 1)}>Перечитать значение</button>}
        <div className="sheet-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>Отмена</button>
          <button type="submit" disabled={busy || blocked || loading || !fresh || value === fresh.severity}>{busy ? "Проверка…" : "Сохранить тяжесть"}</button>
        </div>
      </form>
    </dialog>
  );
}
