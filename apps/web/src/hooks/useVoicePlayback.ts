'use client';

import { useCallback, useEffect, useState } from 'react';

export function useVoicePlayback(initialEnabled = true) {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [enabled, setEnabledState] = useState(initialEnabled);

  const stop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cleanup cancellation errors
      }
    }
    setSpeaking(false);
  }, []);

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore unmount errors
        }
      }
    };
  }, []);

  const setEnabled = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setEnabledState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        if (!resolved) {
          stop();
        }
        return resolved;
      });
    },
    [stop]
  );

  const speak = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (
        !clean ||
        !enabled ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.rate = 1.0;
        utterance.lang = navigator.language || 'en-US';
        utterance.onstart = () => setSpeaking(true);
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeaking(false);
      }
    },
    [enabled]
  );

  return {
    supported,
    speaking,
    enabled,
    setEnabled,
    speak,
    stop,
  };
}
