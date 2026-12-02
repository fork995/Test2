import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "./api";
import type { Patient } from "./model";
import {
  reportError,
  type InfusionReportApi,
  type InfusionVolumeReport,
} from "./reportApi";
import { dayKey, formatStamp, formatTime, zonedStart } from "./time";

function localValue(at: number, zone: string) {
  return `${dayKey(at, zone)}T${formatTime(at, zone)}`;
}

export function InfusionVolumeDialog({
  patient,
  zone,
  api,
  onClose,
  onExpire,
}: {
  patient: Patient;
  zone: string;
  api: InfusionReportApi;
  onClose: () => void;
  onExpire: () => void;
}) {
  const sheets = useMemo(
      () => [...patient.sheets].sort((a, b) => a.start - b.start),
      [patient],
    ),
    current =
      sheets.find((sheet) => Date.now() >= sheet.start && Date.now() < sheet.end) ??
      sheets.at(-1),
    fallbackEnd = current?.end ?? Date.now(),
    fallbackStart = current?.start ?? fallbackEnd - 24 * 60 * 60 * 1000;
  const dialog = useRef<HTMLDialogElement>(null),
    running = useRef<AbortController | null>(null);
  const [start, setStart] = useState(() => localValue(fallbackStart, zone)),
    [end, setEnd] = useState(() => localValue(fallbackEnd, zone)),
    [report, setReport] = useState<InfusionVolumeReport | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      running.current?.abort();
      dialog.current?.close();
      previous?.focus();
    };
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (running.current) return;
    const from = zonedStart(start.slice(0, 10), start.slice(11, 16), zone),
      to = zonedStart(end.slice(0, 10), end.slice(11, 16), zone);
    if (from === null || to === null) {
      setError("Выбранное локальное время не существует или неоднозначно из-за перехода DST.");
      return;
    }
    if (from >= to) {
      setError("Конец периода должен быть позже начала.");
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError("");
    setReport(null);
    try {
      const value = await api.infusionVolume(
        patient.cardId,
        new Date(from).toISOString(),
        new Date(to).toISOString(),
        controller.signal,
      );
      if (!controller.signal.aborted) setReport(value);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && cause.kind === "Unauthorized")
        onExpire();
      else setError(reportError(cause));
    } finally {
      if (running.current === controller) running.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} className="bottom-sheet test3-dialog" aria-labelledby="infusion-report-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="sheet-header">
        <h2 id="infusion-report-title">ООИТ · объём инфузии</h2>
        <button type="button" className="icon-button" aria-label="Закрыть отчёт ООИТ" disabled={busy} onClick={onClose}>×</button>
      </div>
      <p className="micro">{patient.name} · границы вводятся в {zone} и сериализуются без сдвига локального времени.</p>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>Начало периода<input type="datetime-local" required aria-label="Начало периода отчёта" value={start} onChange={(event) => setStart(event.target.value)} /></label>
          <label>Конец периода<input type="datetime-local" required aria-label="Конец периода отчёта" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
        </fieldset>
        {busy && <p role="status">Формирование отчёта…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {report && (
          <section className="panel report-result" aria-label="Результат отчёта ООИТ">
            <h3>{report.total.toLocaleString("ru-RU")} {report.units}</h3>
            <p>Фактический диапазон: {formatStamp(report.start, zone)} → {formatStamp(report.end, zone)}</p>
            <p className="micro">Сформировано: {formatStamp(report.creationDate, zone)}</p>
          </section>
        )}
        <div className="sheet-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onClose}>Закрыть</button>
          <button type="submit" disabled={busy}>{busy ? "Запрос…" : "Сформировать"}</button>
        </div>
      </form>
    </dialog>
  );
}
