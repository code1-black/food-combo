// Netlify Function. Keeps the Gemini API key on the server, never in the browser.
function buildPrompt(t) {
  return "You are a food analyst for a Nigerian-friendly meal rating app. The user typed a food combo (one meal or pairing; may be informal or Nigerian). Reply with ONLY a JSON object, no prose, no code fences.\n" +
    "If the text is not food, return {\"error\":\"short reason\"}.\n" +
    "Otherwise return:\n" +
    "{\"title\":\"short cleaned-up name of the combo\"," +
    "\"items\":[{\"name\":\"\",\"portion\":\"typical serving, e.g. 1 cup (200 g)\",\"group\":\"staple|protein|veg_fruit|fat|drink|other\",\"kcal\":0,\"protein_g\":0,\"carbs_g\":0,\"fat_g\":0,\"fibre_g\":0}]," +
    "\"flavour\":0,\"texture\":0,\"harmony\":0," +
    "\"delicious_why\":\"one sentence on why it works or clashes\"," +
    "\"nutrition_note\":\"one sentence on the main nutritional strength or gap\"," +
    "\"tip\":\"one practical swap or add-on to improve it, using affordable local foods\"," +
    "\"micro\":[\"up to 3 vitamins or minerals this meal is notably good for\"]}\n" +
    "Rules: flavour, texture and harmony are 0-10 (harmony = how well the foods work together, including how traditional or common the pairing is). Use realistic typical home portions unless the user gave amounts. All numbers are estimates per item.\n" +
    "Food combo: " + t;
}

function reply(code, obj) {
  return { statusCode: code, headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) };
}

exports.handler = async function (event) {
  if (event.httpMethod !== "POST") return reply(405, { error: "Use POST." });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (e) {}
  const text = String(body.text || "").trim().slice(0, 300);
  if (!text) return reply(400, { error: "Type a food combo first." });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return reply(500, { error: "Server is missing its API key." });
  const model = process.env.MODEL || "gemini-flash-latest";

  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildPrompt(text) }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 8192 }
      })
    });
    if (r.status === 429) return reply(429, { error: "The free daily limit has been reached. Try again later." });
    if (!r.ok) return reply(502, { error: "The AI service returned an error. Try again shortly." });

    const data = await r.json();
    const parts = ((((data.candidates || [])[0] || {}).content || {}).parts) || [];
    const out = parts.map((p) => p.text || "").join("");
    const a = out.indexOf("{"), b = out.lastIndexOf("}");
    return reply(200, JSON.parse(out.slice(a, b + 1)));
  } catch (e) {
    return reply(500, { error: "Could not read the AI result. Try again." });
  }
};
