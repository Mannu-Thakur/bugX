import {
  PROVIDERS,
  DEFAULT_MODEL_ID,
  getModelById,
  isValidApiKey,
  type ProviderId,
  type XModel,
  type XProvider,
} from './xModels';

export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ResolvedAICandidate {
  provider: XProvider;
  model: XModel;
  apiKey: string;
}

const PREFERRED_FALLBACK_ORDER: ProviderId[] = [
  'groq',
  'gemini',
  'openrouter',
  'deepseek',
  'openai',
  'anthropic',
  'qwen',
  'moonshot',
  'bytedance',
];

/** Distill raw API errors into short, user-friendly diagnostics without leaking keys or internal IDs. */
export function summarizeError(errInput: unknown, status?: number): string {
  const raw = errInput instanceof Error ? errInput.message : String(errInput || '');
  let msg = raw;

  if (raw.includes('{') && raw.includes('}')) {
    try {
      const match = raw.match(/\{[\s\S]+\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        msg =
          parsed.error?.message ||
          (typeof parsed.error === 'string' ? parsed.error : null) ||
          parsed.message ||
          parsed.detail ||
          raw;
      }
    } catch {
      /* ignore non-JSON braces */
    }
  }

  const lower = msg.toLowerCase();

  if (status === 402 || lower.includes('credit') || lower.includes('afford') || lower.includes('payment') || lower.includes('quota')) {
    return 'Insufficient credits';
  }

  if (status === 429 || lower.includes('rate limit') || lower.includes('tpd') || lower.includes('tpm') || lower.includes('too many requests')) {
    const timeMatch = msg.match(/try again in ([0-9]+m[0-9.]*s?|[0-9]+\s*seconds?|[0-9]+\s*minutes?)/i);
    if (timeMatch) {
      const cleanTime = timeMatch[1].replace(/m[0-9.]*s/i, 'm');
      return `Rate limit reached (Retry in ~${cleanTime})`;
    }
    return 'Rate limit exceeded';
  }

  if (status === 401 || status === 403 || lower.includes('api key') || lower.includes('unauthorized') || lower.includes('forbidden')) {
    return 'Invalid or missing API key';
  }

  if (status === 404 || lower.includes('not found') || lower.includes('does not exist')) {
    return 'Model unavailable';
  }

  if ((status && status >= 500) || lower.includes('bad gateway') || lower.includes('service unavailable') || lower.includes('overloaded')) {
    return 'Provider server unavailable';
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('econnrefused')) {
    return 'Network connection failed';
  }

  let clean = msg
    .replace(/API error \d+:\s*/gi, '')
    .replace(/in organization `?org_\w+`?/gi, '')
    .replace(/service tier `?\w+`?/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/`[^`]+`/g, '')
    .replace(/on tokens per day \(TPD\):.*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return 'Request failed';
  if (clean.length > 60) clean = clean.slice(0, 57) + '...';
  return clean;
}

/** Extract clean JSON (array or object) from an LLM response, stripping markdown code fences if present. */
export function parseJsonFromAI<T>(text: string): T {
  let cleaned = text.trim();
  const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    cleaned = codeBlockMatch[1];
  }
  const arrIdx = cleaned.indexOf('[');
  const objIdx = cleaned.indexOf('{');
  const jsonStart =
    arrIdx !== -1 && objIdx !== -1
      ? Math.min(arrIdx, objIdx)
      : arrIdx !== -1
      ? arrIdx
      : objIdx;
  const jsonEnd = Math.max(cleaned.lastIndexOf(']'), cleaned.lastIndexOf('}'));
  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    cleaned = cleaned.slice(jsonStart, jsonEnd + 1);
  }
  return JSON.parse(cleaned) as T;
}

/** Pick up to two OpenRouter fallback model IDs within the same provider list. */
export function getOpenRouterFallbackModels(provider: XProvider, primaryModelId: string): string[] {
  if (provider.id !== 'openrouter') return [];
  const orModels = provider.models.map(m => m.id);
  const primaryIdx = orModels.indexOf(primaryModelId);
  if (primaryIdx === -1) return orModels.slice(0, 2).filter(id => id !== primaryModelId);
  const nextModels: string[] = [];
  for (let i = 1; i < orModels.length && nextModels.length < 2; i++) {
    const nextModel = orModels[(primaryIdx + i) % orModels.length];
    if (nextModel !== primaryModelId && !nextModels.includes(nextModel)) {
      nextModels.push(nextModel);
    }
  }
  return nextModels;
}

/** Build ordered list of configured AI candidates, starting with selectedModelId when its key exists. */
export function resolveCandidates(
  selectedModelId: string,
  getEffectiveKey: (id: ProviderId) => string | null
): {
  selected?: { provider: XProvider; model: XModel };
  candidates: ResolvedAICandidate[];
} {
  const selected = getModelById(selectedModelId) || getModelById(DEFAULT_MODEL_ID);
  const candidates: ResolvedAICandidate[] = [];
  const seen = new Set<string>();

  if (selected) {
    const key = getEffectiveKey(selected.provider.id);
    if (isValidApiKey(key)) {
      candidates.push({ provider: selected.provider, model: selected.model, apiKey: key!.trim() });
      seen.add(`${selected.provider.id}:${selected.model.id}`);
    }
  }

  for (const pid of PREFERRED_FALLBACK_ORDER) {
    const prov = PROVIDERS.find(p => p.id === pid);
    if (!prov || prov.models.length === 0) continue;
    const key = getEffectiveKey(pid);
    if (!isValidApiKey(key)) continue;
    const model = prov.models[0];
    const sig = `${prov.id}:${model.id}`;
    if (!seen.has(sig)) {
      candidates.push({ provider: prov, model, apiKey: key!.trim() });
      seen.add(sig);
    }
  }

  return { selected, candidates };
}

function buildRequestInit(
  provider: XProvider,
  model: XModel,
  apiKey: string,
  messages: AIMessage[],
  options: {
    systemPrompt?: string;
    maxTokens: number;
    temperature: number;
    stream: boolean;
    signal?: AbortSignal;
  }
): { headers: Record<string, string>; body: string } {
  const { systemPrompt, maxTokens, temperature, stream, signal: _signal } = options;
  void _signal;

  if (provider.id === 'anthropic') {
    const systemParts = [
      ...(systemPrompt ? [systemPrompt] : []),
      ...messages.filter(m => m.role === 'system').map(m => m.content),
    ]
      .filter(Boolean)
      .join('\n\n');
    const nonSystem = messages.filter(m => m.role !== 'system');
    const safeMessages = nonSystem.length > 0 ? nonSystem : [{ role: 'user' as const, content: systemParts }];

    return {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: model.id,
        max_tokens: maxTokens,
        ...(systemParts ? { system: systemParts } : {}),
        messages: safeMessages,
        ...(stream ? { stream: true } : {}),
      }),
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey.trim()}`,
  };
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://bugx.dev';
    headers['X-Title'] = 'BugX';
  }

  const fullMessages: AIMessage[] = [
    ...(systemPrompt && messages[0]?.role !== 'system'
      ? [{ role: 'system' as const, content: systemPrompt }]
      : []),
    ...messages,
  ];

  const payload: Record<string, unknown> = {
    model: model.id,
    messages: fullMessages,
    max_tokens: maxTokens,
    stream,
    ...(stream ? {} : { temperature }),
  };

  const fallbackModels = getOpenRouterFallbackModels(provider, model.id);
  if (fallbackModels.length > 0) {
    payload.models = [model.id, ...fallbackModels];
  }

  return { headers, body: JSON.stringify(payload) };
}

