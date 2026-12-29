/**
 * Request schemas. Every object is `.strict()` so an unknown key fails HERE,
 * mirroring FinKit's own `400 unknown_parameters`. Enum fields use the closed
 * vocabularies from ./enums so a typo never leaves the process.
 */
import { z } from "zod";
import {
  CEF_CATEGORIES, CEF_DISTRIBUTION_FREQUENCIES, CEF_EXCHANGES, CEF_SORT_COLUMNS, ETF_ALLOCATIONS,
  EXPOSURE_SORT, FINANCIAL_STATEMENT_TYPES, INDUSTRIES, PREFERRED_CONVERTIBLE, PREFERRED_EXCHANGES,
  PREFERRED_FREQUENCIES, PREFERRED_SECURITY_TYPES, PREFERRED_SORT_COLUMNS, PRICE_ADJUST,
  PRICE_FREQUENCIES, QUOTE_FREQUENCIES, REVENUE_SEGMENTATIONS, SECTORS,
} from "./enums";

const assetId = z.string().regex(/^[^:\s]+:[A-Z0-9_]+$/, "asset_id must be TICKER:EXCHANGE from /v1/assets/search");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const isoTime = z.string().min(10);
const assetIds = z.array(assetId).min(1);

// ---- screener filter grammar ---------------------------------------------
type FilterSpec = { strings: Record<string, readonly string[] | null>; booleans: string[]; numbers: string[]; dates: string[] };

function filterSchema(spec: FilterSpec) {
  const items: z.ZodTypeAny[] = [];
  for (const [field, vocab] of Object.entries(spec.strings)) {
    const v = vocab ? z.enum(vocab as [string, ...string[]]) : z.string();
    items.push(z.object({ field: z.literal(field), value: z.union([v, z.array(v).min(1)]) }).strict());
  }
  for (const field of spec.booleans) items.push(z.object({ field: z.literal(field), value: z.boolean() }).strict());
  for (const field of spec.numbers)
    items.push(z.object({ field: z.literal(field), min: z.number().optional(), max: z.number().optional() }).strict());
  for (const field of spec.dates)
    items.push(z.object({ field: z.literal(field), min: isoDate.optional(), max: isoDate.optional() }).strict());
  return z.union(items as unknown as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]]);
}

export const preferredFilter = filterSchema({
  strings: {
    exchange: PREFERRED_EXCHANGES, country: null, frequency: PREFERRED_FREQUENCIES,
    security_type: PREFERRED_SECURITY_TYPES, convertible: PREFERRED_CONVERTIBLE, issuer_asset_id: null,
    moodys_rating: null, sp_rating: null, sector: SECTORS, industry: INDUSTRIES,
  },
  booleans: ["cumulative", "us_issuer"],
  numbers: ["par_value", "nominal_yield", "current_yield", "offering_shares", "size"],
  dates: ["ipo_date", "call_date", "maturity_date", "next_ex_date"],
});

export const cefFilter = filterSchema({
  strings: {
    exchange: CEF_EXCHANGES, country: null, category: CEF_CATEGORIES, strategy: null, sponsor: null,
    distribution_frequency: CEF_DISTRIBUTION_FREQUENCIES,
  },
  booleans: ["is_leveraged", "is_managed_distribution", "is_term"],
  numbers: [
    "discount", "nav", "distribution_rate_price", "distribution_rate_nav", "distribution_amount",
    "current_distribution", "expense_ratio", "leverage_ratio", "aum_usd", "unii_per_share", "z_score_1y", "size",
  ],
  dates: ["nav_as_of", "distribution_date", "inception_date"],
});

