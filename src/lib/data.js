import { parseIngredients, sourcesInWord, takeFreeFrom } from './ingredients/parse'
import { isKnownWord, isListedWord } from './ingredients/vocabulary'
import { normalizeWord } from './ingredients/normalize'
export const LANGS = [
  { id: 'en', mark: 'EN', native: 'English', hint: 'Learn Arabic through English' },
  { id: 'de', mark: 'DE', native: 'Deutsch', hint: 'Arabisch lernen auf Deutsch' },
  { id: 'fr', mark: 'FR', native: 'Français', hint: "Apprendre l'arabe en français" },
  { id: 'es', mark: 'ES', native: 'Español', hint: 'Aprender árabe en español' },
  { id: 'ja', mark: '日', native: '日本語', hint: 'アラビア語を日本語で学ぶ' },
  { id: 'ar', mark: 'ع', native: 'العربية', hint: 'تعلّم بلغة القرآن مباشرة' },
]

export const PRAYERS = [
  { ar: 'الفجر', t: '5:02' },
  { ar: 'الظهر', t: '12:58' },
  { ar: 'العصر', t: '16:31' },
  { ar: 'المغرب', t: '19:47' },
  { ar: 'العشاء', t: '21:12' },
]
export const NOW_I = 2

export const AYAT = [
  { v: 'وَمَن يَتَّقِ اللَّهَ يَجْعَل لَّهُ مَخْرَجًا', en: 'Whoever is mindful of God, He makes a way out for them from every hardship.', ar: 'ومن يخف الله ويطعه يجعل له من كل ضيق مخرجًا.' },
  { v: 'إِنَّ مَعَ الْعُسْرِ يُسْرًا', en: 'Indeed, with hardship comes ease.', ar: 'مع كل شدة تيسير من الله قريب.' },
  { v: 'فَاذْكُرُونِي أَذْكُرْكُمْ', en: 'Remember Me, and I will remember you.', ar: 'اذكر الله يذكرك في الملأ الأعلى.' },
  { v: 'وَقُل رَّبِّ زِدْنِي عِلْمًا', en: 'And say: My Lord, increase me in knowledge.', ar: 'ادعُ الله أن يزيدك علمًا نافعًا.' },
]

// feature meta (language-independent)
export const FEATURES = {
  poseNew: { ic: '🧎', ar: 'صلاة', lead: true, span: true, screen: 'salah' },
  poseChild: { ic: '🧎', ar: 'صلاة', lead: true, span: true, screen: 'salah' },
  poseAdult: { ic: '🧎', ar: 'صلاة', lead: true, span: true, screen: 'salah' },
  rashed: { ic: '💬', ar: 'راشد', span: true, screen: 'rashed' },
  wudu: { ic: '💧', ar: 'وضوء' },
  basics: { ic: '🕋', ar: 'أركان' },
  tarteel: { ic: '📖', ar: 'ترتيل' },
  tajweed: { ic: '📖', ar: 'تجويد', screen: 'mushaf', payload: { tajweed: true } },
  letters: { ic: '🔤', ar: 'أ ب' },
  names: { ic: '✨', ar: '٩٩' },
  quiz: { ic: '🎯', ar: '؟' },
  fajr: { ic: '⏰', ar: 'فجر', screen: 'alarm' },
  map: { ic: '🗺️', ar: 'حلال', screen: 'map' },
  events: { ic: '📅', ar: 'عرفة', screen: 'events' },
  reminders: { ic: '⏰', ar: 'تذكير', span: true, screen: 'alarm' },
  scan: { ic: '🔎', ar: 'مسح', screen: 'scanner' },
  mushaf: { ic: '📗', ar: 'مصحف', screen: 'mushaf' },
  tasbih: { ic: '📿', ar: 'سبحة', screen: 'tasbih' },
}

export const PERSONAS = {
  child: { practice: ['poseChild', 'letters', 'quiz'], daily: ['mushaf', 'tasbih', 'names', 'wudu'] },
  new: { practice: ['poseNew', 'wudu', 'basics', 'tarteel'], daily: ['rashed', 'reminders', 'mushaf', 'tasbih', 'scan', 'map', 'names'] },
  adult: { practice: ['poseAdult', 'tajweed'], daily: ['rashed', 'reminders', 'mushaf', 'tasbih', 'scan', 'map', 'names'] },
}

export const SITES = [
  { n: 'موقع الشيخ ابن باز', d: 'binbaz.org.sa' },
  { n: 'الإسلام سؤال وجواب', d: 'islamqa.info' },
  { n: 'إسلام ويب', d: 'islamweb.net' },
  { n: 'موقع الشيخ ابن عثيمين', d: 'binothaimeen.net' },
]

