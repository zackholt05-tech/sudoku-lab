/** Keeps the audio engine in step with preferences; starts on the next gesture. */
'use client';

import { useEffect } from 'react';
import { useApp } from '@/state/app-store';
import { syncAudio } from './engine';

export function AudioSync() {
  const audio = useApp((s) => s.prefs.audio);
  const loaded = useApp((s) => s.prefsLoaded);
  useEffect(() => {
    if (!loaded) return;
    void syncAudio(audio, false);
    if (!audio.musicEnabled && !audio.effectsEnabled) return;
    // Browsers only allow audio to start inside a user gesture.
    const onGesture = () => void syncAudio(audio, true);
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [audio, loaded]);
  return null;
}
