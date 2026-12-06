import { ChevronDown, Pencil, ShieldCheck } from "lucide-react";
import { gstTreatments, type Field, type Policy, type SellerTaxIdentity, type Workspace } from "@/lib/finance-settings/domain";
import { SegmentedControl, SwitchRow } from "./applicability";
import { displayValue, FieldEditor, initialValue } from "./fields";
import { TaxRuleEditor } from "./tax-rule-editor";

type Treatment = (typeof gstTreatments)[number];
export const sellerLabels: Record<Treatment, string> = {
  registered: "GST-registered sellers",
  unregistered: "Unregistered sellers",
  exempt: "Exempt sellers",
};

const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:opacity-50";
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7";

export function BookingGstSummary({ data, owner, busy, onEdit }: {
  data: Workspace;
  owner: boolean;
  busy: boolean;
  onEdit: (treatment: Treatment | null) => void;
}) {
  const hotel = Boolean(data.propertyId);
  const enabled = data.stored.globalGstEnabled === true;
  const effectiveRule = data.effective.hotelGstEnabled ? data.effective.taxTemplate : undefined;
  const source = data.followingGst ? "Global GST rule"
    : effectiveRule ? "Hotel override"
      : data.stored.hotelGstEnabled === false ? "Booking GST off · Hotel opted out"
        : "Current booking taxes";

  return (
    <article aria-labelledby="finance-section-taxes" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:px-7">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700"><ShieldCheck className="size-5" /></span>
          <div>
            <h3 id="finance-section-taxes" className="font-semibold text-slate-900">Booking GST</h3>
            <p className="mt-1 text-sm text-slate-500">{hotel ? "Tax setup for this hotel’s new bookings" : "Default rules for approved partner hotels"}</p>
          </div>
        </div>
        {!owner && <button type="button" className={button} disabled={busy} onClick={() => onEdit(null)}
          aria-label={hotel ? "Edit taxes" : "Manage global GST"}>
          {hotel ? data.stored.hotelGstEnabled === undefined ? "Manage hotel GST" : "Edit hotel GST" : "Manage rollout"}
        </button>}
      </header>
      {hotel ? (
        <div className="space-y-4 px-5 py-5 sm:px-7">
          <div>
            <p className="text-sm font-semibold text-slate-900">{source}</p>
            {effectiveRule && <p className="mt-1 text-sm text-slate-600">{displayValue("taxTemplate", effectiveRule)}</p>}
            {data.taxIdentity && <p className="mt-2 text-sm text-slate-600">{data.taxIdentity.legalName}{data.taxIdentity.registration ? ` · ${sellerLabels[data.taxIdentity.registration]}` : ""}</p>}
          </div>
          {data.gstReview && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <strong>Needs review.</strong> {owner ? "Helpkey is reviewing the global GST setup." : data.gstReview} Bookings continue with the current tax setup.
          </p>}
        </div>
      ) : (
        <div className="px-5 py-5 sm:px-7">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-4 text-sm">
            <span className={enabled ? "font-semibold text-emerald-800" : "font-semibold text-slate-700"}>{enabled ? "Global GST on" : "Global GST off"}</span>
            <span className="text-slate-600">Hotels follow a rule for their verified registration unless they have a hotel override.</span>
          </div>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {gstTreatments.map(treatment => {
              const rule = data.stored.globalGstRules?.[treatment];
              return <li key={treatment} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{sellerLabels[treatment]}</p>
                  <p className="mt-1 text-sm text-slate-600">{rule
                    ? `${enabled ? "Applies to new bookings" : "Saved · Global GST off"} · ${displayValue("taxTemplate", rule)}`
                    : "No global rule · Hotels use their current tax setup"}</p>
                </div>
                <button type="button" className={button} disabled={busy} aria-label={`${rule ? "Edit" : "Add"} rule for ${sellerLabels[treatment]}`} onClick={() => onEdit(treatment)}>
                  {rule && <Pencil className="size-4" />} {rule ? "Edit rule" : "Add rule"}
                </button>
              </li>;
            })}
          </ul>
        </div>
      )}
    </article>
  );
}

