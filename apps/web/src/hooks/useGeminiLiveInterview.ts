'use client';

import { useCallback, useRef, useState } from 'react';

export interface TranscriptTurn {
  role: 'user' | 'interviewer';
  text: string;
  timestamp: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export function useGeminiLiveInterview(applicationId: string) {
  const [isConnected, setIsConnected] = useState(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptTurn[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);

  // Playback queue state for gapless 24kHz PCM scheduling & barge-in flush
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const flushPlaybackQueue = useCallback(() => {
    activeSourcesRef.current.forEach((source) => {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    });
    activeSourcesRef.current.clear();
    if (audioCtxRef.current) {
      nextPlayTimeRef.current = audioCtxRef.current.currentTime;
    }
    setIsAiSpeaking(false);
  }, []);

  const schedulePcm24kPlayback = useCallback((base64Pcm: string) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;

    const pcm16 = base64ToInt16Array(base64Pcm);
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime, nextPlayTimeRef.current);
    source.start(startTime);
    nextPlayTimeRef.current = startTime + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    setIsAiSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsAiSpeaking(false);
      }
    };
  }, []);

  const startSession = useCallback(
    async (persona: 'recruiter' | 'technical_lead' | 'founder') => {
      // 1. Fetch ephemeral token + grounded setup config from Next.js API
      const res = await fetch('/api/interview/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId, persona }),
      });

      if (!res.ok) throw new Error('Failed to initialize interview session');
      const { wsUrl, setupMessage } = (await res.json()) as {
        wsUrl?: string | null;
        setupMessage?: unknown;
      };

      if (!wsUrl) {
        throw new Error('Live voice token unavailable. Use Text Sparring mode instead.');
      }

      // 2. Initialize Web Audio + Mic Stream
      const audioCtx = new AudioContext();
      await audioCtx.audioWorklet.addModule('/worklets/pcm-capture-processor.js');
      audioCtxRef.current = audioCtx;
      nextPlayTimeRef.current = audioCtx.currentTime;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const source = audioCtx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(audioCtx, 'pcm-capture-processor');
      workletNodeRef.current = workletNode;
      source.connect(workletNode);

      // 3. Open Gemini Live WebSocket
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (setupMessage) {
          ws.send(JSON.stringify(setupMessage));
        }
        setIsConnected(true);
      };

      // Stream 16kHz PCM chunks from worklet to Gemini
      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const base64Audio = arrayBufferToBase64(event.data);
        ws.send(
          JSON.stringify({
            realtimeInput: {
              mediaChunks: [
                {
                  mimeType: 'audio/pcm;rate=16000',
                  data: base64Audio,
                },
              ],
            },
          })
        );
      };

      ws.onmessage = async (event) => {
        const raw = event.data instanceof Blob ? await event.data.text() : event.data;
        const msg = JSON.parse(raw);

        // Handle user barge-in interruption immediately
        if (msg.serverContent?.interrupted) {
          flushPlaybackQueue();
          return;
        }

        // Play incoming 24kHz audio parts & capture text transcripts
        const parts = msg.serverContent?.modelTurn?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.mimeType?.startsWith('audio/pcm')) {
            schedulePcm24kPlayback(part.inlineData.data);
          }
          if (part.text) {
            setTranscript((prev) => [
              ...prev,
              { role: 'interviewer', text: part.text, timestamp: new Date().toISOString() },
            ]);
          }
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        flushPlaybackQueue();
      };
    },
    [applicationId, flushPlaybackQueue, schedulePcm24kPlayback]
  );

  const stopSession = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    workletNodeRef.current?.disconnect();
    workletNodeRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    flushPlaybackQueue();
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
    }
    audioCtxRef.current = null;
    setIsConnected(false);
  }, [flushPlaybackQueue]);

  return {
    isConnected,
    isAiSpeaking,
    transcript,
    startSession,
    stopSession,
  };
}
