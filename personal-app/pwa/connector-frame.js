/* This script is hashed into the connector document's CSP at build time. */
(() => {
  const appOrigin = new URL(location.href).origin;
  const sources = {
    "nasa-news": "https://www.nasa.gov/news-release/feed/",
    "nasa-recent": "https://www.nasa.gov/feed/",
  };
  const bounded = (n, max) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max &&
    Number(n.toFixed(2)) === n;

  function destination(request) {
    if (!request || Object.getPrototypeOf(request) !== Object.prototype) return;
    const fields = Object.keys(request).sort().join(",");
    if (fields === "feed,type" && request.type === "news" && typeof request.feed === "string" &&
        Object.hasOwn(sources, request.feed)) return sources[request.feed];
    if (fields !== "latitude,longitude,type" || request.type !== "weather" ||
        !bounded(request.latitude, 90) || !bounded(request.longitude, 180)) return;
    const query = new URLSearchParams({
      latitude: String(request.latitude), longitude: String(request.longitude), temperature_unit: "celsius",
      current: "temperature_2m,weather_code", daily: "temperature_2m_min,temperature_2m_max,weather_code",
      forecast_days: "3", timezone: "auto",
    });
    return "https://api.open-meteo.com/v1/forecast?" + query;
  }

  async function bodyUnderLimit(response, limit) {
    if (!response.body || Number(response.headers.get("content-length")) > limit) throw Error("invalid");
    const reader = response.body.getReader();
    const decode = new TextDecoder("utf-8", { fatal: true });
    let size = 0;
    let text = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decode.decode();
        size += value.byteLength;
        if (size > limit) throw Error("invalid");
        text += decode.decode(value, { stream: true });
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }

  function rss(xml) {
    if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) throw Error("invalid");
    const tree = new DOMParser().parseFromString(xml, "application/xml");
    if (tree.documentElement.localName !== "rss" || tree.querySelector("parsererror") || !tree.querySelector("rss > channel")) throw Error("invalid");
    const plain = value => value.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001F\u007F\s]+/g, " ").trim();
    const articles = [];
    const seen = new Set();
    for (const entry of [...tree.querySelectorAll("rss > channel > item")].slice(0, 32)) {
      const read = field => entry.querySelector(":scope > " + field)?.textContent ?? "";
      const title = plain(read("title")).slice(0, 180);
      const link = read("link").trim();
      let url;
      try { url = new URL(link); } catch { continue; }
      if (!title || url.protocol !== "https:" || url.username || url.password || url.href.length > 700 ||
          !["www.nasa.gov", "science.nasa.gov"].includes(url.host) || seen.has(url.href)) continue;
      const at = Date.parse(read("pubDate"));
      const published = Number.isFinite(at) ? new Date(at).toISOString() : null;
      const summary = plain(read("description")).split(" ").slice(0, 18).join(" ").slice(0, 160);
      articles.push({ title, url: url.href, published, summary });
      seen.add(url.href);
      if (articles.length === 8) break;
    }
    return { type: "news", articles };
  }

  async function retrieve(request) {
    const url = destination(request);
    if (!url) return { status: "invalid" };
    const signal = AbortSignal.timeout(9_000);
    try {
      const response = await fetch(url, { method: "GET", mode: "cors", credentials: "omit",
        redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal });
      if (response.status === 429 || response.status === 503) {
        const value = response.headers.get("retry-after");
        const retryAfterMs = value ? (/^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()) : 0;
        await response.body?.cancel().catch(() => {});
        return { status: response.status === 429 ? "limited" : "unavailable", retryAfterMs: Number.isFinite(retryAfterMs) ? retryAfterMs : 0 };
      }
      if (!response.ok) { await response.body?.cancel().catch(() => {}); return { status: "unavailable" }; }
      const weather = request.type === "weather";
      const type = response.headers.get("content-type") ?? "";
      if (!(weather ? /^application\/json\b/i : /^(?:application\/(?:rss\+xml|xml)|text\/xml)\b/i).test(type)) {
        await response.body?.cancel().catch(() => {}); return { status: "invalid" };
      }
      try {
        const text = await bodyUnderLimit(response, weather ? 24_000 : 512_000);
        return { status: "ok", payload: weather ? JSON.parse(text) : rss(text) };
      } catch { return { status: signal.aborted ? "timeout" : "invalid" }; }
    } catch { return { status: signal.aborted ? "timeout" : "unavailable" }; }
  }

  function listen(event) {
    if (parent === window || event.source !== parent || event.origin !== appOrigin || event.ports.length !== 1 ||
        event.data?.version !== 1 || Object.keys(event.data).sort().join(",") !== "request,version") return;
    removeEventListener("message", listen);
    const [result] = event.ports;
    void retrieve(event.data.request).then(value => result.postMessage(value)).finally(() => result.close());
  }
  addEventListener("message", listen);
})();
