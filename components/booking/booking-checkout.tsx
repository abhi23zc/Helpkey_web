"use client";

import {
  CheckoutProgress,
  CheckoutReview,
  checkoutStepLabels,
  type CheckoutStep,
} from "./checkout-journey";
import { eligibleOffering } from "@/lib/stay/domain";
import {
  UnlistedRequestForm,
  type UnlistedDraft,
} from "@/components/stay/unlisted-request";
import { CheckoutPersonalization } from "@/components/stay/checkout-personalization";
import type {
  Selection,
  TravelerCategory,
  Offering,
} from "@/lib/stay/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GuestRules } from "@/components/hotel/guest-rules";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/query/keys";
import type { CheckoutDisplay, CheckoutInput } from "@/lib/booking/checkout";
import { GuestIdInput, resolveGuestId, useSavedGuestIds, type GuestIdChoice } from "@/components/guest-ids/guest-id-input";
import type { GuestIdSelection } from "@/lib/guest-ids/contracts";
import {
  clampGuests,
  guestLimits,
  quoteTermsKey,
  sameGuests,
  searchWithGuests,
  type GuestCounts,
} from "@/lib/booking/checkout-state";
import {
  ArrowLeft,
  BedDouble,
  Check,
  Clock,
  Info,
  Lock,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { SiteHeader } from "@/components/shared/site-header";
import { SiteFooter } from "@/components/shared/site-footer";
import { LoginModal } from "@/components/auth/login-modal";
import { useAuth } from "@/components/auth/auth-provider";
import { BookingSummary } from "./booking-summary";
import { GuestDetailsStep } from "./guest-details-step";
import { PriceBreakdown } from "./price-breakdown";
import {
  formatClock12h,
  formatDurationStayLabel,
  resolveCancellationDisplay,
  shortCheckoutDate,
  type CheckoutQuote,
} from "./checkout-types";

type Quote = CheckoutQuote;

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      name: string;
      order_id: string;
      handler: (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => void;
      modal?: { ondismiss: () => void };
    }) => { open: () => void };
  }
}

async function loadRazorpay() {
  if (window.Razorpay) return;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("Secure payment could not load. Please try again."));
    document.head.appendChild(script);
  });
}

