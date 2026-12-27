/**
 * PresenceStore (PR1): the records of the objects the presence service may put to sleep.
 *
 * One SharedArrayBuffer, structure of arrays, so a worker (PR3) can read and update the
 * records without a copy or a migration. A record is one presence unit: a single object or
 * a pack that wakes and sleeps together. `data0..data3` are the kind's own numbers (the
 * creature kind keeps its rules index, spread, next hungry tick and far-visible flag there).
 *
 * Records are never removed: a pack that is picked up stays known (spec: packs never vanish).
 * The key → id map is plain JS and only used when records are added (boot, chunk load).
 */

/** A record's index in the store; -1 for none. */
export type RecordId = number;

export const PresenceState = {
  /** No entity: the kind's formula says where it is. */
  Dormant: 0,
  /** Its members are live entities. */
  Awake: 1,
} as const;
export type PresenceState = (typeof PresenceState)[keyof typeof PresenceState];

/** Bytes per record, column by column (8-byte columns first keeps every view aligned). */
const F64_COLUMNS = 7; // homeX, homeZ, lastSeenTick, data0..data3
const BYTES_PER_RECORD = F64_COLUMNS * 8 + 4 /* seed */ + 2 /* kind */ + 1 /* state */ + 1 /* members */;

export class PresenceStore {
  readonly capacity: number;
  readonly homeX: Float64Array;
  readonly homeZ: Float64Array;
  /** The last check at which an observer was within reach (its wake radius plus hysteresis). */
  readonly lastSeenTick: Float64Array;
  readonly data0: Float64Array;
  readonly data1: Float64Array;
  readonly data2: Float64Array;
  readonly data3: Float64Array;
  readonly seed: Uint32Array;
  readonly kind: Uint16Array;
  readonly state: Uint8Array;
  readonly members: Uint8Array;
  private readonly sab: SharedArrayBuffer;
  private readonly keys = new Map<string, RecordId>();
  private used = 0;

  constructor(capacity: number, buffer?: SharedArrayBuffer) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError(`presence store capacity must be a positive integer (got ${capacity})`);
    this.capacity = capacity;
    this.sab = buffer ?? new SharedArrayBuffer(capacity * BYTES_PER_RECORD);
    let at = 0;
    const f64 = (): Float64Array => { const v = new Float64Array(this.sab, at, capacity); at += capacity * 8; return v; };
    this.homeX = f64();
    this.homeZ = f64();
    this.lastSeenTick = f64();
    this.data0 = f64();
    this.data1 = f64();
    this.data2 = f64();
    this.data3 = f64();
    this.seed = new Uint32Array(this.sab, at, capacity); at += capacity * 4;
    this.kind = new Uint16Array(this.sab, at, capacity); at += capacity * 2;
    this.state = new Uint8Array(this.sab, at, capacity); at += capacity;
    this.members = new Uint8Array(this.sab, at, capacity);
  }

  /** Columns over an existing buffer (another thread's view). It has no key map: read and write by id. */
  static view(buffer: SharedArrayBuffer, capacity: number): PresenceStore {
    return new PresenceStore(capacity, buffer);
  }

  get buffer(): SharedArrayBuffer {
    return this.sab;
  }

  /** Records added so far. */
  get count(): number {
    return this.used;
  }

  /** The record for `key`, or -1. */
  find(key: string): RecordId {
    return this.keys.get(key) ?? -1;
  }

  /** Adds a dormant record; a key already known returns its record unchanged. */
  add(key: string, kind: number, homeX: number, homeZ: number, seed: number, members: number): RecordId {
    const known = this.keys.get(key);
    if (known !== undefined) return known;
    if (this.used >= this.capacity) throw new RangeError(`presence store full (capacity ${this.capacity})`);
    const id = this.used++;
    this.keys.set(key, id);
    this.kind[id] = kind;
    this.homeX[id] = homeX;
    this.homeZ[id] = homeZ;
    this.seed[id] = seed >>> 0;
    this.members[id] = members;
    this.state[id] = PresenceState.Dormant;
    this.lastSeenTick[id] = -Infinity;
    return id;
  }
}
