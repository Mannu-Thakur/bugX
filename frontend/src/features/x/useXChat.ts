import { useCallback } from 'react';
import { useX } from './XContext';
import { getModelById } from './xModels';
import { streamWithFallback, summarizeError } from './aiClient';

export { summarizeError };

export interface ChatContext {
  code: string;
  language: string;
  problemTitle: string;
  problemStatement: string;
  constraints: string;
  compilerError: string;
  runtimeError: string;
  sampleInput: string;
}

// Build a rich system prompt that gives X full context about the current problem + user rules
function buildSystemPrompt(ctx: ChatContext, rulesText: string): string {
  const parts: string[] = [
    `You are X, an elite AI coding assistant built into bugX — a premium competitive programming platform.`,
    `You are a native feature, not a chatbot. You have full context of the user's problem, code, and errors.`,
    ``,
    `## Your Personality`,
    `- Precise, minimal, developer-first`,
    `- Never write fluff or unnecessary explanations`,
    `- Always mention time/space complexity when analyzing algorithms`,
    `- Prefer code over prose when the user needs help`,
    `- For hints, give the key insight without spoiling the full implementation`,
    ``,
    `## Code Generation Requirements`,
    `- IMPORTANT: You MUST retain the exact class names, function names, parameter names/types, and return types from the user's template/starter code. Do not rename functions or alter signatures, so that the code remains fully compatible and ready to compile when the user clicks 'Apply'.`,
    ``,
    `## Current Context`,
    `- Problem: ${ctx.problemTitle || 'Unknown'}`,
    `- Language: ${ctx.language || 'Unknown'}`,
  ];

  if (ctx.problemStatement) {
    parts.push(`- Problem Statement:\n${ctx.problemStatement.slice(0, 2000)}`);
  }
  if (ctx.constraints) {
    parts.push(`- Constraints: ${ctx.constraints}`);
  }
  if (ctx.code && ctx.code.trim()) {
    parts.push(`\n## User's Current Code\n\`\`\`${ctx.language}\n${ctx.code.slice(0, 3000)}\n\`\`\``);
  }
  if (ctx.compilerError) {
    parts.push(`\n## Compiler Error\n\`\`\`\n${ctx.compilerError.slice(0, 1000)}\n\`\`\``);
  }
  if (ctx.runtimeError) {
    parts.push(`\n## Runtime Error\n\`\`\`\n${ctx.runtimeError.slice(0, 1000)}\n\`\`\``);
  }

  parts.push(`
## Response Format
Follow these rules for every response — they control how your output is rendered:

1. **Prose vs Code**: Write explanations in clean prose paragraphs. Separate each paragraph with a blank line. Never dump blocks of text without breaks.
2. **Code blocks**: ALWAYS wrap code (including pseudocode, algorithms, and step-by-step procedures) in fenced code blocks with the correct language tag. Example:
   \`\`\`python
   # code here
   \`\`\`
   For pseudocode use the tag \`pseudocode\`, for shell use \`bash\`, etc.
3. **Never** mix code and prose in the same block. If you explain a step then show code, put each in its own block with text between them.
4. **Headings**: Use ## for section headings, ### for subsections. Never use # (top-level h1).
5. **Lists**: Use \`-\` for unordered lists, \`1.\` for ordered lists. Indent nested items with 2 spaces.
6. **Bold**: Use **bold** for key terms, variable names, and important concepts. Use \`inline code\` for identifiers, function names, and values.
7. **Math**: Use \\( ... \\) for inline math and \\[ ... \\] for display math.
8. **Spacing**: Always add a blank line before and after code blocks, headings, and lists.
9. Keep responses focused and concise — every sentence should add value.`);

  if (rulesText.trim()) {
    parts.push(`\n## User's Custom Rules (follow these strictly)\n${rulesText}`);
  }

  return parts.join('\n');
}

// Expand command template with context variables
function expandCommandTemplate(template: string, ctx: ChatContext): string {
  return template
    .replace('{code}', ctx.code || 'No code provided')
    .replace('{language}', ctx.language || 'unknown')
    .replace('{problem}', ctx.problemTitle || 'Unknown problem')
    .replace('{error}', ctx.compilerError || ctx.runtimeError || 'No error')
    .replace('{constraints}', ctx.constraints || 'No constraints')
    .replace('{sampleInput}', ctx.sampleInput || 'No sample input');
}

