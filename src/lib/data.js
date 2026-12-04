import { parseIngredients } from './ingredients/parse'
import { isKnownWord } from './ingredients/vocabulary'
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
      if (!matches(rule, item.text)) continue
      if (rule.subjects && item.freeFrom.length && !(rule.keepRe && rule.keepRe.test(item.text)) && item.freeFrom.some((s) => rule.subjects.includes(s))) continue          // "pork-free", "no meat"
      if (item.source && rule.okSources?.includes(item.source)) {
        // An E-number mention is only cleared by a source stated for that E-number itself
        // ("E471 (palm)", "E471 from palm oil") — a source word elsewhere in the item, such as
        // the "vegetable" in "vegetable oil (E471)", does not state the emulsifier's source.
        const viaENumberOnly = rule.id === 'mono' && item.eNumbers.includes('e471') && !/mono-?\s*(and|&)?\s*-?diglycerides?/i.test(item.text)
        if (!viaENumberOnly || E471_QUALIFIED.test(item.text)) continue                              // "vegetable", "microbial"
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
