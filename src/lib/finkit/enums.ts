/**
 * FinKit closed vocabularies (docs version 2026.11.19).
 * Source of truth: finkit/financial_data/reference/enums/*.md
 * Every enum is a const tuple -> literal union type -> runtime guard, so an invalid
 * string is caught before a request that would 400.
 */
import { z } from "zod";

export const QUOTE_FREQUENCIES = [
  "tick",
  "1min",
  "5min",
  "15min",
  "1hour",
  "d",
] as const;
export const PRICE_FREQUENCIES = [
  "1min",
  "5min",
  "15min",
  "30min",
  "1hour",
  "d",
] as const;
export const CEF_DISTRIBUTION_FREQUENCIES = [
  "Monthly",
  "Quarterly",
  "Semi-Annual",
  "Annual",
] as const;
export const CEF_EXCHANGES = [
  "NYSE",
  "NASDAQ",
  "AMEX",
  "OTC",
  "OTCBB",
  "CBOE",
] as const;
export const CEF_CATEGORIES = [
  "municipal",
  "municipal_single_state",
  "municipal_ca",
  "municipal_ny",
  "taxable_muni",
  "high_yield",
  "senior_loans",
  "investment_grade",
  "multi_sector",
  "limited_duration",
  "preferreds",
  "convertibles",
  "global_income",
  "emerging_market_income",
  "us_equity",
  "sector_equity",
  "global_equity",
  "asia_equity",
  "emerging_market_equity",
  "single_country_equity",
  "covered_call",
  "us_allocation",
  "global_allocation",
  "real_estate",
  "mlp",
  "commodity",
] as const;
export const ETF_CATEGORIES = [
  "global",
  "regional",
  "sector",
  "derivative",
  "dividend",
  "fixed_income",
  "commodity",
  "currency",
  "factor",
  "esg",
  "actively_managed",
  "alternatives",
  "thematic",
  "market_cap",
  "other",
] as const;
export const FUND_CATEGORIES = [
  "serbest",
  "hisse_senedi",
  "değişken",
  "fon_sepeti",
  "borçlanma_araçları",
  "karma",
  "katılım",
] as const;
export const PREFERRED_CONVERTIBLE = [
  "No",
  "Optional",
  "Mandatory",
] as const;
export const PREFERRED_EXCHANGES = [
  "NYSE",
  "NASDAQ",
  "AMEX",
  "OTC",
  "OTCBB",
] as const;
export const PREFERRED_FREQUENCIES = [
  "Weekly",
  "Monthly",
  "Quarterly",
  "Semi-Annual",
  "Annual",
  "Suspended",
  "Deferred",
  "QDI",
] as const;
export const PREFERRED_SECURITY_TYPES = [
  "Traditional",
  "ETD",
  "Trust",
  "3rd-Party Trust",
] as const;
export const SECTORS = [
  "healthcare",
  "industrials",
  "technology",
  "consumer_discretionary",
  "basic_materials",
  "consumer_staples",
  "communication_services",
  "financial_services",
  "utilities",
  "energy",
  "real_estate",
] as const;
export const INDUSTRIES = [
  "medical_equipment_services",
  "industrial_capital_goods",
  "medical_instruments_supplies",
  "industrial_machinery",
  "software_services",
  "auto_manufacturers",
  "chemicals",
  "packaged_foods",
  "internet_content_information",
  "gambling_resorts_casinos",
  "media_entertainment",
  "software_application",
  "communication_equipment",
  "information_technology_services",
  "biotechnology",
  "aerospace_defense",
  "steel",
  "insurance_life",
  "industrial_distribution",
  "industrial_materials",
  "packaging_containers",
  "engineering_construction",
  "financial_diversified",
  "food_distribution",
  "general_transportation",
  "medical_pharmaceuticals",
  "hardware_equipment_parts",
  "specialty_business_services",
  "renewable_utilities",
  "oil_gas_energy",
  "semiconductors",
  "general_utilities",
  "airlines_airports_air_services",
  "construction",
  "leisure",
  "waste_management",
  "apparel_retail",
  "telecommunications_services",
  "electrical_equipment_parts",
  "oil_gas_exploration_production",
  "real_estate_general",
  "auto_parts",
  "real_estate_diversified",
  "reit_industrial",
  "specialty_retail",
  "insurance_property_casualty",
  "asset_management",
  "computer_hardware",
  "marine_shipping",
  "beverages_non_alcoholic",
  "regulated_water",
  "restaurants",
  "banks_regional",
  "household_personal_products",
  "travel_services",
  "retail",
  "chemicals_specialty",
  "oil_gas_equipment_services",
  "insurance_diversified",
  "integrated_freight_logistics",
  "real_estate_services",
  "agricultural_inputs",
  "grocery_stores",
  "construction_materials",
  "personal_products_services",
  "reit_mortgage",
  "medical_diagnostics_research",
  "regulated_electric",
  "reit_retail",
  "solar",
  "agricultural_farm_products",
  "rental_leasing_services",
  "medical_healthcare_information_services",
  "furnishings_fixtures_appliances",
  "medical_care_facilities",
  "industrial_infrastructure_operations",
  "drug_manufacturers_general",
  "financial_capital_markets",
  "security_protection_services",
  "real_estate_development",
  "staffing_employment_services",
  "paper_lumber_forest_products",
  "apparel_footwear_accessories",
  "medical_devices",
  "manufacturing_tools_accessories",
  "gold",
  "metals",
  "financial_credit_services",
  "reit_diversified",
  "oil_gas_midstream",
  "manufacturing_metal_fabrication",
  "drug_manufacturers_specialty_generic",
  "software_infrastructure",
  "agricultural_machinery",
  "financial_data_stock_exchanges",
  "tobacco",
  "consumer_electronics",
  "shell_companies",
  "education_training_services",
  "financial_conglomerates",
  "auto_dealerships",
  "advertising_agencies",
  "business_equipment_supplies",
  "reit_residential",
  "industrial_pollution_treatment_controls",
  "reit_specialty",
  "conglomerates",
  "regulated_gas",
  "reit_healthcare_facilities",
  "reit_hotel_motel",
  "financial_mortgages",
  "apparel_manufacturing",
  "independent_power_producers",
  "medical_healthcare_plans",
  "technology_distributors",
  "coal",
  "oil_gas_refining_marketing",
  "reit_office",
  "electronics_computer_distribution",
  "electronic_gaming_multimedia",
  "residential_construction",
] as const;
export const STOCK_EXCHANGES_BY_REGION = {
  US: ["NASDAQ", "NYSE", "AMEX"],
  Canada: ["TSX", "TSXV"],
  UK: ["LSE"],
  Germany: ["XETRA"],
  France: ["PAR"],
  Netherlands: ["AMS"],
  Switzerland: ["SIX"],
  Italy: ["MIL"],
  Spain: ["BME"],
  Nordics: ["STO", "CPH", "HEL", "OSL", "ICE"],
  Turkey: ["BIST"],
  Japan: ["JPX"],
  HongKong: ["HKSE"],
  China: ["SHH", "SHZ"],
  India: ["NSE", "BSE"],
  Korea: ["KSC", "KOE"],
  Taiwan: ["TAI", "TWO"],
  SE_Asia: ["SET", "JKT", "KLS", "SES"],
  Oceania: ["ASX", "NZE"],
  LatAm: ["SAO", "BUE", "MEX", "SGO"],
  MENA_ZA: ["SAU", "DOH", "DFM", "TLV", "JNB"],
} as const;
export const STOCK_EXCHANGES = [
  "NASDAQ",
  "NYSE",
  "AMEX",
  "TSX",
  "TSXV",
  "LSE",
  "XETRA",
  "PAR",
  "AMS",
  "SIX",
  "MIL",
  "BME",
  "STO",
  "CPH",
  "HEL",
  "OSL",
  "ICE",
  "BIST",
  "JPX",
  "HKSE",
  "SHH",
  "SHZ",
  "NSE",
  "BSE",
  "KSC",
  "KOE",
  "TAI",
  "TWO",
  "SET",
  "JKT",
  "KLS",
  "SES",
  "ASX",
  "NZE",
  "SAO",
  "BUE",
  "MEX",
  "SGO",
  "SAU",
  "DOH",
  "DFM",
  "TLV",
  "JNB",
] as const;
export const FINANCIAL_STATEMENT_TYPES = [
  "income_statement",
  "balance_sheet",
  "cash_flow",
] as const;
export const REVENUE_SEGMENTATIONS = [
  "product",
  "regional",
] as const;
export const PRICE_ADJUST = [
  "splits",
  "dividends",
] as const;
export const EXPOSURE_SORT = [
  "value_usd",
  "weight_pct",
  "shares",
] as const;
export const ETF_ALLOCATIONS = [
  "holdings",
  "sectors",
  "regions",
] as const;
export const ETF_CHANGE_REASONS = [
  "matured",
  "redeemed",
  "delisted",
  "ticker_change",
  "fund_removed",
  "new_listing",
  "fund_added",
] as const;
export const STREAM_CHANNELS = [
  "trades",
  "quotes",
  "imbalance",
] as const;
export const AUCTION_TYPES = [
  "open",
  "early_open",
  "reopen",
  "close",
  "close_extreme",
  "close_regulatory",
] as const;
export const IMBALANCE_SIDES = [
  "buy",
  "sell",
  "none",
] as const;

