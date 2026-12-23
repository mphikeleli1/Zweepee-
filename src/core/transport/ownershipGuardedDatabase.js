/**
 * Guard every Core 2.0 D1 operation with the current WhatsApp sender fence.
 *
 * The bridge's entry check alone is insufficient: a request can lose its
 * Durable Object lease while an adapter is awaiting AI/provider work. This
 * wrapper revalidates ownership immediately before each standalone D1
 * statement. For atomic D1 batches it checks the fence immediately before
 * submitting the batch; the database executes that batch atomically. Reads
 * are guarded too so stale requests cannot continue making decisions from
 * state they no longer own.
 */
export function createOwnershipGuardedD1(db, assertWriteOwnership) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('A D1 database with prepare() and batch() is required');
  }
  if (typeof assertWriteOwnership !== 'function') {
    throw new TypeError('A sender ownership assertion is required');
  }

  const rawStatements = new WeakMap();

  function wrapStatement(statement) {
    if (!statement || typeof statement !== 'object') {
      throw new TypeError('D1 prepare() did not return a statement');
    }
    const proxy = new Proxy(statement, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if (property === 'bind' && typeof value === 'function') {
          return (...args) => wrapStatement(Reflect.apply(value, target, args));
        }
        if (['run', 'first', 'all', 'raw'].includes(property) && typeof value === 'function') {
          return async (...args) => {
            await assertWriteOwnership();
            return Reflect.apply(value, target, args);
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
    rawStatements.set(proxy, statement);
    return proxy;
  }

  return new Proxy(db, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === 'prepare' && typeof value === 'function') {
        return (...args) => wrapStatement(Reflect.apply(value, target, args));
      }
      if (property === 'batch' && typeof value === 'function') {
        return async (statements, ...args) => {
          await assertWriteOwnership();
          if (!Array.isArray(statements)) throw new TypeError('D1 batch statements must be an array');
          const unwrapped = statements.map((statement) => rawStatements.get(statement) || statement);
          return Reflect.apply(value, target, [unwrapped, ...args]);
        };
      }
      if (property === 'exec' && typeof value === 'function') {
        return async (...args) => {
          await assertWriteOwnership();
          return Reflect.apply(value, target, args);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}


/**
 * Guard Core compatibility access to an existing Worker KV namespace with the
 * same sender/scheduler fence used for D1. Reads are guarded too, so a request
 * that lost ownership cannot continue from stale onboarding state.
 */
export function createOwnershipGuardedKV(namespace, assertWriteOwnership) {
  if (!namespace || typeof namespace.get !== 'function' ||
      typeof namespace.put !== 'function' || typeof namespace.delete !== 'function') {
    throw new TypeError('A KV namespace with get(), put() and delete() is required');
  }
  if (typeof assertWriteOwnership !== 'function') {
    throw new TypeError('A KV ownership assertion is required');
  }
  return new Proxy(namespace, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (['get','put','delete','list'].includes(property) && typeof value === 'function') {
        return async (...args) => {
          await assertWriteOwnership();
          return Reflect.apply(value, target, args);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}
