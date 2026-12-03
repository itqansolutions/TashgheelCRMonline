/**
 * LLM provider client for the AI Assistant module.
 * Backend-only: the per-tenant API key never leaves the server.
 * Supported providers: anthropic, openai, gemini.
 */

const DEFAULT_MODELS = {
    anthropic: 'claude-sonnet-4-5',
    openai: 'gpt-4o-mini',
    gemini: 'gemini-3.8-flash',
};

const TIMEOUT_MS = 45000;
const TRANSIENT = [429, 500, 502, 503, 504];
// Current stable fast models per Google's model list (2.5-flash / 2.0-flash are deprecated or shut down).
const GEMINI_FALLBACKS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

async function postJsonOnce(url, { headers = {}, body, timeoutMs = TIMEOUT_MS }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
        if (err.name === 'AbortError') { const te = new Error('AI provider request timed out'); te.timeout = true; throw te; }
        throw new Error(`AI provider unreachable: ${err.message}`);
    }
    clearTimeout(timer);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* keep raw */ }
    if (!res.ok) {
        const detail = (data && (data.error?.message || data.error?.type || data.message)) || text.slice(0, 200);
        const e = new Error(`AI provider error ${res.status}: ${detail}`);
        e.status = res.status;
        throw e;
    }
    return data;
}

// Retry transient provider failures (rate limit / overload) with short backoff.
async function postJson(url, opts, delays = [1500, 4000, 8000]) {
    for (let i = 0; ; i++) {
        try {
            return await postJsonOnce(url, opts);
        } catch (err) {
            const transient = [429, 500, 502, 503, 504].includes(err.status);
            if (!transient || i >= delays.length) throw err;
            await new Promise(r => setTimeout(r, delays[i]));
        }
    }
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
        const callModel = async (m, delays, timeoutMs) => {
            const data = await postJson(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`,
                {
                    headers: { 'x-goog-api-key': apiKey },
                    timeoutMs,
                    body: {
                        systemInstruction: { parts: [{ text: system }] },
                        contents: [{ role: 'user', parts: [{ text: user }] }],
                        generationConfig: { temperature: 0, maxOutputTokens: 4096 },
                    },
                },
                delays
            );
            const parts = data.candidates?.[0]?.content?.parts || [];
            return parts.map(p => p.text || '').join('').trim();
        };
        // A busy model (429/5xx) should not fail the question: after short retries, try the fallback models once each.
        // A model name that does not exist (404, e.g. a typo set in the HUD) also falls back to real models instead of failing.
        const fallbacks = [DEFAULT_MODELS.gemini, ...GEMINI_FALLBACKS].filter((m, i, arr) => m !== resolvedModel && arr.indexOf(m) === i);
        try {
            return await callModel(resolvedModel, fallbacks.length ? [1500, 3000] : undefined, fallbacks.length ? 40000 : TIMEOUT_MS);
        } catch (err) {
            const modelMissing = err.status === 404 && /not found|not supported/i.test(String(err.message || ''));
            if (!TRANSIENT.includes(err.status) && !err.timeout && !modelMissing) throw err;
            for (const m of fallbacks) {
                try { return await callModel(m, [], 25000); } catch (e2) { /* try next; keep the original error */ }
            }
            throw err;
        }
    }

    throw new Error(`Unsupported AI provider: ${provider}`);
}

module.exports = { complete, DEFAULT_MODELS };