export type QuoteFrequency = (typeof QUOTE_FREQUENCIES)[number];
export type PriceFrequency = (typeof PRICE_FREQUENCIES)[number];
export type CefDistributionFrequency = (typeof CEF_DISTRIBUTION_FREQUENCIES)[number];
export type CefExchange = (typeof CEF_EXCHANGES)[number];
export type CefCategory = (typeof CEF_CATEGORIES)[number];
export type EtfCategory = (typeof ETF_CATEGORIES)[number];
export type FundCategory = (typeof FUND_CATEGORIES)[number];
export type PreferredConvertible = (typeof PREFERRED_CONVERTIBLE)[number];
export type PreferredExchange = (typeof PREFERRED_EXCHANGES)[number];
export type PreferredFrequency = (typeof PREFERRED_FREQUENCIES)[number];
export type PreferredSecurityType = (typeof PREFERRED_SECURITY_TYPES)[number];
export type Sector = (typeof SECTORS)[number];
export type Industry = (typeof INDUSTRIES)[number];
export type StockExchange = (typeof STOCK_EXCHANGES)[number];
export type StatementType = (typeof FINANCIAL_STATEMENT_TYPES)[number];
export type RevenueSegmentation = (typeof REVENUE_SEGMENTATIONS)[number];
export type PriceAdjust = (typeof PRICE_ADJUST)[number];
export type ExposureSort = (typeof EXPOSURE_SORT)[number];
export type EtfAllocation = (typeof ETF_ALLOCATIONS)[number];
export type EtfChangeReason = (typeof ETF_CHANGE_REASONS)[number];
export type StreamChannel = (typeof STREAM_CHANNELS)[number];
export type AuctionType = (typeof AUCTION_TYPES)[number];
export type ImbalanceSide = (typeof IMBALANCE_SIDES)[number];