export function BookingCheckout({
  initialInput,
  initialDisplay,
}: {
  initialInput: CheckoutInput | null;
  initialDisplay: CheckoutDisplay | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState<CheckoutStep>("details");
  const [furthestStep, setFurthestStep] = useState(0);
  const stageHeading = useRef<HTMLHeadingElement>(null);
  const { appUser, loading, refreshUser } = useAuth();
  // Guest counts are editable here. `guests` updates instantly for the UI;
  // `committedGuests` follows after a short pause and is what the quote, the
  // booking request and the page address use, so rapid +/- clicks cost one update.
  const [guests, setGuests] = useState<GuestCounts>(() => ({
    adults: initialInput?.adults ?? 2,
    children: initialInput?.children ?? 0,
    infants: initialInput?.infants ?? 0,
  }));
  const [selections, setSelections] = useState<Selection[]>([]);
  const [committedSelections, setCommittedSelections] = useState<Selection[]>(
    [],
  );
  const [unlistedRequests, setUnlistedRequests] = useState<UnlistedDraft[]>([]);
  const [preferences, setPreferences] = useState<TravelerCategory[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => setCommittedSelections(selections), 300);
    return () => clearTimeout(timer);
  }, [selections]);
  const [committedGuests, setCommittedGuests] = useState<GuestCounts>(guests);
  const input = useMemo(
    () =>
      initialInput
        ? {
            ...initialInput,
            ...committedGuests,
            customizationSelections: committedSelections,
            unlistedRequests,
          }
        : null,
    [initialInput, committedGuests, committedSelections, unlistedRequests],
  );
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null);
  const [holdSeconds, setHoldSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (!holdExpiresAt) return;
    const update = () =>
      setHoldSeconds(
        Math.max(0, Math.ceil((Date.parse(holdExpiresAt) - Date.now()) / 1000)),
      );
    queueMicrotask(update);
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [holdExpiresAt]);

  const [quoteChanged, setQuoteChanged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);

  // Details are kept for every guest slot ever shown in this visit, so adding a
  // removed guest back restores what was typed. Only the first `guests.adults`
  // entries are validated, shown and submitted.
  const [names, setNames] = useState<string[]>(() =>
    Array.from({ length: guests.adults }, (_, index) =>
      index === 0 ? (appUser?.fullName ?? "") : "",
    ),
  );
  const [guestIdChoices, setGuestIdChoices] = useState<Record<number, GuestIdChoice>>({});
  const [guestIdAuthorized, setGuestIdAuthorized] = useState(false);
  const { guests: savedGuestIds } = useSavedGuestIds(appUser?.uid ?? null);
  const resolvedIds = useRef(new WeakMap<GuestIdChoice, GuestIdSelection>());
  const submittedIds = useRef("");
  const [bookingForSomeoneElse, setBookingForSomeoneElse] = useState(false);
  const [bookingContactName, setBookingContactName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [showGstForm, setShowGstForm] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [billingAddress, setBillingAddress] = useState({
    line1: "",
    city: "",
    state: "",
    postalCode: "",
  });
  const [request, setRequest] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const bookingIdempotencyKey = useRef("");
  const lastQuoteFingerprint = useRef<string | null>(null);
  const lastTermsKey = useRef<string | null>(null);
  const lastQuoteChoices = useRef<string | null>(null);
  const [lastGoodQuote, setLastGoodQuote] = useState<Quote | null>(null);
  const [lastGoodGuests, setLastGoodGuests] = useState<GuestCounts | null>(
    null,
  );
  const guestCommitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [guestPanelOpen, setGuestPanelOpen] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<GuestCounts | null>(
    null,
  );

  const quoteQuery = useQuery({
    queryKey: queryKeys.checkoutQuote(input ?? {}),
    queryFn: ({ signal }) =>
      apiFetch<{ quote: Quote }>("/api/bookings/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal,
      }),
    enabled: Boolean(input),
    staleTime: (query) =>
      Math.max(
        0,
        Date.parse(query.state.data?.quote.expiresAt ?? "") -
          query.state.dataUpdatedAt,
      ),
    refetchInterval: (query) =>
      Math.max(
        1_000,
        Date.parse(query.state.data?.quote.expiresAt ?? "") - Date.now(),
      ),
    retry: false,
    placeholderData: keepPreviousData,
  });

  const optionsInput = useMemo(
    () => (input ? { ...input, customizationSelections: [] } : null),
    [input],
  );
  const optionsQuery = useQuery({
    queryKey: ["stay-options", optionsInput],
    queryFn: ({ signal }) =>
      apiFetch<{ offerings: Offering[]; startAt: string; timezone: string }>(
        "/api/bookings/personalization",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(optionsInput),
          signal,
        },
      ),
    enabled: Boolean(optionsInput),
    staleTime: 15000,
    retry: false,
  });
  if (quoteQuery.data?.quote && quoteQuery.data.quote !== lastGoodQuote)
    setLastGoodQuote(quoteQuery.data.quote);
  const quote = quoteQuery.data?.quote ?? lastGoodQuote;
  const quoteLoading = quoteQuery.isLoading || quoteQuery.isFetching;
  // True while the visible quote was priced for a different guest count than the
  // one now selected. Booking is blocked until the matching quote arrives.
  const quoteStale = Boolean(
    quote &&
    input &&
    (quote.adults !== input.adults ||
      quote.children !== input.children ||
      quote.infants !== input.infants),
  );
  const guestsPending = !sameGuests(guests, committedGuests) || quoteStale;
  // Remember the last guest count that priced successfully so a failed change
  // can be undone (state adjusted during render, guarded to avoid loops).
  if (quote && !quoteStale) {
    const priced = {
      adults: quote.adults,
      children: quote.children,
      infants: quote.infants,
    };
    if (!lastGoodGuests || !sameGuests(lastGoodGuests, priced))
      setLastGoodGuests(priced);
  }

  useEffect(() => {
    if (!quote) return;
    // The fingerprint also covers guest counts, so any change starts a fresh
    // booking attempt (new idempotency key). Consent is only withdrawn when the
    // price, payment split, timing, room/rate or cancellation rules changed.
    if (
      lastQuoteFingerprint.current &&
      lastQuoteFingerprint.current !== quote.fingerprint
    ) {
      bookingIdempotencyKey.current = "";
    }
    const termsKey = quoteTermsKey(quote);
    const choicesKey = JSON.stringify({
      adults: quote.adults,
      children: quote.children,
      infants: quote.infants,
      extras: quote.customizations.map((r) => [
        r.offeringId,
        r.variantId,
        r.quantity,
      ]),
    });
    if (lastTermsKey.current && lastTermsKey.current !== termsKey) {
      setTermsAccepted(false);
      setRulesAccepted(false);
      // Intentional guest/extra changes update the summary without an alarm.
      // Changed prices or terms for the same choices still require a warning.
      setQuoteChanged(lastQuoteChoices.current === choicesKey);
    }
    lastQuoteChoices.current = choicesKey;
    lastQuoteFingerprint.current = quote.fingerprint;
    lastTermsKey.current = termsKey;
  }, [quote]);

  useEffect(() => {
    // Account hydration can arrive after the form mounts; preserve edits.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setNames((current) =>
        current[0] || !appUser?.fullName
          ? current
          : [appUser.fullName, ...current.slice(1)],
      );
      setEmail((current) => current || appUser?.email || "");
      setPhone(
        (current) =>
          current || appUser?.phoneNumber?.replace(/^\+91/, "") || "",
      );
      setBookingContactName((current) => current || appUser?.fullName || "");
    });
    return () => {
      active = false;
    };
  }, [appUser?.email, appUser?.fullName, appUser?.phoneNumber]);

  // Validation details
  const activeNames = useMemo(
    () => names.slice(0, guests.adults),
    [names, guests.adults],
  );
  const nameErrors = useMemo(() => {
    return Array.from(
      { length: guests.adults },
      (_, index) => (names[index] ?? "").trim().length < 2,
    );
  }, [names, guests.adults]);

  const sharesGuestIds = activeNames.some((_, index) => guestIdChoices[index] && guestIdChoices[index].mode !== "in-person");
  const missingGuestIdImages = activeNames.some((_, index) => {
    const choice = guestIdChoices[index];
    return choice?.mode === "upload" && (!choice.front || !choice.back);
  });

  const emailError = useMemo(() => {
    return !/^\S+@\S+\.\S+$/.test(email);
  }, [email]);

  const phoneError = useMemo(() => {
    return !/^(?:\+91)?[6-9]\d{9}$/.test(phone.replace(/[\s-]/g, ""));
  }, [phone]);

  const bookingContactError = useMemo(() => {
    return bookingForSomeoneElse && bookingContactName.trim().length < 2;
  }, [bookingForSomeoneElse, bookingContactName]);

  const gstError = useMemo(() => {
    const hasAnyGstInput =
      Boolean(taxId.trim()) ||
      Boolean(companyName.trim()) ||
      Object.values(billingAddress).some((val) => Boolean(val.trim()));
    if (!showGstForm && !taxId) return false;
    if (showGstForm && !hasAnyGstInput) return false;
    return Boolean(
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(
        taxId.toUpperCase(),
      ) ||
        !companyName.trim() ||
        !Object.values(billingAddress).every((val) => Boolean(val.trim())),
    );
  }, [billingAddress, companyName, showGstForm, taxId]);

  const detailsError = useMemo(() => {
    if (guestsPending)
      return "Your guest changes are still updating. Please wait a moment.";
    if (nameErrors.some(Boolean))
      return "Please enter full legal names for all adult guests.";
    if (missingGuestIdImages) return "Choose both Aadhaar images or show ID at check-in.";
    if (sharesGuestIds && !guestIdAuthorized) return "Confirm permission to share the selected guest IDs.";
    if (emailError) return "Please enter a valid email address.";
    if (phoneError)
      return "Please enter a valid 10-digit Indian mobile number.";
    if (bookingContactError)
      return "Enter the primary booking contact’s full name.";
    if (gstError)
      return "Complete a valid GST business name, GSTIN, and billing address.";
    return "";
  }, [
    missingGuestIdImages,
    sharesGuestIds,
    guestIdAuthorized,
    bookingContactError,
    emailError,
    gstError,
    guestsPending,
    nameErrors,
    phoneError,
  ]);
  const formError =
    detailsError ||
    (!termsAccepted || !rulesAccepted
      ? "Accept the booking terms, cancellation policy, and house rules to confirm."
      : "");

  const hotelHref = input
    ? `/hotels/${input.propertySlug}?${new URLSearchParams({
        property: input.propertySlug,
        roomTypeId: input.roomTypeId,
        ratePlanId: input.ratePlanId,
        ...(quote ? { searchTotalPaise: String(quote.totalPaise) } : {}),
        bookingMode: input.bookingMode,
        ...(input.bookingMode === "hourly"
          ? {
              arrivalTime: input.arrivalTime ?? "",
              durationMinutes: String(input.durationMinutes ?? ""),
            }
          : { checkOut: input.checkOut ?? "" }),
        checkIn: input.checkIn,
        adults: String(input.adults),
        children: String(input.children),
        infants: String(input.infants),
      })}`
    : "/search";

  // --- Guest selector -------------------------------------------------------
  // Locked from the moment booking starts until a payment hold ends, because the
  // held booking is tied to the exact guests that were submitted.
  const guestsLocked = busy || (holdSeconds !== null && holdSeconds > 0);
  const childrenAllowed =
    initialDisplay?.propertyRules.childrenPolicy?.allowed !== false;
  const capacity = initialDisplay?.capacity ?? null;
  const limits = guestLimits(guests, capacity, childrenAllowed);

  const commitGuests = useCallback((next: GuestCounts) => {
    setCommittedGuests((current) =>
      sameGuests(current, next) ? current : next,
    );
    // Any change to the booking details is a new booking attempt.
    bookingIdempotencyKey.current = "";
    // Keep refresh, sharing, back-links and the browser history consistent.
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${searchWithGuests(window.location.search, next)}`,
    );
  }, []);

  useEffect(
    () => () => {
      if (guestCommitTimer.current) clearTimeout(guestCommitTimer.current);
    },
    [],
  );

  const applyGuests = (requested: GuestCounts) => {
    const next = clampGuests(requested, capacity, childrenAllowed);
    setGuests(next);
    setPendingRemoval(null);
    // Grow the detail slots, never shrink them, so removed guests can be restored.
    const grow = (current: string[]) =>
      current.length >= next.adults
        ? current
        : [...current, ...Array<string>(next.adults - current.length).fill("")];
    setNames(grow);
    setGuestIdChoices(current => Object.fromEntries(Object.entries(current).filter(([slot]) => Number(slot) < next.adults)));
    if (guestCommitTimer.current) clearTimeout(guestCommitTimer.current);
    guestCommitTimer.current = setTimeout(() => {
      guestCommitTimer.current = null;
      commitGuests(next);
    }, 400);
  };

  const requestGuests = (requested: GuestCounts) => {
    if (guestsLocked) return;
    if (requested.adults < guests.adults) {
      const leaving = guests.adults - 1;
      if (
        (names[leaving] ?? "").trim() ||
        (guestIdChoices[leaving] && guestIdChoices[leaving].mode !== "in-person")
      ) {
        setPendingRemoval(requested);
        return;
      }
    }
    applyGuests(requested);
  };

  const restoreGuests = () => {
    if (!lastGoodGuests || guestsLocked) return;
    if (guestCommitTimer.current) clearTimeout(guestCommitTimer.current);
    guestCommitTimer.current = null;
    setGuests(lastGoodGuests);
    setPendingRemoval(null);
    commitGuests(lastGoodGuests);
  };

  const selectionUpdating =
    JSON.stringify(selections) !== JSON.stringify(committedSelections);
  const extrasUnavailable = selections.some((selection) => {
    const offering = optionsQuery.data?.offerings.find(
      (o) => o.id === selection.offeringId,
    );
    return (
      !offering ||
      !eligibleOffering(
        offering,
        input?.roomTypeId ?? "",
        input?.bookingMode ?? "overnight",
        quote?.startAt ?? "",
      ) ||
      (selection.variantId === null
        ? offering.variants.length > 0
        : !offering.variants.some((v) => v.id === selection.variantId))
    );
  });
  const extrasBlocked =
    selections.length > 0 &&
    (optionsQuery.isError ||
      optionsQuery.isFetching ||
      extrasUnavailable ||
      quoteQuery.isError ||
      selectionUpdating ||
      quoteQuery.isFetching);

  function goToStep(next: CheckoutStep) {
    if (guestsLocked || next === step) return;
    if (next !== "details" && detailsError) {
      setHasAttemptedSubmit(true);
      setError(detailsError);
      setStep("details");
      const url = new URL(window.location.href);
      url.searchParams.set("step", "details");
      window.history.replaceState(null, "", url);
      requestAnimationFrame(() => {
        const field = document.querySelector<HTMLElement>(".hk-input-error");
        (field ?? stageHeading.current)?.focus();
        field?.scrollIntoView({ block: "center", behavior: "instant" });
      });
      return;
    }
    if (next === "review" && extrasBlocked) {
      setError(
        "Review or remove the selected extras before continuing. A current price is required.",
      );
      return;
    }
    setError("");
    setHasAttemptedSubmit(false);
    setFurthestStep((old) =>
      Math.max(old, next === "review" ? 2 : next === "extras" ? 1 : 0),
    );
    setStep(next);
    const url = new URL(window.location.href);
    url.searchParams.set("step", next);
    window.history.pushState(null, "", url);
    requestAnimationFrame(() => {
      stageHeading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  }

  useEffect(() => {
    // No guest/identity data is persisted. A reload starts with guest details.
    const url = new URL(window.location.href);
    url.searchParams.set("step", "details");
    window.history.replaceState(null, "", url);
  }, []);
  useEffect(() => {
    function pop() {
      const value = new URLSearchParams(window.location.search).get("step");
      const requested: CheckoutStep =
        value === "extras" || value === "review" ? value : "details";
      const next = guestsLocked
        ? step
        : detailsError
          ? "details"
          : requested === "review" && extrasBlocked
            ? "extras"
            : requested;
      setStep(next);
      const url = new URL(window.location.href);
      url.searchParams.set("step", next);
      window.history.replaceState(null, "", url);
      requestAnimationFrame(() => stageHeading.current?.focus());
    }
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [detailsError, extrasBlocked, guestsLocked, step]);

  const submit = async () => {
    if (step !== "review" || quoteQuery.isError) return;
    if (detailsError) {
      goToStep("details");
      return;
    }
    if (extrasBlocked) {
      goToStep("extras");
      return;
    }
    if (selectionUpdating || quoteQuery.isFetching) return;
    if (!appUser) {
      setLogin(true);
      return;
    }
    setHasAttemptedSubmit(true);

    if (!input || !quote || formError) {
      setError(formError || "This stay is not ready to book.");
      // Scroll smoothly to first invalid field
      const firstInvalid = document.querySelector(".hk-input-error");
      if (firstInvalid) {
        firstInvalid.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    setBusy(true);
    setError("");
    setQuoteChanged(false);

    try {
      const adults: GuestIdSelection[] | undefined = sharesGuestIds ? [] : undefined;
      if (adults) {
        for (const [index, name] of activeNames.entries()) {
          const choice = guestIdChoices[index];
          if (choice && resolvedIds.current.has(choice)) {
            adults.push(resolvedIds.current.get(choice) ?? null);
            continue;
          }
          const selection = await resolveGuestId(choice, name);
          if (choice) resolvedIds.current.set(choice, selection);
          adults.push(selection);
        }
      }
      const selectedIds = JSON.stringify(adults ?? []);
      if (submittedIds.current !== selectedIds) bookingIdempotencyKey.current = "";
      submittedIds.current = selectedIds;
      if (!bookingIdempotencyKey.current) {
        bookingIdempotencyKey.current = crypto.randomUUID();
      }
      const cleanPhone = phone.replace(/\D/g, "").replace(/^91/, "");
      const body = {
        ...input,
        travelerPreferences: preferences,
        expectedTotalPaise: quote.totalPaise,
        quoteFingerprint: quote.fingerprint,
        quoteExpiresAt: quote.expiresAt,
        paymentMethod:
          quote.ratePlan.paymentMode === "pay_at_property"
            ? "pay_at_property"
            : "online",
        leadEmail: email,
        leadPhone: `+91${cleanPhone}`,
        adultGuestNames: activeNames.map((name) => name.trim()),
        ...(adults ? { guestIds: { authorized: guestIdAuthorized, adults } } : {}),
        bookingContact: bookingForSomeoneElse
          ? {
              name: bookingContactName.trim(),
              email,
              phone: `+91${cleanPhone}`,
            }
          : undefined,
        specialRequest: [request.trim()].filter(Boolean).join("\n"),
        billing:
          showGstForm && taxId
            ? {
                legalName: companyName.trim(),
                gstin: taxId.trim().toUpperCase(),
                address: billingAddress,
              }
            : null,
        termsAccepted,
      };

      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": bookingIdempotencyKey.current,
        },
        body: JSON.stringify(body),
      });

      const result = (await response.json()) as {
        error?: string | { code: string; message: string };
        code?: string;
        bookingId?: string;
        confirmationCode?: string;
        expiresAt?: string;
        requiresPayment?: boolean;
        razorpay?: {
          keyId: string;
          amount: number;
          currency: string;
          name: string;
          orderId: string;
        };
      };

      if (result.code === "QUOTE_CHANGED") {
        bookingIdempotencyKey.current = "";
        setTermsAccepted(false);
        setRulesAccepted(false);
        setQuoteChanged(true);
        void quoteQuery.refetch();
        setBusy(false);
        return;
      }
      if (result.code === "GUEST_ID_UNAVAILABLE" || (typeof result.error === "object" && result.error.code) === "GUEST_ID_UNAVAILABLE") {
        resolvedIds.current = new WeakMap();
        bookingIdempotencyKey.current = "";
        goToStep("details");
        throw new Error("A guest ID expired or was removed. Choose it again or show ID at check-in.");
      }
      if (!response.ok || !result.bookingId || !result.confirmationCode) {
        throw new Error(typeof result.error === "string" ? result.error : result.error?.message ?? "Unable to create booking.");
      }
      const bookingId = result.bookingId;
      if (result.requiresPayment) {
        setHoldExpiresAt(result.expiresAt ?? null);
        await loadRazorpay();
        if (!window.Razorpay || !result.razorpay) {
          throw new Error("Secure payment is unavailable.");
        }
        new window.Razorpay({
          key: result.razorpay.keyId,
          amount: result.razorpay.amount,
          currency: result.razorpay.currency,
          name: result.razorpay.name,
          order_id: result.razorpay.orderId,
          handler: async (payment) => {
            const verified = await fetch(
              `/api/bookings/${result.bookingId}/verify-payment`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payment),
              },
            );
            if (!verified.ok) {
              setError(
                "Payment was received but could not be verified. Please contact Helpkey support.",
              );
              setBusy(false);
              return;
            }
            setHoldExpiresAt(null);
            setBusy(false);
            void refreshUser();
            router.replace(`/trips/${encodeURIComponent(bookingId)}`);
          },
          modal: { ondismiss: () => setBusy(false) },
        }).open();
        return;
      }
      setHoldExpiresAt(null);
      setBusy(false);
      void refreshUser();
      router.replace(`/trips/${encodeURIComponent(bookingId)}`);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to create booking.",
      );
      setBusy(false);
    }
  };

  if (!initialInput || !initialDisplay) {
    return (
      <main className="flex min-h-screen flex-col bg-[#f8f7f3] text-[#141b2b]">
        <SiteHeader showAudienceToggle={false} onLoginClick={() => setLogin(true)} />
        <div className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center px-5 py-20 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-[#000615] shadow-xs">
            <BedDouble className="h-7 w-7" />
          </div>
          <h1 className="text-3xl font-extrabold text-[#000615]">
            Your stay selection is incomplete
          </h1>
          <p className="mt-3 text-sm text-[#44474d]">
            Please choose a room and dates from the hotel page before continuing to checkout.
          </p>
          <Link
            href="/search"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#000615] px-6 py-3 text-sm font-bold text-white shadow-md transition hover:bg-[#0b1f3a]"
          >
            <ArrowLeft className="h-4 w-4" />
            Browse Stays
          </Link>
        </div>
        <SiteFooter />
        <LoginModal isOpen={login} onClose={() => setLogin(false)} />
      </main>
    );
  }

  if (error && !quote && !quoteLoading) {
    return (
      <main className="flex min-h-screen flex-col bg-[#f8f7f3] text-[#141b2b]">
        <SiteHeader showAudienceToggle={false} onLoginClick={() => setLogin(true)} />
        <div className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center px-5 py-20 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-[#000615] shadow-xs">
            <BedDouble className="h-7 w-7" />
          </div>
          <h1 className="text-3xl font-extrabold text-[#000615]">
            This stay is no longer available
          </h1>
          <p className="mt-3 text-sm text-[#44474d]">{error}</p>
          <Link
            href="/search"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#000615] px-6 py-3 text-sm font-bold text-white shadow-md transition hover:bg-[#0b1f3a]"
          >
            <ArrowLeft className="h-4 w-4" />
            Browse Other Stays
          </Link>
        </div>
        <SiteFooter />
        <LoginModal isOpen={login} onClose={() => setLogin(false)} />
      </main>
    );
  }

  const handleToggleBookingForSomeoneElse = (checked: boolean) => {
    setBookingForSomeoneElse(checked);
    setGuestIdChoices(current => ({ ...current, 0: { mode: "in-person" } }));
    setGuestIdAuthorized(false);
    if (checked) {
      if (appUser?.fullName && names[0]?.trim() === appUser.fullName.trim()) {
        setNames((curr) => ["", ...curr.slice(1)]);
      }
      if (
        appUser?.fullName &&
        bookingContactName.trim() === appUser.fullName.trim()
      ) {
        setBookingContactName("");
      }
    } else {
      if (!names[0]?.trim() && appUser?.fullName) {
        setNames((curr) => [appUser.fullName, ...curr.slice(1)]);
      }
      if (!bookingContactName.trim() && appUser?.fullName) {
        setBookingContactName(appUser.fullName);
      }
    }
  };

  const reviewCheckIn = quote?.checkIn ?? initialDisplay.checkIn;
  const reviewCheckOut = quote?.checkOut ?? initialDisplay.checkOut;
  const reviewArrival = quote?.arrivalTime ?? initialDisplay.arrivalTime;
  const reviewDeparture = quote?.departureTime ?? initialDisplay.departureTime;
  const reviewDuration = quote?.durationMinutes ?? initialDisplay.durationMinutes;
  const reviewNights = quote?.nights ?? initialDisplay.nights;
  const reviewIsHourly = (quote?.bookingMode ?? initialDisplay.bookingMode) === "hourly";
  const totalGuestCount = guests.adults + guests.children + guests.infants;
  const staySchedule = reviewIsHourly
    ? reviewCheckOut !== reviewCheckIn
      ? `${shortCheckoutDate(reviewCheckIn)} ${formatClock12h(reviewArrival)} → ${shortCheckoutDate(reviewCheckOut)} ${formatClock12h(reviewDeparture)} (${formatDurationStayLabel(reviewDuration)})`
      : `${shortCheckoutDate(reviewCheckIn)} · ${formatClock12h(reviewArrival)} → ${formatClock12h(reviewDeparture)} (${formatDurationStayLabel(reviewDuration)})`
    : `${shortCheckoutDate(reviewCheckIn)} (${formatClock12h(reviewArrival)}) → ${shortCheckoutDate(reviewCheckOut)} (${formatClock12h(reviewDeparture)}) · ${reviewNights} ${reviewNights === 1 ? "night" : "nights"}`;
  const stayGuestText = `${totalGuestCount} ${totalGuestCount === 1 ? "guest" : "guests"}`;
  const policyDisplay = resolveCancellationDisplay(
    quote?.cancellationPolicy ?? null,
    quote?.currency ?? "INR",
    quote?.startAt,
    quote?.timezone ?? initialDisplay.timezone,
  );

  return (
    <main className="hk-checkout flex min-h-screen flex-col bg-[var(--hk-ivory)] pb-24 text-[var(--hk-ink)] lg:pb-0">
      <SiteHeader showAudienceToggle={false} onLoginClick={() => setLogin(true)} />

      {quoteChanged && (
        <div className="bg-amber-50 border-b border-amber-200/80 px-4 py-3">
          <div className="mx-auto max-w-[1280px] flex items-center gap-2 text-xs font-semibold text-amber-900">
            <Info className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              The price or stay rules were updated. Please review the refreshed
              stay details and accept terms before confirming.
            </span>
          </div>
        </div>
      )}

      {holdSeconds !== null && (
        <div className="bg-[#fbf7ee] border-b border-[#e8d9b5] px-4 py-2.5">
          <div className="mx-auto max-w-[1280px] flex items-center justify-between text-xs font-bold text-[#785d1c]">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#b48a3c]" />
              {holdSeconds > 0
                ? `Room reserved temporarily for ${Math.floor(holdSeconds / 60)}:${String(holdSeconds % 60).padStart(2, "0")}`
                : "Your payment hold has expired. Check Trips for status."}
            </span>
            <span className="text-[11px] font-medium text-[#785d1c]/80">
              Guaranteed availability
            </span>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-[1280px] px-4 pt-4 pb-12 sm:px-6 sm:pt-6 sm:pb-14 lg:px-10 lg:pt-6 lg:pb-16">
        <header className="mb-6 sm:mb-8">
          <Link
            href={hotelHref}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#000615] transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to hotel
          </Link>
          {step !== "extras" && (
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--hk-gold)]">
              Your next stay, made simple
            </p>
          )}
          <h1
            ref={stageHeading}
            tabIndex={-1}
            className="scroll-mt-28 text-2xl font-extrabold tracking-tight text-[#000615] outline-none sm:text-3xl"
          >
            {checkoutStepLabels[step]}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
            {step === "details"
              ? "A few details, then you’re one step closer to checking in."
              : step === "extras"
                ? "Little comforts. Special moments. All optional."
                : "Everything in one place. Take a moment to make sure it’s right."}
          </p>

          {/* Stepper aligned cleanly with the 8-column form stack below */}
          <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 lg:gap-8">
            <div className="lg:col-span-8">
              <CheckoutProgress
                furthestStep={furthestStep}
                step={step}
                locked={guestsLocked}
                onChange={goToStep}
              />
            </div>
          </div>

          {step !== "review" && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3 text-xs lg:hidden">
              <p className="font-bold text-[#000615]">
                {initialDisplay.propertyName} · {initialDisplay.roomType.name}
              </p>
              <p className="mt-1 leading-5 text-slate-600">
                {staySchedule} · {stayGuestText}
              </p>
            </div>
          )}
        </header>
        {quoteQuery.isError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            {quoteQuery.error instanceof Error
              ? quoteQuery.error.message
              : "We couldn’t refresh your price."}
            <button
              type="button"
              onClick={() => void quoteQuery.refetch()}
              className="ml-2 min-h-11 font-semibold underline"
            >
              Refresh stay price
            </button>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Form Details & Trust Badges */}
          <section className="min-w-0 space-y-5 lg:col-span-8">
            {step === "details" && (
              <GuestDetailsStep
                preferences={preferences}
                setPreferences={setPreferences}
                guestsLocked={guestsLocked}
                authLoading={loading}
                isSignedIn={Boolean(appUser)}
                onOpenLogin={() => setLogin(true)}
                bookingForSomeoneElse={bookingForSomeoneElse}
                onToggleBookingForSomeoneElse={handleToggleBookingForSomeoneElse}
                guestPanelOpen={guestPanelOpen}
                setGuestPanelOpen={setGuestPanelOpen}
                guests={guests}
                committedGuests={committedGuests}
                limits={limits}
                childrenAllowed={childrenAllowed}
                capacity={capacity}
                requestGuests={requestGuests}
                pendingRemoval={pendingRemoval}
                setPendingRemoval={setPendingRemoval}
                applyGuests={applyGuests}
                guestsPending={guestsPending}
                quoteError={quoteQuery.isError ? (quoteQuery.error instanceof Error ? quoteQuery.error.message : "We could not confirm this stay for your guests.") : null}
                lastGoodGuests={lastGoodGuests}
                restoreGuests={restoreGuests}
                hotelHref={hotelHref}
                activeNames={activeNames}
                names={names}
                setNames={setNames}
                nameErrors={nameErrors}
                onGuestNameEdited={index => {
                  setGuestIdChoices(current => ({ ...current, [index]: { mode: "in-person" } }));
                  setGuestIdAuthorized(false);
                }}
                guestIdControl={index => appUser ? (
                  <GuestIdInput guests={savedGuestIds} choice={guestIdChoices[index]} onChange={choice => {
                    setGuestIdChoices(current => ({ ...current, [index]: choice }));
                    if (choice.mode !== guestIdChoices[index]?.mode || (choice.mode === "upload" && guestIdChoices[index]?.mode === "upload" && choice.save !== guestIdChoices[index].save)) setGuestIdAuthorized(false);
                  }} onSaved={guest => {
                    setNames(current => current.map((name, slot) => slot === index ? guest.name : name));
                    setGuestIdChoices(current => ({ ...current, [index]: { mode: "saved", guest } }));
                    setGuestIdAuthorized(false);
                  }} />
                ) : null}
                guestIdConfirmation={sharesGuestIds && (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e5e1d8] bg-[#fbf7ee]/60 p-3.5 text-xs text-slate-700 leading-relaxed">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#000615]"
                      checked={guestIdAuthorized}
                      onChange={event => setGuestIdAuthorized(event.target.checked)}
                    />
                    <span>
                      I confirm these adults gave me permission to share their images with {initialDisplay.propertyName} and Helpkey staff for check-in, and to keep any IDs selected for future bookings.
                    </span>
                  </label>
                )}
                hasAttemptedSubmit={hasAttemptedSubmit}
                bookingContactName={bookingContactName}
                setBookingContactName={setBookingContactName}
                bookingContactError={bookingContactError}
                email={email}
                setEmail={setEmail}
                emailError={emailError}
                phone={phone}
                setPhone={setPhone}
                phoneError={phoneError}
                showGstForm={showGstForm}
                setShowGstForm={setShowGstForm}
                companyName={companyName}
                setCompanyName={setCompanyName}
                taxId={taxId}
                setTaxId={setTaxId}
                billingAddress={billingAddress}
                setBillingAddress={setBillingAddress}
                gstError={gstError}
                onSubmitForm={() => goToStep("extras")}
              />
            )}
            {step === "extras" && (
              <>
                <CheckoutPersonalization
                  roomTypeId={input?.roomTypeId ?? ""}
                  bookingMode={input?.bookingMode ?? "overnight"}
                  quote={quote}
                  offerings={optionsQuery.data?.offerings ?? []}
                  selections={selections}
                  setSelections={setSelections}
                  preferences={preferences}
                  setPreferences={setPreferences}
                  locked={guestsLocked}
                  updating={selectionUpdating || quoteQuery.isFetching}
                  optionsLoading={optionsQuery.isFetching}
                  optionsError={optionsQuery.isError}
                  priceError={quoteQuery.isError}
                  retry={() => void optionsQuery.refetch()}
                />
                {unlistedRequests.map((r, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#000615]">{r.name}</p>
                      {r.note && (
                        <p className="mt-0.5 truncate text-xs text-slate-600">{r.note}</p>
                      )}
                      <p className="mt-0.5 text-xs text-slate-600">
                        {r.neededAt
                          ? `${new Date(r.neededAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: quote?.timezone ?? "Asia/Kolkata" })} · `
                          : ""}
                        Awaiting hotel review / quote · Not included in payment
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={guestsLocked}
                      className="text-xs font-semibold text-slate-500 underline hover:text-rose-600"
                      onClick={() =>
                        setUnlistedRequests((old) =>
                          old.filter((_, j) => i !== j),
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <UnlistedRequestForm
                  timezone={quote?.timezone ?? "Asia/Kolkata"}
                  minDateTime={
                    reviewCheckIn && reviewArrival
                      ? `${reviewCheckIn}T${reviewArrival}`
                      : undefined
                  }
                  maxDateTime={
                    reviewCheckOut && reviewDeparture
                      ? `${reviewCheckOut}T${reviewDeparture}`
                      : undefined
                  }
                  disabled={guestsLocked || unlistedRequests.length >= 5}
                  onAdd={(v) => setUnlistedRequests((old) => [...old, v])}
                />
                {/* Special Requests */}
                <details
                  id="special-requests-section"
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <summary className="min-h-6 cursor-pointer text-sm font-semibold text-[var(--hk-navy)]">
                    Anything else the hotel should know?{" "}
                    <span className="font-normal text-[var(--hk-muted)]">
                      · Optional
                    </span>
                  </summary>
                  {/* Preset Pills */}
                  <textarea
                    id="special-requests-note"
                    name="specialRequest"
                    value={request}
                    onChange={(e) => setRequest(e.target.value)}
                    rows={3}
                    placeholder="Any specific room preference or arrival note..."
                    aria-label="Note for the hotel"
                    disabled={guestsLocked}
                    className="mt-4 w-full resize-none rounded-2xl border border-slate-200 bg-white p-4 text-sm text-[#141b2b] outline-none transition focus:border-[#000615] focus:ring-2 focus:ring-[#000615]/10 placeholder:text-slate-400 leading-relaxed"
                  />
                  <p className="text-xs text-slate-400">
                    Requests are forwarded to the property after confirmation
                    and are subject to availability.
                  </p>
                </details>
              </>
            )}
            {step === "review" && (
              <>
                <CheckoutReview
                  names={activeNames}
                  email={email}
                  phone={phone}
                  contactName={
                    bookingForSomeoneElse ? bookingContactName : null
                  }
                  requests={quote?.customizations ?? []}
                  currency={quote?.currency ?? "INR"}
                  notes={request}
                  billing={taxId ? `${companyName} · ${taxId}` : null}
                  onEdit={goToStep}
                  locked={guestsLocked}
                  propertyName={initialDisplay.propertyName}
                  roomName={initialDisplay.roomType.name}
                  propertyCoverImageUrl={initialDisplay.propertyCoverImageUrl}
                  stayLabel={`${staySchedule} · ${stayGuestText}`}
                  staySchedule={staySchedule}
                  stayGuestSummary={stayGuestText}
                  amenities={[
                    ...(quote?.includedAmenities.roomAmenities ?? []),
                    ...(quote?.includedAmenities.propertyAmenities ?? []),
                    ...(quote?.includedAmenities.rateInclusions ?? []),
                  ].map((a) => a.label)}
                  cancellationTitle={policyDisplay.title}
                  cancellation={policyDisplay.text}
                  rules={
                    initialDisplay?.propertyRules ? (
                      <GuestRules property={initialDisplay.propertyRules} />
                    ) : (
                      <p>Present a valid government ID at check-in.</p>
                    )
                  }
                />
                {quote && (
                  <div className="rounded-2xl border border-[var(--hk-border)] bg-white p-5 lg:hidden">
                    <h2 className="mb-4 font-bold text-[var(--hk-navy)]">
                      Price breakdown
                    </h2>
                    <PriceBreakdown quote={quote} />
                  </div>
                )}
                {/* Confirmation Agreement Card */}
                <div className="rounded-2xl border border-[#e5e1d8] bg-white shadow-xs overflow-hidden">
                  {/* Header */}
                  <div className="border-b border-[#e5e1d8] bg-[#fbf7ee] px-5 py-3.5">
                    <h2 className="text-sm font-bold text-[#141b2b] flex items-center gap-2">
                      <Lock className="h-4 w-4 text-[#b48a3c]" />
                      Confirm & agree to continue
                    </h2>
                  </div>

                  <div className="p-5 space-y-3">
                    {/* Trust badges row */}
                    <div className="grid grid-cols-3 gap-2 mb-4">
                      {[
                        { icon: ShieldCheck, text: "Secure payment" },
                        { icon: Lock, text: "Data encrypted" },
                        { icon: UserCheck, text: "Verified hotel" },
                      ].map(({ icon: Icon, text }) => (
                        <div
                          key={text}
                          className="flex flex-col items-center gap-1.5 rounded-xl border border-[#e5e1d8] bg-slate-50/60 py-3 text-center"
                        >
                          <Icon className="h-4 w-4 text-[#b48a3c]" />
                          <span className="text-[10px] font-semibold text-slate-600">
                            {text}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Checkbox 1: Terms */}
                    <label
                      className={`flex items-start gap-3 rounded-xl p-3.5 cursor-pointer transition-all duration-200 border ${
                        hasAttemptedSubmit && !termsAccepted
                          ? "border-rose-300 bg-rose-50/30"
                          : termsAccepted
                            ? "border-[#0b1f3a]/30 bg-[#fbf7ee]/60"
                            : "border-[#e5e1d8] bg-white hover:bg-slate-50/80"
                      }`}
                    >
                      <div className="relative mt-0.5 shrink-0">
                        <input
                          id="checkout-terms-checkbox"
                          name="termsAccepted"
                          type="checkbox"
                          checked={termsAccepted}
                          onChange={(e) => setTermsAccepted(e.target.checked)}
                          className="sr-only"
                        />
                        <div
                          className={`h-5 w-5 rounded-md border-2 flex items-center justify-center transition-all ${
                            termsAccepted
                              ? "border-[#0b1f3a] bg-[#0b1f3a]"
                              : hasAttemptedSubmit
                                ? "border-rose-400 bg-white"
                                : "border-slate-300 bg-white"
                          }`}
                        >
                          {termsAccepted && (
                            <Check className="h-3 w-3 stroke-[3] text-white" />
                          )}
                        </div>
                      </div>
                      <span className="text-xs text-slate-700 leading-relaxed">
                        I agree to the Helpkey{" "}
                        <Link
                          href="/help"
                          target="_blank"
                          className="font-bold text-[#0b1f3a] underline hover:text-[#b48a3c]"
                        >
                          Terms of Service
                        </Link>{" "}
                        and{" "}
                        <Link
                          href="/privacy-policy"
                          target="_blank"
                          className="font-bold text-[#0b1f3a] underline hover:text-[#b48a3c]"
                        >
                          Privacy Policy
                        </Link>{" "}
                        and acknowledge the property cancellation policy.
                      </span>
                    </label>

                    {/* Checkbox 2: House rules */}
                    <label
                      className={`flex items-start gap-3 rounded-xl p-3.5 cursor-pointer transition-all duration-200 border ${
                        hasAttemptedSubmit && !rulesAccepted
                          ? "border-rose-300 bg-rose-50/30"
                          : rulesAccepted
                            ? "border-[#0b1f3a]/30 bg-[#fbf7ee]/60"
                            : "border-[#e5e1d8] bg-white hover:bg-slate-50/80"
                      }`}
                    >
                      <div className="relative mt-0.5 shrink-0">
                        <input
                          id="checkout-rules-checkbox"
                          name="rulesAccepted"
                          type="checkbox"
                          checked={rulesAccepted}
                          onChange={(e) => setRulesAccepted(e.target.checked)}
                          className="sr-only"
                        />
                        <div
                          className={`h-5 w-5 rounded-md border-2 flex items-center justify-center transition-all ${
                            rulesAccepted
                              ? "border-[#0b1f3a] bg-[#0b1f3a]"
                              : hasAttemptedSubmit
                                ? "border-rose-400 bg-white"
                                : "border-slate-300 bg-white"
                          }`}
                        >
                          {rulesAccepted && (
                            <Check className="h-3 w-3 stroke-[3] text-white" />
                          )}
                        </div>
                      </div>
                      <span className="text-xs text-slate-700 leading-relaxed">
                        I confirm that all staying guests meet the
                        property&apos;s check-in age, ID verification, and
                        house-rule requirements.
                      </span>
                    </label>

                    {/* Validation error */}
                    {hasAttemptedSubmit && formError && !error && (
                      <div
                        role="alert"
                        className="flex items-center gap-2.5 rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-800"
                      >
                        <span className="h-2 w-2 shrink-0 rounded-full bg-rose-600" />
                        <span>{formError}</span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
            {step !== "details" && (
              <button
                type="button"
                disabled={guestsLocked}
                onClick={() =>
                  goToStep(step === "review" ? "extras" : "details")
                }
                className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--hk-muted)]"
              >
                <ArrowLeft className="h-4 w-4" />
                {step === "review"
                  ? "Back to additions"
                  : "Back to guest details"}
              </button>
            )}
          </section>

          {/* Right Column: Sticky Booking Summary Card */}
          <BookingSummary
            display={initialDisplay}
            quote={quote}
            busy={busy}
            step={step}
            onSkipExtras={() => goToStep("review")}
            appUserReady={Boolean(appUser)}
            guestCount={guests.adults + guests.children + guests.infants}
            updating={
              guestsPending || selectionUpdating || quoteQuery.isFetching
            }
            actionLabel={
              step === "details"
                ? "Continue to personalize"
                : step === "extras"
                  ? "Continue to review"
                  : undefined
            }
            actionBlocked={
              quoteQuery.isError || (step === "extras" && extrasBlocked)
            }
            selectedCount={selections.reduce(
              (sum, selection) => sum + selection.quantity,
              0,
            )}
            unlistedCount={unlistedRequests.length}
            onSubmit={() =>
              step === "details"
                ? goToStep("extras")
                : step === "extras"
                  ? goToStep("review")
                  : void submit()
            }
            quoteError={
              quoteQuery.error instanceof Error ? quoteQuery.error.message : ""
            }
            onRetry={() => void quoteQuery.refetch()}
          />
        </div>
      </div>

      <SiteFooter />
      <LoginModal isOpen={login} onClose={() => setLogin(false)} />
    </main>
  );
}

