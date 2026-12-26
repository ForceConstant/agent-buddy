import type {DeviceBubble} from './protocol.js';

// New device commands added by the OpenClaw avatar fork (protocol 14).
export const bubbleProtocol = 14;
export const nightProtocol = 14;

// Bubble payload: '?' then base64("u|<text>" or "a|<text>"), or just '?' to clear.
export function bubblePacket(bubble: DeviceBubble | null): string {
  if (!bubble) return '?\n';
  const role = bubble.role === 'assistant' ? 'a' : 'u';
  const encoded = Buffer.from(`${role}|${bubble.text}`, 'utf8').toString('base64');
  return `?${encoded}\n`;
}

// Night payload: '#1' turns the screen off, '#0' returns to normal.
export function nightPacket(night: boolean): string {
  return `#${night ? '1' : '0'}\n`;
}
