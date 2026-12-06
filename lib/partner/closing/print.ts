import "server-only";
import { ApiException } from "@/lib/api/errors";
import { formatPaise } from "@/lib/currency";
import type { RecordData } from "@/lib/partner/dashboard/domain";
import { readShifts } from "./shifts";
const escape = (s: unknown) =>
  String(s ?? "—").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export async function printClosing(uid: string, hotel: string, id: string) {
  const result = await readShifts(uid, hotel, id);
  if (result.shift!.status !== "closed")
    throw new ApiException(
      "SHIFT_OPEN",
      409,
      "Close the shift before printing a permanent summary.",
    );
  const content: RecordData = { ...result.shift, ...result.review };
  const timezone = content.timezone || "Asia/Kolkata";
  const money = (n: unknown) =>
    typeof n === "number" ? formatPaise(n, { withFractions: true }) : "—";
  const when = (v: string) =>
    v && Number.isFinite(Date.parse(v))
      ? new Intl.DateTimeFormat("en-IN", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: timezone,
        }).format(new Date(v))
      : "—";
  const table = (headers: string[], rows: unknown[][]) =>
    rows.length
      ? `<table><thead><tr>${headers.map((h) => `<th>${escape(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${escape(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
      : "<p>None.</p>";
  let body = `<p>Opened by ${escape(content.openerName)} (${escape(content.actorId)}) at ${escape(when(content.openedAt))}. Closed by ${escape(content.closerName)} (${escape(content.closedBy)}).</p>`;
  body += table(
    ["Drawer count", "Amount"],
    [
      ["Opening cash", money(content.openingPaise)],
      ["Net cash collections", money(content.collectedPaise)],
      ["Cash physically returned", money(content.returnedPaise)],
      ["Corrections (separate from returns)", money(content.correctionsPaise)],
      ["Expected cash", money(content.expectedPaise)],
      ["Counted cash", money(content.countedPaise)],
      ["Surplus / shortage", money(content.differencePaise)],
    ],
  );
  body += `<p><strong>Discrepancy explanation:</strong> ${escape(content.reason || "No difference")}</p><p>${escape(content.sourceCount)} immutable source references · Reviewed revision ${escape(content.reviewedRevision)} · Shift ${escape(id)}</p><p>Opening cash is not revenue. Historical/closed-shift corrections have zero physical-cash effect. Source receipt detail is available in the authorized paginated shift view.</p>`;
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Closed shift</title><style>body{font:13px system-ui;max-width:1100px;margin:24px auto;padding:16px;color:#0b1f3a}h1{font-size:24px}h2{font-size:17px;margin:22px 0 8px}p{line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:10px 0;font-size:11px;table-layout:fixed}th,td{border:1px solid #ccd3da;padding:7px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f4f7}button{padding:12px} @page{margin:14mm} @media print{button{display:none}body{margin:0;padding:0}h1,h2{break-after:avoid}tr{break-inside:avoid}thead{display:table-header-group}}</style></head><body><button onclick="window.print()">Print</button><h1>${escape(content.hotelName || hotel)} · Closed cashier shift</h1><p>Information available when closed at ${escape(when(content.closedAt))} (${escape(timezone)}). This permanent summary does not change after later activity.</p>${body}</body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      },
    },
  );
}