export const endpointSchemas = {
  "/v1/assets/search": z.object({ queries: z.array(z.string().min(1)).min(1) }).strict(),
  "/v1/assets/profile": z.object({ asset_ids: assetIds }).strict(),
  "/v1/screen/preferreds": z.object({
    filters: z.array(preferredFilter),
    limit: z.number().int().min(1).max(50).optional(),
    sort_by: z.enum(PREFERRED_SORT_COLUMNS).optional(),
    sort_desc: z.boolean().optional(),
  }).strict(),
  "/v1/screen/cefs": z.object({
    filters: z.array(cefFilter),
    limit: z.number().int().min(1).max(50).optional(),
    sort_by: z.enum(CEF_SORT_COLUMNS).optional(),
    sort_desc: z.boolean().optional(),
  }).strict(),
  "/v1/prices/historical": z.object({
    queries: z.array(z.object({
      asset_id: assetId, start: isoDate, end_date: z.string().optional(),
      frequency: z.enum(PRICE_FREQUENCIES).optional(),
      include_ohl: z.boolean().optional(), include_volume: z.boolean().optional(),
      include_vwap: z.boolean().optional(), include_nav: z.boolean().optional(),
      adjust: z.enum(PRICE_ADJUST).optional(),
    }).strict()).min(1),
  }).strict(),
  "/v1/quotes/historical": z.object({
    queries: z.array(z.object({
      asset_id: assetId, start: isoTime, end: isoTime.optional(),
      frequency: z.enum(QUOTE_FREQUENCIES).optional(), limit: z.number().int().min(1).max(5000).optional(),
    }).strict()).min(1),
  }).strict(),
  "/v1/trades/historical": z.object({
    queries: z.array(z.object({
      asset_id: assetId, start: isoTime, end: isoTime.optional(), limit: z.number().int().min(1).max(5000).optional(),
    }).strict()).min(1),
  }).strict(),
  "/v1/auctions/imbalance": z.object({
    asset_ids: assetIds, start: isoDate, end: isoDate.nullable().optional(), is_open: z.boolean(),
  }).strict(),
  "/v1/assets/exposure": z.object({
    asset_ids: assetIds, date: isoDate.refine((d) => d >= "2017-04-03", "date starts 2017-04-03").nullable().optional(),
    catalog_only: z.boolean().optional(), limit: z.number().int().min(1).max(5000).optional(),
    offset: z.number().int().min(0).optional(), sort: z.enum(EXPOSURE_SORT).optional(),
  }).strict(),
  "/v1/etfs/holdings": z.object({
    queries: z.array(z.object({ asset_id: assetId, date: isoDate.optional(), limit: z.number().int().min(1).max(5000).optional() }).strict()).min(1),
  }).strict(),
  "/v1/etfs/changes": z.object({
    queries: z.array(z.object({ asset_id: assetId, start_date: isoDate, end_date: isoDate.optional() }).strict()).min(1),
  }).strict(),
  "/v1/etfs/flows": z.object({
    queries: z.array(z.object({ asset_id: assetId, start_date: isoDate.optional(), end_date: isoDate.optional() }).strict()).min(1),
  }).strict(),
  "/v1/etfs/allocation": z.object({ asset_ids: assetIds, allocations: z.array(z.enum(ETF_ALLOCATIONS)).nullable().optional() }).strict(),
  "/v1/cefs/holdings": z.object({ asset_ids: assetIds, dates: z.array(isoDate).nullable().optional() }).strict(),
  "/v1/corporate-actions/dividends": z.object({
    asset_ids: assetIds, start_date: isoDate.nullable().optional(), end_date: isoDate.nullable().optional(),
  }).strict(),
  "/v1/stocks/stats": z.object({ asset_ids: assetIds }).strict(),
  "/v1/stocks/financials": z.object({
    asset_ids: assetIds, statement_types: z.array(z.enum(FINANCIAL_STATEMENT_TYPES)).optional(),
    is_annual: z.boolean().optional(), limit: z.number().int().min(1).max(12).optional(),
  }).strict(),
  "/v1/stocks/earnings": z.object({ asset_ids: assetIds, start_date: isoDate.optional(), end_date: isoDate.optional() }).strict(),
  "/v1/stocks/revenue-segments": z.object({ asset_ids: assetIds, segmentations: z.array(z.enum(REVENUE_SEGMENTATIONS)).optional() }).strict(),
} as const;

export type EndpointPath = keyof typeof endpointSchemas;
export type RequestOf<P extends EndpointPath> = z.infer<(typeof endpointSchemas)[P]>;
export const ENDPOINT_PATHS = Object.keys(endpointSchemas) as EndpointPath[];

/** Routes that need the Trader plan (402 plan_required on Investor). */
export const TRADER_ONLY: ReadonlySet<EndpointPath> = new Set([
  "/v1/quotes/historical", "/v1/trades/historical", "/v1/auctions/imbalance",
]);

const FILTER_VOCAB: Record<string, Record<string, readonly string[] | null>> = {
  "/v1/screen/preferreds": {
    exchange: PREFERRED_EXCHANGES, country: null, frequency: PREFERRED_FREQUENCIES, security_type: PREFERRED_SECURITY_TYPES,
    convertible: PREFERRED_CONVERTIBLE, issuer_asset_id: null, moodys_rating: null, sp_rating: null, sector: SECTORS, industry: INDUSTRIES,
    cumulative: null, us_issuer: null, par_value: null, nominal_yield: null, current_yield: null, offering_shares: null, size: null,
    ipo_date: null, call_date: null, maturity_date: null, next_ex_date: null,
  },
  "/v1/screen/cefs": {
    exchange: CEF_EXCHANGES, country: null, category: CEF_CATEGORIES, strategy: null, sponsor: null, distribution_frequency: CEF_DISTRIBUTION_FREQUENCIES,
    is_leveraged: null, is_managed_distribution: null, is_term: null, discount: null, nav: null, distribution_rate_price: null,
    distribution_rate_nav: null, distribution_amount: null, current_distribution: null, expense_ratio: null, leverage_ratio: null,
    aum_usd: null, unii_per_share: null, z_score_1y: null, size: null, nav_as_of: null, distribution_date: null, inception_date: null,
  },
};

/** Human-readable enum / field errors for screener filters (zod unions only say "Invalid input"). */
function explainFilters(path: string, body: unknown): string[] {
  const vocab = FILTER_VOCAB[path];
  const filters = (body as { filters?: unknown })?.filters;
  if (!vocab || !Array.isArray(filters)) return [];
  const out: string[] = [];
  filters.forEach((f, i) => {
    const field = (f as { field?: string })?.field;
    if (!field || !(field in vocab)) { out.push(`filters.${i}.field: unknown field ${JSON.stringify(field)}. Allowed: ${Object.keys(vocab).join(", ")}`); return; }
    const allowed = vocab[field];
    const v = (f as { value?: unknown }).value;
    if (allowed && v !== undefined) for (const x of Array.isArray(v) ? v : [v]) if (!allowed.includes(x as string)) out.push(`filters.${i}.value: ${JSON.stringify(x)} is not a valid ${field}. Allowed: ${allowed.join(", ")}`);
  });
  return out;
}

export function validateRequest<P extends EndpointPath>(path: P, body: unknown): RequestOf<P> {
  const explained = explainFilters(path, body);
  if (explained.length) throw new FinKitValidationError(path, explained);
  const schema = endpointSchemas[path];
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new FinKitValidationError(path, parsed.error.issues.map((i) => `${i.path.join(".") || "(body)"}: ${i.message}`));
  }
  return parsed.data as RequestOf<P>;
}

export class FinKitValidationError extends Error {
  constructor(public path: string, public issues: string[]) {
    super(`Request to ${path} rejected locally before sending: ${issues.join("; ")}`);
  }
}
