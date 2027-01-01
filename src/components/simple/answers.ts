import "server-only";
import { language } from "@/lib/language";

/**
 * What the forms of the simple screens answer, in Sinhala and Tamil. The actions write their answers
 * in English, and `no` and `yes` look them up here. "{}" stands for a name, a number or a sum. An
 * answer that isn't here shows in English. `tests/language.test.ts` checks that each one is still in use.
 */
export const ANSWERS: Record<string, { si: string; ta: string }> = {
  "That didn’t work. Please try again.": {
    si: "ඒක හරි ගියේ නැහැ. ආයෙත් උත්සාහ කරන්න.",
    ta: "அது வேலை செய்யவில்லை. மீண்டும் முயலுங்கள்.",
  },
  "Saved.": { si: "සුරැකුවා.", ta: "சேமிக்கப்பட்டது." },
  "Removed.": { si: "අයින් කළා.", ta: "நீக்கப்பட்டது." },
  "Sent.": { si: "යැව්වා.", ta: "அனுப்பப்பட்டது." },

  // ---------- orders
  "Please choose the room or the table.": {
    si: "කාමරය හෝ මේසය තෝරන්න.",
    ta: "அறையை அல்லது மேசையைத் தேர்ந்தெடுங்கள்.",
  },
  "Please enter the table number.": { si: "මේස අංකය ලියන්න.", ta: "மேசை எண்ணை எழுதுங்கள்." },
  "We have no exchange rate yet. Please try again in a few minutes.": {
    si: "තවම විනිමය අනුපාතය ලැබිලා නැහැ. විනාඩි කිහිපයකින් ආයෙත් උත්සාහ කරන්න.",
    ta: "நாணய மாற்று விகிதம் இன்னும் வரவில்லை. சில நிமிடங்களில் மீண்டும் முயலுங்கள்.",
  },
  "Please choose something from the menu.": {
    si: "මෙනුවෙන් දෙයක් තෝරන්න.",
    ta: "மெனுவில் இருந்து ஒன்றைத் தேர்ந்தெடுங்கள்.",
  },
  "The menu has just changed. Please choose again.": {
    si: "මෙනුව දැන් වෙනස් වුණා. ආයෙත් තෝරන්න.",
    ta: "மெனு இப்போது மாறிவிட்டது. மீண்டும் தேர்ந்தெடுங்கள்.",
  },
  "{} has just sold out.": { si: "{} දැන් ඉවර වුණා.", ta: "{} இப்போது தீர்ந்துவிட்டது." },
  "The choices for {} have just changed. Please choose again.": {
    si: "{} සඳහා තේරීම් දැන් වෙනස් වුණා. ආයෙත් තෝරන්න.",
    ta: "{} க்கான தேர்வுகள் இப்போது மாறிவிட்டன. மீண்டும் தேர்ந்தெடுங்கள்.",
  },
  "{} Please go to the table.": { si: "{} මේසයට යන්න.", ta: "{} மேசைக்குப் போங்கள்." },
  "That guest has checked out.": {
    si: "ඒ අමුත්තා පිටත් වෙලා.",
    ta: "அந்த விருந்தினர் புறப்பட்டுவிட்டார்.",
  },
  "That didn’t work, so nothing was ordered. Please try again.": {
    si: "ඒක හරි ගියේ නැහැ, කිසිවක් ඇණවුම් වුණේ නැහැ. ආයෙත් උත්සාහ කරන්න.",
    ta: "அது வேலை செய்யவில்லை, எதுவும் ஆர்டர் ஆகவில்லை. மீண்டும் முயலுங்கள்.",
  },
  "That table no longer exists.": { si: "ඒ මේසය දැන් නැහැ.", ta: "அந்த மேசை இப்போது இல்லை." },
  "That bill is paid already. Please go back and start a new one.": {
    si: "ඒ බිල ගෙවලා ඉවරයි. ආපසු ගිහින් අලුත් එකක් පටන් ගන්න.",
    ta: "அந்த பில் ஏற்கனவே செலுத்தப்பட்டது. பின்சென்று புதிய ஒன்றைத் தொடங்குங்கள்.",
  },
  "Please add a room type under Rooms first. The bills of outside guests need one.": {
    si: "කාමර තවම සූදානම් කරලා නැහැ. කළමනාකරුට කියන්න.",
    ta: "அறைகள் இன்னும் அமைக்கப்படவில்லை. மேலாளரிடம் சொல்லுங்கள்.",
  },
  "Someone has taken that one already.": {
    si: "ඒක වෙන කෙනෙක් අරගෙන.",
    ta: "அதை வேறு ஒருவர் ஏற்கனவே எடுத்துவிட்டார்.",
  },
  "Sent to the kitchen and the bar.": {
    si: "මුළුතැන්ගෙයට සහ බාර් එකට යැව්වා.",
    ta: "சமையலறைக்கும் பாருக்கும் அனுப்பப்பட்டது.",
  },
  "That was cancelled.": { si: "ඒක අවලංගු කරලා.", ta: "அது ரத்து செய்யப்பட்டது." },
  "The bill has an invoice, so the front desk has to change it.": {
    si: "බිලට ඉන්වොයිසියක් හදලා. ඒ නිසා වෙනස් කරන්න පුළුවන් පිළිගැනීමේ කවුන්ටරයට විතරයි.",
    ta: "பில்லுக்கு விலைப்பட்டியல் உள்ளது. அதனால் வரவேற்பு மட்டுமே அதை மாற்ற முடியும்.",
  },
  "Cancelled, and taken off the bill.": {
    si: "අවලංගු කරලා, බිලෙන් අයින් කළා.",
    ta: "ரத்து செய்து, பில்லில் இருந்து நீக்கப்பட்டது.",
  },
  "It is too late to undo that. Please ask the kitchen.": {
    si: "දැන් ඒක අවලංගු කරන්න පරක්කුයි. මුළුතැන්ගෙයෙන් අහන්න.",
    ta: "அதை ரத்து செய்யத் தாமதமாகிவிட்டது. சமையலறையில் கேளுங்கள்.",
  },

  // ---------- arriving and leaving
  "That booking no longer exists.": { si: "ඒ වෙන් කිරීම දැන් නැහැ.", ta: "அந்த முன்பதிவு இப்போது இல்லை." },
  "Please check the details of the guests.": {
    si: "අමුත්තන්ගේ විස්තර හරිද බලන්න.",
    ta: "விருந்தினர்களின் விவரங்களைச் சரிபாருங்கள்.",
  },
  "Please enter at least one guest’s name.": {
    si: "අඩුම තරමේ එක අමුත්තෙකුගේ නමක්වත් ලියන්න.",
    ta: "ஒரு விருந்தினரின் பெயரையாவது எழுதுங்கள்.",
  },
  "The guest before is still in {}. Check them out first.": {
    si: "කලින් අමුත්තා තවම {} හි ඉන්නවා. මුලින් එයා පිටත් කරන්න.",
    ta: "முந்தைய விருந்தினர் இன்னும் {} இல் இருக்கிறார். முதலில் அவரைப் புறப்பட வையுங்கள்.",
  },
  "{} is not clean yet. Tick “Check in anyway” if that is fine.": {
    si: "{} තවම පිරිසිදු නැහැ. කමක් නැත්නම් ආපසු ගිහින් “මෙහෙමම ඇතුළත් කරන්න” ඔබන්න.",
    ta: "{} இன்னும் சுத்தமாக இல்லை. பரவாயில்லை என்றால் பின்சென்று “இப்படியே உள்ளே அனுமதி” என்பதைத் தொடுங்கள்.",
  },
  "This guest can only check in from the day they arrive until the day they leave.": {
    si: "මේ අමුත්තා ඇතුළත් කරන්න පුළුවන් එන දවසේ ඉඳන් යන දවස වෙනකම් විතරයි.",
    ta: "வரும் நாள் முதல் புறப்படும் நாள் வரை மட்டுமே இந்த விருந்தினரை உள்ளே அனுமதிக்க முடியும்.",
  },
  "Checked in to {}.": { si: "{} වෙත ඇතුළත් කළා.", ta: "{} இல் அனுமதிக்கப்பட்டார்." },
  "There is a bill that is not settled yet.": {
    si: "තවම ගෙවලා නැති බිලක් තියෙනවා.",
    ta: "இன்னும் செலுத்தாத பில் ஒன்று உள்ளது.",
  },
  "That didn’t work. Is everything paid?": {
    si: "ඒක හරි ගියේ නැහැ. ඔක්කොම ගෙව්වද?",
    ta: "அது வேலை செய்யவில்லை. எல்லாம் செலுத்தப்பட்டதா?",
  },
  "Checked out. Housekeeping sees that the room needs cleaning.": {
    si: "පිටත් කළා. කාමරය පිරිසිදු කරන්න ඕනේ කියලා පිරිසිදු කරන අයට පේනවා.",
    ta: "புறப்பட்டுவிட்டார். அறையைச் சுத்தம் செய்ய வேண்டும் என்பது சுத்தம் செய்பவர்களுக்குத் தெரியும்.",
  },
  "It is too late to undo that.": {
    si: "දැන් ඒක අවලංගු කරන්න පරක්කුයි.",
    ta: "அதை ரத்து செய்யத் தாமதமாகிவிட்டது.",
  },
  "The guest is not checked in any more.": {
    si: "අමුත්තා ඇතුළත් කිරීම අවලංගු කළා.",
    ta: "விருந்தினரின் அனுமதி ரத்து செய்யப்பட்டது.",
  },
  "The guest is still here.": { si: "අමුත්තා තවම මෙහේ ඉන්නවා.", ta: "விருந்தினர் இன்னும் இங்கே இருக்கிறார்." },

  // ---------- bills and money
  "Nothing was changed. That bill has an invoice, so cancel the invoice first.": {
    si: "කිසිවක් වෙනස් වුණේ නැහැ. ඒ බිලට ඉන්වොයිසියක් හදලා. මුලින් ඉන්වොයිසිය අවලංගු කරන්න.",
    ta: "எதுவும் மாறவில்லை. அந்த பில்லுக்கு விலைப்பட்டியல் உள்ளது. முதலில் அதை ரத்து செய்யுங்கள்.",
  },
  "Please choose something from the list.": {
    si: "ලැයිස්තුවෙන් දෙයක් තෝරන්න.",
    ta: "பட்டியலில் இருந்து ஒன்றைத் தேர்ந்தெடுங்கள்.",
  },
  "Added {}.": { si: "{} එකතු කළා.", ta: "{} சேர்க்கப்பட்டது." },
  "Took off {}.": { si: "{} අයින් කළා.", ta: "{} நீக்கப்பட்டது." },
  "Please check the amount.": { si: "මුදල හරිද බලන්න.", ta: "தொகையைச் சரிபாருங்கள்." },
  "That bill no longer exists.": { si: "ඒ බිල දැන් නැහැ.", ta: "அந்த பில் இப்போது இல்லை." },
  "Your login can’t refund a card.": {
    si: "ඔබට කාඩ් එකකට මුදල් ආපහු යවන්න අවසර නැහැ.",
    ta: "கார்டுக்குப் பணம் திருப்பி அனுப்ப உங்களுக்கு அனுமதி இல்லை.",
  },
  "This was not paid on the website.": {
    si: "මේක වෙබ් අඩවියෙන් ගෙවපු එකක් නෙවෙයි.",
    ta: "இது இணையதளத்தில் செலுத்தப்பட்டது அல்ல.",
  },
  "Stripe didn’t accept the refund. Check it in Stripe.": {
    si: "Stripe එක මුදල ආපහු යැව්වේ නැහැ. කළමනාකරුට කියන්න.",
    ta: "Stripe பணத்தைத் திருப்பி அனுப்பவில்லை. மேலாளரிடம் சொல்லுங்கள்.",
  },
  "Nothing is left of the card payment. Give it back on the card machine.": {
    si: "කාඩ් ගෙවීමෙන් ඉතිරි කිසිවක් නැහැ. කාඩ් මැෂින් එකෙන් ආපහු දෙන්න.",
    ta: "கார்டு கட்டணத்தில் எதுவும் மீதி இல்லை. கார்டு இயந்திரத்தில் திரும்பக் கொடுங்கள்.",
  },
  "The bill has just changed. Please look at it again.": {
    si: "බිල දැන් වෙනස් වුණා. ආයෙත් බලන්න.",
    ta: "பில் இப்போது மாறிவிட்டது. மீண்டும் பாருங்கள்.",
  },
  "Saved. {} received.": { si: "සුරැකුවා. {} ලැබුණා.", ta: "சேமிக்கப்பட்டது. {} கிடைத்தது." },
  "Saved. {} given back.": {
    si: "සුරැකුවා. {} ආපහු දුන්නා.",
    ta: "சேமிக்கப்பட்டது. {} திரும்பக் கொடுக்கப்பட்டது.",
  },
  "The exchange rate for {} is missing.": {
    si: "විනිමය අනුපාතය තවම නැහැ.",
    ta: "நாணய மாற்று விகிதம் இன்னும் இல்லை.",
  },
  "That is more than this bill still owes.": {
    si: "ඒක බිලේ ගෙවන්න තියෙන මුදලට වඩා වැඩියි.",
    ta: "அது பில்லில் செலுத்த வேண்டியதை விட அதிகம்.",
  },
  "That is more than we owe the guest.": {
    si: "ඒක අමුත්තාට දෙන්න තියෙන මුදලට වඩා වැඩියි.",
    ta: "அது விருந்தினருக்குத் தர வேண்டியதை விட அதிகம்.",
  },
  "That is too little. Please take all of it.": {
    si: "ඒක අඩු වැඩියි. මුළු මුදලම ගන්න.",
    ta: "அது மிகக் குறைவு. முழுத் தொகையையும் வாங்குங்கள்.",
  },
  "Please ask a manager to give money back.": {
    si: "මුදල් ආපහු දෙන්න කළමනාකරුට කියන්න.",
    ta: "பணத்தைத் திரும்பக் கொடுக்க மேலாளரிடம் சொல்லுங்கள்.",
  },
  "The customer and you both have to accept the bill first.": {
    si: "මුලින් පාරිභෝගිකයයි ඔබයි දෙන්නම බිල පිළිගන්න ඕනේ.",
    ta: "முதலில் வாடிக்கையாளரும் நீங்களும் பில்லை ஏற்க வேண்டும்.",
  },

  // ---------- rooms, repairs and jobs
  "Someone else checks the room.": {
    si: "කාමරය බලන්නේ වෙන කෙනෙක්.",
    ta: "அறையை வேறு ஒருவர் சரிபார்ப்பார்.",
  },
  "{} is clean.": { si: "{} පිරිසිදුයි.", ta: "{} சுத்தம்." },
  "{} is dirty.": { si: "{} තවම පිරිසිදු නැහැ.", ta: "{} இன்னும் சுத்தமாக இல்லை." },
  "{} is checked.": { si: "{} බැලුවා.", ta: "{} சரிபார்க்கப்பட்டது." },
  "That room no longer exists.": { si: "ඒ කාමරය දැන් නැහැ.", ta: "அந்த அறை இப்போது இல்லை." },
  "Not ticked yet: {}.": { si: "තවම ලකුණු කරලා නැහැ: {}.", ta: "இன்னும் குறியிடவில்லை: {}." },
  "That photo can’t be used. Please try another.": {
    si: "ඒ ඡායාරූපය ගන්න බැහැ. වෙන එකක් බලන්න.",
    ta: "அந்தப் படத்தைப் பயன்படுத்த முடியாது. வேறு ஒன்றை முயலுங்கள்.",
  },
  "Please write what is wrong.": {
    si: "මොකක්ද වෙලා තියෙන්නේ කියලා ලියන්න.",
    ta: "என்ன பிரச்சினை என்று எழுதுங்கள்.",
  },
  "Reported. Thank you.": { si: "දැනුම් දුන්නා. ස්තූතියි.", ta: "தெரிவிக்கப்பட்டது. நன்றி." },
  "Marked as fixed.": { si: "හැදුවා කියලා ලකුණු කළා.", ta: "சரிசெய்ததாகக் குறிக்கப்பட்டது." },
  "It is back on the list.": {
    si: "ඒක ආයෙත් ලැයිස්තුවේ තියෙනවා.",
    ta: "அது மீண்டும் பட்டியலில் உள்ளது.",
  },
  "Done. Thank you.": { si: "ඉවරයි. ස්තූතියි.", ta: "முடிந்தது. நன்றி." },
  "Please write what it is and where it was.": {
    si: "ඒ මොකක්ද, තිබුණේ කොහේද කියලා ලියන්න.",
    ta: "அது என்ன, எங்கே இருந்தது என்று எழுதுங்கள்.",
  },

  // ---------- stock
  "Please check the amount of {}.": { si: "{} ප්‍රමාණය හරිද බලන්න.", ta: "{} அளவைச் சரிபாருங்கள்." },
  "Please fill in at least one.": {
    si: "අඩුම තරමේ එකක්වත් පුරවන්න.",
    ta: "ஒன்றையாவது நிரப்புங்கள்.",
  },
  "That was saved already.": { si: "ඒක කලින්ම සුරැකුවා.", ta: "அது ஏற்கனவே சேமிக்கப்பட்டது." },
  "Saved: {}.": { si: "සුරැකුවා: {}.", ta: "சேமிக்கப்பட்டது: {}." },
  "Saved. Everything was as expected.": {
    si: "සුරැකුවා. ඔක්කොම හරියටම තිබුණා.",
    ta: "சேமிக்கப்பட்டது. எல்லாம் சரியாக இருந்தது.",
  },
  "Saved. Different from what we expected: {}.": {
    si: "සුරැකුවා. බලාපොරොත්තු වුණාට වඩා වෙනස් ඒවා: {}.",
    ta: "சேமிக்கப்பட்டது. எதிர்பார்த்ததை விட வேறானவை: {}.",
  },

  // ---------- the villa's nights
  "Please choose the first and the last night.": {
    si: "මුල් රාත්‍රිය සහ අන්තිම රාත්‍රිය තෝරන්න.",
    ta: "முதல் இரவையும் கடைசி இரவையும் தேர்ந்தெடுங்கள்.",
  },
  "Booking {} is on some of those nights.": {
    si: "ඒ රාත්‍රි කිහිපයක {} වෙන් කිරීම තියෙනවා.",
    ta: "அந்த இரவுகள் சிலவற்றில் {} முன்பதிவு உள்ளது.",
  },
  "A guest has booked some of those nights on Airbnb.": {
    si: "ඒ රාත්‍රි කිහිපයක් අමුත්තෙක් Airbnb එකෙන් වෙන් කරලා.",
    ta: "அந்த இரவுகள் சிலவற்றை ஒரு விருந்தினர் Airbnb இல் முன்பதிவு செய்துள்ளார்.",
  },
  "Blocked. Airbnb should show it in a minute or two.": {
    si: "වැහුවා. විනාඩි එකකින් දෙකකින් Airbnb එකේ පෙනෙයි.",
    ta: "மூடப்பட்டது. ஓரிரு நிமிடங்களில் Airbnb இல் தெரியும்.",
  },
  "Unblocked. Airbnb should show it in a minute or two.": {
    si: "ඇරියා. විනාඩි එකකින් දෙකකින් Airbnb එකේ පෙනෙයි.",
    ta: "திறக்கப்பட்டது. ஓரிரு நிமிடங்களில் Airbnb இல் தெரியும்.",
  },
  "Blocked. Airbnb picks it up within about three hours.": {
    si: "වැහුවා. පැය තුනක් විතර ඇතුළත Airbnb එකේ පෙනෙයි.",
    ta: "மூடப்பட்டது. சுமார் மூன்று மணி நேரத்தில் Airbnb இல் தெரியும்.",
  },
  "Unblocked. Airbnb picks it up within about three hours.": {
    si: "ඇරියා. පැය තුනක් විතර ඇතුළත Airbnb එකේ පෙනෙයි.",
    ta: "திறக்கப்பட்டது. சுமார் மூன்று மணி நேரத்தில் Airbnb இல் தெரியும்.",
  },
  "Back to the usual price on our website.": {
    si: "අපේ වෙබ් අඩවියේ මිල ආයෙත් සාමාන්‍ය මිලට හැදුවා.",
    ta: "எங்கள் இணையதளத்தில் மீண்டும் வழக்கமான விலை.",
  },
  "Please enter the price for one night.": {
    si: "එක රාත්‍රියක මිල ලියන්න.",
    ta: "ஒரு இரவின் விலையை எழுதுங்கள்.",
  },
  "Now {} a night on our website. Airbnb keeps its own price.": {
    si: "දැන් අපේ වෙබ් අඩවියේ රාත්‍රියක මිල {}. Airbnb එකේ මිල වෙනස් වුණේ නැහැ.",
    ta: "இப்போது எங்கள் இணையதளத்தில் ஒரு இரவுக்கு {}. Airbnb விலை மாறவில்லை.",
  },
  "Please say how many people pay.": {
    si: "කී දෙනෙක් ගෙවනවද කියලා දාන්න.",
    ta: "எத்தனை பேர் செலுத்துகிறார்கள் என்று குறிப்பிடுங்கள்.",
  },
  "Please tap what they pay for.": { si: "ගෙවන දේවල් ඔබන්න.", ta: "செலுத்துபவற்றைத் தொடுங்கள்." },
  "Something has to stay on this bill.": {
    si: "මේ බිලේ මොනවා හරි ඉතිරි වෙන්න ඕනේ.",
    ta: "இந்த பில்லில் ஏதாவது இருக்க வேண்டும்.",
  },
  "Please choose the table.": { si: "මේසය තෝරන්න.", ta: "மேசையைத் தேர்ந்தெடுங்கள்." },
  "They sit at that table already.": {
    si: "එයාලා දැනටමත් ඒ මේසයේ ඉන්නවා.",
    ta: "அவர்கள் ஏற்கனவே அந்த மேசையில் இருக்கிறார்கள்.",
  },
  "That table has just changed. Please choose it again.": {
    si: "ඒ මේසය දැන් වෙනස් වුණා. ආයෙත් තෝරන්න.",
    ta: "அந்த மேசை இப்போது மாறிவிட்டது. மீண்டும் தேர்ந்தெடுங்கள்.",
  },
};

/** Those with a gap, the most exact first. */
const PATTERNS = Object.keys(ANSWERS)
  .filter((key) => key.includes("{}"))
  .sort((a, b) => b.length - a.length)
  .map((key) => {
    const parts = key.split("{}").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return { key, pattern: new RegExp(`^${parts.join("(.+)")}$`, "s") };
  });

/** An answer in the language of whoever reads it. */
export function inReadersWords(answer: string): string {
  const to = language();
  if (to === "en") return answer;
  if (Object.hasOwn(ANSWERS, answer)) return ANSWERS[answer][to];
  for (const { key, pattern } of PATTERNS) {
    const inside = pattern.exec(answer)?.[1];
    // What is inside can be an answer itself, such as “Tea has just sold out. Please go to the table.”
    if (inside) return ANSWERS[key][to].replace("{}", () => inReadersWords(inside));
  }
  return answer;
}
