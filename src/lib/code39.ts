// Code 39 barcodes for badge and ticket codes: handheld scanners read them and type the code into the Check-in box.
// Each character is 9 elements (bar, space, bar ... bar); 3 are wide. Ticket codes use A-Z and 2-9, all in Code 39.
export const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '*': 'nwnnwnwnn',
};

/** Bar positions and widths in narrow units, with the start and stop characters and a narrow gap between characters. */
export function code39(value: string) {
  const text = `*${value.toUpperCase().replace(/[^0-9A-Z]/g, '')}*`;
  const bars: [number, number][] = [];
  let x = 10; // quiet zone
  for (const ch of text) {
    [...CODE39[ch]!].forEach((w, i) => { const width = w === 'w' ? 3 : 1; if (i % 2 === 0) bars.push([x, width]); x += width; });
    x += 1;
  }
  return { bars, width: x + 9 };
}

