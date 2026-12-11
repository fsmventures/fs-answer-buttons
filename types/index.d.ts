declare module 'claude-code' {
  interface PluginState {
    'answer-buttons': { answered: Shaped<Record<string, string>>; replyTo: string | null; quoted: Shaped<Record<string, string>> }
  }
}