/** Runtime guard factory: `isIn(SECTORS)(x)` narrows x to Sector. */
export const isIn =
  <T extends readonly string[]>(values: T) =>
  (x: unknown): x is T[number] =>
    typeof x === "string" && (values as readonly string[]).includes(x);

/** zod enum helper for request validation. */
export const zEnum = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values);

/** Throws an EnumError naming the valid set (mirrors FinKit's own 400 message). */
export class EnumError extends Error {
  constructor(public field: string, public value: unknown, public allowed: readonly string[]) {
    super(`Invalid ${field}: ${JSON.stringify(value)}. Allowed: ${allowed.join(", ")}`);
  }
}
export function assertEnum<T extends readonly string[]>(field: string, values: T, x: unknown): T[number] {
  if (!isIn(values)(x)) throw new EnumError(field, x, values);
  return x;
}

/**
 * Columns that `sort_by` must NOT use on the preferred / CEF screeners (docs: screen-*.md).
 */
export const PREFERRED_SORT_COLUMNS = [
  "par_value", "nominal_yield", "current_yield", "offering_shares",
  "ipo_date", "call_date", "maturity_date", "next_ex_date",
] as const;
export const CEF_SORT_COLUMNS = [
  "discount", "nav", "distribution_rate_price", "distribution_rate_nav", "distribution_amount",
  "current_distribution", "expense_ratio", "leverage_ratio", "aum_usd", "unii_per_share",
  "z_score_1y", "nav_as_of", "distribution_date", "inception_date",
] as const;
