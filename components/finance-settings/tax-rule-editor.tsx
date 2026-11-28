"use client";

import { useState } from "react";
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Copy,
  Plus,
  ReceiptText,
  Settings2,
  Trash2,
} from "lucide-react";
import { calculateHotelTax, type TaxRule } from "@/lib/finance-settings/taxes";
import type { Workspace } from "@/lib/finance-settings/domain";
import {
  nextTaxCategoryId,
  reviseTaxRule,
  taxDateInstant,
  taxLocalDate,
  taxVersion,
} from "./tax-editor-domain";

const field =
  "mt-1.5 min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-amber-600 focus:ring-2 focus:ring-amber-100";
const button =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:opacity-40";
const label = "block text-xs font-medium text-slate-600";
const summary =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden";
type Category = TaxRule["categories"][number];
type Band = Category["bands"][number];
const modes = {
  overnight: "Overnight stays",
  hourly: "Hourly stays",
  package: "Packages",
};
const registrations: Record<string, string> = {
  registered: "GST registered",
  unregistered: "Not GST registered",
  exempt: "Exempt",
  composition: "Composition scheme",
};
const money = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    value / 100,
  );
const displayNumber = (value: number) =>
  Number.isFinite(value) ? value / 100 : "";
const inputNumber = (value: string) =>
  value === "" ? NaN : Math.round(Number(value) * 100);

function splitType(band: Band) {
  if (band.components.length === 1 && band.components[0].name === "IGST")
    return "igst";
  if (
    band.components.length === 2 &&
    band.components[0].name === "CGST" &&
    band.components[1].name === "SGST" &&
    band.components[0].basisPoints === band.components[1].basisPoints
  )
    return "split";
  return band.components.length ? "custom" : "";
}
function splitComponents(type: string, rate: number): Band["components"] {
  if (!Number.isInteger(rate)) return [];
  if (type === "igst") return [{ name: "IGST", basisPoints: rate }];
  if (type === "split" && rate % 2 === 0)
    return [
      { name: "CGST", basisPoints: rate / 2 },
      { name: "SGST", basisPoints: rate / 2 },
    ];
  return [];
}
function Step({
  number,
  title,
  description,
}: {
  number: string;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-semibold text-amber-800">
        {number}
      </span>
      <div>
        <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
        <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
      </div>
    </div>
  );
}

