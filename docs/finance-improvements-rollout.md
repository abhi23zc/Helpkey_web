# HelpKey finance rollout

Open **Admin → Finances → hotel → Settings** to configure the hotel. Commission, guest payments, payouts and hotel dues use the existing settings and history. **Taxes** and **Settlement charges** are in the same workspace. Owner terms and booking breakdowns remain in Owner Finances.

## Before enabling a hotel

1. In **Taxes**, save the accountant's approved GST version and effective dates. A global template can be copied into the hotel. Edit the copy independently and use a new version identifier for approved changes. Match the registration shown in the existing Invoice settings.
2. In **Taxes**, use exactly one applicable room category for each stay type the hotel sells. Room price options choose **Tax included** or **Tax extra**. Paid add-on editors still select their approved category and price treatment. Activation validates active catalog items and blocks missing invoice identity or invalid tax setup. When you save a future replacement, the current approved version continues until the replacement takes effect.
3. In **Settlement charges**, review the examples for online and pay-at-hotel payments, and enter the separate TCS/TDS treatment for each booking source under **Taxes**. Manually reviewed amounts require supporting references. New bookings save the effective rules.
4. Enable each relevant hotel switch after checking a test booking, its saved calculation, the invoice draft and the resulting settlement. Test a verified dues allocation and correction when dues limits are enabled.

While hotel GST is active, keep the invoice registration, GSTIN and state consistent with its approved rules. Before changing those fields, a finance administrator must disable hotel GST, review the updated identity and tax rules, and reactivate GST. An active hotel cannot remove its own approved rule and silently fall back to the global template.

## What to verify

- Search, checkout and payment orders should agree for the same stay and selections. A quote refresh is required after a changed price, policy or submitted quote expiry.
- Before rollout, review active and scheduled room GST rules for missing or overlapping stay types. Identify active room prices with a saved manual percentage and no effective approved rule. New quotes will stop charging the saved percentage. Check one overnight and one hourly quote in staging against PMS, online checkout and the invoice.
- A booking keeps the approved GST version and rounded components. Room amendments and paid add-on quotes use those saved rules. Invoice particulars reuse the saved components, and credit notes allocate against the original invoiced components.
- A booking with positive gross payable recovers configured charges through payout. A booking without positive gross payable can recognize charges through hotel dues after review. When a verified settlement has already used another recovery path, accounting requires reconciliation before any switch. Excess deductions on a positive payout require review.
- Existing and already posted settlements retain their saved terms. Receipt allocation and corrections remain available through the existing finance workflow. Unverified payment reports do not restore marketplace availability.

## Scope and rollout limits

- Invoice issuance still follows the existing document eligibility rules, including local issuance restrictions for IRP and unsupported registration or tax component treatments. For changes without an approved classification or price band, staff must review the price before collecting it.
- Validate the approved per-hotel rules against real catalog and accountant examples before enabling them. No real property was activated during development.
- The new GST activation check queries active rate plans by property and status using the same query shape as existing rate-plan reads. No production index changes were deployed for this increment.
- For rollback, disable the corresponding hotel switch. Retain approved versions, booking snapshots, assessments, journals and dues activation history.
