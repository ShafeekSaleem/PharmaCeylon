import { defineWords } from "../i18n/words";

/**
 * The Stock tab, its product sheet, "Ask <branch> to send", the barcode scanner and the expiry
 * plan (`app/(tabs)/stock.tsx`, `src/stock`, `app/(tabs)/expiry-plan.tsx`). Product, branch and
 * supplier names, units saved on a product, batch numbers and amounts stay as they come. Drafts in
 * Sinhala and Tamil, to be checked by a reader of each before a store release.
 */
export const stockWords = defineWords({
  // The list.
  title: { en: "Stock", si: "තොග", ta: "இருப்பு" },
  lookingIn: { en: "Looking in", si: "බලන ශාඛාව", ta: "பார்க்கும் கிளை" },
  searchPlaceholder: {
    en: "Product or generic name",
    si: "නිෂ්පාදන හෝ ජනක නාමය",
    ta: "பொருள் அல்லது பொதுப் பெயர்",
  },
  searchLabel: { en: "Search products", si: "නිෂ්පාදන සොයන්න", ta: "பொருட்களைத் தேடு" },
  clearSearch: { en: "Clear the search", si: "සෙවීම මකන්න", ta: "தேடலை அழி" },
  scanBarcode: { en: "Scan a barcode", si: "බාර්කෝඩයක් ස්කෑන් කරන්න", ta: "பார்கோடை ஸ்கேன் செய்" },
  chipAll: { en: "All", si: "සියල්ල", ta: "அனைத்தும்" },
  chipLow: { en: "Low", si: "අඩු", ta: "குறைவு" },
  chipOut: { en: "Out", si: "අවසන්", ta: "தீர்ந்தது" },
  chipExpiring: { en: "Expiring", si: "කල් ඉකුත් වෙමින්", ta: "காலாவதியாகிறது" },
  offlineKept: {
    en: "Offline. Searching the products kept on this phone, with the last numbers read.",
    si: "සම්බන්ධතාවය නැත. අවසන් වරට කියවූ ගණන් සමඟ, මෙම දුරකථනයේ තබා ඇති නිෂ්පාදන අතර සොයමින්.",
    ta: "இணைப்பு இல்லை. கடைசியாகப் படித்த எண்ணிக்கைகளுடன், இந்தத் தொலைபேசியில் வைக்கப்பட்ட பொருட்களில் தேடுகிறது.",
  },
  offlineLast: {
    en: "Offline. These are the last numbers read.",
    si: "සම්බන්ධතාවය නැත. මේවා අවසන් වරට කියවූ ගණන්ය.",
    ta: "இணைப்பு இல்லை. இவை கடைசியாகப் படித்த எண்ணிக்கைகள்.",
  },
  loadFailed: {
    en: "Couldn't load stock.",
    si: "තොග පූරණය කළ නොහැකි විය.",
    ta: "இருப்பை ஏற்ற முடியவில்லை.",
  },
  noKeptMatch: {
    en: "None of the products kept on this phone match. Try again with a signal.",
    si: "මෙම දුරකථනයේ තබා ඇති කිසිදු නිෂ්පාදනයක් ගැළපෙන්නේ නැත. සම්බන්ධතාවයක් ඇති විට නැවත උත්සාහ කරන්න.",
    ta: "இந்தத் தொலைபேசியில் வைக்கப்பட்ட எந்தப் பொருளும் பொருந்தவில்லை. இணைப்பு கிடைத்ததும் மீண்டும் முயலவும்.",
  },
  previousPage: { en: "Previous page", si: "පෙර පිටුව", ta: "முந்தைய பக்கம்" },
  previous: { en: "Previous", si: "පෙර", ta: "முந்தைய" },
  pageOf: {
    en: "Page {page} of {count}",
    si: "පිටුව {page} / {count}",
    ta: "பக்கம் {page} / {count}",
  },
  nextPage: { en: "Next page", si: "ඊළඟ පිටුව", ta: "அடுத்த பக்கம்" },
  next: { en: "Next", si: "ඊළඟ", ta: "அடுத்து" },
  rowLabel: {
    en: "{name}, {qty} {unit} to sell, {tag}",
    si: "{name}, විකිණීමට {unit} {qty}, {tag}",
    ta: "{name}, விற்க {qty} {unit}, {tag}",
  },

  // Labels on a product (src/stock/presentation.ts).
  unit: {
    en: { one: "unit", other: "units" },
    si: { one: "ඒකක", other: "ඒකක" },
    ta: { one: "அலகு", other: "அலகுகள்" },
  },
  outOfStock: { en: "Out of stock", si: "තොග අවසන්", ta: "இருப்பு இல்லை" },
  lowReorderAt: {
    en: "Low · reorder at {level}",
    si: "අඩුයි · {level} දී නැවත ඇණවුම් කරන්න",
    ta: "குறைவு · {level} இல் மறு ஆர்டர்",
  },
  expiresDate: { en: "Expires {date}", si: "කල් ඉකුත් වේ {date}", ta: "காலாவதி {date}" },
  inStock: { en: "In stock", si: "තොග ඇත", ta: "இருப்பு உள்ளது" },
  alsoAt: {
    en: "Also at {branches}",
    si: "මෙහිද ඇත: {branches}",
    ta: "இங்கும் உள்ளது: {branches}",
  },
  noMatch: {
    en: "No products match “{text}”.",
    si: "“{text}” ට ගැළපෙන නිෂ්පාදන නැත.",
    ta: "“{text}” உடன் பொருந்தும் பொருட்கள் இல்லை.",
  },
  emptyLow: {
    en: "Nothing is below its reorder level.",
    si: "නැවත ඇණවුම් මට්ටමට වඩා අඩු කිසිවක් නැත.",
    ta: "மறு ஆர்டர் அளவுக்குக் கீழே எதுவும் இல்லை.",
  },
  emptyOut: {
    en: "Nothing is out of stock.",
    si: "තොග අවසන් වූ කිසිවක් නැත.",
    ta: "இருப்பு தீர்ந்தது எதுவும் இல்லை.",
  },
  emptyExpiring: {
    en: "No batches are close to expiry.",
    si: "කල් ඉකුත් වීමට ළං වූ කාණ්ඩ නැත.",
    ta: "காலாவதிக்கு அருகில் தொகுதிகள் இல்லை.",
  },
  emptyAll: {
    en: "No products here yet.",
    si: "මෙහි තවම නිෂ්පාදන නැත.",
    ta: "இங்கே இன்னும் பொருட்கள் இல்லை.",
  },
  rangeNone: { en: "0 of {total}", si: "{total} න් 0", ta: "{total} இல் 0" },
  range: {
    en: "{first}–{last} of {total}",
    si: "{total} න් {first}–{last}",
    ta: "{total} இல் {first}–{last}",
  },
  controlled: { en: "Controlled", si: "පාලිත ඖෂධ", ta: "கட்டுப்படுத்தப்பட்டது" },
  prescription: { en: "Prescription", si: "බෙහෙත් වට්ටෝරුව", ta: "மருந்துச்சீட்டு" },
  noneLeftThere: {
    en: "None left to sell here. {branch} has {count}.",
    si: "මෙහි විකිණීමට කිසිවක් ඉතිරි නැත. {branch} හි {count}ක් ඇත.",
    ta: "இங்கே விற்க எதுவும் இல்லை. {branch} இல் {count} உள்ளது.",
  },
  noneLeftAnywhere: {
    en: "None left to sell here. No other branch you can see has any.",
    si: "මෙහි විකිණීමට කිසිවක් ඉතිරි නැත. ඔබට පෙනෙන වෙනත් කිසිදු ශාඛාවක ද නැත.",
    ta: "இங்கே விற்க எதுவும் இல்லை. நீங்கள் பார்க்கக்கூடிய வேறு எந்தக் கிளையிலும் இல்லை.",
  },
  underReorder: {
    en: "{gap} under the reorder level of {level}.",
    si: "නැවත ඇණවුම් මට්ටම වන {level} ට වඩා {gap}ක් අඩුයි.",
    ta: "மறு ஆர்டர் அளவான {level} ஐ விட {gap} குறைவு.",
  },
  sellFirst: {
    en: "{count} {unit} in batch {batch} expire on {date}. Sell them first.",
    si: "{batch} කාණ්ඩයේ {unit} {count} {date} දින කල් ඉකුත් වේ. ඒවා මුලින් විකුණන්න.",
    ta: "{batch} தொகுதியில் {count} {unit} {date} அன்று காலாவதியாகும். அவற்றை முதலில் விற்கவும்.",
  },
  batchExpired: { en: "Expired", si: "කල් ඉකුත් වී ඇත", ta: "காலாவதியானது" },
  batchHeld: { en: "Held", si: "රඳවා ඇත", ta: "நிறுத்தப்பட்டது" },
  batchCheckExpiry: { en: "Check expiry", si: "කල් ඉකුත් දිනය බලන්න", ta: "காலாவதியைச் சரிபார்" },
  branchNone: { en: "none", si: "නැත", ta: "இல்லை" },

  // The product sheet.
  close: { en: "Close", si: "වසන්න", ta: "மூடு" },
  canSell: { en: "Can sell", si: "විකිණිය හැකි", ta: "விற்கலாம்" },
  onShelf: { en: "On shelf", si: "රාක්කයේ", ta: "அலமாரியில்" },
  heldTile: { en: "Held", si: "රඳවා ඇති", ta: "நிறுத்தியவை" },
  onTheWay: {
    en: "{count} on the way from a branch",
    si: "ශාඛාවකින් {count}ක් පැමිණෙමින්",
    ta: "ஒரு கிளையிலிருந்து {count} வருகிறது",
  },
  onOrder: {
    en: "{count} on order from suppliers",
    si: "සැපයුම්කරුවන්ගෙන් {count}ක් ඇණවුම් කර ඇත",
    ta: "வழங்குநர்களிடம் {count} ஆர்டரில் உள்ளது",
  },
  batchesHere: { en: "Batches here", si: "මෙහි ඇති කාණ්ඩ", ta: "இங்குள்ள தொகுதிகள்" },
  batchesNeedConnection: {
    en: "Batches need a connection.",
    si: "කාණ්ඩ බැලීමට සම්බන්ධතාවයක් අවශ්‍යයි.",
    ta: "தொகுதிகளைப் பார்க்க இணைப்பு தேவை.",
  },
  batchesFailed: {
    en: "Couldn't load the batches.",
    si: "කාණ්ඩ පූරණය කළ නොහැකි විය.",
    ta: "தொகுதிகளை ஏற்ற முடியவில்லை.",
  },
  noStockHere: { en: "No stock left here.", si: "මෙහි තොග ඉතිරි නැත.", ta: "இங்கே இருப்பு இல்லை." },
  batchA11y: {
    en: "Batch {batch}, expires {date}, {qty} on hand",
    si: "කාණ්ඩය {batch}, කල් ඉකුත් වන්නේ {date}, අතැති ප්‍රමාණය {qty}",
    ta: "தொகுதி {batch}, காலாவதி {date}, கையிருப்பு {qty}",
  },
  eachPrice: { en: "{price} each", si: "එකක් {price}", ta: "ஒன்றுக்கு {price}" },
  otherBranches: { en: "Other branches", si: "වෙනත් ශාඛා", ta: "பிற கிளைகள்" },

  // "Ask <branch> to send" (src/stock/AskBranch.tsx and ask.ts).
  askFailed: {
    en: "The request didn't go through. Try again.",
    si: "ඉල්ලීම යැවුණේ නැත. නැවත උත්සාහ කරන්න.",
    ta: "கோரிக்கை அனுப்பப்படவில்லை. மீண்டும் முயலவும்.",
  },
  askToSend: {
    en: "Ask {branch} to send",
    si: "එවන්නැයි {branch} ගෙන් ඉල්ලන්න",
    ta: "அனுப்ப {branch} இடம் கேள்",
  },
  askWhichBranch: {
    en: "Ask which branch",
    si: "ඉල්ලන්නේ කුමන ශාඛාවෙන්ද",
    ta: "எந்தக் கிளையிடம் கேட்பது",
  },
  units: { en: "Units", si: "ඒකක", ta: "அலகுகள்" },
  noteForThemOptional: {
    en: "Note for them (optional)",
    si: "ඔවුන්ට සටහනක් (අත්‍යවශ්‍ය නැත)",
    ta: "அவர்களுக்கான குறிப்பு (விருப்பம்)",
  },
  noteForThem: { en: "Note for them", si: "ඔවුන්ට සටහනක්", ta: "அவர்களுக்கான குறிப்பு" },
  sendRequestTo: {
    en: "Send request to {branch}",
    si: "{branch} වෙත ඉල්ලීම යවන්න",
    ta: "{branch} க்குக் கோரிக்கை அனுப்பு",
  },
  cancel: { en: "Cancel", si: "අවලංගු කරන්න", ta: "ரத்து செய்" },
  askExplain: {
    en: "They pick the batches and send it as a transfer, or tell you why not. Nothing moves until they send it.",
    si: "ඔවුන් කාණ්ඩ තෝරා එය මාරු කිරීමක් ලෙස එවයි, නැතහොත් නොහැකි හේතුව ඔබට කියයි. ඔවුන් එවන තුරු කිසිවක් නොසෙල්වේ.",
    ta: "அவர்கள் தொகுதிகளைத் தேர்ந்தெடுத்து இடமாற்றமாக அனுப்புவார்கள், அல்லது ஏன் முடியாது என்று சொல்வார்கள். அவர்கள் அனுப்பும் வரை எதுவும் நகராது.",
  },
  enterWholeNumber: {
    en: "Enter a whole number of units.",
    si: "ඒකක ගණන පූර්ණ සංඛ්‍යාවකින් ඇතුළත් කරන්න.",
    ta: "அலகுகளை முழு எண்ணாக உள்ளிடவும்.",
  },
  tooMany: {
    en: "That's more than one request can ask for.",
    si: "එය එක් ඉල්ලීමකින් ඉල්ලිය හැකි ප්‍රමාණයට වඩා වැඩියි.",
    ta: "ஒரு கோரிக்கையில் கேட்கக்கூடியதை விட இது அதிகம்.",
  },
  asked: {
    en: "You asked {branch} for {qty} {unit} on {date}. Waiting for them to send it.",
    si: "ඔබ {date} දින {branch} ගෙන් {unit} {qty}ක් ඉල්ලුවා. ඔවුන් එවන තුරු රැඳී සිටී.",
    ta: "நீங்கள் {date} அன்று {branch} இடம் {qty} {unit} கேட்டீர்கள். அவர்கள் அனுப்பக் காத்திருக்கிறது.",
  },
  hasMayFewer: {
    en: "{branch} has {count} to sell, so they may send fewer.",
    si: "{branch} හි විකිණීමට ඇත්තේ {count}ක් පමණි, එබැවින් ඔවුන් අඩුවෙන් එවිය හැක.",
    ta: "{branch} இல் விற்க {count} மட்டுமே உள்ளது, எனவே குறைவாக அனுப்பலாம்.",
  },
  hasToSell: {
    en: "{branch} has {count} {unit} to sell.",
    si: "{branch} හි විකිණීමට {unit} {count}ක් ඇත.",
    ta: "{branch} இல் விற்க {count} {unit} உள்ளது.",
  },
  askSent: {
    en: "Asked {branch} for {qty}. They'll send it or tell you why not.",
    si: "{branch} ගෙන් {qty}ක් ඉල්ලුවා. ඔවුන් එය එවයි, නැතහොත් නොහැකි හේතුව කියයි.",
    ta: "{branch} இடம் {qty} கேட்கப்பட்டது. அவர்கள் அனுப்புவார்கள் அல்லது ஏன் முடியாது என்று சொல்வார்கள்.",
  },

  // The barcode scanner (src/stock/BarcodeScanner.tsx).
  cameraNote: {
    en: "PharmaCeylon uses the camera only to read the barcode on a pack. No picture is saved or sent.",
    si: "PharmaCeylon කැමරාව භාවිත කරන්නේ පැකට්ටුවක ඇති බාර්කෝඩය කියවීමට පමණි. කිසිදු ඡායාරූපයක් සුරකින්නේ හෝ යවන්නේ නැත.",
    ta: "PharmaCeylon கேமராவைப் பொதியிலுள்ள பார்கோடைப் படிக்க மட்டுமே பயன்படுத்துகிறது. எந்தப் படமும் சேமிக்கப்படுவதோ அனுப்பப்படுவதோ இல்லை.",
  },
  allowCamera: {
    en: "Allow the camera in Settings",
    si: "සැකසීම් තුළ කැමරාවට ඉඩ දෙන්න",
    ta: "அமைப்புகளில் கேமராவை அனுமதி",
  },
  useCamera: { en: "Use the camera", si: "කැමරාව භාවිත කරන්න", ta: "கேமராவைப் பயன்படுத்து" },
  holdInBox: {
    en: "Hold the barcode inside the box",
    si: "බාර්කෝඩය කොටුව ඇතුළත තබාගන්න",
    ta: "பார்கோடைப் பெட்டிக்குள் வைத்திருங்கள்",
  },
  closeScanner: { en: "Close the scanner", si: "ස්කෑනරය වසන්න", ta: "ஸ்கேனரை மூடு" },

  // The expiry plan (app/(tabs)/expiry-plan.tsx).
  expiryPlan: { en: "Expiry plan", si: "කල් ඉකුත් වීමේ සැලැස්ම", ta: "காலாவதித் திட்டம்" },
  back: { en: "Back", si: "ආපසු", ta: "பின்செல்" },
  linkIncomplete: {
    en: "This link is incomplete.",
    si: "මෙම සබැඳිය අසම්පූර්ණයි.",
    ta: "இந்த இணைப்பு முழுமையாக இல்லை.",
  },
  planFailed: {
    en: "Couldn't load the expiry plan.",
    si: "කල් ඉකුත් වීමේ සැලැස්ම පූරණය කළ නොහැකි විය.",
    ta: "காலாவதித் திட்டத்தை ஏற்ற முடியவில்லை.",
  },
  nothingToPlan: {
    en: "Nothing here needs a plan right now.",
    si: "දැනට මෙහි සැලැස්මක් අවශ්‍ය කිසිවක් නැත.",
    ta: "இப்போது இங்கே திட்டம் தேவைப்படும் எதுவும் இல்லை.",
  },
  planIntro: {
    en: "These batches expire in the next 90 days and may not all sell here in time. The counter already sells the batch that expires first.",
    si: "මෙම කාණ්ඩ ඉදිරි දින 90 තුළ කල් ඉකුත් වන අතර, සියල්ල නියමිත කාලයට මෙහි විකිණී නොයා හැක. කවුන්ටරය දැනටමත් මුලින්ම කල් ඉකුත් වන කාණ්ඩය විකුණයි.",
    ta: "இந்தத் தொகுதிகள் அடுத்த 90 நாட்களில் காலாவதியாகும், அனைத்தும் இங்கே நேரத்தில் விற்காமல் போகலாம். முதலில் காலாவதியாகும் தொகுதியைக் கவுண்டர் ஏற்கனவே விற்கிறது.",
  },
  batchExpires: {
    en: "Batch {batch} · expires {date}",
    si: "කාණ්ඩය {batch} · කල් ඉකුත් වන්නේ {date}",
    ta: "தொகுதி {batch} · காலாவதி {date}",
  },
  busierSold: {
    en: "{branch} sold {count} in 90 days",
    si: "{branch} දින 90 තුළ {count}ක් විකුණුවා",
    ta: "{branch} 90 நாட்களில் {count} விற்றது",
  },
  sendTo: { en: "Send to {branch}", si: "{branch} වෙත යවන්න", ta: "{branch} க்கு அனுப்பு" },
  returnOnWeb: {
    en: "Return to {supplier} on the web",
    si: "වෙබ් අඩවියේ {supplier} වෙත ආපසු යවන්න",
    ta: "இணையத்தில் {supplier} க்குத் திருப்பு",
  },
});
