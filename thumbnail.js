module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed. Use GET." });
  }

  const rawUniverseId = String(req.query?.universeId || "6739698191");
  if (!/^\d{1,20}$/.test(rawUniverseId)) {
    return res.status(400).json({ error: "universeId tidak valid." });
  }

  try {
    const endpoints = [
      `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${rawUniverseId}&countPerUniverse=1&defaults=true&size=768x432&format=Png&isCircular=false`,
      `https://thumbnails.roblox.com/v1/games/icons?universeIds=${rawUniverseId}&size=512x512&format=Png&isCircular=false`
    ];

    for (const endpoint of endpoints) {
      const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
      if (!response.ok) continue;

      const data = await response.json();
      const imageUrl = data?.data?.[0]?.thumbnails?.[0]?.imageUrl || data?.data?.[0]?.imageUrl;
      if (imageUrl) {
        res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
        return res.status(200).json({ url: imageUrl });
      }
    }

    return res.status(404).json({ error: "Thumbnail game tidak ditemukan." });
  } catch (error) {
    return res.status(502).json({ error: "Gagal mengambil thumbnail Roblox.", detail: error?.message });
  }
};
