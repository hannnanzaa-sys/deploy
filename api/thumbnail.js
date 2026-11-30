export default async function handler(req, res) {
  const universeId = req.query.universeId || '6739698191';

  try {
    const thumbRes = await fetch(
      `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${universeId}&countPerUniverse=1&defaults=true&size=768x432&format=Png&isCircular=false`
    );

    if (thumbRes.ok) {
      const data = await thumbRes.json();
      const url = data?.data?.[0]?.thumbnails?.[0]?.imageUrl;
      if (url) {
        res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.json({ url });
      }
    }

    // Fallback: square icon
    const iconRes = await fetch(
      `https://thumbnails.roblox.com/v1/games/icons?universeIds=${universeId}&size=512x512&format=Png&isCircular=false`
    );

    if (iconRes.ok) {
      const data = await iconRes.json();
      const url = data?.data?.[0]?.imageUrl;
      if (url) {
        res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.json({ url });
      }
    }

    res.status(404).json({ error: 'thumbnail not found' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}