export function TaxRuleEditor({
  value,
  template,
  savedVersion,
  identity,
  timezone = "Asia/Kolkata",
  onChange,
}: {
  value?: TaxRule;
  template?: TaxRule;
  savedVersion?: string;
  identity?: Workspace["taxIdentity"];
  timezone?: string;
  onChange: (value: unknown) => void;
}) {
  const registration = identity?.registration;
  const rule: TaxRule = value ?? {
    version: "",
    approvalReference: "",
    effectiveFrom: "",
    effectiveUntil: null,
    registrationTreatment:
      registration === "unregistered" || registration === "exempt"
        ? registration
        : "registered",
    supplyDetails: "Hotel room and add-on GST setup",
    amendmentDateBasis: "original_supply",
    categories: [],
  };
  const [dateError, setDateError] = useState("");
  const update = (patch: Partial<TaxRule>) =>
    onChange(reviseTaxRule(rule, patch, savedVersion));
  const category = (index: number, patch: Partial<Category>) =>
    update({
      categories: rule.categories.map((c, i) =>
        i === index ? { ...c, ...patch } : c,
      ),
    });
  function addCategory(kind: Category["kind"]) {
    update({
      categories: [
        ...rule.categories,
        {
          id: nextTaxCategoryId(rule, kind),
          kind,
          stayModes: ["overnight"],
          pricingBasis: "unit",
          bandPriceBasis: "configured_price",
          bands: [
            {
              fromPaise: 0,
              toPaiseExclusive: null,
              basisPoints: 0,
              components:
                rule.registrationTreatment === "registered"
                  ? []
                  : [{ name: "GST", basisPoints: 0 }],
            },
          ],
        },
      ],
    });
  }
  function dateChange(key: "effectiveFrom" | "effectiveUntil", local: string) {
    try {
      const instant = taxDateInstant(local, timezone);
      setDateError("");
      update({ [key]: instant || (key === "effectiveUntil" ? null : "") });
    } catch {
      setDateError(
        "This local time is unavailable or occurs twice. Choose another time.",
      );
      update({ [key]: local });
    }
  }
  return (
    <div className="space-y-6" data-tax-setup>
      <div className="rounded-2xl bg-[#0b2038] p-4 text-white sm:p-5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-300">
          Guest taxes
        </p>
        <h4 className="mt-1.5 text-base font-semibold">
          A clear tax setup for this hotel
        </h4>
        <p className="mt-2 text-xs leading-5 text-slate-300">
          Confirm the hotel details, enter the approved rates, then check an
          example. Commission tax and TCS/TDS are managed separately.
        </p>
        {template && (
          <>
            <button
              type="button"
              className={`${button} mt-4 !border-white/20 !bg-white/10 !text-white hover:!bg-white/20`}
              onClick={() =>
                onChange({
                  ...structuredClone(template),
                  version: taxVersion(),
                  approvalReference: "",
                })
              }
            >
              <Copy className="size-3.5" />
              Use global tax template
            </button>
            <p className="mt-2 text-[11px] leading-5 text-slate-300">
              Creates an independent copy. Confirm it for this hotel before
              saving.
            </p>
          </>
        )}
      </div>

      <section aria-label="Hotel tax details" className="space-y-3">
        <Step
          number="1"
          title="Confirm hotel details"
          description="Use the business information already saved in Invoice settings."
        />
        {identity && (
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <Building2 className="mt-0.5 size-4 shrink-0 text-slate-500" />
            <div className="min-w-0 text-xs">
              <p className="font-semibold text-slate-800">
                {identity.legalName ?? "Business name not added"}
              </p>
              <p className="mt-1 break-words leading-5 text-slate-500">
                {registrations[identity.registration ?? ""] ??
                  "Registration not added"}
                {identity.gstin ? ` · ${identity.gstin}` : ""}
              </p>
            </div>
          </div>
        )}
        <label className={label}>
          Tax treatment
          <select
            aria-label="Tax treatment"
            className={field}
            value={rule.registrationTreatment}
            onChange={(e) =>
              update({
                registrationTreatment: e.target
                  .value as TaxRule["registrationTreatment"],
              })
            }
          >
            <option value="registered">GST registered</option>
            <option value="unregistered">Not GST registered</option>
            <option value="exempt">Exempt</option>
          </select>
        </label>
        {registration && registration !== rule.registrationTreatment && (
          <p
            role="status"
            className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900"
          >
            This treatment differs from Invoice settings. Review it with your
            accountant before activation.
          </p>
        )}
        <p className="text-[11px] leading-5 text-slate-500">
          Use the treatment and rates approved by your accountant. Existing
          bookings keep their saved setup.
        </p>
      </section>

      <section aria-label="Room and add-on tax rates" className="space-y-4">
        <Step
          number="2"
          title="Set room and add-on taxes"
          description="Start with one rate. Add price ranges only if different rates are needed."
        />
        {!rule.categories.length && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
            <ReceiptText className="mx-auto size-6 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Which charges need a tax setup?
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Add room tax first, then any paid add-ons with their own
              treatment.
            </p>
          </div>
        )}
        {rule.categories.map((c, index) => (
          <section
            key={index}
            aria-label={`Tax category ${index + 1}`}
            className="min-w-0 overflow-hidden rounded-xl border border-slate-200"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
              <div>
                <h5 className="text-sm font-semibold text-slate-900">
                  {c.kind === "room" ? "Room tax" : "Add-on tax"}
                  {rule.categories.filter((item) => item.kind === c.kind)
                    .length > 1
                    ? ` · ${c.id.replaceAll("_", " ")}`
                    : ""}
                </h5>
                <p className="mt-1 text-[11px] text-slate-500">
                  {c.stayModes.map((mode) => modes[mode]).join(" · ") ||
                    "Choose a stay type below"}
                </p>
              </div>
              <button
                className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                type="button"
                aria-label={`Remove tax category ${index + 1}`}
                onClick={() =>
                  update({
                    categories: rule.categories.filter((_, i) => i !== index),
                  })
                }
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            <div className="space-y-4 p-4">
              {c.bands.map((band, b) => (
                <BandEditor
                  key={b}
                  band={band}
                  ranged={
                    c.bands.length > 1 ||
                    band.fromPaise !== 0 ||
                    band.toPaiseExclusive !== null
                  }
                  index={b}
                  onChange={(patch) =>
                    category(index, {
                      bands: c.bands.map((item, i) => {
                        if (i === b) return { ...item, ...patch };
                        if (
                          i === b + 1 &&
                          patch.toPaiseExclusive !== undefined &&
                          patch.toPaiseExclusive !== null &&
                          (!Number.isFinite(item.fromPaise) ||
                            item.fromPaise === band.toPaiseExclusive)
                        )
                          return { ...item, fromPaise: patch.toPaiseExclusive };
                        return item;
                      }),
                    })
                  }
                  remove={
                    c.bands.length > 1
                      ? () =>
                          category(index, {
                            bands: c.bands.filter((_, i) => i !== b),
                          })
                      : undefined
                  }
                />
              ))}
              <button
                className={button}
                type="button"
                disabled={c.bands.length >= 20}
                onClick={() => {
                  const last = c.bands.at(-1);
                  category(index, {
                    bands:
                      last?.toPaiseExclusive === null
                        ? [
                            ...c.bands.slice(0, -1),
                            { ...last, toPaiseExclusive: NaN },
                            {
                              fromPaise: NaN,
                              toPaiseExclusive: null,
                              basisPoints: 0,
                              components: [],
                            },
                          ]
                        : [
                            ...c.bands,
                            {
                              fromPaise: last?.toPaiseExclusive ?? 0,
                              toPaiseExclusive: null,
                              basisPoints: 0,
                              components: [],
                            },
                          ],
                  });
                }}
              >
                <Plus className="size-3.5" />
                {c.bands.length ? "Add price range" : "Add GST rate"}
              </button>
              <details className="border-t border-slate-100">
                <summary className={summary}>
                  <span className="flex items-center gap-2">
                    <Settings2 className="size-3.5" />
                    Advanced category settings
                  </span>
                  <ChevronDown className="size-3.5" />
                </summary>
                <div className="space-y-3 pb-2 pt-1">
                  <fieldset>
                    <legend className="text-xs font-medium text-slate-600">
                      Applies to these stays
                    </legend>
                    <div className="mt-1 flex flex-wrap gap-x-4">
                      {(["overnight", "hourly", "package"] as const).map(
                        (mode) => (
                          <label
                            key={mode}
                            className="flex min-h-10 items-center gap-2 text-xs text-slate-600"
                          >
                            <input
                              type="checkbox"
                              checked={c.stayModes.includes(mode)}
                              onChange={(e) =>
                                category(index, {
                                  stayModes: e.target.checked
                                    ? [...c.stayModes, mode]
                                    : c.stayModes.filter((m) => m !== mode),
                                })
                              }
                            />
                            {modes[mode]}
                          </label>
                        ),
                      )}
                    </div>
                  </fieldset>
                  <label className={label}>
                    Price used for the range
                    <select
                      className={field}
                      value={c.pricingBasis}
                      onChange={(e) =>
                        category(index, {
                          pricingBasis: e.target
                            .value as Category["pricingBasis"],
                        })
                      }
                    >
                      <option value="unit">
                        One approved unit (for example, one room night)
                      </option>
                      <option value="line_total">The complete charge</option>
                    </select>
                  </label>
                  <label className={label}>
                    Compare ranges against
                    <select
                      className={field}
                      value={c.bandPriceBasis}
                      onChange={(e) =>
                        category(index, {
                          bandPriceBasis: e.target
                            .value as Category["bandPriceBasis"],
                        })
                      }
                    >
                      <option value="configured_price">
                        The entered price
                      </option>
                      <option value="pre_tax">The price before tax</option>
                    </select>
                  </label>
                  <p className="text-[11px] leading-5 text-slate-500">
                    Category reference:{" "}
                    <span className="break-all font-mono text-slate-700">
                      {c.id}
                    </span>
                    . Use this reference when assigning room rates or add-ons.
                    Existing references are preserved.
                  </p>
                </div>
              </details>
            </div>
          </section>
        ))}
        <div className="flex flex-wrap gap-2">
          <button
            className={button}
            type="button"
            disabled={rule.categories.length >= 100}
            onClick={() => addCategory("room")}
          >
            <Plus className="size-3.5" />
            Add room tax
          </button>
          <button
            className={button}
            type="button"
            disabled={rule.categories.length >= 100}
            onClick={() => addCategory("add_on")}
          >
            <Plus className="size-3.5" />
            Add add-on tax
          </button>
        </div>
      </section>

      <section aria-label="Tax approval and start date" className="space-y-3">
        <Step
          number="3"
          title="Confirm approval and start date"
          description="Save this setup after checking the rates with your accountant."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            Accountant approval reference
            <input
              className={field}
              value={rule.approvalReference}
              maxLength={200}
              placeholder="Accountant name or approval reference"
              onChange={(e) => update({ approvalReference: e.target.value })}
            />
          </label>
          <label className={label}>
            Starts on
            <input
              className={field}
              type="datetime-local"
              value={taxLocalDate(rule.effectiveFrom, timezone)}
              onChange={(e) => dateChange("effectiveFrom", e.target.value)}
            />
            <span className="mt-1.5 block text-[11px] font-normal text-slate-500">
              Hotel time · {timezone.replaceAll("_", " ")}
            </span>
          </label>
        </div>
        {dateError && (
          <p role="alert" className="text-xs text-rose-700">
            {dateError}
          </p>
        )}
      </section>
      <PricePreview rule={rule} />
      <details className="rounded-xl border border-slate-200 px-4">
        <summary className={summary}>
          <span className="flex items-center gap-2">
            <Settings2 className="size-3.5" />
            Advanced tax settings
          </span>
          <ChevronDown className="size-3.5" />
        </summary>
        <div className="space-y-4 border-t border-slate-100 pb-4 pt-3">
          <label className={label}>
            Ends on (optional)
            <input
              className={field}
              type="datetime-local"
              value={taxLocalDate(rule.effectiveUntil, timezone)}
              onChange={(e) => dateChange("effectiveUntil", e.target.value)}
            />
            <span className="mt-1.5 block text-[11px] font-normal text-slate-500">
              Leave blank to keep using these rules. Times are shown in{" "}
              {timezone}.
            </span>
          </label>
          <label className={label}>
            Tax setup notes
            <textarea
              className={field}
              value={rule.supplyDetails}
              maxLength={500}
              onChange={(e) => update({ supplyDetails: e.target.value })}
            />
          </label>
          <label className={label}>
            When a booking changes, use
            <select
              className={field}
              value={rule.amendmentDateBasis}
              onChange={(e) =>
                update({
                  amendmentDateBasis: e.target
                    .value as TaxRule["amendmentDateBasis"],
                })
              }
            >
              <option value="original_supply">The original supply date</option>
              <option value="amended_supply">The changed supply date</option>
            </select>
          </label>
          <div className="rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
            <p className="font-semibold text-slate-700">
              Version history is automatic
            </p>
            <p className="break-all">
              {rule.version ||
                "A version will be assigned when you enter the setup."}
            </p>
            <p>
              Changes to a saved setup create a new version. Existing bookings
              keep their previous version.
            </p>
          </div>
        </div>
      </details>
      <p className="flex items-start gap-2 text-[11px] leading-5 text-slate-500">
        <ArrowRight className="mt-1 size-3 shrink-0" />
        Save the finance settings to keep this draft. Activate hotel GST
        separately after checking the room and add-on classifications.
      </p>
    </div>
  );
}

