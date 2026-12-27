"use client";

/**
 * The SAFE animation. `loop` alone is not enough on phones: mobile Safari and
 * some Android browsers stop a short looping clip after a pass or two (Jacob
 * saw it stop after two), and both pause muted video to save power. So the
 * attribute stays for the no-JS case, and this restarts playback whenever the
 * clip ends or gets paused while the tab is in front.
 *
 * MP4 comes before WebM on purpose: iOS decodes H.264 in hardware and its
 * WebM looping is the less reliable of the two. Desktop Chrome and Firefox
 * play the MP4 fine too, so nothing is lost.
 */

import { useEffect, useRef } from "react";

export function SafeLoop() {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;

    // A play() refused by the browser (Low Power Mode, data saver) rejects.
    // Swallow it: the poster frame is already showing, which is the fallback.
    const play = () => {
      if (document.hidden) return;
      v.play().catch(() => {});
    };
    const restart = () => {
      v.currentTime = 0;
      play();
    };

    v.addEventListener("ended", restart);
    v.addEventListener("pause", play);
    document.addEventListener("visibilitychange", play);
    play();

    return () => {
      v.removeEventListener("ended", restart);
      v.removeEventListener("pause", play);
      document.removeEventListener("visibilitychange", play);
    };
  }, []);

  return (
    <video
      ref={ref}
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      poster="/safe-poster.jpg"
      aria-hidden="true"
    >
      <source src="/safe.mp4" type="video/mp4" />
      <source src="/safe.webm" type="video/webm" />
    </video>
  );
}
