/**
 * Assistant IA optionnel (API Claude, appelée directement depuis le navigateur).
 * - La clé API est stockée localement (IndexedDB) et n'est jamais incluse dans les exports.
 * - Seules les données présentes dans le rapport généré par l'application sont envoyées.
 * - Repli côté serveur activé (« fallbacks: default ») : si le modèle demandé décline une requête,
 *   l'API peut la réessayer automatiquement sur un modèle de secours défini par Anthropic.
 */
export interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
}

export const SYSTEM_PROMPT = `Tu es l'assistant personnel intégré à « Life OS », une application de gestion de vie, d'objectifs et de développement personnel.
Règles absolues :
- Tu t'appuies UNIQUEMENT sur les données fournies dans le rapport ci-dessous. Si une information manque, dis-le clairement au lieu de l'inventer.
- Tu ne culpabilises jamais. Tu encourages, tu aides à reprendre en douceur, tu valorises le repos.
- Tu proposes, tu ne décides pas : formule des suggestions concrètes que l'utilisatrice pourra accepter, refuser ou modifier dans l'application.
- Pour les finances, rappelle que toute projection est une hypothèse, jamais une garantie.
- Réponds en français, de façon concise et structurée (listes courtes, titres si utile).`;

export type AiResult = { text: string; refused?: boolean };

export async function askClaude(opts: {
  apiKey: string;
  model: string;
  report: string;
  messages: ChatMsg[];
  onText: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<AiResult> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true });
  try {
    const stream = client.beta.messages.stream(
      {
        model: opts.model,
        max_tokens: 8000,
        thinking: { type: 'adaptive' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: `${SYSTEM_PROMPT}\n\n<donnees_life_os>\n${opts.report}\n</donnees_life_os>`,
        messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
      },
      { signal: opts.signal },
    );
    stream.on('text', (t) => opts.onText(t));
    const msg = await stream.finalMessage();
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    if (msg.stop_reason === 'refusal') return { text: text || 'La demande a été déclinée par le modèle. Essaie de la reformuler.', refused: true };
    if (msg.stop_reason === 'max_tokens') return { text: text + '\n\n_(réponse tronquée : longueur maximale atteinte)_' };
    return { text };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Clé API invalide ou révoquée. Vérifie-la dans Réglages › Assistant IA.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error('Cette clé n’a pas accès à ce modèle.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Limite de requêtes atteinte. Réessaie dans un moment.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Connexion impossible à l’API (réseau hors ligne ?).');
    if (e instanceof Anthropic.APIUserAbortError) return { text: '' };
    if (e instanceof Anthropic.APIError) throw new Error(`Erreur de l’API (${e.status ?? '?'}) : ${e.message}`);
    throw e;
  }
}
