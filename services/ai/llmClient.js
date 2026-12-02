/**
 * LLM provider client for the AI Assistant module.
 * Backend-only: the per-tenant API key never leaves the server.
 * Supported providers: anthropic, openai, gemini.
 */

const DEFAULT_MODELS = {
    anthropic: 'claude-sonnet-4-5',
    openai: 'gpt-4o-mini',
    gemini: 'gemini-2.0-flash',
};

const TIMEOUT_MS = 45000;

async function postJson(url, { headers = {}, body }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res;
    try {
        res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
    } catch (err) {
        clearTimeout(timer);
        if (err.name === 'AbortError') throw new Error('AI provider request timed out');
        throw new Error(`AI provider unreachable: ${err.message}`);
    }
    clearTimeout(timer);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* keep raw */ }
    if (!res.ok) {
        const detail = (data && (data.error?.message || data.error?.type || data.message)) || text.slice(0, 200);
        throw new Error(`AI provider error ${res.status}: ${detail}`);
    }
    return data;
}

/**
 * Send one system+user exchange to the configured provider and return the text reply.
 * @param {{provider: string, model?: string, apiKey: string, system: string, user: string}} opts
 * @returns {Promise<string>}
 */
async function complete({ provider, model, apiKey, system, user }) {
    const resolvedModel = (model && model.trim()) || DEFAULT_MODELS[provider];
    if (!resolvedModel) throw new Error(`Unsupported AI provider: ${provider}`);
    if (!apiKey) throw new Error('AI API key is not configured for this tenant');

    if (provider === 'anthropic') {
        const data = await postJson('https://api.anthropic.com/v1/messages', {
            headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
            body: {
                model: resolvedModel,
                max_tokens: 2048,
                system,
                messages: [{ role: 'user', content: user }],
            },
        });
        return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
    }

    if (provider === 'openai') {
        const data = await postJson('https://api.openai.com/v1/chat/completions', {
            headers: { Authorization: `Bearer ${apiKey}` },
            body: {
                model: resolvedModel,
                temperature: 0,
                max_tokens: 2048,
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: user },
                ],
            },
        });
        return (data.choices?.[0]?.message?.content || '').trim();
    }

    if (provider === 'gemini') {
        const data = await postJson(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolvedModel)}:generateContent`,
            {
                headers: { 'x-goog-api-key': apiKey },
                body: {
                    systemInstruction: { parts: [{ text: system }] },
                    contents: [{ role: 'user', parts: [{ text: user }] }],
                    generationConfig: { temperature: 0, maxOutputTokens: 2048 },
                },
            }
        );
        const parts = data.candidates?.[0]?.content?.parts || [];
        return parts.map(p => p.text || '').join('').trim();
    }

    throw new Error(`Unsupported AI provider: ${provider}`);
}

module.exports = { complete, DEFAULT_MODELS };
