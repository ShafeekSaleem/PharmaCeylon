import { defineWords } from "../i18n/words";

/**
 * The "For owners" area (phone plan Phase 3 and 4): the card on Today, the frame every owner
 * screen shares, the words they share, and the daily summary, payments due, cash by counter and
 * team on shift. Sales and loyalty lookup are in `ownerLookup.words.ts`; targets, expiry, the
 * weekly report and approval cover in `ownerPlans.words.ts`. Drafts in Sinhala and Tamil, to be
 * checked by a reader of each before a store release.
 */
export const ownerWords = defineWords({
  // The "For owners" card and the frame.
  forOwners: { en: "For owners", si: "හිමිකරුවන් සඳහා", ta: "உரிமையாளர்களுக்கு" },
  back: { en: "Back", si: "ආපසු", ta: "பின்செல்" },

  toolDigestTitle: { en: "Daily summary", si: "දෛනික සාරාංශය", ta: "தினசரி சுருக்கம்" },
  toolDigestDetails: {
    en: "Yesterday against last week, cash at close and what needs you",
    si: "ඊයේ හා පසුගිය සතිය, වසන විට මුදල් සහ ඔබේ අවධානය අවශ්‍ය දේ",
    ta: "நேற்றும் கடந்த வாரமும், மூடும்போது ரொக்கம், உங்கள் கவனம் தேவையானவை",
  },
  toolPaymentsTitle: { en: "Payments due", si: "ගෙවිය යුතු මුදල්", ta: "செலுத்த வேண்டியவை" },
  toolPaymentsDetails: {
    en: "What you owe each supplier this week, and what is overdue",
    si: "මේ සතියේ එක් එක් සැපයුම්කරුට ගෙවිය යුතු දේ සහ ප්‍රමාද වූ දේ",
    ta: "இந்த வாரம் ஒவ்வொரு வழங்குநருக்கும் செலுத்த வேண்டியதும் தவணை கடந்ததும்",
  },
  toolCashTitle: { en: "Cash by counter", si: "කවුන්ටරය අනුව මුදල්", ta: "கவுண்டர் வாரியாக ரொக்கம்" },
  toolCashDetails: {
    en: "Each counter's cash by shift, and any difference at close",
    si: "එක් එක් කවුන්ටරයේ මුදල් මුරය අනුව, වසන විට ඇති වෙනස සමඟ",
    ta: "ஒவ்வொரு கவுண்டரின் ரொக்கம் ஷிப்ட் வாரியாக, மூடும்போது உள்ள வேறுபாடும்",
  },
  toolTeamTitle: { en: "Team on shift", si: "මුරයේ සිටින කණ්ඩායම", ta: "ஷிப்டில் உள்ள குழு" },
  toolTeamDetails: {
    en: "Who is signed in at each counter, and sign someone out",
    si: "එක් එක් කවුන්ටරයේ පුරනය වී සිටින්නේ කවුද, සහ කෙනෙකු වරන්න",
    ta: "ஒவ்வொரு கவுண்டரிலும் யார் உள்நுழைந்துள்ளனர், ஒருவரை வெளியேற்றவும்",
  },
  toolSalesTitle: { en: "Sales lookup", si: "විකුණුම් සෙවීම", ta: "விற்பனை தேடல்" },
  toolSalesDetails: {
    en: "Find a sale by invoice number or customer phone",
    si: "ඉන්වොයිස් අංකයෙන් හෝ පාරිභෝගික දුරකථන අංකයෙන් විකුණුමක් සොයන්න",
    ta: "விலைப்பட்டியல் எண் அல்லது வாடிக்கையாளர் தொலைபேசி மூலம் விற்பனையைத் தேடவும்",
  },
  toolLoyaltyTitle: { en: "Loyalty lookup", si: "ප්‍රතිලාභ ලකුණු සෙවීම", ta: "வெகுமதிப் புள்ளி தேடல்" },
  toolLoyaltyDetails: {
    en: "A member's points, tier and recent points by phone or name",
    si: "දුරකථන අංකයෙන් හෝ නමින් සාමාජිකයෙකුගේ ලකුණු, මට්ටම සහ මෑත ලකුණු",
    ta: "தொலைபேசி அல்லது பெயர் மூலம் உறுப்பினரின் புள்ளிகள், நிலை, சமீபத்திய புள்ளிகள்",
  },
  toolTargetsTitle: { en: "Monthly targets", si: "මාසික ඉලක්ක", ta: "மாதாந்த இலக்குகள்" },
  toolTargetsDetails: {
    en: "Each branch against this month's target, and next month's",
    si: "එක් එක් ශාඛාව මේ මාසයේ ඉලක්කයට සාපේක්ෂව, සහ ලබන මාසයේ ඉලක්කය",
    ta: "ஒவ்வொரு கிளையும் இம்மாத இலக்குடன் ஒப்பிட்டு, அடுத்த மாத இலக்கும்",
  },
  toolWeeklyTitle: { en: "Weekly report", si: "සතිපතා වාර්තාව", ta: "வாராந்த அறிக்கை" },
  toolWeeklyDetails: {
    en: "Top sellers, slow movers and margin by branch",
    si: "වැඩියෙන්ම විකිණෙන, සෙමින් විකිණෙන භාණ්ඩ සහ ශාඛාව අනුව ලාභ ආන්තිකය",
    ta: "அதிகம் விற்பவை, மெதுவாக விற்பவை, கிளை வாரியாக இலாப வரம்பு",
  },
  toolExpiryTitle: {
    en: "Expiry money at risk",
    si: "කල් ඉකුත්වීමේ අවදානමේ මුදල්",
    ta: "காலாவதி அபாயத்தில் உள்ள பணம்",
  },
  toolExpiryDetails: {
    en: "Stock value expiring in the next 90 days",
    si: "ඉදිරි දින 90 තුළ කල් ඉකුත් වන තොග වටිනාකම",
    ta: "அடுத்த 90 நாட்களில் காலாவதியாகும் இருப்பின் மதிப்பு",
  },
  toolCoverTitle: { en: "Approval cover", si: "අනුමැති භාරදීම", ta: "அனுமதி ஒப்படைப்பு" },
  toolCoverDetails: {
    en: "Hand your approvals to a manager while you are away",
    si: "ඔබ නොමැති විට ඔබේ අනුමැති කළමනාකරුවෙකුට භාර දෙන්න",
    ta: "நீங்கள் இல்லாதபோது உங்கள் அனுமதிகளை ஒரு மேலாளரிடம் ஒப்படையுங்கள்",
  },

  // Words several owner screens share.
  cancel: { en: "Cancel", si: "අවලංගු කරන්න", ta: "ரத்து செய்" },
  openOnWeb: { en: "Open on the web", si: "වෙබ් අඩවියේ විවෘත කරන්න", ta: "இணையத்தில் திற" },
  clearSearch: { en: "Clear the search", si: "සෙවීම මකන්න", ta: "தேடலை அழி" },
  amountShort: { en: "{amount} short", si: "{amount} අඩුයි", ta: "{amount} குறைவு" },
  amountOver: { en: "{amount} over", si: "{amount} වැඩියි", ta: "{amount} அதிகம்" },
  shiftNumber: { en: "Shift {number}", si: "මුරය {number}", ta: "ஷிப்ட் {number}" },
  salesCount: {
    en: { one: "{count} sale", other: "{count} sales" },
    si: { one: "විකුණුම් {count}", other: "විකුණුම් {count}" },
    ta: { one: "{count} விற்பனை", other: "{count} விற்பனைகள்" },
  },
  unitsCount: {
    en: { one: "{count} unit", other: "{count} units" },
    si: { one: "ඒකක {count}", other: "ඒකක {count}" },
    ta: { one: "{count} அலகு", other: "{count} அலகுகள்" },
  },
  dateRange: {
    en: "{start} to {end}",
    si: "{start} සිට {end} දක්වා",
    ta: "{start} முதல் {end} வரை",
  },
  salesAfterRefunds: {
    en: "Sales are after refunds, as Today counts them.",
    si: "අද පිටුවේ මෙන්ම, විකුණුම් ගණන් කර ඇත්තේ මුදල් ආපසු දීම් අඩු කළ පසුවයි.",
    ta: "இன்று பக்கத்தைப் போலவே, பணம் திருப்பல்களைக் கழித்த பின்பே விற்பனை கணக்கிடப்படுகிறது.",
  },

  // Whole day and month names, for the dates the owner screens spell out ("Friday 18 December").
  daySunday: { en: "Sunday", si: "ඉරිදා", ta: "ஞாயிறு" },
  dayMonday: { en: "Monday", si: "සඳුදා", ta: "திங்கள்" },
  dayTuesday: { en: "Tuesday", si: "අඟහරුවාදා", ta: "செவ்வாய்" },
  dayWednesday: { en: "Wednesday", si: "බදාදා", ta: "புதன்" },
  dayThursday: { en: "Thursday", si: "බ්‍රහස්පතින්දා", ta: "வியாழன்" },
  dayFriday: { en: "Friday", si: "සිකුරාදා", ta: "வெள்ளி" },
  daySaturday: { en: "Saturday", si: "සෙනසුරාදා", ta: "சனி" },
  monthJanuary: { en: "January", si: "ජනවාරි", ta: "ஜனவரி" },
  monthFebruary: { en: "February", si: "පෙබරවාරි", ta: "பிப்ரவரி" },
  monthMarch: { en: "March", si: "මාර්තු", ta: "மார்ச்" },
  monthApril: { en: "April", si: "අප්‍රේල්", ta: "ஏப்ரல்" },
  monthMay: { en: "May", si: "මැයි", ta: "மே" },
  monthJune: { en: "June", si: "ජූනි", ta: "ஜூன்" },
  monthJuly: { en: "July", si: "ජූලි", ta: "ஜூலை" },
  monthAugust: { en: "August", si: "අගෝස්තු", ta: "ஆகஸ்ட்" },
  monthSeptember: { en: "September", si: "සැප්තැම්බර්", ta: "செப்டம்பர்" },
  monthOctober: { en: "October", si: "ඔක්තෝබර්", ta: "அக்டோபர்" },
  monthNovember: { en: "November", si: "නොවැම්බර්", ta: "நவம்பர்" },
  monthDecember: { en: "December", si: "දෙසැම්බර්", ta: "டிசம்பர்" },

  // Daily summary.
  digestMorning: { en: "Morning", si: "උදෑසන", ta: "காலை" },
  digestClose: { en: "Day close", si: "දවස වැසීම", ta: "நாள் முடிவு" },
  digestYesterday: { en: "Yesterday, {day}", si: "ඊයේ, {day}", ta: "நேற்று, {day}" },
  digestTodaySoFar: {
    en: "Today so far, {day}",
    si: "අද මේ දක්වා, {day}",
    ta: "இன்று இதுவரை, {day}",
  },
  digestNoSalesLast: {
    en: "No sales last {day}",
    si: "පසුගිය {day} විකුණුම් නැත",
    ta: "கடந்த {day} விற்பனை இல்லை",
  },
  digestNoSalesLastByNow: {
    en: "No sales last {day} by this time",
    si: "පසුගිය {day} මේ වෙලාව වන විට විකුණුම් නැත",
    ta: "கடந்த {day} இந்நேரம் வரை விற்பனை இல்லை",
  },
  digestSameAsLast: {
    en: "Same as last {day}",
    si: "පසුගිය {day} හා සමානයි",
    ta: "கடந்த {day} போலவே",
  },
  digestSameAsLastByNow: {
    en: "Same as last {day} by this time",
    si: "මේ වෙලාව වන විට පසුගිය {day} හා සමානයි",
    ta: "இந்நேரம் வரை கடந்த {day} போலவே",
  },
  digestUpOnLast: {
    en: "Up {percent}% on last {day}",
    si: "පසුගිය {day}ට වඩා {percent}% වැඩියි",
    ta: "{percent}% அதிகம் (கடந்த {day})",
  },
  digestUpOnLastByNow: {
    en: "Up {percent}% on last {day} by this time",
    si: "මේ වෙලාව වන විට පසුගිය {day}ට වඩා {percent}% වැඩියි",
    ta: "இந்நேரம் வரை {percent}% அதிகம் (கடந்த {day})",
  },
  digestDownOnLast: {
    en: "Down {percent}% on last {day}",
    si: "පසුගිය {day}ට වඩා {percent}% අඩුයි",
    ta: "{percent}% குறைவு (கடந்த {day})",
  },
  digestDownOnLastByNow: {
    en: "Down {percent}% on last {day} by this time",
    si: "මේ වෙලාව වන විට පසුගිය {day}ට වඩා {percent}% අඩුයි",
    ta: "இந்நேரம் வரை {percent}% குறைவு (கடந்த {day})",
  },
  digestSalesLine: {
    en: { one: "{amount} from {count} sale", other: "{amount} from {count} sales" },
    si: { one: "විකුණුම් {count}කින් {amount}", other: "විකුණුම් {count}කින් {amount}" },
    ta: { one: "{count} விற்பனையில் {amount}", other: "{count} விற்பனைகளில் {amount}" },
  },
  digestNoShiftsClosed: { en: "No shifts closed", si: "වසා දැමූ මුර නැත", ta: "மூடிய ஷிப்ட் இல்லை" },
  digestShiftsClosed: {
    en: { one: "{count} shift closed", other: "{count} shifts closed" },
    si: { one: "මුර {count}ක් වසා ඇත", other: "මුර {count}ක් වසා ඇත" },
    ta: { one: "{count} ஷிப்ட் மூடப்பட்டது", other: "{count} ஷிப்டுகள் மூடப்பட்டன" },
  },
  digestStillOpen: {
    en: "{count} still open",
    si: "{count}ක් තවමත් විවෘතයි",
    ta: "{count} இன்னும் திறந்துள்ளன",
  },
  digestCashMatched: { en: "cash matched", si: "මුදල් ගැළපේ", ta: "ரொக்கம் பொருந்தியது" },
  digestNothingWaiting: {
    en: "Nothing is waiting on you",
    si: "ඔබ වෙනුවෙන් කිසිවක් ඉතිරිව නැත",
    ta: "உங்களுக்காக எதுவும் காத்திருக்கவில்லை",
  },
  digestDecisionsWaiting: {
    en: { one: "{count} decision waiting", other: "{count} decisions waiting" },
    si: { one: "තීරණ {count}ක් ඉතිරියි", other: "තීරණ {count}ක් ඉතිරියි" },
    ta: { one: "{count} முடிவு காத்திருக்கிறது", other: "{count} முடிவுகள் காத்திருக்கின்றன" },
  },
  digestUnreadAlerts: {
    en: { one: "{count} unread alert", other: "{count} unread alerts" },
    si: { one: "නොකියවූ දැනුම්දීම් {count}", other: "නොකියවූ දැනුම්දීම් {count}" },
    ta: { one: "படிக்காத {count} அறிவிப்பு", other: "படிக்காத {count} அறிவிப்புகள்" },
  },
  digestCloseTime: { en: "{hour} PM", si: "ප.ව. {hour}", ta: "பி.ப. {hour}" },
  digestLoadProblem: {
    en: "Couldn't load the summary.",
    si: "සාරාංශය පූරණය කළ නොහැකි විය.",
    ta: "சுருக்கத்தை ஏற்ற முடியவில்லை.",
  },
  digestNoFigures: {
    en: "There are no figures here you can see.",
    si: "මෙහි ඔබට බැලිය හැකි සංඛ්‍යා නැත.",
    ta: "இங்கே நீங்கள் பார்க்கக்கூடிய எண்ணிக்கைகள் இல்லை.",
  },
  digestFootnote: {
    en:
      "Sales are after refunds, as Today counts them. Cash differences are counted cash " +
      "against what the counter expected at each shift close.",
    si:
      "අද පිටුවේ මෙන්ම, විකුණුම් ගණන් කර ඇත්තේ මුදල් ආපසු දීම් අඩු කළ පසුවයි. මුදල් වෙනස " +
      "යනු එක් එක් මුරය වසන විට ගණන් කළ මුදල් සහ කවුන්ටරය බලාපොරොත්තු වූ මුදල් අතර වෙනසයි.",
    ta:
      "இன்று பக்கத்தைப் போலவே, பணம் திருப்பல்களைக் கழித்த பின்பே விற்பனை கணக்கிடப்படுகிறது. " +
      "ரொக்க வேறுபாடு என்பது ஒவ்வொரு ஷிப்ட் மூடும்போதும் எண்ணிய ரொக்கத்துக்கும் கவுண்டர் " +
      "எதிர்பார்த்த ரொக்கத்துக்கும் இடையிலான வேறுபாடு.",
  },
  digestNeedsYouNow: {
    en: "What needs you now",
    si: "දැන් ඔබේ අවධානය අවශ්‍ය දේ",
    ta: "இப்போது உங்கள் கவனம் தேவையானவை",
  },
  digestNeedsYouLabel: {
    en: "What needs you. {line}",
    si: "ඔබේ අවධානය අවශ්‍ය දේ. {line}",
    ta: "உங்கள் கவனம் தேவையானவை. {line}",
  },

  // Payments due.
  paymentsOverdueAmount: { en: "{amount} overdue", si: "{amount} ප්‍රමාදයි", ta: "{amount} தவணை கடந்தது" },
  paymentsThisWeekAmount: { en: "{amount} this week", si: "මේ සතියේ {amount}", ta: "இந்த வாரம் {amount}" },
  paymentsLaterAmount: { en: "{amount} later", si: "පසුව {amount}", ta: "பின்னர் {amount}" },
  paymentsNothingOwed: { en: "Nothing owed", si: "ගෙවිය යුතු කිසිවක් නැත", ta: "செலுத்த வேண்டியது இல்லை" },
  paymentsAwaitingInvoice: {
    en: "Delivery waiting for its invoice",
    si: "ඉන්වොයිසිය බලාපොරොත්තුවෙන් ඇති බෙදාහැරීම",
    ta: "விலைப்பட்டியலுக்காகக் காத்திருக்கும் விநியோகம்",
  },
  paymentsDueOn: { en: "due {date}", si: "ගෙවිය යුතු දිනය {date}", ta: "செலுத்த வேண்டிய நாள் {date}" },
  paymentsDaysLate: {
    en: { one: "{count} day late", other: "{count} days late" },
    si: { one: "දින {count}ක් ප්‍රමාදයි", other: "දින {count}ක් ප්‍රමාදයි" },
    ta: { one: "{count} நாள் தாமதம்", other: "{count} நாட்கள் தாமதம்" },
  },
  paymentsOverdue: { en: "Overdue", si: "ප්‍රමාද", ta: "தவணை கடந்தவை" },
  paymentsDueBy: { en: "Due by {date}", si: "{date} වන විට", ta: "{date} வரை" },
  paymentsLater: { en: "Later", si: "පසුව", ta: "பின்னர்" },
  paymentsCredits: {
    en: "Credits from supplier returns: {amount} not used yet",
    si: "සැපයුම්කරුවන්ට ආපසු දීම්වලින් ලැබූ බැර: {amount} තවමත් භාවිත කර නැත",
    ta: "வழங்குநர் திருப்பல்களிலிருந்து வரவு: {amount} இன்னும் பயன்படுத்தப்படவில்லை",
  },
  paymentsLoadProblem: {
    en: "Couldn't load what is owed.",
    si: "ගෙවිය යුතු දේ පූරණය කළ නොහැකි විය.",
    ta: "செலுத்த வேண்டியவற்றை ஏற்ற முடியவில்லை.",
  },
  paymentsNothingOwedNow: {
    en: "Nothing is owed to suppliers right now.",
    si: "දැනට සැපයුම්කරුවන්ට ගෙවිය යුතු කිසිවක් නැත.",
    ta: "இப்போது வழங்குநர்களுக்குச் செலுத்த வேண்டியது எதுவும் இல்லை.",
  },
  paymentsWebLink: {
    en: "Record a payment on the web",
    si: "වෙබ් අඩවියේ ගෙවීමක් සටහන් කරන්න",
    ta: "இணையத்தில் கட்டணத்தைப் பதிவு செய்",
  },

  // Cash by counter.
  cashToday: { en: "Today", si: "අද", ta: "இன்று" },
  cashYesterday: { en: "Yesterday", si: "ඊයේ", ta: "நேற்று" },
  cashFromTo: { en: "{from} to {to}", si: "{from} සිට {to} දක්වා", ta: "{from} முதல் {to} வரை" },
  cashSince: { en: "since {time}", si: "{time} සිට", ta: "{time} முதல்" },
  cashShouldHold: {
    en: "Should hold {amount} so far",
    si: "මේ දක්වා {amount} තිබිය යුතුයි",
    ta: "இதுவரை {amount} இருக்க வேண்டும்",
  },
  cashExpectedCounted: {
    en: "Expected {expected} · counted {counted}",
    si: "බලාපොරොත්තු වූ {expected} · ගණන් කළ {counted}",
    ta: "எதிர்பார்த்தது {expected} · எண்ணியது {counted}",
  },
  cashMatched: { en: "Matched", si: "ගැළපේ", ta: "பொருந்தியது" },
  cashStillOpen: { en: "Still open", si: "තවමත් විවෘතයි", ta: "இன்னும் திறந்துள்ளது" },
  cashNoShifts: { en: "No shifts that day", si: "එදින මුර නැත", ta: "அன்று ஷிப்ட் இல்லை" },
  cashShifts: {
    en: { one: "{count} shift", other: "{count} shifts" },
    si: { one: "මුර {count}", other: "මුර {count}" },
    ta: { one: "{count} ஷிப்ட்", other: "{count} ஷிப்டுகள்" },
  },
  cashOpenCount: { en: "{count} open", si: "{count}ක් විවෘතයි", ta: "{count} திறந்துள்ளன" },
  cashClosedByManager: {
    en: "closed by a manager",
    si: "කළමනාකරුවෙකු විසින් වසා ඇත",
    ta: "மேலாளரால் மூடப்பட்டது",
  },
  cashLoadProblem: {
    en: "Couldn't load the counters' cash.",
    si: "කවුන්ටරවල මුදල් පූරණය කළ නොහැකි විය.",
    ta: "கவுண்டர்களின் ரொக்கத்தை ஏற்ற முடியவில்லை.",
  },
  cashNoCounters: {
    en: "You can't see counters at this branch.",
    si: "මෙම ශාඛාවේ කවුන්ටර ඔබට බැලිය නොහැක.",
    ta: "இந்தக் கிளையின் கவுண்டர்களை நீங்கள் பார்க்க முடியாது.",
  },
  cashFootnote: {
    en: "Expected cash is opening cash plus cash taken, less change, cash refunds and paid-outs.",
    si:
      "බලාපොරොත්තු වන මුදල් යනු ආරම්භක මුදල් සහ ලැබූ මුදල්, ඉතිරි මුදල්, මුදල් ආපසු දීම් සහ " +
      "පිටතට ගෙවීම් අඩු කළ පසු ඉතිරි වන මුදලයි.",
    ta:
      "எதிர்பார்க்கும் ரொக்கம் என்பது தொடக்க ரொக்கமும் பெற்ற ரொக்கமும், மீதிச் சில்லறை, ரொக்கப் " +
      "பணம் திருப்பல்கள், வெளிக் கொடுப்பனவுகள் கழித்த பின் உள்ள தொகை.",
  },
  cashWebLink: {
    en: "Open Counters on the web",
    si: "වෙබ් අඩවියේ කවුන්ටර විවෘත කරන්න",
    ta: "இணையத்தில் கவுண்டர்களைத் திற",
  },

  // Team on shift.
  teamNobodySignedIn: { en: "Nobody signed in", si: "කිසිවෙකු පුරනය වී නැත", ta: "யாரும் உள்நுழையவில்லை" },
  teamPersonSince: { en: "{name} since {time}", si: "{time} සිට {name}", ta: "{time} முதல் {name}" },
  teamAtCounter: { en: "at {counter}", si: "{counter} හි", ta: "{counter} இல்" },
  teamDevicesSignedIn: {
    en: { one: "{count} device signed in", other: "{count} devices signed in" },
    si: { one: "උපාංග {count}ක පුරනය වී ඇත", other: "උපාංග {count}ක පුරනය වී ඇත" },
    ta: { one: "{count} சாதனத்தில் உள்நுழைந்துள்ளார்", other: "{count} சாதனங்களில் உள்நுழைந்துள்ளார்" },
  },
  teamSignOutAtCounter: {
    en: "Sign {name} out of every device? {counter} locks until someone signs in.",
    si: "{name} සියලු උපාංගවලින් වරන්නද? කෙනෙකු පුරනය වන තුරු {counter} අගුළු වැටේ.",
    ta: "{name} அவர்களை எல்லாச் சாதனங்களிலிருந்தும் வெளியேற்றவா? யாராவது உள்நுழையும் வரை {counter} பூட்டப்படும்.",
  },
  teamSignOutAnywhere: {
    en: "Sign {name} out of every device? They'll need to sign in again everywhere.",
    si: "{name} සියලු උපාංගවලින් වරන්නද? ඔවුන්ට සෑම තැනකම නැවත පුරනය වීමට සිදු වේ.",
    ta: "{name} அவர்களை எல்லாச் சாதனங்களிலிருந்தும் வெளியேற்றவா? அவர்கள் எல்லா இடங்களிலும் மீண்டும் உள்நுழைய வேண்டும்.",
  },
  teamInvited: { en: "invited {date}", si: "{date} ආරාධනා කළා", ta: "{date} அழைக்கப்பட்டது" },
  teamExpires: { en: "expires {date}", si: "{date} කල් ඉකුත් වේ", ta: "{date} காலாவதியாகும்" },
  teamSignedOut: {
    en: "{name} is signed out of every device.",
    si: "{name} සියලු උපාංගවලින් වරා ඇත.",
    ta: "{name} எல்லாச் சாதனங்களிலிருந்தும் வெளியேற்றப்பட்டார்.",
  },
  teamLoadProblem: {
    en: "Couldn't load the team.",
    si: "කණ්ඩායම පූරණය කළ නොහැකි විය.",
    ta: "குழுவை ஏற்ற முடியவில்லை.",
  },
  teamCantSee: {
    en: "You can't see the team at this branch.",
    si: "මෙම ශාඛාවේ කණ්ඩායම ඔබට බැලිය නොහැක.",
    ta: "இந்தக் கிளையின் குழுவை நீங்கள் பார்க்க முடியாது.",
  },
  teamWebLink: {
    en: "Invite people or change roles on the web",
    si: "වෙබ් අඩවියේ අය ආරාධනා කරන්න හෝ භූමිකා වෙනස් කරන්න",
    ta: "இணையத்தில் நபர்களை அழைக்கவும் அல்லது பங்குகளை மாற்றவும்",
  },
  teamSignOutProblem: {
    en: "Couldn't sign them out. Try again.",
    si: "ඔවුන්ව වරන්න නොහැකි විය. නැවත උත්සාහ කරන්න.",
    ta: "அவர்களை வெளியேற்ற முடியவில்லை. மீண்டும் முயலவும்.",
  },
  teamYesSignOut: { en: "Yes, sign out", si: "ඔව්, වරන්න", ta: "ஆம், வெளியேற்று" },
  teamSignOut: { en: "Sign out", si: "වරන්න", ta: "வெளியேற்று" },
  teamInvitedNotJoined: {
    en: "Invited, not joined yet",
    si: "ආරාධනා කළ, තවමත් එක් නොවූ",
    ta: "அழைக்கப்பட்டவர்கள், இன்னும் சேரவில்லை",
  },
});
