/** "7 h 30 min". This file also runs in the browser. */
export function hoursText(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return m ? `${h} h ${m} min` : `${h} h`;
}
