import { defineWords } from "../i18n/words";

/**
 * The owner area's two lookups: "Sales lookup" and "Loyalty lookup" (phone plan Phase 3 item 4
 * and Phase 4 item 5). Drafts in Sinhala and Tamil, to be checked by a reader of each before a
 * store release.
 */
export const ownerLookupWords = defineWords({
  // Sales lookup.
  salesHintEmpty: {
    en: "Type an invoice number, or a customer's phone number.",
    si: "ඉන්වොයිස් අංකයක් හෝ පාරිභෝගිකයෙකුගේ දුරකථන අංකයක් ටයිප් කරන්න.",
    ta: "விலைப்பட்டியல் எண் அல்லது வாடிக்கையாளரின் தொலைபேசி எண்ணைத் தட்டச்சு செய்யவும்.",
  },
  salesHintShort: {
    en: "Type at least 3 characters of the invoice number.",
    si: "ඉන්වොයිස් අංකයේ අවම වශයෙන් අක්ෂර 3ක් ටයිප් කරන්න.",
    ta: "விலைப்பட்டியல் எண்ணின் குறைந்தது 3 எழுத்துகளைத் தட்டச்சு செய்யவும்.",
  },
  salesHintPhone: {
    en: "Looking for this customer's sales.",
    si: "මෙම පාරිභෝගිකයාගේ විකුණුම් සොයමින්.",
    ta: "இந்த வாடிக்கையாளரின் விற்பனைகளைத் தேடுகிறது.",
  },
  salesStatusPaid: { en: "Paid", si: "ගෙවා ඇත", ta: "செலுத்தப்பட்டது" },
  salesStatusPartRefunded: {
    en: "Part refunded",
    si: "කොටසක් ආපසු දී ඇත",
    ta: "பகுதி பணம் திருப்பப்பட்டது",
  },
  salesStatusRefunded: { en: "Refunded", si: "මුදල් ආපසු දී ඇත", ta: "பணம் திருப்பப்பட்டது" },
  salesStatusVoided: { en: "Voided", si: "අවලංගු කර ඇත", ta: "செல்லாததாக்கப்பட்டது" },
  salesMethodCash: { en: "Cash", si: "මුදල්", ta: "ரொக்கம்" },
  salesMethodCard: { en: "Card", si: "කාඩ්පත", ta: "அட்டை" },
  salesMethodMobileWallet: { en: "Mobile wallet", si: "ජංගම පසුම්බිය", ta: "மொபைல் வாலட்" },
  salesMethodOnAccount: { en: "On account", si: "ණයට", ta: "கணக்கில்" },
  salesMethodPoints: { en: "Points", si: "ලකුණු", ta: "புள்ளிகள்" },
  salesMethodRefunded: {
    en: "{method} refunded {amount}",
    si: "{method} {amount} ආපසු දී ඇත",
    ta: "{method} {amount} திருப்பப்பட்டது",
  },
  salesSearchPlaceholder: {
    en: "Invoice number or customer phone",
    si: "ඉන්වොයිස් අංකය හෝ පාරිභෝගික දුරකථනය",
    ta: "விலைப்பட்டியல் எண் அல்லது வாடிக்கையாளர் தொலைபேசி",
  },
  salesLoadProblem: {
    en: "Couldn't search the sales.",
    si: "විකුණුම් සෙවිය නොහැකි විය.",
    ta: "விற்பனைகளைத் தேட முடியவில்லை.",
  },
  salesNoPhoneHits: {
    en: "No sales to a customer with that phone number.",
    si: "එම දුරකථන අංකය ඇති පාරිභෝගිකයෙකුට විකුණුම් නැත.",
    ta: "அந்தத் தொலைபேசி எண் உள்ள வாடிக்கையாளருக்கு விற்பனை இல்லை.",
  },
  salesNoInvoiceHits: {
    en: "No sale with that invoice number.",
    si: "එම ඉන්වොයිස් අංකය ඇති විකුණුමක් නැත.",
    ta: "அந்த விலைப்பட்டியல் எண்ணில் விற்பனை இல்லை.",
  },
  salesShowingNewest: {
    en: "Showing the newest {shown} of {total}.",
    si: "{total}න් අලුත්ම {shown} පෙන්වයි.",
    ta: "{total}-இல் புதிய {shown} காட்டப்படுகின்றன.",
  },
  salesLoadSaleProblem: {
    en: "Couldn't load this sale.",
    si: "මෙම විකුණුම පූරණය කළ නොහැකි විය.",
    ta: "இந்த விற்பனையை ஏற்ற முடியவில்லை.",
  },
  salesTotal: { en: "Total {amount}", si: "එකතුව {amount}", ta: "மொத்தம் {amount}" },
  salesRefund: {
    en: "Refund {number} · {amount}",
    si: "මුදල් ආපසු දීම {number} · {amount}",
    ta: "பணம் திருப்பல் {number} · {amount}",
  },
  salesSoldBy: { en: "Sold by {name}", si: "විකුණුවේ {name}", ta: "விற்றவர் {name}" },
  salesDispensedBy: { en: "dispensed by {name}", si: "ඖෂධ නිකුත් කළේ {name}", ta: "மருந்து வழங்கியவர் {name}" },
  salesWithPrescription: {
    en: "with a prescription",
    si: "බෙහෙත් වට්ටෝරුවක් සමඟ",
    ta: "மருந்துச் சீட்டுடன்",
  },

  // Loyalty lookup.
  loyaltyHintEmpty: {
    en: "Type a customer's phone number or name.",
    si: "පාරිභෝගිකයෙකුගේ දුරකථන අංකය හෝ නම ටයිප් කරන්න.",
    ta: "வாடிக்கையாளரின் தொலைபேசி எண் அல்லது பெயரைத் தட்டச்சு செய்யவும்.",
  },
  loyaltyHintPhone: {
    en: "Type at least 7 digits of the phone number.",
    si: "දුරකථන අංකයේ අවම වශයෙන් ඉලක්කම් 7ක් ටයිප් කරන්න.",
    ta: "தொலைபேசி எண்ணின் குறைந்தது 7 இலக்கங்களைத் தட்டச்சு செய்யவும்.",
  },
  loyaltyHintName: {
    en: "Type at least 2 letters of the name.",
    si: "නමේ අවම වශයෙන් අකුරු 2ක් ටයිප් කරන්න.",
    ta: "பெயரின் குறைந்தது 2 எழுத்துகளைத் தட்டச்சு செய்யவும்.",
  },
  loyaltyPoints: {
    en: { one: "{count} point", other: "{count} points" },
    si: { one: "ලකුණු {count}", other: "ලකුණු {count}" },
    ta: { one: "{count} புள்ளி", other: "{count} புள்ளிகள்" },
  },
  loyaltyPointsMinus: {
    en: { one: "−{count} point", other: "−{count} points" },
    si: { one: "ලකුණු −{count}", other: "ලකුණු −{count}" },
    ta: { one: "−{count} புள்ளி", other: "−{count} புள்ளிகள்" },
  },
  loyaltyFormerMember: { en: "Former member", si: "හිටපු සාමාජිකයා", ta: "முன்னாள் உறுப்பினர்" },
  loyaltyMember: { en: "Member", si: "සාමාජිකයා", ta: "உறுப்பினர்" },
  loyaltyTierPoints: {
    en: "{tier} · {points} (worth {amount})",
    si: "{tier} · {points} (වටිනාකම {amount})",
    ta: "{tier} · {points} (மதிப்பு {amount})",
  },
  loyaltyExpiring: {
    en: { one: "{count} point expires from {date}", other: "{count} points expire from {date}" },
    si: {
      one: "ලකුණු {count}ක් {date} සිට කල් ඉකුත් වේ",
      other: "ලකුණු {count}ක් {date} සිට කල් ඉකුත් වේ",
    },
    ta: {
      one: "{count} புள்ளி {date} முதல் காலாவதியாகும்",
      other: "{count} புள்ளிகள் {date} முதல் காலாவதியாகும்",
    },
  },
  loyaltyTopTier: { en: "On the top tier", si: "ඉහළම මට්ටමේ", ta: "உயர்ந்த நிலையில்" },
  loyaltyToTier: {
    en: "To {tier}: {amount} more spend",
    si: "{tier} වෙත: තවත් {amount} වියදම් කළ යුතුයි",
    ta: "{tier} நிலைக்கு: இன்னும் {amount} செலவு",
  },
  loyaltyToTierVisits: {
    en: {
      one: "To {tier}: {amount} more spend and {count} more visit",
      other: "To {tier}: {amount} more spend and {count} more visits",
    },
    si: {
      one: "{tier} වෙත: තවත් {amount} වියදම් සහ තවත් පැමිණීම් {count}ක්",
      other: "{tier} වෙත: තවත් {amount} වියදම් සහ තවත් පැමිණීම් {count}ක්",
    },
    ta: {
      one: "{tier} நிலைக்கு: இன்னும் {amount} செலவும் {count} வருகையும்",
      other: "{tier} நிலைக்கு: இன்னும் {amount} செலவும் {count} வருகைகளும்",
    },
  },
  loyaltyMemberSince: {
    en: "Member since {date}",
    si: "{date} සිට සාමාජිකයා",
    ta: "{date} முதல் உறுப்பினர்",
  },
  loyaltyJoinedAt: { en: "joined at {branch}", si: "{branch} හිදී එක් විය", ta: "{branch} இல் சேர்ந்தார்" },
  loyaltySpend: {
    en: {
      one: "Spent {amount} and {count} visit in the last 12 months",
      other: "Spent {amount} and {count} visits in the last 12 months",
    },
    si: {
      one: "පසුගිය මාස 12 තුළ {amount} වියදම් කර පැමිණීම් {count}ක්",
      other: "පසුගිය මාස 12 තුළ {amount} වියදම් කර පැමිණීම් {count}ක්",
    },
    ta: {
      one: "கடந்த 12 மாதங்களில் {amount} செலவு, {count} வருகை",
      other: "கடந்த 12 மாதங்களில் {amount} செலவு, {count} வருகைகள்",
    },
  },
  loyaltyNotMemberYet: {
    en: "Not a member yet. Signing up is done at the counter.",
    si: "තවමත් සාමාජිකයෙකු නොවේ. ලියාපදිංචි වීම කවුන්ටරයේදී කරයි.",
    ta: "இன்னும் உறுப்பினர் இல்லை. பதிவு கவுண்டரில் செய்யப்படும்.",
  },
  loyaltyNotMemberOff: {
    en: "Not a member. The rewards programme is off in Settings.",
    si: "සාමාජිකයෙකු නොවේ. ප්‍රතිලාභ වැඩසටහන සැකසුම්වල අක්‍රිය කර ඇත.",
    ta: "உறுப்பினர் இல்லை. வெகுமதித் திட்டம் அமைப்புகளில் நிறுத்தப்பட்டுள்ளது.",
  },
  loyaltyLeftOn: {
    en: "Left the rewards programme on {date}.",
    si: "{date} දින ප්‍රතිලාභ වැඩසටහනින් ඉවත් විය.",
    ta: "{date} அன்று வெகுமதித் திட்டத்திலிருந்து விலகினார்.",
  },
  loyaltyLeft: {
    en: "Left the rewards programme.",
    si: "ප්‍රතිලාභ වැඩසටහනින් ඉවත් විය.",
    ta: "வெகுமதித் திட்டத்திலிருந்து விலகினார்.",
  },
  loyaltyProgrammeOff: {
    en: "The rewards programme is off in Settings, so no points are earned or spent now.",
    si: "ප්‍රතිලාභ වැඩසටහන සැකසුම්වල අක්‍රිය කර ඇති නිසා, දැන් ලකුණු උපයන්නේවත් වියදම් කරන්නේවත් නැත.",
    ta: "வெகுமதித் திட்டம் அமைப்புகளில் நிறுத்தப்பட்டுள்ளதால், இப்போது புள்ளிகள் பெறப்படுவதுமில்லை, செலவிடப்படுவதுமில்லை.",
  },
  loyaltyKindEarn: { en: "Earned", si: "උපයා ගත්", ta: "பெற்றது" },
  loyaltyKindRedeem: { en: "Spent", si: "වියදම් කළ", ta: "செலவிட்டது" },
  loyaltyKindEarnReversal: {
    en: "Taken back by a refund",
    si: "මුදල් ආපසු දීමක් නිසා ආපසු ගත්",
    ta: "பணம் திருப்பலால் திரும்பப் பெறப்பட்டது",
  },
  loyaltyKindRedeemReversal: { en: "Given back", si: "ආපසු දුන්", ta: "திருப்பிக் கொடுக்கப்பட்டது" },
  loyaltyKindExpire: { en: "Expired", si: "කල් ඉකුත් විය", ta: "காலாவதியானது" },
  loyaltyKindAdjust: { en: "Adjusted", si: "සකස් කළ", ta: "சரிசெய்யப்பட்டது" },
  loyaltySearchPlaceholder: {
    en: "Customer phone or name",
    si: "පාරිභෝගික දුරකථනය හෝ නම",
    ta: "வாடிக்கையாளர் தொலைபேசி அல்லது பெயர்",
  },
  loyaltySearchProblem: {
    en: "Couldn't search the customers.",
    si: "පාරිභෝගිකයන් සෙවිය නොහැකි විය.",
    ta: "வாடிக்கையாளர்களைத் தேட முடியவில்லை.",
  },
  loyaltyNoPhoneHits: {
    en: "No customer with that phone number. Try it as it was saved, with or without spaces.",
    si: "එම දුරකථන අංකය ඇති පාරිභෝගිකයෙකු නැත. එය සුරැකූ ආකාරයටම, හිස්තැන් සහිතව හෝ රහිතව උත්සාහ කරන්න.",
    ta: "அந்தத் தொலைபேசி எண்ணுடன் வாடிக்கையாளர் இல்லை. சேமித்தபடியே, இடைவெளியுடனோ இல்லாமலோ முயலவும்.",
  },
  loyaltyNoNameHits: {
    en: "No customer with that name.",
    si: "එම නම ඇති පාරිභෝගිකයෙකු නැත.",
    ta: "அந்தப் பெயரில் வாடிக்கையாளர் இல்லை.",
  },
  loyaltyShowingFirst: {
    en: "Showing the first {count}. Type more of the name or number to narrow it.",
    si: "පළමු {count} පෙන්වයි. සෙවීම පටු කිරීමට නමේ හෝ අංකයේ තවත් කොටසක් ටයිප් කරන්න.",
    ta: "முதல் {count} காட்டப்படுகின்றன. தேடலைக் குறைக்க பெயர் அல்லது எண்ணை மேலும் தட்டச்சு செய்யவும்.",
  },
  loyaltyFootnote: {
    en: "Signing up, adjusting and spending points stay at the counter.",
    si: "ලියාපදිංචි වීම, ලකුණු සකස් කිරීම සහ වියදම් කිරීම කවුන්ටරයේදී පමණි.",
    ta: "பதிவு செய்தல், புள்ளிகளைச் சரிசெய்தல், செலவிடுதல் கவுண்டரில் மட்டுமே.",
  },
  loyaltyPhoneEnding: {
    en: "{name}, phone ending {digits}",
    si: "{name}, {digits}න් අවසන් වන දුරකථනය",
    ta: "{name}, {digits} இல் முடியும் தொலைபேசி",
  },
  loyaltyNoPhone: { en: "No phone saved", si: "දුරකථන අංකයක් සුරැකී නැත", ta: "தொலைபேசி எண் சேமிக்கப்படவில்லை" },
  loyaltyLoadProblem: {
    en: "Couldn't load this customer's points.",
    si: "මෙම පාරිභෝගිකයාගේ ලකුණු පූරණය කළ නොහැකි විය.",
    ta: "இந்த வாடிக்கையாளரின் புள்ளிகளை ஏற்ற முடியவில்லை.",
  },
  loyaltyRecentPoints: { en: "Recent points", si: "මෑත ලකුණු", ta: "சமீபத்திய புள்ளிகள்" },
  loyaltyHistoryProblem: {
    en: "Couldn't load the points history.",
    si: "ලකුණු ඉතිහාසය පූරණය කළ නොහැකි විය.",
    ta: "புள்ளி வரலாற்றை ஏற்ற முடியவில்லை.",
  },
  loyaltyNoPointsYet: {
    en: "No points earned or spent yet.",
    si: "තවමත් ලකුණු උපයා හෝ වියදම් කර නැත.",
    ta: "இன்னும் புள்ளிகள் பெறப்படவோ செலவிடப்படவோ இல்லை.",
  },
  loyaltyNewestOf: {
    en: "The newest {shown} of {total}.",
    si: "{total}න් අලුත්ම {shown}.",
    ta: "{total}-இல் புதிய {shown}.",
  },
  loyaltyHistoryWebLink: {
    en: "See the full history on the web",
    si: "සම්පූර්ණ ඉතිහාසය වෙබ් අඩවියේ බලන්න",
    ta: "முழு வரலாற்றையும் இணையத்தில் பார்க்கவும்",
  },
});
