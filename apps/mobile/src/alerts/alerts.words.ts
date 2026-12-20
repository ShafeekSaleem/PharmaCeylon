import { defineWords } from "../i18n/words";

/**
 * The Alerts tab's words (phone plan Phase 4 item 1): its chips, empty lists, the push switch and
 * the buttons on an opened alert. Drafts in Sinhala and Tamil, to be checked by a reader of each
 * before a store release. An alert's headline, summary and full text come from the server and
 * stay English.
 */
export const alertsWords = defineWords({
  chipAll: { en: "All", si: "සියල්ල", ta: "அனைத்தும்" },
  chipUnread: { en: "Unread", si: "නොකියවූ", ta: "படிக்காதவை" },
  chipSnoozed: { en: "Snoozed", si: "කල් දැමූ", ta: "ஒத்திவைத்தவை" },
  chipArchived: { en: "Archived", si: "සංරක්ෂිත", ta: "காப்பகத்தில்" },

  emptyAll: { en: "No alerts.", si: "දැනුම්දීම් නැත.", ta: "அறிவிப்புகள் இல்லை." },
  emptyUnread: {
    en: "You have read everything.",
    si: "ඔබ සියල්ල කියවා ඇත.",
    ta: "நீங்கள் அனைத்தையும் படித்துவிட்டீர்கள்.",
  },
  emptySnoozed: {
    en: "Nothing snoozed.",
    si: "කල් දැමූ කිසිවක් නැත.",
    ta: "ஒத்திவைத்தது எதுவும் இல்லை.",
  },
  emptyArchived: {
    en: "Nothing archived yet.",
    si: "තවම සංරක්ෂණය කළ කිසිවක් නැත.",
    ta: "இன்னும் எதுவும் காப்பகத்தில் இல்லை.",
  },

  today: { en: "Today", si: "අද", ta: "இன்று" },
  yesterday: { en: "Yesterday", si: "ඊයේ", ta: "நேற்று" },

  // The push switch at the top, and the line under it when push alerts can't reach this phone.
  pushLabel: {
    en: "Push alerts on this phone",
    si: "මෙම දුරකථනයේ පුෂ් දැනුම්දීම්",
    ta: "இந்த ஃபோனில் புஷ் அறிவிப்புகள்",
  },
  pushOff: {
    en: "Off for every phone you sign in on. Your alerts still show here.",
    si: "ඔබ පුරනය වන සෑම දුරකථනයකම අක්‍රියයි. ඔබේ දැනුම්දීම් තවමත් මෙහි පෙන්වයි.",
    ta: "நீங்கள் உள்நுழையும் எல்லா ஃபோன்களிலும் முடக்கப்பட்டுள்ளது. உங்கள் அறிவிப்புகள் இங்கே தொடர்ந்து தெரியும்.",
  },
  pushBlocked: {
    en: "Notifications are off for PharmaCeylon in your phone's settings. Turn them on there.",
    si: "ඔබේ දුරකථනයේ සැකසුම්වල PharmaCeylon සඳහා දැනුම්දීම් අක්‍රියයි. ඒවා එහි සක්‍රිය කරන්න.",
    ta: "உங்கள் ஃபோன் அமைப்புகளில் PharmaCeylon அறிவிப்புகள் முடக்கப்பட்டுள்ளன. அங்கே அவற்றை இயக்கவும்.",
  },
  pushNotBuilt: {
    en: "This copy of the app can't get push alerts. The next build from the cloud can.",
    si: "යෙදුමේ මෙම පිටපතට පුෂ් දැනුම්දීම් ලැබිය නොහැක. Cloud එකෙන් එන ඊළඟ පිටපතට හැකි වේ.",
    ta: "இந்த ஆப் பதிப்பால் புஷ் அறிவிப்புகளைப் பெற முடியாது. கிளவுடில் இருந்து வரும் அடுத்த பதிப்பால் முடியும்.",
  },
  pushUnsupported: {
    en: "Push alerts come to Android phones for now.",
    si: "දැනට පුෂ් දැනුම්දීම් ලැබෙන්නේ Android දුරකථනවලට පමණි.",
    ta: "தற்போது புஷ் அறிவிப்புகள் Android ஃபோன்களுக்கு மட்டுமே வரும்.",
  },
  pushFailed: {
    en: "This phone couldn't sign up for push alerts. It tries again next time you open the app.",
    si: "මෙම දුරකථනය පුෂ් දැනුම්දීම් සඳහා ලියාපදිංචි කළ නොහැකි විය. ඊළඟ වතාවේ යෙදුම විවෘත කරන විට නැවත උත්සාහ කරයි.",
    ta: "இந்த ஃபோனை புஷ் அறிவிப்புகளுக்குப் பதிவு செய்ய முடியவில்லை. அடுத்த முறை ஆப்பைத் திறக்கும்போது மீண்டும் முயலும்.",
  },

  // The list.
  markAllRead: {
    en: "Mark all read",
    si: "සියල්ල කියවූ ලෙස සලකුණු කරන්න",
    ta: "அனைத்தையும் படித்ததாகக் குறி",
  },
  loadFailed: {
    en: "Couldn't load your alerts.",
    si: "ඔබේ දැනුම්දීම් ලබා ගත නොහැකි විය.",
    ta: "உங்கள் அறிவிப்புகளை ஏற்ற முடியவில்லை.",
  },
  didntWork: { en: "That didn't work.", si: "එය සාර්ථක වූයේ නැත.", ta: "அது வேலை செய்யவில்லை." },
  showOlder: {
    en: "Show older alerts ({count} more)",
    si: "පැරණි දැනුම්දීම් පෙන්වන්න (තව {count})",
    ta: "பழைய அறிவிப்புகளைக் காட்டு (மேலும் {count})",
  },
  footnote: {
    en: "Tap an alert to open it, or swipe right to snooze and left to archive. Push alerts on your lock screen leave out amounts and names.",
    si: "දැනුම්දීමක් විවෘත කිරීමට එය තට්ටු කරන්න, නැතහොත් කල් දැමීමට දකුණට සහ සංරක්ෂණය කිරීමට වමට ස්වයිප් කරන්න. අගුළු තිරයේ පුෂ් දැනුම්දීම්වල මුදල් සහ නම් නොපෙන්වයි.",
    ta: "ஒரு அறிவிப்பைத் திறக்க அதைத் தட்டவும், அல்லது ஒத்திவைக்க வலப்புறமும் காப்பகப்படுத்த இடப்புறமும் ஸ்வைப் செய்யவும். பூட்டுத் திரையில் வரும் புஷ் அறிவிப்புகளில் தொகைகளும் பெயர்களும் இருக்காது.",
  },
  unread: { en: "Unread.", si: "නොකියවූ.", ta: "படிக்கவில்லை." },

  // The buttons on an opened alert, and the swipes.
  reviewAndDecide: {
    en: "Review and decide",
    si: "සමාලෝචනය කර තීරණය කරන්න",
    ta: "பார்த்து முடிவு செய்",
  },
  openSummary: { en: "Open summary", si: "සාරාංශය විවෘත කරන්න", ta: "சுருக்கத்தைத் திற" },
  open: { en: "Open", si: "විවෘත කරන්න", ta: "திற" },
  snooze: { en: "Snooze 1 h", si: "පැය 1කට කල් දමන්න", ta: "1 மணி நேரம் ஒத்திவை" },
  archive: { en: "Archive", si: "සංරක්ෂණය කරන්න", ta: "காப்பகப்படுத்து" },
  restore: { en: "Restore", si: "ප්‍රතිසාධනය කරන්න", ta: "மீட்டெடு" },
});
