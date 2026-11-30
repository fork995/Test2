// @vitest-environment jsdom
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PrescriptionDialog } from "../src/PrescriptionDialog";
import { App } from "../src/App";
import { normalizeChains, normalizePatients } from "../src/model";
import {
  PrescriptionError,
  type PrescriptionService,
} from "../src/prescriptions";
import { prescriptionServer, P_NOW } from "./prescriptionFixtures";
let root: Root, box: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLInputElement.prototype, "getBoundingClientRect").mockReturnValue({left:10,right:310,top:100,bottom:144,width:300,height:44,x:10,y:100,toJSON:()=>({})});
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(P_NOW);
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(Error("Real network forbidden"))),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const button = (text: string, scope: ParentNode = box) => {
  const b = [...scope.querySelectorAll("button")].find(
    (b) =>
      b.textContent?.trim() === text || b.textContent?.trim().endsWith(text),
  );
  if (!b) throw Error("Missing " + text);
  return b;
};
async function click(e: Element) {
  await act(async () => {
    e.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}
async function input(label: string, value: string) {
  await act(async () => {
    const e = box.querySelector(`[aria-label="${label}"]`) as
      | HTMLInputElement
      | HTMLSelectElement
      | HTMLTextAreaElement;
    if (!e) throw Error("Missing input " + label);
    const prototype =
      e.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : e.tagName === "TEXTAREA"
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(e, value);
    e.dispatchEvent(
      new Event(e.tagName === "SELECT" ? "change" : "input", { bubbles: true }),
    );
  });
}
function setup() {
  const server = prescriptionServer(),
    patient = normalizePatients([server.rawPatient])[0],
    chain = normalizeChains(server.data)[0],
    saved = vi.fn(),
    snapshot = vi.fn(),
    close = vi.fn(),
    create = vi.fn(async () => ({ patient, chains: [chain] })),
    revise = vi.fn(async () => ({ patient, chains: [chain] })),
    finish = vi.fn(async () => ({ patient, chains: [chain] })),
    deleteChain = vi.fn(async () => ({ patient, chains: [] })),
    deleteRevision = vi.fn(async () => ({ patient, chains: [chain] }));
  const service = {
    create,
    activate: vi.fn(async () => ({ patient, chains: [chain] })),
    recoverActivation: vi.fn(async () => ({ patient, chains: [chain] })),
    recoverRevision: vi.fn(async () => ({ patient, chains: [chain] })),
    resume: vi.fn(async () => ({ patient, chains: [chain] })),
    adjustEnd: vi.fn(async () => ({ patient, chains: [chain] })),
    revise,
    finish,
    deleteChain,
    deleteRevision,
    setEnabled: vi.fn(),
    close: vi.fn(),
  } as PrescriptionService;
  return {
    server,
    patient,
    chain,
    saved,
    snapshot,
    close,
    create,
    revise,
    finish,
    deleteChain,
    deleteRevision,
    service,
  };
}
async function render(
  f: ReturnType<typeof setup>,
  action:
    | "create"
    | "revise"
    | "finish"
    | "deleteChain"
    | "deleteRevision" = "create",
) {
  await act(async () =>
    root.render(
      <PrescriptionDialog
        patient={f.patient}
        chain={action === "create" ? undefined : f.chain}
        action={action}
        zone="Europe/Moscow"
        service={f.service}
        onClose={f.close}
        onSaved={f.saved}
        onSnapshot={f.snapshot}
        onExpire={() => {}}
      />,
    ),
  );
}
it("NURSING form omits all medication fields and sends only its confirmed structure", async () => {
  const f = setup();
  await render(f);
  await input("Тип назначения", "NURSING");
  await input("Название назначения", "ДЕМО · Кормление");
  await input("Расписание", "periodic");
  await input("Интервал, часов", "8");
  await input("Комментарий / инструкция", "Демо\n✓");
  expect(box.querySelector('[aria-label="Концентрация"]')).toBeNull();
  await click(button("Создать назначение"));
  expect(f.create).toHaveBeenCalledOnce();
  const d = (f.create.mock.calls as any)[0][1];
  expect(d.type).toBe("NURSING");
  expect(d.specifics).toBeUndefined();
  expect(d.periodicity).toBe(8);
  expect(d.start).toBe("2026-10-19T12:00:00.000Z");
});
it("medication form uses shared calculation and sends raw dose, units and route rather than computed volume", async () => {
  const f = setup();
  await render(f);
  await input("Название назначения", "ДЕМО · Препарат");
  await input("Концентрация", "10");
  await input("Единицы концентрации", "MILLIGRAM");
  await input("На единицу препарата", "MILLILITRE");
  await input("Дозировка", "1");
  await input("Единицы дозировки", "MILLIGRAM");
  await input("На единицу массы / животное", "KILOGRAM");
  await input("Путь введения", "INTRAVENOUS");
  await input("Расписание", "once");
  expect(box.textContent).toContain("0,4 мл");
  await click(button("Создать назначение"));
  const d = (f.create.mock.calls as any)[0][1];
  expect(d.specifics.dosage.value).toBe(1);
  expect(d.specifics.weightKg).toBe(4);
  expect(d.specifics.concentration.value).toBe(10);
  expect(d.periodicity).toBe(0);
});
it("edit requires confirmation, preserves unknown preparation fields, does not rename chain", async () => {
  const f = setup();
  f.chain.elements[0].specifics.solvent = { volume: 5 };
  (f.chain.elements[0].specifics.concentration as any).units.volume = "VIAL";
  await render(f, "revise");
  await input("Концентрация", "50");
  await click(button("Продолжить"));
  expect(f.revise).not.toHaveBeenCalled();
  expect(box.textContent).toContain("История отметок сохранится");
  await click(button("Подтвердить"));
  expect(f.revise).toHaveBeenCalledOnce();
  const d = (f.revise.mock.calls as any)[0][2];
  expect(d.name).toBe(f.chain.name);
  expect(d.specifics.solvent).toEqual({ name: "Натрия хлорид - 0,9%", volume: 5 });
  expect(d.specifics.dosage).toEqual(f.chain.elements[0].specifics.dosage);
});
it("delete confirmation can be cancelled with zero requests", async () => {
  const f = setup();
  await render(f, "deleteChain");
  await click(button("Продолжить"));
  expect(f.deleteChain).not.toHaveBeenCalled();
  await click(button("Отмена"));
  expect(f.close).toHaveBeenCalledOnce();
  expect(f.deleteChain).not.toHaveBeenCalled();
});
it("history requires a separate explicit acknowledgement before deletion", async () => {
  const f = setup();
  f.chain.elements[0].results = [
    {
      id: "done",
      status: "EXECUTED",
      reason: "",
      comment: "",
      color: "",
      created: new Date(P_NOW).toISOString(),
      hour: new Date(P_NOW).toISOString(),
      at: P_NOW,
    },
  ];
  await render(f, "deleteChain");
  await click(button("Продолжить"));
  expect(button("Подтвердить").disabled).toBe(true);
  expect(box.textContent).toContain("всеми отметками и историей");
  expect(f.deleteChain).not.toHaveBeenCalled();
  const checkbox = box.querySelector('input[type="checkbox"]')!;
  await click(checkbox);
  expect(button("Подтвердить").disabled).toBe(false);
  await click(button("Подтвердить"));
  expect(f.deleteChain).toHaveBeenCalledWith(f.patient, f.chain, true);
});
it("partial error adopts read-back snapshot, stays open, blocks blind retry", async () => {
  const f = setup(),
    stopped = structuredClone(f.chain);
  stopped.elements[0].end = P_NOW;
  f.revise.mockRejectedValueOnce(new PrescriptionError("Partial", [stopped]));
  await render(f, "revise");
  await click(button("Продолжить"));
  await click(button("Подтвердить"));
  expect(f.saved).not.toHaveBeenCalled();
  expect(f.snapshot).toHaveBeenCalledWith([stopped]);
  expect(box.querySelector('[role="alert"]')?.textContent).toContain(
    "Предыдущая редакция завершена",
  );
  expect(button("Подтвердить").disabled).toBe(true);
});
it("App: create procedure, verify GET, refresh grid and delete chain with separate confirmation", async () => {
  const server = prescriptionServer();
  vi.stubGlobal("fetch", server.fetcher);
  await act(async () => root.render(<App />));
  (box.querySelector("#jwt") as HTMLInputElement).value = "SYNTHETIC_NOT_A_JWT";
  await act(async () => {
    box
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await click(button("Пациенты", box.querySelector(".bottom-nav")!));
  await click(box.querySelector(".patient-card")!);
  await click(button("+ Назначение"));
  await input("Тип назначения", "NURSING");
  await input("Название назначения", "ДЕМО · Новая процедура");
  await input("Расписание", "once");
  await click(button("Создать назначение"));
  expect(server.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  expect(server.calls.at(-1)?.method).toBe("GET");
  expect(box.querySelector(".prescription-dialog")).toBeNull();
  await click(button("Сетка"));
  const row = [...box.querySelectorAll(".grid-row")].find((e) =>
    e.textContent?.includes("ДЕМО · Новая процедура"),
  )!;
  expect(row).toBeTruthy();
  await click(row.querySelector(".name-cell")!);
  const actions = box.querySelector(".prescription-actions")!;
  expect(actions).toBeTruthy();
  await click(button("Удалить назначение", actions));
  await click(button("Продолжить"));
  expect(server.calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
  await click(button("Подтвердить"));
  expect(server.calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
  expect(server.calls.at(-1)?.method).toBe("GET");
  expect(
    [...box.querySelectorAll(".grid-row")].some((e) =>
      e.textContent?.includes("ДЕМО · Новая процедура"),
    ),
  ).toBe(false);
});
for (const type of ['MONITORING','ACTIVITY','SOLUTION','MEDICATION','PROCEDURE','NURSING'] as const) it(`opens category ${type} directly and offers its dictionary`, async()=>{
 const f=setup();
 await act(async()=>root.render(<PrescriptionDialog patient={f.patient} initialType={type} zone="Europe/Moscow" service={f.service} onClose={f.close} onSaved={f.saved} onSnapshot={f.snapshot} onExpire={()=>{}}/>));
 expect((box.querySelector('[aria-label="Тип назначения"]') as HTMLSelectElement).value).toBe(type);
 await act(async()=>{(box.querySelector('[aria-label="Название назначения"]') as HTMLInputElement).focus();});
 expect(box.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
 if(type==='SOLUTION') {
  await input('Название назначения','ДЕМО раствор');await input('Скорость восполнения, мл/ч','10');await input('Расписание','once');
  await click(button('Создать назначение'));expect(f.create).toHaveBeenCalledOnce();expect((f.create.mock.calls as any)[0][1].specifics.scarce).toEqual({value:10});
 }
});
it('ACTIVITY unplanned omits periodicity and can save without schedule selection',async()=>{
 const f=setup();await render(f);await input('Тип назначения','ACTIVITY');await input('Название назначения','ДЕМО активность');
 await click(box.querySelector('.prescription-toggle input')!);
 await click(button('Создать назначение'));expect((f.create.mock.calls as any)[0][1].periodicity).toBeNull();
});
it('CRI switches the data model, hourly schedule and dilution rate; switches back without time dimension',async()=>{
 const f=setup();await render(f);
 await input('Название назначения','ДЕМО лекарство');await input('Концентрация','10');await input('Единицы концентрации','MILLIGRAM');await input('На единицу препарата','MILLILITRE');await input('Дозировка','1');await input('Единицы дозировки','MILLIGRAM');await input('На единицу массы / животное','KILOGRAM');await input('Путь введения','INTRAVENOUS');
 await click(box.querySelector('.prescription-toggle input')!);
 await input('Дополнительное разведение, мл/мин','2');await input('Режим отображения','TOTAL_VOLUME');
 expect(box.textContent).toContain('2,4 мл/мин');await click(button('Создать назначение'));
 const d=(f.create.mock.calls as any)[0][1];expect(d.periodicity).toBe(1);expect(d.specifics.dosage.units.time).toBe('MINUTE');expect(d.specifics.supplementarySolvent).toEqual({name:"Натрия хлорид - 0,9%",volume:2});expect(d.specifics.viewMode).toBe('TOTAL_VOLUME');
 await click(box.querySelector('.prescription-toggle input')!);expect(box.textContent).toContain('2,4 мл');expect(box.textContent).not.toContain('2,4 мл/мин');
});
for (const type of ['MONITORING','ACTIVITY','SOLUTION','MEDICATION','PROCEDURE','NURSING'] as const) it(`App: ${type} refreshes individual and general feeds without another POST`,async()=>{
 const server=prescriptionServer();vi.stubGlobal('fetch',server.fetcher);await act(async()=>root.render(<App/>));
 (box.querySelector('#jwt') as HTMLInputElement).value='SYNTHETIC_NOT_A_JWT';await act(async()=>{box.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
 await click(button('Пациенты',box.querySelector('.bottom-nav')!));await click(box.querySelector('.patient-card')!);await click(button('+ Назначение'));
 await input('Тип назначения',type);await input('Название назначения','ДЕМО новое '+type);await input('Расписание','once');
 if(type==='SOLUTION')await input('Скорость восполнения, мл/ч','10');
 if(type==='MEDICATION'){
  await input('Концентрация','10');await input('Единицы концентрации','MILLIGRAM');await input('На единицу препарата','MILLILITRE');await input('Дозировка','1');await input('Единицы дозировки','MILLIGRAM');await input('На единицу массы / животное','KILOGRAM');await input('Путь введения','INTRAVENOUS');
 }
 await click(button('Создать назначение'));expect(box.querySelector('.prescription-dialog')).toBeNull();
 expect(box.querySelector('.individual-workspace')?.textContent).toContain('ДЕМО новое '+type);
 await click(button('Общая лента',box.querySelector('.bottom-nav')!));
 const toggle=box.querySelector('.current-block .compact-feed-patient-toggle')!;expect(toggle).toBeTruthy();await click(toggle);
 expect(box.querySelector('.current-block')?.textContent).toContain('ДЕМО новое '+type);
 expect(server.calls.filter(c=>c.method==='POST')).toHaveLength(1);
});
async function focus(label:string){await act(async()=>{(box.querySelector(`[aria-label="${label}"]`) as HTMLInputElement).focus();});}
it('Lidocaine concentration dropdown selects one value, preserves units and closes on blur',async()=>{
 const f=setup();await render(f);await input('Название назначения','лидо');await focus('Название назначения');
 expect(box.querySelector('[role=option]')?.textContent).toBe('Лидокаин');await click(box.querySelector('[role=option]')!);
 await focus('Концентрация');expect([...box.querySelectorAll('[role=option]')].map(e=>e.textContent)).toEqual(['20','100']);
 await click([...box.querySelectorAll('[role=option]')][1]);expect((box.querySelector('[aria-label="Концентрация"]') as HTMLInputElement).value).toBe('100');expect(box.querySelector('[role=listbox]')).toBeNull();
 await input('Путь введения','INTRAVENOUS');await input('Дозировка','1');await input('Расписание','once');await click(button('Создать назначение'));
 expect((f.create.mock.calls as any)[0][1].specifics.concentration).toEqual({value:100,units:{substance:'MILLIGRAM',volume:'MILLILITRE'}});
 await input('Название назначения','Ципрофлоксацин');await focus('Концентрация');expect(box.querySelector('[role=listbox]')).toBeNull();
 await input('Концентрация','');expect([...box.querySelectorAll('[role=option]')].map(e=>e.textContent)).toEqual(['2','10','3']);
 await focus('Название назначения');expect(box.querySelector('[aria-label="Подсказки: Концентрация"]')).toBeNull();
});
it('changing drug, units and category updates hints; manual concentration stays manual',async()=>{
 const f=setup();await render(f);await input('Название назначения','Марфлоксин');await input('На единицу препарата','TABLET');await focus('Концентрация');
 expect([...box.querySelectorAll('[role=option]')].map(e=>e.textContent)).toEqual(['5','20','80']);
 await input('На единицу препарата','MILLILITRE');expect([...box.querySelectorAll('[role=option]')].map(e=>e.textContent)).toEqual(['20','100']);
 await input('Название назначения','Ципрофлоксацин');await focus('Концентрация');expect([...box.querySelectorAll('[role=option]')].map(e=>e.textContent)).toEqual(['2','10','3']);
 await input('Концентрация','77');expect(box.querySelector('[role=listbox]')).toBeNull();
 await input('Название назначения','ДЕМО ручное');await input('Путь введения','INTRAVENOUS');await input('Дозировка','1');await input('Расписание','once');await click(button('Создать назначение'));expect((f.create.mock.calls as any)[0][1].specifics.concentration.value).toBe(77);
 await input('Тип назначения','SOLUTION');expect(box.querySelector('[aria-label="Концентрация"]')).toBeNull();await focus('Название назначения');expect(box.querySelectorAll('[role=option]').length).toBe(7);
});
it('dependency options clear an invalid route and follow substance without filling a dose',async()=>{
 const f=setup();await render(f);await input('Путь введения','INTRAVENOUS');await input('Единицы концентрации','INTERNATIONAL_UNIT');
 expect((box.querySelector('[aria-label="Единицы дозировки"]') as HTMLSelectElement).value).toBe('INTERNATIONAL_UNIT');expect((box.querySelector('[aria-label="Дозировка"]') as HTMLInputElement).value).toBe('');
 await input('На единицу препарата','TABLET');expect((box.querySelector('[aria-label="Путь введения"]') as HTMLSelectElement).value).toBe('');
});
it('solvent dictionary selection is serialized with volume and respects independent dilution choice',async()=>{
 const f=setup();await render(f);await input('Название назначения','ДЕМО');await input('На единицу препарата','VIAL');await input('Концентрация','100');await input('Объём восстановления, мл','5');await input('Растворитель восстановления','Вода');await input('Дозировка','1');await input('Путь введения','INTRAVENOUS');await input('Дополнительное разведение, мл','2');await input('Растворитель дополнительного разведения','Раствор Рингера');await input('Расписание','once');await click(button('Создать назначение'));
 const s=(f.create.mock.calls as any)[0][1].specifics;expect(s.solvent).toEqual({name:'Вода',volume:5});expect(s.supplementarySolvent).toEqual({name:'Раствор Рингера',volume:2});
});
