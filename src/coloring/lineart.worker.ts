import { makeLineArt } from './lineart';

self.onmessage = (e: MessageEvent<{ rgba: Uint8ClampedArray; w: number; h: number }>) => {
  const { rgba, w, h } = e.data;
  const mask = makeLineArt(rgba, w, h);
  (self as unknown as Worker).postMessage(mask, [mask.buffer]);
};
