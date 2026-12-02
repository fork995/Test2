import { useEffect, useMemo, useState } from "react";
import { ApiError } from "./api";
import type { Patient } from "./model";
import { OperationError, operationError, type OperationsService } from "./operations";
import { formatStamp } from "./time";
import { InfusionReportDialog } from "./InfusionReportDialog";

type Confirm = "create" | "lock" | "delete" | null;

export function TreatmentSheetPanel({
  patient,
  zone,
  service,
  enabled,
  onSaved,
  onExpire,
}: {
  patient: Patient;
  zone: string;
  service: OperationsService;
  enabled: boolean;
  onSaved: (receipt: { patient: Patient; patients: Patient[] }) => void;
  onExpire: () => void;
}) {
  const [selectedId, setSelectedId] = useState(() => patient.sheets.at(-1)?.id ?? ""),
    [confirm, setConfirm] = useState<Confirm>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [report, setReport] = useState(false);
  useEffect(() => {
    if (!patient.sheets.some((sheet) => sheet.id === selectedId))
      setSelectedId(patient.sheets.at(-1)?.id ?? "");
  }, [patient.sheets, selectedId]);
  const selected = useMemo(() => patient.sheets.find((sheet) => sheet.id === selectedId) ?? patient.sheets.at(-1), [patient.sheets, selectedId]);
  const index = selected ? patient.sheets.findIndex((sheet) => sheet.id === selected.id) : -1;
  const next = patient.sheets.at(-1);
  const nextPeriod = next
    ? `${formatStamp(next.start, zone)} → ${formatStamp(next.end, zone)} + 1 календарный день`
    : "не определён";
  async function act() {
    if (!confirm || busy || (confirm !== "create" && !selected)) return;
    setBusy(true);
    setError("");
    try {
      const receipt = confirm === "create"
        ? await service.createSheet(patient, zone)
        : confirm === "lock"
          ? await service.lockSheet(patient, selected!)
          : await service.deleteSheet(patient, selected!);
      onSaved(receipt);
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
  const description = selected
    ? `Лист ${index + 1} из ${patient.sheets.length}: ${formatStamp(selected.start, zone)} → ${formatStamp(selected.end, zone)}`
    : "Лист не выбран";
  return (
    <section className="panel treatment-sheets" aria-label="Листы лечения">
      <div className="section-title"><h2>Листы лечения</h2><span>{patient.sheets.length}</span></div>
      {patient.sheets.length ? (
        <label>
          Выбранный лист
          <select aria-label="Лист лечения" value={selected?.id ?? ""} disabled={busy} onChange={(event) => { setSelectedId(event.target.value); setConfirm(null); setError(""); }}>
            {patient.sheets.map((sheet, position) => (
              <option value={sheet.id} key={sheet.id}>
                № {position + 1} · {formatStamp(sheet.start, zone)} — {formatStamp(sheet.end, zone)} · {sheet.locked === true ? "заблокирован" : sheet.locked === false ? "открыт" : "статус неизвестен"}
              </option>
            ))}
          </select>
        </label>
      ) : <p className="notice">Сервер не вернул ни одного подтверждённого листа.</p>}
      {selected && <p className="micro">{description} · {selected.locked === true ? "заблокирован" : selected.locked === false ? "открыт" : "блокировка неизвестна"}</p>}
      <div className="entity-actions">
        <button type="button" className="secondary small" disabled={!enabled || busy || !patient.sheets.length} onClick={() => setConfirm("create")}>+ Новый лист</button>
        <button type="button" className="secondary small" disabled={!enabled || busy || !selected || selected.locked !== false || (index > 0 && patient.sheets[index - 1].locked !== true)} onClick={() => setConfirm("lock")}>Заблокировать</button>
        <button type="button" className="quiet small danger-text" disabled={!enabled || busy || !selected || selected.locked !== false || index !== patient.sheets.length - 1 || patient.sheets.length < 2} onClick={() => setConfirm("delete")}>Удалить лист</button>
        <button type="button" className="secondary small" disabled={busy || !selected} onClick={() => setReport(true)}>Отчёт ООИТ</button>
      </div>
      {confirm && (
        <div className={confirm === "delete" ? "danger-confirm" : "notice"} role="status">
          <b>{confirm === "create" ? "Подтвердите создание" : confirm === "lock" ? "Подтвердите блокировку" : "Подтвердите опасное действие"}</b>
          <p>
            {confirm === "create"
              ? `Будет создан новый лист на период, соответствующий следующему календарному дню после: ${nextPeriod}. Перед POST карта будет перечитана.`
              : confirm === "lock"
                ? `${description}. После блокировки результаты этого листа изменять нельзя; разблокировка не поддерживается.`
                : `${description}. Удаление разрешится только для последнего открытого листа, если повторное чтение подтвердит отсутствие назначений и результатов.`}
          </p>
          <div className="entity-actions">
            <button type="button" disabled={busy} onClick={() => void act()}>{busy ? "Проверка…" : confirm === "delete" ? "Проверить и удалить" : "Подтвердить"}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setConfirm(null)}>Отмена</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {report && selected && <InfusionReportDialog patient={patient} sheet={selected} zone={zone} service={service} onClose={() => setReport(false)} onExpire={onExpire} />}
    </section>
  );
}
