import Link from "next/link";
import type { ComponentType } from "react";

type IconComponent = ComponentType<{ className?: string }>;

const footerColumns = {
  Company: ["About Us", "Careers", "Press & Media", "Sustainability"],
  Services: [
    "Helpkey for Business",
    "Travel Agents",
    "Meeting Spaces",
    "Concierge API",
  ],
  Support: ["Help Center", "Contact Us", "Privacy Policy", "Terms of Service"],
};

export function SiteFooter() {
  return (
    <footer className="border-t border-[rgba(196,198,206,0.7)] bg-white">
      <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-5 lg:px-10">
        <div className="lg:col-span-2">
          <Link
            href="/"
            className="flex items-center gap-2 text-[21px] font-bold tracking-[-0.03em] text-[var(--hk-navy-strong)]"
          >
            <KeyIcon className="h-4 w-4 text-[var(--hk-gold-strong)]" />
            Helpkey
          </Link>
          <p className="mt-6 max-w-[360px] text-[15px] leading-7 text-[var(--hk-muted)]">
            Premium business travel solutions for the modern executive. Find,
            book, and manage your corporate stays with ease.
          </p>
          <div className="mt-6 flex gap-4">
            <FooterIconLink href="/help" label="Help & Support" icon={ShareIcon} />
            <FooterIconLink href="/search" label="Explore Stays" icon={GlobeIcon} />
            <FooterIconLink href="/join" label="For Business" icon={BriefcaseIcon} />
          </div>
        </div>

        {Object.entries(footerColumns).map(([title, links]) => (
          <div key={title}>
            <h3 className="mb-6 text-[16px] font-bold text-[var(--hk-ink)]">
              {title}
            </h3>
            <div className="flex flex-col gap-4">
              {links.map((link) => (
                <Link
                  key={link}
                  href={link === "Privacy Policy" ? "/privacy-policy" : "/help"}
                  className="text-[14px] text-[var(--hk-muted)] hover:text-[var(--hk-navy-strong)]"
                >
                  {link}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-[rgba(196,198,206,0.7)] py-6">
        <div className="mx-auto flex max-w-[1280px] flex-col items-center justify-between gap-4 px-4 sm:px-6 md:flex-row lg:px-10">
          <p className="text-[12px] text-[var(--hk-muted)]">
            © {new Date().getFullYear()} Helpkey International. All rights reserved.
          </p>
          <div className="flex gap-6">
            <Link
              href="/help"
              className="text-[12px] text-[var(--hk-muted)] hover:text-[var(--hk-navy-strong)]"
            >
              Cookie Settings
            </Link>
            <Link
              href="/help"
              className="text-[12px] text-[var(--hk-muted)] hover:text-[var(--hk-navy-strong)]"
            >
              Site Map
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

function FooterIconLink({
  href,
  label,
  icon: Icon,
}: {
  href: string;
  label: string;
  icon: IconComponent;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--hk-surface-soft)] text-[var(--hk-navy-strong)] transition-colors hover:bg-[var(--hk-navy-strong)] hover:text-white"
    >
      <Icon className="h-5 w-5" />
    </Link>
  );
}

function KeyIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M14.5 8.5a4.5 4.5 0 1 1-8.63 1.75A4.5 4.5 0 0 1 14.5 8.5ZM14.5 8.5H22m-3.5 0v3.25m-3.25-3.25V12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ShareIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="18" cy="5" r="2.5" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="6" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="18" cy="19" r="2.5" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M8.3 10.9 15.7 6.1M8.3 13.1l7.4 4.8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GlobeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"
        stroke="currentColor"
        strokeWidth="1.75"
      />
    </svg>
  );
}

function BriefcaseIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="7" width="18" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"
        stroke="currentColor"
        strokeWidth="1.75"
      />
    </svg>
  );
}
