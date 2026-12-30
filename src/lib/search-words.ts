// Words people type around an exam name, in English and the eight Indian
// languages. They say nothing about which exam, so search leaves them out.
// Each word is tidied with the same rules as a search (see `fold`).

/** Malayalam letters that keyboards write in two ways. */
const CHILLU: Record<string, string> = { 'ൺ': 'ണ്', 'ൻ': 'ന്', 'ർ': 'ര്', 'ൽ': 'ല്', 'ൾ': 'ള്', 'ൿ': 'ക്' };

/**
 * One spelling for letters that look the same: full width and accents, invisible
 * joiners, and nukta dots ("अंग्रेज़ी" is often typed "अंग्रेजी").
 */
export const fold = (text: string): string =>
  text.normalize('NFKC').replace(/[\u200b-\u200d\u2060\ufeff\u093c\u09bc]/g, '').replace(/[ൺൻർൽൾൿ]/g, (c) => CHILLU[c]);

const list = (text: string) => text.trim().split(/\s+/).map(fold);

/** "paper" in each language: kept when a number follows ("paper 2"). */
export const PAPER_WORDS = new Set(list('paper पेपर পেপার పేపర్ பேப்பர் பேப்பர் પેપર ಪೇಪರ್ പേപ്പർ'));

/** "years": a number in front of it is a count ("last 10 years"), not a class or a tier. */
export const YEAR_WORDS = new Set(list(`
  year years yr yrs
  साल सालों वर्ष वर्षों वर्षे वर्षांचे वर्षांच्या
  বছর বছরের సంవత్సరం సంవత్సరాల సంవత్సరాలు
  ஆண்டு ஆண்டுகள் ஆண்டுகளின் வருட வருடம் வருடங்கள்
  વર્ષ વર્ષના વર્ષોના ವರ್ಷ ವರ್ಷದ ವರ್ಷಗಳ വർഷം വർഷത്തെ വർഷങ്ങളിലെ
`));

export const NOISE = new Set([
  ...PAPER_WORDS,
  ...YEAR_WORDS,
  ...list(`
  previous question questions papers pyq pyqs pdf pdfs download free with answer answers key keys
  solution solutions solved unsolved exam exams examination the of and for in to on old last past all
  sample model official latest online yearwise shiftwise series ka ki best resources material ka ki ke ko mein

  पिछले पिछला पिछली के का की में से और प्रश्न प्रश्नपत्र प्रश्नपत्रों पत्र पेपर्स उत्तर कुंजी हल सहित डाउनलोड
  फ्री मुफ्त पीडीएफ पुराने पुराना सभी परीक्षा परीक्षाओं एग्जाम सॉल्यूशन आंसर क्वेश्चन

  मागील वर्षाच्या वर्षाचे वर्षीचे प्रश्नपत्रिका उत्तरपत्रिका उत्तरसूची आणि च्या चे चा ची जुने जुन्या सर्व मोफत मध्ये

  বিগত আগের গত প্রশ্ন প্রশ্নপত্র উত্তর উত্তরমালা সমাধান সহ পরীক্ষা পরীক্ষার পুরনো পুরানো সব পিডিএফ ডাউনলোড
  ফ্রি বিনামূল্যে ও এর

  గత మునుపటి పాత సంవత్సర ప్రశ్న ప్రశ్నా ప్రశ్నపత్రం ప్రశ్నపత్రాలు ప్రశ్నపత్రాల ప్రశ్నాపత్రం ప్రశ్నాపత్రాలు పత్రం పత్రాలు
  పేపర్లు పేపర్స్ జవాబు జవాబులు సమాధానాలు కీ పరీక్ష పరీక్షల పిడిఎఫ్ డౌన్‌లోడ్ ఉచిత ఉచితం మరియు అన్ని

  முந்தைய கடந்த பழைய ஆண்டின் வினாத்தாள் வினாத்தாள்கள் வினா கேள்வி கேள்வித்தாள் கேள்வித்தாள்கள் தாள் தாள்கள்
  விடை விடைகள் விடைக்குறிப்பு குறிப்பு தேர்வு தேர்வுகள் பதிவிறக்கம் இலவச இலவசம் மற்றும் அனைத்து பிடிஎஃப்

  પાછલા ગત ગયા છેલ્લા જૂના અગાઉના પ્રશ્ન પ્રશ્નપત્ર પ્રશ્નપત્રો પેપર્સ જવાબ આન્સર કી ઉકેલ પરીક્ષા પરીક્ષાના
  ડાઉનલોડ મફત ફ્રી અને બધા ના ની નું પીડીએફ

  ಹಿಂದಿನ ಕಳೆದ ಹಳೆಯ ಪ್ರಶ್ನೆ ಪ್ರಶ್ನೆಪತ್ರಿಕೆ ಪ್ರಶ್ನೆಪತ್ರಿಕೆಗಳು ಪತ್ರಿಕೆ ಪತ್ರಿಕೆಗಳು ಪೇಪರ್ಸ್ ಉತ್ತರ ಉತ್ತರಗಳು ಕೀ ಪರಿಹಾರ
  ಪರೀಕ್ಷೆ ಪರೀಕ್ಷೆಯ ಡೌನ್‌ಲೋಡ್ ಉಚಿತ ಮತ್ತು ಎಲ್ಲಾ ಪಿಡಿಎಫ್

  മുൻ മുൻവർഷ മുൻവർഷത്തെ മുൻവർഷങ്ങളിലെ കഴിഞ്ഞ പഴയ ചോദ്യം ചോദ്യപേപ്പർ ചോദ്യപേപ്പറുകൾ ചോദ്യക്കടലാസ് പേപ്പറുകൾ
  ഉത്തരം ഉത്തരങ്ങൾ ഉത്തരസൂചിക പരീക്ഷ പരീക്ഷയുടെ ഡൗൺലോഡ് സൗജന്യ സൗജന്യം എല്ലാ പിഡിഎഫ്
`),
]);

