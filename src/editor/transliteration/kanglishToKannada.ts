/**
 * Deterministic, zero-AI, 100% offline Kanglish-to-Kannada phonetic engine.
 * Combines short/long vowels, retroflex vs. dental consonants, ottaksharas,
 * and colloquial spoken forms in < 0.2 ms per word with zero network access.
 */

const VIRAMA = '\u0CCD'; // ್
const ANUSVARA = '\u0C82'; // ಂ
const VISARGA = '\u0C83'; // ಃ

export const COLLOQUIAL_LEXICON: Record<string, string> = {
  nanu: 'ನಾನು',
  naanu: 'ನಾನು',
  uta: 'ಊಟ',
  oota: 'ಊಟ',
  madde: 'ಮಾಡ್ದೆ',
  maadde: 'ಮಾಡ್ದೆ',
  madide: 'ಮಾಡಿದೆ',
  maadide: 'ಮಾಡಿದೆ',
  madtini: 'ಮಾಡ್ತೀನಿ',
  maadtini: 'ಮಾಡ್ತೀನಿ',
  madthini: 'ಮಾಡ್ತೀನಿ',
  madtivi: 'ಮಾಡ್ತೀವಿ',
  madtare: 'ಮಾಡ್ತಾರೆ',
  madbeku: 'ಮಾಡ್ಬೇಕು',
  madbeda: 'ಮಾಡ್ಬೇಡ',
  madona: 'ಮಾಡೋಣ',
  hogtini: 'ಹೋಗ್ತೀನಿ',
  hogthini: 'ಹೋಗ್ತೀನಿ',
  hogidde: 'ಹೋಗಿದ್ದೆ',
  hogbeku: 'ಹೋಗ್ಬೇಕು',
  hode: 'ಹೋದೆ',
  hodhe: 'ಹೋದೆ',
  bande: 'ಬಂದೆ',
  bandide: 'ಬಂದಿದೆ',
  bandru: 'ಬಂದ್ರು',
  bartini: 'ಬರ್ತೀನಿ',
  barthini: 'ಬರ್ತೀನಿ',
  barbeku: 'ಬರ್ಬೇಕು',
  baralla: 'ಬರಲ್ಲ',
  tinde: 'ತಿಂದೆ',
  thinde: 'ತಿಂದೆ',
  tintini: 'ತಿಂತೀನಿ',
  tinnu: 'ತಿನ್ನು',
  tinni: 'ತಿನ್ನಿ',
  tindi: 'ತಿಂಡಿ',
  kudide: 'ಕುಡಿದೆ',
  kuditini: 'ಕುಡೀತೀನಿ',
  kudi: 'ಕುಡಿ',
  nodde: 'ನೋಡ್ದೆ',
  nodide: 'ನೋಡಿದೆ',
  nodtini: 'ನೋಡ್ತೀನಿ',
  nodona: 'ನೋಡೋಣ',
  nodu: 'ನೋಡು',
  nodi: 'ನೋಡಿ',
  kelde: 'ಕೇಳ್ದೆ',
  keltini: 'ಕೇಳ್ತೀನಿ',
  kelu: 'ಕೇಳು',
  keli: 'ಕೇಳಿ',
  helde: 'ಹೇಳ್ದೆ',
  heltini: 'ಹೇಳ್ತೀನಿ',
  helu: 'ಹೇಳು',
  heli: 'ಹೇಳಿ',
  kotte: 'ಕೊಟ್ಟೆ',
  kodtini: 'ಕೊಡ್ತೀನಿ',
  kodu: 'ಕೊಡು',
  kodi: 'ಕೊಡಿ',
  tagonde: 'ತಗೊಂಡೆ',
  tagolli: 'ತಗೊಳ್ಳಿ',
  togo: 'ತಗೋ',
  malagide: 'ಮಲಗಿದೆ',
  malagtini: 'ಮಲಗ್ತೀನಿ',
  malagu: 'ಮಲಗು',
  namaskara: 'ನಮಸ್ಕಾರ',
  namaskaara: 'ನಮಸ್ಕಾರ',
  namaste: 'ನಮಸ್ತೆ',
  bengaluru: 'ಬೆಂಗಳೂರು',
  bangalore: 'ಬೆಂಗಳೂರು',
  karnataka: 'ಕರ್ನಾಟಕ',
  kannada: 'ಕನ್ನಡ',
  mysuru: 'ಮೈಸೂರು',
  mysore: 'ಮೈಸೂರು',
  mangaluru: 'ಮಂಗಳೂರು',
  hubballi: 'ಹುಬ್ಬಳ್ಳಿ',
  dharwad: 'ಧಾರವಾಡ',
  shivamogga: 'ಶಿವಮೊಗ್ಗ',
  udupi: 'ಉಡುಪಿ',
  belagavi: 'ಬೆಳಗಾವಿ',
  dhanyavada: 'ಧನ್ಯವಾದ',
  dhanyavaada: 'ಧನ್ಯವಾದ',
  dhanyavadagalu: 'ಧನ್ಯವಾದಗಳು',
  swagata: 'ಸ್ವಾಗತ',
  shubhodaya: 'ಶುಭೋದಯ',
  shubharatri: 'ಶುಭರಾತ್ರಿ',
  chennagide: 'ಚೆನ್ನಾಗಿದೆ',
  chennagidira: 'ಚೆನ್ನಾಗಿದ್ದೀರಾ',
  chennagiddira: 'ಚೆನ್ನಾಗಿದ್ದೀರಾ',
  chennagiddini: 'ಚೆನ್ನಾಗಿದ್ದೀನಿ',
  chennagidini: 'ಚೆನ್ನಾಗಿದ್ದೀನಿ',
  hegiddira: 'ಹೇಗಿದ್ದೀರಾ',
  hegidira: 'ಹೇಗಿದ್ದೀರಾ',
  hegidiya: 'ಹೇಗಿದೀಯಾ',
  hogona: 'ಹೋಗೋಣ',
  banni: 'ಬನ್ನಿ',
  baa: 'ಬಾ',
  hogi: 'ಹೋಗಿ',
  hogo: 'ಹೋಗೋ',
  hogu: 'ಹೋಗು',
  neevu: 'ನೀವು',
  nivu: 'ನೀವು',
  neenu: 'ನೀನು',
  ninu: 'ನೀನು',
  nanna: 'ನನ್ನ',
  ninna: 'ನಿನ್ನ',
  nimma: 'ನಿಮ್ಮ',
  namma: 'ನಮ್ಮ',
  avaru: 'ಅವರು',
  ivaru: 'ಇವರು',
  avlu: 'ಅವಳು',
  avalu: 'ಅವಳು',
  avanu: 'ಅವನು',
  haage: 'ಹಾಗೆ',
  hage: 'ಹಾಗೆ',
  hege: 'ಹೇಗೆ',
  naale: 'ನಾಳೆ',
  nale: 'ನಾಳೆ',
  ivattu: 'ಇವತ್ತು',
  ninne: 'ನಿನ್ನೆ',
  mane: 'ಮನೆ',
  kelasa: 'ಕೆಲಸ',
  kelsa: 'ಕೆಲಸ',
  neeru: 'ನೀರು',
  niru: 'ನೀರು',
  kaapi: 'ಕಾಫಿ',
  chaha: 'ಚಹಾ',
  haalu: 'ಹಾಲು',
  halu: 'ಹಾಲು',
  anna: 'ಅನ್ನ',
  madu: 'ಮಾಡು',
  maadu: 'ಮಾಡು',
  maadi: 'ಮಾಡಿ',
  madi: 'ಮಾಡಿ',
  gottilla: 'ಗೊತ್ತಿಲ್ಲ',
  gottide: 'ಗೊತ್ತಿದೆ',
  gottu: 'ಗೊತ್ತು',
  gottaytu: 'ಗೊತ್ತಾಯ್ತು',
  agide: 'ಆಗಿದೆ',
  agilla: 'ಆಗಿಲ್ಲ',
  aytu: 'ಆಯ್ತು',
  aaytu: 'ಆಯ್ತು',
  agalla: 'ಆಗಲ್ಲ',
  houdu: 'ಹೌದು',
  howdu: 'ಹೌದು',
  illa: 'ಇಲ್ಲ',
  beda: 'ಬೇಡ',
  beku: 'ಬೇಕು',
  saku: 'ಸಾಕು',
  saaku: 'ಸಾಕು',
  elli: 'ಎಲ್ಲಿ',
  yelli: 'ಎಲ್ಲಿ',
  yake: 'ಯಾಕೆ',
  yaake: 'ಯಾಕೆ',
  yaaru: 'ಯಾರು',
  yaru: 'ಯಾರು',
  yenu: 'ಏನು',
  enu: 'ಏನು',
  yavaga: 'ಯಾವಾಗ',
  eshtu: 'ಎಷ್ಟು',
  preeti: 'ಪ್ರೀತಿ',
  bhashe: 'ಭಾಷೆ',
  pustaka: 'ಪುಸ್ತಕ',
  lekha: 'ಲೇಖ',
  lekhana: 'ಲೇಖನ',
  kathe: 'ಕಥೆ',
  katha: 'ಕಥೆ',
  nagara: 'ನಗರ',
  kamala: 'ಕಮಲ',
  suraksha: 'ಸುರಕ್ಷಾ',
  surakshe: 'ಸುರಕ್ಷೆ',
  bhadrate: 'ಭದ್ರತೆ',
  sneha: 'ಸ್ನೇಹ',
  mitra: 'ಮಿತ್ರ',
  kushi: 'ಖುಷಿ',
  khushi: 'ಖುಷಿ',
  santhosha: 'ಸಂತೋಷ',
  santosha: 'ಸಂತೋಷ',
  vidya: 'ವಿದ್ಯಾ',
  shanti: 'ಶಾಂತಿ',
  ananda: 'ಆನಂದ',
  bharata: 'ಭಾರತ',
  amma: 'ಅಮ್ಮ',
  appa: 'ಅಪ್ಪ',
  akka: 'ಅಕ್ಕ',
  thangi: 'ತಂಗಿ',
  tangi: 'ತಂಗಿ',
  thamma: 'ತಮ್ಮ',
  tamma: 'ತಮ್ಮ',
  magu: 'ಮಗು',
  jana: 'ಜನ',
  dina: 'ದಿನ',
  ratre: 'ರಾತ್ರಿ',
  ratri: 'ರಾತ್ರಿ',
  beligge: 'ಬೆಳಿಗ್ಗೆ',
  sanje: 'ಸಂಜೆ',
  madhyahna: 'ಮಧ್ಯಾಹ್ನ',
  ooru: 'ಊರು',
  uru: 'ಊರು',
  urige: 'ಊರಿಗೆ',
  desha: 'ದೇಶ',
  bhoomi: 'ಭೂಮಿ',
  aakasha: 'ಆಕಾಶ',
  maley: 'ಮಳೆ',
  bisilu: 'ಬಿಸಿಲು',
  chali: 'ಚಳಿ',
  olleya: 'ಒಳ್ಳೆಯ',
  olledu: 'ಒಳ್ಳೇದು',
  sari: 'ಸರಿ',
  thumba: 'ತುಂಬಾ',
  tumba: 'ತುಂಬಾ',
  swalpa: 'ಸ್ವಲ್ಪ',
  bega: 'ಬೇಗ',
  nidhana: 'ನಿಧಾನ',
  nimage: 'ನಿಮಗೆ',
  nanage: 'ನನಗೆ',
  namage: 'ನಮಗೆ',
  avarige: 'ಅವರಿಗೆ',
  mattu: 'ಮತ್ತು',
  adare: 'ಆದರೆ',
  aadare: 'ಆದರೆ',
  aadre: 'ಆದ್ರೆ',
  athava: 'ಅಥವಾ',
  yellaru: 'ಎಲ್ಲರೂ',
  ellaru: 'ಎಲ್ಲರೂ',
  parvagilla: 'ಪರವಾಗಿಲ್ಲ',
  kshamisi: 'ಕ್ಷಮಿಸಿ',
  dayavittu: 'ದಯವಿಟ್ಟು',
  ondu: 'ಒಂದು',
  eradu: 'ಎರಡು',
  mooru: 'ಮೂರು',
  muru: 'ಮೂರು',
  nalku: 'ನಾಲ್ಕು',
  aidu: 'ಐದು',
  aaru: 'ಆರು',
  elu: 'ಏಳು',
  entu: 'ಎಂಟು',
  ombattu: 'ಒಂಬತ್ತು',
  hattu: 'ಹತ್ತು',
  nooru: 'ನೂರು',
  savira: 'ಸಾವಿರ',
  samaya: 'ಸಮಯ',
  vishaya: 'ವಿಷಯ',
  hana: 'ಹಣ',
  kutumba: 'ಕುಟುಂಬ',
  raste: 'ರಸ್ತೆ',
  angadi: 'ಅಂಗಡಿ',
  shale: 'ಶಾಲೆ',
  devaru: 'ದೇವರು',
  pooje: 'ಪೂಜೆ',
  habba: 'ಹಬ್ಬ',
  suddi: 'ಸುದ್ದಿ',
  patra: 'ಪತ್ರ',
  chitra: 'ಚಿತ್ರ',
  banna: 'ಬಣ್ಣ',
  ruchi: 'ರುಚಿ',
  sihi: 'ಸಿಹಿ',
  uppu: 'ಉಪ್ಪು',
  sakkare: 'ಸಕ್ಕರೆ',
  mosaru: 'ಮೊಸರು',
  dose: 'ದೋಸೆ',
  idli: 'ಇಡ್ಲಿ',
  rotti: 'ರೊಟ್ಟಿ',
};

