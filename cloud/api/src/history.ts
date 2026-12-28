/**
 * A version of the vault whose contents the server has: the device that wrote it (by its key: an id
 * is free again once its device is removed), if that one is still in the account, when it was
 * written (in milliseconds), and the bytes its contents take.
 */
export interface Kept { version: number; sender: string; present: boolean; at: number; size: number }

const day = 24 * 60 * 60 * 1000;

/** What a version weighs at least, however small: it bounds how many there can be. */
export const leastWeight = 64 * 1024;

/** How long the contents of a version stay once a later one took its place, room allowing. */
export const historyMillis = 30 * day;

/** How recent is recent: up to about here versions stay as close together as they go, and further back ever further apart. */
const recentMillis = 4 * day;

/**
 * Which versions lose their contents, for the rest to fit in `room` bytes. `kept` is every one that
 * has them, oldest first. The last is the newest there is: it stays, and takes none of the room.
 *
 * What is kept is there to bring back a vault that someone emptied, so a device in the wrong hands
 * must not be able to push the good versions out by writing others. It can't write as another
 * device, so the device whose versions take the most room is the one to lose some.
 *
 * It may have written the good ones too, before. So of its own, the one to go is the one that is
 * missed least: whose going leaves the shortest time without a version, for the room it takes and
 * for how long ago that was (as backups go, close together of late and further apart before). A
 * thousand written in a minute are a minute between them. The first goes after all those, so there
 * is always one from before, until its thirty days are over; and the last after the first, since
 * for a device that nobody took it is the best there is. (Not for one that left the account.)
 *
 * With one left of each device, the oldest goes, among those that take as much room, give or take
 * half: vaults grow, so the largest would be the newest.
 */
export function whatGoes(kept: readonly Kept[], room: number, now: number): number[] {
  const left = [...kept], gone: number[] = [], newest = kept.at(-1);
  while (left.length > 1 && left[1]!.at <= now - historyMillis) gone.push(left.shift()!.version);

  const weight = (item: Kept): number => (item === newest ? 0 : Math.max(item.size, leastWeight));
  const devices = new Map<string, { kept: Kept[]; used: number }>();
  const replaced = new Map(left.map((item, i) => [item, left[i + 1]?.at ?? now]));
  for (const item of left) {
    const device = devices.get(item.sender) ?? { kept: [], used: 0 };
    device.kept.push(item);
    device.used += weight(item);
    devices.set(item.sender, device);
  }
  let used = [...devices.values()].reduce((total, device) => total + device.used, 0);
  while (used > Math.max(room, 0)) {
    let device = [...devices.values()].reduce((most, other) => (other.used > most.used ? other : most));
    if (device.kept.length === 1) {
      const alike = [...devices.values()].filter((other) => other.kept.length === 1 && other.used >= device.used / 2);
      device = alike.reduce((oldest, other) => (other.kept[0]!.version < oldest.kept[0]!.version ? other : oldest));
    }
    const own = device.kept;
    const missed = (i: number): number => {
      const until = own[i + 1]?.at ?? replaced.get(own[i]!)!;
      return (until - own[i - 1]!.at) / (Math.max(now - until, 0) + recentMillis) / weight(own[i]!);
    };
    const last = own.at(-1)!, end = last.present || last === newest ? own.length - 1 : own.length;
    let least = 0;
    for (let i = 1; i < end; i++) if (least === 0 || missed(i) < missed(least)) least = i;
    const [item] = own.splice(least, 1);
    device.used -= weight(item!);
    used -= weight(item!);
    gone.push(item!.version);
  }
  return gone;
}
