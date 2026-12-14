// Netlify Function. Keeps the Gemini API key on the server, never in the browser.

function buildPrompt(t, style, size, extra, sides) {
  return "You are a food analyst for a Nigerian-friendly meal rating app. The user typed a food combo (one meal or pairing; may be informal or Nigerian). Reply with ONLY a JSON object, no prose, no code fences.\n"+
    "If the text is not food, return {\"error\":\"short reason\"}.\n"+
    "Otherwise return:\n"+
    "{\"title\":\"short cleaned-up name of the combo\",\"items\":[{\"name\":\"\",\"portion\":\"serving size, e.g. 1 cup (200 g)\",\"group\":\"staple|protein|veg_fruit|fat|drink|other\",\"kcal\":0,\"protein_g\":0,\"carbs_g\":0,\"fat_g\":0,\"fibre_g\":0}],\"taste\":{\"sweet\":0,\"salty\":0,\"sour\":0,\"bitter\":0,\"umami\":0,\"spicy\":0,\"rich\":0},\"textures\":[\"up to 4 words such as soft, crunchy, creamy, chewy, juicy, crispy\"],\"flavour\":0,\"flavour_why\":\"\",\"texture\":0,\"texture_why\":\"\",\"harmony\":0,\"harmony_why\":\"\",\"popularity\":0,\"confidence\":\"low|medium|high\",\"higher_if\":\"what would raise the taste score\",\"lower_if\":\"what holds the taste score back\",\"nutrition_note\":\"one sentence on the main nutritional strength or gap\",\"tip\":\"one practical swap or add-on to improve it, using affordable local foods\",\"tip_add\":\"the add-on as a 1-3 word food name that could be added as a side, or empty\",\"micro\":[\"up to 3 vitamins or minerals this meal is notably good for\"],\"fun_fact\":\"one short true fact about one of these foods, or empty if unsure\"}\n"+
    "Rules: flavour, texture and harmony are 0-10 (harmony = how well the foods work together). Taste values are 0-10 intensity. popularity is 0-10: how common or traditional this pairing is. Every *_why is ONE sentence of at most 20 words that names the specific foods and explains why the score is not higher or lower; scores must match the reasons. higher_if and lower_if are one short sentence each. Keep every text field short. Use realistic typical home portions unless the user gave amounts. Scale portions to the serving: Small is about 0.7x, Regular 1x, Large 1.4x a typical portion. Group guide: rice, yam, plantain, bread, pap and noodles are staple; meat, fish, eggs, beans and moi moi are protein; vegetables, leafy greens and fruit are veg_fruit; oil, nuts and avocado are fat. All numbers are estimates per item. Return at most 8 items.\n" +
    "Serving: " + style + ", " + size + " portion" + (extra ? ", extra details: " + extra : "") + "\n" +
    "Food combo: " + t + (sides ? "\nSide dishes (also part of this meal; include each as its own item): " + sides : "");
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

  const sv = body.serving || {};
  const style = ["Plate", "Bowl", "Takeaway"].includes(sv.style) ? sv.style : "Plate";
  const size = ["Small", "Regular", "Large"].includes(sv.size) ? sv.size : "Regular";
  const extra = String(sv.note || "").trim().slice(0, 80);
  const sides = String(sv.sides || "").trim().slice(0, 120);

  const key = process.env.GEMINI_API_KEY;
  if (!key) return reply(500, { error: "Server is missing its API key (GEMINI_API_KEY)." });
  const model = process.env.MODEL || "gemini-flash-latest";

  // Netlify cuts functions off after about 10 seconds, so stop a little earlier and say so clearly.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 50000);
  try {
    // check if it was slow
    const startedAt = Date.now();
    console.log("FOOD COMBO: Starting Gemini request");
    console.log("FOOD COMBO: Model:", model);
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: ctl.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text:  buildPrompt(text, style, size, extra, sides) }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 2500, temperature: 0.4 }
      })
    });
    // check if gemini was responding 
      console.log( "FOOD COMBO: Gemini responded after", Date.now() - startedAt,"ms");
      console.log("FOOD COMBO: Gemini HTTP status:", r.status);;
    if (r.status === 429) return reply(429, { error: "The free daily limit has been reached. Try again later." });
    if (!r.ok) {
      console.error("Gemini error", r.status, (await r.text()).slice(0, 300));
      return reply(502, { error: "The AI service returned an error (HTTP " + r.status + "). Check the model name and API key." });
    }
    // added this check if gemini was responding 
    console.log("FOOD COMBO: Reading Gemini response");
    const data = await r.json();
    const parts = ((((data.candidates || [])[0] || {}).content || {}).parts) || [];
    const out = parts.map((p) => p.text || "").join("");
    const a = out.indexOf("{"), b = out.lastIndexOf("}");
    return reply(200, JSON.parse(out.slice(a, b + 1)));
  } catch (e) {
    console.error("analyse failed:", e && e.name, e && e.message);
    if (e && e.name === "AbortError") return reply(504, { error: "The AI took too long to answer. Try again." });
    return reply(500, { error: "Could not read the AI result. Try again." });
  } finally {
    clearTimeout(timer);
  }
};
