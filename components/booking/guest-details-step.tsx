"use client";

import Link from "next/link";
import {
  Briefcase,
  Building2,
  Cake,
  ChevronDown,
  Mail,
  User,
  UserCheck,
  Users,
} from "lucide-react";
import { GuestCounterRow } from "@/components/booking/guest-counter-row";
import {
  guestSummary,
  sameGuests,
  type GuestCapacity,
  type GuestCounts,
  type GuestLimits,
} from "@/lib/booking/checkout-state";
import type { TravelerCategory } from "@/lib/stay/contracts";

export type BillingAddress = {
  line1: string;
  city: string;
  state: string;
  postalCode: string;
};

type ContactFieldsProps = {
  idPrefix: string;
  email: string;
  onEmailChange: (value: string) => void;
  phone: string;
  onPhoneChange: (value: string) => void;
  emailError: boolean;
  phoneError: boolean;
  hasAttemptedSubmit: boolean;
  showContactName?: boolean;
  bookingContactName?: string;
  onBookingContactNameChange?: (value: string) => void;
  bookingContactError?: boolean;
};

function ContactFields({
  idPrefix,
  email,
  onEmailChange,
  phone,
  onPhoneChange,
  emailError,
  phoneError,
  hasAttemptedSubmit,
  showContactName = false,
  bookingContactName = "",
  onBookingContactNameChange,
  bookingContactError = false,
}: ContactFieldsProps) {
  const showNameInvalid = hasAttemptedSubmit && bookingContactError;
  const showEmailInvalid = hasAttemptedSubmit && emailError;
  const showPhoneInvalid = hasAttemptedSubmit && phoneError;

  return (
    <div className="space-y-5 pt-1">
      {showContactName && (
        <div>
          <label
            htmlFor={`${idPrefix}-contact-name`}
            className="mb-1.5 block text-xs font-bold text-slate-700"
          >
            Guest Full Name <span className="text-rose-500">*</span>
          </label>
          <input
            id={`${idPrefix}-contact-name`}
            name="bookingContactName"
            autoComplete="name"
            value={bookingContactName}
            onChange={(e) => onBookingContactNameChange?.(e.target.value)}
            placeholder="Full name of the guest"
            aria-invalid={showNameInvalid}
            className={`scroll-mt-28 w-full rounded-xl border bg-white px-4 py-3 text-sm text-[#141b2b] outline-none transition placeholder:text-slate-500 focus:border-[#000615] focus:ring-2 focus:ring-[#000615]/10 ${
              showNameInvalid
                ? "hk-input-error border-rose-400 bg-rose-50/20"
                : "border-slate-200 hover:border-slate-300"
            }`}
          />
          {showNameInvalid && (
            <p className="mt-1.5 text-xs font-medium text-rose-700">
              Please enter the guest&apos;s full name (at least 2 letters)
            </p>
          )}
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${idPrefix}-email`}
            className="mb-1.5 block text-xs font-bold text-slate-700"
          >
            Email Address <span className="text-rose-500">*</span>
          </label>
          <div className="relative flex items-center">
            <Mail className="pointer-events-none absolute left-4 h-4 w-4 text-slate-500" />
            <input
              id={`${idPrefix}-email`}
              name="leadEmail"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => onEmailChange(e.target.value)}
              placeholder="you@example.com"
              aria-invalid={showEmailInvalid}
              className={`scroll-mt-28 w-full rounded-xl border bg-white py-3 pl-11 pr-4 text-sm text-[#141b2b] outline-none transition placeholder:text-slate-500 focus:border-[#000615] focus:ring-2 focus:ring-[#000615]/10 ${
                showEmailInvalid
                  ? "hk-input-error border-rose-400 bg-rose-50/20"
                  : "border-[#e5e1d8] hover:border-slate-300"
              }`}
            />
          </div>
          {showEmailInvalid ? (
            <p className="mt-1.5 text-xs font-medium text-rose-700">
              Please enter a valid email address
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-600">
              For the voucher and receipt.
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-phone`}
            className="mb-1.5 block text-xs font-bold text-slate-700"
          >
            Mobile Number <span className="text-rose-500">*</span>
          </label>
          <div
            className={`flex items-center overflow-hidden rounded-xl border bg-white transition focus-within:border-[#000615] focus-within:ring-2 focus-within:ring-[#000615]/10 ${
              showPhoneInvalid
                ? "border-rose-400 bg-rose-50/20"
                : "border-[#e5e1d8] hover:border-slate-300"
            }`}
          >
            <span className="flex select-none items-center gap-1.5 border-r border-slate-200 bg-slate-50 px-3.5 py-3.5 text-xs font-bold text-slate-700">
              <span>🇮🇳</span> +91
            </span>
            <input
              id={`${idPrefix}-phone`}
              name="leadPhone"
              type="tel"
              autoComplete="tel-national"
              value={phone}
              onChange={(e) => onPhoneChange(e.target.value)}
              placeholder="9876543210"
              aria-invalid={showPhoneInvalid}
              className={`scroll-mt-28 w-full bg-transparent px-4 py-3 text-sm text-[#141b2b] outline-none placeholder:text-slate-500 ${
                showPhoneInvalid ? "hk-input-error" : ""
              }`}
            />
          </div>
          {showPhoneInvalid ? (
            <p className="mt-1.5 text-xs font-medium text-rose-700">
              Enter a valid 10-digit Indian mobile number
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-600">
              For check-in updates and directions.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function GuestDetailsStep({
  preferences,
  setPreferences,
  guestsLocked,
  authLoading,
  isSignedIn,
  onOpenLogin,
  bookingForSomeoneElse,
  onToggleBookingForSomeoneElse,
  guestPanelOpen,
  setGuestPanelOpen,
  guests,
  committedGuests,
  limits,
  childrenAllowed,
  capacity,
  requestGuests,
  pendingRemoval,
  setPendingRemoval,
  applyGuests,
  guestsPending,
  quoteError,
  lastGoodGuests,
  restoreGuests,
  hotelHref,
  activeNames,
  names,
  setNames,
  guestIdControl,
  guestIdConfirmation,
  onGuestNameEdited,
  nameErrors,
  hasAttemptedSubmit,
  bookingContactName,
  setBookingContactName,
  bookingContactError,
  email,
  setEmail,
  emailError,
  phone,
  setPhone,
  phoneError,
  showGstForm,
  setShowGstForm,
  companyName,
  setCompanyName,
  taxId,
  setTaxId,
  billingAddress,
  setBillingAddress,
  gstError,
  onSubmitForm,
}: {
  preferences: TravelerCategory[];
  setPreferences: (v: TravelerCategory[]) => void;
  guestsLocked: boolean;
  authLoading: boolean;
  isSignedIn: boolean;
  onOpenLogin: () => void;
  bookingForSomeoneElse: boolean;
  onToggleBookingForSomeoneElse: (checked: boolean) => void;
  guestPanelOpen: boolean;
  setGuestPanelOpen: (v: boolean | ((prev: boolean) => boolean)) => void;
  guests: GuestCounts;
  committedGuests: GuestCounts;
  limits: GuestLimits;
  childrenAllowed: boolean;
  capacity: GuestCapacity | null;
  requestGuests: (next: GuestCounts) => void;
  pendingRemoval: GuestCounts | null;
  setPendingRemoval: (v: GuestCounts | null) => void;
  applyGuests: (next: GuestCounts) => void;
  guestsPending: boolean;
  quoteError: string | null;
  lastGoodGuests: GuestCounts | null;
  restoreGuests: () => void;
  hotelHref: string;
  activeNames: string[];
  names: string[];
  setNames: (fn: (curr: string[]) => string[]) => void;
  guestIdControl: (index: number) => React.ReactNode;
  guestIdConfirmation: React.ReactNode;
  onGuestNameEdited: (index: number) => void;
  nameErrors: boolean[];
  hasAttemptedSubmit: boolean;
  bookingContactName: string;
  setBookingContactName: (v: string) => void;
  bookingContactError: boolean;
  email: string;
  setEmail: (v: string) => void;
  emailError: boolean;
  phone: string;
  setPhone: (v: string) => void;
  phoneError: boolean;
  showGstForm: boolean;
  setShowGstForm: (v: boolean) => void;
  companyName: string;
  setCompanyName: (v: string) => void;
  taxId: string;
  setTaxId: (v: string) => void;
  billingAddress: BillingAddress;
  setBillingAddress: (
    fn: (curr: BillingAddress) => BillingAddress,
  ) => void;
  gstError: boolean;
  onSubmitForm: () => void;
}) {
  const gstinInvalid =
    hasAttemptedSubmit &&
    gstError &&
    !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(
      taxId.toUpperCase(),
    );
  const companyInvalid =
    hasAttemptedSubmit && gstError && !companyName.trim();
  const line1Invalid =
    hasAttemptedSubmit && gstError && !billingAddress.line1.trim();
  const cityInvalid =
    hasAttemptedSubmit && gstError && !billingAddress.city.trim();
  const stateInvalid =
    hasAttemptedSubmit && gstError && !billingAddress.state.trim();
  const postalInvalid =
    hasAttemptedSubmit && gstError && !billingAddress.postalCode.trim();

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmitForm();
      }}
      className="space-y-5"
    >
      {/* Sign-In Prompt Banner (Compact) */}
      {!authLoading && !isSignedIn && (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#e5e1d8] bg-gradient-to-r from-[#fbf7ee] via-white to-slate-50/60 p-4 shadow-xs sm:flex-row sm:items-center sm:px-5 sm:py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#000615] text-white shadow-xs">
              <UserCheck className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#000615]">
                Fast-track your booking
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Sign in to auto-fill saved guest details and manage bookings easily.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenLogin}
            className="min-h-11 shrink-0 rounded-xl bg-[#000615] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0b1f3a] active:scale-[0.98]"
          >
            Sign In
          </button>
        </div>
      )}

      {/* CARD 1: Guest Information */}
      <div className="space-y-6 rounded-2xl border border-[#e5e1d8] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e5e1d8] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#000615]">
              {bookingForSomeoneElse
                ? "Staying Guest Details"
                : "Primary Guest Details"}
            </h2>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Must match valid government photo ID presented at property
              check-in.
            </p>
          </div>
        </div>

        {/* Guest selector */}
        <div className="rounded-xl border border-slate-200 bg-white">
          <button
            type="button"
            aria-expanded={guestPanelOpen}
            aria-controls="checkout-guests-panel"
            onClick={() => setGuestPanelOpen((open) => !open)}
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl p-3.5 text-left transition hover:bg-slate-50"
          >
            <span className="flex items-center gap-3">
              <Users className="h-4 w-4 shrink-0 text-slate-500" />
              <span>
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  Guests
                </span>
                <span className="block text-sm font-semibold text-[#000615]">
                  {guestSummary(guests)}
                </span>
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#000615] underline">
                {guestPanelOpen ? "Done" : "Change"}
              </span>
              <ChevronDown
                className={`h-4 w-4 text-slate-500 transition-transform ${guestPanelOpen ? "rotate-180" : ""}`}
              />
            </span>
          </button>

          {guestPanelOpen && (
            <div
              id="checkout-guests-panel"
              className="border-t border-slate-100 px-4 pt-2 pb-4"
            >
              <GuestCounterRow
                large
                label="Adults"
                note="Age 13+"
                limitNote={
                  capacity && capacity.maxAdults < capacity.maxOccupancy
                    ? `Max ${capacity.maxAdults} adults per room`
                    : "Room limit reached"
                }
                value={guests.adults}
                min={limits.adults.min}
                max={limits.adults.max}
                disabled={guestsLocked}
                onChange={(adults) => requestGuests({ ...guests, adults })}
              />
              {childrenAllowed ? (
                <>
                  <GuestCounterRow
                    large
                    label="Children"
                    note="Ages 2–12"
                    limitNote="Room limit reached"
                    value={guests.children}
                    min={limits.children.min}
                    max={limits.children.max}
                    disabled={guestsLocked}
                    onChange={(children) =>
                      requestGuests({ ...guests, children })
                    }
                  />
                  <GuestCounterRow
                    large
                    label="Infants"
                    note="Under 2"
                    limitNote="Room limit reached"
                    value={guests.infants}
                    min={limits.infants.min}
                    max={limits.infants.max}
                    disabled={guestsLocked}
                    onChange={(infants) =>
                      requestGuests({ ...guests, infants })
                    }
                  />
                </>
              ) : (
                <p className="py-2 text-[11px] text-slate-500">
                  This property does not allow children or infants.
                </p>
              )}
              {capacity && (
                <p className="pt-2 text-[11px] text-slate-500">
                  This room allows up to {capacity.maxOccupancy}{" "}
                  {capacity.maxOccupancy === 1 ? "guest" : "guests"} total
                  {capacity.maxAdults < capacity.maxOccupancy
                    ? ` (max ${capacity.maxAdults} ${capacity.maxAdults === 1 ? "adult" : "adults"})`
                    : ""}
                  {childrenAllowed && capacity.maxInfants > 0
                    ? `, plus up to ${capacity.maxInfants} ${capacity.maxInfants === 1 ? "infant" : "infants"}`
                    : ""}
                  .
                </p>
              )}
              {guestsLocked && (
                <p className="pt-2 text-[11px] font-semibold text-amber-700">
                  Guests can&apos;t be changed while your room is being held for
                  payment.
                </p>
              )}
            </div>
          )}

          <p className="sr-only" aria-live="polite">
            {guestSummary(guests)}
          </p>

          {pendingRemoval && (
            <div
              role="alertdialog"
              aria-label="Confirm removing a guest"
              className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs"
            >
              <p className="font-bold text-amber-900">
                Remove Guest {guests.adults}
                {(names[guests.adults - 1] ?? "").trim()
                  ? ` (${(names[guests.adults - 1] ?? "").trim()})`
                  : ""}
                ?
              </p>
              <p className="mt-1 text-amber-800">
                Their details will be taken off this booking. If you add the
                guest back during this visit, we&apos;ll restore what you
                entered.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyGuests(pendingRemoval)}
                  className="rounded-lg bg-[#000615] px-4 py-2 font-bold text-white"
                >
                  Remove guest
                </button>
                <button
                  type="button"
                  onClick={() => setPendingRemoval(null)}
                  className="rounded-lg border border-amber-300 bg-white px-4 py-2 font-bold text-amber-900"
                >
                  Keep guest
                </button>
              </div>
            </div>
          )}

          {guestsPending && !quoteError && (
            <p
              role="status"
              className="flex items-center gap-2 border-t border-slate-100 px-4 py-2.5 text-[11px] font-semibold text-slate-600"
            >
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-400 border-t-transparent" />
              Updating your stay…
            </p>
          )}

          {quoteError && sameGuests(guests, committedGuests) && (
            <div
              role="alert"
              className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs"
            >
              <p className="font-bold text-rose-900">
                {quoteError || "We couldn't confirm this stay for your guests."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {lastGoodGuests &&
                  !sameGuests(lastGoodGuests, committedGuests) && (
                    <button
                      type="button"
                      onClick={restoreGuests}
                      className="rounded-lg bg-[#000615] px-4 py-2 font-bold text-white"
                    >
                      Go back to {guestSummary(lastGoodGuests)}
                    </button>
                  )}
                <Link
                  href={hotelHref}
                  className="rounded-lg border border-rose-300 bg-white px-4 py-2 font-bold text-rose-900"
                >
                  Choose another room
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Booking For Someone Else Toggle Row */}
        <label
          htmlFor="booking-for-someone-else"
          className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e5e1d8] bg-[#fbf7ee]/55 p-4"
        >
          <input
            id="booking-for-someone-else"
            name="bookingForSomeoneElse"
            type="checkbox"
            checked={bookingForSomeoneElse}
            onChange={(event) =>
              onToggleBookingForSomeoneElse(event.target.checked)
            }
            className="mt-0.5 h-5 w-5 accent-[#000615]"
          />
          <div className="flex items-center gap-3">
            <div>
              <p className="text-sm font-bold text-[#000615]">
                I am booking for someone else
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Enter the contact details of the person this reservation is
                booked for.
              </p>
            </div>
          </div>
        </label>

        {/* Reservation Contact Details (if booking for someone else) */}
        {bookingForSomeoneElse && (
          <div className="space-y-4 rounded-2xl border border-[#e5e1d8] bg-slate-50/70 p-5">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#000615]">
                <User className="h-4 w-4 text-[#785d1c]" />
                Reservation Contact Details
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                We will send the booking voucher and check-in details to this
                guest.
              </p>
            </div>

            <ContactFields
              idPrefix="third-party"
              showContactName
              bookingContactName={bookingContactName}
              onBookingContactNameChange={setBookingContactName}
              bookingContactError={bookingContactError}
              email={email}
              onEmailChange={setEmail}
              phone={phone}
              onPhoneChange={setPhone}
              emailError={emailError}
              phoneError={phoneError}
              hasAttemptedSubmit={hasAttemptedSubmit}
            />
          </div>
        )}

        {/* Individual Staying Guests */}
        <div className="grid gap-4 sm:grid-cols-2">
          {activeNames.map((name, index) => {
            const isNameInvalid = hasAttemptedSubmit && nameErrors[index];
            return (
              <div key={index} className="space-y-3">
                <div>
                  <label
                    htmlFor={`guest-name-${index}`}
                    className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#44474d]"
                  >
                    Adult guest {index + 1}{" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <User className="pointer-events-none absolute left-4 h-4 w-4 text-slate-500" />
                    <input
                      id={`guest-name-${index}`}
                      name={`adultGuestName_${index}`}
                      aria-label={`Adult guest ${index + 1} full name`}
                      aria-invalid={isNameInvalid}
                      value={name}
                      onChange={(event) => {
                        onGuestNameEdited(index);
                        setNames((curr) =>
                          curr.map((item, pos) =>
                            pos === index ? event.target.value : item,
                          ),
                        );
                      }}
                      placeholder={
                        index === 0
                          ? "Full name as on ID"
                          : `Guest ${index + 1} full name`
                      }
                      className={`scroll-mt-28 w-full rounded-xl border bg-white py-3 pl-11 pr-4 text-sm text-[#141b2b] outline-none transition placeholder:text-slate-500 focus:border-[#000615] focus:ring-2 focus:ring-[#000615]/10 ${
                        isNameInvalid
                          ? "hk-input-error border-rose-400 bg-rose-50/20"
                          : "border-[#e5e1d8] hover:border-slate-300"
                      }`}
                    />
                  </div>
                  {isNameInvalid && (
                    <p className="mt-1.5 text-xs font-medium text-rose-700">
                      Please enter full name (at least 2 letters)
                    </p>
                  )}
                </div>

                {guestIdControl(index)}
              </div>
            );
          })}
        </div>

        {!isSignedIn && (
          <p className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            Valid government photo ID (Aadhaar, Passport, or Driving Licence)
            will be verified in person at check-in.
          </p>
        )}

        {guestIdConfirmation}
      </div>

      {/* CARD 2: Contact Information (when not booking for someone else) */}
      {!bookingForSomeoneElse && (
        <div className="space-y-6 rounded-2xl border border-[#e5e1d8] bg-white p-5 shadow-xs sm:p-6">
          <div className="border-b border-[#e5e1d8] pb-4">
            <h2 className="flex items-center gap-2.5 text-lg font-bold text-[#000615]">
              <Mail className="h-5 w-5 text-[#000615]" />
              Contact Information
            </h2>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Use these details to send your voucher and check-in alerts.
            </p>
          </div>

          <ContactFields
            idPrefix="lead"
            email={email}
            onEmailChange={setEmail}
            phone={phone}
            onPhoneChange={setPhone}
            emailError={emailError}
            phoneError={phoneError}
            hasAttemptedSubmit={hasAttemptedSubmit}
          />
        </div>
      )}

      {/* Trip Context Card (placed after required fields for above-the-fold priority) */}
      <div className="space-y-3 rounded-2xl border border-[#e5e1d8] bg-white p-5 shadow-xs sm:p-6">
        <div>
          <h2 className="text-sm font-bold text-[#141b2b]">
            Trip context <span className="font-normal text-slate-600">(optional)</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Helps the hotel personalize your stay additions and room preparation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          {[
            { id: "Couple", label: "Couple", icon: Users },
            { id: "Family", label: "Family", icon: Users },
            { id: "Business", label: "Business", icon: Briefcase },
            { id: "Friends / Group", label: "Friends", icon: Users },
            { id: "Solo", label: "Solo", icon: User },
            { id: "Special occasion", label: "Special occasion", icon: Cake },
          ].map(({ id, label, icon: Icon }) => {
            const isSelected = preferences.includes(id as TravelerCategory);
            return (
              <button
                key={id}
                type="button"
                disabled={guestsLocked}
                aria-pressed={isSelected}
                onClick={() => {
                  if (isSelected) {
                    setPreferences(preferences.filter((p) => p !== id));
                  } else {
                    setPreferences([
                      ...preferences.filter((p) => p !== id),
                      id as TravelerCategory,
                    ]);
                  }
                }}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  isSelected
                    ? "border-[#b48a3c] bg-[#fbf6ee] text-[#785d1c] shadow-xs"
                    : "border-[#e5e1d8] bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-3.5 w-3.5 opacity-75" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Collapsible Corporate & GST Billing Details */}
      <div>
        <button
          type="button"
          aria-expanded={showGstForm}
          aria-controls="gst-billing-panel"
          onClick={() => setShowGstForm(!showGstForm)}
          className="flex w-full items-center justify-between rounded-2xl border border-[var(--hk-border)] bg-white p-5 text-left transition hover:bg-slate-100/70"
        >
          <div className="flex items-center gap-3.5">
            <div className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-[#000615] shadow-xs">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#000615]">
                Corporate &amp; GST Billing Details{" "}
                <span className="font-normal text-slate-600">(Optional)</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Add GSTIN if you need an official business tax invoice for your
                company.
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4.5 w-4.5 text-slate-400 transition-transform duration-200 ${
              showGstForm ? "rotate-180" : ""
            }`}
          />
        </button>

        {showGstForm && (
          <div
            id="gst-billing-panel"
            className="mt-4 space-y-5 rounded-2xl border border-slate-200 bg-white p-6"
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="gst-company-name"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Registered Company Name
                </label>
                <input
                  id="gst-company-name"
                  name="gstCompanyName"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Acme Technologies Pvt Ltd"
                  aria-invalid={companyInvalid}
                  className={`w-full rounded-xl border bg-white px-4 py-3 text-sm outline-none focus:border-[#000615] ${
                    companyInvalid
                      ? "hk-input-error border-rose-400 bg-rose-50/20"
                      : "border-slate-300"
                  }`}
                />
                {companyInvalid && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    Enter registered company name
                  </p>
                )}
              </div>
              <div>
                <label
                  htmlFor="gst-tax-id"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  GST / Tax ID Number
                </label>
                <input
                  id="gst-tax-id"
                  name="gstTaxId"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value.toUpperCase())}
                  placeholder="22AAAAA0000A1Z5"
                  aria-invalid={gstinInvalid}
                  className={`w-full rounded-xl border bg-white px-4 py-3 font-mono text-sm uppercase outline-none focus:border-[#000615] ${
                    gstinInvalid
                      ? "hk-input-error border-rose-400 bg-rose-50/20"
                      : "border-slate-300"
                  }`}
                />
                {gstinInvalid && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    Enter valid 15-character GSTIN
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-5 border-t border-[#c4c6ce]/30 pt-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="gst-line1"
                  className="mb-1.5 block text-xs font-bold text-slate-600"
                >
                  Billing Address Line
                </label>
                <input
                  id="gst-line1"
                  name="gstAddressLine1"
                  value={billingAddress.line1}
                  onChange={(e) =>
                    setBillingAddress((c) => ({
                      ...c,
                      line1: e.target.value,
                    }))
                  }
                  placeholder="Street / Office Address"
                  aria-invalid={line1Invalid}
                  className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#000615] ${
                    line1Invalid
                      ? "hk-input-error border-rose-400 bg-rose-50/20"
                      : "border-slate-300"
                  }`}
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="gst-city"
                    className="mb-1.5 block text-xs font-bold text-slate-600"
                  >
                    City
                  </label>
                  <input
                    id="gst-city"
                    name="gstCity"
                    value={billingAddress.city}
                    onChange={(e) =>
                      setBillingAddress((c) => ({
                        ...c,
                        city: e.target.value,
                      }))
                    }
                    placeholder="City"
                    aria-invalid={cityInvalid}
                    className={`w-full rounded-xl border bg-white px-3 py-2.5 text-sm outline-none focus:border-[#000615] ${
                      cityInvalid
                        ? "hk-input-error border-rose-400 bg-rose-50/20"
                        : "border-slate-300"
                    }`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="gst-state"
                    className="mb-1.5 block text-xs font-bold text-slate-600"
                  >
                    State
                  </label>
                  <input
                    id="gst-state"
                    name="gstState"
                    value={billingAddress.state}
                    onChange={(e) =>
                      setBillingAddress((c) => ({
                        ...c,
                        state: e.target.value,
                      }))
                    }
                    placeholder="State"
                    aria-invalid={stateInvalid}
                    className={`w-full rounded-xl border bg-white px-3 py-2.5 text-sm outline-none focus:border-[#000615] ${
                      stateInvalid
                        ? "hk-input-error border-rose-400 bg-rose-50/20"
                        : "border-slate-300"
                    }`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="gst-postal"
                    className="mb-1.5 block text-xs font-bold text-slate-600"
                  >
                    PIN
                  </label>
                  <input
                    id="gst-postal"
                    name="gstPostalCode"
                    value={billingAddress.postalCode}
                    onChange={(e) =>
                      setBillingAddress((c) => ({
                        ...c,
                        postalCode: e.target.value,
                      }))
                    }
                    placeholder="PIN"
                    aria-invalid={postalInvalid}
                    className={`w-full rounded-xl border bg-white px-3 py-2.5 text-sm outline-none focus:border-[#000615] ${
                      postalInvalid
                        ? "hk-input-error border-rose-400 bg-rose-50/20"
                        : "border-slate-300"
                    }`}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
