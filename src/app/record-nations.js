/**
 * Nations des athlètes : continent (association World Athletics), page
 * Wikipédia des records nationaux et codes équivalents (ISO → code sportif :
 * les engagés et les anciens résultats mélangent « GER » et « DEU »).
 * Ligne : code | continent | adjectif de la page « List of … records in
 * athletics » | nom anglais du pays (dans les tableaux) | autres codes.
 */
const TABLE = `
ALB|europe|Albanian|Albania
ALG|africa|Algerian|Algeria|DZA
AND|europe|Andorran|Andorra
ARG|southamerica|Argentine|Argentina
ARM|europe|Armenian|Armenia
AUS|oceania|Australian|Australia
AUT|europe|Austrian|Austria
AZE|europe|Azerbaijani|Azerbaijan
BAH|nacac|Bahamian|Bahamas|BHS
BAR|nacac|Barbadian|Barbados|BRB
BDI|africa|Burundian|Burundi
BEL|europe|Belgian|Belgium
BEN|africa|Beninese|Benin
BER|nacac|Bermudian|Bermuda|BMU
BIH|europe|Bosnian and Herzegovinian|Bosnia and Herzegovina
BLR|europe|Belarusian|Belarus
BOT|africa|Botswana|Botswana|BWA
BRA|southamerica|Brazilian|Brazil
BRN|asia|Bahraini|Bahrain|BHR
BUL|europe|Bulgarian|Bulgaria|BGR
BUR|africa|Burkinabé|Burkina Faso|BFA
CAN|nacac|Canadian|Canada
CHI|southamerica|Chilean|Chile|CHL
CHN|asia|Chinese|China
CIV|africa|Ivorian|Ivory Coast
CMR|africa|Cameroonian|Cameroon
COD|africa|Democratic Republic of the Congo|Democratic Republic of the Congo
COL|southamerica|Colombian|Colombia
CPV|africa|Cape Verdean|Cape Verde
CRO|europe|Croatian|Croatia|HRV
CUB|nacac|Cuban|Cuba
CYP|europe|Cypriot|Cyprus
CZE|europe|Czech|Czech Republic
DEN|europe|Danish|Denmark|DNK,DAN
DJI|africa|Djiboutian|Djibouti
DOM|nacac|Dominican Republic|Dominican Republic
ECU|southamerica|Ecuadorian|Ecuador
EGY|africa|Egyptian|Egypt
ERI|africa|Eritrean|Eritrea
ESP|europe|Spanish|Spain
EST|europe|Estonian|Estonia
ETH|africa|Ethiopian|Ethiopia
FIN|europe|Finnish|Finland
FRA|europe|French|France
GAB|africa|Gabonese|Gabon
GAM|africa|Gambian|Gambia|GMB
GBR|europe|British|Great Britain
GEO|europe|Georgian|Georgia
GER|europe|German|Germany|DEU
GHA|africa|Ghanaian|Ghana
GRE|europe|Greek|Greece|GRC
GRN|nacac|Grenadian|Grenada|GRD
HAI|nacac|Haitian|Haiti|HTI
HUN|europe|Hungarian|Hungary
INA|asia|Indonesian|Indonesia|IDN
IND|asia|Indian|India
IRI|asia|Iranian|Iran|IRN
IRL|europe|Irish|Ireland
ISL|europe|Icelandic|Iceland
ISR|europe|Israeli|Israel
ITA|europe|Italian|Italy
JAM|nacac|Jamaican|Jamaica
JPN|asia|Japanese|Japan
KAZ|asia|Kazakhstani|Kazakhstan
KEN|africa|Kenyan|Kenya
KOS|europe|Kosovan|Kosovo|XKX
KSA|asia|Saudi Arabian|Saudi Arabia|SAU
KUW|asia|Kuwaiti|Kuwait|KWT
LAT|europe|Latvian|Latvia|LVA
LBA|africa|Libyan|Libya|LBY
LBR|africa|Liberian|Liberia
LIE|europe|Liechtenstein|Liechtenstein
LTU|europe|Lithuanian|Lithuania
LUX|europe|Luxembourgish|Luxembourg
MAR|africa|Moroccan|Morocco
MDA|europe|Moldovan|Moldova
MEX|nacac|Mexican|Mexico
MKD|europe|Macedonian|North Macedonia
MLI|africa|Malian|Mali
MLT|europe|Maltese|Malta
MNE|europe|Montenegrin|Montenegro
MON|europe|Monégasque|Monaco|MCO
MRI|africa|Mauritian|Mauritius|MUS
NAM|africa|Namibian|Namibia
NED|europe|Dutch|Netherlands|NLD,HOL
NGR|africa|Nigerian|Nigeria|NGA
NOR|europe|Norwegian|Norway
NZL|oceania|New Zealand|New Zealand
PER|southamerica|Peruvian|Peru
POL|europe|Polish|Poland
POR|europe|Portuguese|Portugal|PRT
PUR|nacac|Puerto Rican|Puerto Rico|PRI
QAT|asia|Qatari|Qatar
ROU|europe|Romanian|Romania|ROM
RSA|africa|South African|South Africa|ZAF
RUS|europe|Russian|Russia
RWA|africa|Rwandan|Rwanda
SEN|africa|Senegalese|Senegal
SKN|nacac|Saint Kitts and Nevis|Saint Kitts and Nevis|KNA
SLO|europe|Slovenian|Slovenia|SVN
SMR|europe|Sammarinese|San Marino
SOM|africa|Somali|Somalia
SRB|europe|Serbian|Serbia
SRI|asia|Sri Lankan|Sri Lanka|LKA
SUD|africa|Sudanese|Sudan|SDN
SUI|europe|Swiss|Switzerland|CHE
SVK|europe|Slovak|Slovakia
SWE|europe|Swedish|Sweden
TAN|africa|Tanzanian|Tanzania|TZA
TOG|africa|Togolese|Togo|TGO
TTO|nacac|Trinidad and Tobago|Trinidad and Tobago|TRI
TUN|africa|Tunisian|Tunisia
TUR|europe|Turkish|Turkey
UGA|africa|Ugandan|Uganda
UKR|europe|Ukrainian|Ukraine
URU|southamerica|Uruguayan|Uruguay|URY
USA|nacac|United States|United States
UZB|asia|Uzbekistani|Uzbekistan
VEN|southamerica|Venezuelan|Venezuela
ZAM|africa|Zambian|Zambia|ZMB
ZIM|africa|Zimbabwean|Zimbabwe|ZWE
ANG|africa|Angolan|Angola|AGO
ANT|nacac|Antigua and Barbuda|Antigua and Barbuda|ATG
BAN|asia|Bangladeshi|Bangladesh|BGD
BOL|southamerica|Bolivian|Bolivia
CGO|africa|Republic of the Congo|Republic of the Congo|COG
CRC|nacac|Costa Rican|Costa Rica|CRI
DMA|nacac|Dominica|Dominica
FIJ|oceania|Fijian|Fiji|FJI
GEQ|africa|Equatorial Guinean|Equatorial Guinea|GNQ,EQG
GUA|nacac|Guatemalan|Guatemala|GTM
GUY|southamerica|Guyanese|Guyana
IRQ|asia|Iraqi|Iraq
ISV|nacac|United States Virgin Islands|U.S. Virgin Islands|VIR
IVB|nacac|British Virgin Islands|British Virgin Islands|VGB
KGZ|asia|Kyrgyz|Kyrgyzstan
KOR|asia|South Korean|South Korea
LBN|asia|Lebanese|Lebanon
LCA|nacac|Saint Lucian|Saint Lucia
MAD|africa|Malagasy|Madagascar|MDG
MAS|asia|Malaysian|Malaysia|MYS
MAW|africa|Malawian|Malawi|MWI
MOZ|africa|Mozambican|Mozambique
OMA|asia|Omani|Oman|OMN
PAN|nacac|Panamanian|Panama
PAR|southamerica|Paraguayan|Paraguay|PRY
PHI|asia|Philippine|Philippines|PHL
SGP|asia|Singaporean|Singapore|SIN
SLE|africa|Sierra Leonean|Sierra Leone
STP|africa|São Toméan|São Tomé and Príncipe
SUR|southamerica|Surinamese|Suriname
THA|asia|Thai|Thailand
TPE|asia|Chinese Taipei|Chinese Taipei|TWN
UAE|asia|United Arab Emirates|United Arab Emirates|ARE
VIE|asia|Vietnamese|Vietnam|VNM
VIN|nacac|Saint Vincent and the Grenadines|Saint Vincent and the Grenadines|VCT
`;

export const RECORD_NATIONS = TABLE.trim().split("\n").map((line) => {
  const [code, area, adjective, name, aliases = ""] = line.split("|");
  return { code, area, name, wikiTitle: `List of ${adjective} records in athletics`, aliases: aliases.split(",").filter(Boolean) };
});

const byCode = new Map(RECORD_NATIONS.flatMap((nation) => [nation.code, ...nation.aliases].map((code) => [code, nation])));

export function findNation(code) {
  return byCode.get(String(code || "").trim().toUpperCase()) || null;
}

/** « DEU » → « GER » ; code inconnu → inchangé. */
export function normalizeNoc(code) {
  const raw = String(code || "").trim().toUpperCase();
  return byCode.get(raw)?.code || raw;
}