const COLLOQUIAL_ALTS: Record<string, string[]> = {
  nanu: ['ನಾನು', 'ನನು'],
  naanu: ['ನಾನು', 'ನಾಣು'],
  uta: ['ಊಟ', 'ಉಟ'],
  oota: ['ಊಟ', 'ಒಟ'],
  madde: ['ಮಾಡ್ದೆ', 'ಮದ್ದೆ'],
  maadde: ['ಮಾಡ್ದೆ', 'ಮಾದ್ದೆ'],
  namaskara: ['ನಮಸ್ಕಾರ', 'ನಮಸ್ಕರ'],
  namaste: ['ನಮಸ್ತೆ', 'ನಮಸ್ತೇ'],
  bengaluru: ['ಬೆಂಗಳೂರು', 'ಬೆಂಗಳೂರ್'],
  kannada: ['ಕನ್ನಡ', 'ಕನ್ನಡಾ'],
  dhanyavada: ['ಧನ್ಯವಾದ', 'ಧನ್ಯವಾದಗಳು'],
  chennagide: ['ಚೆನ್ನಾಗಿದೆ', 'ಚೆನ್ನಾಗಿದೆಯೇ'],
  hegiddira: ['ಹೇಗಿದ್ದೀರಾ', 'ಹೇಗಿದೀರ'],
  gottilla: ['ಗೊತ್ತಿಲ್ಲ', 'ಗೊತ್ತಿಲ್ಲಾ'],
  tumba: ['ತುಂಬಾ', 'ತುಂಬ'],
  thumba: ['ತುಂಬಾ', 'ತುಂಬ'],
  swagata: ['ಸ್ವಾಗತ', 'ಸ್ವಾಗತಂ'],
  dayavittu: ['ದಯವಿಟ್ಟು', 'ದಯವಿಟು'],
  kshamisi: ['ಕ್ಷಮಿಸಿ', 'ಕ್ಷಮಿಸು'],
  maadi: ['ಮಾಡಿ', 'ಮಡಿ'],
  madi: ['ಮಾಡಿ', 'ಮಡಿ'],
  sari: ['ಸರಿ', 'ಸರೀ'],
  banni: ['ಬನ್ನಿ', 'ಬನಿ'],
  hogi: ['ಹೋಗಿ', 'ಹೋಗೀ'],
  mane: ['ಮನೆ', 'ಮನ'],
  katha: ['ಕಥೆ', 'ಕಥಾ'],
  kathe: ['ಕಥೆ', 'ಕಥಾ'],
};

