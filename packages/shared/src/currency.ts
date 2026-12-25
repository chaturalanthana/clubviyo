import { z } from 'zod';

export const DEFAULT_BASE_CURRENCY = 'LKR' as const;

type CurrencyDef = {
  code: string;
  name: string;
  countries: string[];
  symbol?: string;
  locale?: string;
  wordsMajor?: string;
  wordsMinor?: string;
};

const CURRENCY_DEFS: CurrencyDef[] = [
  { code: 'AED', name: 'UAE Dirham', countries: ['United Arab Emirates'], symbol: 'AED', locale: 'en-AE', wordsMajor: 'Dirhams', wordsMinor: 'Fils' },
  { code: 'AFN', name: 'Afghan Afghani', countries: ['Afghanistan'] },
  { code: 'ALL', name: 'Albanian Lek', countries: ['Albania'] },
  { code: 'AMD', name: 'Armenian Dram', countries: ['Armenia'] },
  { code: 'ANG', name: 'Netherlands Antillean Guilder', countries: ['Curaçao', 'Sint Maarten'] },
  { code: 'AOA', name: 'Angolan Kwanza', countries: ['Angola'] },
  { code: 'ARS', name: 'Argentine Peso', countries: ['Argentina'] },
  { code: 'AUD', name: 'Australian Dollar', countries: ['Australia', 'Kiribati', 'Nauru', 'Tuvalu'], symbol: 'A$', locale: 'en-AU', wordsMajor: 'Dollars', wordsMinor: 'Cents' },
  { code: 'AWG', name: 'Aruban Florin', countries: ['Aruba'] },
  { code: 'AZN', name: 'Azerbaijani Manat', countries: ['Azerbaijan'] },
  { code: 'BAM', name: 'Bosnia-Herzegovina Convertible Mark', countries: ['Bosnia and Herzegovina'] },
  { code: 'BBD', name: 'Barbadian Dollar', countries: ['Barbados'] },
  { code: 'BDT', name: 'Bangladeshi Taka', countries: ['Bangladesh'] },
  { code: 'BHD', name: 'Bahraini Dinar', countries: ['Bahrain'] },
  { code: 'BIF', name: 'Burundian Franc', countries: ['Burundi'] },
  { code: 'BMD', name: 'Bermudian Dollar', countries: ['Bermuda'] },
  { code: 'BND', name: 'Brunei Dollar', countries: ['Brunei'] },
  { code: 'BOB', name: 'Bolivian Boliviano', countries: ['Bolivia'] },
  { code: 'BRL', name: 'Brazilian Real', countries: ['Brazil'] },
  { code: 'BSD', name: 'Bahamian Dollar', countries: ['Bahamas'] },
  { code: 'BTN', name: 'Bhutanese Ngultrum', countries: ['Bhutan'] },
  { code: 'BWP', name: 'Botswana Pula', countries: ['Botswana'] },
  { code: 'BYN', name: 'Belarusian Ruble', countries: ['Belarus'] },
  { code: 'BZD', name: 'Belize Dollar', countries: ['Belize'] },
  { code: 'CAD', name: 'Canadian Dollar', countries: ['Canada'], symbol: 'C$', locale: 'en-CA', wordsMajor: 'Dollars', wordsMinor: 'Cents' },
  { code: 'CDF', name: 'Congolese Franc', countries: ['Congo (DRC)'] },
  { code: 'CHF', name: 'Swiss Franc', countries: ['Switzerland', 'Liechtenstein'] },
  { code: 'CLP', name: 'Chilean Peso', countries: ['Chile'] },
  { code: 'CNY', name: 'Chinese Yuan', countries: ['China'] },
  { code: 'COP', name: 'Colombian Peso', countries: ['Colombia'] },
  { code: 'CRC', name: 'Costa Rican Colón', countries: ['Costa Rica'] },
  { code: 'CUP', name: 'Cuban Peso', countries: ['Cuba'] },
  { code: 'CVE', name: 'Cape Verdean Escudo', countries: ['Cabo Verde'] },
  { code: 'CZK', name: 'Czech Koruna', countries: ['Czechia'] },
  { code: 'DJF', name: 'Djiboutian Franc', countries: ['Djibouti'] },
  { code: 'DKK', name: 'Danish Krone', countries: ['Denmark', 'Faroe Islands', 'Greenland'] },
  { code: 'DOP', name: 'Dominican Peso', countries: ['Dominican Republic'] },
  { code: 'DZD', name: 'Algerian Dinar', countries: ['Algeria'] },
  { code: 'EGP', name: 'Egyptian Pound', countries: ['Egypt'] },
  { code: 'ERN', name: 'Eritrean Nakfa', countries: ['Eritrea'] },
  { code: 'ETB', name: 'Ethiopian Birr', countries: ['Ethiopia'] },
  {
    code: 'EUR',
    name: 'Euro',
    countries: [
      'Andorra',
      'Austria',
      'Belgium',
      'Bulgaria',
      'Croatia',
      'Cyprus',
      'Estonia',
      'Finland',
      'France',
      'Germany',
      'Greece',
      'Ireland',
      'Italy',
      'Kosovo',
      'Latvia',
      'Lithuania',
      'Luxembourg',
      'Malta',
      'Monaco',
      'Montenegro',
      'Netherlands',
      'Portugal',
      'San Marino',
      'Slovakia',
      'Slovenia',
      'Spain',
      'Vatican City',
    ],
    symbol: '€',
    locale: 'en-IE',
    wordsMajor: 'Euros',
    wordsMinor: 'Cents',
  },
  { code: 'FJD', name: 'Fijian Dollar', countries: ['Fiji'] },
  { code: 'FKP', name: 'Falkland Islands Pound', countries: ['Falkland Islands'] },
  { code: 'GBP', name: 'British Pound', countries: ['United Kingdom', 'Isle of Man', 'Jersey', 'Guernsey'], symbol: '£', locale: 'en-GB', wordsMajor: 'Pounds', wordsMinor: 'Pence' },
  { code: 'GEL', name: 'Georgian Lari', countries: ['Georgia'] },
  { code: 'GHS', name: 'Ghanaian Cedi', countries: ['Ghana'] },
  { code: 'GIP', name: 'Gibraltar Pound', countries: ['Gibraltar'] },
  { code: 'GMD', name: 'Gambian Dalasi', countries: ['Gambia'] },
  { code: 'GNF', name: 'Guinean Franc', countries: ['Guinea'] },
  { code: 'GTQ', name: 'Guatemalan Quetzal', countries: ['Guatemala'] },
  { code: 'GYD', name: 'Guyanese Dollar', countries: ['Guyana'] },
  { code: 'HKD', name: 'Hong Kong Dollar', countries: ['Hong Kong'] },
  { code: 'HNL', name: 'Honduran Lempira', countries: ['Honduras'] },
  { code: 'HTG', name: 'Haitian Gourde', countries: ['Haiti'] },
  { code: 'HUF', name: 'Hungarian Forint', countries: ['Hungary'] },
  { code: 'IDR', name: 'Indonesian Rupiah', countries: ['Indonesia'] },
  { code: 'ILS', name: 'Israeli New Shekel', countries: ['Israel', 'Palestine'] },
  { code: 'INR', name: 'Indian Rupee', countries: ['India'], symbol: '₹', locale: 'en-IN', wordsMajor: 'Rupees', wordsMinor: 'Paise' },
  { code: 'IQD', name: 'Iraqi Dinar', countries: ['Iraq'] },
  { code: 'IRR', name: 'Iranian Rial', countries: ['Iran'] },
  { code: 'ISK', name: 'Icelandic Króna', countries: ['Iceland'] },
  { code: 'JMD', name: 'Jamaican Dollar', countries: ['Jamaica'] },
  { code: 'JOD', name: 'Jordanian Dinar', countries: ['Jordan'] },
  { code: 'JPY', name: 'Japanese Yen', countries: ['Japan'], symbol: '¥', locale: 'ja-JP', wordsMajor: 'Yen', wordsMinor: 'Sen' },
  { code: 'KES', name: 'Kenyan Shilling', countries: ['Kenya'] },
  { code: 'KGS', name: 'Kyrgyzstani Som', countries: ['Kyrgyzstan'] },
  { code: 'KHR', name: 'Cambodian Riel', countries: ['Cambodia'] },
  { code: 'KMF', name: 'Comorian Franc', countries: ['Comoros'] },
  { code: 'KPW', name: 'North Korean Won', countries: ['North Korea'] },
  { code: 'KRW', name: 'South Korean Won', countries: ['South Korea'] },
  { code: 'KWD', name: 'Kuwaiti Dinar', countries: ['Kuwait'] },
  { code: 'KYD', name: 'Cayman Islands Dollar', countries: ['Cayman Islands'] },
  { code: 'KZT', name: 'Kazakhstani Tenge', countries: ['Kazakhstan'] },
  { code: 'LAK', name: 'Lao Kip', countries: ['Laos'] },
  { code: 'LBP', name: 'Lebanese Pound', countries: ['Lebanon'] },
  { code: 'LKR', name: 'Sri Lankan Rupee', countries: ['Sri Lanka'], symbol: 'Rs', locale: 'en-LK', wordsMajor: 'Rupees', wordsMinor: 'Cents' },
  { code: 'LRD', name: 'Liberian Dollar', countries: ['Liberia'] },
  { code: 'LSL', name: 'Lesotho Loti', countries: ['Lesotho'] },
  { code: 'LYD', name: 'Libyan Dinar', countries: ['Libya'] },
  { code: 'MAD', name: 'Moroccan Dirham', countries: ['Morocco'] },
  { code: 'MDL', name: 'Moldovan Leu', countries: ['Moldova'] },
  { code: 'MGA', name: 'Malagasy Ariary', countries: ['Madagascar'] },
  { code: 'MKD', name: 'Macedonian Denar', countries: ['North Macedonia'] },
  { code: 'MMK', name: 'Myanmar Kyat', countries: ['Myanmar'] },
  { code: 'MNT', name: 'Mongolian Tögrög', countries: ['Mongolia'] },
  { code: 'MOP', name: 'Macanese Pataca', countries: ['Macau'] },
  { code: 'MRU', name: 'Mauritanian Ouguiya', countries: ['Mauritania'] },
  { code: 'MUR', name: 'Mauritian Rupee', countries: ['Mauritius'] },
  { code: 'MVR', name: 'Maldivian Rufiyaa', countries: ['Maldives'] },
  { code: 'MWK', name: 'Malawian Kwacha', countries: ['Malawi'] },
  { code: 'MXN', name: 'Mexican Peso', countries: ['Mexico'] },
  { code: 'MYR', name: 'Malaysian Ringgit', countries: ['Malaysia'], symbol: 'RM', locale: 'en-MY', wordsMajor: 'Ringgit', wordsMinor: 'Sen' },
  { code: 'MZN', name: 'Mozambican Metical', countries: ['Mozambique'] },
  { code: 'NAD', name: 'Namibian Dollar', countries: ['Namibia'] },
  { code: 'NGN', name: 'Nigerian Naira', countries: ['Nigeria'] },
  { code: 'NIO', name: 'Nicaraguan Córdoba', countries: ['Nicaragua'] },
  { code: 'NOK', name: 'Norwegian Krone', countries: ['Norway'] },
  { code: 'NPR', name: 'Nepalese Rupee', countries: ['Nepal'] },
  { code: 'NZD', name: 'New Zealand Dollar', countries: ['New Zealand'] },
  { code: 'OMR', name: 'Omani Rial', countries: ['Oman'] },
  { code: 'PAB', name: 'Panamanian Balboa', countries: ['Panama'] },
  { code: 'PEN', name: 'Peruvian Sol', countries: ['Peru'] },
  { code: 'PGK', name: 'Papua New Guinean Kina', countries: ['Papua New Guinea'] },
  { code: 'PHP', name: 'Philippine Peso', countries: ['Philippines'] },
  { code: 'PKR', name: 'Pakistani Rupee', countries: ['Pakistan'] },
  { code: 'PLN', name: 'Polish Złoty', countries: ['Poland'] },
  { code: 'PYG', name: 'Paraguayan Guaraní', countries: ['Paraguay'] },
  { code: 'QAR', name: 'Qatari Riyal', countries: ['Qatar'] },
  { code: 'RON', name: 'Romanian Leu', countries: ['Romania'] },
  { code: 'RSD', name: 'Serbian Dinar', countries: ['Serbia'] },
  { code: 'RUB', name: 'Russian Ruble', countries: ['Russia'] },
  { code: 'RWF', name: 'Rwandan Franc', countries: ['Rwanda'] },
  { code: 'SAR', name: 'Saudi Riyal', countries: ['Saudi Arabia'] },
  { code: 'SBD', name: 'Solomon Islands Dollar', countries: ['Solomon Islands'] },
  { code: 'SCR', name: 'Seychellois Rupee', countries: ['Seychelles'] },
  { code: 'SDG', name: 'Sudanese Pound', countries: ['Sudan'] },
  { code: 'SEK', name: 'Swedish Krona', countries: ['Sweden'] },
  { code: 'SGD', name: 'Singapore Dollar', countries: ['Singapore'], symbol: 'S$', locale: 'en-SG', wordsMajor: 'Dollars', wordsMinor: 'Cents' },
  { code: 'SHP', name: 'Saint Helena Pound', countries: ['Saint Helena'] },
  { code: 'SLE', name: 'Sierra Leonean Leone', countries: ['Sierra Leone'] },
  { code: 'SOS', name: 'Somali Shilling', countries: ['Somalia'] },
  { code: 'SRD', name: 'Surinamese Dollar', countries: ['Suriname'] },
  { code: 'SSP', name: 'South Sudanese Pound', countries: ['South Sudan'] },
  { code: 'STN', name: 'São Tomé and Príncipe Dobra', countries: ['São Tomé and Príncipe'] },
  { code: 'SYP', name: 'Syrian Pound', countries: ['Syria'] },
  { code: 'SZL', name: 'Swazi Lilangeni', countries: ['Eswatini'] },
  { code: 'THB', name: 'Thai Baht', countries: ['Thailand'] },
  { code: 'TJS', name: 'Tajikistani Somoni', countries: ['Tajikistan'] },
  { code: 'TMT', name: 'Turkmenistani Manat', countries: ['Turkmenistan'] },
  { code: 'TND', name: 'Tunisian Dinar', countries: ['Tunisia'] },
  { code: 'TOP', name: 'Tongan Paʻanga', countries: ['Tonga'] },
  { code: 'TRY', name: 'Turkish Lira', countries: ['Turkey'] },
  { code: 'TTD', name: 'Trinidad and Tobago Dollar', countries: ['Trinidad and Tobago'] },
  { code: 'TWD', name: 'New Taiwan Dollar', countries: ['Taiwan'] },
  { code: 'TZS', name: 'Tanzanian Shilling', countries: ['Tanzania'] },
  { code: 'UAH', name: 'Ukrainian Hryvnia', countries: ['Ukraine'] },
  { code: 'UGX', name: 'Ugandan Shilling', countries: ['Uganda'] },
  {
    code: 'USD',
    name: 'US Dollar',
    countries: ['United States', 'Ecuador', 'El Salvador', 'Marshall Islands', 'Micronesia', 'Palau', 'Puerto Rico', 'Timor-Leste'],
    symbol: 'US$',
    locale: 'en-US',
    wordsMajor: 'Dollars',
    wordsMinor: 'Cents',
  },
  { code: 'UYU', name: 'Uruguayan Peso', countries: ['Uruguay'] },
  { code: 'UZS', name: 'Uzbekistani Som', countries: ['Uzbekistan'] },
  { code: 'VES', name: 'Venezuelan Bolívar', countries: ['Venezuela'] },
  { code: 'VND', name: 'Vietnamese Đồng', countries: ['Vietnam'] },
  { code: 'VUV', name: 'Vanuatu Vatu', countries: ['Vanuatu'] },
  { code: 'WST', name: 'Samoan Tala', countries: ['Samoa'] },
  { code: 'XAF', name: 'Central African CFA Franc', countries: ['Cameroon', 'Central African Republic', 'Chad', 'Congo', 'Equatorial Guinea', 'Gabon'] },
  { code: 'XCD', name: 'East Caribbean Dollar', countries: ['Antigua and Barbuda', 'Dominica', 'Grenada', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines'] },
  { code: 'XOF', name: 'West African CFA Franc', countries: ['Benin', 'Burkina Faso', 'Côte d’Ivoire', 'Guinea-Bissau', 'Mali', 'Niger', 'Senegal', 'Togo'] },
  { code: 'XPF', name: 'CFP Franc', countries: ['French Polynesia', 'New Caledonia', 'Wallis and Futuna'] },
  { code: 'YER', name: 'Yemeni Rial', countries: ['Yemen'] },
  { code: 'ZAR', name: 'South African Rand', countries: ['South Africa'] },
  { code: 'ZMW', name: 'Zambian Kwacha', countries: ['Zambia'] },
  { code: 'ZWG', name: 'Zimbabwe Gold', countries: ['Zimbabwe'] },
];

export type BaseCurrency = {
  code: string;
  name: string;
  label: string;
  symbol: string;
  locale: string;
  wordsMajor: string;
  wordsMinor: string;
  countries: string[];
};

function currencySymbol(def: CurrencyDef): string {
  if (def.symbol) return def.symbol;
  try {
    const parts = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: def.code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(1);
    return parts.find((part) => part.type === 'currency')?.value ?? def.code;
  } catch {
    return def.code;
  }
}

function toBaseCurrency(def: CurrencyDef): BaseCurrency {
  const region = def.countries.length === 1 ? def.countries[0]! : def.name;
  return {
    code: def.code,
    name: def.name,
    label: `${def.code} — ${def.name} (${region})`,
    symbol: currencySymbol(def),
    locale: def.locale ?? 'en',
    wordsMajor: def.wordsMajor ?? def.name,
    wordsMinor: def.wordsMinor ?? 'Cents',
    countries: def.countries,
  };
}

const CURRENCY_MAP = new Map(CURRENCY_DEFS.map((def) => [def.code, toBaseCurrency(def)]));

export const BASE_CURRENCIES: BaseCurrency[] = [
  CURRENCY_MAP.get(DEFAULT_BASE_CURRENCY)!,
  ...[...CURRENCY_MAP.values()]
    .filter((item) => item.code !== DEFAULT_BASE_CURRENCY)
    .sort((a, b) => a.countries[0]!.localeCompare(b.countries[0]!)),
];

export const BASE_CURRENCY_CODES = CURRENCY_DEFS.map((def) => def.code);

export const baseCurrencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(3)
  .refine((value) => CURRENCY_MAP.has(value), { message: 'Select a valid currency.' });

export type BaseCurrencyCode = string;

export type CurrencyCountryOption = {
  code: string;
  country: string;
  name: string;
  label: string;
};

export const CURRENCY_COUNTRY_OPTIONS: CurrencyCountryOption[] = CURRENCY_DEFS.flatMap((def) =>
  def.countries.map((country) => ({
    code: def.code,
    country,
    name: def.name,
    label: `${country} — ${def.code}`,
  })),
).sort((a, b) => a.country.localeCompare(b.country));

export function isBaseCurrency(value: string | null | undefined): value is string {
  return Boolean(value && CURRENCY_MAP.has(value));
}

export function resolveBaseCurrency(value?: string | null): BaseCurrency {
  return (value && CURRENCY_MAP.get(value)) || CURRENCY_MAP.get(DEFAULT_BASE_CURRENCY)!;
}

export function localeForCurrency(value?: string | null): string {
  return resolveBaseCurrency(value).locale;
}

export function currencyClosedLabel(value?: string | null): string {
  const meta = resolveBaseCurrency(value);
  if (meta.countries.length === 1) {
    return `${meta.countries[0]} — ${meta.code}`;
  }
  return `${meta.code} — ${meta.name}`;
}

export function searchCurrencyOptions(query: string): CurrencyCountryOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle || needle === '%' || needle === '*') return CURRENCY_COUNTRY_OPTIONS;
  return CURRENCY_COUNTRY_OPTIONS.filter(
    (item) =>
      item.country.toLowerCase().includes(needle) ||
      item.code.toLowerCase().includes(needle) ||
      item.name.toLowerCase().includes(needle) ||
      item.label.toLowerCase().includes(needle),
  );
}

let activeBaseCurrency: string = DEFAULT_BASE_CURRENCY;

export function setActiveBaseCurrency(value?: string | null) {
  activeBaseCurrency = resolveBaseCurrency(value).code;
}

export function getActiveBaseCurrency() {
  return activeBaseCurrency;
}

export function formatCurrencyAmount(value: number, currency?: string | null): string {
  const meta = resolveBaseCurrency(currency ?? activeBaseCurrency);
  const amount = Number.isFinite(value) ? value : 0;
  const formatted = amount.toLocaleString(meta.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${meta.symbol} ${formatted}`;
}
