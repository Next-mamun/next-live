import React, { useRef, useLayoutEffect } from 'react';

interface RemoteAudioStreamProps {
  stream: MediaStream;
  isMuted?: boolean;
}

export const RemoteAudioStream: React.FC<RemoteAudioStreamProps> = ({ stream, isMuted = false }) => {
  const audioRef = useRef<HTMLAudioElement>(null);

  useLayoutEffect(() => {
    const el = audioRef.current;
    if (!el || !stream) return;

    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }

    const playPromise = el.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn('RemoteAudioStream autoplay prevented or waiting for interaction:', err);
      });
    }

    return () => {
      if (el) el.srcObject = null;
    };
  }, [stream]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      muted={isMuted}
      style={{ display: 'none' }}
    />
  );
};

export default RemoteAudioStream;