/**
 * Curated Kanglish words that must take precedence over rare English homographs
 * (e.g., "mane" -> ಮನೆ, "sari" -> ಸರಿ, "kannada" -> ಕನ್ನಡ).
 */
export const CURATED_KANNADA_PRIORITY = new Set<string>([
  'nanu',
  'naanu',
  'uta',
  'oota',
  'madde',
  'maadde',
  'mane',
  'sari',
  'kannada',
  'anna',
  'amma',
  'appa',
  'akka',
  'banni',
  'hogi',
  'illa',
  'houdu',
  'beku',
  'beda',
  'saku',
  'gottu',
  'gottilla',
  'gottide',
  'tumba',
  'thumba',
  'swalpa',
  'chennagide',
  'hegiddira',
  'namaskara',
  'namaste',
  'bengaluru',
  'mysuru',
  'dhanyavada',
  'bharata',
  'kamala',
  'nagara',
  'pustaka',
  'katha',
  'kathe',
  'kelasa',
  'neeru',
  'haalu',
  'yake',
  'elli',
  'yaru',
  'yaaru',
  'yenu',
  'hege',
  'hogtini',
  'bande',
  'bartini',
  'madtini',
  'madide',
  'nodde',
  'kelde',
  'helde',
  'kotte',
  'tagonde',
  'aytu',
  'aaytu',
  'tinde',
  'nanna',
  'ninna',
  'nimma',
  'namma',
  'neenu',
  'neevu',
  'ninu',
  'nivu',
  'ivattu',
  'naale',
  'ninne',
  'dayavittu',
  'kshamisi',
]);

