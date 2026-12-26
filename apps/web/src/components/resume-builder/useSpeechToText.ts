'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface MinimalSpeechResult {
  isFinal: boolean;
  0?: { transcript?: string };
}

interface MinimalSpeechEvent {
  resultIndex: number;
  results: ArrayLike<MinimalSpeechResult>;
}

interface MinimalSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: MinimalSpeechEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => MinimalSpeechRecognition;

function getSpeechConstructor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function useSpeechToText(onFinalTranscript: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<MinimalSpeechRecognition | null>(null);
  const callbackRef = useRef(onFinalTranscript);

  useEffect(() => {
    callbackRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  useEffect(() => {
    setSupported(getSpeechConstructor() !== null);
    return () => {
      try {
        recRef.current?.abort();
      } catch {
        // ignore cleanup error
      }
      recRef.current = null;
    };
  }, []);

  const stop = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const Ctor = getSpeechConstructor();
    if (!Ctor) {
      setError('Voice input is not supported in this browser.');
      return;
    }
    setError(null);
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = typeof navigator !== 'undefined' ? navigator.language || 'en-IN' : 'en-IN';

      rec.onresult = (event) => {
        const chunks: string[] = [];
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res?.isFinal && res[0]?.transcript) {
            chunks.push(res[0].transcript.trim());
          }
        }
        const joined = chunks.filter(Boolean).join(' ');
        if (joined) {
          callbackRef.current(joined);
        }
      };

      rec.onerror = (event) => {
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setError('Microphone permission denied. Enable mic access in your browser.');
        } else if (code !== 'no-speech' && code !== 'aborted') {
          setError('Voice recognition stopped unexpectedly. Please try again.');
        }
        setListening(false);
      };

      rec.onend = () => {
        setListening(false);
      };

      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setError('Could not start microphone.');
      setListening(false);
    }
  }, []);

  const toggle = useCallback(() => {
    if (listening) stop();
    else start();
  }, [listening, start, stop]);

  return { supported, listening, error, start, stop, toggle };
}
