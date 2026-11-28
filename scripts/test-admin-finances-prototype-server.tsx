/** Standalone interactive preview server for Admin Finances Redesign Prototype. */
import { build, type Plugin } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const nextShimPlugin: Plugin = {
  name: "next-browser-shims",
  setup(b) {
    b.onResolve({ filter: /^next\/(navigation|link)$/ }, (args) => ({
      path: args.path,
      namespace: "next-shim",
    }));
    b.onLoad({ filter: /.*/, namespace: "next-shim" }, (args) => {
      if (args.path === "next/link") {
        return {
          contents: `
            import React from "react";
            export default function Link({ href, children, onClick, ...rest }) {
              return React.createElement("a", {
                href: typeof href === "string" ? href : String(href),
                onClick: (e) => {
                  onClick?.(e);
                  if (!e.defaultPrevented && typeof href === "string" && href.startsWith("/")) {
                    e.preventDefault();
                    window.history.pushState({}, "", href);
                    window.dispatchEvent(new Event("popstate"));
                  }
                },
                ...rest,
              }, children);
            }
          `,
          loader: "jsx",
          resolveDir: process.cwd(),
        };
      }
      return {
        contents: `
          import { useSyncExternalStore } from "react";
          function subscribe(cb) {
            window.addEventListener("popstate", cb);
            return () => window.removeEventListener("popstate", cb);
          }
          export function usePathname() {
            return useSyncExternalStore(subscribe, () => window.location.pathname, () => "/admin/finances/prototype");
          }
          export function useSearchParams() {
            const search = useSyncExternalStore(subscribe, () => window.location.search, () => "");
            return new URLSearchParams(search);
          }
          export function useRouter() {
            return {
              push(url) { window.history.pushState({}, "", url); window.dispatchEvent(new Event("popstate")); },
              replace(url) { window.history.replaceState({}, "", url); window.dispatchEvent(new Event("popstate")); },
              back() { window.history.back(); },
            };
          }
        `,
        loader: "jsx",
        resolveDir: process.cwd(),
      };
    });
  },
};

async function main() {
  const bundle = await build({
    stdin: {
      contents: `
        import React, { useState } from "react";
        import { createRoot } from "react-dom/client";
        import { Building2, LayoutDashboard, Menu, ShieldCheck, Users, WalletCards, X } from "lucide-react";
        import { AdminFinancesPrototype } from "@/components/admin/finances-prototype/admin-finances-prototype";

        function PreviewShell() {
          const [mobileNavOpen, setMobileNavOpen] = useState(false);
          const navItems = [
            { label: "Finances (Unified)", active: true, icon: WalletCards },
            { label: "Dashboard", active: false, icon: LayoutDashboard },
            { label: "Partners", active: false, icon: ShieldCheck },
            { label: "Properties", active: false, icon: Building2 },
            { label: "Users", active: false, icon: Users },
          ];
          return (
            <div className="min-h-screen bg-[#f7f4ee] text-[#111827] lg:pl-64">
              <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-[#0a1f3c] text-[#d6e3ff] shadow-xl lg:flex">
                <div className="flex h-20 items-center gap-3 bg-[#06142b] px-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d8b46a] text-[#06142b]">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 text-lg font-bold text-white">
                      Helpkey
                      <span className="rounded bg-[#9a6b18] px-1.5 py-0.5 text-[11px] font-bold uppercase text-white">Admin</span>
                    </div>
                    <p className="text-xs text-[#7587a7]">Finance prototype</p>
                  </div>
                </div>
                <nav className="flex-1 space-y-1.5 px-3 py-4">
                  {navItems.map((n) => {
                    const Icon = n.icon;
                    return (
                      <div
                        key={n.label}
                        className={
                          n.active
                            ? "flex items-center gap-3 rounded-xl border-l-2 border-[#d8b46a] bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white"
                            : "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-medium text-[#b5c7ea] opacity-75"
                        }
                      >
                        <Icon className={n.active ? "h-4 w-4 text-[#d8b46a]" : "h-4 w-4"} />
                        <span>{n.label}</span>
                      </div>
                    );
                  })}
                </nav>
              </aside>
              {mobileNavOpen && (
                <div className="fixed inset-0 z-50 lg:hidden">
                  <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileNavOpen(false)} />
                  <nav className="fixed inset-y-0 left-0 w-72 bg-[#0a1f3c] p-4 text-white">
                    <div className="flex items-center justify-between border-b border-[#06142b] pb-3">
                      <span className="font-bold">Helpkey Admin</span>
                      <button type="button" onClick={() => setMobileNavOpen(false)} aria-label="Close mobile menu" className="p-2">
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                    <div className="mt-4 space-y-2">
                      {navItems.map((n) => (
                        <div key={n.label} className="rounded-lg bg-white/5 px-3 py-2 text-xs font-semibold">
                          {n.label}
                        </div>
                      ))}
                    </div>
                  </nav>
                </div>
              )}
              <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#e6e2da] bg-white/95 px-4 backdrop-blur lg:h-20 lg:px-8">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(true)}
                    aria-label="Open mobile menu"
                    className="rounded-xl border border-[#e6e2da] p-2 text-[#5b6472] lg:hidden"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                  <span className="text-xs font-semibold text-[#111827]">
                    Platform Console · Admin Finances Redesign Preview
                  </span>
                </div>
                <span className="rounded-full border border-[#e6e2da] bg-[#fbf3df] px-3 py-1 text-xs font-semibold text-[#755a1a]">
                  Design Review
                </span>
              </header>
              <main className="mx-auto max-w-[1680px] px-4 py-6 lg:px-8">
                <AdminFinancesPrototype standalone />
              </main>
            </div>
          );
        }

        createRoot(document.getElementById("root")).render(<PreviewShell />);
      `,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    plugins: [nextShimPlugin],
    define: { "process.env.NODE_ENV": '"test"' },
  });

  const css = await postcss([tailwind()]).process(
    await readFile("app/globals.css", "utf8"),
    { from: path.resolve("app/globals.css") },
  );

  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Helpkey Admin Finances Prototype</title><link rel="stylesheet" href="/prototype.css"></head><body><div id="root"></div><script type="module" src="/prototype.js"></script></body></html>';

  const port = Number(process.env.PORT || 3017);
  createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    if (reqUrl.pathname === "/prototype.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(bundle.outputFiles[0].contents);
      return;
    }
    if (reqUrl.pathname === "/prototype.css") {
      res.setHeader("Content-Type", "text/css");
      res.end(css.css);
      return;
    }
    res.setHeader("Content-Type", "text/html");
    res.end(html);
  }).listen(port, "127.0.0.1", () => {
    console.log(`Admin Finances Prototype running at http://127.0.0.1:${port}/admin/finances/prototype`);
  });
}

void main();
