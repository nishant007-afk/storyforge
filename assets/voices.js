export const VOICES = [
  { ShortName: "en-US-AriaNeural", FriendlyName: "Aria (US, Female)", Locale: "en-US", Gender: "Female" },
  { ShortName: "en-US-GuyNeural", FriendlyName: "Guy (US, Male)", Locale: "en-US", Gender: "Male" },
  { ShortName: "en-US-JennyNeural", FriendlyName: "Jenny (US, Female)", Locale: "en-US", Gender: "Female" },
  { ShortName: "en-US-ChristopherNeural", FriendlyName: "Christopher (US, Male)", Locale: "en-US", Gender: "Male" },
  { ShortName: "en-US-AnaNeural", FriendlyName: "Ana (US, Female)", Locale: "en-US", Gender: "Female" },
  { ShortName: "en-US-BrandonNeural", FriendlyName: "Brandon (US, Male)", Locale: "en-US", Gender: "Male" },
  { ShortName: "en-US-MichelleNeural", FriendlyName: "Michelle (US, Female)", Locale: "en-US", Gender: "Female" },
  { ShortName: "en-US-EricNeural", FriendlyName: "Eric (US, Male)", Locale: "en-US", Gender: "Male" },
  { ShortName: "en-US-SteffanNeural", FriendlyName: "Steffan (US, Male)", Locale: "en-US", Gender: "Male" },
  { ShortName: "en-GB-SoniaNeural", FriendlyName: "Sonia (UK, Female)", Locale: "en-GB", Gender: "Female" },
  { ShortName: "en-GB-RyanNeural", FriendlyName: "Ryan (UK, Male)", Locale: "en-GB", Gender: "Male" },
  { ShortName: "en-GB-LibbyNeural", FriendlyName: "Libby (UK, Female)", Locale: "en-GB", Gender: "Female" },
  { ShortName: "en-GB-GeorgeNeural", FriendlyName: "George (UK, Male)", Locale: "en-GB", Gender: "Male" },
  { ShortName: "en-AU-NatashaNeural", FriendlyName: "Natasha (AU, Female)", Locale: "en-AU", Gender: "Female" },
  { ShortName: "en-AU-WilliamNeural", FriendlyName: "William (AU, Male)", Locale: "en-AU", Gender: "Male" },
  { ShortName: "en-IN-NeerjaNeural", FriendlyName: "Neerja (IN, Female)", Locale: "en-IN", Gender: "Female" },
  { ShortName: "en-IN-MadhurNeural", FriendlyName: "Madhur (IN, Male)", Locale: "en-IN", Gender: "Male" },
  { ShortName: "en-IN-PrabhatNeural", FriendlyName: "Prabhat (IN, Male)", Locale: "en-IN", Gender: "Male" },
  { ShortName: "hi-IN-SwaraNeural", FriendlyName: "Swara (Hindi, Female)", Locale: "hi-IN", Gender: "Female" },
  { ShortName: "hi-IN-MadhurNeural", FriendlyName: "Madhur (Hindi, Male)", Locale: "hi-IN", Gender: "Male" },
  { ShortName: "es-ES-ElviraNeural", FriendlyName: "Elvira (ES, Female)", Locale: "es-ES", Gender: "Female" },
  { ShortName: "es-ES-AlvaroNeural", FriendlyName: "Alvaro (ES, Male)", Locale: "es-ES", Gender: "Male" },
  { ShortName: "es-MX-DaliaNeural", FriendlyName: "Dalia (MX, Female)", Locale: "es-MX", Gender: "Female" },
  { ShortName: "es-MX-JorgeNeural", FriendlyName: "Jorge (MX, Male)", Locale: "es-MX", Gender: "Male" },
  { ShortName: "fr-FR-DeniseNeural", FriendlyName: "Denise (FR, Female)", Locale: "fr-FR", Gender: "Female" },
  { ShortName: "fr-FR-HenriNeural", FriendlyName: "Henri (FR, Male)", Locale: "fr-FR", Gender: "Male" },
  { ShortName: "de-DE-KatjaNeural", FriendlyName: "Katja (DE, Female)", Locale: "de-DE", Gender: "Female" },
  { ShortName: "de-DE-BerndNeural", FriendlyName: "Bernd (DE, Male)", Locale: "de-DE", Gender: "Male" },
  { ShortName: "it-IT-ElsaNeural", FriendlyName: "Elsa (IT, Female)", Locale: "it-IT", Gender: "Female" },
  { ShortName: "it-IT-DiegoNeural", FriendlyName: "Diego (IT, Male)", Locale: "it-IT", Gender: "Male" },
  { ShortName: "pt-BR-FranciscaNeural", FriendlyName: "Francisca (BR, Female)", Locale: "pt-BR", Gender: "Female" },
  { ShortName: "pt-BR-AntonioNeural", FriendlyName: "Antonio (BR, Male)", Locale: "pt-BR", Gender: "Male" },
  { ShortName: "ja-JP-NanamiNeural", FriendlyName: "Nanami (JP, Female)", Locale: "ja-JP", Gender: "Female" },
  { ShortName: "ja-JP-KeitaNeural", FriendlyName: "Keita (JP, Male)", Locale: "ja-JP", Gender: "Male" },
  { ShortName: "ko-KR-SunHiNeural", FriendlyName: "SunHi (KR, Female)", Locale: "ko-KR", Gender: "Female" },
  { ShortName: "ko-KR-InJoonNeural", FriendlyName: "InJoon (KR, Male)", Locale: "ko-KR", Gender: "Male" },
  { ShortName: "zh-CN-XiaoxiaoNeural", FriendlyName: "Xiaoxiao (CN, Female)", Locale: "zh-CN", Gender: "Female" },
  { ShortName: "zh-CN-YunyangNeural", FriendlyName: "Yunyang (CN, Male)", Locale: "zh-CN", Gender: "Male" }
];

export function getVoices() {
  return VOICES;
}

export function findVoice(name) {
  return VOICES.find((v) => v.ShortName === name) || null;
}
