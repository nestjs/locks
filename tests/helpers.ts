import type { LoggerService, ModuleMetadata } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { Test, type TestingModule } from '@nestjs/testing';
import type { LocksJobSkippedEvent, LocksJobSkipReason } from '../lib/events/locks-events.interface.js';
import { LocksEvents } from '../lib/events/locks-events.service.js';
import { LocksModule } from '../lib/locks.module.js';
import type { LocksModuleForRootOptions } from '../lib/interfaces/locks-module-options.interface.js';
import { LocksStorage } from '../lib/storage/locks.storage.js';
import type { LockStore } from '../lib/interfaces/lock-store.interface.js';

/** Collects log lines as `[Context] message` (the global logger, so every app in this process). */
export class CapturingLogger implements LoggerService {
  readonly lines: string[] = [];
  log(message: unknown, context?: string) {
    this.lines.push(`[${context}] ${message}`);
  }
  error(message: unknown, ...rest: unknown[]) {
    this.lines.push(`[${rest.at(-1)}] ERROR ${message}`);
  }
  warn(message: unknown, context?: string) {
    this.lines.push(`[${context}] WARN ${message}`);
  }
  debug(message: unknown, context?: string) {
    this.lines.push(`[${context}] DEBUG ${message}`);
  }
  verbose() {}
  matching(pattern: string | RegExp) {
    return this.lines.filter((line) => (typeof pattern === 'string' ? line.includes(pattern) : pattern.test(line)));
  }
}

export interface InstanceOptions extends Pick<ModuleMetadata, 'imports' | 'providers'> {
  /** LocksModule options (clock, ttl...). */
  locks?: LocksModuleForRootOptions;
  /** A store shared with other instances; without one, each instance has its own in-memory store. */
  store?: LockStore;
  /** Import `ScheduleModule.forRoot()`. Default `false`. */
  schedule?: boolean;
  logger?: LoggerService | false;
}

/**
 * One instance of an application, as a Nest application context. Several of them sharing
 * one store and one clock are several instances of the app in one process.
 */
export async function startInstance(options: InstanceOptions = {}): Promise<TestingModule> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      LocksModule.forRoot(options.locks ?? {}),
      ...(options.schedule ? [ScheduleModule.forRoot()] : []),
      ...(options.imports ?? []),
    ],
    providers: options.providers ?? [],
  }).compile();
  moduleRef.useLogger(options.logger ?? false);
  if (options.store) {
    moduleRef.get(LocksStorage).registerSource(options.store, { replace: true });
  }
  await moduleRef.init();

  return moduleRef;
}

/**
 * Replaces the method with a wrapper that carries over only its name, as instrumentations of
 * `@Cron()` do (`@sentry/nestjs`): what the decorators below left on the method is out of sight.
 */
export function Traced(): MethodDecorator {
  return (_target, _propertyKey, descriptor) => {
    const method = descriptor.value as unknown as (...args: unknown[]) => unknown;
    const traced = function (this: unknown, ...args: unknown[]) {
      return method.apply(this, args);
    };
    Object.defineProperty(traced, 'name', { value: method.name, configurable: true });
    descriptor.value = traced as typeof descriptor.value;
  };
}

/** The event for a skipped call to `job`. */
export function skippedEvent(job: string, key: string, reason: LocksJobSkipReason): LocksJobSkippedEvent {
  return { type: 'job-skipped', job, key, reason };
}

/** The skipped calls of `app`, from `LocksEvents.jobSkips$`, as they come. */
export function collectSkips(app: TestingModule): LocksJobSkippedEvent[] {
  const skipped: LocksJobSkippedEvent[] = [];
  app.get(LocksEvents).jobSkips$.subscribe((event) => skipped.push(event));
  return skipped;
}

/** A promise with its resolve and reject, to hold a job open. */
export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(check: () => boolean | Promise<boolean>, timeout = 5_000) {
  const start = performance.now();
  while (!(await check())) {
    if (performance.now() - start > timeout) {
      throw new Error('Timed out waiting');
    }
    await sleep(5);
  }
}
