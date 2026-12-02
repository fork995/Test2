import { CONTINUING_LOSSES_REFERENCE } from "./solutionReferences";
import { PrescriptionAutocomplete } from "./PrescriptionAutocomplete";
import { CATEGORIES, LABELS } from "./model";
import {
  nameHints,
  concentrationHints,
  CONCENTRATION_HINTS as CONCENTRATION_HINTS_FOR_NOTICE,
} from "./prescriptionNames";
import { maintenanceVolume, solutionRate } from "./solution";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { obj, type Patient, type Chain } from "./model";
import { dayKey, formatTime, formatStamp, zonedStart, HOUR } from "./time";
import { hourStart } from "./hourlySummary";
import {
  clinicalNumeric,
  medicationCalculation,
  calculatedText,
} from "./medication";
import { RESULT_COLORS } from "./resultColors";
import {
  CONCENTRATION_SUBSTANCES,
  CONCENTRATION_VOLUMES,
  DOSAGE_VOLUMES,
  PRESCRIPTION_TIMES,
  PRESCRIPTION_ROUTES,
  ROUTES_BY_VOLUME,
  SOLVENT_NAMES,
  dosageSubstances,
} from "./prescriptionCatalog";
import {
  PrescriptionError,
  prescriptionError,
  draftProblem,
  deletionProblem,
  earliestRevisionEnd,
  type PrescriptionAction,
  type PrescriptionDraft,
  type PrescriptionService,
  type PrescriptionReceipt,
  type PrescriptionType,
} from "./prescriptions";
export function PrescriptionDialog({
  patient,
  chain,
  initialType,
  action = "create",
  zone,
  service,
  onClose,
  onSaved,
  onSnapshot,
  onExpire,
}: {
  patient: Patient;
  chain?: Chain;
  initialType?: PrescriptionType;
  action?: "create" | PrescriptionAction;
  zone: string;
  service: PrescriptionService;
  onClose: () => void;
  onSaved: (r: PrescriptionReceipt) => void;
  onSnapshot: (chains: Chain[]) => void;
  onExpire: () => void;
}) {
  const last = chain?.elements.at(-1),
    s = obj(last?.specifics),
    dose = obj(s.dosage),
    du = obj(dose.units),
    con = obj(s.concentration),
    cu = obj(con.units);
  const [type, setType] = useState<PrescriptionType>(
    (CATEGORIES.includes(chain?.type as PrescriptionType)
      ? (chain!.type as PrescriptionType)
      : initialType) ?? "MEDICATION",
  );
  const [name, setName] = useState(chain?.name ?? ""),
    [instruction, setInstruction] = useState(last?.instruction ?? ""),
    [color, setColor] = useState(last ? last.color : "yellow");
  const [periodKind, setPeriodKind] = useState(
      last && action !== "activate"
        ? last.periodicity == null
          ? "manual"
          : last.periodicity === 0
            ? "once"
            : "periodic"
        : "",
    ),
    [period, setPeriod] = useState(String(last?.periodicity ?? ""));
  const [time, setTime] = useState(() => {
    const n =
      action === "adjustEnd" && last?.end != null
        ? last.end
        : action === "create"
        ? hourStart(Date.now(), zone)
        : Math.max(
            hourStart(Date.now(), zone) + HOUR,
            last ? (earliestRevisionEnd(last, zone) ?? 0) : 0,
            action === "resume" ? (last?.end ?? 0) : 0,
          );
    return `${dayKey(n, zone)}T${formatTime(n, zone)}`;
  });
  const [dv, setDv] = useState(String(dose.value ?? "")),
    [ds, setDs] = useState(String(du.substance ?? "MILLIGRAM")),
    [dd, setDd] = useState(String(du.volume ?? "KILOGRAM")),
    [dt, setDt] = useState(String(du.time ?? ""));
  const [cv, setCv] = useState(String(con.value ?? "")),
    [cs, setCs] = useState(String(cu.substance ?? "MILLIGRAM")),
    [cd, setCd] = useState(String(cu.volume ?? "MILLILITRE")),
    [route, setRoute] = useState(String(s.route ?? "")),
    [weight, setWeight] = useState(
      String(s.weightKg ?? (action === "create" ? patient.weight : "")),
    );
  const [solventName, setSolventName] = useState(
      String(obj(s.solvent).name ?? SOLVENT_NAMES[1]),
    ),
    [extraName, setExtraName] = useState(
      String(obj(s.supplementarySolvent).name ?? SOLVENT_NAMES[1]),
    );
  const [viewMode, setViewMode] = useState(String(s.viewMode ?? "DOSAGE")),
    [extra, setExtra] = useState(
      String(obj(s.supplementarySolvent).volume ?? ""),
    ),
    [prepared, setPrepared] = useState(String(obj(s.solvent).volume ?? "")),
    [cri, setCri] = useState(!!du.time),
    [planned, setPlanned] = useState(last && action !== "activate" ? last.periodicity != null : true),
    [scarceMode, setScarceMode] = useState("rate"),
    [infusionRate, setInfusionRate] = useState(""),
    [dehydration, setDehydration] = useState(""),
    [fraction, setFraction] = useState("50"),
    [duration, setDuration] = useState(""),
    [maintenance, setMaintenance] = useState(false),
    [losses, setLosses] = useState("");
  useEffect(() => {
    if (!clinicalNumeric(dv)) setDs(cs);
    else if (ds && !Object.hasOwn(dosageSubstances(route, cs), ds)) setDs("");
  }, [cs, route, dv, ds]);
  useEffect(() => {
    if (route && !ROUTES_BY_VOLUME[cd]?.includes(route)) {
      setRoute("");
      setCri(false);
      setDt("");
    }
  }, [cd, route]);
  const previousSchedule = useRef({ kind: periodKind, period });
  const [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [canRecover, setCanRecover] = useState(false),
    [confirmHistory, setConfirmHistory] = useState(false),
    [error, setError] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    sending = useRef(false),
    live = useRef(true);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      live.current = false;
      dialog.current?.close();
      previous?.focus();
    };
  }, []);
  const editing = action === "create" || action === "revise" || action === "activate" || action === "resume",
    deleting = action === "deleteChain" || action === "deleteRevision";
  const deletesHistory = action === "deleteChain" && !!chain?.elements.some(r => r.results.length > 0);
  const at = zonedStart(time.slice(0, 10), time.slice(11, 16), zone);
  const { weightKg: _oldWeight, ...unchangedSpecifics } = s;
  const specifics = {
    ...unchangedSpecifics,
    concentration: {
      value: clinicalNumeric(cv),
      units: { substance: cs, volume: cd },
    },
    dosage: {
      value: clinicalNumeric(dv),
      units: { substance: ds, volume: dd, ...(cri && dt ? { time: dt } : {}) },
    },
    route,
    ...(weight.trim() ? { weightKg: clinicalNumeric(weight) } : {}),
    viewMode,
    supplementarySolvent: extra.trim()
      ? { name: extraName, volume: clinicalNumeric(extra) }
      : null,
    ...(cd === "VIAL" && prepared.trim()
      ? { solvent: { name: solventName, volume: clinicalNumeric(prepared) } }
      : {}),
  };
  const solutionSpecifics = {
    weightKg: clinicalNumeric(weight),
    maintenance,
    ...(scarceMode === "rate" && infusionRate.trim()
      ? { scarce: { value: clinicalNumeric(infusionRate) } }
      : {}),
    ...(scarceMode === "dehydration"
      ? {
          scarce: {
            dehydration: clinicalNumeric(dehydration),
            initial: {
              volumePercentage: clinicalNumeric(fraction),
              durationHours: clinicalNumeric(duration),
            },
          },
        }
      : {}),
    ...(losses.trim()
      ? { continuingLosses: { ratePerWeight: clinicalNumeric(losses) } }
      : {}),
  };
  const parsedMaintenanceWeight = clinicalNumeric(weight);
  const maintenanceCalculation = parsedMaintenanceWeight === null
    ? null
    : maintenanceVolume(parsedMaintenanceWeight);
  const draft: PrescriptionDraft = {
    name,
    type,
    start: at === null ? "" : new Date(at).toISOString(),
    periodicity:
      (type === "ACTIVITY" && !planned) || periodKind === "manual"
        ? null
        : periodKind === "once"
          ? 0
          : (clinicalNumeric(period) ?? NaN),
    color,
    instruction,
    ...(type === "MEDICATION"
      ? { specifics }
      : type === "SOLUTION"
        ? { specifics: solutionSpecifics }
        : {}),
    zone,
  };
  const minimum = action === "resume" ? (last?.end ?? null) : last ? earliestRevisionEnd(last, zone) : null;
  const boundaryProblem =
    chain && action !== "activate" &&
    !deleting &&
    (at === null ||
      minimum === null ||
      at < minimum ||
      at !== hourStart(at, zone))
      ? "Выберите начало часа не ранее границы, указанной ниже."
      : null;
  const problem =
    deleting && chain
      ? deletionProblem(chain, action === "deleteRevision", action === "deleteChain")
      : at === null
        ? "Проверьте дату и время в выбранном часовом поясе."
        : boundaryProblem
          ? boundaryProblem
          : editing
            ? periodKind === "" && !(type === "ACTIVITY" && !planned)
              ? "Выберите режим расписания."
              : periodKind === "periodic" &&
                  !(
                    Number.isFinite(draft.periodicity) && draft.periodicity! > 0
                  )
                ? "Интервал должен быть больше нуля."
                : draftProblem(draft, last?.color)
            : null;
  const calc =
    type === "MEDICATION" && editing ? medicationCalculation(specifics) : null;
  const title =
    action === "create"
      ? "Новое назначение"
      : action === "activate"
        ? `Активировать ${chain?.name ?? ""}`
      : action === "resume"
        ? `Возобновить ${chain?.name ?? ""}`
      : action === "revise"
        ? `Корректировать ${chain?.name ?? ""}`
        : action === "adjustEnd"
          ? `Изменить дату прекращения ${chain?.name ?? ""}`
        : action === "finish"
          ? "Завершить действие"
          : action === "deleteRevision"
            ? "Удалить последнюю редакцию"
            : "Удалить назначение";
  function select(
    label: string,
    value: string,
    set: (v: string) => void,
    options: Readonly<Record<string, string>>,
    optional = false,
  ) {
    return (
      <label>
        {label}
        <select
          aria-label={label}
          value={value}
          onChange={(e) => set(e.target.value)}
          required={!optional}
        >
          <option value="">
            {optional ? "Без единиц времени" : "Выберите"}
          </option>
          {value && !Object.hasOwn(options, value) && (
            <option value={value} disabled>
              Неизвестное значение: {value}
            </option>
          )}
          {Object.entries(options).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function number(
    label: string,
    value: string,
    set: (v: string) => void,
    required = true,
  ) {
    return (
      <label>
        {label}
        <input
          aria-label={label}
          inputMode="decimal"
          value={value}
          onChange={(e) => set(e.target.value)}
          required={required}
          autoComplete="off"
        />
      </label>
    );
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current || blocked || problem) return;
    if (confirmed && deletesHistory && !confirmHistory) return;
    if (action !== "create" && !confirmed) {
      setConfirmed(true);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const receipt =
        action === "create"
          ? await service.create(patient, draft)
          : action === "activate"
            ? await service.activate(patient, chain!, draft)
          : action === "resume"
            ? await service.resume(patient, chain!, draft)
          : action === "revise"
            ? await service.revise(patient, chain!, draft)
            : action === "finish"
              ? await service.finish(
                  patient,
                  chain!,
                  new Date(at!).toISOString(),
                  zone,
                )
              : action === "adjustEnd"
                ? await service.adjustEnd(patient, chain!, new Date(at!).toISOString(), zone)
              : action === "deleteRevision"
                ? await service.deleteRevision(patient, chain!)
                : await service.deleteChain(patient, chain!, confirmHistory);
      if (live.current) onSaved(receipt);
    } catch (e) {
      if (!live.current) return;
      const cause = e instanceof PrescriptionError ? e.causeError : e;
      if (cause instanceof ApiError && cause.kind === "Unauthorized") {
        onExpire();
        return;
      }
      if (e instanceof PrescriptionError && e.snapshot) onSnapshot(e.snapshot);
      setCanRecover(e instanceof PrescriptionError && (e.kind === "PartialActivationRecoverable" || e.kind === "PartialRecoverable"));
      setError(prescriptionError(e));
      if (
        e instanceof PrescriptionError &&
        ["Partial", "PartialActivation", "PartialRecoverable", "PartialActivationRecoverable", "Unverified", "Conflict"].includes(e.kind)
      )
        setBlocked(true);
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
  }
  async function recover() {
    if (sending.current || !canRecover) return;
    sending.current = true;
    setBusy(true);
    setCanRecover(false);
    try {
      const receipt = action === "revise" ? await service.recoverRevision(patient) : await service.recoverActivation(patient);
      if (live.current) onSaved(receipt);
    } catch (e) {
      if (!live.current) return;
      if (e instanceof PrescriptionError && e.snapshot) onSnapshot(e.snapshot);
      setError(prescriptionError(e));
      setCanRecover(e instanceof PrescriptionError && (e.kind === "PartialActivationRecoverable" || e.kind === "PartialRecoverable"));
    } finally {
      sending.current = false;
      if (live.current) setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="bottom-sheet test3-dialog prescription-dialog"
      aria-labelledby="prescription-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="sheet-handle" />
      <header className="sheet-header">
        <div>
          <p className="eyebrow">{patient.name}</p>
          <h2 id="prescription-title">{title}</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Закрыть назначение"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <form onSubmit={submit}>
        <fieldset disabled={busy || blocked}>
          {confirmed ? (
            <section className="prescription-confirm">
              <h3>{chain?.name}</h3>
              <p>{patient.name}</p>
              {deleting ? (
                <>
                <p>
                  {action === "deleteRevision"
                    ? "Будет удалена только последняя редакция без отметок. Предыдущие редакции сохранятся."
                    : deletesHistory ? "Будет удалена вся цепочка вместе со всеми отметками и историей назначения. Восстановление не гарантируется." : "Будет удалена вся цепочка назначения. Это действие не удаляет пациента."}
                </p>
                {deletesHistory && <label className="checkbox"><input type="checkbox" checked={confirmHistory} onChange={e => setConfirmHistory(e.target.checked)} /> Я понимаю, что история и отметки будут удалены</label>}
                </>
              ) : (
                <>
                  <p>
                    {formatStamp(at, zone)} · {zone}
                  </p>
                  <p>
                    {blocked
                      ? "Проверьте фактическое состояние назначения. Повторная отправка из этого окна заблокирована."
                      : action === "revise"
                        ? "Текущая редакция завершится, затем будет создана новая. История отметок сохранится."
                        : action === "resume" ? "Будет добавлена новая редакция. История отметок сохранится." : action === "activate" ? "Пустая неактивная строка будет заменена активным назначением." : "Назначение перестанет действовать с выбранного времени. История отметок сохранится."}
                  </p>
                </>
              )}
              <button
                type="button"
                className="secondary small"
                onClick={() => setConfirmed(false)}
              >
                Назад
              </button>
            </section>
          ) : (
            <>
              {editing && (
                <>
                  {!chain && (
                    <label>
                      Тип назначения
                      <select
                        aria-label="Тип назначения"
                        value={type}
                        onChange={(e) => {
                          setType(e.target.value as PrescriptionType);
                          setName("");
                          setCv("");
                          setCs("MILLIGRAM");
                          setCd("MILLILITRE");
                          setDv("");
                          setDs("MILLIGRAM");
                          setDd("KILOGRAM");
                          setRoute("");
                          setCri(false);
                          setDt("");
                          setExtra("");
                          setPrepared("");
                        }}
                      >
                        {CATEGORIES.map((t) => (
                          <option key={t} value={t}>
                            {LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {action !== "activate" && <PrescriptionAutocomplete
                    label="Название назначения"
                    value={name}
                    onChange={setName}
                    options={nameHints(type, name)}
                    disabled={!!chain || busy || blocked}
                  />}
                  {type === "ACTIVITY" && action !== "activate" && (
                    <label className="prescription-toggle">
                      <input
                        type="checkbox"
                        checked={planned}
                        onChange={(e) => {
                          setPlanned(e.target.checked);
                          if (e.target.checked && !periodKind)
                            setPeriodKind("once");
                        }}
                      />
                      Планируемое
                    </label>
                  )}
                  {type === "SOLUTION" && (
                    <>
                      {number("Масса для расчёта, кг", weight, setWeight)}
                      {select(
                        "Восполнение дефицита",
                        scarceMode,
                        setScarceMode,
                        {
                          none: "Не включать",
                          rate: "Заданная скорость",
                          dehydration: "По дегидратации",
                        },
                      )}
                      {scarceMode === "rate" &&
                        number(
                          "Скорость восполнения, мл/ч",
                          infusionRate,
                          setInfusionRate,
                          false,
                        )}
                      {scarceMode === "dehydration" && (
                        <>
                          <p className="micro">
                            Суточный объём: дегидратация (%) × масса (кг) × 8.
                            Доля восполнения по умолчанию — 50%, как в
                            оригинале.
                          </p>
                          {number(
                            "Дегидратация, %",
                            dehydration,
                            setDehydration,
                          )}
                          {number("Доля восполнения, %", fraction, setFraction)}
                          {number(
                            "Длительность восполнения, ч",
                            duration,
                            setDuration,
                          )}
                        </>
                      )}
                      <label className="prescription-toggle">
                        <input
                          type="checkbox"
                          checked={maintenance}
                          onChange={(e) => setMaintenance(e.target.checked)}
                        />
                        Поддержание
                      </label>
                      {maintenance && (
                        <p className="micro">
                          Поддерживающая инфузия: {maintenanceCalculation?.daily.toLocaleString("ru-RU", { maximumFractionDigits: 3 }) ?? "—"} мл/сут · {maintenanceCalculation?.hourly.toLocaleString("ru-RU", { maximumFractionDigits: 3 }) ?? "—"} мл/ч.
                        </p>
                      )}
                      {number(
                        "Продолжающиеся потери, мл/кг/ч",
                        losses,
                        setLosses,
                        false,
                      )}
                      <details className="prescription-reference">
                        <summary>Справка: продолжающиеся потери</summary>
                        <table>
                          <thead>
                            <tr>
                              <th>Состояние</th>
                              <th>мл/кг/ч</th>
                            </tr>
                          </thead>
                          <tbody>
                            {CONTINUING_LOSSES_REFERENCE.map((row) => (
                              <tr key={row.name}>
                                <td>{row.name}</td>
                                <td>{row.value}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                      {maintenance && (
                        <p className="micro">
                          {maintenanceCalculation?.mode !== "production-parity"
                            ? "Формула до 20 кг: масса × 30 + 70 мл/сут; скорость = объём / 24."
                            : "Режим паритета CleverVet: масса × 30^0,75 мл/сут; скорость = объём / 24. Это не универсальная рекомендация — врач должен проверить применимость для пациента."}
                        </p>
                      )}
                      <output>
                        Суммарная скорость:{" "}
                        {solutionRate(solutionSpecifics)?.toLocaleString(
                          "ru-RU",
                          { maximumFractionDigits: 3 },
                        ) ?? "—"}{" "}
                        мл/ч
                      </output>
                    </>
                  )}
                  {type === "MEDICATION" && (
                    <>
                      <PrescriptionAutocomplete
                        label="Концентрация"
                        disabled={busy || blocked}
                        value={cv}
                        onChange={setCv}
                        options={concentrationHints(name, cs, cd, cv)}
                        inputMode="decimal"
                      />
                      <p className="micro">
                        Подсказки отфильтрованы по выбранным единицам и
                        введённому числу. Очистите число, чтобы увидеть все
                        значения для этих единиц.
                      </p>
                      {name &&
                        !Object.hasOwn(
                          CONCENTRATION_HINTS_FOR_NOTICE,
                          name,
                        ) && (
                          <p className="micro">
                            Для подсказок концентрации выберите точное название
                            из списка, если оно есть. Ручной ввод доступен.
                          </p>
                        )}
                      <div className="prescription-pair">
                        {select(
                          "Единицы концентрации",
                          cs,
                          setCs,
                          CONCENTRATION_SUBSTANCES,
                        )}
                        {select(
                          "На единицу препарата",
                          cd,
                          setCd,
                          CONCENTRATION_VOLUMES,
                        )}
                      </div>
                      {number("Дозировка", dv, setDv)}
                      <div className="prescription-pair">
                        {select(
                          "Единицы дозировки",
                          ds,
                          setDs,
                          dosageSubstances(route, cs),
                        )}
                        {select(
                          "На единицу массы / животное",
                          dd,
                          setDd,
                          DOSAGE_VOLUMES,
                        )}
                      </div>
                      {select(
                        "Единицы времени",
                        dt,
                        setDt,
                        cri ? PRESCRIPTION_TIMES : {},
                        true,
                      )}
                      {select(
                        "Путь введения",
                        route,
                        (v) => {
                          setRoute(v);
                          if (v !== "INTRAVENOUS") {
                            setCri(false);
                            setDt("");
                          }
                        },
                        Object.fromEntries(
                          Object.entries(PRESCRIPTION_ROUTES).filter(([r]) =>
                            ROUTES_BY_VOLUME[cd]?.includes(r),
                          ),
                        ),
                      )}
                      {number(
                        "Масса для расчёта, кг",
                        weight,
                        setWeight,
                        dd === "KILOGRAM",
                      )}
                      {route === "INTRAVENOUS" && (
                        <label className="prescription-toggle">
                          <input
                            type="checkbox"
                            checked={cri}
                            onChange={(e) => {
                              if (e.target.checked)
                                previousSchedule.current = {
                                  kind: periodKind,
                                  period,
                                };
                              else {
                                setPeriodKind(previousSchedule.current.kind);
                                setPeriod(previousSchedule.current.period);
                              }
                              setCri(e.target.checked);
                              setDt(e.target.checked ? "MINUTE" : "");
                              if (e.target.checked) {
                                setPeriodKind("periodic");
                                setPeriod("1");
                              }
                            }}
                          />
                          ИПС
                        </label>
                      )}
                      {cd === "VIAL" && (
                        <>
                          {select(
                            "Растворитель восстановления",
                            solventName,
                            setSolventName,
                            Object.fromEntries(
                              SOLVENT_NAMES.map((n) => [n, n]),
                            ),
                          )}
                          {number(
                            "Объём восстановления, мл",
                            prepared,
                            setPrepared,
                          )}
                        </>
                      )}
                      {select("Режим отображения", viewMode, setViewMode, {
                        DOSAGE: "Доза",
                        TOTAL_SUBSTANCE: "Общая доза ЛС",
                        ...(calc?.amount
                          ? { TOTAL_VOLUME: "Общий объём ЛС" }
                          : {}),
                      })}
                      {["MILLILITRE", "VIAL"].includes(cd) && (
                        <>
                          {select(
                            "Растворитель дополнительного разведения",
                            extraName,
                            setExtraName,
                            Object.fromEntries(
                              SOLVENT_NAMES.map((n) => [n, n]),
                            ),
                          )}
                          {number(
                            cri
                              ? `Дополнительное разведение, мл/${PRESCRIPTION_TIMES[dt as keyof typeof PRESCRIPTION_TIMES] ?? "—"}`
                              : "Дополнительное разведение, мл",
                            extra,
                            setExtra,
                            false,
                          )}
                        </>
                      )}
                      {calc?.amount?.unit === "MILLILITRE" && (
                        <output>
                          {cri
                            ? "Итоговая скорость введения жидкости"
                            : "Итоговый объём жидкости"}
                          :{" "}
                          {calculatedText({
                            ...calc.amount,
                            value:
                              calc.amount.value + (clinicalNumeric(extra) ?? 0),
                          })}
                        </output>
                      )}
                      {calc && (calc.total || calc.amount) && (
                        <p className="prescription-calculation">
                          {calc.total && (
                            <>
                              Полная доза: {calculatedText(calc.total)}
                              <br />
                            </>
                          )}
                          {calc.amount && (
                            <>Набрать: {calculatedText(calc.amount)}</>
                          )}
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
              {!deleting ? (
                <label>
                  {action === "finish" || action === "adjustEnd" ? "Завершить с" : "Начало действия"}
                  <input
                    aria-label={
                      action === "finish" || action === "adjustEnd" ? "Завершить с" : "Начало действия"
                    }
                    type="datetime-local"
                    step="60"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    required
                  />
                  <span className="micro">
                    {zone}
                    {chain && action !== "activate" && (
                      <>
                        {" "}
                        · не ранее{" "}
                        {formatStamp(minimum, zone)}
                      </>
                    )}
                  </span>
                </label>
              ) : (
                <p>{chain?.name}</p>
              )}
              {editing && (
                <>
                  {!(type === "ACTIVITY" && !planned) && (
                    <label>
                      Расписание
                      <select
                        aria-label="Расписание"
                        value={periodKind}
                        onChange={(e) => setPeriodKind(e.target.value)}
                        required
                      >
                        <option value="">Выберите</option>
                        {action !== "activate" && <option value="manual">По необходимости</option>}
                        <option value="once">{action === "activate" ? "Нет" : "Однократно"}</option>
                        <option value="periodic">Каждые N часов</option>
                      </select>
                    </label>
                  )}
                  {periodKind === "periodic" &&
                    !(type === "ACTIVITY" && !planned) &&
                    number("Интервал, часов", period, setPeriod)}
                  {select(
                    "Цвет назначения",
                    color,
                    setColor,
                    Object.fromEntries([
                      ...RESULT_COLORS.map((c) => [c.value, c.label]),
                      ...(last?.color
                        ? [
                            [
                              last.color,
                              RESULT_COLORS.find((c) => c.value === last.color)
                                ?.label ?? "Исходный цвет (сохранить)",
                            ],
                          ]
                        : []),
                    ]),
                  )}
                  <label>
                    Комментарий / инструкция
                    <textarea
                      aria-label="Комментарий / инструкция"
                      value={instruction}
                      onChange={(e) => setInstruction(e.target.value)}
                      rows={2}
                    />
                  </label>
                </>
              )}
            </>
          )}
        </fieldset>
        {problem && !confirmed && <p className="micro warning">{problem}</p>}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <footer className="sheet-actions">
          {blocked && confirmed && <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmed(false)}>Показать введённые параметры</button>}
          {canRecover && <button type="button" className="primary" disabled={busy} onClick={recover}>Проверить и восстановить</button>}
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Отмена
          </button>
          <button
            type="submit"
            className={deleting ? "danger" : "primary"}
            disabled={busy || blocked || !!problem || (confirmed && deletesHistory && !confirmHistory)}
          >
            {busy
              ? "Проверка…"
              : confirmed
                ? "Подтвердить"
                : action === "create"
                  ? "Создать назначение"
                  : action === "activate" ? "Применить" : "Продолжить"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
