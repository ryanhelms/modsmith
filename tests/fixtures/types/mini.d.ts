// A small stand-in for Claude Code's mod types, written for modsmith's tests.
// It has the same layout as the real file: one module, an engine interface with
// nouns, and an event map.
declare module 'claude-code' {
  /** A sound a mod can play. */
  export type Clip = {
    asset: string
  }

  export interface CoreEngineInterface {
      /** Sound. */
      audio: {
          /** Plays a clip once. */
          play: (clip: Clip) => Promise<void>;
      };
      ui: {
          status: (text: string | undefined) => void;
          toast: (text: string) => void;
      };
  }

  export type EngineEventOf = {
      /** Fires before a tool runs. */
      'tool.call': ToolCallInput;
      'session.start': SessionStartInput;
  };

  export type ToolCallInput = { tool: string }
  export type SessionStartInput = { cwd: string }
}