function BandEditor({
  band,
  ranged,
  index,
  onChange,
  remove,
}: {
  band: Band;
  ranged: boolean;
  index: number;
  onChange: (patch: Partial<Band>) => void;
  remove?: () => void;
}) {
  const type = splitType(band);
  return (
    <div
      className={
        ranged
          ? "space-y-3 rounded-xl border border-slate-200 p-3"
          : "space-y-3"
      }
    >
      {ranged && (
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-700">
            Price range {index + 1}
          </p>
          {remove && (
            <button
              type="button"
              className="min-h-9 text-xs font-medium text-rose-700"
              onClick={remove}
            >
              Remove range {index + 1}
            </button>
          )}
        </div>
      )}
      {ranged && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            From (₹, included)
            <input
              className={field}
              type="number"
              min={0}
              step="0.01"
              value={displayNumber(band.fromPaise)}
              onChange={(e) =>
                onChange({ fromPaise: inputNumber(e.target.value) })
              }
            />
          </label>
          <label className={label}>
            Below (₹, leave blank for no limit)
            <input
              className={field}
              type="number"
              min={0}
              step="0.01"
              value={
                band.toPaiseExclusive === null
                  ? ""
                  : displayNumber(band.toPaiseExclusive)
              }
              onChange={(e) =>
                onChange({
                  toPaiseExclusive:
                    e.target.value === "" ? null : inputNumber(e.target.value),
                })
              }
            />
          </label>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          GST rate (%)
          <input
            className={field}
            type="number"
            min={0}
            max={100}
            step="0.01"
            value={displayNumber(band.basisPoints)}
            onChange={(e) => {
              const rate = inputNumber(e.target.value);
              onChange({
                basisPoints: rate,
                components:
                  type === "custom"
                    ? band.components
                    : splitComponents(type, rate),
              });
            }}
          />
        </label>
        <label className={label}>
          Approved tax split
          <select
            aria-label="Approved tax split"
            className={field}
            value={type}
            onChange={(e) =>
              onChange({
                components:
                  e.target.value === "custom"
                    ? [{ name: "", basisPoints: band.basisPoints }]
                    : splitComponents(e.target.value, band.basisPoints),
              })
            }
          >
            <option value="">Choose the approved split</option>
            <option value="split">CGST + SGST (equal split)</option>
            <option value="igst">IGST</option>
            <option value="custom">Custom components</option>
          </select>
        </label>
      </div>
      {type && type !== "custom" && (
        <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <Check className="size-3.5 text-emerald-600" />
          {band.components
            .map((c) => `${c.name} ${c.basisPoints / 100}%`)
            .join(" + ")}
        </p>
      )}
      {!type &&
        Number.isInteger(band.basisPoints) &&
        band.basisPoints % 2 !== 0 && (
          <p className="text-xs text-amber-800">
            An equal split needs component rates with no more than two decimal
            places. Choose the approved components.
          </p>
        )}
      {type === "custom" && (
        <details open className="rounded-lg bg-slate-50 px-3">
          <summary className={summary}>
            Custom component details
            <ChevronDown className="size-3.5" />
          </summary>
          <div className="space-y-3 pb-3">
            <p className="text-[11px] leading-5 text-slate-500">
              Use the approved component names and rates. Their rates add up to
              the total GST rate.
            </p>
            {band.components.map((c, k) => (
              <div className="flex items-end gap-2" key={k}>
                <label className={`${label} min-w-0 flex-1`}>
                  Component name
                  <input
                    className={field}
                    value={c.name}
                    maxLength={50}
                    onChange={(e) =>
                      onChange({
                        components: band.components.map((v, i) =>
                          i === k ? { ...v, name: e.target.value } : v,
                        ),
                      })
                    }
                  />
                </label>
                <label className={`${label} min-w-0 flex-1`}>
                  Component rate (%)
                  <input
                    className={field}
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={displayNumber(c.basisPoints)}
                    onChange={(e) => {
                      const components = band.components.map((v, i) =>
                        i === k
                          ? { ...v, basisPoints: inputNumber(e.target.value) }
                          : v,
                      );
                      onChange({
                        components,
                        basisPoints: components.reduce(
                          (n, v) => n + v.basisPoints,
                          0,
                        ),
                      });
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="mb-2 p-2 text-slate-500 hover:text-rose-700"
                  aria-label={`Remove component ${k + 1} from range ${index + 1}`}
                  onClick={() => {
                    const components = band.components.filter(
                      (_, i) => i !== k,
                    );
                    onChange({
                      components,
                      basisPoints: components.reduce(
                        (n, v) => n + v.basisPoints,
                        0,
                      ),
                    });
                  }}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            <button
              className={button}
              type="button"
              disabled={band.components.length >= 4}
              onClick={() =>
                onChange({
                  components: [
                    ...band.components,
                    { name: "", basisPoints: 0 },
                  ],
                })
              }
            >
              <Plus className="size-3.5" />
              Add component
            </button>
          </div>
        </details>
      )}
    </div>
  );
}

function PricePreview({ rule }: { rule: TaxRule }) {
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("1000");
  const [treatment, setTreatment] = useState<"included" | "extra">("extra");
  const selected =
    rule.categories.find((c) => c.id === category) ?? rule.categories[0];
  let preview: ReturnType<typeof calculateHotelTax> | null = null;
  let error = selected
    ? "Complete the approved rates, start date and approval details to see the result."
    : "Add a tax category to see what the guest will pay.";
  if (selected)
    try {
      if (!/^\d+(?:\.\d{1,2})?$/.test(amount))
        throw Error("INVALID_PREVIEW_AMOUNT");
      preview = calculateHotelTax(
        rule,
        [
          {
            id: "preview",
            kind: selected.kind,
            categoryId: selected.id,
            stayMode: selected.stayModes[0],
            unitPricePaise: Math.round(Number(amount) * 100),
            quantity: 1,
            priceTreatment: treatment,
          },
        ],
        rule.effectiveFrom,
      );
    } catch (e) {
      if (e instanceof Error && e.message === "TAX_BAND_REQUIRES_REVIEW")
        error =
          "This example does not match exactly one price range. Review the boundaries or try another amount.";
    }
  return (
    <section
      aria-label="Guest price preview"
      className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5"
    >
      <div className="flex items-center gap-2">
        <ReceiptText className="size-4 text-amber-700" />
        <h4 className="text-sm font-semibold text-slate-900">
          Check what the guest pays
        </h4>
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        An example using your draft rates. It does not change any room price.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Example price (₹)
          <input
            className={field}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className={label}>
          Entered price
          <select
            aria-label="Entered price"
            className={field}
            value={treatment}
            onChange={(e) => setTreatment(e.target.value as typeof treatment)}
          >
            <option value="extra">Tax extra</option>
            <option value="included">Tax included</option>
          </select>
        </label>
      </div>
      {rule.categories.length > 1 && (
        <label className={`${label} mt-3`}>
          Preview tax category
          <select
            aria-label="Preview tax category"
            className={field}
            value={selected?.id ?? ""}
            onChange={(e) => setCategory(e.target.value)}
          >
            {rule.categories.map((c, i) => (
              <option key={i} value={c.id}>
                {c.kind === "room" ? "Room tax" : "Add-on tax"} ·{" "}
                {c.id.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="mt-4" aria-live="polite">
        {preview ? (
          <div className="rounded-xl border border-amber-100 bg-white p-4">
            <div className="flex justify-between gap-3 text-xs text-slate-600">
              <span>Price before tax</span>
              <span>{money(preview.preTaxPaise)}</span>
            </div>
            <div className="mt-2 flex justify-between gap-3 text-xs text-slate-600">
              <span>GST ({preview.lines[0].band.basisPoints / 100}%)</span>
              <span>{money(preview.taxPaise)}</span>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <span className="text-xs font-semibold text-slate-800">
                Guest pays
              </span>
              <strong className="text-xl font-semibold tracking-tight text-[#0b2038]">
                {money(preview.totalPaise)}
              </strong>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              {treatment === "included"
                ? "Tax is already included in the entered price."
                : "Tax is added to the entered price."}
            </p>
          </div>
        ) : (
          <p className="rounded-xl border border-amber-100 bg-white p-3 text-xs leading-5 text-slate-600">
            {error}
          </p>
        )}
      </div>
      {selected && (
        <p className="mt-2 text-[11px] text-slate-500">
          One approved unit ·{" "}
          {modes[selected.stayModes[0]] ?? "Choose a stay type"}. Tax included
          or extra is saved separately on each room rate or add-on.
        </p>
      )}
    </section>
  );
}
