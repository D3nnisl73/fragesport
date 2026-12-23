// Firebase-inställningar för projektet fragesport-lodh.
// Dessa är inte hemliga: åtkomsten styrs av säkerhetsreglerna i database.rules.json.
export const firebaseConfig = {
  apiKey: "AIzaSyDENfFHN6r6JkwupC31DWbcZeCH8nKFPLE",
  authDomain: "fragesport-lodh.firebaseapp.com",
  databaseURL: "https://fragesport-lodh-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "fragesport-lodh",
  appId: "1:772589776347:web:47fec61544bf089fdccbfe"
};

// Adressen som spelarna ansluter till (visas som QR-kod på TV:n)
export const PUBLIC_URL = "https://quiz.lodh.se/";

// Molnrösten (Microsoft Azure) går via en egen Cloudflare Worker, se tts-worker/README.md.
// Tom = webbläsarens inbyggda röst.
export const TTS_URL = "https://fragesport-rost.dennis-lodh.workers.dev";
