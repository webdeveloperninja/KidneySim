import { useEffect, useState } from 'react';

/**
 * Sample a mutable ref that the render loop writes every frame.
 *
 * The sim runs at 60 Hz inside pixi and writes its state into a ref; React reads
 * it at a much slower cadence so the readouts stay smooth and legible instead of
 * flickering through every intermediate value — and so a slider drag doesn't
 * re-render the whole rail sixty times a second.
 */
export function useSampled<S>(ref: React.MutableRefObject<S>, initial: S, ms = 140): S {
  const [snap, setSnap] = useState<S>(initial);
  useEffect(() => {
    const id = setInterval(() => setSnap(ref.current), ms);
    return () => clearInterval(id);
  }, [ref, ms]);
  return snap;
}
