type Listener = (event: { type: string; at: string }) => void;

/**
 * Lightweight in-process pub/sub keyed by trip ID for real-time SSE collaboration.
 */
export class TripEventBus {
  private readonly channels = new Map<string, Set<Listener>>();

  subscribe(tripId: string, listener: Listener): () => void {
    let set = this.channels.get(tripId);
    if (!set) {
      set = new Set();
      this.channels.set(tripId, set);
    }
    set.add(listener);
    return () => {
      const cur = this.channels.get(tripId);
      if (!cur) return;
      cur.delete(listener);
      if (cur.size === 0) {
        this.channels.delete(tripId);
      }
    };
  }

  publish(tripId: string, type = 'update'): void {
    const set = this.channels.get(tripId);
    if (!set) return;
    const payload = { type, at: new Date().toISOString() };
    for (const listener of set) {
      try {
        listener(payload);
      } catch {
        // Ignore disconnected client listeners
      }
    }
  }
}
