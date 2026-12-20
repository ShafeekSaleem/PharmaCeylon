import { defineWords } from "../i18n/words";

/**
 * The owner area's planning screens: "Monthly targets", "Expiry money at risk", the weekly
 * report and "Approval cover" (phone plan Phase 3 items 5 and 6, Phase 4 item 3). Drafts in
 * Sinhala and Tamil, to be checked by a reader of each before a store release.
 */
export const ownerPlansWords = defineWords({
  // Monthly targets.
  targetsNoTargetSet: {
    en: "{amount} · no target set",
    si: "{amount} · ඉලක්කයක් සකසා නැත",
    ta: "{amount} · இலக்கு அமைக்கப்படவில்லை",
  },
  targetsProgress: {
    en: "{sales} of {target} · {percent}%",
    si: "{target}න් {sales} · {percent}%",
    ta: "{target}-இல் {sales} · {percent}%",
  },
  targetsReached: { en: "Target reached", si: "ඉලක්කය සපුරා ඇත", ta: "இலக்கு எட்டப்பட்டது" },
  targetsPace: {
    en: {
      one: "{amount} a day for the last {count} day to reach it",
      other: "{amount} a day for the last {count} days to reach it",
    },
    si: {
      one: "ඉලක්කය සපුරා ගැනීමට අවසන් දින {count} තුළ දිනකට {amount}",
      other: "ඉලක්කය සපුරා ගැනීමට අවසන් දින {count} තුළ දිනකට {amount}",
    },
    ta: {
      one: "இலக்கை எட்ட கடைசி {count} நாளில் நாளொன்றுக்கு {amount}",
      other: "இலக்கை எட்ட கடைசி {count} நாட்களில் நாளொன்றுக்கு {amount}",
    },
  },
  targetsLoadProblem: {
    en: "Couldn't load the targets.",
    si: "ඉලක්ක පූරණය කළ නොහැකි විය.",
    ta: "இலக்குகளை ஏற்ற முடியவில்லை.",
  },
  targetsCantSee: {
    en: "You can't see sales at this branch.",
    si: "මෙම ශාඛාවේ විකුණුම් ඔබට බැලිය නොහැක.",
    ta: "இந்தக் கிளையின் விற்பனையை நீங்கள் பார்க்க முடியாது.",
  },
  targetsSoFar: { en: "{month} so far", si: "{month} මේ දක්වා", ta: "{month} இதுவரை" },
  targetsNoTargetYet: { en: "No target yet", si: "තවමත් ඉලක්කයක් නැත", ta: "இன்னும் இலக்கு இல்லை" },
  targetsTarget: { en: "Target {amount}", si: "ඉලක්කය {amount}", ta: "இலக்கு {amount}" },
  targetsSet: {
    en: "Set {month} target",
    si: "{month} ඉලක්කය සකසන්න",
    ta: "{month} இலக்கை அமை",
  },
  targetsChange: {
    en: "Change {month} target",
    si: "{month} ඉලක්කය වෙනස් කරන්න",
    ta: "{month} இலக்கை மாற்று",
  },
  targetsAmountPlaceholder: { en: "Amount in LKR", si: "LKR වලින් මුදල", ta: "LKR இல் தொகை" },
  targetsAmountLabel: {
    en: "{month} sales target in LKR",
    si: "LKR වලින් {month} විකුණුම් ඉලක්කය",
    ta: "LKR இல் {month} விற்பனை இலக்கு",
  },
  targetsTypeAmount: {
    en: "Type an amount, like 1,200,000.",
    si: "1,200,000 වැනි මුදලක් ටයිප් කරන්න.",
    ta: "1,200,000 போன்ற தொகையைத் தட்டச்சு செய்யவும்.",
  },
  targetsSaveProblem: {
    en: "Couldn't save the target. Try again.",
    si: "ඉලක්කය සුරැකිය නොහැකි විය. නැවත උත්සාහ කරන්න.",
    ta: "இலக்கைச் சேமிக்க முடியவில்லை. மீண்டும் முயலவும்.",
  },
  targetsSaveAmount: { en: "Save {amount}", si: "{amount} සුරකින්න", ta: "{amount} சேமி" },
  targetsSave: { en: "Save", si: "සුරකින්න", ta: "சேமி" },

  // Expiry money at risk.
  expiryWithin30: { en: "Within 30 days", si: "දින 30 ඇතුළත", ta: "30 நாட்களுக்குள்" },
  expiry31to60: { en: "31 to 60 days", si: "දින 31 සිට 60 දක්වා", ta: "31 முதல் 60 நாட்கள்" },
  expiry61to90: { en: "61 to 90 days", si: "දින 61 සිට 90 දක්වා", ta: "61 முதல் 90 நாட்கள்" },
  expiryNothing: { en: "Nothing", si: "කිසිවක් නැත", ta: "எதுவும் இல்லை" },
  expiryBatches: {
    en: { one: "{count} batch", other: "{count} batches" },
    si: { one: "කාණ්ඩ {count}", other: "කාණ්ඩ {count}" },
    ta: { one: "{count} தொகுதி", other: "{count} தொகுதிகள்" },
  },
  expiryCost: { en: "(cost {amount})", si: "(පිරිවැය {amount})", ta: "(அடக்கவிலை {amount})" },
  expiryLoadProblem: {
    en: "Couldn't load stock expiring soon.",
    si: "ඉක්මනින් කල් ඉකුත් වන තොග පූරණය කළ නොහැකි විය.",
    ta: "விரைவில் காலாவதியாகும் இருப்பை ஏற்ற முடியவில்லை.",
  },
  expiryCantSee: {
    en: "You can't see stock at this branch.",
    si: "මෙම ශාඛාවේ තොග ඔබට බැලිය නොහැක.",
    ta: "இந்தக் கிளையின் இருப்பை நீங்கள் பார்க்க முடியாது.",
  },
  expiryFootnote: {
    en:
      "Valued at selling price, with cost where you can see costs. Batches waiting for a real " +
      "expiry date are not counted.",
    si:
      "විකුණුම් මිලට අගය කර ඇත, ඔබට පිරිවැය බැලිය හැකි තැන්වල පිරිවැය සමඟ. සැබෑ කල් ඉකුත් " +
      "දිනයක් බලාපොරොත්තුවෙන් ඇති කාණ්ඩ ගණන් කර නැත.",
    ta:
      "விற்பனை விலையில் மதிப்பிடப்பட்டுள்ளது, அடக்கவிலையைப் பார்க்க முடிந்த இடங்களில் அதனுடன். " +
      "உண்மையான காலாவதி தேதிக்காகக் காத்திருக்கும் தொகுதிகள் கணக்கிடப்படவில்லை.",
  },
  expiryIn90Days: {
    en: "{amount} expiring in 90 days",
    si: "දින 90 තුළ {amount} කල් ඉකුත් වේ",
    ta: "90 நாட்களில் {amount} காலாவதியாகும்",
  },
  expiryAlreadyExpired: {
    en: "Already expired, still on hand",
    si: "දැනටමත් කල් ඉකුත් වී, තවමත් තොගයේ ඇත",
    ta: "ஏற்கனவே காலாவதியானது, இன்னும் கையிருப்பில்",
  },
  expiryOpenPlan: {
    en: "Open expiry plan",
    si: "කල් ඉකුත්වීමේ සැලැස්ම විවෘත කරන්න",
    ta: "காலாவதித் திட்டத்தைத் திற",
  },

  // Weekly report.
  weeklySameAsBefore: {
    en: "Same as the week before",
    si: "පෙර සතියට සමානයි",
    ta: "முந்தைய வாரத்துக்குச் சமம்",
  },
  weeklyUpOnBefore: {
    en: "Up {percent}% on the week before",
    si: "පෙර සතියට වඩා {percent}% වැඩියි",
    ta: "முந்தைய வாரத்தை விட {percent}% அதிகம்",
  },
  weeklyDownOnBefore: {
    en: "Down {percent}% on the week before",
    si: "පෙර සතියට වඩා {percent}% අඩුයි",
    ta: "முந்தைய வாரத்தை விட {percent}% குறைவு",
  },
  weeklyMargin: { en: "Margin {amount}", si: "ලාභ ආන්තිකය {amount}", ta: "இலாப வரம்பு {amount}" },
  weeklyOnHand: { en: "{count} on hand", si: "තොගයේ {count}", ta: "கையிருப்பு {count}" },
  weeklyLastSold: { en: "last sold {date}", si: "අවසන් වරට විකුණුවේ {date}", ta: "கடைசியாக விற்றது {date}" },
  weeklyNeverSold: { en: "never sold here", si: "මෙහි කිසි දිනක විකුණා නැත", ta: "இங்கு ஒருபோதும் விற்கப்படவில்லை" },
  weeklySlowNote: {
    en: "No sale in the 4 weeks to {date}",
    si: "{date} දක්වා සති 4 තුළ විකුණුමක් නැත",
    ta: "{date} வரையான 4 வாரங்களில் விற்பனை இல்லை",
  },
  weeklyLoadProblem: {
    en: "Couldn't load the weekly report.",
    si: "සතිපතා වාර්තාව පූරණය කළ නොහැකි විය.",
    ta: "வாராந்த அறிக்கையை ஏற்ற முடியவில்லை.",
  },
  weeklyCantSee: {
    en: "You can't see reports at this branch.",
    si: "මෙම ශාඛාවේ වාර්තා ඔබට බැලිය නොහැක.",
    ta: "இந்தக் கிளையின் அறிக்கைகளை நீங்கள் பார்க்க முடியாது.",
  },
  weeklyFootnote: {
    en: "Sales are after refunds, as Today counts them. Margin is shown where you can see costs.",
    si:
      "අද පිටුවේ මෙන්ම, විකුණුම් ගණන් කර ඇත්තේ මුදල් ආපසු දීම් අඩු කළ පසුවයි. ලාභ ආන්තිකය " +
      "පෙන්වන්නේ ඔබට පිරිවැය බැලිය හැකි තැන්වල පමණි.",
    ta:
      "இன்று பக்கத்தைப் போலவே, பணம் திருப்பல்களைக் கழித்த பின்பே விற்பனை கணக்கிடப்படுகிறது. " +
      "அடக்கவிலையைப் பார்க்க முடிந்த இடங்களில் மட்டுமே இலாப வரம்பு காட்டப்படுகிறது.",
  },
  weeklyThisWeekSoFar: { en: "This week so far", si: "මේ සතිය මේ දක්වා", ta: "இந்த வாரம் இதுவரை" },
  weeklyPrevious: { en: "Previous week", si: "පෙර සතිය", ta: "முந்தைய வாரம்" },
  weeklyNext: { en: "Next week", si: "ඊළඟ සතිය", ta: "அடுத்த வாரம்" },
  weeklyTopSellers: { en: "Top sellers", si: "වැඩියෙන්ම විකිණෙන", ta: "அதிகம் விற்பவை" },
  weeklyNoSales: {
    en: "No sales in this week.",
    si: "මෙම සතියේ විකුණුම් නැත.",
    ta: "இந்த வாரத்தில் விற்பனை இல்லை.",
  },
  weeklySlowMovers: { en: "Slow movers", si: "සෙමින් විකිණෙන", ta: "மெதுவாக விற்பவை" },
  weeklyAllSold: {
    en: "Everything on hand has sold in that time.",
    si: "එම කාලය තුළ තොගයේ ඇති සියල්ල විකිණී ඇත.",
    ta: "அந்தக் காலத்தில் கையிருப்பில் உள்ள அனைத்தும் விற்றுள்ளன.",
  },

  // Approval cover.
  coverDays: {
    en: { one: "{count} day", other: "{count} days" },
    si: { one: "දින {count}", other: "දින {count}" },
    ta: { one: "{count} நாள்", other: "{count} நாட்கள்" },
  },
  coverYouCover: {
    en: "You cover {name}'s approvals",
    si: "ඔබ {name}ගේ අනුමැති භාරව සිටී",
    ta: "நீங்கள் {name} அவர்களின் அனுமதிகளைப் பொறுப்பேற்கிறீர்கள்",
  },
  coverCoversYours: {
    en: "{name} covers your approvals",
    si: "{name} ඔබේ අනුමැති භාරව සිටී",
    ta: "{name} உங்கள் அனுமதிகளைப் பொறுப்பேற்கிறார்",
  },
  coverRunning: { en: "Running now", si: "දැන් ක්‍රියාත්මකයි", ta: "இப்போது நடைமுறையில்" },
  coverUpcoming: { en: "Starts soon", si: "ළඟදීම ආරම්භ වේ", ta: "விரைவில் தொடங்கும்" },
  coverEndedEarly: { en: "Ended early", si: "කලින් අවසන් කළා", ta: "முன்கூட்டியே முடிந்தது" },
  coverEnded: { en: "Ended", si: "අවසන් විය", ta: "முடிந்தது" },
  coverSummary: {
    en: "{name} can approve at {branches} from {start} to {end}, including requests they raised themselves.",
    si:
      "{start} සිට {end} දක්වා {branches} හි {name}ට අනුමත කළ හැක, ඔවුන් විසින්ම ඉදිරිපත් කළ " +
      "ඉල්ලීම් ද ඇතුළුව.",
    ta:
      "{start} முதல் {end} வரை {branches} இல் {name} அனுமதி வழங்கலாம், அவர்களே எழுப்பிய " +
      "கோரிக்கைகள் உட்பட.",
  },
  coverLoadProblem: {
    en: "Couldn't load approval cover.",
    si: "අනුමැති භාරදීම පූරණය කළ නොහැකි විය.",
    ta: "அனுமதி ஒப்படைப்பை ஏற்ற முடியவில்லை.",
  },
  coverOwnersOnly: {
    en: "Only owners can hand over approvals, to a manager of each branch.",
    si: "අනුමැති භාර දිය හැක්කේ හිමිකරුවන්ට පමණි, එක් එක් ශාඛාවේ කළමනාකරුවෙකුට.",
    ta: "உரிமையாளர்கள் மட்டுமே ஒவ்வொரு கிளையின் மேலாளரிடமும் அனுமதிகளை ஒப்படைக்க முடியும்.",
  },
  coverEarlier: { en: "Earlier", si: "කලින්", ta: "முன்னர்" },
  coverEndQuestion: {
    en: "End {name}'s cover now? Your approvals come back to you at once.",
    si: "{name}ගේ භාරය දැන් අවසන් කරන්නද? ඔබේ අනුමැති වහාම ඔබට නැවත ලැබේ.",
    ta: "{name} அவர்களின் பொறுப்பை இப்போது முடிக்கவா? உங்கள் அனுமதிகள் உடனே உங்களிடம் திரும்பும்.",
  },
  coverEndProblem: {
    en: "Couldn't end the cover. Try again.",
    si: "භාරය අවසන් කළ නොහැකි විය. නැවත උත්සාහ කරන්න.",
    ta: "பொறுப்பை முடிக்க முடியவில்லை. மீண்டும் முயலவும்.",
  },
  coverYesEnd: { en: "Yes, end cover", si: "ඔව්, භාරය අවසන් කරන්න", ta: "ஆம், பொறுப்பை முடி" },
  coverEndNow: { en: "End cover now", si: "දැන් භාරය අවසන් කරන්න", ta: "இப்போது பொறுப்பை முடி" },
  coverHandOverTitle: {
    en: "Hand over your approvals",
    si: "ඔබේ අනුමැති භාර දෙන්න",
    ta: "உங்கள் அனுமதிகளை ஒப்படையுங்கள்",
  },
  coverHandOverNote: {
    en:
      "Pick a manager. They can approve at the branches they manage, including requests they " +
      "raised themselves, until the last day.",
    si:
      "කළමනාකරුවෙකු තෝරන්න. අවසන් දිනය දක්වා ඔවුන් කළමනාකරණය කරන ශාඛාවල, ඔවුන් විසින්ම " +
      "ඉදිරිපත් කළ ඉල්ලීම් ද ඇතුළුව, අනුමත කළ හැක.",
    ta:
      "ஒரு மேலாளரைத் தேர்ந்தெடுக்கவும். கடைசி நாள் வரை அவர்கள் நிர்வகிக்கும் கிளைகளில், அவர்களே " +
      "எழுப்பிய கோரிக்கைகள் உட்பட, அனுமதி வழங்கலாம்.",
  },
  coverAtBranch: { en: "Cover at {branch}", si: "{branch} හි භාරය", ta: "{branch} இல் பொறுப்பு" },
  coverFirstDay: { en: "First day", si: "පළමු දිනය", ta: "முதல் நாள்" },
  coverLastDay: { en: "Last day", si: "අවසන් දිනය", ta: "கடைசி நாள்" },
  coverReasonPlaceholder: {
    en: "Why (optional), like Travelling to Colombo",
    si: "හේතුව (අවශ්‍ය නම්), උදා. කොළඹ යනවා",
    ta: "காரணம் (விருப்பமானால்), எ.கா. கொழும்புக்குப் பயணம்",
  },
  coverReasonLabel: { en: "Why, optional", si: "හේතුව, අවශ්‍ය නම්", ta: "காரணம், விருப்பமானால்" },
  coverPickBranch: {
    en: "Pick at least one branch.",
    si: "අවම වශයෙන් එක් ශාඛාවක් තෝරන්න.",
    ta: "குறைந்தது ஒரு கிளையைத் தேர்ந்தெடுக்கவும்.",
  },
  coverHandOverProblem: {
    en: "Couldn't hand over your approvals. Try again.",
    si: "ඔබේ අනුමැති භාර දිය නොහැකි විය. නැවත උත්සාහ කරන්න.",
    ta: "உங்கள் அனுமதிகளை ஒப்படைக்க முடியவில்லை. மீண்டும் முயலவும்.",
  },
  coverHandOverTo: {
    en: "Hand over to {name}",
    si: "{name}ට භාර දෙන්න",
    ta: "{name} அவர்களிடம் ஒப்படை",
  },
  coverDayEarlier: {
    en: "{label} one day earlier",
    si: "{label} දිනකින් කලින්",
    ta: "{label} ஒரு நாள் முன்னதாக",
  },
  coverDayLater: {
    en: "{label} one day later",
    si: "{label} දිනකින් පසුව",
    ta: "{label} ஒரு நாள் பின்னர்",
  },
});