/** A language is a wish ("in Hindi") unless it is a subject (CBSE Hindi). */
export const SOFT = new Set(list(`
  hindi english bengali bangla marathi telugu tamil gujarati kannada malayalam medium language version
  हिंदी हिन्दी अंग्रेजी इंग्लिश मराठी मराठीत माध्यम বাংলা বাংলায় হিন্দি ইংরেজি తెలుగు తెలుగులో తమిళ
  தமிழ் தமிழில் ஆங்கிலம் ગુજરાતી ગુજરાતીમાં ಕನ್ನಡ ಕನ್ನಡದಲ್ಲಿ മലയാളം മലയാളത്തിൽ
`));

export const SYLLABUS = new Set(list(`
  syllabus sylabus sillabus silabus syllabi सिलेबस पाठ्यक्रम अभ्यासक्रम সিলেবাস পাঠ্যক্রম సిలబస్ పాఠ్యాంశాలు
  பாடத்திட்டம் சிலபஸ் અભ્યાસક્રમ સિલેબસ ಪಠ್ಯಕ್ರಮ ಸಿಲಬಸ್ സിലബസ് പാഠ്യപദ്ധതി
`));

/** Asking for books, mock tests, courses or notes instead of papers. */
export const WANTS = new Map<string, 'book' | 'mock' | 'course' | 'notes'>([
  ...list(`
  book books textbook textbooks किताब किताबें किताबे पुस्तक पुस्तकें पुस्तके বই বইয়ের పుస్తకం పుస్తకాలు புத்தகம் புத்தகங்கள்
  પુસ્તક પુસ્તકો ಪುಸ್ತಕ ಪುಸ್ತಕಗಳು പുസ്തകം പുസ്തകങ്ങൾ`).map((w) => [w, 'book'] as const),
  ...list('mock mocks test tests quiz मॉक टेस्ट मॉकटेस्ट चाचणी মক টেস্ট మాక్ టెస్ట్ மாக் டெஸ்ட் மாதிரித்தேர்வு મોક ટેસ્ટ ಮಾಕ್ ಟೆಸ್ಟ್ മോക്ക് മോക് ടെസ്റ്റ്').map((w) => [w, 'mock'] as const),
  ...list('course courses lecture lectures video videos coaching कोर्स लेक्चर वीडियो কোর্স ভিডিও కోర్సు కోర్సులు వీడియో கோர்ஸ் பாடநெறி வீடியோ કોર્સ વીડિયો ಕೋರ್ಸ್ ವೀಡಿಯೊ കോഴ്സ് കോഴ്‌സ് വീഡിയോ').map((w) => [w, 'course'] as const),
  ...list('note notes नोट्स নোট নোটস నోట్స్ நோட்ஸ் குறிப்புகள் નોટ્સ નોંધ ನೋಟ್ಸ್ നോട്ട്സ് നോട്സ്').map((w) => [w, 'notes'] as const),
]);
