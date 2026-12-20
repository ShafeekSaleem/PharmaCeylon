import { defineWords } from "./words";

/**
 * The app's shell: sign in, the lock and unlock screens, the update screen, the header on every
 * tab (branch picker, profile button, dates, "Updated" line, offline banner), the profile page
 * (apart from its Language section, in `app.words.ts`), push channel names and the words the
 * shared pieces in `src/ui` build. Other areas may use the common phrases here (Sign out, Cancel,
 * Try again, Back, Close, Open on the web, durations). Drafts in Sinhala and Tamil, to be checked
 * by a reader of each before a store release.
 */
export const shellWords = defineWords({
  // Common
  signOut: { en: "Sign out", si: "වරන්න", ta: "வெளியேறு" },
  cancel: { en: "Cancel", si: "අවලංගු කරන්න", ta: "ரத்துசெய்" },
  tryAgain: { en: "Try again", si: "නැවත උත්සාහ කරන්න", ta: "மீண்டும் முயலவும்" },
  back: { en: "Back", si: "ආපසු", ta: "பின்செல்" },
  close: { en: "Close", si: "වසන්න", ta: "மூடு" },
  openOnWeb: { en: "Open on the web", si: "වෙබ් අඩවියේ විවෘත කරන්න", ta: "இணையத்தில் திற" },
  openPhoneSettings: {
    en: "Open phone settings",
    si: "දුරකථන සැකසුම් විවෘත කරන්න",
    ta: "தொலைபேசி அமைப்புகளைத் திற",
  },
  networkError: {
    en: "Can't reach PharmaCeylon right now. Check your connection and try again.",
    si: "දැනට PharmaCeylon වෙත සම්බන්ධ විය නොහැක. ඔබගේ සම්බන්ධතාවය පරීක්ෂා කර නැවත උත්සාහ කරන්න.",
    ta: "இப்போது PharmaCeylon-ஐ அணுக முடியவில்லை. உங்கள் இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.",
  },
  cantReach: {
    en: "Can't reach PharmaCeylon. Check the phone's connection and try again.",
    si: "PharmaCeylon වෙත සම්බන්ධ විය නොහැක. දුරකථනයේ සම්බන්ධතාවය පරීක්ෂා කර නැවත උත්සාහ කරන්න.",
    ta: "PharmaCeylon-ஐ அணுக முடியவில்லை. தொலைபேசியின் இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.",
  },

  // Sign in (app/sign-in.tsx)
  signIn: { en: "Sign in", si: "පුරනය වන්න", ta: "உள்நுழை" },
  signInLead: {
    en: "Use the same email and password as the web back office.",
    si: "වෙබ් කළමනාකරණ පද්ධතියේ භාවිත කරන ඊමේල් ලිපිනය සහ මුරපදයම යොදන්න.",
    ta: "இணைய நிர்வாக அமைப்பில் பயன்படுத்தும் அதே மின்னஞ்சலையும் கடவுச்சொல்லையும் பயன்படுத்தவும்.",
  },
  signInFailed: {
    en: "Sign in didn't work. Try again.",
    si: "පුරනය වීම සාර්ථක නොවීය. නැවත උත්සාහ කරන්න.",
    ta: "உள்நுழைவு வெற்றிபெறவில்லை. மீண்டும் முயலவும்.",
  },
  sessionEnded: {
    en: "Your session has ended. Sign in again.",
    si: "ඔබගේ සැසිය අවසන් වී ඇත. නැවත පුරනය වන්න.",
    ta: "உங்கள் அமர்வு முடிந்துவிட்டது. மீண்டும் உள்நுழையவும்.",
  },
  email: { en: "Email", si: "ඊමේල්", ta: "மின்னஞ்சல்" },
  password: { en: "Password", si: "මුරපදය", ta: "கடவுச்சொல்" },
  showPassword: { en: "Show password", si: "මුරපදය පෙන්වන්න", ta: "கடவுச்சொல்லைக் காட்டு" },
  hidePassword: { en: "Hide password", si: "මුරපදය සඟවන්න", ta: "கடவுச்சொல்லை மறை" },
  forgotPassword: { en: "Forgot password?", si: "මුරපදය අමතකද?", ta: "கடவுச்சொல் மறந்துவிட்டதா?" },
  counterAppNote: {
    en: "Selling, dispensing and stock moves stay on the counter app at each branch.",
    si: "විකිණීම, ඖෂධ නිකුත් කිරීම සහ තොග චලනයන් එක් එක් ශාඛාවේ කවුන්ටර යෙදුමේ පමණක් සිදු වේ.",
    ta: "விற்பனை, மருந்து வழங்கல், இருப்பு நகர்வுகள் ஒவ்வொரு கிளையிலும் உள்ள கவுண்டர் செயலியில் மட்டுமே நடைபெறும்.",
  },
  resetFailed: {
    en: "That didn't work. Try again in a minute.",
    si: "එය සාර්ථක නොවීය. මිනිත්තුවකින් නැවත උත්සාහ කරන්න.",
    ta: "அது வேலை செய்யவில்லை. ஒரு நிமிடத்தில் மீண்டும் முயலவும்.",
  },
  checkYourEmail: { en: "Check your email", si: "ඔබගේ ඊමේල් පරීක්ෂා කරන්න", ta: "உங்கள் மின்னஞ்சலைப் பாருங்கள்" },
  resetTitle: {
    en: "Reset your password",
    si: "ඔබගේ මුරපදය යළි සකසන්න",
    ta: "உங்கள் கடவுச்சொல்லை மீட்டமைக்கவும்",
  },
  resetSent: {
    en: "If {email} has a PharmaCeylon account, a link to set a new password is on its way. Open it on this phone or a computer, then sign in here with the new password.",
    si: "{email} සඳහා PharmaCeylon ගිණුමක් ඇත්නම්, නව මුරපදයක් සැකසීමට සබැඳියක් එවනු ලැබේ. එය මෙම දුරකථනයෙන් හෝ පරිගණකයකින් විවෘත කර, නව මුරපදයෙන් මෙහි පුරනය වන්න.",
    ta: "{email} க்கு PharmaCeylon கணக்கு இருந்தால், புதிய கடவுச்சொல்லை அமைக்கும் இணைப்பு அனுப்பப்படுகிறது. அதை இந்தத் தொலைபேசியிலோ கணினியிலோ திறந்து, புதிய கடவுச்சொல்லுடன் இங்கே உள்நுழையவும்.",
  },
  resetIntro: {
    en: "We'll email you a link to set a new password. It works for the web back office and this app.",
    si: "නව මුරපදයක් සැකසීමට අපි ඔබට ඊමේල් මගින් සබැඳියක් එවන්නෙමු. එය වෙබ් කළමනාකරණ පද්ධතියට සහ මෙම යෙදුමට යන දෙකටම වලංගු වේ.",
    ta: "புதிய கடவுச்சொல்லை அமைக்க ஒரு இணைப்பை மின்னஞ்சலில் அனுப்புவோம். அது இணைய நிர்வாக அமைப்புக்கும் இந்தச் செயலிக்கும் செல்லும்.",
  },
  resetEmailLabel: {
    en: "Email for the reset link",
    si: "යළි සැකසීමේ සබැඳිය සඳහා ඊමේල්",
    ta: "மீட்டமைப்பு இணைப்புக்கான மின்னஞ்சல்",
  },
  backToSignIn: { en: "Back to sign in", si: "පුරනය වීමට ආපසු", ta: "உள்நுழைவுக்குத் திரும்பு" },
  sendResetLink: {
    en: "Send reset link",
    si: "යළි සැකසීමේ සබැඳිය යවන්න",
    ta: "மீட்டமைப்பு இணைப்பை அனுப்பு",
  },

  // The phone lock (sign-in's lock sheet and src/auth/UnlockView.tsx)
  turnOnLockPrompt: {
    en: "Turn on the PharmaCeylon lock",
    si: "PharmaCeylon අගුල සක්‍රිය කරන්න",
    ta: "PharmaCeylon பூட்டை இயக்கு",
  },
  lockSetupTitle: {
    en: "Lock the app with your phone",
    si: "ඔබගේ දුරකථනයෙන් යෙදුම අගුළු දමන්න",
    ta: "உங்கள் தொலைபேசியால் செயலியைப் பூட்டுங்கள்",
  },
  lockSetupBody: {
    en: "PharmaCeylon asks for your fingerprint, face or phone PIN when it opens and before every approval.",
    si: "PharmaCeylon විවෘත වන විට සහ සෑම අනුමැතියකටම පෙර ඔබගේ ඇඟිලි සලකුණ, මුහුණ හෝ දුරකථන PIN අංකය ඉල්ලයි.",
    ta: "PharmaCeylon திறக்கும்போதும் ஒவ்வொரு அனுமதிக்கும் முன்பும் உங்கள் கைரேகை, முகம் அல்லது தொலைபேசி PIN-ஐக் கேட்கும்.",
  },
  turnOnAndContinue: { en: "Turn on and continue", si: "සක්‍රිය කර ඉදිරියට යන්න", ta: "இயக்கித் தொடரவும்" },
  noScreenLock: {
    en: "This phone has no screen lock. Set a fingerprint, face or PIN in the phone's settings, then try again.",
    si: "මෙම දුරකථනයේ තිර අගුලක් නැත. දුරකථන සැකසුම්වල ඇඟිලි සලකුණක්, මුහුණක් හෝ PIN අංකයක් සකසා නැවත උත්සාහ කරන්න.",
    ta: "இந்தத் தொலைபேசியில் திரைப் பூட்டு இல்லை. தொலைபேசி அமைப்புகளில் கைரேகை, முகம் அல்லது PIN-ஐ அமைத்து மீண்டும் முயலவும்.",
  },
  tooManyTries: {
    en: "Too many tries. Unlock your phone with its PIN first, then try again.",
    si: "උත්සාහයන් වැඩියි. පළමුව PIN අංකයෙන් දුරකථනය අගුළු හැර, නැවත උත්සාහ කරන්න.",
    ta: "அதிக முயற்சிகள். முதலில் PIN மூலம் தொலைபேசியைத் திறந்து, மீண்டும் முயலவும்.",
  },
  phoneCheckFailed: {
    en: "The phone couldn't confirm it's you. Try again.",
    si: "එය ඔබ බව දුරකථනයට තහවුරු කළ නොහැකි විය. නැවත උත්සාහ කරන්න.",
    ta: "அது நீங்கள்தான் என்று தொலைபேசியால் உறுதிசெய்ய முடியவில்லை. மீண்டும் முயலவும்.",
  },
  unlockPrompt: {
    en: "Unlock PharmaCeylon",
    si: "PharmaCeylon අගුළු හරින්න",
    ta: "PharmaCeylon-ஐத் திறக்கவும்",
  },
  welcomeBack: { en: "Welcome back", si: "නැවත සාදරයෙන් පිළිගනිමු", ta: "மீண்டும் வருக" },
  welcomeBackName: {
    en: "Welcome back, {name}",
    si: "නැවත සාදරයෙන් පිළිගනිමු, {name}",
    ta: "மீண்டும் வருக, {name}",
  },
  appLocked: {
    en: "PharmaCeylon is locked",
    si: "PharmaCeylon අගුළු දමා ඇත",
    ta: "PharmaCeylon பூட்டப்பட்டுள்ளது",
  },
  unlockWithSensor: {
    en: "Unlock with fingerprint or face",
    si: "ඇඟිලි සලකුණ හෝ මුහුණෙන් අගුළු හරින්න",
    ta: "கைரேகை அல்லது முகம் மூலம் திறக்கவும்",
  },
  touchToUnlock: { en: "Touch to unlock", si: "අගුළු හැරීමට ස්පර්ශ කරන්න", ta: "திறக்கத் தொடவும்" },
  fingerprintOrFace: { en: "Fingerprint or face", si: "ඇඟිලි සලකුණ හෝ මුහුණ", ta: "கைரேகை அல்லது முகம்" },
  usePhonePin: { en: "Use phone PIN", si: "දුරකථන PIN භාවිත කරන්න", ta: "தொலைபேசி PIN-ஐப் பயன்படுத்து" },
  notName: { en: "Not {name}? ", si: "{name} නොවේද? ", ta: "{name} இல்லையா? " },
  signInAsSomeoneElse: {
    en: "Sign in as someone else",
    si: "වෙනත් අයෙකු ලෙස පුරනය වන්න",
    ta: "வேறொருவராக உள்நுழை",
  },

  // The update screen (src/update/UpdateGate.tsx)
  updateTitle: {
    en: "Update PharmaCeylon",
    si: "PharmaCeylon යාවත්කාලීන කරන්න",
    ta: "PharmaCeylon-ஐப் புதுப்பிக்கவும்",
  },
  updateBody: {
    en: "This version of the app no longer works with PharmaCeylon. Update it from the Play Store to carry on. Your pharmacy's records are not affected.",
    si: "යෙදුමේ මෙම අනුවාදය තවදුරටත් PharmaCeylon සමඟ ක්‍රියා නොකරයි. දිගටම භාවිත කිරීමට Play Store වෙතින් යාවත්කාලීන කරන්න. ඔබගේ ෆාමසියේ වාර්තාවලට බලපෑමක් නැත.",
    ta: "இந்தச் செயலிப் பதிப்பு இனி PharmaCeylon உடன் வேலை செய்யாது. தொடர Play Store-இல் புதுப்பிக்கவும். உங்கள் மருந்தகத்தின் பதிவுகள் பாதிக்கப்படாது.",
  },
  updateVersions: {
    en: "You have version {current}. Version {minimum} or newer is needed.",
    si: "ඔබ සතුව ඇත්තේ {current} අනුවාදයයි. {minimum} හෝ ඊට නවතම අනුවාදයක් අවශ්‍යයි.",
    ta: "உங்களிடம் உள்ளது பதிப்பு {current}. பதிப்பு {minimum} அல்லது புதியது தேவை.",
  },
  openPlayStore: { en: "Open the Play Store", si: "Play Store විවෘත කරන්න", ta: "Play Store-ஐத் திற" },

  // The header on every tab (src/ui/ScreenHeader.tsx) and the branch scope (src/scope)
  profileButton: {
    en: "Your profile and settings",
    si: "ඔබගේ පැතිකඩ සහ සැකසුම්",
    ta: "உங்கள் சுயவிவரமும் அமைப்புகளும்",
  },
  showingScope: { en: "Showing {scope}", si: "{scope} පෙන්වයි", ta: "{scope} காட்டப்படுகிறது" },
  pickBranch: { en: "Pick a branch", si: "ශාඛාවක් තෝරන්න", ta: "ஒரு கிளையைத் தேர்ந்தெடுக்கவும்" },
  scopeSheetTitle: { en: "Show", si: "පෙන්වන්න", ta: "காட்டு" },
  allBranchesCount: {
    en: "All branches · {count}",
    si: "සියලු ශාඛා · {count}",
    ta: "அனைத்துக் கிளைகளும் · {count}",
  },
  branchFallback: { en: "Branch", si: "ශාඛාව", ta: "கிளை" },
  branchesFailed: {
    en: "Couldn't load your branches. Check the connection and open the app again.",
    si: "ඔබගේ ශාඛා පූරණය කළ නොහැකි විය. සම්බන්ධතාවය පරීක්ෂා කර යෙදුම නැවත විවෘත කරන්න.",
    ta: "உங்கள் கிளைகளை ஏற்ற முடியவில்லை. இணைப்பைச் சரிபார்த்து செயலியை மீண்டும் திறக்கவும்.",
  },

  // Shared screen pieces (src/ui/bits.tsx)
  offlineBanner: {
    en: "Offline. Showing what you last saw at {time}.",
    si: "සම්බන්ධතාවය නැත. අවසන් වරට දුටු දේ ({time}) පෙන්වයි.",
    ta: "இணைப்பு இல்லை. கடைசியாகப் பார்த்தவை ({time}) காட்டப்படுகின்றன.",
  },

  // Text helpers (src/ui/format.ts)
  greetMorning: { en: "Good morning", si: "සුභ උදෑසනක්", ta: "காலை வணக்கம்" },
  greetAfternoon: { en: "Good afternoon", si: "සුභ දහවලක්", ta: "மதிய வணக்கம்" },
  greetEvening: { en: "Good evening", si: "සුභ සන්ධ්‍යාවක්", ta: "மாலை வணக்கம்" },
  greetName: { en: "{greeting}, {name}", si: "{greeting}, {name}", ta: "{greeting}, {name}" },
  headerDate: {
    en: "{weekday} {day} {month}",
    si: "{month} {day}, {weekday}",
    ta: "{weekday}, {day} {month}",
  },
  sunday: { en: "Sunday", si: "ඉරිදා", ta: "ஞாயிறு" },
  monday: { en: "Monday", si: "සඳුදා", ta: "திங்கள்" },
  tuesday: { en: "Tuesday", si: "අඟහරුවාදා", ta: "செவ்வாய்" },
  wednesday: { en: "Wednesday", si: "බදාදා", ta: "புதன்" },
  thursday: { en: "Thursday", si: "බ්‍රහස්පතින්දා", ta: "வியாழன்" },
  friday: { en: "Friday", si: "සිකුරාදා", ta: "வெள்ளி" },
  saturday: { en: "Saturday", si: "සෙනසුරාදා", ta: "சனி" },
  january: { en: "January", si: "ජනවාරි", ta: "ஜனவரி" },
  february: { en: "February", si: "පෙබරවාරි", ta: "பிப்ரவரி" },
  march: { en: "March", si: "මාර්තු", ta: "மார்ச்" },
  april: { en: "April", si: "අප්‍රේල්", ta: "ஏப்ரல்" },
  may: { en: "May", si: "මැයි", ta: "மே" },
  june: { en: "June", si: "ජූනි", ta: "ஜூன்" },
  july: { en: "July", si: "ජූලි", ta: "ஜூலை" },
  august: { en: "August", si: "අගෝස්තු", ta: "ஆகஸ்ட்" },
  september: { en: "September", si: "සැප්තැම්බර්", ta: "செப்டம்பர்" },
  october: { en: "October", si: "ඔක්තෝබර්", ta: "அக்டோபர்" },
  november: { en: "November", si: "නොවැම්බර්", ta: "நவம்பர்" },
  december: { en: "December", si: "දෙසැම්බර්", ta: "டிசம்பர்" },
  durationMinutes: { en: "{count} min", si: "මිනි. {count}", ta: "{count} நிமி." },
  durationHours: { en: "{count} h", si: "පැය {count}", ta: "{count} மணி" },
  durationDays: {
    en: { one: "{count} day", other: "{count} days" },
    si: { one: "දින {count}", other: "දින {count}" },
    ta: { one: "{count} நாள்", other: "{count} நாட்கள்" },
  },
  updatedJustNow: {
    en: "Updated just now",
    si: "දැන් යාවත්කාලීන විය",
    ta: "இப்போது புதுப்பிக்கப்பட்டது",
  },
  updatedMinutesAgo: {
    en: "Updated {minutes} min ago",
    si: "මිනි. {minutes}කට පෙර යාවත්කාලීන විය",
    ta: "{minutes} நிமி. முன் புதுப்பிக்கப்பட்டது",
  },
  lastUpdated: {
    en: "Last updated {when}",
    si: "අවසන් වරට යාවත්කාලීන විය: {when}",
    ta: "கடைசியாகப் புதுப்பித்தது: {when}",
  },

  // The profile page (app/(tabs)/profile.tsx, src/profile/settings.ts)
  profileTitle: { en: "Profile and settings", si: "පැතිකඩ සහ සැකසුම්", ta: "சுயவிவரமும் அமைப்புகளும்" },
  yourAccount: { en: "Your account", si: "ඔබගේ ගිණුම", ta: "உங்கள் கணக்கு" },
  saveFailed: {
    en: "Couldn't save that. Check the connection and try again.",
    si: "එය සුරැකිය නොහැකි විය. සම්බන්ධතාවය පරීක්ෂා කර නැවත උත්සාහ කරන්න.",
    ta: "அதைச் சேமிக்க முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.",
  },
  branchShownFirst: {
    en: "Branch shown first",
    si: "මුලින්ම පෙන්වන ශාඛාව",
    ta: "முதலில் காட்டப்படும் கிளை",
  },
  loadingBranches: {
    en: "Loading your branches",
    si: "ඔබගේ ශාඛා පූරණය වෙමින්",
    ta: "உங்கள் கிளைகள் ஏற்றப்படுகின்றன",
  },
  branchShownFirstHint: {
    en: "Today and the other tabs open on this",
    si: "අද සහ අනෙක් ටැබ් මෙම ශාඛාවෙන් විවෘත වේ",
    ta: "இன்று மற்றும் பிற தாவல்கள் இதிலேயே திறக்கும்",
  },
  appearance: { en: "Appearance", si: "පෙනුම", ta: "தோற்றம்" },
  themeSystem: { en: "System", si: "දුරකථනය අනුව", ta: "சாதன அமைப்பு" },
  themeLight: { en: "Light", si: "ලා", ta: "வெளிர்" },
  themeDark: { en: "Dark", si: "අඳුරු", ta: "இருள்" },
  followsPhoneTheme: {
    en: "Follows your phone's light or dark setting.",
    si: "ඔබගේ දුරකථනයේ ලා හෝ අඳුරු සැකසුම අනුගමනය කරයි.",
    ta: "உங்கள் தொலைபேசியின் வெளிர் அல்லது இருள் அமைப்பைப் பின்பற்றும்.",
  },
  alertsSection: { en: "Alerts", si: "දැනුම්දීම්", ta: "அறிவிப்புகள்" },
  pushOnThisPhone: {
    en: "Push alerts on this phone",
    si: "මෙම දුරකථනයට දැනුම්දීම් යැවීම",
    ta: "இந்தத் தொலைபேசியில் புஷ் அறிவிப்புகள்",
  },
  alertStock: { en: "Stock and expiry", si: "තොග සහ කල් ඉකුත්වීම", ta: "இருப்பும் காலாவதியும்" },
  alertStockHint: {
    en: "Low stock, stock-outs and short-dated batches",
    si: "අඩු තොග, තොග අවසන් වීම් සහ ඉක්මනින් කල් ඉකුත් වන කාණ්ඩ",
    ta: "குறைந்த இருப்பு, இருப்புத் தீர்வு, விரைவில் காலாவதியாகும் தொகுதிகள்",
  },
  alertPurchasing: {
    en: "Purchasing and returns",
    si: "මිලදී ගැනීම් සහ ආපසු යැවීම්",
    ta: "கொள்முதலும் திருப்பி அனுப்புதலும்",
  },
  alertPurchasingHint: {
    en: "Purchase orders, deliveries and supplier returns",
    si: "මිලදී ගැනීමේ ඇණවුම්, බෙදාහැරීම් සහ සැපයුම්කරු වෙත ආපසු යැවීම්",
    ta: "கொள்முதல் ஆணைகள், விநியோகங்கள், வழங்குநருக்குத் திருப்பி அனுப்புதல்",
  },
  alertTransfers: { en: "Transfers", si: "මාරු කිරීම්", ta: "இடமாற்றங்கள்" },
  alertTransfersHint: {
    en: "Stock moving between branches",
    si: "ශාඛා අතර තොග මාරු කිරීම",
    ta: "கிளைகளுக்கு இடையே இருப்பு நகர்வு",
  },
  alertStocktakes: { en: "Stocktakes", si: "තොග ගණන් කිරීම්", ta: "இருப்புக் கணக்கெடுப்புகள்" },
  alertStocktakesHint: {
    en: "Counts to review and post",
    si: "සමාලෝචනය කර පළ කළ යුතු ගණන් කිරීම්",
    ta: "பார்வையிட்டுப் பதிவிட வேண்டிய எண்ணிக்கைகள்",
  },
  alertSales: { en: "Sales and counters", si: "විකුණුම් සහ කවුන්ටර", ta: "விற்பனையும் கவுண்டர்களும்" },
  alertSalesHint: {
    en: "Counters and sales at the till",
    si: "කවුන්ටර සහ මුදල් ලාච්චුවේ විකුණුම්",
    ta: "கவுண்டர்களும் பணப்பெட்டி விற்பனையும்",
  },
  quietHours: { en: "Quiet hours", si: "නිහඬ වේලාවන්", ta: "அமைதி நேரம்" },
  quietHoursOption: {
    en: "Quiet hours {choice}",
    si: "නිහඬ වේලාවන් {choice}",
    ta: "அமைதி நேரம் {choice}",
  },
  quietOff: { en: "Off", si: "නැත", ta: "இல்லை" },
  quietRange: { en: "{from} to {to}", si: "{from} සිට {to} දක්වා", ta: "{from} முதல் {to} வரை" },
  clockAm: { en: "{time} AM", si: "පෙ.ව. {time}", ta: "மு.ப. {time}" },
  clockPm: { en: "{time} PM", si: "ප.ව. {time}", ta: "பி.ப. {time}" },
  quietCustom: {
    en: "Quiet from {from} to {to}, set on the web.",
    si: "{from} සිට {to} දක්වා නිහඬයි, වෙබ් අඩවියේ සකසා ඇත.",
    ta: "{from} முதல் {to} வரை அமைதி, இணையத்தில் அமைக்கப்பட்டது.",
  },
  quietNote: {
    en: "Alerts still arrive in quiet hours, with no sound or buzz.",
    si: "නිහඬ වේලාවන්හිදීත් දැනුම්දීම් ලැබේ, හඬ හෝ කම්පනයකින් තොරව.",
    ta: "அமைதி நேரத்திலும் அறிவிப்புகள் வரும், ஒலி அல்லது அதிர்வு இல்லாமல்.",
  },
  branchesTitle: { en: "Branches", si: "ශාඛා", ta: "கிளைகள்" },
  keepOneBranch: {
    en: "Keep at least one branch on",
    si: "අවම වශයෙන් එක් ශාඛාවක් සක්‍රියව තබන්න",
    ta: "குறைந்தது ஒரு கிளையை இயக்கத்தில் வைக்கவும்",
  },
  wholePharmacyNote: {
    en: "Alerts for the whole pharmacy, not one branch, always come through.",
    si: "එක් ශාඛාවකට නොව මුළු ෆාමසියටම අදාළ දැනුම්දීම් සැමවිටම ලැබේ.",
    ta: "ஒரு கிளைக்கு அல்லாமல் முழு மருந்தகத்துக்குமான அறிவிப்புகள் எப்போதும் வரும்.",
  },
  sameSwitchesAsWeb: {
    en: "These are the same switches as Settings › Notifications on the web, so they change your alerts there too.",
    si: "මේවා වෙබ් අඩවියේ Settings › Notifications හි ඇති ස්විචයන්මයි, එබැවින් ඒවා එහි ඔබගේ දැනුම්දීම් ද වෙනස් කරයි.",
    ta: "இவை இணையத்தின் Settings › Notifications இல் உள்ள அதே சுவிட்சுகள், எனவே அங்கும் உங்கள் அறிவிப்புகளை மாற்றும்.",
  },
  alertSettingsFailed: {
    en: "Couldn't load your alert settings.",
    si: "ඔබගේ දැනුම්දීම් සැකසුම් පූරණය කළ නොහැකි විය.",
    ta: "உங்கள் அறிவிப்பு அமைப்புகளை ஏற்ற முடியவில்லை.",
  },
  alertSettingsLoading: {
    en: "Loading your alert settings…",
    si: "ඔබගේ දැනුම්දීම් සැකසුම් පූරණය වෙමින්…",
    ta: "உங்கள் அறிவிப்பு அமைப்புகள் ஏற்றப்படுகின்றன…",
  },
  dailySummaries: { en: "Daily summaries", si: "දෛනික සාරාංශ", ta: "தினசரிச் சுருக்கங்கள்" },
  morningSummary: { en: "Morning summary", si: "උදෑසන සාරාංශය", ta: "காலைச் சுருக்கம்" },
  morningSummaryHint: {
    en: "At 7:30 AM: yesterday against last week, cash at close and what needs you",
    si: "පෙ.ව. 7:30 ට: ඊයේ දිනය පසුගිය සතිය සමඟ, වසන විට මුදල් සහ ඔබේ අවධානය අවශ්‍ය දේ",
    ta: "மு.ப. 7:30 மணிக்கு: நேற்று கடந்த வாரத்துடன், மூடும்போது பணம், உங்கள் கவனம் தேவைப்படுபவை",
  },
  closeSummary: { en: "Day-close summary", si: "දවස අවසාන සාරාංශය", ta: "நாள் முடிவுச் சுருக்கம்" },
  closeSummaryHint: {
    en: "Today's sales against last week and any cash differences",
    si: "අද විකුණුම් පසුගිය සතිය සමඟ සහ මුදල් වෙනස්කම්",
    ta: "இன்றைய விற்பனை கடந்த வாரத்துடன், பண வேறுபாடுகள்",
  },
  closeSummaryAt: {
    en: "Day-close summary at {time}",
    si: "දවස අවසාන සාරාංශය {time} ට",
    ta: "நாள் முடிவுச் சுருக்கம் {time} மணிக்கு",
  },
  summaryPushNote: {
    en: "The push only says a summary is ready. Open it to see the figures.",
    si: "දැනුම්දීමෙන් කියන්නේ සාරාංශය සූදානම් බව පමණි. සංඛ්‍යා බැලීමට එය විවෘත කරන්න.",
    ta: "சுருக்கம் தயார் என்று மட்டுமே புஷ் அறிவிப்பு சொல்லும். எண்களைப் பார்க்க அதைத் திறக்கவும்.",
  },
  summaryNeedsPush: {
    en: "Turn on push alerts to get the summaries.",
    si: "සාරාංශ ලබා ගැනීමට දැනුම්දීම් සක්‍රිය කරන්න.",
    ta: "சுருக்கங்களைப் பெற புஷ் அறிவிப்புகளை இயக்கவும்.",
  },
  security: { en: "Security", si: "ආරක්ෂාව", ta: "பாதுகாப்பு" },
  locksAfter: {
    en: "Locks after {time} in the background",
    si: "පසුබිමේ {time}කට පසු අගුළු වැටේ",
    ta: "பின்னணியில் {time} கழித்துப் பூட்டப்படும்",
  },
  lockAfterOption: { en: "Lock after {time}", si: "{time}කට පසු අගුළු දමන්න", ta: "{time} கழித்துப் பூட்டு" },
  lockAfterTime: {
    en: { one: "{count} minute", other: "{count} minutes" },
    si: { one: "මිනිත්තු {count}", other: "මිනිත්තු {count}" },
    ta: { one: "{count} நிமிடம்", other: "{count} நிமிடங்கள்" },
  },
  lockChoice: { en: "{minutes} min", si: "මිනි. {minutes}", ta: "{minutes} நிமி." },
  unlockHint: {
    en: "Unlock with your fingerprint, face or PIN",
    si: "ඔබගේ ඇඟිලි සලකුණ, මුහුණ හෝ PIN මගින් අගුළු හරින්න",
    ta: "உங்கள் கைரேகை, முகம் அல்லது PIN மூலம் திறக்கவும்",
  },
  hideInRecents: { en: "Hide in recent apps", si: "මෑත යෙදුම්වල සඟවන්න", ta: "சமீபத்திய செயலிகளில் மறை" },
  hideInRecentsHint: {
    en: "Every screen shows blank in the app switcher, and screenshots are blocked. Work and decisions are always hidden.",
    si: "යෙදුම් මාරුවේ සෑම තිරයක්ම හිස්ව පෙනේ, තිර රූප ගැනීම අවහිර වේ. වැඩ සහ තීරණ සැමවිටම සඟවා ඇත.",
    ta: "செயலி மாற்றியில் ஒவ்வொரு திரையும் வெறுமையாகத் தெரியும், திரைப்பிடிப்புகள் தடுக்கப்படும். பணிகளும் முடிவுகளும் எப்போதும் மறைக்கப்படும்.",
  },
  about: { en: "About", si: "විස්තර", ta: "பற்றி" },
  version: { en: "Version {version}", si: "අනුවාදය {version}", ta: "பதிப்பு {version}" },
  checkForUpdates: {
    en: "Check for updates",
    si: "යාවත්කාලීන කිරීම් පරීක්ෂා කරන්න",
    ta: "புதுப்பிப்புகளைச் சரிபார்",
  },
  checkForUpdatesHint: {
    en: "Opens PharmaCeylon in the Play Store",
    si: "Play Store හි PharmaCeylon විවෘත කරයි",
    ta: "Play Store-இல் PharmaCeylon-ஐத் திறக்கும்",
  },
  privacyPolicy: { en: "Privacy policy", si: "රහස්‍යතා ප්‍රතිපත්තිය", ta: "தனியுரிமைக் கொள்கை" },
  showFirst: { en: "Show first", si: "මුලින්ම පෙන්වන්න", ta: "முதலில் காட்டு" },
  signOutTitle: {
    en: "Sign out of PharmaCeylon?",
    si: "PharmaCeylon වෙතින් වරන්නද?",
    ta: "PharmaCeylon-இலிருந்து வெளியேறவா?",
  },
  signOutNote: {
    en: "Signing out removes your sign-in and the saved figures from this phone. You can also sign this phone out from Settings on the web back office.",
    si: "වැරීමෙන් ඔබගේ පුරනය සහ සුරැකි සංඛ්‍යා මෙම දුරකථනයෙන් ඉවත් වේ. වෙබ් කළමනාකරණ පද්ධතියේ Settings වෙතින්ද මෙම දුරකථනය වැරිය හැක.",
    ta: "வெளியேறினால் உங்கள் உள்நுழைவும் சேமித்த எண்களும் இந்தத் தொலைபேசியிலிருந்து நீக்கப்படும். இணைய நிர்வாக அமைப்பின் Settings-இலிருந்தும் இந்தத் தொலைபேசியை வெளியேற்றலாம்.",
  },

  // Where you are signed in (profile page, src/profile/sessions.ts)
  signedInSection: { en: "Signed in", si: "පුරනය වී ඇති ස්ථාන", ta: "உள்நுழைந்துள்ள இடங்கள்" },
  thisPhone: { en: "This phone", si: "මෙම දුරකථනය", ta: "இந்தத் தொலைபேசி" },
  lastUseUnknown: { en: "Last use unknown", si: "අවසන් භාවිතය නොදනී", ta: "கடைசிப் பயன்பாடு தெரியவில்லை" },
  activeNow: { en: "Active now", si: "දැන් භාවිතයේ", ta: "இப்போது செயலில்" },
  usedAgo: { en: "Used {time} ago", si: "{time}කට පෙර භාවිත කළා", ta: "{time} முன் பயன்படுத்தப்பட்டது" },
  counterSessionName: { en: "PharmaCeylon POS", si: "PharmaCeylon POS", ta: "PharmaCeylon POS" },
  phoneSessionName: { en: "PharmaCeylon app", si: "PharmaCeylon යෙදුම", ta: "PharmaCeylon செயலி" },
  yesSignOut: { en: "Yes, sign out", si: "ඔව්, වරන්න", ta: "ஆம், வெளியேறு" },
  yesSignOutSessions: {
    en: { one: "Yes, sign out {count} session", other: "Yes, sign out {count} sessions" },
    si: { one: "ඔව්, සැසි {count}ක් වරන්න", other: "ඔව්, සැසි {count}ක් වරන්න" },
    ta: { one: "ஆம், {count} அமர்வை வெளியேற்று", other: "ஆம், {count} அமர்வுகளை வெளியேற்று" },
  },
  signOutAllOthers: { en: "Sign out all others", si: "අනෙක් සියල්ල වරන්න", ta: "மற்ற அனைத்தையும் வெளியேற்று" },
  onlyThisPhone: {
    en: "Only this phone is signed in as you.",
    si: "ඔබ ලෙස පුරනය වී ඇත්තේ මෙම දුරකථනය පමණි.",
    ta: "உங்கள் பெயரில் இந்தத் தொலைபேசி மட்டுமே உள்நுழைந்துள்ளது.",
  },
  signedOutStops: {
    en: "A session signed out here can't renew its sign-in, so it stops within minutes.",
    si: "මෙතැනින් වරන ලද සැසියකට එහි පුරනය අලුත් කළ නොහැකි බැවින්, එය මිනිත්තු කිහිපයකින් නතර වේ.",
    ta: "இங்கே வெளியேற்றப்பட்ட அமர்வு தன் உள்நுழைவைப் புதுப்பிக்க முடியாது, எனவே சில நிமிடங்களில் நின்றுவிடும்.",
  },
  sessionsFailed: {
    en: "Couldn't load where you are signed in.",
    si: "ඔබ පුරනය වී ඇති ස්ථාන පූරණය කළ නොහැකි විය.",
    ta: "நீங்கள் உள்நுழைந்துள்ள இடங்களை ஏற்ற முடியவில்லை.",
  },
  sessionsLoading: {
    en: "Loading where you are signed in…",
    si: "ඔබ පුරනය වී ඇති ස්ථාන පූරණය වෙමින්…",
    ta: "நீங்கள் உள்நுழைந்துள்ள இடங்கள் ஏற்றப்படுகின்றன…",
  },
  sessionSignOutFailed: {
    en: "Couldn't sign that out. Check the connection and try again.",
    si: "එය වැරිය නොහැකි විය. සම්බන්ධතාවය පරීක්ෂා කර නැවත උත්සාහ කරන්න.",
    ta: "அதை வெளியேற்ற முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.",
  },
  sessionsNotSignedOut: {
    en: {
      one: "One session couldn't be signed out. Try again.",
      other: "{count} sessions couldn't be signed out. Try again.",
    },
    si: {
      one: "එක් සැසියක් වැරිය නොහැකි විය. නැවත උත්සාහ කරන්න.",
      other: "සැසි {count}ක් වැරිය නොහැකි විය. නැවත උත්සාහ කරන්න.",
    },
    ta: {
      one: "ஒரு அமர்வை வெளியேற்ற முடியவில்லை. மீண்டும் முயலவும்.",
      other: "{count} அமர்வுகளை வெளியேற்ற முடியவில்லை. மீண்டும் முயலவும்.",
    },
  },

  // Push alerts (src/push): Android's channel names, the push button and the snooze line
  channelDecisions: { en: "Decisions", si: "තීරණ", ta: "முடிவுகள்" },
  channelDecisionsAbout: {
    en: "Approvals and other things waiting for your decision.",
    si: "ඔබගේ තීරණය බලාපොරොත්තුවෙන් ඇති අනුමැතීන් සහ වෙනත් දේ.",
    ta: "உங்கள் முடிவுக்காகக் காத்திருக்கும் அனுமதிகளும் பிறவும்.",
  },
  channelStockAbout: {
    en: "Low stock, stock-outs and short-dated batches.",
    si: "අඩු තොග, තොග අවසන් වීම් සහ ඉක්මනින් කල් ඉකුත් වන කාණ්ඩ.",
    ta: "குறைந்த இருப்பு, இருப்புத் தீர்வு, விரைவில் காலாவதியாகும் தொகுதிகள்.",
  },
  channelOther: { en: "Other alerts", si: "වෙනත් දැනුම්දීම්", ta: "பிற அறிவிப்புகள்" },
  channelOtherAbout: {
    en: "Transfers, purchasing, stocktakes, counters and other alerts.",
    si: "මාරු කිරීම්, මිලදී ගැනීම්, තොග ගණන් කිරීම්, කවුන්ටර සහ වෙනත් දැනුම්දීම්.",
    ta: "இடமாற்றங்கள், கொள்முதல், இருப்புக் கணக்கெடுப்புகள், கவுண்டர்கள் மற்றும் பிற அறிவிப்புகள்.",
  },
  channelQuietAbout: {
    en: "Alerts that arrive during your quiet hours, with no sound or buzz.",
    si: "ඔබගේ නිහඬ වේලාවන්හි ලැබෙන දැනුම්දීම්, හඬ හෝ කම්පනයකින් තොරව.",
    ta: "உங்கள் அமைதி நேரத்தில் வரும் அறிவிப்புகள், ஒலி அல்லது அதிர்வு இல்லாமல்.",
  },
  pushSnoozeButton: { en: "Snooze 1 h", si: "පැය 1 කල් දමන්න", ta: "1 மணி தள்ளிவை" },
  pushSnoozed: {
    en: "Snoozed for 1 hour. It comes back unread.",
    si: "පැය 1කට කල් දැමුවා. එය නොකියවූ ලෙස නැවත පෙනේ.",
    ta: "1 மணிநேரம் தள்ளிவைக்கப்பட்டது. படிக்காததாக மீண்டும் வரும்.",
  },
  pushSnoozeFailed: {
    en: "Couldn't snooze that alert. Try again here.",
    si: "එම දැනුම්දීම කල් දැමිය නොහැකි විය. මෙතැනින් නැවත උත්සාහ කරන්න.",
    ta: "அந்த அறிவிப்பைத் தள்ளிவைக்க முடியவில்லை. இங்கே மீண்டும் முயலவும்.",
  },
});
