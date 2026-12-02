import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { EntityError, entityError, type EntityService } from "./entities";
import type { Branch, Patient } from "./model";
import {
  GENDERS,
  HOSPITALS,
  type PatientDraft,
} from "./patientCreation";
import {
  buildPatientUpdate,
  patientDraft,
} from "./patientEditing";

export function PatientEditDialog({
  patient,
  branch,
  zone,
  service,
  onClose,
  onSaved,
  onExpire,
}: {
  patient: Patient;
  branch: Branch;
  zone: string;
  service: EntityService;
  onClose: () => void;
  onSaved: (receipt: { patients: Patient[]; patient: Patient }) => void;
  onExpire: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    sending = useRef(false),
    live = useRef(true);
  const [fresh, setFresh] = useState<Patient | null>(null),
    [draft, setDraft] = useState<PatientDraft | null>(null),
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
      setError("Редактирование пациента недоступно в этом источнике данных.");
      return () => controller.abort();
    }
    service
      .read(patient, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setFresh(value);
        setDraft(patientDraft(value, zone));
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
  }, [patient, reload, service, zone]);
  const set = (key: keyof PatientDraft, value: string) =>
    setDraft((old) => (old ? { ...old, [key]: value } : old));
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!fresh || !draft || sending.current || blocked) return;
    try {
      buildPatientUpdate(fresh, draft);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Проверьте поля формы.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      if (!service.update) throw new EntityError("Disabled");
      const receipt = await service.update(fresh, draft);
      if (live.current) onSaved(receipt);
    } catch (cause) {
      if (!live.current) return;
      if (
        (cause instanceof ApiError && cause.kind === "Unauthorized") ||
        (cause instanceof EntityError &&
          cause.apiError?.kind === "Unauthorized")
      )
        onExpire();
      else {
        setError(entityError(cause));
        if (
          cause instanceof EntityError &&
          ["Conflict", "Unverified"].includes(cause.kind)
        )
          setBlocked(true);
      }
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
  }
  const input = (
    key: keyof PatientDraft,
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
  const choice = (
    key: keyof PatientDraft,
    label: string,
    values: Record<string, string>,
  ) => (
    <label key={key}>
      {label}
      <select
        aria-label={label}
        required
        value={draft?.[key] ?? ""}
        onChange={(event) => set(key, event.target.value)}
      >
        <option value="" disabled>
          Выберите
        </option>
        {Object.entries(values).map(([value, text]) => (
          <option value={value} key={value}>
            {text}
          </option>
        ))}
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
      <div className="sheet-header">
        <h2 id="patient-edit-title">Личные данные · {patient.name}</h2>
        <button
          className="icon-button"
          type="button"
          aria-label="Закрыть редактирование пациента"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <p className="micro">
        {branch.name}. Перед записью карта будет перечитана. Фотография этим
        действием не отправляется.
      </p>
      {loading && <p role="status">Загрузка актуальных данных…</p>}
      {draft && (
        <form onSubmit={submit}>
          <fieldset disabled={busy || blocked}>
            <div className="patient-create-grid">
              {input("name", "Кличка", true)}
              {input("cardNumber", "Номер карты")}
              {input("species", "Вид животного", true)}
              {input("breed", "Порода", true)}
              {choice("gender", "Пол", GENDERS)}
              {choice("castrated", "Кастрация / стерилизация", {
                yes: "Да",
                no: "Нет",
              })}
              {input("weight", "Масса, кг", true)}
              {input("years", "Возраст: годы", true, "number")}
              {input("months", "Возраст: месяцы", true, "number")}
              {input("days", "Возраст: дни", true, "number")}
              {input("cage", "Номер клетки")}
              {choice("hospital", "Тип стационара", HOSPITALS)}
              {input("surname", "Фамилия владельца", true)}
              {input("firstName", "Имя владельца", true)}
              {input("patronymic", "Отчество владельца")}
              {input("email", "Email владельца", false, "email")}
              <label className="wide">
                Диагнозы · по одному в строке
                <textarea
                  required
                  aria-label="Диагнозы"
                  value={draft.diagnoses}
                  onChange={(event) => set("diagnoses", event.target.value)}
                />
              </label>
              {input("allergies", "Аллергии", false, "text", true)}
            </div>
          </fieldset>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {blocked && (
            <button
              type="button"
              className="secondary full"
              disabled={busy}
              onClick={() => setReload((value) => value + 1)}
            >
              Перечитать данные
            </button>
          )}
          <div className="sheet-actions">
            <button type="button" className="secondary" disabled={busy} onClick={onClose}>
              Отмена
            </button>
            <button type="submit" disabled={busy || blocked || loading}>
              {busy ? "Проверка сохранения…" : "Сохранить"}
            </button>
          </div>
        </form>
      )}
      {!draft && error && (
        <>
          <p className="error" role="alert">{error}</p>
          <button type="button" className="secondary full" onClick={() => setReload((v) => v + 1)}>
            Повторить чтение
          </button>
        </>
      )}
    </dialog>
  );
}
