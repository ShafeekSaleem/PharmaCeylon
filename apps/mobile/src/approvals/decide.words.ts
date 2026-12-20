import { defineWords } from "../i18n/words";

/**
 * The decision screen and the approval words built on the phone (`src/approvals`): each kind's
 * name, the facts, the sheets, what approving sets off, and the phone's own refusal messages.
 * Messages the API sends back (an `ApiError`'s message) and names stay as they come. Drafts in
 * Sinhala and Tamil, to be checked by a reader of each before a store release.
 */
export const decideWords = defineWords({
  // Each kind: its name on the screen, in "Reject this …?", and on the chips.
  refundLabel: { en: "Refund", si: "මුදල් ආපසු දීම", ta: "பணம் திருப்பல்" },
  refundNoun: { en: "refund", si: "මුදල් ආපසු දීම", ta: "பணம் திருப்பலை" },
  refundChip: { en: "Refunds", si: "මුදල් ආපසු දීම්", ta: "பணம் திருப்பல்கள்" },
  purchaseOrderLabel: { en: "Purchase order", si: "මිලදී ගැනීමේ ඇණවුම", ta: "கொள்முதல் ஆணை" },
  purchaseOrderNoun: { en: "purchase order", si: "මිලදී ගැනීමේ ඇණවුම", ta: "கொள்முதல் ஆணையை" },
  purchaseOrderChip: { en: "Purchase orders", si: "මිලදී ගැනීමේ ඇණවුම්", ta: "கொள்முதல் ஆணைகள்" },
  transferLabel: { en: "Transfer", si: "මාරු කිරීම", ta: "இடமாற்றம்" },
  transferNoun: { en: "transfer", si: "මාරු කිරීම", ta: "இடமாற்றத்தை" },
  transferChip: { en: "Transfers", si: "මාරු කිරීම්", ta: "இடமாற்றங்கள்" },
  writeOffLabel: { en: "Write-off", si: "තොග කපා හැරීම", ta: "இருப்புக் கழிவு" },
  writeOffNoun: { en: "write-off", si: "තොග කපා හැරීම", ta: "இருப்புக் கழிவை" },
  writeOffChip: { en: "Write-offs", si: "කපා හැරීම්", ta: "கழிவுகள்" },
  payoutLabel: { en: "Cash payout", si: "මුදල් ගෙවීම", ta: "ரொக்கச் செலுத்தல்" },
  payoutNoun: { en: "cash payout", si: "මුදල් ගෙවීම", ta: "ரொக்கச் செலுத்தலை" },
  payoutChip: { en: "Payouts", si: "ගෙවීම්", ta: "செலுத்தல்கள்" },
  stocktakeLabel: { en: "Stocktake", si: "තොග ගණන් කිරීම", ta: "இருப்புக் கணக்கெடுப்பு" },
  stocktakeNoun: { en: "stocktake", si: "තොග ගණන් කිරීම", ta: "இருப்புக் கணக்கெடுப்பை" },
  stocktakeChip: { en: "Stocktakes", si: "තොග ගණන් කිරීම්", ta: "கணக்கெடுப்புகள்" },
  heldDeliveryLabel: {
    en: "Held delivery",
    si: "රඳවා ගත් බෙදාහැරීම",
    ta: "நிறுத்திவைத்த விநியோகம்",
  },
  heldDeliveryNoun: {
    en: "held delivery",
    si: "රඳවා ගත් බෙදාහැරීම",
    ta: "நிறுத்திவைத்த விநியோகத்தை",
  },
  heldDeliveryChip: { en: "Deliveries", si: "බෙදාහැරීම්", ta: "விநியோகங்கள்" },
  goodsReturnLabel: {
    en: "Supplier return",
    si: "සැපයුම්කරුට ආපසු යැවීම",
    ta: "வழங்குநருக்குத் திருப்புதல்",
  },
  goodsReturnNoun: {
    en: "supplier return",
    si: "සැපයුම්කරුට ආපසු යැවීම",
    ta: "வழங்குநருக்குத் திருப்புதலை",
  },
  goodsReturnChip: { en: "Returns", si: "ආපසු යැවීම්", ta: "திருப்புதல்கள்" },
  preparedLabel: {
    en: "Prepared delivery",
    si: "සූදානම් කළ බෙදාහැරීම",
    ta: "தயாரித்த விநியோகம்",
  },
  preparedNoun: {
    en: "prepared delivery",
    si: "සූදානම් කළ බෙදාහැරීම",
    ta: "தயாரித்த விநியோகத்தை",
  },
  preparedChip: { en: "Prepared", si: "සූදානම් කළ", ta: "தயாரானவை" },

  // The screen.
  approvalTitle: { en: "Approval", si: "අනුමැතිය", ta: "அனுமதி" },
  linkIncomplete: {
    en: "This approval link is incomplete.",
    si: "මෙම අනුමැති සබැඳිය අසම්පූර්ණයි.",
    ta: "இந்த அனுமதி இணைப்பு முழுமையாக இல்லை.",
  },
  cantSendBack: {
    en: "This can't be sent back from the phone.",
    si: "මෙය දුරකථනයෙන් ආපසු යැවිය නොහැක.",
    ta: "இதைத் தொலைபேசியிலிருந்து திருப்பி அனுப்ப முடியாது.",
  },
  approveCheck: {
    en: "Approve {subject}",
    si: "{subject} අනුමත කරන්න",
    ta: "{subject} அனுமதி",
  },
  backToWork: { en: "Back to work", si: "වැඩ වෙත ආපසු", ta: "பணிகளுக்குத் திரும்பு" },
  back: { en: "Back", si: "ආපසු", ta: "பின்செல்" },
  offlineBanner: {
    en: "Offline. Approving needs a connection.",
    si: "සම්බන්ධතාවය නැත. අනුමත කිරීමට සම්බන්ධතාවයක් අවශ්‍යයි.",
    ta: "இணைப்பு இல்லை. அனுமதிக்க இணைப்பு தேவை.",
  },
  offlineOpen: {
    en: "No connection. This approval is read fresh, so it needs a connection to open.",
    si: "සම්බන්ධතාවය නැත. මෙම අනුමැතිය සෑම විටම අලුතින් කියවන නිසා, විවෘත කිරීමට සම්බන්ධතාවයක් අවශ්‍යයි.",
    ta: "இணைப்பு இல்லை. இந்த அனுமதி ஒவ்வொரு முறையும் புதிதாகப் படிக்கப்படுவதால், திறக்க இணைப்பு தேவை.",
  },
  sendBack: { en: "Send back", si: "ආපසු යවන්න", ta: "திருப்பி அனுப்பு" },
  reject: { en: "Reject", si: "ප්‍රතික්ෂේප කරන්න", ta: "நிராகரி" },
  approve: { en: "Approve", si: "අනුමත කරන්න", ta: "அனுமதி" },

  // The details.
  items: { en: "Items ({count})", si: "අයිතම ({count})", ta: "பொருட்கள் ({count})" },
  showFewer: { en: "Show fewer", si: "අඩුවෙන් පෙන්වන්න", ta: "குறைவாகக் காட்டு" },
  showAllItems: {
    en: "Show all {count} items",
    si: "අයිතම {count}ම පෙන්වන්න",
    ta: "அனைத்து {count} பொருட்களையும் காட்டு",
  },
  raisedBy: { en: "Raised by {name}", si: "ඉල්ලුවේ {name}", ta: "கோரியவர் {name}" },
  reasonTitle: { en: "Reason", si: "හේතුව", ta: "காரணம்" },
  detailsTitle: { en: "Details", si: "විස්තර", ta: "விவரங்கள்" },
  youCounted: {
    en: "You counted this, so someone else has to approve it.",
    si: "මෙය ගණන් කළේ ඔබයි, එබැවින් වෙනත් අයෙකු එය අනුමත කළ යුතුයි.",
    ta: "இதை நீங்கள் கணக்கிட்டதால், வேறொருவர் தான் அனுமதிக்க வேண்டும்.",
  },
  youRaised: {
    en: "You raised this, so someone else has to approve it.",
    si: "මෙය ඉල්ලුවේ ඔබයි, එබැවින් වෙනත් අයෙකු එය අනුමත කළ යුතුයි.",
    ta: "இதை நீங்கள் கோரியதால், வேறொருவர் தான் அனுமதிக்க வேண்டும்.",
  },
  someoneElseRaised: {
    en: "Someone else raised this, so you can decide it.",
    si: "මෙය ඉල්ලුවේ වෙනත් අයෙකු නිසා, ඔබට තීරණය කළ හැක.",
    ta: "இதை வேறொருவர் கோரியதால், நீங்கள் முடிவு செய்யலாம்.",
  },
  lastChanged: {
    en: "Last changed {when}. If it changes before you decide, you'll be asked to look again.",
    si: "අවසන් වරට වෙනස් කළේ {when}. ඔබ තීරණය කිරීමට පෙර එය වෙනස් වුවහොත්, නැවත බලන්නැයි ඔබෙන් ඉල්ලනු ඇත.",
    ta: "கடைசியாக மாற்றப்பட்டது {when}. நீங்கள் முடிவு செய்வதற்கு முன் இது மாறினால், மீண்டும் பார்க்கக் கேட்கப்படுவீர்கள்.",
  },
  mayChange: {
    en: "If this changes before you decide, you'll be asked to look again.",
    si: "ඔබ තීරණය කිරීමට පෙර මෙය වෙනස් වුවහොත්, නැවත බලන්නැයි ඔබෙන් ඉල්ලනු ඇත.",
    ta: "நீங்கள் முடிவு செய்வதற்கு முன் இது மாறினால், மீண்டும் பார்க்கக் கேட்கப்படுவீர்கள்.",
  },
  openOnWeb: {
    en: "Open {title} on the web",
    si: "{title} වෙබ් අඩවියේ විවෘත කරන්න",
    ta: "{title} இணையத்தில் திற",
  },

  // The sheets.
  keepWaiting: { en: "Keep it waiting", si: "රැඳී සිටීමට තබන්න", ta: "காத்திருக்க விடு" },
  rejectOffline: {
    en: "No connection. Reject once you're back online.",
    si: "සම්බන්ධතාවය නැත. නැවත සම්බන්ධ වූ පසු ප්‍රතික්ෂේප කරන්න.",
    ta: "இணைப்பு இல்லை. மீண்டும் இணைந்த பிறகு நிராகரிக்கவும்.",
  },
  rejectThis: {
    en: "Reject this {noun}?",
    si: "මෙම {noun} ප්‍රතික්ෂේප කරන්නද?",
    ta: "இந்த {noun} நிராகரிக்கவா?",
  },
  whoSeesReason: {
    en: "{name} will see your reason.",
    si: "{name}ට ඔබේ හේතුව පෙනෙනු ඇත.",
    ta: "உங்கள் காரணத்தை {name} பார்ப்பார்.",
  },
  raiserSeesReason: {
    en: "The person who raised it will see your reason.",
    si: "එය ඉල්ලූ තැනැත්තාට ඔබේ හේතුව පෙනෙනු ඇත.",
    ta: "இதைக் கோரியவர் உங்கள் காரணத்தைப் பார்ப்பார்.",
  },
  reasonAmountWrong: { en: "Amount is wrong", si: "මුදල වැරදියි", ta: "தொகை தவறு" },
  reasonNotNeeded: { en: "Not needed", si: "අවශ්‍ය නැත", ta: "தேவையில்லை" },
  reasonCallMe: { en: "Call me first", si: "මුලින් මට අමතන්න", ta: "முதலில் என்னை அழையுங்கள்" },
  reasonOther: { en: "Other", si: "වෙනත්", ta: "மற்றவை" },
  sayWhy: { en: "Say why", si: "හේතුව කියන්න", ta: "காரணத்தைச் சொல்லுங்கள்" },
  addNote: {
    en: "Add a note (optional)",
    si: "සටහනක් එක් කරන්න (අත්‍යවශ්‍ය නැත)",
    ta: "குறிப்பு சேர்க்கவும் (விருப்பம்)",
  },
  note: { en: "Note", si: "සටහන", ta: "குறிப்பு" },
  sendBackNote: {
    en: "It goes back to them to change and send again. Nothing is rejected.",
    si: "වෙනස් කර නැවත යැවීමට එය ඔවුන් වෙත ආපසු යයි. කිසිවක් ප්‍රතික්ෂේප නොවේ.",
    ta: "மாற்றி மீண்டும் அனுப்ப இது அவர்களிடம் திரும்பிச் செல்லும். எதுவும் நிராகரிக்கப்படாது.",
  },
  yourQuestion: { en: "Your question", si: "ඔබේ ප්‍රශ්නය", ta: "உங்கள் கேள்வி" },
  sendBackOffline: {
    en: "No connection. Send it back once you're back online.",
    si: "සම්බන්ධතාවය නැත. නැවත සම්බන්ධ වූ පසු ආපසු යවන්න.",
    ta: "இணைப்பு இல்லை. மீண்டும் இணைந்த பிறகு திருப்பி அனுப்பவும்.",
  },
  askWho: {
    en: "What do you want to ask {name}?",
    si: "{name}ගෙන් ඔබට අසන්න ඕනේ මොකක්ද?",
    ta: "{name} அவர்களிடம் என்ன கேட்க விரும்புகிறீர்கள்?",
  },
  askAnyone: {
    en: "What do you want to ask?",
    si: "ඔබට අසන්න ඕනේ මොකක්ද?",
    ta: "நீங்கள் என்ன கேட்க விரும்புகிறீர்கள்?",
  },
  sentBackTo: {
    en: "Sent back to {name} with your question.",
    si: "ඔබේ ප්‍රශ්නය සමඟ {name} වෙත ආපසු යැව්වා.",
    ta: "உங்கள் கேள்வியுடன் {name} அவர்களிடம் திருப்பி அனுப்பப்பட்டது.",
  },
  sentBack: {
    en: "Sent back with your question.",
    si: "ඔබේ ප්‍රශ්නය සමඟ ආපසු යැව්වා.",
    ta: "உங்கள் கேள்வியுடன் திருப்பி அனுப்பப்பட்டது.",
  },

  // "Decided just now" (src/approvals/decided.ts).
  decidedApproved: {
    en: "{label} approved",
    si: "{label} අනුමත කළා",
    ta: "{label} அனுமதிக்கப்பட்டது",
  },
  decidedRejected: {
    en: "{label} rejected",
    si: "{label} ප්‍රතික්ෂේප කළා",
    ta: "{label} நிராகரிக்கப்பட்டது",
  },
  decidedSentBack: {
    en: "{label} sent back",
    si: "{label} ආපසු යැව්වා",
    ta: "{label} திருப்பி அனுப்பப்பட்டது",
  },

  // Lists and waits (src/approvals/presentation.ts).
  chipAll: { en: "All", si: "සියල්ල", ta: "அனைத்தும்" },
  waiting: {
    en: "Waiting {duration}",
    si: "රැඳී සිටී {duration}",
    ta: "{duration} காத்திருக்கிறது",
  },
  nothingWaiting: {
    en: "Nothing waiting",
    si: "කිසිවක් රැඳී නැත",
    ta: "எதுவும் காத்திருக்கவில்லை",
  },
  waitingSummary: {
    en: "{count} waiting · oldest {duration}",
    si: "{count}ක් රැඳී සිටී · පැරණිතම {duration}",
    ta: "{count} காத்திருக்கின்றன · பழையது {duration}",
  },
  units: {
    en: { one: "{count} unit", other: "{count} units" },
    si: { one: "ඒකක {count}", other: "ඒකක {count}" },
    ta: { one: "{count} அலகு", other: "{count} அலகுகள்" },
  },
  webOnly: {
    en: {
      one: "{count} more approval is on the web: counter reports are decided there.",
      other: "{count} more approvals are on the web: counter reports are decided there.",
    },
    si: {
      one: "තවත් අනුමැතියක් වෙබ් අඩවියේ ඇත: කවුන්ටර වාර්තා තීරණය කරන්නේ එහිය.",
      other: "තවත් අනුමැති {count}ක් වෙබ් අඩවියේ ඇත: කවුන්ටර වාර්තා තීරණය කරන්නේ එහිය.",
    },
    ta: {
      one: "மேலும் {count} அனுமதி இணையத்தில் உள்ளது: கவுண்டர் அறிக்கைகள் அங்கே முடிவு செய்யப்படும்.",
      other:
        "மேலும் {count} அனுமதிகள் இணையத்தில் உள்ளன: கவுண்டர் அறிக்கைகள் அங்கே முடிவு செய்யப்படும்.",
    },
  },
  changed: {
    en: "This changed since you opened it. It has been read again: look it over before you decide.",
    si: "ඔබ විවෘත කළ පසු මෙය වෙනස් වී ඇත. එය නැවත කියවා ඇත: තීරණය කිරීමට පෙර එය හොඳින් බලන්න.",
    ta: "நீங்கள் திறந்த பிறகு இது மாறியுள்ளது. மீண்டும் படிக்கப்பட்டது: முடிவு செய்வதற்கு முன் சரிபார்க்கவும்.",
  },
  timedOut: {
    en: "PharmaCeylon didn't answer in time, so this may not have gone through. It has been read again: check it before you try again.",
    si: "PharmaCeylon නියමිත වේලාවට පිළිතුරු නොදුන් නිසා මෙය සිදු නොවූවා විය හැක. එය නැවත කියවා ඇත: නැවත උත්සාහ කිරීමට පෙර එය පරීක්ෂා කරන්න.",
    ta: "PharmaCeylon நேரத்தில் பதிலளிக்காததால் இது நடந்திருக்காமல் இருக்கலாம். மீண்டும் படிக்கப்பட்டது: மீண்டும் முயலும் முன் சரிபார்க்கவும்.",
  },
  noConnectionDecided: {
    en: "No connection, so nothing was decided. Try again when you're back online.",
    si: "සම්බන්ධතාවය නැති නිසා කිසිවක් තීරණය නොවීය. නැවත සම්බන්ධ වූ පසු උත්සාහ කරන්න.",
    ta: "இணைப்பு இல்லாததால் எதுவும் முடிவு செய்யப்படவில்லை. மீண்டும் இணைந்ததும் முயலவும்.",
  },
  didntGoThrough: {
    en: "That didn't go through. Nothing was decided.",
    si: "එය සිදු නොවීය. කිසිවක් තීරණය නොවීය.",
    ta: "அது நடக்கவில்லை. எதுவும் முடிவு செய்யப்படவில்லை.",
  },

  // Reading a decision (src/approvals/decisions.ts and more-decisions.ts).
  noLongerWaiting: {
    en: "This is no longer waiting for a decision. Someone may have decided it already.",
    si: "මෙය තවදුරටත් තීරණයක් බලාපොරොත්තුවෙන් නැත. කවුරුන් හෝ දැනටමත් තීරණය කර ඇති විය හැක.",
    ta: "இது இனி முடிவுக்காகக் காத்திருக்கவில்லை. யாராவது ஏற்கனவே முடிவு செய்திருக்கலாம்.",
  },
  methodCash: { en: "Cash", si: "මුදල්", ta: "ரொக்கம்" },
  methodCard: { en: "Card", si: "කාඩ්පත", ta: "அட்டை" },
  methodMobileWallet: { en: "Mobile wallet", si: "ජංගම පසුම්බිය", ta: "மொபைல் வாலட்" },
  methodCredit: { en: "Credit", si: "ණය", ta: "கடன்" },
  methodLoyaltyPoints: { en: "Loyalty points", si: "ලෝයල්ටි ලකුණු", ta: "லாயல்டி புள்ளிகள்" },
  overDelivery: { en: "More than ordered", si: "ඇණවුම් කළ ප්‍රමාණයට වඩා", ta: "ஆர்டரை விட அதிகம்" },
  overPrice: {
    en: "Above the agreed price",
    si: "එකඟ වූ මිලට වඩා වැඩි",
    ta: "ஒப்புக்கொண்ட விலையை விட அதிகம்",
  },
  stocktakeStartReview: {
    en: "Start the review on the web first. The count is checked against stock there.",
    si: "මුලින්ම වෙබ් අඩවියේ සමාලෝචනය අරඹන්න. ගණන තොගය සමඟ සසඳා බලන්නේ එහිය.",
    ta: "முதலில் இணையத்தில் மதிப்பாய்வைத் தொடங்குங்கள். எண்ணிக்கை அங்கே இருப்புடன் சரிபார்க்கப்படும்.",
  },
  stocktakeNotCounted: {
    en: "Some lines are not counted yet. Finish the count before it can be approved.",
    si: "සමහර පේළි තවම ගණන් කර නැත. අනුමත කිරීමට පෙර ගණන් කිරීම අවසන් කරන්න.",
    ta: "சில வரிகள் இன்னும் கணக்கிடப்படவில்லை. அனுமதிக்கும் முன் கணக்கெடுப்பை முடிக்கவும்.",
  },
  stocktakeRecount: {
    en: "A recount was asked for. It can be approved once the recount is in.",
    si: "නැවත ගණන් කිරීමක් ඉල්ලා ඇත. නැවත ගණන් කිරීම ලැබුණු පසු එය අනුමත කළ හැක.",
    ta: "மீண்டும் கணக்கிடக் கேட்கப்பட்டுள்ளது. மறுகணக்கு வந்ததும் அனுமதிக்கலாம்.",
  },
  stocktakeGiveReasons: {
    en: "Give a reason on the web for each line that differs, then approve it here.",
    si: "වෙනස් වන සෑම පේළියකටම වෙබ් අඩවියේ හේතුවක් දී, පසුව මෙහි අනුමත කරන්න.",
    ta: "வேறுபடும் ஒவ்வொரு வரிக்கும் இணையத்தில் காரணம் கொடுத்து, பின்னர் இங்கே அனுமதிக்கவும்.",
  },
  stocktakeOpenOnWeb: {
    en: "Open it on the web to review it.",
    si: "සමාලෝචනය කිරීමට එය වෙබ් අඩවියේ විවෘත කරන්න.",
    ta: "மதிப்பாய்வு செய்ய இணையத்தில் திறக்கவும்.",
  },
  hiddenNoCost: {
    en: "Hidden (no cost access)",
    si: "සඟවා ඇත (පිරිවැය බැලීමට අවසර නැත)",
    ta: "மறைக்கப்பட்டது (செலவு அணுகல் இல்லை)",
  },
  item: { en: "Item", si: "අයිතමය", ta: "பொருள்" },
  eachPrice: { en: "{amount} each", si: "එකක් {amount}", ta: "ஒன்றுக்கு {amount}" },
  lastPaid: {
    en: "last paid {amount}",
    si: "අවසන් වරට ගෙව්වේ {amount}",
    ta: "கடைசியாகச் செலுத்தியது {amount}",
  },

  // Facts.
  factSale: { en: "Sale", si: "විකුණුම", ta: "விற்பனை" },
  factPaidBackBy: { en: "Paid back by", si: "ආපසු ගෙවන ක්‍රමය", ta: "திருப்பிச் செலுத்தும் முறை" },
  factSaleDate: { en: "Sale date", si: "විකුණුම් දිනය", ta: "விற்பனைத் தேதி" },
  factDaysSinceSale: {
    en: "Days since sale",
    si: "විකුණුමෙන් පසු දින",
    ta: "விற்பனைக்குப் பிந்தைய நாட்கள்",
  },
  sameDay: { en: "Same day", si: "එදිනම", ta: "அதே நாள்" },
  factCounterRefunds: {
    en: "Refunds at this counter this week",
    si: "මෙම සතියේ මෙම කවුන්ටරයේ මුදල් ආපසු දීම්",
    ta: "இந்த வாரம் இந்தக் கவுண்டரில் பணம் திருப்பல்கள்",
  },
  factSupplier: { en: "Supplier", si: "සැපයුම්කරු", ta: "வழங்குநர்" },
  factFor: { en: "For", si: "අරමුණ", ta: "நோக்கம்" },
  factExpected: { en: "Expected", si: "අපේක්ෂිත දිනය", ta: "எதிர்பார்க்கும் தேதி" },
  factSpentWith: {
    en: "Spent with {supplier} this month",
    si: "මෙම මාසයේ {supplier} සමඟ වියදම",
    ta: "இந்த மாதம் {supplier} உடன் செலவு",
  },
  factSpentWithSupplier: {
    en: "Spent with supplier this month",
    si: "මෙම මාසයේ සැපයුම්කරු සමඟ වියදම",
    ta: "இந்த மாதம் வழங்குநருடன் செலவு",
  },
  factSentBackWith: {
    en: "Sent back with",
    si: "ආපසු යැවූ ප්‍රශ්නය",
    ta: "திருப்பி அனுப்பிய கேள்வி",
  },
  factAnswer: { en: "Answer", si: "පිළිතුර", ta: "பதில்" },
  noAnswer: { en: "No answer given", si: "පිළිතුරක් දී නැත", ta: "பதில் தரப்படவில்லை" },
  factFrom: { en: "From", si: "සිට", ta: "இருந்து" },
  factTo: { en: "To", si: "වෙත", ta: "க்கு" },
  factWhatHappened: { en: "What happened", si: "සිදු වූයේ කුමක්ද", ta: "என்ன நடந்தது" },
  factBatch: { en: "Batch", si: "කාණ්ඩය", ta: "தொகுதி" },
  factExpires: { en: "Expires", si: "කල් ඉකුත් වන දිනය", ta: "காலாவதி" },
  factPurchaseOrder: { en: "Purchase order", si: "මිලදී ගැනීමේ ඇණවුම", ta: "கொள்முதல் ஆணை" },
  factPaidOn: { en: "Paid on", si: "ගෙවූ දිනය", ta: "செலுத்திய தேதி" },
  factReference: { en: "Reference", si: "යොමුව", ta: "குறிப்பு எண்" },
  factStocktake: { en: "Stocktake", si: "තොග ගණන් කිරීම", ta: "இருப்புக் கணக்கெடுப்பு" },
  factArea: { en: "Area", si: "ප්‍රදේශය", ta: "பகுதி" },
  factLinesCounted: { en: "Lines counted", si: "ගණන් කළ පේළි", ta: "கணக்கிட்ட வரிகள்" },
  factLinesDiffer: { en: "Lines that differ", si: "වෙනස් වන පේළි", ta: "வேறுபடும் வரிகள்" },
  factWhyHeld: { en: "Why it was held", si: "රඳවා ගත් හේතුව", ta: "நிறுத்திவைத்த காரணம்" },
  factDeliveryNote: { en: "Delivery note", si: "බෙදාහැරීමේ සටහන", ta: "விநியோகக் குறிப்பு" },
  factItems: { en: "Items", si: "අයිතම", ta: "பொருட்கள்" },
  factDelivery: { en: "Delivery", si: "බෙදාහැරීම", ta: "விநியோகம்" },
  factAlsoAccepts: { en: "Also accepts", si: "මෙයද පිළිගනී", ta: "இதையும் ஏற்கிறது" },

  // What a purchase order is for (the codes of PO_PURPOSES in @pharmaceylon/shared).
  purposeRestock: {
    en: "Restock low stock",
    si: "අඩු තොග නැවත පිරවීම",
    ta: "குறைந்த இருப்பை நிரப்புதல்",
  },
  purposeCustomerOrder: { en: "Customer order", si: "පාරිභෝගික ඇණවුම", ta: "வாடிக்கையாளர் ஆர்டர்" },
  purposeReplace: {
    en: "Replace expired or damaged stock",
    si: "කල් ඉකුත් වූ හෝ හානි වූ තොග ප්‍රතිස්ථාපනය",
    ta: "காலாவதியான அல்லது சேதமான இருப்பை மாற்றுதல்",
  },
  purposeNewProduct: { en: "New product", si: "නව නිෂ්පාදනය", ta: "புதிய பொருள்" },
  purposeSeasonal: { en: "Seasonal demand", si: "සෘතුමය ඉල්ලුම", ta: "பருவகாலத் தேவை" },
  purposeOther: { en: "Other", si: "වෙනත්", ta: "மற்றவை" },

  // Refunds.
  refundSubject: {
    en: "Refund {number}",
    si: "මුදල් ආපසු දීම {number}",
    ta: "பணம் திருப்பல் {number}",
  },
  refundNext: {
    en: "If you approve, the refund waits at the counter, where the money is paid back.",
    si: "ඔබ අනුමත කළහොත්, මුදල් ආපසු දීම කවුන්ටරයේ රැඳී සිටී; මුදල් ආපසු ගෙවන්නේ එහිය.",
    ta: "நீங்கள் அனுமதித்தால், பணம் திருப்பல் கவுண்டரில் காத்திருக்கும்; பணம் அங்கே திருப்பித் தரப்படும்.",
  },
  refundApproved: {
    en: "{number} approved. The refund is waiting at the counter.",
    si: "{number} අනුමත කළා. මුදල් ආපසු දීම කවුන්ටරයේ රැඳී ඇත.",
    ta: "{number} அனுமதிக்கப்பட்டது. பணம் திருப்பல் கவுண்டரில் காத்திருக்கிறது.",
  },
  refundDeclined: {
    en: "{number} declined. Nothing was refunded.",
    si: "{number} ප්‍රතික්ෂේප කළා. කිසිදු මුදලක් ආපසු දුන්නේ නැත.",
    ta: "{number} நிராகரிக்கப்பட்டது. எந்தப் பணமும் திருப்பித் தரப்படவில்லை.",
  },

  // Purchase orders.
  poSubject: {
    en: "Purchase order {number}",
    si: "මිලදී ගැනීමේ ඇණවුම {number}",
    ta: "கொள்முதல் ஆணை {number}",
  },
  orderTotal: { en: "Order total", si: "ඇණවුමේ මුළු මුදල", ta: "ஆணையின் மொத்தம்" },
  poNext: {
    en: "If you approve, the order is issued to the supplier.",
    si: "ඔබ අනුමත කළහොත්, ඇණවුම සැපයුම්කරුට නිකුත් කෙරේ.",
    ta: "நீங்கள் அனுமதித்தால், ஆணை வழங்குநருக்கு அனுப்பப்படும்.",
  },
  poApproved: {
    en: "{label} approved. It has been issued to the supplier.",
    si: "{label} අනුමත කළා. එය සැපයුම්කරුට නිකුත් කර ඇත.",
    ta: "{label} அனுமதிக்கப்பட்டது. இது வழங்குநருக்கு அனுப்பப்பட்டது.",
  },
  labelRejected: {
    en: "{label} rejected.",
    si: "{label} ප්‍රතික්ෂේප කළා.",
    ta: "{label} நிராகரிக்கப்பட்டது.",
  },

  // Transfers.
  transferSubject: { en: "Transfer {number}", si: "මාරු කිරීම {number}", ta: "இடமாற்றம் {number}" },
  transferNext: {
    en: "If you approve, the stock is held for it until it is sent.",
    si: "ඔබ අනුමත කළහොත්, යවන තුරු තොගය ඒ සඳහා රඳවා තබයි.",
    ta: "நீங்கள் அனுமதித்தால், அனுப்பப்படும் வரை இருப்பு அதற்காக ஒதுக்கி வைக்கப்படும்.",
  },
  transferApproved: {
    en: "{label} approved. Stock is held for it until it is sent.",
    si: "{label} අනුමත කළා. යවන තුරු තොගය ඒ සඳහා රඳවා තබයි.",
    ta: "{label} அனுமதிக்கப்பட்டது. அனுப்பப்படும் வரை இருப்பு அதற்காக ஒதுக்கி வைக்கப்படும்.",
  },

  // Write-offs.
  writeOffSubject: {
    en: "Write-off of {qty} × {name}",
    si: "{name} × {qty} කපා හැරීම",
    ta: "{name} × {qty} கழிவு",
  },
  stockValue: { en: "Stock value", si: "තොග වටිනාකම", ta: "இருப்பு மதிப்பு" },
  writeOffNext: {
    en: "If you approve, the stock changes only when the write-off is posted.",
    si: "ඔබ අනුමත කළහොත්, තොගය වෙනස් වන්නේ කපා හැරීම සටහන් කළ විට පමණි.",
    ta: "நீங்கள் அனுமதித்தால், கழிவு பதிவு செய்யப்படும்போது மட்டுமே இருப்பு மாறும்.",
  },
  writeOffApproved: {
    en: "Write-off approved. Stock changes only when it is posted.",
    si: "කපා හැරීම අනුමත කළා. තොගය වෙනස් වන්නේ එය සටහන් කළ විට පමණි.",
    ta: "கழிவு அனுமதிக்கப்பட்டது. பதிவு செய்யப்படும்போது மட்டுமே இருப்பு மாறும்.",
  },
  writeOffRejected: {
    en: "Write-off rejected; {name} has been told why.",
    si: "කපා හැරීම ප්‍රතික්ෂේප කළා; ඒ මන්දැයි {name}ට දන්වා ඇත.",
    ta: "கழிவு நிராகரிக்கப்பட்டது; காரணம் {name} அவர்களுக்குத் தெரிவிக்கப்பட்டது.",
  },

  // Cash payouts.
  payoutTo: {
    en: "Cash payout to {supplier}",
    si: "{supplier}ට මුදල් ගෙවීම",
    ta: "{supplier} க்கு ரொக்கச் செலுத்தல்",
  },
  payoutNumbered: {
    en: "Cash payout {number}",
    si: "මුදල් ගෙවීම {number}",
    ta: "ரொக்கச் செலுத்தல் {number}",
  },
  cashFromDrawer: {
    en: "Cash from the drawer",
    si: "ලාච්චුවෙන් මුදල්",
    ta: "இழுப்பறையிலிருந்து ரொக்கம்",
  },
  payoutNext: {
    en: "If you approve, the counter can pay the supplier this cash from the drawer.",
    si: "ඔබ අනුමත කළහොත්, කවුන්ටරයට මෙම මුදල ලාච්චුවෙන් සැපයුම්කරුට ගෙවිය හැක.",
    ta: "நீங்கள் அனுமதித்தால், கவுண்டர் இந்த ரொக்கத்தை இழுப்பறையிலிருந்து வழங்குநருக்குச் செலுத்தலாம்.",
  },
  payoutCancelTitle: {
    en: "Cancel this payout?",
    si: "මෙම ගෙවීම අවලංගු කරන්නද?",
    ta: "இந்தச் செலுத்தலை ரத்து செய்யவா?",
  },
  payoutCancelBody: {
    en: "No money is paid. Whoever prepared it can prepare a new one.",
    si: "කිසිදු මුදලක් ගෙවනු නොලැබේ. එය සූදානම් කළ අයට අලුත් එකක් සූදානම් කළ හැක.",
    ta: "எந்தப் பணமும் செலுத்தப்படாது. இதைத் தயாரித்தவர் புதியதைத் தயாரிக்கலாம்.",
  },
  payoutCancelAction: { en: "Cancel payout", si: "ගෙවීම අවලංගු කරන්න", ta: "செலுத்தலை ரத்து செய்" },
  payoutApproved: {
    en: "{label} approved. The counter can now pay it from the drawer.",
    si: "{label} අනුමත කළා. කවුන්ටරයට දැන් එය ලාච්චුවෙන් ගෙවිය හැක.",
    ta: "{label} அனுமதிக்கப்பட்டது. கவுண்டர் இப்போது இழுப்பறையிலிருந்து செலுத்தலாம்.",
  },
  payoutCancelled: {
    en: "{label} cancelled. No money was paid.",
    si: "{label} අවලංගු කළා. කිසිදු මුදලක් ගෙව්වේ නැත.",
    ta: "{label} ரத்து செய்யப்பட்டது. எந்தப் பணமும் செலுத்தப்படவில்லை.",
  },

  // Stocktakes.
  stocktakeSubject: {
    en: "Stocktake {number}",
    si: "තොග ගණන් කිරීම {number}",
    ta: "இருப்புக் கணக்கெடுப்பு {number}",
  },
  stockDifference: {
    en: "Difference in stock value",
    si: "තොග වටිනාකමේ වෙනස",
    ta: "இருப்பு மதிப்பில் வேறுபாடு",
  },
  stocktakeNext: {
    en: "If you approve, the stock changes only when the count is posted.",
    si: "ඔබ අනුමත කළහොත්, තොගය වෙනස් වන්නේ ගණන සටහන් කළ විට පමණි.",
    ta: "நீங்கள் அனுமதித்தால், கணக்கு பதிவு செய்யப்படும்போது மட்டுமே இருப்பு மாறும்.",
  },
  stocktakeApproved: {
    en: "{label} approved. Stock changes when the count is posted.",
    si: "{label} අනුමත කළා. ගණන සටහන් කළ විට තොගය වෙනස් වේ.",
    ta: "{label} அனுமதிக்கப்பட்டது. கணக்கு பதிவு செய்யப்படும்போது இருப்பு மாறும்.",
  },
  stocktakeCancelOnWeb: {
    en: "A stocktake is cancelled on the web.",
    si: "තොග ගණන් කිරීමක් අවලංගු කරන්නේ වෙබ් අඩවියේය.",
    ta: "இருப்புக் கணக்கெடுப்பு இணையத்தில் தான் ரத்து செய்யப்படும்.",
  },

  // Held deliveries.
  heldDeliveryFor: {
    en: "Held delivery for {po}",
    si: "{po} සඳහා රඳවා ගත් බෙදාහැරීම",
    ta: "{po} க்கான நிறுத்திவைத்த விநியோகம்",
  },
  heldDeliveryNext: {
    en: "If you approve, the counter can receive it. Stock changes only when it is received.",
    si: "ඔබ අනුමත කළහොත්, කවුන්ටරයට එය භාර ගත හැක. තොගය වෙනස් වන්නේ එය භාර ගත් විට පමණි.",
    ta: "நீங்கள் அனுமதித்தால், கவுண்டர் இதைப் பெறலாம். பெறப்படும்போது மட்டுமே இருப்பு மாறும்.",
  },
  deliveryApproved: {
    en: "Delivery approved. The counter can now receive it.",
    si: "බෙදාහැරීම අනුමත කළා. කවුන්ටරයට දැන් එය භාර ගත හැක.",
    ta: "விநியோகம் அனுமதிக்கப்பட்டது. கவுண்டர் இப்போது இதைப் பெறலாம்.",
  },
  deliveryRejectedTold: {
    en: "Delivery rejected; {name} has been told why.",
    si: "බෙදාහැරීම ප්‍රතික්ෂේප කළා; ඒ මන්දැයි {name}ට දන්වා ඇත.",
    ta: "விநியோகம் நிராகரிக்கப்பட்டது; காரணம் {name} அவர்களுக்குத் தெரிவிக்கப்பட்டது.",
  },
  deliveryRejected: {
    en: "Delivery rejected.",
    si: "බෙදාහැරීම ප්‍රතික්ෂේප කළා.",
    ta: "விநியோகம் நிராகரிக்கப்பட்டது.",
  },

  // Supplier returns.
  batchNo: { en: "batch {batch}", si: "කාණ්ඩය {batch}", ta: "தொகுதி {batch}" },
  returnTo: {
    en: "Return to {supplier}",
    si: "{supplier} වෙත ආපසු යැවීම",
    ta: "{supplier} க்குத் திருப்புதல்",
  },
  returnNumbered: {
    en: "Supplier return {number}",
    si: "සැපයුම්කරුට ආපසු යැවීම {number}",
    ta: "வழங்குநருக்குத் திருப்புதல் {number}",
  },
  returnValue: { en: "Return value", si: "ආපසු යවන වටිනාකම", ta: "திருப்பும் மதிப்பு" },
  returnNext: {
    en: "If you approve, the counter can send the goods back. Stock and the supplier's debit note change only then.",
    si: "ඔබ අනුමත කළහොත්, කවුන්ටරයට භාණ්ඩ ආපසු යැවිය හැක. තොගය සහ සැපයුම්කරුගේ හර සටහන වෙනස් වන්නේ එවිට පමණි.",
    ta: "நீங்கள் அனுமதித்தால், கவுண்டர் பொருட்களைத் திருப்பி அனுப்பலாம். இருப்பும் வழங்குநரின் பற்றுக் குறிப்பும் அப்போது மட்டுமே மாறும்.",
  },
  returnRejectTitle: {
    en: "Reject this return?",
    si: "මෙම ආපසු යැවීම ප්‍රතික්ෂේප කරන්නද?",
    ta: "இந்தத் திருப்புதலை நிராகரிக்கவா?",
  },
  returnRejectBody: {
    en: "Nothing goes back to the supplier. Whoever raised it can raise a new one.",
    si: "සැපයුම්කරුට කිසිවක් ආපසු නොයයි. එය ඉල්ලූ අයට අලුත් එකක් ඉල්ලිය හැක.",
    ta: "வழங்குநருக்கு எதுவும் திரும்பாது. இதைக் கோரியவர் புதியதைக் கோரலாம்.",
  },
  returnRejectAction: {
    en: "Reject return",
    si: "ආපසු යැවීම ප්‍රතික්ෂේප කරන්න",
    ta: "திருப்புதலை நிராகரி",
  },
  returnApproved: {
    en: "{label} approved. The counter can now send the goods back.",
    si: "{label} අනුමත කළා. කවුන්ටරයට දැන් භාණ්ඩ ආපසු යැවිය හැක.",
    ta: "{label} அனுமதிக்கப்பட்டது. கவுண்டர் இப்போது பொருட்களைத் திருப்பி அனுப்பலாம்.",
  },
  returnRejected: {
    en: "{label} rejected. Nothing goes back to the supplier.",
    si: "{label} ප්‍රතික්ෂේප කළා. සැපයුම්කරුට කිසිවක් ආපසු නොයයි.",
    ta: "{label} நிராகரிக்கப்பட்டது. வழங்குநருக்கு எதுவும் திரும்பாது.",
  },

  // Prepared deliveries.
  freeQty: { en: "{count} free", si: "නොමිලේ {count}", ta: "{count} இலவசம்" },
  damagedQty: { en: "{count} damaged", si: "හානි වූ {count}", ta: "{count} சேதம்" },
  expiresOn: { en: "expires {date}", si: "කල් ඉකුත් වන්නේ {date}", ta: "காலாவதி {date}" },
  exceptionOver: {
    en: "More than ordered",
    si: "ඇණවුම් කළ ප්‍රමාණයට වඩා",
    ta: "ஆர்டரை விட அதிகம்",
  },
  exceptionPrice: { en: "A higher price", si: "වැඩි මිලක්", ta: "அதிக விலை" },
  exceptionUpdatesPrices: {
    en: "Updates the supplier's agreed prices",
    si: "සැපයුම්කරුගේ එකඟ වූ මිල යාවත්කාලීන කරයි",
    ta: "வழங்குநரின் ஒப்புக்கொண்ட விலைகளைப் புதுப்பிக்கும்",
  },
  preparedFor: {
    en: "Prepared delivery for {po}",
    si: "{po} සඳහා සූදානම් කළ බෙදාහැරීම",
    ta: "{po} க்கான தயாரித்த விநியோகம்",
  },
  preparedNext: {
    en: "If you approve, the counter receives it when the goods arrive. Stock and the supplier balance change only then.",
    si: "ඔබ අනුමත කළහොත්, භාණ්ඩ ලැබුණු විට කවුන්ටරය එය භාර ගනී. තොගය සහ සැපයුම්කරුගේ ශේෂය වෙනස් වන්නේ එවිට පමණි.",
    ta: "நீங்கள் அனுமதித்தால், பொருட்கள் வந்ததும் கவுண்டர் இதைப் பெறும். இருப்பும் வழங்குநர் நிலுவையும் அப்போது மட்டுமே மாறும்.",
  },
  preparedClosed: {
    en: "The order is no longer open for receiving, so this can only be cancelled.",
    si: "ඇණවුම තවදුරටත් භාර ගැනීමට විවෘත නැති නිසා, මෙය අවලංගු කළ හැක්කේ පමණි.",
    ta: "ஆணை இனி பெறுவதற்குத் திறந்திருக்கவில்லை, எனவே இதை ரத்து மட்டுமே செய்ய முடியும்.",
  },
  preparedApprovedFor: {
    en: "Delivery for {po} approved. The counter receives it when the goods arrive.",
    si: "{po} සඳහා බෙදාහැරීම අනුමත කළා. භාණ්ඩ ලැබුණු විට කවුන්ටරය එය භාර ගනී.",
    ta: "{po} க்கான விநியோகம் அனுமதிக்கப்பட்டது. பொருட்கள் வந்ததும் கவுண்டர் இதைப் பெறும்.",
  },
  preparedApproved: {
    en: "Delivery approved. The counter receives it when the goods arrive.",
    si: "බෙදාහැරීම අනුමත කළා. භාණ්ඩ ලැබුණු විට කවුන්ටරය එය භාර ගනී.",
    ta: "விநியோகம் அனுமதிக்கப்பட்டது. பொருட்கள் வந்ததும் கவுண்டர் இதைப் பெறும்.",
  },
  preparedCancelled: {
    en: "Prepared delivery cancelled. Nothing was received.",
    si: "සූදානම් කළ බෙදාහැරීම අවලංගු කළා. කිසිවක් භාර ගත්තේ නැත.",
    ta: "தயாரித்த விநியோகம் ரத்து செய்யப்பட்டது. எதுவும் பெறப்படவில்லை.",
  },
});
