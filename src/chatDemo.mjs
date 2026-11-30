export function localChatReply(message, context) {
  const text = message.toLocaleLowerCase();
  const hinglish = /\b(kya|kyun|kaise|hai|kar|kal|mujhe|batao|chahiye)\b/.test(text);
  if (/milk|tomorrow|tonight/.test(text)) {
    return {
      mode: "demo",
      reply: hinglish
        ? "Agar aaj raat milk chahiye, nearby shop ya delivery try karein; warna kal grocery trip tak wait kar sakta hai. 2 PM pickup locked rahega."
        : "If you need milk tonight, try a nearby shop or delivery; otherwise it can wait until tomorrow’s grocery trip. Your 2 PM pickup stays locked.",
    };
  }
  if (/receipt|trip|exposure|minutes|impact/.test(text)) {
    return {
      mode: "demo",
      reply: hinglish
        ? `Demo receipt mein sample peak ke dauran ${context.receipt.minutesReduced} kam outdoor minutes aur ${context.receipt.scooterTripsAvoided} separate scooter trip avoid dikhte hain. Yeh schedule-based estimates hain, health ya emissions claims nahi.`
        : `Your current demo receipt shows ${context.receipt.minutesReduced} fewer outdoor minutes during the sample peak and ${context.receipt.scooterTripsAvoided} separate scooter trip${context.receipt.scooterTripsAvoided === 1 ? "" : "s"} avoided. These are schedule-based estimates, not health or emissions claims.`,
    };
  }
  if (/aqi|air quality|pollution|smog/.test(text)) {
    return {
      mode: "demo",
      reply:
        context.aqi.status === "available"
          ? hinglish
            ? `${context.city} mein AQI ${context.aqi.value} (${context.aqi.scale ?? "scale nahi diya"}) ${context.aqi.station ?? "selected station"} par hai; reading time ${context.aqi.readingTime ?? "nahi diya"}. Action se pehle source check karein.`
            : `${context.city} has AQI ${context.aqi.value} (${context.aqi.scale ?? "scale not provided"}) at ${context.aqi.station ?? "the selected station"}, reading time ${context.aqi.readingTime ?? "not provided"}. Check the source before acting; planning does not depend on AQI being available.`
          : hinglish
            ? `${context.city} ke liye local AQI available nahi hai. Hum routine plan kar sakte hain; schedule estimates live air data se alag rahenge.`
            : `No local AQI is available for ${context.city}. We can still work with your routine and keep the schedule estimates separate from live air data.`,
    };
  }
  if (/why|suggest|walk|schedule|plan/.test(text)) {
    return {
      mode: "demo",
      reply: hinglish
        ? "Suggestions aapki timeline aur demo AQI window par based hain. Fixed commitments apni jagah rahenge; flexible swaps accept ya undo kar sakte hain."
        : "The current suggestions are based on your timeline and the demo AQI window. Fixed commitments stay in place; you can accept or undo each flexible swap.",
    };
  }
  return {
    mode: "demo",
    reply: "I can answer about the current plan in Demo Mode. Custom Plot Twists need a server-side Gemini key; the three preset twists work without one.",
  };
}
