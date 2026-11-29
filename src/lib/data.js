import { parseIngredients } from './ingredients/parse'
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
  tajweed: { ic: '📖', ar: 'تجويد' },
  letters: { ic: '🔤', ar: 'أ ب' },
  names: { ic: '✨', ar: '٩٩' },
  quiz: { ic: '🎯', ar: '؟' },
  fajr: { ic: '⏰', ar: 'فجر', screen: 'alarm' },
  map: { ic: '🗺️', ar: 'حلال', screen: 'map' },
  events: { ic: '📅', ar: 'عرفة', screen: 'events' },
  scan: { ic: '🔎', ar: 'مسح', screen: 'scanner' },
  mushaf: { ic: '📗', ar: 'مصحف', screen: 'mushaf' },
  tasbih: { ic: '📿', ar: 'سبحة', screen: 'tasbih' },
}

export const PERSONAS = {
  child: { practice: ['poseChild', 'letters', 'quiz'], daily: ['mushaf', 'tasbih', 'names', 'wudu'] },
  new: { practice: ['poseNew', 'wudu', 'basics', 'tarteel'], daily: ['rashed', 'mushaf', 'tasbih', 'scan', 'map', 'fajr', 'events', 'names'] },
  adult: { practice: ['poseAdult', 'tajweed'], daily: ['rashed', 'mushaf', 'tasbih', 'scan', 'map', 'fajr', 'events', 'names'] },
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
    id: 'pork', s: 'haram', re: /\b(pork|porcine|swine|bacon|ham|lard|prosciutto|chorizo|pancetta|gammon|pig|hog|porc|schwein|schweinefleisch|schweinefett|schweinespeck|cerdo)\b|[خحج][نبتث][زر][يى]ر/i,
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
    id: 'gelatin', s: 'doubtful', certOk: true, re: /\b(gelatin|gelatine|gélatine|gelatina)\b|\bE ?441\b|جيلاتين|جلاتين/i,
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
    id: 'meat', s: 'doubtful', certOk: true, re: /\b(beef|chicken|lamb|mutton|turkey|veal|duck|meat)\b|لحم|دجاج|بقر|غنم|ضأن/i,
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

// §B boundary fix: Latin keywords in the removal/claim patterns use Unicode letter boundaries
// (an accented or other non-ASCII letter is a letter, not a word break). The leading boundary
// is a consumed group named `lead` (no lookbehind, for older Safari); KEEP_LEAD puts it back
// so a replacement never deletes the character before the removed phrase.
const KEEP_LEAD = (...a) => { const g = a[a.length - 1]; return (g && typeof g === 'object' && typeof g.lead === 'string' ? g.lead : '') + ' ' }

// phrases that look risky but are fine — removed before matching
const ALC_FREE = /(?<lead>^|[^\p{L}\p{N}_])(?:alcohol[- ]free|non[- ]?alcoholic|0(\.0)?\s?% alcohol)(?![\p{L}\p{N}_])|خالٍ? من الكحول|بدون كحول/giu
const SAFE = /(?<lead>^|[^\p{L}\p{N}_])(?:(fish|marine|vegetable|plant|halal) gelatin(e)?|(vegetable|microbial|plant)[- ]?(based )?rennet|(vegetable|plant)(-based)? glycerin(e)?|blood orange)(?![\p{L}\p{N}_])/giu
const NOT_HALAL = /\b(non|not)[- ]?halal\b|غير حلال/i

/* ---- WP-HS1: classification safety ---- */

// A stated permissible source for an otherwise doubtful additive: the E471 mention is removed
// (and counts as positive evidence), while a source-less E471 still matches the mono rule.
const QUALIFIED = /(?<lead>^|[^\p{L}\p{N}_])(?:E ?471\s*\((?:vegetable|plant|palm|soy|sunflower|coconut)[^)]*\)|E ?471\s+(?:from|of)\s+(?:palm oil|vegetable(?:\s+oil)?|plant|soy|sunflower|coconut)(?![\p{L}\p{N}_]))/giu
// A stated microbial source makes lipase / enzymes fine, like microbial rennet already is.
const MICROBIAL_SOURCE = /(?<lead>^|[^\p{L}\p{N}_])(microbial|vegetable|plant)[- ]?(based\s+)?(lipase|enzymes?)(?![\p{L}\p{N}_])/giu