async function fetchWithDirectFallback(
  provider: XProvider,
  headers: Record<string, string>,
  body: string,
  signal?: AbortSignal
): Promise<Response> {
  const endpoint = provider.apiEndpoint;
  const directEndpoint = provider.directEndpoint;
  let response: Response;

  try {
    response = await fetch(endpoint, { method: 'POST', headers, body, signal });
  } catch (err) {
    if (directEndpoint && directEndpoint !== endpoint && !signal?.aborted) {
      response = await fetch(directEndpoint, { method: 'POST', headers, body, signal });
    } else {
      throw err;
    }
  }

  if (
    !response.ok &&
    directEndpoint &&
    directEndpoint !== endpoint &&
    (response.status >= 500 || response.status === 404 || response.status === 405) &&
    !signal?.aborted
  ) {
    try {
      const directRes = await fetch(directEndpoint, { method: 'POST', headers, body, signal });
      if (directRes.ok || directRes.status < 500) {
        response = directRes;
      }
    } catch {
      /* retain original response error */
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(summarizeError(errText || `HTTP ${response.status}`, response.status));
  }

  return response;
}

function extractStreamDelta(providerId: ProviderId, parsed: Record<string, unknown>): string {
  if (providerId === 'anthropic') {
    if (parsed.type === 'content_block_delta') {
      const delta = parsed.delta as { text?: string } | undefined;
      return delta?.text || '';
    }
    return '';
  }
  const choices = parsed.choices as Array<{ delta?: { content?: string }; text?: string }> | undefined;
  return choices?.[0]?.delta?.content || choices?.[0]?.text || '';
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof Error && err.name === 'AbortError';
}

function noKeyErrorMessage(selected?: { provider: XProvider }): string {
  const target = selected?.provider?.name || 'any AI provider';
  return `No API key configured for ${target}. Open X Settings to add a Groq, Gemini, OpenRouter, or personal API key.`;
}

/**
 * Execute a non-streaming chat completion across the active model, automatically trying
 * proxy -> direct endpoint and cross-provider fallbacks when another configured key exists.
 */
export async function completeWithFallback(options: {
  selectedModelId: string;
  getEffectiveKey: (id: ProviderId) => string | null;
  messages: AIMessage[];
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  onFallback?: (fromProvider: XProvider, reason: string, toCandidate: ResolvedAICandidate) => void;
}): Promise<{ text: string; provider: XProvider; model: XModel }> {
  const {
    selectedModelId,
    getEffectiveKey,
    messages,
    systemPrompt,
    maxTokens = 2000,
    temperature = 0.7,
    signal,
    onFallback,
  } = options;

  const { selected, candidates } = resolveCandidates(selectedModelId, getEffectiveKey);
  if (candidates.length === 0) {
    throw new Error(noKeyErrorMessage(selected));
  }

  const errors: string[] = [];
  const reasons: string[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (i > 0) {
      const prev = candidates[i - 1];
      onFallback?.(prev.provider, reasons[i - 1] || 'Unavailable', candidate);
    }

    try {
      const { headers, body } = buildRequestInit(candidate.provider, candidate.model, candidate.apiKey, messages, {
        systemPrompt,
        maxTokens,
        temperature,
        stream: false,
        signal,
      });
      const response = await fetchWithDirectFallback(candidate.provider, headers, body, signal);
      const data = await response.json();
      const text =
        candidate.provider.id === 'anthropic'
          ? (Array.isArray(data.content)
              ? data.content.map((c: { text?: string }) => c.text || '').join('')
              : '')
          : data.choices?.[0]?.message?.content || '';
      return { text, provider: candidate.provider, model: candidate.model };
    } catch (err) {
      if (isAbortError(err, signal)) throw err;
      const summary = summarizeError(err);
      reasons.push(summary);
      errors.push(`${candidate.provider.name}: ${summary}`);
    }
  }

  throw new Error(errors.join(' · ') || 'All configured AI providers failed.');
}

/**
 * Execute a streaming SSE chat completion (supporting both OpenAI-compatible and Anthropic streams),
 * automatically trying proxy -> direct endpoint and any remaining configured provider keys on failure.
 */
export async function streamWithFallback(options: {
  selectedModelId: string;
  getEffectiveKey: (id: ProviderId) => string | null;
  messages: AIMessage[];
  systemPrompt?: string;
  maxTokens?: number;
  signal: AbortSignal;
  onToken: (delta: string) => void;
  onFallback?: (fromProvider: XProvider, reason: string, toCandidate: ResolvedAICandidate) => void;
}): Promise<{ text: string; provider: XProvider; model: XModel }> {
  const {
    selectedModelId,
    getEffectiveKey,
    messages,
    systemPrompt,
    maxTokens = 4096,
    signal,
    onToken,
    onFallback,
  } = options;

  const { selected, candidates } = resolveCandidates(selectedModelId, getEffectiveKey);
  if (candidates.length === 0) {
    throw new Error(noKeyErrorMessage(selected));
  }

  const errors: string[] = [];
  const reasons: string[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (i > 0) {
      const prev = candidates[i - 1];
      onFallback?.(prev.provider, reasons[i - 1] || 'Unavailable', candidate);
    }

    try {
      const { headers, body } = buildRequestInit(candidate.provider, candidate.model, candidate.apiKey, messages, {
        systemPrompt,
        maxTokens,
        temperature: 0.7,
        stream: true,
        signal,
      });
      const response = await fetchWithDirectFallback(candidate.provider, headers, body, signal);
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Response body is not readable');

      const decoder = new TextDecoder();
      let accumulated = '';
      let buffer = '';
      let rafId: number | null = null;
      let lineRemainder = '';

      const flush = () => {
        if (buffer) {
          onToken(buffer);
          buffer = '';
        }
        rafId = null;
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = lineRemainder + decoder.decode(value, { stream: true });
        const lines = chunk.split('\n');
        lineRemainder = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const dataStr = line.slice(6).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr) as Record<string, unknown>;
            const token = extractStreamDelta(candidate.provider.id, parsed);
            if (token) {
              accumulated += token;
              buffer += token;
              if (rafId === null) {
                rafId = requestAnimationFrame(flush);
              }
            }
          } catch {
            /* ignore partial JSON SSE frames */
          }
        }
      }

      if (lineRemainder.startsWith('data: ')) {
        const dataStr = lineRemainder.slice(6).trim();
        if (dataStr && dataStr !== '[DONE]') {
          try {
            const parsed = JSON.parse(dataStr) as Record<string, unknown>;
            const token = extractStreamDelta(candidate.provider.id, parsed);
            if (token) {
              accumulated += token;
              buffer += token;
            }
          } catch {
            /* ignore trailing incomplete chunk */
          }
        }
      }

      if (rafId !== null) cancelAnimationFrame(rafId);
      if (buffer) onToken(buffer);

      return { text: accumulated, provider: candidate.provider, model: candidate.model };
    } catch (err) {
      if (isAbortError(err, signal)) throw err;
      const summary = summarizeError(err);
      reasons.push(summary);
      errors.push(`${candidate.provider.name}: ${summary}`);
    }
  }

  throw new Error(errors.join(' · ') || 'All configured AI providers failed.');
}
