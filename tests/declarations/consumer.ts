import { Lock, type LocksEvents, type LocksModuleExtras, type LocksModuleForRootOptions } from '@nestjs/locks';

// Compile-time checks against the built declarations in `dist`, as a consumer
// sees them. Verified by `tsc -p tests/declarations` after `npm run build`.

// What `forRoot()` takes can be named by an app.
export type Named = [LocksModuleForRootOptions, LocksModuleExtras];

// What the package marks as internal is not in its declarations.
export function internals(events: LocksEvents) {
  // @ts-expect-error internal: only the package publishes events
  events.emit;
  // @ts-expect-error internal
  events.emitJobSkipped;
  // @ts-expect-error a lock is acquired through `Locks`, never constructed by hand
  new Lock();
  events.events$.subscribe();
  events.jobSkips$.subscribe();
}