/**
 * Common English words kept untouched in Latin script when typed in bilingual mode.
 * Carefully omits Kanglish priority tokens.
 */
export const COMMON_ENGLISH_CORE = new Set<string>([
  'the', 'be', 'to', 'of', 'and', 'in', 'that', 'have', 'it', 'for', 'not', 'on', 'with', 'he',
  'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she',
  'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up', 'out',
  'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like', 'time', 'no',
  'just', 'him', 'know', 'take', 'people', 'into', 'year', 'your', 'good', 'some', 'could', 'them',
  'see', 'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its', 'over', 'think', 'also',
  'back', 'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new',
  'want', 'because', 'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are', 'was', 'were',
  'been', 'has', 'had', 'did', 'does', 'am', 'very', 'much', 'more', 'hello', 'hi', 'hey',
  'thanks', 'thank', 'please', 'sorry', 'yes', 'no', 'ok', 'okay', 'sure', 'fine', 'great',
  'meeting', 'office', 'project', 'today', 'tomorrow', 'yesterday', 'document', 'note', 'notes',
  'report', 'email', 'message', 'phone', 'call', 'home', 'house', 'water', 'food', 'lunch',
  'dinner', 'breakfast', 'coffee', 'tea', 'morning', 'evening', 'night', 'week', 'month',
  'world', 'man', 'male', 'woman', 'female', 'friend', 'family', 'team', 'plan', 'update',
  'review', 'file', 'save', 'open', 'close', 'edit', 'read', 'write', 'send', 'check', 'done',
  'need', 'help', 'right', 'left', 'here', 'where', 'why', 'when', 'name', 'place', 'city',
  'train', 'bus', 'flight', 'metro', 'station', 'airport', 'hotel', 'desk', 'room', 'class',
  'school', 'college', 'book', 'page', 'line', 'word', 'text', 'list', 'item', 'data', 'code',
  'app', 'web', 'link', 'mode', 'fast', 'slow', 'true', 'false', 'real', 'best', 'better',
  'same', 'next', 'last', 'long', 'short', 'high', 'low', 'big', 'small', 'old', 'young',
]);

