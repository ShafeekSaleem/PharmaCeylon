import { defineWords } from "../i18n/words";

/**
 * The Today tab's words (phone plan Phase 4 item 1): the sales card, its chart and targets, Top 3
 * for you and the branch cards with their chips. Drafts in Sinhala and Tamil, to be checked by a
 * reader of each before a store release. Names, amounts and the Work list's own words come from
 * elsewhere.
 */
export const todayWords = defineWords({
  today: { en: "Today", si: "අද", ta: "இன்று" },
  thisMonth: { en: "This month", si: "මෙම මාසය", ta: "இந்த மாதம்" },

  // The sales card.
  loadFailed: {
    en: "Couldn't load today's figures.",
    si: "අද දින සංඛ්‍යා ලබා ගත නොහැකි විය.",
    ta: "இன்றைய புள்ளிவிவரங்களை ஏற்ற முடியவில்லை.",
  },
  salesToday: { en: "Sales today", si: "අද විකුණුම්", ta: "இன்றைய விற்பனை" },
  salesOn: { en: "Sales on {date}", si: "{date} විකුණුම්", ta: "{date} அன்று விற்பனை" },
  lastSevenDays: {
    en: "Last 7 days: {value}",
    si: "පසුගිය දින 7: {value}",
    ta: "கடந்த 7 நாட்கள்: {value}",
  },
  noSalesForRole: {
    en: "Your role doesn't show sales here.",
    si: "ඔබේ භූමිකාවට මෙහි විකුණුම් පෙන්වන්නේ නැත.",
    ta: "உங்கள் பங்கிற்கு இங்கே விற்பனை காட்டப்படாது.",
  },
  chartSpoken: {
    en: "Sales, last 7 days. Pick a day to see its sales.",
    si: "විකුණුම්, පසුගිය දින 7. දිනයක විකුණුම් බැලීමට එය තෝරන්න.",
    ta: "விற்பனை, கடந்த 7 நாட்கள். ஒரு நாளின் விற்பனையைப் பார்க்க அதைத் தேர்ந்தெடுக்கவும்.",
  },
  chartLoading: {
    en: "Loading the last 7 days",
    si: "පසුගිය දින 7 ලබා ගනිමින්",
    ta: "கடந்த 7 நாட்களை ஏற்றுகிறது",
  },
  averageSale: { en: "Average sale", si: "සාමාන්‍ය විකුණුම", ta: "சராசரி விற்பனை" },
  noSalesYet: { en: "No sales yet", si: "තවම විකුණුම් නැත", ta: "இன்னும் விற்பனை இல்லை" },
  countersOpen: { en: "Counters open", si: "විවෘත කවුන්ටර", ta: "திறந்த கவுண்டர்கள்" },
  openOfTotal: { en: "{open} of {total}", si: "{total}න් {open}", ta: "{total} இல் {open}" },
  notShown: { en: "Not shown", si: "පෙන්වන්නේ නැත", ta: "காட்டப்படவில்லை" },
  salesCount: {
    en: { one: "{count} sale", other: "{count} sales" },
    si: { one: "විකුණුම් {count}", other: "විකුණුම් {count}" },
    ta: { one: "{count} விற்பனை", other: "{count} விற்பனைகள்" },
  },
  branchesReporting: {
    en: {
      one: "{reporting} of {count} branch reporting",
      other: "{reporting} of {count} branches reporting",
    },
    si: {
      one: "ශාඛා {count}න් {reporting}ක දත්ත ලැබී ඇත",
      other: "ශාඛා {count}න් {reporting}ක දත්ත ලැබී ඇත",
    },
    ta: {
      one: "{count} கிளையில் {reporting} தரவு அனுப்பியது",
      other: "{count} கிளைகளில் {reporting} தரவு அனுப்பியுள்ளன",
    },
  },

  // The 7-day change beside "Sales today".
  sameAsWeekBefore: {
    en: "Same as the week before",
    si: "පෙර සතියට සමානයි",
    ta: "முந்தைய வாரத்தைப் போலவே",
  },
  upOnWeekBefore: {
    en: "Up {percent}% on the week before",
    si: "පෙර සතියට වඩා {percent}% ඉහළයි",
    ta: "முந்தைய வாரத்தை விட {percent}% அதிகம்",
  },
  downOnWeekBefore: {
    en: "Down {percent}% on the week before",
    si: "පෙර සතියට වඩා {percent}% අඩුයි",
    ta: "முந்தைய வாரத்தை விட {percent}% குறைவு",
  },
  sameAsLastWeek: {
    en: "Same as last week",
    si: "පසුගිය සතියට සමානයි",
    ta: "கடந்த வாரத்தைப் போலவே",
  },
  vsLastWeek: {
    en: "{percent}% vs last week",
    si: "පසුගිය සතියට වඩා {percent}%",
    ta: "கடந்த வாரத்தை விட {percent}%",
  },

  // Target bars.
  targetBranches: {
    en: "{counted} of {total} branches",
    si: "ශාඛා {total}න් {counted}",
    ta: "{total} கிளைகளில் {counted}",
  },
  targetOf: {
    en: "{percent}% of {target}",
    si: "{target}න් {percent}%",
    ta: "{target} இல் {percent}%",
  },
  targetReached: { en: "Target reached", si: "ඉලක්කය සපුරා ඇත", ta: "இலக்கு எட்டப்பட்டது" },
  targetReachedLine: {
    en: "Target reached · {line}",
    si: "ඉලක්කය සපුරා ඇත · {line}",
    ta: "இலக்கு எட்டப்பட்டது · {line}",
  },
  targetSpoken: {
    en: "{label} target{where}: {state}{sold} of {target}, {percent}%",
    si: "{label} ඉලක්කය{where}: {state}{target}න් {sold}, {percent}%",
    ta: "{label} இலக்கு{where}: {state}{target} இல் {sold}, {percent}%",
  },

  // Top 3 for you.
  topTitle: { en: "Top 3 for you", si: "ඔබට වැදගත්ම 3", ta: "உங்களுக்கான முதல் 3" },
  nothingNeedsYou: {
    en: "Nothing needs you right now.",
    si: "දැනට ඔබේ අවධානය අවශ්‍ය කිසිවක් නැත.",
    ta: "இப்போது உங்கள் கவனம் தேவைப்படும் எதுவும் இல்லை.",
  },
  openCount: {
    en: { one: "{count} open", other: "{count} open" },
    si: { one: "ඉතිරි {count}", other: "ඉතිරි {count}" },
    ta: { one: "நிலுவையில் {count}", other: "நிலுவையில் {count}" },
  },
  doneToday: { en: "{count} done today", si: "අද නිම කළ {count}", ta: "இன்று முடிந்தவை {count}" },
  seeAllWork: {
    en: "See all work · {footer}",
    si: "සියලු වැඩ බලන්න · {footer}",
    ta: "எல்லா பணிகளும் · {footer}",
  },
  seeAllWorkSpoken: {
    en: "See all work. {footer}",
    si: "සියලු වැඩ බලන්න. {footer}",
    ta: "எல்லா பணிகளையும் பார்க்கவும். {footer}",
  },

  // The branch cards.
  branches: { en: "Branches", si: "ශාඛා", ta: "கிளைகள்" },
  thisBranch: { en: "This branch", si: "මෙම ශාඛාව", ta: "இந்தக் கிளை" },
  notLoadedYet: { en: "Not loaded yet.", si: "තවම ලබා ගෙන නැත.", ta: "இன்னும் ஏற்றப்படவில்லை." },
  countersOpenOf: {
    en: "{open} of {total} counters open",
    si: "කවුන්ටර {total}න් {open}ක් විවෘතයි",
    ta: "{total} கவுண்டர்களில் {open} திறந்துள்ளன",
  },
  dailyTasks: {
    en: { one: "{count} daily task", other: "{count} daily tasks" },
    si: { one: "දෛනික කාර්ය {count}", other: "දෛනික කාර්ය {count}" },
    ta: { one: "{count} தினசரி பணி", other: "{count} தினசரி பணிகள்" },
  },
  shareOfSales: {
    en: "{percent}% of sales",
    si: "විකුණුම්වලින් {percent}%",
    ta: "விற்பனையில் {percent}%",
  },
  someFiguresFailed: {
    en: "Some figures couldn't load. Pull down to try again.",
    si: "සමහර සංඛ්‍යා ලබා ගත නොහැකි විය. නැවත උත්සාහ කිරීමට පහළට අදින්න.",
    ta: "சில புள்ளிவிவரங்களை ஏற்ற முடியவில்லை. மீண்டும் முயல கீழே இழுக்கவும்.",
  },

  // The chips under a branch.
  counterOffline: {
    en: "{counter} offline · {duration}",
    si: "{counter} සම්බන්ධතාවය නැත · {duration}",
    ta: "{counter} இணைப்பு இல்லை · {duration}",
  },
  lowStock: {
    en: { one: "Low stock · {count} item", other: "Low stock · {count} items" },
    si: { one: "තොග අඩුයි · අයිතම {count}", other: "තොග අඩුයි · අයිතම {count}" },
    ta: { one: "இருப்பு குறைவு · {count} பொருள்", other: "இருப்பு குறைவு · {count} பொருட்கள்" },
  },
  tasksOverdue: {
    en: { one: "{count} task overdue", other: "{count} tasks overdue" },
    si: { one: "කාර්ය {count}ක් ප්‍රමාදයි", other: "කාර්ය {count}ක් ප්‍රමාදයි" },
    ta: { one: "{count} பணி தாமதம்", other: "{count} பணிகள் தாமதம்" },
  },
  dailyWork: { en: "Daily work", si: "දෛනික වැඩ", ta: "தினசரி பணிகள்" },
  countersOnWeb: {
    en: "Counters on the web",
    si: "වෙබ් අඩවියේ කවුන්ටර",
    ta: "வலைத்தளத்தில் கவுண்டர்கள்",
  },
  issueSpoken: {
    en: "{issue} at {branch}. Open {where}",
    si: "{branch} හි {issue}. {where} විවෘත කරන්න",
    ta: "{branch} இல் {issue}. {where} திறக்கவும்",
  },

  webFootnote: {
    en: "Reports, stock and settings open in the web back office.",
    si: "වාර්තා, තොග සහ සැකසුම් වෙබ් බැක් ඔෆිස් එකේ විවෘත වේ.",
    ta: "அறிக்கைகள், இருப்பு மற்றும் அமைப்புகள் வலை பின் அலுவலகத்தில் திறக்கும்.",
  },
});
