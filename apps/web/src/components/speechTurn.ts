let stopReader: (() => void) | null = null;

/**
 * The browser has one speech queue for the whole page. Call this before speaking: the reader that spoke before
 * stops, so two players never talk over each other or cut each other off later. `stop` also identifies the reader,
 * so pass the same function every time.
 */
export function takeSpeechTurn(stop: () => void) {
  if (stopReader === stop) return;
  const before = stopReader;
  stopReader = stop;
  before?.();
}

/** Call when a reader leaves the page. */
export function endSpeechTurn(stop: () => void) {
  if (stopReader === stop) stopReader = null;
}
