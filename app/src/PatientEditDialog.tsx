import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { GENDERS, HOSPITALS } from "./patientCreation";
import type { Patient } from "./model";
import {
  editDraft,
  operationError,
  OperationError,
  type OperationsService,
  type PatientEditDraft,
} from "./operations";
import { ErrorBox, Loader } from "./ui";

export function PatientEditDialog({
  patient,
  service,
  onClose,
  onSaved,
  onExpire,
}: {
  patient: Patient;
  service: OperationsService;
  onClose: () => void;
  onSaved: (receipt: { patient: Patient; patients: Patient[] }) => void;
  onExpire: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    live = useRef(true),
    sending = useRef(false);
  const [fresh, setFresh] = useState<Patient | null>(null),
    [draft, setDraft] = useState<PatientEditDraft | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      live.current = false;
      dialog.current?.close();
      previous?.focus();
    };
  }, []);
  async function load() {
    setLoading(true);
    setBlocked(false);
    setError("");
    try {
      const current = await service.freshPatient(patient);
      const values = editDraft(current);
      if (!current.editable || !values)
        throw new OperationError("Unavailable");
      if (live.current) {
        setFresh(current);
        setDraft(values);
      }
    } catch (reason) {
      if (!live.current) return;
      if (reason instanceof ApiError && reason.kind === "Unauthorized") onExpire();
      else setError(operationError(reason));
    } finally {
      if (live.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const set = (key: keyof PatientEditDraft, value: string) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current || !fresh?.editable || !draft || blocked) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const receipt = await service.updatePatient(fresh, fresh.editable, draft);
      if (live.current) onSaved(receipt);
    } catch (reason) {
      if (!live.current) return;
      if (
        (reason instanceof ApiError && reason.kind === "Unauthorized") ||
        (reason instanceof OperationError && reason.apiError?.kind === "Unauthorized")
      ) onExpire();
      else {
        setError(operationError(reason));
        if (reason instanceof OperationError && ["Conflict", "Unverified"].includes(reason.kind))
          setBlocked(true);
      }
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
  }
  const input = (
    key: keyof PatientEditDraft,
    label: string,
    required = false,
    type = "text",
    wide = false,
  ) => (
    <label className={wide ? "wide" : ""} key={key}>
      {label}
      <input
        aria-label={label}
        type={type}
        required={required}
        value={draft?.[key] ?? ""}
        onChange={(event) => set(key, event.target.value)}
      />
    </label>
  );
  const choice = (key: keyof PatientEditDraft, label: string, values: Record<string, string>) => (
    <label key={key}>
      {label}
      <select required aria-label={label} value={draft?.[key] ?? ""} onChange={(event) => set(key, event.target.value)}>
        {Object.entries(values).map(([value, title]) => <option value={value} key={value}>{title}</option>)}
      </select>
    </label>
  );
  return (
    <dialog
      ref={dialog}
      className="bottom-sheet test3-dialog patient-ops-dialog"
      aria-labelledby="patient-edit-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!sending.current) onClose();
      }}
    >
      <div className="sheet-handle" />
      <div className="sheet-header">
        <h2 id="patient-edit-title">Личные данные · {patient.name}</h2>
        <button type="button" className="icon-button" aria-label="Закрыть редактирование" disabled={busy} onClick={onClose}>×</button>
      </div>
      <p className="micro">Перед сохранением данные будут перечитаны. Фотография в этот запрос не входит.</p>
      {loading ? <Loader text="Загрузка актуальной карточки…" /> : draft && fresh?.editable ? (
        <form onSubmit={submit}>
          <fieldset disabled={busy || blocked}>
            <div className="patient-create-grid">
              {input("name", "Кличка", true)}
              {input("number", "Номер карты")}
              {input("species", "Вид животного", true)}
              {input("breed", "Порода", true)}
              {choice("gender", "Пол", GENDERS)}
              {choice("castrated", "Кастрация / стерилизация", { yes: "Да", no: "Нет" })}
              {input("weight", "Масса, кг", true)}
              {input("years", "Возраст: годы", true, "number")}
              {input("months", "Возраст: месяцы", true, "number")}
              {input("days", "Возраст: дни", true, "number")}
              {input("cage", "Номер клетки")}
              {choice("hospital", "Тип стационара", HOSPITALS)}
              {input("email", "Email владельца", false, "email", true)}
              <label className="wide">
                Диагнозы · по одному в строке
                <textarea required aria-label="Диагнозы" value={draft.diagnoses} onChange={(event) => set("diagnoses", event.target.value)} />
              </label>
              {input("allergies", "Аллергические реакции", false, "text", true)}
            </div>
          </fieldset>
          {error && <ErrorBox message={error} />}
          {blocked && <button type="button" className="secondary full" disabled={busy} onClick={() => void load()}>Перечитать данные</button>}
          <div className="sheet-actions">
            <button type="button" className="secondary" disabled={busy} onClick={onClose}>Отмена</button>
            <button type="submit" disabled={busy || blocked}>{busy ? "Проверка и сохранение…" : "Сохранить"}</button>
          </div>
        </form>
      ) : null}
      {!loading && error && !draft && <><ErrorBox message={error} /><button type="button" className="secondary full" onClick={() => void load()}>Повторить чтение</button></>}
    </dialog>
  );
}
