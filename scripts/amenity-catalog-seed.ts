import { db } from "../workers/media/firebase";
import { seedAmenityCatalog } from "../lib/amenities/catalog-bootstrap";

/**
 * Idempotently seeds the admin-managed amenity catalog with the product
 * defaults. Existing names, categories, order and archive state are never
 * overwritten; only missing metadata is filled.
 *
 *   npx tsx --env-file=.env.local scripts/amenity-catalog-seed.ts
 *   npx tsx --env-file=.env.local scripts/amenity-catalog-seed.ts --apply
 */
const apply = process.argv.includes("--apply");

async function main() {
  const report = await seedAmenityCatalog(db, { dryRun: !apply });
  const changes = [
    ...report.createdCategories.map(id => `create category ${id}`),
    ...report.updatedCategories.map(id => `fill category ${id}`),
    ...report.createdAmenities.map(id => `create amenity ${id}`),
    ...report.updatedAmenities.map(id => `fill amenity ${id}`),
  ];
  console.log(JSON.stringify({
    mode: apply ? "apply" : "dry-run",
    categories: report.createdCategories.length + report.updatedCategories.length,
    amenities: report.createdAmenities.length + report.updatedAmenities.length,
    changes: changes.length,
  }, null, 2));
  for (const change of changes) console.log(`${apply ? "✓" : "would"} ${change}`);
  if (!apply) console.log("\nRun again with --apply to write these changes.");
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