const INDEPENDENT_VOWELS: Array<[string, string]> = [
  ['aa', 'ಆ'],
  ['ee', 'ಈ'],
  ['ii', 'ಈ'],
  ['oo', 'ಊ'],
  ['uu', 'ಊ'],
  ['Ru', 'ಋ'],
  ['ae', 'ಏ'],
  ['ey', 'ಏ'],
  ['ai', 'ಐ'],
  ['oa', 'ಓ'],
  ['au', 'ಔ'],
  ['ou', 'ಔ'],
  ['A', 'ಆ'],
  ['I', 'ಈ'],
  ['U', 'ಊ'],
  ['E', 'ಏ'],
  ['O', 'ಓ'],
  ['a', 'ಅ'],
  ['i', 'ಇ'],
  ['u', 'ಉ'],
  ['e', 'ಎ'],
  ['o', 'ಒ'],
];

const VOWEL_MATRAS: Array<[string, string]> = [
  ['aa', 'ಾ'],
  ['ee', 'ೀ'],
  ['ii', 'ೀ'],
  ['oo', 'ೂ'],
  ['uu', 'ೂ'],
  ['Ru', 'ೃ'],
  ['ae', 'ೇ'],
  ['ey', 'ೇ'],
  ['ai', 'ೈ'],
  ['oa', 'ೋ'],
  ['au', 'ೌ'],
  ['ou', 'ೌ'],
  ['A', 'ಾ'],
  ['I', 'ೀ'],
  ['U', 'ೂ'],
  ['E', 'ೇ'],
  ['O', 'ೋ'],
  ['a', ''],
  ['i', 'ಿ'],
  ['u', 'ು'],
  ['e', 'ೆ'],
  ['o', 'ೊ'],
];