export function useXChat() {
  const {
    messages,
    addMessage,
    updateMessage,
    truncateMessages,
    selectedModelId,
    isStreaming,
    setIsStreaming,
    abortControllerRef,
    getEffectiveKey,
    rules,
    resolveCommand,
  } = useX();

  const resolveSlashPrompt = useCallback(
    (rawText: string, chatCtx: ChatContext): string => {
      const commandMatch = rawText.match(/^(\/\w+)/);
      if (commandMatch) {
        const cmd = resolveCommand(commandMatch[1]);
        if (cmd) return expandCommandTemplate(cmd.prompt, chatCtx);
      }
      return rawText;
    },
    [resolveCommand]
  );

  const runChatTurn = useCallback(
    async (
      assistantId: string,
      history: { role: 'user' | 'assistant'; content: string }[],
      chatCtx: ChatContext
    ): Promise<void> => {
      setIsStreaming(true);
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (!getModelById(selectedModelId)) {
        updateMessage(assistantId, {
          content: 'Model not found. Please select a different model.',
          isStreaming: false,
          error: 'Model not found',
        });
        setIsStreaming(false);
        abortControllerRef.current = null;
        return;
      }

      let accumulated = '';
      try {
        const result = await streamWithFallback({
          selectedModelId,
          getEffectiveKey,
          messages: history,
          systemPrompt: buildSystemPrompt(chatCtx, rules.text),
          maxTokens: 4096,
          signal: controller.signal,
          onToken: (delta) => {
            accumulated += delta;
            updateMessage(assistantId, { content: accumulated, isStreaming: true });
          },
          onFallback: (fromProvider, reason, toCandidate) => {
            const fallbackNotice = `> ⚡ *${fromProvider.name} (${reason}). Switched to ${toCandidate.model.displayName}...*\n\n`;
            accumulated = fallbackNotice;
            updateMessage(assistantId, { content: fallbackNotice, isStreaming: true });
          },
        });
        updateMessage(assistantId, {
          content: accumulated,
          isStreaming: false,
          modelId: result.model.id,
        });
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          updateMessage(assistantId, { isStreaming: false });
          return;
        }
        updateMessage(assistantId, {
          content: '',
          isStreaming: false,
          error: err instanceof Error ? err.message : summarizeError(err),
        });
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
      }
    },
    [selectedModelId, getEffectiveKey, rules.text, updateMessage, setIsStreaming, abortControllerRef]
  );

  const sendMessage = useCallback(
    async (userText: string, chatCtx: ChatContext): Promise<void> => {
      if (!userText.trim() || isStreaming) return;

      const finalText = resolveSlashPrompt(userText, chatCtx);
      addMessage({ role: 'user', content: finalText });

      const assistantId = addMessage({
        role: 'assistant',
        content: '',
        modelId: selectedModelId,
        isStreaming: true,
      });

      const history = [
        ...messages.map(m => ({ role: m.role as 'user' | 'assistant', content: m.content })),
        { role: 'user' as const, content: finalText },
      ];

      await runChatTurn(assistantId, history, chatCtx);
    },
    [messages, addMessage, selectedModelId, isStreaming, resolveSlashPrompt, runChatTurn]
  );

  const resubmitActiveChat = useCallback(
    async (chatCtx: ChatContext, targetMessageId?: string, newContent?: string): Promise<void> => {
      if (isStreaming) return;

      const targetIdx = targetMessageId
        ? messages.findIndex(m => m.id === targetMessageId)
        : (() => {
            const revIdx = [...messages].reverse().findIndex(m => m.role === 'user');
            return revIdx !== -1 ? messages.length - 1 - revIdx : -1;
          })();

      if (targetIdx === -1) return;
      const targetUserMsg = messages[targetIdx];
      const userText = newContent !== undefined ? newContent : targetUserMsg.content;
      truncateMessages(targetUserMsg.id, userText);

      const finalText = resolveSlashPrompt(userText, chatCtx);
      const history = [
        ...messages.slice(0, targetIdx).map(m => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        })),
        { role: 'user' as const, content: finalText },
      ];

      const assistantId = addMessage({
        role: 'assistant',
        content: '',
        modelId: selectedModelId,
        isStreaming: true,
      });

      await runChatTurn(assistantId, history, chatCtx);
    },
    [messages, addMessage, truncateMessages, selectedModelId, isStreaming, resolveSlashPrompt, runChatTurn]
  );

  const stopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  }, [abortControllerRef, setIsStreaming]);

  return { sendMessage, resubmitActiveChat, stopStreaming };
}
