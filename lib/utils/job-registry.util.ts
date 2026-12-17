import { JOB_DEFINITION } from '../locks.constants.js';

/** What `@OnOneInstance()` and `@WithoutOverlapping()` record on the method they wrap. */
export interface JobDefinition {
  /** The class that declares the method: its subclasses inherit the job, each with a key of its own. */
  className: string;
  methodName: string;
  /** Set by either decorator. */
  key?: string;
  /** `@OnOneInstance()`: the ownership lease's ttl in ms, or the module's. */
  oneInstance?: { ttl?: number };
  /** `@WithoutOverlapping()`: the run lock's ttl in ms, or the module's. */
  withoutOverlapping?: { ttl?: number };
}

/**
 * The definitions by prototype and method name, recorded when the decorators are applied: a
 * decorator above them that replaces the method, as instrumentations of `@Cron()` do, hides the
 * one on the wrapper.
 */
export const jobDefinitions = new WeakMap<object, Map<string | symbol, JobDefinition>>();

/**
 * The definition of the job `instance[name]` runs: the one on the method, or, when a decorator
 * above replaced it, the one recorded for the object that declares it.
 */
export function findJobDefinition(instance: object, name: string): JobDefinition | undefined {
  const method = (instance as Record<string, { [JOB_DEFINITION]?: JobDefinition } | undefined>)[name];
  if (method?.[JOB_DEFINITION]) {
    return method[JOB_DEFINITION];
  }
  for (let owner: object | null = instance; owner; owner = Object.getPrototypeOf(owner)) {
    if (Object.hasOwn(owner, name)) {
      return jobDefinitions.get(owner)?.get(name);
    }
  }
  return undefined;
}

/** What runs a job for one provider instance of one application. */
export interface JobRunner {
  run(invoke: () => unknown): Promise<unknown>;
}

/**
 * The runners by provider instance, filled by `LocksModule` when it discovers the
 * application's providers. Keyed by instance, so several applications in one process
 * (tests) each run their own jobs on their own store.
 */
export const jobRunners = new WeakMap<object, Map<JobDefinition, JobRunner>>();

/**
 * `ClassName.methodName`, named after the instance's class when given one: the key when neither
 * decorator sets one. A subclass that inherits a decorated method is a job of its own.
 */
export function describeJob(definition: JobDefinition, instance?: object): string {
  return `${jobClassName(definition, instance)}.${definition.methodName}`;
}

/** The instance's class when given one, else the class that declares the method. */
export function jobClassName(definition: JobDefinition, instance?: object): string {
  return (instance && (instance.constructor as { name?: string } | undefined)?.name) || definition.className;
}

export function decoratorsOf(definition: JobDefinition): string {
  return [definition.oneInstance && '@OnOneInstance()', definition.withoutOverlapping && '@WithoutOverlapping()']
    .filter(Boolean)
    .join(' and ');
}