const CONSONANTS: Array<[string, string]> = [
  ['chh', 'ಛ'],
  ['shh', 'ಷ'],
  ['ksh', 'ಕ್ಷ'],
  ['gn', 'ಜ್ಞ'],
  ['jn', 'ಜ್ಞ'],
  ['kh', 'ಖ'],
  ['gh', 'ಘ'],
  ['ch', 'ಚ'],
  ['Ch', 'ಛ'],
  ['jh', 'ಝ'],
  ['Th', 'ಠ'],
  ['Dh', 'ಢ'],
  ['th', 'ಥ'],
  ['dh', 'ಧ'],
  ['ph', 'ಫ'],
  ['bh', 'ಭ'],
  ['Sh', 'ಷ'],
  ['sh', 'ಶ'],
  ['ny', 'ಞ'],
  ['K', 'ಖ'],
  ['G', 'ಘ'],
  ['c', 'ಚ'],
  ['J', 'ಝ'],
  ['T', 'ಟ'],
  ['D', 'ಡ'],
  ['N', 'ಣ'],
  ['P', 'ಫ'],
  ['B', 'ಭ'],
  ['S', 'ಶ'],
  ['L', 'ಳ'],
  ['k', 'ಕ'],
  ['q', 'ಕ'],
  ['g', 'ಗ'],
  ['j', 'ಜ'],
  ['z', 'ಜ'],
  ['t', 'ತ'],
  ['d', 'ದ'],
  ['n', 'ನ'],
  ['p', 'ಪ'],
  ['f', 'ಫ'],
  ['b', 'ಬ'],
  ['m', 'ಮ'],
  ['y', 'ಯ'],
  ['r', 'ರ'],
  ['l', 'ಲ'],
  ['v', 'ವ'],
  ['w', 'ವ'],
  ['s', 'ಸ'],
  ['h', 'ಹ'],
];

function matchPrefix(
  input: string,
  index: number,
  table: Array<[string, string]>,
): [string, string] | null {
  for (const [latin, kannada] of table) {
    if (input.startsWith(latin, index)) {
      return [latin, kannada];
    }
  }
  return null;
}

const KANNADA_DIGITS = ['೦', '೧', '೨', '೩', '೪', '೫', '೬', '೭', '೮', '೯'];

export function phoneticSkeleton(roman: string): string {
  return roman
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/aa/g, 'a')
    .replace(/ee|ii/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/chh/g, 'c')
    .replace(/ch/g, 'c')
    .replace(/shh|sh/g, 's')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/bh/g, 'b')
    .replace(/ph/g, 'f')
    .replace(/w/g, 'v')
    .replace(/q/g, 'k')
    .replace(/z/g, 'j')
    .replace(/(.)\1+/g, '$1');
}