// Free-from / negation phrases naming a flagged ingredient. Only the negated mention is removed,
// so a separate, non-negated flagged ingredient in the same text still counts (e.g. the "beer" in
// "alcohol-free beer" is NOT removed and still matches the alcohol rule).
const FLAG_WORD = 'pork|gelatin|gelatine|lard|alcohol|ethanol|wine|beer|meat'
const NEGATIONS = [
  new RegExp(`(?<lead>^|[^\\p{L}\\p{N}_])[\\p{L}\\p{N}_]+\\s+flavo[u]?r\\s*\\(\\s*no\\s+[^)]*\\)`, 'giu'), // "chicken flavour (no meat)"
  new RegExp(`(?<lead>^|[^\\p{L}\\p{N}_])contains?\\s+no\\s+(?:${FLAG_WORD})(\\s+(?:or|and|&)\\s+(?:${FLAG_WORD}))?`, 'giu'),
  new RegExp(`(?<lead>^|[^\\p{L}\\p{N}_])(?:${FLAG_WORD})-free(?![\\p{L}\\p{N}_])`, 'giu'),
  new RegExp(`(?<lead>^|[^\\p{L}\\p{N}_])(?:${FLAG_WORD})\\s+free(?![\\p{L}\\p{N}_])`, 'giu'),
  new RegExp(`(?<lead>^|[^\\p{L}\\p{N}_])no\\s+(?:${FLAG_WORD})(?![\\p{L}\\p{N}_])`, 'giu'),
  /(خالٍ?|خالي|خالية)\s+من\s+(ال)?(خنزير|كحول|جيلاتين|لحم\s+الخنزير)/g,
  /بدون\s+(ال)?(خنزير|كحول|جيلاتين)/g,
]

// An alcohol word used only as a flavour name, where the label itself says non-alcoholic.
const ALC_FLAVOUR = /(?<lead>^|[^\p{L}\p{N}_])(rum|wine|brandy|beer|whisky|whiskey|vodka|liqueur)\s+flavo[u]?r(ing)?(?![\p{L}\p{N}_])/giu

// Words that are ordinary ingredients. A text with no rule match can only be "ok" when it is
// recognisably an ingredient list: a known ingredient word, an unflagged E-number, a stated
// safe source (SAFE / QUALIFIED / microbial), or an explicit free-from claim. Anything else
// (gibberish, a nutrition panel, an unknown language) is "unknown", never silently "ok".
const VOCAB = new Set(('sugar glucose fructose syrup salt water milk flour wheat corn rice potato starch modified citric ascorbic phosphoric acid cocoa butter eggs egg yolk yeast extract vinegar tomato tomatoes onion onions garlic paprika spice spices seasoning msg maltodextrin lecithin vanillin vanilla honey parsley sesame mustard molasses coffee caffeine caramel pectin anchovies fish olive sunflower soybean peanut pastry gummies basil grape apple juice concentrate carbon dioxide pasteurised pasteurized yoghurt yogurt cultures baking powder margarine shortening natural flavour flavours flavor flavors flavouring enhancer emulsifier royal jelly beeswax chickpeas noodles falafel jam gum cake beet').split(' '))
const AR_VOCAB = new Set(['سكر', 'ملح', 'دقيق', 'قمح', 'زيت', 'نخيل', 'ماء', 'تمر', 'عسل', 'أرز'])
const E_NUMBER = /^e\d{3,4}[a-z]?$/

