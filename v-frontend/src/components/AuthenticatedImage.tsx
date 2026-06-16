import { useEffect, useRef, useState } from "react";

interface AuthenticatedImageProps {
  src: string;
  token: string | null;
  alt: string;
  className?: string;
  onClick?: (url: string) => void;
}

export default function AuthenticatedImage({
  src,
  token,
  alt,
  className,
  onClick,
}: AuthenticatedImageProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token) return;

    const controller = new AbortController();

    async function loadImage() {
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
      setObjectUrl(null);

      const response = await fetch(src, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (!response.ok) return;

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setObjectUrl(url);
    }

    loadImage().catch((error) => {
      if (!controller.signal.aborted) console.error("Failed to load image:", error);
    });

    return () => {
      controller.abort();
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, [src, token]);

  if (!objectUrl) {
    return <div className={className} aria-label={alt} />;
  }

  return (
    <img
      src={objectUrl}
      className={className}
      alt={alt}
      onClick={() => onClick?.(objectUrl)}
    />
  );
}
