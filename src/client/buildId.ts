declare const __RAFT_CLIENT_BUILD_ID__: string | undefined;

/** Numeric-ish client build stamp injected by Vite at build time. */
export const CLIENT_BUILD_ID: string =
  typeof __RAFT_CLIENT_BUILD_ID__ === 'string' && __RAFT_CLIENT_BUILD_ID__.length > 0
    ? __RAFT_CLIENT_BUILD_ID__
    : String(Date.now());
