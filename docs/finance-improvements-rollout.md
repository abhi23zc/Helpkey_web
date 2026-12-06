# HelpKey finance rollout

Open **Admin → Finances → Settings** to publish rules for approved partner hotels. Use **Commission**, **Booking GST**, and **Settlement charges** to enable each rule family. To set an exception or verify seller details, open the hotel's **Settings**. Partners can inspect their terms and booking breakdowns in Owner Finances.

## Before enabling global rules

1. Publish the approved room GST setups by seller registration. The setup needs one applicable room category for each stay type it covers. Rates still specify whether tax is included in the entered price. Verify any missing seller details in the hotel's Finance settings. A hotel with verified details in its existing invoice record can use those details.
2. Use **Check a hotel rate** to compare sample prices and find missing details or unsupported room rates. Hotels without a verified seller or a matching global rule keep their current booking tax setup and show **Needs review**. A matching rule still requires valid room coverage for each quoted rate. Commission and settlement eligibility are checked independently.
3. In **Settlement charges**, review commission tax, gateway fees, other adjustments and TCS/TDS. Use the appropriate TCS/TDS treatment for each booking source. Manually reviewed amounts require supporting references.
4. Compare legacy hotel settings and scheduled tax versions before publishing. Existing hotel switches and saved tax rules retain their scope. Publish first against test data, then verify the saved booking calculation, invoice draft and resulting settlement before enabling the global settings in the target environment.

Invoice issuance still requires its own seller and document details. Keep those details consistent with the verified seller and the approved rule. An admin can remove the hotel's explicit GST switch to return the hotel to global GST. Verify the hotel's matching global setup before doing so.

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
- For rollback of a global rule, turn off its global switch. Explicitly enabled hotel exceptions still apply and can be managed separately. Keep approved versions, booking snapshots, assessments, journals and dues activation history.
