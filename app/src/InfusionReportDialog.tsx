import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import type { Patient, Sheet } from "./model";
import { OperationError, operationError, type InfusionReport, type OperationsService } from "./operations";
import { dayKey, formatStamp, formatTime, zonedStart } from "./time";

const localValue = (at: number, zone: string) => `${dayKey(at, zone)}T${formatTime(at, zone)}`;
const parseLocal = (value: string, zone: string) => {
  const match = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)$/.exec(value);
  return match ? zonedStart(match[1], match[2], zone) : null;
};

export function InfusionReportDialog({
  patient,
  sheet,
  zone,
  service,
  onClose,
  onExpire,
}: {
  patient: Patient;
  sheet: Sheet;
  zone: string;
  service: OperationsService;
  onClose: () => void;
  onExpire: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    controller = useRef(new AbortController()),
    live = useRef(true);
  const [start, setStart] = useState(() => localValue(sheet.start, zone)),
    [end, setEnd] = useState(() => localValue(sheet.end, zone)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [report, setReport] = useState<InfusionReport | null>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      live.current = false;
      controller.current.abort();
      dialog.current?.close();
      previous?.focus();
    };
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const from = parseLocal(start, zone), to = parseLocal(end, zone);
    if (from === null || to === null || from >= to) {
      setError("Укажите непустой корректный период: начало должно быть раньше конца. Неоднозначные часы DST не принимаются.");
      return;
    }
    setBusy(true);
    setError("");
    setReport(null);
    try {
      const value = await service.report(patient, from, to, controller.current.signal);
      if (live.current) setReport(value);
    } catch (reason) {
      if (!live.current) return;
      if (
        (reason instanceof ApiError && reason.kind === "Unauthorized") ||
        (reason instanceof OperationError && reason.apiError?.kind === "Unauthorized")
      ) onExpire();
      else setError(operationError(reason));
    } finally {
      if (live.current) setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} className="bottom-sheet test3-dialog report-dialog" aria-labelledby="infusion-report-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="sheet-handle" />
      <div className="sheet-header">
        <h2 id="infusion-report-title">ООИТ · объём инфузии</h2>
        <button type="button" className="icon-button" aria-label="Закрыть отчёт" disabled={busy} onClick={onClose}>×</button>
      </div>
      <p className="micro">{patient.name} · часовой пояс {zone}. Локальные границы сериализуются только после проверки DST.</p>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="patient-create-grid">
          <label>С<input aria-label="Начало отчёта" required type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} /></label>
          <label>По<input aria-label="Конец отчёта" required type="datetime-local" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        {report && (
          <section className="report-result" role="status">
            <h3>{report.total.toLocaleString("ru-RU")} {report.units}</h3>
            <p>Фактический диапазон: {formatStamp(report.start, zone)} → {formatStamp(report.end, zone)}</p>
            <p className="micro">Сформировано: {formatStamp(report.created, zone)}</p>
          </section>
        )}
        <div className="sheet-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>Закрыть</button>
          <button type="submit" disabled={busy}>{busy ? "Формирование…" : "Сформировать"}</button>
        </div>
      </form>
    </dialog>
  );
}
