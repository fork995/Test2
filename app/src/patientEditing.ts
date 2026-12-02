import { describe, list, obj, text, type Obj, type Patient } from "./model";
import {
  emptyPatientDraft,
  GENDERS,
  HOSPITALS,
  type PatientDraft,
} from "./patientCreation";
import { SEVERITIES } from "./patientPresentation";

const lines = (value: string) =>
  value
    .split(/\n/)
    .map((part) => part.trim())
    .filter(Boolean);

function age(raw: string, max: number) {
  const value = Number(raw);
  if (!raw.trim() || !Number.isInteger(value) || value < 0 || value > max)
    throw Error("Возраст должен содержать целые неотрицательные значения.");
  return value;
}

export function patientDraft(patient: Patient, zone: string): PatientDraft {
  const details = patient.details;
  if (!details)
    throw Error("Сервер не вернул полные личные данные пациента.");
  const card = obj(details.dto.card),
    diagnoses = list(card.diagnoses)
      .map(describe)
      .filter(Boolean)
      .join("\n");
  return {
    ...emptyPatientDraft(Date.now(), zone),
    name: patient.name,
    cardNumber: details.cardNumber,
    species: patient.species,
    breed: patient.breed,
    gender: patient.gender,
    castrated:
      details.castrated === null ? "" : details.castrated ? "yes" : "no",
    years: String(details.age.years),
    months: String(details.age.months),
    days: String(details.age.days),
    weight: patient.weight,
    severity: patient.severity,
    cage: patient.cage,
    surname: details.owner.surname,
    firstName: details.owner.name,
    patronymic: details.owner.patronymic,
    email: details.owner.email,
    diagnoses: diagnoses || patient.diagnoses.replaceAll("; ", "\n"),
    allergies: details.allergies,
    hospital: text(card.hospital) || patient.hospital,
  };
}

/** Build the confirmed production patient DTO while deliberately omitting photo. */
export function buildPatientUpdate(
  patient: Patient,
  draft: PatientDraft,
): Obj {
  const details = patient.details;
  if (!details) throw Error("Полные данные пациента недоступны для записи.");
  if (
    !draft.name.trim() ||
    !draft.species.trim() ||
    !draft.breed.trim() ||
    !draft.surname.trim() ||
    !draft.firstName.trim() ||
    !lines(draft.diagnoses).length ||
    !Object.hasOwn(GENDERS, draft.gender) ||
    !Object.hasOwn(HOSPITALS, draft.hospital) ||
    !Object.hasOwn(SEVERITIES, patient.severity) ||
    !["yes", "no"].includes(draft.castrated)
  )
    throw Error(
      "Заполните кличку, вид, породу, ФИО владельца, диагноз, пол, стационар и состояние кастрации.",
    );
  const weight = Number(draft.weight.replace(",", "."));
  if (!Number.isFinite(weight) || weight < 0.01 || weight > 999.99)
    throw Error("Укажите массу от 0,01 до 999,99 кг.");
  if (draft.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim()))
    throw Error("Проверьте email владельца.");
  const dto = JSON.parse(JSON.stringify(details.dto)) as Obj,
    card = obj(dto.card);
  if (text(dto.id) !== patient.id || text(card.id) !== patient.cardId)
    throw Error("Идентификаторы пациента не подтверждены.");
  delete dto.photo;
  dto.name = draft.name.trim();
  dto.gender = draft.gender;
  dto.severity = patient.severity;
  dto.weightKg = weight;
  dto.age = {
    years: age(draft.years, 99),
    months: age(draft.months, 11),
    days: age(draft.days, 30),
  };
  dto.species = draft.species.trim();
  dto.breed = draft.breed.trim();
  dto.castrated = draft.castrated === "yes";
  dto.cageNumber = draft.cage.trim() || null;
  dto.owner = {
    name: draft.firstName.trim() || null,
    surname: draft.surname.trim() || null,
    patronymic: draft.patronymic.trim() || null,
    email: draft.email.trim() || null,
  };
  card.hospital = draft.hospital;
  card.number = draft.cardNumber.trim() || null;
  card.diagnoses = lines(draft.diagnoses);
  card.allergies = draft.allergies.trim() || null;
  dto.card = card;
  return dto;
}

export function patientFingerprint(patient: Patient): string {
  const d = patient.details;
  return JSON.stringify({
    id: patient.id,
    cardId: patient.cardId,
    cardStatus: patient.cardStatus,
    name: patient.name,
    species: patient.species,
    breed: patient.breed,
    gender: patient.gender,
    weight: patient.weight,
    severity: patient.severity,
    cage: patient.cage,
    diagnoses: patient.diagnoses,
    hospital: patient.hospital,
    photo: patient.photo || "",
    sheets: patient.sheets.map((sheet) => ({
      id: sheet.id,
      start: sheet.start,
      end: sheet.end,
      locked: sheet.locked,
      creationDate: sheet.creationDate || "",
    })),
    details: d
      ? {
          age: d.age,
          castrated: d.castrated,
          allergies: d.allergies,
          cardNumber: d.cardNumber,
          owner: d.owner,
        }
      : null,
  });
}

export function patientEditableFingerprint(patient: Patient): string {
  const d = patient.details;
  return JSON.stringify({
    id: patient.id,
    cardId: patient.cardId,
    name: patient.name,
    species: patient.species,
    breed: patient.breed,
    gender: patient.gender,
    weight: patient.weight,
    cage: patient.cage,
    diagnoses: patient.diagnoses,
    hospital: patient.hospital,
    details: d
      ? {
          age: d.age,
          castrated: d.castrated,
          allergies: d.allergies,
          cardNumber: d.cardNumber,
          owner: d.owner,
        }
      : null,
  });
}
