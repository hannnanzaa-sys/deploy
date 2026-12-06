export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY belum diset di Vercel Environment Variables.' });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const contents = Array.isArray(body.contents) ? body.contents : [];
        const systemInstruction = body.systemInstruction || undefined;
        const model = body.model || 'gemini-2.5-flash';

        if (contents.length === 0) {
            return res.status(400).json({ error: 'Contents kosong.' });
        }

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const geminiRes = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction,
                contents,
                generationConfig: {
                    temperature: 0.7,
                    maxOutputTokens: 600
                }
            })
        });

        const data = await geminiRes.json();
        if (!geminiRes.ok) {
            return res.status(geminiRes.status).json({
                error: data?.error?.message || `Gemini HTTP ${geminiRes.status}`
            });
        }

        const reply = data?.candidates?.[0]?.content?.parts
            ?.map(p => p.text || '')
            .join('')
            .trim() || '';

        return res.status(200).json({ reply });
    } catch (err) {
        return res.status(500).json({ error: err?.message || 'Gagal menghubungi Gemini API.' });
    }
}