// OCR near-miss guard: a token that is a near-miss spelling of a flagged ingredient word must
// never pass as clean. It is reported as doubtful (warn) — never auto-haram, because a
// misspelling is suspicion, not proof. Deliberately narrow: same first letter, Damerau distance
// <= 1 (<= 2 for long words), tokens that are known ingredient words or exact rule words are
// never suspects, and very short words (rum, gin, ham) are excluded as too ambiguous.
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
function hasMisread(clean) {
  const tokens = clean.toLowerCase().match(/[a-zà-ÿ]{4,20}/g) || []
  for (const tok of tokens) {
    if (EXACT_WORDS.has(tok) || VOCAB.has(tok) || E_NUMBER.test(tok)) continue
    for (const target of MISREAD_TARGETS) {
      if (tok[0] !== target[0]) continue
      const limit = Math.max(tok.length, target.length) >= 7 ? 2 : 1
      const dist = damerau(tok, target, limit)
      if (dist > 0 && dist <= limit) return true
    }
  }
  return false
}
function hasKnownIngredient(clean) {
  const tokens = clean.toLowerCase().match(/[a-z0-9à-ÿ]+|[؀-ۿ]+/g) || []
  return tokens.some((tok) => VOCAB.has(tok) || AR_VOCAB.has(tok) || E_NUMBER.test(tok))
}

/** trusted=false means the text may be unreadable or in an unknown language, so "clean" is not a safe answer */
export function analyze(text, { trusted = true } = {}) {
  let s = String(text || '')
  // 1) negations / free-from claims: remove only the negated mention, keep everything else
  let negated = false
  for (const re of NEGATIONS) { const before = s; s = s.replace(re, KEEP_LEAD); if (s !== before) negated = true }
  // 2) an alcohol word that is only a flavour name on a label that says non-alcoholic
  if (/(^|[^\p{L}\p{N}_])non[- ]?alcoholic(?![\p{L}\p{N}_])/iu.test(s)) s = s.replace(ALC_FLAVOUR, KEEP_LEAD)
  // 3) "turkey ham" / "chicken ham" / "beef ham" is a meat product, not pork: drop the word ham,
  //    keep the meat word so the slaughter rule (doubtful) still applies
  s = s.replace(/(?<lead>^|[^\p{L}\p{N}_])(turkey|chicken|beef)\s+ham(?![\p{L}\p{N}_])/giu, '$<lead>$2')
  // 4) stated safe sources count as positive evidence and are removed before matching
  let stated = negated
  for (const re of [SAFE, QUALIFIED, MICROBIAL_SOURCE]) { const before = s; s = s.replace(re, KEEP_LEAD); if (s !== before) stated = true }
  const clean = s.replace(ALC_FREE, KEEP_LEAD)
    .replace(/(?<lead>^|[^\p{L}\p{N}_])(wine|sherry|balsamic) vinegar(?![\p{L}\p{N}_])/giu, '$<lead> WINEVINEGAR ')
  // a "halal" claim in the text only relaxes the slaughter/source rules (certOk); haram items always count
  const cert = HALAL_RE.test(clean) && !NOT_HALAL.test(clean)
  const found = []
  for (const r of RULES) if (r.re.test(clean) && !(r.certOk && cert)) found.push(r)
  // 5) OCR near-miss: never cleared by a halal claim and never upgraded to haram — it is doubtful
  if (hasMisread(clean)) found.push(MISREAD_RULE)
  const bad = found.some((f) => f.s === 'haram')
  const doubt = found.some((f) => f.s === 'doubtful')
  // 6) "ok" needs positive evidence the text is a recognisable ingredient list
  const recognisable = stated || hasKnownIngredient(clean)
  // the length check is on the original text: a standalone safe phrase ("halal gelatin",
  // "E471 (vegetable)") is stripped to nothing by preprocessing but is still a real statement
  const v = bad ? 'bad' : doubt ? 'warn' : String(text || '').trim().length > 3 && trusted && recognisable ? 'ok' : 'unknown'
  return { found, v, cert }
}