export function BookingGstEditor({ data, draft, treatment, fieldErrors, update }: {
  data: Workspace;
  draft: Policy;
  treatment: Treatment | null;
  fieldErrors: Partial<Record<Field, string>>;
  update: (key: Field, value: unknown) => void;
}) {
  const rules = draft.globalGstRules ?? {};
  const rule = treatment ? rules[treatment] : undefined;
  const seller = draft.sellerTaxIdentity;
  const identity = seller ?? (data.stored.sellerTaxIdentity ? undefined : data.taxIdentity);
  const savedIdentity = identity ?? data.taxIdentity;
  const seedSeller: SellerTaxIdentity = {
    ...(initialValue("sellerTaxIdentity") as SellerTaxIdentity),
    ...(savedIdentity?.registration ? {
      legalName: savedIdentity.legalName ?? "",
      registration: savedIdentity.registration,
      gstin: savedIdentity.gstin ?? "",
    } : {}),
  };
  const hotelTemplate = identity?.registration ? data.global.globalGstRules?.[identity.registration] : undefined;
  const legacy = data.global.taxTemplate;
  const matchingTemplate = hotelTemplate ?? (legacy && (!identity || legacy.registrationTreatment === identity.registration) ? legacy : undefined);

  return (
    <div className="space-y-5">
      {data.propertyId ? (
        <>
          <div className={panel}>
            <p className="text-sm font-semibold text-slate-900">
              Tax setup for new bookings
            </p>
            <div className="mt-3">
              <SegmentedControl
                label="Tax setup for new bookings"
                value={
                  draft.hotelGstEnabled === true
                    ? "on"
                    : draft.hotelGstEnabled === false
                      ? "off"
                      : "inherit"
                }
                options={[
                  {
                    value: "inherit",
                    label: "Follow global GST",
                    description: "Use a matching global rule",
                  },
                  {
                    value: "on",
                    label: "Hotel-specific rule",
                    description: "Set approved rates for this hotel",
                  },
                  {
                    value: "off",
                    label: "Turn off GST",
                    description: "Do not add GST to new bookings",
                  },
                ]}
                onChange={(choice) => {
                  update(
                    "hotelGstEnabled",
                    choice === "inherit" ? undefined : choice === "on",
                  );
                  if (choice !== "on")
                    update("taxTemplate", data.stored.taxTemplate);
                }}
              />
            </div>
            {fieldErrors.hotelGstEnabled && <p role="alert" className="mt-2 text-sm text-rose-800">{fieldErrors.hotelGstEnabled}</p>}
          </div>
          <details className={panel} open={fieldErrors.sellerTaxIdentity ? true : undefined}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              {identity ? `Verified seller details · ${identity.legalName}` : "Verify seller details"}
              <ChevronDown className="size-4 shrink-0 text-slate-500" />
            </summary>
            <div className="mt-5 space-y-3">
              {seller ? <FieldEditor name="sellerTaxIdentity" value={seller} onChange={value => update("sellerTaxIdentity", value)} />
                : <button type="button" className={button} onClick={() => update("sellerTaxIdentity", seedSeller)}>Enter verified seller details</button>}
              {seller && <button type="button" className="text-sm font-medium text-slate-600 underline" onClick={() => update("sellerTaxIdentity", undefined)}>Remove saved seller details</button>}
              {fieldErrors.sellerTaxIdentity && <p role="alert" className="text-sm text-rose-800">{fieldErrors.sellerTaxIdentity}</p>}
            </div>
          </details>
          {draft.hotelGstEnabled === true && (
            <div className={panel} data-finance-modal-field="taxTemplate">
              <TaxRuleEditor value={draft.taxTemplate} template={draft.taxTemplate ? undefined : matchingTemplate}
                savedVersion={data.stored.taxTemplate?.version} identity={identity}
                onChange={value => update("taxTemplate", value)} />
              {fieldErrors.taxTemplate && <p role="alert" className="mt-4 text-sm text-rose-800">{fieldErrors.taxTemplate}</p>}
            </div>
          )}
        </>
      ) : (
        <>
          {(!treatment || !data.stored.globalGstEnabled || !Object.keys(rules).length) && (
            <div className={panel}>
              <SwitchRow
                label="Apply global GST to new bookings"
                description="Hotels without a matching rule keep their current booking taxes."
                checked={draft.globalGstEnabled === true}
                onChange={(checked) => update("globalGstEnabled", checked)}
                error={fieldErrors.globalGstEnabled}
              />
            </div>
          )}
          {treatment && <div className={panel} data-finance-modal-field="globalGstRules">
            <TaxRuleEditor fixedTreatment={treatment} value={rule} savedVersion={data.stored.globalGstRules?.[treatment]?.version}
              onChange={value => update("globalGstRules", { ...rules, [treatment]: value })} />
            {fieldErrors.globalGstRules && <p role="alert" className="mt-4 text-sm text-rose-800">{fieldErrors.globalGstRules}</p>}
            {data.stored.globalGstRules?.[treatment] && rule && <button type="button" className="mt-6 text-sm font-semibold text-rose-800 underline" onClick={() => {
              const next = { ...rules };
              delete next[treatment];
              update("globalGstRules", Object.keys(next).length ? next : undefined);
            }}>Remove this rule</button>}
          </div>}
        </>
      )}
    </div>
  );
}