export function phoneticTransliterate(word: string): string {
  let out = '';
  let i = 0;

  while (i < word.length) {
    const ch = word[i];

    // Special cluster: x -> ಕ್ + ಷ
    if (ch === 'x' || ch === 'X') {
      out += `ಕ${VIRAMA}ಷ`;
      i += 1;
      const matra = matchPrefix(word, i, VOWEL_MATRAS);
      if (matra) {
        out += matra[1];
        i += matra[0].length;
      } else if (i < word.length) {
        out += VIRAMA;
      }
      continue;
    }

    // Explicit anusvara / visarga
    if (ch === 'M') {
      out += ANUSVARA;
      i += 1;
      continue;
    }
    if (ch === 'H') {
      out += VISARGA;
      i += 1;
      continue;
    }

    // Nasal-before-stop heuristic (e.g., bengaluru/shankara/kamba/bande)
    const nextChar = word[i + 1];
    if (
      (ch === 'n' && nextChar && /[kgcjTDpb]/.test(nextChar) && word[i + 1] !== 'n') ||
      (ch === 'm' && nextChar && /[pb]/.test(nextChar))
    ) {
      out += ANUSVARA;
      i += 1;
      continue;
    }

    // Consonant syllable + conjunct (ottakshara)
    const cons = matchPrefix(word, i, CONSONANTS);
    if (cons) {
      out += cons[1];
      i += cons[0].length;

      const matra = matchPrefix(word, i, VOWEL_MATRAS);
      if (matra) {
        out += matra[1];
        i += matra[0].length;
      } else {
        out += VIRAMA;
      }
      continue;
    }

    // Independent vowel
    const vowel = matchPrefix(word, i, INDEPENDENT_VOWELS);
    if (vowel) {
      out += vowel[1];
      i += vowel[0].length;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function transliterateKanglishWord(word: string, options?: { convertDigits?: boolean }): string {
  if (!word) return word;

  if (/^[0-9]+$/.test(word)) {
    if (!options?.convertDigits) return word;
    return word.replace(/[0-9]/g, (d) => KANNADA_DIGITS[Number(d)] ?? d);
  }

  if (!/^[A-Za-z]+$/.test(word)) {
    return word;
  }

  const lower = word.toLowerCase();
  if (COLLOQUIAL_LEXICON[lower]) {
    return COLLOQUIAL_LEXICON[lower];
  }

  return phoneticTransliterate(word);
}

/**
 * Generates up to `limit` deterministic Kannada candidates for a Latin word,
 * supporting long-vowel, retroflex/dental, and colloquial phonetic variations.
 */
export function getKannadaCandidates(word: string, limit = 3): string[] {
  if (!word || !/^[A-Za-z]+$/.test(word)) return [];

  const lower = word.toLowerCase();
  const seen = new Set<string>();
  const add = (val: string) => {
    if (val && !seen.has(val) && seen.size < limit) {
      seen.add(val);
    }
  };

  if (COLLOQUIAL_ALTS[lower]) {
    for (const c of COLLOQUIAL_ALTS[lower]) add(c);
  }

  add(transliterateKanglishWord(word));

  const variants: string[] = [];

  if (lower.endsWith('a')) variants.push(`${word}a`);
  if (lower.endsWith('i')) variants.push(`${word.slice(0, -1)}ee`);
  if (lower.endsWith('u')) variants.push(`${word.slice(0, -1)}oo`);

  if (/t/i.test(word)) variants.push(word.replace(/t/g, 'T'));
  if (/d/i.test(word)) variants.push(word.replace(/d/g, 'D'));
  if (/n/i.test(word)) variants.push(word.replace(/n/g, 'N'));
  if (/l/i.test(word)) variants.push(word.replace(/l/g, 'L'));
  if (/sh/i.test(word)) variants.push(word.replace(/sh/gi, 'Sh'));
  if (/s/i.test(word) && !/sh/i.test(word)) variants.push(word.replace(/s/g, 'sh'));

  if (/[bcdfghjklmnpqrstvwxyz]$/i.test(word)) {
    variants.push(`${word}u`);
    variants.push(`${word}a`);
  }

  for (const variant of variants) {
    if (seen.size >= limit) break;
    add(phoneticTransliterate(variant));
  }

  if (seen.size < limit) {
    add(word);
  }

  return Array.from(seen).slice(0, limit);
}

/**
 * Synchronous deterministic fallback used when the Web Worker cache has not yet warmed up
 * or in non-worker unit test environments. Preserves common English words untouched.
 */
export function resolveKanglishFallback(word: string): {
  shouldConvert: boolean;
  candidates: string[];
} {
  if (!word || !/^[A-Za-z]+$/.test(word)) {
    return { shouldConvert: false, candidates: [] };
  }

  const lower = word.toLowerCase();
  const isSingleLetter = word.length === 1;
  const isKannadaPriority = CURATED_KANNADA_PRIORITY.has(lower);
  const isEnglish = !isKannadaPriority && (isSingleLetter || COMMON_ENGLISH_CORE.has(lower));

  const knRaw = getKannadaCandidates(word, 3).filter((c) => c !== word);
  if (isEnglish) {
    const candidates = [word, ...knRaw].slice(0, 3);
    return { shouldConvert: false, candidates };
  }

  const candidates = [...knRaw.slice(0, 2), word].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, 3);
  return {
    shouldConvert: candidates.length > 0 && candidates[0] !== word,
    candidates,
  };
}

/**
 * Translates an entire sentence/paragraph of Latin Kanglish words into Kannada,
 * preserving spaces, punctuation, and existing non-Latin characters.
 */
export function transliterateKanglishText(
  text: string,
  options?: { convertDigits?: boolean },
): string {
  return text.replace(/[A-Za-z0-9]+/g, (token) => transliterateKanglishWord(token, options));
}