// ingredient knowledge base (haram / doubtful)
export const RULES = [
  {
    // Arabic pattern tolerates OCR mix-ups between dotted/undotted letters (خ/ح/ج, ن/ب/ت/ث, ز/ر)
    id: 'pork', s: 'haram', re: /\b(pork|porcine|swine|bacon|ham|lard|prosciutto|chorizo|pancetta|gammon|pig|hog|porc|schwein|schweinefleisch|cerdo)\b|[خحج][نبتث][زر][يى]ر/i,
    n: { en: 'Pork / pig-derived', ar: 'خنزير', de: 'Schwein / vom Schwein', fr: 'Porc / dérivé du porc', es: 'Cerdo / derivado del cerdo', ja: '豚肉・豚由来' },
    w: {
      en: 'Pork and anything from pigs is impermissible.',
      ar: 'الخنزير وما يُشتق منه محرّم.',
      de: 'Schweinefleisch und alles vom Schwein ist unzulässig.',
      fr: 'Le porc et tout ce qui en provient est illicite.',
      es: 'El cerdo y todo lo que provenga de él es ilícito.',
      ja: '豚肉および豚に由来するものはすべて許されません。',
    },
  },
  {
    id: 'alcohol', s: 'haram', re: /(^|[^\p{L}\p{N}_])(alcohol|alcool|alkohol|ethanol|wine|beer|rum|liqueur|brandy|vodka|whisky|whiskey|tequila|champagne|sake|mirin|sherry|gin)(?![\p{L}\p{N}_])|كحول|خمر|نبيذ|ويسكي|بيرة|فودكا/iu,
    n: { en: 'Alcohol / intoxicant', ar: 'كحول', de: 'Alkohol / Rauschmittel', fr: 'Alcool / enivrant', es: 'Alcohol / embriagante', ja: 'アルコール・酩酊物' },
    w: {
      en: 'Drinking alcohol and added ethanol are impermissible.',
      ar: 'الخمر والكحول المضاف محرّم.',
      de: 'Alkohol zu trinken und zugesetztes Ethanol sind unzulässig.',
      fr: 'Boire de l’alcool et l’éthanol ajouté sont illicites.',
      es: 'Beber alcohol y el etanol añadido son ilícitos.',
      ja: '飲酒および添加されたエタノールは許されません。',
    },
  },
  {
    id: 'gelatin', s: 'doubtful', certOk: true, re: /\b(gelatin|gelatine|gélatine|gelatina)\b|جيلاتين|جلاتين/i,
    n: { en: 'Gelatin', ar: 'جيلاتين', de: 'Gelatine', fr: 'Gélatine', es: 'Gelatina', ja: 'ゼラチン' },
    w: {
      en: 'Usually pork or non-halal beef. Fine only from a halal-certified or fish source — verify.',
      ar: 'غالبًا من الخنزير أو بقر غير مذكّى. يُقبل من مصدر موثّق حلال أو سمكي — تحقّق.',
      de: 'Meist vom Schwein oder von nicht halal geschlachtetem Rind. Nur aus halal-zertifizierter Quelle oder von Fisch unbedenklich — prüfe es.',
      fr: 'Le plus souvent de porc ou de bœuf non halal. Acceptable seulement d’une source certifiée halal ou de poisson — vérifiez.',
      es: 'Normalmente de cerdo o de vacuno no halal. Solo es aceptable de origen certificado halal o de pescado: compruébalo.',
      ja: '多くは豚または非ハラール牛の由来です。ハラール認証または魚由来の場合のみ問題ありません。確認してください。',
    },
  },
  {
    id: 'rennet', s: 'doubtful', certOk: true, re: /\b(rennet|rennin)\b|أنفحة|منفحة/i,
    n: { en: 'Rennet (in cheese)', ar: 'أنفحة', de: 'Lab (im Käse)', fr: 'Présure (dans le fromage)', es: 'Cuajo (en el queso)', ja: 'レンネット（チーズ）' },
    w: {
      en: 'Animal rennet only fine if from a halal-slaughtered animal; microbial is fine.',
      ar: 'الأنفحة الحيوانية تُقبل إن كانت من مذكّى؛ والميكروبية لا بأس بها.',
      de: 'Tierisches Lab ist nur von einem halal geschlachteten Tier unbedenklich; mikrobielles Lab ist unbedenklich.',
      fr: 'La présure animale n’est acceptable que d’un animal abattu selon le rite ; la présure microbienne est sans problème.',
      es: 'El cuajo animal solo es aceptable si viene de un animal sacrificado según el rito; el microbiano no tiene problema.',
      ja: '動物性レンネットはハラール屠畜の動物に由来する場合のみ問題ありません。微生物由来は問題ありません。',
    },
  },
  {
    id: 'carmine', s: 'doubtful', re: /\b(carmine|cochineal)\b|E ?120/i,
    n: { en: 'Carmine (E120)', ar: 'قرمز E120', de: 'Karmin (E120)', fr: 'Carmin (E120)', es: 'Carmín (E120)', ja: 'コチニール（E120）' },
    w: {
      en: 'A red colour from insects — treated as doubtful by many.',
      ar: 'لون أحمر من الحشرات — يُعدّ مشبوهًا عند كثيرين.',
      de: 'Ein roter Farbstoff aus Insekten — von vielen als zweifelhaft eingestuft.',
      fr: 'Un colorant rouge tiré d’insectes — considéré comme douteux par beaucoup.',
      es: 'Un colorante rojo obtenido de insectos: muchos lo consideran dudoso.',
      ja: '昆虫から取られる赤色色素で、疑わしいとする見解が多くあります。',
    },
  },
  {
    id: 'mono', s: 'doubtful', re: /\bmono-?\s*(and|&)?\s*-?diglycerides?\b|\bE ?471\b/i,
    n: { en: 'Mono/di-glycerides (E471)', ar: 'دهون مستحلبة E471', de: 'Mono-/Diglyceride (E471)', fr: 'Mono/diglycérides (E471)', es: 'Mono/diglicéridos (E471)', ja: 'モノ・ジグリセリド（E471）' },
    w: {
      en: 'Emulsifiers that can be plant or animal fat — source matters.',
      ar: 'مستحلبات قد تكون دهنًا نباتيًا أو حيوانيًا — المصدر مهم.',
      de: 'Emulgatoren, die aus pflanzlichem oder tierischem Fett stammen können — die Herkunft entscheidet.',
      fr: 'Des émulsifiants qui peuvent venir de graisse végétale ou animale — l’origine compte.',
      es: 'Emulgentes que pueden ser de grasa vegetal o animal: el origen importa.',
      ja: '植物性にも動物性にもなり得る乳化剤で、由来が問題になります。',
    },
  },
  {
    id: 'whey', s: 'doubtful', re: /\bwhey\b|مصل اللبن/i,
    n: { en: 'Whey', ar: 'مصل اللبن', de: 'Molke', fr: 'Petit-lait (lactosérum)', es: 'Suero de leche', ja: 'ホエイ（乳清）' },
    w: {
      en: 'Doubtful only if made with animal rennet — often fine.',
      ar: 'مشبوه فقط إن صُنع بأنفحة حيوانية — غالبًا لا بأس.',
      de: 'Nur zweifelhaft, wenn mit tierischem Lab hergestellt — oft unbedenklich.',
      fr: 'Douteux seulement s’il est fait avec de la présure animale — souvent sans problème.',
      es: 'Dudoso solo si se elabora con cuajo animal: a menudo no hay problema.',
      ja: '動物性レンネットを使う場合のみ疑わしく、多くは問題ありません。',
    },
  },
  {
    id: 'shellac', s: 'doubtful', re: /\b(shellac|confectioner'?s glaze)\b|E ?904/i,
    n: { en: 'Shellac (E904)', ar: 'شمع اللاك E904' },
    w: { en: 'A resin secreted by insects; some scholars permit it, others treat it as doubtful.', ar: 'مادة راتنجية تفرزها الحشرات؛ أجازها بعض العلماء وتوقّف فيها آخرون.' },
  },
  {
    id: 'cysteine', s: 'doubtful', re: /\bL-?\s?cysteine\b|E ?920/i,
    n: { en: 'L-cysteine (E920)', ar: 'إل-سيستين E920' },
    w: { en: 'Often made from animal hair or feathers (sometimes human or pig) — source matters.', ar: 'كثيرًا ما تُستخرج من شعر أو ريش الحيوان (وأحيانًا من الخنزير) — المصدر مهم.' },
  },
  {
    id: 'glycerin', s: 'doubtful', re: /\b(glycerin|glycerine|glycerol)\b|E ?422|جلسرين|غليسرين/i,
    n: { en: 'Glycerin (E422)', ar: 'جلسرين E422' },
    w: { en: 'Can be plant-based or animal-based — source matters.', ar: 'قد يكون نباتيًا أو حيوانيًا — المصدر مهم.' },
  },
  {
    id: 'blood', s: 'haram', re: /\b(blood|blood plasma)\b|(^|\s)دم(\s|$)/i,
    n: { en: 'Blood / blood plasma', ar: 'دم' },
    w: { en: 'Blood is impermissible.', ar: 'الدم المسفوح محرّم.' },
  },
  {
    id: 'meat', s: 'doubtful', certOk: true, re: /\b(beef|chicken|lamb|mutton|turkey|veal|duck|meat)\b|لحم|دجاج|بقر|غنم|ضأن|\b(?:jambon|lardons?|jam[oó]n|tocino)\s+de\s+(?:dinde|poulet|volaille|canard|boeuf|bœuf|pavo|pollo|pato|ternera)\b|(?:^|[^\p{L}\p{N}_])(?:pepperonis?|salamis?|salame|salamini|salamino)(?![\p{L}\p{N}_])|(?:^|[^\p{L}\p{N}_])(?:(?:puten|rinder|truthahn|h(?:ä|ae)hnchen|gefl(?:ü|ue)gel)-?schinken|(?:rind|kalb|lamm|h(?:ü|ue)hner|gefl(?:ü|ue)gel|hack)[- ]?fleisch|(?:puten|h(?:ä|ae)hnchen)[- ]?brust|rinder[- ]?br(?:ü|ue)he|fleisch(?!-)|truthahn|ente)(?![\p{L}\p{N}_])|(?:^|[^\p{L}\p{N}_])(?:puten[- ]?fleisch|h(?:ä|ae)hnchen[- ]?fleisch|truthahn[- ]?fleisch|enten[- ]?fleisch|g(?:ä|ae)nse[- ]?fleisch|kalbs[- ]?fleisch|wild[- ]?fleisch|h(?:ä|ae)hnchen[- ]?brust[- ]?filet|puten[- ]?brust[- ]?filet|h(?:ä|ae)hnchen[- ]?filet|puten[- ]?filet|rinder[- ]?filet|kalbs[- ]?filet|lamm[- ]?filet|enten[- ]?brust|enten[- ]?keule|g(?:ä|ae)nse[- ]?keule|h(?:ä|ae)hnchen[- ]?keule|puten[- ]?keule|lamm[- ]?keule|rinder[- ]?hack(?:[- ]?fleisch)?|lamm[- ]?hack|puten[- ]?hack|fleisch[- ]?br(?:ü|ue)he|fleisch[- ]?extrakt|rindfleisch[- ]?br(?:ü|ue)he|rindfleisch[- ]?extrakt|h(?:ü|ue)hner[- ]?br(?:ü|ue)he|h(?:ä|ae)hnchen[- ]?br(?:ü|ue)he|gefl(?:ü|ue)gel[- ]?br(?:ü|ue)he|lammfleisch[- ]?br(?:ü|ue)he|rinder[- ]?br(?:ü|ue)he[- ]?pulver|(?:pute|huhn|h(?:ä|ae)hnchen|gans|kalb|lamm)(?!-))(?![\p{L}\p{N}_])/iu, // WP-HS5 P1: pepperoni/salami are meat of unknown source; P2/P3 (CP3): listed German meat terms, same rule; WP-HS6 rows A-F (CP1): further German meat compounds and standalone words
    n: { en: 'Meat or poultry', ar: 'لحم أو دواجن' },
    w: { en: 'Halal only if slaughtered according to Islamic rules — look for halal certification.', ar: 'لا يحلّ إلا إن كان مذكّى على الطريقة الشرعية — ابحث عن شهادة حلال.' },
  },
  {
    id: 'animalfat', s: 'doubtful', certOk: true, re: /\b(tallow|suet|dripping|animal (fat|fats|shortening|oil))\b|شحم|دهون حيوانية/i,
    n: { en: 'Animal fat', ar: 'دهن حيواني' },
    w: { en: 'Could come from pork or from non-halal slaughter — verify the source.', ar: 'قد يكون من الخنزير أو من ذبيحة غير مذكّاة — تحقّق من المصدر.' },
  },
  {
    id: 'enzymes', s: 'doubtful', certOk: true, re: /\b(pepsin|lipase|pancreatin|trypsin|animal enzymes?)\b/i,
    n: { en: 'Enzymes (possibly animal)', ar: 'إنزيمات (قد تكون حيوانية)' },
    w: { en: 'Can be animal-derived (sometimes from pigs) or microbial — verify the source.', ar: 'قد تكون حيوانية (أحيانًا من الخنزير) أو ميكروبية — تحقّق من المصدر.' },
  },
  {
    id: 'inosinate', s: 'doubtful', re: /\bE ?(627|631|635)\b|\b(disodium (inosinate|guanylate|5'?-ribonucleotides?)|inosinate)\b/i,
    n: { en: 'Flavour enhancer (E627/E631/E635)', ar: 'محسّن نكهة E631' },
    w: { en: 'Often made from meat or fish — source matters.', ar: 'كثيرًا ما يُستخرج من اللحم أو السمك — المصدر مهم.' },
  },
  {
    id: 'bonephos', s: 'doubtful', re: /\bE ?542\b|\bbone (phosphate|char|meal)\b/i,
    n: { en: 'Bone phosphate (E542)', ar: 'فوسفات العظام E542' },
    w: { en: 'Made from animal bones — source matters.', ar: 'يُصنع من عظام الحيوان — المصدر مهم.' },
  },
  {
    id: 'collagen', s: 'doubtful', certOk: true, re: /\bcollagen\b|كولاجين/i,
    n: { en: 'Collagen', ar: 'كولاجين' },
    w: { en: 'Usually from pork or non-halal beef — verify the source.', ar: 'غالبًا من الخنزير أو بقر غير مذكّى — تحقّق من المصدر.' },
  },
  {
    id: 'fatty', s: 'doubtful', re: /\bE ?(470[ab]?|472[a-f]?|473|474|475|477|481|482|491|492|493|494|495|570)\b|\b(stearic acid|magnesium stearate|sorbitan (mono|tri)stearate)\b/i,
    n: { en: 'Fatty-acid derivatives (E470–E495, E570)', ar: 'مشتقات الأحماض الدهنية' },
    w: { en: 'Can be plant or animal fat — source matters.', ar: 'قد تكون من دهن نباتي أو حيواني — المصدر مهم.' },
  },
  {
    id: 'vanilla', s: 'doubtful', re: /\bvanilla extract\b|مستخلص الفانيليا/i,
    n: { en: 'Vanilla extract', ar: 'مستخلص الفانيليا' },
    w: { en: 'Usually made with alcohol as the solvent — check if alcohol-free.', ar: 'يُستخلص عادةً بالكحول — تحقّق إن كان خاليًا منه.' },
  },
  {
    id: 'winevinegar', s: 'doubtful', re: /WINEVINEGAR/,
    n: { en: 'Wine vinegar', ar: 'خل النبيذ' },
    w: { en: 'Scholars differ on vinegar made from wine — treat as doubtful.', ar: 'اختلف العلماء في خلّ الخمر — يُعدّ مشبوهًا.' },
  },
]

// pick a translated field from a {en, ar, de, fr, es, ja} object, falling back to English
export const pick = (o, lang) => (o && (o[lang] || o.en)) || ''

export const HALAL_RE = /(^|[^\p{L}\p{N}_])halal(?![\p{L}\p{N}_])|حلال/iu

// Extra knowledge per rule, kept apart from the display texts above.
//  subjects  - words a "free from X" statement can use to switch this rule off ("pork-free", "alcohol-free")
//  okSources - if the item says its source is one of these ("vegetable", "microbial", "fish"), the concern is gone
//  except    - exact phrases that look risky but are not ("turkey ham", "blood orange", "wine vinegar")
const EXTRA = {
  pork: {
    // WP-HS4: French/German/Spanish pork words with Unicode boundaries. "Speck" only in clear German contexts
    // (compounds, German adjectives): a bare "speck" is also an English word, so it is left unclassified.
    re: /\b(pork|porcine|swine|bacon|ham|lard|prosciutto|chorizo|pancetta|gammon|pig|hog|porc|schwein\w*|schmalz|cerdo)\b|[خحج][نبتث][زر][يى]ر|(?:^|[^\p{L}\p{N}_])(?:jambon|lardons?|saindoux|schinken\p{L}*|jam[oó]n|tocino|panceta|speck(?:würfel|streifen|scheiben)|(?:bauch|frühstücks|räucher|rücken)speck|(?:geräuchert|durchwachsen)\p{L}*\s+speck)(?![\p{L}\p{N}_])/iu,
    subjects: ['pork', 'pig', 'swine', 'lard', 'ham', 'bacon', 'porcine', 'pancetta', 'gammon', 'hog', 'porc', 'schwein', 'schweinefleisch', 'schweinefett', 'cerdo', 'خنزير', 'jambon', 'lardons', 'saindoux', 'schinken', 'speck', 'jamón', 'jamon', 'tocino', 'panceta'],
    // WP-HS4: "tocino de cielo" is an egg dessert; poultry/beef "jambon de dinde", "jamón de pavo" are meat, not pork
    except: /(^|[^\p{L}\p{N}_])((?:turkey|beef|chicken|veal|lamb|mutton|duck)[- ](?:ham|bacon|sausage|salami|pepperoni|prosciutto)|tocino de cielo|(?:jambon|lardons?|jam[oó]n|tocino)\s+de\s+(?:dinde|poulet|volaille|canard|b(?:oe|œ)uf|pavo|pollo|pato|ternera)|(?:puten|truthahn|hähnchen|geflügel|rinder)-schinken)(?![\p{L}\p{N}_])/gu,
  },
  alcohol: {
    subjects: ['alcohol', 'ethanol', 'wine', 'beer', 'rum', 'liqueur', 'brandy', 'vodka', 'whisky', 'whiskey', 'spirits', 'liquor', 'alcool', 'alkohol', 'كحول', 'خمر', 'نبيذ'],
    except: /(^|[^\p{L}\p{N}_])((?:wine|sherry|balsamic) vinegar|sugar[- ]alcohols?)(?![\p{L}\p{N}_])/gu, // WP-HS4: a sugar alcohol is a sweetener
    // A free-from claim naming the substance ("alcohol-free") does not clear a named drink that is
    // still listed ("alcohol-free beer" — dataset case edge-15); a drink named only as a flavour
    // ("rum flavour" under a non-alcoholic claim) is cleared, as before.
    keepRe: /(^|[^\p{L}\p{N}_])(beer|wine|rum|liqueur|brandy|vodka|whisky|whiskey|tequila|champagne|sake|mirin|sherry|gin)(?![\p{L}\p{N}_])(?!\s*flavo)/iu,
  },
  blood: { subjects: ['blood', 'دم'], except: /(^|[^\p{L}\p{N}_])(blood oranges?)(?![\p{L}\p{N}_])/gu },
  gelatin: {
    re: /\b(gelatin|gelatine|gélatine|gelatina)\b|\bE ?441\b|جيلاتين|جلاتين/i,
    subjects: ['gelatin', 'gelatine', 'gélatine', 'gelatina', 'جيلاتين', 'جلاتين'], okSources: ['fish', 'plant'],
  },
  rennet: {
    re: /\b(rennet|rennin|présure|presure|cuajo)\b|أنفحة|منفحة/i,
    subjects: ['rennet', 'présure', 'cuajo', 'منفحة', 'انفحة'], okSources: ['microbial', 'plant'],
  },
  meat: {
    subjects: ['meat', 'beef', 'chicken', 'lamb', 'mutton', 'turkey', 'veal', 'duck', 'poultry', 'لحم', 'لحوم', 'دجاج'],
    // WP-HS6 CP1 correction: only when the WHOLE parsed ingredient is exactly one of these look-alikes (umlaut spelling only)
    except: /(^)(hähnchen gewürz|lamm salat)$/u,
  },
  animalfat: { subjects: ['fat', 'fats', 'tallow', 'suet', 'شحم'] },
  enzymes: { subjects: ['enzyme', 'enzymes', 'lipase', 'pepsin', 'انزيم'], okSources: ['microbial', 'plant', 'synthetic'] },
  mono: { okSources: ['plant', 'microbial', 'synthetic'] },
  fatty: { okSources: ['plant', 'microbial', 'synthetic'] },
  glycerin: { okSources: ['plant', 'synthetic'] },
  inosinate: { okSources: ['plant', 'microbial', 'synthetic'] },
  cysteine: { okSources: ['synthetic', 'microbial'] },
  collagen: { subjects: ['collagen', 'كولاجين'], okSources: ['fish', 'plant'] },
  vanilla: { subjects: ['alcohol', 'ethanol', 'كحول'] },
  winevinegar: { re: /(^|[^\p{L}\p{N}_])(wine|sherry|balsamic) vinegar(?![\p{L}\p{N}_])/iu, subjects: ['alcohol', 'wine'] },
}
for (const r of RULES) Object.assign(r, EXTRA[r.id])

const matches = (rule, text) => rule.re.test(rule.except ? text.replace(rule.except, (_m, lead) => `${lead || ''} `) : text)

// A stated permissible source for E471, attached to the E471 mention itself (see the mono rule).
const E471_QUALIFIED = /(^|[^\p{L}\p{N}_])e ?471\s*\(?\s*(?:vegetable|plant|palm|soy|sunflower|coconut)(?![\p{L}\p{N}_])|(^|[^\p{L}\p{N}_])e ?471\s+(?:from|of)\s+(?:palm oil|vegetable(?:\s+oil)?|plant|soy|sunflower|coconut)(?![\p{L}\p{N}_])/iu

// AUD-01 (owner decisions D12 Q1-Q4, 2026-12-07; strict Q1; follow-up 2 rules 1-6): a stated source clears a
// source-dependent rule only when it qualifies that rule's own mention in one approved form, exactly:
//   (a) before it: [halal|hydrolysed]* source (link source)*                  "fish gelatin", "halal fish gelatine"
//   (b) a closed bracket directly after it: source (link source)*, or "from" + one source   "gelatine (fish)", "(from fish)"
//   (c) "from"/"of" directly after it: source (link source)* [origin|oil], or [skin] after "from"   "from palm oil"
//   (d) an Arabic source directly after it: source (link source)*             "جيلاتين سمك"
// A bracket that only restates the mention ("glycerin (E422)") is the same ingredient and is passed over first.
// Every attached source must be permitted for the rule (Q2) and every mention must clear. A phrase that does not fit
// its form exactly blocks clearing, and so does any other word in the item that is an animal source, one of the
// position-bound words (halal, hydrolysed, skin, origin, oil, oils, from, of) or unknown to the vocabulary (rule 4).
// Source words count only as whole words ("fish", "plant-based", "fish-derived"). Either way the rule's own flag
// stays (Q3: warn, never ok). The item's original text is read because it keeps the brackets.
const MENTION = new Map(RULES.filter((r) => r.okSources).map((r) => [r.id, new RegExp(r.re.source, `${r.re.flags.replace('g', '')}g`)]))
const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}'’-]*|[()&/,]/gu
const LINK = new Set(['and', 'or', '&', '/', 'و', 'أو'])        // joins two sources: "fish or plant", "سمك وغزال"
const EDGE = new Set(['(', ')', ','])                                       // a phrase ends at a bracket or a comma
const PREFIX_QUALIFIER = new Set(['halal', 'hydrolysed'])                   // rule 1: only before the source words of form (a)
const TRAILER = { from: new Set(['origin', 'oil', 'skin']), of: new Set(['origin', 'oil']) } // rules 1-2: only after them in (c)
const RESTRICTED = new Set(['halal', 'hydrolysed', 'skin', 'origin', 'oil', 'oils', 'from', 'of']) // anywhere else they block
const ARABIC = /\p{Script=Arabic}/u
const BLOCKED = { kinds: [], blocked: true }
const tokens = (s) => [...s.matchAll(TOKEN)].flatMap(({ 0: w, index: i }) => (/^و\p{Script=Arabic}{2,}/u.test(w)
  ? [{ w: 'و', i, j: i + 1 }, { w: w.slice(1), i: i + 1, j: i + w.length }]   // a glued Arabic "and": "وغزال"
  : [{ w, i, j: i + w.length }]))

// a whole source word: "fish", "plant-based", "fish-derived" (owner form); not "venison-fish" or "fish2". Arabic
// words keep the parser's own match ("سمك", "نباتي").
const sourceWord = (w) => {
  if (ARABIC.test(w)) return sourcesInWord(w)
  const core = w.replace(/-$/, '').replace(/-derived$/, '')
  return core === 'plant-based' || /^\p{L}+$/u.test(core) ? sourcesInWord(core) : []
}
const latinSource = (w) => (ARABIC.test(w) ? [] : sourceWord(w))
// a word the item may hold outside the attached phrases: a source word or a vocabulary word (for a hyphenated word,
// every part); the vocabulary decides what is known
const knownWord = (w) => sourceWord(w).length > 0 || (w.includes('-')
  ? w.split('-').filter(Boolean).every((p) => sourceWord(p).length > 0 || isKnownWord(p)) : isKnownWord(w))

// source (link source)*: the kinds, or null when the words are not exactly that
function sourceList(ws, sourcesOf = sourceWord) {
  if (ws.length % 2 === 0) return null
  const kinds = []
  for (let n = 0; n < ws.length; n++) {
    if (n % 2) { if (!LINK.has(ws[n].w)) return null; continue }
    const k = sourcesOf(ws[n].w)
    if (!k.length) return null
    kinds.push(...k)
  }
  return kinds
}
const statement = (kinds) => (kinds ? { kinds, blocked: false } : BLOCKED)

// (a) the words before the mention, nearest first, up to the edge of the item or a bracket or comma
function prefixStatement(back) {
  let q = 0
  while (q < back.length && !PREFIX_QUALIFIER.has(back[q].w)) q++
  if (!back.slice(q).every(({ w }) => PREFIX_QUALIFIER.has(w))) return BLOCKED   // a qualifier stands before every source word
  return statement(sourceList(back.slice(0, q).reverse(), latinSource))
}
// (b) the inside of a closed bracket directly after the mention: permitted sources only (rule 3)
function bracketStatement(inner, rule) {
  const ws = tokens(inner)
  const kinds = sourceList(ws.length === 2 && ws[0].w === 'from' ? ws.slice(1) : ws)
  return kinds && kinds.every((k) => rule.okSources.includes(k)) ? { kinds, blocked: false } : BLOCKED
}
// (c) the words after "from"/"of", up to the edge of the item or a bracket or comma
function fromOfStatement(word, ws) {
  const n = ws.length && TRAILER[word].has(ws[ws.length - 1].w) ? ws.length - 1 : ws.length
  return statement(sourceList(ws.slice(0, n)))
}

// the sources attached to one mention at [start, end) (end lies past any bracket that only restates it), and the
// stretch [from, to) of the item that the mention and its attached phrases cover
function attachedTo(S, start, end, rule) {
  const kinds = []
  let from = start, to = end
  const back = []
  for (const t of tokens(S.slice(0, start)).reverse()) { if (EDGE.has(t.w)) break; back.push(t) }
  if (back.length && /^[\s-]*$/.test(S.slice(back[0].j, start)) && latinSource(back[0].w).length) {           // (a)
    const a = prefixStatement(back)
    if (a.blocked) return BLOCKED
    kinds.push(...a.kinds); from = back[back.length - 1].i
  }
  let q = end
  while (q < S.length && /\s/.test(S[q])) q++
  if (S[q] === '(') {
    let depth = 0, k = q
    for (; k < S.length; k++) { if (S[k] === '(') depth++; else if (S[k] === ')' && --depth === 0) break }
    if (k < S.length) {                                                       // (b); rule 5: an unclosed bracket never is one
      const b = bracketStatement(S.slice(q + 1, k), rule)
      if (b.blocked) return BLOCKED
      kinds.push(...b.kinds); to = k + 1
    }
  } else {
    const ws = []
    for (const t of tokens(S.slice(q))) { if (EDGE.has(t.w)) break; ws.push(t) }
    let c = null
    if (ws.length && ws[0].i === 0) {
      if ((ws[0].w === 'from' || ws[0].w === 'of') && ws.length > 1 && sourceWord(ws[1].w).length) c = fromOfStatement(ws[0].w, ws.slice(1)) // (c)
      else if (ARABIC.test(ws[0].w) && sourcesInWord(ws[0].w).length) c = statement(sourceList(ws))                                     // (d)
    }
    if (c) { if (c.blocked) return BLOCKED; kinds.push(...c.kinds); to = q + ws[ws.length - 1].j }
  }
  return { kinds, blocked: false, from, to }
}

// rule 4: a word of the item outside [from, to), or glued onto the mention after mEnd ("gelatin-venison"), blocks
// clearing when it is an animal source, a position-bound word or unknown; joining words and brackets do not
function outsideBlocks(all, from, to, mEnd) {
  return all.some(({ w, i, j }) => {
    if (i >= from && i < to) {
      if (!(i < mEnd && j > mEnd)) return false
      w = w.slice(mEnd - i).replace(/^[-'’]+/, '')
      if (!w) return false
    }
    if (EDGE.has(w) || LINK.has(w)) return false
    const k = sourcesInWord(w)
    return k.includes('animal') || k.includes('porcine') || RESTRICTED.has(w) || !knownWord(w)
  })
}

// free-from phrases are taken out as the parser does for the item, but only outside brackets: a bracket after the
// mention must hold exactly an approved form (rule 3), so "(pork-free)" stays in it and blocks
function readable(original) {
  let out = '', seg = '', depth = 0
  for (const ch of original) {
    if (depth === 0 && ch !== '(') { seg += ch; continue }
    if (depth === 0) { out += ` ${takeFreeFrom(seg).text} `; seg = '' }
    out += ch
    if (ch === '(') depth++; else if (ch === ')') depth--
  }
  return `${out} ${takeFreeFrom(seg).text}`.replace(/\s+/g, ' ').trim()
}

// AUD-01: true only when a permitted source qualifies every mention of the rule in the item
function sourceClears(rule, item) {
  const S = readable(item.original)
  const all = tokens(S)
  const ms = [...S.matchAll(MENTION.get(rule.id))].map((m) => ({ s: m.index, e: m.index + m[0].length }))
  // a mention that only restates the one before it in a bracket ("glycerin (E422)") is the same ingredient
  const restates = (i) => /^\s*\(\s*$/.test(S.slice(ms[i - 1].e, ms[i].s)) && /^\s*\)/.test(S.slice(ms[i].e))
  if (!ms.length) return false
  for (let i = 0; i < ms.length; i++) {
    const { s: start, e: mEnd } = ms[i]
    let end = mEnd
    while (i + 1 < ms.length && restates(i + 1)) end = S.indexOf(')', ms[++i].e) + 1
    const a = attachedTo(S, start, end, rule)
    // M-1: a source the mention itself states ("animal" in "animal enzymes", also in a bracket that restates it) is attached
    // to it too, so it must be permitted as well; it never counts as an attachment on its own
    const own = tokens(S.slice(start, end)).flatMap(({ w }) => sourcesInWord(w))
    if (a.blocked || !a.kinds.length || ![...a.kinds, ...own].every((k) => rule.okSources.includes(k)) || outsideBlocks(all, a.from, a.to, mEnd)) return false
  }
  return true
}

// Enzyme coverage (owner, 2026-12-07): an enzyme named only by its generic word ("enzymes", "إنزيمات"), which the rule's
// own pattern leaves alone, is a mention of the enzymes rule when its item states an animal source: a word that rule 4
// treats as one (SOURCES kinds animal or porcine), read after free-from phrases are taken out ("animal-free enzymes"
// states none). The item then takes the unchanged AUD-01 path (sourceClears), which never clears it: the animal source is
// either attached and not permitted, or lies outside every attached phrase (rule 4). Bare "enzymes" with no animal source
// stays as it was (D1, a separate owner decision), and so does a permitted source alone ("microbial enzymes").
const ENZYME_WORD = /(^|[^\p{L}\p{N}_])enzymes?(?![\p{L}\p{N}_])|[اأإآ]نزيم/iu
const namesAnimalSourcedEnzyme = (item) => ENZYME_WORD.test(item.text) && tokens(takeFreeFrom(item.original).text)
  .some(({ w }) => { const k = sourcesInWord(w); return k.includes('animal') || k.includes('porcine') })

// M-3 (owner, 2026-12-07): on the E471-only path a permitted source clears only the E471 mention it qualifies, and Q2
// holds for that mention. Each E471 mention is read with its own phrase: the bracket after it, or else the text up to
// the next bracket or comma, on the original item, which keeps the brackets.
// (1) "e471" + that phrase must pass E471_QUALIFIED from its start. This is the existing test applied to the mention
//     itself; item.text cannot place a source, because the parser moves the contents of an item's brackets to its end.
// (2) Every word that a link word ("and", "or", "&", "/", "و") joins in the phrase must be a permitted source word
//     for the rule, or (F-5) a separate ingredient that is not source material (separateIngredient, below).
// A word there that is not a permitted source ("palm and venison") is not shown to be permitted, so it blocks, as
// X-1 does for the other rules. No vocabulary is added. E471_QUALIFIED, item.source and the mono- and
// diglycerides path are unchanged.
const E471_MENTION = /(^|[^\p{L}\p{N}_])e ?471(?![\p{L}\p{N}_])/giu
const E471_AT = new RegExp(E471_QUALIFIED.source, 'iuy')
function e471SourcesPermitted(rule, item) {
  const S = readable(item.original)
  const ms = [...S.matchAll(E471_MENTION)]
  return ms.length > 0 && ms.every((m) => {
    let q = m.index + m[0].length
    while (q < S.length && /\s/.test(S[q])) q++
    let end
    if (S[q] === '(') { end = S.indexOf(')', q); if (end < 0) end = S.length; q++ }
    else { const k = S.slice(q).search(/[(),]/); end = k < 0 ? S.length : q + k }
    const phrase = S.slice(q, end)
    E471_AT.lastIndex = 0
    if (!E471_AT.test(`e471 ${phrase}`)) return false                         // (1) this mention is not qualified itself
    const ws = tokens(phrase)
    return ws.every(({ w }, n) => {
      if (!LINK.has(w)) return true
      const k = n + 1 < ws.length ? sourceWord(ws[n + 1].w) : []
      if (!k.length) return n + 1 < ws.length && joinedSeparate(ws, n + 1)    // F-5: "and salt", "and E322"; F-03: the whole element
      return k.every((x) => rule.okSources.includes(x))                     // Q2: the joined source is permitted too
    })
  })
}
// F-5 (owner, 2026-12-07): a word joined by a link that names no source is a separate ingredient, not E471 source material,
// only when the existing recognition says so: a vocabulary word, or an E-number token as the parser reads one ("e322").
// It must name no source in any part, not be a position-bound word (AUD-01 rule 4), and no rule may flag it, alone or as
// "animal <word>": the vocabulary also knows source material ("lard", "tallow", "fat", "enzymes"), which stays blocked.
// A further E471 mention is judged as its own mention above. An unrecognised word still blocks ("venison", "shea").
// No vocabulary is added.
// F-5 option B (owner, 2026-12-07): the owner's exclusion list (binding, not to be extended here). These vocabulary words
// are possible E471 source material, Arabic spellings of risk words the rules miss, or animal-derived words with no rule,
// so a link to one of them keeps blocking. A word is excluded when its vocabulary recognition rests on a listed word: the
// same forms isKnownWord accepts (normalizeWord, a plural "s", no hyphens, a listed Latin stem of 5+ letters in a word of 6+), or any
// part of a hyphenated word. F-01 (owner, 2026-12-07): "crème", the French "cream", is the one approved addition.
const E471_EXCLUDED = new Set([
  'butter', 'cream', 'crème', 'margarine', 'monoglycerides', 'diglycerides', 'mono', 'graisse', 'beurre', 'huile', 'manteca', 'aceite', 'mantequilla', 'öl',
  'دهن', 'دهون', 'زيت', 'سمن', 'زبده', 'قشطه', 'كريمه',                                 // fat / oil / glyceride / source material
  'منفحه', 'انفحه', 'انزيم', 'انزيمات', 'ضان', 'بيره',                                    // Arabic risk spellings
  'bone', 'casing', 'stock', 'broth', 'sausage', 'frankfurter', 'tuna', 'salmon', 'anchovies', 'anchovy', 'prawn', 'prawns', 'shrimp', 'تونه', // animal-derived, no rule
])
const EXCLUDED_STEMS = [...E471_EXCLUDED].filter((s) => s.length >= 5 && /^[a-zäöüß]+$/.test(s)) // 5+: a 4-letter stem ("mono") would also block the unlisted "monosodium"
const excludedWord = (w) => {
  const n = normalizeWord(w)
  return [n, n.replace(/s$/, ''), n.replace(/-/g, '')].some((x) => E471_EXCLUDED.has(x)) || (n.length >= 6 && EXCLUDED_STEMS.some((s) => n.includes(s)))
    || (n.includes('-') && n.split('-').filter(Boolean).some(excludedWord))
}
const E_NUMBER = /^e\d{3,4}[a-z]?$/i                                          // the parser's E-number form (parse.js:126)
function separateIngredient(w) {
  if (/^e471$/i.test(w)) return true
  if (excludedWord(w)) return false                                          // option B: the owner's exclusion list
  if (RESTRICTED.has(w) || sourcesInWord(w).length || w.split('-').some((p) => sourceWord(p).length)) return false
  // F-01 (owner, 2026-12-07; F01-A): a listed vocabulary entry, not a word known only through a stem ("tunafat", "milkfat")
  if (!E_NUMBER.test(w) && !(w.includes('-') ? w.split('-').filter(Boolean).every(isListedWord) : isListedWord(w))) return false
  return !RULES.some((r) => matches(r, w) || matches(r, `animal ${w}`))
}
// F-03 (owner, 2026-12-07; F03-A): a link joins the whole element, up to the next link or the end of the phrase, so every word
// of it must be a separate ingredient ("and salt venison" blocks). A further E471 mention ends the element: the words after it
// are that mention's own phrase, judged as its own mention above ("and E471 from sunflower"). Source-word elements are unchanged.
function joinedSeparate(ws, start) {
  if (start >= ws.length || LINK.has(ws[start].w)) return false               // F-A1 (owner, 2026-12-11): an empty element never passes
  for (let n = start; n < ws.length && !LINK.has(ws[n].w); n++) {
    if (!separateIngredient(ws[n].w)) return false
    if (/^e471$/i.test(ws[n].w)) return true
  }
  return true
}

// OCR near-miss guard: a token that is a near-miss spelling of a flagged ingredient word must
// never pass as clean. Deliberately narrow: same first letter, Damerau distance <= 1 (<= 2 for
// long words); known ingredient words and exact rule words are never suspects.
const MISREAD_TARGETS = ['gelatin', 'gelatine', 'pork', 'porcine', 'swine', 'lard', 'bacon', 'alcohol', 'ethanol', 'wine', 'beer', 'vodka', 'whisky', 'whiskey', 'brandy', 'tequila', 'liqueur', 'champagne', 'mirin', 'sherry']
const EXACT_WORDS = new Set([...MISREAD_TARGETS, 'gelatina', 'rum', 'gin', 'ham', 'sake', 'pig', 'hog', 'porc', 'cerdo', 'schwein', 'carmine', 'cochineal', 'shellac', 'collagen', 'glycerin', 'glycerine', 'glycerol', 'rennet', 'rennin', 'whey', 'cysteine', 'tallow', 'suet', 'pepsin', 'lipase', 'vanilla', 'beef', 'chicken', 'lamb', 'mutton', 'turkey', 'veal', 'duck', 'meat', 'sausage', 'blood', 'plasma', 'pancreatin', 'trypsin', 'enzymes', 'enzyme', 'stearic', 'bone', 'inosinate', 'guanylate'])
const MISREAD_RULE = {
  id: 'misread', s: 'doubtful',
  n: { en: 'Uncertain reading', ar: 'قراءة غير مؤكدة' },
  w: { en: 'A word closely resembles a flagged ingredient but is not spelled exactly — it may be a misprint or a misread. Verify the label before trusting a clean result.', ar: 'كلمة تشبه مكوّنًا مُنبَّهًا عليه لكنها غير مكتوبة بدقّة — قد تكون خطأً مطبعيًا أو قراءة خاطئة. تحقّق من الملصق قبل الوثوق بنتيجة نظيفة.' },
}
function damerau(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  const m = a.length, n = b.length
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)])
  for (let j = 0; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[m][n]
}
function hasMisread(text) {
  const tokens = String(text || '').toLowerCase().match(/[a-zà-ÿ]{4,20}/g) || []
  for (const tok of tokens) {
    if (EXACT_WORDS.has(tok) || isKnownWord(tok) || /^e\d{3,4}[a-z]?$/.test(tok)) continue
    for (const target of MISREAD_TARGETS) {
      if (tok[0] !== target[0]) continue
      const limit = Math.max(tok.length, target.length) >= 7 ? 2 : 1
      const dist = damerau(tok, target, limit)
      if (dist > 0 && dist <= limit) return true
    }
  }
  return false
}

/**
 * Judge an ingredient list item by item.
 * trusted=false means the text may be unreadable or in an unknown language, so "clean" is not a safe answer.
 * Returns { found, v, cert, items, statements, credible }: `found` and `v` keep their old meaning for the UI.
 */
export function analyze(text, { trusted = true } = {}) {
  const parsed = parseIngredients(text)
  // WP-HS4 policy B: a halal claim is reported (`cert`) but never clears a rule. The engine cannot verify a claim,
  // so an ingredient whose status depends on slaughter or source (certOk rules) stays doubtful, and a claim never
  // lowers a haram verdict.

  const byRule = new Map()
  const checked = [...parsed.items, ...parsed.headItems] // WP-HS4: a non-heading text before a colon is checked too
  for (const item of checked) {
    for (const rule of RULES) {
      if (!matches(rule, item.text) && !(rule.id === 'enzymes' && namesAnimalSourcedEnzyme(item))) continue
      if (rule.subjects && item.freeFrom.length && !(rule.keepRe && rule.keepRe.test(item.text)) && item.freeFrom.some((s) => rule.subjects.includes(s))) continue          // "pork-free", "no meat"
      if (rule.okSources) {
        // An E-number mention is only cleared by a source stated for that E-number itself
        // ("E471 (palm)", "E471 from palm oil") — a source word elsewhere in the item, such as
        // the "vegetable" in "vegetable oil (E471)", does not state the emulsifier's source.
        const viaENumberOnly = rule.id === 'mono' && item.eNumbers.includes('e471') && !/mono-?\s*(and|&)?\s*-?diglycerides?/i.test(item.text)
        if (viaENumberOnly) { if (item.source && rule.okSources.includes(item.source) && E471_QUALIFIED.test(item.text) && e471SourcesPermitted(rule, item)) continue } // M-3: Q2 added
        else if (sourceClears(rule, item)) continue                                                  // AUD-01: "fish gelatin", not "gelatin and vegetable oil"
      }
      let status = rule.s
      if (item.trace) { if (status !== 'haram') continue; status = 'doubtful' }                       // "may contain traces of pork"
      const hit = byRule.get(rule.id) ?? { ...rule, s: status, evidence: [] }
      if (status === 'haram') hit.s = 'haram'
      hit.evidence.push(item.original)
      byRule.set(rule.id, hit)
    }
  }
  const found = [...byRule.values()]
  // OCR near-miss: a word that closely resembles a flagged ingredient is doubtful — never clean,
  // never auto-haram, and never cleared by a halal claim (dataset cases ocr-01..03).
  if (hasMisread(checked.map((i) => i.text).join(', '))) found.push({ ...MISREAD_RULE, evidence: [] })
  const bad = found.some((f) => f.s === 'haram')
  const doubt = found.some((f) => f.s === 'doubtful')
  // a standalone free-from statement ("pork-free") is positive evidence of a recognisable label
  // even though it leaves no ingredient item behind (dataset case edge-16)
  const readable = String(text ?? '').trim().length > 3 && (parsed.credible || parsed.statements.some((s) => s.type === 'free-from'))
  const v = bad ? 'bad' : doubt ? 'warn' : readable && trusted ? 'ok' : 'unknown'
  const items = parsed.items.map(({ original, text: t, parent, trace, source, freeFrom, claimHalal }) => ({ original, text: t, parent, trace, source, freeFrom, claimHalal }))
  return { found, v, cert: parsed.claims.halal || parsed.items.some((i) => i.claimHalal), items, statements: parsed.statements, credible: parsed.credible }
}
