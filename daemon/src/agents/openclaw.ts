import {existsSync} from 'node:fs';
import {mkdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {findExecutable, hasCommand, versionOf} from './commands.js';
import {canonicalEvent, normalized} from './normalize.js';
import type {AgentAdapter, AgentContext} from './types.js';
import type {DeviceBubble, HookPayload} from '../protocol.js';

// Only this agent's sessions drive the companion by default (the OpenClaw avatar fork).
// Set AGENT_COMPANION_OPENCLAW_AGENT to change it without touching the code.
const DEFAULT_MAIN_AGENT = 'librarian';
const RESERVED_SESSION_NAMESPACE = /(^|:)(subagent|cron|acp):/;

function mainAgent(): string {
  return process.env.AGENT_COMPANION_OPENCLAW_AGENT?.trim() || DEFAULT_MAIN_AGENT;
}

// Main-agent sessions only: other agents' sessions and internal namespaces (subagents, cron,
// ACP) stay out of the display. A payload without an agent id still passes, for older hosts.
function isMainAgentSession(payload: Record<string, unknown>): boolean {
  const agent = payload.agentId ?? payload.agent_id;
  if (typeof agent === 'string' && agent && agent !== mainAgent()) return false;
  const sessionKey = payload.sessionKey ?? payload.session_key;
  if (typeof sessionKey === 'string' && RESERVED_SESSION_NAMESPACE.test(sessionKey)) return false;
  return true;
}

// The latest chat line an OpenClaw hook carries (the plugin adds `bubble` for the avatar fork).
// Only the main agent's sessions are shown.
export function openclawBubble(payload: HookPayload): DeviceBubble | null {
  const candidate = payload.bubble as {role?: unknown; text?: unknown} | undefined;
  if (!candidate || typeof candidate.text !== 'string' || !isMainAgentSession(payload)) return null;
  const text = candidate.text.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) return null;
  return {role: candidate.role === 'assistant' ? 'assistant' : 'user', text};
}

export const openclawAdapter: AgentAdapter = {
  id: 'openclaw',
  name: 'OpenClaw',
  hint: status => status === 'missing'
    ? 'Install the native plugin. Gateway WebSocket approvals aren’t used yet.' : undefined,
  detect(ctx) {
    const configPath = pluginDirectory(ctx);
    const version = versionOf('openclaw', ctx);
    return {installed: hasCommand('openclaw', ctx), version, configPath};
  },
  hookStatus(ctx) {
    return existsSync(join(pluginDirectory(ctx), 'package.json')) ? 'installed' : 'missing';
  },
  async install(ctx) {
    if (!findExecutable('openclaw', ctx.env, ctx.platform))
      throw new Error('the openclaw command wasn\'t found on PATH. Install OpenClaw, then run npm run setup again.');
    const directory = pluginDirectory(ctx);
    await mkdir(directory, {recursive: true, mode: 0o700});
    await writeFile(join(directory, 'package.json'), `${JSON.stringify({
      name: 'agent-companion-openclaw-plugin',
      private: true,
      type: 'module',
      openclaw: {extensions: ['./index.js']},
    }, null, 2)}\n`, {mode: 0o600});
    await writeFile(join(directory, 'openclaw.plugin.json'), `${JSON.stringify({
      id: 'agent-companion',
      name: 'Agent Companion',
      activation: {onStartup: true},
      configSchema: {type: 'object'},
    }, null, 2)}\n`, {mode: 0o600});
    await writeFile(join(directory, 'index.js'), pluginSource(ctx.socketPath), {mode: 0o600});
    const run = ctx.runCommand;
    if (!run) return;
    try {
      await run('openclaw', ['plugins', 'install', '--link', directory, '--force', '--accept-capabilities'], {timeoutMs: 10_000});
      await run('openclaw', ['plugins', 'enable', 'agent-companion'], {timeoutMs: 10_000});
      await run('openclaw', ['config', 'set', 'plugins.entries.agent-companion.hooks.allowConversationAccess', 'true'],
                {timeoutMs: 10_000});
    } catch (error) {
      // Without the plugin registered, leftover files would make the hook look installed.
      await rm(directory, {recursive: true, force: true});
      throw error;
    }
  },
  async uninstall(ctx) {
    if (ctx.runCommand && findExecutable('openclaw', ctx.env, ctx.platform)) {
      await ctx.runCommand('openclaw', ['plugins', 'uninstall', 'agent-companion', '--force'], {timeoutMs: 10_000})
        .catch(() => ({stdout: '', status: 1}));
    }
    await rm(pluginDirectory(ctx), {recursive: true, force: true});
  },
  normalize(nativeEvent, payload, receiptTime) {
    const trigger = payload.trigger ?? payload.ctxTrigger;
    if (trigger === 'heartbeat' || trigger === 'cron') return [];
    if (!isMainAgentSession(payload)) return [];
    if (nativeEvent === 'agent_end' && payload.success === false)
      return normalized('openclaw', 'errorOccurred', payload, receiptTime);
    return normalized('openclaw', canonicalEvent(nativeEvent, payload), payload, receiptTime);
  },
};

export function pluginDirectory(ctx: Pick<AgentContext, 'dataDir'>): string {
  return join(ctx.dataDir, 'integrations', 'openclaw-plugin');
}

export function pluginSource(socketPath: string): string {
  return `import {createConnection} from 'node:net';
import {definePluginEntry} from 'openclaw/plugin-sdk/plugin-entry';

const socketPath = ${JSON.stringify(socketPath)};
const hooks = ['session_start', 'session_end', 'message_received', 'before_tool_call', 'after_tool_call',
  'subagent_spawned', 'subagent_ended', 'agent_end', 'gateway_stop', 'message_sending'];

function textOf(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(part => typeof part === 'string'
    ? part : part && typeof part.text === 'string' ? part.text : '').join(' ');
  return value && typeof value.text === 'string' ? value.text : '';
}

function bubbleFor(nativeEvent, event) {
  if (nativeEvent === 'message_received') {
    const text = textOf(event?.content);
    return text ? {role: 'user', text} : undefined;
  }
  if (nativeEvent === 'message_sending') {
    const text = textOf(event?.content);
    return text ? {role: 'assistant', text} : undefined;
  }
  if (nativeEvent === 'agent_end' && Array.isArray(event?.messages)) {
    for (let i = event.messages.length - 1; i >= 0; i--) {
      const message = event.messages[i];
      if (message && message.role === 'assistant') {
        const text = textOf(message.content);
        if (text) return {role: 'assistant', text};
      }
    }
  }
  return undefined;
}

function forward(nativeEvent, event, ctx) {
  if (ctx?.trigger === 'heartbeat' || ctx?.trigger === 'cron') return;
  const payload = {...(event ?? {}), ...(ctx ?? {})};
  const bubble = bubbleFor(nativeEvent, event);
  if (bubble && typeof bubble.text === 'string') payload.bubble = bubble;
  const body = JSON.stringify({type: 'hook', agent: 'openclaw', nativeEvent, payload}) + '\\n';
  const socket = createConnection(socketPath);
  const timer = setTimeout(() => socket.destroy(), 250);
  socket.on('connect', () => (/^\\\\\\\\[.?]\\\\pipe\\\\/i.test(socketPath) ? socket.write(body) : socket.end(body)));
  socket.on('error', () => undefined);
  socket.on('close', () => clearTimeout(timer));
}

export default definePluginEntry({
  register(api) {
    for (const hook of hooks) api.on(hook, async (event, ctx) => {
      try { forward(hook, event, ctx); } catch {}
    });
  },
});
`;
}
